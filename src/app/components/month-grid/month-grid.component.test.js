import { MonthGridComponent } from '#root/dist/src/app/components/month-grid/month-grid.component.js';
import { weekStartOf } from '#root/dist/src/app/lib/calendar.js';
import { installFakeChrome, uninstallFakeChrome } from '../../testing/fake-chrome.js';
import { keydown } from '../../testing/panel.js';

describe('MonthGridComponent', () => {
  let grid;
  let picked;
  let now;

  const cell = (date) => $(`.month-grid__day[data-date="${date}"]`);
  const mount = (selected = '2026-12-16') => {
    const placeholder = document.getElementById('app').appendChild(document.createElement('div'));
    grid = new MonthGridComponent(placeholder, {
      selected,
      labelledBy: 'month-title',
      describe: (date) => (date === '2026-12-03' ? { mark: 'overdue', detail: '2 overdue to-dos' } : date === '2026-12-24' ? { mark: 'later', detail: '1 to-do' } : { mark: null, detail: '' }),
      onSelect: (date) => picked.push(date),
    });
    grid.render();
  };

  beforeEach(() => {
    installFakeChrome();
    picked = [];
    // "Today" is 2026-12-16, noon.
    now = spyOn(Date, 'now').andReturn(new Date(2026, 11, 16, 12).getTime());
    mount();
  });

  afterEach(() => {
    now.restore();
    grid.destroy();
    document.getElementById('app').innerHTML = '';
    uninstallFakeChrome();
  });

  it('is a grid named by the month\'s title, a week of headers, the month\'s days only', () => {
    expect($('.month-grid__table').getAttribute('role')).toBe('grid');
    expect($('.month-grid__table').getAttribute('aria-labelledby')).toBe('month-title');
    const headers = $$('.month-grid__weekday');
    expect(headers.length).toBe(7);
    expect(headers[0].getAttribute('abbr')).toBe(weekStartOf('en') === 7 ? 'Sunday' : 'Monday');
    expect($$('.month-grid__day').length).toBe(31);
  });

  it('lets only the picked day take the focus, marks today, and says what each day holds', () => {
    expect($$('.month-grid__day[tabindex="0"]')).toEqual([cell('2026-12-16')]);
    expect(cell('2026-12-16').getAttribute('aria-selected')).toBe('true');
    expect(cell('2026-12-16').getAttribute('aria-current')).toBe('date');
    expect(cell('2026-12-17').getAttribute('aria-current')).toBe('false');
    expect(cell('2026-12-03').classList.contains('month-grid__day--overdue')).toBe(true);
    expect(cell('2026-12-03').textContent).toContain('Thursday, December 3, 2026, 2 overdue to-dos');
    expect(cell('2026-12-24').classList.contains('month-grid__day--later')).toBe(true);
    expect(cell('2026-12-05').className).toBe('month-grid__day');
  });

  it('moves (and picks) with the arrows, Home and End, in place within the month', () => {
    grid.focus();
    const before = cell('2026-12-17');
    keydown(document.activeElement, 'ArrowRight');
    expect(document.activeElement).toBe(before);
    expect(before.getAttribute('aria-selected')).toBe('true');
    expect(cell('2026-12-16').getAttribute('tabindex')).toBe('-1');
    keydown(document.activeElement, 'ArrowDown');
    expect(document.activeElement).toBe(cell('2026-12-24'));
    keydown(document.activeElement, 'ArrowUp');
    keydown(document.activeElement, 'ArrowLeft');
    expect(document.activeElement).toBe(cell('2026-12-16'));
    keydown(document.activeElement, 'End');
    expect(grid.selected).toBe(weekStartOf('en') === 7 ? '2026-12-19' : '2026-12-20');
    keydown(document.activeElement, 'Home');
    expect(grid.selected).toBe(weekStartOf('en') === 7 ? '2026-12-13' : '2026-12-14');
    expect(picked.length).toBe(6);
  });

  it('moves a month with Page Up/Down and a year with Shift, rendering that month', () => {
    grid.focus();
    keydown(document.activeElement, 'PageDown');
    expect(grid.selected).toBe('2027-01-16');
    expect(document.activeElement).toBe(cell('2027-01-16'));
    expect(cell('2026-12-16')).toBeFalsy();
    keydown(document.activeElement, 'PageUp', { shiftKey: true });
    expect(grid.selected).toBe('2026-01-16');
    // Crossing a month with the arrows renders it too.
    grid.select('2026-01-31', { focus: true });
    keydown(document.activeElement, 'ArrowRight');
    expect(document.activeElement).toBe(cell('2026-02-01'));
    expect(picked.at(-1)).toBe('2026-02-01');
  });

  it('does nothing more for the day already picked than focus it', () => {
    grid.select('2026-12-16');
    expect(picked).toEqual([]);
    grid.select('2026-12-16', { focus: true });
    expect(picked).toEqual([]);
    expect(document.activeElement).toBe(cell('2026-12-16'));
  });

  it('picks a day clicked, and another one from outside without taking the focus', () => {
    cell('2026-12-24').click();
    expect(picked).toEqual(['2026-12-24']);
    expect(document.activeElement).toBe(cell('2026-12-24'));
    document.activeElement.blur();
    grid.select('2027-03-31');
    expect(cell('2027-03-31').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).not.toBe(cell('2027-03-31'));
  });
});
