import { joinList, plural } from '../../core/index.js';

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
