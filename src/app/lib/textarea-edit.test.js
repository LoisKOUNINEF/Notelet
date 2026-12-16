import { applyEdit } from '#root/dist/src/app/lib/textarea-edit.js';

// jsdom has no document.execCommand: these run the setRangeText() stand-in. The undoable path is
// checked in the browsers.
describe('applyEdit', () => {
  let field;
  let inputs;
  const onInput = () => inputs++;

  beforeEach(() => {
    field = document.body.appendChild(document.createElement('textarea'));
    field.value = 'Buy milk now';
    inputs = 0;
    field.addEventListener('input', onInput);
  });

  afterEach(() => {
    field.removeEventListener('input', onInput);
    field.remove();
  });

  it('puts the new text in, sets the selection and fires one input', () => {
    applyEdit(field, { value: 'Buy **milk** now', start: 6, end: 10 });
    expect(field.value).toBe('Buy **milk** now');
    expect([field.selectionStart, field.selectionEnd]).toEqual([6, 10]);
    expect(inputs).toBe(1);
    expect(document.activeElement).toBe(field);
  });

  it('takes text out', () => {
    field.value = '- one\n- ';
    applyEdit(field, { value: '- one\n', start: 6, end: 6 });
    expect(field.value).toBe('- one\n');
    expect(field.selectionStart).toBe(6);
    expect(inputs).toBe(1);
  });

  it('only sets the selection when the text is the same', () => {
    applyEdit(field, { value: 'Buy milk now', start: 0, end: 3 });
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 3]);
    expect(inputs).toBe(0);
  });

  it('uses the browser\'s undoable insert where there is one, firing no input of its own', () => {
    const calls = [];
    document.execCommand = (command, _ui, text) => {
      calls.push([command, text, field.selectionStart, field.selectionEnd]);
      field.setRangeText(text ?? '', field.selectionStart, field.selectionEnd, 'end');
      return true;
    };
    try {
      applyEdit(field, { value: 'Buy **milk** now', start: 6, end: 10 });
      // One range, from the first difference to the last: one undo step.
      expect(calls).toEqual([['insertText', '**milk**', 4, 8]]);
      expect(field.value).toBe('Buy **milk** now');
      expect(inputs).toBe(0);
    } finally {
      delete document.execCommand;
    }
  });

  it('falls back when the browser refuses', () => {
    document.execCommand = () => false;
    try {
      applyEdit(field, { value: 'Buy *milk* now', start: 5, end: 9 });
      expect(field.value).toBe('Buy *milk* now');
      expect(inputs).toBe(1);
    } finally {
      delete document.execCommand;
    }
  });
});
