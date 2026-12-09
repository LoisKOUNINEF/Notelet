// A stand-in for `navigator.clipboard` (jsdom has none), recording what's written. Install it in a
// test's beforeEach, and remove it in afterEach:
//
//   beforeEach(() => { clipboard = installFakeClipboard(); });
//   afterEach(() => uninstallFakeClipboard());
//
// `clipboard.texts` holds each text written, `clipboard.text` the last one. Set
// `clipboard.failNext = new Error(...)` to have the next write rejected, as a browser refusing would.
//
// App code reads the global `navigator`, which in the test runner is Node's own (jsdom's is
// `window.navigator`): the fake goes on both.
const navigators = () => [...new Set([globalThis.navigator, window.navigator].filter(Boolean))];

export function installFakeClipboard() {
  const clipboard = {
    texts: [],
    failNext: null,
    get text() {
      return this.texts.at(-1);
    },
    writeText(text) {
      const error = clipboard.failNext;
      clipboard.failNext = null;
      if (error) return Promise.reject(error);
      clipboard.texts.push(String(text));
      return Promise.resolve();
    },
  };
  for (const navigator of navigators()) Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
  return clipboard;
}

// Takes the fake away: `navigator.clipboard` is back to what it was (none, in Node and jsdom).
export function uninstallFakeClipboard() {
  for (const navigator of navigators()) delete navigator.clipboard;
}
