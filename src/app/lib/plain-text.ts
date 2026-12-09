import { isChecklist } from '../services/scope-store/scope-items.js';
import { escapeMarkdown, portableMarkdown, stripMarkdown } from './markdown.js';

// Notes and to-dos as text, for the clipboard and for .txt and .md files. To-dos are written as
// Markdown bullets ("- "), so they paste as real lists into Docs, Notion, Obsidian, GitHub, Slack,
// and a Notelet note. A line of an item that holds several is indented under its bullet. Nothing
// here is translated: it's the user's text.

// A downloaded file's format: plain text, or Markdown.
export type TextFormat = 'txt' | 'md';

export interface INoteTextOptions {
  // Notes without their Markdown marks (the "Copy notes as plain text" setting), else as typed.
  plainText?: boolean;
}

/**
 * A note: its name, a blank line, then its text; its text alone when it has no name. Its text is
 * the Markdown it was typed in, or stripped of it (`plainText`).
 */
export function noteText(note: Pick<INote, 'name' | 'text'>, { plainText = false }: INoteTextOptions = {}): string {
  const text = trimmed(plainText ? stripMarkdown(note.text) : note.text);
  const name = note.name?.trim();
  return name ? (text ? `${name}\n\n${text}` : name) : text;
}

// Several notes, in the order given, a blank line between them.
export function notesText(notes: Pick<INote, 'name' | 'text'>[], options: INoteTextOptions = {}): string {
  return notes.map((note) => noteText(note, options)).filter(Boolean).join('\n\n');
}

/**
 * One to-do on its own: "- Buy milk". A checklist: its name, then one bullet per item, in their
 * order, done ones included (plain bullets don't show it).
 */
export function todoText(todo: ITodo): string {
  if (!isChecklist(todo)) return bullet(todo.text, '').join('\n');
  return [trimmed(todo.text), ...todo.items.flatMap((item) => bullet(item.text, ''))].join('\n');
}

// Several to-dos, one bullet each, in the order given: a checklist's items indented under its name,
// so the whole paste stays one nested list.
export function todosText(todos: ITodo[]): string {
  return todos.flatMap((todo) => [
    ...bullet(todo.text, ''),
    ...(isChecklist(todo) ? todo.items.flatMap((item) => bullet(item.text, '  ')) : []),
  ]).join('\n');
}

/**
 * Notes as a file's text, in the order given, ending with a newline. `.txt`: each without its
 * Markdown marks (whatever "Copy notes as plain text" says), a blank line between them. `.md`: a
 * named one's name as a "# " heading, its text as standard Markdown (see portableMarkdown), and a
 * "---" separator between them, so unnamed ones don't run together.
 */
export function notesFileText(notes: Pick<INote, 'name' | 'text'>[], format: TextFormat): string {
  if (format === 'txt') return fileEnd(notesText(notes, { plainText: true }));
  const parts = notes.map((note) => {
    const name = note.name?.trim();
    const text = portableMarkdown(note.text, { shiftHeadings: !!name });
    return name ? (text ? `${heading(name)}\n\n${text}` : heading(name)) : text;
  }).filter(Boolean);
  return fileEnd(parts.join('\n\n---\n\n'));
}

/**
 * To-dos as a file's text, ending with a newline. `.txt`: as copied. `.md`: GitHub's task lists
 * ("- [ ] ", "- [x] "), their text escaped (to-dos aren't Markdown); a single checklist's name as
 * a "# " heading above its items, several to-dos as one nested list.
 */
export function todosFileText(todos: ITodo[], format: TextFormat): string {
  if (format === 'txt') return fileEnd(todos.length === 1 ? todoText(todos[0] as ITodo) : todosText(todos));
  const only = todos.length === 1 ? todos[0] as ITodo : null;
  if (only && isChecklist(only)) {
    return fileEnd([heading(only.text), '', ...only.items.flatMap((item) => task(item.text, item.done, ''))].join('\n'));
  }
  return fileEnd(todos.flatMap((todo) => [
    ...task(todo.text, todo.done, ''),
    ...(isChecklist(todo) ? todo.items.flatMap((item) => task(item.text, item.done, '  ')) : []),
  ]).join('\n'));
}

// A bullet's lines: "- " before the first, the next ones indented to sit under it (blank ones kept empty).
function bullet(text: string, indent: string): string[] {
  const [first = '', ...rest] = trimmed(text).split('\n');
  return [`${indent}- ${first.trimStart()}`, ...rest.map((line) => (line.trim() ? `${indent}  ${line.trimEnd()}` : ''))];
}

// A task-list item for .md: its box, then its text escaped, each line but the last ending in a
// hard break ("\"), as CommonMark would join them.
function task(text: string, done: boolean, indent: string): string[] {
  const lines = bullet(escapeMarkdown(trimmed(text)), indent);
  lines[0] = lines[0]?.replace(/^(\s*)- /, `$1- [${done ? 'x' : ' '}] `) ?? '';
  return lines.map((line, index) => (line && lines[index + 1] ? `${line}\\` : line));
}

// A "# " heading: one line (a name's lines joined), its Markdown marks escaped.
function heading(text: string): string {
  return `# ${escapeMarkdown(trimmed(text).split('\n').map((line) => line.trim()).filter(Boolean).join(' '))}`;
}

// A file's text ends with a newline, unless it's empty.
function fileEnd(text: string): string {
  return text ? `${text}\n` : '';
}

// Without the blank lines and spaces around it (a line's own indent, as in code, is kept).
function trimmed(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+/, '').trimEnd();
}
