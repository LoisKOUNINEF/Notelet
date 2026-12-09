import { InvalidBackupError, SettingsNotLoadedError } from '../services/scope-store/store-errors.js';
import { QuotaExceededError } from '../services/scope-store/sync-quota.js';
import { translate } from './i18n.js';
import type { MessageKey } from './message-keys.js';

// Prod toasts drop the raw reason of a failure: only the user-friendly messages are kept.
const RAW_REASONS = process.env.NODE_ENV !== 'production';

// chrome.storage's quota errors ("QUOTA_BYTES_PER_ITEM quota exceeded"...), as users can read them.
// Firefox only says "QuotaExceededError: storage.sync API call exceeded its quota limitations.".
const FIREFOX_SYNC_QUOTA = /QuotaExceededError|exceeded its quota/;
const STORAGE_QUOTA = /^(QUOTA_BYTES(_PER_ITEM)?|MAX_ITEMS|MAX_WRITE_OPERATIONS_PER_(MINUTE|HOUR)|MAX_SUSTAINED_WRITE_OPERATIONS_PER_MINUTE) quota exceeded/;
const QUOTA_HINT: Record<string, MessageKey> = {
  QUOTA_BYTES_PER_ITEM: 'error_sync_item_too_long',
  QUOTA_BYTES: 'error_sync_full',
  MAX_ITEMS: 'error_sync_full',
};

export function errorMessage(error: unknown, raw = RAW_REASONS): string {
  const message = error instanceof Error ? error.message : String(error);
  if (FIREFOX_SYNC_QUOTA.test(message)) return translate('error_sync_full');
  const quota = STORAGE_QUOTA.exec(message)?.[1];
  if (!quota) return raw || [QuotaExceededError, SettingsNotLoadedError, InvalidBackupError].some((type) => error instanceof type) ? message : '';
  return translate(QUOTA_HINT[quota] ?? 'error_sync_too_many_writes');
}

export function failureMessage(failure: string, error: unknown, raw = RAW_REASONS): string {
  const reason = errorMessage(error, raw);
  return reason ? `${failure} ${reason}` : failure;
}
