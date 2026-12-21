import { DownloadDataComponent } from '#root/dist/src/app/components/download-data/download-data.component.js';
import { StoredItemsSource } from '#root/dist/src/app/lib/ui/stored-items.js';
import { scopeStoreService } from '#root/dist/src/app/services/scope-store/scope-store.service.js';
import { settingsService } from '#root/dist/src/app/services/settings/settings.service.js';
import { installFakeDownloads, uninstallFakeDownloads } from '../../testing/fake-downloads.js';
import { readZip } from '../../testing/unzip.js';
import { KEYS, settle, startPanel } from '../../testing/panel.js';

describe('DownloadDataComponent', () => {
  let panel;
  let component;
  // What Settings reads once for its sections.
  let stored;
  let downloads;

  const mount = async () => {
    const placeholder = document.getElementById('app').appendChild(document.createElement('div'));
    stored?.stop();
    stored = new StoredItemsSource();
    stored.start();
    component = new DownloadDataComponent(placeholder, stored);
    component.render();
    await settle();
  };
  const messages = () => panel.toasts.map(({ message }) => message);
  const fileButton = () => $('.download-data__file');
  const zipButton = () => $('.download-data__zip');

  beforeEach(async () => {
    panel = await startPanel();
    downloads = installFakeDownloads();
  });

  afterEach(async () => {
    component.destroy();
    stored?.stop();
    uninstallFakeDownloads();
    await panel.stop();
  });

  it('offers both downloads in a group labelled "Download everything", described by the text before them, which says they can\'t be imported', async () => {
    await mount();
    const group = $('.download-data');
    expect(group.getAttribute('role')).toBe('group');
    expect(document.getElementById(group.getAttribute('aria-labelledby')).textContent).toBe('Download everything');
    expect($$('.download-data button').map((button) => button.textContent)).toEqual(['Download as one file', 'Download as separate files (.zip)']);
    const text = document.getElementById(fileButton().getAttribute('aria-describedby'));
    expect(zipButton().getAttribute('aria-describedby')).toBe(text.id);
    expect(text.nextElementSibling.contains(fileButton())).toBe(true);
    expect(text.textContent).toContain('can\'t be imported');
    expect(text.textContent).toContain('"Export to a file" under "Backup"');
  });

  it('downloads every site\'s notes and to-dos as one file, a title per site, A to Z', async () => {
    await scopeStoreService.addTodo('site', 'other.org', 'A to-do');
    await scopeStoreService.addNote('page', KEYS.page, 'A note');
    await mount();
    fileButton().click();
    await settle();

    const [file] = await downloads.files();
    expect(/^notelet-everything-\d{4}-\d{2}-\d{2}\.md$/.test(file.name)).toBe(true);
    expect(file.text).toBe('# example.com\n\n## example.com/docs\n\n**Notes**\n\nA note\n\n# other.org\n\n## other.org\n\n**To-dos**\n\n- [ ] A to-do\n');
    expect(messages().at(-1)).toBe(`Downloading 1 note and 1 to-do from 2 sites as “${file.name}”.`);
  });

  it('downloads them as files in one ZIP, a folder per site, in the Format', async () => {
    await settingsService.setFormat('txt');
    await scopeStoreService.addNote('page', KEYS.page, 'A note');
    await scopeStoreService.addTodo('site', 'other.org', 'A to-do');
    await mount();
    zipButton().click();
    await settle();

    const [file] = await downloads.files();
    expect(/^notelet-everything-\d{4}-\d{2}-\d{2}\.zip$/.test(file.name)).toBe(true);
    expect(readZip((await downloads.bytes())[0]).map((entry) => entry.name)).toEqual(['example.com/notes/docs/A note.txt', 'other.org/todos/A to-do.txt']);
    expect(messages().at(-1)).toBe(`Downloading 1 note and 1 to-do from 2 sites as “${file.name}”.`);
  });

  it('reports a failed read, the button usable again', async () => {
    await scopeStoreService.addNote('page', KEYS.page, 'A note');
    await mount();
    const get = spyOn(panel.fake.storage.local, 'get').andCallFake(async () => { throw new Error('Nope.'); });
    await silenceConsole('error', async () => {
      zipButton().click();
      await settle();
    });
    get.restore();
    expect(await downloads.files()).toEqual([]);
    expect(messages().at(-1)).toBe('Couldn\'t download the file. Nope.');
    expect(zipButton().disabled).toBe(false);
  });

  it('makes both unavailable while nothing is stored, saying why, then usable once there is something', async () => {
    await mount();
    for (const button of [fileButton(), zipButton()]) {
      // Still focusable, so its tooltip can say why.
      expect(button.getAttribute('aria-disabled')).toBe('true');
      expect(button.disabled).toBe(false);
      expect([...document.querySelectorAll('a11y-tooltip')].find((tip) => tip.getAttribute('anchor') === button.id).textContent).toBe('No notes or to-dos yet.');
      button.click();
      await settle();
    }
    expect(await downloads.files()).toEqual([]);
    expect(messages()).toEqual([]);

    await scopeStoreService.addNote('page', KEYS.page, 'A note');
    await settle();
    expect(fileButton().hasAttribute('aria-disabled')).toBe(false);
    expect(zipButton().hasAttribute('aria-disabled')).toBe(false);
    expect(document.querySelector('a11y-tooltip')).toBeFalsy();
  });

  it('is disabled while the notes move between storage areas, and leaves no tooltip behind', async () => {
    await mount();
    stored.setBlocked(true);
    expect(fileButton().disabled).toBe(true);
    expect(zipButton().disabled).toBe(true);
    stored.setBlocked(false);
    expect(fileButton().disabled).toBe(false);
    expect(document.querySelectorAll('a11y-tooltip').length).toBe(2);
    component.destroy();
    expect(document.querySelector('a11y-tooltip')).toBeFalsy();
  });
});
