import { translate } from '../../../core/index.js';
import { announce } from 'a11y-elements/core';
import { revealDoneGroup } from '../../lib/done-group.js';
import { shortPath } from '../../lib/labels.js';
import { homeOf, hostOf, pageLabelOf } from '../../lib/scope-keys.js';
import type { ISearchEntry } from '../../lib/search.js';
import { flashItem } from '../../lib/search-view.js';
import { runAction } from '../../lib/ui/actions.js';
import { chromeApiService } from '../../services/chrome-api/chrome-api.service.js';
import { noteCard, noteFocusTargets } from '../note-item/note-item.component.js';
import { todoCard, todoFocusTargets } from '../todo-item/todo-item.component.js';

export interface IResultRevealerOptions {
  // The active tab's keys.
  keys: () => IScopeKeys | null;
  isDestroyed: () => boolean;
  // Shows the notes on that scope and kind's tab, the focus on the first of `focus` found.
  show: (scope: NoteScope, kind: ScopeContentKind, focus: string[]) => void;
  // Goes back to the notes while the result's page opens.
  leave: () => void;
}

// A result opened on another page: shown once the active tab is there and its lists are loaded.
interface IPendingReveal {
  scope: NoteScope;
  key: string;
  kind: ScopeContentKind;
  item: IScopeItem;
  until: Timestamp;
}

// A navigation can go through other URLs (redirects) before it lands.
const REVEAL_WAIT = 15_000;

/**
 * Opens a search or calendar result. On this page or site, its tab is shown and the item focused.
 * Elsewhere, its page opens in a new tab beside this one and the item is shown once the panel follows (see
 * revealPending); in the background (Ctrl/⌘+click), a new tab behind this one, the search staying
 * open.
 */
export class ResultRevealer {
  private readonly _options: IResultRevealerOptions;
  private _pending: IPendingReveal | null = null;

  constructor(options: IResultRevealerOptions) {
    this._options = options;
  }

  // The search opened again: a result opened before it no longer waits.
  public clear(): void {
    this._pending = null;
  }

  public async open({ kind, item }: ISearchEntry, background: boolean): Promise<void> {
    const url = item.scope === 'site' ? homeOf(item.key) : item.key;
    if (background) {
      await this.openInBackground(url, item);
      return;
    }
    const keys = this._options.keys();
    if (keys && keys[item.scope] === item.key) {
      this._pending = null;
      await this.reveal(item.scope, kind, item);
      return;
    }
    this._pending = { scope: item.scope, key: item.key, kind, item, until: Date.now() + REVEAL_WAIT };
    this._options.leave();
    const opened = await runAction(translate('error_open_page'), async () => {
      await chromeApiService.openBesideActiveTab(url);
      return true;
    });
    if (!opened) this._pending = null;
  }

  // Once the active tab's lists are loaded: the result opened there, if it's that page or site.
  public revealPending(): void {
    const pending = this._pending;
    const keys = this._options.keys();
    if (!pending || !keys) return;
    if (Date.now() > pending.until) {
      this._pending = null;
      return;
    }
    if (keys[pending.scope] !== pending.key) return;
    this._pending = null;
    void this.reveal(pending.scope, pending.kind, pending.item);
  }

  private async openInBackground(url: string, item: IScopeItem): Promise<void> {
    const opened = await runAction(translate('error_open_page'), async () => {
      await chromeApiService.openInBackgroundTab(url);
      return true;
    });
    if (!opened) return;
    const path = item.scope === 'site' ? item.key : `${hostOf(item.key) ?? ''}${pageLabelOf(item.key)}`;
    announce(translate('announce_opened_new_tab', shortPath(path)));
  }

  // The item's tab, and the focus on it, briefly highlighted.
  private async reveal(scope: NoteScope, kind: ScopeContentKind, item: IScopeItem): Promise<void> {
    const todo = kind === 'todos' ? (item as ITodo) : null;
    if (todo?.done) await revealDoneGroup();
    if (this._options.isDestroyed()) return;
    const card = todo ? todoCard(item.id) : noteCard(item.id);
    const focus = todo ? todoFocusTargets(todo) : noteFocusTargets(item.id);
    this._options.show(scope, kind, [...focus, `#kind-tab-${kind}`]);
    flashItem(card);
  }
}
