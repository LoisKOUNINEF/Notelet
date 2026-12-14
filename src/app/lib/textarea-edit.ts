import type { IEditState } from './markdown-edit.js';

/**
 * Puts `next` (from lib/markdown-edit.ts) in the field: only the range that changed is replaced,
 * through `execCommand('insertText')`, the one way that keeps the browser's own undo (Ctrl/⌘+Z):
 * setting `.value` would wipe it. That fires `input` like typing, so drafts and the count follow.
 * Where it isn't available (or refuses), `setRangeText()` stands in, without undo for that step,
 * and one `input` is fired for it. Then the selection is set.
 */
export function applyEdit(textarea: HTMLTextAreaElement, next: IEditState): void {
  const before = textarea.value;
  if (before !== next.value) {
    let prefix = 0;
    const shortest = Math.min(before.length, next.value.length);
    while (prefix < shortest && before[prefix] === next.value[prefix]) prefix++;
    let suffix = 0;
    while (suffix < shortest - prefix && before[before.length - 1 - suffix] === next.value[next.value.length - 1 - suffix]) suffix++;
    const insert = next.value.slice(prefix, next.value.length - suffix);

    textarea.focus();
    textarea.setSelectionRange(prefix, before.length - suffix);
    if (!execInsert(insert) || textarea.value !== next.value) {
      // Refused, or done only in part: the whole text set at once.
      textarea.value = before;
      textarea.setRangeText(insert, prefix, before.length - suffix);
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
  textarea.setSelectionRange(next.start, next.end);
}

// The browser's own editing command: undoable. False where there's none (jsdom) or it refused.
function execInsert(text: string): boolean {
  if (typeof document.execCommand !== 'function') return false;
  try {
    return text ? document.execCommand('insertText', false, text) : document.execCommand('delete', false);
  } catch {
    return false;
  }
}
