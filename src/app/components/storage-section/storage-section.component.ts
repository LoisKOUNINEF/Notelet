import {
  html,
  nutinFor,
  nutinIf,
  raw,
  translate,
} from '../../../core/index.js';
import { requireElement } from '../../lib/dom.js';
import { failureMessage } from '../../lib/errors.js';
import { renderKeepingFocus } from '../../lib/focus.js';
import { chromeApiService } from '../../services/chrome-api/chrome-api.service.js';
import { notifierService } from '../../services/notifier/notifier.service.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { AppComponent } from '../base/app-component.js';

export interface IStorageSectionOptions {
  // The notes start or stop moving: what else acts on them waits meanwhile.
  onBusy: (busy: boolean) => void;
}

interface IAreaOption {
  value: StorageAreaName;
  label: string;
  hint: string;
  checked: boolean;
}

interface IStorageSectionView {
  areas: IAreaOption[];
  // Moving the notes: the choice is disabled.
  busy: boolean;
  // The option picked but not applied yet.
  pending: StorageAreaName | null;
  // What turning sync on does, asked before it's applied.
  syncConfirm: string;
}

const templateFn = ({ areas, busy, pending, syncConfirm }: IStorageSectionView) => html`__TEMPLATE_PLACEHOLDER__`;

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

// The controls whose focus survives a re-render, in fallback order.
const FOCUSABLE = [...AREA_VALUES.map((area) => `input[name="storage-area"][value="${area}"]`), '.settings-panel__confirm-cancel'];

/**
 * Settings' "Where to keep your notes": this device, or the browser's sync. An option picked is
 * only previewed, with what it does, until it's applied (or cancelled); then every note and to-do
 * moves there, the choice disabled meanwhile. A change made in another window is shown in place.
 */
export class StorageSectionComponent extends AppComponent<HTMLElement, IStorageSectionView> {
  private readonly _options: IStorageSectionOptions;
  private _busy = false;
  private _pending: StorageAreaName | null = null;

  constructor(mountTarget: HTMLElement, options: IStorageSectionOptions) {
    super({ templateFn, mountTarget, config: StorageSectionComponent.viewOf(false, null) });
    this._options = options;
    // Also follows a move made in another window.
    this.listen('storage-area-changed', () => {
      if (this._busy || this._pending) this.setState(false, null);
      else this.showArea();
    });
  }

  private static viewOf(busy: boolean, pending: StorageAreaName | null): IStorageSectionView {
    // While asking, the choice just made stays shown.
    const selected = pending ?? settingsService.storageArea;
    const browser = chromeApiService.browser();
    const areas: Omit<IAreaOption, 'checked'>[] = [
      { value: 'local', label: translate('settings_storage_local'), hint: translate('settings_storage_local_hint') },
      { value: 'sync', label: translate(SYNC_MESSAGES[browser].label), hint: translate(SYNC_MESSAGES[browser].hint) },
    ];
    return {
      busy,
      pending,
      syncConfirm: translate(SYNC_MESSAGES[browser].confirm),
      areas: areas.map((area) => ({ ...area, checked: area.value === selected })),
    };
  }

  protected _setArea(value: string): void {
    const area = AREA_VALUES.find((option) => option === value);
    if (!area) return;
    this.setState(false, area === settingsService.storageArea ? null : area);
    this.areaRadio(area).focus();
  }

  protected async _apply(): Promise<void> {
    if (this._pending) await this.migrate(this._pending);
  }

  protected _cancel(): void {
    this.setState(false, null);
    this.areaRadio(settingsService.storageArea).focus();
  }

  private async migrate(area: StorageAreaName): Promise<void> {
    this.setState(true, null);
    try {
      await scopeStoreService.migrateTo(area);
      notifierService.success(translate(area === 'local' ? 'toast_storage_local' : SYNC_MESSAGES[chromeApiService.browser()].done));
    } catch (error) {
      notifierService.error(failureMessage(translate('error_storage_move'), error));
    } finally {
      // Back to the area actually in use, whether the move worked or not.
      this.setState(false, null);
      if (!this.isDestroyed) this.areaRadio(settingsService.storageArea).focus();
    }
  }

  // Re-rendered only when moving or previewing changed, keeping the focus where it was.
  private setState(busy: boolean, pending: StorageAreaName | null): void {
    const busyChanged = busy !== this._busy;
    if (!busyChanged && pending === this._pending) {
      this.showArea();
      return;
    }
    this._busy = busy;
    this._pending = pending;
    if (busyChanged) this._options.onBusy(busy);
    if (this.isDestroyed) return;
    renderKeepingFocus(this.element, FOCUSABLE, () => this.rerender(StorageSectionComponent.viewOf(busy, pending)));
  }

  // The area in use, checked in place.
  private showArea(): void {
    const selected = this._pending ?? settingsService.storageArea;
    for (const area of AREA_VALUES) this.areaRadio(area).checked = area === selected;
  }

  private areaRadio(area: StorageAreaName): HTMLInputElement {
    return requireElement(this.element, `input[name="storage-area"][value="${area}"]`);
  }
}
