import { getPortalOrigin } from 'a11y-elements/core';
import type { ListenerEntry } from './dom.js';

// Keys and clicks around a form: Enter, Ctrl/Cmd+Enter and Escape, and a click outside it.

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
