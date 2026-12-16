import {
  Component,
  html,
  // @ts-ignore : function used in HTML template
  nutinFor,
  plural,
  // @ts-ignore : function used in HTML template
  raw,
  translate,
} from '../../../core/index.js';
import { announce } from 'a11y-elements/core';
import { failureMessage } from '../../lib/errors.js';
import { formatTimeAgo, uiLocale } from '../../lib/pipes.js';
import { pageLabelOf } from '../../lib/scope-keys.js';
import {
  excerpt,
  highlight,
  prepareEntries,
  queryWords,
  search,
  type ISearchEntry,
  type ISearchGroup,
  type SearchDue,
  type SearchReach,
} from '../../lib/search.js';
import { dueTooltip } from '../../lib/todo-due.js';
import { activeTabService } from '../../services/active-tab/active-tab.service.js';
import { notifierService } from '../../services/notifier/notifier.service.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import {
  SEARCH_RESULT,
  SearchResultsComponent,
  type ISearchResultsView,
} from '../search-results/search-results.component.js';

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

// @ts-ignore : variable(s) used in HTML template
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
  // The results shown, in order: what a result's index points to.
  private _shown: ISearchEntry[] = [];
  private _results: SearchResultsComponent | null = null;
  private _frame = 0;
  private _announceTimer = 0;
  private _loadId = 0;

  constructor(mountTarget: HTMLElement, options: ISearchPanelOptions) {
    super({ templateFn, mountTarget, config: { reaches: [], dues: [], selected: 'here', available: true } });
    this._options = options;
    this.config = this.view();
    this.listen('scope-content-changed', () => void this.load());
    this.listen('storage-area-changed', () => void this.load());
    // Another tab or page: "This page and site" are its own now.
    this.listen('active-scope-changed', ({ keys }) => {
      this._keys = keys;
      if (!keys) this._reach = 'all';
      this.showReach();
      this.update();
    });
    void this.load();
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    return [{
      selector: 'search-results',
      factory: (el) => (this._results = new SearchResultsComponent(el, this.resultsView(), {
        onOpen: (index, background) => {
          const entry = this._shown[index];
          if (entry) this._options.onOpen(entry, background);
        },
        onMore: () => this.showMore(),
        onWider: () => this.widen(),
      })),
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
  // @ts-ignore : function used in HTML template
  private _onInput(): void {
    this._limit = PAGE_SIZE;
    cancelAnimationFrame(this._frame);
    this._frame = requestAnimationFrame(() => this.update());
    this.scheduleAnnounce();
  }

  // @ts-ignore : function used in HTML template
  private _setKind(kind: string, checked: boolean): void {
    if (kind !== 'notes' && kind !== 'todos') return;
    this._kinds[kind] = checked;
    this.showKinds();
    this.showDue();
    this._limit = PAGE_SIZE;
    this.update();
    this.scheduleAnnounce();
  }

  // @ts-ignore : function used in HTML template
  private _setDue(due: string): void {
    const picked = DUES.find((entry) => entry.value === due);
    if (!picked) return;
    this._due = picked.value;
    this._limit = PAGE_SIZE;
    this.update();
    this.scheduleAnnounce();
  }

  // @ts-ignore : function used in HTML template
  private _setReach(reach: string): void {
    if (!REACHES.some((entry) => entry.value === reach)) return;
    this._reach = reach as SearchReach;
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
      const first = this._shown[0];
      if (first) this._options.onOpen(first, false);
    } else if (event.key === 'ArrowDown') {
      const first = this.element.querySelector<HTMLElement>(SEARCH_RESULT);
      if (!first) return;
      event.preventDefault();
      first.focus();
    }
  }

  private async load(): Promise<void> {
    const loadId = ++this._loadId;
    let entries: ISearchEntry[];
    try {
      entries = prepareEntries(await scopeStoreService.listEverything());
    } catch (error) {
      if (loadId !== this._loadId || this.isDestroyed) return;
      notifierService.error(failureMessage(translate('error_search_load'), error));
      return;
    }
    if (loadId !== this._loadId || this.isDestroyed) return;
    this._entries = entries;
    this.update();
  }

  private showMore(): void {
    const first = this._shown.length;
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

  private update(): void {
    if (this.isDestroyed) return;
    this._results?.show(this.resultsView());
  }

  private scheduleAnnounce(delay: number = ANNOUNCE_DELAY): void {
    clearTimeout(this._announceTimer);
    this._announceTimer = window.setTimeout(() => {
      if (this.isDestroyed || !this.hasQuery()) return;
      const view = this.resultsView();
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

  private resultsView(): ISearchResultsView {
    const query = this.query();
    const empty = { count: '', groups: [], more: false };
    if (!this._kinds.notes && !this._kinds.todos) return { ...empty, state: 'message', message: '', wider: null };
    if (!this.hasQuery()) return { ...empty, state: 'message', message: translate('search_prompt'), wider: null };
    const now = Date.now();
    const outcome = search(this._entries, query, { ...this._kinds, reach: this._reach, keys: this._keys, limit: this._limit, due: this._due, now });
    const words = queryWords(query);
    this._shown = outcome.groups.flatMap((group) => group.results.map((result) => result.entry));
    if (!outcome.total) {
      const wider = this._keys ? WIDER[this._reach] : null;
      return { ...empty, state: 'message', message: translate('search_none'), wider: wider ? translate(wider.label) : null };
    }
    let index = 0;
    return {
      state: 'results',
      message: '',
      wider: null,
      count: plural('count_results', outcome.total, new Intl.NumberFormat(uiLocale()).format(outcome.total)),
      groups: outcome.groups.map((group) => ({
        heading: this.headingOf(group),
        results: group.results.map(({ entry }) => {
          const cut = excerpt(entry, words);
          return {
            index: index++,
            title: highlight(entry.title, words),
            meta: metaOf(entry, now),
            excerpt: cut ? highlight(cut, words) : null,
          };
        }),
      })),
      more: this._shown.length < outcome.total,
    };
  }

  private headingOf({ scope, key, rank }: ISearchGroup): string {
    if (rank === 0) return translate('search_group_page');
    if (rank === 1) return translate('search_group_site');
    if (scope === 'site') return translate('search_group_other_site', key);
    // Another page: with its host when it's on another site.
    return rank === 2 ? pageLabelOf(key) : `${hostLabel(key)}${pageLabelOf(key)}`;
  }
}

function hostLabel(pageKey: string): string {
  try {
    return new URL(pageKey).host;
  } catch {
    return '';
  }
}

// "To-do · 2 days ago", and an open to-do's due date: "To-do · 2 days ago · Due tomorrow".
function metaOf({ kind, checklist, done, due, item }: ISearchEntry, now: Timestamp): string {
  const name = translate(kind === 'notes' ? 'search_result_note' : checklist ? 'search_result_checklist' : 'search_result_todo');
  const meta = translate(done ? 'search_result_meta_done' : 'search_result_meta', name, formatTimeAgo(item.updatedAt));
  return due && !done ? `${meta} · ${dueTooltip(due, now)}` : meta;
}
