import { SidebarComponent } from '#root/dist/src/app/components/sidebar/sidebar.component.js';
import { scopeStoreService } from '#root/dist/src/app/services/scope-store/scope-store.service.js';
import { settingsService } from '#root/dist/src/app/services/settings/settings.service.js';
import { addDays, todayString } from '#root/dist/src/app/lib/due-dates.js';
import { KEYS, settle, startPanel } from '../../testing/panel.js';

// Checked from the checklist, in the panel. An item's text is beside its checkbox, which it labels.
describe('ChecklistItemComponent', () => {
  let panel;
  let sidebar;
  let list;

  const row = (id) => $(`[data-item-id="${id}"]`);
  const box = (id) => row(id).querySelector('.checklist-item__checkbox');
  const labels = () => $$('.checklist-item__text').map((el) => el.textContent);
  const check = async (id, checked = true) => {
    box(id).checked = checked;
    box(id).dispatchEvent(new window.Event('change', { bubbles: true }));
    await settle();
  };
  const storedItems = async () => (await scopeStoreService.load(KEYS)).page.todos[0].items;

  beforeEach(async () => {
    panel = await startPanel({ settings: { contentKind: 'todos' } });
    list = await scopeStoreService.addTodo('page', KEYS.page, 'Trip', [
      { id: 'a', text: 'Passport', done: false },
      { id: 'b', text: 'Tickets', done: false },
      { id: 'c', text: 'Charger', done: true },
    ]);
    sidebar = new SidebarComponent('#app');
    sidebar.render();
    await settle();
  });

  afterEach(async () => {
    sidebar.destroy();
    await panel.stop();
  });

  it('lists the items as labelled checkboxes, in their order, checked ones struck', () => {
    expect(labels()).toEqual(['Passport', 'Tickets', 'Charger']);
    expect(row('a').parentElement.tagName).toBe('LI');
    expect(row('c').classList.contains('checklist-item--done')).toBe(true);
    expect(box('c').checked).toBe(true);
  });

  it('checks an item, which stays in place, with focus on its checkbox', async () => {
    box('a').focus();
    await check('a');

    expect((await storedItems()).map((i) => i.done)).toEqual([true, false, true]);
    expect(labels()).toEqual(['Passport', 'Tickets', 'Charger']);
    expect(row('a').classList.contains('checklist-item--done')).toBe(true);
    expect(document.activeElement).toBe(box('a'));
  });

  it('asks about the date when unchecking an item reopens an overdue checklist, then opens its date picker on yes', async () => {
    await settingsService.setDoneExpanded(true);
    const late = addDays(todayString(Date.now()), -2);
    const updated = await scopeStoreService.updateWith('todos', list, (current) => ({ due: late, items: current.items.map((i) => ({ ...i, done: true })) }));
    await settle();
    expect(updated.done).toBe(true);
    await check('a', false);
    expect($('#confirm-dialog .confirm-dialog__title').textContent).toBe('“Trip” is overdue');
    $('#confirm-dialog .confirm-dialog__confirm').click();
    await settle();
    expect((await scopeStoreService.load(KEYS)).page.todos[0].done).toBe(false);
    expect(document.activeElement).toBe($(`[data-todo-id="${list.id}"] .due-picker__input`));
  });

  it('unchecks an item', async () => {
    await check('c', false);
    expect((await storedItems()).map((i) => i.done)).toEqual([false, false, false]);
  });

  it('keeps both of two quick checks', async () => {
    box('a').checked = true;
    box('a').dispatchEvent(new window.Event('change', { bubbles: true }));
    box('b').checked = true;
    box('b').dispatchEvent(new window.Event('change', { bubbles: true }));
    await settle();

    expect((await storedItems()).map((i) => i.done)).toEqual([true, true, true]);
  });

  it('reports a failed check and shows the item as it still is', async () => {
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    await check('a');

    expect(panel.toasts.at(-1)).toEqual({ message: 'Couldn\'t update “Passport”. Quota exceeded.', type: 'error', duration: 6000 });
    expect(box('a').checked).toBe(false);
    expect(list.items.length).toBe(3);
  });

  it('changes nothing when the checklist\'s items were removed meanwhile (another window)', async () => {
    const [stored] = (await scopeStoreService.load(KEYS)).page.todos;
    panel.fake.storage.local.data.set(`todos:page:${KEYS.page}`, [{ ...stored, items: undefined }]);
    await check('a');
    // Still a single to-do: no empty list of items written to it.
    expect((await scopeStoreService.load(KEYS)).page.todos[0].items).toBeUndefined();
  });

  it('moves the checklist to "Done" once its last item is checked, unfolding it, focus still on that item', async () => {
    await check('a');
    expect($('.todo-list__done-toggle')).toBeFalsy();
    expect(settingsService.doneExpanded).toBe(false);
    box('b').focus();
    await check('b');
    expect($('.todo-list__done-toggle').textContent.trim()).toBe('Done (1)');
    expect(settingsService.doneExpanded).toBe(true);
    expect(row('b').closest('[data-catalog="done-todos"]')).toBeTruthy();
    expect(document.activeElement).toBe(box('b'));
    expect(panel.toasts.length).toBe(0);

    // Unchecking one moves it back to the open ones, with Undo.
    await check('b', false);
    expect(row('b').closest('[data-catalog="open-todos"]')).toBeTruthy();
    const toast = panel.toasts.at(-1);
    expect(toast.message).toBe('Checklist “Trip” marked as undone.');
    expect(toast.actionText).toBe('Undo');

    // Undo checks it again: back in "Done".
    toast.onAction();
    await settle();
    expect((await storedItems()).map((i) => i.done)).toEqual([true, true, true]);
    expect(row('b').closest('[data-catalog="done-todos"]')).toBeTruthy();
  });

  it('when "Done" can\'t be unfolded, moves focus to its toggle and offers Undo', async () => {
    await check('a');
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    await check('b');
    expect(settingsService.doneExpanded).toBe(false);
    expect(document.activeElement).toBe($('.todo-list__done-toggle'));
    const toast = panel.toasts.at(-1);
    expect(toast.message).toBe('Checklist “Trip” done.');

    // Undo unchecks the item just checked: open again.
    toast.onAction();
    await settle();
    expect($('.todo-list__done-toggle')).toBeFalsy();
    expect((await storedItems()).map((i) => i.done)).toEqual([true, false, true]);
  });

  it('offers to fold an item too long for one line, saved on the item without editing the checklist', async () => {
    // One that fits: no arrow.
    expect(row('a').querySelector('.checklist-item__toggle').hidden).toBe(true);

    // jsdom lays nothing out: every span overflows its width here.
    Object.defineProperty(HTMLSpanElement.prototype, 'scrollWidth', { configurable: true, get: () => 500 });
    Object.defineProperty(HTMLSpanElement.prototype, 'clientWidth', { configurable: true, get: () => 100 });
    try {
      const long = await scopeStoreService.addTodo('page', KEYS.page, 'Packing', [{ id: 'x', text: 'An item too long to fit on one line', done: false }]);
      await settle();
      const toggle = () => row('x').querySelector('.checklist-item__toggle');
      const text = () => row('x').querySelector('.checklist-item__text');
      const storedItem = async () => (await scopeStoreService.load(KEYS)).page.todos.find((t) => t.id === long.id);
      expect(toggle().hidden).toBe(false);
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      expect(toggle().getAttribute('aria-controls')).toBe(text().id);
      expect(toggle().getAttribute('aria-label')).toBe('Details: An item too long to fit on one line');

      toggle().click();
      expect(document.activeElement).toBe(toggle());
      await settle();
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(text().classList.contains('checklist-item__text--folded')).toBe(true);
      expect(document.activeElement).toBe(toggle());
      const saved = await storedItem();
      expect(saved.items[0].collapsed).toBe(true);
      expect(saved.updatedAt).toBe(long.updatedAt);

      toggle().click();
      await settle();
      expect(text().classList.contains('checklist-item__text--folded')).toBe(false);
      expect('collapsed' in (await storedItem()).items[0]).toBe(false);
    } finally {
      delete HTMLSpanElement.prototype.scrollWidth;
      delete HTMLSpanElement.prototype.clientWidth;
    }
  });

  it('reports a failed fold and shows the item unfolded again', async () => {
    Object.defineProperty(HTMLSpanElement.prototype, 'scrollWidth', { configurable: true, get: () => 500 });
    Object.defineProperty(HTMLSpanElement.prototype, 'clientWidth', { configurable: true, get: () => 100 });
    try {
      panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
      row('a').querySelector('.checklist-item__toggle').click();
      await settle();
      expect(panel.toasts.at(-1)).toEqual({ message: 'Couldn\'t update “Passport”. Quota exceeded.', type: 'error', duration: 6000 });
      expect(row('a').querySelector('.checklist-item__toggle').getAttribute('aria-expanded')).toBe('true');
      expect(row('a').querySelector('.checklist-item__text--folded')).toBeFalsy();
    } finally {
      delete HTMLSpanElement.prototype.scrollWidth;
      delete HTMLSpanElement.prototype.clientWidth;
    }
  });
});
