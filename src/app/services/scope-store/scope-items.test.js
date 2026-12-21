import { applyTodoEdit, byStorageKey, isUnchangedEdit, keptItems, sameItems, checklistDone, earlierDue, isChecklist, isReminding, latestById, mergeContent, withFlag, scopeLists, sortItems, topPosition, withDueOf } from '#root/dist/src/app/services/scope-store/scope-items.js';
import { note as baseNote, todo as baseTodo } from '../../testing/fixtures.js';

// The fixtures, with fields set.
const todo = (id, fields = {}) => ({ ...baseTodo(id), ...fields });
const note = (id, fields = {}) => ({ ...baseNote(id), ...fields });

describe('sortItems', () => {
  it('lists notes newest first, the ones the user arranged after them in their order', () => {
    const items = [note('old', { createdAt: 1 }), note('new', { createdAt: 3 }), note('second', { position: 1 }), note('first', { position: 0 })];
    expect(sortItems('notes', items).map((n) => n.id)).toEqual(['new', 'old', 'first', 'second']);
  });

  it('lists open to-dos in their order, then the done ones in the order they were checked', () => {
    const items = [todo('done-late', { done: true, doneAt: 9 }), todo('b', { position: 1 }), todo('done-early', { done: true, doneAt: 5 }), todo('a', { position: 0 })];
    expect(sortItems('todos', items).map((t) => t.id)).toEqual(['a', 'b', 'done-early', 'done-late']);
  });

  it('repairs a checklist item\'s fold of the wrong type, keeping a valid one', () => {
    const todo = (collapsed) => ({ id: 't', text: 'Trip', createdAt: 1, done: false, items: [{ id: 'a', text: 'Passport', done: false, collapsed }] });
    expect('collapsed' in sortItems('todos', [todo('yes')])[0].items[0]).toBe(false);
    expect(sortItems('todos', [todo(true)])[0].items[0].collapsed).toBe(true);
  });

  it('repairs a note\'s folds of the wrong type, keeping valid ones', () => {
    const [repaired] = sortItems('notes', [note('n', { collapsed: 'yes', nameCollapsed: 1 })]);
    expect('collapsed' in repaired).toBe(false);
    expect('nameCollapsed' in repaired).toBe(false);
    expect(sortItems('notes', [note('n', { collapsed: true, nameCollapsed: true })])[0].nameCollapsed).toBe(true);
  });

  it('returns no items for anything but an array', () => {
    expect(sortItems('notes', { id: 'x' })).toEqual([]);
    expect(sortItems('todos', undefined)).toEqual([]);
  });
});

describe('scopeLists', () => {
  it('keeps the notes and to-dos items, with their kind', () => {
    expect(scopeLists({ 'notes:site:a.com': [1], 'settings:contentKind': 'notes', 'todos:page:https://a.com': [] })).toEqual([
      { key: 'notes:site:a.com', kind: 'notes', value: [1] },
      { key: 'todos:page:https://a.com', kind: 'todos', value: [] },
    ]);
  });
});

describe('mergeContent', () => {
  it('merges a list present on both sides item by item, the latest edit winning', () => {
    const key = 'notes:site:a.com';
    const merged = mergeContent(
      { [key]: [note('x', { text: 'theirs', updatedAt: 5 }), note('y')], 'notes:site:b.com': [note('z')] },
      [{ key, kind: 'notes', value: [note('x', { text: 'ours', updatedAt: 2 }), note('w')] }],
    );
    expect(merged[key].map((n) => [n.id, n.text]).sort()).toEqual([['w', 'w'], ['x', 'theirs'], ['y', 'y']]);
    expect(merged['notes:site:b.com'].length).toBe(1);
  });
});

describe('applyTodoEdit', () => {
  it('marks a checklist done once every item is, recording when', () => {
    const list = todo('l', { items: [{ id: 'a', text: 'A', done: true }, { id: 'b', text: 'B', done: false }] });
    const done = applyTodoEdit(list, { items: [{ id: 'a', text: 'A', done: true }, { id: 'b', text: 'B', done: true }] }, 50);
    expect([done.done, done.doneAt, done.updatedAt]).toEqual([true, 50, 50]);
    const reopened = applyTodoEdit(done, { items: [{ id: 'a', text: 'A', done: false }] }, 60);
    expect([reopened.done, reopened.doneAt]).toEqual([false, null]);
  });

  it('makes an emptied checklist a single to-do again, keeping whether it was done', () => {
    const single = applyTodoEdit(todo('l', { done: true, doneAt: 4, items: [{ id: 'a', text: 'A', done: true }] }), { items: [] }, 50);
    expect(single.items).toBeUndefined();
    expect([single.done, single.doneAt]).toEqual([true, 4]);
  });

  it('records when a single to-do is checked, and keeps that through other edits', () => {
    const checked = applyTodoEdit(todo('t'), { done: true }, 10);
    expect(checked.doneAt).toBe(10);
    expect(applyTodoEdit(checked, { text: 'Renamed' }, 20).doneAt).toBe(10);
  });
});

describe('isChecklist / checklistDone / topPosition', () => {
  it('tells a checklist (a to-do with items) from a single to-do', () => {
    expect(isChecklist(todo('a', { items: [{ id: 'i', text: 'A', done: false }] }))).toBe(true);
    expect(isChecklist(todo('a', { items: [] }))).toBe(false);
    expect(isChecklist(todo('a'))).toBe(false);
  });

  it('needs every item checked, and at least one', () => {
    expect(checklistDone([])).toBe(false);
    expect(checklistDone([{ id: 'a', text: 'A', done: true }])).toBe(true);
  });

  it('puts a to-do above every open one that was arranged', () => {
    expect(topPosition([todo('a', { position: 2 }), todo('b', { position: -1 }), todo('c', { done: true, position: -9 })])).toBe(-2);
    expect(topPosition([todo('a')])).toBe(-1);
  });
});

describe('due dates', () => {
  it('keeps a valid due date and reminder, and drops invalid ones', () => {
    const [kept] = sortItems('todos', [todo('t', { due: '2026-12-10', reminder: false })]);
    expect(kept.due).toBe('2026-12-10');
    expect(kept.reminder).toBe(false);
    const [repaired] = sortItems('todos', [todo('t', { due: '2026-02-30', reminder: 'yes' })]);
    expect('due' in repaired).toBe(false);
    expect('reminder' in repaired).toBe(false);
    expect('due' in sortItems('todos', [todo('t', { due: 20261210 })])[0]).toBe(false);
    expect(sortItems('todos', [todo('t', { due: '2026-12-10', dueTodaySeen: '2026-12-10' })])[0].dueTodaySeen).toBe('2026-12-10');
    expect('dueTodaySeen' in sortItems('todos', [todo('t', { due: '2026-12-10', dueTodaySeen: 'today' })])[0]).toBe(false);
  });

  it('says whether a listed to-do still calls for the reminder: overdue until acknowledged, today until acknowledged today', () => {
    expect(isReminding(todo('t', { due: '2026-12-01', reminder: true }), 'overdue')).toBe(true);
    expect(isReminding(todo('t', { due: '2026-12-01' }), 'overdue')).toBe(true);
    expect(isReminding(todo('t', { due: '2026-12-01', reminder: false }), 'overdue')).toBe(false);
    expect(isReminding(todo('t', { due: '2026-12-16' }), 'today')).toBe(true);
    expect(isReminding(todo('t', { due: '2026-12-16', dueTodaySeen: '2026-12-16' }), 'today')).toBe(false);
    expect(isReminding(todo('t', { due: '2026-12-16', dueTodaySeen: '2026-12-15' }), 'today')).toBe(true);
  });

  it('puts a to-do back in the reminder when its date changes, and removes both with the date', () => {
    const dated = applyTodoEdit(todo('t', { due: '2026-12-01', reminder: false }), { due: '2026-12-10' }, 5);
    expect(dated.due).toBe('2026-12-10');
    expect(dated.reminder).toBe(true);
    expect(dated.updatedAt).toBe(5);

    const same = applyTodoEdit(todo('t', { due: '2026-12-01', reminder: false }), { due: '2026-12-01', text: 'x' }, 5);
    expect(same.reminder).toBe(false);

    const kept = applyTodoEdit(todo('t', { due: '2026-12-01', reminder: false }), { text: 'Renamed' }, 5);
    expect([kept.due, kept.reminder]).toEqual(['2026-12-01', false]);

    const removed = applyTodoEdit(todo('t', { due: '2026-12-01', reminder: true }), { due: undefined }, 5);
    expect('due' in removed).toBe(false);
    expect('reminder' in removed).toBe(false);
  });

  it('lists a to-do due today again once its date changes', () => {
    const seen = todo('t', { due: '2026-12-01', dueTodaySeen: '2026-12-01' });
    expect(applyTodoEdit(seen, { text: 'Renamed' }, 5).dueTodaySeen).toBe('2026-12-01');
    expect('dueTodaySeen' in applyTodoEdit(seen, { due: '2026-12-02' }, 5)).toBe(false);
    expect('dueTodaySeen' in applyTodoEdit(seen, { due: undefined }, 5)).toBe(false);
  });

  it('puts a date and its reminder state back as in a snapshot, leaving the rest as it is', () => {
    const snapshot = todo('t', { due: '2026-12-01', reminder: false, dueTodaySeen: '2026-11-30' });
    const changed = { ...todo('t', { text: 'Renamed', due: '2026-12-09', reminder: true }), updatedAt: 9 };
    expect(withDueOf(changed, snapshot)).toEqual({ ...changed, due: '2026-12-01', reminder: false, dueTodaySeen: '2026-11-30' });
    // A snapshot without them: the date and reminder state go.
    const restored = withDueOf(changed, todo('t'));
    expect(['due' in restored, 'reminder' in restored, 'dueTodaySeen' in restored, restored.text]).toEqual([false, false, false, 'Renamed']);
  });

  it('gives the earlier of two dates, either missing', () => {
    expect(earlierDue('2026-12-10', '2026-12-03')).toBe('2026-12-03');
    expect(earlierDue(undefined, '2026-12-03')).toBe('2026-12-03');
    expect(earlierDue('2026-12-10', undefined)).toBe('2026-12-10');
    expect(earlierDue(undefined, undefined)).toBeUndefined();
  });
});

describe('latestById', () => {
  it('keeps one item per id, the one edited last, the first given on a tie', () => {
    const items = [note('a', { text: 'old', updatedAt: 1 }), note('b'), note('a', { text: 'new', updatedAt: 2 }), note('a', { text: 'same time', updatedAt: 2 })];
    expect(latestById(items).map((n) => n.text)).toEqual(['new', 'b']);
  });
});

describe('byStorageKey', () => {
  it('gives the lists by storage key', () => {
    expect(byStorageKey([{ key: 'notes:site:a', kind: 'notes', value: [1] }])).toEqual({ 'notes:site:a': [1] });
  });
});

describe('withFlag', () => {
  it('sets a flag on, and leaves it out when off, without changing the item given', () => {
    const item = note('a');
    expect(withFlag(item, 'collapsed', true).collapsed).toBe(true);
    expect('collapsed' in withFlag({ ...item, collapsed: true }, 'collapsed', false)).toBe(false);
    expect('collapsed' in item).toBe(false);
  });
});

describe('sameItems', () => {
  const items = (done) => [{ id: 'a', text: 'Milk', done }, { id: 'b', text: 'Eggs', done: false }];

  it('compares ids and texts in order, and checks only with `done`', () => {
    expect(sameItems(items(false), items(false), { done: true })).toBe(true);
    expect(sameItems(items(true), items(false), { done: true })).toBe(false);
    expect(sameItems(items(true), items(false), { done: false })).toBe(true);
    expect(sameItems(items(false), [...items(false)].reverse(), { done: false })).toBe(false);
    expect(sameItems(items(false), [{ id: 'a', text: 'Oat milk', done: false }, items(false)[1]], { done: false })).toBe(false);
  });
});

describe('keptItems', () => {
  it('trims the items and drops the empty ones', () => {
    expect(keptItems([{ id: 'a', text: '  Milk ', done: false }, { id: 'b', text: '   ', done: false }])).toEqual([{ id: 'a', text: 'Milk', done: false }]);
  });
});

describe('isUnchangedEdit', () => {
  const list = todo('t', { text: 'Groceries', items: [{ id: 'a', text: 'Milk', done: true }], due: '2026-12-20' });
  const edit = (fields = {}) => ({ text: 'Groceries', items: [{ id: 'a', text: 'Milk', done: true }], takenOut: [], due: '2026-12-20', ...fields });

  it('sees an edit that changes nothing', () => {
    expect(isUnchangedEdit(list, edit())).toBe(true);
    // A draft without a date field, of a to-do without a date.
    expect(isUnchangedEdit(todo('u', { text: 'Call' }), { text: 'Call', items: [] })).toBe(true);
  });

  it('sees a new text, item, date or an item taken out', () => {
    expect(isUnchangedEdit(list, edit({ text: 'Shopping' }))).toBe(false);
    expect(isUnchangedEdit(list, edit({ items: [] }))).toBe(false);
    expect(isUnchangedEdit(list, edit({ due: '' }))).toBe(false);
    expect(isUnchangedEdit(list, edit({ takenOut: [{ id: 'b', text: 'Eggs', done: false }] }))).toBe(false);
  });

  it('counts the items\' checks unless told not to (an editor\'s fields have none to change)', () => {
    const unchecked = edit({ items: [{ id: 'a', text: 'Milk', done: false }] });
    expect(isUnchangedEdit(list, unchecked)).toBe(false);
    expect(isUnchangedEdit(list, unchecked, { done: false })).toBe(true);
  });
});

