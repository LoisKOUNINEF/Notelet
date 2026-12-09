#!/usr/bin/env node

// Checks public/_locales/ against the default locale (en), and keeps src/app/lib/message-keys.ts,
// the message key types lib/i18n.ts uses, in step with it. `--write` regenerates that file (the
// prebuild/pretypecheck/pretestin-nutin scripts run it); without it, a stale file is an error (CI).
//
// Project script, not Nutin's: the manifest's __MSG_ names are checked on the package by
// Nutin's checkLocales() (helpers.js, run by validate:extension).
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { print } from '../utils/index.js';

export const DEFAULT_LOCALE = 'en';
const LOCALES_DIR = path.resolve('public', '_locales');
const KEYS_FILE = path.resolve('src', 'app', 'lib', 'message-keys.ts');

// Intl.PluralRules' categories: a key `<base>_<category>` is a plural form of `<base>`.
const PLURAL_CATEGORIES = ['zero', 'one', 'two', 'few', 'many', 'other'];
const PLURAL_FORM = new RegExp(`^(.+)_(${PLURAL_CATEGORIES.join('|')})$`);
const VALID_NAME = /^[A-Za-z0-9_]+$/;
// $NAME$ in a message; $$ is a literal $.
const PLACEHOLDER_USE = /\$\$|\$(\w+)\$/g;

// The plural bases of a messages file: the keys ending in _other, minus the suffix.
export function pluralBases(messages) {
  return Object.keys(messages)
    .map((key) => PLURAL_FORM.exec(key))
    .filter((match) => match?.[2] === 'other')
    .map((match) => match[1]);
}

// What's wrong with one messages file on its own.
function checkFile(locale, messages) {
  const errors = [];
  const seen = new Map();
  const bases = new Set(pluralBases(messages));

  for (const [key, entry] of Object.entries(messages)) {
    const where = `${locale}: "${key}"`;
    if (!VALID_NAME.test(key)) errors.push(`${where} isn't a valid name (letters, digits and _ only)`);
    const lower = key.toLowerCase();
    if (seen.has(lower)) errors.push(`${where} differs only in case from "${seen.get(lower)}" (browsers compare names case-insensitively)`);
    seen.set(lower, key);

    if (typeof entry?.message !== 'string') {
      errors.push(`${where} has no "message" string`);
      continue;
    }
    const declared = new Set(Object.keys(entry.placeholders ?? {}).map((name) => name.toLowerCase()));
    for (const [, name] of entry.message.matchAll(PLACEHOLDER_USE)) {
      if (name && !declared.has(name.toLowerCase())) errors.push(`${where} uses $${name}$, which it doesn't declare`);
    }
    const form = PLURAL_FORM.exec(key);
    if (form && form[2] !== 'other' && !bases.has(form[1])) errors.push(`${where} is a plural form, but "${form[1]}_other" is missing`);
  }
  return errors;
}

const placeholderNames = (entry) => Object.keys(entry?.placeholders ?? {}).map((name) => name.toLowerCase()).sort().join(', ');

/**
 * Every problem with a set of locales ({ en: messages, fr: messages, ... }, a locale's messages
 * being null when its folder has no messages.json), compared with the default one. Warnings don't
 * fail the check.
 */
export function checkLocaleSet(locales, defaultLocale = DEFAULT_LOCALE) {
  const errors = [];
  const warnings = [];
  const reference = locales[defaultLocale];
  if (!reference) return { errors: [`_locales/${defaultLocale}/messages.json is missing (the default locale)`], warnings };

  const referenceBases = new Set(pluralBases(reference));
  for (const [locale, messages] of Object.entries(locales)) {
    if (!messages) {
      errors.push(`_locales/${locale}/ has no messages.json`);
      continue;
    }
    errors.push(...checkFile(locale, messages));
    if (locale === defaultLocale) continue;

    // Plural forms other than _other may differ: each language has its own categories.
    const isOptionalForm = (key) => {
      const form = PLURAL_FORM.exec(key);
      return Boolean(form && form[2] !== 'other' && referenceBases.has(form[1]));
    };
    Object.keys(reference)
      .filter((key) => !(key in messages) && !isOptionalForm(key))
      .forEach((key) => errors.push(`${locale}: "${key}" is missing`));
    Object.keys(messages)
      .filter((key) => !(key in reference) && !isOptionalForm(key))
      .forEach((key) => errors.push(`${locale}: "${key}" isn't in ${defaultLocale}`));
    Object.keys(messages)
      .filter((key) => key in reference && placeholderNames(messages[key]) !== placeholderNames(reference[key]))
      .forEach((key) => errors.push(`${locale}: "${key}" has placeholders (${placeholderNames(messages[key])}), ${defaultLocale} has (${placeholderNames(reference[key])})`));

    if (locale === 'fr') {
      // French typography: a narrow no-break space (U+202F) or a no-break space (U+00A0) before
      // : ; ! ?, never a plain one, which can wrap.
      Object.entries(messages)
        .filter(([, entry]) => / [:;!?]/.test(entry?.message ?? ''))
        .forEach(([key]) => warnings.push(`fr: "${key}" has a plain space before : ; ! or ? (use U+202F, or U+00A0 before :)`));
    }
  }
  return { errors, warnings };
}

// The source of message-keys.ts for the default locale's messages.
export function generateKeys(messages) {
  const bases = pluralBases(messages);
  const isPluralForm = (key) => {
    const form = PLURAL_FORM.exec(key);
    return Boolean(form && bases.includes(form[1]));
  };
  const union = (names) => (names.length ? names.map((name) => `\n  | '${name}'`).join('') : ' never');
  return [
    '// Generated from public/_locales/en/messages.json by tools/extension/check-locales.js: don\'t edit.',
    '// `npm run check:locales -- --write` regenerates it (every build, typecheck and test run does).',
    '',
    '// A message for translate()/translateHtml(); plural forms are reached through their base.',
    `export type MessageKey =${union(Object.keys(messages).filter((key) => !isPluralForm(key)).sort())};`,
    '',
    '// A message with plural forms (`<base>_one`, `<base>_other`...), for plural().',
    `export type PluralBase =${union([...bases].sort())};`,
    '',
  ].join('\n');
}

// public/_locales/ as { locale: messages | null }.
function readLocales(dir) {
  if (!fs.existsSync(dir)) return {};
  return Object.fromEntries(fs.readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => {
      const file = path.join(dir, name, 'messages.json');
      if (!fs.existsSync(file)) return [name, null];
      try {
        return [name, JSON.parse(fs.readFileSync(file, 'utf-8'))];
      } catch (err) {
        throw new Error(`_locales/${name}/messages.json isn't valid JSON: ${err.message}`);
      }
    }));
}

function main() {
  const write = process.argv.includes('--write');
  const locales = readLocales(LOCALES_DIR);
  const { errors, warnings } = checkLocaleSet(locales);
  warnings.forEach((warning) => print.warn(`  ${warning}`));

  const reference = locales[DEFAULT_LOCALE];
  if (reference) {
    const source = generateKeys(reference);
    const current = fs.existsSync(KEYS_FILE) ? fs.readFileSync(KEYS_FILE, 'utf-8') : null;
    if (current !== source) {
      if (write) fs.writeFileSync(KEYS_FILE, source);
      else errors.push('src/app/lib/message-keys.ts is out of date: run "npm run check:locales -- --write"');
    }
  }

  if (errors.length) {
    print.boldError(`Locales aren't valid:\n  - ${errors.join('\n  - ')}`);
    process.exit(1);
  }
  print.success(`Locales OK (${Object.keys(locales).sort().join(', ')})`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (err) {
    print.boldError(err.message);
    process.exit(1);
  }
}
