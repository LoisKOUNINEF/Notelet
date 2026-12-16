import { addMonths, monthWeeks, weekBounds, weekStartOf, weekdayOf } from '#root/dist/src/app/lib/calendar.js';

describe('calendar', () => {
  it('moves by months, on the month\'s last day when it\'s shorter', () => {
    expect(addMonths('2026-12-16', 1)).toBe('2027-01-16');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
    expect(addMonths('2026-12-16', -12)).toBe('2025-12-16');
  });

  it('numbers the days of the week from Monday (1) to Sunday (7)', () => {
    expect(weekdayOf('2026-12-14')).toBe(1);
    expect(weekdayOf('2026-12-20')).toBe(7);
  });

  it('lays a month out in weeks from the given first day, other months\' days left empty', () => {
    // December 2026 starts on a Tuesday and ends on a Thursday.
    const monday = monthWeeks('2026-12-16', 1);
    expect(monday.length).toBe(5);
    expect(monday[0]).toEqual([null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    expect(monday[4]).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', null, null, null]);
    const sunday = monthWeeks('2026-12-16', 7);
    expect(sunday[0].slice(0, 3)).toEqual([null, null, '2026-12-01']);
    expect(sunday.flat().filter(Boolean).length).toBe(31);
  });

  it('gives a week\'s first and last day', () => {
    expect(weekBounds('2026-12-16', 1)).toEqual(['2026-12-14', '2026-12-20']);
    expect(weekBounds('2026-12-16', 7)).toEqual(['2026-12-13', '2026-12-19']);
    expect(weekBounds('2026-12-13', 1)).toEqual(['2026-12-07', '2026-12-13']);
  });

  it('starts the week on the locale\'s first day, else Monday', () => {
    expect([1, 7]).toContain(weekStartOf('en-US'));
    expect(weekStartOf('')).toBe(1);
    expect(weekStartOf('not a locale!')).toBe(1);
  });
});
