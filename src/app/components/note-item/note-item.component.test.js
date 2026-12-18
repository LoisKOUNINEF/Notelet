import { settingsService } from '#root/dist/src/app/services/settings/settings.service.js';
import { formatTimeAgo } from '#root/dist/src/app/lib/pipes.js';
import { SidebarComponent } from '#root/dist/src/app/components/sidebar/sidebar.component.js';
import { scopeStoreService } from '#root/dist/src/app/services/scope-store/scope-store.service.js';
import { installFakeClipboard, uninstallFakeClipboard } from '../../testing/fake-clipboard.js';
import { installFakeDownloads, uninstallFakeDownloads } from '../../testing/fake-downloads.js';
import { KEYS, keydown, mouseClick, settle, startPanel } from '../../testing/panel.js';

// A note's item in the page.
const item = (note) => $(`[data-note-id="${note.id}"]`);

// Items are tested in their list, in the panel: their actions go through the store and come back as a new list.
describe('NoteItemComponent', () => {
  let panel;
  let sidebar;
  let notes;

  const menuItem = (note, action) => document.getElementById(`note-${note.id}-menu`)?.querySelector(`[data-action="${action}"]`);
  const texts = () => $$('.note-item__text').map((el) => el.textContent);
  const stored = async () => scopeStoreService.load(KEYS);

  beforeEach(async () => {
    panel = await startPanel();
    const now = spyOn(Date, 'now');
    notes = [];
    // Oldest first, shown newest first: notes[2] is at the top.
    for (const [i, text] of ['First', 'Second', 'Third'].entries()) {
      now.andReturn(1_000_000 + i);
      notes.push(await scopeStoreService.addNote('page', KEYS.page, text));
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

  it('shows the text, when it was written, and actions named after the note', () => {
    const el = item(notes[0]);
    expect(texts()).toEqual(['Third', 'Second', 'First']);
    expect(el.querySelector('time').getAttribute('datetime')).toBe(new Date(notes[0].updatedAt).toISOString());
    expect(el.querySelector('time').textContent).not.toBe(String(notes[0].updatedAt));
    expect(el.querySelector('.note-item__meta').textContent).not.toContain('Edited');

    const textId = el.querySelector('.note-item__text').id;
    el.querySelectorAll('.note-item__actions button:not(.item-menu__trigger)').forEach((button) => expect(button.getAttribute('aria-describedby')).toBe(textId));
    expect(el.querySelector('.item-menu__trigger').getAttribute('aria-label')).toBe('More actions for: First');
    expect(menuItem(notes[0], 'move').textContent).toBe('Move to this site');
  });

  it('is an <article class="note-item"> directly inside its list item', () => {
    const el = item(notes[0]);
    expect(el.tagName).toBe('ARTICLE');
    expect(el.classList.contains('note-item')).toBe(true);
    expect(el.parentElement.tagName).toBe('LI');
    expect(el.parentElement.parentElement.classList.contains('note-list__items')).toBe(true);
  });

  it('edits in place, with the caret at the end', () => {
    item(notes[0]).querySelector('.note-item__edit').click();

    const input = item(notes[0]).querySelector('.note-editor__input');
    expect(input.value).toBe('First');
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(5);
  });

  it('saves an edit, then shows it as edited with the focus back on Edit', async () => {
    item(notes[0]).querySelector('.note-item__edit').click();
    item(notes[0]).querySelector('.note-editor__input').value = 'First, revised';
    item(notes[0]).querySelector('button[type="submit"]').click();
    await settle();

    expect((await stored()).page.notes.find((n) => n.id === notes[0].id).text).toBe('First, revised');
    expect(item(notes[0]).querySelector('.note-item__text').textContent).toBe('First, revised');
    expect(item(notes[0]).querySelector('.note-item__meta').textContent).toContain('Edited');
    expect(document.activeElement).toBe(item(notes[0]).querySelector('.note-item__edit'));
  });

  it('saves an edit on a click outside it, the focus left where the click put it', async () => {
    item(notes[0]).querySelector('.note-item__edit').click();
    item(notes[0]).querySelector('.note-editor__input').value = 'First, revised';
    const composer = $('.note-composer__input');
    mouseClick(composer);
    composer.focus();
    await settle();

    expect((await stored()).page.notes.find((n) => n.id === notes[0].id).text).toBe('First, revised');
    expect(item(notes[0]).querySelector('.note-editor')).toBeFalsy();
    expect(document.activeElement).toBe(composer);
  });

  it('closes an unchanged edit on a click outside it, and leaves an empty one open', async () => {
    item(notes[0]).querySelector('.note-item__edit').click();
    mouseClick(document.getElementById('app'));
    expect(item(notes[0]).querySelector('.note-editor')).toBeFalsy();
    expect(document.activeElement).not.toBe(item(notes[0]).querySelector('.note-item__edit'));

    item(notes[0]).querySelector('.note-item__edit').click();
    item(notes[0]).querySelector('.note-editor__input').value = '  ';
    mouseClick(document.getElementById('app'));
    await settle();
    expect(item(notes[0]).querySelector('.note-editor')).toBeTruthy();
    expect((await stored()).page.notes.find((n) => n.id === notes[0].id).text).toBe('First');
  });

  it('keeps an edit open on clicks inside it, its Heading menu included', async () => {
    item(notes[0]).querySelector('.note-item__edit').click();
    item(notes[0]).querySelector('.note-editor__input').value = 'First, revised';
    mouseClick(item(notes[0]).querySelector('.note-editor__input'));
    mouseClick(document.querySelector(`#note-${notes[0].id}-format-heading-menu [role="menuitem"]`));
    await settle();
    expect(item(notes[0]).querySelector('.note-editor')).toBeTruthy();
  });

  it('saves an edit when another note\'s Edit is clicked, which opens', async () => {
    item(notes[0]).querySelector('.note-item__edit').click();
    item(notes[0]).querySelector('.note-editor__input').value = 'First, revised';
    mouseClick(item(notes[1]).querySelector('.note-item__edit'));
    await settle();

    expect((await stored()).page.notes.find((n) => n.id === notes[0].id).text).toBe('First, revised');
    expect(item(notes[0]).querySelector('.note-editor')).toBeFalsy();
    expect(item(notes[1]).querySelector('.note-editor')).toBeTruthy();
  });

  it('saves with Ctrl+Enter', async () => {
    item(notes[0]).querySelector('.note-item__edit').click();
    const input = item(notes[0]).querySelector('.note-editor__input');
    input.value = 'Quick';
    keydown(input, 'Enter', { ctrlKey: true });
    await settle();
    expect(item(notes[0]).querySelector('.note-item__text').textContent).toBe('Quick');
  });

  it('cancels with Escape or Cancel, without saving', async () => {
    item(notes[0]).querySelector('.note-item__edit').click();
    item(notes[0]).querySelector('.note-editor__input').value = 'Discarded';
    keydown(item(notes[0]).querySelector('.note-editor__input'), 'Escape');
    expect(item(notes[0]).querySelector('.note-item__text').textContent).toBe('First');
    expect(document.activeElement).toBe(item(notes[0]).querySelector('.note-item__edit'));

    item(notes[0]).querySelector('.note-item__edit').click();
    item(notes[0]).querySelector('[data-event="click:_cancel"]').click();
    await settle();
    expect((await stored()).page.notes.find((n) => n.id === notes[0].id).text).toBe('First');
  });

  it('keeps an edit in progress while another note is deleted', async () => {
    item(notes[0]).querySelector('.note-item__edit').click();
    item(notes[0]).querySelector('.note-editor__input').value = 'Still typing';

    item(notes[2]).querySelector('.note-item__delete').click();
    await settle();

    expect(item(notes[2])).toBeFalsy();
    expect(item(notes[0]).querySelector('.note-editor__input').value).toBe('Still typing');
  });

  it('deletes a note, offers to undo it, and moves focus to the next one', async () => {
    // The middle one: "Second".
    item(notes[1]).querySelector('.note-item__delete').click();
    await settle();

    expect(texts()).toEqual(['Third', 'First']);
    expect(document.activeElement).toBe(item(notes[0]).querySelector('.note-item__edit'));
    const toast = panel.toasts.at(-1);
    expect(toast.message).toBe('Note “Second” deleted.');
    expect(toast.actionText).toBe('Undo');

    toast.onAction();
    await settle();
    expect(texts()).toEqual(['Third', 'Second', 'First']);
  });

  it('moves focus to the next note once a note added on top has moved the others down', async () => {
    // Kept items keep the index they were created with: the focus goes by where they are now.
    const fourth = await scopeStoreService.addNote('page', KEYS.page, 'Fourth');
    await settle();
    expect(texts()).toEqual(['Fourth', 'Third', 'Second', 'First']);
    item(notes[1]).querySelector('.note-item__delete').click();
    await settle();
    expect(texts()).toEqual(['Fourth', 'Third', 'First']);
    expect(document.activeElement).toBe(item(notes[0]).querySelector('.note-item__edit'));
    expect(item(fourth)).toBeTruthy();
  });

  it('moves focus to the previous note, then to the composer, as the list empties', async () => {
    item(notes[0]).querySelector('.note-item__delete').click();
    await settle();
    expect(document.activeElement).toBe(item(notes[1]).querySelector('.note-item__edit'));

    item(notes[1]).querySelector('.note-item__delete').click();
    await settle();
    item(notes[2]).querySelector('.note-item__delete').click();
    await settle();
    expect(document.activeElement).toBe($('.note-composer__input'));
    expect($('.note-list__empty')).toBeTruthy();
  });

  it('moves a note to the site notes', async () => {
    menuItem(notes[2], 'move').click();
    await settle();

    expect(texts()).toEqual(['Second', 'First']);
    expect((await stored()).site.notes.map((n) => n.id)).toEqual([notes[2].id]);
    const toast = panel.toasts.at(-1);
    expect(toast.message).toBe('Note “Third” moved to this site.');
    expect(toast.type).toBe('success');
    expect(toast.actionText).toBe('Undo');

    $('#scope-tab-site').click();
    expect(menuItem(notes[2], 'move').textContent).toBe('Move to this page');

    toast.onAction();
    await settle();
    expect((await stored()).page.notes.map((n) => n.id)).toEqual(notes.map((n) => n.id).reverse());
    expect((await stored()).site.notes).toEqual([]);
  });

  it('reports a failed save and stays in edit mode', async () => {
    item(notes[0]).querySelector('.note-item__edit').click();
    item(notes[0]).querySelector('.note-editor__input').value = 'Too long for sync';
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    item(notes[0]).querySelector('button[type="submit"]').click();
    await settle();

    expect(panel.toasts.at(-1)).toEqual({ message: 'Couldn\'t save note “First”. Quota exceeded.', type: 'error', duration: 6000 });
    expect(item(notes[0]).querySelector('.note-editor__input').value).toBe('Too long for sync');
  });

  it('leaves edit mode without saving when the text is unchanged', async () => {
    const set = spyOn(panel.fake.storage.local, 'set');
    item(notes[0]).querySelector('.note-item__edit').click();
    item(notes[0]).querySelector('button[type="submit"]').click();
    await settle();

    expect(set.callCount).toBe(0);
    set.restore();
    expect(item(notes[0]).querySelector('.note-item__text').textContent).toBe('First');
    expect(document.activeElement).toBe(item(notes[0]).querySelector('.note-item__edit'));
  });

  it('refuses to save an empty note and stays in edit mode', async () => {
    item(notes[0]).querySelector('.note-item__edit').click();
    item(notes[0]).querySelector('.note-editor__input').value = '  \n ';
    item(notes[0]).querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await settle();

    expect((await stored()).page.notes.find((n) => n.id === notes[0].id).text).toBe('First');
    expect(item(notes[0]).querySelector('.note-editor__input')).toBeTruthy();
  });

  it('saves with Cmd+Enter, but plain Enter only adds a line', async () => {
    item(notes[0]).querySelector('.note-item__edit').click();
    const input = item(notes[0]).querySelector('.note-editor__input');
    input.value = 'Two\nlines';
    keydown(input, 'Enter');
    await settle();
    expect(item(notes[0]).querySelector('.note-editor__input')).toBe(input);

    keydown(input, 'Enter', { metaKey: true });
    await settle();
    expect(item(notes[0]).querySelector('.note-item__text').textContent).toBe('Two\nlines');
  });

  it('keeps Escape from reaching the rest of the panel', () => {
    item(notes[0]).querySelector('.note-item__edit').click();
    let reached = false;
    const onKeydown = () => { reached = true; };
    document.addEventListener('keydown', onKeydown);
    keydown(item(notes[0]).querySelector('.note-editor__input'), 'Escape');
    document.removeEventListener('keydown', onKeydown);
    expect(reached).toBe(false);
  });

  it('moves a site note to the page notes', async () => {
    const siteNote = await scopeStoreService.addNote('site', KEYS.site, 'Only this page, after all');
    await settle();
    $('#scope-tab-site').click();

    menuItem(siteNote, 'move').click();
    await settle();

    expect(panel.toasts.at(-1).message).toBe('Note “Only this page,…” moved to this page.');
    expect((await stored()).page.notes.map((n) => n.id)).toContain(siteNote.id);
    expect((await stored()).site.notes).toEqual([]);
  });

  it('reports a failed move and keeps the note where it was', async () => {
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    menuItem(notes[0], 'move').click();
    await settle();

    expect(panel.toasts.at(-1)).toEqual({ message: 'Couldn\'t move note “First”. Quota exceeded.', type: 'error', duration: 6000 });
    expect(texts()).toEqual(['Third', 'Second', 'First']);
  });

  it('reports a failed delete and keeps the note', async () => {
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    item(notes[1]).querySelector('.note-item__delete').click();
    await settle();

    expect(panel.toasts.at(-1)).toEqual({ message: 'Couldn\'t delete note “Second”. Quota exceeded.', type: 'error', duration: 6000 });
    expect(texts()).toEqual(['Third', 'Second', 'First']);
  });

  it('reports a failed undo', async () => {
    item(notes[1]).querySelector('.note-item__delete').click();
    await settle();
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    panel.toasts.at(-1).onAction();
    await settle();

    expect(panel.toasts.at(-1)).toEqual({ message: 'Couldn\'t restore note “Second”. Quota exceeded.', type: 'error', duration: 6000 });
    expect(texts()).toEqual(['Third', 'First']);
  });

  it('opens the editor on a click on the card or its text, focused in its field', () => {
    item(notes[1]).querySelector('.note-item__text').click();
    expect(item(notes[1]).querySelector('.note-editor')).toBeTruthy();
    expect(document.activeElement).toBe(item(notes[1]).querySelector('.note-editor__input'));

    item(notes[0]).querySelector('.note-item__footer').click();
    expect(item(notes[0]).querySelector('.note-editor')).toBeTruthy();
  });

  it('doesn\'t open the editor from its buttons, nor when text in it is selected', async () => {
    item(notes[1]).querySelector('.item-menu__trigger').click();
    item(notes[1]).querySelector('.note-item__handle').click();
    expect(item(notes[1]).querySelector('.note-editor')).toBeFalsy();

    const text = item(notes[1]).querySelector('.note-item__text');
    document.getSelection().selectAllChildren(text);
    text.click();
    expect(item(notes[1]).querySelector('.note-editor')).toBeFalsy();
    document.getSelection().removeAllRanges();
  });

  it('shows a name as a heading above the text, naming the note in its controls', async () => {
    await scopeStoreService.update('notes', notes[1], { name: 'Ideas' });
    await settle();
    const el = item(notes[1]);
    const heading = el.querySelector('.note-item__name');
    expect(heading.tagName).toBe('H2');
    expect(heading.textContent).toBe('Ideas');
    expect(el.querySelector('.note-item__edit').getAttribute('aria-describedby')).toBe(heading.id);
    expect(el.querySelector('.item-menu__trigger').getAttribute('aria-label')).toBe('More actions for: Ideas');
    expect(item(notes[0]).querySelector('.note-item__name')).toBeFalsy();

    heading.click();
    expect(item(notes[1]).querySelector('.note-editor')).toBeTruthy();
  });

  it('saves a name alone, the text unchanged', async () => {
    item(notes[1]).querySelector('.note-item__edit').click();
    item(notes[1]).querySelector('.note-editor__name').value = 'Ideas';
    item(notes[1]).querySelector('button[type="submit"]').click();
    await settle();
    const saved = (await stored()).page.notes.find((n) => n.id === notes[1].id);
    expect(saved.name).toBe('Ideas');
    expect(saved.text).toBe('Second');
    expect(item(notes[1]).querySelector('.note-item__name').textContent).toBe('Ideas');
  });

});

describe('NoteItemComponent - naming and time', () => {
  let panel;
  let sidebar;

  const mount = async () => {
    sidebar = new SidebarComponent('#app');
    sidebar.render();
    await settle();
  };

  beforeEach(async () => {
    panel = await startPanel();
  });

  afterEach(async () => {
    sidebar.destroy();
    await panel.stop();
  });

  it('names a long note by its first line, cut to a readable length', async () => {
    const long = `${'A very long first line '.repeat(5)}\nSecond line`;
    const note = await scopeStoreService.addNote('page', KEYS.page, long);
    await scopeStoreService.addNote('page', KEYS.page, '\n  Starts after a blank line\nMore');
    await mount();

    const label = item(note).querySelector('.item-menu__trigger').getAttribute('aria-label');
    expect(label.startsWith('More actions for: A very long first line')).toBe(true);
    expect(label.endsWith('…')).toBe(true);
    // Cut at the last word that fits in 60 characters (see noteLabel).
    expect(label).toBe(`More actions for: ${'A very long first line '.repeat(3).slice(0, 57)}…`);
    expect($$('.item-menu__trigger').map((b) => b.getAttribute('aria-label'))).toContain('More actions for: Starts after a blank line');
  });

  it('keeps its relative time true as minutes pass, without re-rendering', async () => {
    const note = await scopeStoreService.addNote('page', KEYS.page, 'Timed');
    await mount();
    const time = item(note).querySelector('time');
    const now = spyOn(Date, 'now').andReturn(note.updatedAt + 5 * 60_000);
    panel.bus.emit('minute-tick');
    now.restore();

    expect(item(note).querySelector('time')).toBe(time);
    expect(time.textContent).toBe(formatTimeAgo(note.updatedAt, note.updatedAt + 5 * 60_000));
  });
});

describe('NoteItemComponent - Markdown', () => {
  let panel;
  let sidebar;

  const mount = async () => {
    sidebar = new SidebarComponent('#app');
    sidebar.render();
    await settle();
  };

  beforeEach(async () => {
    panel = await startPanel();
  });

  afterEach(async () => {
    sidebar.destroy();
    await panel.stop();
  });

  it('shows its text as Markdown, lines and blank lines as typed', async () => {
    const note = await scopeStoreService.addNote('page', KEYS.page, '# Trip\n- **milk**\n- eggs\n\nSee https://example.com <b>');
    await mount();
    const text = item(note).querySelector('.note-item__text');
    expect(text.tagName).toBe('DIV');
    expect(text.classList.contains('markdown')).toBe(true);
    expect(text.querySelector('h3').textContent).toBe('Trip');
    expect([...text.querySelectorAll('li')].map((li) => li.innerHTML)).toEqual(['<strong>milk</strong>', 'eggs']);
    expect(text.querySelectorAll('.markdown__gap').length).toBe(1);
    const link = text.querySelector('a');
    expect(link.getAttribute('href')).toBe('https://example.com');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(text.querySelector('b')).toBe(null);
    expect(text.lastElementChild.textContent).toBe('See https://example.com <b>');
  });

  it('shows a table, reachable by keyboard only while too wide for the panel', async () => {
    const note = await scopeStoreService.addNote('page', KEYS.page, '| Option | Size |\n| --- | --- |\n| ours | small |');
    await mount();
    const table = () => item(note).querySelector('.markdown__table');
    expect([...table().querySelectorAll('th')].map((th) => [th.textContent, th.getAttribute('scope')])).toEqual([['Option', 'col'], ['Size', 'col']]);
    // jsdom lays nothing out: it fits.
    expect(table().hasAttribute('tabindex')).toBe(false);
    expect(table().hasAttribute('role')).toBe(false);

    Object.defineProperty(HTMLDivElement.prototype, 'scrollWidth', { configurable: true, get: () => 500 });
    Object.defineProperty(HTMLDivElement.prototype, 'clientWidth', { configurable: true, get: () => 100 });
    try {
      const wide = await scopeStoreService.addNote('page', KEYS.page, '| Option | Size |\n| --- | --- |\n| ours | small |');
      await settle();
      const wideTable = item(wide).querySelector('.markdown__table');
      expect(wideTable.getAttribute('tabindex')).toBe('0');
      expect(wideTable.getAttribute('role')).toBe('region');
      expect(wideTable.getAttribute('aria-label')).toBe('Table: Option, Size');
    } finally {
      delete HTMLDivElement.prototype.scrollWidth;
      delete HTMLDivElement.prototype.clientWidth;
    }
  });

  it('opens a link, not the editor, on a click on it', async () => {
    const note = await scopeStoreService.addNote('page', KEYS.page, 'See https://example.com');
    await mount();
    const link = item(note).querySelector('.note-item__text a');
    // jsdom can't open a tab.
    link.addEventListener('click', (event) => event.preventDefault());
    link.click();
    expect(item(note).querySelector('.note-editor')).toBeFalsy();
  });

  it('names it in its controls without Markdown, and folds it to its first line rendered', async () => {
    const note = await scopeStoreService.addNote('page', KEYS.page, '- **Buy** milk\n- eggs');
    // Two notes: each gets a grab handle, named after it as reordering announces it.
    await scopeStoreService.addNote('page', KEYS.page, 'Other');
    await mount();
    expect(item(note).querySelector('.item-menu__trigger').getAttribute('aria-label')).toBe('More actions for: Buy milk');
    expect(item(note).querySelector('[data-reorder-label]').textContent).toBe('Buy milk');

    item(note).querySelector('.note-item__toggle').click();
    await settle();
    const summary = item(note).querySelector('.note-item__summary');
    expect(summary.innerHTML).toBe('<strong>Buy</strong> milk');
    expect(summary.classList.contains('note-item__summary--more')).toBe(true);
  });
});

describe('NoteItemComponent - actions menu', () => {
  let panel;
  let sidebar;
  let note;

  const item = () => $(`[data-note-id="${note.id}"]`);
  const menu = () => document.getElementById(`note-${note.id}-menu`);
  const actions = () => [...menu().querySelectorAll('[role="menuitem"]')].map((el) => el.textContent);

  beforeEach(async () => {
    panel = await startPanel();
    note = await scopeStoreService.addNote('page', KEYS.page, 'Plain');
    sidebar = new SidebarComponent('#app');
    sidebar.render();
    await settle();
  });

  afterEach(async () => {
    sidebar.destroy();
    await panel.stop();
  });

  it('shows Edit, Delete and a "More actions" trigger opening the other actions', () => {
    expect([...item().querySelectorAll('.note-item__actions button')].map((b) => b.textContent)).toEqual(['Edit', 'Delete', '⋯']);
    const trigger = item().querySelector('.item-menu__trigger');
    expect(trigger.getAttribute('aria-label')).toBe('More actions for: Plain');
    expect(menu().getAttribute('anchor')).toBe(trigger.id);
    expect(actions()).toEqual(['Copy to clipboard', 'Download', 'Move to this site']);
  });

  it('removes its menu with the note, and with edit mode', async () => {
    item().querySelector('.note-item__edit').click();
    expect(menu()).toBeFalsy();
    item().querySelector('.note-editor__actions button[type="button"]').click();
    expect(menu()).toBeTruthy();

    await scopeStoreService.remove('notes', note);
    await settle();
    expect(menu()).toBeFalsy();
  });

  it('ignores clicks in the menu outside its items', async () => {
    const set = spyOn(panel.fake.storage.local, 'set');
    menu().click();
    await settle();
    expect(set.callCount).toBe(0);
    set.restore();
  });
});

describe('NoteItemComponent - copy', () => {
  let panel;
  let sidebar;
  let clipboard;

  const item = (note) => $(`[data-note-id="${note.id}"]`);
  const copy = (note) => document.getElementById(`note-${note.id}-menu`).querySelector('[data-action="copy"]');
  const start = async (settings) => {
    panel = await startPanel({ settings });
    clipboard = installFakeClipboard();
  };
  const show = async () => {
    sidebar = new SidebarComponent('#app');
    sidebar.render();
    await settle();
  };

  afterEach(async () => {
    sidebar.destroy();
    uninstallFakeClipboard();
    await panel.stop();
  });

  it('copies a note\'s text as typed, Markdown included, and says so', async () => {
    await start();
    const note = await scopeStoreService.addNote('page', KEYS.page, '**Buy** milk\n- eggs');
    await show();
    const set = spyOn(panel.fake.storage.local, 'set');
    copy(note).click();
    await settle();

    expect(clipboard.texts).toEqual(['**Buy** milk\n- eggs']);
    expect(panel.toasts.at(-1)).toEqual({ message: 'Note “Buy milk” copied to the clipboard.', type: 'success' });
    // Nothing stored, nothing re-rendered.
    expect(set.callCount).toBe(0);
    set.restore();
    expect(item(note).querySelector('.note-item__edit')).toBeTruthy();
  });

  it('puts a named note\'s name first', async () => {
    await start();
    const note = await scopeStoreService.addNote('page', KEYS.page, 'Milk\nBread');
    await scopeStoreService.update('notes', note, { name: 'Groceries' });
    await show();
    copy(note).click();
    await settle();

    expect(clipboard.text).toBe('Groceries\n\nMilk\nBread');
    expect(panel.toasts.at(-1).message).toBe('Note “Groceries” copied to the clipboard.');
  });

  it('leaves out the Markdown with Format .txt', async () => {
    await start({ zipFormat: 'txt' });
    const note = await scopeStoreService.addNote('page', KEYS.page, '# Today\n**Buy** milk');
    await show();
    copy(note).click();
    await settle();

    expect(clipboard.text).toBe('Today\nBuy milk');
  });

  it('says when the clipboard refused', async () => {
    await start();
    const note = await scopeStoreService.addNote('page', KEYS.page, 'Plain');
    await show();
    clipboard.failNext = new Error('Document is not focused.');
    copy(note).click();
    await settle();

    expect(clipboard.texts).toEqual([]);
    expect(panel.toasts.at(-1).type).toBe('error');
    expect(panel.toasts.at(-1).message).toBe('Couldn\'t copy to the clipboard. Document is not focused.');
  });
});

describe('NoteItemComponent - download', () => {
  let panel;
  let sidebar;
  let downloads;

  // "Download", with Format set first.
  const pick = async (note, format) => {
    await settingsService.setFormat(format);
    document.getElementById(`note-${note.id}-menu`).querySelector('[data-action="download"]').click();
  };
  const start = async (settings) => {
    panel = await startPanel({ settings });
    downloads = installFakeDownloads();
  };
  const show = async () => {
    sidebar = new SidebarComponent('#app');
    sidebar.render();
    await settle();
  };

  afterEach(async () => {
    sidebar.destroy();
    uninstallFakeDownloads();
    await panel.stop();
  });

  it('downloads a named note as .md, named after it, and says so', async () => {
    await start();
    const note = await scopeStoreService.addNote('page', KEYS.page, '# Aisle 1\nMilk\nBread');
    await scopeStoreService.update('notes', note, { name: 'Groceries' });
    await show();
    const set = spyOn(panel.fake.storage.local, 'set');
    // Format .md, the default: nothing to set first.
    document.getElementById(`note-${note.id}-menu`).querySelector('[data-action="download"]').click();
    await settle();

    expect(await downloads.files()).toEqual([{ name: 'Groceries.md', type: 'text/markdown;charset=utf-8', text: '# Groceries\n\n## Aisle 1\n\nMilk\\\nBread\n' }]);
    expect(panel.toasts.at(-1)).toEqual({ message: 'Downloading “Groceries.md”.', type: 'success' });
    // Nothing stored.
    expect(set.callCount).toBe(0);
    set.restore();
  });

  it('downloads a note as .txt without its Markdown, with Format .txt', async () => {
    await start();
    const note = await scopeStoreService.addNote('page', KEYS.page, '**Buy** milk: now\n- eggs');
    await show();
    await pick(note, 'txt');
    await settle();

    expect(await downloads.files()).toEqual([{ name: 'Buy milk now.txt', type: 'text/plain;charset=utf-8', text: 'Buy milk: now\n- eggs\n' }]);
    expect(panel.toasts.at(-1).message).toBe('Downloading “Buy milk now.txt”.');
  });

  it('says when the download failed', async () => {
    await start();
    const note = await scopeStoreService.addNote('page', KEYS.page, 'Plain');
    await show();
    downloads.failNext = new Error('Out of memory.');
    await pick(note, 'txt');
    await settle();

    expect(await downloads.files()).toEqual([]);
    expect(panel.toasts.at(-1).type).toBe('error');
    expect(panel.toasts.at(-1).message).toBe('Couldn\'t download the file. Out of memory.');
  });
});

describe('NoteItemComponent - folding', () => {
  let panel;
  let sidebar;
  let oneLine;
  let lines;
  let named;

  const toggle = (note) => item(note).querySelector('.note-item__toggle');
  const stored = async (note) => (await scopeStoreService.load(KEYS)).page.notes.find((n) => n.id === note.id);

  beforeEach(async () => {
    panel = await startPanel();
    oneLine = await scopeStoreService.addNote('page', KEYS.page, 'Just this');
    lines = await scopeStoreService.addNote('page', KEYS.page, '\nFirst line\nSecond line');
    named = await scopeStoreService.update('notes', await scopeStoreService.addNote('page', KEYS.page, 'Body text\nMore'), { name: 'Ideas' });
    sidebar = new SidebarComponent('#app');
    sidebar.render();
    await settle();
  });

  afterEach(async () => {
    sidebar.destroy();
    await panel.stop();
  });

  it('offers to fold only when it would hide something', async () => {
    const namedOneLine = await scopeStoreService.update('notes', await scopeStoreService.addNote('page', KEYS.page, 'Just this'), { name: 'Short' });
    await settle();
    expect(toggle(oneLine).hidden).toBe(true);
    expect(toggle(namedOneLine).hidden).toBe(true);
    expect(toggle(lines).hidden).toBe(false);
    expect(toggle(lines).getAttribute('aria-expanded')).toBe('true');
    expect(toggle(lines).getAttribute('aria-label')).toBe('Details: First line');
    expect(toggle(lines).getAttribute('aria-controls')).toBe(item(lines).querySelector('.note-item__text').id);
    expect(toggle(named).getAttribute('aria-label')).toBe('Details: Ideas');
  });

  it('folds an unnamed note down to its first line, saved without counting as an edit', async () => {
    toggle(lines).click();
    expect(document.activeElement).toBe(toggle(lines));
    await settle();

    expect(toggle(lines).getAttribute('aria-expanded')).toBe('false');
    expect(item(lines).querySelector('.note-item__text')).toBeFalsy();
    const summary = item(lines).querySelector('.note-item__summary');
    expect(summary.textContent).toBe('First line');
    expect(summary.classList.contains('note-item__summary--more')).toBe(true);
    expect(item(lines).querySelector('.note-item__edit').getAttribute('aria-describedby')).toBe(summary.id);
    expect(document.activeElement).toBe(toggle(lines));
    const saved = await stored(lines);
    expect(saved.collapsed).toBe(true);
    expect(saved.updatedAt).toBe(lines.updatedAt);
    expect(item(lines).querySelector('.note-item__meta').textContent).not.toContain('Edited');

    toggle(lines).click();
    await settle();
    expect(toggle(lines).getAttribute('aria-expanded')).toBe('true');
    // Its blank first line left out (see lib/markdown-parse.ts).
    expect(item(lines).querySelector('.note-item__text').textContent).toBe('First line\nSecond line');
    expect((await stored(lines)).collapsed).toBeUndefined();
  });

  it('folds a named note down to its name and first line, its actions still there, a click still editing it', async () => {
    toggle(named).click();
    await settle();
    expect(item(named).querySelector('.note-item__name').textContent).toBe('Ideas');
    expect(item(named).querySelector('.note-item__text')).toBeFalsy();
    // The name folds on its own (see "its name"): left whole.
    expect(item(named).querySelector('.note-item__name').classList.contains('note-item__name--folded')).toBe(false);
    expect(item(named).querySelector('.note-item__summary').textContent).toBe('Body text');
    expect(item(named).querySelector('.note-item__edit').getAttribute('aria-describedby')).toBe(`note-${named.id}-name`);
    expect(item(named).querySelector('.note-item__edit')).toBeTruthy();

    item(named).querySelector('.note-item__name').click();
    expect(item(named).querySelector('.note-editor__input').value).toBe('Body text\nMore');
  });

  it('offers to fold a single line too long to fit on one, cut without more dots when folded', async () => {
    // jsdom lays nothing out: every paragraph (the summary) and <div> (the text) overflows its width here.
    for (const element of [HTMLParagraphElement, HTMLDivElement]) {
      Object.defineProperty(element.prototype, 'scrollWidth', { configurable: true, get: () => 500 });
      Object.defineProperty(element.prototype, 'clientWidth', { configurable: true, get: () => 100 });
    }
    try {
      const long = await scopeStoreService.addNote('page', KEYS.page, 'A single line, too long to fit');
      await settle();
      expect(toggle(long).hidden).toBe(false);

      toggle(long).click();
      await settle();
      const summary = item(long).querySelector('.note-item__summary');
      expect(summary.textContent).toBe('A single line, too long to fit');
      expect(summary.classList.contains('note-item__summary--more')).toBe(false);
      expect(toggle(long).hidden).toBe(false);
      expect((await stored(long)).collapsed).toBe(true);

      toggle(long).click();
      await settle();
      expect(item(long).querySelector('.note-item__text').textContent).toBe('A single line, too long to fit');
    } finally {
      for (const element of [HTMLParagraphElement, HTMLDivElement]) {
        delete element.prototype.scrollWidth;
        delete element.prototype.clientWidth;
      }
    }
  });

  // A long name, too long for one line: jsdom lays nothing out, so headings (the name) are made
  // to overflow their width here, not the text. Undone by noLongNames().
  const longName = 'A name far too long to fit on a single line of the panel';
  const nameToggle = (note) => item(note).querySelector('.note-item__name-toggle');
  const nameOf = (note) => item(note).querySelector('.note-item__name');
  const cut = (note) => nameOf(note).classList.contains('note-item__name--folded');
  const withLongName = async (text = 'Body text\nMore') => {
    Object.defineProperty(HTMLHeadingElement.prototype, 'scrollWidth', { configurable: true, get: () => 500 });
    Object.defineProperty(HTMLHeadingElement.prototype, 'clientWidth', { configurable: true, get: () => 100 });
    const note = await scopeStoreService.update('notes', await scopeStoreService.addNote('page', KEYS.page, text), { name: longName });
    await settle();
    return note;
  };
  const noLongNames = () => {
    delete HTMLHeadingElement.prototype.scrollWidth;
    delete HTMLHeadingElement.prototype.clientWidth;
  };

  it('sets a named note\'s text, its arrow included, a little in under the name', () => {
    const row = (note) => item(note).querySelector('.note-item__toggle').parentElement;
    expect(row(named).classList.contains('note-item__secondary')).toBe(true);
    expect(row(named).querySelector('.note-item__text, .note-item__summary')).toBeTruthy();
    expect(row(named).contains(item(named).querySelector('.note-item__name'))).toBe(false);
    expect(row(lines).classList.contains('note-item__secondary')).toBe(false);
  });

  it('gives a name its own arrow only while too long to fit on one line, none without a name', async () => {
    try {
      const long = await withLongName();
      expect(nameToggle(long).hidden).toBe(false);
      expect(nameToggle(oneLine)).toBeFalsy();
    } finally {
      noLongNames();
    }
    await scopeStoreService.update('notes', named, { name: 'Ideas!' });
    await settle();
    expect(nameToggle(named).hidden).toBe(true);
  });

  it('makes the name\'s arrow a disclosure button controlling the name, its chevron hidden', async () => {
    try {
      const long = await withLongName();
      expect(nameToggle(long).getAttribute('type')).toBe('button');
      expect(nameToggle(long).getAttribute('aria-label')).toBe('Full name');
      expect(nameToggle(long).getAttribute('aria-expanded')).toBe('true');
      expect(nameToggle(long).getAttribute('aria-controls')).toBe(nameOf(long).id);
      expect(nameToggle(long).querySelector('.note-item__chevron').getAttribute('aria-hidden')).toBe('true');
    } finally {
      noLongNames();
    }
  });

  it('cuts a long name to one line and shows it whole again, saved apart from the text, not as an edit', async () => {
    try {
      const long = await withLongName();
      nameToggle(long).click();
      expect(document.activeElement).toBe(nameToggle(long));
      await settle();
      expect(cut(long)).toBe(true);
      expect(nameOf(long).textContent).toBe(longName);
      expect(nameToggle(long).getAttribute('aria-expanded')).toBe('false');
      expect(nameToggle(long).hidden).toBe(false);
      expect(document.activeElement).toBe(nameToggle(long));
      expect(item(long).querySelector('.note-item__text')).toBeTruthy();
      const saved = await stored(long);
      expect(saved.nameCollapsed).toBe(true);
      expect(saved.collapsed).toBeUndefined();
      expect(saved.updatedAt).toBe(long.updatedAt);

      nameToggle(long).click();
      await settle();
      expect(cut(long)).toBe(false);
      expect('nameCollapsed' in (await stored(long))).toBe(false);
    } finally {
      noLongNames();
    }
  });

  it('folds the name and the text independently', async () => {
    try {
      const long = await withLongName();
      // The text folded: the name stays whole.
      toggle(long).click();
      await settle();
      expect(item(long).querySelector('.note-item__summary')).toBeTruthy();
      expect(cut(long)).toBe(false);

      // Both folded, then the text unfolded: the name stays cut.
      nameToggle(long).click();
      await settle();
      expect(cut(long)).toBe(true);
      expect(item(long).querySelector('.note-item__summary')).toBeTruthy();
      toggle(long).click();
      await settle();
      expect(item(long).querySelector('.note-item__text')).toBeTruthy();
      expect(cut(long)).toBe(true);
      const saved = await stored(long);
      expect(saved.nameCollapsed).toBe(true);
      expect(saved.collapsed).toBeUndefined();
    } finally {
      noLongNames();
    }
  });

  it('gives a short note with a long name an arrow for its name only', async () => {
    try {
      const short = await withLongName('Short text');
      expect(nameToggle(short).hidden).toBe(false);
      expect(toggle(short).hidden).toBe(true);
    } finally {
      noLongNames();
    }
  });

  it('shows a name cut in another window cut here too, and reports a cut that couldn\'t be saved', async () => {
    try {
      const long = await withLongName();
      await scopeStoreService.setNameCollapsed(long, true);
      await settle();
      expect(cut(long)).toBe(true);

      panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
      nameToggle(long).click();
      await settle();
      expect(panel.toasts.at(-1).message).toBe('Couldn\'t update note “A name far too long…”. Quota exceeded.');
      expect(cut(long)).toBe(true);
    } finally {
      noLongNames();
    }
  });

  it('is a disclosure button controlling the note\'s text, named after the note, its chevron hidden', async () => {
    const controlled = () => document.getElementById(toggle(named).getAttribute('aria-controls'));
    expect(toggle(named).tagName).toBe('BUTTON');
    expect(toggle(named).getAttribute('type')).toBe('button');
    expect(toggle(named).getAttribute('aria-label')).toBe('Details: Ideas');
    expect(toggle(named).querySelector('.note-item__chevron').getAttribute('aria-hidden')).toBe('true');
    expect(item(named).contains(controlled())).toBe(true);

    toggle(named).click();
    await settle();
    expect(toggle(named).getAttribute('aria-expanded')).toBe('false');
    expect(item(named).contains(controlled())).toBe(true);
  });

  it('shows a note folded in another window folded here too', async () => {
    await scopeStoreService.setCollapsed('notes', named, true);
    await settle();
    expect(item(named).querySelector('.note-item__text')).toBeFalsy();
  });

  it('unfolds it again and reports a fold that couldn\'t be saved', async () => {
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    toggle(named).click();
    await settle();
    expect(panel.toasts.at(-1).message).toBe('Couldn\'t update note “Ideas”. Quota exceeded.');
    expect(toggle(named).getAttribute('aria-expanded')).toBe('true');
    expect(item(named).querySelector('.note-item__text')).toBeTruthy();
  });
});

describe('NoteItemComponent - length tooltip', () => {
  let panel;
  let sidebar;
  let note;

  const item = () => $(`[data-note-id="${note.id}"]`);
  const tooltips = () => [...document.querySelectorAll('a11y-tooltip')].filter((tip) => tip.getAttribute('anchor') === `note-${note.id}-content`);

  beforeEach(async () => {
    panel = await startPanel();
    note = await scopeStoreService.addNote('page', KEYS.page, 'Trip to **Rome**\nand back');
    sidebar = new SidebarComponent('#app');
    sidebar.render();
    await settle();
  });

  afterEach(async () => {
    sidebar.destroy();
    await panel.stop();
  });

  it('shows the note\'s length on hovering its text, after a delay', () => {
    expect(tooltips().length).toBe(1);
    const [tip] = tooltips();
    expect(tip.textContent.trim()).toBe('5 words · 24 characters');
    expect(tip.getAttribute('placement')).toBe('top-start');
    expect(tip.getAttribute('show-delay')).toBe('600');
    expect(document.getElementById(`note-${note.id}-content`).closest('.note-item')).toBe(item());
  });

  it('has none while editing, and one again once the edit is over', () => {
    item().querySelector('.note-item__edit').click();
    expect(tooltips().length).toBe(0);
    item().querySelector('.note-editor__actions button[type="button"]').click();
    expect(tooltips().length).toBe(1);
  });

  it('follows an edit of the text', async () => {
    await scopeStoreService.update('notes', note, { text: 'Rome' });
    await settle();
    expect(tooltips().length).toBe(1);
    expect(tooltips()[0].textContent.trim()).toBe('1 word · 4 characters');
  });

  it('has none while the list is selecting', async () => {
    $('.note-list__select').click();
    await settle();
    expect(item().querySelector('.note-item__select-box')).toBeTruthy();
    expect(tooltips().length).toBe(0);
  });

  it('goes away with its note', async () => {
    await scopeStoreService.remove('notes', note);
    await settle();
    expect(tooltips().length).toBe(0);
  });
});
