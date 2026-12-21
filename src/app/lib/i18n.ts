import { setStrings, type A11yStrings } from 'a11y-elements/core';
import { applyDocumentLocale as applyCoreDocumentLocale, translate } from '../../core/index.js';

// The panel's text comes from public/_locales/<lang>/messages.json, through core's translate(),
// translateHtml(), plural() and joinList(). What's left here is Notelet's own part: a11y-elements'
// strings.

// The panel's language (<html lang>): its dates, times and numbers read in the same language as
// its text, whatever the browser's.
export function uiLocale(): string {
  return document.documentElement.lang || 'en';
}

/**
 * One `create(locale)` per locale, built the first time it's asked for: Intl formatters and
 * segmenters are costly to build, cheap to reuse.
 */
export function perLocale<T>(create: (locale: string) => T): (locale: string) => T {
  const cache = new Map<string, T>();
  return (locale) => {
    let found = cache.get(locale);
    if (found === undefined) cache.set(locale, (found = create(locale)));
    return found;
  };
}

// a11y-elements' own strings the panel shows: the dialog's ×, the toasts' close button, reordering.
const A11Y_STRINGS: Partial<Record<keyof A11yStrings, Nutin.MessageKey>> = {
  closeDialog: 'a11y_close_dialog',
  dismiss: 'a11y_dismiss',
  reorderItem: 'a11y_reorder_item',
  reorderInstructions: 'a11y_reorder_instructions',
  reorderPickedUp: 'a11y_reorder_picked_up',
  reorderMovedTo: 'a11y_reorder_moved_to',
  reorderDropped: 'a11y_reorder_dropped',
  reorderCancelled: 'a11y_reorder_cancelled',
  reorderMoved: 'a11y_reorder_moved',
};

/**
 * The page in the language of its messages: core's applyDocumentLocale() sets <html lang> (which
 * plurals, lists, dates and relative times follow, see lib/pipes.ts) from the locale's own
 * `ui_locale`, even when the browser fell back to en from a language Notelet doesn't have, and the
 * text direction. Then a11y-elements' strings, in that language.
 */
export function applyDocumentLocale(): void {
  applyCoreDocumentLocale();
  setStrings(Object.fromEntries(Object.entries(A11Y_STRINGS).map(([name, key]) => [name, translate(key)])));
}
