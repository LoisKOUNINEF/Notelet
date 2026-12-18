import { isChecklist } from '../services/scope-store/scope-items.js';
import { escapeMarkdown, portableMarkdown, stripMarkdown } from './markdown-text.js';

// Notes and to-dos as text, for the clipboard and for .txt and .md files. To-dos are written as
// Markdown bullets ("- "), so they paste as real lists into Docs, Notion, Obsidian, GitHub, Slack,
// and a Notelet note. A line of an item that holds several is indented under its bullet. Nothing
// here is translated: it's the user's text.

// A downloaded file's format: plain text, or Markdown.
export type TextFormat = 'txt' | 'md';

export interface INoteTextOptions {
  // Notes without their Markdown marks (Format .txt, for Copy to clipboard), else as typed.
  plainText?: boolean;
}

/**
 * A note: its name, a blank line, then its text; its text alone when it has no name. Its text is
 * the Markdown it was typed in, or stripped of it (`plainText`).
 */
export function noteText(note: Pick<INote, 'name' | 'text'>, { plainText = false }: INoteTextOptions = {}): string {
  const text = trimmed(plainText ? stripMarkdown(note.text) : note.text);
  return nameAndText(note.name?.trim() ?? '', text);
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
 * Markdown marks, a blank line between them. `.md`: a
 * named one's name as a "# " heading, its text as standard Markdown (see portableMarkdown), and a
 * "---" separator between them, so unnamed ones don't run together.
 */
export function notesFileText(notes: Pick<INote, 'name' | 'text'>[], format: TextFormat): string {
  if (format === 'txt') return fileEnd(notesText(notes, { plainText: true }));
  return fileEnd(markdownNotes(notes, 0));
}

// Notes as Markdown, `depth` heading levels below the file's top: a named one's name a heading
// one level down, its own headings under it (see portableMarkdown); "---" between them.
function markdownNotes(notes: Pick<INote, 'name' | 'text'>[], depth: number): string {
  return notes.map((note) => {
    const name = note.name?.trim();
    const text = portableMarkdown(note.text, { headingDepth: name ? depth + 1 : depth });
    return nameAndText(name ? heading(name, depth + 1) : '', text);
  }).filter(Boolean).join('\n\n---\n\n');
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
  return fileEnd(taskList(todos));
}

// To-dos as one Markdown task list, a checklist's items nested under its name.
function taskList(todos: ITodo[]): string {
  return todos.flatMap((todo) => [
    ...task(todo.text, todo.done, ''),
    ...(isChecklist(todo) ? todo.items.flatMap((item) => task(item.text, item.done, '  ')) : []),
  ]).join('\n');
}

// A place in a file of several (see placesFileText): a site's own items, or a page's.
export interface IPlace {
  label: string;
  notes: INote[];
  todos: ITodo[];
}

// The labels above a place's notes and its to-dos (translated by the caller: the rest is the user's text).
export interface IKindLabels {
  notes: string;
  todos: string;
}

/**
 * Places as one readable file, ending with a newline: grouped under a title when `groups` have one
 * (every site in one file), else not (one site's file). Each place under its label, its notes then
 * its to-dos under bold labels (not headings, so a note's 3 heading sizes still fit under a site, a
 * page and the note's name: "#" to "######"). `.md`: titles and labels are headings, notes as in
 * notesFileText, to-dos one task list. `.txt`: underlined labels ("=", then "-"), the rest as copied.
 */
export function placesFileText(groups: { title: string | null; places: IPlace[] }[], format: TextFormat, labels: IKindLabels): string {
  const parts: string[] = [];
  for (const { title, places } of groups) {
    const depth = title === null ? 0 : 1;
    if (title !== null) parts.push(format === 'md' ? heading(title, 1) : underlined(title, '='));
    for (const place of places) {
      parts.push(format === 'md' ? heading(place.label, depth + 1) : underlined(place.label, depth === 0 ? '=' : '-'));
      if (place.notes.length > 0) {
        parts.push(format === 'md' ? `**${escapeMarkdown(labels.notes)}**` : labels.notes);
        parts.push(format === 'md' ? markdownNotes(place.notes, depth + 1) : notesText(place.notes, { plainText: true }));
      }
      if (place.todos.length > 0) {
        parts.push(format === 'md' ? `**${escapeMarkdown(labels.todos)}**` : labels.todos);
        parts.push(format === 'md' ? taskList(place.todos) : todosText(place.todos));
      }
    }
  }
  return fileEnd(parts.filter(Boolean).join('\n\n'));
}

// A .txt heading: the label, a line of `mark` as long as it under it.
function underlined(label: string, mark: string): string {
  const line = oneLine(label);
  return `${line}\n${mark.repeat([...line].length)}`;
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

// A heading of that level ("# " by default): one line (a name's lines joined), its Markdown marks escaped.
function heading(text: string, level = 1): string {
  return `${'#'.repeat(Math.min(level, 6))} ${escapeMarkdown(oneLine(text))}`;
}

// A note's name (as written, or as a heading), a blank line, then its text; either one alone.
function nameAndText(name: string, text: string): string {
  return [name, text].filter(Boolean).join('\n\n');
}

// A label's lines on one line, joined by spaces.
function oneLine(text: string): string {
  return trimmed(text).split('\n').map((line) => line.trim()).filter(Boolean).join(' ');
}

// A file's text ends with a newline, unless it's empty.
function fileEnd(text: string): string {
  return text ? `${text}\n` : '';
}

// Without the blank lines and spaces around it (a line's own indent, as in code, is kept).
function trimmed(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+/, '').trimEnd();
}
