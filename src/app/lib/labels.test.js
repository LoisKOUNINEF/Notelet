import { cutAtWord, firstLine, itemLabel, noteLabel, noteLine, noteMessage, shortLabel, shortPath, todoMessage } from '#root/dist/src/app/lib/labels.js';
import { installFakeChrome, uninstallFakeChrome } from '../testing/fake-chrome.js';

describe('labels', () => {
  beforeEach(() => installFakeChrome());
  afterEach(() => uninstallFakeChrome());

  it('reads the first non-empty line, trimmed, its spaces made single', () => {
    expect(firstLine('\n  \n  Buy   milk\tnow \nand eggs')).toBe('Buy milk now');
    expect(firstLine('   ')).toBe('');
  });

  it('keeps a short label as it is, and cuts a long one at a word, with "…"', () => {
    expect(shortLabel('Buy milk')).toBe('Buy milk');
    expect(shortLabel('Exactly twenty chars')).toBe('Exactly twenty chars');
    expect(shortLabel('Meeting with Paul about the budget')).toBe('Meeting with Paul…');
    expect(shortLabel('Meeting with Paul about the budget').length).toBeLessThan(21);
  });

  it('cuts one long word right at the limit', () => {
    expect(shortLabel('Supercalifragilisticexpialidocious')).toBe('Supercalifragilisti…');
    expect(shortLabel('Supercalifragilisticexpialidocious').length).toBe(20);
  });

  it('keeps a short path as it is', () => {
    expect(shortPath('/')).toBe('/');
    expect(shortPath('/blog')).toBe('/blog');
    const exact = `/${'a'.repeat(29)}`;
    expect(shortPath(exact)).toBe(exact);
  });

  it('cuts a long path in the middle, keeping its first segments and its last one', () => {
    expect(shortPath('/docs/guides/getting-started/install')).toBe('/docs/guides/…/install');
    expect(shortPath('/search/results/page?q=a/b&sort=new')).toBe('/search/…/page?q=a/b&sort=new');
  });

  it('keeps the start and the end of a last segment too long on its own', () => {
    expect(shortPath('/docs/getting-started-with-everything-today')).toBe('/docs/…d-with-everything-today');
    expect(shortPath('/docs/getting-started-with-everything-today').length).toBe(30);
    expect(shortPath(`/${'a'.repeat(20)}${'b'.repeat(20)}`)).toBe(`/${'a'.repeat(14)}…${'b'.repeat(14)}`);
  });

  it('names a note by its name, else its first line, else "untitled"', () => {
    expect(noteMessage('toast_deleted', { name: 'Ideas', text: 'Something else' })).toBe('Note “Ideas” deleted.');
    expect(noteMessage('error_save', { text: '\nFirst line\nSecond' })).toBe('Couldn\'t save note “First line”.');
    expect(noteMessage('error_move_back', { text: '  ' })).toBe('Couldn\'t move note “untitled” back.');
  });

  it('names a note by its first line as it reads, its Markdown removed', () => {
    expect(noteLine('```\n# **Buy** milk\n```')).toBe('# **Buy** milk');
    expect(noteLine('\n# **Buy** milk\nand eggs')).toBe('Buy milk');
    expect(noteLine('- [Milk](https://example.com)')).toBe('Milk (https://example.com)');
    expect(noteLine('12. eggs')).toBe('eggs');
    expect(noteLine('---\n  [Plan](#plan)   ahead')).toBe('Plan ahead');
    expect(noteLine('| **Option** | Size |\n| --- | --- |')).toBe('Option · Size');
    expect(noteMessage('toast_deleted', { text: '> *Quoted* idea' })).toBe('Note “Quoted idea” deleted.');
  });

  it('keeps a to-do\'s text as typed: to-dos aren\'t Markdown', () => {
    expect(todoMessage('toast_deleted', { text: '**urgent**' })).toBe('To-do “**urgent**” deleted.');
    expect(itemLabel('- milk')).toBe('- milk');
  });

  it('names a to-do as a to-do, or as a checklist when it has items', () => {
    expect(todoMessage('toast_marked_done', { text: 'Call back' })).toBe('To-do “Call back” marked as done.');
    expect(todoMessage('error_update', { text: 'Call back', items: [] })).toBe('Couldn\'t update to-do “Call back”.');
    expect(todoMessage('toast_moved_to_site', { text: 'Groceries', items: [{ id: 'a', text: 'Milk', done: false }] })).toBe('Checklist “Groceries” moved to this site.');
  });

  it('labels an item shortly, "untitled" when blank', () => {
    expect(itemLabel('Meeting with Paul about the budget')).toBe('Meeting with Paul…');
    expect(itemLabel(' \n ')).toBe('untitled');
  });
});

describe('cutAtWord', () => {
  it('counts characters, so an emoji at the limit stays whole', () => {
    expect(cutAtWord('😀😀😀😀😀', 3)).toBe('😀😀😀');
    expect(shortLabel('Abcdefghijklmnopqr😀 and more')).toBe('Abcdefghijklmnopqr😀…');
  });

  it('cuts at the last word that fits, a word ending at the limit included', () => {
    expect(cutAtWord('Buy milk and eggs', 8)).toBe('Buy milk');
    expect(cutAtWord('Supercalifragilistic word', 10)).toBe('Supercalif');
  });
});

describe('noteLabel', () => {
  beforeEach(() => installFakeChrome());
  afterEach(() => uninstallFakeChrome());

  it('names a note by its name, else its first line as it reads rendered', () => {
    expect(noteLabel({ name: 'Ideas', text: 'First' })).toBe('Ideas');
    expect(noteLabel({ text: '\n## **Plan** for May\nMore' })).toBe('Plan for May');
  });

  it('cuts a long label at a word, an emoji kept whole', () => {
    expect(noteLabel({ text: 'Word '.repeat(20) })).toBe(`${'Word '.repeat(12).trim()}…`);
    expect(noteLabel({ text: `${'a'.repeat(8)}😀😀 end` }, 10)).toBe(`${'a'.repeat(8)}😀…`);
  });

  it('falls back to a generic name when there is no text to show', () => {
    expect(noteLabel({ text: '---' })).toBe(noteLabel({ text: '' }));
    expect(noteLabel({ text: '' }).length).toBeGreaterThan(0);
  });
});

