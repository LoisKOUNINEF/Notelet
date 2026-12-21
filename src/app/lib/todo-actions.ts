import { plural, translate } from '../../core/index.js';
import { duePickRequestsService } from '../services/due-pick-requests/due-pick-requests.service.js';
import { markingDone, unmarkingDone } from '../services/scope-store/scope-items.js';
import { scopeStoreService, type ScopeItemChanges } from '../services/scope-store/scope-store.service.js';
import { settingsService } from '../services/settings/settings.service.js';
import { revealDoneGroup } from './done-group.js';
import { itemLabel, todoMessage } from './labels.js';
import { formatDue } from './todo-due.js';
import { runUndoable, type IActionOptions } from './ui/actions.js';
import { askReopen, type IReopen } from './ui/reopen-overdue.js';

// What the to-dos' actions save, and the toast (with Undo) each one shows, for the to-do item, the
// checklist item and the to-do list. The components keep what's shown and where the focus goes
// (passed in as IActionOptions). Each resolves to what was saved, or undefined when it failed (its
// error already reported, see runAction).

type TodoChange = (current: ITodo) => ScopeItemChanges<'todos'>;

// Marking a to-do done or undone, in one of its three ways: its checkbox, a checklist's items all
// at once, or one item of a checklist.
export interface IDoneChange {
  // Whether the to-do ends up done (a checked item that isn't a checklist's last: not), and whether
  // it was done (unchecking it reopens it).
  done: boolean;
  wasDone: boolean;
  // What's saved, and what its Undo saves, each applied to the to-do as stored.
  apply: TodoChange;
  undo: TodoChange;
  // The toast's message once saved, and what a failed save says.
  message: (updated: ITodo) => string;
  failure: string;
  // Shows the toast even while the to-do stays in view ("Mark all as done", see setDone).
  alwaysToast?: boolean;
}

export interface IDoneOptions {
  // The to-do's component went away while asking (see askReopen): nothing is saved then.
  gone: () => boolean;
  // Where the focus goes once saved: `hidden` when the to-do leaves the view into the folded
  // "Done" group; `reopen`: the date question's choice, first.
  focus: (hidden: boolean, reopen: IReopen) => string[];
  // Puts back what the component showed ahead of the save (a checkbox's state).
  onError?: () => void;
}

/**
 * Marks a to-do done or undone, with the steps its three ways share. Done, "Done" unfolds first,
 * to show it there. Reopened (from done) past its due date, it asks about the date (askReopen); a
 * failed save drops the date picker that answer asked for.
 * The toast, with Undo, says so when the to-do goes out of sight or away from where it was:
 * - done, while "Done" stays folded (unfolded, it's there in view, checked: nothing to say);
 * - undone: back among the open ones;
 * - "Mark all as done" always (`alwaysToast`): it checks several items at once.
 * Checking an item that leaves its checklist open says nothing: the item shows it.
 */
export async function setDone(todo: ITodo, change: IDoneChange, { gone, focus, onError }: IDoneOptions): Promise<ITodo | undefined> {
  if (change.done && !change.wasDone) await revealDoneGroup();
  const reopen: IReopen = change.wasDone && !change.done ? await askReopen(todo) : { changes: {}, focus: [] };
  if (gone()) return undefined;
  const hidden = change.done && !settingsService.doneExpanded;
  const toasted = change.alwaysToast || (change.done && !change.wasDone && hidden) || (change.wasDone && !change.done);
  return runUndoable(change.failure, () => scopeStoreService.updateWith('todos', todo, (current) => ({ ...change.apply(current), ...reopen.changes })), (updated) => (toasted ? {
    message: change.message(updated),
    undo: () => scopeStoreService.updateWith('todos', updated, change.undo),
    failure: todoMessage('error_update', updated),
    tone: 'success',
  } : null), {
    focus: focus(hidden, reopen),
    onError: () => {
      duePickRequestsService.drop(todo.id);
      onError?.();
    },
  });
}

// The change that checks (or unchecks) item `id`, applied to the checklist as stored.
export function checkingItem(id: string, done: boolean): TodoChange {
  return (current) => ({ items: (current.items ?? []).map((item) => (item.id === id ? { ...item, done } : item)) });
}

// The new date (null: none). Undo gives the old one back (and its reminder state).
export function setTodoDue(todo: ITodo, due: string | null, options: IActionOptions): Promise<ITodo | undefined> {
  return runUndoable(todoMessage('error_save', todo), () => scopeStoreService.setDue(todo, due), () => ({
    message: due ? translate('toast_due_set', itemLabel(todo.text), formatDue(due)) : translate('toast_due_removed', itemLabel(todo.text)),
    undo: () => scopeStoreService.restoreDue([todo]),
    failure: todoMessage('error_save', todo),
    tone: 'success',
  }), options);
}

/**
 * A single to-do made the last item of a checklist. A dated one can make the checklist due earlier:
 * said in the same toast, its Undo putting both back. Resolves to null when nothing moved (either is gone).
 */
export async function moveIntoChecklist(todo: ITodo, checklist: IChecklist, options: IActionOptions): Promise<boolean | undefined> {
  const item = itemLabel(todo.text);
  const into = itemLabel(checklist.text);
  const moved = await runUndoable(translate('error_move_into_checklist', item, into), () => scopeStoreService.moveIntoChecklist(todo, checklist), (result) => result && {
    message: result.dueChanged && result.checklist.due
      ? translate('toast_moved_into_checklist_due', item, into, formatDue(result.checklist.due))
      : translate('toast_moved_into_checklist', item, into),
    undo: () => scopeStoreService.moveOutOfChecklist(todo, checklist, result.itemId, result.before.checklist),
    failure: translate('error_move_out_of_checklist', item),
    tone: result.dueChanged ? 'warning' : 'info',
  }, options);
  return moved === undefined ? undefined : moved !== null;
}

export function deleteTodo(todo: ITodo, options: IActionOptions): Promise<true | undefined> {
  return runUndoable(todoMessage('error_delete', todo), async () => {
    await scopeStoreService.remove('todos', todo);
    return true as const;
  }, () => ({ message: todoMessage('toast_deleted', todo), undo: () => scopeStoreService.restore('todos', todo), failure: todoMessage('error_restore', todo) }), options);
}

// To the top of the tab's other scope's list (`keys`). Undo puts it back where it was.
export function moveTodo(todo: ITodo, keys: IScopeKeys, options: IActionOptions): Promise<ITodo | undefined> {
  return runUndoable(todoMessage('error_move', todo), () => scopeStoreService.move('todos', todo, keys), (moved) => ({
    message: todoMessage(todo.scope === 'page' ? 'toast_moved_to_site' : 'toast_moved_to_page', todo),
    undo: () => scopeStoreService.moveBack('todos', moved, todo),
    failure: todoMessage('error_move_back', todo),
    tone: 'success',
  }), options);
}

/**
 * Open to-dos marked done in one write (single ones checked, checklists with all their items).
 * Undo unchecks only what wasn't checked yet. The toast counts those saved.
 */
export function markTodosDone(open: ITodo[], options: IActionOptions): Promise<ITodo[] | undefined> {
  return runUndoable(translate('error_mark_todos_done'), () => scopeStoreService.updateManyWith('todos', open, markingDone), (updated) => (updated.length > 0 ? {
    message: plural('toast_todos_marked_done', updated.length),
    undo: () => scopeStoreService.updateManyWith('todos', updated, unmarkingDone(open)),
    failure: translate('error_update_todos'),
    tone: 'success',
  } : null), options);
}

/**
 * Open to-dos given a date (null: none) in one write. `skipped`: done ones picked with them, which
 * keep theirs, as the toast says. Undo gives each its old date (and reminder state) back.
 */
export function setTodosDue(open: ITodo[], due: string | null, skipped: number, options: IActionOptions): Promise<ITodo[] | undefined> {
  return runUndoable(translate('error_update_todos'), () => scopeStoreService.setDueMany(open, due), (updated) => {
    if (updated.length === 0) return null;
    const message = due ? plural('toast_due_set_many', updated.length, formatDue(due)) : plural('toast_due_removed_many', updated.length);
    return {
      message: skipped > 0 ? translate('toast_two_sentences', message, plural('toast_due_skipped_done', skipped)) : message,
      undo: () => scopeStoreService.restoreDue(open),
      failure: translate('error_update_todos'),
      tone: 'success',
    };
  }, options);
}
