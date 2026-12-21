import { DuePickerComponent } from '#root/dist/src/app/components/due-picker/due-picker.component.js';
import { installFakeChrome, uninstallFakeChrome } from '../../testing/fake-chrome.js';

describe('DuePickerComponent', () => {
  let picker;
  let calls;

  const mount = (options = {}) => {
    const placeholder = document.getElementById('app').appendChild(document.createElement('div'));
    picker = new DuePickerComponent(placeholder, {
      label: 'Due date',
      min: '2026-12-16',
      minMessage: 'Pick today or a later date.',
      onSet: (due) => calls.push(['set', due]),
      onRemove: () => calls.push(['remove']),
      onCancel: () => calls.push(['cancel']),
      ...options,
    });
    picker.render();
  };
  const input = () => $('.due-picker__input');
  const submit = () => $('.due-picker form').requestSubmit();

  beforeEach(() => {
    installFakeChrome();
    calls = [];
  });

  afterEach(() => {
    picker.destroy();
    document.getElementById('app').innerHTML = '';
    delete window.HTMLInputElement.prototype.showPicker;
    uninstallFakeChrome();
  });

  it('labels a required date field, from its minimum on, with Set and Cancel', () => {
    mount({ value: '2026-12-20', describedBy: 'todo-1-text' });
    expect($('.due-picker a11y-label').textContent).toBe('Due date');
    expect(input().required).toBe(true);
    expect(input().getAttribute('min')).toBe('2026-12-16');
    expect(input().value).toBe('2026-12-20');
    expect(input().getAttribute('aria-describedby')).toBe('todo-1-text');
    expect($('.due-picker__field').getAttribute('range-underflow-message')).toBe('Pick today or a later date.');
    expect($$('.due-picker button').map((b) => b.textContent)).toEqual(['Set', 'Cancel']);
  });

  it('offers Remove date only when asked, with its own Set label', () => {
    mount({ canRemove: true, setLabel: 'Postpone' });
    expect($$('.due-picker button').map((b) => b.textContent)).toEqual(['Postpone', 'Remove date', 'Cancel']);
    // Nothing to describe the field: no aria-describedby pointing at nothing.
    expect($('.due-picker__input').hasAttribute('aria-describedby')).toBe(false);
    $('.due-picker__remove').click();
    expect(calls).toEqual([['remove']]);
  });

  it('opens on the field, the browser\'s calendar shown where it allows it', () => {
    mount();
    const opened = [];
    window.HTMLInputElement.prototype.showPicker = function showPicker() { opened.push(this); };
    picker.open();
    expect(document.activeElement).toBe(input());
    expect(opened).toEqual([input()]);

    // Refused (no user action): the focused field is left to type in.
    window.HTMLInputElement.prototype.showPicker = () => { throw new Error('NotAllowedError'); };
    picker.open();
    expect(document.activeElement).toBe(input());
  });

  it('saves only a full date from its minimum on, never while typing', () => {
    mount();
    input().value = '2026-12-24';
    input().dispatchEvent(new window.Event('change', { bubbles: true }));
    expect(calls).toEqual([]);
    submit();
    expect(calls).toEqual([['set', '2026-12-24']]);

    input().value = '2026-12-01';
    submit();
    input().value = '';
    submit();
    expect(calls).toEqual([['set', '2026-12-24']]);
  });

  it('cancels with Cancel or Escape', () => {
    mount();
    $('.due-picker__cancel').click();
    input().dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(calls).toEqual([['cancel'], ['cancel']]);
  });
});
