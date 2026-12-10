import { isChecklist } from '../services/scope-store/scope-items.js';
import { translate } from '../../core/index.js';
import { summaryText } from './markdown.js';

// How long an item's label gets in a message: enough to recognize it, short enough to scan.
const SHORT_LENGTH = 20;

// A text's first non-empty line, trimmed, its runs of spaces and tabs made single.
export function firstLine(text: string): string {
  return (text.split('\n').find((line) => line.trim()) ?? '').trim().replace(/[ \t]+/g, ' ');
}

/**
 * A text's first line, cut to `max` characters (the "…" included): at the last word that fits,
 * unless that keeps less than half of it (one long word), then right at the limit.
 */
export function shortLabel(text: string, max: number = SHORT_LENGTH): string {
  const line = firstLine(text);
  if (line.length <= max) return line;
  const room = line.slice(0, max - 1);
  const space = room.lastIndexOf(' ');
  return `${(space >= max / 2 ? room.slice(0, space) : room).trimEnd()}…`;
}

/**
 * A page's path cut in the middle to `max` characters (the "…" included), so both ends stay
 * recognizable: its first segments, then its last one (query string included), as in
 * "/docs/guides/…/install". When that last segment alone is too long: the path's start, then
 * the end of it ("/docs/…started-with-everything").
 */
export function shortPath(path: string, max: number = 30): string {
  if (path.length <= max) return path;
  const query = path.indexOf('?');
  const cut = (query === -1 ? path : path.slice(0, query)).lastIndexOf('/');
  const tail = path.slice(cut + 1);
  // As many leading segments as fit before "…/" and the last one, each ending on a "/".
  let head = '';
  for (let slash = path.indexOf('/'); slash !== -1 && slash < cut; slash = path.indexOf('/', slash + 1)) {
    const candidate = path.slice(0, slash + 1);
    if (candidate.length + 2 + tail.length > max) break;
    head = candidate;
  }
  if (head) return `${head}…/${tail}`;
  const second = path.indexOf('/', 1);
  const start = second !== -1 && second < max / 2 ? path.slice(0, second + 1) : path.slice(0, Math.floor(max / 2));
  return `${start}…${path.slice(path.length - (max - start.length - 1))}`;
}

/**
 * A note's text's first line as it reads rendered, for its labels: Markdown removed, its block
 * marker too ("- **Milk**" → "Milk", see summaryText). To-dos aren't Markdown: never theirs.
 */
export function noteLine(text: string): string {
  return firstLine(summaryText(text));
}

// An item's short label for a message (which holds the quotes), “untitled” when it has no text.
export function itemLabel(text: string): string {
  return shortLabel(text) || translate('label_untitled');
}

// What a message does to a note, with `_note` at the end of its key: `toast_deleted` → `toast_deleted_note`.
type NoteAction = 'error_add' | 'error_update' | 'error_save' | 'error_delete' | 'error_restore' | 'error_move'
  | 'error_move_back' | 'toast_deleted' | 'toast_moved_to_site' | 'toast_moved_to_page' | 'toast_copied';

// The same for a to-do, with `_todo` or `_checklist` at the end of its key.
type TodoAction = NoteAction | 'toast_marked_done' | 'toast_marked_undone';

/**
 * A message naming a note by its name or first line (see noteLine): `Note “Ideas” deleted.` Each
 * action is one message per kind, so the words around the label can agree with it in every language.
 */
export function noteMessage(action: NoteAction, note: Pick<INote, 'name' | 'text'>): string {
  return translate(`${action}_note`, itemLabel(note.name || noteLine(note.text || '')));
}

// A message naming a to-do by its text: `To-do “Call back” deleted.`, or `Checklist “Groceries” deleted.`
export function todoMessage(action: TodoAction, todo: Pick<ITodo, 'text' | 'items'>): string {
  const label = itemLabel(todo.text || '');
  return isChecklist(todo as ITodo) ? translate(`${action}_checklist`, label) : translate(`${action}_todo`, label);
}

