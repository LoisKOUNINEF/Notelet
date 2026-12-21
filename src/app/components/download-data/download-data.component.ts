import {
  html,
  nutinIf,
  plural,
  raw,
  translate,
} from '../../../core/index.js';
import { countsOfLists, countsText, countsTotal } from '../../lib/counts.js';
import { everythingFile, everythingZip } from '../../lib/download-files.js';
import { runAction } from '../../lib/ui/actions.js';
import { downloadWithToast } from '../../lib/ui/download.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { settingsService } from '../../services/settings/settings.service.js';
import type { StoredItemsSource } from '../../lib/ui/stored-items.js';
import { DataSectionComponent } from '../base/data-section.js';

interface IDownloadDataView {
  // Downloading, or the notes moving between storage areas: the buttons are disabled.
  busy: boolean;
  // Counting the notes and to-dos: the buttons are disabled.
  loading: boolean;
  // None stored: the buttons are aria-disabled (still focusable), their tooltips say why, as
  // Export's and Delete everything's.
  nothing: string | null;
}

const templateFn = ({ busy, loading, nothing }: IDownloadDataView) => html`__TEMPLATE_PLACEHOLDER__`;

/**
 * Settings' "Copy and download": every site's notes and to-dos to read elsewhere, in the Format
 * setting, as one file (see everythingFile) or as one file each in a ZIP, a folder per site (see
 * everythingZip). A readable copy, not a backup: only Backup's export can be imported.
 */
export class DownloadDataComponent extends DataSectionComponent<IDownloadDataView> {
  constructor(mountTarget: HTMLElement, source: StoredItemsSource) {
    super(mountTarget, templateFn, { busy: false, loading: true, nothing: null }, source, {
      overlays: '.download-data__overlays',
      focusable: ['.download-data__file', '.download-data__zip'],
    });
    this.config = this.view();
  }

  protected async _downloadFile(): Promise<void> {
    await this.download('file');
  }

  protected async _downloadZip(): Promise<void> {
    await this.download('zip');
  }

  // Read when pressed: the counts in the toast are what the file holds.
  private async download(as: 'file' | 'zip'): Promise<void> {
    if (this.config.nothing) return;
    await this.work(async () => {
      const sites = await runAction(translate('error_download'), () => scopeStoreService.listAllSiteLists());
      if (!sites) return;
      const counts = countsOfLists([...sites.values()].flat());
      // Deleted meanwhile, in another window: nothing to save.
      if (countsTotal(counts) === 0) return;
      const file = (as === 'file' ? everythingFile : everythingZip)(sites, settingsService.format);
      await downloadWithToast(file, plural('toast_everything_downloading', sites.size, countsText(counts), file.name));
    });
  }

  protected view(): IDownloadDataView {
    return {
      busy: this.busy,
      loading: this.stored.loading,
      nothing: this.nothingStored ? translate('backup_nothing') : null,
    };
  }
}
