import {
  Component,
  getChildComponents,
  html,
  // @ts-ignore : function used in HTML template
  nutinFor,
  // @ts-ignore : function used in HTML template
  nutinIf,
  plural,
  // @ts-ignore : function used in HTML template
  raw,
  translate,
} from '../../../core/index.js';
import { delegateActions, removeOverlays } from '../../lib/overlays.js';
import { todayString } from '../../lib/todo-due.js';
import { DuePickerComponent } from '../due-picker/due-picker.component.js';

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
  // Given by to-do lists only: shows "Set due date…", whose picker gives the selected open to-dos
  // a date (null: removes theirs). dueRemovable: some of them have one.
  onSetDue?: (due: string | null) => void;
  dueRemovable?: () => boolean;
  onMove: () => void;
  // Copies them to the clipboard; selecting goes on (Copy then Delete is a cut).
  onCopy: () => void;
  // Downloads them as one file, in the Format setting; selecting goes on.
  onDownload: () => void;
  // Downloads them as a ZIP holding one file each; selecting goes on.
  onDownloadZip: () => void;
  onCancel: () => void;
}

// What the list last said about the selection (see update).
interface ISelectionState {
  count: number;
  moveBlocked: boolean;
  doneBlocked: boolean;
}

type SelectionAction = 'copy' | 'download' | 'download-zip' | 'mark-done' | 'set-due' | 'move';

interface ISelectionBarView {
  count: string;
  moreLabel: string;
  moveBlockedHint: string;
  actions: { value: SelectionAction; label: string }[];
  // "Set due date…" picked: its date picker shows above.
  picking: boolean;
}

// The menu's id: its overlay moves to <body>, out of the bar's element.
const MENU_ID = 'selection-menu';

// @ts-ignore : variable(s) used in HTML template
const templateFn = ({ count, moreLabel, moveBlockedHint, actions, picking }: ISelectionBarView) => html`__TEMPLATE_PLACEHOLDER__`;

/**
 * What a list's footer shows while items are being selected: how many, and what to do with them.
 * Always the same three buttons, in the order of a site's in "Manage by site": a "⋯" menu with
 * the other actions (Copy to clipboard, Download as one file, Download as separate files (.zip), Mark as done for to-dos,
 * Move to the tab's other scope, in the items' menu order), Delete, and Cancel. The list keeps it while selecting and hands it each new count through update(),
 * which patches it in place: the focus stays on the checkbox that was just toggled.
 * The menu is an a11y-elements overlay, which moves itself to <body>: the bar removes it before
 * each render and when destroyed, and delegates its clicks (see lib/overlays.ts).
 */
export class SelectionBarComponent extends Component<HTMLElement, ISelectionBarView> {
  private readonly _bar: ISelectionBarConfig;
  // The last state given (see update): a render (the picker opening or closing) shows it again.
  private _state: ISelectionState = { count: 0, moveBlocked: false, doneBlocked: false };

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
          { value: 'download', label: translate('action_download_one_file') },
          { value: 'download-zip', label: translate('action_download_zip') },
          ...(bar.onDone ? [{ value: 'mark-done' as const, label: translate('button_mark_done') }] : []),
          ...(bar.onSetDue ? [{ value: 'set-due' as const, label: translate('action_set_due') }] : []),
          { value: 'move', label: translate(bar.target === 'site' ? 'action_move_to_site' : 'action_move_to_page') },
        ],
        picking: false,
      },
    });
    this._bar = bar;
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    return [{
      selector: 'due-picker',
      factory: (el) => new DuePickerComponent(el, {
        label: translate('label_due_date'),
        min: todayString(Date.now()),
        minMessage: translate('error_due_past'),
        canRemove: this._bar.dueRemovable?.() ?? false,
        onSet: (due) => this.setDue(due),
        onRemove: () => this.setDue(null),
        onCancel: () => this.stopPicking(),
      }),
    }];
  }

  // The picker closes, then the list dates the selection (and decides where the focus goes).
  private setDue(due: string | null): void {
    this.stopPicking({ focus: false });
    this._bar.onSetDue?.(due);
  }

  // Closed (Cancel, Escape, a change of selection): the focus back on "⋯".
  private stopPicking({ focus = true }: { focus?: boolean } = {}): void {
    this.config = { ...this.config, picking: false };
    this.render();
    if (focus) this.element.querySelector<HTMLElement>('.selection-bar__more')?.focus();
  }

  // The list calls it on every change and once it's rendered: a re-created bar shows the state too.
  // doneBlocked: none of the selected ones is still open. A blocked action stays in the menu,
  // read out but inert (aria-disabled, skipped by the arrow keys), as in the items' menus.
  public update(count: number, moveBlocked: boolean, doneBlocked = false): void {
    // A change of selection closes the picker: what it would date has changed.
    const changed = count !== this._state.count;
    this._state = { count, moveBlocked, doneBlocked };
    if (this.config.picking && changed) {
      this.stopPicking();
      return;
    }
    const countEl = this.element.querySelector('.selection-bar__count');
    if (countEl) countEl.textContent = countText(count, this._bar.kind);
    this.element.querySelector('.selection-bar__delete')?.toggleAttribute('disabled', count === 0);
    this.element.querySelector('.selection-bar__more')?.toggleAttribute('disabled', count === 0);
    this.blockAction('mark-done', doneBlocked);
    // Done to-dos keep their date: as for "Mark as done", some must be open.
    this.blockAction('set-due', doneBlocked);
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
    const { count, moveBlocked, doneBlocked } = this._state;
    this.update(count, moveBlocked, doneBlocked);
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
      case 'download': this._bar.onDownload(); break;
      case 'download-zip': this._bar.onDownloadZip(); break;
      case 'mark-done': this._bar.onDone?.(); break;
      case 'set-due': this.startPicking(); break;
      case 'move': this._bar.onMove(); break;
    }
  }

  private startPicking(): void {
    this.config = { ...this.config, picking: true };
    this.render();
    getChildComponents(this, DuePickerComponent)[0]?.open();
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
