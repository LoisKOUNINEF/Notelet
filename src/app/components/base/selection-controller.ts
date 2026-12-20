import { announce } from 'a11y-elements/core';
import { plural, translate } from '../../../core/index.js';
import type { ListenerEntry } from '../../lib/dom.js';
import type { ITextFile } from '../../lib/download-files.js';
import { requestFocus } from '../../lib/focus.js';
import type { TextFormat } from '../../lib/plain-text.js';
import { runUndoable, type IActionOptions } from '../../lib/ui/actions.js';
import { copyWithToast } from '../../lib/ui/clipboard.js';
import { downloadWithToast } from '../../lib/ui/download.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { countText, SelectionBarComponent } from '../selection-bar/selection-bar.component.js';
import { LIST_MESSAGES } from './list-messages.js';

// The footer's "Select" button, and each item's selection checkbox (see the items' templates).
export const SELECT_BUTTON = '[data-focus="select"]';
export const SELECT_BOX = '[data-select]';
// The selection bar's "⋯" and Delete: the focus goes back there when an action on the selection fails.
const MORE_BUTTON = '[data-focus="selection-more"]';
const DELETE_BUTTON = '[data-focus="selection-delete"]';

// What a list's items give the selection bar: Copy, Download and Download as separate files, for
// every kind; Move, unless `movable` says otherwise; and for to-dos, Mark as done and Set due date.
export interface ISelectionActions<T> {
  // What "Copy" puts on the clipboard (see lib/plain-text.ts).
  toText: (items: T[]) => string;
  // The file "Download" saves, and the ZIP of one file per item "Download as separate files" saves
  // (see lib/download-files.ts).
  toFile: (items: T[], format: TextFormat) => ITextFile;
  toZip: (items: T[]) => ITextFile;
  // Whether these can be moved (Move is disabled otherwise, with the list's moveBlockedHint).
  movable?: (items: T[]) => boolean;
  markDone?: {
    // Whether it applies to any of them (disabled otherwise).
    applies: (items: T[]) => boolean;
    // Before selecting stops ("Done" unfolds, to show them there).
    prepare?: () => Promise<void>;
    run: (items: T[], options: IActionOptions) => Promise<unknown>;
  };
  setDue?: {
    applies: (items: T[]) => boolean;
    // Whether "Remove date" is offered: some of them have one.
    removable: (items: T[]) => boolean;
    run: (items: T[], due: string | null, options: IActionOptions) => Promise<unknown>;
  };
}

// What the controller needs from its list.
export interface ISelectionHost<T> {
  kind: ScopeContentKind;
  scope: NoteScope;
  // Where Move sends the selection: the active tab's keys as of the move.
  keys: () => IScopeKeys;
  // Where the focus goes once the list has no items left: its composer's input.
  composerInput: string;
  // Why "Move" is unavailable, shown while `movable` says so.
  moveBlockedHint?: string;
  items: () => T[];
  // Renders the list again (its items show a checkbox while selecting).
  refresh: () => void;
  // The list was destroyed (async work finishing later does nothing then).
  gone: () => boolean;
  // Selecting started or stopped: lists with a composer disable it meanwhile.
  onSelectingChange?: (selecting: boolean) => void;
}

/**
 * A list's select mode: its "Select" button gives each item a checkbox, and the selection bar
 * (SelectionBarComponent) in its footer acts on the ones picked: Delete, Move, Copy, Download, and
 * what the list's ISelectionActions add. Escape, or Cancel, stops it.
 * An action that ends selecting puts it back as it was if its save fails.
 */
export class SelectionController<T extends IScopeItem> {
  private readonly _host: ISelectionHost<T>;
  private readonly _actions: ISelectionActions<T>;
  // The ids picked, null while not selecting.
  private _selection: Set<string> | null = null;
  private _bar: SelectionBarComponent | null = null;
  // A new bar each time selecting starts (a kept one would show the previous round's state).
  private _round = 0;

  constructor(host: ISelectionHost<T>, actions: ISelectionActions<T>) {
    this._host = host;
    this._actions = actions;
  }

  public get active(): boolean {
    return this._selection !== null;
  }

  // Handed to the items: the same functions every time, so a catalog keeps its items.
  public readonly isSelected = (id: string): boolean => this._selection?.has(id) ?? false;

  public readonly onSelect = (id: string, checked: boolean): void => {
    if (!this._selection) return;
    if (checked) this._selection.add(id);
    else this._selection.delete(id);
    this.syncBar();
    announce(countText(this._selection.size, this._host.kind));
  };

  // The footer's "Select" button: each item gets a checkbox, the first one focused.
  public start(): void {
    this._selection = new Set();
    this._round++;
    requestFocus(SELECT_BOX);
    this._host.onSelectingChange?.(true);
    this._host.refresh();
  }

  public stop(focus: string[] = []): void {
    this._selection = null;
    this._bar = null;
    if (focus.length > 0) requestFocus(...focus);
    this._host.onSelectingChange?.(false);
    this._host.refresh();
  }

  // The bar shown in the footer while selecting.
  public barChild(): Nutin.ComponentConfig {
    const { kind, moveBlockedHint, scope } = this._host;
    const { markDone, setDue } = this._actions;
    return {
      selector: 'selection-bar',
      factory: (el) => (this._bar = new SelectionBarComponent(el, {
        kind,
        target: scope === 'page' ? 'site' : 'page',
        moveBlockedHint: moveBlockedHint ?? '',
        onDelete: () => void this.deleteSelected(),
        ...(markDone ? { onDone: () => void this.onSelection(MORE_BUTTON, (picked, options) => markDone.run(picked, options), markDone) } : {}),
        ...(setDue ? {
          onSetDue: (due: string | null) => void this.onSelection(MORE_BUTTON, (picked, options) => setDue.run(picked, due, options), setDue),
          dueRemovable: () => setDue.removable(this.selected()),
        } : {}),
        onMove: () => void this.moveSelected(),
        onCopy: () => void this.copySelected(),
        onDownload: () => void this.downloadSelected(settingsService.format),
        onDownloadZip: () => void this.downloadSelected('zip'),
        onCancel: () => this.stop([SELECT_BUTTON]),
      })),
      keep: `selection-${this._round}`,
    };
  }

  /**
   * After each render of the list: items gone meanwhile (deleted or moved, in another window too)
   * are no longer selected, the bar shows the selection (before the focus is applied: its buttons
   * are disabled until then), and Escape stops selecting. Resolves to the listener to remove before
   * the next render, if any.
   */
  public afterRender(list: HTMLElement): ListenerEntry | null {
    const selection = this._selection;
    if (!selection) return null;
    const ids = new Set(this._host.items().map((item) => item.id));
    for (const id of selection) if (!ids.has(id)) selection.delete(id);
    this.syncBar();
    const onKeydown: EventListener = (event) => {
      const { key, target, defaultPrevented } = event as KeyboardEvent;
      // Left to editors and fields (Escape cancels an edit there).
      if (key !== 'Escape' || defaultPrevented || (target as Element).closest('textarea, input:not([type="checkbox"])')) return;
      event.preventDefault();
      this.stop([SELECT_BUTTON]);
    };
    list.addEventListener('keydown', onKeydown);
    return [list, 'keydown', onKeydown];
  }

  // The items picked, in the list's order.
  private selected(): T[] {
    const selection = this._selection;
    return selection ? this._host.items().filter((item) => selection.has(item.id)) : [];
  }

  // Back to what was selected, after an action on it failed, focus on `focus` (the bar's button).
  private resume(ids: Set<string>, focus: string): void {
    if (this._host.gone()) return;
    this._selection = new Set(this._host.items().filter((item) => ids.has(item.id)).map((item) => item.id));
    this._round++;
    requestFocus(focus, SELECT_BOX);
    this._host.onSelectingChange?.(true);
    this._host.refresh();
  }

  /**
   * An action on the selected items that ends selecting: the focus then on "Select" (else the
   * composer, once the list is empty). If it fails, they're selected again, focus on `retry`.
   * Nothing happens unless it `applies` to them.
   */
  private async onSelection(retry: string, run: (picked: T[], options: IActionOptions) => Promise<unknown>, { applies, prepare }: { applies?: (items: T[]) => boolean; prepare?: () => Promise<void> } = {}): Promise<void> {
    const picked = this.selected();
    if (picked.length === 0 || (applies && !applies(picked))) return;
    const ids = new Set(picked.map((item) => item.id));
    await prepare?.();
    if (this._host.gone()) return;
    this.stop();
    await run(picked, { focus: [SELECT_BUTTON, this._host.composerInput], onError: () => this.resume(ids, retry) });
  }

  private async deleteSelected(): Promise<void> {
    const { kind } = this._host;
    const messages = LIST_MESSAGES[kind];
    await this.onSelection(DELETE_BUTTON, (picked, options) => runUndoable(translate(messages.deleteFailed), async () => {
      await scopeStoreService.removeMany(kind, picked);
      return true;
    }, () => ({ message: plural(messages.deleted, picked.length), undo: () => scopeStoreService.restoreMany(kind, picked), failure: translate(messages.restoreFailed) }), options));
  }

  private async moveSelected(): Promise<void> {
    const { kind, keys, scope } = this._host;
    const messages = LIST_MESSAGES[kind];
    await this.onSelection(MORE_BUTTON, (picked, options) => runUndoable(translate(messages.moveFailed), () => scopeStoreService.moveMany(kind, picked, keys()), (moved) => (moved.length > 0 ? {
      message: plural(scope === 'page' ? messages.movedToSite : messages.movedToPage, moved.length),
      undo: () => scopeStoreService.moveManyBack(kind, moved, picked),
      failure: translate(messages.moveBackFailed),
      tone: 'success',
    } : null), options), { applies: (picked) => this.movable(picked) });
  }

  private movable(picked: T[]): boolean {
    return this._actions.movable?.(picked) ?? true;
  }

  // Copied in the order shown (to-dos: open ones, then done ones); nothing is being reordered while
  // selecting. Selecting goes on, and the "⋯" menu returns the focus to its trigger: the toast says it.
  private async copySelected(): Promise<void> {
    const picked = this.selected();
    if (picked.length === 0) return;
    await copyWithToast(this._actions.toText(picked), plural(LIST_MESSAGES[this._host.kind].copied, picked.length));
  }

  // One file, in the order shown, as for Copy. Selecting goes on, focus back on "⋯", as for Copy.
  // "zip": one file per item, in a ZIP (in the Format setting too, see toZip).
  private async downloadSelected(format: TextFormat | 'zip'): Promise<void> {
    const picked = this.selected();
    if (picked.length === 0) return;
    const file = format === 'zip' ? this._actions.toZip(picked) : this._actions.toFile(picked, format);
    await downloadWithToast(file, plural(LIST_MESSAGES[this._host.kind].downloading, picked.length, file.name));
  }

  private syncBar(): void {
    if (!this._selection || !this._bar) return;
    const picked = this.selected();
    const some = picked.length > 0;
    const { markDone, setDue } = this._actions;
    this._bar.update({
      count: picked.length,
      moveBlocked: some && !this.movable(picked),
      doneBlocked: some && !!markDone && !markDone.applies(picked),
      dueBlocked: some && !!setDue && !setDue.applies(picked),
    });
  }
}
