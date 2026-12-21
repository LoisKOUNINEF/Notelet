import {
  acknowledgeTodos,
  deleteReminders,
  markRemindersDone,
  openReminderList,
  postponeReminders,
  snoozeReminders,
} from '#root/dist/src/app/lib/reminder-actions.js';
import { addDays, todayString } from '#root/dist/src/app/lib/due-dates.js';
import { scopeStoreService } from '#root/dist/src/app/services/scope-store/scope-store.service.js';
import { settingsService } from '#root/dist/src/app/services/settings/settings.service.js';
import { KEYS, settle, startPanel } from '../testing/panel.js';

describe('reminder actions', () => {
  let panel;
  let onPage;
  let onSite;

  const today = () => todayString(Date.now());
  const all = async () => {
    const content = await scopeStoreService.load(KEYS);
    return [...content.page.todos, ...content.site.todos];
  };
  const find = async (todo) => (await all()).find((t) => t.id === todo.id);
  // The action's save fails once, with the error toast muted.
  const failing = async (method, run) => {
    const spy = spyOn(scopeStoreService, method).andCallFake(() => Promise.reject(new Error('quota')));
    const result = await silenceConsole('error', run);
    spy.restore();
    return result;
  };
  const undo = async () => {
    panel.toasts.at(-1).onAction();
    await settle();
  };

  beforeEach(async () => {
    panel = await startPanel();
    onPage = await scopeStoreService.addTodo('page', KEYS.page, 'Renew passport', [], addDays(today(), -3));
    onSite = await scopeStoreService.addTodo('site', KEYS.site, 'Pay invoice', [], addDays(today(), -5));
  });

  afterEach(async () => {
    await panel.stop();
  });

  it('postponeReminders dates every to-do in one write, with Undo', async () => {
    const due = addDays(today(), 7);
    expect(await postponeReminders([onPage, onSite], due)).toBe(true);
    expect((await all()).map((t) => t.due)).toEqual([due, due]);
    expect(panel.toasts.at(-1).message).toContain('2 to-dos postponed to ');
    await undo();
    expect((await find(onPage)).due).toBe(addDays(today(), -3));
    expect((await find(onSite)).due).toBe(addDays(today(), -5));
  });

  it('markRemindersDone checks every to-do and checklist item, with Undo putting back each item', async () => {
    const checklist = await scopeStoreService.addTodo('page', KEYS.page, 'Pack', [
      { id: 'a', text: 'Shoes', done: true },
      { id: 'b', text: 'Hat', done: false },
    ], addDays(today(), -1));
    expect(await markRemindersDone([onSite, checklist])).toBe(true);
    expect((await find(onSite)).done).toBe(true);
    expect((await find(checklist)).items.map((item) => item.done)).toEqual([true, true]);
    expect(panel.toasts.at(-1).message).toBe('2 to-dos marked as done.');
    await undo();
    expect((await find(onSite)).done).toBe(false);
    expect((await find(checklist)).items.map((item) => item.done)).toEqual([true, false]);
  });

  it('deleteReminders deletes them, with Undo', async () => {
    expect(await deleteReminders([onPage, onSite])).toBe(true);
    expect(await all()).toEqual([]);
    expect(panel.toasts.at(-1).message).toBe('2 to-dos deleted.');
    await undo();
    expect((await all()).map((t) => t.text).sort()).toEqual(['Pay invoice', 'Renew passport']);
  });

  it('counts in its toast only the to-dos saved, leaving out those deleted meanwhile', async () => {
    await scopeStoreService.remove('todos', onSite);
    expect(await postponeReminders([onPage, onSite], addDays(today(), 7))).toBe(true);
    expect(panel.toasts.at(-1).message).toContain('1 to-do postponed to ');
    expect(await markRemindersDone([onPage, onSite])).toBe(true);
    expect(panel.toasts.at(-1).message).toBe('1 to-do marked as done.');
    expect(await deleteReminders([onPage, onSite])).toBe(true);
    expect(panel.toasts.at(-1).message).toBe('1 to-do deleted.');
    await undo();
    expect((await all()).map((t) => t.text)).toEqual(['Renew passport']);
  });

  it('acknowledgeTodos takes them out of the reminder, without a toast', async () => {
    const toasts = panel.toasts.length;
    expect(await acknowledgeTodos([onPage, onSite], Date.now())).toBe(true);
    expect((await all()).map((t) => t.reminder)).toEqual([false, false]);
    expect(panel.toasts.length).toBe(toasts);
  });

  it('openReminderList opens the page (a site: its home page) and acknowledges only its to-dos', async () => {
    const site = { when: 'overdue', scope: 'site', key: KEYS.site, todos: [onSite], since: onSite.due };
    expect(await openReminderList(site, Date.now())).toBe(true);
    expect(panel.fake.tabs.created).toEqual([{ url: 'https://example.com/', index: 1, openerTabId: 1 }]);
    expect((await find(onSite)).reminder).toBe(false);
    expect((await find(onPage)).reminder).toBe(true);
  });

  it('snoozeReminders waits until the snooze ends', async () => {
    const now = new Date(2026, 11, 18, 10).getTime();
    expect(await snoozeReminders('2h', now)).toBe(true);
    expect(settingsService.snoozedUntil).toBe(now + 2 * 60 * 60 * 1000);
  });

  it('each returns false, changes nothing and reports the error when its save fails', async () => {
    const due = addDays(today(), 7);
    expect(await failing('setDueMany', () => postponeReminders([onPage], due))).toBe(false);
    expect(await failing('updateManyWith', () => markRemindersDone([onPage]))).toBe(false);
    expect(await failing('removeMany', () => deleteReminders([onPage]))).toBe(false);
    expect(await failing('acknowledgeReminders', () => acknowledgeTodos([onPage], Date.now()))).toBe(false);
    const snooze = spyOn(settingsService, 'setSnoozedUntil').andCallFake(() => Promise.reject(new Error('quota')));
    expect(await silenceConsole('error', () => snoozeReminders('1h', Date.now()))).toBe(false);
    snooze.restore();
    const stored = await find(onPage);
    expect([stored.due, stored.done, stored.reminder]).toEqual([addDays(today(), -3), false, true]);
    expect(panel.toasts.slice(-5).map((toast) => toast.type)).toEqual(['error', 'error', 'error', 'error', 'error']);
  });
});
