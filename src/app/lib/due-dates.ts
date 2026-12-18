// Due dates as local calendar dates ("YYYY-MM-DD"), so a date holds whatever the time zone. A to-do
// is overdue from the local midnight after its date. Pure, with no imports: the background script
// counts with it too (see due-count.ts). Every function takes `now`.

// No date (or done: done to-dos are never overdue), a later date, today or tomorrow, or past.
export type DueState = 'none' | 'upcoming' | 'soon' | 'overdue';

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

// A "YYYY-MM-DD" string naming a real day (not "2026-02-30").
export function isDueDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = DATE.exec(value);
  if (!match) return false;
  const [, year, month, day] = match.map(Number) as [number, number, number, number];
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

// The local day of a time, as "YYYY-MM-DD".
export function dateString(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayString(now: Timestamp): string {
  return dateString(new Date(now));
}

// The local midnight starting that day.
export function dateOf(due: string): Date {
  const [year = 0, month = 1, day = 1] = due.split('-').map(Number);
  return new Date(year, month - 1, day);
}

// The day `days` after `date` (before, when negative), on the calendar: DST changes don't shift it.
export function addDays(date: string, days: number): string {
  const day = dateOf(date);
  day.setDate(day.getDate() + days);
  return dateString(day);
}

// The days named rather than dated ("due today"), by how far they are from today.
export type NearDay = 'yesterday' | 'today' | 'tomorrow';

const NEAR_DAYS: [NearDay, number][] = [['yesterday', -1], ['today', 0], ['tomorrow', 1]];

// Which of yesterday, today and tomorrow `date` is, on the local calendar; null for any other day.
export function nearDay(date: string, now: Timestamp): NearDay | null {
  const today = todayString(now);
  return NEAR_DAYS.find(([, offset]) => date === addDays(today, offset))?.[0] ?? null;
}

export function dueState(todo: Pick<ITodo, 'due' | 'done'>, now: Timestamp): DueState {
  if (todo.done || !todo.due) return 'none';
  const today = todayString(now);
  if (todo.due < today) return 'overdue';
  return todo.due <= addDays(today, 1) ? 'soon' : 'upcoming';
}

export function isOverdue(todo: Pick<ITodo, 'due' | 'done'>, now: Timestamp): boolean {
  return dueState(todo, now) === 'overdue';
}

/**
 * Which list of the reminder a to-do is in, and what the toolbar badge counts it as: 'overdue'
 * (open, past its date), 'today' (open, due today; only when `today`, "Include to-dos due today"),
 * else null.
 */
export function reminderKind(todo: Pick<ITodo, 'due' | 'done'>, now: Timestamp, { today = false }: { today?: boolean } = {}): 'overdue' | 'today' | null {
  if (isOverdue(todo, now)) return 'overdue';
  return today && !todo.done && !!todo.due && todo.due === todayString(now) ? 'today' : null;
}

export function countOverdue(todos: Pick<ITodo, 'due' | 'done'>[], now: Timestamp): number {
  return todos.filter((todo) => isOverdue(todo, now)).length;
}
