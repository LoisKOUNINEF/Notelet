import { SiteRowComponent } from '#root/dist/src/app/components/site-row/site-row.component.js';
import { dateString } from '#root/dist/src/app/lib/due-dates.js';
import { scopeStoreService } from '#root/dist/src/app/services/scope-store/scope-store.service.js';
import { settingsService } from '#root/dist/src/app/services/settings/settings.service.js';
import { installFakeDownloads, uninstallFakeDownloads } from '../../testing/fake-downloads.js';
import { settle, startPanel } from '../../testing/panel.js';
import { readZip } from '../../testing/unzip.js';

// Deleting is tested from the site manager, where the rows live.
describe('SiteRowComponent', () => {
  let panel;
  let row;

  const site = { site: 'example.com', notes: 2, todos: 1, lastEdited: Date.now() - 2 * 24 * 3600 * 1000 };
  const mount = (currentSite = null) => {
    const placeholder = document.getElementById('app').appendChild(document.createElement('div'));
    row = new SiteRowComponent(placeholder, { ...site, index: 0 }, { currentSite, lastFocus: '.site-manager__select' });
    row.render();
  };

  const items = () => [...document.getElementById('site-row-example.com-menu').querySelectorAll('[role="menuitem"]')];

  beforeEach(async () => {
    panel = await startPanel();
  });

  afterEach(async () => {
    row.destroy();
    await panel.stop();
  });

  it('adds how many of its to-dos are overdue', () => {
    const placeholder = document.getElementById('app').appendChild(document.createElement('div'));
    row = new SiteRowComponent(placeholder, { ...site, overdueTodos: 1, index: 0 }, { currentSite: null, lastFocus: '.site-manager__select' });
    row.render();
    expect($('.site-row__meta').textContent).toBe('2 notes and 1 to-do · 1 overdue · Edited 2 days ago');
  });

  it('shows the site, what it holds and when it was last edited', () => {
    mount();
    expect($('.site-row__name').textContent).toBe('example.com');
    expect($('.site-row__meta').textContent).toBe('2 notes and 1 to-do · Edited 2 days ago');
    expect($('.site-row__meta time').getAttribute('datetime')).toBe(new Date(site.lastEdited).toISOString());
    expect($('.site-row__delete').getAttribute('aria-describedby')).toBe($('.site-row__name').id);
    expect($('.site-row__delete').textContent).toBe('Delete all');
  });

  it('opens another site\'s home page from its card, and offers its actions in a "⋯" menu', () => {
    mount();
    expect($('.site-row__open').tagName).toBe('BUTTON');
    expect($('.site-row__open').title).toBe('https://example.com/');
    expect($('.item-menu__trigger').getAttribute('aria-label')).toBe('More actions for: example.com');
    // Delete before last, "⋯" last, as on every row.
    expect($$('.site-row__actions button').map((b) => b.textContent)).toEqual(['Delete all', '⋯']);
    expect(items().map((el) => [el.textContent, el.getAttribute('aria-disabled')])).toEqual([
      ['Open in a new tab', null],
      ['Move all to this site (3)', 'true'],
      ['Move all to this page (3)', 'true'],
      ['Download as one file (3)', null],
      ['Download as separate files (.zip) (3)', null],
    ]);
  });

  it('disables opening the current site, and moving to it', () => {
    mount('example.com');
    expect($('.site-row__open')).toBeFalsy();
    expect(items().map((el) => [el.textContent, el.getAttribute('aria-disabled')])).toEqual([
      ['Open in a new tab', 'true'],
      ['Move all to this site (3)', 'true'],
      ['Move all to this page (3)', 'true'],
      ['Download as one file (3)', null],
      ['Download as separate files (.zip) (3)', null],
    ]);
  });

  it('offers to move it all to the active tab\'s site or page, when that\'s another site', () => {
    mount('other.org');
    expect(items().slice(1, 3).map((el) => [el.textContent, el.getAttribute('aria-disabled')])).toEqual([
      ['Move all to this site (3)', null],
      ['Move all to this page (3)', null],
    ]);
  });

  const download = async (action = 'download-zip') => {
    items().find((el) => el.dataset.action === action).click();
    await settle();
  };
  const fill = async () => {
    const groceries = await scopeStoreService.addNote('site', 'example.com', 'Milk');
    await scopeStoreService.update('notes', groceries, { name: 'Groceries' });
    // A millisecond later at least, so newer: listed first, it keeps the plain name, the older one gets "(2)".
    for (const start = Date.now(); Date.now() === start;);
    const again = await scopeStoreService.addNote('site', 'example.com', 'Bread');
    await scopeStoreService.update('notes', again, { name: 'groceries' });
    await scopeStoreService.addNote('page', 'https://example.com/docs/install?v=2', '# Setup\nRun it');
    await scopeStoreService.addNote('page', 'https://example.com/', 'Home note');
    await scopeStoreService.addTodo('page', 'https://example.com/docs/install?v=2', 'Check version', [{ id: 'a', text: 'Node', done: true }]);
    await scopeStoreService.addTodo('site', 'example.com', 'Call back');
    await scopeStoreService.addNote('site', 'example.org', 'Other site left out');
  };

  it('downloads everything on the site as a ZIP: notes, then to-dos, a folder per page, and says so', async () => {
    const downloads = installFakeDownloads();
    try {
      await fill();
      mount();
      await download();

      const name = `notelet-example.com-${dateString(new Date())}.zip`;
      expect((await downloads.files()).map(({ name, type }) => ({ name, type }))).toEqual([{ name, type: 'application/zip' }]);
      const entries = readZip((await downloads.bytes())[0]);
      expect(entries.map((entry) => entry.name)).toEqual([
        'notes/groceries.md',
        'notes/Groceries (2).md',
        'notes/home/Home note.md',
        'notes/docs-install v=2/Setup.md',
        'todos/Call back.md',
        'todos/docs-install v=2/Check version.md',
      ]);
      expect(entries.find((entry) => entry.name.endsWith('Setup.md')).text).toBe('# Setup\n\nRun it\n');
      expect(entries.at(-1).text).toBe('# Check version\n\n- [x] Node\n');
      expect(panel.toasts.at(-1)).toEqual({ message: `Downloading 4 notes and 2 to-dos from example.com as “${name}”.`, type: 'success' });
    } finally {
      uninstallFakeDownloads();
    }
  });

  it('puts .txt files in the site\'s ZIP when Settings say so', async () => {
    const downloads = installFakeDownloads();
    try {
      await settingsService.setFormat('txt');
      await fill();
      mount();
      await download();
      expect(readZip((await downloads.bytes())[0]).map((entry) => entry.name)[0]).toBe('notes/groceries.txt');
    } finally {
      uninstallFakeDownloads();
    }
  });

  it('downloads everything on the site as one file: its own items, then each page\'s, notes then to-dos', async () => {
    const downloads = installFakeDownloads();
    try {
      await fill();
      mount();
      await download('download-file');
      const [file] = await downloads.files();
      expect(file.name).toBe(`notelet-example.com-${dateString(new Date())}.md`);
      expect(file.type).toBe('text/markdown;charset=utf-8');
      expect(file.text).toBe("# example.com\n\n**Notes**\n\n## groceries\n\nBread\n\n---\n\n## Groceries\n\nMilk\n\n**To-dos**\n\n- [ ] Call back\n\n# example.com/\n\n**Notes**\n\nHome note\n\n# example.com/docs/install?v=2\n\n**Notes**\n\n## Setup\n\nRun it\n\n**To-dos**\n\n- [x] Check version\n  - [x] Node\n");
      expect(panel.toasts.at(-1).message).toBe(`Downloading 4 notes and 2 to-dos from example.com as “${file.name}”.`);
    } finally {
      uninstallFakeDownloads();
    }
  });

  it('downloads the site as one .txt file with Format .txt, its places underlined', async () => {
    const downloads = installFakeDownloads();
    try {
      await settingsService.setFormat('txt');
      await fill();
      mount();
      await download('download-file');
      expect((await downloads.files())[0].text).toBe("example.com\n===========\n\nNotes\n\ngroceries\n\nBread\n\nGroceries\n\nMilk\n\nTo-dos\n\n- Call back\n\nexample.com/\n============\n\nNotes\n\nHome note\n\nexample.com/docs/install?v=2\n============================\n\nNotes\n\nSetup\nRun it\n\nTo-dos\n\n- Check version\n  - Node\n");
    } finally {
      uninstallFakeDownloads();
    }
  });

  it('marks the active tab\'s site', () => {
    mount('example.com');
    expect($('.site-row__name').textContent).toBe('example.com (current)');
  });
});
