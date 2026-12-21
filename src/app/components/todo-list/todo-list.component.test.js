import 'a11y-elements/components/reorder';
import { hasRequestedFocus } from '#root/dist/src/app/lib/focus.js';
import { TodoListComponent } from '#root/dist/src/app/components/todo-list/todo-list.component.js';
import { confirmService } from '#root/dist/src/app/services/confirm/confirm.service.js';
import { scopeStoreService } from '#root/dist/src/app/services/scope-store/scope-store.service.js';
import { settingsService } from '#root/dist/src/app/services/settings/settings.service.js';
import { formatDue } from '#root/dist/src/app/lib/todo-due.js';
import { addDays, dateString, todayString } from '#root/dist/src/app/lib/due-dates.js';
import { installFakeClipboard, uninstallFakeClipboard } from '../../testing/fake-clipboard.js';
import { installFakeDownloads, uninstallFakeDownloads } from '../../testing/fake-downloads.js';
import { readZip } from '../../testing/unzip.js';
import { keydown, KEYS, layOut as layOutItems, pointer, settle, resetAnnouncer, spoken, startPanel, typeInto } from '../../testing/panel.js';
import { todo } from '../../testing/fixtures.js';

// Isolated (nutin.config.js): <a11y-reorder> (every list's root) is defined in this file's own
// jsdom window. a11y-elements listens with an AbortSignal: it has to be jsdom's, not Node's.
globalThis.AbortController = window.AbortController;

describe('TodoListComponent', () => {
  let panel;
  let list;

  const mount = (todos) => {
    const placeholder = document.getElementById('app').appendChild(document.createElement('div'));
    list = new TodoListComponent(placeholder, { scope: 'page', keys: () => KEYS, todos });
    list.render();
  };
  const labels = () => $$('.todo-item__text').map((el) => el.textContent);

  beforeEach(async () => {
    panel = await startPanel();
  });

  afterEach(async () => {
    list.destroy();
    await panel.stop();
  });

  it('shows the quick add and says there are no to-dos yet, like the notes', () => {
    mount([]);
    expect($('.todo-list__items')).toBeFalsy();
    expect($('.todo-composer__input')).toBeTruthy();
    expect($('.todo-list__empty').textContent).toBe('No to-dos for this page yet.');
    expect($('.todo-composer').compareDocumentPosition($('.todo-list__empty')) & window.Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    list.destroy();

    // Gone as soon as there's one, done or not.
    mount([todo('b', 'Done', true)]);
    expect($('.todo-list__empty')).toBeFalsy();
  });

  it('lists the to-dos in a labelled list, in the order given', () => {
    mount([todo('a', 'Open'), todo('b', 'Done', true)]);
    expect($('.todo-list__items').getAttribute('aria-label')).toBe('To-dos for this page');
    expect(labels()).toEqual(['Open', 'Done']);
  });

  it('keeps unchanged items and the quick add\'s text when updated', () => {
    const a = todo('a', 'Unchanged');
    mount([a, todo('b', 'Before')]);
    const kept = $('[data-todo-id="a"]');
    typeInto($('.todo-composer__input'), 'Typing…');

    list.update([a, { ...todo('b', 'After'), updatedAt: 2 }]);

    expect($('[data-todo-id="a"]')).toBe(kept);
    expect(labels()).toEqual(['Unchanged', 'After']);
    expect($('.todo-composer__input').value).toBe('Typing…');
    typeInto($('.todo-composer__input'), '');
  });

  it('keeps checklists and reordered to-dos when reloaded unchanged', () => {
    const load = () => [
      { ...todo('list', 'Groceries'), items: [{ id: 'i', text: 'Milk', done: false }] },
      { ...todo('moved', 'Moved'), position: 0 },
      todo('edited', 'Before'),
    ];
    mount(load());
    const [list0, moved, edited] = ['list', 'moved', 'edited'].map((id) => $(`[data-todo-id="${id}"]`));

    // As read back from storage: new objects, a new items array, one position changed, one edit.
    const [listAgain, movedAgain] = load();
    list.update([listAgain, { ...movedAgain, position: 3 }, { ...todo('edited', 'After'), updatedAt: 2 }]);

    expect($('[data-todo-id="list"]')).toBe(list0);
    expect($('[data-todo-id="moved"]')).toBe(moved);
    expect($('[data-todo-id="edited"]')).not.toBe(edited);
    expect(labels()).toEqual(['Moved', 'After']);
  });

  it('does nothing when handed the same to-dos', () => {
    const todos = [todo('a', 'Same')];
    mount(todos);
    const render = spyOn(list, 'render');
    list.update(todos);
    expect(render.callCount).toBe(0);
    render.restore();
  });

  const toggle = () => $('.todo-list__done-toggle');
  const doneList = () => $('#todo-done-items');

  it('has no "Done" group while nothing is done', () => {
    mount([todo('a', 'Open')]);
    expect(toggle()).toBeFalsy();
    expect($('.todo-list__delete-done')).toBeFalsy();
  });

  it('puts the quick add on top, then the open to-dos, then the done ones in a collapsed "Done (n)" group', () => {
    mount([todo('a', 'Open'), todo('b', 'Done 1', true), todo('c', 'Done 2', true)]);

    expect(toggle().textContent.trim()).toBe('Done (2)');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(toggle().getAttribute('aria-controls')).toBe('todo-done-items');
    expect(doneList().hidden).toBe(true);
    expect(doneList().getAttribute('aria-label')).toBe('Done to-dos for this page');
    expect($$('[data-catalog="done-todos"] .todo-item__text').map((el) => el.textContent)).toEqual(['Done 1', 'Done 2']);
    expect($('.todo-composer').compareDocumentPosition($('[data-catalog="open-todos"]')) & window.Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect($('[data-catalog="open-todos"]').compareDocumentPosition(toggle()) & window.Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('opens and closes the group, remembers it, and keeps focus on the toggle', async () => {
    mount([todo('b', 'Done', true)]);
    toggle().focus();
    toggle().click();
    await settle();

    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(doneList().hidden).toBe(false);
    expect(settingsService.doneExpanded).toBe(true);
    expect(document.activeElement).toBe(toggle());

    toggle().click();
    await settle();
    expect(doneList().hidden).toBe(true);
    expect(settingsService.doneExpanded).toBe(false);
  });

  it('starts open when it was left open', async () => {
    await settingsService.setDoneExpanded(true);
    mount([todo('b', 'Done', true)]);
    expect(doneList().hidden).toBe(false);
  });

  it('deletes the done to-dos at once, without asking, offers to undo it, and moves focus to the quick add', async () => {
    const open = await scopeStoreService.addTodo('page', KEYS.page, 'Open');
    const done = [];
    for (const text of ['Done 1', 'Done 2']) {
      const added = await scopeStoreService.addTodo('page', KEYS.page, text);
      done.push(await scopeStoreService.update('todos', added, { done: true }));
    }
    mount([open, ...done]);

    $('.todo-list__delete-done').click();
    await settle();
    const stored = async () => (await scopeStoreService.load(KEYS)).page.todos.map((t) => t.text);
    expect(await stored()).toEqual(['Open']);
    list.update((await scopeStoreService.load(KEYS)).page.todos);
    expect(toggle()).toBeFalsy();
    expect(document.activeElement).toBe($('.todo-composer__input'));

    const toast = panel.toasts.at(-1);
    expect(toast.message).toBe('2 done to-dos deleted.');
    toast.onAction();
    await settle();
    expect(await stored()).toEqual(['Open', 'Done 1', 'Done 2']);
  });

  it('says "1 done to-do" for a single one', async () => {
    const added = await scopeStoreService.addTodo('page', KEYS.page, 'Only');
    mount([await scopeStoreService.update('todos', added, { done: true })]);
    $('.todo-list__delete-done').click();
    await settle();
    expect(panel.toasts.at(-1).message).toBe('1 done to-do deleted.');
  });

  it('reports a failed delete and a failed undo', async () => {
    const added = await scopeStoreService.addTodo('page', KEYS.page, 'Done');
    const done = await scopeStoreService.update('todos', added, { done: true });
    await scopeStoreService.addTodo('page', KEYS.page, 'Keeps the list item');
    mount([done]);

    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    $('.todo-list__delete-done').click();
    await settle();
    expect(panel.toasts.at(-1)).toEqual({ message: 'Couldn\'t delete the done to-dos. Quota exceeded.', type: 'error', duration: 6000 });
    expect(hasRequestedFocus()).toBe(false);

    $('.todo-list__delete-done').click();
    await settle();
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    panel.toasts.at(-1).onAction();
    await settle();
    expect(panel.toasts.at(-1)).toEqual({ message: 'Couldn\'t restore the to-dos. Quota exceeded.', type: 'error', duration: 6000 });
  });

});

describe('TodoListComponent - delete all', () => {
  let panel;
  let list;
  let asked;
  let answer;
  let detach;

  const mount = (todos) => {
    const placeholder = document.getElementById('app').appendChild(document.createElement('div'));
    list = new TodoListComponent(placeholder, { scope: 'page', keys: () => KEYS, todos });
    list.render();
  };
  const toggle = () => $('.todo-list__done-toggle');
  const stored = async () => (await scopeStoreService.load(KEYS)).page.todos.map((t) => t.text);

  beforeEach(async () => {
    panel = await startPanel();
    asked = [];
    answer = true;
    detach = confirmService.attach({ ask: async (options) => { asked.push(options); return answer; } });
  });

  afterEach(async () => {
    detach();
    list.destroy();
    await panel.stop();
  });

  it('offers "Delete all to-dos" under the list, only when there are some', () => {
    mount([]);
    expect($('.todo-list__delete-all')).toBeFalsy();
    list.destroy();
    mount([todo('a', 'Open'), todo('b', 'Done', true)]);
    expect($('.todo-list__delete-all').textContent).toBe('Delete all to-dos');
    expect(toggle().compareDocumentPosition($('.todo-list__delete-all')) & window.Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('asks first, and deletes nothing when cancelled', async () => {
    await scopeStoreService.addTodo('page', KEYS.page, 'Keep me');
    mount((await scopeStoreService.load(KEYS)).page.todos);
    answer = false;
    $('.todo-list__delete-all').click();
    await settle();

    expect(asked).toEqual([{ title: 'Delete all to-dos for this page?', message: '1 to-do, done ones included.', confirmLabel: 'Delete all' }]);
    expect(await stored()).toEqual(['Keep me']);
  });

  it('deletes every to-do once confirmed, done ones included, with an undo', async () => {
    await scopeStoreService.addTodo('page', KEYS.page, 'Open');
    const added = await scopeStoreService.addTodo('page', KEYS.page, 'Done');
    await scopeStoreService.update('todos', added, { done: true });
    mount((await scopeStoreService.load(KEYS)).page.todos);

    $('.todo-list__delete-all').click();
    await settle();
    expect(asked[0].message).toBe('2 to-dos, done ones included.');
    expect(await stored()).toEqual([]);
    list.update([]);
    expect(document.activeElement).toBe($('.todo-composer__input'));

    const toast = panel.toasts.at(-1);
    expect(toast.message).toBe('2 to-dos deleted.');
    toast.onAction();
    await settle();
    expect(await stored()).toEqual(['Open', 'Done']);
  });

  it('reports a failed delete', async () => {
    await scopeStoreService.addTodo('page', KEYS.page, 'Stuck');
    mount((await scopeStoreService.load(KEYS)).page.todos);
    const remove = spyOn(panel.fake.storage.local, 'remove').andCallFake(async () => { throw new Error('Nope.'); });
    $('.todo-list__delete-all').click();
    await settle();
    remove.restore();

    expect(panel.toasts.at(-1)).toEqual({ message: 'Couldn\'t delete the to-dos. Nope.', type: 'error', duration: 6000 });
    expect(hasRequestedFocus()).toBe(false);
  });
});

// The list's root is an <a11y-reorder>, defined in this (isolated) file: these check the to-dos
// list renders each order it's given, saves the one a gesture ends with, and holds updates
// meanwhile. In jsdom, a <button> gets no click from Space or Enter: a click stands for them.
// Real timers: a re-render that removes the focused handle makes jsdom start a rendering-update
// interval, cleared later by its id. The fake clock's ids restart at 1 on each useFakeTimers(),
// so that stale id can delete an unrelated fake timer (the announcer's, once). See
// tools/nutin-plans/FAKE_TIMER_ID_REUSE.md. In real time, messages only join when they fall in the
// same short window: each announcement is read right after the step that makes it.
describe('TodoListComponent - reordering', () => {
  let panel;
  let list;
  let todos;

  const handle = (todo) => $(`[data-todo-id="${todo.id}"] .todo-item__handle`);
  const shown = () => $$('[data-catalog="open-todos"] .todo-item__text').map((el) => el.textContent);
  const stored = async () => (await scopeStoreService.load(KEYS)).page.todos.map((t) => t.text);
  const items = () => $$('[data-catalog="open-todos"] > li');
  const mount = (items = todos) => {
    const placeholder = document.getElementById('app').appendChild(document.createElement('div'));
    list = new TodoListComponent(placeholder, { scope: 'page', keys: () => KEYS, todos: items });
    list.render();
  };
  // Each open to-do is 40px tall.
  const layOut = () => layOutItems('[data-catalog="open-todos"] > li', 40);

  beforeEach(async () => {
    panel = await startPanel();
    const now = spyOn(Date, 'now');
    for (const [i, text] of ['A', 'B', 'C'].entries()) {
      now.andReturn(1000 + i);
      await scopeStoreService.addTodo('page', KEYS.page, text);
    }
    now.restore();
    todos = (await scopeStoreService.load(KEYS)).page.todos;
    mount();
    await settle();
  });

  afterEach(async () => {
    list.destroy();
    resetAnnouncer();
    await panel.stop();
  });

  it('is an <a11y-reorder> keyed by the to-dos, each handle labelled and explained', () => {
    expect(list.getElement().localName).toBe('a11y-reorder');
    expect(items().map((li) => li.dataset.reorderItem)).toEqual(todos.map((todo) => todo.id));
    expect(handle(todos[0]).getAttribute('aria-label')).toBe('Reorder A');
    expect(handle(todos[0]).getAttribute('aria-pressed')).toBe('false');
    const help = document.getElementById(handle(todos[0]).getAttribute('aria-describedby'));
    expect(help.textContent).toContain('Press Space to pick up');
  });

  it('shows no handle with a single open to-do, nor on done ones, and leaves nothing to reorder', async () => {
    list.destroy();
    const done = await scopeStoreService.update('todos', todos[1], { done: true });
    mount([todos[0], done]);
    await settle();
    // The open one's handle is hidden by the list's class (see the stylesheet); a done one has none.
    expect($('.todo-list__open').classList.contains('todo-list__open--reorderable')).toBe(false);
    expect($(`[data-todo-id="${done.id}"] .todo-item__handle`)).toBeFalsy();
    expect($('[data-reorder-item]')).toBeFalsy();
    expect($('.a11y-reorder__instructions')).toBeFalsy();
  });

  it('offers "Move into a checklist…" on the to-dos it keeps once a checklist comes in, and drops it when it goes', async () => {
    const offered = (todo) => !!document.getElementById(`todo-${todo.id}-menu`)?.querySelector('[data-action="move-into-checklist"]');
    const kept = $(`[data-todo-id="${todos[1].id}"]`);
    expect(offered(todos[1])).toBe(false);
    const groceries = await scopeStoreService.update('todos', todos[0], { items: [{ id: 'i1', text: 'Milk', done: false }] });
    list.update([groceries, todos[1], todos[2]]);
    await settle();
    expect($(`[data-todo-id="${todos[1].id}"]`)).toBe(kept);
    expect(offered(todos[1])).toBe(true);
    list.update([todos[1], todos[2]]);
    await settle();
    expect(offered(todos[1])).toBe(false);
  });

  it('picks a to-do up, moves it with the arrows and drops it', async () => {
    handle(todos[0]).focus();
    handle(todos[0]).click();
    await settle();
    expect(handle(todos[0]).getAttribute('aria-pressed')).toBe('true');
    expect(await spoken()).toBe('A picked up. Position 1 of 3.');

    keydown(handle(todos[0]), 'ArrowDown');
    expect(shown()).toEqual(['B', 'A', 'C']);
    await settle();
    expect(document.activeElement).toBe(handle(todos[0]));
    expect(handle(todos[0]).getAttribute('aria-pressed')).toBe('true');
    expect(await spoken()).toBe('Moved to position 2 of 3.');

    keydown(handle(todos[0]), 'End');
    expect(await spoken()).toBe('Moved to position 3 of 3.');
    // Already last: nothing moves, nothing is said.
    keydown(handle(todos[0]), 'ArrowDown');
    expect(shown()).toEqual(['B', 'C', 'A']);

    handle(todos[0]).click();
    await settle();
    expect(await stored()).toEqual(['B', 'C', 'A']);
    expect(handle(todos[0]).getAttribute('aria-pressed')).toBe('false');
    expect(document.activeElement).toBe(handle(todos[0]));
    expect(await spoken()).toBe('A dropped at position 3 of 3.');
  });

  it('moves up and to the top with ArrowUp and Home', async () => {
    handle(todos[2]).focus();
    handle(todos[2]).click();
    keydown(handle(todos[2]), 'ArrowUp');
    expect(shown()).toEqual(['A', 'C', 'B']);
    await settle();
    keydown(handle(todos[2]), 'Home');
    keydown(handle(todos[2]), 'ArrowUp');
    await settle();
    handle(todos[2]).click();
    await settle();
    expect(await stored()).toEqual(['C', 'A', 'B']);
  });

  it('puts everything back with Escape', async () => {
    handle(todos[0]).focus();
    handle(todos[0]).click();
    expect(await spoken()).toBe('A picked up. Position 1 of 3.');
    keydown(handle(todos[0]), 'ArrowDown');
    await settle();
    expect(await spoken()).toBe('Moved to position 2 of 3.');
    keydown(handle(todos[0]), 'Escape');
    await settle();

    expect(shown()).toEqual(['A', 'B', 'C']);
    expect(handle(todos[0]).getAttribute('aria-pressed')).toBe('false');
    expect(document.activeElement).toBe(handle(todos[0]));
    expect(await spoken()).toBe('Reorder cancelled. A back at position 1 of 3.');
    expect(await stored()).toEqual(['A', 'B', 'C']);
  });

  it('drops where it is when focus leaves, and says so when nothing moved', async () => {
    const set = spyOn(panel.fake.storage.local, 'set');
    handle(todos[1]).focus();
    handle(todos[1]).click();
    expect(await spoken()).toBe('B picked up. Position 2 of 3.');
    keydown(handle(todos[1]), 'ArrowUp');
    await settle();
    expect(await spoken()).toBe('Moved to position 1 of 3.');
    $('.todo-composer__input').focus();
    await settle();
    expect(await stored()).toEqual(['B', 'A', 'C']);
    expect(await spoken()).toBe('B dropped at position 1 of 3.');

    const writes = set.callCount;
    handle(todos[2]).focus();
    handle(todos[2]).click();
    expect(await spoken()).toBe('C picked up. Position 3 of 3.');
    keydown(handle(todos[2]), 'ArrowDown');
    handle(todos[2]).click();
    await settle();
    expect(await spoken()).toBe('C dropped at position 3 of 3.');
    expect(set.callCount).toBe(writes);
    set.restore();
  });

  it('drops a picked-up to-do after a press elsewhere takes its focus away', async () => {
    handle(todos[0]).focus();
    handle(todos[0]).click();
    keydown(handle(todos[0]), 'ArrowDown');
    await settle();
    pointer('pointerdown', document.body, 0);
    handle(todos[0]).blur();
    await settle();
    expect(await stored()).toEqual(['B', 'A', 'C']);
  });

  it('ignores keys away from the handles, and other keys on them', async () => {
    keydown($('.todo-composer__input'), 'ArrowDown');
    keydown(handle(todos[0]), 'ArrowDown');
    expect(handle(todos[0]).getAttribute('aria-pressed')).toBe('false');
    expect(shown()).toEqual(['A', 'B', 'C']);
    handle(todos[0]).focus();
    handle(todos[0]).click();
    keydown(handle(todos[0]), 'a');
    expect(shown()).toEqual(['A', 'B', 'C']);
    keydown(handle(todos[0]), 'Escape');
  });

  it('holds updates from elsewhere until the to-do is dropped', async () => {
    handle(todos[0]).focus();
    handle(todos[0]).click();
    const added = await scopeStoreService.addTodo('page', KEYS.page, 'D');
    list.update([...todos, added]);
    expect(shown()).toEqual(['A', 'B', 'C']);

    keydown(handle(todos[0]), 'Escape');
    expect(shown()).toEqual(['A', 'B', 'C', 'D']);
  });

  it('releases updates held during a pick-up dropped in place', async () => {
    handle(todos[0]).focus();
    handle(todos[0]).click();
    const added = await scopeStoreService.addTodo('page', KEYS.page, 'D');
    list.update([...todos, added]);
    handle(todos[0]).click();
    await settle();
    expect(shown()).toEqual(['A', 'B', 'C', 'D']);
  });

  it('reorders by dragging a handle, the others making room', async () => {
    layOut();
    pointer('pointerdown', handle(todos[0]), 20);
    pointer('pointermove', handle(todos[0]), 105);
    expect(items()[0].classList.contains('a11y-reorder-dragging')).toBe(true);
    expect(items()[0].style.transform).toBe('translateY(85px)');
    expect(items()[1].style.transform).toBe('translateY(-40px)');
    expect(items()[2].style.transform).toBe('translateY(-40px)');

    pointer('pointermove', handle(todos[0]), 65);
    expect(items()[2].style.transform).toBe('');

    pointer('pointerup', handle(todos[0]), 65);
    await settle();
    expect(shown()).toEqual(['B', 'A', 'C']);
    expect(await stored()).toEqual(['B', 'A', 'C']);
    expect(items().every((li) => !li.style.transform && !li.classList.contains('a11y-reorder-dragging'))).toBe(true);
    expect(document.activeElement).toBe(handle(todos[0]));
    expect(await spoken()).toBe('A moved to position 2 of 3.');
  });

  it('moves a dragged to-do up, the ones above making room', () => {
    layOut();
    pointer('pointerdown', handle(todos[2]), 100);
    pointer('pointermove', handle(todos[2]), 10);
    expect(items()[0].style.transform).toBe('translateY(40px)');
    expect(items()[1].style.transform).toBe('translateY(40px)');
    pointer('pointercancel', handle(todos[2]), 10);
    expect(shown()).toEqual(['A', 'B', 'C']);
    expect(items().every((li) => !li.style.transform)).toBe(true);
  });

  it('cancels a drag with Escape, and drops in place without saving', async () => {
    layOut();
    const set = spyOn(panel.fake.storage.local, 'set');
    pointer('pointerdown', handle(todos[0]), 20);
    pointer('pointermove', handle(todos[0]), 105);
    keydown(handle(todos[0]), 'Escape');
    pointer('pointerup', handle(todos[0]), 105);

    pointer('pointerdown', handle(todos[1]), 60);
    pointer('pointermove', handle(todos[1]), 70);
    pointer('pointerup', handle(todos[1]), 70);
    await settle();

    expect(set.callCount).toBe(0);
    set.restore();
    expect(shown()).toEqual(['A', 'B', 'C']);
  });

  it('ignores secondary buttons, other pointers, and pointers away from the handles', () => {
    layOut();
    pointer('pointerdown', handle(todos[0]), 20, { button: 2 });
    pointer('pointermove', handle(todos[0]), 105, { button: 2 });
    pointer('pointerdown', $('.todo-composer__input'), 20);
    pointer('pointermove', $('.todo-composer__input'), 105);
    expect($('.a11y-reorder-dragging')).toBeFalsy();

    pointer('pointerdown', handle(todos[0]), 20, { pointerId: 1 });
    pointer('pointermove', handle(todos[0]), 105, { pointerId: 2 });
    expect($('.a11y-reorder-dragging')).toBeFalsy();
    pointer('pointermove', handle(todos[0]), 105, { pointerId: 1 });
    expect($('.a11y-reorder-dragging')).toBeTruthy();
    pointer('pointercancel', handle(todos[0]), 105);
  });

  it('reports a failed save and shows the order as it still is', async () => {
    handle(todos[0]).focus();
    handle(todos[0]).click();
    keydown(handle(todos[0]), 'ArrowDown');
    await settle();
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    handle(todos[0]).click();
    await settle();

    expect(panel.toasts.at(-1)).toEqual({ message: 'Couldn\'t reorder the to-dos. Quota exceeded.', type: 'error', duration: 6000 });
    expect(shown()).toEqual(['A', 'B', 'C']);
  });

  it('lets go of a drag when the list goes away mid-drag', async () => {
    layOut();
    const removed = spyOn(window, 'removeEventListener');
    const set = spyOn(panel.fake.storage.local, 'set');
    pointer('pointerdown', handle(todos[0]), 20);
    pointer('pointermove', handle(todos[0]), 105);

    // E.g. the user switched browser tab with the keyboard: the panel shows another list.
    list.destroy();
    expect(removed.calls.some(([type]) => type === 'blur')).toBe(true);
    removed.restore();

    // The window losing focus later doesn't drop the to-do into a list that's gone.
    window.dispatchEvent(new window.Event('blur'));
    await settle();
    expect(set.callCount).toBe(0);
    set.restore();
    mount();
  });

  it('ignores a pointer cancel with no drag going on', () => {
    pointer('pointercancel', handle(todos[0]), 0);
    expect(shown()).toEqual(['A', 'B', 'C']);
  });

  it('keeps the done to-dos when the open ones are reordered', async () => {
    list.destroy();
    const extra = await scopeStoreService.addTodo('page', KEYS.page, 'Done one');
    const done = await scopeStoreService.update('todos', extra, { done: true });
    mount([...todos, done]);
    await settle();
    expect($$('[data-catalog="done-todos"] > li').some((li) => li.dataset.reorderItem)).toBe(false);
    handle(todos[2]).focus();
    handle(todos[2]).click();
    keydown(handle(todos[2]), 'Home');
    await settle();
    handle(todos[2]).click();
    await settle();

    expect(shown()).toEqual(['C', 'A', 'B']);
    expect($$('[data-catalog="done-todos"] .todo-item__text').map((el) => el.textContent)).toEqual(['Done one']);
    expect(await stored()).toEqual(['C', 'A', 'B', 'Done one']);
  });

  it('keeps the items while one is moved: only their places change', async () => {
    const before = $$('[data-catalog="open-todos"] .todo-item');
    handle(todos[0]).focus();
    handle(todos[0]).click();
    keydown(handle(todos[0]), 'ArrowDown');
    await settle();
    const after = $$('[data-catalog="open-todos"] .todo-item');
    expect(after).toEqual([before[1], before[0], before[2]]);
    keydown(handle(todos[0]), 'Escape');
  });

  it('ends a drag whose pointer capture is lost, and applies what was held meanwhile', async () => {
    layOut();
    pointer('pointerdown', handle(todos[0]), 20);
    pointer('pointermove', handle(todos[0]), 105);
    const added = await scopeStoreService.addTodo('page', KEYS.page, 'D');
    list.update([...todos, added]);
    expect(shown()).toEqual(['A', 'B', 'C']);

    handle(todos[0]).dispatchEvent(new window.Event('lostpointercapture', { bubbles: true }));

    expect($('.a11y-reorder-dragging')).toBeFalsy();
    expect(shown()).toEqual(['A', 'B', 'C', 'D']);
  });

  it('ends a drag when the panel loses focus', () => {
    layOut();
    pointer('pointerdown', handle(todos[0]), 20);
    pointer('pointermove', handle(todos[0]), 105);
    window.dispatchEvent(new window.Event('blur'));
    expect($('.a11y-reorder-dragging')).toBeFalsy();
    expect(items().every((li) => !li.style.transform)).toBe(true);
  });

  it('drops an update held during a reorder that was saved: it predates the new order', async () => {
    handle(todos[2]).focus();
    handle(todos[2]).click();
    // Held: the old order, from a reload during the grab.
    list.update([...todos]);
    keydown(handle(todos[2]), 'Home');
    await settle();
    handle(todos[2]).click();
    await settle();
    expect(shown()).toEqual(['C', 'A', 'B']);
  });

  it('applies the held update after a reorder that failed', async () => {
    handle(todos[0]).focus();
    handle(todos[0]).click();
    const added = await scopeStoreService.addTodo('page', KEYS.page, 'D');
    list.update([...todos, added]);
    keydown(handle(todos[0]), 'ArrowDown');
    await settle();
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    handle(todos[0]).click();
    await settle();
    expect(shown()).toEqual(['A', 'B', 'C', 'D']);
  });

  it('follows the "Done" group being opened in another window', async () => {
    list.destroy();
    const done = await scopeStoreService.update('todos', todos[0], { done: true });
    mount([done, todos[1], todos[2]]);
    expect($('#todo-done-items').hidden).toBe(true);

    await panel.fake.storage.local.set({ 'settings:doneExpanded': true });
    expect($('#todo-done-items').hidden).toBe(false);
  });

  it('follows the "Done" group opened in another window during a pick-up, once it\'s dropped', async () => {
    list.destroy();
    const done = await scopeStoreService.update('todos', todos[0], { done: true });
    mount([done, todos[1], todos[2]]);
    await settle();
    handle(todos[1]).focus();
    handle(todos[1]).click();
    await panel.fake.storage.local.set({ 'settings:doneExpanded': true });
    expect($('#todo-done-items').hidden).toBe(true);
    handle(todos[1]).click();
    await settle();
    expect($('#todo-done-items').hidden).toBe(false);
  });

  it('reports a failed "Done" toggle, leaving no focus request behind', async () => {
    list.destroy();
    const done = await scopeStoreService.update('todos', todos[0], { done: true });
    mount([done, todos[1], todos[2]]);
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    $('.todo-list__done-toggle').click();
    await settle();
    expect(panel.toasts.at(-1).message).toBe('Couldn\'t save that setting. Quota exceeded.');
    expect(hasRequestedFocus()).toBe(false);
  });
});

describe('TodoListComponent - selecting', () => {
  let panel;
  let list;
  let todos;

  const mount = (items) => {
    const placeholder = document.getElementById('app').appendChild(document.createElement('div'));
    list = new TodoListComponent(placeholder, { scope: 'page', keys: () => KEYS, todos: items });
    list.render();
  };
  const stored = async (scope = 'page') => (await scopeStoreService.load(KEYS))[scope].todos;
  const storedTexts = async (scope) => (await stored(scope)).map((t) => t.text);
  const box = (id) => $(`[data-todo-id="${id}"] .todo-item__select-box`);
  const byText = (text) => todos.find((t) => t.text === text).id;
  // An action of the selection bar's "⋯" menu, and whether it's shown unavailable.
  const action = (name) => document.getElementById('selection-menu').querySelector(`[data-action="${name}"]`);
  const blocked = (name) => action(name).getAttribute('aria-disabled') === 'true';

  beforeEach(async () => {
    panel = await startPanel();
    const now = spyOn(Date, 'now');
    for (const [i, text] of ['Open A', 'Open B', 'Done C'].entries()) {
      now.andReturn(1000 + i);
      await scopeStoreService.addTodo('page', KEYS.page, text);
    }
    now.restore();
    const c = (await stored()).find((t) => t.text === 'Done C');
    await scopeStoreService.update('todos', c, { done: true });
    todos = await stored();
    mount(todos);
  });

  afterEach(async () => {
    list.destroy();
    await panel.stop();
  });

  it('makes done to-dos selectable too, their folded group shown meanwhile', () => {
    expect(settingsService.doneExpanded).toBe(false);
    $('.todo-list__select').click();

    expect($$('.todo-item__select-box').length).toBe(3);
    expect($('#todo-done-items').hidden).toBe(false);
    expect($('.todo-list__done-toggle')).toBeFalsy();
    expect($('.todo-list__done-heading').textContent).toBe('Done (1)');
    expect($('.todo-item__checkbox')).toBeFalsy();
    expect($('.todo-item__actions')).toBeFalsy();
    expect(settingsService.doneExpanded).toBe(false);

    $('.selection-bar__cancel').click();
    expect($('#todo-done-items').hidden).toBe(true);
  });

  it('disables the quick add while selecting, back once cancelled or done, not after a failed delete', async () => {
    const fieldset = () => $('.todo-composer__fieldset');
    $('.todo-list__select').click();
    expect(fieldset().disabled).toBe(true);
    $('.selection-bar__cancel').click();
    expect(fieldset().disabled).toBe(false);

    $('.todo-list__select').click();
    box(byText('Open A')).click();
    panel.fake.storage.local.failNextSet = new Error('Nope.');
    $('.selection-bar__delete').click();
    await settle();
    // Back to what was selected: still selecting.
    expect($('.selection-bar__count')).toBeTruthy();
    expect(fieldset().disabled).toBe(true);

    $('.selection-bar__delete').click();
    await settle();
    expect(await storedTexts()).toEqual(['Open B', 'Done C']);
    expect(fieldset().disabled).toBe(false);
  });

  it('disables Move while a done to-do is selected, and says why', () => {
    $('.todo-list__select').click();
    box(byText('Done C')).click();
    expect($('.selection-bar__delete').disabled).toBe(false);
    expect(blocked('move')).toBe(true);
    expect(action('move').getAttribute('aria-describedby')).toBe('selection-bar-hint');
    expect($('.selection-bar__hint').hidden).toBe(false);
    expect($('.selection-bar__hint').textContent).toBe('Done to-dos can\'t be moved.');

    box(byText('Done C')).click();
    box(byText('Open A')).click();
    expect(blocked('move')).toBe(false);
    expect($('.selection-bar__hint').hidden).toBe(true);
  });

  it('does nothing when a blocked action is picked', async () => {
    $('.todo-list__select').click();
    box(byText('Done C')).click();
    action('move').click();
    await settle();
    expect(await storedTexts('site')).toEqual([]);
    expect($('.selection-bar__count').textContent).toBe('1 to-do selected');
  });

  it('offers Cancel, Delete and "⋯", the menu holding the items\' actions, and copies open and done ones in the order shown, still selecting', async () => {
    const clipboard = installFakeClipboard();
    try {
      $('.todo-list__select').click();
      expect($$('.selection-bar__actions button').map((b) => b.textContent)).toEqual(['Cancel', 'Delete', '⋯']);
      expect($('.selection-bar__more').getAttribute('aria-label')).toBe('More actions for the selected to-dos');
      expect([...document.getElementById('selection-menu').querySelectorAll('[role="menuitem"]')].map((m) => m.textContent))
        .toEqual(['Copy to clipboard', 'Download as one file', 'Download as separate files (.zip)', 'Mark as done', 'Set due date…', 'Move to this site']);
      expect($('.selection-bar__more').disabled).toBe(true);
      box(byText('Done C')).click();
      box(byText('Open B')).click();
      box(byText('Open A')).click();
      expect($('.selection-bar__more').disabled).toBe(false);
      action('copy').click();
      await settle();

      expect(clipboard.texts).toEqual(['- Open A\n- Open B\n- Done C']);
      expect(panel.toasts.at(-1)).toEqual({ message: '3 to-dos copied to the clipboard.', type: 'success' });
      expect($('.selection-bar__count').textContent).toBe('3 to-dos selected');
    } finally {
      uninstallFakeClipboard();
    }
  });

  it('copies a selected checklist with its items nested under its name', async () => {
    const clipboard = installFakeClipboard();
    try {
      const groceries = await scopeStoreService.addTodo('page', KEYS.page, 'Groceries', [
        { id: 'm', text: 'Milk', done: true },
        { id: 'b', text: 'Bread', done: false },
      ]);
      list.update(await stored());
      $('.todo-list__select').click();
      box(groceries.id).click();
      box(byText('Open A')).click();
      action('copy').click();
      await settle();

      expect(clipboard.text).toBe('- Open A\n- Groceries\n  - Milk\n  - Bread');
    } finally {
      uninstallFakeClipboard();
    }
  });

  it('downloads open and done ones as one file, in the order shown, checklists nested, done ones checked in .md', async () => {
    const downloads = installFakeDownloads();
    try {
      const groceries = await scopeStoreService.addTodo('page', KEYS.page, 'Groceries', [
        { id: 'm', text: 'Milk', done: true },
        { id: 'b', text: 'Bread', done: false },
      ]);
      list.update(await stored());
      $('.todo-list__select').click();
      box(byText('Done C')).click();
      box(groceries.id).click();
      box(byText('Open A')).click();
      action('download').click();
      await settle();
      await settingsService.setFormat('txt');
      action('download').click();
      await settle();

      const name = `notelet-todos-${dateString(new Date())}`;
      expect(await downloads.files()).toEqual([
        { name: `${name}.md`, type: 'text/markdown;charset=utf-8', text: '- [ ] Open A\n- [ ] Groceries\n  - [x] Milk\n  - [ ] Bread\n- [x] Done C\n' },
        { name: `${name}.txt`, type: 'text/plain;charset=utf-8', text: '- Open A\n- Groceries\n  - Milk\n  - Bread\n- Done C\n' },
      ]);
      expect(panel.toasts.at(-1)).toEqual({ message: `Downloading 3 to-dos as “${name}.txt”.`, type: 'success' });
      expect($('.selection-bar__count').textContent).toBe('3 to-dos selected');
    } finally {
      uninstallFakeDownloads();
    }
  });

  it('downloads open and done ones as a ZIP of one task-list file each, in the order shown', async () => {
    const downloads = installFakeDownloads();
    try {
      $('.todo-list__select').click();
      box(byText('Done C')).click();
      box(byText('Open A')).click();
      action('download-zip').click();
      await settle();

      expect((await downloads.files())[0].name).toBe(`notelet-todos-${dateString(new Date())}.zip`);
      expect(readZip((await downloads.bytes())[0]).map(({ name, text }) => ({ name, text })))
        .toEqual([{ name: 'Open A.md', text: '- [ ] Open A\n' }, { name: 'Done C.md', text: '- [x] Done C\n' }]);
      expect($('.selection-bar__count').textContent).toBe('2 to-dos selected');
    } finally {
      uninstallFakeDownloads();
    }
  });

  it('deletes open and done ones together, with an undo', async () => {
    $('.todo-list__select').click();
    box(byText('Open A')).click();
    box(byText('Done C')).click();
    expect($('.selection-bar__count').textContent).toBe('2 to-dos selected');
    $('.selection-bar__delete').click();
    await settle();

    expect(await storedTexts()).toEqual(['Open B']);
    const toast = panel.toasts.at(-1);
    expect(toast.message).toBe('2 to-dos deleted.');
    toast.onAction();
    await settle();
    expect(await storedTexts()).toEqual(['Open A', 'Open B', 'Done C']);
  });

  it('moves open ones to this site, on top, with an undo', async () => {
    await scopeStoreService.addTodo('site', KEYS.site, 'On the site');
    $('.todo-list__select').click();
    box(byText('Open B')).click();
    box(byText('Open A')).click();
    action('move').click();
    await settle();

    expect(await storedTexts('site')).toEqual(['Open A', 'Open B', 'On the site']);
    expect(await storedTexts('page')).toEqual(['Done C']);
    const toast = panel.toasts.at(-1);
    expect(toast.message).toBe('Moved 2 to-dos to this site.');
    toast.onAction();
    await settle();
    expect(await storedTexts('page')).toEqual(['Open A', 'Open B', 'Done C']);
    expect(await storedTexts('site')).toEqual(['On the site']);
  });

  it('offers "Mark as done", only while an open to-do is selected', () => {
    $('.todo-list__select').click();
    expect(action('mark-done').textContent).toBe('Mark as done');
    box(byText('Done C')).click();
    expect(blocked('mark-done')).toBe(true);
    box(byText('Open A')).click();
    expect(blocked('mark-done')).toBe(false);
  });

  it('marks the open selected ones as done, skipping done ones, with an undo', async () => {
    $('.todo-list__select').click();
    box(byText('Open A')).click();
    box(byText('Done C')).click();
    action('mark-done').click();
    await settle();

    const done = async () => (await stored()).filter((t) => t.done).map((t) => t.text).sort();
    expect(await done()).toEqual(['Done C', 'Open A']);
    expect($('.selection-bar')).toBeFalsy();
    expect(settingsService.doneExpanded).toBe(true);
    const toast = panel.toasts.at(-1);
    expect(toast.message).toBe('1 to-do marked as done.');
    toast.onAction();
    await settle();
    expect(await done()).toEqual(['Done C']);
  });

  it('marks a checklist as done with all its items, and Undo unchecks only the ones that were open', async () => {
    await scopeStoreService.addTodo('page', KEYS.page, 'Trip', [
      { id: 'a', text: 'Passport', done: true },
      { id: 'b', text: 'Tickets', done: false },
    ]);
    list.destroy();
    todos = await stored();
    mount(todos);
    $('.todo-list__select').click();
    box(byText('Trip')).click();
    action('mark-done').click();
    await settle();

    const trip = async () => (await stored()).find((t) => t.text === 'Trip');
    expect((await trip()).done).toBe(true);
    expect((await trip()).items.map((item) => item.done)).toEqual([true, true]);
    panel.toasts.at(-1).onAction();
    await settle();
    expect((await trip()).done).toBe(false);
    expect((await trip()).items.map((item) => item.done)).toEqual([true, false]);
  });

  it('disables a checklist\'s item checkboxes while selecting, a click on an item\'s text selecting the checklist', async () => {
    await scopeStoreService.addTodo('page', KEYS.page, 'Trip', [
      { id: 'a', text: 'Passport', done: false },
      { id: 'b', text: 'Tickets', done: true },
    ]);
    list.destroy();
    todos = await stored();
    mount(todos);
    const itemBoxes = () => $$(`[data-todo-id="${byText('Trip')}"] .checklist-item__checkbox`);
    expect(itemBoxes().map((el) => el.disabled)).toEqual([false, false]);

    $('.todo-list__select').click();
    expect(itemBoxes().map((el) => el.disabled)).toEqual([true, true]);
    $(`[data-todo-id="${byText('Trip')}"] [data-item-id="a"] .checklist-item__text`).click();
    expect(box(byText('Trip')).checked).toBe(true);
    await settle();
    expect((await stored()).find((t) => t.text === 'Trip').items.map((item) => item.done)).toEqual([false, true]);

    $('.selection-bar__cancel').click();
    expect(itemBoxes().map((el) => el.disabled)).toEqual([false, false]);
  });

  it('reports a failed "Mark as done" and goes back to the selection', async () => {
    $('.todo-list__select').click();
    box(byText('Open A')).click();
    const set = spyOn(panel.fake.storage.local, 'set').andCallFake(async (items) => {
      if (Object.keys(items).some((key) => key.includes('todos'))) throw new Error('Nope.');
    });
    action('mark-done').click();
    await settle();
    set.restore();

    expect(panel.toasts.at(-1).message).toBe('Couldn\'t mark the to-dos as done. Nope.');
    expect(box(byText('Open A')).checked).toBe(true);
    expect($('.selection-bar__count').textContent).toBe('1 to-do selected');
    expect(document.activeElement).toBe($('.selection-bar__more'));
    expect((await stored()).filter((t) => t.done).map((t) => t.text)).toEqual(['Done C']);
  });

  it('offers "Set due date…", only while an open to-do is selected', () => {
    $('.todo-list__select').click();
    expect(action('set-due').textContent).toBe('Set due date…');
    box(byText('Done C')).click();
    expect(blocked('set-due')).toBe(true);
    action('set-due').click();
    expect($('.selection-bar .due-picker')).toBeFalsy();
    box(byText('Open A')).click();
    expect(blocked('set-due')).toBe(false);
  });

  it('dates the open selected ones from an inline picker, done ones keeping theirs, with Undo', async () => {
    const due = addDays(todayString(Date.now()), 3);
    await scopeStoreService.update('todos', todos.find((t) => t.text === 'Open B'), { due: addDays(todayString(Date.now()), 9) });
    list.destroy();
    todos = await stored();
    mount(todos);
    $('.todo-list__select').click();
    box(byText('Open A')).click();
    box(byText('Open B')).click();
    box(byText('Done C')).click();
    action('set-due').click();
    const input = $('.selection-bar .due-picker__input');
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute('min')).toBe(todayString(Date.now()));
    // Open B has a date: it can be removed.
    expect($('.selection-bar .due-picker__remove')).toBeTruthy();
    expect($('.selection-bar__count').textContent).toBe('3 to-dos selected');
    input.value = due;
    $('.selection-bar .due-picker form').requestSubmit();
    await settle();

    const dates = async () => (await stored()).map((t) => [t.text, t.due]);
    expect(await dates()).toEqual([['Open A', due], ['Open B', due], ['Done C', undefined]]);
    expect($('.selection-bar')).toBeFalsy();
    expect(panel.toasts.at(-1).message).toBe(`2 to-dos are now due ${formatDue(due)}. 1 done to-do kept its date.`);
    panel.toasts.at(-1).onAction();
    await settle();
    expect(await dates()).toEqual([['Open A', undefined], ['Open B', addDays(todayString(Date.now()), 9)], ['Done C', undefined]]);
  });

  it('removes the selected ones\' dates, and Cancel closes the picker, focus back on "⋯"', async () => {
    await scopeStoreService.update('todos', todos.find((t) => t.text === 'Open A'), { due: addDays(todayString(Date.now()), 2) });
    list.destroy();
    todos = await stored();
    mount(todos);
    $('.todo-list__select').click();
    box(byText('Open B')).click();
    action('set-due').click();
    expect($('.selection-bar .due-picker__remove')).toBeFalsy();
    $('.selection-bar .due-picker__cancel').click();
    expect($('.selection-bar .due-picker')).toBeFalsy();
    expect(document.activeElement).toBe($('.selection-bar__more'));
    expect($('.selection-bar__count').textContent).toBe('1 to-do selected');

    box(byText('Open A')).click();
    action('set-due').click();
    $('.selection-bar .due-picker__remove').click();
    await settle();
    expect((await stored()).every((t) => !('due' in t))).toBe(true);
    expect(panel.toasts.at(-1).message).toBe('2 to-dos have no due date anymore.');
  });

  it('selects a done to-do with a click on its text', () => {
    $('.todo-list__select').click();
    $(`[data-todo-id="${byText('Done C')}"] .todo-item__text`).click();
    expect(box(byText('Done C')).checked).toBe(true);
    expect($('.todo-editor')).toBeFalsy();
  });
});
