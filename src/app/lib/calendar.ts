import { addDays, dateOf, dateString } from './due-dates.js';

// A month on the calendar (see components/month-grid): its weeks, starting on the locale's first
// day of the week. Dates are local "YYYY-MM-DD" strings, as due dates. Pure.

// The same day `months` later (earlier when negative), on the month's last day when it's shorter
// (January 31 + 1 month: February 28 or 29).
export function addMonths(date: string, months: number): string {
  const day = dateOf(date);
  const target = new Date(day.getFullYear(), day.getMonth() + months, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day.getDate(), last));
  return dateString(target);
}

// "YYYY-MM" of a date.
export function monthOf(date: string): string {
  return date.slice(0, 7);
}

// The day of the week, 1 (Monday) to 7 (Sunday), as Intl's week info counts them.
export function weekdayOf(date: string): number {
  return dateOf(date).getDay() || 7;
}

/**
 * The month holding `date`, as weeks of 7 days starting on `weekStart` (1 = Monday ... 7 = Sunday),
 * the days of other months null.
 */
export function monthWeeks(date: string, weekStart: number): (string | null)[][] {
  const first = `${monthOf(date)}-01`;
  const lead = (weekdayOf(first) - weekStart + 7) % 7;
  const days: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let day = first; monthOf(day) === monthOf(first); day = addDays(day, 1)) days.push(day);
  while (days.length % 7 !== 0) days.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
  return weeks;
}

// The first and last day of `date`'s week.
export function weekBounds(date: string, weekStart: number): [string, string] {
  const start = addDays(date, -((weekdayOf(date) - weekStart + 7) % 7));
  return [start, addDays(start, 6)];
}

// The locale's first day of the week (1 = Monday ... 7 = Sunday), where the browser says; else Monday.
export function weekStartOf(locale: string): number {
  try {
    const info = locale ? new Intl.Locale(locale) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } } : null;
    const firstDay = info?.getWeekInfo?.().firstDay ?? info?.weekInfo?.firstDay;
    return firstDay && firstDay >= 1 && firstDay <= 7 ? firstDay : 1;
  } catch {
    return 1;
  }
}
