import { isChecklist } from '../services/scope-store/scope-items.js';
import { firstLine, noteLine } from './labels.js';
import { notesFileText, todosFileText, type TextFormat } from './plain-text.js';

// A file to download: its name, its text and its MIME type (see lib/download.ts).
export interface ITextFile {
  name: string;
  text: string;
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
  let name = cut(base.replace(FORBIDDEN, ' ').replace(/\s+/g, ' ').trim(), NAME_LENGTH).replace(/^[\s.]+|[\s.]+$/g, '');
  if (RESERVED.test(name.split('.')[0] ?? '')) name = `${name}_`;
  return `${name || fallback}.${extension}`;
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
    text: notesFileText(notes, format),
    type: TYPES[format],
  };
}

// To-dos as one file (see todosFileText): a single one named after its first line, several after the date.
export function todosFile(todos: ITodo[], format: TextFormat, now: Date = new Date()): ITextFile {
  const only = todos.length === 1 ? todos[0] : undefined;
  const kind = only ? (isChecklist(only) ? 'checklist' : 'todo') : 'todos';
  return {
    name: fileName(only ? firstLine(only.text) : '', format, `notelet-${kind}-${localDate(now)}`),
    text: todosFileText(todos, format),
    type: TYPES[format],
  };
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
