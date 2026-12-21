import { draftsService } from '#root/dist/src/app/services/drafts/drafts.service.js';
import { SidebarComponent } from '#root/dist/src/app/components/sidebar/sidebar.component.js';
import { scopeStoreService } from '#root/dist/src/app/services/scope-store/scope-store.service.js';
import { busListenerCounts, deferred, KEYS, keydown, settle, startPanel, typeInto } from '../../testing/panel.js';

describe('SidebarComponent', () => {
  let panel;
  let sidebar;

  const mount = async () => {
    sidebar = new SidebarComponent('#app');
    sidebar.render();
    await settle();
  };
  const texts = (selector) => $$(selector).map((el) => el.textContent.trim());
  const tab = (scope) => $(`#scope-tab-${scope}`);
  const kindTab = (kind) => $(`#kind-tab-${kind}`);
  // Another page of the active tab's site, its stored items, and going there from "This site".
  const OTHER = 'https://example.com/other';
  const otherPageItems = async (kind) => (await scopeStoreService.load({ ...KEYS, page: OTHER })).page[kind].map((item) => item.text);
  const toOtherPage = async () => {
    tab('site').click();
    await settle();
    panel.fake.navigate(OTHER);
    await settle();
  };

  beforeEach(async () => {
    panel = await startPanel();
  });

  afterEach(async () => {
    sidebar?.destroy();
    sidebar = null;
    await panel.stop();
  });

  it('shows the current page, both tabs and an empty list', async () => {
    await mount();

    expect($('.scope-panel__location-text').textContent).toBe('example.com/docs');
    expect($('h1').textContent).toBe('Notelet');
    expect(tab('page').getAttribute('aria-selected')).toBe('true');
    expect(tab('site').getAttribute('aria-selected')).toBe('false');
    expect($('[role="tabpanel"]').getAttribute('aria-labelledby')).toBe('scope-tab-page');
    expect($('.note-list__empty').textContent).toBe('No notes for this page yet.');
  });

  it('loads the page and site notes, with their counts on the tabs', async () => {
    await scopeStoreService.addNote('page', KEYS.page, 'About this page');
    await scopeStoreService.addNote('site', KEYS.site, 'About the site');
    await scopeStoreService.addNote('site', KEYS.site, 'More about the site');
    await mount();

    expect(texts('.note-item__text')).toEqual(['About this page']);
    expect(tab('page').querySelector('.a11y-visually-hidden').textContent).toBe(', 1 note');
    expect(tab('site').querySelector('.a11y-visually-hidden').textContent).toBe(', 2 notes');
  });

  it('shows the notes first, behind To-dos / Notes tabs inside the scope\'s panel', async () => {
    await mount();

    // Both tab rows sit together, in one shaded block above the panels.
    expect($$('.scope-panel__tabs [role="tablist"]').map((el) => el.getAttribute('aria-label'))).toEqual(['Show notes for', 'Show']);
    // The scope tabs open into a card holding the To-dos / Notes tabs.
    expect($('.scope-panel__tabs > div > .tabs').classList.contains('tabs--folder')).toBe(true);
    expect($('.scope-panel__tabs-card [role="tablist"]').getAttribute('aria-label')).toBe('Show');
    expect($$('.scope-panel__tabs [role="tab"]').map((el) => el.id)).toEqual(['scope-tab-page', 'scope-tab-site', 'kind-tab-notes', 'kind-tab-todos']);
    expect(kindTab('notes').getAttribute('aria-selected')).toBe('true');
    expect(kindTab('todos').getAttribute('aria-controls')).toBe('kind-tabpanel');
    expect($('#kind-tabpanel').getAttribute('aria-labelledby')).toBe('kind-tab-notes');
    expect($('#kind-tabpanel .note-composer__input')).toBeTruthy();
    expect($('.todo-composer__input')).toBeFalsy();
  });

  it('switches to the to-dos, and remembers it for the next panel', async () => {
    await mount();
    kindTab('todos').click();

    expect(kindTab('todos').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(kindTab('todos'));
    expect($('#kind-tabpanel').getAttribute('aria-labelledby')).toBe('kind-tab-todos');
    expect($('.todo-composer__input')).toBeTruthy();
    expect($('.note-composer__input')).toBeFalsy();
    await settle();
    expect(panel.fake.storage.local.data.get('settings:contentKind')).toBe('todos');

    sidebar.destroy();
    await mount();
    expect(kindTab('todos').getAttribute('aria-selected')).toBe('true');
  });

  it('counts each kind of the shown scope on its tab', async () => {
    await scopeStoreService.addNote('page', KEYS.page, 'Page note');
    const done = await scopeStoreService.addTodo('page', KEYS.page, 'Done task');
    await scopeStoreService.update('todos', done, { done: true });
    await scopeStoreService.addTodo('site', KEYS.site, 'Site task');
    await mount();

    expect(kindTab('todos').querySelector('.tabs__count').textContent).toBe('0');
    expect(kindTab('todos').querySelector('.a11y-visually-hidden').textContent).toBe(', none open');
    expect(kindTab('notes').querySelector('.a11y-visually-hidden').textContent).toBe(', 1');

    tab('site').click();
    expect(kindTab('todos').querySelector('.a11y-visually-hidden').textContent).toBe(', 1 open');
    expect(kindTab('notes').querySelector('.a11y-visually-hidden').textContent).toBe(', none');
  });

  it('says how many open to-dos are overdue on the To-dos tab', async () => {
    await scopeStoreService.addTodo('page', KEYS.page, 'Late', [], '2000-01-01');
    await scopeStoreService.addTodo('page', KEYS.page, 'Later', [], '2999-01-01');
    await mount();
    expect(kindTab('todos').querySelector('.a11y-visually-hidden').textContent).toBe(', 2 open, 1 overdue');
  });

  it('moves between the kind tabs with the arrow keys, keeping focus on the selected one', async () => {
    await mount();
    kindTab('notes').focus();
    keydown(kindTab('notes'), 'ArrowRight');
    expect(kindTab('todos').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(kindTab('todos'));
  });

  it('follows the kind picked in another window', async () => {
    await mount();
    await panel.fake.storage.local.set({ 'settings:contentKind': 'todos' });
    await settle();
    expect(kindTab('todos').getAttribute('aria-selected')).toBe('true');
    expect($('.todo-composer__input')).toBeTruthy();
  });

  it('keeps the tab switched when it can\'t be saved, and says so', async () => {
    await mount();
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    kindTab('todos').click();
    await settle();

    expect(panel.toasts.at(-1).message).toBe('Couldn\'t save that setting. Quota exceeded.');
    expect(kindTab('todos').getAttribute('aria-selected')).toBe('true');
  });

  it('keeps what was being written when switching kinds and back', async () => {
    await mount();
    typeInto($('.note-composer__input'), 'Half a note');
    kindTab('todos').click();
    typeInto($('.todo-composer__input'), 'Half a to-do');
    kindTab('notes').click();
    expect($('.note-composer__input').value).toBe('Half a note');
    kindTab('todos').click();
    expect($('.todo-composer__input').value).toBe('Half a to-do');
  });

  it('shows each tab\'s own to-dos and counts them with its notes', async () => {
    await scopeStoreService.addTodo('page', KEYS.page, 'Page task');
    await scopeStoreService.addTodo('site', KEYS.site, 'Site task');
    await scopeStoreService.addNote('site', KEYS.site, 'Site note');
    await mount();
    kindTab('todos').click();
    const todoLabels = () => $$('.todo-item__text').map((el) => el.textContent);

    expect(todoLabels()).toEqual(['Page task']);
    expect(tab('site').querySelector('.tabs__count').textContent).toBe('2');
    expect(tab('site').querySelector('.a11y-visually-hidden').textContent).toBe(', 1 note, 1 to-do');

    tab('site').click();
    expect(todoLabels()).toEqual(['Site task']);
  });

  it('adds a to-do from the quick add and keeps the focus there', async () => {
    await mount();
    kindTab('todos').click();
    typeInto($('.todo-composer__input'), 'Ship it');
    $('.todo-composer').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await settle();

    expect($$('.todo-item__text').map((el) => el.textContent)).toEqual(['Ship it']);
    expect(document.activeElement).toBe($('.todo-composer__input'));
  });

  it('switches to the site notes from its tab, reading only the site\'s pages list', async () => {
    await scopeStoreService.addNote('site', KEYS.site, 'About the site');
    await mount();
    const get = spyOn(panel.fake.storage.local, 'get');

    tab('site').click();
    await settle();

    // The notes were loaded with the page's: only the "All pages from this site" list is read (all of it).
    expect(get.calls).toEqual([[null]]);
    get.restore();
    expect(tab('site').getAttribute('aria-selected')).toBe('true');
    expect($('.scope-panel__location-text').textContent).toBe('example.com');
    expect(texts('.note-item__text')).toEqual(['About the site']);
    expect($('.note-composer label, .note-composer a11y-label').textContent).toContain('this site');
  });

  it('moves between tabs with the arrow keys and keeps focus on the selected tab', async () => {
    await mount();
    tab('page').focus();

    keydown(tab('page'), 'ArrowRight');
    expect(tab('site').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tab('site'));
    expect(tab('site').tabIndex).toBe(0);
    expect(tab('page').tabIndex).toBe(-1);

    keydown(tab('site'), 'ArrowRight');
    expect(document.activeElement).toBe(tab('page'));

    keydown(tab('page'), 'End');
    expect(document.activeElement).toBe(tab('site'));
    keydown(tab('site'), 'Home');
    expect(document.activeElement).toBe(tab('page'));
  });

  it('adds a note from the composer and keeps the focus there', async () => {
    await mount();
    const input = $('.note-composer__input');
    typeInto(input, '  Remember this  ');

    $('.note-composer button[type="submit"]').click();
    await settle();

    expect(texts('.note-item__text')).toEqual(['Remember this']);
    expect($('.note-composer__input').value).toBe('');
    expect(document.activeElement).toBe($('.note-composer__input'));
    expect(tab('page').querySelector('.a11y-visually-hidden').textContent).toBe(', 1 note');
  });

  it('adds a note with Ctrl+Enter or Cmd+Enter', async () => {
    await mount();
    typeInto($('.note-composer__input'), 'With Ctrl');
    keydown($('.note-composer__input'), 'Enter', { ctrlKey: true });
    await settle();
    typeInto($('.note-composer__input'), 'With Cmd');
    keydown($('.note-composer__input'), 'Enter', { metaKey: true });
    await settle();

    expect(texts('.note-item__text').sort()).toEqual(['With Cmd', 'With Ctrl']);
  });

  it('ignores an empty note', async () => {
    await mount();
    typeInto($('.note-composer__input'), '   ');
    keydown($('.note-composer__input'), 'Enter', { ctrlKey: true });
    await settle();
    expect($('.note-list__empty')).toBeTruthy();
  });

  it('keeps an unsent draft when switching tabs and back', async () => {
    await mount();
    typeInto($('.note-composer__input'), 'Half-written');

    tab('site').click();
    expect($('.note-composer__input').value).toBe('');
    tab('page').click();
    expect($('.note-composer__input').value).toBe('Half-written');
  });

  it('keeps the draft and the list items when the notes change elsewhere', async () => {
    const note = await scopeStoreService.addNote('page', KEYS.page, 'Unchanged');
    await mount();
    typeInto($('.note-composer__input'), 'Typing…');
    const item = $(`[data-note-id="${note.id}"]`);

    // Another window adds a site note.
    await scopeStoreService.addNote('site', KEYS.site, 'From elsewhere');
    await settle();

    expect($('.note-composer__input').value).toBe('Typing…');
    expect($(`[data-note-id="${note.id}"]`)).toBe(item);
    expect(tab('site').querySelector('.a11y-visually-hidden').textContent).toBe(', 1 note');
  });

  it('follows the active tab to another page', async () => {
    await scopeStoreService.addNote('page', 'https://other.org/x', 'Other page note');
    await mount();

    panel.fake.activateTab('https://other.org/x');
    await settle();

    expect($('.scope-panel__location-text').textContent).toBe('other.org/x');
    expect(texts('.note-item__text')).toEqual(['Other page note']);
  });

  it('lists the site\'s pages with notes on the site tab only, and opens one in the tab', async () => {
    await scopeStoreService.addNote('page', KEYS.page, 'This page');
    await scopeStoreService.addNote('page', 'https://example.com/blog', 'Another page');
    await scopeStoreService.addNote('page', 'https://other.org/x', 'Another site');
    await mount();
    expect($('.site-pages')).toBeFalsy();

    tab('site').click();
    await settle();
    $('.site-pages__toggle').click();
    expect(texts('.site-page-row__label')).toEqual(['/blog', '/docs']);
    expect($('.site-page-row__page--current .site-page-row__label').textContent).toBe('/docs');

    $('[data-url="https://example.com/blog"]').click();
    await settle();

    expect(panel.fake.tabs.created).toEqual([{ url: 'https://example.com/blog', index: 1, openerTabId: 1 }]);
    expect(tab('site').getAttribute('aria-selected')).toBe('true');
    // Still open, now with the other page as the current one.
    expect($('.site-pages__toggle').getAttribute('aria-expanded')).toBe('true');
    expect($('.site-page-row__page--current .site-page-row__label').textContent).toBe('/blog');
  });

  it('shows the overdue reminder when it opens, focused, over the lists', async () => {
    const late = new Date();
    late.setDate(late.getDate() - 2);
    const due = `${late.getFullYear()}-${String(late.getMonth() + 1).padStart(2, '0')}-${String(late.getDate()).padStart(2, '0')}`;
    await scopeStoreService.addTodo('page', KEYS.page, 'Late', [], due);
    await mount();
    expect($('#overdue-dialog').open).toBe(true);
    expect($('.overdue-list__title').textContent).toBe('You have 1 overdue to-do');
    expect(document.activeElement).toBe($('.overdue-list__acknowledge'));
    expect(kindTab('todos').textContent).toContain('1');
  });

  it('only lists the site\'s pages (a read of all storage) on the site tab', async () => {
    await scopeStoreService.addNote('page', 'https://example.com/blog', 'Another page');
    const get = spyOn(panel.fake.storage.local, 'get');
    await mount();
    // The overdue reminder's one read when the panel opens (see OverdueDialogComponent).
    const atMount = get.calls.filter(([keys]) => keys === null).length;
    expect(atMount).toBe(1);
    const wholeReads = () => get.calls.filter(([keys]) => keys === null).length - atMount;
    await scopeStoreService.addNote('page', KEYS.page, 'Changes on the page tab');
    await settle();
    expect(wholeReads()).toBe(0);

    tab('site').click();
    await settle();
    expect(wholeReads()).toBe(1);
    // A change while it shows: listed again.
    await scopeStoreService.addNote('page', 'https://example.com/new', 'New page');
    await settle();
    expect(wholeReads()).toBe(2);
    get.restore();
    $('.site-pages__toggle').click();
    expect(texts('.site-page-row__label')).toEqual(['/blog', '/docs', '/new']);
  });

  it('reads nothing again for changes it doesn\'t show', async () => {
    await mount();
    tab('site').click();
    await settle();
    const get = spyOn(panel.fake.storage.local, 'get');

    // Another site, in another window: neither the lists nor this site's pages.
    await panel.fake.storage.local.set({ 'notes:page:https://other.org/x': [] });
    await panel.fake.storage.local.set({ 'notes:site:other.org': [] });
    await settle();
    expect(get.callCount).toBe(0);

    // This site's own notes: shown, but not one of its pages.
    await scopeStoreService.addNote('site', KEYS.site, 'Site note');
    await settle();
    const reads = get.calls.slice(1).map(([keys]) => keys);
    get.restore();
    expect(reads.length).toBe(1);
    expect(reads[0].length).toBe(4);
    expect(texts('.note-item__text')).toEqual(['Site note']);
  });

  it('shows a spinner while first listing the site\'s pages, not when listing them again', async () => {
    await scopeStoreService.addNote('page', KEYS.page, 'A note');
    await mount();
    const storage = panel.fake.storage.local;
    const realGet = storage.get.bind(storage);
    let held = null;
    const get = spyOn(storage, 'get').andCallFake((keys) => {
      if (keys !== null) return realGet(keys);
      held = deferred();
      return held.promise.then(() => realGet(keys));
    });

    tab('site').click();
    await settle();
    expect($('.site-pages__loading a11y-spinner').getAttribute('label')).toBe('Loading this site\'s pages');
    expect($('.site-pages__toggle')).toBeFalsy();
    held.resolve();
    await settle();
    expect($('.site-pages__loading')).toBeFalsy();
    expect($('.site-pages__toggle').textContent.trim()).toBe('Pages on this site (1)');

    // Listed again after a change: the list stays meanwhile.
    await scopeStoreService.addNote('page', 'https://example.com/b', 'B');
    await settle();
    expect($('.site-pages__loading')).toBeFalsy();
    expect($('.site-pages__toggle')).toBeTruthy();
    held.resolve();
    await settle();
    get.restore();
    expect($('.site-pages__toggle').textContent.trim()).toBe('Pages on this site (2)');
  });

  it('says so when the site\'s pages can\'t be listed, without a spinner left turning', async () => {
    await mount();
    const storage = panel.fake.storage.local;
    const realGet = storage.get.bind(storage);
    const get = spyOn(storage, 'get').andCallFake(async (keys) => {
      if (keys === null) throw new Error('Nope.');
      return realGet(keys);
    });
    tab('site').click();
    await settle();
    get.restore();
    expect(panel.toasts.at(-1).message).toBe('Couldn\'t list this site\'s pages. Nope.');
    expect($('.site-pages__loading')).toBeFalsy();
  });

  it('adds a page to the site\'s list once it has items of the kind shown, and follows the kind tab', async () => {
    await mount();
    tab('site').click();
    await settle();
    expect($('.site-pages')).toBeFalsy();

    // The Notes tab: a to-do doesn't list the page.
    await scopeStoreService.addTodo('page', KEYS.page, 'First to-do');
    await settle();
    expect($('.site-pages')).toBeFalsy();

    await scopeStoreService.addNote('page', KEYS.page, 'First note');
    await settle();
    expect($('.site-pages__toggle').textContent.trim()).toBe('Pages on this site (1)');
    $('.site-pages__toggle').click();
    expect(texts('.site-page-row__counts')).toEqual(['1 note']);

    // The To-dos tab: its to-dos, the list still open.
    $('#kind-tab-todos').click();
    await settle();
    expect($('.site-pages__toggle').getAttribute('aria-expanded')).toBe('true');
    expect(texts('.site-page-row__counts')).toEqual(['1 to-do']);
  });

  it('keeps the site\'s lists as they are when navigating to another page of the site', async () => {
    await scopeStoreService.addNote('site', KEYS.site, 'Site-wide');
    await scopeStoreService.addNote('page', 'https://example.com/other', 'Other page');
    await mount();
    tab('site').click();
    await settle();
    const list = $('.note-list').parentElement;
    const note = $('.note-item');
    const pages = $('.site-pages').parentElement;

    panel.fake.navigate('https://example.com/other');
    await settle();

    expect($('.scope-panel__location-text').textContent).toBe('example.com');
    expect($('.note-list').parentElement).toBe(list);
    expect($('.note-item')).toBe(note);
    expect($('.site-pages').parentElement).toBe(pages);
    expect(texts('.note-item__text')).toEqual(['Site-wide']);
    expect($('.site-page-row__page--current .site-page-row__label').textContent).toBe('/other');

    tab('page').click();
    await settle();
    expect(texts('.note-item__text')).toEqual(['Other page']);
  });

  // The site's lists are kept across its pages (see above): what they move goes to the new page.
  it('moves a site note to the page navigated to since, not the previous one', async () => {
    const note = await scopeStoreService.addNote('site', KEYS.site, 'Site-wide');
    await mount();
    await toOtherPage();

    document.getElementById(`note-${note.id}-menu`).querySelector('[data-action="move"]').click();
    await settle();

    expect(await otherPageItems('notes')).toEqual(['Site-wide']);
    expect((await scopeStoreService.load(KEYS)).page.notes).toEqual([]);
  });

  it('moves a site to-do to the page navigated to since, not the previous one', async () => {
    const todo = await scopeStoreService.addTodo('site', KEYS.site, 'Site-wide');
    await mount();
    kindTab('todos').click();
    await settle();
    await toOtherPage();

    document.getElementById(`todo-${todo.id}-menu`).querySelector('[data-action="move"]').click();
    await settle();

    expect(await otherPageItems('todos')).toEqual(['Site-wide']);
    expect((await scopeStoreService.load(KEYS)).page.todos).toEqual([]);
  });

  it('moves the selected site notes to the page navigated to since, not the previous one', async () => {
    const note = await scopeStoreService.addNote('site', KEYS.site, 'Site-wide');
    await mount();
    await toOtherPage();

    $('.note-list__select').click();
    $(`[data-note-id="${note.id}"] .note-item__select-box`).click();
    document.getElementById('selection-menu').querySelector('[data-action="move"]').click();
    await settle();

    expect(await otherPageItems('notes')).toEqual(['Site-wide']);
    expect((await scopeStoreService.load(KEYS)).page.notes).toEqual([]);
  });

  it('reloads the site\'s lists when navigating to another site', async () => {
    await scopeStoreService.addNote('site', KEYS.site, 'Site-wide');
    await scopeStoreService.addNote('site', 'example.org', 'Other site');
    await mount();
    tab('site').click();
    await settle();

    panel.fake.navigate('https://example.org/');
    await settle();
    expect(texts('.note-item__text')).toEqual(['Other site']);
  });

  it('explains when the page can\'t have notes', async () => {
    await mount();
    panel.fake.navigate('chrome://extensions');
    await settle();

    expect($('.page-unavailable').textContent).toContain('Notes aren\'t available on this page.');
    expect($('[role="tablist"]')).toBeFalsy();
    expect($('.note-composer')).toBeFalsy();
  });

  it('opens and closes the settings, moving focus with them', async () => {
    await mount();
    const toggle = () => $('.sidebar__settings-toggle');
    const tooltips = () => $$('a11y-tooltip[anchor="sidebar-settings-toggle"]');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(toggle().getAttribute('aria-label')).toBe('Settings');
    expect(tooltips().map((tooltip) => tooltip.textContent)).toEqual(['Settings']);

    toggle().click();
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(toggle().getAttribute('aria-label')).toBe('Back to notes');
    expect(tooltips().map((tooltip) => tooltip.textContent)).toEqual(['Back to notes']);
    expect($('#sidebar-settings .settings-panel')).toBeTruthy();
    expect($('[role="tablist"]')).toBeFalsy();
    expect(document.activeElement).toBe($('#settings-title'));

    toggle().click();
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(toggle().getAttribute('aria-label')).toBe('Settings');
    expect(tooltips().map((tooltip) => tooltip.textContent)).toEqual(['Settings']);
    expect($('[role="tablist"]')).toBeTruthy();
    expect(document.activeElement).toBe(toggle());
  });

  it('opens and closes the calendar, focus on today, and opens a to-do of another page from it', async () => {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    await scopeStoreService.addTodo('page', 'https://example.com/blog', 'Elsewhere', [], today);
    await mount();
    // The reminder lists it: out of the way first.
    $('.overdue-list__acknowledge')?.click();
    await settle();
    const toggle = () => $('.sidebar__calendar-toggle');
    expect(toggle().getAttribute('aria-label')).toBe('Calendar');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');

    toggle().click();
    await settle();
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(toggle().getAttribute('aria-label')).toBe('Back to notes');
    expect($('#sidebar-calendar .calendar-panel')).toBeTruthy();
    expect($('[role="tablist"]')).toBeFalsy();
    expect(document.activeElement).toBe($(`.month-grid__day[data-date="${today}"]`));
    expect(texts('.search-results__title')).toEqual(['Elsewhere']);

    toggle().click();
    expect($('.calendar-panel')).toBeFalsy();
    expect(document.activeElement).toBe(toggle());

    toggle().click();
    await settle();
    $('.search-results__result').click();
    await settle();
    expect(panel.fake.tabs.created).toEqual([{ url: 'https://example.com/blog', index: 1, openerTabId: 1 }]);
    expect($('.calendar-panel')).toBeFalsy();
    // Once the tab is on that page, the to-do is shown, as for a search result.
    expect(kindTab('todos').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement.closest('.todo-item').textContent).toContain('Elsewhere');
  });

  it('opens "Manage by site" from the settings, and goes back, moving focus with it', async () => {
    await scopeStoreService.addNote('page', KEYS.page, 'A note');
    await mount();
    $('.sidebar__settings-toggle').click();
    $('.settings-panel__toggle[data-section="manage"]').click();
    $('.settings-panel__manage-sites').click();
    expect(document.activeElement).toBe($('#site-manager-title'));
    expect($('.settings-panel')).toBeFalsy();
    expect($('.sidebar__settings-toggle').getAttribute('aria-label')).toBe('Back to notes');
    await settle();
    expect(texts('.site-row__name')).toEqual(['example.com (current)']);

    $('.site-manager__back').click();
    expect($('.site-manager')).toBeFalsy();
    expect($('#settings-section-manage').hidden).toBe(false);
    expect(document.activeElement).toBe($('.settings-panel__manage-sites'));

    $('.settings-panel__manage-sites').click();
    $('.sidebar__settings-toggle').click();
    expect($('.site-manager')).toBeFalsy();
    expect(texts('.note-item__text')).toEqual(['A note']);
    expect(document.activeElement).toBe($('.sidebar__settings-toggle'));
  });

  it('folds the settings\' sections again once Settings closes', async () => {
    await mount();
    const settingsToggle = () => $('.sidebar__settings-toggle');
    const openSections = () => $$('.settings-panel__toggle[aria-expanded="true"]').map((button) => button.dataset.section);
    settingsToggle().click();
    expect(openSections()).toEqual([]);
    $('.settings-panel__toggle[data-section="backup"]').click();
    $('.settings-panel__toggle[data-section="help"]').click();
    expect(openSections()).toEqual(['backup', 'help']);

    settingsToggle().click();
    settingsToggle().click();
    expect(openSections()).toEqual([]);
  });

  it('reloads the notes from the new storage area once switched', async () => {
    await scopeStoreService.addNote('page', KEYS.page, 'Travels along');
    await mount();
    $('.sidebar__settings-toggle').click();

    $('input[value="sync"]').checked = true;
    $('input[value="sync"]').dispatchEvent(new window.Event('change', { bubbles: true }));
    $('.settings-panel__confirm-apply').click();
    await settle();
    $('.sidebar__settings-toggle').click();

    expect(panel.fake.storage.sync.data.size).toBe(1);
    expect(texts('.note-item__text')).toEqual(['Travels along']);
  });

  it('shows the latest tab\'s content when an older load finishes last', async () => {
    await scopeStoreService.addNote('page', KEYS.page, 'Old page note');
    await scopeStoreService.addNote('page', 'https://other.org/x', 'New page note');
    await mount();

    const storage = panel.fake.storage.local;
    const realGet = storage.get.bind(storage);
    let releaseOld = null;
    const get = spyOn(storage, 'get').andCallFake((keys) => {
      if (!releaseOld && keys?.length === 4 && keys.includes(`notes:page:${KEYS.page}`)) {
        return new Promise((resolve) => { releaseOld = () => resolve(realGet(keys)); });
      }
      return realGet(keys);
    });

    panel.bus.emit('scope-content-changed', { keys: [`notes:page:${KEYS.page}`] });
    panel.fake.activateTab('https://other.org/x');
    await settle();
    releaseOld();
    await settle();
    get.restore();

    expect($('.scope-panel__location-text').textContent).toBe('other.org/x');
    expect(texts('.note-item__text')).toEqual(['New page note']);
  });

  it('keeps focus on a tab, or on the Settings toggle, through a reload from elsewhere', async () => {
    await mount();
    tab('site').click();
    tab('site').focus();
    await scopeStoreService.addNote('site', KEYS.site, 'From another window');
    await settle();
    expect(document.activeElement).toBe(tab('site'));

    $('.sidebar__settings-toggle').focus();
    await scopeStoreService.addNote('page', KEYS.page, 'Another one');
    await settle();
    expect(document.activeElement).toBe($('.sidebar__settings-toggle'));
  });

  it('lets an action\'s own focus request win over keeping focus', async () => {
    await mount();
    tab('page').focus();
    keydown(tab('page'), 'ArrowRight');
    expect(document.activeElement).toBe(tab('site'));
  });

  it('keeps a note edit through a tab switch and back, until it\'s saved', async () => {
    const note = await scopeStoreService.addNote('page', KEYS.page, 'Original');
    await mount();
    $(`[data-note-id="${note.id}"] .note-item__edit`).click();
    $('.note-editor__input').value = 'Half-edited';

    tab('site').click();
    tab('page').click();

    expect($('.note-editor__input').value).toBe('Half-edited');
    expect($('.note-editor__restored').textContent).toBe('Unsaved changes restored.');
    $('.note-editor button[type="submit"]').click();
    await settle();
    expect((await scopeStoreService.load(KEYS)).page.notes[0].text).toBe('Half-edited');

    // Saved: nothing restored any more.
    tab('site').click();
    tab('page').click();
    expect($('.note-editor')).toBeFalsy();
  });

  it('keeps a note edit and a to-do being written when the panel closes, for the next panel', async () => {
    const note = await scopeStoreService.addNote('page', KEYS.page, 'Original');
    await draftsService.init();
    await mount();
    $(`[data-note-id="${note.id}"] .note-item__edit`).click();
    $('.note-editor__input').value = 'Half-edited';
    typeInto($('.note-composer__input'), 'A new one');

    // Closing the panel destroys nothing: the editors hand their drafts over as it hides.
    await draftsService.saveAll();
    expect(JSON.parse(panel.fake.storage.session.data.get(`draft:edit:note:${note.id}`)).text).toBe('Half-edited');
    expect(panel.fake.storage.session.data.get(`draft:note:page:${KEYS.page}`)).toBe('A new one');
  });

  it('forgets a note edit that was cancelled, or left unchanged', async () => {
    const note = await scopeStoreService.addNote('page', KEYS.page, 'Original');
    await mount();
    $(`[data-note-id="${note.id}"] .note-item__edit`).click();
    $('.note-editor__input').value = 'Discarded';
    keydown($('.note-editor__input'), 'Escape');
    tab('site').click();
    tab('page').click();
    expect($('.note-editor')).toBeFalsy();

    $(`[data-note-id="${note.id}"] .note-item__edit`).click();
    tab('site').click();
    tab('page').click();
    expect($('.note-editor')).toBeFalsy();
  });

  it('keeps a note edit when another window saves that same note', async () => {
    const note = await scopeStoreService.addNote('page', KEYS.page, 'Original');
    await mount();
    $(`[data-note-id="${note.id}"] .note-item__edit`).click();
    $('.note-editor__input').value = 'Mine, unsaved';

    await scopeStoreService.update('notes', note, { text: 'Theirs' });
    await settle();

    expect($('.note-editor__input').value).toBe('Mine, unsaved');
  });

  it('keeps a to-do edit through a tab switch and back, until it\'s saved or cancelled', async () => {
    const todo = await scopeStoreService.addTodo('page', KEYS.page, 'Original');
    await mount();
    kindTab('todos').click();
    $(`[data-todo-id="${todo.id}"] .todo-item__edit`).click();
    $('.todo-editor__input').value = 'Half-edited';

    tab('site').click();
    tab('page').click();
    expect($('.todo-editor__input').value).toBe('Half-edited');
    expect($(`[data-todo-id="${todo.id}"] .todo-editor__restored`).textContent).toBe('Unsaved changes restored.');

    keydown($('.todo-editor__input'), 'Escape');
    tab('site').click();
    tab('page').click();
    expect($('.todo-editor__input')).toBeFalsy();
  });

  it('forgets a to-do edit once saved, or when nothing changed', async () => {
    const todo = await scopeStoreService.addTodo('page', KEYS.page, 'Original');
    await mount();
    kindTab('todos').click();
    $(`[data-todo-id="${todo.id}"] .todo-item__edit`).click();
    tab('site').click();
    tab('page').click();
    expect($('.todo-editor__input')).toBeFalsy();

    $(`[data-todo-id="${todo.id}"] .todo-item__edit`).click();
    $('.todo-editor__input').value = 'Saved';
    $(`[data-todo-id="${todo.id}"] button[type="submit"]`).click();
    await settle();
    tab('site').click();
    tab('page').click();
    expect($('.todo-editor__input')).toBeFalsy();
  });

  it('keeps the panel usable when loading fails, and says so', async () => {
    await scopeStoreService.addNote('page', KEYS.page, 'Shown before');
    await mount();
    const get = spyOn(panel.fake.storage.local, 'get').andCallFake(async () => { throw new Error('Extension context invalidated.'); });
    await scopeStoreService.addNote('site', KEYS.site, 'Triggers a reload').catch(() => {});
    panel.bus.emit('scope-content-changed', { keys: [`notes:page:${KEYS.page}`] });
    await settle();
    get.restore();

    expect(panel.toasts.at(-1).message).toBe('Couldn\'t load your notes. Extension context invalidated.');
    expect(texts('.note-item__text')).toEqual(['Shown before']);
  });

  it('shows empty lists when the very first load fails', async () => {
    const get = spyOn(panel.fake.storage.local, 'get').andCallFake(async () => { throw new Error('Nope.'); });
    await mount();
    get.restore();
    expect($('.note-list__empty')).toBeTruthy();
    kindTab('todos').click();
    expect($('.todo-composer__input')).toBeTruthy();
  });

  it('ignores a failed load that a newer one already replaced', async () => {
    await scopeStoreService.addNote('page', 'https://other.org/x', 'Newer tab');
    await mount();
    const storage = panel.fake.storage.local;
    const realGet = storage.get.bind(storage);
    let failOld = null;
    const get = spyOn(storage, 'get').andCallFake((keys) => {
      if (!failOld && keys?.includes(`notes:page:${KEYS.page}`)) {
        return new Promise((_, reject) => { failOld = () => reject(new Error('Too late.')); });
      }
      return realGet(keys);
    });

    panel.bus.emit('scope-content-changed', { keys: [`notes:page:${KEYS.page}`] });
    panel.fake.activateTab('https://other.org/x');
    await settle();
    failOld();
    await settle();
    get.restore();

    expect(panel.toasts.some((t) => t.message.includes('Too late.'))).toBe(false);
    expect(texts('.note-item__text')).toEqual(['Newer tab']);
  });

  it('keeps no draft for an unchanged edit of a note saved before checklists', async () => {
    panel.fake.storage.local.data.set(`notes:page:${KEYS.page}`, [
      { id: 'old', scope: 'page', key: KEYS.page, text: 'From before', createdAt: 1, updatedAt: 1 },
    ]);
    await mount();
    $('[data-note-id="old"] .note-item__edit').click();
    tab('site').click();
    tab('page').click();
    expect($('.note-editor')).toBeFalsy();
  });

  it('leaves nothing behind once destroyed, however it was used', async () => {
    await scopeStoreService.addNote('page', 'https://example.com/other', 'Elsewhere on the site');
    await scopeStoreService.addTodo('page', KEYS.page, 'First');
    await scopeStoreService.addTodo('page', KEYS.page, 'Second');
    const baseline = busListenerCounts();
    await mount();

    // Notes: write one. To-dos: add one, pick one up and put it back.
    typeInto($('.note-composer__input'), 'A note');
    keydown($('.note-composer__input'), 'Enter', { ctrlKey: true });
    await settle();
    kindTab('todos').click();
    typeInto($('.todo-composer__input'), 'Third');
    $('.todo-composer').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    $('.todo-item__handle').focus();
    keydown($('.todo-item__handle'), ' ');
    keydown($('.todo-item__handle'), 'Escape');
    // The site, its pages list, then Settings open and closed.
    tab('site').click();
    await settle();
    $('.site-pages__toggle').click();
    $('.sidebar__settings-toggle').click();
    await settle();
    $('.settings-panel__manage-sites').click();
    await settle();
    $('.site-manager__back').click();
    $('.sidebar__settings-toggle').click();
    await settle();

    sidebar.destroy();
    sidebar = null;
    await settle();
    expect(busListenerCounts()).toEqual(baseline);
  });
});
