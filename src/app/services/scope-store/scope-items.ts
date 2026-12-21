import { kindOf } from '../../lib/scope-keys.js';
import { isDueDate } from '../../lib/due-dates.js';

// The pure rules behind ScopeStoreService: what a stored item must look like, how lists are
// sorted and merged, and when a to-do is done. No storage here.

// One storage item holding a scope's notes or to-dos, as read: its key, its kind, its raw value.
export interface IStoredList {
  key: string;
  kind: ScopeContentKind;
  value: unknown;
}

// Notes: newest first, or in the order the user arranged them, notes written since on top.
// To-dos: a checklist, the open ones in the order the user arranged them (oldest first until
// then, new ones last), then the done ones in the order they were checked, so the one just
// checked is always last.
const SORTERS: { [K in ScopeContentKind]: (a: IScopeItemKinds[K], b: IScopeItemKinds[K]) => number } = {
  notes: (a, b) => Number(a.position !== undefined) - Number(b.position !== undefined)
    || (a.position ?? 0) - (b.position ?? 0)
    || b.createdAt - a.createdAt,
  todos: (a, b) => Number(a.done) - Number(b.done)
    || (a.done ? doneTime(a) - doneTime(b) : position(a) - position(b))
    || a.createdAt - b.createdAt,
};

// A to-do not reordered yet: after the ones that were.
function position(todo: ITodo): number {
  return todo.position ?? Number.MAX_SAFE_INTEGER;
}

function doneTime(todo: ITodo): Timestamp {
  return todo.doneAt ?? todo.updatedAt;
}

// Above every open to-do of a list: reordered ones start at 0, never-reordered ones sort last.
export function topPosition(todos: ITodo[]): number {
  return Math.min(0, ...todos.filter((todo) => !todo.done && todo.position !== undefined).map((todo) => todo.position!)) - 1;
}

// Stored lists are kept in display order, and sorted again on read.
// Malformed entries are dropped rather than breaking the whole panel.
export function sortItems<K extends ScopeContentKind>(kind: K, value: unknown): IScopeItemKinds[K][] {
  if (!Array.isArray(value)) return [];
  const items = value.map((entry) => normalizeItem(kind, entry)).filter((item) => item !== null);
  return items.sort(SORTERS[kind]);
}

/**
 * The item as the panel can render it, or null. Only an id, a creation time and a text are
 * required; other fields that are missing or of the wrong type are repaired
 * A write saves the list back as read, so an item dropped here would be lost for good.
 */
function normalizeItem<K extends ScopeContentKind>(kind: K, value: unknown): IScopeItemKinds[K] | null {
  if (!value || typeof value !== 'object') return null;
  const stored = value as Record<string, unknown>;
  const { id, createdAt, text } = stored;
  if (typeof id !== 'string' || !isTime(createdAt) || typeof text !== 'string') return null;

  // Copied as is, then repaired.
  const item = { ...stored, id, text, createdAt, updatedAt: isTime(stored.updatedAt) ? stored.updatedAt : createdAt } as IScopeItem;
  if (item.position !== undefined && !Number.isFinite(item.position)) delete item.position;
  if (kind === 'notes') {
    const note: INote = item;
    if (note.name !== undefined && typeof note.name !== 'string') delete note.name;
    if (note.collapsed !== undefined && typeof note.collapsed !== 'boolean') delete note.collapsed;
    if (note.nameCollapsed !== undefined && typeof note.nameCollapsed !== 'boolean') delete note.nameCollapsed;
    return note as IScopeItemKinds[K];
  }

  const todo: ITodo = { ...item, done: stored.done === true, doneAt: isTime(stored.doneAt) ? stored.doneAt : null };
  if (Array.isArray(stored.items)) todo.items = stored.items.filter(isChecklistItem).map(repairChecklistItem);
  else delete todo.items;
  if (todo.collapsed !== undefined && typeof todo.collapsed !== 'boolean') delete todo.collapsed;
  if (todo.due !== undefined && !isDueDate(todo.due)) delete todo.due;
  if (todo.reminder !== undefined && typeof todo.reminder !== 'boolean') delete todo.reminder;
  if (todo.dueTodaySeen !== undefined && !isDueDate(todo.dueTodaySeen)) delete todo.dueTodaySeen;
  return todo as IScopeItemKinds[K];
}

function isChecklistItem(value: unknown): value is IChecklistItem {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<IChecklistItem>;
  return typeof item.id === 'string' && typeof item.text === 'string' && typeof item.done === 'boolean';
}

function repairChecklistItem(item: IChecklistItem): IChecklistItem {
  if (item.collapsed === undefined || typeof item.collapsed === 'boolean') return item;
  const { collapsed: _collapsed, ...repaired } = item;
  return repaired;
}

// A timestamp a Date can represent: toISOString() throws on anything else.
function isTime(value: unknown): value is Timestamp {
  return typeof value === 'number' && Number.isFinite(new Date(value).getTime());
}

// The notes and to-dos items of a storage area (leaving the settings and anything else out).
export function scopeLists(items: Record<string, unknown>): IStoredList[] {
  return Object.entries(items).flatMap(([key, value]) => {
    const kind = kindOf(key);
    return kind ? [{ key, kind, value }] : [];
  });
}

/**
 * Both areas' lists together: a page's list present in both is merged item by item, the copy
 * edited last (updatedAt) winning; lists in only one area are kept as they are.
 */
export function mergeContent(target: Record<string, unknown>, incoming: IStoredList[]): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...target };
  for (const { key, kind, value } of incoming) {
    merged[key] = sortItems(kind, latestById<IScopeItem>([...sortItems(kind, target[key]), ...sortItems(kind, value)]));
  }
  return merged;
}

// One item per id: the one edited last (the first given, between copies edited at the same time).
export function latestById<T extends IScopeItem>(items: T[]): T[] {
  const byId = new Map<string, T>();
  for (const item of items) {
    const kept = byId.get(item.id);
    if (!kept || item.updatedAt > kept.updatedAt) byId.set(item.id, item);
  }
  return [...byId.values()];
}

// Lists by storage key, as chrome.storage holds them.
export function byStorageKey(lists: IStoredList[]): Record<string, unknown> {
  return Object.fromEntries(lists.map(({ key, value }) => [key, value]));
}

/**
 * `object` with the flag `name` on (true) or left out (off): stored items only hold the flags
 * that are on (`collapsed`, `nameCollapsed`).
 */
export function withFlag<T extends object, K extends keyof T>(object: T, name: K, on: boolean): T {
  const copy = { ...object };
  if (on) copy[name] = true as T[K];
  else delete copy[name];
  return copy;
}

// A to-do with items is a checklist; without any, a single to-do.
export function isChecklist<T extends Pick<ITodo, 'items'>>(todo: T): todo is T & Pick<IChecklist, 'items'> {
  return !!todo.items?.length;
}

export function checklistDone(items: IChecklistItem[]): boolean {
  return items.length > 0 && items.every((item) => item.done);
}

// The change that sets each item's `done`, applied to the checklist as stored.
export function settingItems(done: (item: IChecklistItem) => boolean): (current: ITodo) => Pick<ITodo, 'items'> {
  return (current) => ({ items: (current.items ?? []).map((item) => ({ ...item, done: done(item) })) });
}

// The change that checks a to-do: a checklist, all its items.
export function markingDone(current: ITodo): Pick<ITodo, 'items'> | Pick<ITodo, 'done'> {
  return isChecklist(current) ? settingItems(() => true)(current) : { done: true };
}

/**
 * The change undoing markingDone() on to-dos that were as in `before`: a checklist's items open
 * then are unchecked (the others left as they are), a single to-do unchecked.
 */
export function unmarkingDone(before: ITodo[]): (current: ITodo) => Pick<ITodo, 'items'> | Pick<ITodo, 'done'> {
  const open = new Set(before.flatMap((todo) => (todo.items ?? []).filter((item) => !item.done).map((item) => item.id)));
  return (current) => (isChecklist(current) ? settingItems((item) => (open.has(item.id) ? false : item.done))(current) : { done: false });
}

/**
 * The to-do with `changes` applied, as an edit made at `now`. A new due date puts it back in the
 * reminders (`reminder`, `dueTodaySeen`); `due: undefined` removes the date.
 */
export function applyTodoEdit(current: ITodo, changes: Partial<ITodo>, now: Timestamp): ITodo {
  const todo: ITodo = { ...current, ...changes, updatedAt: now };
  if (isChecklist(todo)) todo.done = checklistDone(todo.items);
  else delete todo.items;
  if (todo.done !== current.done) todo.doneAt = todo.done ? now : null;
  if ('due' in changes && changes.due !== current.due) {
    delete todo.dueTodaySeen;
    if (changes.due) todo.reminder = true;
    else {
      delete todo.due;
      delete todo.reminder;
    }
  }
  return todo;
}

/**
 * `todo` with its due date and reminder state (`due`, `reminder`, `dueTodaySeen`) as they are in
 * `snapshot`: an Undo puts them back as they were, where a new date would put it back in the reminder.
 */
export function withDueOf(todo: ITodo, snapshot: ITodo): ITodo {
  const restored: ITodo = { ...todo };
  delete restored.due;
  delete restored.reminder;
  delete restored.dueTodaySeen;
  return {
    ...restored,
    ...(snapshot.due !== undefined ? { due: snapshot.due } : {}),
    ...(snapshot.reminder !== undefined ? { reminder: snapshot.reminder } : {}),
    ...(snapshot.dueTodaySeen !== undefined ? { dueTodaySeen: snapshot.dueTodaySeen } : {}),
  };
}

/**
 * Whether a to-do listed by the reminder (see ScopeStoreService.listReminders) still calls for it:
 * overdue, until acknowledged (`reminder` false; a new date sets it again); due today, until
 * acknowledged today (`dueTodaySeen`).
 */
export function isReminding(todo: ITodo, when: 'overdue' | 'today'): boolean {
  return when === 'overdue' ? todo.reminder !== false : todo.dueTodaySeen !== todo.due;
}

// The earlier of two due dates, either of which may be missing.
export function earlierDue(a: string | undefined, b: string | undefined): string | undefined {
  if (!a) return b;
  if (!b) return a;
  return a < b ? a : b;
}

/**
 * The same checklist items, in the same order: ids and texts, and with `done`, whether each is
 * checked (an editor's fields leave that out: checking isn't an edit).
 */
export function sameItems(a: IChecklistItem[], b: IChecklistItem[], { done }: { done: boolean }): boolean {
  return a.length === b.length && a.every((item, i) => item.id === b[i]?.id && item.text === b[i]?.text && (!done || item.done === b[i]?.done));
}

// Items as typed in an editor or the quick add, made ready to save: trimmed, the empty ones dropped.
export function keptItems(items: IChecklistItem[]): IChecklistItem[] {
  return items.map((item) => ({ ...item, text: item.text.trim() })).filter((item) => item.text);
}

// What a to-do edit holds (see ITodoEdit, its draft too): its text, items, the items taken out
// and its date ('' for none).
interface IEditedTodo {
  text: string;
  items: IChecklistItem[];
  takenOut?: IChecklistItem[];
  due?: string;
}

// Whether an edit leaves the to-do as it is: nothing to save, no draft to keep. With `done`, its
// items' checks count too (a save compares them; an editor's fields have none to change).
export function isUnchangedEdit(todo: ITodo, edit: IEditedTodo, { done = true }: { done?: boolean } = {}): boolean {
  return edit.text === todo.text && sameItems(edit.items, todo.items ?? [], { done }) && (edit.takenOut ?? []).length === 0
    && (edit.due ?? '') === (todo.due ?? '');
}
