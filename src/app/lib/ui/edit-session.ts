import { translate } from '../../../core/index.js';
import { announce } from 'a11y-elements/core';
import { draftsService } from '../../services/drafts/drafts.service.js';
import { requireElement, type ListenerEntry } from '../dom.js';
import { formKeys, outsideClick } from '../form-keys.js';
import { runAction } from './actions.js';

export interface IEditSessionConfig {
  kind: 'note' | 'todo';
  // The item's id: its draft's.
  id: string;
  // The editor opened from a draft: "restored" is announced once.
  restored: boolean;
  // What's typed as a draft: null when it's unchanged, undefined before the editor is rendered.
  draft: () => unknown;
}

/**
 * What a note's or a to-do's editor does around its fields: the edit kept as a draft when the
 * editor goes away or the panel closes (see keepDraftsOf), unless the item closed it (saved or
 * cancelled); its keys and outside click (see listen); "restored" announced once.
 */
export class EditSession {
  private readonly _config: IEditSessionConfig;
  private readonly _stopKeeping: () => void;
  private _closed = false;
  private _announced = false;

  constructor(config: IEditSessionConfig) {
    this._config = config;
    this._stopKeeping = draftsService.keepDraftsOf(() => this.saveDraft());
  }

  // Saved or cancelled: there's nothing to keep, and nothing more to submit.
  public get closed(): boolean {
    return this._closed;
  }

  // The item closes the editor itself (save, cancel): its draft goes.
  public close(): void {
    this._closed = true;
    draftsService.setEdit(this._config.kind, this._config.id, null);
  }

  // A save that failed: the edit is still open, and kept if the editor goes away.
  public reopen(): void {
    this._closed = false;
  }

  // The edit as a draft (none once unchanged), unless closed or not rendered yet.
  public saveDraft(): void {
    if (this._closed) return;
    const draft = this._config.draft();
    if (draft !== undefined) draftsService.setEdit(this._config.kind, this._config.id, draft);
  }

  /**
   * After each render: Ctrl/Cmd+Enter saves and Escape cancels from anywhere in the editor's form,
   * buttons included; a click elsewhere in the panel saves too (`onOutside`, see outsideClick).
   * The listeners, for the editor's `eventListeners`.
   */
  public listen(editor: HTMLElement, { onEscape, onOutside }: { onEscape: () => void; onOutside: () => void }): ListenerEntry[] {
    if (this._config.restored && !this._announced) {
      this._announced = true;
      announce(translate('editor_restored'));
    }
    return [
      ...formKeys(requireElement<HTMLFormElement>(editor, 'form'), { onEscape }),
      ...outsideClick(editor, onOutside),
    ];
  }

  // The editor going away: what's typed is kept, unless closed.
  public end(): void {
    this._stopKeeping();
    this.saveDraft();
  }
}

// What an item hands saveEdit(): its editor, and how it leaves edit mode.
export interface IEditedItem {
  editor: { close(): void; reopen(): void } | null;
  // Back to view mode, the focus left where it is (after an outside click).
  close: () => void;
  // Back to view mode, the focus on the item's Edit button.
  cancel: () => void;
}

/**
 * An item's editor submitted (from a click outside it with `outside`): an unchanged edit just
 * closes it. Else the editor closes, no draft kept (the saved item comes back as a new one, in
 * view mode), the save runs, focus on `focus` unless `outside`; a failed one reopens it.
 */
export async function saveEdit(item: IEditedItem, { unchanged, outside, failure, save, focus }: {
  unchanged: boolean;
  outside: boolean;
  failure: string;
  save: () => Promise<unknown>;
  focus: string[];
}): Promise<void> {
  if (unchanged) {
    if (outside) item.close();
    else item.cancel();
    return;
  }
  const { editor } = item;
  editor?.close();
  await runAction(failure, save, { focus: outside ? undefined : focus, onError: () => editor?.reopen() });
}
