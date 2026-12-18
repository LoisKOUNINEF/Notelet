import {
  Component,
  html,
  nutinFor,
  plural,
  raw,
  translate,
} from '../../../core/index.js';
import { announce } from 'a11y-elements/core';
import { perLocale, uiLocale } from '../../lib/i18n.js';
import {
  queryWords,
  search,
  type ISearchEntry,
  type SearchDue,
  type SearchReach,
} from '../../lib/search.js';
import { resultGroups, type ISearchResultsView } from '../../lib/search-view.js';
import { watchEntries } from '../../lib/ui/watch-stored.js';
import { activeTabService } from '../../services/active-tab/active-tab.service.js';
import { SEARCH_RESULT, SearchResultsComponent } from '../search-results/search-results.component.js';

export interface ISearchPanelOptions {
  // A result picked: on this page or site, elsewhere, or (background) for a new tab behind this one.
  onOpen: (entry: ISearchEntry, background: boolean) => void;
  // Escape: back to the notes.
  onClose: () => void;
}

interface ISearchPanelView {
  reaches: { value: SearchReach; label: string }[];
  dues: { value: SearchDue; label: string }[];
  selected: SearchReach;
  // The active tab can have notes: only "All sites" otherwise.
  available: boolean;
}

const templateFn = ({ reaches, dues, selected, available }: ISearchPanelView) => html`__TEMPLATE_PLACEHOLDER__`;

export const SEARCH_INPUT = '#search-input';

const PAGE_SIZE = 50;
// The count is announced once typing pauses, not on every key.
const ANNOUNCE_DELAY = 500;

const REACHES: { value: SearchReach; label: Nutin.MessageKey }[] = [
  { value: 'here', label: 'search_reach_here' },
  { value: 'site', label: 'search_reach_site' },
  { value: 'all', label: 'search_reach_all' },
];

const DUES: { value: SearchDue; label: Nutin.MessageKey }[] = [
  { value: 'any', label: 'search_due_any' },
  { value: 'overdue', label: 'search_due_overdue' },
  { value: 'soon', label: 'search_due_soon' },
  { value: 'dated', label: 'search_due_dated' },
];

const numberFormat = perLocale((locale) => new Intl.NumberFormat(locale));

// The results as shown, and the entries they list in order: what a result's index points to.
interface IResults {
  view: ISearchResultsView;
  shown: ISearchEntry[];
}

const WIDER: Record<SearchReach, { reach: SearchReach; label: Nutin.MessageKey } | null> = {
  here: { reach: 'site', label: 'search_wider_site' },
  site: { reach: 'all', label: 'search_wider_all' },
  all: null,
};

/**
 * The search screen (see lib/search.ts): a field, the kinds to look in and how far ("Search in"),
 * then the results (SearchResultsComponent, rendered on its own: the field keeps its focus and
 * caret while typing). Every note and to-do is read when it opens, and again when they change or
 * the active tab does. Filters start at their defaults each time it opens.
 */
export class SearchPanelComponent extends Component<HTMLElement, ISearchPanelView> {
  private readonly _options: ISearchPanelOptions;
  private _entries: ISearchEntry[] = [];
  private _keys: IScopeKeys | null = activeTabService.keys;
  private _kinds: Record<ScopeContentKind, boolean> = { notes: true, todos: true };
  private _reach: SearchReach = this._keys ? 'here' : 'all';
  // Open to-dos by due date: with one picked, a blank query lists them all (see lib/search.ts).
  private _due: SearchDue = 'any';
  private _limit = PAGE_SIZE;
  // The results last shown (see update): what a result's index points to, and what's announced.
  private _lastResults: IResults = { view: { state: 'message', message: '', wider: null, count: '', groups: [], more: false }, shown: [] };
  private _results: SearchResultsComponent | null = null;
  private _frame = 0;
  private _announceTimer = 0;

  constructor(mountTarget: HTMLElement, options: ISearchPanelOptions) {
    super({ templateFn, mountTarget, config: { reaches: [], dues: [], selected: 'here', available: true } });
    this._options = options;
    this.config = this.view();
    // Another tab or page: "This page and site" are its own now.
    this.listen('active-scope-changed', ({ keys }) => {
      this._keys = keys;
      if (!keys) this._reach = 'all';
      this.showReach();
      this.update();
    });
    watchEntries({
      listen: (event, callback) => this.listen(event, callback),
      isDestroyed: () => this.isDestroyed,
      failure: 'error_search_load',
      onLoad: (entries) => {
        this._entries = entries;
        this.update();
      },
    });
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    return [{
      selector: 'search-results',
      // Created with the results it shows: they're what a result's index points to.
      factory: (el) => {
        this._lastResults = this.results();
        return (this._results = new SearchResultsComponent(el, this._lastResults.view, {
          onOpen: (index, background) => {
            const entry = this._lastResults.shown[index];
            if (entry) this._options.onOpen(entry, background);
          },
          onMore: () => this.showMore(),
          onWider: () => this.widen(),
        }));
      },
    }];
  }

  // `/` pressed again while searching: back to the field.
  public focusField(): void {
    this.input()?.focus();
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    const onKeydown = (event: Event): void => this.onKeydown(event as KeyboardEvent);
    this.element.addEventListener('keydown', onKeydown);
    this.eventListeners.push([this.element, 'keydown', onKeydown]);
  }

  protected override onBeforeDestroy(): void {
    cancelAnimationFrame(this._frame);
    clearTimeout(this._announceTimer);
    super.onBeforeDestroy();
  }

  // One search per frame, however fast the typing.
  protected _onInput(): void {
    this._limit = PAGE_SIZE;
    cancelAnimationFrame(this._frame);
    this._frame = requestAnimationFrame(() => this.update());
    this.scheduleAnnounce();
  }

  protected _setKind(kind: string, checked: boolean): void {
    if (kind !== 'notes' && kind !== 'todos') return;
    this._kinds[kind] = checked;
    this.showKinds();
    this.showDue();
    this._limit = PAGE_SIZE;
    this.update();
    this.scheduleAnnounce();
  }

  protected _setDue(due: string): void {
    const picked = DUES.find((entry) => entry.value === due);
    if (!picked) return;
    this._due = picked.value;
    this._limit = PAGE_SIZE;
    this.update();
    this.scheduleAnnounce();
  }

  protected _setReach(reach: string): void {
    const picked = REACHES.find((entry) => entry.value === reach);
    if (!picked) return;
    this._reach = picked.value;
    this._limit = PAGE_SIZE;
    this.update();
    this.scheduleAnnounce();
  }

  // Enter: the first result. ↓: to the results. Escape: clears the field, else closes the search.
  private onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.isComposing) return;
    const input = this.input();
    const inField = event.target === input;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (inField && input && input.value) {
        input.value = '';
        this._limit = PAGE_SIZE;
        this.update();
        return;
      }
      this._options.onClose();
      return;
    }
    if (!inField || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      const first = this._lastResults.shown[0];
      if (first) this._options.onOpen(first, false);
    } else if (event.key === 'ArrowDown') {
      const first = this.element.querySelector<HTMLElement>(SEARCH_RESULT);
      if (!first) return;
      event.preventDefault();
      first.focus();
    }
  }

  private showMore(): void {
    const first = this._lastResults.shown.length;
    this._limit += PAGE_SIZE;
    this.update();
    this.element.querySelector<HTMLElement>(`${SEARCH_RESULT}[data-index="${first}"]`)?.focus();
  }

  // "Search wider": the next reach, the focus back in the field.
  private widen(): void {
    const wider = WIDER[this._reach];
    if (!wider) return;
    this._reach = wider.reach;
    this.showReach();
    this._limit = PAGE_SIZE;
    this.update();
    this.focusField();
    this.scheduleAnnounce(0);
  }

  // A due filter lists results without a query.
  private hasQuery(): boolean {
    return this.query().trim() !== '' || this._due !== 'any';
  }

  // The field's label says what it looks in, patched in place: "Find in notes", "Find in to-dos",
  // or both. None picked: the label asks for one, and it and the checkboxes show as an error, the
  // checkboxes described by the label.
  private showKinds(): void {
    const { notes, todos } = this._kinds;
    const label = this.element.querySelector('.search-panel__label-text');
    const key = notes && todos ? 'search_field_label'
      : notes ? 'search_field_label_notes'
      : todos ? 'search_field_label_todos'
      : 'search_field_label_none';
    if (label) label.textContent = translate(key);
    const none = !notes && !todos;
    this.element.querySelector('.search-panel')?.toggleAttribute('data-no-kind', none);
    const group = this.element.querySelector('.search-panel__kinds');
    if (!group) return;
    if (none) group.setAttribute('aria-describedby', 'search-label-text');
    else group.removeAttribute('aria-describedby');
  }

  // The due filter only applies to to-dos: unavailable (and back to "Any") while they're left out.
  private showDue(): void {
    const select = this.element.querySelector<HTMLSelectElement>('.search-panel__due-select');
    if (!select) return;
    select.disabled = !this._kinds.todos;
    if (!this._kinds.todos) this._due = 'any';
    select.value = this._due;
  }

  // The dropdown patched in place (a render would rebuild the field).
  private showReach(): void {
    const select = this.element.querySelector<HTMLSelectElement>('.search-panel__reach-select');
    if (!select) return;
    for (const option of select.querySelectorAll<HTMLOptionElement>('option[data-needs-page]')) option.disabled = !this._keys;
    select.value = this._reach;
  }

  // Searches once and shows the outcome, kept for the announcement and for opening a result.
  private update(): void {
    cancelAnimationFrame(this._frame);
    this._frame = 0;
    if (this.isDestroyed) return;
    this._lastResults = this.results();
    this._results?.show(this._lastResults.view);
  }

  // The count once typing pauses, from the results shown (a search still waiting for its frame runs first).
  private scheduleAnnounce(delay: number = ANNOUNCE_DELAY): void {
    clearTimeout(this._announceTimer);
    this._announceTimer = window.setTimeout(() => {
      if (this.isDestroyed || !this.hasQuery()) return;
      if (this._frame) this.update();
      const { view } = this._lastResults;
      announce(view.state === 'results' ? view.count : view.message);
    }, delay);
  }

  private input(): HTMLInputElement | null {
    return this.element.querySelector<HTMLInputElement>(SEARCH_INPUT);
  }

  private query(): string {
    return this.input()?.value ?? '';
  }

  private view(): ISearchPanelView {
    return {
      reaches: REACHES.map(({ value, label }) => ({ value, label: translate(label) })),
      dues: DUES.map(({ value, label }) => ({ value, label: translate(label) })),
      selected: this._reach,
      available: this._keys !== null,
    };
  }

  // The current query's results: reads the state, changes nothing.
  private results(): IResults {
    const query = this.query();
    const empty = { count: '', groups: [], more: false };
    if (!this._kinds.notes && !this._kinds.todos) return { view: { ...empty, state: 'message', message: '', wider: null }, shown: [] };
    if (!this.hasQuery()) return { view: { ...empty, state: 'message', message: translate('search_prompt'), wider: null }, shown: [] };
    const now = Date.now();
    const outcome = search(this._entries, query, { ...this._kinds, reach: this._reach, keys: this._keys, limit: this._limit, due: this._due, now });
    const words = queryWords(query);
    if (!outcome.total) {
      const wider = this._keys ? WIDER[this._reach] : null;
      return { view: { ...empty, state: 'message', message: translate('search_none'), wider: wider ? translate(wider.label) : null }, shown: [] };
    }
    const { shown, groups } = resultGroups(outcome, words, now);
    return {
      view: {
        state: 'results',
        message: '',
        wider: null,
        count: plural('count_results', outcome.total, numberFormat(uiLocale()).format(outcome.total)),
        groups,
        more: shown.length < outcome.total,
      },
      shown,
    };
  }
}
