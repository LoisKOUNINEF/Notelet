import { everythingFile, everythingZip, fileName, siteFile, localDate, notesFile, notesZip, siteZip, todosFile, todosZip, uniqueNames } from '#root/dist/src/app/lib/file-names.js';
import { readZip } from '../testing/unzip.js';
import { installFakeChrome, uninstallFakeChrome } from '../testing/fake-chrome.js';

const todo = (text, items) => ({ id: text, scope: 'page', key: 'k', text, done: false, doneAt: null, createdAt: 1, updatedAt: 1, ...(items ? { items } : {}) });
const note = (text, name, updatedAt = 1) => ({ id: text, scope: 'page', key: 'k', text, createdAt: 1, updatedAt, ...(name ? { name } : {}) });
const DAY = new Date(2026, 11, 7, 23, 59);

describe('file-names', () => {
  beforeEach(() => installFakeChrome());
  afterEach(() => uninstallFakeChrome());

  it('keeps a plain name, accents and emoji included', () => {
    expect(fileName('Idées pour 2027 🎉', 'md', 'fallback')).toBe('Idées pour 2027 🎉.md');
  });

  it('leaves out the characters no system accepts, and makes spaces single', () => {
    expect(fileName('a/b\\c:d*e?f"g<h>i|j', 'txt', 'x')).toBe('a b c d e f g h i j.txt');
    expect(fileName('tab\there\u0000 and\u007f  more', 'txt', 'x')).toBe('tab here and more.txt');
  });

  it('drops dots and spaces at either end', () => {
    expect(fileName(' ..notes.. ', 'md', 'x')).toBe('notes.md');
    expect(fileName('Plan v2.', 'txt', 'x')).toBe('Plan v2.txt');
  });

  it('gives a name Windows keeps for a device a "_", whatever follows it after a dot', () => {
    expect(fileName('CON', 'txt', 'x')).toBe('CON_.txt');
    expect(fileName('nul.backup', 'md', 'x')).toBe('nul.backup_.md');
    expect(fileName('com1', 'md', 'x')).toBe('com1_.md');
    expect(fileName('Console', 'md', 'x')).toBe('Console.md');
  });

  it('cuts a long name to 50 characters at a word, never inside an emoji', () => {
    const long = 'The quick brown fox jumps over the lazy dog and keeps on running';
    expect(fileName(long, 'md', 'x')).toBe('The quick brown fox jumps over the lazy dog and.md');
    expect(fileName('🎉'.repeat(60), 'md', 'x')).toBe(`${'🎉'.repeat(50)}.md`);
    expect(fileName('x'.repeat(60), 'md', 'x')).toBe(`${'x'.repeat(50)}.md`);
  });

  it('falls back when nothing is left', () => {
    expect(fileName(' ?*. ', 'txt', 'notelet-note-2026-12-07')).toBe('notelet-note-2026-12-07.txt');
  });

  it('writes a day as YYYY-MM-DD in the user\'s time zone', () => {
    expect(localDate(DAY)).toBe('2026-12-07');
    expect(localDate(new Date(2027, 0, 5))).toBe('2027-01-05');
  });

  it('names a single note after its name, else its first line without Markdown', () => {
    expect(notesFile([note('text', 'Groceries')], 'md', DAY)).toEqual({ name: 'Groceries.md', data: '# Groceries\n\ntext\n', type: 'text/markdown;charset=utf-8' });
    expect(notesFile([note('\n- **Buy** milk\nmore')], 'txt', DAY).name).toBe('Buy milk.txt');
    expect(notesFile([note('```\n```')], 'txt', DAY).name).toBe('notelet-note-2026-12-07.txt');
  });

  it('names several notes after the day', () => {
    expect(notesFile([note('A'), note('B')], 'txt', DAY)).toEqual({ name: 'notelet-notes-2026-12-07.txt', data: 'A\n\nB\n', type: 'text/plain;charset=utf-8' });
  });

  it('names a single to-do after its first line, several after the day', () => {
    expect(todosFile([todo('Call back\nabout it')], 'txt', DAY).name).toBe('Call back.txt');
    expect(todosFile([todo('Groceries', [{ id: 'a', text: 'Milk', done: false }])], 'md', DAY).name).toBe('Groceries.md');
    expect(todosFile([todo('???')], 'md', DAY).name).toBe('notelet-todo-2026-12-07.md');
    expect(todosFile([todo('A'), todo('B')], 'md', DAY)).toEqual({ name: 'notelet-todos-2026-12-07.md', data: '- [ ] A\n- [ ] B\n', type: 'text/markdown;charset=utf-8' });
  });

  it('numbers a repeated name as browsers do, ignoring case and Unicode normalization', () => {
    expect(uniqueNames(['Groceries.md', 'groceries.md', 'Groceries.md', 'Plan.md'])).toEqual(['Groceries.md', 'groceries (2).md', 'Groceries (3).md', 'Plan.md']);
    expect(uniqueNames(['Groceries (2).md', 'Groceries.md', 'Groceries.md'])).toEqual(['Groceries (2).md', 'Groceries.md', 'Groceries (3).md']);
    expect(uniqueNames(['Café.md', 'Café.md'])).toEqual(['Café.md', 'Café (2).md']);
    expect(uniqueNames(['.md', '.md'])).toEqual(['.md', '.md (2)']);
  });

  it('gives notes as a ZIP of one file each, in order, named and dated as their own downloads', () => {
    const edited = new Date(2026, 10, 3, 9, 30).getTime();
    const file = notesZip([note('text', 'Groceries', edited), note('Ideas\nmore'), note('other', 'Groceries')], 'md', DAY);
    expect(file.name).toBe('notelet-notes-2026-12-07.zip');
    expect(file.type).toBe('application/zip');
    const entries = readZip(file.data);
    expect(entries.map((entry) => entry.name)).toEqual(['Groceries.md', 'Ideas.md', 'Groceries (2).md']);
    expect(entries.map((entry) => entry.text)).toEqual(['# Groceries\n\ntext\n', 'Ideas\\\nmore\n', '# Groceries\n\nother\n']);
    expect(entries[0].date).toBe(((2026 - 1980) << 9) | (11 << 5) | 3);
  });

  it('gives to-dos as a ZIP of one file each, as .txt when asked', () => {
    const file = todosZip([todo('Call back'), todo('Groceries', [{ id: 'a', text: 'Milk', done: true }])], 'txt', DAY);
    expect(file.name).toBe('notelet-todos-2026-12-07.zip');
    expect(readZip(file.data).map(({ name, text }) => ({ name, text }))).toEqual([
      { name: 'Call back.txt', text: '- Call back\n' },
      { name: 'Groceries.txt', text: 'Groceries\n- Milk\n' },
    ]);
  });

  it('keeps a folder\'s dots out of the numbering, and numbers folders whole when asked', () => {
    expect(uniqueNames(['notes/v1.2/Plan', 'notes/v1.2/Plan'])).toEqual(['notes/v1.2/Plan', 'notes/v1.2/Plan (2)']);
    expect(uniqueNames(['docs.v2', 'docs.v2'], false)).toEqual(['docs.v2', 'docs.v2 (2)']);
  });

  it('names a site\'s page folders after their path, the home page "home", the same for notes and to-dos', () => {
    const lists = [
      { kind: 'notes', scope: 'site', key: 'example.com', items: [note('Site')] },
      { kind: 'notes', scope: 'page', key: 'https://example.com/', items: [note('Home')] },
      { kind: 'notes', scope: 'page', key: 'https://example.com/a/b:c', items: [note('Deep')] },
      { kind: 'notes', scope: 'page', key: 'https://example.com/home', items: [note('Other home')] },
      { kind: 'todos', scope: 'page', key: 'https://example.com/a/b:c', items: [todo('Do')] },
    ];
    const file = siteZip('example.com', lists, 'txt', DAY);
    expect(file.name).toBe('notelet-example.com-2026-12-07.zip');
    expect(readZip(file.data).map((entry) => entry.name)).toEqual([
      'notes/Site.txt', 'notes/home/Home.txt', 'notes/a-b c/Deep.txt', 'notes/home (2)/Other home.txt', 'todos/a-b c/Do.txt',
    ]);
  });

  it('puts every site in its own folder, A to Z, each holding what its own ZIP holds', () => {
    const sites = new Map([
      ['other.org', [{ kind: 'todos', scope: 'site', key: 'other.org', items: [todo('Call')] }]],
      ['example.com', [
        { kind: 'notes', scope: 'site', key: 'example.com', items: [note('Site')] },
        { kind: 'notes', scope: 'page', key: 'https://example.com/a', items: [note('Page')] },
      ]],
    ]);
    const file = everythingZip(sites, 'md', DAY);
    expect(file.name).toBe('notelet-everything-2026-12-07.zip');
    expect(file.type).toBe('application/zip');
    const entries = readZip(file.data);
    expect(entries.map((entry) => entry.name)).toEqual(['example.com/notes/Site.md', 'example.com/notes/a/Page.md', 'other.org/todos/Call.md']);
    expect(entries[2].text).toBe('- [ ] Call\n');
  });

  it('fits a named note\'s smallest heading under a site, a page and its name: "######"', () => {
    const named = { ...note('# Large\n## Medium\n### Small', 'Plan') };
    const sites = new Map([['example.com', [{ kind: 'notes', scope: 'page', key: 'https://example.com/a', items: [named] }]]]);
    expect(everythingFile(sites, 'md', DAY).data).toBe("# example.com\n\n## example.com/a\n\n**Notes**\n\n### Plan\n\n#### Large\n\n##### Medium\n\n###### Small\n");
    expect(siteFile('example.com', sites.get('example.com'), 'md', DAY).data).toBe("# example.com/a\n\n**Notes**\n\n## Plan\n\n### Large\n\n#### Medium\n\n##### Small\n");
  });

  it('escapes Markdown in site and page headings, and leaves out a kind a place has none of', () => {
    const lists = [{ kind: 'todos', scope: 'page', key: 'https://example.com/a_b_c/#x', items: [todo('*Do*')] }];
    expect(siteFile('example.com', lists, 'md', DAY).data).toBe("# example.com/a\\_b\\_c/\n\n**To-dos**\n\n- [ ] \\*Do\\*\n");
  });

  it('keeps sites whose folder names would clash apart', () => {
    const lists = (text) => [{ kind: 'notes', scope: 'site', key: 'k', items: [note(text)] }];
    const file = everythingZip(new Map([['a:b.com', lists('One')], ['a b.com', lists('Two')]]), 'txt', DAY);
    expect(readZip(file.data).map((entry) => entry.name)).toEqual(['a b.com/notes/Two.txt', 'a b.com (2)/notes/One.txt']);
  });
});
