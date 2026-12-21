// In-memory stand-in for the `chrome.*` APIs the app uses (see services/chrome-api).
// Install it as the global `chrome` in a test's beforeEach, and remove it in afterEach:
//
//   beforeEach(() => { fake = installFakeChrome({ url: 'https://example.com/a' }); });
//   afterEach(() => uninstallFakeChrome());
//
// Its chrome.i18n reads the real public/_locales/<locale>/messages.json (default `en`), so tests
// assert the text users see. `messages: {...}` puts ad-hoc messages in front of the file's.
import fs from 'fs';
import path from 'path';

const BROWSER = 'chrome'; // BROWSER = 'firefox' to make the extension's URLs moz-extension:// ones
const DEFAULT_LOCALE = 'en';

// Each locale's messages, keyed by lowercased name (Chrome compares names case-insensitively).
const localeFiles = new Map();

function readLocale(locale) {
  if (!localeFiles.has(locale)) {
    const file = path.resolve('public', '_locales', locale, 'messages.json');
    const messages = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf-8')) : {};
    localeFiles.set(locale, lowercaseKeys(messages));
  }
  return localeFiles.get(locale);
}

const lowercaseKeys = (messages) => new Map(Object.entries(messages).map(([name, entry]) => [name.toLowerCase(), entry]));

// chrome.i18n's substitution rules: $NAME$ is a placeholder (case-insensitive) whose content's $1-$9
// are the substitutions, $$ is a literal $. Unknown names give ''.
function createI18n(locale, overrides) {
  const sources = [lowercaseKeys(overrides), readLocale(locale), readLocale(DEFAULT_LOCALE)];
  const predefined = { '@@ui_locale': locale, '@@bidi_dir': 'ltr', '@@extension_id': 'test' };

  return {
    getUILanguage: () => locale.replace('_', '-'),
    getMessage(name, substitutions = []) {
      const key = String(name).toLowerCase();
      if (key in predefined) return predefined[key];
      const entry = sources.map((messages) => messages.get(key)).find(Boolean);
      if (!entry) return '';
      const values = [].concat(substitutions).map(String);
      const placeholders = lowercaseKeys(entry.placeholders ?? {});
      const fill = (content) => content.replace(/\$(\d)/g, (_, n) => values[Number(n) - 1] ?? '');
      return entry.message.replace(/\$\$|\$(\w+)\$/g, (_match, placeholder) => {
        if (!placeholder) return '$';
        const declared = placeholders.get(placeholder.toLowerCase());
        return declared ? fill(declared.content) : '';
      });
    },
  };
}

function createEvent() {
  const listeners = new Set();
  return {
    addListener: (fn) => listeners.add(fn),
    removeListener: (fn) => listeners.delete(fn),
    hasListeners: () => listeners.size > 0,
    dispatch: (...args) => listeners.forEach((fn) => fn(...args)),
  };
}

// Values are cloned in and out, like the real storage's JSON serialization.
const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

function createStorageArea(name, onChanged, quota = {}) {
  const data = new Map();

  const emit = (changes) => {
    if (Object.keys(changes).length > 0) onChanged.dispatch(changes, name);
  };

  return {
    ...quota,
    data,
    failNextSet: null,
    async get(keys) {
      const wanted = keys === null || keys === undefined ? [...data.keys()] : [].concat(keys);
      return Object.fromEntries(wanted.filter((key) => data.has(key)).map((key) => [key, clone(data.get(key))]));
    },
    async set(items) {
      if (this.failNextSet) {
        const error = this.failNextSet;
        this.failNextSet = null;
        throw error;
      }
      const changes = {};
      for (const [key, value] of Object.entries(items)) {
        changes[key] = { oldValue: clone(data.get(key)), newValue: clone(value) };
        data.set(key, clone(value));
      }
      emit(changes);
    },
    async remove(keys) {
      const changes = {};
      for (const key of [].concat(keys)) {
        if (!data.has(key)) continue;
        changes[key] = { oldValue: clone(data.get(key)) };
        data.delete(key);
      }
      emit(changes);
    },
  };
}

export function createFakeChrome({ url = 'https://example.com/', browser = BROWSER, locale = DEFAULT_LOCALE, messages = {} } = {}) {
  const onChanged = createEvent();
  const activeTab = { id: 1, index: 0, windowId: 1, active: true, url };

  const fake = {
    i18n: createI18n(locale, messages),
    runtime: {
      getURL: (path) => `${browser === 'firefox' ? 'moz-extension' : 'chrome-extension'}://test/${path}`,
    },
    storage: {
      onChanged,
      local: createStorageArea('local', onChanged),
      sync: createStorageArea('sync', onChanged, { QUOTA_BYTES: 102400, QUOTA_BYTES_PER_ITEM: 8192, MAX_ITEMS: 512 }),
      session: createStorageArea('session', onChanged),
    },
    tabs: {
      onActivated: createEvent(),
      onUpdated: createEvent(),
      created: [],
      updated: [],
      async query() {
        return [{ ...activeTab }];
      },
      // Records the call; a tab opened in front becomes the active one, as in Chrome.
      async create(props) {
        fake.tabs.created.push(props);
        const tab = { id: activeTab.id + 1, index: props.index ?? activeTab.index + 1, windowId: 1, ...props };
        if (props.active !== false) {
          Object.assign(activeTab, { id: tab.id, index: tab.index });
          fake.activateTab(props.url);
        }
        return tab;
      },
      // Records the call, then navigates like Chrome would.
      async update(tabId, props) {
        fake.tabs.updated.push({ tabId, ...props });
        if (props.url) fake.navigate(props.url);
        return { ...activeTab };
      },
    },
    // Test helpers: what Chrome does when the user acts.
    activateTab(newUrl) {
      activeTab.url = newUrl;
      fake.tabs.onActivated.dispatch({ tabId: activeTab.id, windowId: 1 });
    },
    navigate(newUrl) {
      activeTab.url = newUrl;
      fake.tabs.onUpdated.dispatch(activeTab.id, { url: newUrl }, { ...activeTab });
    },
  };
  return fake;
}

export function installFakeChrome(options) {
  const fake = createFakeChrome(options);
  globalThis.chrome = fake;
  return fake;
}

export function uninstallFakeChrome() {
  delete globalThis.chrome;
}
