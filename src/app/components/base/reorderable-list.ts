import type { ReorderDetail, ReorderEndDetail } from 'a11y-elements/components/reorder';
import { runAction } from '../../lib/ui/actions.js';
import { applyRequestedFocus } from '../../lib/focus.js';
import { byData } from '../../lib/selectors.js';
import { translate } from '../../../core/index.js';
import { keepUnchanged } from '../../lib/unchanged.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { AppComponent } from './app-component.js';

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
}

const REORDER_FAILED: Record<ScopeContentKind, Nutin.MessageKey> = {
  notes: 'error_reorder_notes',
  todos: 'error_reorder_todos',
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
 * Selecting several items is the lists' own (see SelectionController).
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
  // A refresh asked for while a gesture runs (refreshWhenIdle), run once it ends.
  private _refreshHeld = false;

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
    this.refresh();
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    this.markReorderItems();
    applyRequestedFocus(this.element);
  }

  protected refresh(): void {
    this.rerender(this.view());
  }

  // A refresh for a change that isn't the items' (a setting): held while a gesture runs, as updates are.
  protected refreshWhenIdle(): void {
    if (this._gesture) this._refreshHeld = true;
    else this.refresh();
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
  // while there's something to reorder: the items show their handles (none while selecting, nor
  // with a single item).
  private markReorderItems(): void {
    const { listSelector, handleSelector, idAttribute } = this._settings;
    const list = this.element.querySelector(listSelector);
    if (!list?.querySelector(handleSelector)) return;
    const wrappers = Array.from(list.children) as HTMLElement[];
    if (wrappers.length < 2) return;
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
    const saved = await runAction(translate(REORDER_FAILED[kind]), async () => {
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
    const refresh = this._refreshHeld;
    this._held = null;
    this._refreshHeld = false;
    if (held && !saved) this.update(held);
    if (refresh) this.refresh();
  }
}
