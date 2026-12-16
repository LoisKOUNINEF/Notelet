import { translate } from '../../core/index.js';
import { addDays, dateOf, todayString } from './due-dates.js';
import { uiLocale } from './pipes.js';

export * from './due-dates.js';

// To-dos' due dates in words, in the panel's language. The dates themselves are in due-dates.ts,
// re-exported here.

// One formatter per locale.
const formats = new Map<string, Intl.DateTimeFormat>();

// The date in numeric form, in the panel's language ("12/10/2026" in English).
export function formatDue(due: string, locale: string = uiLocale()): string {
  let format = formats.get(locale);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, { year: 'numeric', month: '2-digit', day: '2-digit' });
    formats.set(locale, format);
  }
  return format.format(dateOf(due));
}

// What the calendar icon says: "Due today", "Due tomorrow", "Due 12/10/2026", "Overdue since 12/03/2026".
export function dueTooltip(due: string, now: Timestamp): string {
  const today = todayString(now);
  if (due === today) return translate('due_today');
  if (due === addDays(today, 1)) return translate('due_tomorrow');
  return translate(due < today ? 'due_overdue_since' : 'due_on', formatDue(due));
}
