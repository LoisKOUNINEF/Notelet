import { SidebarComponent } from '#root/dist/src/app/components/sidebar/sidebar.component.js';
import { scopeStoreService } from '#root/dist/src/app/services/scope-store/scope-store.service.js';
import { settingsService } from '#root/dist/src/app/services/settings/settings.service.js';
import { formatDue } from '#root/dist/src/app/lib/todo-due.js';
import { addDays, todayString } from '#root/dist/src/app/lib/due-dates.js';
import { KEYS, keydown, settle, spoken, startPanel } from '../../testing/panel.js';

// The search screen, opened from the sidebar's header as the user does.
describe('SearchPanelComponent', () => {
  let panel;
  let sidebar;

  const field = () => $('#search-input');
  const reach = () => $('.search-panel__reach-select');
  const titles = () => $$('.search-results__title').map((title) => title.textContent);
  const headings = () => $$('.search-results__heading').map((heading) => heading.textContent);
  const message = () => $('.search-results__message')?.textContent;

  const mount = async (options) => {
    panel = await startPanel(options);
    sidebar = new SidebarComponent('#app');
    sidebar.render();
    await settle();
  };
  const open = async () => {
    $('.sidebar__search-toggle').click();
    await settle();
  };
  // Typed, then the frame the search waits for.
  const type = (text) => {
    field().value = text;
    field().dispatchEvent(new window.Event('input', { bubbles: true }));
    advanceTimersByTime(20);
  };

  beforeEach(() => useFakeTimers());

  afterEach(async () => {
    useRealTimers();
    sidebar?.destroy();
    sidebar = null;
    await panel.stop();
  });

  it('opens from the header on its field, with its filters at their defaults, and closes back to the notes', async () => {
    await mount();
    await open();
    expect(document.activeElement).toBe(field());
    expect($('.sidebar__search-toggle').getAttribute('aria-expanded')).toBe('true');
    expect($('.sidebar__search-toggle').getAttribute('aria-label')).toBe('Back to notes');
    expect($$('.search-panel__kind').map((box) => box.checked)).toEqual([true, true]);
    expect(reach().value).toBe('here');
    expect($$('.search-panel__reach-select option').map((option) => option.textContent)).toEqual(['This page and site', 'This whole site', 'All sites']);
    expect(message()).toBe('Type a word or two to find notes and to-dos.');
    expect($('.scope-panel')).toBeFalsy();

    keydown(field(), 'Escape');
    await settle();
    expect($('.search-panel')).toBeFalsy();
    expect($('.scope-panel')).toBeTruthy();
    expect(document.activeElement).toBe($('.sidebar__search-toggle'));
  });

  it('shows matches grouped by place while typing, marked, the field kept with its caret', async () => {
    await mount();
    await scopeStoreService.addNote('page', KEYS.page, 'Buy <b>milk</b> and bread');
    await scopeStoreService.addNote('site', KEYS.site, 'Milk prices');
    await scopeStoreService.addNote('page', 'https://example.com/blog', 'Milk on the blog');
    await open();
    const input = field();
    type('milk');
    expect(field()).toBe(input);
    expect(document.activeElement).toBe(input);
    expect($('.search-results__count').textContent).toBe('2 results');
    expect(headings()).toEqual(['This page', 'This site']);
    // Typed markup stays text; the match is marked.
    expect($('.search-results__title').innerHTML).toBe('Buy &lt;b&gt;<mark>milk</mark>&lt;/b&gt; and bread');
    expect($$('.search-results__meta')[0].textContent).toBe('Note · now');
  });

  it('announces the count once typing pauses', async () => {
    await mount();
    await scopeStoreService.addNote('page', KEYS.page, 'Milk');
    await open();
    type('mil');
    // Not while typing: once it pauses.
    advanceTimersByTime(400);
    type('milk');
    advanceTimersByTime(500);
    expect(await spoken()).toBe('1 result');
  });

  it('announces the results already shown, without searching again', async () => {
    await mount();
    await scopeStoreService.addNote('page', KEYS.page, 'Milk');
    await open();
    type('milk');
    const shown = $$('.search-results__result');
    // A search reads the time once (what's overdue, how long ago): none runs for the announcement.
    const now = spyOn(Date, 'now');
    advanceTimersByTime(500);
    expect(now.callCount).toBe(0);
    now.restore();
    expect(await spoken()).toBe('1 result');
    expect($$('.search-results__result')).toEqual(shown);
  });

  it('says so when nothing matches, and searches wider on request, one reach at a time', async () => {
    await mount();
    await scopeStoreService.addNote('page', 'https://example.com/blog', 'Milk on the blog');
    await scopeStoreService.addNote('page', 'https://other.org/a', 'Milk elsewhere');
    await open();
    type('milk');
    expect(message()).toBe('No matches.');
    $('.search-results__wider').click();
    await settle();
    expect(reach().value).toBe('site');
    expect(titles()).toEqual(['Milk on the blog']);
    expect(headings()).toEqual(['/blog']);
    reach().value = 'all';
    reach().dispatchEvent(new window.Event('change', { bubbles: true }));
    expect(titles()).toEqual(['Milk on the blog', 'Milk elsewhere']);
    expect(headings()).toEqual(['/blog', 'other.org/a']);
  });

  it('leaves out notes or to-dos, and asks for one when both are left out', async () => {
    await mount();
    await scopeStoreService.addNote('page', KEYS.page, 'Milk note');
    await scopeStoreService.addTodo('page', KEYS.page, 'Milk to-do');
    await open();
    type('milk');
    const label = () => $('.search-panel__label-text').textContent;
    expect(label()).toBe('Find in notes and to-dos');
    const [notes, todos] = $$('.search-panel__kind');
    notes.click();
    expect(titles()).toEqual(['Milk to-do']);
    expect(label()).toBe('Find in to-dos');
    const kinds = () => $('.search-panel__kinds');
    const error = () => $('.search-panel').hasAttribute('data-no-kind');
    expect(error()).toBe(false);
    todos.click();
    // The label asks for one, as an error, and describes the checkboxes; the results say nothing.
    expect(label()).toBe('Pick notes, to-dos or both');
    expect(error()).toBe(true);
    expect(document.getElementById(kinds().getAttribute('aria-describedby')).textContent).toBe('Pick notes, to-dos or both');
    expect(message()).toBeUndefined();
    expect($('.search-results__result')).toBeFalsy();
    notes.click();
    expect(label()).toBe('Find in notes');
    expect(error()).toBe(false);
    expect(kinds().hasAttribute('aria-describedby')).toBe(false);
  });

  it('lists open to-dos by due date with nothing typed, earliest first, their date in the meta line', async () => {
    await mount();
    const today = todayString(Date.now());
    await scopeStoreService.addTodo('page', KEYS.page, 'Later', [], addDays(today, 9));
    await scopeStoreService.addTodo('page', KEYS.page, 'Late', [], addDays(today, -2));
    await scopeStoreService.addTodo('page', KEYS.page, 'Undated');
    await scopeStoreService.addNote('page', KEYS.page, 'A note');
    await open();
    const due = () => $('.search-panel__due-select');
    expect($$('.search-panel__due-select option').map((option) => option.textContent)).toEqual(['Any', 'Overdue', 'Due soon', 'Has a date']);
    expect(due().value).toBe('any');

    due().value = 'dated';
    due().dispatchEvent(new window.Event('change', { bubbles: true }));
    expect(titles()).toEqual(['Late', 'Later']);
    expect($('.search-results__meta').textContent).toBe(`To-do · now · Overdue since ${formatDue(addDays(today, -2))}`);
    due().value = 'overdue';
    due().dispatchEvent(new window.Event('change', { bubbles: true }));
    expect(titles()).toEqual(['Late']);

    // Only for to-dos: unavailable, and back to "Any", while they're left out.
    $$('.search-panel__kind')[1].click();
    expect(due().disabled).toBe(true);
    expect(due().value).toBe('any');
    expect(message()).toBe('Type a word or two to find notes and to-dos.');
  });

  it('clears the field on Escape, then closes', async () => {
    await mount();
    await open();
    type('milk');
    keydown(field(), 'Escape');
    expect(field().value).toBe('');
    expect($('.search-panel')).toBeTruthy();
    keydown(field(), 'Escape');
    await settle();
    expect($('.search-panel')).toBeFalsy();
  });

  it('runs the search again when notes change meanwhile', async () => {
    await mount();
    await open();
    type('milk');
    expect(message()).toBe('No matches.');
    await scopeStoreService.addNote('page', KEYS.page, 'Milk');
    await settle();
    expect(titles()).toEqual(['Milk']);
  });

  it('moves to the results with ↓, and shows the next ones with "Show more"', async () => {
    await mount();
    for (let i = 0; i < 52; i++) await scopeStoreService.addNote('page', KEYS.page, `Milk ${i}`);
    await open();
    type('milk');
    expect(titles().length).toBe(50);
    keydown(field(), 'ArrowDown');
    expect(document.activeElement).toBe($('.search-results__result'));
    $('.search-results__more').click();
    expect(titles().length).toBe(52);
    expect(document.activeElement).toBe($('.search-results__result[data-index="50"]'));
    expect($('.search-results__more')).toBeFalsy();
  });

  it('searches all sites on a page that can\'t have notes', async () => {
    await mount({ url: 'chrome://extensions/' });
    await scopeStoreService.addNote('page', 'https://other.org/a', 'Milk elsewhere');
    await open();
    expect(reach().value).toBe('all');
    expect($$('.search-panel__reach-select option').map((option) => option.disabled)).toEqual([true, true, false]);
    type('milk');
    expect(titles()).toEqual(['Milk elsewhere']);
    expect($('.search-results__wider')).toBeFalsy();
  });

  it('opens with "/", unless it\'s typed in a field, and "/" again goes back to its field', async () => {
    await mount();
    $('.note-composer__input').focus();
    keydown($('.note-composer__input'), '/');
    expect($('.search-panel')).toBeFalsy();
    $('.sidebar__search-toggle').focus();
    keydown($('.sidebar__search-toggle'), '/');
    await settle();
    expect(document.activeElement).toBe(field());
    reach().focus();
    keydown(reach(), '/');
    expect(document.activeElement).toBe(reach());
    $('.search-results').querySelector('p').setAttribute('tabindex', '-1');
    $('.search-results p').focus();
    keydown($('.search-results p'), '/');
    expect(document.activeElement).toBe(field());
  });

  it('gives way to Settings, and Settings to it', async () => {
    await mount();
    await open();
    $('.sidebar__settings-toggle').click();
    await settle();
    expect($('.search-panel')).toBeFalsy();
    expect($('.settings-panel')).toBeTruthy();
    expect($('.sidebar__search-toggle').getAttribute('aria-label')).toBe('Search');
    await open();
    expect($('.settings-panel')).toBeFalsy();
    expect(document.activeElement).toBe(field());
  });

  it('follows the active tab: "This page and site" are the new page\'s', async () => {
    await mount();
    await scopeStoreService.addNote('page', 'https://example.com/blog', 'Milk on the blog');
    await open();
    type('milk');
    expect(message()).toBe('No matches.');
    panel.fake.activateTab('https://example.com/blog');
    await settle();
    await settle();
    expect(titles()).toEqual(['Milk on the blog']);
    expect(headings()).toEqual(['This page']);
    expect(document.activeElement).toBe(field());
  });

  describe('opening a result', () => {
    // A nested suite gets no outer hooks: its own.
    beforeEach(() => useFakeTimers());

    afterEach(async () => {
      useRealTimers();
      sidebar?.destroy();
      sidebar = null;
      await panel.stop();
    });

    it('here: shows its tab and kind, the focus on it, highlighted for a moment', async () => {
      await mount();
      const note = await scopeStoreService.addNote('site', KEYS.site, 'Milk prices');
      await open();
      type('milk');
      keydown(field(), 'Enter');
      await settle();
      expect($('.search-panel')).toBeFalsy();
      expect($('#scope-tab-site').getAttribute('aria-selected')).toBe('true');
      expect(document.activeElement).toBe($(`[data-note-id="${note.id}"] .note-item__edit`));
      expect($(`[data-note-id="${note.id}"]`).classList.contains('item-revealed')).toBe(true);
      advanceTimersByTime(2000);
      expect($(`[data-note-id="${note.id}"]`).classList.contains('item-revealed')).toBe(false);
    });

    it('here: switches to To-dos, and unfolds "Done" for a done to-do', async () => {
      await mount({ settings: { doneExpanded: false } });
      const todo = await scopeStoreService.addTodo('page', KEYS.page, 'Milk');
      await scopeStoreService.update('todos', todo, { done: true, doneAt: 2 });
      await open();
      type('milk');
      expect($$('.search-results__meta')[0].textContent).toBe('To-do · Done · now');
      $('.search-results__result').click();
      await settle();
      expect(settingsService.doneExpanded).toBe(true);
      expect($('#kind-tab-todos').getAttribute('aria-selected')).toBe('true');
      expect(document.activeElement).toBe($(`[data-todo-id="${todo.id}"] .todo-item__undone`));
    });

    it('elsewhere: opens its page in a new tab beside this one, then shows it once the panel follows', async () => {
      await mount();
      const note = await scopeStoreService.addNote('page', 'https://example.com/blog', 'Milk on the blog');
      await open();
      reach().value = 'site';
      reach().dispatchEvent(new window.Event('change', { bubbles: true }));
      type('milk');
      $('.search-results__result').click();
      await settle();
      await settle();
      expect(panel.fake.tabs.created.map((created) => created.url)).toEqual(['https://example.com/blog']);
      expect($('.scope-panel__location-text').textContent).toBe('example.com/blog');
      expect(document.activeElement).toBe($(`[data-note-id="${note.id}"] .note-item__edit`));
    });

    it('elsewhere, for a site: opens its home page', async () => {
      await mount();
      await scopeStoreService.addNote('site', 'other.org', 'Milk on another site');
      await open();
      reach().value = 'all';
      reach().dispatchEvent(new window.Event('change', { bubbles: true }));
      type('milk');
      $('.search-results__result').click();
      await settle();
      expect(panel.fake.tabs.created.map((created) => created.url)).toEqual(['https://other.org/']);
    });

    it('drops a reveal that never lands, after a while', async () => {
      await mount();
      await scopeStoreService.addNote('page', 'https://example.com/blog', 'Milk on the blog');
      const later = await scopeStoreService.addNote('page', 'https://example.com/blog', 'Another');
      // The navigation is held: the tab stays where it is.
      spyOn(panel.fake, 'navigate').andCallFake(() => undefined);
      await open();
      reach().value = 'site';
      reach().dispatchEvent(new window.Event('change', { bubbles: true }));
      type('milk');
      $('.search-results__result').click();
      await settle();
      advanceTimersByTime(16_000);
      panel.fake.activateTab('https://example.com/blog');
      await settle();
      await settle();
      expect(document.activeElement === $(`[data-note-id="${later.id}"] .note-item__edit`)).toBe(false);
      expect($('.item-revealed')).toBeFalsy();
    });

    it('with Ctrl/⌘ or a middle click: in a new tab behind this one, the search staying open', async () => {
      await mount();
      await scopeStoreService.addNote('page', 'https://other.org/a', 'Milk elsewhere');
      await open();
      reach().value = 'all';
      reach().dispatchEvent(new window.Event('change', { bubbles: true }));
      type('milk');
      $('.search-results__result').dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
      await settle();
      expect(await spoken()).toBe('other.org/a opened in a new tab.');
      $('.search-results__result').dispatchEvent(new window.MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }));
      await settle();
      expect(panel.fake.tabs.created).toEqual([{ url: 'https://other.org/a', active: false }, { url: 'https://other.org/a', active: false }]);
      expect(panel.fake.tabs.updated).toEqual([]);
      expect($('.search-panel')).toBeTruthy();
    });
  });
});
