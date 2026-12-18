import { plural, translate } from '../../core/index.js';
import { chromeApiService } from '../services/chrome-api/chrome-api.service.js';
import { notifierService } from '../services/notifier/notifier.service.js';
import { markingDone, unmarkingDone } from '../services/scope-store/scope-items.js';
import { scopeStoreService, type IReminderList } from '../services/scope-store/scope-store.service.js';
import { settingsService } from '../services/settings/settings.service.js';
import { runAction } from './actions.js';
import { snoozeEnd, type Snooze } from './reminder-view.js';
import { homeOf } from './scope-keys.js';
import { formatDue } from './todo-due.js';

// What the overdue reminder's actions save, and the toast (with Undo) each one shows. No DOM: the
// reminder (OverdueListComponent) decides what is shown and where the focus goes. Each resolves to
// whether the save worked; a failed one has already reported its error (see runAction).

// These to-dos get that due date, in one write. Undo puts each one's date back. The toast counts
// those saved: one deleted meanwhile (on another device) isn't.
export async function postponeReminders(todos: ITodo[], due: string): Promise<boolean> {
  const updated = await runAction(translate('error_overdue_update'), () => scopeStoreService.setDueMany(todos, due));
  if (!updated) return false;
  if (updated.length > 0) {
    notifierService.undoable(
      plural('toast_overdue_postponed', updated.length, formatDue(due)),
      () => scopeStoreService.restoreDue(todos),
      translate('error_overdue_update'),
      'success',
    );
  }
  return true;
}

// These to-dos checked (a checklist: all its items), in one write. Undo puts each back as it was.
export async function markRemindersDone(todos: ITodo[]): Promise<boolean> {
  const updated = await runAction(translate('error_overdue_update'), () => scopeStoreService.updateManyWith('todos', todos, markingDone));
  if (!updated) return false;
  if (updated.length > 0) {
    notifierService.undoable(
      plural('toast_overdue_done', updated.length),
      () => scopeStoreService.updateManyWith('todos', updated, unmarkingDone(todos)),
      translate('error_overdue_update'),
      'success',
    );
  }
  return true;
}

// These to-dos deleted, in one write. Undo brings each back in its own list.
export async function deleteReminders(todos: ITodo[]): Promise<boolean> {
  const removed = await runAction(translate('error_overdue_delete'), () => scopeStoreService.removeMany('todos', todos));
  if (!removed) return false;
  if (removed.length > 0) {
    notifierService.undoable(
      plural('toast_overdue_deleted', removed.length),
      () => scopeStoreService.restoreMany('todos', removed),
      translate('error_restore_them'),
    );
  }
  return true;
}

// "Acknowledge" at `now`: these to-dos leave the reminder (those due today until they're overdue).
export async function acknowledgeTodos(todos: ITodo[], now: Timestamp): Promise<boolean> {
  const done = await runAction(translate('error_overdue_update'), async () => {
    await scopeStoreService.acknowledgeReminders(todos, now);
    return true;
  });
  return done ?? false;
}

// A line's page (a site: its home page) in the tab next to the panel; its to-dos leave the
// reminder (those due today until they're overdue).
export async function openReminderList(list: IReminderList, now: Timestamp): Promise<boolean> {
  const site = list.scope === 'site';
  const opened = await runAction(translate(site ? 'error_open_site' : 'error_open_page'), async () => {
    await chromeApiService.openInActiveTab(site ? homeOf(list.key) : list.key);
    await scopeStoreService.acknowledgeReminders(list.todos, now);
    return true;
  });
  return opened ?? false;
}

// "Remind me in…" picked at `now`: the reminder waits until then (settings-changed closes it).
export async function snoozeReminders(snooze: Snooze, now: Timestamp): Promise<boolean> {
  const done = await runAction(translate('error_reminders'), async () => {
    await settingsService.setSnoozedUntil(snoozeEnd(snooze, now));
    return true;
  });
  return done ?? false;
}
