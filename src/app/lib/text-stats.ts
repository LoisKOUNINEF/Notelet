import { plural, translate } from '../../core/index.js';
import { uiLocale } from './pipes.js';

// A note's length, as typed: Markdown marks included, so it matches what's in the field.
export interface ITextStats {
  words: number;
  characters: number;
}

// One segmenter per language and granularity, and one number format per language: costly to
// build, cheap to reuse (every frame while typing, every card's tooltip).
const segmenters = new Map<string, Intl.Segmenter>();
const numberFormats = new Map<string, Intl.NumberFormat>();

function segmenter(locale: string, granularity: 'grapheme' | 'word'): Intl.Segmenter {
  const key = `${locale}|${granularity}`;
  let found = segmenters.get(key);
  if (!found) segmenters.set(key, found = new Intl.Segmenter(locale, { granularity }));
  return found;
}

function formatNumber(value: number, locale: string): string {
  let format = numberFormats.get(locale);
  if (!format) numberFormats.set(locale, format = new Intl.NumberFormat(locale));
  return format.format(value);
}

/**
 * Words and characters in `text`, as the language segments them:
 * - characters are the ones a reader sees (an emoji or an accented letter typed as two code points
 *   is one), spaces included, line breaks not;
 * - words are the segments the language takes for words (punctuation and Markdown marks aside,
 *   CJK and elisions such as "l’arbre" handled).
 */
export function textStats(text: string, locale: string = uiLocale()): ITextStats {
  let characters = 0;
  for (const { segment } of segmenter(locale, 'grapheme').segment(text)) {
    if (segment !== '\n' && segment !== '\r\n' && segment !== '\r') characters++;
  }
  let words = 0;
  for (const { isWordLike } of segmenter(locale, 'word').segment(text)) {
    if (isWordLike) words++;
  }
  return { words, characters };
}

// "12 words · 68 characters", its numbers written as the language does ("1,204").
export function statsText({ words, characters }: ITextStats, locale: string = uiLocale()): string {
  return translate('stats_line',
    plural('count_words', words, formatNumber(words, locale)),
    plural('count_characters', characters, formatNumber(characters, locale)));
}

export interface ILiveCount {
  // For the component's `eventListeners`.
  listeners: [EventTarget, string, EventListener][];
  // Counts again now: after the field's value was set from code (which fires no `input`).
  refresh: () => void;
  // Cancels a count waiting for the next frame (before a render, on destroy).
  stop: () => void;
}

/**
 * Keeps `count` showing the length of what's in `field`, patched in place (no render: the field
 * keeps its focus and caret). Typing or a long paste counts once per frame. With `hideWhenEmpty`,
 * an empty field hides the count and empties it, so a description pointing at it reads nothing.
 */
export function liveCount(field: HTMLTextAreaElement, count: HTMLElement, { hideWhenEmpty = false } = {}): ILiveCount {
  let frame: number | null = null;
  const stop = (): void => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  };
  const refresh = (): void => {
    stop();
    const empty = hideWhenEmpty && !field.value;
    count.hidden = empty;
    count.textContent = empty ? '' : statsText(textStats(field.value));
  };
  const onInput: EventListener = () => {
    if (frame === null) frame = requestAnimationFrame(refresh);
  };
  field.addEventListener('input', onInput);
  return { listeners: [[field, 'input', onInput]], refresh, stop };
}
