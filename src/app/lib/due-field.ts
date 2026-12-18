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
 * and its focus stay where they are. Made once per component: its elements are looked up when
 * used, so they're the ones the latest render made.
 */
export class DueField {
  constructor(private readonly root: ParentNode, private readonly prefix: string) {}

  // Shows the field, its minimum brought up to date, and focuses it.
  public reveal(kept: string = ''): void {
    this.show(true);
    const input = this.input;
    if (!input) return;
    // Today may have changed since the field was rendered (the panel left open past midnight).
    input.min = dueMin(kept);
    input.focus();
  }

  // Whether the field's date can be saved: none, or one from its minimum on.
  public get valid(): boolean {
    return this.input?.validity.valid ?? true;
  }

  // Clears and hides the field, focus back on "Add due date".
  public remove(): void {
    this.value = '';
    this.part('due-add')?.focus();
  }

  // The field's date, or '' when it's hidden, empty or incomplete.
  public get value(): string {
    const value = this.input?.value ?? '';
    const field = this.part('due');
    return field && !field.hidden && isDueDate(value) && this.valid ? value : '';
  }

  // Shows the field with `due` in it, or hides it when `due` is ''.
  public set value(due: string) {
    const input = this.input;
    if (input) input.value = due;
    this.show(due !== '');
  }

  private get input(): HTMLInputElement | null {
    return this.root.querySelector<HTMLInputElement>(`.${this.prefix}__due-input`);
  }

  private part(name: 'due' | 'due-add'): HTMLElement | null {
    return this.root.querySelector<HTMLElement>(`.${this.prefix}__${name}`);
  }

  private show(shown: boolean): void {
    const field = this.part('due');
    const add = this.part('due-add');
    if (field) field.hidden = !shown;
    if (add) add.hidden = shown;
  }
}
