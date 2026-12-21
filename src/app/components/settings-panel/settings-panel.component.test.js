import { SettingsPanelComponent } from '#root/dist/src/app/components/settings-panel/settings-panel.component.js';
import { scopeStoreService } from '#root/dist/src/app/services/scope-store/scope-store.service.js';
import { settingsService } from '#root/dist/src/app/services/settings/settings.service.js';
import { busListenerCounts, deferred, KEYS, settle, startPanel } from '../../testing/panel.js';

describe('SettingsPanelComponent', () => {
  let panel;
  let settings;

  const radio = (value) => $(`input[name="storage-area"][value="${value}"]`);
  const choose = async (value) => {
    radio(value).checked = true;
    radio(value).dispatchEvent(new window.Event('change', { bubbles: true }));
    await settle();
  };
  const switchTo = async (value) => {
    await choose(value);
    $('.settings-panel__confirm-apply, .settings-panel__confirm-remove').click();
    await settle();
  };

  const section = (title) => $$('.settings-panel__subtitle-text')
    .find((h) => h.textContent === title).closest('.settings-panel__section');
  const sectionButton = (title) => section(title).querySelector('.settings-panel__section-body button');
  const toggle = (title) => section(title).querySelector('.settings-panel__toggle');

  const themeRadio = (value) => $(`input[name="theme"][value="${value}"]`);
  const textSizeRadio = (value) => $(`input[name="text-size"][value="${value}"]`);
  const pickTextSize = async (value) => {
    textSizeRadio(value).checked = true;
    textSizeRadio(value).dispatchEvent(new window.Event('change', { bubbles: true }));
    await settle();
  };
  const pickTheme = async (value) => {
    themeRadio(value).checked = true;
    themeRadio(value).dispatchEvent(new window.Event('change', { bubbles: true }));
    await settle();
  };

  beforeEach(async () => {
    panel = await startPanel();
    // An element target is a placeholder the component replaces: give it one inside #app.
    const placeholder = document.getElementById('app').appendChild(document.createElement('div'));
    settings = new SettingsPanelComponent(placeholder);
    settings.render();
  });

  afterEach(async () => {
    settings.destroy();
    await panel.stop();
  });

  it('folds every section behind its name, all but "Support Notelet"', () => {
    const titles = $$('.settings-panel__subtitle-text').map((title) => title.textContent);
    expect(titles.length).toBe(9);
    titles.filter((title) => title !== 'Support Notelet').forEach((title) => {
      const button = toggle(title);
      expect(button.closest('h3')).toBeTruthy();
      expect(button.querySelector('.settings-panel__chevron').getAttribute('aria-hidden')).toBe('true');
      const body = document.getElementById(button.getAttribute('aria-controls'));
      expect(section(title).contains(body)).toBe(true);
      expect(button.getAttribute('aria-expanded')).toBe('false');
      expect(body.hidden).toBe(true);
    });
  });

  it('always shows "Support Notelet", with no way to fold it', () => {
    expect(toggle('Support Notelet')).toBe(null);
    expect(section('Support Notelet').querySelector('[hidden]')).toBe(null);
    expect(section('Support Notelet').querySelector('.settings-panel__tip').textContent).toBe('Tip on Ko-fi');
  });

  it('explains the word and character count in Help, right after formatting', () => {
    const entries = [...section('Help').querySelectorAll('details')];
    const index = entries.findIndex((details) => details.querySelector('summary').textContent === 'Word and character count');
    expect(index).toBeGreaterThan(0);
    expect(entries[index - 1].querySelector('summary').textContent).toBe('Formatting notes');
    expect(entries[index].querySelector('p').textContent).toContain('including Markdown marks');
  });

  it('explains searching in Help, after the count', () => {
    const entries = [...section('Help').querySelectorAll('details')];
    const index = entries.findIndex((details) => details.querySelector('summary').textContent === 'Searching');
    expect(entries[index - 1].querySelector('summary').textContent).toBe('Word and character count');
    expect(entries[index].querySelector('p').textContent).toContain('the / key');
  });

  it('explains the Markdown notes understand in Help, with its cheat sheet', () => {
    const entry = [...section('Help').querySelectorAll('details')].find((details) => details.querySelector('summary').textContent === 'Formatting notes');
    expect(entry).toBeTruthy();
    const rows = [...entry.querySelectorAll('.markdown-help__row')];
    expect(rows.map((row) => row.querySelector('dt').textContent)[0]).toBe('**Bold**');
    expect(rows[0].querySelector('dd strong').textContent).toBe('Bold');
    // A heading's look only: the panel's headings stay its own.
    expect(entry.querySelector('h3, h4, h5')).toBe(null);
  });

  it('unfolds and folds a section from its name, in place, keeping the focus on it', () => {
    const body = () => document.getElementById(toggle('Help').getAttribute('aria-controls'));
    const question = section('Help').querySelector('details');
    toggle('Help').focus();
    section('Help').querySelector('.settings-panel__subtitle-text').click();
    expect(toggle('Help').getAttribute('aria-expanded')).toBe('true');
    expect(body().hidden).toBe(false);
    expect(document.activeElement).toBe(toggle('Help'));

    question.open = true;
    toggle('Help').click();
    expect(toggle('Help').getAttribute('aria-expanded')).toBe('false');
    expect(body().hidden).toBe(true);
    toggle('Help').click();
    expect(section('Help').querySelector('details')).toBe(question);
    expect(question.open).toBe(true);
  });

  it('keeps the sections unfolded when it renders again', async () => {
    toggle('Backup').click();
    toggle('Where to keep your notes').click();
    await choose('sync');
    expect($('.settings-panel__confirm')).toBeTruthy();
    expect(toggle('Backup').getAttribute('aria-expanded')).toBe('true');
    expect(toggle('Where to keep your notes').getAttribute('aria-expanded')).toBe('true');
    expect(toggle('Help').getAttribute('aria-expanded')).toBe('false');
  });

  it('starts from the sections it\'s given unfolded, and updates them as they\'re toggled', () => {
    settings.destroy();
    const openSections = new Set(['help']);
    settings = new SettingsPanelComponent(document.getElementById('app').appendChild(document.createElement('div')), { openSections });
    settings.render();
    expect(toggle('Help').getAttribute('aria-expanded')).toBe('true');
    expect(toggle('Backup').getAttribute('aria-expanded')).toBe('false');

    toggle('Help').click();
    toggle('Appearance').click();
    expect([...openSections]).toEqual(['appearance']);
  });

  it('shows where notes are kept, in a labelled group', () => {
    expect($('.settings-panel__subtitle-text').textContent).toBe('Where to keep your notes');
    expect($('a11y-radio-group').getAttribute('aria-label')).toBe('Where to keep your notes');
    expect($('a11y-radio-group').hasAttribute('legend')).toBe(false);
    expect(radio('local').checked).toBe(true);
    expect(radio('sync').checked).toBe(false);
  });

  it('moves the notes to sync, confirms it, and keeps the choice focused', async () => {
    toggle('Where to keep your notes').click();
    await scopeStoreService.addNote('page', KEYS.page, 'A');
    await switchTo('sync');

    expect(settingsService.storageArea).toBe('sync');
    expect(panel.fake.storage.sync.data.size).toBe(1);
    expect(radio('sync').checked).toBe(true);
    expect(document.activeElement).toBe(radio('sync'));
    expect(panel.toasts.at(-1)).toEqual({ message: 'Your notes now sync with your Chrome profile.', type: 'success' });
  });

  it('explains a refusal and goes back to the area in use', async () => {
    await scopeStoreService.addNote('page', KEYS.page, 'x'.repeat(9000));
    await switchTo('sync');

    expect(settingsService.storageArea).toBe('local');
    expect(radio('local').checked).toBe(true);
    expect(panel.toasts.at(-1).type).toBe('error');
    expect(panel.toasts.at(-1).message).toContain('too long to sync');
  });

  it('disables the choice while the notes are moving', async () => {
    await choose('sync');
    $('.settings-panel__confirm-apply').click();
    expect($('a11y-radio-group').hasAttribute('disabled')).toBe(true);
    await settle();
    expect($('a11y-radio-group').hasAttribute('disabled')).toBe(false);
  });

  it('follows a change made in another window', async () => {
    await panel.fake.storage.local.set({ 'settings:storageArea': 'sync' });
    expect(radio('sync').checked).toBe(true);
  });

  it('keeps an open help question and the focus when another window switches storage', async () => {
    toggle('Help').click();
    const question = section('Help').querySelector('details');
    question.open = true;
    toggle('Help').focus();
    await panel.fake.storage.local.set({ 'settings:storageArea': 'sync' });
    await settle();
    expect(radio('sync').checked).toBe(true);
    expect(section('Help').querySelector('details')).toBe(question);
    expect(question.open).toBe(true);
    expect(document.activeElement).toBe(toggle('Help'));
  });

  it('reads the storage area once per change for the sections that count notes', async () => {
    const listEverything = spyOn(scopeStoreService, 'listEverything');
    await scopeStoreService.addNote('page', KEYS.page, 'A');
    await settle();
    expect(listEverything.callCount).toBe(1);
    listEverything.restore();
  });

  it('folds the panel side and the keyboard shortcut under "Panel options", like the help questions', () => {
    toggle('Panel options').click();
    const entries = [...section('Panel options').querySelectorAll('details.settings-panel__subsection')];
    expect(entries.map((entry) => entry.querySelector('summary').textContent)).toEqual(['Panel side', 'Keyboard shortcut']);
    expect(entries.every((entry) => !entry.open)).toBe(true);
    expect(section('Help').querySelector('details').classList.contains('settings-panel__subsection')).toBe(true);
  });

  it('opens Chrome\'s side panel and shortcut settings', async () => {
    const button = (text) => [...section('Panel options').querySelectorAll('button')].find((b) => b.textContent === text);
    button('Change it in Chrome settings').click();
    button('Change the shortcut').click();
    await settle();

    expect(panel.fake.tabs.created).toEqual([
      { url: 'chrome://settings/appearance' },
      { url: 'chrome://extensions/shortcuts' },
    ]);
  });

  it('does nothing when the area already in use is picked again', async () => {
    const get = spyOn(panel.fake.storage.local, 'get');
    await choose('local');
    expect(get.callCount).toBe(0);
    get.restore();
    expect(panel.toasts).toEqual([]);
  });

  it('asks before leaving sync, since that removes the synced notes on every device', async () => {
    toggle('Where to keep your notes').click();
    await switchTo('sync');
    await scopeStoreService.addNote('page', KEYS.page, 'Synced note');
    const set = spyOn(panel.fake.storage.local, 'set');

    await choose('local');

    expect(set.callCount).toBe(0);
    set.restore();
    expect(settingsService.storageArea).toBe('sync');
    const confirm = $('.settings-panel__confirm');
    expect(confirm.getAttribute('role')).toBe('group');
    expect($('#settings-confirm-text').textContent).toContain('from all your devices');
    expect(confirm.getAttribute('aria-labelledby')).toBe('settings-confirm-text');
    // Focus stays on the choice: the arrow keys go on moving between the options.
    expect(document.activeElement).toBe(radio('local'));
  });

  it('only previews an option picked (with the arrows too) until it\'s applied', async () => {
    toggle('Where to keep your notes').click();
    await scopeStoreService.addNote('page', KEYS.page, 'A');
    await choose('sync');
    expect(settingsService.storageArea).toBe('local');
    expect(panel.fake.storage.sync.data.size).toBe(0);
    expect(radio('sync').checked).toBe(true);
    expect(document.activeElement).toBe(radio('sync'));
    expect($('#settings-confirm-text').textContent).toContain('will sync with your Chrome profile');
    expect($('.settings-panel__confirm-apply').textContent).toBe('Apply');

    // Back to the area in use: nothing left to apply.
    await choose('local');
    expect($('.settings-panel__confirm')).toBeFalsy();
    expect(document.activeElement).toBe(radio('local'));
  });

  it('cancels an option picked, back to the area in use', async () => {
    toggle('Where to keep your notes').click();
    await choose('sync');
    $('.settings-panel__confirm-cancel').click();
    expect(settingsService.storageArea).toBe('local');
    expect(radio('local').checked).toBe(true);
    expect(document.activeElement).toBe(radio('local'));
    expect($('.settings-panel__confirm')).toBeFalsy();
  });

  it('leaves sync once confirmed', async () => {
    await switchTo('sync');
    await scopeStoreService.addNote('page', KEYS.page, 'Synced note');
    await choose('local');
    $('.settings-panel__confirm-remove').click();
    await settle();

    expect(settingsService.storageArea).toBe('local');
    expect(panel.fake.storage.sync.data.size).toBe(0);
    expect(panel.fake.storage.local.data.has(`notes:page:${KEYS.page}`)).toBe(true);
    expect($('.settings-panel__confirm')).toBeFalsy();
  });

  it('stays on sync when cancelled, with focus back on its choice', async () => {
    toggle('Where to keep your notes').click();
    await switchTo('sync');
    await choose('local');
    $('.settings-panel__confirm-cancel').click();

    expect(settingsService.storageArea).toBe('sync');
    expect(radio('sync').checked).toBe(true);
    expect($('.settings-panel__confirm')).toBeFalsy();
    expect(document.activeElement).toBe(radio('sync'));
  });

  it('leaves nothing behind when closed while the notes are still moving', async () => {
    settings.destroy();
    const baseline = busListenerCounts();
    settings = new SettingsPanelComponent(document.getElementById('app').appendChild(document.createElement('div')));
    settings.render();
    await settle();

    const held = deferred();
    const set = spyOn(panel.fake.storage.sync, 'set').andCallFake(() => held.promise);
    await switchTo('sync');
    // Settings closed before the move ends.
    settings.destroy();
    held.resolve();
    await settle();
    set.restore();

    expect(busListenerCounts()).toEqual(baseline);
    settings = new SettingsPanelComponent(document.getElementById('app').appendChild(document.createElement('div')));
    settings.render();
  });

  it('explains when Chrome\'s settings can\'t be opened', async () => {
    panel.fake.tabs.create = async () => { throw new Error('No tab for you.'); };
    sectionButton('Panel options').click();
    await settle();
    expect(panel.toasts.at(-1)).toEqual({ message: 'Couldn\'t open Chrome\'s settings. No tab for you.', type: 'error', duration: 6000 });
  });

  it('opens the tip page in a new tab', async () => {
    expect(sectionButton('Support Notelet').textContent).toBe('Tip on Ko-fi');
    sectionButton('Support Notelet').click();
    await settle();
    expect(panel.fake.tabs.created).toEqual([{ url: 'https://ko-fi.com/loiskouninef' }]);
  });

  it('explains when the tip page can\'t be opened', async () => {
    panel.fake.tabs.create = async () => { throw new Error('No tab for you.'); };
    sectionButton('Support Notelet').click();
    await settle();
    expect(panel.toasts.at(-1)).toEqual({ message: 'Couldn\'t open the tip page. No tab for you.', type: 'error', duration: 6000 });
  });

  it('names the shortcut keys as the keyboard shows them: ⌘ and ⌥ on macOS, Ctrl and Alt elsewhere', () => {
    const keys = () => $$('.settings-panel kbd').map((k) => k.textContent);
    expect(keys()).toContain('Ctrl');
    expect(keys()).toContain('Alt');
    expect(keys()).not.toContain('⌘');

    Object.defineProperty(window.navigator, 'platform', { value: 'MacIntel', configurable: true });
    try {
      settings.render();
      expect(keys()).toContain('⌘');
      expect(keys()).toContain('⌥');
      expect(keys()).not.toContain('Ctrl');
      expect(keys()).not.toContain('Alt');
    } finally {
      delete window.navigator.platform;
    }
  });

  it('offers help as collapsed questions under a "Help" heading', () => {
    const entries = [...section('Help').querySelectorAll('details')];
    expect(entries.length).toBeGreaterThan(5);
    entries.forEach((entry) => {
      expect(entry.open).toBe(false);
      expect(entry.querySelector('summary').textContent.trim()).not.toBe('');
    });
  });

  const formatRadio = (value) => $(`input[name="format"][value="${value}"]`);
  const pickFormat = async (value) => {
    formatRadio(value).checked = true;
    formatRadio(value).dispatchEvent(new window.Event('change', { bubbles: true }));
    await settle();
  };

  it('format: offers the format of downloads and copies, .md by default, in a labelled group with its note', () => {
    expect($('input[name="copy-plain-text"]')).toBeFalsy();
    const group = formatRadio('md').closest('a11y-radio-group');
    expect(section('Copy and download').contains(group)).toBe(true);
    expect(document.getElementById(group.getAttribute('aria-labelledby')).textContent).toBe('Format');
    expect(document.getElementById(group.getAttribute('aria-describedby')).textContent).toContain('"Copy to clipboard"');
    expect($$('input[name="format"]').map((input) => input.closest('label').textContent.trim())).toEqual(['Markdown (.md)', 'Plain text (.txt)']);
    expect(formatRadio('md').checked).toBe(true);
  });

  it('format: saves it right away, keeping the focus on it', async () => {
    toggle('Copy and download').click();
    formatRadio('txt').focus();
    await pickFormat('txt');
    expect(settingsService.format).toBe('txt');
    expect(panel.fake.storage.local.data.get('settings:zipFormat')).toBe('txt');
    expect(document.activeElement).toBe(formatRadio('txt'));
  });

  it('format: follows it changed in another window', async () => {
    await panel.fake.storage.local.set({ 'settings:zipFormat': 'txt' });
    expect(formatRadio('txt').checked).toBe(true);
    expect(formatRadio('md').checked).toBe(false);
  });

  it('format: says when it couldn\'t be saved, and puts the choice back', async () => {
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded');
    await silenceConsole('error', () => pickFormat('txt'));
    expect(settingsService.format).toBe('md');
    expect(formatRadio('md').checked).toBe(true);
    expect(panel.toasts.at(-1).message).toContain('Couldn\'t save that setting.');
  });

  it('puts the readable downloads in "Copy and download", after Format, and keeps Backup to export and import', () => {
    const copy = section('Copy and download');
    expect([...copy.querySelectorAll('button:not(.settings-panel__toggle)')].map((button) => button.textContent)).toEqual(['Download as one file', 'Download as separate files (.zip)']);
    expect(copy.querySelector('#settings-format-hint').compareDocumentPosition(copy.querySelector('.download-data')) & window.Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect([...section('Backup').querySelectorAll('button:not(.settings-panel__toggle)')].map((button) => button.textContent)).toEqual(['Export to a file', 'Import a file…']);
  });

  it('explains copying in Help', () => {
    const basics = [...section('Help').querySelectorAll('details')][0];
    expect(basics.textContent).toContain('"Copy to clipboard", in a note\'s or to-do\'s "⋯" menu, copies it');
  });

  it('explains downloading in Help, after copying', () => {
    const basics = [...section('Help').querySelectorAll('details')][0];
    expect(basics.textContent).toContain('"Download", in the same menu, saves it as a file, in the "Format" picked in Settings');
  });

  it('appearance: offers the device theme, light and dark, in a labelled group', () => {
    const group = themeRadio('system').closest('a11y-radio-group');
    expect(document.getElementById(group.getAttribute('aria-labelledby')).textContent).toBe('Theme');
    expect($$('input[name="theme"]').map((input) => input.closest('label').textContent.trim()))
      .toEqual(['Use device theme', 'Light', 'Dark']);
    expect(themeRadio('system').checked).toBe(true);
  });

  it('appearance: saves the theme picked right away, keeping the focus on it', async () => {
    toggle('Appearance').click();
    themeRadio('dark').focus();
    await pickTheme('dark');

    expect(settingsService.theme).toBe('dark');
    expect(panel.fake.storage.local.data.get('settings:theme')).toBe('dark');
    expect(document.activeElement).toBe(themeRadio('dark'));
    expect(panel.toasts).toEqual([]);
  });

  it('reminders: two switches, "due today" off while the reminder is, both following other windows', async () => {
    const reminders = $('.settings-panel__reminders');
    const today = $('.settings-panel__reminders-today');
    expect([reminders.checked, today.checked, today.disabled]).toEqual([true, true, false]);

    today.checked = false;
    today.dispatchEvent(new window.Event('change', { bubbles: true }));
    await settle();
    expect(settingsService.remindTodayEnabled).toBe(false);

    reminders.checked = false;
    reminders.dispatchEvent(new window.Event('change', { bubbles: true }));
    await settle();
    expect(settingsService.remindersEnabled).toBe(false);
    expect($('.settings-panel__reminders-today').disabled).toBe(true);

    await panel.fake.storage.local.set({ 'settings:remindersEnabled': true, 'settings:remindTodayEnabled': true });
    await settle();
    expect([$('.settings-panel__reminders').checked, $('.settings-panel__reminders-today').checked, $('.settings-panel__reminders-today').disabled]).toEqual([true, true, false]);
  });

  it('appearance: follows a theme picked in another window', async () => {
    await panel.fake.storage.local.set({ 'settings:theme': 'light' });
    expect(themeRadio('light').checked).toBe(true);
    expect(themeRadio('system').checked).toBe(false);
  });

  it('appearance: offers small, default and large text in a labelled group, default first checked', () => {
    const group = textSizeRadio('default').closest('a11y-radio-group');
    expect(document.getElementById(group.getAttribute('aria-labelledby')).textContent).toBe('Text size (notes and to-dos)');
    expect($$('input[name="text-size"]').map((input) => input.closest('label').textContent.trim())).toEqual(['Small', 'Default', 'Large']);
    expect(textSizeRadio('default').checked).toBe(true);
  });

  it('appearance: saves the text size picked right away, keeping the focus on it', async () => {
    toggle('Appearance').click();
    textSizeRadio('large').focus();
    await pickTextSize('large');
    expect(settingsService.textSize).toBe('large');
    expect(panel.fake.storage.local.data.get('settings:textSize')).toBe('large');
    expect(document.activeElement).toBe(textSizeRadio('large'));
    expect(panel.toasts).toEqual([]);
  });

  it('appearance: follows a text size picked in another window', async () => {
    await panel.fake.storage.local.set({ 'settings:textSize': 'small' });
    expect(textSizeRadio('small').checked).toBe(true);
    expect(textSizeRadio('default').checked).toBe(false);
  });

  it('appearance: says when the text size couldn\'t be saved, and goes back to the one in use', async () => {
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded');
    await silenceConsole('error', () => pickTextSize('small'));
    expect(settingsService.textSize).toBe('default');
    expect(textSizeRadio('default').checked).toBe(true);
    expect(panel.toasts.at(-1).message).toContain('Couldn\'t change the text size.');
  });

  it('appearance: says when the theme couldn\'t be saved, and goes back to the one in use', async () => {
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded');
    await silenceConsole('error', () => pickTheme('dark'));

    expect(settingsService.theme).toBe('system');
    expect(themeRadio('system').checked).toBe(true);
    expect(panel.toasts.at(-1).type).toBe('error');
    expect(panel.toasts.at(-1).message).toContain('Couldn\'t change the appearance.');
  });
});

describe('SettingsPanelComponent - notes by site', () => {
  let panel;
  let settings;
  let opened;

  beforeEach(async () => {
    panel = await startPanel();
    opened = 0;
    settings = new SettingsPanelComponent(document.getElementById('app').appendChild(document.createElement('div')), { onManageSites: () => opened++ });
    settings.render();
  });

  afterEach(async () => {
    settings.destroy();
    await panel.stop();
  });

  it('leads to "Manage by site", first in "Manage notes and to-dos", labelled "Notes by site"', () => {
    const titles = $$('.settings-panel__subtitle-text').map((h) => h.textContent);
    expect(titles).toContain('Manage notes and to-dos');
    expect(titles).not.toContain('Notes by site');
    expect(titles).not.toContain('Delete everything');
    const row = $('.settings-panel__manage-sites').closest('[role="group"]');
    expect(document.getElementById(row.getAttribute('aria-labelledby')).textContent).toBe('Notes by site');
    expect(row.compareDocumentPosition($('.delete-data')) & window.Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    $('.settings-panel__manage-sites').click();
    expect(opened).toBe(1);
  });
});

describe('SettingsPanelComponent - delete everything', () => {
  let panel;
  let settings;

  beforeEach(async () => {
    panel = await startPanel();
    const placeholder = document.getElementById('app').appendChild(document.createElement('div'));
    settings = new SettingsPanelComponent(placeholder);
    settings.render();
    await scopeStoreService.addNote('page', KEYS.page, 'A note');
    await settle();
  });

  afterEach(async () => {
    settings.destroy();
    await panel.stop();
  });

  it('comes right before the backup, with both ways to delete, the help and the tip coming last', () => {
    const titles = $$('.settings-panel__subtitle-text').map((h) => h.textContent);
    expect(titles.indexOf('Manage notes and to-dos')).toBe(titles.indexOf('Backup') - 1);
    expect(titles.slice(-2)).toEqual(['Help', 'Support Notelet']);
    expect($('.backup-data__export')).toBeTruthy();
    expect($('.delete-data__select')).toBeTruthy();
    expect($('.delete-data__all-button').textContent).toBe('Delete all notes and to-dos');
    const group = $('.delete-data__all-button').closest('[role="group"]');
    expect(document.getElementById(group.getAttribute('aria-labelledby')).textContent).toBe('Delete all');
  });

  it('disables them while the notes move to another storage area, keeping the age picked', async () => {
    const select = $('.delete-data__select');
    select.value = '2w';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
    expect($('.delete-data__all-button').disabled).toBe(false);

    const radio = $('input[name="storage-area"][value="sync"]');
    radio.checked = true;
    radio.dispatchEvent(new window.Event('change', { bubbles: true }));
    $('.settings-panel__confirm-apply').click();
    expect($('.delete-data__all-button').disabled).toBe(true);
    expect($('.delete-data__select').disabled).toBe(true);
    await settle();
    expect($('.delete-data__all-button').disabled).toBe(false);
    expect($('.delete-data__select').value).toBe('2w');
  });
});

describe('SettingsPanelComponent in Firefox', () => {
  let panel;
  let settings;

  beforeEach(async () => {
    panel = await startPanel({ browser: 'firefox' });
    const placeholder = document.getElementById('app').appendChild(document.createElement('div'));
    settings = new SettingsPanelComponent(placeholder);
    settings.render();
  });

  afterEach(async () => {
    settings.destroy();
    await panel.stop();
  });

  it('syncs with the Firefox account', async () => {
    const sync = $('input[name="storage-area"][value="sync"]');
    expect(sync.closest('label').textContent).toContain('Synced with your Firefox account');
    sync.checked = true;
    sync.dispatchEvent(new window.Event('change', { bubbles: true }));
    await settle();
    expect($('#settings-confirm-text').textContent).toContain('will sync with your Firefox account');
    $('.settings-panel__confirm-apply').click();
    await settle();
    expect(panel.toasts.at(-1)).toEqual({ message: 'Your notes now sync with your Firefox account.', type: 'success' });
  });

  it('explains where Firefox\'s sidebar side and shortcuts are set, without chrome:// buttons', () => {
    const text = $('.settings-panel').textContent;
    expect(text).toContain('Move sidebar to the right');
    expect($('.settings-panel__shortcut-help').textContent).toContain('Manage Extension Shortcuts');
    expect(text).not.toContain('Chrome');
    expect($$('.settings-panel__section button').some((b) => b.textContent.includes('Chrome settings') || b.textContent === 'Change the shortcut')).toBe(false);
  });
});
