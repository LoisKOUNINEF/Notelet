import { plural, translate } from '../../core/index.js';
import type { IReminderList } from '../services/scope-store/scope-store.service.js';
import { shortPath } from './labels.js';
import { hostOf, pageLabelOf } from './scope-keys.js';
import { formatDue } from './todo-due.js';
import { addDays, todayString } from './due-dates.js';

// What the overdue reminder (OverdueListComponent) shows, from the lists it's given: its title,
// its sections and lines, and its snoozes. No DOM, no storage.

// "Remind me in…": hours from now, or tomorrow morning.
export type Snooze = '1h' | '2h' | '3h' | '4h' | 'tomorrow';

export const SNOOZES: { value: Snooze; label: Nutin.MessageKey }[] = [
  { value: '1h', label: 'overdue_snooze_1h' },
  { value: '2h', label: 'overdue_snooze_2h' },
  { value: '3h', label: 'overdue_snooze_3h' },
  { value: '4h', label: 'overdue_snooze_4h' },
  { value: 'tomorrow', label: 'overdue_snooze_tomorrow' },
];

const HOUR = 60 * 60 * 1000;
// "Tomorrow" means at 9:00.
const MORNING = 9;

// When a snooze picked at `now` ends.
export function snoozeEnd(snooze: Snooze, now: Timestamp): Timestamp {
  if (snooze === 'tomorrow') {
    const date = new Date(now);
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, MORNING).getTime();
  }
  return now + Number(snooze.slice(0, -1)) * HOUR;
}

export interface IReminderLineView {
  // Its index among all the lines (data-line, the menu's id).
  index: number;
  // Its label's id, from the line's identity: what refers to it stays right when lines above leave.
  labelId: string;
  label: string;
  // Its whole URL or site, in its tooltip: the label may be cut.
  title: string;
  meta: string;
  // The earliest date it can be postponed to: today, or tomorrow for to-dos due today.
  min: string;
  minMessage: string;
}

// The overdue lines, then those due today; each headed only when both show.
export interface IReminderSectionView {
  when: IReminderList['when'];
  heading: string | null;
  // Its heading's id, else the title's.
  labelledBy: string;
  lines: IReminderLineView[];
}

// The title and lines (headed by kind when both show) for some lists.
export interface IReminderListView {
  title: string;
  sections: IReminderSectionView[];
  lines: number;
}

// The title and sections for these lists (overdue first, see listReminders).
export function listView(lists: IReminderList[], now: Timestamp): IReminderListView {
  const count = (when: IReminderList['when']): number => lists.filter((list) => list.when === when).reduce((sum, list) => sum + list.todos.length, 0);
  const overdue = count('overdue');
  const today = count('today');
  const both = overdue > 0 && today > 0;
  const lines = lists.map((list, index) => ({ when: list.when, line: lineView(list, index, now) }));
  const section = (when: IReminderList['when'], heading: string): IReminderSectionView => ({
    when,
    heading: both ? heading : null,
    labelledBy: both ? `overdue-list-${when}` : 'overdue-list-title',
    lines: lines.filter((line) => line.when === when).map(({ line }) => line),
  });
  return {
    title: both
      ? translate('reminder_title_both')
      : overdue > 0 ? plural('overdue_title', overdue) : plural('reminder_title_today', today),
    sections: [section('overdue', plural('reminder_section_overdue', overdue)), section('today', plural('reminder_section_today', today))]
      .filter((view) => view.lines.length > 0),
    lines: lists.length,
  };
}

// A line's identity across updates (its kind, scope and key): a postponed line can come back as
// due today, a new line.
export function lineId(list: IReminderList): string {
  return `${list.when}|${list.scope}|${list.key}`;
}

// The id of a line's label, from its identity.
export function labelIdOf(list: IReminderList): string {
  return `overdue-label-${encodeURIComponent(lineId(list))}`;
}

// "example.com/docs/setup", or "example.com (whole site)"; "2 to-dos · since 12/03/2026", or
// "2 to-dos" when due today.
export function lineView(list: IReminderList, index: number, now: Timestamp): IReminderLineView {
  const label = list.scope === 'site'
    ? translate('overdue_line_site', list.key)
    : `${hostOf(list.key) ?? ''}${shortPath(pageLabelOf(list.key), 40)}`;
  const today = todayString(now);
  const dueToday = list.when === 'today';
  return {
    index,
    labelId: labelIdOf(list),
    label,
    title: list.key,
    meta: dueToday ? plural('reminder_line_today', list.todos.length) : plural('overdue_line_meta', list.todos.length, formatDue(list.since)),
    min: dueToday ? addDays(today, 1) : today,
    minMessage: translate(dueToday ? 'error_due_after_today' : 'error_due_past'),
  };
}
