import { countDue } from '#root/dist/src/app/lib/due-count.js';
import { reminderKind } from '#root/dist/src/app/lib/due-dates.js';
import { reminderLists } from '#root/dist/src/app/services/scope-store/scope-queries.js';

describe('countDue', () => {
  // Noon on 2026-12-16, local time.
  const NOW = new Date(2026, 11, 16, 12).getTime();
  const todo = (due, done = false) => ({ id: due ?? 'none', text: 'T', done, due });

  it('counts the open overdue to-dos of every list, pages and sites', () => {
    const stored = {
      'todos:page:https://example.com/a': [todo('2026-12-15'), todo('2026-12-01'), todo('2026-12-20'), todo(undefined)],
      'todos:site:example.com': [todo('2025-01-01')],
    };
    expect(countDue(stored, NOW)).toEqual({ overdue: 3, today: 0 });
  });

  it('counts those due today only when asked', () => {
    const stored = { 'todos:site:example.com': [todo('2026-12-16'), todo('2026-12-16'), todo('2026-12-10')] };
    expect(countDue(stored, NOW)).toEqual({ overdue: 1, today: 0 });
    expect(countDue(stored, NOW, { today: true })).toEqual({ overdue: 1, today: 2 });
  });

  it('leaves out done to-dos, notes, settings and whatever is malformed', () => {
    const stored = {
      'todos:page:https://example.com/a': [todo('2026-12-01', true), null, 'text', { due: '2026-02-30' }, { due: 20261201 }, todo('2026-12-01')],
      'notes:page:https://example.com/a': [{ id: 'n', text: 'N', due: '2026-12-01' }],
      'todos:site:broken.org': { due: '2026-12-01' },
      'settings:remindersEnabled': true,
    };
    expect(countDue(stored, NOW, { today: true })).toEqual({ overdue: 1, today: 0 });
  });

  it('turns today\'s to-dos into overdue ones at local midnight', () => {
    const stored = { 'todos:page:https://example.com/a': [todo('2026-12-16')] };
    expect(countDue(stored, new Date(2026, 11, 16, 23, 59).getTime(), { today: true })).toEqual({ overdue: 0, today: 1 });
    expect(countDue(stored, new Date(2026, 11, 17, 0, 0).getTime(), { today: true })).toEqual({ overdue: 1, today: 0 });
  });
});

describe('reminderKind', () => {
  const now = new Date(2026, 5, 15, 12).getTime();

  it('says overdue for an open to-do past its date, today for one due today only when asked', () => {
    expect(reminderKind({ due: '2026-06-14', done: false }, now)).toBe('overdue');
    expect(reminderKind({ due: '2026-06-15', done: false }, now)).toBe(null);
    expect(reminderKind({ due: '2026-06-15', done: false }, now, { today: true })).toBe('today');
    expect(reminderKind({ due: '2026-06-14', done: true }, now, { today: true })).toBe(null);
    expect(reminderKind({ due: '2026-06-15', done: true }, now, { today: true })).toBe(null);
    expect(reminderKind({ due: '2026-06-16', done: false }, now, { today: true })).toBe(null);
    expect(reminderKind({ done: false }, now, { today: true })).toBe(null);
  });

  it('gives the badge the same counts as the reminder lists', () => {
    const todo = (id, due, done = false) => ({ id, scope: 'site', key: 'example.com', text: id, done, doneAt: done ? 1 : null, createdAt: 1, updatedAt: 1, ...(due ? { due } : {}) });
    const value = [todo('late', '2026-06-01'), todo('late-done', '2026-06-01', true), todo('today', '2026-06-15'), todo('later', '2026-07-01'), todo('none')];
    const stored = { 'todos:site:example.com': value, 'notes:site:example.com': [] };
    const lists = [{ key: 'todos:site:example.com', kind: 'todos', value }];
    for (const today of [false, true]) {
      const reminded = reminderLists(lists, now, today);
      const listed = (when) => reminded.filter((list) => list.when === when).reduce((sum, list) => sum + list.todos.length, 0);
      expect(countDue(stored, now, { today })).toEqual({ overdue: listed('overdue'), today: listed('today') });
    }
  });
});

