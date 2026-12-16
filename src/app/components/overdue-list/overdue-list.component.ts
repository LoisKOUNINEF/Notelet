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
import { shortPath } from '../../lib/labels.js';
import { homeOf, hostOf, pageLabelOf } from '../../lib/scope-keys.js';
import { addDays, formatDue, todayString } from '../../lib/todo-due.js';
import { chromeApiService } from '../../services/chrome-api/chrome-api.service.js';
import { notifierService } from '../../services/notifier/notifier.service.js';
import { isChecklist, settingItems } from '../../services/scope-store/scope-items.js';
import { scopeStoreService, type IReminderList } from '../../services/scope-store/scope-store.service.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { DuePickerComponent } from '../due-picker/due-picker.component.js';
import { ItemMenuComponent, type IMenuAction } from '../item-menu/item-menu.component.js';

export interface IOverdueListOptions {
  // Acknowledged, or a page opened: the dialog closes.
  onClose: () => void;
}

// "Remind me in…": hours from now, or tomorrow morning.
type Snooze = '1h' | '2h' | '3h' | '4h' | 'tomorrow';

type LineAction = 'open' | 'postpone' | 'mark-done' | 'delete';

interface IOverdueLineView {
  // Its index among all the lines (data-line, the menu's id).
  index: number;
  label: string;
  // Its whole URL or site, in its tooltip: the label may be cut.
  title: string;
  meta: string;
  // The earliest date it can be postponed to: today, or tomorrow for to-dos due today.
  min: string;
  minMessage: string;
}

// The overdue lines, then those due today; each headed only when both show.
interface IOverdueSectionView {
  when: IReminderList['when'];
  heading: string | null;
  // Its heading's id, else the title's.
  labelledBy: string;
  lines: IOverdueLineView[];
}

interface IOverdueListView {
  title: string;
  sections: IOverdueSectionView[];
  lines: number;
  // The line whose "Postpone to…" date field is open.
  postponing: number | null;
  snoozes: { value: Snooze; label: string }[];
  snooze: Snooze;
  optOut: boolean;
}

// @ts-ignore : variable(s) used in HTML template
const templateFn = ({ title, sections, postponing, snoozes, snooze, optOut }: IOverdueListView) => html`__TEMPLATE_PLACEHOLDER__`;

const SNOOZES: { value: Snooze; label: Nutin.MessageKey }[] = [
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

const ACKNOWLEDGE = '.overdue-list__acknowledge';

/**
 * The overdue reminder's content: "You have 5 overdue to-dos", one line per page or site (most
 * overdue first) with a "⋯" menu (Open, Postpone to…, Mark all as done, Delete all), then
 * "Acknowledge", "Remind me in…" and "Don't show this again".
 * Mounted by OverdueDialogComponent inside its dialog, and handed each new list (update()).
 */
export class OverdueListComponent extends Component<HTMLElement, IOverdueListView> {
  private readonly _onClose: IOverdueListOptions['onClose'];
  private _lists: IReminderList[] = [];
  // After a line's action, its line takes the focus back (the next one once it's gone).
  private _focusLine: number | null = null;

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
    const active = document.activeElement;
    const inside = active instanceof HTMLElement && this.element.contains(active);
    const line = inside ? Number(active.closest<HTMLElement>('[data-line]')?.dataset.line ?? NaN) : NaN;
    const control = inside && !active.closest('[data-line]') ? controlOf(active) : null;
    const focusLine = this._focusLine ?? (Number.isNaN(line) ? null : line);
    this._focusLine = null;

    this._lists = lists;
    const postponing = reset ? null : this.config.postponing;
    this.config = {
      ...this.config,
      ...listView(lists, Date.now()),
      postponing: postponing !== null && postponing < lists.length ? postponing : null,
      ...(reset ? { snooze: '1h' as const, optOut: false } : {}),
    };
    this.render();
    if (!inside && focusLine === null) return;
    if (control) this.element.querySelector<HTMLElement>(control)?.focus();
    else if (focusLine !== null) this.focusLine(focusLine);
  }

  // On opening: "Acknowledge".
  public focusFirst(): void {
    this.element.querySelector<HTMLElement>(ACKNOWLEDGE)?.focus();
  }

  public optedOut(): boolean {
    return this.config.optOut;
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    const postponing = this.config.postponing;
    const line = postponing === null ? undefined : this._lists[postponing];
    return [
      ...(line && postponing !== null ? [this.postponeChild(line, postponing)] : []),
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

  private async onLineAction(index: number, action: LineAction): Promise<void> {
    const list = this._lists[index];
    if (!list) return;
    switch (action) {
      case 'open': await this.open(list); break;
      case 'postpone': this.showPostpone(index); break;
      case 'mark-done': await this.markDone(index, list); break;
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
    this.config = { ...this.config, postponing: index };
    this.render();
    getChildComponents(this, DuePickerComponent)[0]?.open();
  }

  private cancelPostpone(): void {
    const index = this.config.postponing;
    this.config = { ...this.config, postponing: null };
    this.render();
    if (index !== null) this.focusLine(index);
  }

  // A date the picker accepted (from today, or tomorrow on a "due today" line): the line then leaves.
  private async postpone(due: string): Promise<void> {
    const index = this.config.postponing;
    const list = index === null ? undefined : this._lists[index];
    if (!list || index === null) return;
    this._focusLine = index;
    const done = await runAction(translate('error_overdue_update'), () => scopeStoreService.setDueMany(list.todos, due));
    if (!done) {
      this._focusLine = null;
      return;
    }
    notifierService.undoable(
      plural('toast_overdue_postponed', list.todos.length, formatDue(due)),
      () => Promise.all(list.todos.map((todo) => scopeStoreService.setDue(todo, todo.due ?? null))),
      translate('error_overdue_update'),
      'success',
    );
  }

  // Every to-do of the line checked (a checklist: all its items). Undo puts each back as it was.
  private async markDone(index: number, list: IReminderList): Promise<void> {
    const before = new Map(list.todos.map((todo) => [todo.id, todo]));
    const allDone = settingItems(() => true);
    this._focusLine = index;
    const updated = await runAction(translate('error_overdue_update'), () => scopeStoreService.updateManyWith('todos', list.todos, (current) => (isChecklist(current) ? allDone(current) : { done: true })));
    if (!updated) {
      this._focusLine = null;
      return;
    }
    notifierService.undoable(plural('toast_overdue_done', list.todos.length), () => scopeStoreService.updateManyWith('todos', updated, (current) => {
      const original = before.get(current.id);
      if (!isChecklist(current)) return { done: false };
      return { items: current.items.map((item) => ({ ...item, done: original?.items?.find((was) => was.id === item.id)?.done ?? item.done })) };
    }), translate('error_overdue_update'), 'success');
  }

  private async delete(index: number, list: IReminderList): Promise<void> {
    this._focusLine = index;
    const deleted = await runAction(translate('error_overdue_delete'), async () => {
      await scopeStoreService.removeMany('todos', list.todos);
      return true;
    });
    if (!deleted) {
      this._focusLine = null;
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

  // Line `index`'s "⋯" button, else the last line's, else "Acknowledge".
  private focusLine(index: number): void {
    const lines = this.config.lines;
    const target = lines === 0 ? null : this.element.querySelector<HTMLElement>(`[data-line="${Math.min(index, lines - 1)}"] .item-menu__trigger`);
    (target ?? this.element.querySelector<HTMLElement>(ACKNOWLEDGE))?.focus();
  }
}

// A control outside the lines, found again after a render by its class.
function controlOf(element: HTMLElement): string | null {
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

// The title and sections for these lists (overdue first, see listReminders).
function listView(lists: IReminderList[], now: Timestamp): Pick<IOverdueListView, 'title' | 'sections' | 'lines'> {
  const count = (when: IReminderList['when']): number => lists.filter((list) => list.when === when).reduce((sum, list) => sum + list.todos.length, 0);
  const overdue = count('overdue');
  const today = count('today');
  const both = overdue > 0 && today > 0;
  const lines = lists.map((list, index) => ({ when: list.when, line: lineView(list, index, now) }));
  const section = (when: IReminderList['when'], heading: string): IOverdueSectionView => ({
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

// "example.com/docs/setup", or "example.com (whole site)"; "2 to-dos · since 12/03/2026", or
// "2 to-dos" when due today.
function lineView(list: IReminderList, index: number, now: Timestamp): IOverdueLineView {
  const label = list.scope === 'site'
    ? translate('overdue_line_site', list.key)
    : `${hostOf(list.key) ?? ''}${shortPath(pageLabelOf(list.key), 40)}`;
  const today = todayString(now);
  const dueToday = list.when === 'today';
  return {
    index,
    label,
    title: list.key,
    meta: dueToday ? plural('reminder_line_today', list.todos.length) : plural('overdue_line_meta', list.todos.length, formatDue(list.since)),
    min: dueToday ? addDays(today, 1) : today,
    minMessage: translate(dueToday ? 'error_due_after_today' : 'error_due_past'),
  };
}
