import {
  html,
  // @ts-ignore : function used in HTML template
  nutinIf,
  // @ts-ignore : function used in HTML template
  raw,
} from '../../../core/index.js';
import { runAction } from '../../lib/actions.js';
import { requireElement } from '../../lib/dom.js';
import { failureMessage } from '../../lib/errors.js';
import { altModifierKey, modifierKey } from '../../lib/platform.js';
import { chromeApiService } from '../../services/chrome-api/chrome-api.service.js';
import { notifierService } from '../../services/notifier/notifier.service.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { BackupDataComponent } from '../backup-data/backup-data.component.js';
import { AppComponent } from '../base/app-component.js';
import { DeleteDataComponent } from '../delete-data/delete-data.component.js';

interface IAreaOption {
  value: StorageAreaName;
  label: string;
  hint: string;
  checked: boolean;
}

interface IThemeOption {
  value: ThemeName;
  label: string;
  checked: boolean;
}

// The sections that fold behind their name, all folded when Settings opens. "Support Notelet" always shows.
const SECTIONS = ['storage', 'manage', 'backup', 'appearance', 'panel', 'help'] as const;
export type SettingsSection = (typeof SECTIONS)[number];

interface ISettingsPanelView {
  open: Record<SettingsSection, boolean>;
  areas: IAreaOption[];
  themes: IThemeOption[];
  busy: boolean;
  // The option picked but not applied yet.
  pending: StorageAreaName | null;
  browser: BrowserName;
  syncedWith: string;
}

// @ts-ignore : variable(s) used in HTML template
const templateFn = ({ open, areas, themes, busy, pending, browser, syncedWith }: ISettingsPanelView) => html`__TEMPLATE_PLACEHOLDER__`;

// Where the focus goes when the settings open, and back from "Manage by site".
export const SETTINGS_TITLE = '#settings-title';
export const MANAGE_SITES_BUTTON = '.settings-panel__manage-sites';

// "Support Notelet": opened in a new tab, nothing is sent from the extension.
const TIP_URL = 'https://ko-fi.com/loiskouninef';

const SYNCED_WITH: Record<BrowserName, string> = {
  chrome: 'your Chrome profile',
  firefox: 'your Firefox account',
};

const SYNC_HINT: Record<BrowserName, string> = {
  chrome: 'On every computer you sign in to. Up to about 100 KB of notes.',
  firefox: 'On every computer you sign in to, with Add-ons on in Firefox sync. Up to about 100 KB of notes.',
};

const AREA_VALUES: StorageAreaName[] = ['local', 'sync'];

const THEME_OPTIONS: Omit<IThemeOption, 'checked'>[] = [
  { value: 'system', label: 'Use device theme' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

function areaOptions(browser: BrowserName): Omit<IAreaOption, 'checked'>[] {
  return [
    { value: 'local', label: 'On this device', hint: 'Up to 10 MB of notes.' },
    { value: 'sync', label: `Synced with ${SYNCED_WITH[browser]}`, hint: SYNC_HINT[browser] },
  ];
}

function success(area: StorageAreaName): string {
  return area === 'local'
    ? 'Your notes are now kept on this device.'
    : `Your notes now sync with ${SYNCED_WITH[chromeApiService.browser()]}.`;
}

export interface ISettingsPanelOptions {
  // "Manage by site": the sidebar shows that page instead.
  onManageSites?: () => void;
  // The unfolded sections, updated as they're toggled: the caller keeps them across a recreate.
  openSections?: Set<SettingsSection>;
}

export class SettingsPanelComponent extends AppComponent<HTMLElement, ISettingsPanelView> {
  private _deleteData: DeleteDataComponent | null = null;
  private _backupData: BackupDataComponent | null = null;
  private _onManageSites: () => void;
  private _open: Set<SettingsSection>;

  constructor(
    mountTarget: HTMLElement,
    { onManageSites = () => {}, openSections = new Set<SettingsSection>() }: ISettingsPanelOptions = {},
  ) {
    super({ templateFn, mountTarget, config: SettingsPanelComponent.viewOf(false, null, openSections) });
    this._onManageSites = onManageSites;
    this._open = openSections;
    // Also follows a change made in another window.
    this.listen('storage-area-changed', () => this.setBusy(false));
    // A theme picked in another window (or a failed save): checked in place, so focus and open help stay.
    this.listen('settings-changed', () => this.showTheme(settingsService.theme));
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    return [
      { selector: 'delete-data', factory: (el) => (this._deleteData = new DeleteDataComponent(el)), keep: 'delete-data' },
      { selector: 'backup-data', factory: (el) => (this._backupData = new BackupDataComponent(el)), keep: 'backup-data' },
    ];
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    this._deleteData?.update({ busy: this.config.busy });
    this._backupData?.update({ busy: this.config.busy });
  }

  private static viewOf(busy: boolean, pending: StorageAreaName | null, open: Set<SettingsSection>): ISettingsPanelView {
    // While asking, the choice just made stays shown.
    const selected = pending ?? settingsService.storageArea;
    const browser = chromeApiService.browser();
    return {
      open: Object.fromEntries(SECTIONS.map((section) => [section, open.has(section)])) as Record<SettingsSection, boolean>,
      busy,
      pending,
      browser,
      syncedWith: SYNCED_WITH[browser],
      areas: areaOptions(browser).map((area) => ({ ...area, checked: area.value === selected })),
      themes: THEME_OPTIONS.map((theme) => ({ ...theme, checked: theme.value === settingsService.theme })),
    };
  }

  // @ts-ignore : function used in HTML template
  // Patched in place: the focus stays on the toggle, and the help questions opened stay open.
  private _toggleSection(value: string): void {
    const section = SECTIONS.find((option) => option === value);
    if (!section) return;
    const open = !this._open.has(section);
    if (open) this._open.add(section);
    else this._open.delete(section);
    requireElement(this.element, `.settings-panel__toggle[data-section="${section}"]`).setAttribute('aria-expanded', String(open));
    requireElement(this.element, `#settings-section-${section}`).hidden = !open;
  }

  // @ts-ignore : function used in HTML template
  private _setArea(value: string): void {
    const area = AREA_VALUES.find((option) => option === value);
    if (!area) return;
    this.rerender(SettingsPanelComponent.viewOf(false, area === settingsService.storageArea ? null : area, this._open));
    this.areaRadio(area).focus();
  }

  // @ts-ignore : function used in HTML template
  private async _setTheme(value: string): Promise<void> {
    const theme = THEME_OPTIONS.find((option) => option.value === value)?.value;
    if (!theme) return;
    await runAction('Couldn\'t change the appearance.', () => settingsService.setTheme(theme), {
      onError: () => { if (!this.isDestroyed) this.showTheme(settingsService.theme); },
    });
  }

  private showTheme(theme: ThemeName): void {
    for (const input of this.element.querySelectorAll<HTMLInputElement>('input[name="theme"]')) {
      input.checked = input.value === theme;
    }
  }

  // @ts-ignore : function used in HTML template
  private async _apply(): Promise<void> {
    if (this.config.pending) await this.migrate(this.config.pending);
  }

  // @ts-ignore : function used in HTML template
  private _cancel(): void {
    this.setBusy(false);
    this.areaRadio(settingsService.storageArea).focus();
  }

  private async migrate(area: StorageAreaName): Promise<void> {
    this.setBusy(true);
    try {
      await scopeStoreService.migrateTo(area);
      notifierService.success(success(area));
    } catch (error) {
      notifierService.error(failureMessage('Couldn\'t move your notes and to-dos.', error));
    } finally {
      // Back to the area actually in use, whether the move worked or not.
      this.setBusy(false);
      if (!this.isDestroyed) this.areaRadio(settingsService.storageArea).focus();
    }
  }

  // @ts-ignore : function used in HTML template
  private _manageSites(): void {
    this._onManageSites();
  }

  // @ts-ignore : function used in HTML template
  private async _openChromeSettings(url: string): Promise<void> {
    await runAction('Couldn\'t open Chrome\'s settings.', () => chromeApiService.openTab(url));
  }

  // @ts-ignore : function used in HTML template
  private async _openTip(): Promise<void> {
    await runAction('Couldn\'t open the tip page.', () => chromeApiService.openTab(TIP_URL));
  }

  private setBusy(busy: boolean): void {
    this.rerender(SettingsPanelComponent.viewOf(busy, null, this._open));
  }

  private areaRadio(area: StorageAreaName): HTMLInputElement {
    return requireElement(this.element, `input[name="storage-area"][value="${area}"]`);
  }
}
