import { translate } from '../../../core/index.js';
import { uiLocale } from '../../lib/pipes.js';

export class QuotaExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QuotaExceededError';
  }
}

export interface ISyncQuota {
  total: number;
  perItem: number;
  items: number;
}

const encoder = new TextEncoder();

// Throws a QuotaExceededError if `items` (storage key → value) wouldn't fit in chrome.storage.sync
export function checkSyncQuota(items: Record<string, unknown>, quota: ISyncQuota): void {
  // One item per page and per site that has notes or to-dos.
  const count = Object.keys(items).length;
  if (count > quota.items) {
    throw new QuotaExceededError(translate('error_sync_too_many_lists', count, quota.items));
  }
  let total = 0;
  for (const [key, value] of Object.entries(items)) {
    const size = byteLength(key) + byteLength(JSON.stringify(value));
    if (size > quota.perItem) {
      throw new QuotaExceededError(listTooLong(key, kilobytes(size), kilobytes(quota.perItem)));
    }
    total += size;
  }
  if (total > quota.total) {
    throw new QuotaExceededError(translate('error_sync_too_large', kilobytes(total), kilobytes(quota.total)));
  }
}

// One storage item over the per-item limit: which page's or site's notes or to-dos, when its key says.
function listTooLong(key: string, size: string, max: string): string {
  const [kind, scope, ...rest] = key.split(':');
  const where = rest.join(':').replace(/^https?:\/\//, '');
  if ((kind !== 'notes' && kind !== 'todos') || (scope !== 'page' && scope !== 'site') || !where) {
    return translate('error_sync_list_too_long', size, max);
  }
  return translate(kind === 'notes' ? 'error_sync_notes_too_long' : 'error_sync_todos_too_long', where, size, max);
}

// "8.5 KB", with the panel's language's decimal separator.
function kilobytes(bytes: number): string {
  const size = Math.max(0.1, Math.round(bytes / 102.4) / 10);
  return translate('size_kilobytes', size.toLocaleString(uiLocale(), { maximumFractionDigits: 1 }));
}

function byteLength(text: string): number {
  return encoder.encode(text).length;
}
