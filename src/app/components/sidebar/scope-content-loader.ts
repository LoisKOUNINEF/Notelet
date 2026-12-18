import { translate } from '../../../core/index.js';
import { failureMessage } from '../../lib/errors.js';
import { STALE, latestOnly } from '../../lib/latest-only.js';
import { isSitePageKey, storageKey } from '../../lib/scope-keys.js';
import { notifierService } from '../../services/notifier/notifier.service.js';
import { scopeStoreService, type ISitePage, type ScopedContent } from '../../services/scope-store/scope-store.service.js';

export interface IScopeContentLoaderOptions {
  // The "This site" tab shows: only then are the site's pages listed (it reads the whole storage area).
  wantsSitePages: () => boolean;
  // The active tab's lists were loaded (or failed to: what was shown stays).
  onContent: () => void;
  // The site's pages were listed.
  onSitePages: () => void;
}

// Before the first load (or after a failed one): empty lists rather than a panel stuck loading.
export const EMPTY_CONTENT: ScopedContent = { page: { notes: [], todos: [] }, site: { notes: [], todos: [] } };

const SCOPES: NoteScope[] = ['page', 'site'];
const KINDS: ScopeContentKind[] = ['notes', 'todos'];

/**
 * What the side panel shows for the active tab: its page's and site's notes and to-dos, and the
 * site's pages that have some ("This site" tab). Loaded again when the tab moves (follow) or what
 * it shows changes (reload); only the latest load's result is kept, however the reads resolve.
 */
export class ScopeContentLoader {
  private _keys: IScopeKeys | null;
  private _content: ScopedContent | null = null;
  // Another page of the same site is loading.
  private _pageLoading = false;
  private _sitePages: ISitePage[] | null = null;
  private readonly _options: IScopeContentLoaderOptions;
  private readonly _loadContent = latestOnly((keys: IScopeKeys) => scopeStoreService.load(keys));
  private readonly _listSitePages = latestOnly((site: string) => scopeStoreService.listSitePages(site));

  constructor(keys: IScopeKeys | null, options: IScopeContentLoaderOptions) {
    this._keys = keys;
    this._options = options;
  }

  public get keys(): IScopeKeys | null {
    return this._keys;
  }

  // null until the first load ends.
  public get content(): ScopedContent | null {
    return this._content;
  }

  public get pageLoading(): boolean {
    return this._pageLoading;
  }

  // null until listed (or while not wanted).
  public get sitePages(): ISitePage[] | null {
    return this._sitePages;
  }

  public start(): void {
    void this.loadContent();
  }

  // The active tab moved. On the same site, the "This site" lists and pages are kept as they are:
  // only the page's content is new.
  public follow(keys: IScopeKeys | null): void {
    const site = keys && keys.site === this._keys?.site ? this._content?.site : undefined;
    const sameSite = site !== undefined;
    this._keys = keys;
    this._content = site ? { page: EMPTY_CONTENT.page, site } : null;
    this._pageLoading = sameSite;
    void this.loadContent();
    if (sameSite) return;
    this._sitePages = null;
    void this.loadSitePages();
  }

  // Something changed (here, in another window, or the storage area: `changed` null). Other sites'
  // changes cost nothing.
  public reload(changed: string[] | null): void {
    const keys = this._keys;
    if (!keys) return;
    const shown = SCOPES.flatMap((scope) => KINDS.map((kind) => storageKey(kind, scope, keys[scope])));
    if (!changed || changed.some((key) => shown.includes(key))) void this.loadContent();
    if (changed && !changed.some((key) => isSitePageKey(key, keys.site))) return;
    if (this._options.wantsSitePages()) void this.loadSitePages();
    else this._sitePages = null;
  }

  // The "This site" tab now shows: its pages, unless they're listed already.
  public showSitePages(): void {
    if (this._sitePages === null) void this.loadSitePages();
  }

  private async loadContent(): Promise<void> {
    const keys = this._keys;
    if (!keys) {
      this._loadContent.cancel();
      return;
    }
    let content: ScopedContent | typeof STALE;
    try {
      content = await this._loadContent(keys);
    } catch (error) {
      notifierService.error(failureMessage(translate('error_load_notes'), error));
      content = this._content ?? EMPTY_CONTENT;
    }
    if (content === STALE) return;
    this._content = content;
    this._pageLoading = false;
    this._options.onContent();
  }

  private async loadSitePages(): Promise<void> {
    const keys = this._keys;
    if (!keys || !this._options.wantsSitePages()) {
      this._listSitePages.cancel();
      return;
    }
    let pages: ISitePage[] | typeof STALE;
    try {
      pages = await this._listSitePages(keys.site);
    } catch (error) {
      notifierService.error(failureMessage(translate('error_list_site_pages'), error));
      pages = this._sitePages ?? [];
    }
    if (pages === STALE) return;
    this._sitePages = pages;
    this._options.onSitePages();
  }
}
