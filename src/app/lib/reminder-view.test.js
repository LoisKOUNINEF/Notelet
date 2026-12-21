import { lineView, listView, snoozeEnd } from '#root/dist/src/app/lib/reminder-view.js';
import { formatDue } from '#root/dist/src/app/lib/todo-due.js';
import { installFakeChrome, uninstallFakeChrome } from '../testing/fake-chrome.js';

// Local noon, 2026-12-16: "today".
const NOW = new Date(2026, 11, 16, 12).getTime();
const todo = (id, due) => ({ id, text: id, done: false, due });
const list = (when, scope, key, todos) => ({ when, scope, key, todos, since: todos.map((t) => t.due).sort()[0] });

describe('reminder-view', () => {
  beforeEach(() => installFakeChrome());
  afterEach(() => uninstallFakeChrome());

  const late = list('overdue', 'page', 'https://example.com/docs/setup', [todo('a', '2026-12-03'), todo('b', '2026-12-10')]);
  const site = list('overdue', 'site', 'example.com', [todo('c', '2026-12-12')]);
  const today = list('today', 'page', 'https://other.org/x', [todo('d', '2026-12-16')]);

  it('titles the reminder by what it lists, and heads the sections only when both kinds show', () => {
    const overdueOnly = listView([late, site], NOW);
    expect(overdueOnly.title).toBe('You have 3 overdue to-dos');
    expect(overdueOnly.lines).toBe(2);
    expect(overdueOnly.sections.map((s) => [s.when, s.heading, s.labelledBy, s.lines.length])).toEqual([['overdue', null, 'overdue-list-title', 2]]);

    expect(listView([today], NOW).title).toBe('You have 1 to-do due today');

    const both = listView([late, site, today], NOW);
    expect(both.title).toBe('You have to-dos overdue and due today');
    expect(both.sections.map((s) => [s.heading, s.labelledBy, s.lines.map((l) => l.index)])).toEqual([
      ['Overdue (3)', 'overdue-list-overdue', [0, 1]],
      ['Due today (1)', 'overdue-list-today', [2]],
    ]);
  });

  it('describes a line: its place, its count and since when, and how far it can be postponed', () => {
    const page = lineView(late, 0, NOW);
    expect([page.label, page.title, page.meta]).toEqual(['example.com/docs/setup', late.key, `2 to-dos · since ${formatDue('2026-12-03')}`]);
    expect([page.min, page.minMessage]).toEqual(['2026-12-16', 'Pick today or a later date.']);
    expect(lineView(site, 1, NOW).label).toBe('example.com (whole site)');
    // Due today: postponed to tomorrow at the earliest.
    const due = lineView(today, 2, NOW);
    expect([due.meta, due.min, due.minMessage]).toEqual(['1 to-do', '2026-12-17', 'Pick a date after today.']);
  });

  it('ends a snooze some hours later, or tomorrow at 9:00', () => {
    expect(snoozeEnd('1h', NOW)).toBe(NOW + 60 * 60 * 1000);
    expect(snoozeEnd('4h', NOW)).toBe(NOW + 4 * 60 * 60 * 1000);
    expect(snoozeEnd('tomorrow', NOW)).toBe(new Date(2026, 11, 17, 9).getTime());
  });
});
