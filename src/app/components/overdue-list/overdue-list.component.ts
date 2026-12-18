import {
  Component,
  getChildComponents,
  html,
  // @ts-ignore : function used in HTML template
  nutinFor,
  // @ts-ignore : function used in HTML template
  nutinIf,
  plural,
  // @ts-ignore : function used in HTML template
  raw,
  translate,
} from '../../../core/index.js';
import { runAction } from '../../lib/actions.js';
import { lineView, listView, snoozeEnd, SNOOZES, type IReminderListView, type Snooze } from '../../lib/reminder-view.js';
import { homeOf } from '../../lib/scope-keys.js';
import { addDays, formatDue, todayString } from '../../lib/todo-due.js';
import { chromeApiService } from '../../services/chrome-api/chrome-api.service.js';
import { notifierService } from '../../services/notifier/notifier.service.js';
import { markingDone, unmarkingDone } from '../../services/scope-store/scope-items.js';
import { scopeStoreService, type IReminderList } from '../../services/scope-store/scope-store.service.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { DuePickerComponent } from '../due-picker/due-picker.component.js';
import { ItemMenuComponent, type IMenuAction } from '../item-menu/item-menu.component.js';

export interface IOverdueListOptions {
  // Acknowledged, or a page opened: the dialog closes.
  onClose: () => void;
}

type LineAction = 'open' | 'postpone' | 'mark-done' | 'delete';
type AllAction = 'postpone' | 'mark-done';
// A line's "⋯" (by index), or the menu for all lines.
type FocusTarget = number | 'all';
// The open "Postpone to…" field: a line's (by identity), or the one for all lines.
type OpenField = { line: string } | 'all' | null;

interface IOverdueListView extends IReminderListView {
  // The line whose "Postpone to…" date field is open.
  postponing: number | null;
  // The "⋯" menu for every line (2 lines or more), and its "Postpone all to…" field.
  allMenu: boolean;
  postponingAll: boolean;
  snoozes: { value: Snooze; label: string }[];
  snooze: Snooze;
  optOut: boolean;
}

// @ts-ignore : variable(s) used in HTML template
const templateFn = ({ title, sections, postponing, allMenu, postponingAll, snoozes, snooze, optOut }: IOverdueListView) => html`__TEMPLATE_PLACEHOLDER__`;

const ACKNOWLEDGE = '.overdue-list__acknowledge';
const ALL_ID = 'overdue-all';

/**
 * The overdue reminder's content: "You have 5 overdue to-dos", one line per page or site (most
 * overdue first) with a "⋯" menu (Open, Postpone to…, Mark all as done, Delete all), then
 * "Acknowledge", "Remind me in…" and "Don't show this again". With 2 lines or more, a "⋯" menu
 * next to the title does "Postpone all to…" and "Mark all as done" for every line at once.
 * Mounted by OverdueDialogComponent inside its dialog, and handed each new list (update()).
 */
export class OverdueListComponent extends Component<HTMLElement, IOverdueListView> {
  private readonly _onClose: IOverdueListOptions['onClose'];
  private _lists: IReminderList[] = [];
  // A line's field is held by the line's identity: once that line leaves (postponed, done,
  // deleted), the field closes instead of moving on to the line taking its place.
  private _field: OpenField = null;
  // Where the focus goes once the lists are drawn again after an action: the line's "⋯" (the next
  // one once it's gone), or the menu for all lines (else "Acknowledge").
  private _focusAfter: FocusTarget | null = null;
  // The dialog is open: nothing is drawn or focused while it's closed.
  private _shown = false;

  constructor(mountTarget: HTMLElement, { onClose }: IOverdueListOptions) {
    super({
      templateFn,
      mountTarget,
      props: { className: 'overdue-list' },
      config: {
        title: '',
        sections: [],
        lines: 0,
        postponing: null,
        allMenu: false,
        postponingAll: false,
        snoozes: SNOOZES.map(({ value, label }) => ({ value, label: translate(label) })),
        snooze: '1h',
        optOut: false,
      },
    });
    this._onClose = onClose;
  }

  /**
   * Shows these lists. `reset`: the dialog is opening, its choices back to their defaults. Focus
   * left inside stays on the same control, or on the line it was on (the next one, once that's gone).
   */
  public update(lists: IReminderList[], { reset = false }: { reset?: boolean } = {}): void {
    if (this.isDestroyed) return;
    this._lists = lists;
    if (reset) {
      this._shown = true;
      this._field = null;
      this._focusAfter = null;
    }
    this.refresh(reset ? { snooze: '1h', optOut: false } : {});
  }

  // The dialog has closed: a pending focus is dropped, and nothing is drawn until it opens again.
  public hide(): void {
    this._shown = false;
    this._focusAfter = null;
  }

  // On opening: "Acknowledge".
  public focusFirst(): void {
    this.element.querySelector<HTMLElement>(ACKNOWLEDGE)?.focus();
  }

  public optedOut(): boolean {
    return this.config.optOut;
  }

  /**
   * Draws the lists held, the open field with them while it's still listed, then puts the focus
   * back: on the control outside the lines that had it, else where an action asked, else on the
   * line it was on.
   */
  private refresh(changes: Partial<IOverdueListView> = {}): void {
    const active = document.activeElement;
    const inside = active instanceof HTMLElement && this.element.contains(active);
    const line = inside ? Number(active.closest<HTMLElement>('[data-line]')?.dataset.line ?? NaN) : NaN;
    const control = inside && !active.closest('[data-line]') ? controlOf(active) : null;
    const focus = this._focusAfter ?? (Number.isNaN(line) ? null : line);
    this._focusAfter = null;
    this._field = this.stillListed(this._field);
    this.config = { ...this.config, ...listView(this._lists, Date.now()), ...this.fieldView(), ...changes };
    this.render();
    if (control) this.element.querySelector<HTMLElement>(control)?.focus();
    else if (focus !== null) this.restoreFocus(focus);
  }

  // The field, if its line is still listed (the one for all lines: while there are 2 or more).
  private stillListed(field: OpenField): OpenField {
    if (field === 'all') return this._lists.length >= 2 ? field : null;
    return field && this._lists.some((list) => lineId(list) === field.line) ? field : null;
  }

  private fieldView(): Pick<IOverdueListView, 'postponing' | 'allMenu' | 'postponingAll'> {
    const field = this._field;
    const index = field && field !== 'all' ? this._lists.findIndex((list) => lineId(list) === field.line) : -1;
    return { postponing: index === -1 ? null : index, allMenu: this._lists.length >= 2, postponingAll: field === 'all' };
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    const postponing = this.config.postponing;
    const line = postponing === null ? undefined : this._lists[postponing];
    return [
      ...(line && postponing !== null ? [this.postponeChild(line, postponing)] : []),
      ...(this.config.postponingAll ? [this.postponeAllChild()] : []),
      {
        selector: 'all-menu',
        factory: (el) => new ItemMenuComponent<AllAction>(el, {
          id: ALL_ID,
          name: translate('overdue_all_name'),
          actions: [
            { value: 'postpone', label: translate('overdue_postpone_all') },
            { value: 'mark-done', label: translate('overdue_mark_all_done') },
          ],
          onAction: (action) => void this.onAllAction(action),
        }),
      },
      {
        selector: 'line-menu',
        factory: (el) => {
          const index = Number(el.dataset.line);
          const list = this._lists[index];
          return new ItemMenuComponent<LineAction>(el, {
            id: `overdue-line-${index}`,
            name: list ? lineView(list, index, Date.now()).label : '',
            actions: list ? menuActions(list) : [],
            onAction: (action) => void this.onLineAction(index, action),
          });
        },
      },
    ];
  }

  // "Postpone to…": kept while its line stays where it is, so a change elsewhere keeps the date typed.
  private postponeChild(list: IReminderList, index: number): Nutin.ComponentConfig {
    const { min, minMessage } = lineView(list, index, Date.now());
    return {
      selector: 'postpone',
      factory: (el) => new DuePickerComponent(el, {
        label: translate('overdue_postpone_label'),
        min,
        minMessage,
        setLabel: translate('overdue_postpone_submit'),
        describedBy: `overdue-line-${index}-label`,
        onSet: (due) => void this.postpone(due),
        onCancel: () => this.cancelPostpone(),
      }),
      keep: `postpone-${index}-${list.key}-${list.when}`,
    };
  }

  // "Postpone all to…": tomorrow at the earliest, so that every line leaves (today would bring the
  // overdue ones back as due today). Kept while open, for the day.
  private postponeAllChild(): Nutin.ComponentConfig {
    const today = todayString(Date.now());
    return {
      selector: 'postpone-all',
      factory: (el) => new DuePickerComponent(el, {
        label: translate('overdue_postpone_label'),
        min: addDays(today, 1),
        minMessage: translate('error_due_after_today'),
        setLabel: translate('overdue_postpone_submit'),
        describedBy: 'overdue-list-title',
        onSet: (due) => void this.postponeAll(due),
        onCancel: () => this.cancelPostpone(),
      }),
      keep: `postpone-all-${today}`,
    };
  }

  private async onAllAction(action: AllAction): Promise<void> {
    switch (action) {
      case 'postpone': this.showPostponeAll(); break;
      case 'mark-done': await this.markDone(this.allTodos(), 'all'); break;
    }
  }

  private allTodos(): IReminderList['todos'] {
    return this._lists.flatMap((list) => list.todos);
  }

  private async onLineAction(index: number, action: LineAction): Promise<void> {
    const list = this._lists[index];
    if (!list) return;
    switch (action) {
      case 'open': await this.open(list); break;
      case 'postpone': this.showPostpone(index); break;
      case 'mark-done': await this.markDone(list.todos, index); break;
      case 'delete': await this.delete(index, list); break;
    }
  }

  // Its page (a site: its home page) in the tab next to the panel; its to-dos leave the reminder
  // (those due today until they're overdue).
  private async open(list: IReminderList): Promise<void> {
    const site = list.scope === 'site';
    const opened = await runAction(translate(site ? 'error_open_site' : 'error_open_page'), async () => {
      await chromeApiService.openInActiveTab(site ? homeOf(list.key) : list.key);
      await scopeStoreService.acknowledgeReminders(list.todos, Date.now());
      return true;
    });
    if (opened) this._onClose();
  }

  private showPostpone(index: number): void {
    const list = this._lists[index];
    if (!list) return;
    this.showField({ line: lineId(list) });
  }

  private showPostponeAll(): void {
    this.showField('all');
  }

  // Opens that field (closing the other one), the browser's calendar with it.
  private showField(field: Exclude<OpenField, null>): void {
    this._field = field;
    this.refresh();
    getChildComponents(this, DuePickerComponent)[0]?.open();
  }

  // Cancel or Escape: the focus goes back to the menu the field was opened from.
  private cancelPostpone(): void {
    const field = this._field;
    const index = this.config.postponing;
    this._field = null;
    this._focusAfter = field === 'all' ? 'all' : index;
    this.refresh();
  }

  // A line's date (from today, or tomorrow on a "due today" line).
  private async postpone(due: string): Promise<void> {
    const index = this.config.postponing;
    const list = index === null ? undefined : this._lists[index];
    if (!list || index === null) return;
    await this.postponeTodos(list.todos, due, index);
  }

  // Every line's to-dos (tomorrow at the earliest): they all leave, and the dialog closes.
  private async postponeAll(due: string): Promise<void> {
    await this.postponeTodos(this.allTodos(), due, 'all');
  }

  /**
   * These to-dos get that date (one write), then a toast with Undo. They leave the reminder, so
   * the open field closes at once (the update with the new lists comes after, unless the dialog
   * has closed meanwhile) and the focus goes to `focus`. A failed save leaves the field open, the
   * date still in it.
   */
  private async postponeTodos(todos: IReminderList['todos'], due: string, focus: FocusTarget): Promise<void> {
    const field = this._field;
    this._focusAfter = focus;
    const done = await runAction(translate('error_overdue_update'), () => scopeStoreService.setDueMany(todos, due));
    if (!done) {
      this._focusAfter = null;
      return;
    }
    if (field !== null && this._field === field) {
      this._field = null;
      this._focusAfter = focus;
      if (this._shown) this.refresh();
    }
    notifierService.undoable(
      plural('toast_overdue_postponed', todos.length, formatDue(due)),
      () => scopeStoreService.restoreDue(todos),
      translate('error_overdue_update'),
      'success',
    );
  }

  // These to-dos checked (a checklist: all its items), in one write: a line's, or every line's.
  // Undo puts each back as it was.
  private async markDone(todos: IReminderList['todos'], focus: FocusTarget): Promise<void> {
    this._focusAfter = focus;
    const updated = await runAction(translate('error_overdue_update'), () => scopeStoreService.updateManyWith('todos', todos, markingDone));
    if (!updated) {
      this._focusAfter = null;
      return;
    }
    notifierService.undoable(
      plural('toast_overdue_done', todos.length),
      () => scopeStoreService.updateManyWith('todos', updated, unmarkingDone(todos)),
      translate('error_overdue_update'),
      'success',
    );
  }

  private async delete(index: number, list: IReminderList): Promise<void> {
    this._focusAfter = index;
    const deleted = await runAction(translate('error_overdue_delete'), async () => {
      await scopeStoreService.removeMany('todos', list.todos);
      return true;
    });
    if (!deleted) {
      this._focusAfter = null;
      return;
    }
    notifierService.undoable(plural('toast_overdue_deleted', list.todos.length), () => scopeStoreService.restoreMany('todos', list.todos), translate('error_restore_them'));
  }

  // @ts-ignore : function used in HTML template
  // Every to-do listed leaves the reminder (those due today until they're overdue): the dialog
  // closes once that's saved.
  private async _acknowledge(): Promise<void> {
    const done = await runAction(translate('error_overdue_update'), async () => {
      await scopeStoreService.acknowledgeReminders(this._lists.flatMap((list) => list.todos), Date.now());
      return true;
    });
    if (done) this._onClose();
  }

  // @ts-ignore : function used in HTML template
  private _pickSnooze(value: string): void {
    const snooze = SNOOZES.find((option) => option.value === value)?.value;
    if (snooze) this.config = { ...this.config, snooze };
  }

  // @ts-ignore : function used in HTML template
  // Saved, then the dialog closes (settings-changed: the snooze hasn't passed).
  private async _snooze(): Promise<void> {
    await runAction(translate('error_reminders'), () => settingsService.setSnoozedUntil(snoozeEnd(this.config.snooze, Date.now())));
  }

  // @ts-ignore : function used in HTML template
  private _setOptOut(checked: boolean): void {
    this.config = { ...this.config, optOut: checked };
  }

  // A line's "⋯" button (else the last line's), or the menu for all lines; else "Acknowledge".
  private restoreFocus(target: FocusTarget): void {
    const lines = this.config.lines;
    const menu = target === 'all'
      ? this.element.querySelector<HTMLElement>(`#${ALL_ID}-more`)
      : lines === 0 ? null : this.element.querySelector<HTMLElement>(`[data-line="${Math.min(target, lines - 1)}"] .item-menu__trigger`);
    (menu ?? this.element.querySelector<HTMLElement>(ACKNOWLEDGE))?.focus();
  }
}

// A line's identity across updates: a postponed line can come back as due today.
function lineId(list: IReminderList): string {
  return `${list.when}|${list.scope}|${list.key}`;
}

// A control outside the lines, found again after a render by its class (the menu for all lines:
// by its id).
function controlOf(element: HTMLElement): string | null {
  if (element.id === `${ALL_ID}-more`) return `#${element.id}`;
  const own = [...element.classList].find((name) => name.startsWith('overdue-list__'));
  return own ? `.${own}` : null;
}

function menuActions(list: IReminderList): IMenuAction<LineAction>[] {
  return [
    { value: 'open', label: translate(list.scope === 'site' ? 'overdue_open_site' : 'overdue_open_page') },
    { value: 'postpone', label: translate('overdue_postpone') },
    { value: 'mark-done', label: translate('button_mark_all_done') },
    { value: 'delete', label: translate('button_delete_all') },
  ];
}
