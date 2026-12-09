import { notesFileText, noteText, notesText, todosFileText, todoText, todosText } from '#root/dist/src/app/lib/plain-text.js';

const todo = (text, items, done = false) => ({ id: text, scope: 'page', key: 'k', text, done, doneAt: null, createdAt: 1, updatedAt: 1, ...(items ? { items } : {}) });
const item = (text, done = false) => ({ id: text, text, done });

describe('plain-text', () => {
  it('gives a note\'s text as typed, Markdown included, without the blank lines around it', () => {
    expect(noteText({ text: '\n\n**Buy** milk\n- eggs  \n\n' })).toBe('**Buy** milk\n- eggs');
  });

  it('puts a note\'s name first, then a blank line', () => {
    expect(noteText({ name: ' Groceries ', text: 'Milk\nBread' })).toBe('Groceries\n\nMilk\nBread');
  });

  it('keeps the indent of a note\'s first line, as in code', () => {
    expect(noteText({ text: '\n    indented()\nnext' })).toBe('    indented()\nnext');
  });

  it('leaves out a note\'s Markdown marks when asked, keeping its list markers', () => {
    expect(noteText({ name: 'Plan', text: '# Today\n**Buy** milk\n- [docs](https://example.com)' }, { plainText: true }))
      .toBe('Plan\n\nToday\nBuy milk\n- docs (https://example.com)');
  });

  it('joins several notes with a blank line, in the order given', () => {
    expect(notesText([{ name: 'A', text: 'One' }, { text: 'Two\n' }, { text: 'Three' }])).toBe('A\n\nOne\n\nTwo\n\nThree');
  });

  it('gives a single to-do as a bullet', () => {
    expect(todoText(todo(' Buy milk '))).toBe('- Buy milk');
  });

  it('indents the next lines of a to-do under its bullet', () => {
    expect(todoText(todo('Call back\nabout the invoice\n\n  and the quote'))).toBe('- Call back\n  about the invoice\n\n    and the quote');
  });

  it('gives a checklist as its name, then a bullet per item, done ones included', () => {
    expect(todoText(todo('Groceries', [item('Milk'), item('Bread', true), item('Eggs\nfree range')])))
      .toBe('Groceries\n- Milk\n- Bread\n- Eggs\n  free range');
  });

  it('gives a to-do with an empty item list as a single one', () => {
    expect(todoText(todo('Lone', []))).toBe('- Lone');
  });

  it('gives several to-dos as one list, a checklist\'s items nested under its name', () => {
    expect(todosText([todo('Call back'), todo('Groceries', [item('Milk'), item('Bread\nwholemeal')]), todo('Water plants')]))
      .toBe('- Call back\n- Groceries\n  - Milk\n  - Bread\n    wholemeal\n- Water plants');
  });

  it('gives nothing for nothing', () => {
    expect(notesText([])).toBe('');
    expect(todosText([])).toBe('');
  });

  describe('files', () => {
    it('gives a note as .txt without its Markdown, ending with a newline', () => {
      expect(notesFileText([{ name: 'Plan', text: '# Today\n**Buy** milk' }], 'txt')).toBe('Plan\n\nToday\nBuy milk\n');
      expect(notesFileText([{ text: 'A' }, { text: '' }, { name: 'B', text: '*b*' }], 'txt')).toBe('A\n\nB\n\nb\n');
    });

    it('gives a note as .md: its name a heading, its own headings one level down, its text as standard Markdown', () => {
      expect(notesFileText([{ name: ' Plan *v2* ', text: '# Today\nMilk\nBread' }], 'md')).toBe('# Plan \\*v2\\*\n\n## Today\n\nMilk\\\nBread\n');
      expect(notesFileText([{ text: '# Today\nMilk' }], 'md')).toBe('# Today\n\nMilk\n');
      expect(notesFileText([{ name: 'Only a name', text: '' }], 'md')).toBe('# Only a name\n');
    });

    it('makes a name on several lines a one-line heading', () => {
      expect(notesFileText([{ name: 'Big\nplan', text: 'x' }], 'md')).toBe('# Big plan\n\nx\n');
    });

    it('separates several notes with a "---" line apart from them in .md', () => {
      expect(notesFileText([{ text: 'One' }, { text: 'Two' }, { name: 'Three', text: 'Three\n---\nmore' }], 'md'))
        .toBe('One\n\n---\n\nTwo\n\n---\n\n# Three\n\nThree\n\n---\n\nmore\n');
    });

    it('gives to-dos as .txt as copied, ending with a newline', () => {
      expect(todosFileText([todo('Groceries', [item('Milk'), item('Bread', true)])], 'txt')).toBe('Groceries\n- Milk\n- Bread\n');
      expect(todosFileText([todo('Call back'), todo('Groceries', [item('Milk')])], 'txt')).toBe('- Call back\n- Groceries\n  - Milk\n');
    });

    it('gives to-dos as a .md task list, done ones checked, their text escaped and next lines hard-broken', () => {
      expect(todosFileText([todo('Call *back*\nabout it\n\n  and more')], 'md')).toBe('- [ ] Call \\*back\\*\\\n  about it\n\n    and more\n');
      expect(todosFileText([todo('Call back'), todo('Groceries', [item('Milk', true), item('# Bread')], true)], 'md'))
        .toBe('- [ ] Call back\n- [x] Groceries\n  - [x] Milk\n  - [ ] \\# Bread\n');
    });

    it('gives a single checklist as .md: its name a heading, then its items', () => {
      expect(todosFileText([todo('Groceries', [item('Milk', true), item('Bread')])], 'md')).toBe('# Groceries\n\n- [x] Milk\n- [ ] Bread\n');
    });

    it('gives an empty file for nothing', () => {
      expect(notesFileText([], 'md')).toBe('');
      expect(todosFileText([], 'txt')).toBe('');
    });
  });
});
