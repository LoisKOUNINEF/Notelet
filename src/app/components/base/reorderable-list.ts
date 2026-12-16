import { announce } from 'a11y-elements/core';
import type { ReorderDetail, ReorderEndDetail } from 'a11y-elements/components/reorder';
import { runAction } from '../../lib/actions.js';
import { copyWithToast } from '../../lib/clipboard.js';
import { downloadWithToast } from '../../lib/download.js';
import type { ITextFile } from '../../lib/file-names.js';
import { applyRequestedFocus, byData, requestFocus } from '../../lib/focus.js';
import { plural, translate } from '../../../core/index.js';
import type { TextFormat } from '../../lib/plain-text.js';
import { keepUnchanged } from '../../lib/unchanged.js';
import { notifierService } from '../../services/notifier/notifier.service.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { countText, SelectionBarComponent } from '../selection-bar/selection-bar.component.js';
import { AppComponent } from './app-component.js';

// The footer's "Select" button, and each item's selection checkbox (see the items' templates).
export const SELECT_BUTTON = '[data-focus="select"]';
export const SELECT_BOX = '[data-select]';

// What a list tells its base about itself (see ReorderableList).
export interface IReorderableListSettings {
  kind: ScopeContentKind;
  scope: NoteScope;
  // The scope's key: where the order is saved.
  key: string;
  // The reorderable items' catalog, their grab handle, and the data attribute holding their id
  // on each item's root.
  listSelector: string;
  handleSelector: string;
  idAttribute: string;
  // Where "Move to this site/page" sends selected items.
  keys: IScopeKeys;
  // Where the focus goes once the list has no items left: its composer's input.
  composerInput: string;
  // Why "Move" is unavailable, shown while selectionMovable() says so.
  moveBlockedHint?: string;
}

// The messages about several items at once, for each kind: whole sentences, as each language
// agrees their words with the count and the kind.
interface IListMessages {
  reorderFailed: Nutin.MessageKey;
  deleteFailed: Nutin.MessageKey;
  deleted: Nutin.PluralBase;
  restoreFailed: Nutin.MessageKey;
  moveFailed: Nutin.MessageKey;
  movedToSite: Nutin.PluralBase;
  movedToPage: Nutin.PluralBase;
  moveBackFailed: Nutin.MessageKey;
  copied: Nutin.PluralBase;
  downloading: Nutin.PluralBase;
}

const LIST_MESSAGES: Record<ScopeContentKind, IListMessages> = {
  notes: {
    reorderFailed: 'error_reorder_notes',
    deleteFailed: 'error_delete_notes',
    deleted: 'toast_notes_deleted',
    restoreFailed: 'error_restore_notes',
    moveFailed: 'error_move_notes',
    movedToSite: 'toast_notes_moved_to_site',
    movedToPage: 'toast_notes_moved_to_page',
    moveBackFailed: 'error_move_notes_back',
    copied: 'toast_notes_copied',
    downloading: 'toast_notes_downloading',
  },
  todos: {
    reorderFailed: 'error_reorder_todos',
    deleteFailed: 'error_delete_todos',
    deleted: 'toast_todos_deleted',
    restoreFailed: 'error_restore_todos',
    moveFailed: 'error_move_todos',
    movedToSite: 'toast_todos_moved_to_site',
    movedToPage: 'toast_todos_moved_to_page',
    moveBackFailed: 'error_move_todos_back',
    copied: 'toast_todos_copied',
    downloading: 'toast_todos_downloading',
  },
};

/**
 * One options object per combination, reused across renders: a catalog keeps an item only while
 * its options are the same object.
 */
export class ItemOptionsCache<O> {
  private readonly _cache = new Map<string, O>();

  public get(parts: Array<string | boolean>, create: () => O): O {
    const key = parts.join('|');
    let options = this._cache.get(key);
    if (!options) {
      options = create();
      this._cache.set(key, options);
    }
    return options;
  }
}

/**
 * A scope's notes or to-dos, kept by the sidebar across its renders and handed new items through
 * update(): the items that didn't change are kept (and an edit in progress with them).
 * Its root is an <a11y-reorder> (a root survives the list's renders, and the gesture in progress
 * with it): its items are reordered by their handles, by keyboard or pointer, each step announced.
 * The list renders each order it's given (see the a11y-reorder-* listeners).
 * Updates arriving during a gesture are held until it ends.
 * Its "Select" button lets several items be picked, then deleted, marked as done (to-dos), moved to the tab's other scope or copied at once (see SelectionBarComponent).
 */
export abstract class ReorderableList<T extends IScopeItem, V> extends AppComponent<HTMLElement, V> {
  protected items: T[];
  private readonly _settings: IReorderableListSettings;
  // A pick-up or a drag is in progress (from a11y-reorder-start to a11y-reorder-end).
  private _gesture = false;
  // While an item is picked up with the keyboard and moved: the order shown.
  private _previewOrder: string[] | null = null;
  // The save of the order a gesture ended with (resolves to whether it was saved).
  private _saving: Promise<boolean> = Promise.resolve(false);
  // Handed over by update() while a gesture runs, applied once it ends.
  private _held: T[] | null = null;
  // Multi-select: the ids picked, null while not selecting.
  protected selection: Set<string> | null = null;
  private _selectionBar: SelectionBarComponent | null = null;
  // A new bar each time selecting starts (a kept one would show the previous round's state).
  private _selectionRound = 0;

  constructor(options: Nutin.ComponentOptions, items: T[], settings: IReorderableListSettings) {
    super({ ...options, tagName: 'a11y-reorder' });
    this.items = items;
    this._settings = settings;
    // On the root, which no render replaces: bound once, gone with it.
    const on = <D>(type: string, listener: (detail: D) => void) =>
      this.element.addEventListener(type, (event) => listener((event as CustomEvent<D>).detail));
    on('a11y-reorder-start', () => (this._gesture = true));
    on<ReorderDetail>('a11y-reorder-move', ({ order }) => this.preview(order));
    on('a11y-reorder-cancel', () => this.preview(null));
    on<ReorderDetail>('a11y-reorder-change', ({ order, key }) => {
      this._previewOrder = null;
      this._saving = this.saveOrder(order, key);
    });
    on<ReorderEndDetail>('a11y-reorder-end', ({ changed }) => {
      this._gesture = false;
      if (changed) void this._saving.then((saved) => this.applyHeld(saved));
      else this.applyHeld(false);
    });
  }

  // The view to render: the items, in the order a keyboard move in progress shows (previewOrder).
  protected abstract view(): V;
  // The items as they'll come back once `order` is saved.
  protected abstract reordered(items: T[], order: string[]): T[];
  // What the selection bar's "Copy" puts on the clipboard for these items (see lib/plain-text.ts).
  protected abstract clipboardText(items: T[]): string;
  // The file the selection bar's "Download" saves for these items (see lib/file-names.ts).
  protected abstract textFile(items: T[], format: TextFormat): ITextFile;
  // The ZIP its "Download as separate files (.zip)" saves: one file per item (see lib/file-names.ts).
  protected abstract zipFile(items: T[]): ITextFile;

  // An item is being picked up and moved, or dragged: updates wait.
  protected get reordering(): boolean {
    return this._gesture;
  }

  protected get previewOrder(): string[] | null {
    return this._previewOrder;
  }

  public update(items: T[]): void {
    if (this._gesture) {
      this._held = items;
      return;
    }
    if (items === this.items) return;
    this.items = keepUnchanged(this.items, items);
    // Deleted or moved meanwhile (in another window too): no longer selected.
    if (this.selection) {
      const ids = new Set(this.items.map((item) => item.id));
      for (const id of this.selection) if (!ids.has(id)) this.selection.delete(id);
    }
    this.refresh();
  }

  protected get selecting(): boolean {
    return this.selection !== null;
  }

  // Handed to the items: the same functions on every render, so the catalog keeps them.
  protected readonly isSelected = (id: string): boolean => this.selection?.has(id) ?? false;

  protected readonly onSelect = (id: string, checked: boolean): void => {
    if (!this.selection) return;
    if (checked) this.selection.add(id);
    else this.selection.delete(id);
    this.syncSelectionBar();
    announce(countText(this.selection.size, this._settings.kind));
  };

  // Whether the selected items can be moved (Move is disabled otherwise, with moveBlockedHint).
  protected selectionMovable(_items: T[]): boolean {
    return true;
  }

  // Whether "Mark as done" can apply to the selected items (disabled otherwise).
  protected selectionMarkable(_items: T[]): boolean {
    return true;
  }

  // "Mark as done" for the selected items: lists that offer it (to-dos) set it.
  protected markSelectedDone: (() => Promise<void>) | null = null;

  // "Set due date…" for the selected items (null: removes their date): lists that offer it set it,
  // with selectedDueRemovable() saying whether there's a date to remove.
  protected setSelectedDue: ((due: string | null) => Promise<void>) | null = null;

  protected selectedDueRemovable(): boolean {
    return false;
  }

  // The bar shown in the footer while selecting.
  protected selectionBarChild(): Nutin.ComponentConfig {
    const { kind, moveBlockedHint, scope } = this._settings;
    const markDone = this.markSelectedDone;
    const setDue = this.setSelectedDue;
    return {
      selector: 'selection-bar',
      factory: (el) => (this._selectionBar = new SelectionBarComponent(el, {
        kind,
        target: scope === 'page' ? 'site' : 'page',
        moveBlockedHint: moveBlockedHint ?? '',
        onDelete: () => void this.deleteSelected(),
        ...(markDone ? { onDone: () => void markDone() } : {}),
        ...(setDue ? { onSetDue: (due: string | null) => void setDue(due), dueRemovable: () => this.selectedDueRemovable() } : {}),
        onMove: () => void this.moveSelected(),
        onCopy: () => void this.copySelected(),
        onDownload: () => void this.downloadSelected(settingsService.format),
        onDownloadZip: () => void this.downloadSelected('zip'),
        onCancel: () => this.stopSelecting([SELECT_BUTTON]),
      })),
      keep: `selection-${this._selectionRound}`,
    };
  }

  // Selecting started or stopped: lists with a composer disable it meanwhile.
  protected onSelectingChange(_selecting: boolean): void {}

  // The footer's "Select" button: each item gets a checkbox, the first one focused.
  protected _select(): void {
    this.selection = new Set();
    this._selectionRound++;
    requestFocus(SELECT_BOX);
    this.onSelectingChange(true);
    this.refresh();
  }

  protected stopSelecting(focus: string[] = []): void {
    this.selection = null;
    this._selectionBar = null;
    if (focus.length > 0) requestFocus(...focus);
    this.onSelectingChange(false);
    this.refresh();
  }

  // Back to what was selected, after a delete or a move that failed.
  protected resumeSelecting(ids: Set<string>, focus: string): void {
    if (this.isDestroyed) return;
    this.selection = new Set(this.items.filter((item) => ids.has(item.id)).map((item) => item.id));
    this._selectionRound++;
    requestFocus(focus, SELECT_BOX);
    this.onSelectingChange(true);
    this.refresh();
  }

  protected selectedItems(): T[] {
    const selection = this.selection;
    return selection ? this.items.filter((item) => selection.has(item.id)) : [];
  }

  private async deleteSelected(): Promise<void> {
    const { kind, composerInput } = this._settings;
    const messages = LIST_MESSAGES[kind];
    const picked = this.selectedItems();
    if (picked.length === 0) return;
    const ids = new Set(picked.map((item) => item.id));
    this.stopSelecting();
    const deleted = await runAction(translate(messages.deleteFailed), async () => {
      await scopeStoreService.removeMany(kind, picked);
      return true;
    }, {
      focus: [SELECT_BUTTON, composerInput],
      onError: () => this.resumeSelecting(ids, '[data-focus="selection-delete"]'),
    });
    if (deleted) {
      notifierService.undoable(plural(messages.deleted, picked.length), () => scopeStoreService.restoreMany(kind, picked), translate(messages.restoreFailed));
    }
  }

  private async moveSelected(): Promise<void> {
    const { kind, keys, scope, composerInput } = this._settings;
    const messages = LIST_MESSAGES[kind];
    const picked = this.selectedItems();
    if (picked.length === 0 || !this.selectionMovable(picked)) return;
    const ids = new Set(picked.map((item) => item.id));
    this.stopSelecting();
    const moved = await runAction(translate(messages.moveFailed), () => scopeStoreService.moveMany(kind, picked, keys), {
      focus: [SELECT_BUTTON, composerInput],
      onError: () => this.resumeSelecting(ids, '[data-focus="selection-more"]'),
    });
    if (moved && moved.length > 0) {
      notifierService.undoable(
        plural(scope === 'page' ? messages.movedToSite : messages.movedToPage, moved.length),
        () => scopeStoreService.moveManyBack(kind, moved, picked),
        translate(messages.moveBackFailed),
        'success'
      );
    }
  }

  // Copied in the order shown: `items` is (open to-dos, then done ones), and nothing is being
  // reordered while selecting. Selecting goes on, and the "⋯" menu returns the focus to its trigger: the toast says it.
  private async copySelected(): Promise<void> {
    const picked = this.selectedItems();
    if (picked.length === 0) return;
    await copyWithToast(this.clipboardText(picked), plural(LIST_MESSAGES[this._settings.kind].copied, picked.length));
  }

  // One file, in the order shown, as for Copy. Selecting goes on, focus back on "⋯", as for Copy.
  // "zip": one file per item, in a ZIP (in the Format setting too, see zipFile).
  private async downloadSelected(format: TextFormat | 'zip'): Promise<void> {
    const picked = this.selectedItems();
    if (picked.length === 0) return;
    const file = format === 'zip' ? this.zipFile(picked) : this.textFile(picked, format);
    await downloadWithToast(file, plural(LIST_MESSAGES[this._settings.kind].downloading, picked.length, file.name));
  }

  private syncSelectionBar(): void {
    if (!this.selection || !this._selectionBar) return;
    const picked = this.selectedItems();
    this._selectionBar.update(
      picked.length,
      picked.length > 0 && !this.selectionMovable(picked),
      picked.length > 0 && !this.selectionMarkable(picked)
    );
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    this.markReorderItems();
    if (this.selection) {
      // Before the focus is applied: the bar's buttons are disabled until it runs.
      this.syncSelectionBar();
      const onKeydown: EventListener = (event) => {
        const { key, target, defaultPrevented } = event as KeyboardEvent;
        // Left to editors and fields (Escape cancels an edit there).
        if (key !== 'Escape' || defaultPrevented || (target as Element).closest('textarea, input:not([type="checkbox"])')) return;
        event.preventDefault();
        this.stopSelecting([SELECT_BUTTON]);
      };
      this.element.addEventListener('keydown', onKeydown);
      this.eventListeners.push([this.element, 'keydown', onKeydown]);
    }
    applyRequestedFocus(this.element);
  }

  protected refresh(): void {
    this.rerender(this.view());
  }

  // Shows `order` (null: the stored one) while an item is moved with the keyboard. A cancelled drag
  // or a pick-up that didn't move shows the stored order already: nothing to render.
  private preview(order: string[] | null): void {
    if (order === null && this._previewOrder === null) return;
    this._previewOrder = order;
    this.refresh();
  }

  // The catalog's wrappers (<li>) are what <a11y-reorder> moves: each gets its item's id as its key.
  // Every item counts, an edited one included (else it'd be left out of the saved order), but only
  // while there's something to reorder: none while selecting, or with a single item.
  private markReorderItems(): void {
    const { listSelector, idAttribute } = this._settings;
    const wrappers = Array.from(this.element.querySelector(listSelector)?.children ?? []) as HTMLElement[];
    if (wrappers.length < 2 || this.selecting) return;
    for (const wrapper of wrappers) {
      const id = wrapper.firstElementChild?.getAttribute(`data-${idAttribute}`);
      if (id) wrapper.dataset.reorderItem = id;
    }
  }

  // Shown right away in the new order (the stored list then comes back the same), focus on the
  // moved item's handle; put back if the save fails.
  private async saveOrder(order: string[], movedId: string): Promise<boolean> {
    const { kind, scope, key, idAttribute, handleSelector } = this._settings;
    const previous = this.items;
    const saved = await runAction(translate(LIST_MESSAGES[kind].reorderFailed), async () => {
      this.items = this.reordered(previous, order);
      this.refresh();
      await scopeStoreService.reorder(kind, scope, key, order);
      return true;
    }, {
      focus: [`${byData(idAttribute, movedId)} ${handleSelector}`],
      onError: () => {
        this.items = previous;
        this.refresh();
      },
    });
    return saved ?? false;
  }

  // After a saved reorder, what was held predates it: the reload our write triggers brings the
  // stored list (other windows' changes included). Otherwise the held update is the latest.
  private applyHeld(saved: boolean): void {
    const held = this._held;
    this._held = null;
    if (held && !saved) this.update(held);
  }
}
