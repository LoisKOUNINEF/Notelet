import {
  Component,
  html,
  nutinIf,
  plural,
  translate,
} from '../../../core/index.js';
import { announce } from 'a11y-elements/core';
import { runAction, runUndoable } from '../../lib/ui/actions.js';
import { overflowsOneLine, WidthWatcher } from '../../lib/dom.js';
import { focusAfterLeaving } from '../../lib/focus.js';
import { shortPath } from '../../lib/labels.js';
import { chromeApiService } from '../../services/chrome-api/chrome-api.service.js';
import { confirmService } from '../../services/confirm/confirm.service.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { ItemMenuComponent, type IMenuAction } from '../item-menu/item-menu.component.js';

// A page as "Pages on this site" lists it: for the tab's kind only.
export interface ISitePageEntry {
  // Its page key, which is also a URL to open it.
  key: string;
  label: string;
  // How many notes, or to-dos (done ones included): what its actions move or delete.
  count: number;
  countText: string;
  // The active tab's page: shown, but not as a link.
  current: boolean;
}

// What the list passes to each row, besides the page (see createCatalogComponents).
export interface ISitePageRowOptions {
  kind: ScopeContentKind;
  // The active tab's keys: "Move all to this site" sends them to `keys.site`.
  keys: IScopeKeys;
  // Where the focus goes once no row is left.
  lastFocus: string[];
}

interface ISitePageRowView {
  page: ISitePageEntry;
  // Its path cut to one line with "…" (see _toggleFolded).
  folded: boolean;
}

const templateFn = ({ page, folded }: ISitePageRowView) => html`__TEMPLATE_PLACEHOLDER__`;

// The pages whose path was unfolded, for as long as the panel stays open: a row the list
// recreates (new counts, another kind tab) shows its path as the user left it.
const unfolded = new Set<string>();

// Its arrow: where the focus goes back once it folded or unfolded the path.
export const SITE_PAGE_TOGGLE = '.site-page-row__toggle';

type RowMenuAction = 'open-tab' | 'move';

// Its Delete: where the focus goes once a row has left.
const DELETE = '.site-page-row__delete';

// What it says about its notes, or its to-dos: each sentence is its own message.
const PAGE_MESSAGES: Record<ScopeContentKind, {
  menuMove: Nutin.MessageKey;
  moveFailed: Nutin.PluralBase;
  moved: Nutin.PluralBase;
  confirmDelete: Nutin.PluralBase;
  confirmDeleteMessage: Nutin.MessageKey;
  deleteFailed: Nutin.PluralBase;
  deleted: Nutin.PluralBase;
}> = {
  notes: {
    menuMove: 'site_page_menu_move_notes',
    moveFailed: 'error_move_page_notes',
    moved: 'toast_page_notes_moved',
    confirmDelete: 'confirm_delete_page_notes',
    confirmDeleteMessage: 'confirm_delete_page_notes_message',
    deleteFailed: 'error_delete_page_notes',
    deleted: 'toast_page_notes_deleted',
  },
  todos: {
    menuMove: 'site_page_menu_move_todos',
    moveFailed: 'error_move_page_todos',
    moved: 'toast_page_todos_moved',
    confirmDelete: 'confirm_delete_page_todos',
    confirmDeleteMessage: 'confirm_delete_page_todos_message',
    deleteFailed: 'error_delete_page_todos',
    deleted: 'toast_page_todos_deleted',
  },
};

/**
 * One page in "Pages on this site": its path and how many notes or to-dos it holds (a click
 * opens it in the active tab), a "Delete" for all of them (asked first) and, last, a "⋯" menu with
 * "Open in a new tab" (not for the current page) and "Move all notes (or to-dos) to this site". Moving
 * and deleting are undoable. A path too long for one line is cut with "…", with an arrow
 * beside it unfolding it (and folding it back).
 */
export class SitePageRowComponent extends Component<HTMLElement, ISitePageRowView> {
  private readonly _page: ISitePageEntry;
  private readonly _options: ISitePageRowOptions;
  private readonly _width = new WidthWatcher();

  constructor(mountTarget: HTMLElement, config: ISitePageEntry & { index: number }, options: ISitePageRowOptions) {
    const { index: _index, ...page } = config;
    super({ templateFn, mountTarget, props: { className: 'site-page-row' }, config: { page, folded: !unfolded.has(page.key) } });
    // Lets a row leaving the list hand the focus to this one (see focusAfterLeaving).
    this.element.dataset.pageKey = page.key;
    this._page = page;
    this._options = options;
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    return [{
      selector: 'item-menu',
      factory: (el) => new ItemMenuComponent<RowMenuAction>(el, {
        id: `site-page-${this._page.key}`,
        name: this._page.label,
        actions: this.menuActions(),
        onAction: (action) => void (action === 'open-tab' ? this.openInNewTab() : this.moveAll()),
      }),
    }];
  }

  protected override onBeforeRender(): void {
    this._width.stop();
    super.onBeforeRender();
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    this._width.start(this.element, () => this.fitArrow());
  }

  protected override onBeforeDestroy(): void {
    this._width.stop();
    super.onBeforeDestroy();
  }

  // The arrow shows only while the path doesn't fit on one line (wrapped, or cut when folded).
  private fitArrow(): void {
    const toggle = this.element.querySelector<HTMLElement>(SITE_PAGE_TOGGLE);
    const label = this.element.querySelector<HTMLElement>('.site-page-row__label');
    if (toggle && label) toggle.hidden = !overflowsOneLine(label);
  }

  protected _toggleFolded(): void {
    const folded = !this.config.folded;
    if (folded) unfolded.delete(this._page.key);
    else unfolded.add(this._page.key);
    this.config = { ...this.config, folded };
    this.render();
    this.element.querySelector<HTMLElement>(SITE_PAGE_TOGGLE)?.focus();
  }

  // The current page is already open: no "Open in a new tab" for it.
  private menuActions(): IMenuAction<RowMenuAction>[] {
    return [
      ...(this._page.current ? [] : [{ value: 'open-tab' as const, label: translate('menu_open_new_tab') }]),
      { value: 'move', label: translate(PAGE_MESSAGES[this._options.kind].menuMove) },
    ];
  }

  // Behind the current tab: nothing else shows it opened, so screen readers are told.
  private async openInNewTab(): Promise<void> {
    const { key, label } = this._page;
    const opened = await runAction(translate('error_open_page'), async () => {
      await chromeApiService.openInBackgroundTab(key);
      return true;
    });
    if (opened) announce(translate('announce_opened_new_tab', shortPath(label)));
  }

  protected async _open(url: string): Promise<void> {
    await runAction(translate('error_open_page'), () => chromeApiService.openBesideActiveTab(url));
  }

  private async moveAll(): Promise<void> {
    const { kind, keys } = this._options;
    const messages = PAGE_MESSAGES[kind];
    await runUndoable(plural(messages.moveFailed, this._page.count), () => scopeStoreService.moveAll(kind, this._page.key, keys), ({ moved, originals }) => (moved.length === 0 ? null : {
      message: plural(messages.moved, moved.length, shortPath(this._page.label)),
      undo: () => scopeStoreService.moveManyBack(kind, moved, originals),
      failure: translate('error_move_them_back'),
      tone: 'success',
    }), { focus: this.focusAfterLeaving() });
  }

  protected async _delete(): Promise<void> {
    const { kind } = this._options;
    const messages = PAGE_MESSAGES[kind];
    const { count, key, label } = this._page;
    const confirmed = await confirmService.ask({
      title: plural(messages.confirmDelete, count, shortPath(label)),
      message: translate(messages.confirmDeleteMessage, key),
      confirmLabel: translate('button_delete'),
    });
    if (!confirmed) return;

    await runUndoable(plural(messages.deleteFailed, count), () => scopeStoreService.removeAll(kind, 'page', this._page.key), (removed) => (removed.length === 0 ? null : {
      message: plural(messages.deleted, removed.length, shortPath(label)),
      undo: () => scopeStoreService.restoreMany(kind, removed),
      failure: translate('error_restore_them'),
    }), { focus: this.focusAfterLeaving() });
  }

  // Once this row leaves the list, the next one takes its place (else the previous one, else what
  // the list says). Found by their page: the focus can be applied before the list re-renders (by
  // the panel, as its own lists reload), while this row is still there.
  private focusAfterLeaving(): string[] {
    return focusAfterLeaving(this.element, { idAttribute: 'page-key', control: DELETE, fallback: this._options.lastFocus });
  }
}

