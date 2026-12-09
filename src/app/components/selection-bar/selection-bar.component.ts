import {
  Component,
  html,
  // @ts-ignore : function used in HTML template
  nutinIf,
} from '../../../core/index.js';
import {
  plural,
  // @ts-ignore : function used in HTML template
  translate,
} from '../../lib/i18n.js';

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
  onCancel: () => void;
}

interface ISelectionBarView {
  target: NoteScope;
  count: string;
  moveBlockedHint: string;
  markable: boolean;
}

// @ts-ignore : variable(s) used in HTML template
const templateFn = ({ target, count, moveBlockedHint, markable }: ISelectionBarView) => html`__TEMPLATE_PLACEHOLDER__`;

/**
 * What a list's footer shows while items are being selected: how many, and what to do with them
 * (Delete, Mark as done for to-dos, Move to the tab's other scope, Copy, Cancel). The list keeps it while selecting and hands it
 * each new count through update(), which patches it in place: the focus stays on the checkbox
 * that was just toggled.
 */
export class SelectionBarComponent extends Component<HTMLElement, ISelectionBarView> {
  private readonly _bar: ISelectionBarConfig;

  constructor(mountTarget: HTMLElement, bar: ISelectionBarConfig) {
    super({
      templateFn,
      mountTarget,
      props: { className: 'selection-bar' },
      config: { target: bar.target, count: countText(0, bar.kind), moveBlockedHint: bar.moveBlockedHint, markable: !!bar.onDone },
    });
    this._bar = bar;
  }

  // The list calls it on every change and once it's rendered: a re-created bar shows the state too.
  // doneBlocked: none of the selected ones is still open.
  public update(count: number, moveBlocked: boolean, doneBlocked = false): void {
    const countEl = this.element.querySelector('.selection-bar__count');
    if (countEl) countEl.textContent = countText(count, this._bar.kind);
    this.element.querySelector('.selection-bar__delete')?.toggleAttribute('disabled', count === 0);
    this.element.querySelector('.selection-bar__done')?.toggleAttribute('disabled', count === 0 || doneBlocked);
    this.element.querySelector('.selection-bar__move')?.toggleAttribute('disabled', count === 0 || moveBlocked);
    this.element.querySelector('.selection-bar__copy')?.toggleAttribute('disabled', count === 0);
    const hint = this.element.querySelector<HTMLElement>('.selection-bar__hint');
    if (hint) hint.hidden = !moveBlocked;
  }

  // @ts-ignore : function used in HTML template
  private _delete(): void {
    this._bar.onDelete();
  }

  // @ts-ignore : function used in HTML template
  private _done(): void {
    this._bar.onDone?.();
  }

  // @ts-ignore : function used in HTML template
  private _move(): void {
    this._bar.onMove();
  }

  // @ts-ignore : function used in HTML template
  private _copy(): void {
    this._bar.onCopy();
  }

  // @ts-ignore : function used in HTML template
  private _cancel(): void {
    this._bar.onCancel();
  }
}

export function countText(count: number, kind: ScopeContentKind): string {
  return plural(kind === 'notes' ? 'selection_count_notes' : 'selection_count_todos', count);
}
