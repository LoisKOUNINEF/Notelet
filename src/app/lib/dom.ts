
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

/**
 * A component's own measure, made now and again each time its element's width changes (see
 * onWidthChange): started after each render, stopped before the next one and when it's destroyed.
 */
export class WidthWatcher {
  private _stop: (() => void) | null = null;

  public start(element: HTMLElement, fit: () => void): void {
    this.stop();
    fit();
    this._stop = onWidthChange(element, fit);
  }

  public stop(): void {
    this._stop?.();
    this._stop = null;
  }
}

/** A listener to add, kept to be removed later (a component's `eventListeners`). */
export type ListenerEntry = [EventTarget, string, EventListener];
