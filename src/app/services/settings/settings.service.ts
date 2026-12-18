import { AppEventBus, Service } from '../../../core/index.js';
import type { TextFormat } from '../../lib/plain-text.js';
import { settingKey, SETTINGS_STORAGE_AREA } from '../../lib/setting-keys.js';
import { chromeApiService } from '../chrome-api/chrome-api.service.js';

interface ISettings {
  storageArea: StorageAreaName;
  // Whether the to-dos' "Done (n)" group is open, for every page.
  doneExpanded: boolean;
  // The To-dos / Notes tab last picked, shown when the panel opens.
  contentKind: ScopeContentKind;
  // The order last picked in "Manage by site".
  sitesOrder: SitesOrder;
  // "Appearance": follow the device, or always light or dark.
  theme: ThemeName;
  // "Text size": the notes' and to-dos' text, smaller or larger (see services/appearance).
  textSize: TextSize;
  // "Format": of every download, and of notes copied to the clipboard (.txt: without their
  // Markdown marks, see lib/plain-text.ts). Stored under its 1.1.0 name, when it was only the
  // ZIPs' format, so the choice made then carries over.
  zipFormat: TextFormat;
  // "Reminders": the overdue to-dos are listed when the panel opens (see OverdueDialogComponent).
  remindersEnabled: boolean;
  // The reminder also lists the open to-dos due today.
  remindTodayEnabled: boolean;
  // "Remind me in…": the overdue reminder waits until then.
  snoozedUntil: Timestamp;
}

export type SettingName = keyof ISettings;

// Settings always live on this device, each its own storage item (see lib/setting-keys.ts).
const SETTINGS_AREA: StorageAreaName = SETTINGS_STORAGE_AREA;
const DEFAULTS: ISettings = { storageArea: 'local', doneExpanded: false, contentKind: 'notes', sitesOrder: 'recent', theme: 'system', textSize: 'default', zipFormat: 'md', remindersEnabled: true, remindTodayEnabled: true, snoozedUntil: 0 };
const NAMES = Object.keys(DEFAULTS) as SettingName[];

// What each setting may hold: anything else stored (a hand edit, an older version) is ignored.
const VALID: { [N in SettingName]: (value: unknown) => value is ISettings[N] } = {
  storageArea: (value): value is StorageAreaName => value === 'local' || value === 'sync',
  doneExpanded: (value): value is boolean => typeof value === 'boolean',
  contentKind: (value): value is ScopeContentKind => value === 'notes' || value === 'todos',
  sitesOrder: (value): value is SitesOrder => value === 'recent' || value === 'oldest' || value === 'az' || value === 'za',
  theme: (value): value is ThemeName => value === 'system' || value === 'light' || value === 'dark',
  textSize: (value): value is TextSize => value === 'small' || value === 'default' || value === 'large',
  zipFormat: (value): value is TextFormat => value === 'md' || value === 'txt',
  remindersEnabled: (value): value is boolean => typeof value === 'boolean',
  remindTodayEnabled: (value): value is boolean => typeof value === 'boolean',
  snoozedUntil: (value): value is Timestamp => typeof value === 'number' && Number.isFinite(value) && value >= 0,
};

export class SettingsService extends Service<SettingsService> {
  private _settings: ISettings = { ...DEFAULTS };
  private _loaded = false;
  // Saves run one at a time, in the order they were asked.
  private _queue: Promise<unknown> = Promise.resolve();

  constructor() {
    super();
  }

  public get loaded(): boolean {
    return this._loaded;
  }

  public get storageArea(): StorageAreaName {
    return this._settings.storageArea;
  }

  public get doneExpanded(): boolean {
    return this._settings.doneExpanded;
  }

  public get contentKind(): ScopeContentKind {
    return this._settings.contentKind;
  }

  public get sitesOrder(): SitesOrder {
    return this._settings.sitesOrder;
  }

  public get theme(): ThemeName {
    return this._settings.theme;
  }

  public get textSize(): TextSize {
    return this._settings.textSize;
  }

  public get format(): TextFormat {
    return this._settings.zipFormat;
  }

  public get remindersEnabled(): boolean {
    return this._settings.remindersEnabled;
  }

  public get remindTodayEnabled(): boolean {
    return this._settings.remindTodayEnabled;
  }

  public get snoozedUntil(): Timestamp {
    return this._settings.snoozedUntil;
  }

  public async init(): Promise<void> {
    const stored = await chromeApiService.storageGet(SETTINGS_AREA, [...NAMES.map(storageKey), OLD_COPY_PLAIN_TEXT]);
    const settings = { ...DEFAULTS };
    for (const name of NAMES) {
      const value = valid(name, stored[storageKey(name)]);
      if (value !== undefined) assign(settings, name, value);
    }
    if (OLD_COPY_PLAIN_TEXT in stored) await migrateCopyPlainText(stored[OLD_COPY_PLAIN_TEXT] === true, settings);
    this._settings = settings;
    this._loaded = true;
    this.registerCleanup(() => { this._loaded = false; });

    // Another window's panel changed one.
    this.registerCleanup(chromeApiService.onStorageChanged((changes, area) => {
      if (area !== SETTINGS_AREA) return;
      const next = { ...this._settings };
      for (const name of NAMES) {
        const change = changes[storageKey(name)];
        if (!change) continue;
        assign(next, name, valid(name, change.newValue) ?? DEFAULTS[name]);
      }
      this.apply(next);
    }));
  }

  public setStorageArea(storageArea: StorageAreaName): Promise<void> {
    return this.save('storageArea', storageArea);
  }

  public setDoneExpanded(doneExpanded: boolean): Promise<void> {
    return this.save('doneExpanded', doneExpanded);
  }

  public setContentKind(contentKind: ScopeContentKind): Promise<void> {
    return this.save('contentKind', contentKind);
  }

  public setSitesOrder(sitesOrder: SitesOrder): Promise<void> {
    return this.save('sitesOrder', sitesOrder);
  }

  public setTheme(theme: ThemeName): Promise<void> {
    return this.save('theme', theme);
  }

  public setTextSize(textSize: TextSize): Promise<void> {
    return this.save('textSize', textSize);
  }

  public setFormat(format: TextFormat): Promise<void> {
    return this.save('zipFormat', format);
  }

  public setRemindersEnabled(enabled: boolean): Promise<void> {
    return this.save('remindersEnabled', enabled);
  }

  public setRemindTodayEnabled(enabled: boolean): Promise<void> {
    return this.save('remindTodayEnabled', enabled);
  }

  public setSnoozedUntil(until: Timestamp): Promise<void> {
    return this.save('snoozedUntil', until);
  }

  private save<N extends SettingName>(name: N, value: ISettings[N]): Promise<void> {
    const result = this._queue.then(async () => {
      await chromeApiService.storageSet(SETTINGS_AREA, { [storageKey(name)]: value });
      this.apply({ ...this._settings, [name]: value });
    });
    // A failed save is reported to its caller, but doesn't block the next ones.
    this._queue = result.catch(() => undefined);
    return result;
  }

  // Emits only what changed.
  private apply(settings: ISettings): void {
    const changed = NAMES.filter((name) => settings[name] !== this._settings[name]);
    if (changed.length === 0) return;
    this._settings = settings;
    if (changed.includes('storageArea')) AppEventBus.emit('storage-area-changed', { area: settings.storageArea });
    AppEventBus.emit('settings-changed');
  }
}

// 1.1.0's "Copy notes as plain text", replaced by "Format" in 1.2.0.
const OLD_COPY_PLAIN_TEXT = settingKey('copyPlainText');

// Checked, it becomes Format .txt, so notes are still copied as plain text; then it's removed. A
// failed write leaves it stored: it's tried again on the next start.
async function migrateCopyPlainText(checked: boolean, settings: ISettings): Promise<void> {
  try {
    if (checked) {
      await chromeApiService.storageSet(SETTINGS_AREA, { [storageKey('zipFormat')]: 'txt' });
      settings.zipFormat = 'txt';
    }
    await chromeApiService.storageRemove(SETTINGS_AREA, [OLD_COPY_PLAIN_TEXT]);
  } catch {
    // Kept for the next start.
  }
}

// `value` if setting `name` can hold it, else undefined.
function valid<N extends SettingName>(name: N, value: unknown): ISettings[N] | undefined {
  const isValid: (value: unknown) => value is ISettings[N] = VALID[name];
  return isValid(value) ? value : undefined;
}

function assign<N extends SettingName>(settings: ISettings, name: N, value: ISettings[N]): void {
  settings[name] = value;
}

function storageKey(name: SettingName): string {
  return settingKey(name);
}

export const settingsService = SettingsService.getInstance();
