import {
  Component,
  html,
  // @ts-ignore : function used in HTML template
  nutinIf,
  translate,
} from '../../../core/index.js';
import { announce } from 'a11y-elements/core';
import { runAction } from '../../lib/actions.js';
import { revealDoneGroup } from '../../lib/done-group.js';
import { failureMessage } from '../../lib/errors.js';
import { applyRequestedFocus, byData, flashItem, renderKeepingFocus, requestFocus } from '../../lib/focus.js';
import { shortPath } from '../../lib/labels.js';
import { removeOverlays } from '../../lib/overlays.js';
import { homeOf, hostOf, isSitePageKey, pageLabelOf, storageKey } from '../../lib/scope-keys.js';
import type { ISearchEntry } from '../../lib/search.js';
import { activeTabService } from '../../services/active-tab/active-tab.service.js';
import { chromeApiService } from '../../services/chrome-api/chrome-api.service.js';
import { notifierService } from '../../services/notifier/notifier.service.js';
import { scopeStoreService, type ScopedContent } from '../../services/scope-store/scope-store.service.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { CALENDAR_DAY, CalendarPanelComponent } from '../calendar-panel/calendar-panel.component.js';
import { ConfirmDialogComponent } from '../confirm-dialog/confirm-dialog.component.js';
import { OverdueDialogComponent } from '../overdue-dialog/overdue-dialog.component.js';
import { PageUnavailableComponent } from '../page-unavailable/page-unavailable.component.js';
import { ScopePanelComponent, type IScopePanelState } from '../scope-panel/scope-panel.component.js';
import { SEARCH_INPUT, SearchPanelComponent } from '../search-panel/search-panel.component.js';
import {
  MANAGE_SITES_BUTTON,
  SETTINGS_TITLE,
  SettingsPanelComponent,
  type SettingsSection,
} from '../settings-panel/settings-panel.component.js';
import { SITE_MANAGER_TITLE, SiteManagerComponent } from '../site-manager/site-manager.component.js';

// What replaces the notes: the search, the settings, or their "Manage by site" page.
type Screen = 'search' | 'calendar' | 'settings' | 'sites';

interface ISidebarView {
  screen: Screen | null;
  searchOpen: boolean;
  calendarOpen: boolean;
  settingsOpen: boolean;
  available: boolean;
}

// @ts-ignore : variable(s) used in HTML template
const templateFn = ({ screen, searchOpen, calendarOpen, settingsOpen, available }: ISidebarView) => html`__TEMPLATE_PLACEHOLDER__`;

const SETTINGS_TOGGLE = '.sidebar__settings-toggle';
const SEARCH_TOGGLE = '.sidebar__search-toggle';
const CALENDAR_TOGGLE = '.sidebar__calendar-toggle';

// A search result opened on another page: shown once the active tab is there and its lists are loaded.
// Kept a while, since a navigation can go through other URLs (redirects) before it lands.
interface IPendingReveal {
  scope: NoteScope;
  key: string;
  kind: ScopeContentKind;
  item: IScopeItem;
  until: Timestamp;
}

const REVEAL_WAIT = 15_000;
const SCOPES: NoteScope[] = ['page', 'site'];
const KINDS: ScopeContentKind[] = ['notes', 'todos'];

// Before the first load (or after a failed one): empty lists rather than a panel stuck loading.
const EMPTY_CONTENT: ScopedContent = { page: { notes: [], todos: [] }, site: { notes: [], todos: [] } };

/**
 * The side panel's root: its header, then the active tab's notes and to-dos
 * The page that can't have any (available: false;), or the settings.
 */
export class SidebarComponent extends Component<HTMLElement, ISidebarView> {
  private _keys: IScopeKeys | null;
  private _scope: NoteScope = 'page';
  private _kind: ScopeContentKind;
  private _content: ScopedContent | null = null;
  // Another page of the same site is loading.
  private _pageLoading = false;
  // The site's pages that have notes or to-dos, for the "This site" tab.
  // Listing them reads the whole storage area, so only while that tab shows.
  private _sitePages: ISitePage[] | null = null;
  private _screen: Screen | null = null;
  private _search: SearchPanelComponent | null = null;
  private _reveal: IPendingReveal | null = null;
  // The settings' unfolded sections: kept through "Manage by site", all folded again once Settings closes.
  private _settingsSections = new Set<SettingsSection>();
  private _panel: ScopePanelComponent | null = null;
  // Only the latest load's result is shown, however the requests resolve.
  private _loadId = 0;
  private _sitePagesLoadId = 0;

  constructor(mountTarget: string | HTMLElement) {
    super({ templateFn, mountTarget });
    this._keys = activeTabService.keys;
    this._kind = settingsService.contentKind;
    this.config = this.view();

    this.listen('active-scope-changed', ({ keys }) => {
      const site = keys && keys.site === this._keys?.site ? this._content?.site : undefined;
      const sameSite = site !== undefined;
      this._keys = keys;
      // On the same site, the "This site" lists and pages are kept as they are
      // Only the page's content is new.
      this._content = site ? { page: EMPTY_CONTENT.page, site } : null;
      this._pageLoading = sameSite;
      this.refresh();
      void this.load();
      if (sameSite) return;
      this._sitePages = null;
      void this.loadSitePages();
    });
    this.listen('scope-content-changed', ({ keys }) => this.reload(keys));
    this.listen('storage-area-changed', () => this.reload(null));
    // The To-dos / Notes tab picked in another window.
    this.listen('settings-changed', () => {
      if (settingsService.contentKind === this._kind) return;
      this._kind = settingsService.contentKind;
      this.refresh();
    });
    void this.load();
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    return [
      {
        selector: 'settings-panel',
        factory: (el) => new SettingsPanelComponent(el, {
          onManageSites: () => this.openScreen('sites', SITE_MANAGER_TITLE),
          openSections: this._settingsSections,
        }),
        keep: 'settings',
      },
      {
        selector: 'site-manager',
        factory: (el) => new SiteManagerComponent(el, { onBack: () => this.openScreen('settings', MANAGE_SITES_BUTTON) }),
        keep: 'sites',
      },
      {
        selector: 'search-panel',
        factory: (el) => (this._search = new SearchPanelComponent(el, {
          onOpen: (entry, background) => void this.openResult(entry, background),
          onClose: () => this.openScreen(null, SEARCH_TOGGLE),
        })),
        keep: 'search',
      },
      {
        selector: 'calendar-panel',
        factory: (el) => new CalendarPanelComponent(el, {
          onOpen: (entry, background) => void this.openResult(entry, background),
          onClose: () => this.openScreen(null, CALENDAR_TOGGLE),
        }),
        keep: 'calendar',
      },
      { selector: 'page-unavailable', factory: (el) => new PageUnavailableComponent(el), keep: 'unavailable' },
      // Kept while shown: it re-renders itself when what it shows changed.
      {
        selector: 'scope-panel',
        // Only rendered when the active tab can have notes: its state is there.
        factory: (el) => (this._panel = new ScopePanelComponent(el, this.panelState()!, {
          onSelectScope: (scope) => this.selectScope(scope),
          onSelectKind: (kind) => void this.selectKind(kind),
        })),
        keep: 'scope',
      },
      // Asks before "Delete all", from the lists and the settings alike.
      { selector: 'confirm-dialog', factory: (el) => new ConfirmDialogComponent(el), keep: 'confirm' },
      // The overdue reminder, shown over everything when the panel opens (see OverdueDialogComponent).
      { selector: 'overdue-dialog', factory: (el) => new OverdueDialogComponent(el), keep: 'overdue' },
    ];
  }

  // The Settings toggle's tooltip is an overlay on <body> (see lib/overlays.ts).
  protected override onBeforeRender(): void {
    removeOverlays(this.element, '.sidebar__overlays');
    super.onBeforeRender();
  }

  protected override onBeforeDestroy(): void {
    removeOverlays(this.element, '.sidebar__overlays');
    super.onBeforeDestroy();
  }

  // A kept scope panel still shows what it had: hand it the current state, then place the focus.
  protected override onAfterRender(): void {
    super.onAfterRender();
    const state = this.panelState();
    if (state && this._panel && this.element.contains(this._panel.getElement())) this._panel.update(state);
    applyRequestedFocus(this.element);
    // "/" opens the search (or goes back to its field), unless it's typed somewhere.
    const onKeydown = (event: Event): void => this.onSlash(event as KeyboardEvent);
    document.addEventListener('keydown', onKeydown);
    this.eventListeners.push([document, 'keydown', onKeydown]);
  }

  private selectScope(scope: NoteScope): void {
    this._scope = scope;
    requestFocus(`#scope-tab-${scope}`);
    this.refresh();
    if (this._sitePages === null) void this.loadSitePages();
  }

  // Shown at once; saved for the next time the panel opens.
  private async selectKind(kind: ScopeContentKind): Promise<void> {
    this._kind = kind;
    requestFocus(`#kind-tab-${kind}`);
    this.refresh();
    await runAction(translate('error_save_setting'), () => settingsService.setContentKind(kind));
  }

  // Something changed (here, in another window, or the storage area).
  // Other sites' changes cost nothing.
  private reload(changed: string[] | null): void {
    const keys = this._keys;
    if (!keys) return;
    const shown = SCOPES.flatMap((scope) => KINDS.map((kind) => storageKey(kind, scope, keys[scope])));
    if (!changed || changed.some((key) => shown.includes(key))) void this.load();
    if (changed && !changed.some((key) => isSitePageKey(key, keys.site))) return;
    if (this._scope === 'site') void this.loadSitePages();
    else this._sitePages = null;
  }

  // @ts-ignore : function used in HTML template
  // From any settings page back to the notes, or from the notes (or the search) to the settings.
  private _toggleSettings(): void {
    if (this._screen === 'settings' || this._screen === 'sites') {
      this.openScreen(null, SETTINGS_TOGGLE);
      return;
    }
    this._settingsSections = new Set();
    this.openScreen('settings', SETTINGS_TITLE);
  }

  // @ts-ignore : function used in HTML template
  private _toggleSearch(): void {
    if (this._screen === 'search') this.openScreen(null, SEARCH_TOGGLE);
    else this.openSearch();
  }

  // @ts-ignore : function used in HTML template
  private _toggleCalendar(): void {
    if (this._screen === 'calendar') this.openScreen(null, CALENDAR_TOGGLE);
    else this.openScreen('calendar', CALENDAR_DAY);
  }

  private openSearch(): void {
    this._reveal = null;
    this.openScreen('search', SEARCH_INPUT);
  }

  private openScreen(screen: Screen | null, focus: string): void {
    this._screen = screen;
    requestFocus(focus);
    this.refresh();
  }

  private onSlash(event: KeyboardEvent): void {
    if (event.key !== '/' || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    const target = event.target as Element | null;
    if (target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), dialog, [role="dialog"]')) return;
    event.preventDefault();
    if (this._screen === 'search') this._search?.focusField();
    else this.openSearch();
  }

  /**
   * A search result: on this page or site, its tab is shown and the item focused. Elsewhere, its
   * page opens in this tab and the item is shown once the panel follows (see revealPending); in
   * the background (Ctrl/⌘+click), a new tab behind this one, the search staying open.
   */
  private async openResult({ kind, item }: ISearchEntry, background: boolean): Promise<void> {
    const url = item.scope === 'site' ? homeOf(item.key) : item.key;
    if (background) {
      const opened = await runAction(translate('error_open_page'), async () => {
        await chromeApiService.openInBackgroundTab(url);
        return true;
      });
      if (opened) announce(translate('announce_opened_new_tab', shortPath(item.scope === 'site' ? item.key : `${hostOf(item.key) ?? ''}${pageLabelOf(item.key)}`)));
      return;
    }
    if (this._keys && this._keys[item.scope] === item.key) {
      this._reveal = null;
      await this.reveal(item.scope, kind, item);
      return;
    }
    this._reveal = { scope: item.scope, key: item.key, kind, item, until: Date.now() + REVEAL_WAIT };
    this.openScreen(null, this._screen === 'calendar' ? CALENDAR_TOGGLE : SEARCH_TOGGLE);
    const opened = await runAction(translate('error_open_page'), async () => {
      await chromeApiService.openInActiveTab(url);
      return true;
    });
    if (!opened) this._reveal = null;
  }

  // The item's tab, and the focus on it (its Edit button, else what it has), briefly highlighted.
  private async reveal(scope: NoteScope, kind: ScopeContentKind, item: IScopeItem): Promise<void> {
    const todo = kind === 'todos' ? (item as ITodo) : null;
    if (todo?.done) await revealDoneGroup();
    if (this.isDestroyed) return;
    const card = byData(kind === 'notes' ? 'note-id' : 'todo-id', item.id);
    const controls = kind === 'notes'
      ? ['.note-item__edit', '.note-item__handle']
      : todo?.done ? ['.todo-item__undone', '.todo-item__handle'] : ['.todo-item__edit', '.todo-item__handle'];
    this._scope = scope;
    if (this._kind !== kind) {
      this._kind = kind;
      void runAction(translate('error_save_setting'), () => settingsService.setContentKind(kind));
    }
    this._screen = null;
    requestFocus(...controls.map((control) => `${card} ${control}`), `#kind-tab-${kind}`);
    this.refresh();
    if (this._sitePages === null && scope === 'site') void this.loadSitePages();
    flashItem(card);
  }

  // Once the active tab's lists are loaded: the result opened there, if it's that page or site.
  private revealPending(): void {
    const pending = this._reveal;
    if (!pending || !this._keys) return;
    if (Date.now() > pending.until) {
      this._reveal = null;
      return;
    }
    if (this._keys[pending.scope] !== pending.key) return;
    this._reveal = null;
    void this.reveal(pending.scope, pending.kind, pending.item);
  }

  private async load(): Promise<void> {
    const keys = this._keys;
    const loadId = ++this._loadId;
    if (!keys) return;

    let content: ScopedContent;
    try {
      content = await scopeStoreService.load(keys);
    } catch (error) {
      if (loadId !== this._loadId) return;
      // What was shown stays (or empty lists), rather than a panel stuck loading.
      notifierService.error(failureMessage(translate('error_load_notes'), error));
      content = this._content ?? EMPTY_CONTENT;
    }
    if (loadId !== this._loadId || this.isDestroyed) return;
    this._content = content;
    this._pageLoading = false;
    this.refresh();
    this.revealPending();
  }

  // Only on the "This site" tab: it reads every note and to-do of the storage area.
  private async loadSitePages(): Promise<void> {
    const keys = this._keys;
    const loadId = ++this._sitePagesLoadId;
    if (!keys || this._scope !== 'site') return;

    let pages: ISitePage[];
    try {
      pages = await scopeStoreService.listSitePages(keys.site);
    } catch (error) {
      if (loadId !== this._sitePagesLoadId) return;
      notifierService.error(failureMessage(translate('error_list_site_pages'), error));
      pages = this._sitePages ?? [];
    }
    if (loadId !== this._sitePagesLoadId) return;
    this._sitePages = pages;
    this.refresh();
  }

  private refresh(): void {
    if (this.isDestroyed) return;
    const own = this.ownFocusSelector();
    renderKeepingFocus(this.element, own ? [own] : [], () => {
      this.config = this.view();
      this.render();
    });
  }

  // A selector for the focused element, if it's one of the controls rebuilt on every render.
  private ownFocusSelector(): string | null {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !this.element.contains(active)) return null;
    if (active.matches('[role="tab"][id]')) return `#${active.id}`;
    if (active.matches(SETTINGS_TOGGLE)) return SETTINGS_TOGGLE;
    if (active.matches(SEARCH_TOGGLE)) return SEARCH_TOGGLE;
    if (active.matches(CALENDAR_TOGGLE)) return CALENDAR_TOGGLE;
    return null;
  }

  private view(): ISidebarView {
    return {
      screen: this._screen,
      searchOpen: this._screen === 'search',
      calendarOpen: this._screen === 'calendar',
      settingsOpen: this._screen === 'settings' || this._screen === 'sites',
      available: this._keys !== null,
    };
  }

  // What the scope panel shows; null on a page that can't have notes.
  private panelState(): IScopePanelState | null {
    if (!this._keys) return null;
    return {
      keys: this._keys,
      scope: this._scope,
      kind: this._kind,
      content: this._content ?? EMPTY_CONTENT,
      loaded: this._content !== null && !(this._scope === 'page' && this._pageLoading),
      sitePages: this._sitePages,
    };
  }
}
