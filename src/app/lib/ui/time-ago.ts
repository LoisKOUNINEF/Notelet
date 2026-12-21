import { html, translate } from '../../../core/index.js';
import { formatDateTime, formatTimeAgo } from '../pipes.js';

// Stands for the <time> while its message is read: no message holds it.
const SLOT = '\u0000';

/**
 * When `time` was, as a `<time>`: its text the time ago ("5 minutes ago", from the `timeAgo` pipe,
 * then patched every minute with patchTimeAgo), its tooltip the date and time.
 */
export function timeAgo(time: Timestamp): Nutin.Template {
  return html`<time datetime="${new Date(time).toISOString()}" title="${formatDateTime(time)}" data-pipe="timeAgo">${time}</time>`;
}

/**
 * "Edited 5 minutes ago": the `edited_ago` message around the <time>, in the order the language
 * puts them. The message is cut where its time goes, so the <time> keeps its markup.
 */
export function editedAgo(time: Timestamp): Nutin.Template {
  const [before, after = ''] = translate('edited_ago', SLOT).split(SLOT);
  return html`${before}${timeAgo(time)}${after}`;
}

// The `<time>` inside `container`, its text brought up to date (on each `minute-tick`).
export function patchTimeAgo(container: HTMLElement, selector: string, time: Timestamp): void {
  const element = container.querySelector(selector);
  if (element) element.textContent = formatTimeAgo(time);
}
