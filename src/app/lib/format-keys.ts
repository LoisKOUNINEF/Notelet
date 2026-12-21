import { isPlainEnter } from './form-keys.js';
import { type ListenerEntry } from './dom.js';
import { continueList, setHeading, spaceAfterEmphasis, toggleInline, toggleList, type HeadingLevel, type IEditState } from './markdown-edit.js';
import { isMac, modifierShortcut } from './platform.js';
import { applyEdit } from './textarea-edit.js';

// What the formatting toolbar and its shortcuts do (see components/format-toolbar).
export type FormatAction = 'bold' | 'italic' | 'bullets' | 'numbers' | `heading-${HeadingLevel}`;

const EDITS: Record<FormatAction, (state: IEditState) => IEditState> = {
  'bold': (state) => toggleInline(state, '**'),
  'italic': (state) => toggleInline(state, '*'),
  'bullets': (state) => toggleList(state, 'bullet'),
  'numbers': (state) => toggleList(state, 'numbered'),
  'heading-0': (state) => setHeading(state, 0),
  'heading-1': (state) => setHeading(state, 1),
  'heading-2': (state) => setHeading(state, 2),
  'heading-3': (state) => setHeading(state, 3),
};

// The shortcuts, by the key's place on the keyboard (`code`): Shift+8 types "*" on a US layout and
// other characters elsewhere. Google Docs' keys.
const SHORTCUTS: { code: string; shift: boolean; action: FormatAction; label: string }[] = [
  { code: 'KeyB', shift: false, action: 'bold', label: 'B' },
  { code: 'KeyI', shift: false, action: 'italic', label: 'I' },
  { code: 'Digit8', shift: true, action: 'bullets', label: '8' },
  { code: 'Digit7', shift: true, action: 'numbers', label: '7' },
];

// A shortcut as the keyboard shows it ("Ctrl+B", "⌘+⇧+8"), for tooltips and Help.
export function formatShortcut(action: FormatAction): string {
  const shortcut = SHORTCUTS.find((entry) => entry.action === action);
  return shortcut ? modifierShortcut(shortcut.label, { shift: shortcut.shift }) : '';
}

// Applies a formatting action to the field's text and selection, undoable like typing (see applyEdit).
export function applyFormat(field: HTMLTextAreaElement, action: FormatAction): void {
  applyEdit(field, EDITS[action](editState(field)));
}

/**
 * A note field's formatting keys: Ctrl/⌘+B and +I for bold and italic, Ctrl/⌘+Shift+8 and +7 for
 * lists (⌘ only on macOS, where Ctrl+B and Ctrl+I move the caret), and Enter continuing a list
 * (see continueList), and a space typed for the user after bold or italic marks (see
 * spaceAfterEmphasis). Each prevents the key's default only when it did something, so Ctrl/⌘+Enter
 * still reaches the form (formKeys). Returns the listeners, for the caller's `eventListeners`.
 */
export function formatKeys(field: HTMLTextAreaElement): ListenerEntry[] {
  const onKeydown = (event: Event): void => {
    const keyboard = event as KeyboardEvent;
    const { code, shiftKey, altKey, ctrlKey, metaKey, isComposing } = keyboard;
    if (event.defaultPrevented || isComposing || field.matches(':disabled') || field.readOnly) return;
    if (isPlainEnter(keyboard)) {
      const next = continueList(editState(field));
      if (!next) return;
      event.preventDefault();
      applyEdit(field, next);
      return;
    }
    const modifier = isMac() ? metaKey && !ctrlKey : ctrlKey && !metaKey;
    if (!modifier || altKey) return;
    const shortcut = SHORTCUTS.find((entry) => entry.code === code && entry.shift === shiftKey);
    if (!shortcut) return;
    event.preventDefault();
    applyFormat(field, shortcut.action);
  };
  // A letter typed right after bold or italic marks gets a space first, or the marks wouldn't close
  // ("**bold**x"). Typing only: not a paste, nor text from an input method.
  const onBeforeInput = (event: Event): void => {
    const { inputType, data, isComposing } = event as InputEvent;
    if (event.defaultPrevented || isComposing || inputType !== 'insertText' || !data) return;
    const next = spaceAfterEmphasis(editState(field), data);
    if (!next) return;
    event.preventDefault();
    applyEdit(field, next);
  };
  field.addEventListener('keydown', onKeydown);
  field.addEventListener('beforeinput', onBeforeInput);
  return [[field, 'keydown', onKeydown], [field, 'beforeinput', onBeforeInput]];
}

// The field's text and selection, as the Markdown edits take them.
function editState(field: HTMLTextAreaElement): IEditState {
  return { value: field.value, start: field.selectionStart, end: field.selectionEnd };
}
