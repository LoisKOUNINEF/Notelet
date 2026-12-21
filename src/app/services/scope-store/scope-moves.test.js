import { moveKeys, movedBack, movedBackKeys, movedToOtherScope, siteMoved, siteMovedBack, siteMovedBackKeys } from '#root/dist/src/app/services/scope-store/scope-moves.js';

const keys = { page: 'https://example.com/a', site: 'example.com', pageLabel: '/a', siteLabel: 'example.com' };
const PAGE = `todos:page:${keys.page}`;
const SITE = 'todos:site:example.com';
const todo = (id, scope, key, fields = {}) => ({ id, scope, key, text: id, done: false, doneAt: null, createdAt: 1, updatedAt: 1, ...fields });
const onPage = (id, position) => todo(id, 'page', keys.page, { position });
const onSite = (id, position) => todo(id, 'site', keys.site, { position });
const ids = (items) => items.map((item) => item.id);

describe('movedToOtherScope', () => {
  it('reads each item\'s list and the tab\'s other scope, once each', () => {
    expect(moveKeys('todos', [onPage('a'), onPage('b'), onSite('s')], keys).sort()).toEqual([PAGE, SITE].sort());
  });

  it('moves to-dos on top of the other list, in the order given, leaving out those gone', () => {
    const stored = { [PAGE]: [onPage('a', 0), onPage('b', 1), onPage('c', 2)], [SITE]: [onSite('s', 0)] };
    const { moved, lists } = movedToOtherScope('todos', [onPage('c'), onPage('a'), onPage('gone')], keys, stored);
    expect(moved.map((t) => [t.id, t.scope, t.key])).toEqual([['c', 'site', keys.site], ['a', 'site', keys.site]]);
    expect(ids(lists[SITE])).toEqual(['c', 'a', 's']);
    expect(ids(lists[PAGE])).toEqual(['b']);
  });

  it('swaps a page\'s and a site\'s items when given both', () => {
    const stored = { [PAGE]: [onPage('p', 0)], [SITE]: [onSite('s', 0)] };
    const { moved, lists } = movedToOtherScope('todos', [onPage('p'), onSite('s')], keys, stored);
    expect(ids(moved)).toEqual(['p', 's']);
    expect(ids(lists[PAGE])).toEqual(['s']);
    expect(ids(lists[SITE])).toEqual(['p']);
  });

  it('moves notes without their position', () => {
    const note = { id: 'n', scope: 'page', key: keys.page, text: 'n', createdAt: 1, updatedAt: 1, position: 0 };
    const { moved } = movedToOtherScope('notes', [note], keys, { [`notes:page:${keys.page}`]: [note] });
    expect('position' in moved[0]).toBe(false);
  });
});

describe('movedBack', () => {
  it('sends the moved items still there back to their lists and places, keeping edits', () => {
    const originals = [onPage('a', 0), onPage('b', 1)];
    const moved = [onSite('a', -1), onSite('b', 0)];
    const stored = { [SITE]: [{ ...moved[0], text: 'edited' }, onSite('s', 1)], [PAGE]: [onPage('c', 2)] };
    expect(movedBackKeys('todos', moved, originals).sort()).toEqual([PAGE, SITE].sort());
    const lists = movedBack('todos', moved, originals, stored);
    expect(lists[PAGE].map((t) => [t.id, t.text, t.scope])).toEqual([['a', 'edited', 'page'], ['c', 'c', 'page']]);
    expect(ids(lists[SITE])).toEqual(['s']);
  });

  it('writes nothing when none is left where it was moved', () => {
    expect(movedBack('todos', [onSite('a', 0)], [onPage('a', 0)], { [SITE]: [] })).toEqual({});
  });
});

describe('siteMoved', () => {
  const other = 'https://example.com/b';
  const all = [
    { key: `todos:page:${other}`, kind: 'todos', value: [todo('o', 'page', other, { position: 0 })] },
    { key: SITE, kind: 'todos', value: [onSite('s', 0)] },
    { key: 'notes:site:example.org', kind: 'notes', value: [{ id: 'x', scope: 'site', key: 'example.org', text: 'x', createdAt: 1, updatedAt: 1 }] },
  ];

  it('moves a site\'s lists to one list, the site\'s first, emptying them, and back', () => {
    const { result, lists } = siteMoved(all, 'example.com', 'page', keys.page);
    expect(ids(result.todos.moved)).toEqual(['s', 'o']);
    expect(result.notes).toEqual({ originals: [], moved: [] });
    expect(ids(lists[PAGE])).toEqual(['s', 'o']);
    expect(lists[SITE]).toEqual([]);
    expect(lists[`todos:page:${other}`]).toEqual([]);
    expect(Object.keys(lists)).not.toContain('notes:site:example.org');

    expect(siteMovedBackKeys(result).sort()).toEqual([PAGE, SITE, `todos:page:${other}`].sort());
    const back = siteMovedBack(result, lists);
    expect(ids(back[SITE])).toEqual(['s']);
    expect(ids(back[`todos:page:${other}`])).toEqual(['o']);
    expect(back[PAGE]).toEqual([]);
  });

  it('has nothing to read back when nothing moved', () => {
    expect(siteMovedBackKeys(siteMoved(all, 'none.org', 'page', keys.page).result)).toEqual([]);
  });
});
