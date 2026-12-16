import type { TextareaElement } from 'a11y-elements/components/textarea/element';
import { getPortalOrigin } from 'a11y-elements/core';
import { translate } from '../../core/index.js';

/**
 * The element `selector` matches in `root`, for one its template always renders. Throws, naming
 * the selector, rather than failing later on a null.
 */
export function requireElement<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element: ${selector}`);
  return element;
}

/**
 * Whether `element`'s text overflows its width once kept on one line: whether a single line of
 * text wraps (or is cut), at the width it's laid out at now. Clipped while measured: a grid or
 * flex item that overflows visibly would grow to fit its text instead.
 */
export function overflowsOneLine(element: HTMLElement): boolean {
  const { whiteSpace, overflow } = element.style;
  element.style.whiteSpace = 'nowrap';
  element.style.overflow = 'hidden';
  const overflows = element.scrollWidth > element.clientWidth;
  element.style.whiteSpace = whiteSpace;
  element.style.overflow = overflow;
  return overflows;
}

/**
 * Makes each `selector` element in `root` that scrolls sideways (a wide table) reachable by
 * keyboard, to scroll it with the arrow keys: a region named by `label`, in the Tab order. Only
 * while it overflows: one that fits adds no Tab stop. Call again when the width changes.
 */
export function fitScrollers(root: ParentNode, selector: string, label: (element: HTMLElement) => string): void {
  root.querySelectorAll<HTMLElement>(selector).forEach((element) => {
    if (element.scrollWidth > element.clientWidth) {
      element.tabIndex = 0;
      element.setAttribute('role', 'region');
      element.setAttribute('aria-label', label(element));
    } else {
      element.removeAttribute('tabindex');
      element.removeAttribute('role');
      element.removeAttribute('aria-label');
    }
  });
}

/**
 * Calls `measure` each time `element`'s width changes, until the returned function is called.
 * Its height doesn't count: what a measure shows or moves (an arrow, a row of actions) changes
 * only that, so it can't set the measure off again. Without ResizeObserver (jsdom), never.
 */
export function onWidthChange(element: HTMLElement, measure: () => void): () => void {
  if (typeof ResizeObserver === 'undefined') return () => {};
  let width = element.getBoundingClientRect().width;
  const observer = new ResizeObserver(() => {
    const current = element.getBoundingClientRect().width;
    if (current === width) return;
    width = current;
    measure();
  });
  observer.observe(element);
  return () => observer.disconnect();
}

/** A listener to add, kept to be removed later (a component's `eventListeners`). */
export type ListenerEntry = [EventTarget, string, EventListener];

/**
 * Whether a keydown is Enter on its own: no modifier, and not confirming an IME composition
 * (that Enter belongs to the input method).
 */
export function isPlainEnter(event: KeyboardEvent): boolean {
  const { key, ctrlKey, metaKey, shiftKey, altKey, isComposing } = event;
  return key === 'Enter' && !ctrlKey && !metaKey && !shiftKey && !altKey && !isComposing;
}

/**
 * The keys every editor and composer form shares, wherever the focus is in it (a field or a
 * button): Ctrl/Cmd+Enter submits it, Escape calls `onEscape` (if given) and goes no further,
 * so it doesn't also close an overlay. Keys a field already handled (prevented, or stopped
 * there) are left alone, so nothing runs twice. Returns the listeners, for the caller to remove
 * (push them onto `this.eventListeners`).
 */
export function formKeys(form: HTMLFormElement, { onEscape }: { onEscape?: () => void } = {}): ListenerEntry[] {
  const onKeydown = (event: Event) => {
    const { key, ctrlKey, metaKey, altKey, isComposing } = event as KeyboardEvent;
    if (event.defaultPrevented || isComposing) return;
    if (key === 'Enter' && (ctrlKey || metaKey) && !altKey) {
      event.preventDefault();
      form.requestSubmit();
    } else if (key === 'Escape' && onEscape) {
      event.preventDefault();
      event.stopPropagation();
      onEscape();
    }
  };
  form.addEventListener('keydown', onKeydown);
  return [[form, 'keydown', onKeydown]];
}

/**
 * Calls `onOutside` on a click anywhere in the panel outside `root` (an editor): a primary-button
 * click pressed and released outside it, so a text selection dragged out of it doesn't count.
 * Acts on `click`, in the capture phase: before the target's own handler, and after the press, so
 * what closing the editor moves can't make the click miss its target. Clicks in an overlay moved
 * to `<body>` (a menu, a tooltip, a confirmation popup) don't count either: its own (the Heading
 * menu) are part of it, and others opened from a click that already counted. Returns the
 * listeners, for the caller to remove (push them onto `this.eventListeners`).
 */
export function outsideClick(root: HTMLElement, onOutside: () => void): ListenerEntry[] {
  const outside = (target: EventTarget | null) => target instanceof Node && target.isConnected && !root.contains(target) && !inOverlay(target);
  let pressedOutside = false;
  const onPointerDown = (event: Event) => {
    pressedOutside = (event as PointerEvent).button === 0 && outside(event.target);
  };
  const onClick = (event: Event) => {
    const pressed = pressedOutside;
    pressedOutside = false;
    // A click with no press first (a keyboard's Enter or Space on a button) isn't one.
    if (pressed && (event as MouseEvent).button === 0 && outside(event.target)) onOutside();
  };
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('click', onClick, true);
  // A component removes its listeners with removeEventListener(type, listener), which doesn't
  // match capture ones: removed through a target that adds the flag.
  const capture = new CaptureRemover(document);
  return [[capture, 'pointerdown', onPointerDown], [capture, 'click', onClick]];
}

// Stands for `target` in a listener entry: removing a listener from it removes `target`'s capture one.
class CaptureRemover extends EventTarget {
  constructor(private readonly target: EventTarget) {
    super();
  }

  override removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null): void {
    this.target.removeEventListener(type, listener, true);
  }
}

function inOverlay(node: Node): boolean {
  for (let el: Node | null = node; el; el = el.parentNode) {
    if (el instanceof Element && getPortalOrigin(el)) return true;
  }
  return false;
}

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
