import { hasRequestedFocus } from '#root/dist/src/app/lib/focus.js';
import { NoteComposerComponent } from '#root/dist/src/app/components/note-composer/note-composer.component.js';
import { scopeStoreService } from '#root/dist/src/app/services/scope-store/scope-store.service.js';
import { KEYS, keydown, settle, startPanel, typeInto } from '../../testing/panel.js';
import { refusesBlank } from '../../testing/fields.js';

describe('NoteComposerComponent', () => {
  let panel;
  let composer;

  const mount = (scope) => {
    const placeholder = document.getElementById('app').appendChild(document.createElement('div'));
    composer = new NoteComposerComponent(placeholder, { scope, key: KEYS[scope] });
    composer.render();
  };
  const input = () => $('.note-composer__input');

  beforeEach(async () => {
    panel = await startPanel();
  });

  afterEach(async () => {
    composer.destroy();
    await panel.stop();
  });

  it('labels the field with its scope', () => {
    mount('site');
    expect($('a11y-label').textContent).toBe('New note for this site');
    expect(refusesBlank(input())).toBe(true);
  });

  it('flags its empty field only on a submit attempt, not when left', () => {
    mount('page');
    expect($('a11y-textarea').getAttribute('show-errors-on')).toBe('submit');
  });

  it('adds the trimmed note to its scope', async () => {
    mount('site');
    typeInto(input(), '\n  Site-wide  \n');
    $('button[type="submit"]').click();
    await settle();

    expect((await scopeStoreService.load(KEYS)).site.notes.map((n) => n.text)).toEqual(['Site-wide']);
  });

  it('gives the text back and explains when the note can\'t be saved', async () => {
    mount('page');
    typeInto(input(), 'Keep me');
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    $('button[type="submit"]').click();
    await settle();

    expect(input().value).toBe('Keep me');
    expect(panel.toasts.at(-1)).toEqual({ message: 'Couldn\'t add note “Keep me”. Quota exceeded.', type: 'error', duration: 6000 });
    // Nothing left asking for the focus: a later re-render won't pull it back to this field.
    expect(hasRequestedFocus()).toBe(false);
  });

  const count = () => $('.note-composer__count');
  // Runs `test` with the frames the count waits for under control: `frame()` runs them.
  const withFrames = async (test) => {
    useFakeTimers();
    try {
      await test(() => runAllTimers());
    } finally {
      useRealTimers();
    }
  };

  it('shows the text\'s length only once something is typed, described with the field', () => withFrames((frame) => {
    mount('page');
    expect(count().hidden).toBe(true);
    expect(count().textContent).toBe('');
    expect(count().id).toBe('note-composer-page-count');
    expect(input().getAttribute('aria-describedby').split(' ')).toContain(count().id);

    typeInto(input(), 'Buy milk');
    frame();
    expect(count().hidden).toBe(false);
    expect(count().textContent).toBe('2 words · 8 characters');
  }));

  it('hides the length again once the note is added', async () => {
    await withFrames((frame) => {
      mount('page');
      typeInto(input(), 'Buy milk');
      frame();
      $('button[type="submit"]').click();
      expect(count().hidden).toBe(true);
      expect(count().textContent).toBe('');
    });
    await settle();
  });

  it('counts the text given back after a failed save', async () => {
    mount('page');
    typeInto(input(), 'Keep me');
    panel.fake.storage.local.failNextSet = new Error('Quota exceeded.');
    $('button[type="submit"]').click();
    await settle();
    expect(input().value).toBe('Keep me');
    expect(count().hidden).toBe(false);
    expect(count().textContent).toBe('2 words · 7 characters');
  });

  it('counts a draft from the start', () => {
    mount('page');
    typeInto(input(), 'Unsent');
    composer.destroy();
    mount('page');
    expect(count().hidden).toBe(false);
    expect(count().textContent).toBe('1 word · 6 characters');
    typeInto(input(), '');
  });

  it('keeps its length while the list is selecting', () => withFrames((frame) => {
    mount('page');
    typeInto(input(), 'Buy milk');
    frame();
    composer.setSelecting(true);
    expect(count().textContent).toBe('2 words · 8 characters');
    composer.setSelecting(false);
    typeInto(input(), '');
  }));

  it('starts from the draft left on the same scope and page', () => {
    mount('page');
    typeInto(input(), 'Unsent');
    composer.destroy();

    mount('page');
    expect(input().value).toBe('Unsent');
    typeInto(input(), '');
  });

  it('adds a line on plain Enter, only Ctrl/Cmd+Enter adds the note', async () => {
    mount('page');
    typeInto(input(), 'Line one');
    keydown(input(), 'Enter');
    await settle();
    expect((await scopeStoreService.load(KEYS)).page.notes).toEqual([]);
    expect(input().value).toBe('Line one');
    typeInto(input(), '');
  });

  it('adds the note with Ctrl+Enter from its button too', async () => {
    mount('page');
    typeInto(input(), 'From the button');
    keydown($('.note-composer button'), 'Enter', { ctrlKey: true });
    await settle();
    expect((await scopeStoreService.load(KEYS)).page.notes.map((n) => n.text)).toEqual(['From the button']);
  });

  it('has the formatting toolbar, disabled with the rest while the list is selecting', () => {
    mount('page');
    const buttons = () => $$('.note-composer .format-toolbar__button');
    expect($('.note-composer a11y-toolbar').getAttribute('aria-controls')).toBe(input().id);
    input().value = 'milk';
    input().setSelectionRange(0, 4);
    buttons()[0].click();
    expect(input().value).toBe('**milk**');
    composer.setSelecting(true);
    expect(buttons().every((b) => b.matches(':disabled'))).toBe(true);
    input().setSelectionRange(0, 8);
    keydown(input(), 'b', { code: 'KeyB', ctrlKey: true });
    expect(input().value).toBe('**milk**');
  });

  it('previews the text in place of the field, and is back to it once the note is added', async () => {
    mount('page');
    const preview = $('.note-composer .markdown-preview');
    const toggle = $('.note-composer .format-toolbar__preview');
    expect(preview.hidden).toBe(true);
    expect(toggle.getAttribute('aria-controls')).toBe(preview.id);
    typeInto(input(), '**Milk **and bread');
    toggle.click();
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(input().hidden).toBe(true);
    expect(preview.hidden).toBe(false);
    // As it will be added: the space inside the marks tidied.
    expect(preview.innerHTML).toBe('<p><strong>Milk</strong> and bread</p>');
    expect($$('.note-composer .format-toolbar__format').every((b) => b.disabled)).toBe(true);
    expect($('.note-composer .format-toolbar__help').disabled).toBe(false);
    keydown(toggle, 'Enter', { ctrlKey: true });
    await settle();
    expect((await scopeStoreService.load(KEYS)).page.notes[0].text).toBe('**Milk** and bread');
    expect(input().hidden).toBe(false);
    expect(input().value).toBe('');
    expect(preview.hidden).toBe(true);
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
  });

  it('is text only: lists of things to check off are checklists', () => {
    mount('page');
    expect($('.note-composer__checklist')).toBeFalsy();
    expect($('.checklist-field__input')).toBeFalsy();
    expect($$('.note-composer button:not(.format-toolbar__button)').map((b) => b.textContent)).toEqual(['Add note']);
    expect($$('.note-composer .format-toolbar__button').map((b) => b.getAttribute('aria-label'))).toEqual(['Bold', 'Italic', 'Bulleted list', 'Numbered list', 'Heading', 'Preview', 'Formatting help']);
  });

  it('shows and hides the Markdown cheat sheet, in place, what\'s typed kept', () => {
    mount('page');
    typeInto(input(), 'Half written');
    const toggle = $('.note-composer .format-toolbar__help');
    const sheet = () => document.getElementById(toggle.getAttribute('aria-controls'));
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(sheet().hidden).toBe(true);
    expect(sheet().querySelector('.markdown-help')).toBeTruthy();
    expect(sheet().querySelector('.markdown-help__intro').textContent).toContain('shows once the note is added or saved');

    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(sheet().hidden).toBe(false);
    expect(input().value).toBe('Half written');
    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(sheet().hidden).toBe(true);
    // Disabled with the rest while the list is selecting.
    composer.setSelecting(true);
    expect(toggle.matches(':disabled')).toBe(true);
    typeInto(input(), '');
  });

  it('is disabled while the list is selecting, its text kept, the hint saying why', async () => {
    mount('page');
    typeInto(input(), 'Half written');
    composer.setSelecting(true);
    expect($('.note-composer__fieldset').disabled).toBe(true);
    expect(input().value).toBe('Half written');
    expect($('.note-composer__hint').textContent).toBe('Finish or cancel the selection to add a note');
    expect($('.note-composer__hint').getAttribute('aria-hidden')).toBe(null);

    // Nothing is added meanwhile, from the keyboard either.
    keydown(input(), 'Enter', { ctrlKey: true });
    $('.note-composer').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect((await scopeStoreService.load(KEYS)).page.notes).toEqual([]);

    composer.setSelecting(false);
    expect($('.note-composer__fieldset').disabled).toBe(false);
    expect($('.note-composer__hint').textContent.endsWith(' to add')).toBe(true);
    expect($('.note-composer__hint').getAttribute('aria-hidden')).toBe('true');
    expect(input().value).toBe('Half written');
    typeInto(input(), '');
  });
});
