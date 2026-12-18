import { foldOptimistically, runUndoable } from '#root/dist/src/app/lib/ui/actions.js';
import { notifierService } from '#root/dist/src/app/services/notifier/notifier.service.js';
import { installFakeChrome, uninstallFakeChrome } from '../../testing/fake-chrome.js';

// The toasts shown, collected between each test's hooks (see hooks).
let toasts;
let notify;
const hooks = () => {
  beforeEach(() => {
    installFakeChrome();
    toasts = [];
    notify = spyOn(notifierService, '_notify').andCallFake((message, options) => toasts.push({ message, ...options }));
  });
  afterEach(() => {
    notify.restore();
    uninstallFakeChrome();
  });
};

describe('runUndoable', () => {
  hooks();

  it('shows the toast its result gives, with Undo, and resolves to the result', async () => {
    const undone = [];
    const result = await runUndoable('Couldn\'t save.', async () => 3, (count) => ({
      message: `${count} saved.`, undo: async () => undone.push(count), failure: 'Couldn\'t undo.', tone: 'success',
    }));
    expect(result).toBe(3);
    expect(toasts.length).toBe(1);
    expect(toasts[0].message).toBe('3 saved.');
    expect(toasts[0].type).toBe('success');
    expect(toasts[0].actionText).toBe('Undo');
    toasts[0].onAction();
    await flushPromises();
    expect(undone).toEqual([3]);
  });

  it('shows no toast when its result gives none', async () => {
    expect(await runUndoable('Couldn\'t save.', async () => 0, () => null)).toBe(0);
    expect(toasts).toEqual([]);
  });

  it('reports a failure, puts things back, and offers no Undo', async () => {
    let putBack = false;
    const result = await runUndoable('Couldn\'t save.', async () => {
      throw new Error('Quota exceeded.');
    }, () => ({ message: 'Saved.', undo: async () => {}, failure: '' }), { onError: () => (putBack = true) });
    expect(result).toBeUndefined();
    expect(putBack).toBe(true);
    expect(toasts.length).toBe(1);
    expect(toasts[0].type).toBe('error');
    expect(toasts[0].message).toBe('Couldn\'t save. Quota exceeded.');
  });
});

describe('foldOptimistically', () => {
  hooks();

  it('shows the fold at once, then saves it', async () => {
    const shown = [];
    await foldOptimistically(true, (collapsed) => shown.push(collapsed), async () => {}, { failure: 'Couldn\'t fold.', arrow: '.arrow' });
    expect(shown).toEqual([true]);
    expect(toasts).toEqual([]);
  });

  it('shows it as it was when the save fails', async () => {
    const shown = [];
    await silenceConsole('error', () => foldOptimistically(true, (collapsed) => shown.push(collapsed), async () => {
      throw new Error('Quota exceeded.');
    }, { failure: 'Couldn\'t fold.', arrow: '.arrow' }));
    expect(shown).toEqual([true, false]);
    expect(toasts[0].message).toBe('Couldn\'t fold. Quota exceeded.');
  });
});
