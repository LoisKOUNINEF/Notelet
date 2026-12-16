import {
  html,
  // @ts-ignore : function used in HTML template
  nutinIf,
  plural,
  // @ts-ignore : function used in HTML template
  raw,
  translate,
} from '../../../core/index.js';
import { runAction } from '../../lib/actions.js';
import { countsText, countsTotal } from '../../lib/counts.js';
import { downloadWithToast } from '../../lib/download.js';
import { everythingFile, everythingZip } from '../../lib/file-names.js';
import { renderKeepingFocus } from '../../lib/focus.js';
import { removeOverlays } from '../../lib/overlays.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { AppComponent } from '../base/app-component.js';

interface IDownloadDataView {
  // Downloading, or the notes moving between storage areas: the buttons are disabled.
  busy: boolean;
  // Counting the notes and to-dos: the buttons are disabled.
  loading: boolean;
  // None stored: the buttons are aria-disabled (still focusable), their tooltips say why, as
  // Export's and Delete everything's.
  nothing: string | null;
}

// @ts-ignore : variable(s) used in HTML template
const templateFn = ({ busy, loading, nothing }: IDownloadDataView) => html`__TEMPLATE_PLACEHOLDER__`;

// The controls whose focus survives a re-render, in fallback order.
const FOCUSABLE = ['.download-data__file', '.download-data__zip'];

/**
 * Settings' "Copy and download": every site's notes and to-dos to read elsewhere, in the Format
 * setting, as one file (see everythingFile) or as one file each in a ZIP, a folder per site (see
 * everythingZip). A readable copy, not a backup: only Backup's export can be imported.
 */
export class DownloadDataComponent extends AppComponent<HTMLElement, IDownloadDataView> {
  // Disabled from outside: the settings moving the notes to another storage area.
  private _blocked = false;
  private _working = false;
  // How many notes and to-dos are stored; null while counting, and after a failed count (the
  // buttons then stay usable: Delete everything already reports it).
  private _count: number | null = null;
  private _loading = true;
  // Only the latest count is shown.
  private _loadId = 0;

  constructor(mountTarget: HTMLElement) {
    super({ templateFn, mountTarget, config: { busy: false, loading: true, nothing: null } });
    this.listen('scope-content-changed', () => void this.load());
    this.listen('storage-area-changed', () => void this.load());
    void this.load();
  }

  public update({ busy }: { busy: boolean }): void {
    if (busy === this._blocked) return;
    this._blocked = busy;
    this.refresh();
  }

  private async load(): Promise<void> {
    const loadId = ++this._loadId;
    let count: number | null = null;
    try {
      count = (await scopeStoreService.listEverything()).length;
    } catch {
      // Unknown: the buttons stay usable.
    }
    if (loadId !== this._loadId || this.isDestroyed) return;
    this._count = count;
    this._loading = false;
    this.refresh();
  }

  // The "nothing yet" tooltips are overlays on <body> (see lib/overlays.ts).
  protected override onBeforeRender(): void {
    removeOverlays(this.element, '.download-data__overlays');
    super.onBeforeRender();
  }

  protected override onBeforeDestroy(): void {
    removeOverlays(this.element, '.download-data__overlays');
    super.onBeforeDestroy();
  }

  // @ts-ignore : function used in HTML template
  private async _downloadFile(): Promise<void> {
    await this.download('file');
  }

  // @ts-ignore : function used in HTML template
  private async _downloadZip(): Promise<void> {
    await this.download('zip');
  }

  // Read when pressed: the counts in the toast are what the file holds.
  private async download(as: 'file' | 'zip'): Promise<void> {
    if (this.config.nothing || this._working || this._blocked) return;
    this._working = true;
    this.refresh();
    try {
      const sites = await runAction(translate('error_download'), () => scopeStoreService.listAllSiteLists());
      if (!sites) return;
      const counts = { notes: 0, todos: 0 };
      for (const lists of sites.values()) for (const list of lists) counts[list.kind] += list.items.length;
      // Deleted meanwhile, in another window: nothing to save.
      if (countsTotal(counts) === 0) return;
      const file = (as === 'file' ? everythingFile : everythingZip)(sites, settingsService.format);
      await downloadWithToast(file, plural('toast_everything_downloading', sites.size, countsText(counts), file.name));
    } finally {
      this._working = false;
      if (!this.isDestroyed) this.refresh();
    }
  }

  // Re-renders, keeping keyboard focus on the button that had it.
  private refresh(): void {
    renderKeepingFocus(this.element, FOCUSABLE, () => this.rerender({
      busy: this._working || this._blocked,
      loading: this._loading,
      nothing: this._count === 0 ? translate('backup_nothing') : null,
    }));
  }
}
