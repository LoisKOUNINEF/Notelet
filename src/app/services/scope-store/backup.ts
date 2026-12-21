import { translate } from '../../../core/index.js';
import { parseStorageKey, type IStorageKey } from '../../lib/scope-keys.js';
import { latestById, sortItems, type IStoredList } from './scope-items.js';
import { InvalidBackupError } from './store-errors.js';

// What "Export" writes, and "Import" reads (ScopeStoreService.exportAll/importAll).
export interface IBackup {
  format: typeof FORMAT;
  // The stored format it holds (SCHEMA_VERSION).
  schemaVersion: number;
  exportedAt: string;
  lists: Record<string, unknown[]>;
}

const FORMAT = 'notelet';

// Reading a file much bigger could freeze the panel.
// Well above any real backup: export is indented (often 1.5x the stored size)
// A backup too big for storage fails when it's written, not here.
export const MAX_BACKUP_SIZE = 50 * 1024 * 1024;

// What Notelet's ids look like (UUIDs). They end up in the page's element ids and ARIA references
// A file's spaces or odd characters there could point a label at another item.
const ID = /^[\w-]{1,64}$/;

export function createBackup(lists: IStoredList[], schemaVersion: number, now: Timestamp): IBackup {
  const kept = lists
    .map(({ key, kind, value }) => [key, sortItems(kind, value)] as const)
    .filter(([, items]) => items.length > 0);
  return { format: FORMAT, schemaVersion, exportedAt: new Date(now).toISOString(), lists: Object.fromEntries(kept) };
}

/**
 * The lists of a backup file's text, checked and repaired the way stored lists are
 * Keys that aren't notes or to-dos lists, and items that can't be read, are left out.
 * Ids must look like Notelet's (one item each)
 * Times after `now` become `now` (an item edited "in the future" would win every merge against the user's edits).
 * Throws an InvalidBackupError for a file that isn't a backup, is too large, or of a newer version than `schemaVersion`.
 */
export function readBackup(text: string, schemaVersion: number, now: Timestamp): IStoredList[] {
  if (text.length > MAX_BACKUP_SIZE) throw new InvalidBackupError(translate('error_backup_too_large'));
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new InvalidBackupError(translate('error_backup_invalid'));
  }
  if (!data || typeof data !== 'object') throw new InvalidBackupError(translate('error_backup_invalid'));
  const backup = data as Partial<IBackup>;
  if (backup.format !== FORMAT || !backup.lists || typeof backup.lists !== 'object') {
    throw new InvalidBackupError(translate('error_backup_invalid'));
  }
  if (typeof backup.schemaVersion !== 'number' || backup.schemaVersion > schemaVersion) {
    throw new InvalidBackupError(translate('error_backup_newer'));
  }

  return Object.entries(backup.lists).flatMap(([key, value]): IStoredList[] => {
    const parsed = parseStorageKey(key);
    const owner = parsed && ownerOf(parsed);
    if (!parsed || !owner) return [];
    const { kind } = parsed;
    const items = latestById(sortItems(kind, value).filter(({ id }) => ID.test(id)).map((item) => ({ ...clamped(item, now), ...owner })));
    return items.length > 0 ? [{ key, kind, value: sortItems(kind, items) }] : [];
  });
}

// The item with its times no later than `now`, and its checklist's items with valid, unique ids.
function clamped(item: IScopeItem | ITodo, now: Timestamp): IScopeItem | ITodo {
  const copy = { ...item, createdAt: Math.min(item.createdAt, now), updatedAt: Math.min(item.updatedAt, now) };
  if ('doneAt' in copy && copy.doneAt !== null) copy.doneAt = Math.min(copy.doneAt, now);
  if ('items' in copy && copy.items) {
    const ids = new Set<string>();
    copy.items = copy.items.filter(({ id }) => ID.test(id) && !ids.has(id) && ids.add(id));
    // None left: a single to-do again.
    if (copy.items.length === 0) delete copy.items;
  }
  return copy;
}

// The scope and key a list's items belong to, from its storage key; null when its key isn't a
// site's host or an http(s) page's URL.
function ownerOf({ scope, key }: IStorageKey): { scope: NoteScope; key: string } | null {
  if (!key) return null;
  if (scope === 'site') return /^[^\s/]+$/.test(key) ? { scope, key } : null;
  if (scope !== 'page') return null;
  try {
    const { protocol } = new URL(key);
    return protocol === 'http:' || protocol === 'https:' ? { scope, key } : null;
  } catch {
    return null;
  }
}
