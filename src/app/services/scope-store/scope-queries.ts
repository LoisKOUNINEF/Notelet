import { countOverdue, reminderKind, todayString } from '../../lib/due-dates.js';
import { isSitePageKey, pageLabelOf, parseStorageKey, siteOf } from '../../lib/scope-keys.js';
import { sortItems, type IStoredList } from './scope-items.js';

/**
 * What ScopeStoreService's read-only queries list, worked out from a storage area's lists
 * (ScopeStoreService reads them). Pure: the time is given.
 */

// A page of the active tab's site that has notes or to-dos (see sitePages).
export interface ISitePage {
  // Its page key, which is also a URL to open it.
  key: string;
  label: string;
  notes: number;
  todos: number;
  openTodos: number;
  // Open to-dos past their due date.
  overdueTodos: number;
}

// A site with notes or to-dos, for "Manage by site" (see siteSummaries).
export interface ISiteSummary {
  site: string;
  // Its own and its pages' together; to-dos done or not.
  notes: number;
  todos: number;
  // Open to-dos past their due date.
  overdueTodos: number;
  // The latest edit of any of them.
  lastEdited: Timestamp;
}

export interface IStoredItem {
  kind: ScopeContentKind;
  item: IScopeItem;
}

// One list of a site (its own, or one of its pages'), for "Download all as .zip" (see siteLists).
export type ISiteList =
  | { kind: 'notes'; scope: NoteScope; key: string; items: INote[] }
  | { kind: 'todos'; scope: NoteScope; key: string; items: ITodo[] };

// The overdue to-dos of one list (a page's or a site's), or those due today, for the reminder
// shown when the panel opens (see reminderLists).
export interface IReminderList {
  when: 'overdue' | 'today';
  scope: NoteScope;
  key: string;
  todos: ITodo[];
  // The earliest due date among them.
  since: string;
}

// Every note and to-do, each with its kind.
export function storedItems(lists: IStoredList[]): IStoredItem[] {
  return lists.flatMap(({ kind, value }) => sortItems(kind, value).map((item) => ({ kind, item })));
}

// Every page of a site that has notes or to-dos (done ones included), by path.
export function sitePages(lists: IStoredList[], site: string, now: Timestamp): ISitePage[] {
  const pages = new Map<string, ISitePage>();
  for (const { key: item, kind, value } of lists) {
    if (!isSitePageKey(item, site)) continue;
    const items = sortItems(kind, value);
    if (items.length === 0) continue;
    const { key } = parseStorageKey(item)!;

    const page = pages.get(key) ?? { key, label: pageLabelOf(key), notes: 0, todos: 0, openTodos: 0, overdueTodos: 0 };
    if (kind === 'notes') page.notes = items.length;
    else {
      page.todos = items.length;
      page.openTodos = (items as ITodo[]).filter((todo) => !todo.done).length;
      page.overdueTodos = countOverdue(items as ITodo[], now);
    }
    pages.set(key, page);
  }
  return [...pages.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * Every list holding overdue to-dos (and, with `today`, open ones due today): each with them
 * (earliest due first) and its earliest date. Overdue lists come first, most overdue first, then
 * those due today.
 */
export function reminderLists(lists: IStoredList[], now: Timestamp, today: boolean): IReminderList[] {
  const day = todayString(now);
  const overdue: IReminderList[] = [];
  const dueToday: IReminderList[] = [];
  for (const { key: item, kind, value } of lists) {
    const parsed = parseStorageKey(item);
    if (kind !== 'todos' || !parsed) continue;
    const list = { scope: parsed.scope, key: parsed.key };
    const todos = sortItems('todos', value);
    const late = todos.filter((todo) => reminderKind(todo, now) === 'overdue').sort((a, b) => a.due!.localeCompare(b.due!));
    if (late[0]) overdue.push({ ...list, when: 'overdue', todos: late, since: late[0].due! });
    const due = todos.filter((todo) => reminderKind(todo, now, { today }) === 'today');
    if (due.length > 0) dueToday.push({ ...list, when: 'today', todos: due, since: day });
  }
  overdue.sort((a, b) => a.since.localeCompare(b.since) || a.key.localeCompare(b.key));
  dueToday.sort((a, b) => a.key.localeCompare(b.key));
  return [...overdue, ...dueToday];
}

// Every site with notes or to-dos (on the site itself or any of its pages). Unsorted.
export function siteSummaries(lists: IStoredList[], now: Timestamp): ISiteSummary[] {
  const sites = new Map<string, ISiteSummary>();
  for (const { key, kind, value } of lists) {
    const site = siteOf(key);
    if (!site) continue;
    const items: IScopeItem[] = sortItems(kind, value);
    if (items.length === 0) continue;
    const summary = sites.get(site) ?? { site, notes: 0, todos: 0, overdueTodos: 0, lastEdited: 0 };
    summary[kind] += items.length;
    if (kind === 'todos') summary.overdueTodos += countOverdue(items as ITodo[], now);
    summary.lastEdited = Math.max(summary.lastEdited, ...items.map((item) => item.updatedAt));
    sites.set(site, summary);
  }
  return [...sites.values()];
}

// A site's lists holding notes or to-dos, its pages' included: the site's first, then its pages'
// by key, each in the order shown.
export function siteLists(lists: IStoredList[], site: string): ISiteList[] {
  return orderedSiteLists(lists.filter((list) => siteOf(list.key) === site));
}

// Every site's lists, as siteLists() gives them. Sites with none left out.
export function allSiteLists(lists: IStoredList[]): Map<string, ISiteList[]> {
  const sites = new Map<string, IStoredList[]>();
  for (const list of lists) {
    const site = siteOf(list.key);
    if (!site) continue;
    const own = sites.get(site);
    if (own) own.push(list);
    else sites.set(site, [list]);
  }
  const result = new Map<string, ISiteList[]>();
  for (const [site, own] of sites) {
    const kept = orderedSiteLists(own);
    if (kept.length > 0) result.set(site, kept);
  }
  return result;
}

// A site's own list first, then its pages' by key.
export function bySiteThenPage(a: IStoredList, b: IStoredList): number {
  const rank = (list: IStoredList) => (parseStorageKey(list.key)?.scope === 'site' ? 0 : 1);
  return rank(a) - rank(b) || a.key.localeCompare(b.key);
}

// Lists of one site, ordered by bySiteThenPage, each in the order shown; empty ones left out.
function orderedSiteLists(lists: IStoredList[]): ISiteList[] {
  return [...lists]
    .sort(bySiteThenPage)
    .flatMap(({ key, kind, value }): ISiteList[] => {
      const parsed = parseStorageKey(key);
      if (!parsed) return [];
      const list = { scope: parsed.scope, key: parsed.key };
      return [kind === 'notes' ? { ...list, kind, items: sortItems('notes', value) } : { ...list, kind, items: sortItems('todos', value) }];
    })
    .filter((list) => list.items.length > 0);
}
