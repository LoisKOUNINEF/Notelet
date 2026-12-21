import { lineField } from '#root/dist/src/app/lib/form-fields.js';

describe('lineField', () => {
  let form;
  let textarea;
  let submits;
  let listeners;

  const keydown = (key, options = {}) => {
    const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
    textarea.dispatchEvent(event);
    return event;
  };
  const mount = (options) => {
    listeners = lineField(textarea, options);
  };

  beforeEach(() => {
    form = document.getElementById('app').appendChild(document.createElement('form'));
    textarea = form.appendChild(document.createElement('textarea'));
    submits = 0;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      submits++;
    });
  });

  afterEach(() => {
    for (const [target, type, listener] of listeners) target.removeEventListener(type, listener);
    form.remove();
  });

  it('submits its form with Enter, Ctrl/Cmd+Enter too, once, and adds no line', () => {
    mount();
    const event = keydown('Enter');
    expect(event.defaultPrevented).toBe(true);
    keydown('Enter', { ctrlKey: true });
    keydown('Enter', { metaKey: true });
    expect(submits).toBe(3);
    // Shift+Enter neither submits nor adds a line (see below), nor does a key already handled.
    keydown('Enter', { shiftKey: true });
    const handled = new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    handled.preventDefault();
    textarea.dispatchEvent(handled);
    expect(submits).toBe(3);
  });

  it('leaves Enter alone with submitOn: "ctrl-enter", submitting on Ctrl/Cmd+Enter only', () => {
    mount({ submitOn: 'ctrl-enter' });
    expect(keydown('Enter').defaultPrevented).toBe(false);
    expect(submits).toBe(0);
    keydown('Enter', { ctrlKey: true });
    expect(submits).toBe(1);
  });

  it('cancels a line break, whatever key made it', () => {
    mount();
    for (const inputType of ['insertLineBreak', 'insertParagraph']) {
      const event = new window.InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true });
      textarea.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    }
    const text = new window.InputEvent('beforeinput', { inputType: 'insertText', data: 'a', bubbles: true, cancelable: true });
    textarea.dispatchEvent(text);
    expect(text.defaultPrevented).toBe(false);
  });

  it('turns pasted line breaks and tabs into single spaces, the caret after the paste', () => {
    mount();
    textarea.value = 'Buy\r\nmilk\n\n\tand eggs!';
    textarea.setSelectionRange(14, 14);
    textarea.dispatchEvent(new window.Event('input', { bubbles: true }));
    expect(textarea.value).toBe('Buy milk and eggs!');
    expect(textarea.selectionStart).toBe(12);
  });
});
