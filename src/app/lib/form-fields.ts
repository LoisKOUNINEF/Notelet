import type { TextareaElement } from 'a11y-elements/components/textarea/element';
import { translate } from '../../core/index.js';
import { draftsService } from '../services/drafts/drafts.service.js';
import { requireElement, type ListenerEntry } from './dom.js';

// The app's own kinds of fields: a one-line field that wraps, text that can't be blank, a blocked form.

/**
 * A `<textarea>` used as a one-line field that wraps: it grows with its text and takes no line
 * breaks (Enter never adds one, pasted ones become spaces). Enter submits its form, as in an
 * `<input>`; with `submitOn: 'ctrl-enter'`, only Ctrl/Cmd+Enter does (the field handles Enter
 * itself). No length limit: it grows instead. Returns the listeners, for the caller to remove (push them onto `this.eventListeners`).
 * Sized at once.
 */
export function lineField(textarea: HTMLTextAreaElement, { submitOn = 'enter' }: { submitOn?: 'enter' | 'ctrl-enter' } = {}): ListenerEntry[] {
  const onBeforeInput = (event: Event) => {
    const { inputType } = event as InputEvent;
    if (inputType === 'insertLineBreak' || inputType === 'insertParagraph') event.preventDefault();
  };
  const onInput = () => {
    if (/[\r\n\t]/.test(textarea.value)) {
      const caret = textarea.selectionStart;
      const before = textarea.value.slice(0, caret).replace(/[\r\n\t]+/g, ' ');
      textarea.value = textarea.value.replace(/[\r\n\t]+/g, ' ');
      textarea.setSelectionRange(before.length, before.length);
    }
    fitHeight(textarea);
  };
  const onResize = () => fitHeight(textarea);
  // Prevented: a form-level Ctrl/Cmd+Enter (the quick add's) doesn't submit it again.
  const onKeydown = (event: Event) => {
    const { key, ctrlKey, metaKey, shiftKey, altKey, isComposing } = event as KeyboardEvent;
    if (key !== 'Enter' || shiftKey || altKey || isComposing || event.defaultPrevented) return;
    if (submitOn === 'ctrl-enter' && !ctrlKey && !metaKey) return;
    event.preventDefault();
    textarea.form?.requestSubmit();
  };
  const listeners: ListenerEntry[] = [
    [textarea, 'beforeinput', onBeforeInput],
    [textarea, 'input', onInput],
    [textarea, 'keydown', onKeydown],
    [window, 'resize', onResize],
  ];
  for (const [target, type, listener] of listeners) target.addEventListener(type, listener);
  fitHeight(textarea);
  return listeners;
}

/** Grows (or shrinks) a `lineField` to its text: to call after setting its value. */
export function fitHeight(textarea: HTMLTextAreaElement): void {
  textarea.style.height = 'auto';
  // Its borders aren't in scrollHeight; jsdom lays nothing out (0): left to its rows.
  if (textarea.scrollHeight === 0) {
    textarea.style.height = '';
    return;
  }
  textarea.style.height = `${textarea.scrollHeight + textarea.offsetHeight - textarea.clientHeight}px`;
}

/**
 * Makes `textarea` invalid while its text is blank, spaces only included (`required` alone lets
 * those through): its form's submit is blocked, and its `<a11y-textarea>` highlights it and
 * focuses it, as for an empty `required` field. To call after each render (a new field).
 */
export function requireText(textarea: HTMLTextAreaElement): void {
  const host = textarea.closest<TextareaElement>('a11y-textarea');
  if (!host) throw new Error('requireText: the textarea is not in an <a11y-textarea>.');
  // Upgraded first: set on an element not upgraded yet, the property would hide its setter.
  customElements.upgrade(host);
  // What a blank field says, spaces only included: as the browsers' own `required` message.
  host.validators = [(value) => (value.trim() ? null : translate('error_field_blank'))];
}

/**
 * Puts `textarea`'s `<a11y-textarea>` back to pristine (no error shown until the next submit
 * attempt, or blur after an edit), for a form that empties it itself after a successful submit.
 * Call it after the new value is set: setting `value` fires no event, and this re-validates.
 */
export function resetTextValidation(textarea: HTMLTextAreaElement): void {
  const host = textarea.closest<TextareaElement>('a11y-textarea');
  // Not defined (tests that don't load a11y-elements): no validation, nothing shown to reset.
  if (host?.matches(':defined')) host.resetValidation();
}

/**
 * For a field that's often empty on purpose (a composer, with `show-errors-on="submit"`): the
 * "blank" error a submit attempt showed goes away once the field is left, or edited, still blank.
 * Text typed clears it anyway (validated live). Returns the listeners, for the caller to remove.
 */
export function idleWhenBlank(textarea: HTMLTextAreaElement): ListenerEntry[] {
  // Added after the field's own listeners (bound when it was inserted), so it has the last word.
  const onLeaveOrEdit = () => {
    if (!textarea.value.trim()) resetTextValidation(textarea);
  };
  textarea.addEventListener('blur', onLeaveOrEdit);
  textarea.addEventListener('input', onLeaveOrEdit);
  return [[textarea, 'blur', onLeaveOrEdit], [textarea, 'input', onLeaveOrEdit]];
}

/**
 * Disables (or enables back) a composer's fieldset, every field and button in it at once, in
 * place: what's typed stays as it is. Its hint says `hint`, read out only while blocked (the
 * keyboard shortcut it shows otherwise is already in the buttons' and fields' own behaviour).
 */
export function blockForm(root: ParentNode, fieldsetSelector: string, hintSelector: string, hint: string, blocked: boolean): void {
  requireElement<HTMLFieldSetElement>(root, fieldsetSelector).disabled = blocked;
  const hintElement = requireElement(root, hintSelector);
  hintElement.textContent = hint;
  if (blocked) hintElement.removeAttribute('aria-hidden');
  else hintElement.setAttribute('aria-hidden', 'true');
}

// What's typed in `input` saved as the draft `id` as it changes (see DraftsService). Returns the
// listener, for the caller to remove.
export function draftOnInput(input: HTMLTextAreaElement | HTMLInputElement, id: string): ListenerEntry[] {
  const onInput = () => draftsService.set(id, input.value);
  input.addEventListener('input', onInput);
  return [[input, 'input', onInput]];
}
