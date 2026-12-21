import { translate } from '../../../core/index.js';
import { notifierService } from '../../services/notifier/notifier.service.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { failureMessage } from '../errors.js';
import { STALE, latestOnly } from '../latest-only.js';
import { prepareEntries, type ISearchEntry } from '../search.js';

export interface IWatchStoredOptions<T> {
  // The component's own listen(): its subscriptions end with it.
  listen: (event: 'scope-content-changed' | 'storage-area-changed', callback: () => void) => void;
  isDestroyed: () => boolean;
  // What's read from the storage area.
  read: () => Promise<T>;
  // The toast's text when a read fails ("Couldn't load the search.").
  failure: Nutin.MessageKey;
  onLoad: (value: T) => void;
  // After the toast: what was shown stays unless this changes it.
  onError?: () => void;
}

/**
 * Something read from the whole storage area: now, and again whenever notes or to-dos change,
 * here or in another window. Only the latest read is handed over; a failed one is reported.
 */
export function watchStored<T>({ listen, isDestroyed, read, failure, onLoad, onError }: IWatchStoredOptions<T>): void {
  const latest = latestOnly(read);
  const load = async (): Promise<void> => {
    let value: T | typeof STALE;
    try {
      value = await latest();
    } catch (error) {
      if (isDestroyed()) return;
      notifierService.error(failureMessage(translate(failure), error));
      onError?.();
      return;
    }
    if (value !== STALE && !isDestroyed()) onLoad(value);
  };
  listen('scope-content-changed', () => void load());
  listen('storage-area-changed', () => void load());
  void load();
}

// Every note and to-do, prepared for search (see lib/search.ts): the search and the calendar.
export function watchEntries(options: Omit<IWatchStoredOptions<ISearchEntry[]>, 'read'>): void {
  watchStored({ ...options, read: async () => prepareEntries(await scopeStoreService.listEverything()) });
}
