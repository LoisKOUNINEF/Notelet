import { formatKeys } from './format-keys.js';
import { tidyEmphasis } from './markdown-edit.js';
import { liveCount, type ILiveCount } from './text-stats.js';

/**
 * A note's text field, the composer's or an editor's: its formatting shortcuts and Enter going on
 * with a list (see formatKeys), and its length shown in `count`, counted at once and kept up to
 * date (see liveCount). The listeners are for the component's `eventListeners`.
 */
export function noteTextField(textarea: HTMLTextAreaElement, count: HTMLElement, options: { hideWhenEmpty?: boolean } = {}): ILiveCount {
  const live = liveCount(textarea, count, options);
  live.refresh();
  return { ...live, listeners: [...live.listeners, ...formatKeys(textarea)] };
}

// What a note's text field saves: bold and italic marks typed with a space inside, which wouldn't
// render, tidied (see tidyEmphasis), and trimmed. Empty: nothing to save.
export function noteTextOf(textarea: HTMLTextAreaElement): string {
  return tidyEmphasis(textarea.value).trim();
}
