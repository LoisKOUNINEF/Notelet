# Changelog

## 1.1.0

### Changes

- Notelet is ready for translation. The panel's text and the manifest's (name, description, toolbar tooltip, shortcut name) come from the extension's own locales (`public/_locales/<lang>/messages.json`), read through `chrome.i18n` in the browser's language. Only English for now, so nothing reads differently.
  - The panel's `<html lang>` is the locale's own (`ui_locale`), so dates and relative times are always in the same language as the text, including when the browser falls back to English.
  - a11y-elements' built-in strings come from the same messages.
  - Sync storage sizes are written with the language's decimal separator.
  - Message keys are typed, so a missing or misspelled key fails `tsc`.

- Reordering notes and to-dos uses a11y-elements' `<a11y-reorder>` instead of Notelet's own code, and every step is announced through a11y-elements' `announce()`.

- The project has a license: `LICENSE.txt`.

### Development


### Fixes

- "Delete all older than" (Settings) no longer renders after the panel is closed while it's counting the notes.
