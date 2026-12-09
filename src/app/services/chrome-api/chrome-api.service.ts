import { Service } from '../../../core/index.js';

type Unsubscribe = () => void;
type StorageItems = Record<string, unknown>;

// chrome.storage.sync's limits.
const SYNC_QUOTA_BYTES = 102400;
const SYNC_QUOTA_BYTES_PER_ITEM = 8192;
const SYNC_MAX_ITEMS = 512;

// What the panel may open: web pages (stored page keys), and the browser settings it links to.
const BROWSER_PAGES = new Set(['chrome://settings/appearance', 'chrome://extensions/shortcuts']);

/**
 * The only place that touches `chrome.*`: a typed surface over the few extension APIs the app uses.
 */
export class ChromeApiService extends Service<ChromeApiService> {
  constructor() {
    super();
  }

  // A message of public/_locales/, in the browser's UI language (or en): '' when it has no such message.
  public getMessage(key: string, substitutions: string[] = []): string {
    return chrome.i18n.getMessage(key, substitutions);
  }

  // Firefox's extension pages are served from moz-extension:// URLs.
  public browser(): BrowserName {
    return chrome.runtime?.getURL?.('').startsWith('moz-extension:') ? 'firefox' : 'chrome';
  }

  public async storageGet(area: StorageAreaName, keys: string[] | null): Promise<StorageItems> {
    return chrome.storage[area].get(keys);
  }

  public async storageSet(area: StorageAreaName, items: StorageItems): Promise<void> {
    await chrome.storage[area].set(items);
  }

  public async storageRemove(area: StorageAreaName, keys: string[]): Promise<void> {
    if (keys.length > 0) await chrome.storage[area].remove(keys);
  }

  // chrome.storage.session: kept in memory while the browser runs, never written to disk nor synced.
  public async sessionGet(keys: string[] | null): Promise<StorageItems> {
    return chrome.storage.session.get(keys);
  }

  public async sessionSet(items: StorageItems): Promise<void> {
    await chrome.storage.session.set(items);
  }

  public async sessionRemove(keys: string[]): Promise<void> {
    if (keys.length > 0) await chrome.storage.session.remove(keys);
  }

  public onStorageChanged(
    callback: (changes: Record<string, chrome.storage.StorageChange>, area: string) => void
  ): Unsubscribe {
    chrome.storage.onChanged.addListener(callback);
    return () => chrome.storage.onChanged.removeListener(callback);
  }

  public syncQuota(): { total: number; perItem: number; items: number } {
    return {
      total: chrome.storage.sync.QUOTA_BYTES ?? SYNC_QUOTA_BYTES,
      perItem: chrome.storage.sync.QUOTA_BYTES_PER_ITEM ?? SYNC_QUOTA_BYTES_PER_ITEM,
      items: chrome.storage.sync.MAX_ITEMS ?? SYNC_MAX_ITEMS,
    };
  }

  // The side panel's own window. (`currentWindow` is the window the panel is open in).
  public async getActiveTabUrl(): Promise<string | null> {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab?.url ?? null;
  }

  // Fires when another tab is activated, or when a tab's URL changes.
  public onTabsChanged(callback: () => void): Unsubscribe {
    const onUpdated = (_tabId: number, changeInfo: { url?: string }) => {
      if (changeInfo.url) callback();
    };
    chrome.tabs.onActivated.addListener(callback);
    chrome.tabs.onUpdated.addListener(onUpdated);
    return () => {
      chrome.tabs.onActivated.removeListener(callback);
      chrome.tabs.onUpdated.removeListener(onUpdated);
    };
  }

  public async openTab(url: string): Promise<void> {
    if (!isWebPage(url) && !BROWSER_PAGES.has(url)) throw new Error(`Can't open ${url}.`);
    await chrome.tabs.create({ url });
  }

  // Opens a web page in a new tab, behind the current one: the panel stays on the page it shows.
  // Needs no permission (tabs.create never does).
  public async openInBackgroundTab(url: string): Promise<void> {
    if (!isWebPage(url)) throw new Error(`Can't open ${url}.`);
    await chrome.tabs.create({ url, active: false });
  }

  // Navigates the tab shown next to the panel.
  public async openInActiveTab(url: string): Promise<void> {
    if (!isWebPage(url)) throw new Error(`Can't open ${url}.`);
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined) throw new Error('No active tab.');
    await chrome.tabs.update(tab.id, { url });
  }
}

// An http(s) URL: never a script, data or extension URL, whatever storage holds.
function isWebPage(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

export const chromeApiService = ChromeApiService.getInstance();
