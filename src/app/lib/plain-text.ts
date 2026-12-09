import { isChecklist } from '../services/scope-store/scope-items.js';
import { stripMarkdown } from './markdown.js';

// Notes and to-dos as text, for the clipboard (and, later, files: see
// ../notelet-docs/Next_Features/DOWNLOAD.md). To-dos are written as Markdown bullets ("- "), so
// they paste as real lists into Docs, Notion, Obsidian, GitHub, Slack, and a Notelet note. A
// line of an item that holds several is indented under its bullet. Nothing here is translated:
// it's the user's text.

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

// A bullet's lines: "- " before the first, the next ones indented to sit under it (blank ones kept empty).
function bullet(text: string, indent: string): string[] {
  const [first = '', ...rest] = trimmed(text).split('\n');
  return [`${indent}- ${first.trimStart()}`, ...rest.map((line) => (line.trim() ? `${indent}  ${line.trimEnd()}` : ''))];
}

// Without the blank lines and spaces around it (a line's own indent, as in code, is kept).
function trimmed(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+/, '').trimEnd();
}
