import type { EmergencyDialogElement } from 'a11y-elements/overlays/emergency-dialog';
import { Component, html, translate } from '../../../core/index.js';
import { failureMessage } from '../../lib/errors.js';
import { STALE, latestOnly } from '../../lib/latest-only.js';
import { removeOverlays } from '../../lib/overlays.js';
import { todayString } from '../../lib/due-dates.js';
import { notifierService } from '../../services/notifier/notifier.service.js';
import { isReminding } from '../../services/scope-store/scope-items.js';
import { scopeStoreService, type IReminderList } from '../../services/scope-store/scope-store.service.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { OverdueListComponent } from '../overdue-list/overdue-list.component.js';

const templateFn = () => html`__TEMPLATE_PLACEHOLDER__`;

const DIALOG_ID = 'overdue-dialog';
const OVERLAYS = '.overdue-dialog__overlays';

/**
 * The reminder: an <a11y-emergency-dialog> (no ×, no Escape, no click outside) listing every
 * overdue to-do by page or site, then (Settings → Reminders, "Include to-dos due today") those due
 * today.
 *
 * It opens when the panel opens, at midnight (to-dos become overdue) and when a snooze ("Remind me
 * in…") ends, if Settings → Reminders is on, no snooze is pending, and some overdue to-do is still
 * in the reminder (`reminder` isn't false: "Acknowledge" clears it, a new date sets it again), or
 * some to-do due today wasn't acknowledged today (`dueTodaySeen`). A
 * change made in the panel never opens it: reopening an overdue to-do mustn't cover its editor.
 * Open, it follows every change, here or in another window, and closes once nothing is left.
 *
 * The dialog moves itself to <body> (see lib/overlays.ts), so it's rendered once, and its content
 * (OverdueListComponent) is mounted into it and re-rendered on its own: the dialog stays open.
 */
export class OverdueDialogComponent extends Component<HTMLElement> {
  private _list: OverdueListComponent | null = null;
  private _open = false;
  // Only the latest check's read counts, however the reads resolve.
  private readonly _readReminders = latestOnly(() => scopeStoreService.listReminders(Date.now(), { today: settingsService.remindTodayEnabled }));
  // The last minute-tick (or the mount): midnight and a snooze's end are found between two.
  private _lastTick = Date.now();

  constructor(mountTarget: HTMLElement) {
    super({ templateFn, mountTarget });
    this.listen('minute-tick', () => this.onTick());
    this.listen('scope-content-changed', () => this.follow());
    this.listen('storage-area-changed', () => this.follow());
    this.listen('settings-changed', () => this.follow());
    void this.check(true);
  }

  protected override onBeforeRender(): void {
    this.destroyList();
    removeOverlays(this.element, OVERLAYS);
    super.onBeforeRender();
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    const host = this.dialog?.querySelector<HTMLElement>('.overdue-dialog__content');
    if (!host) return;
    this._list = new OverdueListComponent(host, { onClose: () => this.close() });
    this._list.render();
  }

  protected override onBeforeDestroy(): void {
    this.destroyList();
    removeOverlays(this.element, OVERLAYS);
    super.onBeforeDestroy();
  }

  private destroyList(): void {
    this._list?.destroy();
    this._list = null;
  }

  private get dialog(): EmergencyDialogElement | null {
    return (this.element.querySelector(`#${DIALOG_ID}`) ?? document.getElementById(DIALOG_ID)) as EmergencyDialogElement | null;
  }

  // Reads storage only when it may open: once a day, or when a snooze ends.
  private onTick(): void {
    const now = Date.now();
    const last = this._lastTick;
    this._lastTick = now;
    const snooze = settingsService.snoozedUntil;
    const newDay = todayString(now) !== todayString(last);
    const snoozeEnded = snooze > last && snooze <= now;
    if (this._open || newDay || snoozeEnded) void this.check(!this._open);
  }

  // A change: shown at once while it's open, ignored otherwise.
  private follow(): void {
    if (this._open) void this.check(false);
  }

  private get allowed(): boolean {
    return settingsService.remindersEnabled && Date.now() >= settingsService.snoozedUntil;
  }

  // Still to be shown: some to-do listed still calls for the reminder (see isReminding).
  private static reminding(lists: IReminderList[]): boolean {
    return lists.some((list) => list.todos.some((todo) => isReminding(todo, list.when)));
  }

  /**
   * Reads the overdue to-dos (and those due today, if Settings → Reminders says so), then opens (if `mayOpen`), updates or closes the dialog. Only the
   * latest check counts, however the reads resolve. A failed read leaves it as it is.
   */
  private async check(mayOpen: boolean): Promise<void> {
    if (!this.allowed) {
      this._readReminders.cancel();
      this.close();
      return;
    }
    let lists: IReminderList[] | typeof STALE;
    try {
      lists = await this._readReminders();
    } catch (error) {
      if (this._open && !this.isDestroyed) notifierService.error(failureMessage(translate('error_overdue_load'), error));
      return;
    }
    if (lists === STALE || this.isDestroyed) return;

    const reminding = OverdueDialogComponent.reminding(lists);
    if (this._open) {
      if (!this.allowed || !reminding) this.close();
      else this._list?.update(lists);
    } else if (mayOpen && reminding && this.allowed) {
      this.open(lists);
    }
  }

  private open(lists: IReminderList[]): void {
    const dialog = this.dialog;
    if (!dialog || !this._list) return;
    this._open = true;
    this._list.update(lists, { reset: true });
    dialog.open = true;
    this._list.focusFirst();
  }

  /**
   * Closes it. To-dos left in the reminder (after "Open page" on one line) show the next time.
   * "Don't show this again", if checked, turns Reminders off now.
   */
  private close(): void {
    if (!this._open) return;
    this._open = false;
    const optedOut = this._list?.optedOut() ?? false;
    this._list?.hide();
    const dialog = this.dialog;
    if (dialog) dialog.open = false;
    if (optedOut && settingsService.remindersEnabled) {
      void settingsService.setRemindersEnabled(false).catch((error: unknown) => notifierService.error(failureMessage(translate('error_reminders'), error)));
    }
  }
}
