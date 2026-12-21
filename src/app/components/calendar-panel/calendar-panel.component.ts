import {
  Component,
  html,
  plural,
  translate,
} from '../../../core/index.js';
import { announce } from 'a11y-elements/core';
import { addMonths, monthOf } from '../../lib/calendar.js';
import { dateOf, nearDay, todayString, type NearDay } from '../../lib/due-dates.js';
import { uiLocale } from '../../lib/i18n.js';
import { search, type ISearchEntry } from '../../lib/search.js';
import { resultGroups, type ISearchResultsView } from '../../lib/search-view.js';
import { watchEntries } from '../../lib/ui/watch-stored.js';
import { activeTabService } from '../../services/active-tab/active-tab.service.js';
import { MonthGridComponent, calendarFormats, type IDayInfo } from '../month-grid/month-grid.component.js';
import { SearchResultsComponent } from '../search-results/search-results.component.js';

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

const templateFn = ({ month }: ICalendarPanelView) => html`__TEMPLATE_PLACEHOLDER__`;

// Where the focus goes when it opens: the picked day (today).
export const CALENDAR_DAY = '.month-grid__day[tabindex="0"]';

// Every to-do of a day: the results aren't paged.
const DAY_LIMIT = 1000;


// The picked day's to-dos as shown, and the entries they list in order: what a result's index points to.
interface IDayResults {
  view: ISearchResultsView;
  shown: ISearchEntry[];
}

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
  // Today's date: what's overdue, and where the calendar opens.
  private _today = todayString(Date.now());
  private _grid: MonthGridComponent | null = null;
  private _results: SearchResultsComponent | null = null;
  private _shown: ISearchEntry[] = [];

  constructor(mountTarget: HTMLElement, options: ICalendarPanelOptions) {
    super({ templateFn, mountTarget, config: { month: monthTitle(todayString(Date.now())) } });
    this._options = options;
    // "This page" and "This site" headings follow the active tab.
    this.listen('active-scope-changed', () => this.showDay());
    // Midnight: today moves, and its to-dos become overdue.
    this.listen('minute-tick', () => {
      const today = todayString(Date.now());
      if (today === this._today) return;
      this._today = today;
      this._grid?.refresh();
      this.showDay();
    });
    watchEntries({
      listen: (event, callback) => this.listen(event, callback),
      isDestroyed: () => this.isDestroyed,
      failure: 'error_calendar_load',
      onLoad: (entries) => this.setEntries(entries),
    });
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    return [
      {
        selector: 'month-grid',
        factory: (el) => (this._grid = new MonthGridComponent(el, {
          selected: this._today,
          labelledBy: 'calendar-month',
          describe: (date) => this.describe(date),
          onSelect: (date) => this.onSelect(date),
        })),
        keep: 'grid',
      },
      {
        selector: 'day-results',
        // Created with the day it shows: its results are what an index points to.
        factory: (el) => {
          const { view, shown } = this.dayResults();
          this._shown = shown;
          return (this._results = new SearchResultsComponent(el, view, {
            onOpen: (index, background) => {
              const entry = this._shown[index];
              if (entry) this._options.onOpen(entry, background);
            },
          }));
        },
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

  // Previous / next month: the same day there (or its last), the focus left on the button.
  protected _move(months: string): void {
    const grid = this._grid;
    if (grid) grid.select(addMonths(grid.selected, Number(months)));
  }

  protected _goToToday(): void {
    this._grid?.select(todayString(Date.now()), { focus: true });
  }

  private setEntries(entries: ISearchEntry[]): void {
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
    const overdue = date < this._today;
    return {
      mark: overdue ? 'overdue' : date === this._today ? 'today' : 'later',
      detail: plural(overdue ? 'calendar_day_overdue' : 'calendar_day_todos', count),
    };
  }

  // Another day picked: its to-dos; another month, its title (said once it's shown).
  private onSelect(date: string): void {
    const title = this.element.querySelector('.calendar-panel__month');
    const month = monthTitle(date);
    if (month !== this.config.month) {
      this.config = { ...this.config, month };
      if (title) title.textContent = month;
      announce(month);
    }
    this.showDay();
  }

  private showDay(): void {
    if (this.isDestroyed) return;
    const { view, shown } = this.dayResults();
    this._shown = shown;
    this._results?.show(view);
  }

  // How the picked day is named above its to-dos: yesterday, today and tomorrow by name ("3 to-dos
  // due today"), any other day by its date ("Nothing due Wednesday, December 16, 2026.").
  private dayWords(date: string, now: Timestamp): IDayWords {
    const near = nearDay(date, now);
    if (near) {
      const { count, empty } = NEAR_DAY_MESSAGES[near];
      return { count: (total) => plural(count, total), empty: translate(empty) };
    }
    const day = dayName(date);
    return { count: (total) => plural('calendar_day_count', total, day), empty: translate('calendar_day_empty', day) };
  }

  // The picked day's to-dos: reads the state, changes nothing.
  private dayResults(): IDayResults {
    const date = this._grid?.selected ?? this._today;
    const now = Date.now();
    const words = this.dayWords(date, now);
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
      return { view: { state: 'message', message: words.empty, wider: null, count: '', groups: [], more: false }, shown: [] };
    }
    const { shown, groups } = resultGroups(outcome, [], now);
    return { view: { state: 'results', message: '', wider: null, count: words.count(outcome.total), groups, more: false }, shown };
  }
}

// "December 2026", in the panel's language.
function monthTitle(date: string): string {
  return calendarFormats(uiLocale()).month.format(dateOf(`${monthOf(date)}-01`));
}

// The hint's messages for the days named rather than dated.
const NEAR_DAY_MESSAGES: Record<NearDay, { count: Nutin.PluralBase; empty: Nutin.MessageKey }> = {
  yesterday: { count: 'calendar_yesterday_count', empty: 'calendar_yesterday_empty' },
  today: { count: 'calendar_today_count', empty: 'calendar_today_empty' },
  tomorrow: { count: 'calendar_tomorrow_count', empty: 'calendar_tomorrow_empty' },
};

interface IDayWords {
  // "3 to-dos due today", for that many.
  count: (total: number) => string;
  // "Nothing due today."
  empty: string;
}

// "Wednesday, December 16, 2026".
function dayName(date: string): string {
  return calendarFormats(uiLocale()).day.format(dateOf(date));
}
