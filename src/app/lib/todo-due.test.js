import { dueTooltip, formatDue } from '#root/dist/src/app/lib/todo-due.js';
import { addDays, countOverdue, dueState, isDueDate, isOverdue, nearDay, todayString } from '#root/dist/src/app/lib/due-dates.js';
import { installFakeChrome, uninstallFakeChrome } from '../testing/fake-chrome.js';

// Local times, so the tests hold in any time zone.
const at = (year, month, day, hour = 12, minute = 0) => new Date(year, month - 1, day, hour, minute).getTime();

describe('todo-due', () => {
  beforeEach(() => installFakeChrome());
  afterEach(() => uninstallFakeChrome());

  it('accepts only real calendar dates written YYYY-MM-DD', () => {
    expect(isDueDate('2026-12-10')).toBe(true);
    expect(isDueDate('2028-02-29')).toBe(true);
    expect(isDueDate('2026-02-30')).toBe(false);
    expect(isDueDate('2026-13-01')).toBe(false);
    expect(isDueDate('2026-1-5')).toBe(false);
    expect(isDueDate('12/10/2026')).toBe(false);
    expect(isDueDate('')).toBe(false);
    expect(isDueDate(20261210)).toBe(false);
    expect(isDueDate(null)).toBe(false);
  });

  it('gives the local day, and counts days on the calendar across months and years', () => {
    expect(todayString(at(2026, 12, 10, 0, 0))).toBe('2026-12-10');
    expect(todayString(at(2026, 12, 10, 23, 59))).toBe('2026-12-10');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-10-24', 7)).toBe('2026-10-31');
  });

  it('names yesterday, today and tomorrow on the local calendar, across months and years', () => {
    const now = at(2026, 12, 31, 23, 59);
    expect(nearDay('2026-12-30', now)).toBe('yesterday');
    expect(nearDay('2026-12-31', now)).toBe('today');
    expect(nearDay('2027-01-01', now)).toBe('tomorrow');
    expect(nearDay('2026-12-29', now)).toBe(null);
    expect(nearDay('2027-01-02', now)).toBe(null);
    expect(nearDay('2026-02-28', at(2026, 3, 1, 0, 0))).toBe('yesterday');
  });

  it('is upcoming, then soon the day before and on the day, then overdue from the next midnight', () => {
    const todo = { due: '2026-12-10', done: false };
    expect(dueState(todo, at(2026, 12, 8, 23, 59))).toBe('upcoming');
    expect(dueState(todo, at(2026, 12, 9, 0, 0))).toBe('soon');
    expect(dueState(todo, at(2026, 12, 10, 23, 59))).toBe('soon');
    expect(dueState(todo, at(2026, 12, 11, 0, 0))).toBe('overdue');
    expect(isOverdue(todo, at(2026, 12, 11, 0, 0))).toBe(true);
    expect(isOverdue(todo, at(2026, 12, 10, 23, 59))).toBe(false);
  });

  it('counts the open to-dos past their date', () => {
    const todos = [{ due: '2026-12-09', done: false }, { due: '2026-12-09', done: true }, { due: '2026-12-10', done: false }, { done: false }];
    expect(countOverdue(todos, at(2026, 12, 10, 12, 0))).toBe(1);
    expect(countOverdue(todos, at(2026, 12, 11, 0, 0))).toBe(2);
    expect(countOverdue([], at(2026, 12, 11))).toBe(0);
  });

  it('counts a done to-do, or one without a date, as having none: never overdue', () => {
    expect(dueState({ due: '2020-01-01', done: true }, at(2026, 12, 10))).toBe('none');
    expect(isOverdue({ due: '2020-01-01', done: true }, at(2026, 12, 10))).toBe(false);
    expect(dueState({ done: false }, at(2026, 12, 10))).toBe('none');
  });

  it('follows the clock as it turns midnight', () => {
    useFakeTimers();
    try {
      const todo = { due: '2026-12-10', done: false };
      const now = spyOn(Date, 'now').andReturn(at(2026, 12, 10, 23, 59));
      expect(dueState(todo, Date.now())).toBe('soon');
      now.andReturn(at(2026, 12, 11, 0, 0));
      expect(dueState(todo, Date.now())).toBe('overdue');
      now.restore();
    } finally {
      useRealTimers();
    }
  });

  it('says the date in words for today and tomorrow, in numbers otherwise, and since when it is overdue', () => {
    const now = at(2026, 12, 10);
    expect(dueTooltip('2026-12-10', now)).toBe('Due today');
    expect(dueTooltip('2026-12-11', now)).toBe('Due tomorrow');
    expect(dueTooltip('2026-12-24', now)).toBe(`Due ${formatDue('2026-12-24')}`);
    expect(dueTooltip('2026-12-03', now)).toBe(`Overdue since ${formatDue('2026-12-03')}`);
  });

  it('formats the date in numbers, in the given language', () => {
    expect(formatDue('2026-12-03', 'en-US')).toBe('12/03/2026');
    expect(formatDue('2026-12-03', 'fr')).toBe('03/12/2026');
  });
});
