import {
  html,
  // @ts-ignore : function used in HTML template
  nutinFor,
  // @ts-ignore : function used in HTML template
  nutinIf,
  // @ts-ignore : function used in HTML template
  raw,
  translate,
  // @ts-ignore : function used in HTML template
  translateHtml,
} from '../../../core/index.js';
import { runAction } from '../../lib/actions.js';
import { requireElement } from '../../lib/dom.js';
import { failureMessage } from '../../lib/errors.js';
import {
  // @ts-ignore : function used in HTML template
  markdownCheatSheet,
} from '../../lib/markdown-help.js';
// @ts-ignore : function used in HTML template
import { formatShortcut } from '../../lib/format-keys.js';
import type { TextFormat } from '../../lib/plain-text.js';
import {
  // @ts-ignore : function used in HTML template
  altModifierKey,
  // @ts-ignore : function used in HTML template
  modifierKey,
} from '../../lib/platform.js';
import { chromeApiService } from '../../services/chrome-api/chrome-api.service.js';
import { notifierService } from '../../services/notifier/notifier.service.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { BackupDataComponent } from '../backup-data/backup-data.component.js';
import { AppComponent } from '../base/app-component.js';
import { DeleteDataComponent } from '../delete-data/delete-data.component.js';
import { DownloadDataComponent } from '../download-data/download-data.component.js';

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

interface ITextSizeOption {
  value: TextSize;
  label: string;
  checked: boolean;
}

// The sections that fold behind their name, all folded when Settings opens. "Support Notelet" always shows.
const SECTIONS = ['storage', 'manage', 'backup', 'copy', 'appearance', 'panel', 'reminders', 'help'] as const;
export type SettingsSection = (typeof SECTIONS)[number];

interface ISettingsPanelView {
  open: Record<SettingsSection, boolean>;
  areas: IAreaOption[];
  themes: IThemeOption[];
  textSizes: ITextSizeOption[];
  // "Format", of downloads and copied notes: .md or .txt (see lib/file-names.ts).
  formats: IFormatOption[];
  // "Show overdue to-dos when Notelet opens".
  reminders: boolean;
  // "Include to-dos due today" (off while the reminder is).
  remindToday: boolean;
  busy: boolean;
  // The option picked but not applied yet.
  pending: StorageAreaName | null;
  browser: BrowserName;
  // What turning sync on does, asked before it's applied.
  syncConfirm: string;
}

// @ts-ignore : variable(s) used in HTML template
const templateFn = ({ open, areas, themes, textSizes, formats, reminders, remindToday, busy, pending, browser, syncConfirm }: ISettingsPanelView) => html`__TEMPLATE_PLACEHOLDER__`;

// Where the focus goes when the settings open, and back from "Manage by site".
export const SETTINGS_TITLE = '#settings-title';
export const MANAGE_SITES_BUTTON = '.settings-panel__manage-sites';

// "Support Notelet": opened in a new tab, nothing is sent from the extension.
const TIP_URL = 'https://ko-fi.com/loiskouninef';

// Each sentence naming the browser's sync is its own message, for each browser.
const SYNC_MESSAGES: Record<BrowserName, Record<'label' | 'hint' | 'confirm' | 'done', Nutin.MessageKey>> = {
  chrome: {
    label: 'settings_storage_sync_chrome',
    hint: 'settings_storage_sync_hint_chrome',
    confirm: 'settings_storage_confirm_sync_chrome',
    done: 'toast_storage_sync_chrome',
  },
  firefox: {
    label: 'settings_storage_sync_firefox',
    hint: 'settings_storage_sync_hint_firefox',
    confirm: 'settings_storage_confirm_sync_firefox',
    done: 'toast_storage_sync_firefox',
  },
};

const AREA_VALUES: StorageAreaName[] = ['local', 'sync'];

const THEME_OPTIONS: { value: ThemeName; label: Nutin.MessageKey }[] = [
  { value: 'system', label: 'theme_system' },
  { value: 'light', label: 'theme_light' },
  { value: 'dark', label: 'theme_dark' },
];

const TEXT_SIZE_OPTIONS: { value: TextSize; label: Nutin.MessageKey }[] = [
  { value: 'small', label: 'text_size_small' },
  { value: 'default', label: 'text_size_default' },
  { value: 'large', label: 'text_size_large' },
];

interface IFormatOption {
  value: TextFormat;
  label: string;
  checked: boolean;
}

const FORMAT_OPTIONS: { value: TextFormat; label: Nutin.MessageKey }[] = [
  { value: 'md', label: 'settings_format_md' },
  { value: 'txt', label: 'settings_format_txt' },
];

function areaOptions(browser: BrowserName): Omit<IAreaOption, 'checked'>[] {
  return [
    { value: 'local', label: translate('settings_storage_local'), hint: translate('settings_storage_local_hint') },
    { value: 'sync', label: translate(SYNC_MESSAGES[browser].label), hint: translate(SYNC_MESSAGES[browser].hint) },
  ];
}

function success(area: StorageAreaName): string {
  return translate(area === 'local' ? 'toast_storage_local' : SYNC_MESSAGES[chromeApiService.browser()].done);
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
  private _downloadData: DownloadDataComponent | null = null;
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
    // A theme or option picked in another window (or a failed save): checked in place, so focus and open help stay.
    this.listen('settings-changed', () => {
      this.showTheme(settingsService.theme);
      this.showTextSize(settingsService.textSize);
      this.showFormat(settingsService.format);
      this.showReminders();
    });
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    return [
      { selector: 'delete-data', factory: (el) => (this._deleteData = new DeleteDataComponent(el)), keep: 'delete-data' },
      { selector: 'backup-data', factory: (el) => (this._backupData = new BackupDataComponent(el)), keep: 'backup-data' },
      { selector: 'download-data', factory: (el) => (this._downloadData = new DownloadDataComponent(el)), keep: 'download-data' },
    ];
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    this._deleteData?.update({ busy: this.config.busy });
    this._backupData?.update({ busy: this.config.busy });
    this._downloadData?.update({ busy: this.config.busy });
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
      syncConfirm: translate(SYNC_MESSAGES[browser].confirm),
      areas: areaOptions(browser).map((area) => ({ ...area, checked: area.value === selected })),
      themes: THEME_OPTIONS.map(({ value, label }) => ({ value, label: translate(label), checked: value === settingsService.theme })),
      textSizes: TEXT_SIZE_OPTIONS.map(({ value, label }) => ({ value, label: translate(label), checked: value === settingsService.textSize })),
      formats: FORMAT_OPTIONS.map(({ value, label }) => ({ value, label: translate(label), checked: value === settingsService.format })),
      reminders: settingsService.remindersEnabled,
      remindToday: settingsService.remindTodayEnabled,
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
    await runAction(translate('error_theme'), () => settingsService.setTheme(theme), {
      onError: () => { if (!this.isDestroyed) this.showTheme(settingsService.theme); },
    });
  }

  // @ts-ignore : function used in HTML template
  // Also turned off from the overdue reminder ("Don't show this again").
  private async _setReminders(enabled: boolean): Promise<void> {
    await runAction(translate('error_reminders'), () => settingsService.setRemindersEnabled(enabled), {
      onError: () => { if (!this.isDestroyed) this.showReminders(); },
    });
  }

  // @ts-ignore : function used in HTML template
  private async _setRemindToday(enabled: boolean): Promise<void> {
    await runAction(translate('error_reminders'), () => settingsService.setRemindTodayEnabled(enabled), {
      onError: () => { if (!this.isDestroyed) this.showReminders(); },
    });
  }

  // Both switches as saved; "Include to-dos due today" only applies while reminders are on.
  private showReminders(): void {
    const reminders = this.element.querySelector<HTMLInputElement>('.settings-panel__reminders');
    const today = this.element.querySelector<HTMLInputElement>('.settings-panel__reminders-today');
    if (reminders) reminders.checked = settingsService.remindersEnabled;
    if (today) {
      today.checked = settingsService.remindTodayEnabled;
      today.disabled = !settingsService.remindersEnabled;
    }
  }

  private showTheme(theme: ThemeName): void {
    for (const input of this.element.querySelectorAll<HTMLInputElement>('input[name="theme"]')) {
      input.checked = input.value === theme;
    }
  }

  // @ts-ignore : function used in HTML template
  private async _setTextSize(value: string): Promise<void> {
    const size = TEXT_SIZE_OPTIONS.find((option) => option.value === value)?.value;
    if (!size) return;
    await runAction(translate('error_text_size'), () => settingsService.setTextSize(size), {
      onError: () => { if (!this.isDestroyed) this.showTextSize(settingsService.textSize); },
    });
  }

  private showTextSize(size: TextSize): void {
    for (const input of this.element.querySelectorAll<HTMLInputElement>('input[name="text-size"]')) {
      input.checked = input.value === size;
    }
  }

  // @ts-ignore : function used in HTML template
  private async _setFormat(value: string): Promise<void> {
    const format = FORMAT_OPTIONS.find((option) => option.value === value)?.value;
    if (!format) return;
    await runAction(translate('error_save_setting'), () => settingsService.setFormat(format), {
      onError: () => { if (!this.isDestroyed) this.showFormat(settingsService.format); },
    });
  }

  private showFormat(format: TextFormat): void {
    for (const input of this.element.querySelectorAll<HTMLInputElement>('input[name="format"]')) {
      input.checked = input.value === format;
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
      notifierService.error(failureMessage(translate('error_storage_move'), error));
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
    await runAction(translate('error_open_chrome_settings'), () => chromeApiService.openTab(url));
  }

  // @ts-ignore : function used in HTML template
  private async _openTip(): Promise<void> {
    await runAction(translate('error_open_tip'), () => chromeApiService.openTab(TIP_URL));
  }

  private setBusy(busy: boolean): void {
    this.rerender(SettingsPanelComponent.viewOf(busy, null, this._open));
  }

  private areaRadio(area: StorageAreaName): HTMLInputElement {
    return requireElement(this.element, `input[name="storage-area"][value="${area}"]`);
  }
}
