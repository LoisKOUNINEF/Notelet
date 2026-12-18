import {
  Component,
  html,
  nutinFor,
  nutinIf,
  raw,
  translate,
  type SafeHtml,
} from '../../../core/index.js';
import { applyRequestedFocus, renderKeepingFocus, requestFocus } from '../../lib/focus.js';
import { removeOverlays } from '../../lib/overlays.js';
import { runAction } from '../../lib/ui/actions.js';
import { activeTabService } from '../../services/active-tab/active-tab.service.js';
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
import { ResultRevealer } from './result-revealer.js';
import { EMPTY_CONTENT, ScopeContentLoader } from './scope-content-loader.js';

// What replaces the notes: the search, the calendar, the settings, or their "Manage by site" page.
type Screen = 'search' | 'calendar' | 'settings' | 'sites';

interface ISidebarView {
  screen: Screen | null;
  available: boolean;
}

type ToggleScreen = 'search' | 'calendar' | 'settings';

// A header button that opens a screen, and goes back to the notes from it.
interface IToggle {
  screen: ToggleScreen;
  // The screens it shows as open, its own included.
  opens: Screen[];
  label: Nutin.MessageKey;
  tooltip: () => string;
  // Where the focus goes once its screen opens.
  focus: string;
  // The SVG's content.
  icon: SafeHtml;
}

const BACK_ICON = raw('<path d="M19 12H5M12 19l-7-7 7-7"/>');

// In the header's order.
const TOGGLES: IToggle[] = [
  {
    screen: 'search',
    opens: ['search'],
    label: 'button_search',
    tooltip: () => translate('button_search_tooltip', '/'),
    focus: SEARCH_INPUT,
    icon: raw('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'),
  },
  {
    screen: 'calendar',
    opens: ['calendar'],
    label: 'button_calendar',
    tooltip: () => translate('button_calendar'),
    focus: CALENDAR_DAY,
    icon: raw('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>'),
  },
  {
    screen: 'settings',
    opens: ['settings', 'sites'],
    label: 'button_settings',
    tooltip: () => translate('button_settings'),
    focus: SETTINGS_TITLE,
    icon: raw('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>'),
  },
];

const TOGGLE_OF = Object.fromEntries(TOGGLES.map((toggle) => [toggle.screen, toggle])) as Record<ToggleScreen, IToggle>;

const isOpen = (toggle: IToggle, screen: Screen | null): boolean => screen !== null && toggle.opens.includes(screen);
const toggleSelector = (screen: ToggleScreen): string => `.sidebar__${screen}-toggle`;

const templateFn = ({ screen, available }: ISidebarView) => html`__TEMPLATE_PLACEHOLDER__`;


/**
 * The side panel's root: its header, then the active tab's notes and to-dos (ScopePanelComponent,
 * fed by a ScopeContentLoader), the page that can't have any, or one of the header's screens:
 * search, calendar, settings. Search and calendar results are opened by a ResultRevealer.
 */
export class SidebarComponent extends Component<HTMLElement, ISidebarView> {
  private _scope: NoteScope = 'page';
  private _kind: ScopeContentKind;
  private _screen: Screen | null = null;
  private _search: SearchPanelComponent | null = null;
  // The settings' unfolded sections: kept through "Manage by site", all folded again once Settings closes.
  private _settingsSections = new Set<SettingsSection>();
  private _panel: ScopePanelComponent | null = null;
  private readonly _loader: ScopeContentLoader;
  private readonly _revealer: ResultRevealer;

  constructor(mountTarget: string | HTMLElement) {
    super({ templateFn, mountTarget });
    this._kind = settingsService.contentKind;
    this._loader = new ScopeContentLoader(activeTabService.keys, {
      wantsSitePages: () => this._scope === 'site',
      onContent: () => {
        if (this.isDestroyed) return;
        this.refresh();
        this._revealer.revealPending();
      },
      onSitePages: () => this.refresh(),
    });
    this._revealer = new ResultRevealer({
      keys: () => this._loader.keys,
      isDestroyed: () => this.isDestroyed,
      show: (scope, kind, focus) => this.showItem(scope, kind, focus),
      leave: () => this.closeScreen(this._screen === 'calendar' ? 'calendar' : 'search'),
    });
    this.config = this.view();

    this.listen('active-scope-changed', ({ keys }) => {
      this._loader.follow(keys);
      this.refresh();
    });
    this.listen('scope-content-changed', ({ keys }) => this._loader.reload(keys));
    this.listen('storage-area-changed', () => this._loader.reload(null));
    // The To-dos / Notes tab picked in another window.
    this.listen('settings-changed', () => {
      if (settingsService.contentKind === this._kind) return;
      this._kind = settingsService.contentKind;
      this.refresh();
    });
    this._loader.start();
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
          onOpen: (entry, background) => void this._revealer.open(entry, background),
          onClose: () => this.closeScreen('search'),
        })),
        keep: 'search',
      },
      {
        selector: 'calendar-panel',
        factory: (el) => new CalendarPanelComponent(el, {
          onOpen: (entry, background) => void this._revealer.open(entry, background),
          onClose: () => this.closeScreen('calendar'),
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

  // The toggles' tooltips are overlays on <body> (see lib/overlays.ts).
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

  // A header toggle: its screen, or back to the notes from it (from "Manage by site" too).
  protected _toggle(screen: string): void {
    const toggle = TOGGLES.find((entry) => entry.screen === screen);
    if (!toggle) return;
    if (isOpen(toggle, this._screen)) this.closeScreen(toggle.screen);
    else this.openToggle(toggle.screen);
  }

  private openToggle(screen: ToggleScreen): void {
    // A result opened before no longer waits; the settings open folded.
    if (screen === 'search') this._revealer.clear();
    if (screen === 'settings') this._settingsSections = new Set();
    this.openScreen(screen, TOGGLE_OF[screen].focus);
  }

  // Back to the notes, the focus on the screen's toggle.
  private closeScreen(screen: ToggleScreen): void {
    this.openScreen(null, toggleSelector(screen));
  }

  private openScreen(screen: Screen | null, focus: string): void {
    this._screen = screen;
    requestFocus(focus);
    this.refresh();
  }

  private selectScope(scope: NoteScope): void {
    this._scope = scope;
    requestFocus(`#scope-tab-${scope}`);
    this.refresh();
    if (scope === 'site') this._loader.showSitePages();
  }

  // Shown at once; saved for the next time the panel opens.
  private async selectKind(kind: ScopeContentKind): Promise<void> {
    this._kind = kind;
    requestFocus(`#kind-tab-${kind}`);
    this.refresh();
    await runAction(translate('error_save_setting'), () => settingsService.setContentKind(kind));
  }

  // A result revealed: the notes, on its scope's and kind's tabs (the kind saved, as when picked).
  private showItem(scope: NoteScope, kind: ScopeContentKind, focus: string[]): void {
    this._scope = scope;
    if (this._kind !== kind) {
      this._kind = kind;
      void runAction(translate('error_save_setting'), () => settingsService.setContentKind(kind));
    }
    this._screen = null;
    requestFocus(...focus);
    this.refresh();
    if (scope === 'site') this._loader.showSitePages();
  }

  private onSlash(event: KeyboardEvent): void {
    if (event.key !== '/' || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    const target = event.target as Element | null;
    if (target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), dialog, [role="dialog"]')) return;
    event.preventDefault();
    if (this._screen === 'search') this._search?.focusField();
    else this.openToggle('search');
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
    return TOGGLES.map((toggle) => toggleSelector(toggle.screen)).find((selector) => active.matches(selector)) ?? null;
  }

  private view(): ISidebarView {
    return { screen: this._screen, available: this._loader.keys !== null };
  }

  // What the scope panel shows; null on a page that can't have notes.
  private panelState(): IScopePanelState | null {
    const { keys, content, pageLoading, sitePages } = this._loader;
    if (!keys) return null;
    return {
      keys,
      scope: this._scope,
      kind: this._kind,
      content: content ?? EMPTY_CONTENT,
      loaded: content !== null && !(this._scope === 'page' && pageLoading),
      sitePages,
    };
  }
}
