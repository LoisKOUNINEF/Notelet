import {
  html,
  nutinIf,
  raw,
  translate,
  translateHtml,
  type SafeHtml,
} from '../../../core/index.js';
import { requireElement } from '../../lib/dom.js';
import type { TextFormat } from '../../lib/plain-text.js';
import { altModifierKey } from '../../lib/platform.js';
import { runAction } from '../../lib/ui/actions.js';
import { StoredItemsSource } from '../../lib/ui/stored-items.js';
import { chromeApiService } from '../../services/chrome-api/chrome-api.service.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { BackupDataComponent } from '../backup-data/backup-data.component.js';
import { AppComponent } from '../base/app-component.js';
import { DeleteDataComponent } from '../delete-data/delete-data.component.js';
import { DownloadDataComponent } from '../download-data/download-data.component.js';
import { RadioSettingComponent, type IRadioSetting } from '../radio-setting/radio-setting.component.js';
import { RemindersSectionComponent } from '../reminders-section/reminders-section.component.js';
import { StorageSectionComponent } from '../storage-section/storage-section.component.js';
import { helpTopics } from './help-topics.js';

// The sections that fold behind their name, all folded when Settings opens. "Support Notelet" always shows.
const SECTION_TITLES = {
  storage: 'settings_storage_title',
  manage: 'settings_manage_title',
  backup: 'settings_backup_title',
  copy: 'settings_copy_title',
  appearance: 'settings_appearance_title',
  panel: 'settings_panel_title',
  reminders: 'settings_reminders_title',
  help: 'settings_help_title',
} satisfies Record<string, Nutin.MessageKey>;
export type SettingsSection = keyof typeof SECTION_TITLES;
const SECTIONS = Object.keys(SECTION_TITLES) as SettingsSection[];

interface ISettingsPanelView {
  open: Record<SettingsSection, boolean>;
  browser: BrowserName;
}

const templateFn = ({ open, browser }: ISettingsPanelView) => html`__TEMPLATE_PLACEHOLDER__`;

// A folding section: its name, a button that unfolds it, then `body` (see _toggleSection).
function section(id: SettingsSection, open: boolean, body: SafeHtml): SafeHtml {
  return html`
  <div class="settings-panel__section">
    <h3 class="settings-panel__subtitle">
      <button class="settings-panel__toggle" type="button" tabindex="0" aria-expanded="${open ? 'true' : 'false'}" aria-controls="settings-section-${id}" data-section="${id}" data-event="click:_toggleSection:@dataset:section">
        <span class="settings-panel__subtitle-text">${translate(SECTION_TITLES[id])}</span>
        <span class="settings-panel__chevron" aria-hidden="true"></span>
      </button>
    </h3>
    <div class="settings-panel__section-body" id="settings-section-${id}" ${nutinIf(!open, raw('hidden'))}>${body}</div>
  </div>`;
}

// Where the focus goes when the settings open, and back from "Manage by site".
export const SETTINGS_TITLE = '#settings-title';
export const MANAGE_SITES_BUTTON = '.settings-panel__manage-sites';

// "Support Notelet": opened in a new tab, nothing is sent from the extension.
const TIP_URL = 'https://ko-fi.com/loiskouninef';

const THEME_SETTING: IRadioSetting<ThemeName> = {
  name: 'theme',
  label: 'settings_theme',
  options: [
    { value: 'system', label: 'theme_system' },
    { value: 'light', label: 'theme_light' },
    { value: 'dark', label: 'theme_dark' },
  ],
  get: () => settingsService.theme,
  set: (theme) => settingsService.setTheme(theme),
  error: 'error_theme',
};

const TEXT_SIZE_SETTING: IRadioSetting<TextSize> = {
  name: 'text-size',
  label: 'settings_text_size',
  options: [
    { value: 'small', label: 'text_size_small' },
    { value: 'default', label: 'text_size_default' },
    { value: 'large', label: 'text_size_large' },
  ],
  get: () => settingsService.textSize,
  set: (size) => settingsService.setTextSize(size),
  error: 'error_text_size',
};

// "Format", of downloads and copied notes: .md or .txt (see lib/download-files.ts).
const FORMAT_SETTING: IRadioSetting<TextFormat> = {
  name: 'format',
  label: 'settings_format',
  hint: 'settings_format_hint',
  options: [
    { value: 'md', label: 'settings_format_md' },
    { value: 'txt', label: 'settings_format_txt' },
  ],
  get: () => settingsService.format,
  set: (format) => settingsService.setFormat(format),
  error: 'error_save_setting',
};

export interface ISettingsPanelOptions {
  // "Manage by site": the sidebar shows that page instead.
  onManageSites?: () => void;
  // The unfolded sections, updated as they're toggled: the caller keeps them across a recreate.
  openSections?: Set<SettingsSection>;
}

/**
 * The settings: folding sections, each made of its own components (storage, the notes' backup,
 * deletion and downloads, the radio settings, reminders), then the panel's options, Help and
 * "Support Notelet". Every stored note and to-do is read once per change for the sections that
 * count them (StoredItemsSource), and they wait while the notes move to another storage area.
 */
export class SettingsPanelComponent extends AppComponent<HTMLElement, ISettingsPanelView> {
  private readonly _onManageSites: () => void;
  private readonly _open: Set<SettingsSection>;
  private readonly _stored = new StoredItemsSource();

  constructor(
    mountTarget: HTMLElement,
    { onManageSites = () => {}, openSections = new Set<SettingsSection>() }: ISettingsPanelOptions = {},
  ) {
    super({ templateFn, mountTarget, config: SettingsPanelComponent.viewOf(openSections) });
    this._onManageSites = onManageSites;
    this._open = openSections;
    this._stored.start();
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    return [
      {
        selector: 'storage-section',
        factory: (el) => new StorageSectionComponent(el, { onBusy: (busy) => this._stored.setBlocked(busy) }),
        keep: 'storage',
      },
      { selector: 'delete-data', factory: (el) => new DeleteDataComponent(el, this._stored), keep: 'delete-data' },
      { selector: 'backup-data', factory: (el) => new BackupDataComponent(el, this._stored), keep: 'backup-data' },
      { selector: 'download-data', factory: (el) => new DownloadDataComponent(el, this._stored), keep: 'download-data' },
      { selector: 'format-setting', factory: (el) => new RadioSettingComponent(el, FORMAT_SETTING), keep: 'format' },
      { selector: 'theme-setting', factory: (el) => new RadioSettingComponent(el, THEME_SETTING), keep: 'theme' },
      { selector: 'text-size-setting', factory: (el) => new RadioSettingComponent(el, TEXT_SIZE_SETTING), keep: 'text-size' },
      { selector: 'reminders-section', factory: (el) => new RemindersSectionComponent(el), keep: 'reminders' },
    ];
  }

  protected override onBeforeDestroy(): void {
    this._stored.stop();
    super.onBeforeDestroy();
  }

  private static viewOf(open: Set<SettingsSection>): ISettingsPanelView {
    return {
      open: Object.fromEntries(SECTIONS.map((id) => [id, open.has(id)])) as Record<SettingsSection, boolean>,
      browser: chromeApiService.browser(),
    };
  }

  // Patched in place: the focus stays on the toggle, and the help questions opened stay open.
  protected _toggleSection(value: string): void {
    const id = SECTIONS.find((option) => option === value);
    if (!id) return;
    const open = !this._open.has(id);
    if (open) this._open.add(id);
    else this._open.delete(id);
    requireElement(this.element, `.settings-panel__toggle[data-section="${id}"]`).setAttribute('aria-expanded', String(open));
    requireElement(this.element, `#settings-section-${id}`).hidden = !open;
  }

  protected _manageSites(): void {
    this._onManageSites();
  }

  protected async _openChromeSettings(url: string): Promise<void> {
    await runAction(translate('error_open_chrome_settings'), () => chromeApiService.openTab(url));
  }

  protected async _openTip(): Promise<void> {
    await runAction(translate('error_open_tip'), () => chromeApiService.openTab(TIP_URL));
  }
}
