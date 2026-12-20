import {
  Component,
  html,
  nutinIf,
  plural,
  translate,
} from '../../../core/index.js';
import { announce } from 'a11y-elements/core';
import { runAction, runUndoable } from '../../lib/ui/actions.js';
import { downloadWithToast } from '../../lib/ui/download.js';
import { siteFile, siteZip } from '../../lib/download-files.js';
import { homeOf } from '../../lib/scope-keys.js';
import { editOnClick } from '../../lib/card-click.js';
import { countsOfKeyed, countsOfLists, countsText, countsTotal, type ICounts } from '../../lib/counts.js';
import { editedAgo, patchTimeAgo } from '../../lib/ui/time-ago.js';
import { activeTabService } from '../../services/active-tab/active-tab.service.js';
import { chromeApiService } from '../../services/chrome-api/chrome-api.service.js';
import { confirmService } from '../../services/confirm/confirm.service.js';
import { scopeStoreService, type IMovedSite, type ISiteSummary } from '../../services/scope-store/scope-store.service.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { focusAfterLeaving } from '../../lib/focus.js';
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

type SiteMenuAction = 'open-tab' | 'move-site' | 'move-page' | 'download-file' | 'download-zip';

const templateFn = ({ site, counts, current, url }: ISiteRowView) => html`__TEMPLATE_PLACEHOLDER__`;

/**
 * One site in "Manage by site": its domain, how many notes and to-dos it holds (its pages'
 * included), when they were last edited, a "Delete all" button for everything and, last, a "⋯"
 * menu ("Open in a new tab", "Move all to this site (n)", "Move all to this page (n)", "Download
 * all as one file (n)", "Download all as .zip (n)", the moves disabled when there's nowhere to move).
 * Moves go to the active tab's site or page, and are undoable; the delete is asked first and
 * undoable. Another site's card opens its home page in the active tab, like a page in "Pages on
 * this site".
 */
export class SiteRowComponent extends Component<HTMLElement, ISiteRowView> {
  private readonly _site: ISiteSummary;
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
      config: { site, counts: rowCounts(site), current, url: homeOf(site.site) },
    });
    this._site = site;
    // Lets a row leaving the list hand the focus to this one (see focusAfterLeaving).
    this.element.dataset.site = site.site;
    this._lastFocus = options.lastFocus;
    this._canMove = !current && options.currentSite !== null;
    // Only its own <time> changes as minutes pass.
    this.listen('minute-tick', () => patchTimeAgo(this.element, '.site-row__meta time', this._site.lastEdited));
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
  // have notes). Deleting is the row's own "Delete all" button.
  private menuActions(): IMenuAction<SiteMenuAction>[] {
    const all = this._site.notes + this._site.todos;
    return [
      { value: 'open-tab', label: translate('menu_open_new_tab'), disabled: this.config.current },
      { value: 'move-site', label: translate('site_menu_move_to_site', all), disabled: !this._canMove },
      { value: 'move-page', label: translate('site_menu_move_to_page', all), disabled: !this._canMove },
      { value: 'download-file', label: translate('site_menu_download_file', all) },
      { value: 'download-zip', label: translate('site_menu_download_zip', all) },
    ];
  }

  private onMenuAction(action: SiteMenuAction): void {
    switch (action) {
      case 'open-tab': void this.openInNewTab(); break;
      case 'move-site': void this.moveTo('site'); break;
      case 'move-page': void this.moveTo('page'); break;
      case 'download-file': void this.downloadAll('file'); break;
      case 'download-zip': void this.downloadAll('zip'); break;
    }
  }

  protected async _open(): Promise<void> {
    await runAction(translate('error_open_site'), () => chromeApiService.openBesideActiveTab(this.config.url));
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
    await runUndoable(translate('error_move_site'), () => scopeStoreService.moveSite(site, scope, keys[scope]), (moved) => {
      const counts = movedCounts(moved);
      return countsTotal(counts) === 0 ? null : {
        message: plural(scope === 'site' ? 'toast_site_moved_to_site' : 'toast_site_moved_to_page', countsTotal(counts), site, countsText(counts)),
        undo: () => scopeStoreService.moveSiteBack(moved),
        failure: translate('error_move_them_back'),
        tone: 'success',
      };
    }, { focus: this.focusAfterLeaving() });
  }

  // Everything on the site, its pages' included, in the Format: one readable file (see siteFile),
  // or one file each in a ZIP (see siteZip). Read when picked, as moveTo(): the counts in the toast
  // are what the file holds.
  private async downloadAll(as: 'file' | 'zip'): Promise<void> {
    const { site } = this._site;
    const lists = await runAction(translate('error_download'), () => scopeStoreService.listSiteLists(site));
    if (!lists || lists.length === 0) return;
    const counts = countsOfLists(lists);
    const file = (as === 'file' ? siteFile : siteZip)(site, lists, settingsService.format);
    await downloadWithToast(file, plural('toast_site_downloading', countsTotal(counts), site, countsText(counts), file.name));
  }

  // Asked with the counts shown; the toast says what was actually deleted (another window may have
  // added or deleted some since the list was read).
  protected async _delete(): Promise<void> {
    const { site } = this._site;
    const confirmed = await confirmService.ask({
      title: translate('confirm_delete_site_title', site),
      message: plural('confirm_delete_site', countsTotal(this._site), countsText(this._site)),
      confirmLabel: translate('button_delete'),
    });
    if (!confirmed) return;

    await runUndoable(translate('error_delete_site'), () => scopeStoreService.removeSite(site), (removed) => {
      const counts = countsOfKeyed(removed);
      return countsTotal(counts) === 0 ? null : {
        message: plural('toast_site_deleted', countsTotal(counts), site, countsText(counts)),
        undo: () => scopeStoreService.restoreRemoved(removed),
        failure: translate('error_restore_them'),
      };
    }, { focus: this.focusAfterLeaving() });
  }

  // Once this row is gone, the next one takes its place (else the previous one, else the order).
  private focusAfterLeaving(): string[] {
    return focusAfterLeaving(this.element, { idAttribute: 'site', control: '.site-row__delete', fallback: [this._lastFocus] });
  }
}

function movedCounts({ notes, todos }: IMovedSite): ICounts {
  return { notes: notes.moved.length, todos: todos.moved.length };
}

// What it holds, and how many of its to-dos are overdue: "2 notes and 4 to-dos · 1 overdue".
function rowCounts(site: ISiteSummary): string {
  const counts = countsText(site);
  return site.overdueTodos > 0 ? translate('count_with_overdue', counts, plural('count_overdue', site.overdueTodos)) : counts;
}
