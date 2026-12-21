import { plural, translate } from '../../core/index.js';
import { chromeApiService } from '../services/chrome-api/chrome-api.service.js';
import { markingDone, unmarkingDone } from '../services/scope-store/scope-items.js';
import { scopeStoreService, type IReminderList } from '../services/scope-store/scope-store.service.js';
import { settingsService } from '../services/settings/settings.service.js';
import { runAction, runUndoable } from './ui/actions.js';
import { snoozeEnd, type Snooze } from './reminder-view.js';
import { homeOf } from './scope-keys.js';
import { formatDue } from './todo-due.js';

// What the overdue reminder's actions save, and the toast (with Undo) each one shows. No DOM: the
// reminder (OverdueListComponent) decides what is shown and where the focus goes. Each resolves to
// whether the save worked; a failed one has already reported its error (see runAction).

// These to-dos get that due date, in one write. Undo puts each one's date back. The toast counts
// those saved: one deleted meanwhile (on another device) isn't.
export async function postponeReminders(todos: ITodo[], due: string): Promise<boolean> {
  const updated = await runUndoable(translate('error_overdue_update'), () => scopeStoreService.setDueMany(todos, due), (saved) => (saved.length === 0 ? null : {
    message: plural('toast_overdue_postponed', saved.length, formatDue(due)),
    undo: () => scopeStoreService.restoreDue(todos),
    failure: translate('error_overdue_update'),
    tone: 'success',
  }));
  return updated !== undefined;
}

// These to-dos checked (a checklist: all its items), in one write. Undo puts each back as it was.
export async function markRemindersDone(todos: ITodo[]): Promise<boolean> {
  const updated = await runUndoable(translate('error_overdue_update'), () => scopeStoreService.updateManyWith('todos', todos, markingDone), (saved) => (saved.length === 0 ? null : {
    message: plural('toast_overdue_done', saved.length),
    undo: () => scopeStoreService.updateManyWith('todos', saved, unmarkingDone(todos)),
    failure: translate('error_overdue_update'),
    tone: 'success',
  }));
  return updated !== undefined;
}

// These to-dos deleted, in one write. Undo brings each back in its own list.
export async function deleteReminders(todos: ITodo[]): Promise<boolean> {
  const removed = await runUndoable(translate('error_overdue_delete'), () => scopeStoreService.removeMany('todos', todos), (deleted) => (deleted.length === 0 ? null : {
    message: plural('toast_overdue_deleted', deleted.length),
    undo: () => scopeStoreService.restoreMany('todos', deleted),
    failure: translate('error_restore_them'),
  }));
  return removed !== undefined;
}

// "Acknowledge" at `now`: these to-dos leave the reminder (those due today until they're overdue).
export async function acknowledgeTodos(todos: ITodo[], now: Timestamp): Promise<boolean> {
  const done = await runAction(translate('error_overdue_update'), async () => {
    await scopeStoreService.acknowledgeReminders(todos, now);
    return true;
  });
  return done ?? false;
}

// A line's page (a site: its home page) in a new tab beside the active one; its to-dos leave the
// reminder (those due today until they're overdue).
export async function openReminderList(list: IReminderList, now: Timestamp): Promise<boolean> {
  const site = list.scope === 'site';
  const opened = await runAction(translate(site ? 'error_open_site' : 'error_open_page'), async () => {
    await chromeApiService.openBesideActiveTab(site ? homeOf(list.key) : list.key);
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
