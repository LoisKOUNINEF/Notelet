import {
  Component,
  getChildComponents,
  html,
  nutinIf,
  plural,
  raw,
  translate,
} from '../../../core/index.js';
import { editOnClick } from '../../lib/card-click.js';
import { copyWithToast } from '../../lib/ui/clipboard.js';
import { downloadWithToast } from '../../lib/ui/download.js';
import { todosFile } from '../../lib/download-files.js';
import { foldOptimistically } from '../../lib/ui/actions.js';
import { saveEdit } from '../../lib/ui/edit-session.js';
import { overflowsOneLine, WidthWatcher } from '../../lib/dom.js';
import { draftsService } from '../../services/drafts/drafts.service.js';
import { byData } from '../../lib/selectors.js';
import { clearRequestedFocus, focusAfterLeaving } from '../../lib/focus.js';
import { todoMessage } from '../../lib/labels.js';
import { removeOverlays } from '../../lib/overlays.js';
import { todoText } from '../../lib/plain-text.js';
import { dueMin } from '../../lib/due-field.js';
import { deleteTodo, moveIntoChecklist, moveTodo, setDone, setTodoDue, type IDoneChange } from '../../lib/todo-actions.js';
import { duePickRequestsService } from '../../services/due-pick-requests/due-pick-requests.service.js';
import { confirmService } from '../../services/confirm/confirm.service.js';
import { isChecklist, isUnchangedEdit, settingItems, unmarkingDone } from '../../services/scope-store/scope-items.js';
import { scopeStoreService, type ITodoEdit } from '../../services/scope-store/scope-store.service.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { ChecklistAddComponent } from '../checklist-add/checklist-add.component.js';
import { ChecklistItemComponent, type IChecklistItemOptions } from '../checklist-item/checklist-item.component.js';
import { DuePickerComponent } from '../due-picker/due-picker.component.js';
import { ItemMenuComponent, type IMenuAction } from '../item-menu/item-menu.component.js';
import {
  dueBadge,
  dueClasses,
  dueView,
  patchDue,
  type IDueView,
} from './todo-due-badge.js';
import { TodoEditorComponent, type ITodoEditDraft } from '../todo-editor/todo-editor.component.js';
import { TODO_COMPOSER_INPUT } from '../todo-composer/todo-composer.component.js';

export interface ITodoItemOptions {
  // An open one has a grab handle, which the list shows while there are two or more (see
  // ReorderableList); the list's <a11y-reorder> runs the gestures.
  group: 'open' | 'done';
  // Where "Move to this site/page" sends it: the active tab's keys as of the move (a kept site
  // list stays across the site's pages).
  keys: () => IScopeKeys;
  // The open checklists, to move a single to-do into ("Move into a checklist…", see refreshMenu).
  checklists: () => IChecklist[];
  // The list is selecting items; whether this one is, and how to tell the list it changed.
  selecting: boolean;
  isSelected: (id: string) => boolean;
  onSelect: (id: string, selected: boolean) => void;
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
  // Has a grab handle: an open one (see ITodoItemOptions.group).
  reorderable: boolean;
  // The list is selecting items: a checkbox replaces the actions (see SelectionController).
  selecting: boolean;
  selected: boolean;
}

type TodoMenuAction = 'copy' | 'download' | 'set-due' | 'mark-done' | 'mark-all-done' | 'move' | 'move-into-checklist';

const templateFn = ({ todo, due, items, doneCount, editing, picking, collapsed, reorderable, selecting, selected }: ITodoItemView) => html`__TEMPLATE_PLACEHOLDER__`;

// Where the overlays (the due date's tooltip) are kept (see lib/overlays.ts).
const OVERLAYS = '.todo-item__overlays';

// A to-do's card in its list, found by its id.
export function todoCard(id: string): string {
  return byData('todo-id', id);
}

// Where a focus sent to a to-do lands (a search result opened, see SidebarComponent): its Edit
// button (Undone once done), else its grab handle.
export function todoFocusTargets(todo: ITodo): string[] {
  const controls = todo.done ? ['.todo-item__undone', '.todo-item__handle'] : ['.todo-item__edit', '.todo-item__handle'];
  return controls.map((control) => `${todoCard(todo.id)} ${control}`);
}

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
  private readonly _todo: ITodo;
  private readonly _options: ITodoItemOptions;
  private _editor: TodoEditorComponent | null = null;
  private readonly _width = new WidthWatcher();
  private readonly _checklistOptions: IChecklistItemOptions;

  constructor(mountTarget: HTMLElement, config: ITodo & { index: number }, options: ITodoItemOptions) {
    const { index: _index, ...todo } = config;
    const items = todo.items ?? [];
    const selected = options.selecting && options.isSelected(todo.id);
    const due = dueView(todo, Date.now());
    // The item's own root, directly inside the catalog's <li>.
    super({
      templateFn,
      mountTarget,
      props: {
        className: ['todo-item', todo.done ? 'todo-item--done' : '', selected ? 'todo-item--selected' : '', ...dueClasses(due)]
          .filter(Boolean).join(' '),
      },
      config: {
        todo,
        due,
        items,
        doneCount: items.filter((item) => item.done).length,
        // An edit left open when this to-do last went away comes back, still open.
        editing: draftsService.getEdit<ITodoEditDraft>('todo', todo.id) !== null,
        // Asked for when it was reopened past its due date: askReopen() left the request, and taking
        // it uses it up (see DuePickRequestsService).
        picking: duePickRequestsService.take(todo),
        collapsed: !!todo.collapsed,
        reorderable: options.group === 'open',
        selecting: options.selecting,
        selected,
      },
    });
    // Lets the list find this to-do's controls again after it re-renders (see requestFocus).
    this.element.dataset.todoId = todo.id;
    this._todo = todo;
    this._options = options;
    this._checklistOptions = { todo, selecting: options.selecting };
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
    patchDue(this.element, this._todo.id, previous, due);
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    if (this.config.editing) {
      return [{
        selector: 'todo-editor',
        factory: (el) => (this._editor = new TodoEditorComponent(el, {
          todo: this._todo,
          // Read again on each render: the editor a render replaces keeps its edit as a draft.
          draft: draftsService.getEdit<ITodoEditDraft>('todo', this._todo.id),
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
        // The same object on every render, so the items are kept (a fold, the due picker): this
        // to-do and whether its list is selecting never change in one TodoItemComponent.
        props: this._checklistOptions,
        keepBy: (item: IChecklistItem) => item.id,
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
    this._width.stop();
    super.onBeforeRender();
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    // A checklist's items are checked by their checkboxes only.
    if (this.config.editing) return;
    this._width.start(this.element, () => this.fit());
    // While selecting, a click on it (done or not) checks it instead.
    if (this.config.selecting) {
      this.eventListeners.push(editOnClick(this.element, () => this.element.querySelector<HTMLInputElement>('.todo-item__select-box')?.click()));
    } else if (!this._todo.done) {
      this.eventListeners.push(editOnClick(this.element, (target) => this.edit(target.closest<HTMLElement>('[data-item-id]')?.dataset.itemId)));
    }
  }

  protected override onBeforeDestroy(): void {
    removeOverlays(this.element, OVERLAYS);
    this._width.stop();
    super.onBeforeDestroy();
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
      ...(single && this._options.checklists().length > 0 ? [{ value: 'move-into-checklist' as const, label: translate('menu_move_into_checklist') }] : []),
      { value: 'move', label: translate(this._todo.scope === 'page' ? 'action_move_to_site' : 'action_move_to_page') },
    ];
  }

  // The "⋯" menu brought up to date, the rest left as it is (an edit in progress included): the
  // list's open checklists changed, which "Move into a checklist…" depends on.
  public refreshMenu(): void {
    getChildComponents(this, ItemMenuComponent)[0]?.setActions(this.menuActions());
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

  protected _select(selected: boolean): void {
    this.element.classList.toggle('todo-item--selected', selected);
    this._options.onSelect(this._todo.id, selected);
  }

  // Its checkbox: checked, or unchecked (see setDone for "Done", the date question and the toast).
  protected async _toggle(done: boolean): Promise<void> {
    await this.setDone({
      done,
      wasDone: !done,
      apply: () => ({ done }),
      undo: () => ({ done: !done }),
      message: (updated) => todoMessage(done ? 'toast_marked_done' : 'toast_marked_undone', updated),
      failure: todoMessage('error_update', this._todo),
    }, (hidden, reopen) => (hidden ? this.focusAfterLeaving() : [...reopen.focus, this.own('.todo-item__checkbox')]));
  }

  // "Mark all as done": checks every item of a checklist, which moves it to "Done". Undo unchecks only
  // the items that weren't checked yet.
  private async markAllDone(): Promise<void> {
    await this.setDone({
      done: true,
      wasDone: false,
      apply: settingItems(() => true),
      undo: unmarkingDone([this._todo]),
      message: (updated) => todoMessage('toast_marked_done', updated),
      failure: todoMessage('error_update', this._todo),
      alwaysToast: true,
    }, (hidden) => (hidden ? this.focusAfterLeaving() : [this.own('.checklist-item__checkbox')]));
  }

  // "Mark as undone" on a done to-do: unchecked, like from its checkbox. A checklist has all its items
  // unchecked, which moves it back to the open ones; Undo checks them all again, as they were.
  protected async _markUndone(): Promise<void> {
    if (!isChecklist(this._todo)) return this._toggle(false);
    await this.setDone({
      done: false,
      wasDone: true,
      apply: settingItems(() => false),
      undo: settingItems(() => true),
      message: (updated) => todoMessage('toast_marked_undone', updated),
      failure: todoMessage('error_update', this._todo),
    }, (_hidden, reopen) => [...reopen.focus, this.own('.checklist-item__checkbox')]);
  }

  // A failed save shows the stored state again (its checkbox).
  private async setDone(change: IDoneChange, focus: (hidden: boolean, reopen: { focus: string[] }) => string[]): Promise<void> {
    await setDone(this._todo, change, { gone: () => this.isDestroyed, focus, onError: () => this.render() });
  }

  // Folded right away; the stored to-do then comes back as a new list item, focus on its arrow.
  protected async _toggleCollapsed(): Promise<void> {
    const collapsed = !this.config.collapsed;
    await foldOptimistically(collapsed, (folded) => {
      this.config = { ...this.config, collapsed: folded };
      this.render();
      this.element.querySelector<HTMLElement>('.todo-item__toggle')?.focus();
    }, () => scopeStoreService.setCollapsed('todos', this._todo, collapsed), {
      failure: todoMessage('error_update', this._todo),
      arrow: this.own('.todo-item__toggle'),
    });
  }

  protected _edit(): void {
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
    if (due === (this._todo.due ?? null)) {
      this.stopPicking();
      return;
    }
    await setTodoDue(this._todo, due, { focus: [this.own('.item-menu__trigger')] });
  }

  // From a click outside the editor (`outside`), the focus stays where that click put it.
  private async save({ text, items, takenOut, due }: ITodoEdit, outside: boolean): Promise<void> {
    await saveEdit({ editor: this._editor, close: () => this.closeEditor(), cancel: () => this.cancel() }, {
      unchanged: isUnchangedEdit(this._todo, { text, items, takenOut, due }),
      outside,
      failure: todoMessage('error_save', this._todo),
      save: () => scopeStoreService.editTodo(this._todo, { text, items, takenOut, due }),
      focus: [this.own('.todo-item__edit'), this.own('.todo-item__delete')],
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
    const moved = await moveIntoChecklist(this._todo, checklist, { focus: this.focusAfterLeaving() });
    // Nothing moved (either is gone): nothing re-renders to take the focus.
    if (moved === false) clearRequestedFocus();
  }

  protected async _delete(): Promise<void> {
    await deleteTodo(this._todo, { focus: this.focusAfterLeaving() });
  }

  private async move(): Promise<void> {
    await moveTodo(this._todo, this._options.keys(), { focus: this.focusAfterLeaving() });
  }

  // One of this to-do's controls, found again once the list has re-rendered it.
  private own(control: string): string {
    return `${todoCard(this._todo.id)} ${control}`;
  }

  // Once this to-do leaves its group, the next one there takes its position; else the previous one,
  // else the quick add. A to-do's first control is its checkbox, a checklist's its first item's.
  // Read when the action starts, before the list re-renders.
  private focusAfterLeaving(): string[] {
    return focusAfterLeaving(this.element, {
      idAttribute: 'todo-id',
      control: ':is(.todo-item__checkbox, .checklist-item__checkbox)',
      fallback: [TODO_COMPOSER_INPUT],
    });
  }

  private setEditing(editing: boolean): void {
    this._editor = null;
    this.config = { ...this.config, editing };
    this.render();
  }
}
