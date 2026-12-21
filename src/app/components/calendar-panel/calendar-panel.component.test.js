import { CalendarPanelComponent } from '#root/dist/src/app/components/calendar-panel/calendar-panel.component.js';
import { addMonths } from '#root/dist/src/app/lib/calendar.js';
import { addDays, todayString } from '#root/dist/src/app/lib/due-dates.js';
import { scopeStoreService } from '#root/dist/src/app/services/scope-store/scope-store.service.js';
import { keydown, KEYS, settle, startPanel } from '../../testing/panel.js';

describe('CalendarPanelComponent', () => {
  let panel;
  let calendar;
  let opened;
  let closed;

  const today = () => todayString(Date.now());
  const cell = (date) => $(`.month-grid__day[data-date="${date}"]`);
  const texts = (selector) => $$(selector).map((el) => el.textContent.trim());
  const mount = async () => {
    const placeholder = document.getElementById('app').appendChild(document.createElement('div'));
    calendar = new CalendarPanelComponent(placeholder, {
      onOpen: (entry, background) => opened.push([entry.item.text, background]),
      onClose: () => closed++,
    });
    calendar.render();
    await settle();
  };

  beforeEach(async () => {
    panel = await startPanel();
    opened = [];
    closed = 0;
  });

  afterEach(async () => {
    calendar?.destroy();
    calendar = null;
    await panel.stop();
  });

  it('opens on today\'s month, today picked, and lists what\'s due today by place', async () => {
    await scopeStoreService.addTodo('page', KEYS.page, 'Call back', [], today());
    await scopeStoreService.addTodo('site', KEYS.site, 'Pay invoice', [], today());
    await scopeStoreService.addTodo('page', 'https://other.org/x', 'Elsewhere', [], today());
    await mount();
    expect($('.calendar-panel__month').textContent).toBe(new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(new Date()));
    expect(cell(today()).getAttribute('aria-selected')).toBe('true');
    expect(cell(today()).classList.contains('month-grid__day--today')).toBe(true);
    expect($('.search-results__count').textContent).toBe('3 to-dos due today');
    expect(texts('.search-results__heading')).toEqual(['This page', 'This site', 'other.org/x']);
  });

  it('marks the days with open to-dos, red once past, leaving done ones out', async () => {
    const past = addDays(today(), -1);
    const later = addDays(today(), 1);
    await scopeStoreService.addTodo('page', KEYS.page, 'Late', [], past);
    await scopeStoreService.addTodo('page', KEYS.page, 'Soon', [], later);
    const done = await scopeStoreService.addTodo('page', KEYS.page, 'Done', [], addDays(today(), 2));
    await scopeStoreService.update('todos', done, { done: true });
    await mount();
    // Yesterday or tomorrow may be in another month: shown with the keyboard.
    cell(today()).focus();
    keydown(document.activeElement, 'ArrowLeft');
    expect(cell(past).classList.contains('month-grid__day--overdue')).toBe(true);
    expect(cell(past).textContent).toContain('1 overdue to-do');
    keydown(document.activeElement, 'ArrowRight');
    keydown(document.activeElement, 'ArrowRight');
    expect(cell(later).classList.contains('month-grid__day--later')).toBe(true);
    expect(cell(later).textContent).toContain('1 to-do');
    keydown(document.activeElement, 'ArrowRight');
    expect(cell(addDays(today(), 2)).className).toBe('month-grid__day');
    expect($('.search-results__message').textContent).toContain('Nothing due ');
  });

  it('names yesterday, today and tomorrow, and dates the other days', async () => {
    await scopeStoreService.addTodo('page', KEYS.page, 'Late', [], addDays(today(), -1));
    await mount();
    const pick = (day) => {
      // The day may be in another month.
      if (!cell(day)) $(day < today() ? '.calendar-panel__prev' : '.calendar-panel__next').click();
      cell(day).click();
    };
    const fullDate = (day) => new Intl.DateTimeFormat('en', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(`${day}T12:00`));
    expect($('.search-results__message').textContent).toBe('Nothing due today.');
    pick(addDays(today(), -1));
    expect($('.search-results__count').textContent).toBe('1 to-do due yesterday');
    pick(addDays(today(), 1));
    expect($('.search-results__message').textContent).toBe('Nothing due tomorrow.');
    pick(addDays(today(), 2));
    expect($('.search-results__message').textContent).toBe(`Nothing due ${fullDate(addDays(today(), 2))}.`);
  });

  it('lists a picked day\'s to-dos, and opens one as a search result', async () => {
    const day = addDays(today(), 3);
    await scopeStoreService.addTodo('page', KEYS.page, 'Book hotel', [], day);
    await mount();
    // The day may be next month.
    if (!cell(day)) $('.calendar-panel__next').click();
    cell(day).click();
    expect(texts('.search-results__title')).toEqual(['Book hotel']);
    $('.search-results__result').click();
    expect(opened).toEqual([['Book hotel', false]]);
  });

  it('moves a month with its buttons, the title following, and back to today', async () => {
    await mount();
    const month = (date) => new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(new Date(`${date}T12:00`));
    $('.calendar-panel__next').click();
    expect($('.calendar-panel__month').textContent).toBe(month(addMonths(today(), 1)));
    expect(cell(addMonths(today(), 1)).getAttribute('aria-selected')).toBe('true');
    $('.calendar-panel__prev').click();
    $('.calendar-panel__prev').click();
    expect($('.calendar-panel__month').textContent).toBe(month(addMonths(today(), -1)));
    $('.calendar-panel__today').click();
    expect(document.activeElement).toBe(cell(today()));
    expect($('.calendar-panel__month').textContent).toBe(month(today()));
  });

  it('follows changes, and closes with Escape', async () => {
    await mount();
    expect($('.search-results__message')).toBeTruthy();
    await scopeStoreService.addTodo('page', KEYS.page, 'New one', [], today());
    await settle();
    expect(texts('.search-results__title')).toEqual(['New one']);
    expect(cell(today()).textContent).toContain('1 to-do');

    keydown(cell(today()), 'Escape');
    expect(closed).toBe(1);
  });
});
