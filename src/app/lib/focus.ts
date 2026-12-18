import { byData } from './selectors.js';

// Nutin re-renders replace the focused element, so whoever triggers a render (a save, a delete,
// a tab switch) says where focus should land, and the component that renders it applies it.
let requested: string[] = [];

// Selectors in order of preference: the first one found when the focus is applied wins.
export function requestFocus(...selectors: string[]): void {
  requested = selectors;
}

// A target inside a hidden element can't take the focus: the next selector is tried instead.
export function applyRequestedFocus(root: ParentNode = document): boolean {
  for (const selector of requested) {
    const target = root.querySelector<HTMLElement>(selector);
    if (target && !target.closest('[hidden]')) {
      requested = [];
      target.focus();
      return true;
    }
  }
  return false;
}

export function clearRequestedFocus(): void {
  requested = [];
}

export function hasRequestedFocus(): boolean {
  return requested.length > 0;
}

/**
 * Runs `render`, which rebuilds the controls `selectors` match, then gives the focus back to the
 * one that had it, or the next one still usable.
 * Leaves it alone when the action that caused the render asked for it elsewhere, or when it survived the render.
 */
export function renderKeepingFocus(root: HTMLElement, selectors: string[], render: () => void): void {
  const active = document.activeElement;
  const index = active instanceof HTMLElement && root.contains(active) ? selectors.findIndex((selector) => active.matches(selector)) : -1;
  const requested = hasRequestedFocus();
  render();
  if (index === -1 || requested || root.contains(document.activeElement)) return;
  [...selectors.slice(index), ...selectors.slice(0, index)]
    .map((selector) => root.querySelector<HTMLElement>(selector))
    .find((el) => el !== null && !(el as HTMLButtonElement).disabled)
    ?.focus();
}

export interface ILeavingRow {
  // The data attribute naming each row by what it shows, set on its root: `note-id` for `data-note-id`.
  idAttribute: string;
  // The control focused on a neighbour.
  control: string;
  // Where the focus goes when it was the last row.
  fallback: string[];
}

/**
 * Where the focus goes once `row` (a catalog item's root) leaves its list: the same control on
 * the row after it, else on the one before, else `fallback`. The neighbours are read from the DOM
 * as it is now and named by what they show, not by position: the selectors hold whether the focus
 * is applied before or after the list re-renders. Read when the action starts.
 */
export function focusAfterLeaving(row: HTMLElement, { idAttribute, control, fallback }: ILeavingRow): string[] {
  const wrapper = row.parentElement;
  const attribute = `data-${idAttribute}`;
  const neighbours = [wrapper?.nextElementSibling, wrapper?.previousElementSibling]
    .map((sibling) => sibling?.querySelector(`[${attribute}]`)?.getAttribute(attribute))
    .filter((id): id is string => !!id);
  return [...neighbours.map((id) => `${byData(idAttribute, id)} ${control}`), ...fallback];
}
