import { OverdueDialogComponent } from '#root/dist/src/app/components/overdue-dialog/overdue-dialog.component.js';
import { addDays, todayString } from '#root/dist/src/app/lib/due-dates.js';
import { scopeStoreService } from '#root/dist/src/app/services/scope-store/scope-store.service.js';
import { settingsService } from '#root/dist/src/app/services/settings/settings.service.js';
import { KEYS, settle, startPanel } from '../../testing/panel.js';

// jsdom doesn't upgrade <a11y-emergency-dialog> (nor move it to <body>): its `open` is a plain
// property here, and the ⋯ menus' items are clicked where they're rendered.
describe('OverdueDialogComponent', () => {
  let panel;
  let dialog;

  const today = () => todayString(Date.now());
  const daysAgo = (days) => addDays(today(), -days);
  const modal = () => document.getElementById('overdue-dialog');
  const isOpen = () => modal().open === true;
  const texts = (selector) => $$(selector).map((el) => el.textContent.trim());
  const lineAction = (index, action) => document.getElementById(`overdue-line-${index}-menu`).querySelector(`[data-action="${action}"]`).click();
  const allAction = (action) => document.getElementById('overdue-all-menu').querySelector(`[data-action="${action}"]`).click();
  const stored = async () => (await scopeStoreService.load(KEYS));
  const mount = async () => {
    const placeholder = document.getElementById('app').appendChild(document.createElement('div'));
    dialog = new OverdueDialogComponent(placeholder);
    dialog.render();
    await settle();
  };
  // A minute-tick at `time` (a local date and time string), Date.now() following it.
  const tickAt = async (time) => {
    const now = spyOn(Date, 'now').andReturn(new Date(time).getTime());
    panel.bus.emit('minute-tick');
    await settle();
    now.restore();
  };

  beforeEach(async () => {
    panel = await startPanel();
  });

  afterEach(async () => {
    dialog?.destroy();
    dialog = null;
    await panel.stop();
  });

  let late;
  let later;
  let onSite;
  // Three overdue to-dos (two on the page, one on the site), one due later, one with no date.
  const seed = async () => {
    late = await scopeStoreService.addTodo('page', KEYS.page, 'Renew passport', [], daysAgo(3));
    later = await scopeStoreService.addTodo('page', KEYS.page, 'Book hotel', [], daysAgo(1));
    onSite = await scopeStoreService.addTodo('site', KEYS.site, 'Pay invoice', [], daysAgo(5));
    await scopeStoreService.addTodo('page', KEYS.page, 'Not yet', [], addDays(today(), 2));
    await scopeStoreService.addTodo('page', KEYS.page, 'No date');
    await mount();
  };


  it('opens when the panel opens, one line per page or site, most overdue first, focus on Acknowledge', async () => {
    await seed();
    expect(isOpen()).toBe(true);
    expect($('.overdue-list__title').textContent).toBe('You have 3 overdue to-dos');
    expect(texts('.overdue-list__label')).toEqual(['example.com (whole site)', 'example.com/docs']);
    expect(texts('.overdue-list__meta')[1]).toContain('2 to-dos · since ');
    expect(texts('.overdue-list__meta')[0]).toContain('1 to-do · since ');
    expect(document.activeElement).toBe($('.overdue-list__acknowledge'));
    expect($('#overdue-line-0-more').getAttribute('aria-label')).toBe('More actions for: example.com (whole site)');
  });

  it('Acknowledge takes them out of the reminder, without editing them, and closes', async () => {
    await seed();
    $('.overdue-list__acknowledge').click();
    await settle();
    expect(isOpen()).toBe(false);
    const content = await stored();
    expect(content.page.todos.filter((t) => t.due && t.due < today()).map((t) => t.reminder)).toEqual([false, false]);
    expect(content.site.todos[0].reminder).toBe(false);
    expect(content.site.todos[0].updatedAt).toBe(onSite.updatedAt);

    // Not shown again the next day: they were acknowledged.
    await tickAt(`${addDays(today(), 1)}T00:01`);
    expect(isOpen()).toBe(false);
  });

  it('follows changes while open, and closes once none is left', async () => {
    await seed();
    await scopeStoreService.update('todos', late, { done: true });
    await settle();
    expect($('.overdue-list__title').textContent).toBe('You have 2 overdue to-dos');
    await scopeStoreService.update('todos', later, { done: true });
    await scopeStoreService.update('todos', onSite, { done: true });
    await settle();
    expect(isOpen()).toBe(false);
  });

  it('Mark all as done checks the line\'s to-dos, with Undo', async () => {
    await seed();
    lineAction(1, 'mark-done');
    await settle();
    expect((await stored()).page.todos.filter((t) => t.done).map((t) => t.text).sort()).toEqual(['Book hotel', 'Renew passport']);
    expect(texts('.overdue-list__label')).toEqual(['example.com (whole site)']);
    expect(panel.toasts.at(-1).message).toBe('2 to-dos marked as done.');
    panel.toasts.at(-1).onAction();
    await settle();
    expect((await stored()).page.todos.filter((t) => t.done)).toEqual([]);
    expect(texts('.overdue-list__label')).toEqual(['example.com (whole site)', 'example.com/docs']);
  });

  it('Delete all deletes the line\'s to-dos, with Undo, and the focus stays in the dialog', async () => {
    await seed();
    $('#overdue-line-0-more').focus();
    lineAction(0, 'delete');
    await settle();
    expect((await stored()).site.todos).toEqual([]);
    expect(panel.toasts.at(-1).message).toBe('1 to-do deleted.');
    expect(document.activeElement).toBe($('#overdue-line-0-more'));
    panel.toasts.at(-1).onAction();
    await settle();
    expect((await stored()).site.todos.map((t) => t.text)).toEqual(['Pay invoice']);
  });

  it('Postpone to… gives the line\'s to-dos a new date, with Undo', async () => {
    await seed();
    lineAction(1, 'postpone');
    const input = $('.overdue-list__postpone .due-picker__input');
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute('min')).toBe(today());
    expect($('.overdue-list__postpone .due-picker__set').textContent).toBe('Postpone');
    expect($('.overdue-list__postpone .due-picker__remove')).toBeFalsy();
    const due = addDays(today(), 7);
    input.value = due;
    $('.overdue-list__postpone form').requestSubmit();
    await settle();
    expect((await stored()).page.todos.filter((t) => t.due === due).length).toBe(2);
    expect(texts('.overdue-list__label')).toEqual(['example.com (whole site)']);
    expect(panel.toasts.at(-1).message).toContain('2 to-dos postponed to ');
    panel.toasts.at(-1).onAction();
    await settle();
    expect((await stored()).page.todos.find((t) => t.id === late.id).due).toBe(daysAgo(3));
  });

  it('Postpone to… closes its field once saved, the focus on the next line\'s menu, whose field stays closed', async () => {
    await seed();
    lineAction(0, 'postpone');
    $('.overdue-list__postpone .due-picker__input').value = addDays(today(), 7);
    $('.overdue-list__postpone form').requestSubmit();
    await settle();
    expect(texts('.overdue-list__label')).toEqual(['example.com/docs']);
    expect($('.due-picker')).toBeFalsy();
    expect(document.activeElement).toBe($('#overdue-line-0-more'));
  });

  it('Postpone to… on the last line puts the focus on the line above', async () => {
    await seed();
    lineAction(1, 'postpone');
    $('.overdue-list__postpone .due-picker__input').value = addDays(today(), 7);
    $('.overdue-list__postpone form').requestSubmit();
    await settle();
    expect($('.due-picker')).toBeFalsy();
    expect(document.activeElement).toBe($('#overdue-line-0-more'));
  });

  it('Postpone to… keeps its field open, the date in it, when the save fails', async () => {
    await seed();
    const failing = spyOn(scopeStoreService, 'setDueMany').andCallFake(() => Promise.reject(new Error('quota')));
    lineAction(0, 'postpone');
    const due = addDays(today(), 7);
    $('.overdue-list__postpone .due-picker__input').value = due;
    await silenceConsole('error', async () => {
      $('.overdue-list__postpone form').requestSubmit();
      await settle();
    });
    failing.restore();
    expect($('[data-line="0"] .overdue-list__postpone .due-picker__input').value).toBe(due);
    expect(texts('.overdue-list__label')).toEqual(['example.com (whole site)', 'example.com/docs']);
  });

  it('Postpone to… keeps the date typed and the focus when a line above leaves', async () => {
    await seed();
    lineAction(1, 'postpone');
    const input = $('.overdue-list__postpone .due-picker__input');
    input.value = addDays(today(), 4);
    input.focus();
    await scopeStoreService.update('todos', onSite, { done: true });
    await settle();
    expect(texts('.overdue-list__label')).toEqual(['example.com/docs']);
    expect($('[data-line="0"] .overdue-list__postpone .due-picker__input')).toBe(input);
    expect(input.value).toBe(addDays(today(), 4));
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute('aria-describedby')).toBe($('[data-line="0"] .overdue-list__label').id);
  });

  it('Postpone to… stays on its own line when another line leaves', async () => {
    await seed();
    lineAction(1, 'postpone');
    lineAction(0, 'delete');
    await settle();
    expect(texts('.overdue-list__label')).toEqual(['example.com/docs']);
    expect($('[data-line="0"] .overdue-list__postpone')).toBeTruthy();

    // And the other way round: its own line gone, the field goes with it.
    panel.toasts.at(-1).onAction();
    await settle();
    lineAction(0, 'postpone');
    await scopeStoreService.update('todos', onSite, { done: true });
    await settle();
    expect(texts('.overdue-list__label')).toEqual(['example.com/docs']);
    expect($('.due-picker')).toBeFalsy();
  });

  it('Postpone to… can be cancelled, the focus back on the line\'s menu', async () => {
    await seed();
    lineAction(0, 'postpone');
    $('.overdue-list__postpone .due-picker__cancel').click();
    expect($('.overdue-list__postpone')).toBeFalsy();
    expect(document.activeElement).toBe($('#overdue-line-0-more'));
  });

  it('shows the menu for all lines with 2 lines or more only', async () => {
    await seed();
    expect($('#overdue-all-more').getAttribute('aria-label')).toBe('More actions for: everything listed');
    lineAction(0, 'mark-done');
    await settle();
    expect($('#overdue-all-more')).toBeFalsy();
  });

  it('Postpone all to… gives every line\'s to-dos a new date from tomorrow on, closes, with Undo', async () => {
    await seed();
    allAction('postpone');
    const input = $('.overdue-list__postpone-all .due-picker__input');
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute('min')).toBe(addDays(today(), 1));
    const due = addDays(today(), 7);
    input.value = due;
    $('.overdue-list__postpone-all form').requestSubmit();
    await settle();
    const content = await stored();
    expect([...content.page.todos, ...content.site.todos].filter((t) => t.due === due).length).toBe(3);
    expect(isOpen()).toBe(false);
    expect(panel.toasts.at(-1).message).toContain('3 to-dos postponed to ');
    panel.toasts.at(-1).onAction();
    await settle();
    const restored = await stored();
    expect(restored.page.todos.find((t) => t.id === late.id).due).toBe(daysAgo(3));
    expect(restored.site.todos[0].due).toBe(daysAgo(5));
  });

  it('Postpone all to… closes a line\'s field, keeps its own when the save fails, and can be cancelled', async () => {
    await seed();
    lineAction(0, 'postpone');
    allAction('postpone');
    expect($('.overdue-list__postpone')).toBeFalsy();
    const failing = spyOn(scopeStoreService, 'setDueMany').andCallFake(() => Promise.reject(new Error('quota')));
    const due = addDays(today(), 7);
    $('.overdue-list__postpone-all .due-picker__input').value = due;
    await silenceConsole('error', async () => {
      $('.overdue-list__postpone-all form').requestSubmit();
      await settle();
    });
    failing.restore();
    expect($('.overdue-list__postpone-all .due-picker__input').value).toBe(due);
    $('.overdue-list__postpone-all .due-picker__cancel').click();
    expect($('.overdue-list__postpone-all')).toBeFalsy();
    expect(document.activeElement).toBe($('#overdue-all-more'));
  });

  it('keeps the focus on the menu for all lines when the lists change', async () => {
    await seed();
    await scopeStoreService.addTodo('page', 'https://example.com/other', 'Call back', [], daysAgo(2));
    await settle();
    $('#overdue-all-more').focus();
    await scopeStoreService.update('todos', onSite, { done: true });
    await settle();
    expect(texts('.overdue-list__label').length).toBe(2);
    expect(document.activeElement).toBe($('#overdue-all-more'));
  });

  it('Postpone all to… closes when fewer than 2 lines are left', async () => {
    await seed();
    allAction('postpone');
    await scopeStoreService.update('todos', onSite, { done: true });
    await settle();
    expect(texts('.overdue-list__label')).toEqual(['example.com/docs']);
    expect($('.overdue-list__postpone-all')).toBeFalsy();
    expect($('#overdue-all-more')).toBeFalsy();
  });

  it('does nothing in the dialog once it has closed while a postponement was being saved', async () => {
    await seed();
    let finish;
    const pending = spyOn(scopeStoreService, 'setDueMany').andCallFake(() => new Promise((resolve) => { finish = resolve; }));
    allAction('postpone');
    $('.overdue-list__postpone-all .due-picker__input').value = addDays(today(), 7);
    $('.overdue-list__postpone-all form').requestSubmit();
    $('.overdue-list__acknowledge').click();
    await settle();
    expect(isOpen()).toBe(false);
    const focused = document.activeElement;
    finish([]);
    await settle();
    pending.restore();
    // Not drawn again: the field is still there as it was (a render would have closed it).
    expect($('.overdue-list__postpone-all')).toBeTruthy();
    expect(document.activeElement).toBe(focused);
  });

  it('Mark all as done changes nothing when the save fails', async () => {
    await seed();
    const failing = spyOn(scopeStoreService, 'updateManyWith').andCallFake(() => Promise.reject(new Error('quota')));
    await silenceConsole('error', async () => {
      allAction('mark-done');
      await settle();
    });
    failing.restore();
    expect(isOpen()).toBe(true);
    expect(texts('.overdue-list__label')).toEqual(['example.com (whole site)', 'example.com/docs']);
    expect(panel.toasts.at(-1).message).toContain('Couldn');
  });

  it('Mark all as done checks every line\'s to-dos, closes, with Undo', async () => {
    await seed();
    allAction('mark-done');
    await settle();
    const content = await stored();
    expect([...content.page.todos, ...content.site.todos].filter((t) => t.done).map((t) => t.text).sort()).toEqual(['Book hotel', 'Pay invoice', 'Renew passport']);
    expect(isOpen()).toBe(false);
    expect(panel.toasts.at(-1).message).toBe('3 to-dos marked as done.');
    panel.toasts.at(-1).onAction();
    await settle();
    const restored = await stored();
    expect([...restored.page.todos, ...restored.site.todos].filter((t) => t.done)).toEqual([]);
  });

  it('Open page opens it in a new tab, takes its line out of the reminder, and closes', async () => {
    await seed();
    lineAction(0, 'open');
    await settle();
    expect(panel.fake.tabs.created).toEqual([{ url: 'https://example.com/', index: 1, openerTabId: 1 }]);
    expect(isOpen()).toBe(false);
    const content = await stored();
    expect(content.site.todos[0].reminder).toBe(false);
    expect(content.page.todos.find((t) => t.id === late.id).reminder).toBe(true);
  });

  it('Remind me later waits as long as picked, then shows it again', async () => {
    await seed();
    const select = $('.overdue-list__snooze-select');
    select.value = '2h';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
    const before = Date.now();
    $('.overdue-list__snooze-button').click();
    await settle();
    expect(isOpen()).toBe(false);
    expect(settingsService.snoozedUntil).toBeGreaterThan(before + 2 * 60 * 60 * 1000 - 1);
    expect(settingsService.snoozedUntil).toBeLessThan(Date.now() + 2 * 60 * 60 * 1000 + 1);

    await tickAt(settingsService.snoozedUntil - 60 * 1000);
    expect(isOpen()).toBe(false);
    await tickAt(settingsService.snoozedUntil + 1000);
    expect(isOpen()).toBe(true);
  });

  it('Don\'t show this again turns Reminders off when it closes', async () => {
    await seed();
    const box = $('.overdue-list__opt-out-box');
    box.checked = true;
    box.dispatchEvent(new window.Event('change', { bubbles: true }));
    $('.overdue-list__acknowledge').click();
    await settle();
    expect(isOpen()).toBe(false);
    expect(settingsService.remindersEnabled).toBe(false);
  });

  it('closes when Reminders are turned off (here or in another window)', async () => {
    await seed();
    await settingsService.setRemindersEnabled(false);
    await settle();
    expect(isOpen()).toBe(false);
  });

  it('stays closed with no overdue to-do, and doesn\'t open on a change made in the panel', async () => {
    await mount();
    expect(isOpen()).toBe(false);
    // Reopening an overdue to-do puts it back in the reminder: its editor mustn't be covered.
    await scopeStoreService.addTodo('page', KEYS.page, 'Late', [], daysAgo(2));
    await settle();
    expect(isOpen()).toBe(false);
  });

  it('opens at midnight, when to-dos become overdue', async () => {
    await settingsService.setRemindTodayEnabled(false);
    await scopeStoreService.addTodo('page', KEYS.page, 'Due today', [], today());
    await mount();
    expect(isOpen()).toBe(false);
    await tickAt(`${today()}T12:00`);
    expect(isOpen()).toBe(false);
    await tickAt(`${addDays(today(), 1)}T00:01`);
    expect(isOpen()).toBe(true);
  });

  it('lists the to-dos due today too, by default', async () => {
    await scopeStoreService.addTodo('page', KEYS.page, 'Call back', [], today());
    await scopeStoreService.addTodo('page', KEYS.page, 'Reply', [], today());
    await mount();
    expect(isOpen()).toBe(true);
    expect($('.overdue-list__title').textContent).toBe('You have 2 to-dos due today');
    expect($('.overdue-list__heading')).toBeFalsy();
    expect(texts('.overdue-list__meta')).toEqual(['2 to-dos']);
    // Postponed to tomorrow at the earliest.
    lineAction(0, 'postpone');
    expect($('.overdue-list__postpone .due-picker__input').getAttribute('min')).toBe(addDays(today(), 1));
    expect($('.overdue-list__postpone .due-picker__field').getAttribute('range-underflow-message')).toBe('Pick a date after today.');
  });

  it('heads the overdue and the due today lines apart when both show', async () => {
    await scopeStoreService.addTodo('page', KEYS.page, 'Call back', [], today());
    await seed();
    expect($('.overdue-list__title').textContent).toBe('You have to-dos overdue and due today');
    expect(texts('.overdue-list__heading')).toEqual(['Overdue (3)', 'Due today (1)']);
    expect($$('.overdue-list__lines').map((list) => list.getAttribute('aria-labelledby'))).toEqual(['overdue-list-overdue', 'overdue-list-today']);
    expect(texts('.overdue-list__label')).toEqual(['example.com (whole site)', 'example.com/docs', 'example.com/docs']);
    expect($$('.overdue-list__line').map((line) => line.dataset.line)).toEqual(['0', '1', '2']);

    // Turned off (here or in another window): only the overdue ones are left.
    await settingsService.setRemindTodayEnabled(false);
    await settle();
    expect($('.overdue-list__title').textContent).toBe('You have 3 overdue to-dos');
    expect($('.overdue-list__heading')).toBeFalsy();
  });

  it('Acknowledge leaves out the to-dos due today for the day, and lists them again once overdue', async () => {
    const due = await scopeStoreService.addTodo('page', KEYS.page, 'Call back', [], today());
    await mount();
    $('.overdue-list__acknowledge').click();
    await settle();
    expect(isOpen()).toBe(false);
    const stored = (await scopeStoreService.load(KEYS)).page.todos[0];
    expect([stored.dueTodaySeen, stored.reminder, stored.updatedAt]).toEqual([today(), true, due.updatedAt]);

    dialog.destroy();
    await mount();
    expect(isOpen()).toBe(false);
    await tickAt(`${addDays(today(), 1)}T00:01`);
    expect(isOpen()).toBe(true);
  });

  it('stays closed with Reminders off, while snoozed, or once acknowledged', async () => {
    const todo = await scopeStoreService.addTodo('page', KEYS.page, 'Late', [], daysAgo(2));
    await settingsService.setRemindersEnabled(false);
    await mount();
    expect(isOpen()).toBe(false);
    dialog.destroy();

    await settingsService.setRemindersEnabled(true);
    await settingsService.setSnoozedUntil(Date.now() + 60 * 60 * 1000);
    await mount();
    expect(isOpen()).toBe(false);
    dialog.destroy();

    await settingsService.setSnoozedUntil(0);
    await scopeStoreService.setReminders([todo], false);
    await mount();
    expect(isOpen()).toBe(false);
  });
});
