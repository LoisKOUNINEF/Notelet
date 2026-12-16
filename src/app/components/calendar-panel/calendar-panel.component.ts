import {
  Component,
  html,
  plural,
  translate,
} from '../../../core/index.js';
import { announce } from 'a11y-elements/core';
import { addMonths, monthOf } from '../../lib/calendar.js';
import { dateOf, todayString } from '../../lib/due-dates.js';
import { failureMessage } from '../../lib/errors.js';
import { uiLocale } from '../../lib/pipes.js';
import { prepareEntries, search, type ISearchEntry } from '../../lib/search.js';
import { resultGroups } from '../../lib/search-view.js';
import { activeTabService } from '../../services/active-tab/active-tab.service.js';
import { notifierService } from '../../services/notifier/notifier.service.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { MonthGridComponent, type IDayInfo } from '../month-grid/month-grid.component.js';
import { SearchResultsComponent, type ISearchResultsView } from '../search-results/search-results.component.js';

export interface ICalendarPanelOptions {
  // A to-do picked: as a search result (see SidebarComponent.openResult).
  onOpen: (entry: ISearchEntry, background: boolean) => void;
  // Escape: back to the notes.
  onClose: () => void;
}

interface ICalendarPanelView {
  // The month shown ("December 2026").
  month: string;
}

// @ts-ignore : variable(s) used in HTML template
const templateFn = ({ month }: ICalendarPanelView) => html`__TEMPLATE_PLACEHOLDER__`;

// Where the focus goes when it opens: the picked day (today).
export const CALENDAR_DAY = '.month-grid__day[tabindex="0"]';

// Every to-do of a day: the results aren't paged.
const DAY_LIMIT = 1000;

/**
 * The calendar screen: a month (MonthGridComponent), each day with open to-dos due then dotted (red
 * once past, yellow today), and under it the picked day's to-dos grouped by page and site, as
 * search results: opening one goes to its page and shows it. Opens on today. Every to-do is read
 * when it opens and again when they change; done ones are left out.
 */
export class CalendarPanelComponent extends Component<HTMLElement, ICalendarPanelView> {
  private readonly _options: ICalendarPanelOptions;
  private _entries: ISearchEntry[] = [];
  // Open to-dos per due date.
  private _counts = new Map<string, number>();
  private _day = todayString(Date.now());
  private _grid: MonthGridComponent | null = null;
  private _results: SearchResultsComponent | null = null;
  private _shown: ISearchEntry[] = [];
  private _loadId = 0;

  constructor(mountTarget: HTMLElement, options: ICalendarPanelOptions) {
    super({ templateFn, mountTarget, config: { month: monthTitle(todayString(Date.now())) } });
    this._options = options;
    this.listen('scope-content-changed', () => void this.load());
    this.listen('storage-area-changed', () => void this.load());
    // "This page" and "This site" headings follow the active tab.
    this.listen('active-scope-changed', () => this.showDay());
    // Midnight: today moves, and its to-dos become overdue.
    this.listen('minute-tick', () => {
      const today = todayString(Date.now());
      if (today === this._day) return;
      this._day = today;
      this._grid?.refresh();
      this.showDay();
    });
    void this.load();
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    return [
      {
        selector: 'month-grid',
        factory: (el) => (this._grid = new MonthGridComponent(el, {
          selected: this._day,
          labelledBy: 'calendar-month',
          describe: (date) => this.describe(date),
          onSelect: (date) => this.onSelect(date),
        })),
        keep: 'grid',
      },
      {
        selector: 'day-results',
        factory: (el) => (this._results = new SearchResultsComponent(el, this.dayView(), {
          onOpen: (index, background) => {
            const entry = this._shown[index];
            if (entry) this._options.onOpen(entry, background);
          },
          onMore: () => {},
          onWider: () => {},
        })),
        keep: 'results',
      },
    ];
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    const onKeydown = (event: Event): void => {
      const key = event as KeyboardEvent;
      if (key.key !== 'Escape' || key.defaultPrevented) return;
      key.preventDefault();
      this._options.onClose();
    };
    this.element.addEventListener('keydown', onKeydown);
    this.eventListeners.push([this.element, 'keydown', onKeydown]);
  }

  // @ts-ignore : function used in HTML template
  // Previous / next month: the same day there (or its last), the focus left on the button.
  private _move(months: string): void {
    const grid = this._grid;
    if (grid) grid.select(addMonths(grid.selected, Number(months)));
  }

  // @ts-ignore : function used in HTML template
  private _today(): void {
    this._grid?.select(todayString(Date.now()), { focus: true });
  }

  private async load(): Promise<void> {
    const loadId = ++this._loadId;
    let entries: ISearchEntry[];
    try {
      entries = prepareEntries(await scopeStoreService.listEverything());
    } catch (error) {
      if (loadId !== this._loadId || this.isDestroyed) return;
      notifierService.error(failureMessage(translate('error_calendar_load'), error));
      return;
    }
    if (loadId !== this._loadId || this.isDestroyed) return;
    this._entries = entries;
    this._counts = new Map();
    for (const entry of entries) {
      if (entry.kind !== 'todos' || entry.done || !entry.due) continue;
      this._counts.set(entry.due, (this._counts.get(entry.due) ?? 0) + 1);
    }
    this._grid?.refresh();
    this.showDay();
  }

  // A day's dot and what it says: "3 to-dos", "1 overdue to-do".
  private describe(date: string): IDayInfo {
    const count = this._counts.get(date) ?? 0;
    if (count === 0) return { mark: null, detail: '' };
    const overdue = date < this._day;
    return {
      mark: overdue ? 'overdue' : date === this._day ? 'today' : 'later',
      detail: plural(overdue ? 'calendar_day_overdue' : 'calendar_day_todos', count),
    };
  }

  // Another day picked: its to-dos; another month, its title (said once it's shown).
  private onSelect(date: string): void {
    const title = this.element.querySelector('.calendar-panel__month');
    const month = monthTitle(date);
    if (title && title.textContent !== month) {
      title.textContent = month;
      announce(month);
    }
    this.showDay();
  }

  private showDay(): void {
    if (this.isDestroyed) return;
    this._results?.show(this.dayView());
  }

  private dayView(): ISearchResultsView {
    const date = this._grid?.selected ?? this._day;
    const now = Date.now();
    const day = dayName(date);
    const outcome = search(this._entries, '', {
      notes: false,
      todos: true,
      reach: 'all',
      keys: activeTabService.keys,
      limit: DAY_LIMIT,
      dueOn: date,
      now,
    });
    if (!outcome.total) {
      this._shown = [];
      return { state: 'message', message: translate('calendar_day_empty', day), wider: null, count: '', groups: [], more: false };
    }
    const { shown, groups } = resultGroups(outcome, [], now);
    this._shown = shown;
    return { state: 'results', message: '', wider: null, count: plural('calendar_day_count', outcome.total, day), groups, more: false };
  }
}

// "December 2026", in the panel's language.
function monthTitle(date: string): string {
  return new Intl.DateTimeFormat(uiLocale(), { month: 'long', year: 'numeric' }).format(dateOf(`${monthOf(date)}-01`));
}

// "Wednesday, December 16, 2026".
function dayName(date: string): string {
  return new Intl.DateTimeFormat(uiLocale(), { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(dateOf(date));
}
