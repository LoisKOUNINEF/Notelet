import { joinList, plural } from '../../core/index.js';
import { kindOf } from './scope-keys.js';

// How many notes and to-dos something holds (a site, a backup, what a delete would remove).
export interface ICounts {
  notes: number;
  todos: number;
}

/**
 * "2 notes and 1 to-do", "3 to-dos": the kinds it holds any of, joined as the panel's language does;
 * '' when it holds none. `list` joins them for a count read after a label: "4 notes, 2 to-dos".
 * A sentence around it is a plural message counting their total (see countsTotal).
 */
export function countsText({ notes, todos }: ICounts, style: 'and' | 'list' = 'and'): string {
  const parts = [
    ...(notes > 0 ? [plural('count_notes', notes)] : []),
    ...(todos > 0 ? [plural('count_todos', todos)] : []),
  ];
  return joinList(parts, style);
}

export function countsTotal({ notes, todos }: ICounts): number {
  return notes + todos;
}

// Lists of one kind each, as a site's or every site's lists are read.
export function countsOfLists(lists: Iterable<{ kind: ScopeContentKind; items: readonly unknown[] }>): ICounts {
  const counts = { notes: 0, todos: 0 };
  for (const { kind, items } of lists) counts[kind] += items.length;
  return counts;
}

// Lists by storage key ("notes:…", "todos:…"), as the store exports or removes them.
export function countsOfKeyed(lists: Record<string, readonly unknown[]>): ICounts {
  return countsOfLists(Object.entries(lists).flatMap(([key, items]) => {
    const kind = kindOf(key);
    return kind ? [{ kind, items }] : [];
  }));
}

// Items that each say their kind.
export function countsOfItems(items: readonly { kind: ScopeContentKind }[]): ICounts {
  const todos = items.filter(({ kind }) => kind === 'todos').length;
  return { notes: items.length - todos, todos };
}
