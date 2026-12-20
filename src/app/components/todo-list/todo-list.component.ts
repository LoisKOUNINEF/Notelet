import {
  getCatalogComponents,
  html,
  nutinIf,
  plural,
  raw,
  translate,
} from '../../../core/index.js';
import { runAction, runUndoable } from '../../lib/ui/actions.js';
import { revealDoneGroup } from '../../lib/done-group.js';
import { todosFile, todosZip } from '../../lib/download-files.js';
import { todosText } from '../../lib/plain-text.js';
import { markTodosDone, setTodosDue } from '../../lib/todo-actions.js';
import { inOrder } from '../../lib/ordering.js';
import { isChecklist } from '../../services/scope-store/scope-items.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { deleteAll } from '../base/delete-all.js';
import { ItemOptionsCache, ReorderableList } from '../base/reorderable-list.js';
import { SelectionController } from '../base/selection-controller.js';
import { TODO_COMPOSER_INPUT, TodoComposerComponent } from '../todo-composer/todo-composer.component.js';
import { TodoItemComponent, type ITodoItemOptions } from '../todo-item/todo-item.component.js';
import { DONE_TOGGLE, todoCatalog } from './todo-list.selectors.js';

export interface ITodoListConfig {
  scope: NoteScope;
  // The active tab's keys, read when they're needed: a kept site list stays across the site's pages.
  keys: () => IScopeKeys;
  todos: ITodo[];
}

interface ITodoListView {
  open: ITodo[];
  done: ITodo[];
  // Two or more open ones: their grab handles show (a class on the list: the items stay as they are).
  reorderable: boolean;
  expanded: boolean;
  selecting: boolean;
  label: string;
  doneLabel: string;
  emptyText: string;
}

const templateFn = ({ open, done, reorderable, expanded, selecting, label, doneLabel, emptyText }: ITodoListView) => html`__TEMPLATE_PLACEHOLDER__`;

/**
 * One scope's to-dos: its quick add on top, the open ones, then the done ones in a "Done (n)" group.
 * "Done (n)" group collapsed or not as last left (a setting shared by every page).
 * Unchanged items and the quick add's text are kept as new to-dos come in.
 * Open to-dos are reordered by their handles (see ReorderableList), and selected to act on
 * several at once (see SelectionController): the quick add is disabled meanwhile.
 */
export class TodoListComponent extends ReorderableList<ITodo, ITodoListView> {
  private readonly _scope: NoteScope;
  private readonly _key: string;
  private readonly _keys: () => IScopeKeys;
  private readonly _itemOptions = new ItemOptionsCache<ITodoItemOptions>();
  // Its quick add, kept across renders: disabled while selecting.
  private _composer: TodoComposerComponent | null = null;
  private readonly _selection: SelectionController<ITodo>;
  // Whether the open to-dos' menus offer "Move into a checklist…" (see refreshMenus).
  private _hadChecklists: boolean | null = null;

  constructor(mountTarget: HTMLElement, { scope, keys, todos }: ITodoListConfig) {
    super({ templateFn, mountTarget, config: TodoListComponent.viewOf(scope, todos, null, false) }, todos, {
      kind: 'todos',
      scope,
      key: keys()[scope],
      listSelector: todoCatalog('open'),
      handleSelector: '.todo-item__handle',
      idAttribute: 'todo-id',
    });
    this._scope = scope;
    // The same while the list is kept (the scope panel keeps it on the same scope and key).
    this._key = keys()[scope];
    this._keys = keys;
    this._selection = new SelectionController<ITodo>({
      kind: 'todos',
      scope,
      keys,
      composerInput: TODO_COMPOSER_INPUT,
      moveBlockedHint: translate('todos_move_blocked'),
      items: () => this.items,
      refresh: () => this.refresh(),
      gone: () => this.isDestroyed,
      onSelectingChange: (selecting) => this._composer?.setSelecting(selecting),
    }, {
      toText: todosText,
      toFile: todosFile,
      toZip: (todos) => todosZip(todos, settingsService.format),
      // Done to-dos cannot be reordered.
      movable: (todos) => todos.every((todo) => !todo.done),
      // The open ones get marked, in one write (done ones selected with them are left as they
      // are); "Done" unfolds first, to show them there, as for a single one.
      markDone: {
        applies: someOpen,
        prepare: revealDoneGroup,
        run: (todos, options) => markTodosDone(todos.filter((todo) => !todo.done), options),
      },
      // The open ones get the date (or lose theirs), in one write; done ones keep theirs, as the toast says.
      setDue: {
        applies: someOpen,
        removable: (todos) => todos.some((todo) => !todo.done && !!todo.due),
        run: (todos, due, options) => {
          const open = todos.filter((todo) => !todo.done);
          return setTodosDue(open, due, todos.length - open.length, options);
        },
      },
    });
    // Opened or closed in another window: follow it, once a reorder in progress ends.
    this.listen('settings-changed', () => {
      if (this.config.expanded !== settingsService.doneExpanded) this.refreshWhenIdle();
    });
  }

  private static viewOf(scope: NoteScope, todos: ITodo[], order: string[] | null, selecting: boolean): ITodoListView {
    const open = todos.filter((todo) => !todo.done);
    return {
      // While a to-do is picked up and moved, the order it's being moved through.
      open: order ? inOrder(open, order) : open,
      done: todos.filter((todo) => todo.done),
      reorderable: open.length > 1,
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
      ...catalog('open', open, this.itemOptions('open', selecting)),
      ...catalog('done', done, this.itemOptions('done', selecting)),
      {
        selector: 'todo-composer',
        factory: (el) => (this._composer = new TodoComposerComponent(el, { scope: this._scope, key: this._key })),
        keep: 'composer',
      },
      this._selection.barChild(),
    ];
  }

  protected override onAfterRender(): void {
    this.refreshMenus();
    const escape = this._selection.afterRender(this.element);
    if (escape) this.eventListeners.push(escape);
    super.onAfterRender();
  }

  protected view(): ITodoListView {
    return TodoListComponent.viewOf(this._scope, this.items, this.previewOrder, this._selection.active);
  }

  // The footer's "Select" button.
  protected _select(): void {
    this._selection.start();
  }

  // The open ones numbered in their new order, the done ones as they were.
  protected reordered(todos: ITodo[], order: string[]): ITodo[] {
    return [
      ...inOrder(todos, order).map((todo, position) => ({ ...todo, position })),
      ...todos.filter((todo) => todo.done),
    ];
  }

  // The same object while the group and selecting are: kept items stay as they are.
  private itemOptions(group: ITodoItemOptions['group'], selecting: boolean): ITodoItemOptions {
    return this._itemOptions.get([group, selecting], () => ({
      group, keys: this._keys, checklists: () => this.openChecklists(),
      selecting, isSelected: this._selection.isSelected, onSelect: this._selection.onSelect,
    }));
  }

  // Checklists came or went: the kept open to-dos' menus offer "Move into a checklist…" or not.
  private refreshMenus(): void {
    const hasChecklists = this.openChecklists().length > 0;
    if (hasChecklists === this._hadChecklists) return;
    this._hadChecklists = hasChecklists;
    for (const item of getCatalogComponents<TodoItemComponent>(this, 'open-todos')) item.refreshMenu();
  }

  // The open checklists, the ones "Move into a checklist…" offers.
  private openChecklists(): IChecklist[] {
    return this.items.filter((todo): todo is IChecklist => !todo.done && isChecklist(todo));
  }

  protected async _toggleDone(): Promise<void> {
    // Re-rendered by `settings-changed`, as in every other window.
    await runAction(translate('error_save_setting'), () => settingsService.setDoneExpanded(!settingsService.doneExpanded), {
      focus: [DONE_TOGGLE],
    });
  }

  // No confirmation: it can be undone.
  protected async _deleteDone(): Promise<void> {
    const done = this.config.done;
    // The group goes away with its last to-do.
    await runUndoable(translate('error_delete_done_todos'), async () => {
      await scopeStoreService.removeMany('todos', done);
      return true;
    }, () => ({ message: plural('toast_done_todos_deleted', done.length), undo: () => scopeStoreService.restoreMany('todos', done), failure: translate('error_restore_todos') }), {
      focus: [TODO_COMPOSER_INPUT],
    });
  }

  protected async _deleteAll(): Promise<void> {
    await deleteAll('todos', this._scope, this._key, this.items.length, [TODO_COMPOSER_INPUT]);
  }
}

const someOpen = (todos: ITodo[]): boolean => todos.some((todo) => !todo.done);
