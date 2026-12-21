// Isolated (nutin.config.js): <a11y-textarea> has to be defined in this file's own jsdom window.
import 'a11y-elements/components/textarea';
import { idleWhenBlank, requireText, resetTextValidation } from '#root/dist/src/app/lib/form-fields.js';
import { installFakeChrome, uninstallFakeChrome } from '../testing/fake-chrome.js';

describe('requireText', () => {
  let form;
  let textarea;
  const nodeAbortController = globalThis.AbortController;

  // a11y-elements listens with an AbortSignal: it has to be jsdom's, not Node's.
  beforeAll(() => { globalThis.AbortController = window.AbortController; });
  afterAll(() => { globalThis.AbortController = nodeAbortController; });

  const typed = (value) => {
    textarea.value = value;
    textarea.dispatchEvent(new window.Event('input', { bubbles: true }));
    return textarea.checkValidity();
  };

  beforeEach(() => {
    installFakeChrome();
    form = document.createElement('form');
    form.innerHTML = '<a11y-textarea><a11y-label>Text</a11y-label><textarea required></textarea></a11y-textarea>';
    document.body.append(form);
    textarea = form.querySelector('textarea');
    requireText(textarea);
  });

  afterEach(() => {
    form.remove();
    uninstallFakeChrome();
  });

  it('makes blank text invalid, spaces only included', () => {
    expect(typed('')).toBe(false);
    expect(typed('  \t ')).toBe(false);
    expect(typed(' a ')).toBe(true);
  });

  it('blocks the form\'s submit while the text is blank', () => {
    let submits = 0;
    form.addEventListener('submit', (event) => { event.preventDefault(); submits++; });
    typed('   ');
    form.requestSubmit();
    expect(submits).toBe(0);
    typed('Tickets');
    form.requestSubmit();
    expect(submits).toBe(1);
  });

  it('throws when the textarea has no <a11y-textarea>', () => {
    expect(() => requireText(document.createElement('textarea'))).toThrow();
  });
});

// The composers: an empty field is idle, flagged only by a submit attempt.
describe('show-errors-on="submit" with resetTextValidation', () => {
  let form;
  let textarea;
  const nodeAbortController = globalThis.AbortController;

  beforeAll(() => { globalThis.AbortController = window.AbortController; });
  afterAll(() => { globalThis.AbortController = nodeAbortController; });

  const type = (value) => {
    textarea.value = value;
    textarea.dispatchEvent(new window.Event('input', { bubbles: true }));
  };
  const leave = () => {
    textarea.focus();
    textarea.blur();
  };
  const flagged = () => textarea.getAttribute('aria-invalid') === 'true';

  beforeEach(() => {
    installFakeChrome();
    form = document.createElement('form');
    form.innerHTML = '<a11y-textarea show-errors-on="submit"><a11y-label>Text</a11y-label><textarea required></textarea></a11y-textarea>';
    form.addEventListener('submit', (event) => event.preventDefault());
    document.body.append(form);
    textarea = form.querySelector('textarea');
    requireText(textarea);
  });

  afterEach(() => {
    form.remove();
    uninstallFakeChrome();
  });

  it('doesn\'t flag a field emptied and left', () => {
    type('Tickets');
    type('');
    leave();
    expect(flagged()).toBe(false);
  });

  it('still flags it on a submit attempt, until text is typed', () => {
    type('Tickets');
    type('');
    form.requestSubmit();
    expect(flagged()).toBe(true);
    type('T');
    expect(flagged()).toBe(false);
  });

  it('is pristine again once emptied by code and reset: no error, until the next submit attempt', () => {
    form.requestSubmit();
    type('Tickets');
    textarea.value = '';
    resetTextValidation(textarea);
    expect(flagged()).toBe(false);
    // Still invalid (a submit stays blocked), just not shown: validity read without firing `invalid`.
    expect(textarea.validity.valid).toBe(false);
    leave();
    expect(flagged()).toBe(false);
    form.requestSubmit();
    expect(flagged()).toBe(true);
  });

  it('with idleWhenBlank, drops the error a submit showed once the field is left still blank', () => {
    idleWhenBlank(textarea);
    form.requestSubmit();
    expect(flagged()).toBe(true);
    leave();
    expect(flagged()).toBe(false);
    expect(textarea.validity.valid).toBe(false);
  });

  it('with idleWhenBlank, drops it on an edit that leaves the field blank; text typed clears it too', () => {
    idleWhenBlank(textarea);
    form.requestSubmit();
    type('  ');
    expect(flagged()).toBe(false);
    form.requestSubmit();
    type('Tickets');
    expect(flagged()).toBe(false);
  });

  it('does nothing on a textarea outside an <a11y-textarea>', () => {
    expect(() => resetTextValidation(document.createElement('textarea'))).not.toThrow();
  });
});
