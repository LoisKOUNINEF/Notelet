import { setStrings, type A11yStrings } from 'a11y-elements/core';
import { raw, SecurityHelper } from '../../core/index.js';
import { chromeApiService } from '../services/chrome-api/chrome-api.service.js';
import type { MessageKey, PluralBase } from './message-keys.js';
import { uiLocale } from './pipes.js';

// The panel's text comes from public/_locales/<lang>/messages.json, through chrome.i18n: the
// browser's UI language, or en. Keys are typed (message-keys.ts, generated from en's file).
// Messages are read when used (a render, a toast), never when a module loads.

type Substitution = string | number;

const DEV = process.env.NODE_ENV !== 'production';

function message(key: string, substitutions: Substitution[]): string {
  const text = chromeApiService.getMessage(key, substitutions.map(String));
  if (text) return text;
  // The key itself, so a gap is visible and the text never blank.
  if (DEV) console.warn(`[i18n] No message "${key}" in public/_locales.`);
  return key;
}

// A message as text: put in an html`` template (which escapes it) or given to a toast.
export function translate(key: MessageKey, ...substitutions: Substitution[]): string {
  return message(key, substitutions);
}

// A message holding markup (<kbd>, <code>, <strong>): rendered as markup, its substitutions escaped.
// Like any raw(), it's sanitized and loses Nutin's bindings (data-event...).
export function translateHtml(key: MessageKey, ...substitutions: Substitution[]): Nutin.Template {
  return raw(message(key, substitutions.map((value) => SecurityHelper.escapeHtml(value))));
}

const pluralRules = new Map<string, Intl.PluralRules>();

// The plural category of `count` in the panel's language: one, other, few...
function pluralCategory(count: number): Intl.LDMLPluralRule {
  const locale = uiLocale();
  let rules = pluralRules.get(locale);
  if (!rules) {
    rules = new Intl.PluralRules(locale);
    pluralRules.set(locale, rules);
  }
  return rules.select(count);
}

/**
 * A message with plural forms: `<base>_<category>` for `count`'s category in the panel's language
 * (`count_notes_one`: "$COUNT$ note"), else `<base>_other`. `count` is the first substitution.
 */
export function plural(base: PluralBase, count: number, ...more: Substitution[]): string {
  const substitutions = [count, ...more].map(String);
  return chromeApiService.getMessage(`${base}_${pluralCategory(count)}`, substitutions)
    || message(`${base}_other`, substitutions);
}

const listFormats = new Map<string, Intl.ListFormat>();

/**
 * Parts joined as the panel's language does: "2 notes and 1 to-do" (`and`), or "4 notes, 2 to-dos"
 * (`list`, for a count read after a label).
 */
export function joinList(parts: string[], style: 'and' | 'list' = 'and'): string {
  const locale = uiLocale();
  const key = `${locale}|${style}`;
  let format = listFormats.get(key);
  if (!format) {
    format = new Intl.ListFormat(locale, style === 'and' ? { type: 'conjunction' } : { type: 'unit', style: 'short' });
    listFormats.set(key, format);
  }
  return format.format(parts);
}

// a11y-elements' own strings the panel shows: the dialog's ×, the toasts' close button, reordering.
const A11Y_STRINGS: Partial<Record<keyof A11yStrings, MessageKey>> = {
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
 * The page in the language of its messages: <html lang> (which the dates and relative times
 * follow, see lib/pipes.ts) from the locale's own `ui_locale`, even when the browser fell back to
 * en from a language Notelet doesn't have; the text direction; a11y-elements' strings.
 */
export function applyDocumentLocale(): void {
  const root = document.documentElement;
  root.lang = translate('ui_locale');
  root.dir = chromeApiService.getMessage('@@bidi_dir') || 'ltr';
  setStrings(Object.fromEntries(Object.entries(A11Y_STRINGS).map(([name, key]) => [name, translate(key)])));
}
