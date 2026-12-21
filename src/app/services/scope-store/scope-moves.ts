import { siteOf, storageKey } from '../../lib/scope-keys.js';
import { byStorageKey, sortItems, topPosition, type IStoredList } from './scope-items.js';
import { bySiteThenPage } from './scope-queries.js';

/**
 * Moving notes and to-dos between lists, and the Undo of each move: which lists to read, and the
 * lists to write, worked out from what's stored. ScopeStoreService reads and writes, in its queue.
 * Pure.
 */

// What moveAll() did, for its Undo (moveManyBack).
export interface IMovedAll<K extends ScopeContentKind> {
  originals: IScopeItemKinds[K][];
  moved: IScopeItemKinds[K][];
}

// What moveSite() did, for its Undo (moveSiteBack): each kind's items as they were and as moved.
export type IMovedSite = { [K in ScopeContentKind]: IMovedAll<K> };

// The lists moveMany() reads: the items' own, and the tab's other scope for each.
export function moveKeys<K extends ScopeContentKind>(kind: K, items: IScopeItemKinds[K][], keys: IScopeKeys): string[] {
  return [...new Set(items.flatMap((item) => [storageKey(kind, item.scope, item.key), targetOf(kind, item.scope, keys)]))];
}

/**
 * Items moved to the tab's other scope (a page's to its site, a site's to its page), wherever they
 * are: them as moved, list by list (those gone meanwhile left out; the first given of a list on
 * top), and the lists to write.
 */
export function movedToOtherScope<K extends ScopeContentKind>(
  kind: K,
  items: IScopeItemKinds[K][],
  keys: IScopeKeys,
  stored: Record<string, unknown>
): { moved: IScopeItemKinds[K][]; lists: Record<string, IScopeItemKinds[K][]> } {
  // The lists as changed so far: a list can be both a source and a target (page ↔ site at once).
  const lists: Record<string, IScopeItemKinds[K][]> = {};
  const current = (key: string) => lists[key] ?? sortItems(kind, stored[key]);
  const moved: IScopeItemKinds[K][] = [];
  for (const [from, own] of groupByList(kind, items)) {
    const source = current(from);
    const picked = own
      .map((item) => source.find((i) => i.id === item.id))
      .filter((item): item is IScopeItemKinds[K] => item !== undefined);
    if (picked.length === 0) continue;
    const scope = otherScope(own[0]!.scope);
    const to = targetOf(kind, own[0]!.scope, keys);
    const ids = new Set(picked.map((item) => item.id));
    const target = current(to);
    const rescoped = movedOnTop(kind, picked, scope, keys[scope], target);
    lists[from] = source.filter((i) => !ids.has(i.id));
    lists[to] = sortItems(kind, [...target, ...rescoped]);
    moved.push(...rescoped);
  }
  return { moved, lists };
}

/**
 * Every note and to-do of a site, its pages' included, moved to one list (`scope`/`key`): to-dos
 * on top of the target's, the site's first, then its pages' by key. What was moved, for
 * siteMovedBack(), and the lists to write.
 */
export function siteMoved(all: IStoredList[], site: string, scope: NoteScope, key: string): { result: IMovedSite; lists: Record<string, unknown[]> } {
  const stored = byStorageKey(all);
  const sources = all.filter((list) => siteOf(list.key) === site).sort(bySiteThenPage);
  const lists: Record<string, unknown[]> = {};
  const result: IMovedSite = {
    notes: moveListsTo('notes', sources, scope, key, stored, lists),
    todos: moveListsTo('todos', sources, scope, key, stored, lists),
  };
  return { result, lists };
}

// The lists the Undo of siteMoved() reads; none when nothing was moved.
export function siteMovedBackKeys({ notes, todos }: IMovedSite): string[] {
  return [
    ...(canMoveBack(notes) ? movedBackKeys('notes', notes.moved, notes.originals) : []),
    ...(canMoveBack(todos) ? movedBackKeys('todos', todos.moved, todos.originals) : []),
  ];
}

// The lists to write to undo siteMoved(), as movedBack() does for each kind.
export function siteMovedBack({ notes, todos }: IMovedSite, stored: Record<string, unknown>): Record<string, unknown[]> {
  return {
    ...(canMoveBack(notes) ? movedBack('notes', notes.moved, notes.originals, stored) : {}),
    ...(canMoveBack(todos) ? movedBack('todos', todos.moved, todos.originals, stored) : {}),
  };
}

function canMoveBack<K extends ScopeContentKind>({ moved, originals }: IMovedAll<K>): boolean {
  return moved.length > 0 && originals.length > 0;
}

// The list the tab's other scope keeps items of that kind in.
function targetOf(kind: ScopeContentKind, scope: NoteScope, keys: IScopeKeys): string {
  const other = otherScope(scope);
  return storageKey(kind, other, keys[other]);
}

// The other scope of the same tab: a page's items move to its site, a site's to its page.
function otherScope(scope: NoteScope): NoteScope {
  return scope === 'page' ? 'site' : 'page';
}

// Items by their list (storage key), in the order given.
export function groupByList<K extends ScopeContentKind>(kind: K, items: IScopeItemKinds[K][]): Map<string, IScopeItemKinds[K][]> {
  const byList = new Map<string, IScopeItemKinds[K][]>();
  for (const item of items) {
    const key = storageKey(kind, item.scope, item.key);
    const own = byList.get(key);
    if (own) own.push(item);
    else byList.set(key, [item]);
  }
  return byList;
}

// Items re-scoped to `scope`/`key`: to-dos on top of `target`'s, in the order given; notes without
// their position (they go with the newest).
function movedOnTop<K extends ScopeContentKind>(kind: K, items: IScopeItemKinds[K][], scope: NoteScope, key: string, target: IScopeItemKinds[K][]): IScopeItemKinds[K][] {
  const top = kind === 'todos' ? topPosition(target as ITodo[]) : 0;
  return items.map((current, index) => {
    const item = { ...current, scope, key };
    if (kind === 'todos') item.position = top - (items.length - 1) + index;
    else delete item.position;
    return item;
  });
}

/**
 * Re-scopes the items of `sources` of that kind (but the target's own) to `scope`/`key`, adding
 * the lists to write to `lists`: the target with them (to-dos on top, in order; notes without
 * their position), and each source emptied.
 */
function moveListsTo<K extends ScopeContentKind>(
  kind: K,
  sources: IStoredList[],
  scope: NoteScope,
  key: string,
  stored: Record<string, unknown>,
  lists: Record<string, unknown[]>
): IMovedAll<K> {
  const to = storageKey(kind, scope, key);
  const from = sources.filter((list) => list.kind === kind && list.key !== to);
  const originals = from.flatMap((list) => sortItems(kind, list.value));
  if (originals.length === 0) return { originals: [], moved: [] };
  const target = sortItems(kind, stored[to]);
  const moved = movedOnTop(kind, originals, scope, key, target);
  for (const list of from) lists[list.key] = [];
  lists[to] = sortItems(kind, [...target, ...moved]);
  return { originals, moved };
}

// The lists an Undo of a move reads: where they were moved to, and where they came from.
export function movedBackKeys<K extends ScopeContentKind>(kind: K, moved: IScopeItemKinds[K][], originals: IScopeItemKinds[K][]): string[] {
  return [...new Set([...moved, ...originals].map((item) => storageKey(kind, item.scope, item.key)))];
}

/**
 * The lists to write to send the moved items still where they were moved (one list or several)
 * back to their originals' lists and places. Edits made since stay; one already back there isn't
 * duplicated; one moved away or deleted since is left so.
 */
export function movedBack<K extends ScopeContentKind>(
  kind: K,
  moved: IScopeItemKinds[K][],
  originals: IScopeItemKinds[K][],
  stored: Record<string, unknown>
): Record<string, unknown[]> {
  const ids = new Set(moved.map((item) => item.id));
  const before = new Map(originals.map((item) => [item.id, item]));
  const back = new Map<string, IScopeItemKinds[K][]>();
  const left = new Set<string>();
  for (const from of groupByList(kind, moved).keys()) {
    for (const current of sortItems(kind, stored[from])) {
      const original = before.get(current.id);
      if (!original || !ids.has(current.id)) continue;
      const item = { ...current, scope: original.scope, key: original.key, position: original.position };
      if (original.position === undefined) delete item.position;
      const to = storageKey(kind, original.scope, original.key);
      const own = back.get(to);
      if (own) own.push(item);
      else back.set(to, [item]);
      left.add(from);
    }
  }
  if (back.size === 0) return {};
  const backIds = new Set([...back.values()].flat().map((item) => item.id));
  const lists: Record<string, IScopeItemKinds[K][]> = {};
  for (const from of left) lists[from] = sortItems(kind, stored[from]).filter((i) => !backIds.has(i.id));
  // A list both left and got back (page ↔ site at once): from what's left of it.
  for (const [to, items] of back) lists[to] = sortItems(kind, [...(lists[to] ?? sortItems(kind, stored[to]).filter((i) => !backIds.has(i.id))), ...items]);
  return lists;
}
