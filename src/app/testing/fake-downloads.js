// A stand-in for the browser's downloads (jsdom has no `URL.createObjectURL`, and a link click
// would try to navigate), recording each file lib/ui/download.ts saves. Install it in a test's
// beforeEach, and remove it in afterEach:
//
//   beforeEach(() => { downloads = installFakeDownloads(); });
//   afterEach(() => uninstallFakeDownloads());
//
// `await downloads.files()` gives each file downloaded so far, `{ name, type, text }`, in order,
// and `await downloads.bytes()` their bytes (for a ZIP).
// Set `downloads.failNext = new Error(...)` to have the next one throw, as `createObjectURL` can.
//
// App code reads the global `URL`, which in the test runner is Node's own (jsdom's is
// `window.URL`): the fake goes on both.
const urls = () => [...new Set([globalThis.URL, window.URL].filter(Boolean))];

let restore = null;

export function installFakeDownloads() {
  uninstallFakeDownloads();
  const blobs = new Map();
  const saved = [];
  const downloads = {
    failNext: null,
    revoked: [],
    async files() {
      return Promise.all(saved.map(async ({ name, blob }) => ({ name, type: blob.type, text: await blob.text() })));
    },
    // Each file's bytes, for a ZIP.
    async bytes() {
      return Promise.all(saved.map(async ({ blob }) => new Uint8Array(await blob.arrayBuffer())));
    },
  };
  const originals = urls().map((URL) => [URL, URL.createObjectURL, URL.revokeObjectURL]);
  for (const [URL] of originals) {
    URL.createObjectURL = (blob) => {
      const error = downloads.failNext;
      downloads.failNext = null;
      if (error) throw error;
      const url = `blob:fake/${blobs.size + 1}`;
      blobs.set(url, blob);
      return url;
    };
    URL.revokeObjectURL = (url) => downloads.revoked.push(url);
  }
  const anchor = window.HTMLAnchorElement.prototype;
  const click = anchor.click;
  anchor.click = function () {
    const blob = blobs.get(this.getAttribute('href'));
    if (blob && this.hasAttribute('download')) saved.push({ name: this.download, blob });
    else click.call(this);
  };
  restore = () => {
    for (const [URL, create, revoke] of originals) {
      URL.createObjectURL = create;
      URL.revokeObjectURL = revoke;
    }
    anchor.click = click;
  };
  return downloads;
}

// Takes the fake away: `URL` and link clicks are back to what they were.
export function uninstallFakeDownloads() {
  restore?.();
  restore = null;
}
