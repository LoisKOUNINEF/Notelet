import { scopeStoreService, QuotaExceededError } from '#root/dist/src/app/services/scope-store/scope-store.service.js';
import { settingsService } from '#root/dist/src/app/services/settings/settings.service.js';
import { chromeApiService } from '#root/dist/src/app/services/chrome-api/chrome-api.service.js';
import { todayString } from '#root/dist/src/app/lib/due-dates.js';
import { useEventBus } from '#root/dist/src/core/index.js';
import { MockEventBus } from '#root/tools/testin-nutin/mocks/mock-event-bus.js';
import { installFakeChrome, uninstallFakeChrome } from '../../testing/fake-chrome.js';

let bus;

const keys = {
  page: 'https://example.com/a',
  site: 'example.com',
  pageLabel: '/a',
  siteLabel: 'example.com',
};

describe('ScopeStoreService', () => {
  let fake;
  let changes;
  const onChange = () => changes++;

  beforeEach(async () => {
    bus = new MockEventBus();
    useEventBus(bus);
    fake = installFakeChrome();
    changes = 0;
    await settingsService.init();
    scopeStoreService.init();
    bus.subscribe('scope-content-changed', onChange);
  });

  afterEach(() => {
    useEventBus(null);
    scopeStoreService.dispose();
    settingsService.dispose();
    uninstallFakeChrome();
  });

  it('refuses to write while the settings aren\'t read: the area in use is unknown', async () => {
    settingsService.dispose();
    let error = null;
    await scopeStoreService.addNote('page', keys.page, 'Lost?').catch((e) => { error = e; });
    expect(error.name).toBe('SettingsNotLoadedError');
    expect(fake.storage.local.data.size).toBe(0);

    await settingsService.init();
    await scopeStoreService.addNote('page', keys.page, 'Kept');
    expect((await scopeStoreService.load(keys)).page.notes.length).toBe(1);
  });

  it('exports every note and to-do, and imports them back after a delete', async () => {
    await scopeStoreService.addNote('page', keys.page, 'Page note');
    await scopeStoreService.addTodo('site', keys.site, 'Site to-do');
    const file = JSON.stringify(await scopeStoreService.exportAll());
    await scopeStoreService.clearEverything();

    expect(await scopeStoreService.importAll(file)).toEqual({ notes: 1, todos: 1 });
    const content = await scopeStoreService.load(keys);
    expect(content.page.notes.map((n) => n.text)).toEqual(['Page note']);
    expect(content.site.todos.map((t) => t.text)).toEqual(['Site to-do']);
  });

  it('merges, the copy edited last winning, and deletes nothing', async () => {
    const kept = await scopeStoreService.addNote('page', keys.page, 'Old text');
    const file = JSON.stringify(await scopeStoreService.exportAll());
    await scopeStoreService.update('notes', kept, { text: 'Newer here' });
    await scopeStoreService.addNote('page', keys.page, 'Only here');

    expect(await scopeStoreService.importAll(file)).toEqual({ notes: 0, todos: 0 });
    const texts = (await scopeStoreService.load(keys)).page.notes.map((n) => n.text).sort();
    expect(texts).toEqual(['Newer here', 'Only here']);
  });

  it('refuses a file that isn\'t a backup, changing nothing', async () => {
    await scopeStoreService.addNote('page', keys.page, 'Kept');
    let error = null;
    await scopeStoreService.importAll('{"hello": 1}').catch((e) => { error = e; });
    expect(error.name).toBe('InvalidBackupError');
    expect((await scopeStoreService.load(keys)).page.notes.length).toBe(1);
  });

  it('refuses what wouldn\'t fit in sync, changing nothing', async () => {
    await settingsService.setStorageArea('sync');
    const big = { id: 'big', scope: 'page', key: keys.page, text: 'x'.repeat(9000), createdAt: 1, updatedAt: 1 };
    const file = JSON.stringify({ format: 'notelet', schemaVersion: 1, lists: { [`notes:page:${keys.page}`]: [big] } });
    let error = null;
    await scopeStoreService.importAll(file).catch((e) => { error = e; });
    expect(error).toBeInstanceOf(QuotaExceededError);
    expect(fake.storage.sync.data.size).toBe(0);
  });

  it('leaves alone what was deleted meanwhile in another window: an edited checklist, a moved-out item', async () => {
    const list = await scopeStoreService.addTodo('page', keys.page, 'Trip', [{ id: 'a', text: 'Passport', done: false }]);
    await scopeStoreService.remove('todos', list);
    expect(await scopeStoreService.editTodo(list, { text: 'Renamed', items: list.items, takenOut: [], due: '' })).toBe(list);
    expect((await scopeStoreService.load(keys)).page.todos).toEqual([]);

    // Undoing a move into a checklist whose item was removed since: the single to-do still comes back.
    const other = await scopeStoreService.addTodo('page', keys.page, 'Other', [{ id: 'b', text: 'Bag', done: false }]);
    const single = await scopeStoreService.addTodo('page', keys.page, 'Single');
    await scopeStoreService.moveOutOfChecklist(single, other, 'gone-item');
    const todos = (await scopeStoreService.load(keys)).page.todos;
    expect(todos.map((t) => t.text).sort()).toEqual(['Other', 'Single']);
    expect(todos.find((t) => t.id === other.id).items.map((i) => i.text)).toEqual(['Bag']);
  });

  it('skips empty, malformed and foreign lists when listing sites and a site\'s pages', async () => {
    fake.storage.local.data.set(`notes:page:${keys.page}`, []);
    fake.storage.local.data.set('notes:page:not a url', [{ id: '1', text: 'x', createdAt: 1 }]);
    fake.storage.local.data.set('notes:other:thing', [{ id: '2', text: 'x', createdAt: 1 }]);
    await scopeStoreService.addNote('page', 'https://example.com/b', 'Kept');
    expect((await scopeStoreService.listSitePages('example.com')).map((p) => p.label)).toEqual(['/b']);
    expect((await scopeStoreService.listSites()).map((s) => s.site)).toEqual(['example.com']);
  });

  it('loads empty lists for a tab without notes', async () => {
    expect(await scopeStoreService.load(keys)).toEqual({ page: { notes: [], todos: [] }, site: { notes: [], todos: [] } });
  });

  it('adds notes to their own scope, newest first, with timestamps', async () => {
    const now = spyOn(Date, 'now').andReturn(1000);
    const first = await scopeStoreService.addNote('page', keys.page, 'First');
    now.andReturn(2000);
    const second = await scopeStoreService.addNote('page', keys.page, 'Second');
    now.restore();
    await scopeStoreService.addNote('site', keys.site, 'Site-wide');

    const notes = await scopeStoreService.load(keys);
    expect(notes.page.notes.map((n) => n.text)).toEqual(['Second', 'First']);
    expect(notes.site.notes.map((n) => n.text)).toEqual(['Site-wide']);
    expect(typeof first.createdAt).toBe('number');
    expect(first.updatedAt).toBe(first.createdAt);
    expect(first.id).not.toBe(second.id);
  });

  it('stores one item per scope key, in local storage by default', async () => {
    await scopeStoreService.addNote('page', keys.page, 'A');
    await scopeStoreService.addNote('site', keys.site, 'B');
    expect([...fake.storage.local.data.keys()]).toEqual(['notes:page:https://example.com/a', 'notes:site:example.com']);
    expect(fake.storage.sync.data.size).toBe(0);
  });

  it('loads the notes and to-dos of both scopes of a tab in a single read', async () => {
    const get = spyOn(fake.storage.local, 'get');
    await scopeStoreService.load(keys);
    expect(get.callCount).toBe(1);
    expect(get.lastCall).toEqual([[
      'notes:page:https://example.com/a',
      'todos:page:https://example.com/a',
      'notes:site:example.com',
      'todos:site:example.com',
    ]]);
    get.restore();
  });

  it('updates a note\'s text and its updatedAt only', async () => {
    const note = await scopeStoreService.addNote('page', keys.page, 'Draft');
    const updated = await scopeStoreService.update('notes', { ...note, updatedAt: 0 }, { text: 'Final' });
    const [stored] = (await scopeStoreService.load(keys)).page.notes;

    expect(stored.text).toBe('Final');
    expect(stored.createdAt).toBe(note.createdAt);
    expect(stored.updatedAt).toBe(updated.updatedAt);
    expect(updated.updatedAt).toBeGreaterThan(0);
  });

  it('removes a note, and its storage item with the last one', async () => {
    const note = await scopeStoreService.addNote('page', keys.page, 'Bye');
    await scopeStoreService.remove('notes', note);
    expect((await scopeStoreService.load(keys)).page.notes).toEqual([]);
    expect(fake.storage.local.data.size).toBe(0);
  });

  it('restores a removed note as it was', async () => {
    const note = await scopeStoreService.addNote('page', keys.page, 'Back');
    await scopeStoreService.remove('notes', note);
    await scopeStoreService.restore('notes', note);
    expect((await scopeStoreService.load(keys)).page.notes).toEqual([note]);
  });

  it('moves a note between page and site in a single write', async () => {
    const note = await scopeStoreService.addNote('page', keys.page, 'Whole site');
    const set = spyOn(fake.storage.local, 'set');
    const now = spyOn(Date, 'now').andReturn(note.updatedAt + 60_000);

    const moved = await scopeStoreService.move('notes', note, keys);
    now.restore();
    expect(set.callCount).toBe(1);
    set.restore();

    expect(moved.scope).toBe('site');
    expect(moved.key).toBe('example.com');
    // Not an edit: "Edited" and "Delete all older than" go by updatedAt.
    expect(moved.updatedAt).toBe(note.updatedAt);
    let notes = await scopeStoreService.load(keys);
    expect(notes.page.notes).toEqual([]);
    expect(notes.site.notes.map((n) => n.id)).toEqual([note.id]);

    await scopeStoreService.move('notes', moved, keys);
    notes = await scopeStoreService.load(keys);
    expect(notes.page.notes.map((n) => n.id)).toEqual([note.id]);
    expect(notes.site.notes).toEqual([]);
  });

  it('lists the pages of a site that have notes or to-dos, by path, with their counts', async () => {
    await scopeStoreService.addNote('page', 'https://example.com/b', 'One');
    await scopeStoreService.addNote('page', 'https://example.com/b', 'Two');
    const todo = await scopeStoreService.addTodo('page', 'https://example.com/b', 'Open');
    await scopeStoreService.addTodo('page', 'https://example.com/b', 'Still open');
    await scopeStoreService.update('todos', todo, { done: true });
    await scopeStoreService.addTodo('page', 'https://example.com', 'Home');
    // Other sites, site-wide items and other settings aren't pages of this site.
    await scopeStoreService.addNote('page', 'https://example.org/b', 'Elsewhere');
    await scopeStoreService.addNote('page', 'https://sub.example.com/b', 'Subdomain');
    await scopeStoreService.addNote('site', 'example.com', 'Whole site');
    fake.storage.local.data.set('notes:page:not a url', [{ id: 'x', createdAt: 1 }]);

    expect(await scopeStoreService.listSitePages('example.com')).toEqual([
      { key: 'https://example.com', label: '/', notes: 0, todos: 1, openTodos: 1, overdueTodos: 0 },
      { key: 'https://example.com/b', label: '/b', notes: 2, todos: 2, openTodos: 1, overdueTodos: 0 },
    ]);
    expect(await scopeStoreService.listSitePages('example.net')).toEqual([]);
  });

  it('empties one list in a single write, returning what it held for an undo', async () => {
    const now = spyOn(Date, 'now').andReturn(1000);
    const a = await scopeStoreService.addNote('page', keys.page, 'A');
    now.andReturn(2000);
    const b = await scopeStoreService.addNote('page', keys.page, 'B');
    now.restore();
    await scopeStoreService.addTodo('page', keys.page, 'Stays');
    await scopeStoreService.addNote('site', keys.site, 'Stays too');
    const remove = spyOn(fake.storage.local, 'remove');

    const removed = await scopeStoreService.removeAll('notes', 'page', keys.page);
    expect(remove.callCount).toBe(1);
    remove.restore();
    expect(removed.map((n) => n.id)).toEqual([b.id, a.id]);
    expect(fake.storage.local.data.has(`notes:page:${keys.page}`)).toBe(false);
    let content = await scopeStoreService.load(keys);
    expect(content.page.todos.map((t) => t.text)).toEqual(['Stays']);
    expect(content.site.notes.map((n) => n.text)).toEqual(['Stays too']);

    await scopeStoreService.restoreMany('notes', removed);
    content = await scopeStoreService.load(keys);
    expect(content.page.notes.map((n) => n.id)).toEqual([b.id, a.id]);
  });

  it('clears every note and to-do of the area in use, keeping the settings', async () => {
    await settingsService.setDoneExpanded(true);
    await scopeStoreService.addNote('page', keys.page, 'A');
    await scopeStoreService.addTodo('site', keys.site, 'B');
    await scopeStoreService.addNote('page', 'https://other.org/x', 'C');
    const remove = spyOn(fake.storage.local, 'remove');

    await scopeStoreService.clearEverything();
    expect(remove.callCount).toBe(1);
    remove.restore();
    expect([...fake.storage.local.data.keys()]).toEqual(['settings:doneExpanded']);
    expect(settingsService.doneExpanded).toBe(true);
  });

  it('lists every note and to-do of the area, with its kind', async () => {
    await scopeStoreService.addNote('page', keys.page, 'A');
    await scopeStoreService.addTodo('site', keys.site, 'B');
    await scopeStoreService.addNote('page', 'https://other.org/x', 'C');
    await settingsService.setDoneExpanded(true);

    const all = await scopeStoreService.listEverything();
    expect(all.map(({ kind, item }) => `${kind}:${item.text}`).sort()).toEqual(['notes:A', 'notes:C', 'todos:B']);
  });

  it('deletes what wasn\'t edited since a date, everywhere, and puts it back', async () => {
    const now = spyOn(Date, 'now').andReturn(1000);
    const oldNote = await scopeStoreService.addNote('page', keys.page, 'Old note');
    const oldTodo = await scopeStoreService.addTodo('site', keys.site, 'Old to-do');
    await scopeStoreService.addNote('page', 'https://other.org/x', 'Old, alone in its list');
    const edited = await scopeStoreService.addNote('page', keys.page, 'Old but edited');
    now.andReturn(5000);
    await scopeStoreService.update('notes', edited, { text: 'Edited since' });
    await scopeStoreService.addTodo('site', keys.site, 'New to-do');
    now.restore();
    await settingsService.setDoneExpanded(true);
    const set = spyOn(fake.storage.local, 'set');

    const removed = await scopeStoreService.removeOlderThan(2000);
    expect(set.callCount).toBe(1);
    set.restore();
    expect(Object.values(removed).flat().map((i) => i.text).sort()).toEqual(['Old note', 'Old to-do', 'Old, alone in its list']);
    let content = await scopeStoreService.load(keys);
    expect(content.page.notes.map((n) => n.text)).toEqual(['Edited since']);
    expect(content.site.todos.map((t) => t.text)).toEqual(['New to-do']);
    expect(fake.storage.local.data.has('notes:page:https://other.org/x')).toBe(false);
    expect(fake.storage.local.data.has('settings:doneExpanded')).toBe(true);

    // Undone, next to what was added meanwhile.
    await scopeStoreService.addNote('page', keys.page, 'Added meanwhile');
    await scopeStoreService.restoreRemoved(removed);
    content = await scopeStoreService.load(keys);
    expect(content.page.notes.map((n) => n.text).sort()).toEqual(['Added meanwhile', 'Edited since', 'Old note']);
    expect(content.site.todos.map((t) => t.id)).toContain(oldTodo.id);
    expect(content.page.notes.find((n) => n.id === oldNote.id).updatedAt).toBe(1000);
    expect(fake.storage.local.data.get('notes:page:https://other.org/x').map((n) => n.text)).toEqual(['Old, alone in its list']);
  });

  it('writes nothing when nothing is old enough, and restores nothing twice', async () => {
    const note = await scopeStoreService.addNote('page', keys.page, 'Recent');
    const set = spyOn(fake.storage.local, 'set');
    expect(await scopeStoreService.removeOlderThan(0)).toEqual({});
    await scopeStoreService.restoreRemoved({});
    expect(set.callCount).toBe(0);
    set.restore();

    await scopeStoreService.restoreRemoved({ [`notes:page:${keys.page}`]: [note] });
    expect((await scopeStoreService.load(keys)).page.notes.length).toBe(1);
  });

  it('lists each site with notes or to-dos, its pages included, with its latest edit', async () => {
    const now = spyOn(Date, 'now').andReturn(1000);
    await scopeStoreService.addNote('site', 'example.com', 'Site note');
    now.andReturn(3000);
    await scopeStoreService.addTodo('page', 'https://example.com/a', 'Page to-do');
    now.andReturn(2000);
    const done = await scopeStoreService.addTodo('page', 'https://example.com/b', 'Done');
    await scopeStoreService.addNote('page', 'https://blog.example.com/x', 'Subdomain');
    await scopeStoreService.addNote('page', 'http://localhost:9090/app', 'Port');
    now.andReturn(1500);
    await scopeStoreService.update('todos', done, { done: true });
    now.restore();
    await settingsService.setDoneExpanded(true);

    const sites = (await scopeStoreService.listSites()).sort((a, b) => a.site.localeCompare(b.site));
    expect(sites).toEqual([
      { site: 'blog.example.com', notes: 1, todos: 0, overdueTodos: 0, lastEdited: 2000 },
      { site: 'example.com', notes: 1, todos: 2, overdueTodos: 0, lastEdited: 3000 },
      { site: 'localhost', notes: 1, todos: 0, overdueTodos: 0, lastEdited: 2000 },
    ]);
  });

  it('deletes everything kept for a site in one removal, and puts it back', async () => {
    await scopeStoreService.addNote('site', 'example.com', 'Site note');
    await scopeStoreService.addTodo('site', 'example.com', 'Site to-do');
    await scopeStoreService.addNote('page', 'https://example.com/a', 'Page note');
    await scopeStoreService.addNote('page', 'https://blog.example.com/x', 'Subdomain stays');
    await scopeStoreService.addNote('page', 'https://example.org/a', 'Other site stays');
    await settingsService.setDoneExpanded(true);
    const remove = spyOn(fake.storage.local, 'remove');

    const removed = await scopeStoreService.removeSite('example.com');
    expect(remove.callCount).toBe(1);
    remove.restore();
    expect(Object.keys(removed).sort()).toEqual(['notes:page:https://example.com/a', 'notes:site:example.com', 'todos:site:example.com']);
    expect([...fake.storage.local.data.keys()].sort()).toEqual([
      'notes:page:https://blog.example.com/x', 'notes:page:https://example.org/a', 'settings:doneExpanded',
    ]);

    await scopeStoreService.restoreRemoved(removed);
    expect((await scopeStoreService.listSites()).map((s) => s.site).sort()).toEqual(['blog.example.com', 'example.com', 'example.org']);
  });

  it('lists a site\'s non-empty lists, its own first, then its pages\' by key, read only', async () => {
    await scopeStoreService.addNote('page', 'https://example.com/b', 'Page B note');
    await scopeStoreService.addNote('page', 'https://example.com/a', 'Page A note');
    await scopeStoreService.addTodo('site', 'example.com', 'Site to-do');
    await scopeStoreService.addNote('site', 'example.com', 'Site note');
    await scopeStoreService.addNote('page', 'https://blog.example.com/x', 'Subdomain left out');
    await fake.storage.local.set({ 'todos:page:https://example.com/empty': [] });
    const set = spyOn(fake.storage.local, 'set');

    const lists = await scopeStoreService.listSiteLists('example.com');
    expect(set.callCount).toBe(0);
    set.restore();
    expect(lists.map(({ kind, scope, key, items }) => [kind, scope, key, items.map((item) => item.text)])).toEqual([
      ['notes', 'site', 'example.com', ['Site note']],
      ['todos', 'site', 'example.com', ['Site to-do']],
      ['notes', 'page', 'https://example.com/a', ['Page A note']],
      ['notes', 'page', 'https://example.com/b', ['Page B note']],
    ]);
  });

  it('lists every site\'s lists in one read, grouped by site, as listSiteLists gives them', async () => {
    await scopeStoreService.addNote('page', 'https://example.com/b', 'Page B note');
    await scopeStoreService.addTodo('site', 'example.com', 'Site to-do');
    await scopeStoreService.addNote('page', 'https://other.org/x', 'Other note');
    await fake.storage.local.set({ 'todos:page:https://empty.net/a': [] });
    const get = spyOn(fake.storage.local, 'get');

    const sites = await scopeStoreService.listAllSiteLists();
    expect(get.callCount).toBe(1);
    get.restore();
    const shown = (lists) => lists.map(({ kind, scope, key, items }) => [kind, scope, key, items.map((item) => item.text)]);
    expect([...sites.keys()].sort()).toEqual(['example.com', 'other.org']);
    expect(shown(sites.get('example.com'))).toEqual(shown(await scopeStoreService.listSiteLists('example.com')));
    expect(shown(sites.get('other.org'))).toEqual([['notes', 'page', 'https://other.org/x', ['Other note']]]);
  });

  it('runs writes one at a time, so concurrent adds are all kept', async () => {
    await Promise.all(['a', 'b', 'c'].map((text) => scopeStoreService.addNote('page', keys.page, text)));
    expect((await scopeStoreService.load(keys)).page.notes.length).toBe(3);
  });

  it('reports a failed write to its caller, and still runs the next ones', async () => {
    fake.storage.local.failNextSet = new Error('QUOTA_BYTES quota exceeded');
    let error;
    try {
      await scopeStoreService.addNote('page', keys.page, 'Too big');
    } catch (e) {
      error = e;
    }
    expect(error.message).toContain('quota');

    await scopeStoreService.addNote('page', keys.page, 'Fine');
    expect((await scopeStoreService.load(keys)).page.notes.map((n) => n.text)).toEqual(['Fine']);
  });

  it('emits scope-content-changed when the notes change, here or in another window', async () => {
    await scopeStoreService.addNote('page', keys.page, 'Here');
    expect(changes).toBe(1);

    await fake.storage.local.set({ 'notes:site:other.com': [] });
    expect(changes).toBe(2);
  });

  it('says which notes and to-dos changed, leaving the settings out', async () => {
    const changed = [];
    bus.subscribe('scope-content-changed', ({ keys }) => changed.push(keys));
    await fake.storage.local.set({ 'settings:doneExpanded': true, 'notes:site:other.com': [], 'todos:page:https://other.com/a': [] });
    expect(changed).toEqual([['notes:site:other.com', 'todos:page:https://other.com/a']]);
  });

  it('does not emit scope-content-changed for settings or for the area not in use', async () => {
    await fake.storage.local.set({ 'settings:storageArea': 'local' });
    await fake.storage.sync.set({ 'notes:site:example.com': [] });
    expect(changes).toBe(0);
  });

  describe('migrateTo', () => {
    let areaEvents;
    const onArea = ({ area }) => areaEvents.push(area);

    beforeEach(async () => {
      bus = new MockEventBus();
      useEventBus(bus);
      fake = installFakeChrome();
      changes = 0;
      areaEvents = [];
      await settingsService.init();
      scopeStoreService.init();
      bus.subscribe('scope-content-changed', onChange);
      bus.subscribe('storage-area-changed', onArea);
    });

    afterEach(() => {
      useEventBus(null);
      scopeStoreService.dispose();
      settingsService.dispose();
      uninstallFakeChrome();
    });

    it('moves every note and to-do to sync, switches the setting and leaves settings in local', async () => {
      await scopeStoreService.addNote('page', keys.page, 'A');
      await scopeStoreService.addNote('site', 'other.com', 'B');
      await scopeStoreService.addTodo('site', keys.site, 'C');

      await scopeStoreService.migrateTo('sync');

      expect(settingsService.storageArea).toBe('sync');
      expect(areaEvents).toEqual(['sync']);
      expect([...fake.storage.sync.data.keys()].sort()).toEqual([
        'notes:page:https://example.com/a',
        'notes:site:other.com',
        'todos:site:example.com',
      ]);
      expect((await scopeStoreService.load(keys)).site.todos.map((t) => t.text)).toEqual(['C']);
      expect([...fake.storage.local.data.keys()]).toEqual(['settings:storageArea']);
      expect((await scopeStoreService.load(keys)).page.notes.map((n) => n.text)).toEqual(['A']);
    });

    it('moves them back to local', async () => {
      await scopeStoreService.addNote('page', keys.page, 'A');
      await scopeStoreService.migrateTo('sync');
      await scopeStoreService.migrateTo('local');

      expect(settingsService.storageArea).toBe('local');
      expect(fake.storage.sync.data.size).toBe(0);
      expect((await scopeStoreService.load(keys)).page.notes.map((n) => n.text)).toEqual(['A']);
    });

    it('does nothing when already in that area', async () => {
      await scopeStoreService.migrateTo('local');
      expect(areaEvents).toEqual([]);
    });

    it('refuses notes too large for one sync item, and keeps everything in place', async () => {
      await scopeStoreService.addNote('page', keys.page, 'x'.repeat(9000));

      let error;
      try {
        await scopeStoreService.migrateTo('sync');
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(QuotaExceededError);
      expect(settingsService.storageArea).toBe('local');
      expect(fake.storage.sync.data.size).toBe(0);
      expect((await scopeStoreService.load(keys)).page.notes.length).toBe(1);
    });

    it('refuses notes and to-dos too large for sync altogether', async () => {
      fake.storage.sync.QUOTA_BYTES = 1000;
      await scopeStoreService.addNote('page', keys.page, 'x'.repeat(600));
      await scopeStoreService.addTodo('site', keys.site, 'y'.repeat(600));

      let error;
      try {
        await scopeStoreService.migrateTo('sync');
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(QuotaExceededError);
      expect(settingsService.storageArea).toBe('local');
    });
  });

  it('keeps a note\'s name through an edit and a move', async () => {
    const note = await scopeStoreService.addNote('page', keys.page, 'Body');
    const named = await scopeStoreService.update('notes', note, { name: 'Title' });
    const edited = await scopeStoreService.update('notes', named, { text: 'New body' });
    expect(edited.name).toBe('Title');
    const moved = await scopeStoreService.move('notes', edited, keys);
    expect(moved.name).toBe('Title');
  });

  it('folds and unfolds a note or a to-do without changing when it was edited', async () => {
    const note = await scopeStoreService.addNote('page', keys.page, 'Body');
    const folded = await scopeStoreService.setCollapsed('notes', note, true);
    expect(folded.collapsed).toBe(true);
    expect(folded.updatedAt).toBe(note.updatedAt);
    const unfolded = await scopeStoreService.setCollapsed('notes', folded, false);
    expect('collapsed' in unfolded).toBe(false);

    // A note's name, apart from its text.
    const cut = await scopeStoreService.setNameCollapsed(unfolded, true);
    expect(cut.nameCollapsed).toBe(true);
    expect('collapsed' in cut).toBe(false);
    expect(cut.updatedAt).toBe(note.updatedAt);
    expect('nameCollapsed' in (await scopeStoreService.setNameCollapsed(cut, false))).toBe(false);

    const todo = await scopeStoreService.addTodo('page', keys.page, 'Trip', [{ id: 'a', text: 'Passport', done: false }]);
    const foldedTodo = await scopeStoreService.setCollapsed('todos', todo, true);
    expect(foldedTodo.collapsed).toBe(true);
    expect(foldedTodo.updatedAt).toBe(todo.updatedAt);

    // One item of a checklist.
    const foldedItem = await scopeStoreService.setItemCollapsed(foldedTodo, 'a', true);
    expect(foldedItem.items[0].collapsed).toBe(true);
    expect(foldedItem.updatedAt).toBe(todo.updatedAt);
    const unfoldedItem = await scopeStoreService.setItemCollapsed(foldedItem, 'a', false);
    expect('collapsed' in unfoldedItem.items[0]).toBe(false);
  });
});

describe('ScopeStoreService - to-dos', () => {
  let fake;
  let changes;
  const onChange = () => changes++;

  beforeEach(async () => {
    bus = new MockEventBus();
    useEventBus(bus);
    fake = installFakeChrome();
    changes = 0;
    await settingsService.init();
    scopeStoreService.init();
    bus.subscribe('scope-content-changed', onChange);
  });

  afterEach(() => {
    useEventBus(null);
    scopeStoreService.dispose();
    settingsService.dispose();
    uninstallFakeChrome();
  });

  const texts = async (scope = 'page') => (await scopeStoreService.load(keys))[scope].todos.map((t) => t.text);

  it('adds open to-dos in their own items, next to the notes', async () => {
    const todo = await scopeStoreService.addTodo('page', keys.page, 'Buy milk');
    await scopeStoreService.addNote('page', keys.page, 'A note');

    expect(todo.done).toBe(false);
    expect(fake.storage.local.data.get('todos:page:https://example.com/a')).toEqual([todo]);
    const content = (await scopeStoreService.load(keys)).page;
    expect(content.todos).toEqual([todo]);
    expect(content.notes.map((n) => n.text)).toEqual(['A note']);
  });

  it('lists open to-dos oldest first, then the done ones in the order they were checked', async () => {
    const now = spyOn(Date, 'now');
    const added = [];
    for (const [i, text] of ['One', 'Two', 'Three', 'Four'].entries()) {
      now.andReturn(1000 + i);
      added.push(await scopeStoreService.addTodo('page', keys.page, text));
    }
    // Checked newest first: creation order would put "One" above "Three".
    now.andReturn(2000);
    await scopeStoreService.update('todos', added[2], { done: true });
    now.andReturn(3000);
    await scopeStoreService.update('todos', added[0], { done: true });
    now.restore();

    expect(await texts()).toEqual(['Two', 'Four', 'Three', 'One']);
  });

  it('records when a to-do is checked, clears it when unchecked, and keeps it through edits', async () => {
    const now = spyOn(Date, 'now').andReturn(1000);
    const todo = await scopeStoreService.addTodo('page', keys.page, 'Task');
    expect(todo.doneAt).toBe(null);

    now.andReturn(2000);
    const done = await scopeStoreService.update('todos', todo, { done: true });
    expect(done.doneAt).toBe(2000);

    now.andReturn(3000);
    const edited = await scopeStoreService.update('todos', done, { text: 'Task, renamed' });
    expect(edited.doneAt).toBe(2000);

    const reopened = await scopeStoreService.update('todos', edited, { done: false });
    expect(reopened.doneAt).toBe(null);
    now.restore();
  });

  it('orders done to-dos stored before doneAt existed by their last update', async () => {
    const legacy = (id, text, updatedAt) => ({ id, scope: 'page', key: keys.page, text, done: true, createdAt: 1, updatedAt });
    fake.storage.local.data.set('todos:page:https://example.com/a', [legacy('a', 'Later', 300), legacy('b', 'Earlier', 200)]);
    const now = spyOn(Date, 'now').andReturn(250);
    const open = await scopeStoreService.addTodo('page', keys.page, 'Open');
    now.andReturn(400);
    await scopeStoreService.update('todos', open, { done: true });
    now.restore();

    expect(await texts()).toEqual(['Earlier', 'Later', 'Open']);
  });

  it('checks, unchecks and edits a to-do, keeping its creation date', async () => {
    const todo = await scopeStoreService.addTodo('site', keys.site, 'Draft');
    const done = await scopeStoreService.update('todos', todo, { done: true });
    const edited = await scopeStoreService.update('todos', done, { text: 'Final', done: false });

    const [stored] = (await scopeStoreService.load(keys)).site.todos;
    expect(stored).toEqual(edited);
    expect(stored.createdAt).toBe(todo.createdAt);
    expect(stored.done).toBe(false);
  });

  it('removes and restores a to-do', async () => {
    const todo = await scopeStoreService.addTodo('page', keys.page, 'Back');
    await scopeStoreService.remove('todos', todo);
    expect(await texts()).toEqual([]);
    expect(fake.storage.local.data.size).toBe(0);

    await scopeStoreService.restore('todos', todo);
    expect(await texts()).toEqual(['Back']);
  });

  it('emits scope-content-changed for to-do changes', async () => {
    await scopeStoreService.addTodo('page', keys.page, 'Here');
    expect(changes).toBe(1);
  });

  it('writes notes and to-dos one at a time', async () => {
    await Promise.all([
      scopeStoreService.addTodo('page', keys.page, 'a'),
      scopeStoreService.addNote('page', keys.page, 'b'),
      scopeStoreService.addTodo('page', keys.page, 'c'),
    ]);
    const content = (await scopeStoreService.load(keys)).page;
    expect(content.todos.length).toBe(2);
    expect(content.notes.length).toBe(1);
  });

  it('removes and restores several to-dos of one list in one write each', async () => {
    const now = spyOn(Date, 'now');
    const added = [];
    for (const [i, text] of ['One', 'Two', 'Three'].entries()) {
      now.andReturn(1000 + i);
      added.push(await scopeStoreService.addTodo('page', keys.page, text));
    }
    now.restore();
    const set = spyOn(fake.storage.local, 'set');

    await scopeStoreService.removeMany('todos', [added[0], added[2]]);
    expect(set.callCount).toBe(1);
    expect(await texts()).toEqual(['Two']);

    await scopeStoreService.restoreMany('todos', [added[0], added[2]]);
    await scopeStoreService.restoreMany('todos', [added[0]]);
    expect(set.callCount).toBe(3);
    set.restore();
    expect(await texts()).toEqual(['One', 'Two', 'Three']);
  });

  it('updates several to-dos of one list in one write, leaving the deleted ones gone', async () => {
    const one = await scopeStoreService.addTodo('page', keys.page, 'One');
    const two = await scopeStoreService.addTodo('page', keys.page, 'Two');
    const three = await scopeStoreService.addTodo('page', keys.page, 'Three');
    await scopeStoreService.remove('todos', three);
    const set = spyOn(fake.storage.local, 'set');

    const updated = await scopeStoreService.updateManyWith('todos', [one, three], () => ({ done: true }));
    expect(set.callCount).toBe(1);
    set.restore();
    expect(updated.map((t) => t.text)).toEqual(['One']);
    expect(updated[0].done).toBe(true);
    expect(updated[0].doneAt).toBeTruthy();
    const stored = (await scopeStoreService.load(keys)).page.todos;
    expect(stored.map((t) => [t.text, t.done])).toEqual([['Two', false], ['One', true]]);
    expect(stored.find((t) => t.id === two.id).updatedAt).toBe(two.updatedAt);
  });

  it('updates to-dos of several lists in one write', async () => {
    const onPage = await scopeStoreService.addTodo('page', keys.page, 'On the page');
    const onSite = await scopeStoreService.addTodo('site', keys.site, 'On the site');
    const set = spyOn(fake.storage.local, 'set');

    const updated = await scopeStoreService.updateManyWith('todos', [onPage, onSite], () => ({ done: true }));
    expect(set.callCount).toBe(1);
    set.restore();
    expect(updated.map((t) => t.text).sort()).toEqual(['On the page', 'On the site']);
    const stored = await scopeStoreService.load(keys);
    expect([stored.page.todos[0].done, stored.site.todos[0].done]).toEqual([true, true]);
  });

  it('removes and restores to-dos of several lists in one write each, every one back in its own list', async () => {
    const onPage = await scopeStoreService.addTodo('page', keys.page, 'On the page');
    const kept = await scopeStoreService.addTodo('page', keys.page, 'Kept');
    const onSite = await scopeStoreService.addTodo('site', keys.site, 'On the site');
    const set = spyOn(fake.storage.local, 'set');
    const remove = spyOn(fake.storage.local, 'remove');

    await scopeStoreService.removeMany('todos', [onPage, onSite]);
    expect(set.callCount + remove.callCount).toBe(2);
    let stored = await scopeStoreService.load(keys);
    expect([stored.page.todos.map((t) => t.text), stored.site.todos]).toEqual([['Kept'], []]);

    await scopeStoreService.restoreMany('todos', [onPage, onSite]);
    expect(set.callCount).toBe(2);
    set.restore();
    remove.restore();
    stored = await scopeStoreService.load(keys);
    expect(stored.page.todos.map((t) => t.id).sort()).toEqual([onPage.id, kept.id].sort());
    expect(stored.site.todos.map((t) => t.id)).toEqual([onSite.id]);
  });

  it('stamps an edit with the time its write runs, not the time it was asked for', async () => {
    const todo = await scopeStoreService.addTodo('page', keys.page, 'One');
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const read = fake.storage.local.get.bind(fake.storage.local);
    const get = spyOn(fake.storage.local, 'get').andCallFake(async (...args) => {
      await gate;
      return read(...args);
    });
    const now = spyOn(Date, 'now').andReturn(1000);
    const pending = scopeStoreService.updateManyWith('todos', [todo], () => ({ text: 'Two' }));
    now.andReturn(2000);
    release();
    const [updated] = await pending;
    now.restore();
    get.restore();
    expect(updated.updatedAt).toBe(2000);
  });

  it('does nothing for an empty list of to-dos', async () => {
    const set = spyOn(fake.storage.local, 'set');
    await scopeStoreService.updateManyWith('todos', [], () => ({ done: true }));
    await scopeStoreService.removeMany('todos', []);
    await scopeStoreService.restoreMany('todos', []);
    expect(set.callCount).toBe(0);
    set.restore();
  });
});

describe('ScopeStoreService - checklists', () => {
  let fake;
  const keys = { page: 'https://example.com/a', site: 'example.com', pageLabel: '/a', siteLabel: 'example.com' };
  const item = (id, text, done = false) => ({ id, text, done });
  const stored = async () => (await scopeStoreService.load(keys)).page.todos;
  const check = (todo, id, done = true) => scopeStoreService.updateWith('todos', todo, (current) => ({
    items: current.items.map((i) => (i.id === id ? { ...i, done } : i)),
  }));

  beforeEach(async () => {
    fake = installFakeChrome();
    await settingsService.init();
    scopeStoreService.init();
  });

  afterEach(() => {
    scopeStoreService.dispose();
    settingsService.dispose();
    uninstallFakeChrome();
  });

  it('adds a checklist with its items, and single to-dos with none', async () => {
    const list = await scopeStoreService.addTodo('page', keys.page, 'Trip', [item('a', 'Passport')]);
    const single = await scopeStoreService.addTodo('page', keys.page, 'Call back');
    expect(list.items).toEqual([item('a', 'Passport')]);
    expect(list.done).toBe(false);
    expect('items' in single).toBe(false);
    expect((await stored()).find((t) => t.id === list.id).items).toEqual([item('a', 'Passport')]);
  });

  it('is done once every item is, and open again when one is unchecked or added', async () => {
    const now = spyOn(Date, 'now').andReturn(5000);
    let list = await scopeStoreService.addTodo('page', keys.page, 'Trip', [item('a', 'Passport'), item('b', 'Tickets')]);
    list = await check(list, 'a');
    expect(list.done).toBe(false);
    list = await check(list, 'b');
    expect(list.done).toBe(true);
    expect(list.doneAt).toBe(5000);

    list = await check(list, 'a', false);
    expect(list.done).toBe(false);
    expect(list.doneAt).toBe(null);

    list = await check(list, 'a');
    list = await scopeStoreService.updateWith('todos', list, (current) => ({ items: [...current.items, item('c', 'Charger')] }));
    now.restore();
    expect(list.done).toBe(false);
  });

  it('applies updateWith to the stored list, so quick checks from a stale copy all stick', async () => {
    const list = await scopeStoreService.addTodo('page', keys.page, 'Trip', [item('a', 'Passport'), item('b', 'Tickets'), item('c', 'Visa')]);
    await Promise.all([check(list, 'a'), check(list, 'b')]);
    expect((await stored())[0].items.map((i) => i.done)).toEqual([true, true, false]);
  });

  it('returns the item unchanged from updateWith when it is gone', async () => {
    const todo = await scopeStoreService.addTodo('page', keys.page, 'Gone');
    await scopeStoreService.remove('todos', todo);
    expect(await scopeStoreService.updateWith('todos', todo, () => ({ text: 'x' }))).toBe(todo);
  });

  it('records doneAt through updateWith for single to-dos too', async () => {
    const now = spyOn(Date, 'now').andReturn(5000);
    const todo = await scopeStoreService.addTodo('page', keys.page, 'Task');
    const done = await scopeStoreService.updateWith('todos', todo, () => ({ done: true }));
    now.restore();
    expect(done.doneAt).toBe(5000);
  });

  it('keeps the items when a checklist is moved, removed and restored', async () => {
    const list = await scopeStoreService.addTodo('page', keys.page, 'Trip', [item('a', 'Passport', true), item('b', 'Visa')]);
    const moved = await scopeStoreService.move('todos', list, keys);
    expect((await scopeStoreService.load(keys)).site.todos[0].items).toEqual([item('a', 'Passport', true), item('b', 'Visa')]);

    await scopeStoreService.remove('todos', moved);
    await scopeStoreService.restore('todos', moved);
    expect((await scopeStoreService.load(keys)).site.todos[0].items).toEqual([item('a', 'Passport', true), item('b', 'Visa')]);
  });

  it('counts checklists\' items in the sync quota', async () => {
    fake.storage.sync.QUOTA_BYTES_PER_ITEM = 200;
    await scopeStoreService.addTodo('page', keys.page, 'Short', [item('a', 'x'.repeat(300))]);

    let error;
    try {
      await scopeStoreService.migrateTo('sync');
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(QuotaExceededError);
  });

  it('saves an edit with editTodo: items taken out become single to-dos right after the checklist, as they were', async () => {
    const before = await scopeStoreService.addTodo('page', keys.page, 'Before');
    const list = await scopeStoreService.addTodo('page', keys.page, 'Trip', [item('a', 'Passport', true), item('b', 'Tickets'), item('c', 'Charger')]);
    await scopeStoreService.addTodo('page', keys.page, 'After');
    const saved = await scopeStoreService.editTodo(list, { text: 'Holiday', items: [item('c', 'Charger')], takenOut: [item('a', 'Passport', true), item('b', 'Tickets')], due: '' });

    expect(saved.text).toBe('Holiday');
    expect(saved.items).toEqual([item('c', 'Charger')]);
    const todos = await stored();
    const open = todos.filter((t) => !t.done).sort((x, y) => x.position - y.position).map((t) => t.text);
    expect(open).toEqual(['Before', 'Holiday', 'Tickets', 'After']);
    const passport = todos.find((t) => t.text === 'Passport');
    expect(passport.done).toBe(true);
    expect(passport.doneAt).toBeTruthy();
    expect(passport.items).toBeUndefined();
    expect(before.id).toBeDefined();
  });

  it('makes a checklist single once editTodo leaves it no items, and derives its done state otherwise', async () => {
    const list = await scopeStoreService.addTodo('page', keys.page, 'Trip', [item('a', 'Passport')]);
    const done = await scopeStoreService.editTodo(list, { text: 'Trip', items: [item('a', 'Passport', true)], takenOut: [], due: '' });
    expect(done.done).toBe(true);
    expect(done.doneAt).toBeTruthy();

    const single = await scopeStoreService.editTodo(done, { text: 'Trip', items: [], takenOut: [item('a', 'Passport', true)], due: '' });
    expect(single.items).toBeUndefined();
    expect((await stored()).map((t) => t.text).sort()).toEqual(['Passport', 'Trip']);
  });

  it('turns a single to-do into a checklist with editTodo', async () => {
    const single = await scopeStoreService.addTodo('page', keys.page, 'Call back');
    const list = await scopeStoreService.editTodo(single, { text: 'Call back', items: [item('a', 'Ask about the invoice')], takenOut: [], due: '' });
    expect(list.items).toEqual([item('a', 'Ask about the invoice')]);
    expect(list.done).toBe(false);
  });

  it('moves a single to-do into a checklist as its last item, checked or not, and undoes it with restoreMany', async () => {
    const list = await scopeStoreService.addTodo('page', keys.page, 'Trip', [item('a', 'Passport')]);
    const single = await scopeStoreService.addTodo('page', keys.page, 'Charger');
    const doneOne = await scopeStoreService.update('todos', await scopeStoreService.addTodo('page', keys.page, 'Tickets'), { done: true });

    const moved = await scopeStoreService.moveIntoChecklist(single, list);
    expect(moved.checklist.items.map((i) => [i.text, i.done])).toEqual([['Passport', false], ['Charger', false]]);
    const again = await scopeStoreService.moveIntoChecklist(doneOne, moved.checklist);
    expect(again.checklist.items.map((i) => i.done)).toEqual([false, false, true]);
    expect(again.checklist.done).toBe(false);
    expect((await stored()).map((t) => t.text)).toEqual(['Trip']);

    await scopeStoreService.restoreMany('todos', [again.before.single, again.before.checklist]);
    await scopeStoreService.restoreMany('todos', [moved.before.single, moved.before.checklist]);
    const todos = await stored();
    expect(todos.map((t) => t.text).sort()).toEqual(['Charger', 'Tickets', 'Trip']);
    expect(todos.find((t) => t.id === list.id).items.length).toBe(1);
  });

  it('undoes a move into a checklist without undoing what was done to the checklist since', async () => {
    const list = await scopeStoreService.addTodo('page', keys.page, 'Trip', [item('a', 'Passport')]);
    const single = await scopeStoreService.addTodo('page', keys.page, 'Charger');
    const moved = await scopeStoreService.moveIntoChecklist(single, list);
    await scopeStoreService.updateWith('todos', moved.checklist, (current) => ({
      items: current.items.map((i) => (i.id === 'a' ? { ...i, done: true } : i)),
    }));

    await scopeStoreService.moveOutOfChecklist(single, list, moved.itemId);
    const todos = await stored();
    expect(todos.find((t) => t.id === single.id)).toEqual(single);
    const back = todos.find((t) => t.id === list.id);
    expect(back.items.map((i) => [i.text, i.done])).toEqual([['Passport', true]]);
    expect(back.done).toBe(true);
  });

  it('moves nothing into a checklist when either is gone, or the to-do is itself a checklist', async () => {
    const list = await scopeStoreService.addTodo('page', keys.page, 'Trip', [item('a', 'Passport')]);
    const other = await scopeStoreService.addTodo('page', keys.page, 'Shopping', [item('b', 'Milk')]);
    const single = await scopeStoreService.addTodo('page', keys.page, 'Charger');
    expect(await scopeStoreService.moveIntoChecklist(other, list)).toBe(null);
    await scopeStoreService.remove('todos', list);
    expect(await scopeStoreService.moveIntoChecklist(single, list)).toBe(null);
    expect((await stored()).length).toBe(2);
  });
});

describe('ScopeStoreService - reordering to-dos', () => {
  const keys = { page: 'https://example.com/a', site: 'example.com', pageLabel: '/a', siteLabel: 'example.com' };
  const texts = async () => (await scopeStoreService.load(keys)).page.todos.map((t) => t.text);
  let fake;
  let todos;

  beforeEach(async () => {
    fake = installFakeChrome();
    await settingsService.init();
    scopeStoreService.init();
    const now = spyOn(Date, 'now');
    todos = [];
    for (const [i, text] of ['A', 'B', 'C'].entries()) {
      now.andReturn(1000 + i);
      todos.push(await scopeStoreService.addTodo('page', keys.page, text));
    }
    now.restore();
  });

  afterEach(() => {
    scopeStoreService.dispose();
    settingsService.dispose();
    uninstallFakeChrome();
  });

  it('keeps the creation order until the list is reordered', async () => {
    expect(await texts()).toEqual(['A', 'B', 'C']);
    expect((await scopeStoreService.load(keys)).page.todos[0].position).toBeUndefined();
  });

  it('saves the new order in one write', async () => {
    const set = spyOn(fake.storage.local, 'set');
    await scopeStoreService.reorder('todos', 'page', keys.page, [todos[2].id, todos[0].id, todos[1].id]);
    expect(set.callCount).toBe(1);
    set.restore();

    expect(await texts()).toEqual(['C', 'A', 'B']);
    expect((await scopeStoreService.load(keys)).page.todos.map((t) => t.position)).toEqual([0, 1, 2]);
  });

  it('adds new to-dos after the reordered ones', async () => {
    await scopeStoreService.reorder('todos', 'page', keys.page, [todos[2].id, todos[1].id, todos[0].id]);
    await scopeStoreService.addTodo('page', keys.page, 'D');
    expect(await texts()).toEqual(['C', 'B', 'A', 'D']);
  });

  it('puts an unchecked to-do back where it was', async () => {
    await scopeStoreService.reorder('todos', 'page', keys.page, [todos[2].id, todos[0].id, todos[1].id]);
    const [, a] = (await scopeStoreService.load(keys)).page.todos;
    const done = await scopeStoreService.update('todos', a, { done: true });
    expect(await texts()).toEqual(['C', 'B', 'A']);

    await scopeStoreService.update('todos', done, { done: false });
    expect(await texts()).toEqual(['C', 'A', 'B']);
  });

  it('ignores unknown ids, and keeps open to-dos it wasn\'t given after the others', async () => {
    const late = await scopeStoreService.addTodo('page', keys.page, 'Added elsewhere');
    await scopeStoreService.reorder('todos', 'page', keys.page, ['unknown', todos[1].id, todos[0].id]);
    expect(await texts()).toEqual(['B', 'A', 'C', 'Added elsewhere']);
    expect(late.position).toBeUndefined();
  });

  it('leaves the done to-dos and their order alone', async () => {
    const now = spyOn(Date, 'now').andReturn(5000);
    await scopeStoreService.update('todos', todos[0], { done: true });
    now.restore();
    await scopeStoreService.reorder('todos', 'page', keys.page, [todos[2].id, todos[1].id]);

    const stored = (await scopeStoreService.load(keys)).page.todos;
    expect(stored.map((t) => t.text)).toEqual(['C', 'B', 'A']);
    expect(stored[2].position).toBeUndefined();
    expect(stored[2].doneAt).toBe(5000);
  });
});

describe('ScopeStoreService - reordering notes', () => {
  const keys = { page: 'https://example.com/a', site: 'example.com', pageLabel: '/a', siteLabel: 'example.com' };
  let notes;
  let fake;
  const texts = async (scope = 'page') => (await scopeStoreService.load(keys))[scope].notes.map((n) => n.text);

  beforeEach(async () => {
    fake = installFakeChrome();
    await settingsService.init();
    scopeStoreService.init();
    const now = spyOn(Date, 'now');
    notes = [];
    for (const [i, text] of ['A', 'B', 'C'].entries()) {
      now.andReturn(1000 + i);
      notes.push(await scopeStoreService.addNote('page', keys.page, text));
    }
    now.restore();
  });

  afterEach(() => {
    scopeStoreService.dispose();
    settingsService.dispose();
    uninstallFakeChrome();
  });

  it('shows the newest first until the list is reordered', async () => {
    expect(await texts()).toEqual(['C', 'B', 'A']);
  });

  it('saves the new order of every note', async () => {
    await scopeStoreService.reorder('notes', 'page', keys.page, [notes[0].id, notes[2].id, notes[1].id]);
    expect(await texts()).toEqual(['A', 'C', 'B']);
    expect((await scopeStoreService.load(keys)).page.notes.map((n) => n.position)).toEqual([0, 1, 2]);
  });

  it('puts notes written since, or not in the given order, on top', async () => {
    const now = spyOn(Date, 'now').andReturn(2000);
    const late = await scopeStoreService.addNote('page', keys.page, 'Added elsewhere');
    await scopeStoreService.reorder('notes', 'page', keys.page, ['unknown', notes[0].id, notes[1].id, notes[2].id]);
    now.andReturn(3000);
    await scopeStoreService.addNote('page', keys.page, 'Newest');
    now.restore();
    expect(await texts()).toEqual(['Newest', 'Added elsewhere', 'A', 'B', 'C']);
    expect(late.position).toBeUndefined();
  });

  it('keeps its place when edited', async () => {
    await scopeStoreService.reorder('notes', 'page', keys.page, [notes[0].id, notes[1].id, notes[2].id]);
    const [a] = (await scopeStoreService.load(keys)).page.notes;
    await scopeStoreService.update('notes', a, { text: 'A, edited' });
    expect(await texts()).toEqual(['A, edited', 'B', 'C']);
  });

  it('moves a reordered note to the top of the other list', async () => {
    const older = await scopeStoreService.addNote('site', keys.site, 'Site note');
    await scopeStoreService.reorder('notes', 'site', keys.site, [older.id]);
    await scopeStoreService.reorder('notes', 'page', keys.page, [notes[0].id, notes[1].id, notes[2].id]);
    const [a] = (await scopeStoreService.load(keys)).page.notes;

    const moved = await scopeStoreService.move('notes', a, keys);
    expect(moved.position).toBeUndefined();
    expect(await texts('site')).toEqual(['A', 'Site note']);
  });

  it('undoes a move in one write: back at its old place, with its position', async () => {
    await scopeStoreService.reorder('notes', 'page', keys.page, [notes[2].id, notes[1].id, notes[0].id]);
    const page = (await scopeStoreService.load(keys)).page.notes;
    const b = page.find((n) => n.text === 'B');
    const moved = await scopeStoreService.move('notes', b, keys);
    const set = spyOn(fake.storage.local, 'set');

    await scopeStoreService.moveBack('notes', moved, b);
    expect(set.callCount).toBe(1);
    set.restore();
    expect((await scopeStoreService.load(keys)).page.notes).toEqual(page);
    expect(await texts('site')).toEqual([]);
  });
});

describe('ScopeStoreService - moving to-dos', () => {
  const keys = { page: 'https://example.com/a', site: 'example.com', pageLabel: '/a', siteLabel: 'example.com' };
  const siteTexts = async () => (await scopeStoreService.load(keys)).site.todos.map((t) => t.text);
  let fake;

  beforeEach(async () => {
    fake = installFakeChrome();
    await settingsService.init();
    scopeStoreService.init();
  });

  afterEach(() => {
    scopeStoreService.dispose();
    settingsService.dispose();
    uninstallFakeChrome();
  });

  it('lands a moved to-do at the top of the other list, in one write', async () => {
    await scopeStoreService.addTodo('site', keys.site, 'Site 1');
    await scopeStoreService.addTodo('site', keys.site, 'Site 2');
    const page = await scopeStoreService.addTodo('page', keys.page, 'From the page');
    const set = spyOn(fake.storage.local, 'set');

    const moved = await scopeStoreService.move('todos', page, keys);
    expect(set.callCount).toBe(1);
    set.restore();

    expect(moved.scope).toBe('site');
    expect(await siteTexts()).toEqual(['From the page', 'Site 1', 'Site 2']);
    expect((await scopeStoreService.load(keys)).page.todos).toEqual([]);
  });

  it('lands above reordered to-dos and above one moved before', async () => {
    const a = await scopeStoreService.addTodo('site', keys.site, 'A');
    const b = await scopeStoreService.addTodo('site', keys.site, 'B');
    await scopeStoreService.reorder('todos', 'site', keys.site, [b.id, a.id]);
    const first = await scopeStoreService.addTodo('page', keys.page, 'Moved first');
    const second = await scopeStoreService.addTodo('page', keys.page, 'Moved second');

    await scopeStoreService.move('todos', first, keys);
    await scopeStoreService.move('todos', second, keys);
    expect(await siteTexts()).toEqual(['Moved second', 'Moved first', 'B', 'A']);
  });

  it('keeps a done to-do done, back at the top once unchecked', async () => {
    await scopeStoreService.addTodo('site', keys.site, 'Open on the site');
    const added = await scopeStoreService.addTodo('page', keys.page, 'Done on the page');
    const done = await scopeStoreService.update('todos', added, { done: true });

    const moved = await scopeStoreService.move('todos', done, keys);
    expect(moved.done).toBe(true);
    expect(await siteTexts()).toEqual(['Open on the site', 'Done on the page']);

    await scopeStoreService.update('todos', moved, { done: false });
    expect(await siteTexts()).toEqual(['Done on the page', 'Open on the site']);
  });

  it('undoes a move without undoing what was done to the to-do since', async () => {
    const now = spyOn(Date, 'now').andReturn(1000);
    const first = await scopeStoreService.addTodo('page', keys.page, 'First');
    now.andReturn(1001);
    await scopeStoreService.addTodo('page', keys.page, 'Second');
    now.restore();
    await scopeStoreService.addTodo('site', keys.site, 'On the site');

    const moved = await scopeStoreService.move('todos', first, keys);
    await scopeStoreService.update('todos', moved, { text: 'First, edited' });
    await scopeStoreService.moveBack('todos', moved, first);

    const content = await scopeStoreService.load(keys);
    expect(content.page.todos.map((t) => [t.text, t.scope, t.key])).toEqual([['First, edited', 'page', keys.page], ['Second', 'page', keys.page]]);
    expect(await siteTexts()).toEqual(['On the site']);
  });

  it('moves nothing back once the to-do is gone', async () => {
    const page = await scopeStoreService.addTodo('page', keys.page, 'Deleted after the move');
    const moved = await scopeStoreService.move('todos', page, keys);
    await scopeStoreService.remove('todos', moved);

    await scopeStoreService.moveBack('todos', moved, page);
    const content = await scopeStoreService.load(keys);
    expect(content.page.todos).toEqual([]);
    expect(content.site.todos).toEqual([]);
  });
});

describe('ScopeStoreService - moving several items', () => {
  const keys = { page: 'https://example.com/a', site: 'example.com', pageLabel: '/a', siteLabel: 'example.com' };
  const texts = async (kind, scope) => (await scopeStoreService.load(keys))[scope][kind].map((i) => i.text);
  let fake;

  beforeEach(async () => {
    fake = installFakeChrome();
    await settingsService.init();
    scopeStoreService.init();
  });

  afterEach(() => {
    scopeStoreService.dispose();
    settingsService.dispose();
    uninstallFakeChrome();
  });

  it('moves to-dos on top of the other list, in the order given, in one write', async () => {
    await scopeStoreService.addTodo('site', keys.site, 'On the site');
    for (const text of ['A', 'B', 'C']) await scopeStoreService.addTodo('page', keys.page, text);
    const [a, , c] = (await scopeStoreService.load(keys)).page.todos;
    const set = spyOn(fake.storage.local, 'set');

    const moved = await scopeStoreService.moveMany('todos', [a, c], keys);
    expect(set.callCount).toBe(1);
    set.restore();

    expect(moved.map((t) => [t.text, t.scope, t.key])).toEqual([['A', 'site', keys.site], ['C', 'site', keys.site]]);
    expect(await texts('todos', 'site')).toEqual(['A', 'C', 'On the site']);
    expect(await texts('todos', 'page')).toEqual(['B']);
  });

  it('moves notes without their position, and skips the ones gone meanwhile', async () => {
    const a = await scopeStoreService.addNote('page', keys.page, 'A');
    const b = await scopeStoreService.addNote('page', keys.page, 'B');
    await scopeStoreService.reorder('notes', 'page', keys.page, [a.id, b.id]);
    const [first, second] = (await scopeStoreService.load(keys)).page.notes;
    await scopeStoreService.remove('notes', second);

    const moved = await scopeStoreService.moveMany('notes', [first, second], keys);
    expect(moved.map((n) => n.text)).toEqual(['A']);
    expect(moved[0].position).toBeUndefined();
    expect(await texts('notes', 'site')).toEqual(['A']);
    expect(await texts('notes', 'page')).toEqual([]);
  });

  it('moves all of another page\'s notes to the site in one write, and back', async () => {
    const other = 'https://example.com/other';
    await scopeStoreService.addNote('page', other, 'A');
    await scopeStoreService.addNote('page', other, 'B');
    await scopeStoreService.addNote('page', keys.page, 'Stays');
    const set = spyOn(fake.storage.local, 'set');
    const { originals, moved } = await scopeStoreService.moveAll('notes', other, keys);
    expect(set.callCount).toBe(1);
    set.restore();
    expect(originals.map((n) => [n.text, n.key]).sort()).toEqual([['A', other], ['B', other]]);
    expect(moved.map((n) => [n.text, n.scope, n.key]).sort()).toEqual([['A', 'site', 'example.com'], ['B', 'site', 'example.com']]);
    expect((await texts('notes', 'site')).sort()).toEqual(['A', 'B']);
    expect(await texts('notes', 'page')).toEqual(['Stays']);

    await scopeStoreService.moveManyBack('notes', moved, originals);
    expect(await texts('notes', 'site')).toEqual([]);
    expect((await scopeStoreService.listSitePages('example.com')).find((p) => p.key === other).notes).toBe(2);
  });

  it('moves nothing from a page with nothing of the kind', async () => {
    expect(await scopeStoreService.moveAll('todos', 'https://example.com/none', keys)).toEqual({ originals: [], moved: [] });
  });

  it('moves nothing, and writes nothing, when they\'re all gone', async () => {
    const a = await scopeStoreService.addNote('page', keys.page, 'A');
    await scopeStoreService.remove('notes', a);
    const set = spyOn(fake.storage.local, 'set');
    expect(await scopeStoreService.moveMany('notes', [a], keys)).toEqual([]);
    expect(await scopeStoreService.moveMany('notes', [], keys)).toEqual([]);
    expect(set.callCount).toBe(0);
    set.restore();
  });

  it('moves them back in one write, at their places, keeping edits made since', async () => {
    for (const text of ['A', 'B', 'C']) await scopeStoreService.addTodo('page', keys.page, text);
    const [a, b, c] = (await scopeStoreService.load(keys)).page.todos;
    await scopeStoreService.reorder('todos', 'page', keys.page, [c.id, a.id, b.id]);
    const page = (await scopeStoreService.load(keys)).page.todos;
    const picked = [page[0], page[2]];
    await scopeStoreService.addTodo('site', keys.site, 'On the site');

    const moved = await scopeStoreService.moveMany('todos', picked, keys);
    await scopeStoreService.update('todos', moved[0], { text: 'C, edited' });
    const set = spyOn(fake.storage.local, 'set');
    await scopeStoreService.moveManyBack('todos', moved, picked);
    expect(set.callCount).toBe(1);
    set.restore();

    expect(await texts('todos', 'page')).toEqual(['C, edited', 'A', 'B']);
    expect(await texts('todos', 'site')).toEqual(['On the site']);
  });

  it('moves items from several lists at once, each to its tab\'s other scope, in one write, and back', async () => {
    const other = 'https://example.com/other';
    const onPage = await scopeStoreService.addTodo('page', keys.page, 'Page');
    const onSite = await scopeStoreService.addTodo('site', keys.site, 'Site');
    const onOther = await scopeStoreService.addTodo('page', other, 'Other page');
    const set = spyOn(fake.storage.local, 'set');

    const moved = await scopeStoreService.moveMany('todos', [onPage, onSite, onOther], keys);
    expect(set.callCount).toBe(1);
    set.restore();
    expect(moved.map((t) => [t.text, t.scope, t.key])).toEqual([['Page', 'site', keys.site], ['Site', 'page', keys.page], ['Other page', 'site', keys.site]]);
    expect(await texts('todos', 'page')).toEqual(['Site']);
    expect((await texts('todos', 'site')).sort()).toEqual(['Other page', 'Page']);

    await scopeStoreService.moveManyBack('todos', moved, [onPage, onSite, onOther]);
    expect(await texts('todos', 'page')).toEqual(['Page']);
    expect(await texts('todos', 'site')).toEqual(['Site']);
    expect((await scopeStoreService.listSitePages('example.com')).find((p) => p.key === other).todos).toBe(1);
  });

  it('moves back only the ones still there', async () => {
    const a = await scopeStoreService.addNote('page', keys.page, 'A');
    const b = await scopeStoreService.addNote('page', keys.page, 'B');
    const moved = await scopeStoreService.moveMany('notes', [a, b], keys);
    await scopeStoreService.remove('notes', moved[1]);

    await scopeStoreService.moveManyBack('notes', moved, [a, b]);
    expect(await texts('notes', 'page')).toEqual(['A']);
    expect(await texts('notes', 'site')).toEqual([]);
  });
});

describe('ScopeStoreService - moving a site', () => {
  const keys = { page: 'https://example.com/a', site: 'example.com', pageLabel: '/a', siteLabel: 'example.com' };
  const texts = async (kind, scope) => (await scopeStoreService.load(keys))[scope][kind].map((i) => i.text);
  const stored = () => [...fake.storage.local.data.keys()].filter((key) => !key.startsWith('settings')).sort();
  let fake;

  beforeEach(async () => {
    fake = installFakeChrome();
    await settingsService.init();
    scopeStoreService.init();
    // old.net: a site note and to-do, and a page note and to-do; other.org: a note.
    await scopeStoreService.addNote('site', 'old.net', 'Site note');
    await scopeStoreService.addTodo('site', 'old.net', 'Site to-do');
    await scopeStoreService.addNote('page', 'https://old.net/b', 'Page note');
    await scopeStoreService.addTodo('page', 'https://old.net/b', 'Page to-do');
    await scopeStoreService.addNote('page', 'https://other.org', 'Other');
  });

  afterEach(() => {
    scopeStoreService.dispose();
    settingsService.dispose();
    uninstallFakeChrome();
  });

  it('moves everything on a site, its pages\' included, to the site given, in one write', async () => {
    await scopeStoreService.addTodo('site', keys.site, 'Already here');
    const set = spyOn(fake.storage.local, 'set');
    const { notes, todos } = await scopeStoreService.moveSite('old.net', 'site', keys.site);
    expect(set.callCount).toBe(1);
    set.restore();

    expect(notes.originals.map((n) => [n.text, n.scope, n.key])).toEqual([['Site note', 'site', 'old.net'], ['Page note', 'page', 'https://old.net/b']]);
    expect(notes.moved.map((n) => [n.text, n.scope, n.key, n.position])).toEqual([['Site note', 'site', keys.site, undefined], ['Page note', 'site', keys.site, undefined]]);
    expect(todos.moved.map((t) => t.text)).toEqual(['Site to-do', 'Page to-do']);
    // The site's own first, then its pages', on top of what was there.
    expect(await texts('todos', 'site')).toEqual(['Site to-do', 'Page to-do', 'Already here']);
    expect((await texts('notes', 'site')).sort()).toEqual(['Page note', 'Site note']);
    expect(stored()).toEqual(['notes:page:https://other.org', 'notes:site:example.com', 'todos:site:example.com']);
  });

  it('moves everything to the page given', async () => {
    await scopeStoreService.moveSite('old.net', 'page', keys.page);
    expect(await texts('todos', 'page')).toEqual(['Site to-do', 'Page to-do']);
    expect((await texts('notes', 'page')).sort()).toEqual(['Page note', 'Site note']);
    expect(stored()).toEqual(['notes:page:https://example.com/a', 'notes:page:https://other.org', 'todos:page:https://example.com/a']);
  });

  it('moves nothing, and writes nothing, from a site with nothing', async () => {
    const set = spyOn(fake.storage.local, 'set');
    const remove = spyOn(fake.storage.local, 'remove');
    const empty = { originals: [], moved: [] };
    expect(await scopeStoreService.moveSite('none.io', 'site', keys.site)).toEqual({ notes: empty, todos: empty });
    expect(set.callCount).toBe(0);
    expect(remove.callCount).toBe(0);
    set.restore();
    remove.restore();
  });

  it('moves them back in one write, each to its own list and place, keeping edits made since', async () => {
    for (const text of ['A', 'B']) await scopeStoreService.addTodo('page', 'https://old.net/b', text);
    const page = (await scopeStoreService.load({ ...keys, page: 'https://old.net/b' })).page.todos;
    await scopeStoreService.reorder('todos', 'page', 'https://old.net/b', [page[2].id, page[0].id, page[1].id]);
    await scopeStoreService.addNote('site', keys.site, 'Already here');

    const moved = await scopeStoreService.moveSite('old.net', 'site', keys.site);
    const note = moved.notes.moved.find((n) => n.text === 'Page note');
    await scopeStoreService.update('notes', note, { text: 'Page note, edited' });
    const set = spyOn(fake.storage.local, 'set');
    await scopeStoreService.moveSiteBack(moved);
    expect(set.callCount).toBe(1);
    set.restore();

    expect(await texts('notes', 'site')).toEqual(['Already here']);
    const back = (scope, key) => scopeStoreService.load({ ...keys, [scope]: key });
    expect((await back('site', 'old.net')).site.notes.map((n) => n.text)).toEqual(['Site note']);
    expect((await back('site', 'old.net')).site.todos.map((t) => t.text)).toEqual(['Site to-do']);
    expect((await back('page', 'https://old.net/b')).page.notes.map((n) => n.text)).toEqual(['Page note, edited']);
    expect((await back('page', 'https://old.net/b')).page.todos.map((t) => t.text)).toEqual(['B', 'Page to-do', 'A']);
  });

  it('moves back only the ones still there', async () => {
    const moved = await scopeStoreService.moveSite('old.net', 'site', keys.site);
    await scopeStoreService.remove('todos', moved.todos.moved[0]);
    await scopeStoreService.moveSiteBack(moved);
    expect(await texts('todos', 'site')).toEqual([]);
    expect(stored()).toEqual(['notes:page:https://old.net/b', 'notes:page:https://other.org', 'notes:site:old.net', 'todos:page:https://old.net/b']);
  });
});

describe('ScopeStoreService - stale copies', () => {
  const keys = { page: 'https://example.com/a', site: 'example.com', pageLabel: '/a', siteLabel: 'example.com' };
  const storedTodo = async (scope = 'page') => (await scopeStoreService.load(keys))[scope].todos[0];
  let fake;

  beforeEach(async () => {
    fake = installFakeChrome();
    await settingsService.init();
    scopeStoreService.init();
  });

  afterEach(() => {
    scopeStoreService.dispose();
    settingsService.dispose();
    uninstallFakeChrome();
  });

  it('only changes the given fields, keeping what changed elsewhere since the copy was taken', async () => {
    const copy = await scopeStoreService.addTodo('page', keys.page, 'Original');
    // Another window renames it.
    await scopeStoreService.update('todos', copy, { text: 'Renamed elsewhere' });

    await scopeStoreService.update('todos', copy, { done: true });

    const stored = await storedTodo();
    expect(stored.text).toBe('Renamed elsewhere');
    expect(stored.done).toBe(true);
  });

  it('writes nothing for an item deleted meanwhile', async () => {
    const copy = await scopeStoreService.addTodo('page', keys.page, 'Gone');
    await scopeStoreService.remove('todos', copy);
    expect(await scopeStoreService.update('todos', copy, { done: true })).toBe(copy);
    expect(fake.storage.local.data.size).toBe(0);
  });

  it('moves the stored version, and nothing when the item is gone', async () => {
    const copy = await scopeStoreService.addTodo('page', keys.page, 'Original');
    await scopeStoreService.update('todos', copy, { text: 'Renamed elsewhere' });
    await scopeStoreService.move('todos', copy, keys);
    expect((await storedTodo('site')).text).toBe('Renamed elsewhere');

    const set = spyOn(fake.storage.local, 'set');
    expect(await scopeStoreService.move('todos', copy, keys)).toBe(copy);
    expect(set.callCount).toBe(0);
    set.restore();
  });

  it('removes the list a move empties, instead of leaving an empty item', async () => {
    // The notes as added, not by their place in load(): that follows their creation time (newest
    // first), so it would depend on whether the clock ticked between the two adds.
    const only = await scopeStoreService.addNote('page', keys.page, 'Only one');
    const second = await scopeStoreService.addNote('page', keys.page, 'Second');
    await scopeStoreService.move('notes', only, keys);
    expect(fake.storage.local.data.has(`notes:page:${keys.page}`)).toBe(true);

    await scopeStoreService.move('notes', second, keys);
    expect(fake.storage.local.data.has(`notes:page:${keys.page}`)).toBe(false);
    expect((await scopeStoreService.load(keys)).site.notes.length).toBe(2);
  });

  it('refuses to sync more lists than sync storage allows', async () => {
    fake.storage.sync.MAX_ITEMS = 2;
    await scopeStoreService.addNote('page', keys.page, 'A');
    await scopeStoreService.addNote('site', keys.site, 'B');
    await scopeStoreService.addTodo('site', keys.site, 'C');

    let error;
    try {
      await scopeStoreService.migrateTo('sync');
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(QuotaExceededError);
    expect(error.message).toContain('too many pages');
    expect(settingsService.storageArea).toBe('local');
  });
});

describe('ScopeStoreService - switching areas across devices', () => {
  const keys = { page: 'https://example.com/a', site: 'example.com', pageLabel: '/a', siteLabel: 'example.com' };
  const note = (id, text, updatedAt) => ({ id, scope: 'page', key: keys.page, text, items: [], createdAt: 1, updatedAt });
  const pageItem = `notes:page:${keys.page}`;
  let fake;

  beforeEach(async () => {
    fake = installFakeChrome();
    await settingsService.init();
    scopeStoreService.init();
  });

  afterEach(() => {
    scopeStoreService.dispose();
    settingsService.dispose();
    uninstallFakeChrome();
  });

  it('merges with notes another computer already synced, the latest edit winning', async () => {
    // Another computer synced: "shared" (edited there later) and "theirs".
    fake.storage.sync.data.set(pageItem, [note('shared', 'Edited there', 300), note('theirs', 'Only there', 100)]);
    fake.storage.sync.data.set('notes:site:other.com', [note('far', 'Other site', 100)]);
    fake.storage.local.data.set(pageItem, [note('shared', 'Older here', 200), note('mine', 'Only here', 100)]);

    await scopeStoreService.migrateTo('sync');

    const merged = fake.storage.sync.data.get(pageItem);
    expect(merged.map((n) => n.id).sort()).toEqual(['mine', 'shared', 'theirs']);
    expect(merged.find((n) => n.id === 'shared').text).toBe('Edited there');
    expect(fake.storage.sync.data.get('notes:site:other.com').length).toBe(1);
    expect(fake.storage.local.data.has(pageItem)).toBe(false);
  });

  it('keeps this device\'s copy when it was edited last', async () => {
    fake.storage.sync.data.set(pageItem, [note('shared', 'Older there', 100)]);
    fake.storage.local.data.set(pageItem, [note('shared', 'Newer here', 200)]);
    await scopeStoreService.migrateTo('sync');
    expect(fake.storage.sync.data.get(pageItem)[0].text).toBe('Newer here');
  });

  it('checks the sync quota on the merged notes, the other computer\'s included', async () => {
    fake.storage.sync.QUOTA_BYTES = 1000;
    fake.storage.sync.data.set('notes:site:other.com', [note('far', 'x'.repeat(700), 100)]);
    fake.storage.local.data.set(pageItem, [note('mine', 'y'.repeat(400), 100)]);

    let error;
    try {
      await scopeStoreService.migrateTo('sync');
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(QuotaExceededError);
    expect(fake.storage.local.data.has(pageItem)).toBe(true);
  });

  it('merges into this device when leaving sync, then clears the synced copy', async () => {
    await settingsService.setStorageArea('sync');
    fake.storage.sync.data.set(pageItem, [note('synced', 'From sync', 100)]);
    fake.storage.local.data.set(pageItem, [note('left', 'Left behind here', 100)]);

    await scopeStoreService.migrateTo('local');

    expect(fake.storage.local.data.get(pageItem).map((n) => n.id).sort()).toEqual(['left', 'synced']);
    expect(fake.storage.sync.data.size).toBe(0);
  });

  it('drops malformed entries of a stored list instead of failing to load', async () => {
    fake.storage.local.data.set(pageItem, [null, 'text', { id: 1 }, { text: 'no id', createdAt: 1 }, note('ok', 'Valid', 1)]);
    const { page } = await scopeStoreService.load(keys);
    expect(page.notes.map((n) => n.id)).toEqual(['ok']);
  });

  it('drops entries without a text or a usable creation time', async () => {
    fake.storage.local.data.set(pageItem, [
      { id: 'no-text', createdAt: 1, updatedAt: 1 },
      { id: 'number-text', text: 42, createdAt: 1, updatedAt: 1 },
      { id: 'bad-time', text: 'Bad', createdAt: Number.MAX_VALUE, updatedAt: 1 },
      note('ok', 'Valid', 1),
    ]);
    const { page } = await scopeStoreService.load(keys);
    expect(page.notes.map((n) => n.id)).toEqual(['ok']);
  });

  it('repairs the fields it can rather than dropping the item', async () => {
    fake.storage.local.data.set(pageItem, [{ id: 'n', text: 'Note', createdAt: 5, updatedAt: 'later', name: 3, position: 'top' }]);
    fake.storage.local.data.set('todos:page:https://example.com/a', [
      { id: 't', text: 'List', createdAt: 5, done: 'yes', doneAt: 'never', items: [{ id: 'a', text: 'Ok', done: true }, { id: 'b' }, null] },
      { id: 'u', text: 'Single', createdAt: 6, updatedAt: 6, done: false, doneAt: null, items: 'none' },
    ]);
    const { page } = await scopeStoreService.load(keys);

    expect(page.notes).toEqual([{ id: 'n', text: 'Note', createdAt: 5, updatedAt: 5 }]);
    const [list, single] = page.todos;
    expect(list).toEqual({ id: 't', text: 'List', createdAt: 5, updatedAt: 5, done: false, doneAt: null, items: [{ id: 'a', text: 'Ok', done: true }] });
    expect(single.items).toBeUndefined();
  });

  it('keeps to-dos checked before doneAt existed', async () => {
    fake.storage.local.data.set('todos:page:https://example.com/a', [{ id: 't', text: 'Old', createdAt: 1, updatedAt: 2, done: true }]);
    const { page } = await scopeStoreService.load(keys);
    expect(page.todos.map((t) => [t.id, t.done, t.doneAt])).toEqual([['t', true, null]]);
  });
});

describe('ScopeStoreService - due dates', () => {
  const keys = { page: 'https://example.com/a', site: 'example.com', pageLabel: '/a', siteLabel: 'example.com' };
  const item = (id, text, done = false) => ({ id, text, done });
  const stored = async () => (await scopeStoreService.load(keys)).page.todos;
  const byId = async (id) => (await scopeStoreService.load(keys)).page.todos.concat((await scopeStoreService.load(keys)).site.todos).find((t) => t.id === id);
  // Dates far in the past or future, whatever day the tests run.
  const PAST = '2000-01-10';
  const EARLIER = '2000-01-03';
  const FUTURE = '2999-01-10';

  beforeEach(async () => {
    installFakeChrome();
    await settingsService.init();
    scopeStoreService.init();
  });

  afterEach(() => {
    scopeStoreService.dispose();
    settingsService.dispose();
    uninstallFakeChrome();
  });

  it('adds a to-do with a due date, in the reminder', async () => {
    const todo = await scopeStoreService.addTodo('page', keys.page, 'Call back', [], FUTURE);
    expect([todo.due, todo.reminder]).toEqual([FUTURE, true]);
    expect((await stored())[0].due).toBe(FUTURE);
    const plain = await scopeStoreService.addTodo('page', keys.page, 'Plain');
    expect('due' in plain || 'reminder' in plain).toBe(false);
  });

  it('sets a date as an edit that puts it back in the reminder, and removes it', async () => {
    const now = spyOn(Date, 'now').andReturn(1000);
    const todo = await scopeStoreService.addTodo('page', keys.page, 'Call back');
    now.andReturn(2000);
    const dated = await scopeStoreService.setDue(todo, FUTURE);
    expect([dated.due, dated.reminder, dated.updatedAt]).toEqual([FUTURE, true, 2000]);
    const removed = await scopeStoreService.setDue(dated, null);
    expect('due' in removed || 'reminder' in removed).toBe(false);
    now.restore();
  });

  it('takes to-dos of several lists out of the reminder in one write, keeping updatedAt', async () => {
    const now = spyOn(Date, 'now').andReturn(1000);
    const page = await scopeStoreService.addTodo('page', keys.page, 'Page', [], PAST);
    const site = await scopeStoreService.addTodo('site', keys.site, 'Site', [], PAST);
    const other = await scopeStoreService.addTodo('page', keys.page, 'Other', [], PAST);
    now.andReturn(5000);
    await scopeStoreService.setReminders([page, site], false);
    now.restore();
    expect([(await byId(page.id)).reminder, (await byId(page.id)).updatedAt]).toEqual([false, 1000]);
    expect([(await byId(site.id)).reminder, (await byId(site.id)).updatedAt]).toEqual([false, 1000]);
    expect((await byId(other.id)).reminder).toBe(true);
  });

  it('postpones several to-dos of one list', async () => {
    const a = await scopeStoreService.addTodo('page', keys.page, 'A', [], PAST);
    const b = await scopeStoreService.addTodo('page', keys.page, 'B', [], PAST);
    await scopeStoreService.setReminders([a, b], false);
    const moved = await scopeStoreService.setDueMany([a, b], FUTURE);
    expect(moved.map((t) => [t.due, t.reminder])).toEqual([[FUTURE, true], [FUTURE, true]]);
  });

  it('lists the overdue to-dos by list, most overdue first, leaving out done and later ones', async () => {
    await scopeStoreService.addTodo('page', keys.page, 'Late', [], PAST);
    await scopeStoreService.addTodo('page', keys.page, 'Later', [], FUTURE);
    const done = await scopeStoreService.addTodo('page', keys.page, 'Done', [], EARLIER);
    await scopeStoreService.update('todos', done, { done: true });
    await scopeStoreService.addTodo('site', keys.site, 'Site late', [], EARLIER);
    await scopeStoreService.addTodo('page', 'https://other.org', 'Elsewhere', [], PAST);

    const lists = await scopeStoreService.listReminders(Date.now());
    expect(lists.map((l) => [l.when, l.scope, l.key, l.since, l.todos.map((t) => t.text)])).toEqual([
      ['overdue', 'site', 'example.com', EARLIER, ['Site late']],
      ['overdue', 'page', 'https://example.com/a', PAST, ['Late']],
      ['overdue', 'page', 'https://other.org', PAST, ['Elsewhere']],
    ]);
  });

  it('lists the open to-dos due today after the overdue ones, when asked', async () => {
    const today = todayString(Date.now());
    await scopeStoreService.addTodo('page', keys.page, 'Late', [], PAST);
    await scopeStoreService.addTodo('page', keys.page, 'Today', [], today);
    const done = await scopeStoreService.addTodo('page', keys.page, 'Done today', [], today);
    await scopeStoreService.update('todos', done, { done: true });
    await scopeStoreService.addTodo('site', keys.site, 'Site today', [], today);

    expect((await scopeStoreService.listReminders(Date.now())).map((l) => l.when)).toEqual(['overdue']);
    const lists = await scopeStoreService.listReminders(Date.now(), { today: true });
    expect(lists.map((l) => [l.when, l.scope, l.since, l.todos.map((t) => t.text)])).toEqual([
      ['overdue', 'page', PAST, ['Late']],
      ['today', 'site', today, ['Site today']],
      ['today', 'page', today, ['Today']],
    ]);
  });

  it('acknowledges overdue to-dos until their date changes, and those due today for today, keeping updatedAt', async () => {
    const today = todayString(Date.now());
    const late = await scopeStoreService.addTodo('page', keys.page, 'Late', [], PAST);
    const due = await scopeStoreService.addTodo('site', keys.site, 'Today', [], today);
    await scopeStoreService.acknowledgeReminders([late, due], Date.now());
    const [ackLate, ackDue] = [await byId(late.id), await byId(due.id)];
    expect([ackLate.reminder, ackLate.dueTodaySeen, ackLate.updatedAt]).toEqual([false, undefined, late.updatedAt]);
    expect([ackDue.reminder, ackDue.dueTodaySeen, ackDue.updatedAt]).toEqual([true, today, due.updatedAt]);
  });

  it('undoes date changes in one write: each date and reminder state back as it was, keeping updatedAt', async () => {
    const today = todayString(Date.now());
    const late = await scopeStoreService.addTodo('page', keys.page, 'Late', [], PAST);
    const due = await scopeStoreService.addTodo('site', keys.site, 'Today', [], today);
    const plain = await scopeStoreService.addTodo('page', keys.page, 'Plain');
    const gone = await scopeStoreService.addTodo('page', keys.page, 'Gone', [], PAST);
    await scopeStoreService.acknowledgeReminders([late, due], Date.now());
    const before = [await byId(late.id), await byId(due.id), await byId(plain.id)];
    await scopeStoreService.setDueMany([before[0], before[2]], FUTURE);
    await scopeStoreService.setDue(before[1], FUTURE);
    await scopeStoreService.remove('todos', gone);
    const edited = await byId(late.id);
    expect(edited.reminder).toBe(true);

    const writes = spyOn(chromeApiService, 'storageSet');
    await scopeStoreService.restoreDue([...before, gone]);
    expect(writes.callCount).toBe(1);
    writes.restore();
    const [backLate, backDue, backPlain] = [await byId(late.id), await byId(due.id), await byId(plain.id)];
    expect([backLate.due, backLate.reminder, backLate.updatedAt]).toEqual([PAST, false, edited.updatedAt]);
    expect([backDue.due, backDue.dueTodaySeen]).toEqual([today, today]);
    expect(['due' in backPlain, 'reminder' in backPlain]).toEqual([false, false]);
    expect(await byId(gone.id)).toBeUndefined();
  });

  it('counts the overdue to-dos of a site\'s pages and of each site', async () => {
    await scopeStoreService.addTodo('page', keys.page, 'Late', [], PAST);
    await scopeStoreService.addTodo('page', keys.page, 'Later', [], FUTURE);
    await scopeStoreService.addTodo('site', keys.site, 'Site late', [], PAST);
    expect((await scopeStoreService.listSitePages(keys.site))[0].overdueTodos).toBe(1);
    expect((await scopeStoreService.listSites())[0].overdueTodos).toBe(2);
  });

  it('gives items taken out of a dated checklist its date, and keeps the date on a plain edit', async () => {
    const list = await scopeStoreService.addTodo('page', keys.page, 'Trip', [item('a', 'Passport'), item('b', 'Tickets')], FUTURE);
    const saved = await scopeStoreService.editTodo(list, { text: 'Trip', items: [item('b', 'Tickets')], takenOut: [item('a', 'Passport')], due: FUTURE });
    expect(saved.due).toBe(FUTURE);
    const single = (await stored()).find((t) => t.text === 'Passport');
    expect([single.due, single.reminder]).toEqual([FUTURE, true]);

    const changed = await scopeStoreService.editTodo(saved, { text: 'Trip', items: saved.items, takenOut: [], due: PAST });
    expect(changed.due).toBe(PAST);
    const removed = await scopeStoreService.editTodo(changed, { text: 'Trip', items: saved.items, takenOut: [], due: '' });
    expect('due' in removed).toBe(false);
  });

  it('makes a checklist due by the earlier date of a to-do moved into it, its Undo restoring the date', async () => {
    const list = await scopeStoreService.addTodo('page', keys.page, 'Trip', [item('a', 'Passport')], FUTURE);
    await scopeStoreService.setReminders([list], false);
    const [before] = (await stored()).filter((t) => t.id === list.id);
    const single = await scopeStoreService.addTodo('page', keys.page, 'Charger', [], PAST);

    const moved = await scopeStoreService.moveIntoChecklist(single, before);
    expect(moved.dueChanged).toBe(true);
    expect([moved.checklist.due, moved.checklist.reminder]).toEqual([PAST, true]);

    await scopeStoreService.moveOutOfChecklist(single, before, moved.itemId, moved.before.checklist);
    const back = (await stored()).find((t) => t.id === list.id);
    expect([back.due, back.reminder]).toEqual([FUTURE, false]);
    expect((await stored()).find((t) => t.id === single.id).due).toBe(PAST);
  });

  it('keeps a checklist\'s earlier date, and gives one to a checklist without', async () => {
    const list = await scopeStoreService.addTodo('page', keys.page, 'Trip', [item('a', 'Passport')], PAST);
    const later = await scopeStoreService.addTodo('page', keys.page, 'Later', [], FUTURE);
    const kept = await scopeStoreService.moveIntoChecklist(later, list);
    expect([kept.dueChanged, kept.checklist.due]).toEqual([false, PAST]);

    const plain = await scopeStoreService.addTodo('page', keys.page, 'Plain', [item('b', 'Milk')]);
    const dated = await scopeStoreService.addTodo('page', keys.page, 'Dated', [], FUTURE);
    const given = await scopeStoreService.moveIntoChecklist(dated, plain);
    expect([given.dueChanged, given.checklist.due]).toEqual([true, FUTURE]);
    await scopeStoreService.moveOutOfChecklist(dated, plain, given.itemId, given.before.checklist);
    expect('due' in (await stored()).find((t) => t.id === plain.id)).toBe(false);
  });
});
