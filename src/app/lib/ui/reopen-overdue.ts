import { translate } from '../../../core/index.js';
import { DUE_PICKER_INPUT } from '../../components/due-picker/due-picker.component.js';
import { confirmService } from '../../services/confirm/confirm.service.js';
import { duePickRequestsService } from '../../services/due-pick-requests/due-pick-requests.service.js';
import { isOverdue } from '../due-dates.js';
import { itemLabel } from '../labels.js';
import { byData } from '../selectors.js';
import { formatDue } from '../todo-due.js';

/**
 * Reopening a done to-do whose due date has passed ("Mark as undone", its checkbox, or unchecking
 * an item of a done checklist) asks whether to give it a new date:
 * - yes: once reopened, it comes back with its date picker open (see DuePickRequestsService);
 * - no (or the question closed): it keeps its date, overdue again, back in the overdue reminder.
 * An Undo toast's reopen doesn't ask: it puts the to-do back as it was.
 */
export interface IReopen {
  // Saved with the reopen.
  changes: Pick<ITodo, 'reminder'>;
  // Where the focus goes once reopened, before the caller's own choices; none unless replacing.
  focus: string[];
}

export async function askReopen(todo: ITodo, now: Timestamp = Date.now()): Promise<IReopen> {
  if (!todo.due || !isOverdue({ due: todo.due, done: false }, now)) return { changes: {}, focus: [] };
  const replace = await confirmService.ask({
    title: translate('confirm_reopen_overdue_title', itemLabel(todo.text)),
    message: translate('confirm_reopen_overdue_message', formatDue(todo.due)),
    confirmLabel: translate('confirm_reopen_overdue_confirm'),
  });
  if (!replace) return { changes: { reminder: true }, focus: [] };
  duePickRequestsService.add(todo.id);
  return { changes: {}, focus: [`${byData('todo-id', todo.id)} ${DUE_PICKER_INPUT}`] };
}
