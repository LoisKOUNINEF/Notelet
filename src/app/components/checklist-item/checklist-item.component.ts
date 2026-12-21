import {
  Component,
  html,
  nutinIf,
  raw,
  translate,
} from '../../../core/index.js';
import { foldOptimistically } from '../../lib/ui/actions.js';
import { overflowsOneLine, WidthWatcher } from '../../lib/dom.js';
import { byData } from '../../lib/selectors.js';
import { itemLabel, todoMessage } from '../../lib/labels.js';
import { checkingItem, setDone } from '../../lib/todo-actions.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { DONE_TOGGLE } from '../todo-list/todo-list.selectors.js';

export interface IChecklistItemOptions {
  todo: ITodo;
  // The list is selecting to-dos: the checkbox is disabled meanwhile.
  selecting: boolean;
}

interface IChecklistItemView {
  item: IChecklistItem;
  // Folded down to its first line (see _toggleCollapsed).
  collapsed: boolean;
  selecting: boolean;
}

const templateFn = ({ item, collapsed, selecting }: IChecklistItemView) => html`__TEMPLATE_PLACEHOLDER__`;

/**
 * One item of a checklist, checked right from the checklist.
 * Checked items stay in place; checking the last one moves the whole checklist to "Done".
 * While the list is selecting to-dos, the checkbox is disabled (a click on the text selects the checklist).
 * A text too long for one line gets an arrow beside its checkbox, folding it down to its first
 * line (saved on the item).
 */
export class ChecklistItemComponent extends Component<HTMLElement, IChecklistItemView> {
  private readonly _item: IChecklistItem;
  private readonly _todo: ITodo;
  private readonly _width = new WidthWatcher();

  constructor(mountTarget: HTMLElement, config: IChecklistItem & { index: number }, options: IChecklistItemOptions) {
    const { index: _index, ...item } = config;
    super({
      templateFn,
      mountTarget,
      props: { className: item.done ? 'checklist-item checklist-item--done' : 'checklist-item' },
      config: { item, collapsed: !!item.collapsed, selecting: options.selecting },
    });
    // Lets the checklist find this item's checkbox again after it re-renders (see requestFocus).
    this.element.dataset.itemId = item.id;
    this._item = item;
    this._todo = options.todo;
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

  // The arrow shows only while the text doesn't fit on one line (wrapped, or cut when folded).
  private fitArrow(): void {
    const toggle = this.element.querySelector<HTMLElement>('.checklist-item__toggle');
    const text = this.element.querySelector<HTMLElement>('.checklist-item__text');
    if (toggle && text) toggle.hidden = !overflowsOneLine(text);
  }

  // This item's control, found again once the checklist has re-rendered it.
  private own(control: string): string {
    return `${byData('todo-id', this._todo.id)} ${byData('item-id', this._item.id)} ${control}`;
  }

  // Folded right away; the stored checklist then comes back as a new list item, focus on this arrow.
  protected async _toggleCollapsed(): Promise<void> {
    const collapsed = !this.config.collapsed;
    await foldOptimistically(collapsed, (folded) => {
      this.config = { ...this.config, collapsed: folded };
      this.render();
      this.element.querySelector<HTMLElement>('.checklist-item__toggle')?.focus();
    }, () => scopeStoreService.setItemCollapsed(this._todo, this._item.id, collapsed), {
      failure: translate('error_update_item', itemLabel(this._item.text)),
      arrow: this.own('.checklist-item__toggle'),
    });
  }

  // Checking the last open item moves the checklist to "Done"; unchecking an item of a done
  // checklist reopens it (see setDone for "Done", the date question and the toast).
  protected async _toggle(checked: boolean): Promise<void> {
    if (this.config.selecting) return;
    const id = this._item.id;
    await setDone(this._todo, {
      done: checked && (this._todo.items ?? []).every((item) => item.done || item.id === id),
      wasDone: !!this._todo.done,
      apply: checkingItem(id, checked),
      undo: checkingItem(id, !checked),
      message: (updated) => (updated.done ? translate('toast_checklist_done', itemLabel(updated.text)) : todoMessage('toast_marked_undone', updated)),
      failure: translate('error_update_item', itemLabel(this._item.text)),
    }, {
      gone: () => this.isDestroyed,
      // If "Done" couldn't be unfolded, the checklist leaves the view: the focus goes to the group's toggle.
      focus: (_hidden, reopen) => [...reopen.focus, this.own('.checklist-item__checkbox'), DONE_TOGGLE],
      // The checkbox shows what's stored again.
      onError: () => this.render(),
    });
  }
}
