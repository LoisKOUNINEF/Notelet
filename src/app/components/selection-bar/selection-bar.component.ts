import {
  Component,
  html,
  // @ts-ignore : function used in HTML template
  nutinFor,
  // @ts-ignore : function used in HTML template
  nutinIf,
  // @ts-ignore : function used in HTML template
  raw,
} from '../../../core/index.js';
import {
  plural,
  translate,
} from '../../lib/i18n.js';
import { delegateActions, removeOverlays } from '../../lib/overlays.js';

export interface ISelectionBarConfig {
  // What's selected: names it in the count ("2 notes selected").
  kind: ScopeContentKind;
  // Where Move sends the items: "site" or "page".
  target: NoteScope;
  // Shown under the actions while Move is unavailable, e.g. "Done to-dos can't be moved."
  moveBlockedHint: string;
  onDelete: () => void;
  // Given by to-do lists only: shows "Mark as done".
  onDone?: () => void;
  onMove: () => void;
  // Copies them to the clipboard; selecting goes on (Copy then Delete is a cut).
  onCopy: () => void;
  // Downloads them as one file, as .txt or .md; selecting goes on.
  onDownload: (format: 'txt' | 'md') => void;
  // Downloads them as a ZIP holding one file each; selecting goes on.
  onDownloadZip: () => void;
  onCancel: () => void;
}

type SelectionAction = 'copy' | 'download-txt' | 'download-md' | 'download-zip' | 'mark-done' | 'move';

interface ISelectionBarView {
  count: string;
  moreLabel: string;
  moveBlockedHint: string;
  actions: { value: SelectionAction; label: string }[];
}

// The menu's id: its overlay moves to <body>, out of the bar's element.
const MENU_ID = 'selection-menu';

// @ts-ignore : variable(s) used in HTML template
const templateFn = ({ count, moreLabel, moveBlockedHint, actions }: ISelectionBarView) => html`__TEMPLATE_PLACEHOLDER__`;

/**
 * What a list's footer shows while items are being selected: how many, and what to do with them.
 * Always the same three buttons, in the order of a site's in "Manage by site": a "⋯" menu with
 * the other actions (Copy, Download as .txt/.md/separate files (.zip), Mark as done for to-dos,
 * Move to the tab's other scope, in the items' menu order), Delete, and Cancel. The list keeps it while selecting and hands it each new count through update(),
 * which patches it in place: the focus stays on the checkbox that was just toggled.
 * The menu is an a11y-elements overlay, which moves itself to <body>: the bar removes it before
 * each render and when destroyed, and delegates its clicks (see lib/overlays.ts).
 */
export class SelectionBarComponent extends Component<HTMLElement, ISelectionBarView> {
  private readonly _bar: ISelectionBarConfig;

  constructor(mountTarget: HTMLElement, bar: ISelectionBarConfig) {
    super({
      templateFn,
      mountTarget,
      props: { className: 'selection-bar' },
      config: {
        count: countText(0, bar.kind),
        moreLabel: translate(bar.kind === 'notes' ? 'selection_menu_label_notes' : 'selection_menu_label_todos'),
        moveBlockedHint: bar.moveBlockedHint,
        actions: [
          { value: 'copy', label: translate('action_copy') },
          { value: 'download-txt', label: translate('action_download_txt') },
          { value: 'download-md', label: translate('action_download_md') },
          { value: 'download-zip', label: translate('action_download_zip') },
          ...(bar.onDone ? [{ value: 'mark-done' as const, label: translate('button_mark_done') }] : []),
          { value: 'move', label: translate(bar.target === 'site' ? 'action_move_to_site' : 'action_move_to_page') },
        ],
      },
    });
    this._bar = bar;
  }

  // The list calls it on every change and once it's rendered: a re-created bar shows the state too.
  // doneBlocked: none of the selected ones is still open. A blocked action stays in the menu,
  // read out but inert (aria-disabled, skipped by the arrow keys), as in the items' menus.
  public update(count: number, moveBlocked: boolean, doneBlocked = false): void {
    const countEl = this.element.querySelector('.selection-bar__count');
    if (countEl) countEl.textContent = countText(count, this._bar.kind);
    this.element.querySelector('.selection-bar__delete')?.toggleAttribute('disabled', count === 0);
    this.element.querySelector('.selection-bar__more')?.toggleAttribute('disabled', count === 0);
    this.blockAction('mark-done', doneBlocked);
    this.blockAction('move', moveBlocked);
    const hint = this.element.querySelector<HTMLElement>('.selection-bar__hint');
    if (hint) hint.hidden = !moveBlocked;
  }

  private blockAction(action: SelectionAction, blocked: boolean): void {
    const item = document.getElementById(MENU_ID)?.querySelector(`[data-action="${action}"]`);
    if (blocked) item?.setAttribute('aria-disabled', 'true');
    else item?.removeAttribute('aria-disabled');
  }

  protected override onBeforeRender(): void {
    removeOverlays(this.element, '.selection-bar__overlays');
    super.onBeforeRender();
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    const menu = delegateActions(MENU_ID, (action) => {
      const item = document.getElementById(MENU_ID)?.querySelector(`[data-action="${action}"]`);
      if (item?.getAttribute('aria-disabled') !== 'true') this.onAction(action as SelectionAction);
    });
    if (menu) this.eventListeners.push(menu);
  }

  protected override onBeforeDestroy(): void {
    removeOverlays(this.element, '.selection-bar__overlays');
    super.onBeforeDestroy();
  }

  private onAction(action: SelectionAction): void {
    switch (action) {
      case 'copy': this._bar.onCopy(); break;
      case 'download-txt': this._bar.onDownload('txt'); break;
      case 'download-md': this._bar.onDownload('md'); break;
      case 'download-zip': this._bar.onDownloadZip(); break;
      case 'mark-done': this._bar.onDone?.(); break;
      case 'move': this._bar.onMove(); break;
    }
  }

  // @ts-ignore : function used in HTML template
  private _delete(): void {
    this._bar.onDelete();
  }

  // @ts-ignore : function used in HTML template
  private _cancel(): void {
    this._bar.onCancel();
  }
}

export function countText(count: number, kind: ScopeContentKind): string {
  return plural(kind === 'notes' ? 'selection_count_notes' : 'selection_count_todos', count);
}
