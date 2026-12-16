import { inOrder, keepUnchanged } from '#root/dist/src/app/lib/unchanged.js';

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
