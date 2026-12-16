import {
  html,
  // @ts-ignore : function used in HTML template
  nutinIf,
  plural,
  // @ts-ignore : function used in HTML template
  raw,
  translate,
} from '../../../core/index.js';
import { runAction } from '../../lib/actions.js';
import { revealDoneGroup } from '../../lib/done-group.js';
import { todosFile, todosZip, type ITextFile } from '../../lib/file-names.js';
import { todosText, type TextFormat } from '../../lib/plain-text.js';
import { formatDue } from '../../lib/todo-due.js';
import { inOrder } from '../../lib/unchanged.js';
import { confirmService } from '../../services/confirm/confirm.service.js';
import { notifierService } from '../../services/notifier/notifier.service.js';
import { isChecklist, settingItems } from '../../services/scope-store/scope-items.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { ItemOptionsCache, ReorderableList, SELECT_BUTTON } from '../base/reorderable-list.js';
import { TODO_COMPOSER_INPUT, TodoComposerComponent } from '../todo-composer/todo-composer.component.js';
import { TodoItemComponent, type ITodoItemOptions } from '../todo-item/todo-item.component.js';
import { DONE_TOGGLE, todoCatalog } from './todo-list.selectors.js';

export interface ITodoListConfig {
  scope: NoteScope;
  keys: IScopeKeys;
  todos: ITodo[];
}

interface ITodoListView {
  open: ITodo[];
  done: ITodo[];
  expanded: boolean;
  selecting: boolean;
  label: string;
  doneLabel: string;
  emptyText: string;
}

// @ts-ignore : variable(s) used in HTML template
const templateFn = ({ open, done, expanded, selecting, label, doneLabel, emptyText }: ITodoListView) => html`__TEMPLATE_PLACEHOLDER__`;

/**
 * One scope's to-dos: its quick add on top, the open ones, then the done ones in a "Done (n)" group.
 * "Done (n)" group collapsed or not as last left (a setting shared by every page).
 * Unchanged items and the quick add's text are kept as new to-dos come in.
 * Open to-dos are reordered by their handles (see ReorderableList).
 * The quick add is disabled while selecting.
 */
export class TodoListComponent extends ReorderableList<ITodo, ITodoListView> {
  private readonly _scope: NoteScope;
  private readonly _key: string;
  private readonly _keys: IScopeKeys;
  private readonly _itemOptions = new ItemOptionsCache<ITodoItemOptions>();
  // Its quick add, kept across renders: disabled while selecting (see onSelectingChange).
  private _composer: TodoComposerComponent | null = null;

  constructor(mountTarget: HTMLElement, { scope, keys, todos }: ITodoListConfig) {
    super({ templateFn, mountTarget, config: TodoListComponent.viewOf(scope, todos, null, false) }, todos, {
      kind: 'todos',
      scope,
      key: keys[scope],
      listSelector: todoCatalog('open'),
      handleSelector: '.todo-item__handle',
      idAttribute: 'todo-id',
      keys,
      composerInput: TODO_COMPOSER_INPUT,
      moveBlockedHint: translate('todos_move_blocked'),
    });
    this._scope = scope;
    this._key = keys[scope];
    this._keys = keys;
    // Opened or closed in another window: follow it.
    this.listen('settings-changed', () => {
      if (this.config.expanded !== settingsService.doneExpanded && !this.reordering) this.refresh();
    });
  }

  private static viewOf(scope: NoteScope, todos: ITodo[], order: string[] | null, selecting: boolean): ITodoListView {
    const open = todos.filter((todo) => !todo.done);
    return {
      // While a to-do is picked up and moved, the order it's being moved through.
      open: order ? inOrder(open, order) : open,
      done: todos.filter((todo) => todo.done),
      // Shown while selecting (done ones can be deleted too), without changing the setting.
      expanded: settingsService.doneExpanded || selecting,
      selecting,
      label: translate(scope === 'page' ? 'todos_list_page' : 'todos_list_site'),
      doneLabel: translate(scope === 'page' ? 'todos_done_list_page' : 'todos_done_list_site'),
      emptyText: translate(scope === 'page' ? 'todos_empty_page' : 'todos_empty_site'),
    };
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    const { open, done, selecting } = this.config;
    const catalog = (group: ITodoItemOptions['group'], items: ITodo[], options: ITodoItemOptions) => this.createCatalogComponents({
      items,
      selector: `${group}-todos`,
      elementName: `${group}-todo`,
      elementTag: 'li',
      component: TodoItemComponent,
      props: options,
      // An unchanged to-do keeps its item (and an edit in progress); a changed one has a new updatedAt.
      keepBy: (todo: ITodo) => todo.id,
    });

    return [
      ...catalog('open', open, this.itemOptions('open', open.length > 1 && !selecting, selecting)),
      ...catalog('done', done, this.itemOptions('done', false, selecting)),
      {
        selector: 'todo-composer',
        factory: (el) => (this._composer = new TodoComposerComponent(el, { scope: this._scope, key: this._key })),
        keep: 'composer',
      },
      this.selectionBarChild(),
    ];
  }

  protected override onSelectingChange(selecting: boolean): void {
    this._composer?.setSelecting(selecting);
  }

  protected view(): ITodoListView {
    return TodoListComponent.viewOf(this._scope, this.items, this.previewOrder, this.selecting);
  }

  // The open ones numbered in their new order, the done ones as they were.
  protected reordered(todos: ITodo[], order: string[]): ITodo[] {
    return [
      ...inOrder(todos, order).map((todo, position) => ({ ...todo, position })),
      ...todos.filter((todo) => todo.done),
    ];
  }

  protected clipboardText(todos: ITodo[]): string {
    return todosText(todos);
  }

  protected textFile(todos: ITodo[], format: TextFormat): ITextFile {
    return todosFile(todos, format);
  }

  protected zipFile(todos: ITodo[]): ITextFile {
    return todosZip(todos, settingsService.format);
  }

  // Done to-dos cannot be reordered.
  protected override selectionMovable(todos: ITodo[]): boolean {
    return todos.every((todo) => !todo.done);
  }

  // Some are still open: those get marked (done ones selected with them are left as they are).
  protected override selectionMarkable(todos: ITodo[]): boolean {
    return todos.some((todo) => !todo.done);
  }

  // The selection bar's "Mark as done": single to-dos checked, checklists with all their items
  // checked, in one write. Undo unchecks only what wasn't checked yet.
  protected override markSelectedDone = async (): Promise<void> => {
    const open = this.selectedItems().filter((todo) => !todo.done);
    if (open.length === 0) return;
    const ids = new Set(this.selectedItems().map((todo) => todo.id));
    const unchecked = new Set(open.flatMap((todo) => (todo.items ?? []).filter((item) => !item.done).map((item) => item.id)));
    // "Done" unfolds to show them there, as for a single one.
    await revealDoneGroup();
    if (this.isDestroyed) return;
    this.stopSelecting();
    const updated = await runAction(translate('error_mark_todos_done'), () => scopeStoreService.updateManyWith(
      'todos', open, (current) => (isChecklist(current) ? settingItems(() => true)(current) : { done: true })
    ), {
      focus: [SELECT_BUTTON, TODO_COMPOSER_INPUT],
      onError: () => this.resumeSelecting(ids, '[data-focus="selection-more"]'),
    });
    if (updated && updated.length > 0) {
      notifierService.undoable(
        plural('toast_todos_marked_done', updated.length),
        () => scopeStoreService.updateManyWith('todos', updated, (current) => (isChecklist(current)
          ? settingItems((item) => (unchecked.has(item.id) ? false : item.done))(current)
          : { done: false })),
        translate('error_update_todos'),
        'success'
      );
    }
  };

  // Some open one has a date: "Remove date" is offered.
  protected override selectedDueRemovable(): boolean {
    return this.selectedItems().some((todo) => !todo.done && !!todo.due);
  }

  // The selection bar's "Set due date…": the open ones get the date (or lose theirs), in one write;
  // done ones keep theirs, as the toast says. Undo gives each its old date back.
  protected override setSelectedDue = async (due: string | null): Promise<void> => {
    const picked = this.selectedItems();
    const open = picked.filter((todo) => !todo.done);
    if (open.length === 0) return;
    const ids = new Set(picked.map((todo) => todo.id));
    const before = new Map(open.map((todo) => [todo.id, todo.due]));
    const skipped = picked.length - open.length;
    this.stopSelecting();
    const updated = await runAction(translate('error_update_todos'), () => scopeStoreService.setDueMany(open, due), {
      focus: [SELECT_BUTTON, TODO_COMPOSER_INPUT],
      onError: () => this.resumeSelecting(ids, '[data-focus="selection-more"]'),
    });
    if (!updated || updated.length === 0) return;
    const message = due ? plural('toast_due_set_many', updated.length, formatDue(due)) : plural('toast_due_removed_many', updated.length);
    notifierService.undoable(
      skipped > 0 ? `${message} ${plural('toast_due_skipped_done', skipped)}` : message,
      () => scopeStoreService.updateManyWith('todos', updated, (current) => ({ due: before.get(current.id) })),
      translate('error_update_todos'),
      'success'
    );
  };

  private itemOptions(group: ITodoItemOptions['group'], reorderable: boolean, selecting: boolean): ITodoItemOptions {
    // Whether there are checklists to move a to-do into: items are rebuilt only when that flips.
    const hasChecklists = this.openChecklists().length > 0;
    return this._itemOptions.get([group, reorderable, hasChecklists, selecting], () => ({
      group, reorderable, keys: this._keys, hasChecklists, checklists: () => this.openChecklists(),
      selecting, isSelected: this.isSelected, onSelect: this.onSelect,
    }));
  }

  // The open checklists, the ones "Move into a checklist…" offers.
  private openChecklists(): IChecklist[] {
    return this.items.filter((todo): todo is IChecklist => !todo.done && isChecklist(todo));
  }

  // @ts-ignore : function used in HTML template
  private async _toggleDone(): Promise<void> {
    // Re-rendered by `settings-changed`, as in every other window.
    await runAction(translate('error_save_setting'), () => settingsService.setDoneExpanded(!settingsService.doneExpanded), {
      focus: [DONE_TOGGLE],
    });
  }

  // @ts-ignore : function used in HTML template
  // No confirmation: it can be undone.
  private async _deleteDone(): Promise<void> {
    const done = this.config.done;
    // The group goes away with its last to-do.
    const deleted = await runAction(translate('error_delete_done_todos'), async () => {
      await scopeStoreService.removeMany('todos', done);
      return true;
    }, { focus: [TODO_COMPOSER_INPUT] });
    if (deleted) {
      notifierService.undoable(plural('toast_done_todos_deleted', done.length), () => scopeStoreService.restoreMany('todos', done), translate('error_restore_todos'));
    }
  }

  // @ts-ignore : function used in HTML template
  private async _deleteAll(): Promise<void> {
    const confirmed = await confirmService.ask({
      title: translate(this._scope === 'page' ? 'confirm_delete_all_todos_page' : 'confirm_delete_all_todos_site'),
      message: plural('confirm_delete_all_todos', this.items.length),
      confirmLabel: translate('button_delete_all'),
    });
    if (!confirmed) return;

    const removed = await runAction(translate('error_delete_todos'), () => scopeStoreService.removeAll('todos', this._scope, this._key), {
      focus: [TODO_COMPOSER_INPUT],
    });
    if (removed) {
      notifierService.undoable(plural('toast_todos_deleted', removed.length), () => scopeStoreService.restoreMany('todos', removed), translate('error_restore_todos'));
    }
  }
}
