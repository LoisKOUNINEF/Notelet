import { byStorageKey, mergeContent, sortItems, type IStoredList } from './scope-items.js';
import type { ISyncQuota } from '../chrome-api/chrome-api.service.js';
import { checkSyncQuota } from './sync-quota.js';

/**
 * "Import" and moving to the other storage area: what they write, worked out from what's stored.
 * ScopeStoreService reads and writes, in its queue; export and reading a file are in backup.ts.
 * Pure. Given a quota (the sync area's), each throws a QuotaExceededError when the result
 * wouldn't fit in it.
 */

// How many notes and to-dos an import brought: new here, or newer than the copy here.
export interface IImported {
  notes: number;
  todos: number;
}

// What the target area holds once `content` (the source area's lists) is merged into it.
export function migratedContent(content: IStoredList[], existing: IStoredList[], quota: ISyncQuota | null): Record<string, unknown> {
  const merged = mergeContent(byStorageKey(existing), content);
  if (quota) checkSyncQuota(merged, quota);
  return merged;
}

/**
 * What a backup's lists bring to the area's: how many items, and the lists to write (only those
 * that change, merged item by item). The quota is checked only when something changes.
 */
export function importedContent(
  existing: IStoredList[],
  incoming: IStoredList[],
  quota: ISyncQuota | null
): { imported: IImported; lists: Record<string, unknown[]> } {
  const stored = byStorageKey(existing);
  const imported: IImported = { notes: 0, todos: 0 };
  const changed: IStoredList[] = [];
  for (const list of incoming) {
    const here = new Map(sortItems(list.kind, stored[list.key]).map((item) => [item.id, item.updatedAt]));
    const brought = sortItems(list.kind, list.value).filter((item) => (here.get(item.id) ?? -Infinity) < item.updatedAt);
    imported[list.kind] += brought.length;
    if (brought.length > 0) changed.push(list);
  }
  if (changed.length === 0) return { imported, lists: {} };

  const merged = mergeContent(stored, changed);
  if (quota) checkSyncQuota(merged, quota);
  return { imported, lists: Object.fromEntries(changed.map(({ key }) => [key, merged[key] as unknown[]])) };
}
