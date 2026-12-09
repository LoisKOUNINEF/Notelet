// Tests of check-locales.js, run with Node's own runner (`npm run test:locales`): testin-nutin
// leaves tools/ out (testinNutin.includeTools), and this name keeps it out if that changes.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { checkLocaleSet, generateKeys, pluralBases } from './check-locales.js';

const msg = (message, placeholders) => ({ message, ...(placeholders ? { placeholders } : {}) });
const COUNT = { count: { content: '$1' } };

const EN = {
  ext_name: msg('Notelet'),
  toast_deleted: msg('“$LABEL$” deleted.', { label: { content: '$1' } }),
  count_notes_one: msg('$COUNT$ note', COUNT),
  count_notes_other: msg('$COUNT$ notes', COUNT),
};

const check = (locales) => checkLocaleSet(locales).errors;

describe('checkLocaleSet()', () => {
  it('accepts matching locales, whose plural forms may differ but for _other', () => {
    const fr = { ...EN, count_notes_many: msg('$COUNT$ de notes', COUNT) };
    delete fr.count_notes_one;
    assert.deepEqual(check({ en: EN, fr }), []);
  });

  it('reports missing and extra keys', () => {
    const { ext_name: _name, ...fr } = { ...EN, extra: msg('Extra') };
    assert.deepEqual(check({ en: EN, fr }), ['fr: "ext_name" is missing', 'fr: "extra" isn\'t in en']);
  });

  it('reports placeholders that differ or aren\'t declared', () => {
    const fr = { ...EN, toast_deleted: msg('« $NAME$ » supprimé.', { name: { content: '$1' } }) };
    assert.deepEqual(check({ en: EN, fr }), [
      'fr: "toast_deleted" has placeholders (name), en has (label)',
    ]);
    assert.deepEqual(check({ en: { ...EN, bad: msg('$WHO$ left') } }), ['en: "bad" uses $WHO$, which it doesn\'t declare']);
    assert.deepEqual(check({ en: { ...EN, price: msg('$$5') } }), []);
  });

  it('reports invalid names and names that differ only in case', () => {
    assert.deepEqual(check({ en: { ...EN, 'bad-name': msg('x'), EXT_NAME: msg('y') } }), [
      'en: "bad-name" isn\'t a valid name (letters, digits and _ only)',
      'en: "EXT_NAME" differs only in case from "ext_name" (browsers compare names case-insensitively)',
    ]);
  });

  it('reports a plural form without _other, and a locale folder without messages.json', () => {
    assert.deepEqual(check({ en: { ...EN, count_todos_one: msg('1 to-do') } }), [
      'en: "count_todos_one" is a plural form, but "count_todos_other" is missing',
    ]);
    assert.deepEqual(check({ en: EN, de: null }), ['_locales/de/ has no messages.json']);
    assert.deepEqual(check({ fr: EN }), ['_locales/en/messages.json is missing (the default locale)']);
  });

  it('warns about a plain space before French high punctuation', () => {
    const fr = { ...EN, ext_name: msg('Notelet !') };
    assert.deepEqual(checkLocaleSet({ en: EN, fr }).warnings, [
      'fr: "ext_name" has a plain space before : ; ! or ? (use U+202F, or U+00A0 before :)',
    ]);
  });
});

describe('generateKeys()', () => {
  it('lists the keys, with plural forms under their base', () => {
    assert.deepEqual(pluralBases(EN), ['count_notes']);
    const source = generateKeys(EN);
    assert.match(source, /export type MessageKey =\n {2}\| 'ext_name'\n {2}\| 'toast_deleted';/);
    assert.match(source, /export type PluralBase =\n {2}\| 'count_notes';/);
  });

  it('gives never for an empty list', () => {
    assert.match(generateKeys({ ext_name: msg('Notelet') }), /export type PluralBase = never;/);
  });
});
