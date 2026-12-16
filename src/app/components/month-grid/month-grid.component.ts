import {
  Component,
  html,
  // @ts-ignore : function used in HTML template
  nutinFor,
  // @ts-ignore : function used in HTML template
  nutinIf,
  translate,
} from '../../../core/index.js';
import { addMonths, monthOf, monthWeeks, weekBounds, weekStartOf } from '../../lib/calendar.js';
import { addDays, dateOf, todayString } from '../../lib/due-dates.js';
import { uiLocale } from '../../lib/pipes.js';

// What a day shows besides its number: a dot (later, today or overdue), and what it says.
export interface IDayInfo {
  mark: 'later' | 'today' | 'overdue' | null;
  // Read after the date ("3 to-dos"); '' for nothing.
  detail: string;
}

export interface IMonthGridOptions {
  // The picked day: its month is shown.
  selected: string;
  // The id of the month's title, which names the grid.
  labelledBy: string;
  describe: (date: string) => IDayInfo;
  // A day picked: by a click, or by the keyboard (moving picks).
  onSelect: (date: string) => void;
}

interface IDayView {
  date: string;
  className: string;
  number: number;
  label: string;
  mark: IDayInfo['mark'];
  selected: boolean;
  today: boolean;
}

interface IMonthGridView {
  labelledBy: string;
  weekdays: { short: string; long: string }[];
  weeks: (IDayView | null)[][];
}

// @ts-ignore : variable(s) used in HTML template
const templateFn = ({ labelledBy, weekdays, weeks }: IMonthGridView) => html`__TEMPLATE_PLACEHOLDER__`;

/**
 * A month as a grid of days, the ARIA date grid pattern: one focusable day at a time (the picked
 * one), moved with the arrows (a day, a week), Home/End (the week's ends), Page Up/Down (a month)
 * and Shift+Page Up/Down (a year). Moving picks the day. Within the month the cells are patched in
 * place; another month renders, the focus put back on the new day.
 * It knows nothing of to-dos: `describe` says what each day shows. Kept apart from the calendar
 * screen so a library calendar (a future <a11y-calendar>) can take its place.
 */
export class MonthGridComponent extends Component<HTMLElement, IMonthGridView> {
  private readonly _options: IMonthGridOptions;
  private _selected: string;
  private readonly _weekStart = weekStartOf(uiLocale());

  constructor(mountTarget: HTMLElement, options: IMonthGridOptions) {
    super({ templateFn, mountTarget, props: { className: 'month-grid' }, config: { labelledBy: options.labelledBy, weekdays: [], weeks: [] } });
    this._options = options;
    this._selected = options.selected;
    this.config = this.view();
  }

  public get selected(): string {
    return this._selected;
  }

  /**
   * Picks `date` (the buttons above, a new day's to-dos): its month is rendered if it isn't shown.
   * `focus`: the day takes the focus, as when moved to with the keyboard.
   */
  public select(date: string, { focus = false }: { focus?: boolean } = {}): void {
    // Already picked: nothing changes (no new day to show), only the focus moves to it.
    if (date === this._selected) {
      if (focus) this.cell(date)?.focus();
      return;
    }
    const previous = this._selected;
    this._selected = date;
    if (monthOf(previous) !== monthOf(date)) this.refresh();
    else {
      const old = this.cell(previous);
      old?.setAttribute('tabindex', '-1');
      old?.setAttribute('aria-selected', 'false');
      this.cell(date)?.setAttribute('tabindex', '0');
      this.cell(date)?.setAttribute('aria-selected', 'true');
    }
    if (focus) this.cell(date)?.focus();
    this._options.onSelect(date);
  }

  // Shown again (new marks, a new day): the focus stays on the picked day if it was in the grid.
  public refresh(): void {
    const inside = this.element.contains(document.activeElement);
    this.config = this.view();
    this.render();
    if (inside) this.cell(this._selected)?.focus();
  }

  public focus(): void {
    this.cell(this._selected)?.focus();
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    const onKeydown = (event: Event): void => this.onKeydown(event as KeyboardEvent);
    this.element.addEventListener('keydown', onKeydown);
    this.eventListeners.push([this.element, 'keydown', onKeydown]);
  }

  // @ts-ignore : function used in HTML template
  private _pick(date: string): void {
    if (date) this.select(date, { focus: true });
  }

  private onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (!(event.target instanceof HTMLElement) || !event.target.closest('.month-grid__day')) return;
    const date = this._selected;
    // In a right-to-left page, the arrows follow what's seen: ← is the next day.
    const rtl = getComputedStyle(this.element).direction === 'rtl';
    const [start, end] = weekBounds(date, this._weekStart);
    const target = ((): string | null => {
      switch (event.key) {
        case 'ArrowLeft': return addDays(date, rtl ? 1 : -1);
        case 'ArrowRight': return addDays(date, rtl ? -1 : 1);
        case 'ArrowUp': return addDays(date, -7);
        case 'ArrowDown': return addDays(date, 7);
        case 'Home': return start;
        case 'End': return end;
        case 'PageUp': return addMonths(date, event.shiftKey ? -12 : -1);
        case 'PageDown': return addMonths(date, event.shiftKey ? 12 : 1);
        default: return null;
      }
    })();
    if (!target) return;
    event.preventDefault();
    this.select(target, { focus: true });
  }

  private cell(date: string): HTMLElement | null {
    return this.element.querySelector<HTMLElement>(`.month-grid__day[data-date="${date}"]`);
  }

  private view(): IMonthGridView {
    const locale = uiLocale();
    const long = new Intl.DateTimeFormat(locale, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    const weekdayLong = new Intl.DateTimeFormat(locale, { weekday: 'long' });
    const weekdayShort = new Intl.DateTimeFormat(locale, { weekday: 'short' });
    const today = todayString(Date.now());
    const weeks = monthWeeks(this._selected, this._weekStart);
    // A week's days, for the headers: any full week will do.
    const [firstDay] = weekBounds(this._selected, this._weekStart);
    return {
      labelledBy: this._options.labelledBy,
      weekdays: Array.from({ length: 7 }, (_, i) => {
        const day = dateOf(addDays(firstDay, i));
        return { short: weekdayShort.format(day), long: weekdayLong.format(day) };
      }),
      weeks: weeks.map((week) => week.map((date) => {
        if (!date) return null;
        const { mark, detail } = this._options.describe(date);
        const name = long.format(dateOf(date));
        return {
          date,
          className: mark ? `month-grid__day month-grid__day--${mark}` : 'month-grid__day',
          number: dateOf(date).getDate(),
          label: detail ? translate('calendar_day_label', name, detail) : name,
          mark,
          selected: date === this._selected,
          today: date === today,
        };
      })),
    };
  }
}
