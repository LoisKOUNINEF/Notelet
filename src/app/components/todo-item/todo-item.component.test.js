import { SidebarComponent } from '#root/dist/src/app/components/sidebar/sidebar.component.js';
import { scopeStoreService } from '#root/dist/src/app/services/scope-store/scope-store.service.js';
import { settingsService } from '#root/dist/src/app/services/settings/settings.service.js';
import { formatDue } from '#root/dist/src/app/lib/todo-due.js';
import { addDays, todayString } from '#root/dist/src/app/lib/due-dates.js';
import { confirmService } from '#root/dist/src/app/services/confirm/confirm.service.js';
import { installFakeClipboard, uninstallFakeClipboard } from '../../testing/fake-clipboard.js';
import { installFakeDownloads, uninstallFakeDownloads } from '../../testing/fake-downloads.js';
import { KEYS, keydown, mouseClick, settle, startPanel } from '../../testing/panel.js';

// A to-do's item in the page.
const item = (todo) => $(`[data-todo-id="${todo.id}"]`);

// Items are tested in their list, in the panel: their actions go through the store and come back as a new list.
// A to-do's text is beside its checkbox, which it labels (aria-labelledby).
describe('TodoItemComponent', () => {
  let panel;
  let sidebar;
  let todos;

  const checkbox = (todo) => item(todo).querySelector('.todo-item__checkbox');
  const labels = () => $$('.todo-item__text').map((el) => el.textContent);
  const stored = async () => (await scopeStoreService.load(KEYS)).page.todos;
  const check = async (todo, checked = true) => {
    checkbox(todo).checked = checked;
    checkbox(todo).dispatchEvent(new window.Event('change', { bubbles: true }));
    await settle();
  };

  beforeEach(async () => {
    panel = await startPanel({ settings: { contentKind: 'todos' } });
    const now = spyOn(Date, 'now');
    todos = [];
    for (const [i, text] of ['First', 'Second', 'Third'].entries()) {
      now.andReturn(1_000_000 + i);
      todos.push(await scopeStoreService.addTodo('page', KEYS.page, text));
    }
    now.restore();
    sidebar = new SidebarComponent('#app');
    sidebar.render();
    await settle();
  });

  afterEach(async () => {
    sidebar.destroy();
    await panel.stop();
  });

  it('is a labelled checkbox with actions described by its text, inside its list item', () => {
    const el = item(todos[0]);
    expect(labels()).toEqual(['First', 'Second', 'Third']);
    expect(el.classList.contains('todo-item')).toBe(true);
    expect(el.parentElement.tagName).toBe('LI');
    expect(checkbox(todos[0]).checked).toBe(false);

    const checkId = el.querySelector('.todo-item__text').id;
    expect(checkbox(todos[0]).getAttribute('aria-labelledby')).toBe(checkId);
    // The reorder handle is described by the reorder help, "⋯" and the arrow name the to-do in their label.
    el.querySelectorAll('button:not(.todo-item__handle):not(.item-menu__trigger):not(.todo-item__toggle)').forEach((button) => expect(button.getAttribute('aria-describedby')).toBe(checkId));
  });

  it('with "Done" open, checks a to-do, moves it below the open ones and keeps focus on its checkbox', async () => {
    await settingsService.setDoneExpanded(true);
    checkbox(todos[0]).focus();
    await check(todos[0]);

    expect((await stored()).find((t) => t.id === todos[0].id).done).toBe(true);
    expect(labels()).toEqual(['Second', 'Third', 'First']);
    expect(item(todos[0]).classList.contains('todo-item--done')).toBe(true);
    expect(checkbox(todos[0]).checked).toBe(true);
    expect(document.activeElement).toBe(checkbox(todos[0]));
  });

  it('puts the to-do just checked last, after those checked before it', async () => {
    // Fixed times: two checks in the same millisecond would tie on doneAt.
    const now = spyOn(Date, 'now').andReturn(2_000_000);
    await check(todos[1]);
    now.andReturn(3_000_000);
    await check(todos[0]);
    now.restore();
    expect(labels()).toEqual(['Third', 'Second', 'First']);
  });

  it('unchecks a to-do back among the open ones', async () => {
    await check(todos[0]);
    await check(todos[0], false);

    expect(labels()).toEqual(['First', 'Second', 'Third']);
    expect(item(todos[0]).classList.contains('todo-item--done')).toBe(false);
  });

  it('counts only open to-dos on the tab', async () => {
    const hidden = () => $('#scope-tab-page .a11y-visually-hidden').textContent;
    expect(hidden()).toBe(', 3 to-dos');
    await check(todos[0]);
    expect(hidden()).toBe(', 2 to-dos');
  });

  it('edits in place: Enter saves, focus goes back to Edit', async () => {
    item(todos[1]).querySelector('.todo-item__edit').click();
    const input = item(todos[1]).querySelector('.todo-editor__input');
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('Second');

    input.value = 'Second, revised';
    item(todos[1]).querySelector('button[type="submit"]').click();
    await settle();

    expect((await stored()).find((t) => t.id === todos[1].id).text).toBe('Second, revised');
    expect(item(todos[1]).querySelector('.todo-item__text').textContent).toBe('Second, revised');
    expect(document.activeElement).toBe(item(todos[1]).querySelector('.todo-item__edit'));
  });

  it('saves an edit on a click outside it, without moving the focus to Edit', async () => {
    item(todos[1]).querySelector('.todo-item__edit').click();
    item(todos[1]).querySelector('.todo-editor__input').value = 'Second, revised';
    mouseClick(document.getElementById('app'));
    await settle();

    expect((await stored()).find((t) => t.id === todos[1].id).text).toBe('Second, revised');
    expect(item(todos[1]).querySelector('.todo-editor__input')).toBeFalsy();
    expect(document.activeElement).not.toBe(item(todos[1]).querySelector('.todo-item__edit'));
  });

  it('on a click outside an edit, closes it unchanged, and leaves it open with a blank name', async () => {
    const set = spyOn(panel.fake.storage.local, 'set');
    item(todos[0]).querySelector('.todo-item__edit').click();
    mouseClick(document.getElementById('app'));
    await settle();
    expect(set.callCount).toBe(0);
    set.restore();
    expect(item(todos[0]).querySelector('.todo-editor__input')).toBeFalsy();

    item(todos[0]).querySelector('.todo-item__edit').click();
    item(todos[0]).querySelector('.todo-editor__input').value = '  ';
    mouseClick(document.getElementById('app'));
    await settle();
    expect(item(todos[0]).querySelector('.todo-editor__input')).toBeTruthy();
    expect((await stored()).find((t) => t.id === todos[0].id).text).toBe('First');
  });

  it('saves an edit when another to-do is clicked, which opens', async () => {
    item(todos[0]).querySelector('.todo-item__edit').click();
    item(todos[0]).querySelector('.todo-editor__input').value = 'First, revised';
    mouseClick(item(todos[1]).querySelector('.todo-item__edit'));
    await settle();

    expect((await stored()).find((t) => t.id === todos[0].id).text).toBe('First, revised');
    expect(item(todos[0]).querySelector('.todo-editor__input')).toBeFalsy();
    expect(item(todos[1]).querySelector('.todo-editor__input')).toBeTruthy();
  });

  it('cancels an edit with Escape, without saving', async () => {
    item(todos[1]).querySelector('.todo-item__edit').click();
    item(todos[1]).querySelector('.todo-editor__input').value = 'Discarded';
    keydown(item(todos[1]).querySelector('.todo-editor__input'), 'Escape');
    await settle();

    expect(labels()).toEqual(['First', 'Second', 'Third']);
    expect(document.activeElement).toBe(item(todos[1]).querySelector('.todo-item__edit'));
  });

  it('refuses to save an empty to-do', async () => {
    item(todos[1]).querySelector('.todo-item__edit').click();
    item(todos[1]).querySelector('.todo-editor__input').value = '   ';
    item(todos[1]).querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await settle();

    expect((await stored()).find((t) => t.id === todos[1].id).text).toBe('Second');
    expect(item(todos[1]).querySelector('.todo-editor__input')).toBeTruthy();
  });

  it('deletes a to-do, offers to undo it, and moves focus to the next one', async () => {
    item(todos[1]).querySelector('.todo-item__delete').click();
    await settle();

    expect(labels()).toEqual(['First', 'Third']);
    expect(document.activeElement).toBe(checkbox(todos[2]));
    const toast = panel.toasts.at(-1);
    expect(toast.message).toBe('To-do “Second” deleted.');
    expect(toast.actionText).toBe('Undo');

    toast.onAction();
    await settle();
    expect(labels()).toEqual(['First', 'Second', 'Third']);
  });

  it('moves focus to the next to-do after deleting the first one twice in a row', async () => {
    // Kept items keep the index they were created with: the focus goes by where they are now.
    const fourth = await scopeStoreService.addTodo('page', KEYS.page, 'Fourth');
    await settle();
    expect(labels()).toEqual(['First', 'Second', 'Third', 'Fourth']);
    item(todos[0]).querySelector('.todo-item__delete').click();
    await settle();
    expect(document.activeElement).toBe(checkbox(todos[1]));
    item(todos[1]).querySelector('.todo-item__delete').click();
    await settle();
    expect(labels()).toEqual(['Third', 'Fourth']);
    expect(document.activeElement).toBe(checkbox(todos[2]));
    expect(document.activeElement).not.toBe(checkbox(fourth));
  });

  it('moves focus to the quick add once the last to-do is deleted', async () => {
    for (const todo of [todos[2], todos[1], todos[0]]) {
      item(todo).querySelector('.todo-item__delete').click();
      await settle();
    }
    expect(document.activeElement).toBe($('.todo-composer__input'));
    expect($('.todo-list__items')).toBeFalsy();
  });

  it('reports a failed check and shows the to-do as it still is', async () => {
    // Already open: the failure is the to-do's save, not the group's.
    await settingsService.setDoneExpanded(true);
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    await check(todos[0]);

    expect(panel.toasts.at(-1)).toEqual({ message: 'Couldn\'t update to-do “First”. Quota exceeded.', type: 'error', duration: 6000 });
    expect(checkbox(todos[0]).checked).toBe(false);
  });

  it('leaves edit mode without saving when the text is unchanged', async () => {
    const set = spyOn(panel.fake.storage.local, 'set');
    item(todos[0]).querySelector('.todo-item__edit').click();
    item(todos[0]).querySelector('button[type="submit"]').click();
    await settle();

    expect(set.callCount).toBe(0);
    set.restore();
    expect(item(todos[0]).querySelector('.todo-editor__input')).toBeFalsy();
    expect(document.activeElement).toBe(item(todos[0]).querySelector('.todo-item__edit'));
  });

  it('ignores keys other than Escape while editing', () => {
    item(todos[0]).querySelector('.todo-item__edit').click();
    keydown(item(todos[0]).querySelector('.todo-editor__input'), 'a');
    expect(item(todos[0]).querySelector('.todo-editor__input')).toBeTruthy();
  });

  it('reports a failed save and stays in edit mode', async () => {
    item(todos[0]).querySelector('.todo-item__edit').click();
    item(todos[0]).querySelector('.todo-editor__input').value = 'Renamed';
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    item(todos[0]).querySelector('button[type="submit"]').click();
    await settle();

    expect(panel.toasts.at(-1)).toEqual({ message: 'Couldn\'t save to-do “First”. Quota exceeded.', type: 'error', duration: 6000 });
    expect(item(todos[0]).querySelector('.todo-editor__input').value).toBe('Renamed');
  });

  it('reports a failed delete and keeps the to-do', async () => {
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    item(todos[1]).querySelector('.todo-item__delete').click();
    await settle();

    expect(panel.toasts.at(-1)).toEqual({ message: 'Couldn\'t delete to-do “Second”. Quota exceeded.', type: 'error', duration: 6000 });
    expect(labels()).toEqual(['First', 'Second', 'Third']);
  });

  it('reports a failed undo', async () => {
    item(todos[1]).querySelector('.todo-item__delete').click();
    await settle();
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    panel.toasts.at(-1).onAction();
    await settle();

    expect(panel.toasts.at(-1)).toEqual({ message: 'Couldn\'t restore to-do “Second”. Quota exceeded.', type: 'error', duration: 6000 });
    expect(labels()).toEqual(['First', 'Third']);
  });

  it('with "Done" collapsed, unfolds it to show the checked to-do there, focus still on its checkbox', async () => {
    checkbox(todos[1]).focus();
    await check(todos[1]);

    expect(settingsService.doneExpanded).toBe(true);
    expect(item(todos[1]).closest('ul').hidden).toBe(false);
    expect(item(todos[1]).closest('[data-catalog]').dataset.catalog).toBe('done-todos');
    expect(document.activeElement).toBe(checkbox(todos[1]));
    // It's in view: its checkbox undoes it, no toast needed.
    expect(panel.toasts.length).toBe(0);
  });

  it('when "Done" can\'t be unfolded, hides the checked to-do and moves focus to the next open one', async () => {
    // The setting's save fails, the to-do's goes through.
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    checkbox(todos[1]).focus();
    await check(todos[1]);

    expect(settingsService.doneExpanded).toBe(false);
    expect(item(todos[1]).closest('ul').hidden).toBe(true);
    expect(item(todos[1]).closest('[data-catalog]').dataset.catalog).toBe('done-todos');
    expect(document.activeElement).toBe(checkbox(todos[2]));
    const toast = panel.toasts.at(-1);
    expect(toast.message).toBe('To-do “Second” marked as done.');
    expect(toast.type).toBe('success');
    expect(toast.actionText).toBe('Undo');
  });

  it('undoes a check hidden in a "Done" that couldn\'t be unfolded', async () => {
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    await check(todos[0]);
    panel.toasts.at(-1).onAction();
    await settle();

    expect((await stored()).find((t) => t.id === todos[0].id).done).toBe(false);
    expect(item(todos[0]).closest('[data-catalog]').dataset.catalog).toBe('open-todos');
  });

  it('reports a failed undo of a check', async () => {
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    await check(todos[0]);
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    panel.toasts.at(-1).onAction();
    await settle();
    expect(panel.toasts.at(-1)).toEqual({ message: 'Couldn\'t update to-do “First”. Quota exceeded.', type: 'error', duration: 6000 });
  });

  it('keeps focus inside its own group when a done to-do is deleted', async () => {
    await settingsService.setDoneExpanded(true);
    await check(todos[0]);
    await check(todos[1]);
    const doneDelete = (todo) => item(todo).querySelector('.todo-item__delete');

    doneDelete(todos[0]).click();
    await settle();
    expect(document.activeElement).toBe(checkbox(todos[1]));
  });

  it('opens the editor on a click on its text or its card, without checking it', async () => {
    item(todos[1]).querySelector('.todo-item__text').click();
    await settle();
    expect(item(todos[1]).querySelector('.todo-editor')).toBeTruthy();
    expect(document.activeElement).toBe(item(todos[1]).querySelector('.todo-editor__input'));
    expect((await stored()).find((t) => t.id === todos[1].id).done).toBe(false);

    item(todos[0]).click();
    expect(item(todos[0]).querySelector('.todo-editor')).toBeTruthy();
  });

  it('checks a to-do from its checkbox only, without opening the editor', async () => {
    await check(todos[0]);
    expect((await stored()).find((t) => t.id === todos[0].id).done).toBe(true);
    expect($('.todo-editor')).toBeFalsy();
  });

  it('does nothing on a click on a done to-do', async () => {
    await settingsService.setDoneExpanded(true);
    await check(todos[0]);
    item(todos[0]).querySelector('.todo-item__text').click();
    item(todos[0]).click();
    expect(item(todos[0]).querySelector('.todo-editor')).toBeFalsy();
    expect((await stored()).find((t) => t.id === todos[0].id).done).toBe(true);
  });
});

describe('TodoItemComponent - actions menu', () => {
  let panel;
  let sidebar;
  let todos;

  const menuItem = (todo) => document.getElementById(`todo-${todo.id}-menu`).querySelector('[data-action="move"]');
  const content = async () => scopeStoreService.load(KEYS);
  const mount = async () => {
    sidebar = new SidebarComponent('#app');
    sidebar.render();
    await settle();
  };

  beforeEach(async () => {
    panel = await startPanel({ settings: { contentKind: 'todos' } });
    const now = spyOn(Date, 'now');
    todos = [];
    for (const [i, text] of ['First', 'Second'].entries()) {
      now.andReturn(1_000_000 + i);
      todos.push(await scopeStoreService.addTodo('page', KEYS.page, text));
    }
    now.restore();
    await scopeStoreService.addTodo('site', KEYS.site, 'Already on the site');
    await mount();
  });

  afterEach(async () => {
    sidebar.destroy();
    await panel.stop();
  });

  it('has a "More actions" trigger per to-do, opening a menu with the move', () => {
    const trigger = item(todos[0]).querySelector('.item-menu__trigger');
    expect(trigger.getAttribute('aria-label')).toBe('More actions for: First');
    const menu = document.getElementById(`todo-${todos[0].id}-menu`);
    expect(menu.getAttribute('anchor')).toBe(trigger.id);
    expect(menuItem(todos[0]).textContent).toBe('Move to this site');
  });

  it('moves a to-do to the top of the site\'s list, with focus on the next one', async () => {
    item(todos[0]).querySelector('.item-menu__trigger').focus();
    menuItem(todos[0]).click();
    await settle();

    const stored = await content();
    expect(stored.page.todos.map((t) => t.text)).toEqual(['Second']);
    expect(stored.site.todos.map((t) => t.text)).toEqual(['First', 'Already on the site']);
    const toast = panel.toasts.at(-1);
    expect(toast.message).toBe('To-do “First” moved to this site.');
    expect(toast.type).toBe('success');
    expect(toast.actionText).toBe('Undo');
    expect(document.activeElement).toBe(item(todos[1]).querySelector('.todo-item__checkbox'));
    expect($('#scope-tab-page .a11y-visually-hidden').textContent).toBe(', 1 to-do');
    expect($('#scope-tab-site .a11y-visually-hidden').textContent).toBe(', 2 to-dos');
  });

  it('undoes a move: the to-do is back at its place', async () => {
    menuItem(todos[0]).click();
    await settle();
    panel.toasts.at(-1).onAction();
    await settle();

    const stored = await content();
    expect(stored.page.todos.map((t) => t.text)).toEqual(['First', 'Second']);
    expect(stored.site.todos.map((t) => t.text)).toEqual(['Already on the site']);
    expect(item(todos[0])).toBeTruthy();
  });

  it('offers "Move to this page" on the site\'s to-dos', async () => {
    $('#scope-tab-site').click();
    const [siteTodo] = (await content()).site.todos;
    expect(menuItem(siteTodo).textContent).toBe('Move to this page');
    menuItem(siteTodo).click();
    await settle();
    expect(panel.toasts.at(-1).message).toBe('To-do “Already on the site” moved to this page.');
    expect((await content()).page.todos[0].text).toBe('Already on the site');
  });

  it('offers "Mark as undone", Delete, and a menu with only "Copy" and the downloads on a done to-do', async () => {
    const done = await scopeStoreService.update('todos', todos[1], { done: true });
    await settle();
    expect([...item(done).querySelectorAll('.todo-item__actions button')].map((b) => b.textContent)).toEqual(['Mark as undone', 'Delete', '⋯']);
    expect([...document.getElementById(`todo-${done.id}-menu`).querySelectorAll('[role="menuitem"]')].map((m) => m.textContent)).toEqual(['Copy to clipboard', 'Download']);

    // Unchecked, it gets its actions back.
    item(done).querySelector('.todo-item__checkbox').click();
    await settle();
    expect([...item(done).querySelectorAll('.todo-item__actions button')].map((b) => b.textContent)).toEqual(['Edit', 'Delete', '⋯']);
  });

  it('offers "Mark as done" after "Copy" and the downloads in a single to-do\'s menu: checked as from its checkbox, focus on it', async () => {
    const menu = document.getElementById(`todo-${todos[0].id}-menu`);
    expect([...menu.querySelectorAll('[role="menuitem"]')].slice(0, 3).map((m) => m.textContent)).toEqual(['Copy to clipboard', 'Download', 'Mark as done']);
    menu.querySelector('[data-action="mark-done"]').click();
    await settle();

    expect((await content()).page.todos.find((t) => t.id === todos[0].id).done).toBe(true);
    expect(settingsService.doneExpanded).toBe(true);
    expect(item(todos[0]).closest('[data-catalog]').dataset.catalog).toBe('done-todos');
    expect(document.activeElement).toBe(item(todos[0]).querySelector('.todo-item__checkbox'));
  });

  it('reopens a done to-do with "Mark as undone", focus on its checkbox', async () => {
    await settingsService.setDoneExpanded(true);
    const done = await scopeStoreService.update('todos', todos[1], { done: true });
    await settle();
    item(done).querySelector('.todo-item__undone').click();
    await settle();

    expect((await content()).page.todos.find((t) => t.id === done.id).done).toBe(false);
    expect(item(done).closest('[data-catalog]').dataset.catalog).toBe('open-todos');
    expect(document.activeElement).toBe(item(done).querySelector('.todo-item__checkbox'));
    const toast = panel.toasts.at(-1);
    expect(toast.message).toBe('To-do “Second” marked as undone.');
    expect(toast.actionText).toBe('Undo');

    // Undo puts it back in "Done".
    toast.onAction();
    await settle();
    expect((await content()).page.todos.find((t) => t.id === done.id).done).toBe(true);
    expect(item(done).closest('[data-catalog]').dataset.catalog).toBe('done-todos');
  });

  it('offers Undo when a done to-do is unchecked from its checkbox too', async () => {
    const done = await scopeStoreService.update('todos', todos[1], { done: true });
    await settle();
    item(done).querySelector('.todo-item__checkbox').click();
    await settle();
    expect(panel.toasts.at(-1).message).toBe('To-do “Second” marked as undone.');
  });

  it('ignores clicks in the menu outside its items', async () => {
    const set = spyOn(panel.fake.storage.local, 'set');
    document.getElementById(`todo-${todos[0].id}-menu`).click();
    await settle();
    expect(set.callCount).toBe(0);
    set.restore();
  });

  it('reports a failed move and keeps the to-do', async () => {
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    menuItem(todos[0]).click();
    await settle();
    expect(panel.toasts.at(-1)).toEqual({ message: 'Couldn\'t move to-do “First”. Quota exceeded.', type: 'error', duration: 6000 });
    expect((await content()).page.todos.map((t) => t.text)).toEqual(['First', 'Second']);
  });

  it('keeps one menu per to-do through re-renders, and none in edit mode', async () => {
    const count = (todo) => $$(`[id="todo-${todo.id}-menu"]`).length;
    await check(todos[0]);
    await check(todos[0], false);
    expect(count(todos[0])).toBe(1);

    item(todos[1]).querySelector('.todo-item__edit').click();
    expect(count(todos[1])).toBe(0);
  });

  it('measures again whether it fits once the text size changes', () => {
    const toggle = () => item(todos[0]).querySelector('.todo-item__toggle');
    expect(toggle().hidden).toBe(true);
    // Larger text: it no longer fits (jsdom lays nothing out, so the overflow is faked).
    Object.defineProperty(HTMLSpanElement.prototype, 'scrollWidth', { configurable: true, get: () => 500 });
    Object.defineProperty(HTMLSpanElement.prototype, 'clientWidth', { configurable: true, get: () => 100 });
    try {
      panel.bus.emit('text-size-changed');
      expect(toggle().hidden).toBe(false);
      expect(item(todos[0]).classList.contains('todo-item--wrapped')).toBe(true);
    } finally {
      delete HTMLSpanElement.prototype.scrollWidth;
      delete HTMLSpanElement.prototype.clientWidth;
    }
  });

  it('offers to fold a to-do too long for one line, its actions on a row of their own while unfolded', async () => {
    const toggle = (todo) => item(todo).querySelector('.todo-item__toggle');
    // One that fits: no arrow, its actions beside it.
    expect(toggle(todos[0]).hidden).toBe(true);
    expect(item(todos[0]).classList.contains('todo-item--wrapped')).toBe(false);

    // jsdom lays nothing out: every span overflows its width here.
    Object.defineProperty(HTMLSpanElement.prototype, 'scrollWidth', { configurable: true, get: () => 500 });
    Object.defineProperty(HTMLSpanElement.prototype, 'clientWidth', { configurable: true, get: () => 100 });
    try {
      const long = await scopeStoreService.addTodo('page', KEYS.page, 'A to-do too long to fit on one line');
      await settle();
      const text = () => item(long).querySelector('.todo-item__text');
      expect(toggle(long).hidden).toBe(false);
      expect(toggle(long).getAttribute('aria-expanded')).toBe('true');
      expect(toggle(long).getAttribute('aria-controls')).toBe(text().id);
      expect(toggle(long).getAttribute('aria-label')).toBe('Details: A to-do too long to fit on one line');
      expect(item(long).classList.contains('todo-item--wrapped')).toBe(true);

      toggle(long).click();
      expect(document.activeElement).toBe(toggle(long));
      await settle();
      expect(toggle(long).getAttribute('aria-expanded')).toBe('false');
      expect(text().classList.contains('todo-item__text--folded')).toBe(true);
      expect(text().textContent).toBe('A to-do too long to fit on one line');
      // Folded, it's one line: its actions go back beside it.
      expect(item(long).classList.contains('todo-item--wrapped')).toBe(false);
      expect(document.activeElement).toBe(toggle(long));
      const saved = (await scopeStoreService.load(KEYS)).page.todos.find((t) => t.id === long.id);
      expect(saved.collapsed).toBe(true);
      expect(saved.updatedAt).toBe(long.updatedAt);

      // A click on its text still opens the editor.
      text().click();
      expect(item(long).querySelector('.todo-editor__input').value).toBe('A to-do too long to fit on one line');
      item(long).querySelector('.todo-editor__cancel').click();

      toggle(long).click();
      await settle();
      expect(text().classList.contains('todo-item__text--folded')).toBe(false);
      expect((await scopeStoreService.load(KEYS)).page.todos.find((t) => t.id === long.id).collapsed).toBeUndefined();
    } finally {
      delete HTMLSpanElement.prototype.scrollWidth;
      delete HTMLSpanElement.prototype.clientWidth;
    }
  });

  it('reports a failed fold and shows the to-do unfolded again', async () => {
    Object.defineProperty(HTMLSpanElement.prototype, 'scrollWidth', { configurable: true, get: () => 500 });
    Object.defineProperty(HTMLSpanElement.prototype, 'clientWidth', { configurable: true, get: () => 100 });
    try {
      const long = await scopeStoreService.addTodo('page', KEYS.page, 'A to-do too long to fit on one line');
      await settle();
      panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
      item(long).querySelector('.todo-item__toggle').click();
      await settle();
      expect(panel.toasts.at(-1)).toEqual({ message: 'Couldn\'t update to-do “A to-do too long to…”. Quota exceeded.', type: 'error', duration: 6000 });
      expect(item(long).querySelector('.todo-item__toggle').getAttribute('aria-expanded')).toBe('true');
      expect(item(long).querySelector('.todo-item__text--folded')).toBeFalsy();
    } finally {
      delete HTMLSpanElement.prototype.scrollWidth;
      delete HTMLSpanElement.prototype.clientWidth;
    }
  });

  async function check(todo, checked = true) {
    const box = item(todo).querySelector('.todo-item__checkbox');
    box.checked = checked;
    box.dispatchEvent(new window.Event('change', { bubbles: true }));
    await settle();
  }
});


describe('TodoItemComponent - checklists', () => {
  let panel;
  let sidebar;
  let list;
  let single;

  const stored = async (id) => (await scopeStoreService.load(KEYS)).page.todos.find((t) => t.id === id);
  const itemLabels = (todo) => [...item(todo).querySelectorAll('.checklist-item__text')].map((el) => el.textContent);
  const checkItem = async (todo, id) => {
    const box = item(todo).querySelector(`[data-item-id="${id}"] .checklist-item__checkbox`);
    box.checked = true;
    box.dispatchEvent(new window.Event('change', { bubbles: true }));
    await settle();
  };
  const submit = async (form) => {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await settle();
  };
  const mount = async () => {
    sidebar = new SidebarComponent('#app');
    sidebar.render();
    await settle();
  };

  beforeEach(async () => {
    panel = await startPanel({ settings: { contentKind: 'todos' } });
    list = await scopeStoreService.addTodo('page', KEYS.page, 'Groceries', [
      { id: 'a', text: 'Milk', done: true },
      { id: 'b', text: 'Eggs', done: false },
    ]);
    single = await scopeStoreService.addTodo('page', KEYS.page, 'Call back');
    await mount();
  });

  afterEach(async () => {
    sidebar?.destroy();
    sidebar = null;
    await panel.stop();
  });

  it('shows a checklist by its name, how much of it is done, and its items, with no checkbox of its own', () => {
    expect(item(list).querySelector('.todo-item__checkbox')).toBeFalsy();
    expect(item(list).querySelector('.todo-item__title').textContent).toBe('Groceries · 1 of 2 done');
    expect(item(list).querySelector('.todo-item__checklist').getAttribute('aria-label')).toBe('Groceries');
    expect(itemLabels(list)).toEqual(['Milk', 'Eggs']);
    expect(item(list).querySelector('.todo-item__edit').getAttribute('aria-describedby')).toBe(item(list).querySelector('.todo-item__title').id);
    // Counted as one open to-do, like a single one.
    expect($('#kind-tab-todos .a11y-visually-hidden').textContent).toBe(', 2 open');
  });

  it('keeps its items as they are when its date picker opens', () => {
    const milk = item(list).querySelector('[data-item-id="a"]');
    document.getElementById(`todo-${list.id}-menu`).querySelector('[data-action="set-due"]').click();
    expect(item(list).querySelector('.due-picker')).toBeTruthy();
    expect(item(list).querySelector('[data-item-id="a"]')).toBe(milk);
  });

  it('adds an item from the checklist, keeping focus in the field', async () => {
    item(list).querySelector('.checklist-add__input').value = 'Bread';
    await submit(item(list).querySelector('.checklist-add'));
    expect((await stored(list.id)).items.map((i) => i.text)).toEqual(['Milk', 'Eggs', 'Bread']);
    expect(document.activeElement).toBe(item(list).querySelector('.checklist-add__input'));
  });

  it('adds an item once, however many times the form is sent before it\'s saved', async () => {
    const form = item(list).querySelector('.checklist-add');
    item(list).querySelector('.checklist-add__input').value = 'Bread';
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect((await stored(list.id)).items.map((i) => i.text)).toEqual(['Milk', 'Eggs', 'Bread']);
  });

  it('gives the item back to its field when it can\'t be added', async () => {
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    item(list).querySelector('.checklist-add__input').value = 'Bread';
    await submit(item(list).querySelector('.checklist-add'));
    expect(item(list).querySelector('.checklist-add__input').value).toBe('Bread');
    expect(panel.toasts.map((t) => t.type)).toEqual(['error']);
  });

  it('moves to "Done" once every item is checked, then only offers "Mark all as undone", Delete, "Copy" and the downloads, items still checkable', async () => {
    await settingsService.setDoneExpanded(true);
    await settle();
    await checkItem(list, 'b');
    expect((await stored(list.id)).done).toBe(true);
    expect(item(list).closest('[data-catalog="done-todos"]')).toBeTruthy();
    expect([...item(list).querySelectorAll('.todo-item__actions button')].map((b) => b.textContent)).toEqual(['Mark all as undone', 'Delete', '⋯']);
    expect([...document.getElementById(`todo-${list.id}-menu`).querySelectorAll('[role="menuitem"]')].map((m) => m.textContent)).toEqual(['Copy to clipboard', 'Download']);
    expect(item(list).querySelector('.checklist-add')).toBeFalsy();

    const box = item(list).querySelector('[data-item-id="b"] .checklist-item__checkbox');
    box.checked = false;
    box.dispatchEvent(new window.Event('change', { bubbles: true }));
    await settle();
    expect(item(list).closest('[data-catalog="open-todos"]')).toBeTruthy();
  });

  const markAllDone = async (todo) => {
    document.getElementById(`todo-${todo.id}-menu`).querySelector('[data-action="mark-all-done"]').click();
    await settle();
  };

  it('offers "Mark all as done" after "Copy" and the downloads in a checklist\'s menu, not in a single to-do\'s', () => {
    const labels = (todo) => [...document.getElementById(`todo-${todo.id}-menu`).querySelectorAll('[role="menuitem"]')].map((m) => m.textContent);
    expect(labels(list)).toEqual(['Copy to clipboard', 'Download', 'Mark all as done', 'Set due date…', 'Move to this site']);
    expect(labels(single)).not.toContain('Mark all as done');
  });

  it('marks every item as done, moving the checklist to "Done" with focus on its first item', async () => {
    await settingsService.setDoneExpanded(true);
    await settle();
    await markAllDone(list);
    const saved = await stored(list.id);
    expect(saved.done).toBe(true);
    expect(saved.items.map((i) => i.done)).toEqual([true, true]);
    expect(item(list).closest('[data-catalog="done-todos"]')).toBeTruthy();
    expect(document.activeElement).toBe(item(list).querySelector('[data-item-id="a"] .checklist-item__checkbox'));
    expect(panel.toasts.at(-1).type).toBe('success');
  });

  it('with "Done" collapsed, unfolds it, focus on the checklist\'s first item', async () => {
    await markAllDone(list);
    expect((await stored(list.id)).done).toBe(true);
    expect(settingsService.doneExpanded).toBe(true);
    expect(document.activeElement).toBe(item(list).querySelector('[data-item-id="a"] .checklist-item__checkbox'));
  });

  it('when "Done" can\'t be unfolded, "Mark all as done" moves focus to the next open to-do', async () => {
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    await markAllDone(list);
    expect((await stored(list.id)).done).toBe(true);
    expect(document.activeElement).toBe(item(single).querySelector('.todo-item__checkbox'));
  });

  it('undoes "Mark all as done": only the items checked by it are unchecked', async () => {
    await markAllDone(list);
    panel.toasts.at(-1).onAction();
    await settle();
    const saved = await stored(list.id);
    expect(saved.done).toBe(false);
    expect(saved.items.map((i) => i.done)).toEqual([true, false]);
    expect(item(list).closest('[data-catalog="open-todos"]')).toBeTruthy();
  });

  it('"Mark all as undone" unchecks every item, back among the open ones, with Undo', async () => {
    await settingsService.setDoneExpanded(true);
    await markAllDone(list);
    item(list).querySelector('.todo-item__undone').click();
    await settle();

    let saved = await stored(list.id);
    expect(saved.done).toBe(false);
    expect(saved.items.map((i) => i.done)).toEqual([false, false]);
    expect(item(list).closest('[data-catalog="open-todos"]')).toBeTruthy();
    expect(document.activeElement).toBe(item(list).querySelector('[data-item-id="a"] .checklist-item__checkbox'));
    const toast = panel.toasts.at(-1);
    expect(toast.message).toBe('Checklist “Groceries” marked as undone.');

    toast.onAction();
    await settle();
    saved = await stored(list.id);
    expect(saved.done).toBe(true);
    expect(saved.items.map((i) => i.done)).toEqual([true, true]);
  });

  it('reports a failed "Mark all as undone" and keeps the checklist done', async () => {
    await settingsService.setDoneExpanded(true);
    await markAllDone(list);
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    item(list).querySelector('.todo-item__undone').click();
    await settle();
    expect(panel.toasts.at(-1).type).toBe('error');
    expect((await stored(list.id)).done).toBe(true);
  });

  it('reports a failed "Mark all as done" and keeps the checklist as it is', async () => {
    await settingsService.setDoneExpanded(true);
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    await markAllDone(list);
    expect(panel.toasts.map((t) => t.type)).toEqual(['error']);
    expect((await stored(list.id)).items.map((i) => i.done)).toEqual([true, false]);
  });

  it('edits a checklist: its name and items, with Save', async () => {
    item(list).querySelector('.todo-item__edit').click();
    const editor = item(list).querySelector('.todo-editor');
    expect(document.activeElement).toBe(editor.querySelector('.todo-editor__input'));
    expect([...editor.querySelectorAll('.checklist-field__input')].map((f) => f.value)).toEqual(['Milk', 'Eggs']);

    editor.querySelector('.todo-editor__input').value = 'Shopping';
    editor.querySelectorAll('.checklist-field__input')[1].value = 'Free-range eggs';
    editor.querySelector('.todo-editor__add-item').click();
    editor.querySelectorAll('.checklist-field__input')[2].value = 'Bread';
    editor.querySelectorAll('.checklist-field__remove')[0].click();
    await submit(editor.querySelector('form'));

    const saved = await stored(list.id);
    expect(saved.text).toBe('Shopping');
    expect(saved.items.map((i) => [i.text, i.done])).toEqual([['Free-range eggs', false], ['Bread', false]]);
    expect(item(list).querySelector('.todo-editor')).toBeFalsy();
    expect(document.activeElement).toBe(item(list).querySelector('.todo-item__edit'));
  });

  it('cancels a checklist edit with Cancel or Escape, and keeps one in progress across a tab switch', async () => {
    item(list).querySelector('.todo-item__edit').click();
    item(list).querySelector('.todo-editor__input').value = 'Half-edited';
    $('#scope-tab-site').click();
    $('#scope-tab-page').click();
    expect(item(list).querySelector('.todo-editor__input').value).toBe('Half-edited');
    expect(item(list).querySelector('.todo-editor__restored').textContent).toBe('Unsaved changes restored.');

    keydown(item(list).querySelector('.todo-editor__input'), 'Escape');
    expect(item(list).querySelector('.todo-editor')).toBeFalsy();
    expect((await stored(list.id)).text).toBe('Groceries');
    item(list).querySelector('.todo-item__edit').click();
    item(list).querySelector('.todo-editor__cancel').click();
    expect(item(list).querySelector('.todo-editor')).toBeFalsy();
  });

  it('turns a single to-do into a checklist on edit, and a checklist back into a single one', async () => {
    item(single).querySelector('.todo-item__edit').click();
    const editor = () => item(single).querySelector('.todo-editor');
    expect(editor().querySelectorAll('.checklist-field__input').length).toBe(0);
    expect(editor().querySelector('.todo-editor__field a11y-label').textContent).toBe('To-do');
    expect(editor().querySelector('.checklist-fields__caption')).toBeFalsy();
    editor().querySelector('.todo-editor__add-item').click();
    expect(editor().querySelector('.todo-editor__field a11y-label').textContent).toBe('Checklist name');
    const caption = editor().querySelector('.checklist-fields__caption');
    expect(caption.textContent).toBe('Items');
    expect(editor().querySelector('.todo-editor__items').getAttribute('aria-labelledby')).toBe(caption.id);
    editor().querySelector('.checklist-field__input').value = 'Ask about the invoice';
    await submit(editor().querySelector('form'));

    expect((await stored(single.id)).items.map((i) => i.text)).toEqual(['Ask about the invoice']);
    expect(item(single).querySelector('.todo-item__title').textContent).toBe('Call back · 0 of 1 done');

    item(list).querySelector('.todo-item__edit').click();
    item(list).querySelectorAll('.checklist-field__remove')[1].click();
    item(list).querySelectorAll('.checklist-field__remove')[0].click();
    expect(document.activeElement).toBe(item(list).querySelector('.todo-editor__add-item'));
    await submit(item(list).querySelector('.todo-editor form'));
    const saved = await stored(list.id);
    expect(saved.items).toBeUndefined();
    expect(saved.done).toBe(false);
    expect(item(list).querySelector('.todo-item__checkbox')).toBeTruthy();
  });

  it('takes items out of a checklist: once saved, single to-dos right after it, as they were', async () => {
    const after = await scopeStoreService.addTodo('page', KEYS.page, 'After');
    await settle();
    item(list).querySelector('.todo-item__edit').click();
    const editor = () => item(list).querySelector('.todo-editor');
    expect(editor().querySelector('.checklist-field__take-out').getAttribute('aria-label')).toBe('Take out item 1');
    editor().querySelectorAll('.checklist-field__take-out')[0].click();
    expect([...editor().querySelectorAll('.todo-editor__taken-out-text')].map((el) => el.textContent)).toEqual(['Milk']);
    expect([...editor().querySelectorAll('.checklist-field__input')].map((f) => f.value)).toEqual(['Eggs']);

    // Put back, then taken out again (both now).
    editor().querySelector('.todo-editor__put-back').click();
    expect([...editor().querySelectorAll('.checklist-field__input')].map((f) => f.value)).toEqual(['Eggs', 'Milk']);
    expect(editor().querySelector('.todo-editor__taken-out')).toBeFalsy();
    editor().querySelector('.todo-editor__add-item').click();
    editor().querySelectorAll('.checklist-field__input')[2].value = 'Bread';
    editor().querySelectorAll('.checklist-field__take-out')[0].click();
    editor().querySelectorAll('.checklist-field__take-out')[0].click();
    expect([...editor().querySelectorAll('.todo-editor__taken-out-text')].map((el) => el.textContent)).toEqual(['Eggs', 'Milk']);
    await submit(editor().querySelector('form'));

    const todos = (await scopeStoreService.load(KEYS)).page.todos;
    const open = todos.filter((t) => !t.done).sort((a, b) => a.position - b.position).map((t) => t.text);
    expect(open).toEqual(['Groceries', 'Eggs', 'Call back', 'After']);
    // "Milk" was checked: a done to-do now.
    expect(todos.find((t) => t.text === 'Milk').done).toBe(true);
    expect((await stored(list.id)).items.map((i) => i.text)).toEqual(['Bread']);
    expect(after.id).toBeDefined();
  });

  it('a checklist whose last item is taken out becomes a single to-do', async () => {
    item(list).querySelector('.todo-item__edit').click();
    item(list).querySelectorAll('.checklist-field__take-out')[0].click();
    item(list).querySelectorAll('.checklist-field__take-out')[0].click();
    await submit(item(list).querySelector('.todo-editor form'));
    const saved = await stored(list.id);
    expect(saved.items).toBeUndefined();
    expect(saved.text).toBe('Groceries');
  });

  it('"Take out" on an empty item just removes it', () => {
    item(list).querySelector('.todo-item__edit').click();
    const editor = () => item(list).querySelector('.todo-editor');
    editor().querySelector('.todo-editor__add-item').click();
    editor().querySelector('.todo-editor__add-item').click();
    editor().querySelectorAll('.checklist-field__input')[3].value = '  ';
    editor().querySelectorAll('.checklist-field__take-out')[3].click();
    editor().querySelectorAll('.checklist-field__take-out')[2].click();
    expect(editor().querySelector('.todo-editor__taken-out')).toBeFalsy();
    expect([...editor().querySelectorAll('.checklist-field__input')].map((f) => f.value)).toEqual(['Milk', 'Eggs']);
    expect(document.activeElement).toBe(editor().querySelectorAll('.checklist-field__input')[1]);
  });

  it('moves a single to-do into a checklist, picked in a popup, with Undo', async () => {
    const menu = document.getElementById(`todo-${single.id}-menu`);
    expect([...menu.querySelectorAll('[role="menuitem"]')].map((m) => m.textContent)).toEqual(['Copy to clipboard', 'Download', 'Mark as done', 'Set due date…', 'Move into a checklist…', 'Move to this site']);
    expect(document.getElementById(`todo-${list.id}-menu`)?.querySelector('[data-action="move-into-checklist"]')).toBeFalsy();

    menu.querySelector('[data-action="move-into-checklist"]').click();
    const dialog = $('#confirm-dialog');
    expect(dialog.querySelector('.confirm-dialog__title').textContent).toBe('Move “Call back” into a checklist');
    expect([...dialog.querySelectorAll('.confirm-dialog__choice')].map((b) => b.textContent)).toEqual(['Groceries · 1 of 2 done']);
    expect(document.activeElement).toBe(dialog.querySelector('.confirm-dialog__choice'));
    dialog.querySelector('.confirm-dialog__choice').click();
    await settle();

    const todos = (await scopeStoreService.load(KEYS)).page.todos;
    expect(todos.map((t) => t.text)).toEqual(['Groceries']);
    expect(todos[0].items.map((i) => [i.text, i.done])).toEqual([['Milk', true], ['Eggs', false], ['Call back', false]]);
    const toast = panel.toasts.at(-1);
    expect(toast.message).toBe('“Call back” moved into “Groceries”.');

    // Undone after checking another item: that stays checked.
    await checkItem(list, 'b');
    toast.onAction();
    await settle();
    const restored = (await scopeStoreService.load(KEYS)).page.todos;
    expect(restored.map((t) => t.text).sort()).toEqual(['Call back', 'Groceries']);
    expect(restored.find((t) => t.id === list.id).items.map((i) => [i.text, i.done])).toEqual([['Milk', true], ['Eggs', true]]);
  });

  it('leaves the to-do where it is when the popup is cancelled', async () => {
    document.getElementById(`todo-${single.id}-menu`).querySelector('[data-action="move-into-checklist"]').click();
    $('#confirm-dialog .confirm-dialog__cancel').click();
    await settle();
    expect((await scopeStoreService.load(KEYS)).page.todos.length).toBe(2);
  });

  it('opens the checklist\'s editor on a click on an item\'s text; its checkbox and the add field don\'t', async () => {
    item(list).querySelector('.checklist-add__input').click();
    await checkItem(list, 'b');
    expect(item(list).querySelector('.todo-editor')).toBeFalsy();

    const box = item(list).querySelector('[data-item-id="b"] .checklist-item__checkbox');
    box.checked = false;
    box.dispatchEvent(new window.Event('change', { bubbles: true }));
    await settle();
    expect(item(list).querySelector('[data-item-id="a"] .checklist-item__checkbox').getAttribute('aria-labelledby')).toBe('item-a-text');
    item(list).querySelector('[data-item-id="a"] .checklist-item__text').click();
    expect(item(list).querySelector('.todo-editor')).toBeTruthy();
    expect((await stored(list.id)).items.map((i) => i.done)).toEqual([true, false]);
  });

  it('focuses the clicked item\'s field in the editor, caret at the end', () => {
    item(list).querySelector('[data-item-id="b"] .checklist-item__text').click();
    const field = item(list).querySelector('.todo-editor [data-item-id="b"] .checklist-field__input');
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe('Eggs');
    expect(field.selectionStart).toBe('Eggs'.length);
  });

  it('focuses the name when the click is outside the items, as Edit does', () => {
    item(list).querySelector('.todo-item__title').click();
    expect(document.activeElement).toBe(item(list).querySelector('.todo-editor__input'));
    item(list).querySelector('.todo-editor__cancel').click();

    item(list).querySelector('.todo-item__checklist').click();
    expect(document.activeElement).toBe(item(list).querySelector('.todo-editor__input'));
    item(list).querySelector('.todo-editor__cancel').click();

    item(list).querySelector('.todo-item__edit').click();
    expect(document.activeElement).toBe(item(list).querySelector('.todo-editor__input'));
  });

  it('folds a checklist down to its name and progress (a single to-do only once it\'s too long)', async () => {
    expect(item(single).querySelector('.todo-item__toggle').hidden).toBe(true);
    const toggle = () => item(list).querySelector('.todo-item__toggle');
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(toggle().getAttribute('aria-controls')).toBe(item(list).querySelector('.todo-item__checklist').id);

    toggle().click();
    expect(document.activeElement).toBe(toggle());
    await settle();
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(item(list).querySelector('.todo-item__checklist')).toBeFalsy();
    expect(item(list).querySelector('.checklist-add')).toBeFalsy();
    expect(item(list).querySelector('.todo-item__title').textContent).toBe('Groceries · 1 of 2 done');
    // Only the name is cut: the progress stays whole after it.
    expect(item(list).querySelector('.todo-item__title').classList.contains('todo-item__title--folded')).toBe(true);
    expect(item(list).querySelector('.todo-item__name').textContent).toBe('Groceries');
    expect(item(list).querySelector('.todo-item__name .todo-item__progress')).toBeFalsy();
    expect(document.activeElement).toBe(toggle());
    const saved = await stored(list.id);
    expect(saved.collapsed).toBe(true);
    expect(saved.updatedAt).toBe(list.updatedAt);

    // A click on it still opens the editor, with every item.
    item(list).querySelector('.todo-item__title').click();
    expect(item(list).querySelectorAll('.checklist-field__input').length).toBe(2);
    item(list).querySelector('.todo-editor__cancel').click();

    toggle().click();
    await settle();
    expect(itemLabels(list)).toEqual(['Milk', 'Eggs']);
    expect((await stored(list.id)).collapsed).toBeUndefined();
  });

  it('folds a done checklist too', async () => {
    await settingsService.setDoneExpanded(true);
    await checkItem(list, 'b');
    item(list).querySelector('.todo-item__toggle').click();
    await settle();
    expect(item(list).closest('[data-catalog="done-todos"]')).toBeTruthy();
    expect(item(list).querySelector('.todo-item__checklist')).toBeFalsy();
  });
});

describe('TodoItemComponent - copy', () => {
  let panel;
  let sidebar;
  let clipboard;
  let list;
  let single;

  const copy = (todo) => document.getElementById(`todo-${todo.id}-menu`).querySelector('[data-action="copy"]');

  beforeEach(async () => {
    panel = await startPanel({ settings: { contentKind: 'todos', zipFormat: 'txt' } });
    clipboard = installFakeClipboard();
    list = await scopeStoreService.addTodo('page', KEYS.page, 'Groceries', [
      { id: 'a', text: 'Milk', done: true },
      { id: 'b', text: '**Eggs**', done: false },
    ]);
    single = await scopeStoreService.addTodo('page', KEYS.page, 'Call back\nabout the invoice');
    sidebar = new SidebarComponent('#app');
    sidebar.render();
    await settle();
  });

  afterEach(async () => {
    sidebar.destroy();
    uninstallFakeClipboard();
    await panel.stop();
  });

  it('copies a single to-do as a bullet, its next lines under it, and says so', async () => {
    copy(single).click();
    await settle();
    expect(clipboard.texts).toEqual(['- Call back\n  about the invoice']);
    expect(panel.toasts.at(-1)).toEqual({ message: 'To-do “Call back” copied to the clipboard.', type: 'success' });
  });

  it('copies a checklist as its name and its items, done ones included, as typed (to-dos aren\'t Markdown)', async () => {
    copy(list).click();
    await settle();
    expect(clipboard.text).toBe('Groceries\n- Milk\n- **Eggs**');
    expect(panel.toasts.at(-1).message).toBe('Checklist “Groceries” copied to the clipboard.');
  });

  it('copies a done to-do from its menu', async () => {
    const done = await scopeStoreService.update('todos', single, { done: true });
    await settingsService.setDoneExpanded(true);
    await settle();
    copy(done).click();
    await settle();
    expect(clipboard.text).toBe('- Call back\n  about the invoice');
  });

  it('says when the clipboard refused, changing nothing', async () => {
    clipboard.failNext = new Error('Document is not focused.');
    copy(single).click();
    await settle();
    expect(clipboard.texts).toEqual([]);
    expect(panel.toasts.at(-1).type).toBe('error');
    expect(panel.toasts.at(-1).message).toBe('Couldn\'t copy to the clipboard. Document is not focused.');
    expect(item(single).querySelector('.todo-item__edit')).toBeTruthy();
  });
});

describe('TodoItemComponent - download', () => {
  let panel;
  let sidebar;
  let downloads;
  let list;
  let single;

  // "Download", with Format set first.
  const pick = async (todo, format) => {
    await settingsService.setFormat(format);
    document.getElementById(`todo-${todo.id}-menu`).querySelector('[data-action="download"]').click();
  };

  beforeEach(async () => {
    panel = await startPanel({ settings: { contentKind: 'todos' } });
    downloads = installFakeDownloads();
    list = await scopeStoreService.addTodo('page', KEYS.page, 'Groceries', [
      { id: 'a', text: 'Milk', done: true },
      { id: 'b', text: '**Eggs**', done: false },
    ]);
    single = await scopeStoreService.addTodo('page', KEYS.page, 'Call back\nabout the invoice');
    sidebar = new SidebarComponent('#app');
    sidebar.render();
    await settle();
  });

  afterEach(async () => {
    sidebar.destroy();
    uninstallFakeDownloads();
    await panel.stop();
  });

  it('downloads a single to-do as .txt, named after its first line, and says so', async () => {
    await pick(single, 'txt');
    await settle();
    expect(await downloads.files()).toEqual([{ name: 'Call back.txt', type: 'text/plain;charset=utf-8', text: '- Call back\n  about the invoice\n' }]);
    expect(panel.toasts.at(-1)).toEqual({ message: 'Downloading “Call back.txt”.', type: 'success' });
  });

  it('downloads a checklist as .md: its name a heading, its items a task list, their text as typed', async () => {
    await pick(list, 'md');
    await settle();
    expect(await downloads.files()).toEqual([{ name: 'Groceries.md', type: 'text/markdown;charset=utf-8', text: '# Groceries\n\n- [x] Milk\n- [ ] \\*\\*Eggs\\*\\*\n' }]);
    expect(panel.toasts.at(-1).message).toBe('Downloading “Groceries.md”.');
  });

  it('downloads a done to-do from its menu, checked in .md', async () => {
    const done = await scopeStoreService.update('todos', single, { done: true });
    await settingsService.setDoneExpanded(true);
    await settle();
    await pick(done, 'md');
    await settle();
    expect((await downloads.files())[0].text).toBe('- [x] Call back\\\n  about the invoice\n');
  });
});

describe('TodoItemComponent - due dates', () => {
  let panel;
  let sidebar;

  const today = () => todayString(Date.now());
  const badge = (todo) => item(todo).querySelector('.todo-item__due');
  const tooltip = (todo) => document.getElementById(`todo-${todo.id}-due-tooltip`);
  const stored = async (id) => (await scopeStoreService.load(KEYS)).page.todos.find((t) => t.id === id);
  const dialog = () => $('#confirm-dialog');
  const answer = async (yes) => {
    dialog().querySelector(yes ? '.confirm-dialog__confirm' : '.confirm-dialog__cancel').click();
    await settle();
  };
  const add = async (text, due, items = []) => {
    const todo = await scopeStoreService.addTodo('page', KEYS.page, text, items, due);
    await settle();
    return todo;
  };

  beforeEach(async () => {
    panel = await startPanel({ settings: { contentKind: 'todos', doneExpanded: true } });
    sidebar = new SidebarComponent('#app');
    sidebar.render();
    await settle();
  });

  afterEach(async () => {
    sidebar.destroy();
    await panel.stop();
  });

  it('shows no icon without a date, or once done', async () => {
    const plain = await add('Plain');
    expect(badge(plain)).toBeFalsy();
    const late = await add('Late', addDays(today(), -3));
    await scopeStoreService.update('todos', late, { done: true });
    await settle();
    expect(badge(late)).toBeFalsy();
    expect(item(late).classList.contains('todo-item--overdue')).toBe(false);
  });

  it('colours the icon by how close the date is, named by its tooltip\'s text', async () => {
    const later = await add('Later', addDays(today(), 5));
    const soon = await add('Soon', addDays(today(), 1));
    const late = await add('Late', addDays(today(), -3));

    expect(badge(later).classList.contains('todo-item__due--upcoming')).toBe(true);
    expect(badge(later).getAttribute('aria-label')).toBe(`Due ${formatDue(addDays(today(), 5))}`);
    expect(badge(later).tabIndex).toBe(0);
    expect(tooltip(later).textContent).toBe(`Due ${formatDue(addDays(today(), 5))}`);
    expect(badge(later).querySelector('.todo-item__overdue').hidden).toBe(true);

    expect(badge(soon).classList.contains('todo-item__due--soon')).toBe(true);
    expect(tooltip(soon).textContent).toBe('Due tomorrow');
    expect(item(soon).classList.contains('todo-item--due-today')).toBe(false);
    const dueToday = await add('Today', today());
    expect(item(dueToday).classList.contains('todo-item--due-today')).toBe(true);
    expect(item(later).classList.contains('todo-item--due-today')).toBe(false);

    expect(badge(late).classList.contains('todo-item__due--overdue')).toBe(true);
    expect(badge(late).querySelector('.todo-item__overdue').hidden).toBe(false);
    expect(badge(late).querySelector('.todo-item__overdue').textContent).toBe('Overdue');
    expect(item(late).classList.contains('todo-item--overdue')).toBe(true);
    expect(tooltip(late).textContent).toBe(`Overdue since ${formatDue(addDays(today(), -3))}`);
  });

  it('turns overdue at midnight on the clock\'s tick, patched without a re-render', async () => {
    const todo = await add('Today', today());
    const el = item(todo);
    const icon = badge(todo);
    expect(icon.classList.contains('todo-item__due--soon')).toBe(true);
    expect(el.classList.contains('todo-item--due-today')).toBe(true);

    const now = spyOn(Date, 'now').andReturn(new Date(`${addDays(today(), 1)}T00:01`).getTime());
    panel.bus.emit('minute-tick');
    now.restore();
    expect(item(todo)).toBe(el);
    expect(badge(todo)).toBe(icon);
    expect(icon.classList.contains('todo-item__due--overdue')).toBe(true);
    expect(icon.classList.contains('todo-item__due--soon')).toBe(false);
    expect(el.classList.contains('todo-item--overdue')).toBe(true);
    expect(el.classList.contains('todo-item--due-today')).toBe(false);
    expect(icon.querySelector('.todo-item__overdue').hidden).toBe(false);
    expect(tooltip(todo).textContent).toBe(`Overdue since ${formatDue(today())}`);
  });

  it('sets the date right from "Set due date…", the browser\'s calendar opened, with Undo', async () => {
    const plain = await add('Plain');
    const menu = (todo) => document.getElementById(`todo-${todo.id}-menu`);
    // jsdom has no showPicker(): a stub records the field it opens.
    const opened = [];
    window.HTMLInputElement.prototype.showPicker = function showPicker() { opened.push(this); };
    expect(menu(plain).querySelector('[data-action="set-due"]').textContent).toBe('Set due date…');
    menu(plain).querySelector('[data-action="set-due"]').click();
    delete window.HTMLInputElement.prototype.showPicker;
    const input = item(plain).querySelector('.due-picker__input');
    expect(opened).toEqual([input]);
    expect(item(plain).querySelector('.todo-editor')).toBeFalsy();
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute('min')).toBe(today());
    expect(input.getAttribute('aria-describedby')).toBe(`todo-${plain.id}-text`);
    expect(item(plain).querySelector('.due-picker__remove')).toBeFalsy();
    input.value = addDays(today(), 2);
    item(plain).querySelector('.due-picker form').requestSubmit();
    await settle();
    expect((await stored(plain.id)).due).toBe(addDays(today(), 2));
    expect(panel.toasts.at(-1).message).toBe(`“Plain” is now due ${formatDue(addDays(today(), 2))}.`);
    expect(document.activeElement).toBe(item(plain).querySelector('.item-menu__trigger'));
    expect(menu(plain).querySelector('[data-action="set-due"]').textContent).toBe('Change due date…');

    panel.toasts.at(-1).onAction();
    await settle();
    expect('due' in (await stored(plain.id))).toBe(false);
  });

  it('undoes a new date without putting an acknowledged overdue to-do back in the reminder', async () => {
    const late = await add('Late', addDays(today(), -3));
    await scopeStoreService.setReminders([late], false);
    await settle();
    document.getElementById(`todo-${late.id}-menu`).querySelector('[data-action="set-due"]').click();
    item(late).querySelector('.due-picker__input').value = addDays(today(), 2);
    item(late).querySelector('.due-picker form').requestSubmit();
    await settle();
    expect((await stored(late.id)).reminder).toBe(true);

    panel.toasts.at(-1).onAction();
    await settle();
    const back = await stored(late.id);
    expect([back.due, back.reminder]).toEqual([addDays(today(), -3), false]);
  });

  it('removes the date from "Change due date…", and Cancel or Escape closes the picker', async () => {
    const dated = await add('Dated', addDays(today(), 4));
    const menu = () => document.getElementById(`todo-${dated.id}-menu`);
    menu().querySelector('[data-action="set-due"]').click();
    expect(item(dated).querySelector('.due-picker__input').value).toBe(addDays(today(), 4));
    item(dated).querySelector('.due-picker__cancel').click();
    expect(item(dated).querySelector('.due-picker')).toBeFalsy();
    expect(document.activeElement).toBe(item(dated).querySelector('.item-menu__trigger'));

    menu().querySelector('[data-action="set-due"]').click();
    item(dated).querySelector('.due-picker__input').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(item(dated).querySelector('.due-picker')).toBeFalsy();

    menu().querySelector('[data-action="set-due"]').click();
    item(dated).querySelector('.due-picker__remove').click();
    await settle();
    expect('due' in (await stored(dated.id))).toBe(false);
    expect(panel.toasts.at(-1).message).toBe('“Dated” has no due date anymore.');
  });

  it('asks, reopening an overdue to-do, whether to give it a new date: yes opens its date picker', async () => {
    const late = await add('Late', addDays(today(), -3));
    await scopeStoreService.update('todos', late, { done: true });
    await settle();
    item(late).querySelector('.todo-item__undone').click();
    await settle();
    expect(dialog().querySelector('.confirm-dialog__title').textContent).toBe('“Late” is overdue');
    expect(dialog().textContent).toContain(`Its due date was ${formatDue(addDays(today(), -3))}. Replace it with a new due date?`);
    await answer(true);

    expect((await stored(late.id)).done).toBe(false);
    expect(item(late).querySelector('.due-picker')).toBeTruthy();
    expect(document.activeElement).toBe(item(late).querySelector('.due-picker__input'));
  });

  it('keeps the old date when told no, the to-do overdue again and back in the reminder', async () => {
    const late = await add('Late', addDays(today(), -3));
    await scopeStoreService.setReminders([late], false);
    await scopeStoreService.update('todos', late, { done: true });
    await settle();
    const box = item(late).querySelector('.todo-item__checkbox');
    box.checked = false;
    box.dispatchEvent(new window.Event('change', { bubbles: true }));
    await settle();
    await answer(false);

    const reopened = await stored(late.id);
    expect([reopened.done, reopened.due, reopened.reminder]).toEqual([false, addDays(today(), -3), true]);
    expect(item(late).querySelector('.todo-editor')).toBeFalsy();
    expect(item(late).classList.contains('todo-item--overdue')).toBe(true);
  });

  it('asks from a checklist\'s "Mark all as undone" too, and not for a date still to come', async () => {
    const list = await add('Trip', addDays(today(), -3), [{ id: 'a', text: 'Passport', done: true }]);
    item(list).querySelector('.todo-item__undone').click();
    await settle();
    expect(dialog().querySelector('.confirm-dialog__title').textContent).toBe('“Trip” is overdue');
    await answer(false);
    expect((await stored(list.id)).done).toBe(false);

    const later = await add('Later', addDays(today(), 3));
    await scopeStoreService.update('todos', later, { done: true });
    await settle();
    const asks = spyOn(confirmService, 'ask');
    item(later).querySelector('.todo-item__undone').click();
    await settle();
    asks.restore();
    expect(asks.callCount).toBe(0);
    expect((await stored(later.id)).done).toBe(false);
  });

  it('says, with a warning and Undo, when a to-do moved into a checklist makes it due earlier', async () => {
    const list = await add('Trip', addDays(today(), 10), [{ id: 'a', text: 'Passport', done: false }]);
    const single = await add('Charger', addDays(today(), 2));
    document.getElementById(`todo-${single.id}-menu`).querySelector('[data-action="move-into-checklist"]').click();
    dialog().querySelector('.confirm-dialog__choice').click();
    await settle();
    const toast = panel.toasts.at(-1);
    expect(toast.message).toBe(`“Charger” moved into “Trip”. The checklist is now due ${formatDue(addDays(today(), 2))}.`);
    expect(toast.type).toBe('warning');
    toast.onAction();
    await settle();
    expect((await stored(list.id)).due).toBe(addDays(today(), 10));
  });
});
