import { dueClasses, dueView } from '#root/dist/src/app/components/todo-item/todo-due-badge.js';
import { installFakeChrome, uninstallFakeChrome } from '../../testing/fake-chrome.js';

// Local noon, 2026-12-16: "today".
const NOW = new Date(2026, 11, 16, 12).getTime();
const todo = (due, done = false) => ({ id: 't', text: 'T', done, ...(due ? { due } : {}) });

describe('todo-due-badge', () => {
  beforeEach(() => installFakeChrome());
  afterEach(() => uninstallFakeChrome());

  it('shows nothing without a date, or once done', () => {
    expect(dueView(todo(), NOW)).toBe(null);
    expect(dueView(todo('2026-12-01', true), NOW)).toBe(null);
    expect(dueClasses(null)).toEqual([]);
  });

  it('marks an overdue to-do, and one due today, on the left edge too', () => {
    const overdue = dueView(todo('2026-12-15'), NOW);
    expect([overdue.state, overdue.today]).toEqual(['overdue', false]);
    expect(dueClasses(overdue)).toEqual(['todo-item--overdue']);
    const today = dueView(todo('2026-12-16'), NOW);
    expect([today.state, today.today, today.label]).toEqual(['soon', true, 'Due today']);
    expect(dueClasses(today)).toEqual(['todo-item--due-today']);
  });

  it('tells tomorrow and later dates apart, with no mark on the edge', () => {
    const tomorrow = dueView(todo('2026-12-17'), NOW);
    expect([tomorrow.state, tomorrow.today, tomorrow.label]).toEqual(['soon', false, 'Due tomorrow']);
    expect(dueView(todo('2026-12-30'), NOW).state).toBe('upcoming');
    expect(dueClasses(tomorrow)).toEqual([]);
  });
});
