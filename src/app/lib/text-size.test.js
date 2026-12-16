import { applyTextSize, initTextSize } from '#root/dist/src/app/lib/text-size.js';
import { settingsService } from '#root/dist/src/app/services/settings/settings.service.js';
import { useEventBus } from '#root/dist/src/core/index.js';
import { MockEventBus } from '#root/tools/testin-nutin/mocks/mock-event-bus.js';
import { installFakeChrome, uninstallFakeChrome } from '../testing/fake-chrome.js';

describe('text size', () => {
  const size = () => document.documentElement.getAttribute('data-text-size');
  let fake;
  let bus;

  beforeEach(() => {
    bus = new MockEventBus();
    useEventBus(bus);
    fake = installFakeChrome();
  });

  afterEach(() => {
    document.documentElement.removeAttribute('data-text-size');
    settingsService.dispose();
    uninstallFakeChrome();
    useEventBus(null);
  });

  it('sets small or large on <html>, and nothing for the default size', () => {
    applyTextSize('large');
    expect(size()).toBe('large');
    applyTextSize('small');
    expect(size()).toBe('small');
    applyTextSize('default');
    expect(size()).toBe(null);
  });

  it('applies the saved size, then each change, until stopped', async () => {
    fake.storage.local.data.set('settings:textSize', 'large');
    await settingsService.init();
    const stop = initTextSize();
    expect(size()).toBe('large');

    await settingsService.setTextSize('small');
    expect(size()).toBe('small');
    // Picked in another window.
    await fake.storage.local.set({ 'settings:textSize': 'default' });
    expect(size()).toBe(null);

    stop();
    await settingsService.setTextSize('large');
    expect(size()).toBe(null);
  });

  it('says the size changed only when it did, not for other settings', async () => {
    await settingsService.init();
    const stop = initTextSize();
    let changes = 0;
    bus.subscribe('text-size-changed', () => changes++);

    await settingsService.setTheme('dark');
    expect(changes).toBe(0);
    await settingsService.setTextSize('large');
    expect(changes).toBe(1);
    await settingsService.setTextSize('large');
    expect(changes).toBe(1);
    stop();
  });
});
