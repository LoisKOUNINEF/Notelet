import {
  html,
  // @ts-ignore : function used in HTML template
  raw,
} from '../../../core/index.js';
import { runAction } from '../../lib/actions.js';
import { downloadFile } from '../../lib/download.js';
import { failureMessage } from '../../lib/errors.js';
import { countsText, countsTotal } from '../../lib/counts.js';
import { plural, translate } from '../../lib/i18n.js';
import { renderKeepingFocus } from '../../lib/focus.js';
import { confirmService } from '../../services/confirm/confirm.service.js';
import { notifierService } from '../../services/notifier/notifier.service.js';
import { MAX_BACKUP_SIZE } from '../../services/scope-store/backup.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { InvalidBackupError } from '../../services/scope-store/store-errors.js';
import { AppComponent } from '../base/app-component.js';

interface IBackupDataView {
  // Exporting or importing, or the notes moving between storage areas: the buttons are disabled.
  busy: boolean;
}

// @ts-ignore : variable(s) used in HTML template
const templateFn = ({ busy }: IBackupDataView) => html`__TEMPLATE_PLACEHOLDER__`;

// The controls whose focus survives a re-render (busy or not), in fallback order.
const FOCUSABLE = ['.backup-data__export', '.backup-data__import'];

export class BackupDataComponent extends AppComponent<HTMLElement, IBackupDataView> {
  // Disabled from outside: the settings moving the notes to another storage area.
  private _blocked = false;
  private _working = false;
  private _download: typeof downloadFile = downloadFile;

  constructor(mountTarget: HTMLElement) {
    super({ templateFn, mountTarget, config: { busy: false } });
  }

  public update({ busy }: { busy: boolean }): void {
    if (busy === this._blocked) return;
    this._blocked = busy;
    this.refresh();
  }

  // @ts-ignore : function used in HTML template
  private async _export(): Promise<void> {
    await this.work(async () => {
      const backup = await runAction(translate('error_export'), () => scopeStoreService.exportAll());
      if (!backup) return;
      const lists = Object.entries(backup.lists);
      const counted = (kind: ScopeContentKind) => lists.filter(([key]) => key.startsWith(`${kind}:`)).reduce((sum, [, items]) => sum + items.length, 0);
      const counts = { notes: counted('notes'), todos: counted('todos') };
      if (counts.notes + counts.todos === 0) {
        notifierService.info(translate('export_nothing'));
        return;
      }
      this._download(`notelet-${localDate(new Date())}.json`, JSON.stringify(backup, null, 2), 'application/json');
      notifierService.success(plural('toast_exported', countsTotal(counts), countsText(counts)));
    });
  }

  // The visible button opens the file picker: a styled <input type="file"> reads poorly.
  // @ts-ignore : function used in HTML template
  private _pickFile(): void {
    this.element.querySelector<HTMLInputElement>('.backup-data__file')?.click();
  }

  // @ts-ignore : function used in HTML template
  private async _import(input: HTMLInputElement): Promise<void> {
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

  // Runs `task` with the buttons disabled, once at a time.
  private async work(task: () => Promise<void>): Promise<void> {
    if (this._working || this._blocked) return;
    this._working = true;
    this.refresh();
    try {
      await task();
    } finally {
      this._working = false;
      this.refresh();
    }
  }

  private refresh(): void {
    renderKeepingFocus(this.element, FOCUSABLE, () => this.rerender({ busy: this._working || this._blocked }));
  }
}

// In the user's time zone.
function localDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
