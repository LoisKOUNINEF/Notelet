// Searching every note and to-do of the storage area, in memory (see components/search-panel).
// Pure: the panel loads the items (ScopeStoreService.listEverything) and renders the results.
import type { IStoredItem } from '../services/scope-store/scope-store.service.js';
import { stripMarkdown } from './markdown.js';
import { uiLocale } from './pipes.js';
import { hostOf } from './scope-keys.js';
import { dueState } from './due-dates.js';

// How far a search reaches, each one holding the one before: the active tab's page and site, the
// whole site (its pages too), or every site.
export type SearchReach = 'here' | 'site' | 'all';

// Open to-dos by their due date: any (no filter), overdue, due today or tomorrow, or with a date.
export type SearchDue = 'any' | 'overdue' | 'soon' | 'dated';

export interface ISearchFilters {
  notes: boolean;
  todos: boolean;
  reach: SearchReach;
  // The active tab's; null on a page that can't have notes, where only 'all' applies.
  keys: IScopeKeys | null;
  // How many results to give at most (the total is counted all the same).
  limit: number;
  // Only open to-dos by their due date (notes left out); 'any' when absent.
  due?: SearchDue;
  // Only the open to-dos due on that day (the calendar), as a due filter.
  dueOn?: string;
  // When "overdue" and "soon" are measured from.
  now?: Timestamp;
}

// A text folded for matching, with where each of its characters comes from in the original.
export interface IFolded {
  text: string;
  folded: string;
  // map[i]: the original index of folded character i; map[folded.length]: the original's length.
  map: number[];
}

// A part of a text to show, a match or not (see highlight).
export interface ITextPart {
  text: string;
  match: boolean;
}

export interface ISearchEntry {
  kind: ScopeContentKind;
  item: IScopeItem;
  checklist: boolean;
  done: boolean;
  // A to-do's due date.
  due?: string;
  // The site of the item's page or site key; null for a malformed key.
  site: string | null;
  // What the result is called: a note's name, else its first line; a to-do's or checklist's first line.
  title: IFolded;
  // The rest, searched too: a note's text (after its first line when that's the title), a to-do's
  // other lines, a checklist's items.
  body: IFolded[];
}

export interface ISearchResult {
  entry: ISearchEntry;
  // All the query's words are in the title.
  inTitle: boolean;
}

// Results of one place: the active tab's page or site, another page or another site.
export interface ISearchGroup {
  scope: NoteScope;
  key: string;
  // 0: this page, 1: this site, 2: another page of this site, 3: anywhere else.
  rank: number;
  results: ISearchResult[];
}

export interface ISearchOutcome {
  total: number;
  groups: ISearchGroup[];
}

const MARKS = /\p{M}/gu;

/**
 * Lowercase (the page's language), accents removed: "Été" → "ete". Character by character, so a
 * match in the folded text can be found again in the original (map). Letters that are more than
 * an accent apart ("ß", "œ") are left as they are.
 */
export function fold(text: string, locale: string = uiLocale()): IFolded {
  let folded = '';
  const map: number[] = [];
  let index = 0;
  for (const char of text) {
    const plain = char.normalize('NFD').replace(MARKS, '').toLocaleLowerCase(locale);
    for (let i = 0; i < plain.length; i++) map.push(index);
    folded += plain;
    index += char.length;
  }
  map.push(text.length);
  return { text, folded, map };
}

// The query's words, folded; none for a blank query.
export function queryWords(query: string, locale: string = uiLocale()): string[] {
  return [...new Set(fold(query, locale).folded.split(/\s+/).filter(Boolean))];
}

// A text split into the parts that match one of the words and those that don't.
export function highlight(field: IFolded, words: string[]): ITextPart[] {
  const ranges: [number, number][] = [];
  for (const word of words) {
    for (let at = field.folded.indexOf(word); at !== -1; at = field.folded.indexOf(word, at + 1)) {
      ranges.push([field.map[at] as number, field.map[at + word.length] as number]);
    }
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const parts: ITextPart[] = [];
  let from = 0;
  for (const [start, end] of ranges) {
    if (end <= from) continue;
    const last = parts.at(-1);
    // Overlapping or touching the previous match: one match.
    if (start <= from && last?.match) last.text += field.text.slice(from, end);
    else {
      if (start > from) parts.push({ text: field.text.slice(from, start), match: false });
      parts.push({ text: field.text.slice(Math.max(start, from), end), match: true });
    }
    from = end;
  }
  if (from < field.text.length) parts.push({ text: field.text.slice(from), match: false });
  return parts;
}

// Each stored item's text, folded once when the search opens.
export function prepareEntries(stored: IStoredItem[], locale: string = uiLocale()): ISearchEntry[] {
  return stored.map(({ kind, item }) => {
    const todo = kind === 'todos' ? (item as ITodo) : null;
    const items = todo?.items ?? [];
    const site = item.scope === 'site' ? item.key : hostOf(item.key);
    let title: string;
    let body: string[];
    if (todo) {
      const [first = '', ...rest] = lines(todo.text);
      title = first;
      body = [...(rest.length ? [rest.join(' ')] : []), ...items.map((entry) => entry.text.replace(/\s+/g, ' ').trim())];
    } else {
      // Its Markdown removed: "**bold**" is found by "bold", and shown without its stars.
      const note = item as INote;
      const [first = '', ...rest] = lines(stripMarkdown(note.text));
      const name = note.name?.trim();
      title = name || first;
      const text = name ? [first, ...rest] : rest;
      body = text.length ? [text.join(' ')] : [];
    }
    return {
      kind,
      item,
      checklist: items.length > 0,
      done: todo?.done ?? false,
      ...(todo?.due ? { due: todo.due } : {}),
      site,
      title: fold(title, locale),
      body: body.filter(Boolean).map((text) => fold(text, locale)),
    };
  });
}

// A text's lines that hold something, their spaces tidied.
function lines(text: string): string[] {
  return text.split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

function rankOf(entry: ISearchEntry, keys: IScopeKeys | null): number {
  if (!keys) return 3;
  if (entry.item.scope === 'page' && entry.item.key === keys.page) return 0;
  if (entry.item.scope === 'site' && entry.item.key === keys.site) return 1;
  return entry.site === keys.site ? 2 : 3;
}

const REACH_RANK: Record<SearchReach, number> = { here: 1, site: 2, all: 3 };

// Sorts after every date: entries without one come last.
const NO_DATE = '\uffff';

// Whether an entry passes the date filters: with none, any entry; with `due` (a kind of date) or
// `dueOn` (a day), only the open to-dos they pick.
function matchesDue(entry: ISearchEntry, { due, dueOn }: { due: SearchDue; dueOn: string | undefined }, now: Timestamp): boolean {
  if (due === 'any' && dueOn === undefined) return true;
  if (entry.kind !== 'todos') return false;
  if (dueOn !== undefined && (entry.done || entry.due !== dueOn)) return false;
  if (due === 'any') return true;
  const state = dueState({ due: entry.due, done: entry.done }, now);
  if (due === 'dated') return state !== 'none';
  return state === due;
}

// Earliest due first; entries without one last.
function byDue(a: ISearchEntry, b: ISearchEntry): number {
  return (a.due ?? NO_DATE).localeCompare(b.due ?? NO_DATE);
}

/**
 * The entries holding every word of the query (anywhere in their title and body, in any order),
 * grouped by place: this page, this site, the site's other pages, then elsewhere; places of the
 * same rank by their latest edit. In a group: matches in the title first, then the latest edited.
 * A blank query, or no kind picked, finds nothing.
 *
 * With a due filter (or a day, `dueOn`), only the open to-dos it picks, a blank query finding all
 * of them; earliest due first, in their place and between places.
 */
export function search(entries: ISearchEntry[], query: string, { notes, todos, reach, keys, limit, due = 'any', dueOn, now = Date.now() }: ISearchFilters): ISearchOutcome {
  const words = queryWords(query);
  const byDate = due !== 'any' || dueOn !== undefined;
  if ((!words.length && !byDate) || (!notes && !todos) || (byDate && !todos)) return { total: 0, groups: [] };
  const widest = keys ? REACH_RANK[reach] : 3;
  const matched: (ISearchResult & { rank: number })[] = [];
  for (const entry of entries) {
    if (entry.kind === 'notes' ? !notes : !todos) continue;
    if (!matchesDue(entry, { due, dueOn }, now)) continue;
    const rank = rankOf(entry, keys);
    if (rank > widest) continue;
    const fields = [entry.title, ...entry.body];
    if (!words.every((word) => fields.some((field) => field.folded.includes(word)))) continue;
    matched.push({ entry, rank, inTitle: words.every((word) => entry.title.folded.includes(word)) });
  }
  const groups = new Map<string, ISearchGroup & { latest: number; earliest: string }>();
  for (const { entry, rank, inTitle } of matched) {
    const id = `${entry.item.scope}:${entry.item.key}`;
    const group = groups.get(id) ?? { scope: entry.item.scope, key: entry.item.key, rank, results: [], latest: 0, earliest: NO_DATE };
    group.results.push({ entry, inTitle });
    group.latest = Math.max(group.latest, entry.item.updatedAt);
    if (entry.due && entry.due < group.earliest) group.earliest = entry.due;
    groups.set(id, group);
  }
  const ordered = [...groups.values()].sort(byDate
    ? (a, b) => a.earliest.localeCompare(b.earliest) || a.rank - b.rank
    : (a, b) => a.rank - b.rank || b.latest - a.latest);
  let left = limit;
  const shown: ISearchGroup[] = [];
  for (const { scope, key, rank, results } of ordered) {
    if (left <= 0) break;
    results.sort(byDate
      ? (a, b) => byDue(a.entry, b.entry) || b.entry.item.updatedAt - a.entry.item.updatedAt
      : (a, b) => Number(b.inTitle) - Number(a.inTitle) || b.entry.item.updatedAt - a.entry.item.updatedAt);
    shown.push({ scope, key, rank, results: results.slice(0, left) });
    left -= results.length;
  }
  return { total: matched.length, groups: shown };
}

const EXCERPT_BEFORE = 30;
const EXCERPT_LENGTH = 100;

/**
 * One line of an entry's body to show under its title: around the first match of the words, cut
 * at spaces with "…", else the body's start. Null when there's no body.
 */
export function excerpt(entry: ISearchEntry, words: string[], locale: string = uiLocale()): IFolded | null {
  let field = entry.body.find((candidate) => words.some((word) => candidate.folded.includes(word)));
  let start = 0;
  if (field) {
    const at = Math.min(...words.map((word) => field!.folded.indexOf(word)).filter((index) => index !== -1));
    start = Math.max(0, (field.map[at] as number) - EXCERPT_BEFORE);
  } else {
    field = entry.body[0];
    if (!field) return null;
  }
  const { text } = field;
  // At a space, so no word is cut at the start.
  if (start > 0) {
    const space = text.indexOf(' ', start);
    start = space === -1 || space - start > EXCERPT_BEFORE ? start : space + 1;
  }
  let end = Math.min(text.length, start + EXCERPT_LENGTH);
  if (end < text.length) {
    const space = text.lastIndexOf(' ', end);
    if (space > start + EXCERPT_LENGTH / 2) end = space;
  }
  const cut = `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`;
  return fold(cut, locale);
}
