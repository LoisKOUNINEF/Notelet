import { AppEventBus } from '../../../core/index.js';
import { scopeStoreService, type IStoredItem } from '../../services/scope-store/scope-store.service.js';
import { watchStored } from './watch-stored.js';

// What Settings' Backup, Delete and Download sections act on (see StoredItemsSource).
export interface IStoredState {
  // Every note and to-do stored; null while counting, and after a failed count.
  items: IStoredItem[] | null;
  // Counting: the buttons wait.
  loading: boolean;
  // The notes moving to another storage area: the buttons are disabled.
  blocked: boolean;
}

type StoredEvent = 'scope-content-changed' | 'storage-area-changed';

/**
 * Every stored note and to-do, read once per change for the Settings sections that count them,
 * the latest read winning (see watchStored), and whether the notes are moving to another storage
 * area. Settings starts it when it opens and stops it when it closes; each section subscribes.
 */
export class StoredItemsSource {
  private _state: IStoredState = { items: null, loading: true, blocked: false };
  private readonly _listeners = new Set<(state: IStoredState) => void>();
  private _unsubscribe: (() => void)[] = [];
  private _running = false;

  public get state(): IStoredState {
    return this._state;
  }

  // Called with every new state; returns what stops it.
  public subscribe(listener: (state: IStoredState) => void): () => void {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }

  public start(): void {
    if (this._running) return;
    this._running = true;
    watchStored({
      listen: (event, callback) => this.listen(event, callback),
      isDestroyed: () => !this._running,
      read: () => scopeStoreService.listEverything(),
      failure: 'error_count_notes',
      onLoad: (items) => this.set({ items, loading: false }),
      onError: () => this.set({ items: null, loading: false }),
    });
  }

  public stop(): void {
    this._running = false;
    for (const unsubscribe of this._unsubscribe) unsubscribe();
    this._unsubscribe = [];
    this._listeners.clear();
  }

  public setBlocked(blocked: boolean): void {
    if (blocked !== this._state.blocked) this.set({ blocked });
  }

  private set(changes: Partial<IStoredState>): void {
    this._state = { ...this._state, ...changes };
    for (const listener of this._listeners) listener(this._state);
  }

  private listen(event: StoredEvent, callback: () => void): void {
    AppEventBus.subscribe(event, callback);
    this._unsubscribe.push(() => AppEventBus.off(event, callback));
  }
}
