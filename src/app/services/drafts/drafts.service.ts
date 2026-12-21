import { Service } from '../../../core/index.js';
import { chromeApiService } from '../chrome-api/chrome-api.service.js';

const KEY_PREFIX = 'draft:';
// Saved once typing pauses, not on every key.
const SAVE_DELAY = 250;

/**
 * Unsent text per field and scope key: switching tabs or pages doesn't lose what was being typed.
 * Closing and reopening the panel doesn't lose it either (kept in session storage, see init()).
 * Quitting the browser does.
 */
export class DraftsService extends Service<DraftsService> {
  private readonly _drafts = new Map<string, string>();
  // Changed since the last save.
  private readonly _pending = new Map<string, string>();
  // What open editors hold but only hand over when they go away.
  private readonly _openEdits = new Set<() => void>();
  private _saveTimer: ReturnType<typeof setTimeout> | null = null;
  // Kept in session storage.
  private _persisted = false;

  constructor() {
    super();
  }

  /**
   * Loads the drafts kept from the panel's last opening, then keeps saving them.
   * Rejects if they can't be read; drafts then still work, for this panel's lifetime only.
   */
  public async init(): Promise<void> {
    const stored = await chromeApiService.sessionGet(null);
    for (const [key, value] of Object.entries(stored)) {
      if (key.startsWith(KEY_PREFIX) && typeof value === 'string' && value) this._drafts.set(key.slice(KEY_PREFIX.length), value);
    }
    if (this._persisted) return;
    this._persisted = true;
    // The panel closing (or hidden): open edits and what's typed since the last save are saved.
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('pagehide', this.onPageHide);
    this.registerCleanup(() => this.clear());
  }

  /**
   * For an editor that writes its draft when it goes away (onBeforeDestroy): closing the panel
   * destroys nothing, so `save` is also run then. Returns a function that stops it (call it on destroy).
   */
  public keepDraftsOf(save: () => void): () => void {
    this._openEdits.add(save);
    return () => this._openEdits.delete(save);
  }

  // Every open edit's draft, then everything changed, saved now.
  public async saveAll(): Promise<void> {
    this._openEdits.forEach((save) => save());
    await this.flush();
  }

  public get(id: string): string {
    return this._drafts.get(id) ?? '';
  }

  public set(id: string, text: string): void {
    if (text) this._drafts.set(id, text);
    else this._drafts.delete(id);
    if (!this._persisted) return;
    this._pending.set(id, text);
    if (this._saveTimer) clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => void this.flush(), SAVE_DELAY);
  }

  /**
   * Saves the drafts changed since the last save. A failed save stays pending (unless typed in
   * again meanwhile): the next save, or the panel closing, tries again. They're still in memory.
   */
  public async flush(): Promise<void> {
    if (this._saveTimer) clearTimeout(this._saveTimer);
    this._saveTimer = null;
    if (this._pending.size === 0) return;
    const changes = [...this._pending];
    this._pending.clear();
    const kept = changes.filter(([, text]) => text);
    const removed = changes.filter(([, text]) => !text).map(([id]) => KEY_PREFIX + id);
    try {
      if (kept.length > 0) await chromeApiService.sessionSet(Object.fromEntries(kept.map(([id, text]) => [KEY_PREFIX + id, text])));
      await chromeApiService.sessionRemove(removed);
    } catch {
      for (const [id, text] of changes) if (!this._pending.has(id)) this._pending.set(id, text);
    }
  }

  // A draft holding structured data (stored as JSON); null when there's none, or it can't be read.
  public getJson<T>(id: string): T | null {
    const draft = this.get(id);
    if (!draft) return null;
    try {
      return JSON.parse(draft) as T;
    } catch {
      return null;
    }
  }

  public setJson(id: string, draft: unknown): void {
    this.set(id, draft === null ? '' : JSON.stringify(draft));
  }

  // An item's edit left open when its item went away: restored when the item shows up again.
  public getEdit<T>(kind: 'note' | 'todo', id: string): T | null {
    return this.getJson<T>(`edit:${kind}:${id}`);
  }

  public setEdit(kind: 'note' | 'todo', id: string, draft: unknown): void {
    this.setJson(`edit:${kind}:${id}`, draft);
  }

  // Forgets every draft, and stops saving them. Storage is left as is.
  public clear(): void {
    this._drafts.clear();
    this._pending.clear();
    this._openEdits.clear();
    if (this._saveTimer) clearTimeout(this._saveTimer);
    this._saveTimer = null;
    this._persisted = false;
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('pagehide', this.onPageHide);
  }

  private onVisibilityChange(): void {
    if (document.visibilityState === 'hidden') void this.saveAll();
  }

  private onPageHide(): void {
    void this.saveAll();
  }
}

export const draftsService = DraftsService.getInstance();
