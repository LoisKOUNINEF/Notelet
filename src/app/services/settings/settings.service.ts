import { AppEventBus, Service } from '../../../core/index.js';
import type { TextFormat } from '../../lib/plain-text.js';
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
  // "Text size": the notes' and to-dos' text, smaller or larger (see lib/text-size.ts).
  textSize: TextSize;
  // "Copy notes as plain text": Copy leaves out their Markdown marks (see lib/plain-text.ts).
  copyPlainText: boolean;
  // "Files in a ZIP download": the format of each file in "Download as separate files (.zip)".
  zipFormat: TextFormat;
}

type SettingName = keyof ISettings;

// Settings always live on this device: they say where the notes are.
const SETTINGS_AREA: StorageAreaName = 'local';
// Each setting is its own storage item (`settings:storageArea`...)
const KEY_PREFIX = 'settings:';
const DEFAULTS: ISettings = { storageArea: 'local', doneExpanded: false, contentKind: 'notes', sitesOrder: 'recent', theme: 'system', textSize: 'default', copyPlainText: false, zipFormat: 'md' };
const NAMES = Object.keys(DEFAULTS) as SettingName[];

// What each setting may hold: anything else stored (a hand edit, an older version) is ignored.
const VALID: { [N in SettingName]: (value: unknown) => value is ISettings[N] } = {
  storageArea: (value): value is StorageAreaName => value === 'local' || value === 'sync',
  doneExpanded: (value): value is boolean => typeof value === 'boolean',
  contentKind: (value): value is ScopeContentKind => value === 'notes' || value === 'todos',
  sitesOrder: (value): value is SitesOrder => value === 'recent' || value === 'oldest' || value === 'az' || value === 'za',
  theme: (value): value is ThemeName => value === 'system' || value === 'light' || value === 'dark',
  textSize: (value): value is TextSize => value === 'small' || value === 'default' || value === 'large',
  copyPlainText: (value): value is boolean => typeof value === 'boolean',
  zipFormat: (value): value is TextFormat => value === 'md' || value === 'txt',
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

  public get copyPlainText(): boolean {
    return this._settings.copyPlainText;
  }

  public get zipFormat(): TextFormat {
    return this._settings.zipFormat;
  }

  public async init(): Promise<void> {
    const stored = await chromeApiService.storageGet(SETTINGS_AREA, NAMES.map(storageKey));
    const settings = { ...DEFAULTS };
    for (const name of NAMES) {
      const value = valid(name, stored[storageKey(name)]);
      if (value !== undefined) assign(settings, name, value);
    }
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

  public setCopyPlainText(copyPlainText: boolean): Promise<void> {
    return this.save('copyPlainText', copyPlainText);
  }

  public setZipFormat(zipFormat: TextFormat): Promise<void> {
    return this.save('zipFormat', zipFormat);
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

// `value` if setting `name` can hold it, else undefined.
function valid<N extends SettingName>(name: N, value: unknown): ISettings[N] | undefined {
  const isValid: (value: unknown) => value is ISettings[N] = VALID[name];
  return isValid(value) ? value : undefined;
}

function assign<N extends SettingName>(settings: ISettings, name: N, value: ISettings[N]): void {
  settings[name] = value;
}

function storageKey(name: SettingName): string {
  return `${KEY_PREFIX}${name}`;
}

export const settingsService = SettingsService.getInstance();
