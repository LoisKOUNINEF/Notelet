import { isDueDate, isOverdue, todayString } from './due-dates.js';
import { kindOf } from './scope-keys.js';

// What the toolbar badge counts: open to-dos past their date, and those due today.
export interface IDueCount {
  overdue: number;
  today: number;
}

/**
 * Counts the open overdue to-dos in a whole storage area as read (`storage.get(null)`), plus those
 * due today when `today` is set. Malformed lists and items are skipped: the background script reads
 * storage without the store's checks (see normalizeItem).
 */
export function countDue(stored: Record<string, unknown>, now: Timestamp, { today = false }: { today?: boolean } = {}): IDueCount {
  const day = todayString(now);
  const count: IDueCount = { overdue: 0, today: 0 };
  for (const [key, value] of Object.entries(stored)) {
    if (kindOf(key) !== 'todos' || !Array.isArray(value)) continue;
    for (const item of value as unknown[]) {
      if (!item || typeof item !== 'object') continue;
      const { done, due } = item as Partial<ITodo>;
      if (done === true || !isDueDate(due)) continue;
      if (isOverdue({ due, done: false }, now)) count.overdue++;
      else if (today && due === day) count.today++;
    }
  }
  return count;
}
