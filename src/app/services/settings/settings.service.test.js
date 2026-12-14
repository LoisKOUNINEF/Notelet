import { settingsService } from '#root/dist/src/app/services/settings/settings.service.js';
import { useEventBus } from '#root/dist/src/core/index.js';
import { MockEventBus } from '#root/tools/testin-nutin/mocks/mock-event-bus.js';
import { installFakeChrome, uninstallFakeChrome } from '../../testing/fake-chrome.js';

let bus;

describe('SettingsService', () => {
  let fake;
  let areaEvents;
  const onArea = ({ area }) => areaEvents.push(area);

  beforeEach(() => {
    bus = new MockEventBus();
    useEventBus(bus);
    fake = installFakeChrome();
    areaEvents = [];
    bus.subscribe('storage-area-changed', onArea);
  });

  afterEach(() => {
    useEventBus(null);
    settingsService.dispose();
    uninstallFakeChrome();
  });

  it('keeps notes in local storage by default', async () => {
    await settingsService.init();
    expect(settingsService.storageArea).toBe('local');
  });

  it('loads the saved storage area', async () => {
    fake.storage.local.data.set('settings:storageArea', 'sync');
    await settingsService.init();
    expect(settingsService.storageArea).toBe('sync');
  });

  it('saves the storage area in its own local item and emits storage-area-changed', async () => {
    await settingsService.init();
    await settingsService.setStorageArea('sync');

    expect(settingsService.storageArea).toBe('sync');
    expect([...fake.storage.local.data]).toEqual([['settings:storageArea', 'sync']]);
    expect(fake.storage.sync.data.size).toBe(0);
    expect(areaEvents).toEqual(['sync']);
  });

  it('does not emit when the area stays the same', async () => {
    await settingsService.init();
    await settingsService.setStorageArea('local');
    expect(areaEvents).toEqual([]);
  });

  it('follows a change made in another window', async () => {
    await settingsService.init();
    await fake.storage.local.set({ 'settings:storageArea': 'sync' });

    expect(settingsService.storageArea).toBe('sync');
    expect(areaEvents).toEqual(['sync']);
  });

  it('stops listening once disposed', async () => {
    await settingsService.init();
    settingsService.dispose();
    expect(fake.storage.onChanged.hasListeners()).toBe(false);
  });

  it('keeps the "Done" group collapsed by default, and remembers when it\'s opened', async () => {
    await settingsService.init();
    expect(settingsService.doneExpanded).toBe(false);

    await settingsService.setDoneExpanded(true);
    expect(settingsService.doneExpanded).toBe(true);
    expect(fake.storage.local.data.get('settings:doneExpanded')).toBe(true);
    expect(areaEvents).toEqual([]);

    settingsService.dispose();
    await settingsService.init();
    expect(settingsService.doneExpanded).toBe(true);
  });

  it('shows notes first by default, and remembers the tab last picked', async () => {
    await settingsService.init();
    expect(settingsService.contentKind).toBe('notes');

    await settingsService.setContentKind('todos');
    expect(fake.storage.local.data.get('settings:contentKind')).toBe('todos');

    settingsService.dispose();
    await settingsService.init();
    expect(settingsService.contentKind).toBe('todos');
  });

  it('follows the tab picked in another window', async () => {
    await settingsService.init();
    let changes = 0;
    const onChange = () => changes++;
    bus.subscribe('settings-changed', onChange);
    await fake.storage.local.set({ 'settings:contentKind': 'todos' });

    expect(settingsService.contentKind).toBe('todos');
    expect(changes).toBe(1);
    expect(areaEvents).toEqual([]);
  });

  it('orders "Manage by site" by recent edits first, and remembers the order picked', async () => {
    await settingsService.init();
    expect(settingsService.sitesOrder).toBe('recent');
    await settingsService.setSitesOrder('az');
    settingsService.dispose();
    await settingsService.init();
    expect(settingsService.sitesOrder).toBe('az');
  });

  it('says when the settings were read, until disposed', async () => {
    expect(settingsService.loaded).toBe(false);
    await settingsService.init();
    expect(settingsService.loaded).toBe(true);
    settingsService.dispose();
    expect(settingsService.loaded).toBe(false);
  });

  it('stays not loaded when reading them fails', async () => {
    spyOn(fake.storage.local, 'get').andCallFake(() => Promise.reject(new Error('Extension context invalidated.')));
    let failed = false;
    await settingsService.init().catch(() => { failed = true; });
    expect(failed).toBe(true);
    expect(settingsService.loaded).toBe(false);
  });

  it('ignores stored values a setting can\'t hold', async () => {
    fake.storage.local.data.set('settings:contentKind', 'pictures');
    fake.storage.local.data.set('settings:sitesOrder', 3);
    await settingsService.init();
    expect(settingsService.contentKind).toBe('notes');
    expect(settingsService.sitesOrder).toBe('recent');

    await fake.storage.local.set({ 'settings:storageArea': 'cloud' });
    expect(settingsService.storageArea).toBe('local');
    expect(areaEvents).toEqual([]);
  });

  it('keeps both of two settings saved at once', async () => {
    await settingsService.init();
    await Promise.all([settingsService.setDoneExpanded(true), settingsService.setContentKind('todos')]);
    expect(settingsService.doneExpanded).toBe(true);
    expect(settingsService.contentKind).toBe('todos');
  });

  it('doesn\'t write back another window\'s storage area when saving something else', async () => {
    await settingsService.init();
    // Another window switched to sync while this one hasn't heard of it yet.
    fake.storage.local.data.set('settings:storageArea', 'sync');
    await settingsService.setDoneExpanded(true);
    expect(fake.storage.local.data.get('settings:storageArea')).toBe('sync');
  });

  it('emits settings-changed once per change, its own storage echo included', async () => {
    await settingsService.init();
    let changes = 0;
    const onChange = () => changes++;
    bus.subscribe('settings-changed', onChange);
    await settingsService.setContentKind('todos');
    await settingsService.setContentKind('todos');
    expect(changes).toBe(1);
  });

  it('follows the device theme by default, and saves the one picked', async () => {
    await settingsService.init();
    expect(settingsService.theme).toBe('system');

    await settingsService.setTheme('dark');
    expect(settingsService.theme).toBe('dark');
    expect(fake.storage.local.data.get('settings:theme')).toBe('dark');
    expect(areaEvents).toEqual([]);

    settingsService.dispose();
    await settingsService.init();
    expect(settingsService.theme).toBe('dark');
  });

  it('ignores a stored theme it doesn\'t know, and follows another window\'s', async () => {
    fake.storage.local.data.set('settings:theme', 'sepia');
    await settingsService.init();
    expect(settingsService.theme).toBe('system');

    await fake.storage.local.set({ 'settings:theme': 'light' });
    expect(settingsService.theme).toBe('light');
  });

  it('keeps the default text size until another is picked, and saves it', async () => {
    await settingsService.init();
    expect(settingsService.textSize).toBe('default');

    await settingsService.setTextSize('large');
    expect(settingsService.textSize).toBe('large');
    expect(fake.storage.local.data.get('settings:textSize')).toBe('large');

    settingsService.dispose();
    await settingsService.init();
    expect(settingsService.textSize).toBe('large');
  });

  it('ignores a stored text size it doesn\'t know, and follows another window\'s', async () => {
    fake.storage.local.data.set('settings:textSize', 'huge');
    await settingsService.init();
    expect(settingsService.textSize).toBe('default');

    await fake.storage.local.set({ 'settings:textSize': 'small' });
    expect(settingsService.textSize).toBe('small');
  });

  it('copies notes as typed by default, and saves "Copy notes as plain text"', async () => {
    await settingsService.init();
    expect(settingsService.copyPlainText).toBe(false);

    await settingsService.setCopyPlainText(true);
    expect(settingsService.copyPlainText).toBe(true);
    expect(fake.storage.local.data.get('settings:copyPlainText')).toBe(true);

    settingsService.dispose();
    await settingsService.init();
    expect(settingsService.copyPlainText).toBe(true);
  });

  it('ignores a stored "Copy notes as plain text" that isn\'t a boolean, and follows another window\'s', async () => {
    fake.storage.local.data.set('settings:copyPlainText', 'yes');
    await settingsService.init();
    expect(settingsService.copyPlainText).toBe(false);

    await fake.storage.local.set({ 'settings:copyPlainText': true });
    expect(settingsService.copyPlainText).toBe(true);
  });
});
