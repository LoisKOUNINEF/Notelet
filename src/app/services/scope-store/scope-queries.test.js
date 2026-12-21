import { allSiteLists, reminderLists, siteLists, sitePages, siteSummaries, storedItems } from '#root/dist/src/app/services/scope-store/scope-queries.js';

// June 15, 2026, at noon (local time: due dates are local days).
const NOW = new Date(2026, 5, 15, 12).getTime();
const LATER = new Date(2026, 5, 25, 12).getTime();

const item = (id, scope, key, fields = {}) => ({ id, scope, key, text: id, createdAt: 1, updatedAt: 1, ...fields });
const note = (id, scope, key, fields) => item(id, scope, key, fields);
const todo = (id, scope, key, fields = {}) => item(id, scope, key, { done: false, doneAt: null, ...fields });
const list = (kind, scope, key, value) => ({ key: `${kind}:${scope}:${key}`, kind, value });

const A = 'https://example.com/a';
const B = 'https://example.com/b';
const OTHER = 'https://example.org/x';
const LISTS = [
  list('notes', 'page', B, [note('n-b', 'page', B, { updatedAt: 5 })]),
  list('todos', 'page', A, [todo('t-a', 'page', A, { due: '2026-06-20' }), todo('t-done', 'page', A, { done: true, doneAt: 2 })]),
  list('notes', 'site', 'example.com', [note('n-site', 'site', 'example.com', { updatedAt: 9 })]),
  list('todos', 'page', OTHER, [todo('t-other', 'page', OTHER, { due: '2026-06-10' })]),
  list('notes', 'page', 'https://example.com/empty', []),
];

describe('scope queries', () => {
  it('lists every note and to-do with its kind', () => {
    expect(storedItems(LISTS).map(({ kind, item }) => `${kind}:${item.id}`).sort()).toEqual(['notes:n-b', 'notes:n-site', 'todos:t-a', 'todos:t-done', 'todos:t-other']);
  });

  it('lists a site\'s pages by path, counting overdue to-dos at the time given', () => {
    const page = (key, label, fields) => ({ key, label, notes: 0, todos: 0, openTodos: 0, overdueTodos: 0, ...fields });
    expect(sitePages(LISTS, 'example.com', NOW)).toEqual([
      page(A, '/a', { todos: 2, openTodos: 1 }),
      page(B, '/b', { notes: 1 }),
    ]);
    expect(sitePages(LISTS, 'example.com', LATER)[0].overdueTodos).toBe(1);
  });

  it('sums each site, its pages included, counting overdue to-dos at the time given', () => {
    const sites = (now) => siteSummaries(LISTS, now).sort((a, b) => a.site.localeCompare(b.site));
    expect(sites(NOW)).toEqual([
      { site: 'example.com', notes: 2, todos: 2, overdueTodos: 0, lastEdited: 9 },
      { site: 'example.org', notes: 0, todos: 1, overdueTodos: 1, lastEdited: 1 },
    ]);
    expect(sites(LATER)[0].overdueTodos).toBe(1);
  });

  it('lists overdue lists first, most overdue first, then those due today when asked', () => {
    const today = list('todos', 'site', 'example.net', [todo('t-today', 'site', 'example.net', { due: '2026-06-15' })]);
    const reminders = (asked) => reminderLists([...LISTS, today], NOW, asked).map((r) => [r.when, r.scope, r.key, r.since, r.todos.map((t) => t.id)]);
    expect(reminders(false)).toEqual([['overdue', 'page', OTHER, '2026-06-10', ['t-other']]]);
    expect(reminders(true)).toEqual([
      ['overdue', 'page', OTHER, '2026-06-10', ['t-other']],
      ['today', 'site', 'example.net', '2026-06-15', ['t-today']],
    ]);
  });

  it('lists a site\'s non-empty lists, its own first, then its pages\' by storage key', () => {
    expect(siteLists(LISTS, 'example.com').map(({ kind, scope, key }) => `${kind}:${scope}:${key}`)).toEqual([
      'notes:site:example.com', `notes:page:${B}`, `todos:page:${A}`,
    ]);
  });

  it('lists every site\'s lists, leaving out sites with none', () => {
    const empty = list('notes', 'site', 'empty.org', []);
    const all = allSiteLists([...LISTS, empty]);
    expect([...all.keys()].sort()).toEqual(['example.com', 'example.org']);
    expect(all.get('example.com')).toEqual(siteLists(LISTS, 'example.com'));
  });
});
