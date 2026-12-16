import { isDueDate, todayString } from './due-dates.js';

/**
 * The earliest date the field accepts: today, so past dates are disabled in the picker and refused
 * on submit. An editor passes the to-do's own date as `kept`: an overdue one keeps its date
 * valid, so editing only its text still saves.
 */
export function dueMin(kept: string = '', now: Timestamp = Date.now()): string {
  const today = todayString(now);
  return kept && kept < today ? kept : today;
}

/**
 * The due date field of the to-do composer and editor (`prefix`: their block's class): an "Add due
 * date" button (`__due-add`) that reveals the field (`__due`, holding `__due-input`, a native
 * date input, and a "Remove" button). Patched in place, never re-rendered: the text being typed
 * and its focus stay where they are.
 */
export function revealDue(root: ParentNode, prefix: string, kept: string = ''): void {
  showDue(root, prefix, true);
  const input = root.querySelector<HTMLInputElement>(`.${prefix}__due-input`);
  if (!input) return;
  // Today may have changed since the field was rendered (the panel left open past midnight).
  input.min = dueMin(kept);
  input.focus();
}

// Whether the field's date can be saved: none, or one from its minimum on.
export function dueValid(root: ParentNode, prefix: string): boolean {
  return root.querySelector<HTMLInputElement>(`.${prefix}__due-input`)?.validity.valid ?? true;
}

// Clears and hides the field, focus back on "Add due date".
export function removeDue(root: ParentNode, prefix: string): void {
  setDueValue(root, prefix, '');
  root.querySelector<HTMLElement>(`.${prefix}__due-add`)?.focus();
}

// The field's date, or '' when it's hidden, empty or incomplete.
export function dueValue(root: ParentNode, prefix: string): string {
  const field = root.querySelector<HTMLElement>(`.${prefix}__due`);
  const value = root.querySelector<HTMLInputElement>(`.${prefix}__due-input`)?.value ?? '';
  return field && !field.hidden && isDueDate(value) && dueValid(root, prefix) ? value : '';
}

// Shows the field with `due` in it, or hides it when `due` is ''.
export function setDueValue(root: ParentNode, prefix: string, due: string): void {
  const input = root.querySelector<HTMLInputElement>(`.${prefix}__due-input`);
  if (input) input.value = due;
  showDue(root, prefix, due !== '');
}

function showDue(root: ParentNode, prefix: string, shown: boolean): void {
  const field = root.querySelector<HTMLElement>(`.${prefix}__due`);
  const add = root.querySelector<HTMLElement>(`.${prefix}__due-add`);
  if (field) field.hidden = !shown;
  if (add) add.hidden = shown;
}
