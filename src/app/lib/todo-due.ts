import { translate } from '../../core/index.js';
import { dateOf, nearDay, todayString } from './due-dates.js';
import { perLocale, uiLocale } from './i18n.js';

// To-dos' due dates in words, in the panel's language. The dates themselves are in due-dates.ts.

const dueFormat = perLocale((locale) => new Intl.DateTimeFormat(locale, { year: 'numeric', month: '2-digit', day: '2-digit' }));

// The date in numeric form, in the panel's language ("12/10/2026" in English).
export function formatDue(due: string, locale: string = uiLocale()): string {
  return dueFormat(locale).format(dateOf(due));
}

// What the calendar icon says: "Due today", "Due tomorrow", "Due 12/10/2026", "Overdue since 12/03/2026".
export function dueTooltip(due: string, now: Timestamp): string {
  const near = nearDay(due, now);
  if (near === 'today') return translate('due_today');
  if (near === 'tomorrow') return translate('due_tomorrow');
  return translate(due < todayString(now) ? 'due_overdue_since' : 'due_on', formatDue(due));
}
