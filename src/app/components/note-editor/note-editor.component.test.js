import { SidebarComponent } from '#root/dist/src/app/components/sidebar/sidebar.component.js';
import { scopeStoreService } from '#root/dist/src/app/services/scope-store/scope-store.service.js';
import { KEYS, keydown, settle, startPanel, typeInto } from '../../testing/panel.js';
import { refusesBlank } from '../../testing/fields.js';

// Opened from its note's Edit button, in the panel.
describe('NoteEditorComponent', () => {
  let panel;
  let sidebar;
  let note;

  const editor = () => $('.note-editor');
  const textarea = () => $('.note-editor__input');
  const save = async () => {
    $('.note-editor button[type="submit"]').click();
    await settle();
  };
  const stored = async () => (await scopeStoreService.load(KEYS)).page.notes[0];

  beforeEach(async () => {
    panel = await startPanel();
    note = await scopeStoreService.addNote('page', KEYS.page, 'Trip');
    sidebar = new SidebarComponent('#app');
    sidebar.render();
    await settle();
    $(`[data-note-id="${note.id}"] .note-item__edit`).click();
  });

  afterEach(async () => {
    sidebar.destroy();
    await panel.stop();
  });

  const toolbar = () => $('.note-editor a11y-toolbar');
  const button = (label) => $$('.note-editor .format-toolbar__button').find((b) => b.getAttribute('aria-label') === label);
  const select = (start, end = start) => textarea().setSelectionRange(start, end);

  // Its role and single Tab stop come from <a11y-toolbar> (tested in a11y-elements, not defined here).
  it('toolbar: is named, and controls the field below it', () => {
    expect(toolbar().getAttribute('aria-label')).toBe('Format text');
    expect(toolbar().getAttribute('aria-controls')).toBe(textarea().id);
    expect(textarea().id).toBe(`note-${note.id}-input`);
    expect(toolbar().closest('.format-toolbar').nextElementSibling).toBe(textarea());
  });

  it('toolbar: names each button\'s shortcut and marks in its tooltip', () => {
    const tip = (label) => $$('a11y-tooltip').find((t) => t.getAttribute('anchor') === button(label).id)?.textContent;
    expect(tip('Bold')).toBe('Bold (Ctrl+B): **text**');
    expect(tip('Italic')).toBe('Italic (Ctrl+I): *text*');
    expect(tip('Bulleted list')).toBe('Bulleted list (Ctrl+Shift+8): - item');
    expect(tip('Numbered list')).toBe('Numbered list (Ctrl+Shift+7): 1. item');
    expect(tip('Heading')).toBe('Heading: # text');
    expect(tip('Preview')).toBe('Preview');
    expect(tip('Formatting help')).toBe('Formatting help');
  });

  it('toolbar: previews the text until pressed again, the edit, its selection and undo kept', () => {
    typeInto(textarea(), 'Trip to **Rome**');
    textarea().setSelectionRange(8, 16);
    const preview = $('.note-editor .markdown-preview');
    button('Preview').click();
    expect(button('Preview').getAttribute('aria-pressed')).toBe('true');
    expect(textarea().hidden).toBe(true);
    expect(preview.getAttribute('role')).toBe('region');
    expect(preview.getAttribute('aria-label')).toBe('Preview of the note');
    expect(preview.innerHTML).toBe('<p>Trip to <strong>Rome</strong></p>');
    // The format buttons do nothing meanwhile, nor do their keys.
    expect(button('Bold').disabled).toBe(true);
    button('Bold').click();
    expect(textarea().value).toBe('Trip to **Rome**');
    button('Preview').click();
    expect(textarea().hidden).toBe(false);
    expect(preview.hidden).toBe(true);
    expect(button('Bold').disabled).toBe(false);
    expect(textarea().value).toBe('Trip to **Rome**');
    expect([textarea().selectionStart, textarea().selectionEnd]).toEqual([8, 16]);
  });

  it('toolbar: says so when there is nothing to preview, and shows the field again when it\'s refused empty', () => {
    typeInto(textarea(), '  ');
    button('Preview').click();
    expect($('.note-editor .markdown-preview').textContent).toBe('Nothing to preview yet.');
    textarea().dispatchEvent(new window.Event('invalid'));
    expect(textarea().hidden).toBe(false);
    expect(button('Preview').getAttribute('aria-pressed')).toBe('false');
  });

  it('toolbar: saves bold and italic with the spaces typed inside their marks tidied', async () => {
    typeInto(textarea(), '**Trip **to *Rome *now, ** spaced **');
    await save();
    expect((await stored()).text).toBe('**Trip** to *Rome* now, ** spaced **');
  });

  it('toolbar: puts a space before a letter typed right after bold marks', () => {
    typeInto(textarea(), '**Trip**');
    textarea().setSelectionRange(8, 8);
    const type = (data) => {
      const event = new window.InputEvent('beforeinput', { inputType: 'insertText', data, bubbles: true, cancelable: true });
      textarea().dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(type(',')).toBe(false);
    expect(type('x')).toBe(true);
    expect(textarea().value).toBe('**Trip** x');
    expect(textarea().selectionStart).toBe(10);
  });

  it('toolbar: formats the selection, the focus and selection back in the field, as an input', () => {
    let inputs = 0;
    textarea().addEventListener('input', () => inputs++);
    select(0, 4);
    button('Bold').focus();
    button('Bold').click();
    expect(textarea().value).toBe('**Trip**');
    expect(document.activeElement).toBe(textarea());
    expect([textarea().selectionStart, textarea().selectionEnd]).toEqual([2, 6]);
    expect(inputs).toBe(1);
    button('Bold').click();
    expect(textarea().value).toBe('Trip');
    button('Bulleted list').click();
    expect(textarea().value).toBe('- Trip');
    button('Numbered list').click();
    expect(textarea().value).toBe('1. Trip');
  });

  it('toolbar: keeps the field\'s focus when a button is pressed with the mouse', () => {
    const press = new window.MouseEvent('mousedown', { bubbles: true, cancelable: true });
    button('Italic').dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
  });

  it('toolbar: sets a heading from its menu, and takes it off', () => {
    const item = (label) => $$(`#note-${note.id}-format-heading-menu [role="menuitem"]`).find((m) => m.textContent === label);
    select(2);
    item('Medium heading').click();
    expect(textarea().value).toBe('## Trip');
    expect(document.activeElement).toBe(textarea());
    item('Normal text').click();
    expect(textarea().value).toBe('Trip');
  });

  it('toolbar: has the shortcuts in the field, and Ctrl+Enter still saves', async () => {
    select(0, 4);
    keydown(textarea(), 'b', { code: 'KeyB', ctrlKey: true });
    expect(textarea().value).toBe('**Trip**');
    keydown(textarea(), 'i', { code: 'KeyI', ctrlKey: true });
    expect(textarea().value).toBe('***Trip***');
    keydown(textarea(), '*', { code: 'Digit8', ctrlKey: true, shiftKey: true });
    expect(textarea().value).toBe('- ***Trip***');
    keydown(textarea(), '&', { code: 'Digit7', ctrlKey: true, shiftKey: true });
    expect(textarea().value).toBe('1. ***Trip***');
    // Ctrl+8 without Shift, Cmd+B on another system, Alt: nothing.
    keydown(textarea(), '8', { code: 'Digit8', ctrlKey: true });
    keydown(textarea(), 'b', { code: 'KeyB', metaKey: true });
    keydown(textarea(), 'b', { code: 'KeyB', ctrlKey: true, altKey: true });
    expect(textarea().value).toBe('1. ***Trip***');
    keydown(textarea(), 'Enter', { ctrlKey: true });
    await settle();
    expect(editor()).toBeFalsy();
    expect((await stored()).text).toBe('1. ***Trip***');
  });

  it('toolbar: goes on with a list on Enter, ends it on an empty item, and leaves other lines alone', () => {
    typeInto(textarea(), '- milk');
    select(6);
    const enter = () => {
      const event = new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      textarea().dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(enter()).toBe(true);
    expect(textarea().value).toBe('- milk\n- ');
    expect(textarea().selectionStart).toBe(9);
    expect(enter()).toBe(true);
    expect(textarea().value).toBe('- milk\n');
    expect(enter()).toBe(false);
  });

  it('toolbar: leaves no tooltip or menu behind once the edit is over', async () => {
    const own = () => $$('a11y-tooltip, a11y-dropdown').filter((o) => o.getAttribute('anchor')?.startsWith(`note-${note.id}-format`));
    expect(own().length).toBe(8);
    $('.note-editor__actions button[type="button"]').click();
    await settle();
    expect(own().length).toBe(0);
  });

  it('shows and hides the Markdown cheat sheet, in place, the edit kept', () => {
    textarea().value = 'Trip to **Rome**';
    const toggle = $('.note-editor .format-toolbar__help');
    const sheet = () => document.getElementById(toggle.getAttribute('aria-controls'));
    expect(sheet().id).toBe(`note-${note.id}-markdown-help`);
    expect(sheet().hidden).toBe(true);
    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(sheet().hidden).toBe(false);
    expect(textarea().value).toBe('Trip to **Rome**');
    toggle.click();
    expect(sheet().hidden).toBe(true);
  });

  it('opens with the text focused, and no checklist', () => {
    expect(document.activeElement).toBe(textarea());
    expect(textarea().value).toBe('Trip');
    expect($('.checklist-field__input')).toBeFalsy();
    expect($$('.note-editor button:not(.format-toolbar__button)').map((b) => b.textContent)).toEqual(['Save', 'Cancel']);
    expect($$('.note-editor .format-toolbar__button').map((b) => b.getAttribute('aria-label'))).toEqual(['Bold', 'Italic', 'Bulleted list', 'Numbered list', 'Heading', 'Preview', 'Formatting help']);
  });

  it('saves the trimmed text', async () => {
    textarea().value = '  Trip to Lisbon  ';
    await save();
    expect((await stored()).text).toBe('Trip to Lisbon');
    expect(editor()).toBeFalsy();
  });

  it('refuses to save an empty note and stays in edit mode', async () => {
    expect(refusesBlank(textarea())).toBe(true);
    textarea().value = '   ';
    await save();
    expect(editor()).toBeTruthy();
    expect((await stored()).text).toBe('Trip');
  });

  it('cancels with Escape, without saving', async () => {
    textarea().value = 'Discarded';
    keydown(textarea(), 'Escape');
    expect(editor()).toBeFalsy();
    expect(document.activeElement).toBe($(`[data-note-id="${note.id}"] .note-item__edit`));
    expect((await stored()).text).toBe('Trip');
  });

  it('has an optional name field above the text, empty for an unnamed note', () => {
    const nameField = $('.note-editor__name');
    expect(nameField.value).toBe('');
    expect($('.note-editor__name-field a11y-label').textContent).toBe('Name (optional)');
    expect(nameField.compareDocumentPosition(textarea()) & window.Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('goes on to the text with Enter in the name, and saves both with Ctrl+Enter', async () => {
    const nameField = $('.note-editor__name');
    nameField.value = '  Packing  ';
    keydown(nameField, 'Enter');
    expect(document.activeElement).toBe(textarea());
    expect(editor()).toBeTruthy();

    keydown(nameField, 'Enter', { ctrlKey: true });
    await settle();
    const saved = await stored();
    expect(saved.name).toBe('Packing');
    expect(saved.text).toBe('Trip');
  });

  it('cancels with Escape in the name', async () => {
    $('.note-editor__name').value = 'Discarded';
    keydown($('.note-editor__name'), 'Escape');
    await settle();
    expect(editor()).toBeFalsy();
    expect((await stored()).name).toBeUndefined();
  });

  it('takes a name of any length, wrapping like a checklist\'s name (no line breaks)', async () => {
    const nameField = $('.note-editor__name');
    expect(nameField.tagName).toBe('TEXTAREA');
    expect(nameField.closest('a11y-textarea').classList.contains('line-field')).toBe(true);
    expect(nameField.hasAttribute('maxlength')).toBe(false);

    nameField.value = 'Packing\nlist';
    nameField.dispatchEvent(new window.Event('input', { bubbles: true }));
    expect(nameField.value).toBe('Packing list');

    const long = 'A long name '.repeat(20).trim();
    nameField.value = long;
    await save();
    expect((await stored()).name).toBe(long);
  });

  it('leaves Shift+Enter in the name alone (no line, no move)', () => {
    const nameField = $('.note-editor__name');
    nameField.focus();
    keydown(nameField, 'Enter', { shiftKey: true });
    expect(document.activeElement).toBe(nameField);
  });

  it('saves with Ctrl+Enter and cancels with Escape from its buttons too', async () => {
    const button = (label) => $$('.note-editor button').find((b) => b.textContent === label);
    textarea().value = 'Trip to Porto';
    keydown(button('Save'), 'Enter', { ctrlKey: true });
    await settle();
    expect((await stored()).text).toBe('Trip to Porto');
    expect(editor()).toBeFalsy();

    $(`[data-note-id="${note.id}"] .note-item__edit`).click();
    textarea().value = 'Discarded';
    keydown(button('Cancel'), 'Escape');
    await settle();
    expect(editor()).toBeFalsy();
    expect((await stored()).text).toBe('Trip to Porto');
  });

  it('removes the name when it\'s left blank', async () => {
    await scopeStoreService.update('notes', note, { name: 'Packing' });
    await settle();
    $(`[data-note-id="${note.id}"] .note-item__edit`).click();
    expect($('.note-editor__name').value).toBe('Packing');
    $('.note-editor__name').value = '   ';
    await save();
    expect((await stored()).name).toBeFalsy();
    expect($('.note-item__name')).toBeFalsy();
  });

  it('shows the text\'s length beside the buttons, described with the field', () => {
    const count = $('.note-editor__count');
    expect(count.textContent).toBe('1 word · 4 characters');
    expect(count.id).toBe(`note-${note.id}-count`);
    expect(textarea().getAttribute('aria-describedby').split(' ')).toContain(count.id);
    expect(count.getAttribute('aria-live')).toBe(null);
    expect(count.nextElementSibling.matches('button[type="submit"]')).toBe(true);
  });

  it('counts as you type, in place: the field keeps its focus', () => {
    useFakeTimers();
    try {
      const field = textarea();
      field.focus();
      typeInto(field, 'Trip to **Rome**\nand back');
      runAllTimers();
      expect($('.note-editor__count').textContent).toBe('5 words · 24 characters');
      expect(textarea()).toBe(field);
      expect(document.activeElement).toBe(field);
    } finally {
      useRealTimers();
    }
  });

  it('counts a restored draft from the start', () => {
    typeInto(textarea(), 'Trip to Rome');
    $('#scope-tab-site').click();
    $('#scope-tab-page').click();
    expect(textarea().value).toBe('Trip to Rome');
    expect($('.note-editor__count').textContent).toBe('3 words · 12 characters');
  });

  it('keeps an unsaved name as a draft across a tab switch', () => {
    $('.note-editor__name').value = 'Half-named';
    $('#scope-tab-site').click();
    $('#scope-tab-page').click();
    expect($('.note-editor__name').value).toBe('Half-named');
    expect(textarea().value).toBe('Trip');
  });
});
