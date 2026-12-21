// `[data-<name>="<value>"]` for a value from storage (an id): quotes and backslashes are escaped,
// so an unexpected id can't break the selector (querySelector would throw mid-render).
export function byData(name: string, value: string): string {
  return `[data-${name}="${value.replace(/["\\]/g, '\\$&')}"]`;
}

// Where a catalog item is now: its wrapper's `data-index`, renumbered on each render. Not the index
// it was created with (its config's), which a kept item (keepBy) keeps when items before it go.
export function catalogIndex(item: HTMLElement): number {
  return Number(item.closest<HTMLElement>('[data-index]')?.dataset.index ?? 0);
}
