import { getString, resetStrings } from 'a11y-elements/core';
import { joinList, plural, translate, translateHtml } from '#root/dist/src/core/index.js';
import { applyDocumentLocale } from '#root/dist/src/app/lib/i18n.js';
import { installFakeChrome, uninstallFakeChrome } from '../testing/fake-chrome.js';

const COUNT = { count: { content: '$1' } };
const MESSAGES = {
  test_greeting: { message: 'Hello $NAME$, $$5 left', placeholders: { name: { content: '$1' } } },
  test_keys: { message: '<kbd>$KEY$</kbd> to save', placeholders: { key: { content: '$1' } } },
  test_items_one: { message: '$COUNT$ item', placeholders: COUNT },
  test_items_few: { message: '$COUNT$ items (few)', placeholders: COUNT },
  test_items_other: { message: '$COUNT$ items in $WHERE$', placeholders: { ...COUNT, where: { content: '$2' } } },
};

// Core's translate(), plural()... read through the fake chrome.i18n and the real public/_locales
// (the framework's own tests don't run here), and the app's applyDocumentLocale().
describe('i18n', () => {
  // Each test sets the language it reads in, as applyDocumentLocale() does.
  const useLocale = (locale, messages = {}) => {
    installFakeChrome({ locale, messages: { ...MESSAGES, ui_locale: { message: locale }, ...messages } });
    applyDocumentLocale();
  };

  afterEach(() => {
    uninstallFakeChrome();
    document.documentElement.lang = 'en';
    document.documentElement.removeAttribute('dir');
    resetStrings();
  });

  it('reads a message from public/_locales, with its substitutions', () => {
    useLocale('en');
    expect(translate('ext_name')).toBe('Notelet');
    expect(translate('size_kilobytes', 8.5)).toBe('8.5 KB');
    expect(translate('test_greeting', 'Ann')).toBe('Hello Ann, $5 left');
  });

  it('gives the key of a missing message, with a warning', () => {
    useLocale('en');
    const warn = spyOn(console, 'warn').andCallFake(() => {});
    expect(translate('no_such_message')).toBe('no_such_message');
    expect(warn.lastCall[0]).toContain('"no_such_message"');
    warn.restore();
  });

  it('keeps a message\'s markup and escapes its substitutions', () => {
    useLocale('en');
    const markup = String(translateHtml('test_keys', '<script>alert(1)</script>'));
    expect(markup).toContain('<kbd>&lt;script&gt;alert(1)&lt;/script&gt;</kbd> to save');
    expect(markup).not.toContain('<script>');
  });

  it('picks the plural form of the page\'s language, else _other', () => {
    useLocale('en');
    expect(plural('test_items', 1)).toBe('1 item');
    expect(plural('test_items', 0, 'Docs')).toBe('0 items in Docs');
    expect(plural('test_items', 3, 'Docs')).toBe('3 items in Docs');
  });

  it('follows French plural rules: one for 0 and 1', () => {
    useLocale('fr');
    expect(plural('test_items', 0)).toBe('0 item');
    expect(plural('test_items', 1)).toBe('1 item');
    expect(plural('test_items', 2, 'Docs')).toBe('2 items in Docs');
  });

  it('uses the other categories a language has (few in Polish)', () => {
    useLocale('pl');
    expect(plural('test_items', 3)).toBe('3 items (few)');
    expect(plural('test_items', 5, 'Docs')).toBe('5 items in Docs');
  });

  it('joins lists as the page\'s language does', () => {
    useLocale('en');
    expect(joinList(['2 notes', '1 to-do'])).toBe('2 notes and 1 to-do');
    expect(joinList(['4 notes', '2 to-dos'], 'list')).toBe('4 notes, 2 to-dos');
    expect(joinList(['2 notes'])).toBe('2 notes');
    expect(joinList([])).toBe('');
  });

  it('sets the page\'s language, direction and a11y-elements\' strings', () => {
    useLocale('fr', { a11y_close_dialog: { message: 'Fermer' } });
    expect(document.documentElement.lang).toBe('fr');
    expect(document.documentElement.dir).toBe('ltr');
    expect(getString('closeDialog')).toBe('Fermer');
    expect(getString('reorderItem')).toBe('Reorder {name}');
  });

  it('writes a right-to-left language right to left', () => {
    useLocale('ar');
    expect(document.documentElement.lang).toBe('ar');
    expect(document.documentElement.dir).toBe('rtl');
  });
});
