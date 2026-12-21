import { appearanceService } from '#root/dist/src/app/services/appearance/appearance.service.js';
import { settingsService } from '#root/dist/src/app/services/settings/settings.service.js';
import { useEventBus } from '#root/dist/src/core/index.js';
import { MockEventBus } from '#root/tools/testin-nutin/mocks/mock-event-bus.js';
import { installFakeChrome, uninstallFakeChrome } from '../../testing/fake-chrome.js';

describe('AppearanceService', () => {
  const theme = () => document.documentElement.getAttribute('data-theme');
  const size = () => document.documentElement.getAttribute('data-text-size');
  let fake;
  let bus;

  beforeEach(() => {
    bus = new MockEventBus();
    useEventBus(bus);
    fake = installFakeChrome();
  });

  afterEach(() => {
    appearanceService.dispose();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-text-size');
    settingsService.dispose();
    uninstallFakeChrome();
    useEventBus(null);
  });

  it('forces light or dark on <html>, and leaves it to the device otherwise', () => {
    appearanceService.applyTheme('dark');
    expect(theme()).toBe('dark');
    appearanceService.applyTheme('light');
    expect(theme()).toBe('light');
    appearanceService.applyTheme('system');
    expect(theme()).toBe(null);
  });

  it('sets small or large on <html>, and nothing for the default size', () => {
    appearanceService.applyTextSize('large');
    expect(size()).toBe('large');
    appearanceService.applyTextSize('small');
    expect(size()).toBe('small');
    appearanceService.applyTextSize('default');
    expect(size()).toBe(null);
  });

  it('applies the saved theme and size, then each change, until disposed', async () => {
    fake.storage.local.data.set('settings:theme', 'dark');
    fake.storage.local.data.set('settings:textSize', 'large');
    await settingsService.init();
    appearanceService.init();
    expect(theme()).toBe('dark');
    expect(size()).toBe('large');

    await settingsService.setTheme('light');
    await settingsService.setTextSize('small');
    expect(theme()).toBe('light');
    expect(size()).toBe('small');
    // Picked in another window.
    await fake.storage.local.set({ 'settings:theme': 'system', 'settings:textSize': 'default' });
    expect(theme()).toBe(null);
    expect(size()).toBe(null);

    appearanceService.dispose();
    await settingsService.setTheme('dark');
    await settingsService.setTextSize('large');
    expect(theme()).toBe(null);
    expect(size()).toBe(null);
  });

  it('says the size changed only when it did, not for other settings', async () => {
    await settingsService.init();
    appearanceService.init();
    let changes = 0;
    bus.subscribe('text-size-changed', () => changes++);

    await settingsService.setTheme('dark');
    expect(changes).toBe(0);
    await settingsService.setTextSize('large');
    expect(changes).toBe(1);
    await settingsService.setTextSize('large');
    expect(changes).toBe(1);
  });
});
