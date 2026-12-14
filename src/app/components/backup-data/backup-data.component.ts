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
import { downloadFile, downloadWithToast } from '../../lib/download.js';
import { failureMessage } from '../../lib/errors.js';
import { everythingZip, localDate } from '../../lib/file-names.js';
import { countsText, countsTotal } from '../../lib/counts.js';
import { renderKeepingFocus } from '../../lib/focus.js';
import { removeOverlays } from '../../lib/overlays.js';
import { confirmService } from '../../services/confirm/confirm.service.js';
import { notifierService } from '../../services/notifier/notifier.service.js';
import { MAX_BACKUP_SIZE } from '../../services/scope-store/backup.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { InvalidBackupError } from '../../services/scope-store/store-errors.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { AppComponent } from '../base/app-component.js';

interface IBackupDataView {
  // Exporting or importing, or the notes moving between storage areas: the buttons are disabled.
  busy: boolean;
  // Counting the notes and to-dos: Export and Download everything are disabled.
  loading: boolean;
  // None stored: Export and Download everything are aria-disabled (still focusable), their
  // tooltips say why, as Delete everything's (see delete-data).
  nothing: string | null;
}

// @ts-ignore : variable(s) used in HTML template
const templateFn = ({ busy, loading, nothing }: IBackupDataView) => html`__TEMPLATE_PLACEHOLDER__`;

// The controls whose focus survives a re-render (busy or not), in fallback order.
const FOCUSABLE = ['.backup-data__export', '.backup-data__import', '.backup-data__download-zip'];

export class BackupDataComponent extends AppComponent<HTMLElement, IBackupDataView> {
  // Disabled from outside: the settings moving the notes to another storage area.
  private _blocked = false;
  private _working = false;
  private _download: typeof downloadFile = downloadFile;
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
    removeOverlays(this.element, '.backup-data__overlays');
    super.onBeforeRender();
  }

  protected override onBeforeDestroy(): void {
    removeOverlays(this.element, '.backup-data__overlays');
    super.onBeforeDestroy();
  }

  public update({ busy }: { busy: boolean }): void {
    if (busy === this._blocked) return;
    this._blocked = busy;
    this.refresh();
  }

  // @ts-ignore : function used in HTML template
  private async _export(): Promise<void> {
    if (this.config.nothing) return;
    await this.work(async () => {
      const backup = await runAction(translate('error_export'), () => scopeStoreService.exportAll());
      if (!backup) return;
      const lists = Object.entries(backup.lists);
      const counted = (kind: ScopeContentKind) => lists.filter(([key]) => key.startsWith(`${kind}:`)).reduce((sum, [, items]) => sum + items.length, 0);
      const counts = { notes: counted('notes'), todos: counted('todos') };
      // Deleted meanwhile, in another window: nothing to save.
      if (counts.notes + counts.todos === 0) return;
      this._download(`notelet-${localDate(new Date())}.json`, JSON.stringify(backup, null, 2), 'application/json');
      notifierService.success(plural('toast_exported', countsTotal(counts), countsText(counts)));
    });
  }

  // "Download everything (.zip)": every site's notes and to-dos as files, a folder per site, in
  // the Format setting (see everythingZip). Not a backup: only Export's file can be imported.
  // @ts-ignore : function used in HTML template
  private async _downloadZip(): Promise<void> {
    if (this.config.nothing) return;
    await this.work(async () => {
      const sites = await runAction(translate('error_download'), () => scopeStoreService.listAllSiteLists());
      if (!sites) return;
      const counts = { notes: 0, todos: 0 };
      for (const lists of sites.values()) for (const list of lists) counts[list.kind] += list.items.length;
      if (countsTotal(counts) === 0) return;
      const file = everythingZip(sites, settingsService.format);
      await downloadWithToast(file, plural('toast_everything_downloading', sites.size, countsText(counts), file.name));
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
    renderKeepingFocus(this.element, FOCUSABLE, () => this.rerender({
      busy: this._working || this._blocked,
      loading: this._loading,
      nothing: this._count === 0 ? translate('backup_nothing') : null,
    }));
  }
}
