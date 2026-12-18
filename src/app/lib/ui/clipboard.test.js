import { copyText, copyWithToast } from '#root/dist/src/app/lib/ui/clipboard.js';
import { notifierService } from '#root/dist/src/app/services/notifier/notifier.service.js';
import { installFakeChrome, uninstallFakeChrome } from '../../testing/fake-chrome.js';
import { installFakeClipboard, uninstallFakeClipboard } from '../../testing/fake-clipboard.js';

describe('clipboard', () => {
  let clipboard;
  let toasts;
  let notify;

  beforeEach(() => {
    installFakeChrome();
    clipboard = installFakeClipboard();
    toasts = [];
    notify = spyOn(notifierService, '_notify').andCallFake((message, options) => toasts.push({ message, ...options }));
  });

  afterEach(() => {
    notify.restore();
    uninstallFakeClipboard();
    uninstallFakeChrome();
  });

  it('writes the text to the clipboard', async () => {
    await copyText('- Milk');
    expect(clipboard.texts).toEqual(['- Milk']);
  });

  it('writes right away, so the click\'s activation still holds', () => {
    void copyText('now');
    expect(clipboard.text).toBe('now');
  });

  it('rejects without a clipboard', async () => {
    uninstallFakeClipboard();
    let error = null;
    await copyText('x').catch((e) => { error = e; });
    expect(error).toBeInstanceOf(Error);
  });

  it('says it copied, in a success toast', async () => {
    expect(await copyWithToast('text', 'Copied.')).toBe(true);
    expect(clipboard.text).toBe('text');
    expect(toasts).toEqual([{ message: 'Copied.', type: 'success' }]);
  });

  it('says when the browser refused, and why', async () => {
    clipboard.failNext = new Error('Document is not focused.');
    expect(await copyWithToast('text', 'Copied.')).toBe(false);
    expect(toasts.length).toBe(1);
    expect(toasts[0].type).toBe('error');
    expect(toasts[0].message).toBe('Couldn\'t copy to the clipboard. Document is not focused.');
  });
});
