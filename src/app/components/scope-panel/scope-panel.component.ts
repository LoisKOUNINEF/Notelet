import {
  Component,
  html,
  joinList,
  nutinIf,
  plural,
  translate,
} from '../../../core/index.js';
import { countsText } from '../../lib/counts.js';
import { countOverdue } from '../../lib/due-dates.js';
import type { IScopeContent, ISitePage, ScopedContent } from '../../services/scope-store/scope-store.service.js';
import { NoteListComponent } from '../note-list/note-list.component.js';
import { SitePagesComponent } from '../site-pages/site-pages.component.js';
import { TabsComponent } from '../tabs/tabs.component.js';
import { TodoListComponent } from '../todo-list/todo-list.component.js';

// What the sidebar shows here: the active tab's keys, the tabs picked and what's loaded.
export interface IScopePanelState {
  keys: IScopeKeys;
  scope: NoteScope;
  kind: ScopeContentKind;
  content: ScopedContent;
  // The shown scope's lists are loaded (until then they wait: no "nothing yet" flashing by).
  loaded: boolean;
  // The site's pages with notes or to-dos (the "This site" tab); null while they're listed.
  sitePages: ISitePage[] | null;
}

export interface IScopePanelOptions {
  onSelectScope: (scope: NoteScope) => void;
  onSelectKind: (kind: ScopeContentKind) => void;
}

interface IScopePanelView {
  scope: NoteScope;
  kind: ScopeContentKind;
  loaded: boolean;
  location: { text: string; full: string };
}

const templateFn = ({ scope, kind, loaded, location }: IScopePanelView) => html`__TEMPLATE_PLACEHOLDER__`;

const SCOPE_LABELS: Record<NoteScope, Nutin.MessageKey> = { page: 'scope_tab_page', site: 'scope_tab_site' };
const KIND_LABELS: Record<ScopeContentKind, Nutin.MessageKey> = { todos: 'kind_tab_todos', notes: 'kind_tab_notes' };

/**
 * The active tab's page or site: where it is, the "This page" / "This site" tabs, the
 * "To-dos" / "Notes" tabs inside them, and that scope's lists. The sidebar owns what's shown (it
 * loads it and keeps it while Settings is open) and hands it over through update(); the lists
 * are kept across those updates while on the same scope and key.
 */
export class ScopePanelComponent extends Component<HTMLElement, IScopePanelView> {
  private _state: IScopePanelState;
  private readonly _options: IScopePanelOptions;
  private _noteList: NoteListComponent | null = null;
  private _todoList: TodoListComponent | null = null;
  private _sitePages: SitePagesComponent | null = null;
  // The lists read the active tab's keys through it: kept across a site's pages, they'd hold on to the first one's.
  private readonly _keys = (): IScopeKeys => this._state.keys;
  // The overdue to-dos the To-dos tab counts (see overdueIn).
  private _overdue: number;

  constructor(mountTarget: HTMLElement, state: IScopePanelState, options: IScopePanelOptions) {
    super({ templateFn, mountTarget, props: { className: 'scope-panel' }, config: ScopePanelComponent.viewOf(state) });
    this._state = state;
    this._overdue = overdueIn(state);
    this._options = options;
    // At midnight, dates turn overdue: the To-dos tab counts them again (the lists are kept).
    this.listen('minute-tick', () => {
      const overdue = overdueIn(this._state);
      if (overdue === this._overdue) return;
      this._overdue = overdue;
      this.render();
    });
  }

  private static viewOf({ keys, scope, kind, loaded }: IScopePanelState): IScopePanelView {
    const onPage = scope === 'page';
    return {
      scope,
      kind,
      loaded,
      location: { text: onPage ? keys.pageLabel : keys.siteLabel, full: onPage ? keys.page : keys.site },
    };
  }

  // Re-rendered only when something shown changed (the sidebar hands it over on its every render).
  public update(state: IScopePanelState): void {
    const previous = this._state;
    const same = (Object.keys(state) as (keyof IScopePanelState)[]).every((key) => state[key] === previous[key]);
    if (same) return;
    this._state = state;
    this._overdue = overdueIn(state);
    this.config = ScopePanelComponent.viewOf(state);
    this.render();
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    const { keys, scope, kind, content, sitePages } = this._state;
    const scopeKey = `${scope}|${keys[scope]}`;
    const shown = counts(content[scope]);

    return [
      {
        selector: 'scope-tabs',
        factory: (el) => new TabsComponent<NoteScope>(el, {
          tabs: (['page', 'site'] as const).map((value) => {
            const { notes, todos } = counts(content[value]);
            return { value, label: translate(SCOPE_LABELS[value]), count: notes + todos, countText: scopeCountText(notes, todos) };
          }),
          active: scope,
          idPrefix: 'scope-tab',
          label: translate('scope_tabs_label'),
          panelId: 'scope-tabpanel',
          folder: true,
          onSelect: this._options.onSelectScope,
        }),
      },
      {
        selector: 'kind-tabs',
        factory: (el) => new TabsComponent<ScopeContentKind>(el, {
          tabs: (['notes', 'todos'] as const).map((value) => ({
            value,
            label: translate(KIND_LABELS[value]),
            count: shown[value],
            countText: kindCountText(value, shown[value], this._overdue),
          })),
          active: kind,
          idPrefix: 'kind-tab',
          label: translate('kind_tabs_label'),
          panelId: 'kind-tabpanel',
          small: true,
          grouped: true,
          onSelect: this._options.onSelectKind,
        }),
      },
      // Kept while on the same site: open or closed survives navigating between its pages.
      {
        selector: 'site-pages',
        factory: (el) => (this._sitePages = new SitePagesComponent(el, { pages: sitePages, keys, kind })),
        keep: keys.site,
      },
      // Kept while on the same scope and key: drafts and the lists' DOM survive other renders.
      {
        selector: 'todo-list',
        factory: (el) => (this._todoList = new TodoListComponent(el, { scope, keys: this._keys, todos: content[scope].todos })),
        keep: scopeKey,
      },
      {
        selector: 'note-list',
        factory: (el) => (this._noteList = new NoteListComponent(el, { scope, keys: this._keys, notes: content[scope].notes })),
        keep: scopeKey,
      },
    ];
  }

  // Kept lists still show the previous items: hand them the new ones.
  protected override onAfterRender(): void {
    super.onAfterRender();
    const { keys, scope, kind, content, sitePages } = this._state;
    if (this.shows(this._todoList)) this._todoList.update(content[scope].todos);
    if (this.shows(this._noteList)) this._noteList.update(content[scope].notes);
    if (this.shows(this._sitePages)) this._sitePages.update(sitePages, keys, kind);
  }

  // A child created by registerChildren() that's still in the panel (not one replaced since).
  private shows<C extends Component>(child: C | null): child is C {
    return child !== null && this.element.contains(child.getElement());
  }
}

// What the tabs count: notes, and the to-dos still open.
function counts({ notes, todos }: IScopeContent): Record<ScopeContentKind, number> {
  return { notes: notes.length, todos: todos.filter((todo) => !todo.done).length };
}

// The shown scope's overdue to-dos, as of now.
function overdueIn({ content, scope }: IScopePanelState): number {
  return countOverdue(content[scope].todos, Date.now());
}

// How a scope tab's count is read out, e.g. ", 2 notes, 1 to-do".
function scopeCountText(notes: number, todos: number): string {
  return translate('count_after_label', countsText({ notes, todos }, 'list') || translate('count_no_items'));
}

// How a kind tab's count is read out: ", 2" alone would be unclear next to "To-dos", which also
// says how many are overdue (", 3 open, 1 overdue").
function kindCountText(kind: ScopeContentKind, count: number, overdue: number): string {
  if (kind === 'notes') return translate('count_after_label', count === 0 ? translate('count_none') : String(count));
  const open = count === 0 ? translate('count_none_open') : plural('count_open', count);
  const parts = overdue > 0 ? [open, plural('count_overdue', overdue)] : [open];
  return translate('count_after_label', joinList(parts, 'list'));
}
