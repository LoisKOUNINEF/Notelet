import { translate } from '../../core/index.js';
import { isChecklist } from '../services/scope-store/scope-items.js';
import type { ISiteList } from '../services/scope-store/scope-store.service.js';
import { dateString } from './due-dates.js';
import { fileName, pageFolder, siteName, uniqueNames } from './file-names.js';
import { firstLine, noteLine } from './labels.js';
import { notesFileText, placesFileText, todosFileText, type IKindLabels, type IPlace, type TextFormat } from './plain-text.js';
import { pageLabelOf } from './scope-keys.js';
import { zip } from './zip.js';

// The files Copy and download builds: notes and to-dos as one readable file, or as a ZIP of one
// file each, for a list, a site or every site. Named by file-names.ts.

// A file to download: its name, its content (text, or a ZIP's bytes) and its MIME type (see lib/ui/download.ts).
export interface ITextFile {
  name: string;
  data: string | Uint8Array;
  type: string;
}

const TYPES: Record<TextFormat, string> = {
  txt: 'text/plain;charset=utf-8',
  md: 'text/markdown;charset=utf-8',
};

// A readable file in that format.
function textFile(name: string, data: string, format: TextFormat): ITextFile {
  return { name, data, type: TYPES[format] };
}

// A backup (see BackupDataComponent) as the file Import reads back: `notelet-YYYY-MM-DD.json`.
export function backupFile(backup: unknown, now: Date = new Date()): ITextFile {
  return { name: `notelet-${dateString(now)}.json`, data: JSON.stringify(backup, null, 2), type: 'application/json' };
}

/**
 * Notes as one file (see notesFileText). A single one is named after its name, else its first line;
 * several after the date (`notelet-notes-2026-12-07.md`).
 */
export function notesFile(notes: INote[], format: TextFormat, now: Date = new Date()): ITextFile {
  const only = notes.length === 1 ? notes[0] : undefined;
  const base = only ? only.name?.trim() || noteLine(only.text) : '';
  return textFile(fileName(base, format, `notelet-${only ? 'note' : 'notes'}-${dateString(now)}`), notesFileText(notes, format), format);
}

// To-dos as one file (see todosFileText): a single one named after its first line, several after the date.
export function todosFile(todos: ITodo[], format: TextFormat, now: Date = new Date()): ITextFile {
  const only = todos.length === 1 ? todos[0] : undefined;
  const kind = only ? (isChecklist(only) ? 'checklist' : 'todo') : 'todos';
  return textFile(fileName(only ? firstLine(only.text) : '', format, `notelet-${kind}-${dateString(now)}`), todosFileText(todos, format), format);
}

/**
 * Notes as a ZIP of one file each, in the order given: each the file its own download gives (see
 * notesFile), dated by its last edit, names made unique (uniqueNames). `notelet-notes-YYYY-MM-DD.zip`.
 */
export function notesZip(notes: INote[], format: TextFormat, now: Date = new Date()): ITextFile {
  return archive(`notelet-notes-${dateString(now)}.zip`, notes.map((note) => ({ folder: '', file: notesFile([note], format, now), modified: note.updatedAt })));
}

// To-dos as a ZIP of one file each (a checklist with its items), as notesZip.
export function todosZip(todos: ITodo[], format: TextFormat, now: Date = new Date()): ITextFile {
  return archive(`notelet-todos-${dateString(now)}.zip`, todos.map((todo) => ({ folder: '', file: todosFile([todo], format, now), modified: todo.updatedAt })));
}

/**
 * Everything a site holds, its pages' included ("Download all as .zip" in Manage by site), as a
 * ZIP of one file each: `notes/` then `todos/`, the site's own at the top of each, then a folder
 * per page, named after its path (`docs-install`, `home` for the home page), the same in both.
 * `lists` as listSiteLists() gives them. `notelet-<site>-YYYY-MM-DD.zip`.
 */
export function siteZip(site: string, lists: ISiteList[], format: TextFormat, now: Date = new Date()): ITextFile {
  return archive(`notelet-${siteName(site)}-${dateString(now)}.zip`, siteEntries(lists, format, now, ''));
}

/**
 * Every site's ("Download everything (.zip)" in Settings → Backup): a folder per site, A to Z,
 * named after it, holding what its own ZIP holds (siteZip). `notelet-everything-YYYY-MM-DD.zip`.
 */
export function everythingZip(sites: Map<string, ISiteList[]>, format: TextFormat, now: Date = new Date()): ITextFile {
  const names = sortedSites(sites);
  const folders = uniqueNames(names.map(siteName), false);
  const entries = names.flatMap((site, index) => siteEntries(sites.get(site) ?? [], format, now, `${folders[index]}/`));
  return archive(`notelet-everything-${dateString(now)}.zip`, entries);
}

/**
 * Everything a site holds as one readable file ("Download as one file" in Manage by site): its own
 * items, then each page's, under their labels ("example.com", "example.com/docs"), notes then
 * to-dos (see placesFileText). `notelet-<site>-YYYY-MM-DD.md` (or `.txt`).
 */
export function siteFile(site: string, lists: ISiteList[], format: TextFormat, now: Date = new Date()): ITextFile {
  return textFile(`notelet-${siteName(site)}-${dateString(now)}.${format}`, placesFileText([{ title: null, places: placesOf(site, lists) }], format, kindLabels()), format);
}

// Every site's, in one file ("Download as one file" in Settings → Backup): a title per site, A to
// Z, then what its own file holds. `notelet-everything-YYYY-MM-DD.md` (or `.txt`).
export function everythingFile(sites: Map<string, ISiteList[]>, format: TextFormat, now: Date = new Date()): ITextFile {
  const groups = sortedSites(sites).map((site) => ({ title: site, places: placesOf(site, sites.get(site) ?? []) }));
  return textFile(`notelet-everything-${dateString(now)}.${format}`, placesFileText(groups, format, kindLabels()), format);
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
