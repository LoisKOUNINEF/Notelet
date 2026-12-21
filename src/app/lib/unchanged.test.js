import { inOrder } from '#root/dist/src/app/lib/ordering.js';
import { keepUnchanged } from '#root/dist/src/app/lib/unchanged.js';
import { scopeStoreService } from '#root/dist/src/app/services/scope-store/scope-store.service.js';
import { settingsService } from '#root/dist/src/app/services/settings/settings.service.js';
import { installFakeChrome, uninstallFakeChrome } from '../testing/fake-chrome.js';

describe('keepUnchanged', () => {
  const item = (id, updatedAt, extra = {}) => ({ id, updatedAt, ...extra });

  it('keeps the previous object of each item that didn\'t change, folded or not', () => {
    const previous = [item('a', 1), item('b', 1), item('c', 1, { collapsed: true })];
    const next = [item('a', 1), item('b', 2), item('c', 1)];
    const kept = keepUnchanged(previous, next);
    expect(kept[0]).toBe(previous[0]);
    expect(kept[1]).toBe(next[1]);
    expect(kept[2]).toBe(next[2]);
  });

  it('gives a new object to a note whose name was cut or shown whole', () => {
    const previous = [item('a', 1), item('b', 1, { nameCollapsed: true })];
    const next = [item('a', 1, { nameCollapsed: true }), item('b', 1, { nameCollapsed: true })];
    const kept = keepUnchanged(previous, next);
    expect(kept[0]).toBe(next[0]);
    expect(kept[1]).toBe(previous[1]);
  });

  it('gives a new object to a checklist one of whose items was folded or unfolded', () => {
    const items = (collapsed) => [{ id: 'x', text: 'Passport', done: false, ...(collapsed ? { collapsed } : {}) }];
    const previous = [item('a', 1, { items: items(false) }), item('b', 1, { items: items(true) })];
    const next = [item('a', 1, { items: items(true) }), item('b', 1, { items: items(true) })];
    const kept = keepUnchanged(previous, next);
    expect(kept[0]).toBe(next[0]);
    expect(kept[1]).toBe(previous[1]);
  });

  it('gives a new object to a to-do whose date or reminder state changed without an edit (acknowledged, an Undo)', () => {
    const previous = [item('a', 1, { due: '2026-12-01', reminder: true }), item('b', 1, { due: '2026-12-16' }), item('c', 1, { due: '2026-12-09' }), item('d', 1, { due: '2026-12-01' })];
    const next = [item('a', 1, { due: '2026-12-01', reminder: false }), item('b', 1, { due: '2026-12-16', dueTodaySeen: '2026-12-16' }), item('c', 1, { due: '2026-12-01' }), item('d', 1, { due: '2026-12-01' })];
    const kept = keepUnchanged(previous, next);
    expect(kept.slice(0, 3)).toEqual(next.slice(0, 3));
    expect(kept[0]).toBe(next[0]);
    expect(kept[1]).toBe(next[1]);
    expect(kept[2]).toBe(next[2]);
    expect(kept[3]).toBe(previous[3]);
  });
});

describe('inOrder', () => {
  it('returns the items in the order of the ids', () => {
    const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(inOrder(items, ['c', 'a', 'b'])).toEqual([items[2], items[0], items[1]]);
  });
});

/**
 * Every store write that keeps updatedAt (not an edit). Each must change something keepUnchanged()
 * compares, or a reloaded list would keep showing the item as it was. A new write of that kind
 * belongs here; a new field it changes then fails this test until keepUnchanged() compares it.
 */
describe('keepUnchanged and the store\'s writes that aren\'t edits', () => {
  const keys = { page: 'https://example.com/a', site: 'example.com', pageLabel: '/a', siteLabel: 'example.com' };
  const NOW = new Date(2026, 5, 15, 12).getTime();
  const load = async (kind) => (await scopeStoreService.load(keys)).page[kind];

  beforeEach(async () => {
    installFakeChrome();
    await settingsService.init();
  });

  afterEach(() => {
    scopeStoreService.dispose();
    settingsService.dispose();
    uninstallFakeChrome();
  });

  const WRITES = [
    ['notes', 'setCollapsed', (note) => scopeStoreService.setCollapsed('notes', note, true)],
    ['notes', 'setNameCollapsed', (note) => scopeStoreService.setNameCollapsed(note, true)],
    ['todos', 'setCollapsed', (todo) => scopeStoreService.setCollapsed('todos', todo, true)],
    ['todos', 'setItemCollapsed', (todo) => scopeStoreService.setItemCollapsed(todo, todo.items[0].id, true)],
    ['todos', 'setReminders', (todo) => scopeStoreService.setReminders([todo], false)],
    ['todos', 'acknowledgeReminders (overdue)', (todo) => scopeStoreService.acknowledgeReminders([todo], NOW)],
    ['todos', 'acknowledgeReminders (today)', (todo) => scopeStoreService.acknowledgeReminders([{ ...todo }], NOW), '2026-06-15'],
    ['todos', 'restoreDue', (todo) => scopeStoreService.restoreDue([{ ...todo, due: '2026-07-01' }])],
  ];

  for (const [kind, name, write, due = '2026-06-01'] of WRITES) {
    it(`sees what ${name} changed on ${kind === 'notes' ? 'a note' : 'a to-do'}`, async () => {
      if (kind === 'notes') await scopeStoreService.addNote('page', keys.page, 'A note');
      else await scopeStoreService.addTodo('page', keys.page, 'A checklist', [{ id: 'i1', text: 'Item', done: false }], due);
      const [before] = await load(kind);
      await write(before);
      const [after] = await load(kind);

      expect(after.updatedAt).toBe(before.updatedAt);
      expect(JSON.stringify(after)).not.toBe(JSON.stringify(before));
      expect(keepUnchanged([before], [after])[0]).toBe(after);
    });
  }
});

