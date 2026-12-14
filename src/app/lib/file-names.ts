import { translate } from '../../core/index.js';
import { isChecklist } from '../services/scope-store/scope-items.js';
import type { ISiteList } from '../services/scope-store/scope-store.service.js';
import { firstLine, noteLine } from './labels.js';
import { notesFileText, placesFileText, todosFileText, type IKindLabels, type IPlace, type TextFormat } from './plain-text.js';
import { pageLabelOf } from './scope-keys.js';
import { zip } from './zip.js';

// A file to download: its name, its content (text, or a ZIP's bytes) and its MIME type (see lib/download.ts).
export interface ITextFile {
  name: string;
  data: string | Uint8Array;
  type: string;
}

// How long a name taken from an item gets: enough to recognize it in a downloads folder.
const NAME_LENGTH = 50;

const TYPES: Record<TextFormat, string> = {
  txt: 'text/plain;charset=utf-8',
  md: 'text/markdown;charset=utf-8',
};

// Characters no system accepts in a file name (Windows' list is the longest), control ones included.
const FORBIDDEN = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;

// Names Windows keeps for devices, whatever follows them after a dot ("con.txt", "nul.backup.md").
const RESERVED = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])$/i;

/**
 * A file name made from `base` (an item's name or text): characters no system accepts left out,
 * spaces made single, no dot or space at either end (Windows drops them), cut to 50 characters at
 * a word, and a name Windows keeps for itself ("CON") given a "_". `fallback` when nothing is left.
 * Neither is translated: file names are identifiers, as the backup's `notelet-` prefix.
 */
export function fileName(base: string, extension: TextFormat | 'json', fallback: string): string {
  return `${cleanName(base) || fallback}.${extension}`;
}

// `base` as a file or folder name, without its extension (see fileName): '' when nothing is left.
function cleanName(base: string): string {
  const name = cut(base.replace(FORBIDDEN, ' ').replace(/\s+/g, ' ').trim(), NAME_LENGTH).replace(/^[\s.]+|[\s.]+$/g, '');
  return name && RESERVED.test(name.split('.')[0] ?? '') ? `${name}_` : name;
}

// A day as YYYY-MM-DD, in the user's time zone.
export function localDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Notes as one file (see notesFileText). A single one is named after its name, else its first line;
 * several after the date (`notelet-notes-2026-12-07.md`).
 */
export function notesFile(notes: INote[], format: TextFormat, now: Date = new Date()): ITextFile {
  const only = notes.length === 1 ? notes[0] : undefined;
  const base = only ? only.name?.trim() || noteLine(only.text) : '';
  return {
    name: fileName(base, format, `notelet-${only ? 'note' : 'notes'}-${localDate(now)}`),
    data: notesFileText(notes, format),
    type: TYPES[format],
  };
}

// To-dos as one file (see todosFileText): a single one named after its first line, several after the date.
export function todosFile(todos: ITodo[], format: TextFormat, now: Date = new Date()): ITextFile {
  const only = todos.length === 1 ? todos[0] : undefined;
  const kind = only ? (isChecklist(only) ? 'checklist' : 'todo') : 'todos';
  return {
    name: fileName(only ? firstLine(only.text) : '', format, `notelet-${kind}-${localDate(now)}`),
    data: todosFileText(todos, format),
    type: TYPES[format],
  };
}

/**
 * Notes as a ZIP of one file each, in the order given: each the file its own download gives (see
 * notesFile), dated by its last edit, names made unique (uniqueNames). `notelet-notes-YYYY-MM-DD.zip`.
 */
export function notesZip(notes: INote[], format: TextFormat, now: Date = new Date()): ITextFile {
  return archive(`notelet-notes-${localDate(now)}.zip`, notes.map((note) => ({ folder: '', file: notesFile([note], format, now), modified: note.updatedAt })));
}

// To-dos as a ZIP of one file each (a checklist with its items), as notesZip.
export function todosZip(todos: ITodo[], format: TextFormat, now: Date = new Date()): ITextFile {
  return archive(`notelet-todos-${localDate(now)}.zip`, todos.map((todo) => ({ folder: '', file: todosFile([todo], format, now), modified: todo.updatedAt })));
}

/**
 * Everything a site holds, its pages' included ("Download all as .zip" in Manage by site), as a
 * ZIP of one file each: `notes/` then `todos/`, the site's own at the top of each, then a folder
 * per page, named after its path (`docs-install`, `home` for the home page), the same in both.
 * `lists` as listSiteLists() gives them. `notelet-<site>-YYYY-MM-DD.zip`.
 */
export function siteZip(site: string, lists: ISiteList[], format: TextFormat, now: Date = new Date()): ITextFile {
  return archive(`notelet-${cleanName(site) || 'site'}-${localDate(now)}.zip`, siteEntries(lists, format, now, ''));
}

/**
 * Every site's ("Download everything (.zip)" in Settings → Backup): a folder per site, A to Z,
 * named after it, holding what its own ZIP holds (siteZip). `notelet-everything-YYYY-MM-DD.zip`.
 */
export function everythingZip(sites: Map<string, ISiteList[]>, format: TextFormat, now: Date = new Date()): ITextFile {
  const names = sortedSites(sites);
  const folders = uniqueNames(names.map((site) => cleanName(site) || 'site'), false);
  const entries = names.flatMap((site, index) => siteEntries(sites.get(site) ?? [], format, now, `${folders[index]}/`));
  return archive(`notelet-everything-${localDate(now)}.zip`, entries);
}

/**
 * Everything a site holds as one readable file ("Download as one file" in Manage by site): its own
 * items, then each page's, under their labels ("example.com", "example.com/docs"), notes then
 * to-dos (see placesFileText). `notelet-<site>-YYYY-MM-DD.md` (or `.txt`).
 */
export function siteFile(site: string, lists: ISiteList[], format: TextFormat, now: Date = new Date()): ITextFile {
  return {
    name: `notelet-${cleanName(site) || 'site'}-${localDate(now)}.${format}`,
    data: placesFileText([{ title: null, places: placesOf(site, lists) }], format, kindLabels()),
    type: TYPES[format],
  };
}

// Every site's, in one file ("Download as one file" in Settings → Backup): a title per site, A to
// Z, then what its own file holds. `notelet-everything-YYYY-MM-DD.md` (or `.txt`).
export function everythingFile(sites: Map<string, ISiteList[]>, format: TextFormat, now: Date = new Date()): ITextFile {
  const groups = sortedSites(sites).map((site) => ({ title: site, places: placesOf(site, sites.get(site) ?? []) }));
  return {
    name: `notelet-everything-${localDate(now)}.${format}`,
    data: placesFileText(groups, format, kindLabels()),
    type: TYPES[format],
  };
}

function sortedSites(sites: Map<string, ISiteList[]>): string[] {
  return [...sites.keys()].sort((a, b) => a.localeCompare(b));
}

// A site's lists as places, in their order (its own first, then its pages'), a page's notes and to-dos together.
function placesOf(site: string, lists: ISiteList[]): IPlace[] {
  const places = new Map<string, IPlace>();
  for (const list of lists) {
    const label = list.scope === 'site' ? site : `${site}${pageLabelOf(list.key)}`;
    const place = places.get(`${list.scope}:${list.key}`) ?? { label, notes: [], todos: [] };
    if (list.kind === 'notes') place.notes.push(...list.items);
    else place.todos.push(...list.items);
    places.set(`${list.scope}:${list.key}`, place);
  }
  return [...places.values()];
}

function kindLabels(): IKindLabels {
  return { notes: translate('file_label_notes'), todos: translate('file_label_todos') };
}

// A site's files, under `prefix`: `notes/` then `todos/`, its own at their top, then a folder per page.
function siteEntries(lists: ISiteList[], format: TextFormat, now: Date, prefix: string): IArchiveItem[] {
  const pageKeys = [...new Set(lists.filter((list) => list.scope === 'page').map((list) => list.key))];
  const folderNames = uniqueNames(pageKeys.map(pageFolder), false);
  const folders = new Map(pageKeys.map((key, index) => [key, folderNames[index] as string]));
  return (['notes', 'todos'] as const).flatMap((kind) => lists.filter((list) => list.kind === kind).flatMap((list) => {
    const folder = `${prefix}${kind}/${list.scope === 'page' ? `${folders.get(list.key)}/` : ''}`;
    return list.kind === 'notes'
      ? list.items.map((note) => ({ folder, file: notesFile([note], format, now), modified: note.updatedAt }))
      : list.items.map((todo) => ({ folder, file: todosFile([todo], format, now), modified: todo.updatedAt }));
  }));
}

// A page's folder in a site's ZIP: its path, "/" made "-" ("/docs/install" → "docs-install").
function pageFolder(key: string): string {
  return cleanName(pageLabelOf(key).replace(/^\//, '').replace(/\//g, '-')) || 'home';
}

// Paths made unique (uniqueNames), each entry in its folder ('' or "notes/docs/").
interface IArchiveItem {
  folder: string;
  file: ITextFile;
  modified: number;
}

function archive(name: string, items: IArchiveItem[]): ITextFile {
  const paths = uniqueNames(items.map(({ folder, file }) => `${folder}${file.name}`));
  const encoder = new TextEncoder();
  return {
    name,
    data: zip(items.map(({ file, modified }, index) => ({
      name: paths[index] as string,
      data: typeof file.data === 'string' ? encoder.encode(file.data) : file.data,
      modified: new Date(modified),
    }))),
    type: 'application/zip',
  };
}

/**
 * The same names, a repeated one numbered as browsers do ("Groceries.md", "Groceries (2).md"),
 * compared as Windows and macOS do: case and Unicode normalization ignored.
 */
export function uniqueNames(names: string[], extensions = true): string[] {
  const taken = new Set<string>();
  const key = (name: string) => name.normalize('NFC').toLowerCase();
  return names.map((name) => {
    // The number goes before the extension, never into a folder ("notes/v1.2/Plan.md").
    const dot = extensions ? name.lastIndexOf('.') : -1;
    const [stem, extension] = dot > name.lastIndexOf('/') + 1 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    let unique = name;
    for (let n = 2; taken.has(key(unique)); n++) unique = `${stem} (${n})${extension}`;
    taken.add(key(unique));
    return unique;
  });
}

// The text's first `max` characters (not UTF-16 units: an emoji stays whole), at the last word
// that fits, unless that keeps less than half of it.
function cut(text: string, max: number): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  const room = chars.slice(0, max + 1).join('');
  const space = room.lastIndexOf(' ');
  return space >= room.length / 2 ? room.slice(0, space) : chars.slice(0, max).join('');
}
