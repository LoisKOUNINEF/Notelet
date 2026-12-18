import { html, nutinIf, raw, translate } from '../../../core/index.js';
import { dueTooltip } from '../../lib/todo-due.js';
import { dueState, todayString, type DueState } from '../../lib/due-dates.js';

// A to-do's due date as its item shows it: the calendar icon after its text (its colour and what it
// says), and the marks on the item's left edge. Plain functions, not a child component: they also
// set the item's own root classes. Used by TodoItemComponent.

export interface IDueView {
  state: Exclude<DueState, 'none'>;
  // Due today (of the "soon" ones): its left edge is marked too.
  today: boolean;
  label: string;
}

// Null without a date, or once done.
export function dueView(todo: ITodo, now: Timestamp): IDueView | null {
  const state = dueState(todo, now);
  return state === 'none' || !todo.due ? null : { state, today: todo.due === todayString(now), label: dueTooltip(todo.due, now) };
}

// The item root's classes for it: the overdue or due-today left edge.
export function dueClasses(due: IDueView | null): string[] {
  return [due?.state === 'overdue' ? 'todo-item--overdue' : '', due?.today ? 'todo-item--due-today' : ''].filter(Boolean);
}

// The calendar icon after the text: focusable, named by its tooltip's text. Overdue, it also says so
// in words (the pill), not by its colour alone.
export function dueBadge(id: string, due: IDueView | null): Nutin.Template | string {
  if (!due) return '';
  return html`<span class="todo-item__due todo-item__due--${due.state}" id="todo-${id}-due" tabindex="0" role="img" aria-label="${due.label}">
  <svg class="todo-item__due-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <rect x="3" y="5" width="18" height="16" rx="2"/>
    <path d="M16 3v4M8 3v4M3 10h18"/>
  </svg><span class="todo-item__overdue" aria-hidden="true" ${nutinIf(due.state !== 'overdue', raw('hidden'))}>${translate('due_overdue_pill')}</span>
</span>`;
}

/**
 * Patches an item rendered with `previous` to show `next` (its state changed at midnight), without
 * a render: the root's marks, the icon's colour and name, the pill, and the tooltip.
 */
export function patchDue(item: HTMLElement, todoId: string, previous: IDueView, next: IDueView): void {
  item.classList.toggle('todo-item--overdue', next.state === 'overdue');
  item.classList.toggle('todo-item--due-today', next.today);
  const badge = item.querySelector<HTMLElement>('.todo-item__due');
  if (badge) {
    badge.classList.remove(`todo-item__due--${previous.state}`);
    badge.classList.add(`todo-item__due--${next.state}`);
    badge.setAttribute('aria-label', next.label);
    const pill = badge.querySelector<HTMLElement>('.todo-item__overdue');
    if (pill) pill.hidden = next.state !== 'overdue';
  }
  const tooltip = document.getElementById(`todo-${todoId}-due-tooltip`);
  if (tooltip) tooltip.textContent = next.label;
}
