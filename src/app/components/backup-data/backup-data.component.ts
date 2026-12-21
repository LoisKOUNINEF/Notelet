import {
  html,
  nutinIf,
  plural,
  raw,
  translate,
} from '../../../core/index.js';
import { countsOfKeyed, countsText, countsTotal } from '../../lib/counts.js';
import { backupFile } from '../../lib/download-files.js';
import { failureMessage } from '../../lib/errors.js';
import { runAction } from '../../lib/ui/actions.js';
import { saveFile } from '../../lib/ui/download.js';
import { confirmService } from '../../services/confirm/confirm.service.js';
import { notifierService } from '../../services/notifier/notifier.service.js';
import { MAX_BACKUP_SIZE } from '../../services/scope-store/backup.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { InvalidBackupError } from '../../services/scope-store/store-errors.js';
import type { StoredItemsSource } from '../../lib/ui/stored-items.js';
import { DataSectionComponent } from '../base/data-section.js';

interface IBackupDataView {
  // Exporting or importing, or the notes moving between storage areas: the buttons are disabled.
  busy: boolean;
  // Counting the notes and to-dos: Export is disabled.
  loading: boolean;
  // None stored: Export is aria-disabled (still focusable), its tooltip says why, as Delete
  // everything's (see delete-data). Import stays usable.
  nothing: string | null;
}

const templateFn = ({ busy, loading, nothing }: IBackupDataView) => html`__TEMPLATE_PLACEHOLDER__`;

/**
 * Settings' "Backup": every note and to-do exported as one file, which Import reads back (after
 * asking: it adds what isn't there yet). A failed count leaves the buttons usable.
 */
export class BackupDataComponent extends DataSectionComponent<IBackupDataView> {
  constructor(mountTarget: HTMLElement, source: StoredItemsSource) {
    super(mountTarget, templateFn, { busy: false, loading: true, nothing: null }, source, {
      overlays: '.backup-data__overlays',
      focusable: ['.backup-data__export', '.backup-data__import'],
    });
    this.config = this.view();
  }

  protected async _export(): Promise<void> {
    if (this.config.nothing) return;
    await this.work(async () => {
      const backup = await runAction(translate('error_export'), () => scopeStoreService.exportAll());
      if (!backup) return;
      const counts = countsOfKeyed(backup.lists);
      // Deleted meanwhile, in another window: nothing to save.
      if (countsTotal(counts) === 0) return;
      saveFile(backupFile(backup));
      notifierService.success(plural('toast_exported', countsTotal(counts), countsText(counts)));
    });
  }

  // The visible button opens the file picker: a styled <input type="file"> reads poorly.
  protected _pickFile(): void {
    this.element.querySelector<HTMLInputElement>('.backup-data__file')?.click();
  }

  protected async _import(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    // Picking the same file again must fire `change` again.
    input.value = '';
    if (!file) return;
    // Refused before it's read: a huge file would freeze the panel.
    if (file.size > MAX_BACKUP_SIZE) {
      notifierService.error(failureMessage(translate('error_import'), new InvalidBackupError(translate('error_backup_too_large'))));
      return;
    }

    const confirmed = await confirmService.ask({
      title: translate('import_title', file.name),
      message: translate('import_message'),
      confirmLabel: translate('button_import_confirm'),
    });
    if (!confirmed) return;

    await this.work(async () => {
      const imported = await runAction(translate('error_import'), async () => scopeStoreService.importAll(await file.text()));
      if (!imported) return;
      if (imported.notes + imported.todos === 0) notifierService.info(translate('import_nothing'));
      else notifierService.success(plural('toast_imported', countsTotal(imported), countsText(imported)));
    });
  }

  protected view(): IBackupDataView {
    return {
      busy: this.busy,
      loading: this.stored.loading,
      nothing: this.nothingStored ? translate('backup_nothing') : null,
    };
  }
}
