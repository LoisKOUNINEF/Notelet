import { fileName, localDate, notesFile, todosFile } from '#root/dist/src/app/lib/file-names.js';
import { installFakeChrome, uninstallFakeChrome } from '../testing/fake-chrome.js';

const todo = (text, items) => ({ id: text, scope: 'page', key: 'k', text, done: false, doneAt: null, createdAt: 1, updatedAt: 1, ...(items ? { items } : {}) });
const note = (text, name) => ({ id: text, scope: 'page', key: 'k', text, createdAt: 1, updatedAt: 1, ...(name ? { name } : {}) });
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
    expect(notesFile([note('text', 'Groceries')], 'md', DAY)).toEqual({ name: 'Groceries.md', text: '# Groceries\n\ntext\n', type: 'text/markdown;charset=utf-8' });
    expect(notesFile([note('\n- **Buy** milk\nmore')], 'txt', DAY).name).toBe('Buy milk.txt');
    expect(notesFile([note('```\n```')], 'txt', DAY).name).toBe('notelet-note-2026-12-07.txt');
  });

  it('names several notes after the day', () => {
    expect(notesFile([note('A'), note('B')], 'txt', DAY)).toEqual({ name: 'notelet-notes-2026-12-07.txt', text: 'A\n\nB\n', type: 'text/plain;charset=utf-8' });
  });

  it('names a single to-do after its first line, several after the day', () => {
    expect(todosFile([todo('Call back\nabout it')], 'txt', DAY).name).toBe('Call back.txt');
    expect(todosFile([todo('Groceries', [{ id: 'a', text: 'Milk', done: false }])], 'md', DAY).name).toBe('Groceries.md');
    expect(todosFile([todo('???')], 'md', DAY).name).toBe('notelet-todo-2026-12-07.md');
    expect(todosFile([todo('A'), todo('B')], 'md', DAY)).toEqual({ name: 'notelet-todos-2026-12-07.md', text: '- [ ] A\n- [ ] B\n', type: 'text/markdown;charset=utf-8' });
  });
});
