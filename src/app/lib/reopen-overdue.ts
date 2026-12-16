import { translate } from '../../core/index.js';
import { confirmService } from '../services/confirm/confirm.service.js';
import { byData } from './focus.js';
import { itemLabel } from './labels.js';
import { formatDue, isOverdue } from './todo-due.js';

/**
 * Reopening a done to-do whose due date has passed ("Mark as undone", its checkbox, or unchecking
 * an item of a done checklist) asks whether to give it a new date:
 * - yes: once reopened, it comes back with its date picker open (see takeDuePickRequest);
 * - no (or the question closed): it keeps its date, overdue again, back in the overdue reminder.
 * An Undo toast's reopen doesn't ask: it puts the to-do back as it was.
 */
export interface IReopen {
  // Saved with the reopen.
  changes: Pick<ITodo, 'reminder'>;
  // Where the focus goes once reopened, before the caller's own choices; none unless replacing.
  focus: string[];
}

/**
 * To-dos to show with their date picker open when they're next rendered open: askReopen() adds
 * one on "yes", before the reopen is saved; the save re-creates the to-do's item, whose constructor
 * (TodoItemComponent) takes the request (takeDuePickRequest), using it up. A failed save drops it
 * (dropDuePickRequest), so a later render doesn't open the picker out of the blue. Kept here, not
 * in the item: the item that asked is destroyed by the save, and a new one shows the reopened to-do.
 */
const duePickRequests = new Set<string>();

export async function askReopen(todo: ITodo, now: Timestamp = Date.now()): Promise<IReopen> {
  if (!todo.due || !isOverdue({ due: todo.due, done: false }, now)) return { changes: {}, focus: [] };
  const replace = await confirmService.ask({
    title: translate('confirm_reopen_overdue_title', itemLabel(todo.text)),
    message: translate('confirm_reopen_overdue_message', formatDue(todo.due)),
    confirmLabel: translate('confirm_reopen_overdue_confirm'),
  });
  if (!replace) return { changes: { reminder: true }, focus: [] };
  duePickRequests.add(todo.id);
  return { changes: {}, focus: [`${byData('todo-id', todo.id)} .due-picker__input`] };
}

// Whether this open to-do was asked to show its date picker (once: the request is used up).
export function takeDuePickRequest(todo: ITodo): boolean {
  if (todo.done) return false;
  return duePickRequests.delete(todo.id);
}

// Drops a request whose reopen failed.
export function dropDuePickRequest(id: string): void {
  duePickRequests.delete(id);
}
