import {
  Component,
  getChildComponents,
  html,
  // @ts-ignore : function used in HTML template
  nutinIf,
  plural,
  // @ts-ignore : function used in HTML template
  raw,
  translate,
} from '../../../core/index.js';
import { editOnClick } from '../../lib/card-click.js';
import { copyWithToast } from '../../lib/clipboard.js';
import { downloadWithToast } from '../../lib/download.js';
import { todosFile } from '../../lib/file-names.js';
import { runAction } from '../../lib/actions.js';
import { revealDoneGroup } from '../../lib/done-group.js';
import { onWidthChange, overflowsOneLine } from '../../lib/dom.js';
import { getEditDraft } from '../../lib/drafts.js';
import { byData, clearRequestedFocus } from '../../lib/focus.js';
import { itemLabel, todoMessage } from '../../lib/labels.js';
import { removeOverlays } from '../../lib/overlays.js';
import { todoText } from '../../lib/plain-text.js';
import { dueMin } from '../../lib/due-field.js';
import { askReopen, dropDuePickRequest, takeDuePickRequest } from '../../lib/reopen-overdue.js';
import { dueState, dueTooltip, formatDue, todayString, type DueState } from '../../lib/todo-due.js';
import { confirmService } from '../../services/confirm/confirm.service.js';
import { notifierService } from '../../services/notifier/notifier.service.js';
import { isChecklist, settingItems } from '../../services/scope-store/scope-items.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { ChecklistAddComponent } from '../checklist-add/checklist-add.component.js';
import { ChecklistItemComponent } from '../checklist-item/checklist-item.component.js';
import { DuePickerComponent } from '../due-picker/due-picker.component.js';
import { ItemMenuComponent, type IMenuAction } from '../item-menu/item-menu.component.js';
import { TodoEditorComponent, type ITodoEdit, type ITodoEditDraft } from '../todo-editor/todo-editor.component.js';
import { TODO_COMPOSER_INPUT } from '../todo-composer/todo-composer.component.js';
import { todoCatalog } from '../todo-list/todo-list.selectors.js';

export interface ITodoItemOptions {
  group: 'open' | 'done';
  // Shows the grab handle (when there are at least two). The list's <a11y-reorder> runs the gestures.
  reorderable: boolean;
  // Where "Move to this site/page" sends it.
  keys: IScopeKeys;
  // There are checklists to move a single to-do into ("Move into a checklist…"), read when it's picked.
  hasChecklists: boolean;
  checklists: () => IChecklist[];
  // The list is selecting items; whether this one is, and how to tell the list it changed.
  selecting: boolean;
  isSelected: (id: string) => boolean;
  onSelect: (id: string, selected: boolean) => void;
}

// Its due date's calendar icon: its state (its colour), and what it says.
interface IDueView {
  state: Exclude<DueState, 'none'>;
  // Due today (of the "soon" ones): its left edge is marked too.
  today: boolean;
  label: string;
}

interface ITodoItemView {
  todo: ITodo;
  // Null without a date, or once done.
  due: IDueView | null;
  // A checklist: its name, its items and how many are done.
  items: IChecklistItem[];
  doneCount: number;
  editing: boolean;
  // "Set due date…": its date picker is open under it.
  picking: boolean;
  // Folded (see _toggleCollapsed): a single to-do down to its first line, a checklist down to its
  // name's first line and its progress.
  collapsed: boolean;
  reorderable: boolean;
  // The list is selecting items: a checkbox replaces the actions (see ReorderableList).
  selecting: boolean;
  selected: boolean;
}

type TodoMenuAction = 'copy' | 'download' | 'set-due' | 'mark-done' | 'mark-all-done' | 'move' | 'move-into-checklist';

// @ts-ignore : variable(s) used in HTML template
const templateFn = ({ todo, due, items, doneCount, editing, picking, collapsed, reorderable, selecting, selected }: ITodoItemView) => html`__TEMPLATE_PLACEHOLDER__`;

// The calendar icon after the text: focusable, named by its tooltip's text. Overdue, it also says so
// in words (the pill), not by its colour alone.
// @ts-ignore : function used in HTML template
function dueBadge(id: string, due: IDueView | null): Nutin.Template | string {
  if (!due) return '';
  return html`<span class="todo-item__due todo-item__due--${due.state}" id="todo-${id}-due" tabindex="0" role="img" aria-label="${due.label}">
  <svg class="todo-item__due-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <rect x="3" y="5" width="18" height="16" rx="2"/>
    <path d="M16 3v4M8 3v4M3 10h18"/>
  </svg><span class="todo-item__overdue" aria-hidden="true" ${due.state === 'overdue' ? '' : raw('hidden')}>${translate('due_overdue_pill')}</span>
</span>`;
}

function dueView(todo: ITodo, now: Timestamp): IDueView | null {
  const state = dueState(todo, now);
  return state === 'none' || !todo.due ? null : { state, today: todo.due === todayString(now), label: dueTooltip(todo.due, now) };
}

// Where the overlays (the due date's tooltip) are kept (see lib/overlays.ts).
const OVERLAYS = '.todo-item__overlays';

/**
 * One to-do: a checkbox labelled by its text, and its actions.
 * Only the box checks it: a click on its text opens the editor, like Edit.
 * A text too long for one line gets an arrow beside its checkbox, folding it down to its first
 * line (saved on the to-do); unfolded, its actions then take a row of their own under it.
 *
 * A checklist has no checkbox of its own: its name, then its items, checked one by one; it's done
 * once they all are (see ScopeStoreService.updateWith). Its arrow folds it down to its name's first
 * line and its progress.
 *
 * Adding items to a single to-do makes it a checklist
 * Removing them all makes a checklist single.
 * Items taken out become single to-dos.
 */
export class TodoItemComponent extends Component<HTMLElement, ITodoItemView> {
  private _todo: ITodo;
  private _index: number;
  private _group: ITodoItemOptions['group'];
  private _options: ITodoItemOptions;
  private _editor: TodoEditorComponent | null = null;
  private _stopWatching: (() => void) | null = null;

  constructor(mountTarget: HTMLElement, config: ITodo & { index: number }, options: ITodoItemOptions) {
    const { index, ...todo } = config;
    const items = todo.items ?? [];
    const selected = options.selecting && options.isSelected(todo.id);
    const due = dueView(todo, Date.now());
    // The item's own root, directly inside the catalog's <li>.
    super({
      templateFn,
      mountTarget,
      props: {
        className: ['todo-item', todo.done ? 'todo-item--done' : '', selected ? 'todo-item--selected' : '', due?.state === 'overdue' ? 'todo-item--overdue' : '', due?.today ? 'todo-item--due-today' : '']
          .filter(Boolean).join(' '),
      },
      config: {
        todo,
        due,
        items,
        doneCount: items.filter((item) => item.done).length,
        // An edit left open when this to-do last went away comes back, still open.
        editing: getEditDraft<ITodoEditDraft>('todo', todo.id) !== null,
        // Asked for when it was reopened past its due date (see lib/reopen-overdue.ts).
        picking: takeDuePickRequest(todo),
        collapsed: !!todo.collapsed,
        reorderable: options.reorderable,
        selecting: options.selecting,
        selected,
      },
    });
    // Lets the list find this to-do's controls again after it re-renders (see requestFocus).
    this.element.dataset.todoId = todo.id;
    this._todo = todo;
    this._index = index;
    this._group = options.group;
    this._options = options;
    // A new text size changes what fits on one line: measured again (only its width is watched).
    this.listen('text-size-changed', () => {
      if (!this.config.editing) this.fit();
    });
    // Midnight turns a date's "tomorrow" into "today", and "today" into overdue.
    this.listen('minute-tick', () => this.refreshDue());
  }

  // Patches the calendar icon, its tooltip and the overdue marks when its state changed (at
  // midnight), without a render: focus and an open editor stay as they are.
  private refreshDue(): void {
    const previous = this.config.due;
    const due = dueView(this._todo, Date.now());
    if (!previous || !due || (due.state === previous.state && due.label === previous.label)) return;
    this.config = { ...this.config, due };
    this.element.classList.toggle('todo-item--overdue', due.state === 'overdue');
    this.element.classList.toggle('todo-item--due-today', due.today);
    const badge = this.element.querySelector<HTMLElement>('.todo-item__due');
    if (badge) {
      badge.classList.remove(`todo-item__due--${previous.state}`);
      badge.classList.add(`todo-item__due--${due.state}`);
      badge.setAttribute('aria-label', due.label);
      const pill = badge.querySelector<HTMLElement>('.todo-item__overdue');
      if (pill) pill.hidden = due.state !== 'overdue';
    }
    const tooltip = document.getElementById(`todo-${this._todo.id}-due-tooltip`);
    if (tooltip) tooltip.textContent = due.label;
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    if (this.config.editing) {
      return [{
        selector: 'todo-editor',
        factory: (el) => (this._editor = new TodoEditorComponent(el, {
          todo: this._todo,
          draft: getEditDraft<ITodoEditDraft>('todo', this._todo.id),
          onSave: (edit, { outside }) => void this.save(edit, outside),
          onCancel: () => this.cancel(),
        })),
      }];
    }
    return [
      ...this.createCatalogComponents({
        items: this.config.collapsed ? [] : this.config.items,
        selector: 'checklist',
        elementName: 'checklist-item',
        elementTag: 'li',
        component: ChecklistItemComponent,
        props: { todo: this._todo, selecting: this.config.selecting },
      }),
      // Only in the template while picking.
      {
        selector: 'due-picker',
        factory: (el) => new DuePickerComponent(el, {
          label: translate('label_due_date'),
          value: this._todo.due ?? '',
          min: dueMin(this._todo.due),
          minMessage: translate('error_due_past'),
          canRemove: !!this._todo.due,
          describedBy: `todo-${this._todo.id}-text`,
          onSet: (due) => void this.setDue(due),
          onRemove: () => void this.setDue(null),
          onCancel: () => this.stopPicking(),
        }),
      },
      // Only in the template for a checklist.
      { selector: 'checklist-add', factory: (el) => new ChecklistAddComponent(el, this._todo as IChecklist) },
      {
        selector: 'item-menu',
        factory: (el) => new ItemMenuComponent<TodoMenuAction>(el, {
          id: `todo-${this._todo.id}`,
          name: this._todo.text,
          actions: this.menuActions(),
          onAction: (action) => this.onMenuAction(action),
        }),
      },
    ];
  }

  protected override onBeforeRender(): void {
    removeOverlays(this.element, OVERLAYS);
    this.stopWatching();
    super.onBeforeRender();
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    // A checklist's items are checked by their checkboxes only.
    if (this.config.editing) return;
    this.fit();
    this._stopWatching = onWidthChange(this.element, () => this.fit());
    // While selecting, a click on it (done or not) checks it instead.
    if (this.config.selecting) {
      this.eventListeners.push(editOnClick(this.element, () => this.element.querySelector<HTMLInputElement>('.todo-item__select-box')?.click()));
    } else if (!this._todo.done) {
      this.eventListeners.push(editOnClick(this.element, (target) => this.edit(target.closest<HTMLElement>('[data-item-id]')?.dataset.itemId)));
    }
  }

  protected override onBeforeDestroy(): void {
    removeOverlays(this.element, OVERLAYS);
    this.stopWatching();
    super.onBeforeDestroy();
  }

  private stopWatching(): void {
    this._stopWatching?.();
    this._stopWatching = null;
  }

  // Whether its text (a checklist: its name and progress) fits on one line beside its actions,
  // measured with them there: moving them can't undo the measure. If it doesn't, a single to-do
  // shows its arrow (folded, its line is cut), and an unfolded one moves its actions under it.
  private fit(): void {
    const line = this.element.querySelector<HTMLElement>('.todo-item__text, .todo-item__title');
    if (!line) return;
    this.element.classList.remove('todo-item--wrapped');
    const overflows = overflowsOneLine(line);
    if (!isChecklist(this._todo)) {
      const toggle = this.element.querySelector<HTMLElement>('.todo-item__toggle');
      if (toggle) toggle.hidden = !overflows;
    }
    this.element.classList.toggle('todo-item--wrapped', overflows && !this.config.collapsed);
  }

  // Any to-do can be copied and downloaded. An open one can be marked as done (a checklist: all its items at once);
  // a single one can go into a checklist, when there's one; any open one to the tab's other scope.
  // A done one has only those: "Mark as undone" is its own button, and it can't be moved.
  private menuActions(): IMenuAction<TodoMenuAction>[] {
    const text: IMenuAction<TodoMenuAction>[] = [
      { value: 'copy', label: translate('action_copy') },
      { value: 'download', label: translate('action_download') },
    ];
    if (this._todo.done) return text;
    const single = !isChecklist(this._todo);
    return [
      ...text,
      single ? { value: 'mark-done' as const, label: translate('button_mark_done') } : { value: 'mark-all-done' as const, label: translate('button_mark_all_done') },
      { value: 'set-due' as const, label: translate(this._todo.due ? 'menu_change_due' : 'menu_set_due') },
      ...(single && this._options.hasChecklists ? [{ value: 'move-into-checklist' as const, label: translate('menu_move_into_checklist') }] : []),
      { value: 'move', label: translate(this._todo.scope === 'page' ? 'action_move_to_site' : 'action_move_to_page') },
    ];
  }

  private onMenuAction(action: TodoMenuAction): void {
    switch (action) {
      case 'copy': void copyWithToast(todoText(this._todo), todoMessage('toast_copied', this._todo)); break;
      case 'download': void downloadWithToast(todosFile([this._todo], settingsService.format)); break;
      case 'set-due': this.editDue(); break;
      case 'mark-done': void this._toggle(true); break;
      case 'mark-all-done': void this.markAllDone(); break;
      case 'move': void this.move(); break;
      case 'move-into-checklist': void this.moveIntoChecklist(); break;
    }
  }

  // @ts-ignore : function used in HTML template
  private _select(selected: boolean): void {
    this.element.classList.toggle('todo-item--selected', selected);
    this._options.onSelect(this._todo.id, selected);
  }

  private async _toggle(done: boolean): Promise<void> {
    // "Done" unfolds to show it there, focus still on its checkbox. If that fails, it disappears into
    // the folded group: focus stays among the open ones.
    if (done) await revealDoneGroup();
    // Reopened past its due date: a new date, or the old one, overdue again.
    const reopen = done ? null : await askReopen(this._todo);
    if (this.isDestroyed) return;
    const hidden = done && !settingsService.doneExpanded;
    const updated = await runAction(todoMessage('error_update', this._todo), () => scopeStoreService.update('todos', this._todo, { done, ...reopen?.changes }), {
      focus: hidden ? this.focusAfterLeaving() : [...(reopen?.focus ?? []), this.own('.todo-item__checkbox')],
      // The checkbox shows what's stored again.
      onError: () => {
        dropDuePickRequest(this._todo.id);
        this.render();
      },
    });
    if (updated && hidden) {
      notifierService.undoable(todoMessage('toast_marked_done', updated), () => scopeStoreService.update('todos', updated, { done: false }), todoMessage('error_update', updated), 'success');
    }
    // Back among the open ones, it leaves "Done": Undo puts it back there.
    if (updated && !done) {
      notifierService.undoable(todoMessage('toast_marked_undone', updated), () => scopeStoreService.update('todos', updated, { done: true }), todoMessage('error_update', updated), 'success');
    }
  }

  // "Mark all as done": checks every item of a checklist, which moves it to "Done". Undo unchecks only
  // the items that weren't checked yet.
  private async markAllDone(): Promise<void> {
    await revealDoneGroup();
    const hidden = !settingsService.doneExpanded;
    const unchecked = (this._todo.items ?? []).filter((item) => !item.done).map((item) => item.id);
    const updated = await runAction(todoMessage('error_update', this._todo), () => scopeStoreService.updateWith('todos', this._todo, settingItems(() => true)), {
      focus: hidden ? this.focusAfterLeaving() : [this.own('.checklist-item__checkbox')],
    });
    if (updated) {
      const undo = settingItems((item) => (unchecked.includes(item.id) ? false : item.done));
      notifierService.undoable(todoMessage('toast_marked_done', updated), () => scopeStoreService.updateWith('todos', updated, undo), todoMessage('error_update', updated), 'success');
    }
  }

  // @ts-ignore : function used in HTML template
  // "Mark as undone" on a done to-do: unchecked, like from its checkbox. A checklist has all its items
  // unchecked, which moves it back to the open ones; Undo checks them all again, as they were.
  private async _markUndone(): Promise<void> {
    if (!isChecklist(this._todo)) return this._toggle(false);
    const reopen = await askReopen(this._todo);
    if (this.isDestroyed) return;
    const unchecked = settingItems(() => false);
    const updated = await runAction(todoMessage('error_update', this._todo), () => scopeStoreService.updateWith('todos', this._todo, (current) => ({ ...unchecked(current), ...reopen.changes })), {
      focus: [...reopen.focus, this.own('.checklist-item__checkbox')],
      onError: () => dropDuePickRequest(this._todo.id),
    });
    if (updated) {
      notifierService.undoable(todoMessage('toast_marked_undone', updated), () => scopeStoreService.updateWith('todos', updated, settingItems(() => true)), todoMessage('error_update', updated), 'success');
    }
  }

  // @ts-ignore : function used in HTML template
  // Folded right away; the stored to-do then comes back as a new list item, focus on its arrow.
  private async _toggleCollapsed(): Promise<void> {
    const collapsed = !this.config.collapsed;
    this.config = { ...this.config, collapsed };
    this.render();
    this.element.querySelector<HTMLElement>('.todo-item__toggle')?.focus();
    await runAction(todoMessage('error_update', this._todo), () => scopeStoreService.setCollapsed('todos', this._todo, collapsed), {
      focus: [this.own('.todo-item__toggle')],
      onError: () => {
        this.config = { ...this.config, collapsed: !collapsed };
        this.render();
      },
    });
  }

  // @ts-ignore : function used in HTML template
  private _edit(): void {
    this.edit();
  }

  // Focused on that item's field, if given (and still in the checklist), else on the name.
  private edit(itemId?: string): void {
    this.setEditing(true);
    this._editor?.focus(itemId);
  }

  // "Set due date…" / "Change due date…": its date picker, the browser's calendar open on it.
  private editDue(): void {
    this.config = { ...this.config, picking: true };
    this.render();
    getChildComponents(this, DuePickerComponent)[0]?.open();
  }

  private stopPicking(): void {
    this.config = { ...this.config, picking: false };
    this.render();
    this.element.querySelector<HTMLElement>('.item-menu__trigger')?.focus();
  }

  // The new date (null: none), with Undo. It comes back re-rendered, focus on its "⋯".
  private async setDue(due: string | null): Promise<void> {
    const todo = this._todo;
    if (due === (todo.due ?? null)) {
      this.stopPicking();
      return;
    }
    const saved = await runAction(todoMessage('error_save', todo), () => scopeStoreService.setDue(todo, due), {
      focus: [this.own('.item-menu__trigger')],
    });
    if (!saved) return;
    notifierService.undoable(
      due ? translate('toast_due_set', itemLabel(todo.text), formatDue(due)) : translate('toast_due_removed', itemLabel(todo.text)),
      () => scopeStoreService.setDue(saved, todo.due ?? null),
      todoMessage('error_save', todo),
      'success',
    );
  }

  // From a click outside the editor (`outside`), the focus stays where that click put it.
  private async save({ text, items, takenOut, due }: ITodoEdit, outside: boolean): Promise<void> {
    if (text === this._todo.text && sameItems(items, this._todo.items ?? []) && takenOut.length === 0 && due === (this._todo.due ?? '')) {
      if (outside) this.closeEditor();
      else this.cancel();
      return;
    }
    // Comes back through `scope-content-changed` as a new list item, in view mode: this one goes
    // away with no draft to keep.
    this._editor?.close();
    await runAction(todoMessage('error_save', this._todo), () => scopeStoreService.editTodo(this._todo, text, items, takenOut, due || null), {
      focus: outside ? undefined : [this.own('.todo-item__edit'), this.own('.todo-item__delete')],
      onError: () => this._editor?.reopen(),
    });
  }

  private cancel(): void {
    this.closeEditor();
    this.element.querySelector<HTMLElement>('.todo-item__edit')?.focus();
  }

  // Back to view mode, the edit dropped; the focus is left to the caller.
  private closeEditor(): void {
    this._editor?.close();
    this.setEditing(false);
  }

  // "Move into a checklist…": a single to-do becomes the last item of a checklist picked in a popup.
  private async moveIntoChecklist(): Promise<void> {
    const checklists = this._options.checklists();
    const checklistId = await confirmService.choose({
      title: translate('confirm_move_into_checklist_title', this._todo.text),
      message: translate('confirm_move_into_checklist_message'),
      choices: checklists.map((checklist) => {
        const { items } = checklist;
        return { value: checklist.id, label: `${checklist.text} · ${plural('checklist_progress', items.filter((item) => item.done).length, items.length)}` };
      }),
    });
    const checklist = checklists.find(({ id }) => id === checklistId);
    if (!checklist) return;

    const item = itemLabel(this._todo.text);
    const into = itemLabel(checklist.text);
    const moved = await runAction(translate('error_move_into_checklist', item, into), () => scopeStoreService.moveIntoChecklist(this._todo, checklist), {
      focus: this.focusAfterLeaving(),
    });
    if (!moved) {
      // Nothing moved (either is gone): nothing re-renders to take the focus.
      clearRequestedFocus();
      return;
    }
    // A dated to-do can make the checklist due earlier: said in the same toast, its Undo restoring both.
    const message = moved.dueChanged && moved.checklist.due
      ? translate('toast_moved_into_checklist_due', item, into, formatDue(moved.checklist.due))
      : translate('toast_moved_into_checklist', item, into);
    const undo = () => scopeStoreService.moveOutOfChecklist(this._todo, checklist, moved.itemId, moved.before[1]);
    notifierService.undoable(message, undo, translate('error_move_out_of_checklist', item), moved.dueChanged ? 'warning' : 'info');
  }

  // @ts-ignore : function used in HTML template
  private async _delete(): Promise<void> {
    const todo = this._todo;
    const deleted = await runAction(todoMessage('error_delete', todo), async () => {
      await scopeStoreService.remove('todos', todo);
      return true;
    }, { focus: this.focusAfterLeaving() });
    if (deleted) notifierService.undoable(todoMessage('toast_deleted', todo), () => scopeStoreService.restore('todos', todo), todoMessage('error_restore', todo));
  }

  private async move(): Promise<void> {
    const todo = this._todo;
    const moved = await runAction(todoMessage('error_move', todo), () => scopeStoreService.move('todos', todo, this._options.keys), {
      focus: this.focusAfterLeaving(),
    });
    if (moved) {
      notifierService.undoable(todoMessage(todo.scope === 'page' ? 'toast_moved_to_site' : 'toast_moved_to_page', todo), () => scopeStoreService.moveBack('todos', moved, todo), todoMessage('error_move_back', todo), 'success');
    }
  }

  // One of this to-do's controls, found again once the list has re-rendered it.
  private own(control: string): string {
    return `${byData('todo-id', this._todo.id)} ${control}`;
  }

  // Once this to-do leaves its group, the next one there takes its index; else the previous one,
  // else the quick add. A to-do's first control is its checkbox, a checklist's its first item's.
  private focusAfterLeaving(): string[] {
    const group = todoCatalog(this._group);
    const first = ':is(.todo-item__checkbox, .checklist-item__checkbox)';
    return [
      `${group} > [data-index="${this._index}"] ${first}`,
      `${group} > [data-index="${this._index - 1}"] ${first}`,
      TODO_COMPOSER_INPUT,
    ];
  }

  private setEditing(editing: boolean): void {
    this._editor = null;
    this.config = { ...this.config, editing };
    this.render();
  }
}

function sameItems(a: IChecklistItem[], b: IChecklistItem[]): boolean {
  return a.length === b.length && a.every((item, i) => item.id === b[i]?.id && item.text === b[i]?.text && item.done === b[i]?.done);
}
