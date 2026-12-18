import { addMonths } from './calendar.js';
import { dateOf, dateString } from './due-dates.js';

// The ages offered by "Delete all older than" (Settings): weeks, then calendar months.
export type Age = '1w' | '2w' | '3w' | '1m' | '2m' | '3m' | '6m' | '12m';

export interface IAgeOption {
  value: Age;
  // As shown in the dropdown, e.g. "2 weeks".
  label: Nutin.MessageKey;
  // As read in a sentence: "not edited in the last <since>", e.g. "2 weeks", "month". Its own
  // message for each age: word order and agreement vary between languages.
  since: Nutin.MessageKey;
}

// Message keys: read with translate() when shown.
export const AGES: IAgeOption[] = [
  { value: '1w', label: 'age_1w', since: 'age_since_1w' },
  { value: '2w', label: 'age_2w', since: 'age_since_2w' },
  { value: '3w', label: 'age_3w', since: 'age_since_3w' },
  { value: '1m', label: 'age_1m', since: 'age_since_1m' },
  { value: '2m', label: 'age_2m', since: 'age_since_2m' },
  { value: '3m', label: 'age_3m', since: 'age_since_3m' },
  { value: '6m', label: 'age_6m', since: 'age_since_6m' },
  { value: '12m', label: 'age_12m', since: 'age_since_12m' },
];

export const DEFAULT_AGE: Age = '1m';

const WEEK = 7 * 24 * 60 * 60 * 1000;

export function isAge(value: string): value is Age {
  return AGES.some((age) => age.value === value);
}

const BY_AGE = Object.fromEntries(AGES.map((option) => [option.value, option])) as Record<Age, IAgeOption>;

export function ageOption(age: Age): IAgeOption {
  return BY_AGE[age];
}

/**
 * The moment `age` before `now`: items last edited before it are older. Months are calendar
 * months, at the same time of day (a month before March 31 is the last day of February).
 */
export function cutoff(age: Age, now: Timestamp): Timestamp {
  const count = Number(age.slice(0, -1));
  if (age.endsWith('w')) return now - count * WEEK;

  // The same day of the month (or that month's last day when it's shorter), at the same time.
  const date = new Date(now);
  const day = dateOf(addMonths(dateString(date), -count));
  day.setHours(date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds());
  return day.getTime();
}
