import {
  Component,
  html,
  // @ts-ignore : function used in HTML template
  nutinIf,
} from '../../../core/index.js';
import { announce } from 'a11y-elements/core';
import { runAction } from '../../lib/actions.js';
import { downloadWithToast } from '../../lib/download.js';
import { siteZip } from '../../lib/file-names.js';
import { editOnClick } from '../../lib/card-click.js';
import { countsText, countsTotal, type ICounts } from '../../lib/counts.js';
import { plural, translate } from '../../lib/i18n.js';
import {
  // @ts-ignore : function used in HTML template
  formatDateTime,
  formatTimeAgo,
} from '../../lib/pipes.js';
import { activeTabService } from '../../services/active-tab/active-tab.service.js';
import { chromeApiService } from '../../services/chrome-api/chrome-api.service.js';
import { confirmService } from '../../services/confirm/confirm.service.js';
import { notifierService } from '../../services/notifier/notifier.service.js';
import { scopeStoreService, type IMovedSite, type RemovedItems } from '../../services/scope-store/scope-store.service.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { ItemMenuComponent, type IMenuAction } from '../item-menu/item-menu.component.js';

// What the site manager passes to each row, besides the site (see createCatalogComponents).
export interface ISiteRowOptions {
  // The active tab's site, marked as "current" for orientation.
  currentSite: string | null;
  // Where the focus goes once the last row is deleted.
  lastFocus: string;
}

interface ISiteRowView {
  site: ISiteSummary;
  counts: string;
  current: boolean;
  // Its home page, opened by a click on it or "Open in a new tab".
  url: string;
}

type SiteMenuAction = 'open-tab' | 'move-site' | 'move-page' | 'download-zip' | 'delete-notes' | 'delete-todos';

// @ts-ignore : variable(s) used in HTML template
const templateFn = ({ site, counts, current, url }: ISiteRowView) => html`__TEMPLATE_PLACEHOLDER__`;

/**
 * One site in "Manage by site": its domain, how many notes and to-dos it holds (its pages'
 * included), when they were last edited, a "⋯" menu ("Open in a new tab", "Move all to this
 * site (n)", "Move all to this page (n)", "Download all as .zip (n)", "Delete all notes (n)", "Delete all to-dos (n)", each disabled
 * when there's nothing to do) and a "Delete all" for everything. Moves go to the active tab's
 * site or page, and are undoable; deletes are asked first and undoable. Another site's card opens its home page in
 * the active tab, like a page in "Pages on this site".
 */
export class SiteRowComponent extends Component<HTMLElement, ISiteRowView> {
  private _site: ISiteSummary;
  private readonly _lastFocus: string;
  // Another site than the active tab's, while that tab can have notes: it can be moved there.
  private readonly _canMove: boolean;

  constructor(mountTarget: HTMLElement, config: ISiteSummary & { index: number }, options: ISiteRowOptions) {
    const { index: _index, ...site } = config;
    const current = site.site === options.currentSite;
    super({
      templateFn,
      mountTarget,
      props: { className: 'site-row' },
      config: { site, counts: countsText(site), current, url: homeOf(site.site) },
    });
    this._site = site;
    this._lastFocus = options.lastFocus;
    this._canMove = !current && options.currentSite !== null;
    // Only its own <time> changes as minutes pass.
    this.listen('minute-tick', () => {
      const time = this.element.querySelector('.site-row__meta time');
      if (time) time.textContent = formatTimeAgo(this._site.lastEdited);
    });
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    return [{
      selector: 'item-menu',
      factory: (el) => new ItemMenuComponent<SiteMenuAction>(el, {
        id: `site-row-${this._site.site}`,
        name: this._site.site,
        actions: this.menuActions(),
        onAction: (action) => this.onMenuAction(action),
      }),
    }];
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    if (!this.config.current) this.eventListeners.push(editOnClick(this.element, () => void this._open()));
  }

  // The current site is already open, and is where the others move to (none when the tab can't
  // have notes); there's nothing to delete of a kind it has none of.
  private menuActions(): IMenuAction<SiteMenuAction>[] {
    const { notes, todos } = this._site;
    const all = notes + todos;
    return [
      { value: 'open-tab', label: translate('menu_open_new_tab'), disabled: this.config.current },
      { value: 'move-site', label: translate('site_menu_move_to_site', all), disabled: !this._canMove },
      { value: 'move-page', label: translate('site_menu_move_to_page', all), disabled: !this._canMove },
      { value: 'download-zip', label: translate('site_menu_download_zip', all) },
      { value: 'delete-notes', label: translate('site_menu_delete_notes', notes), disabled: notes === 0 },
      { value: 'delete-todos', label: translate('site_menu_delete_todos', todos), disabled: todos === 0 },
    ];
  }

  private onMenuAction(action: SiteMenuAction): void {
    switch (action) {
      case 'open-tab': void this.openInNewTab(); break;
      case 'move-site': void this.moveTo('site'); break;
      case 'move-page': void this.moveTo('page'); break;
      case 'download-zip': void this.downloadAll(); break;
      case 'delete-notes': void this.deleteKind('notes'); break;
      case 'delete-todos': void this.deleteKind('todos'); break;
    }
  }

  // @ts-ignore : function used in HTML template
  private async _open(): Promise<void> {
    await runAction(translate('error_open_site'), () => chromeApiService.openInActiveTab(this.config.url));
  }

  // Behind the current tab: nothing else shows it opened, so screen readers are told.
  private async openInNewTab(): Promise<void> {
    const opened = await runAction(translate('error_open_site'), async () => {
      await chromeApiService.openInBackgroundTab(this.config.url);
      return true;
    });
    if (opened) announce(translate('announce_opened_new_tab', this._site.site));
  }

  // Everything on the site, its pages' included, to the active tab's site or page. Read when picked:
  // the rows aren't rebuilt as the tab moves between pages of its site.
  private async moveTo(scope: NoteScope): Promise<void> {
    const keys = activeTabService.keys;
    if (!keys || keys.site === this._site.site) return;
    const { site } = this._site;
    const moved = await runAction(translate('error_move_site'), () => scopeStoreService.moveSite(site, scope, keys[scope]), {
      focus: this.focusAfterLeaving(),
    });
    if (!moved) return;
    const counts = movedCounts(moved);
    if (countsTotal(counts) === 0) return;
    notifierService.undoable(
      plural(scope === 'site' ? 'toast_site_moved_to_site' : 'toast_site_moved_to_page', countsTotal(counts), site, countsText(counts)),
      () => scopeStoreService.moveSiteBack(moved),
      translate('error_move_them_back'),
      'success',
    );
  }

  // "Download all as .zip": everything on the site, its pages' included, one file each (see siteZip).
  // Read when picked, as moveTo(): the counts in the toast are what the file holds.
  private async downloadAll(): Promise<void> {
    const { site } = this._site;
    const lists = await runAction(translate('error_download'), () => scopeStoreService.listSiteLists(site));
    if (!lists || lists.length === 0) return;
    const counts = { notes: 0, todos: 0 };
    for (const list of lists) counts[list.kind] += list.items.length;
    const file = siteZip(site, lists, settingsService.zipFormat);
    await downloadWithToast(file, plural('toast_site_downloading', countsTotal(counts), site, countsText(counts), file.name));
  }

  // @ts-ignore : function used in HTML template
  private async _delete(): Promise<void> {
    const { site } = this._site;
    const counts = countsText(this._site);
    const total = countsTotal(this._site);
    const confirmed = await confirmService.ask({
      title: translate('confirm_delete_site_title', site),
      message: plural('confirm_delete_site', total, counts),
      confirmLabel: translate('button_delete'),
    });
    if (!confirmed) return;

    const removed = await runAction(translate('error_delete_site'), () => scopeStoreService.removeSite(site), {
      focus: this.focusAfterLeaving(),
    });
    if (removed) notifierService.undoable(plural('toast_site_deleted', total, site, counts), () => scopeStoreService.restoreRemoved(removed), translate('error_restore_them'));
  }

  // "Delete all notes (n)" / "Delete all to-dos (n)": that kind only, the site's and its pages'.
  private async deleteKind(kind: ScopeContentKind): Promise<void> {
    const { site } = this._site;
    const notes = kind === 'notes';
    const confirmed = await confirmService.ask({
      title: translate(notes ? 'confirm_delete_site_notes_title' : 'confirm_delete_site_todos_title', site),
      message: plural(notes ? 'confirm_delete_site_notes' : 'confirm_delete_site_todos', this._site[kind]),
      confirmLabel: translate('button_delete'),
    });
    if (!confirmed) return;

    // The other kind left, the row stays (rebuilt with its new counts): back on its "⋯".
    const others = this._site[notes ? 'todos' : 'notes'] > 0;
    const removed = await runAction(translate(notes ? 'error_delete_site_notes' : 'error_delete_site_todos'), () => scopeStoreService.removeSiteKind(site, kind), {
      focus: others ? [`[id="site-row-${site}-more"]`, ...this.focusAfterLeaving()] : this.focusAfterLeaving(),
    });
    if (removed) {
      notifierService.undoable(plural(notes ? 'toast_site_notes_deleted' : 'toast_site_todos_deleted', removedCount(removed), site), () => scopeStoreService.restoreRemoved(removed), translate('error_restore_them'));
    }
  }

  // Once this row is gone, the next one takes its place (else the previous one, else the order).
  private focusAfterLeaving(): string[] {
    const index = Number(this.element.closest<HTMLElement>('[data-index]')?.dataset.index ?? 0);
    return [`[data-index="${index}"] .site-row__delete`, `[data-index="${index - 1}"] .site-row__delete`, this._lastFocus];
  }
}


// A site key is a host without "www." or port: its home page, over https (sites redirect from there).
function homeOf(site: string): string {
  return `https://${site}/`;
}

function movedCounts({ notes, todos }: IMovedSite): ICounts {
  return { notes: notes.moved.length, todos: todos.moved.length };
}

function removedCount(removed: RemovedItems): number {
  return Object.values(removed).reduce((total, items) => total + items.length, 0);
}
