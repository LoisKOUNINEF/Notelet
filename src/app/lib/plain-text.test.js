import { noteText, notesText, todoText, todosText } from '#root/dist/src/app/lib/plain-text.js';

const todo = (text, items) => ({ id: text, scope: 'page', key: 'k', text, done: false, doneAt: null, createdAt: 1, updatedAt: 1, ...(items ? { items } : {}) });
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
});
