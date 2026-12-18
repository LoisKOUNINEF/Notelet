import { AppEventBus, Service } from '../../../core/index.js';
import { hostOf, isScopeContentKey, pageLabelOf, siteOf, storageKey } from '../../lib/scope-keys.js';
import { chromeApiService } from '../chrome-api/chrome-api.service.js';
import { settingsService } from '../settings/settings.service.js';
import { countOverdue, isOverdue, todayString } from '../../lib/due-dates.js';
import { applyTodoEdit, checklistDone, earlierDue, isChecklist, withDueOf, mergeContent, scopeLists, sortItems, topPosition, type IStoredList } from './scope-items.js';
import { createBackup, readBackup, type IBackup } from './backup.js';
import { SettingsNotLoadedError } from './store-errors.js';
import { checkSyncQuota } from './sync-quota.js';

export type { IBackup } from './backup.js';
export { InvalidBackupError, SettingsNotLoadedError } from './store-errors.js';
export { QuotaExceededError } from './sync-quota.js';

// What one scope (a page, or a site) holds.
export interface IScopeContent {
  notes: INote[];
  todos: ITodo[];
}

export type ScopedContent = Record<NoteScope, IScopeContent>;

export interface IStoredItem {
  kind: ScopeContentKind;
  item: IScopeItem;
}

// One list of a site (its own, or one of its pages'), for "Download all as .zip" (see listSiteLists).
export type ISiteList =
  | { kind: 'notes'; scope: NoteScope; key: string; items: INote[] }
  | { kind: 'todos'; scope: NoteScope; key: string; items: ITodo[] };

// How many notes and to-dos an import brought: new here, or newer than the copy here.
export interface IImported {
  notes: number;
  todos: number;
}

// What removeOlderThan() took out, by storage item: what restoreRemoved() puts back.
export type RemovedItems = Record<string, IScopeItem[]>;

// What makes an item that item: never changed by an update.
type ItemIdentity = Exclude<keyof IScopeItem, 'text'>;
// What an update may change: everything else.
export type ScopeItemChanges<K extends ScopeContentKind> = Partial<Omit<IScopeItemKinds[K], ItemIdentity | 'doneAt'>>;

// An edited to-do, as the editor saves it (see editTodo).
export interface ITodoEdit {
  text: string;
  items: IChecklistItem[];
  // Items taken out of the checklist: single to-dos once saved.
  takenOut: IChecklistItem[];
  // Its due date, '' for none.
  due: string;
}

// What moveIntoChecklist() did, for its Undo (moveOutOfChecklist).
export interface IMovedIntoChecklist {
  // The to-do and the checklist as they were.
  before: { single: ITodo; checklist: IChecklist };
  checklist: IChecklist;
  itemId: string;
  // The checklist took the to-do's due date (it had none, or a later one).
  dueChanged: boolean;
}

// The overdue to-dos of one list (a page's or a site's), or those due today, for the reminder
// shown when the panel opens (see listReminders).
export interface IReminderList {
  when: 'overdue' | 'today';
  scope: NoteScope;
  key: string;
  todos: ITodo[];
  // The earliest due date among them.
  since: string;
}

// What moveAll() did, for its Undo (moveManyBack).
export interface IMovedAll<K extends ScopeContentKind> {
  originals: IScopeItemKinds[K][];
  moved: IScopeItemKinds[K][];
}

// What moveSite() did, for its Undo (moveSiteBack): each kind's items as they were and as moved.
export type IMovedSite = { [K in ScopeContentKind]: IMovedAll<K> };

/**
 * The stored format's version, for later migrations.
 * Version 1 stores no marker
 * A later format writes its number in the `meta:schemaVersion` item of each area it migrates
 */
export const SCHEMA_VERSION = 1;

const KINDS: ScopeContentKind[] = ['notes', 'todos'];
const SCOPES: NoteScope[] = ['page', 'site'];

/**
 * Notes and to-dos CRUD over chrome.storage.
 * Refused until the settings are read.
 */
export class ScopeStoreService extends Service<ScopeStoreService> {
  private _queue: Promise<unknown> = Promise.resolve();

  constructor() {
    super();
  }

  private get area(): StorageAreaName {
    return settingsService.storageArea;
  }

  // Every change, made here or in another window, ends up in `scope-content-changed`.
  public init(): void {
    this.registerCleanup(chromeApiService.onStorageChanged((changes, area) => {
      const keys = Object.keys(changes).filter(isScopeContentKey);
      if (area === this.area && keys.length > 0) AppEventBus.emit('scope-content-changed', { keys });
    }));
  }

  public async load(keys: IScopeKeys): Promise<ScopedContent> {
    const items = SCOPES.flatMap((scope) => KINDS.map((kind) => storageKey(kind, scope, keys[scope])));
    const stored = await chromeApiService.storageGet(this.area, items);
    const content = (scope: NoteScope): IScopeContent => ({
      notes: sortItems('notes', stored[storageKey('notes', scope, keys[scope])]),
      todos: sortItems('todos', stored[storageKey('todos', scope, keys[scope])]),
    });
    return { page: content('page'), site: content('site') };
  }

  // Every page of a site that has notes or to-dos (done ones included), by path.
  // Reads the whole area: a site's pages can't be listed from their keys alone.
  public async listSitePages(site: string): Promise<ISitePage[]> {
    const pages = new Map<string, ISitePage>();
    for (const { key: item, kind, value } of await this.readAll()) {
      const prefix = storageKey(kind, 'page', '');
      if (!item.startsWith(prefix)) continue;
      const key = item.slice(prefix.length);
      if (hostOf(key) !== site) continue;
      const items = sortItems(kind, value);
      if (items.length === 0) continue;

      const page = pages.get(key) ?? { key, label: pageLabelOf(key), notes: 0, todos: 0, openTodos: 0, overdueTodos: 0 };
      if (kind === 'notes') page.notes = items.length;
      else {
        page.todos = items.length;
        page.openTodos = (items as ITodo[]).filter((todo) => !todo.done).length;
        page.overdueTodos = countOverdue(items as ITodo[], Date.now());
      }
      pages.set(key, page);
    }
    return [...pages.values()].sort((a, b) => a.label.localeCompare(b.label));
  }

  public addNote(scope: NoteScope, key: string, text: string): Promise<INote> {
    return this.add('notes', this.newItem(scope, key, text));
  }

  // A single to-do, or a checklist when given items; with a due date when given one.
  public addTodo(scope: NoteScope, key: string, text: string, items: IChecklistItem[] = [], due?: string): Promise<ITodo> {
    const todo: ITodo = { ...this.newItem(scope, key, text), done: false, doneAt: null, ...(due ? { due, reminder: true } : {}) };
    return this.add('todos', items.length > 0 ? { ...todo, items, done: checklistDone(items) } : todo);
  }

  // Sets a to-do's due date (an edit), or removes it (null). A new date puts it back in the reminder.
  public setDue(todo: ITodo, due: string | null): Promise<ITodo> {
    return this.update('todos', todo, { due: due ?? undefined });
  }

  // setDue() for several to-dos, wherever they are, in a single write ("Postpone to…").
  public setDueMany(todos: ITodo[], due: string | null): Promise<ITodo[]> {
    return this.updateManyWith('todos', todos, () => ({ due: due ?? undefined }));
  }

  /**
   * Puts to-dos in the overdue reminder or takes them out of it, wherever they are, in a single
   * write. Not an edit: keeps updatedAt.
   */
  public setReminders(todos: ITodo[], reminder: boolean): Promise<void> {
    return this.rewriteTodos(todos, (todo) => ({ ...todo, reminder }));
  }

  /**
   * "Acknowledge" at `now`: overdue to-dos leave the overdue reminder; those due today leave the
   * "due today" one, and are listed again once overdue. In a single write; keeps updatedAt.
   */
  public acknowledgeReminders(todos: ITodo[], now: Timestamp): Promise<void> {
    const today = todayString(now);
    return this.rewriteTodos(todos, (todo) => {
      if (isOverdue(todo, now)) return { ...todo, reminder: false };
      return todo.due === today ? { ...todo, dueTodaySeen: today } : todo;
    });
  }

  /**
   * Undoes a date change (setDue, setDueMany): each to-do's date and reminder state back as in its
   * snapshot, wherever it is, in a single write. Not an edit (a new date would put it back in the
   * reminder): keeps updatedAt. To-dos deleted meanwhile stay deleted.
   */
  public restoreDue(snapshots: ITodo[]): Promise<void> {
    const byId = new Map(snapshots.map((todo) => [todo.id, todo]));
    return this.rewriteTodos(snapshots, (todo) => withDueOf(todo, byId.get(todo.id) ?? todo));
  }

  // Rewrites these to-dos as currently stored, wherever they are, in a single write.
  private async rewriteTodos(todos: ITodo[], rewrite: (current: ITodo) => ITodo): Promise<void> {
    await this.rewriteMany('todos', todos, rewrite);
  }

  /**
   * Every list holding overdue to-dos (and, with `today`, open ones due today), in one read: each
   * with them (earliest due first) and its earliest date. Overdue lists come first, most overdue
   * first, then those due today. Read only, so not queued.
   */
  public async listReminders(now: Timestamp, { today = false }: { today?: boolean } = {}): Promise<IReminderList[]> {
    const day = todayString(now);
    const overdue: IReminderList[] = [];
    const dueToday: IReminderList[] = [];
    for (const { key: item, kind, value } of await this.readAll()) {
      if (kind !== 'todos') continue;
      const [, scope, ...rest] = item.split(':');
      const list = { scope: scope as NoteScope, key: rest.join(':') };
      const todos = sortItems('todos', value);
      const late = todos.filter((todo) => isOverdue(todo, now)).sort((a, b) => a.due!.localeCompare(b.due!));
      if (late[0]) overdue.push({ ...list, when: 'overdue', todos: late, since: late[0].due! });
      const due = today ? todos.filter((todo) => !todo.done && todo.due === day) : [];
      if (due.length > 0) dueToday.push({ ...list, when: 'today', todos: due, since: day });
    }
    overdue.sort((a, b) => a.since.localeCompare(b.since) || a.key.localeCompare(b.key));
    dueToday.sort((a, b) => a.key.localeCompare(b.key));
    return [...overdue, ...dueToday];
  }

  /**
   * Applies `changes` to the item as currently stored.
   * Only the given fields change.
   */
  public update<K extends ScopeContentKind>(kind: K, item: IScopeItemKinds[K], changes: ScopeItemChanges<K>): Promise<IScopeItemKinds[K]> {
    return this.updateWith(kind, item, () => changes);
  }

  public updateWith<K extends ScopeContentKind>(
    kind: K,
    item: IScopeItemKinds[K],
    change: (current: IScopeItemKinds[K]) => ScopeItemChanges<K>
  ): Promise<IScopeItemKinds[K]> {
    return this.replaceItem(kind, item, (current) => applyEdit(kind, current, change(current), Date.now()));
  }

  /**
   * updateWith() for several items, wherever they are (one list or several), in a single write.
   * Items gone meanwhile are left gone. Resolves to the updated items, list by list.
   */
  public updateManyWith<K extends ScopeContentKind>(
    kind: K,
    items: IScopeItemKinds[K][],
    change: (current: IScopeItemKinds[K]) => ScopeItemChanges<K>
  ): Promise<IScopeItemKinds[K][]> {
    // Read once the write's turn has come (not when called): an edit queued behind another one of
    // the same item must not get an earlier time than it.
    let now: Timestamp | undefined;
    return this.rewriteMany(kind, items, (current) => applyEdit(kind, current, change(current), (now ??= Date.now())));
  }

  // Folds or unfolds a note or a to-do.
  public setCollapsed<K extends ScopeContentKind>(kind: K, item: IScopeItemKinds[K], collapsed: boolean): Promise<IScopeItemKinds[K]> {
    return this.replaceItem(kind, item, (current) => {
      const folded = { ...current };
      if (collapsed) folded.collapsed = true;
      else delete folded.collapsed;
      return folded;
    });
  }

  // Cuts a note's name to one line, or shows it whole, apart from its text's fold. Not an edit either.
  public setNameCollapsed(note: INote, collapsed: boolean): Promise<INote> {
    return this.replaceItem('notes', note, (current) => {
      const folded = { ...current };
      if (collapsed) folded.nameCollapsed = true;
      else delete folded.nameCollapsed;
      return folded;
    });
  }

  // Folds or unfolds one item of a checklist. Not an edit either.
  public setItemCollapsed(todo: ITodo, itemId: string, collapsed: boolean): Promise<ITodo> {
    return this.replaceItem('todos', todo, (current) => ({
      ...current,
      items: (current.items ?? []).map((item) => {
        if (item.id !== itemId) return item;
        const folded = { ...item };
        if (collapsed) folded.collapsed = true;
        else delete folded.collapsed;
        return folded;
      }),
    }));
  }

  public remove<K extends ScopeContentKind>(kind: K, item: IScopeItemKinds[K]): Promise<void> {
    return this.enqueue(() => this.write(kind, item.scope, item.key, (items) => items.filter((i) => i.id !== item.id)));
  }

  // Undoes a remove: the item comes back with its id and dates, at the same place in its list.
  public restore<K extends ScopeContentKind>(kind: K, item: IScopeItemKinds[K]): Promise<void> {
    return this.restoreMany(kind, [item]);
  }

  /**
   * Removes several items, wherever they are (one list or several), in a single write. Resolves to
   * those removed, as they were stored (those gone meanwhile left out).
   */
  public async removeMany<K extends ScopeContentKind>(kind: K, items: IScopeItemKinds[K][]): Promise<IScopeItemKinds[K][]> {
    const ids = new Set(items.map((item) => item.id));
    const removed: IScopeItemKinds[K][] = [];
    await this.writeEach(kind, items, (list) => {
      const gone = list.filter((item) => ids.has(item.id));
      if (gone.length === 0) return null;
      removed.push(...gone);
      return list.filter((item) => !ids.has(item.id));
    });
    return removed;
  }

  // Undoes removeMany(): each item back in its own list, in a single write.
  public restoreMany<K extends ScopeContentKind>(kind: K, items: IScopeItemKinds[K][]): Promise<void> {
    const ids = new Set(items.map((item) => item.id));
    return this.writeEach(kind, items, (list, own) => [...list.filter((item) => !ids.has(item.id)), ...own]);
  }

  // Empties one list in a single write. Resolves to what was in it.
  public removeAll<K extends ScopeContentKind>(kind: K, scope: NoteScope, key: string): Promise<IScopeItemKinds[K][]> {
    return this.enqueue(() => this.writeList(kind, scope, key, (items) => ({ items: [], result: items })));
  }

  // Moves an item to the other scope of the same tab (page ↔ site), in a single write.
  public async move<K extends ScopeContentKind>(kind: K, item: IScopeItemKinds[K], keys: IScopeKeys): Promise<IScopeItemKinds[K]> {
    const [moved] = await this.moveMany(kind, [item], keys);
    return moved ?? item;
  }

  // Undoes move(), in a single write. Edits made since stay.
  public moveBack<K extends ScopeContentKind>(kind: K, moved: IScopeItemKinds[K], original: IScopeItemKinds[K]): Promise<void> {
    return this.moveManyBack(kind, [moved], [original]);
  }

  // Moves several items of one list (one scope key) to the tab's other scope, in a single write.
  public moveMany<K extends ScopeContentKind>(kind: K, items: IScopeItemKinds[K][], keys: IScopeKeys): Promise<IScopeItemKinds[K][]> {
    const [first] = items;
    if (!first) return Promise.resolve([]);
    const scope: NoteScope = first.scope === 'page' ? 'site' : 'page';
    const from = storageKey(kind, first.scope, first.key);
    const to = storageKey(kind, scope, keys[scope]);
    const ids = new Set(items.map((item) => item.id));

    return this.enqueue(async () => {
      const stored = await chromeApiService.storageGet(this.area, [from, to]);
      const source = sortItems(kind, stored[from]);
      const target = sortItems(kind, stored[to]);
      const picked = items
        .map((item) => source.find((i) => i.id === item.id))
        .filter((item): item is IScopeItemKinds[K] => item !== undefined);
      if (picked.length === 0) return [];
      const top = kind === 'todos' ? topPosition(target as ITodo[]) : 0;
      const moved = picked.map((current, index) => {
        const item = { ...current, scope, key: keys[scope] };
        // The first one given ends up on top.
        if (kind === 'todos') item.position = top - (picked.length - 1) + index;
        else delete item.position;
        return item;
      });

      await this.writeLists({ [to]: sortItems(kind, [...target, ...moved]), [from]: source.filter((i) => !ids.has(i.id)) });
      return moved;
    });
  }

  /**
   * Moves every note or to-do of a page of the active tab's site to the site, in a single write
   * ("Pages on this site"). Resolves to them as they were and as moved, for moveManyBack().
   */
  public async moveAll<K extends ScopeContentKind>(kind: K, pageKey: string, keys: IScopeKeys): Promise<IMovedAll<K>> {
    const key = storageKey(kind, 'page', pageKey);
    const originals = sortItems(kind, (await chromeApiService.storageGet(this.area, [key]))[key]);
    return { originals, moved: await this.moveMany(kind, originals, keys) };
  }

  // Undoes moveMany(), in a single write. Edits made since stay.
  public moveManyBack<K extends ScopeContentKind>(kind: K, moved: IScopeItemKinds[K][], originals: IScopeItemKinds[K][]): Promise<void> {
    if (moved.length === 0 || originals.length === 0) return Promise.resolve();
    return this.enqueue(async () => {
      const stored = await chromeApiService.storageGet(this.area, movedBackKeys(kind, moved, originals));
      await this.writeLists(movedBack(kind, moved, originals, stored));
    });
  }

  /**
   * Moves every note and to-do of a site, its pages' included, to one list of the active tab
   * (its site, or its page), in a single write ("Manage by site"). To-dos land on top of the
   * target's, the site's first, then its pages' by key. Resolves to them as they were and as
   * moved, for moveSiteBack().
   */
  public moveSite(site: string, scope: NoteScope, key: string): Promise<IMovedSite> {
    return this.enqueue(async () => {
      const all = await this.readAll();
      const stored = Object.fromEntries(all.map((list) => [list.key, list.value]));
      const sources = all.filter((list) => siteOf(list.key) === site).sort(bySiteThenPage);
      const lists: Record<string, unknown[]> = {};
      const result: IMovedSite = {
        notes: moveListsTo('notes', sources, scope, key, stored, lists),
        todos: moveListsTo('todos', sources, scope, key, stored, lists),
      };
      if (Object.keys(lists).length > 0) await this.writeLists(lists);
      return result;
    });
  }

  // Undoes moveSite(), in a single write: each item back on its own list. Edits made since stay.
  public moveSiteBack(moved: IMovedSite): Promise<void> {
    const kinds = KINDS.filter((kind) => moved[kind].moved.length > 0 && moved[kind].originals.length > 0);
    if (kinds.length === 0) return Promise.resolve();
    const { notes, todos } = moved;
    return this.enqueue(async () => {
      const keys = [
        ...(kinds.includes('notes') ? movedBackKeys('notes', notes.moved, notes.originals) : []),
        ...(kinds.includes('todos') ? movedBackKeys('todos', todos.moved, todos.originals) : []),
      ];
      const stored = await chromeApiService.storageGet(this.area, keys);
      await this.writeLists({
        ...(kinds.includes('notes') ? movedBack('notes', notes.moved, notes.originals, stored) : {}),
        ...(kinds.includes('todos') ? movedBack('todos', todos.moved, todos.originals, stored) : {}),
      });
    });
  }

  /**
   * Saves an edited to-do, in one write: its text, items and date ('' removes it). Items taken out
   * become single to-dos, with the checklist's date.
   */
  public editTodo(todo: ITodo, { text, items, takenOut, due }: ITodoEdit): Promise<ITodo> {
    return this.enqueue(() => this.writeList('todos', todo.scope, todo.key, (todos) => {
      const current = todos.find((t) => t.id === todo.id);
      // Gone meanwhile (deleted in another window): left gone.
      if (!current) return { items: todos, result: todo };
      const now = Date.now();
      const edited = applyTodoEdit(current, { text, items, due: due || undefined }, now);
      const dated = edited.due ? { due: edited.due, reminder: true } : {};

      const singles: ITodo[] = takenOut.map((item) => ({
        ...this.newItem(todo.scope, todo.key, item.text),
        done: item.done,
        doneAt: item.done ? now : null,
        ...dated,
      }));
      const rest = todos.map((t) => (t.id === todo.id ? edited : t));
      const openSingles = singles.filter((t) => !t.done);
      const doneSingles = singles.filter((t) => t.done);
      if (openSingles.length === 0) return { items: [...rest, ...doneSingles], result: edited };

      const open = rest.filter((t) => !t.done);
      const at = open.findIndex((t) => t.id === todo.id) + 1 || open.length;
      const ordered = [...open.slice(0, at), ...openSingles, ...open.slice(at)];
      return {
        items: [...ordered.map((t, index) => ({ ...t, position: index })), ...rest.filter((t) => t.done), ...doneSingles],
        result: edited,
      };
    }));
  }

  public moveIntoChecklist(todo: ITodo, checklist: IChecklist): Promise<IMovedIntoChecklist | null> {
    return this.enqueue(() => this.writeList('todos', checklist.scope, checklist.key, (todos): { items: ITodo[]; result: IMovedIntoChecklist | null } => {
      const single = todos.find((t) => t.id === todo.id);
      const target = todos.find((t) => t.id === checklist.id);
      if (!single || !target || isChecklist(single) || !isChecklist(target)) return { items: todos, result: null };
      const itemId = crypto.randomUUID();
      // The checklist is due by the earlier of the two dates.
      const due = single.done ? target.due : earlierDue(single.due, target.due);
      const dueChanged = due !== target.due;
      const changes: Partial<ITodo> = { items: [...target.items, { id: itemId, text: single.text, done: single.done }], ...(dueChanged ? { due } : {}) };
      const moved = applyTodoEdit(target, changes, Date.now());
      return {
        items: todos.filter((t) => t.id !== single.id).map((t) => (t.id === target.id ? moved : t)),
        result: { before: { single, checklist: target }, checklist: moved as IChecklist, itemId, dueChanged },
      };
    }));
  }

  /**
   * Undoes moveIntoChecklist(): the item leaves the checklist, and `single` is back as it was.
   * Given the checklist as it was (`before`), its due date and reminder state are restored too.
   */
  public moveOutOfChecklist(single: ITodo, checklist: IChecklist, itemId: string, before?: ITodo): Promise<void> {
    return this.enqueue(() => this.write('todos', checklist.scope, checklist.key, (todos) => {
      const now = Date.now();
      const rest = todos.filter((t) => t.id !== single.id).map((t) => {
        if (t.id !== checklist.id || !t.items?.some((item) => item.id === itemId)) return t;
        const restored = applyTodoEdit(t, { items: t.items.filter((item) => item.id !== itemId) }, now);
        return before ? withDueOf(restored, before) : restored;
      });
      return [...rest, single];
    }));
  }

  public reorder(kind: ScopeContentKind, scope: NoteScope, key: string, ids: string[]): Promise<void> {
    return this.enqueue(() => this.write(kind, scope, key, (items: IScopeItem[]) => {
      const reorderable = (item: IScopeItem) => kind === 'notes' || !(item as ITodo).done;
      const byId = new Map(items.filter(reorderable).map((item) => [item.id, item]));
      const ordered = new Set(ids);
      const listed = ids.map((id) => byId.get(id)).filter((item) => item !== undefined);
      const positioned = listed.map((item, index) => ({ ...item, position: index }));
      if (kind === 'notes') return [...items.filter((item) => !ordered.has(item.id)), ...positioned];
      return [
        ...positioned,
        ...items.filter((item) => reorderable(item) && !ordered.has(item.id)),
        ...items.filter((item) => !reorderable(item)),
      ];
    }));
  }

  public async listEverything(): Promise<IStoredItem[]> {
    return (await this.readAll()).flatMap(({ kind, value }) => sortItems(kind, value).map((item) => ({ kind, item })));
  }

  public removeOlderThan(cutoff: Timestamp): Promise<RemovedItems> {
    return this.enqueue(async () => {
      const removed: RemovedItems = {};
      const lists: RemovedItems = {};
      for (const { key, kind, value } of await this.readAll()) {
        const items: IScopeItem[] = sortItems(kind, value);
        const old = items.filter((item) => item.updatedAt < cutoff);
        if (old.length === 0) continue;
        removed[key] = old;
        lists[key] = items.filter((item) => item.updatedAt >= cutoff);
      }
      await this.writeLists(lists);
      return removed;
    });
  }

  public restoreRemoved(removed: RemovedItems): Promise<void> {
    return this.enqueue(async () => {
      const keys = Object.keys(removed);
      if (keys.length === 0) return;
      const stored = await chromeApiService.storageGet(this.area, keys);
      const lists: RemovedItems = {};
      for (const { key, kind, value } of scopeLists(Object.fromEntries(keys.map((key) => [key, stored[key]])))) {
        const current: IScopeItem[] = sortItems(kind, value);
        const ids = new Set(current.map((item) => item.id));
        // An item back elsewhere since (restored, moved...) isn't duplicated.
        const back = (removed[key] ?? []).filter((item) => !ids.has(item.id));
        lists[key] = sortItems(kind, [...current, ...back]);
      }
      await this.writeLists(lists);
    });
  }

  // Every site with notes or to-dos (on the site itself or any of its pages), in one read. Unsorted.
  public async listSites(): Promise<ISiteSummary[]> {
    const sites = new Map<string, ISiteSummary>();
    for (const { key, kind, value } of await this.readAll()) {
      const site = siteOf(key);
      if (!site) continue;
      const items: IScopeItem[] = sortItems(kind, value);
      if (items.length === 0) continue;
      const summary = sites.get(site) ?? { site, notes: 0, todos: 0, overdueTodos: 0, lastEdited: 0 };
      summary[kind] += items.length;
      if (kind === 'todos') summary.overdueTodos += countOverdue(items as ITodo[], Date.now());
      summary.lastEdited = Math.max(summary.lastEdited, ...items.map((item) => item.updatedAt));
      sites.set(site, summary);
    }
    return [...sites.values()];
  }

  /**
   * A site's lists holding notes or to-dos, its pages' included, in one read: the site's first,
   * then its pages' by key, each in the order shown. Read only, so not queued (as listSites).
   */
  public async listSiteLists(site: string): Promise<ISiteList[]> {
    return siteLists((await this.readAll()).filter((list) => siteOf(list.key) === site));
  }

  // Every site's lists, as listSiteLists() gives them, in one read ("Download everything (.zip)").
  // Sites with none left out. Read only, so not queued.
  public async listAllSiteLists(): Promise<Map<string, ISiteList[]>> {
    const sites = new Map<string, IStoredList[]>();
    for (const list of await this.readAll()) {
      const site = siteOf(list.key);
      if (site) sites.set(site, [...(sites.get(site) ?? []), list]);
    }
    const result = new Map<string, ISiteList[]>();
    for (const [site, lists] of sites) {
      const kept = siteLists(lists);
      if (kept.length > 0) result.set(site, kept);
    }
    return result;
  }

  public removeSite(site: string): Promise<RemovedItems> {
    return this.enqueue(async () => {
      const removed: RemovedItems = {};
      for (const { key, kind, value } of await this.readAll()) {
        if (siteOf(key) === site) removed[key] = sortItems(kind, value);
      }
      await chromeApiService.storageRemove(this.area, Object.keys(removed));
      return removed;
    });
  }

  public clearEverything(): Promise<void> {
    return this.enqueue(async () => {
      await chromeApiService.storageRemove(this.area, (await this.readAll()).map(({ key }) => key));
    });
  }

  public migrateTo(target: StorageAreaName): Promise<void> {
    return this.enqueue(async () => {
      const source = this.area;
      if (source === target) return;

      const content = await this.readAll(source);
      const existing = Object.fromEntries((await this.readAll(target)).map(({ key, value }) => [key, value]));
      const merged = mergeContent(existing, content);
      if (target === 'sync') checkSyncQuota(merged, chromeApiService.syncQuota());

      await chromeApiService.storageSet(target, merged);
      // Switch before clearing the source: its removals are then in an area nobody listens to.
      await settingsService.setStorageArea(target);
      await chromeApiService.storageRemove(source, content.map(({ key }) => key));
    });
  }

  public async exportAll(): Promise<IBackup> {
    return createBackup(await this.readAll(), SCHEMA_VERSION, Date.now());
  }

  public async importAll(text: string): Promise<IImported> {
    const incoming = readBackup(text, SCHEMA_VERSION, Date.now());
    return this.enqueue(async () => {
      const existing = Object.fromEntries((await this.readAll()).map(({ key, value }) => [key, value]));
      const imported: IImported = { notes: 0, todos: 0 };
      const changed: IStoredList[] = [];
      for (const list of incoming) {
        const here = new Map(sortItems(list.kind, existing[list.key]).map((item) => [item.id, item.updatedAt]));
        const brought = sortItems(list.kind, list.value).filter((item) => (here.get(item.id) ?? -Infinity) < item.updatedAt);
        imported[list.kind] += brought.length;
        if (brought.length > 0) changed.push(list);
      }
      if (changed.length === 0) return imported;

      const merged = mergeContent(existing, changed);
      if (this.area === 'sync') checkSyncQuota(merged, chromeApiService.syncQuota());
      await this.writeLists(Object.fromEntries(changed.map(({ key }) => [key, merged[key] as unknown[]])));
      return imported;
    });
  }

  private newItem(scope: NoteScope, key: string, text: string): IScopeItem {
    const now = Date.now();
    return { id: crypto.randomUUID(), scope, key, text, createdAt: now, updatedAt: now };
  }

  private add<K extends ScopeContentKind>(kind: K, item: IScopeItemKinds[K]): Promise<IScopeItemKinds[K]> {
    return this.enqueue(async () => {
      await this.write(kind, item.scope, item.key, (items) => [...items, item]);
      return item;
    });
  }

  // Replaces one item by `replace(current)`, in its list's write.
  private replaceItem<K extends ScopeContentKind>(
    kind: K,
    item: IScopeItemKinds[K],
    replace: (current: IScopeItemKinds[K]) => IScopeItemKinds[K]
  ): Promise<IScopeItemKinds[K]> {
    return this.enqueue(() => this.writeList(kind, item.scope, item.key, (items) => {
      const current = items.find((i) => i.id === item.id);
      if (!current) return { items, result: item };
      const replaced = replace(current);
      return { items: items.map((i) => (i === current ? replaced : i)), result: replaced };
    }));
  }

  private async readAll(area: StorageAreaName = this.area): Promise<IStoredList[]> {
    return scopeLists(await chromeApiService.storageGet(area, null));
  }

  private write<K extends ScopeContentKind>(
    kind: K,
    scope: NoteScope,
    key: string,
    change: (items: IScopeItemKinds[K][]) => IScopeItemKinds[K][]
  ): Promise<void> {
    return this.writeList(kind, scope, key, (items) => ({ items: change(items), result: undefined }));
  }

  private async writeList<K extends ScopeContentKind, R>(
    kind: K,
    scope: NoteScope,
    key: string,
    change: (items: IScopeItemKinds[K][]) => { items: IScopeItemKinds[K][]; result: R }
  ): Promise<R> {
    const item = storageKey(kind, scope, key);
    const stored = await chromeApiService.storageGet(this.area, [item]);
    const { items, result } = change(sortItems(kind, stored[item]));
    await this.writeLists({ [item]: sortItems(kind, items) });
    return result;
  }

  /**
   * Rewrites these items as currently stored, wherever they are (one list or several), in one
   * read and one write. Items gone meanwhile stay gone. Resolves to the rewritten items, list by list.
   */
  private async rewriteMany<K extends ScopeContentKind>(
    kind: K,
    items: IScopeItemKinds[K][],
    rewrite: (current: IScopeItemKinds[K]) => IScopeItemKinds[K]
  ): Promise<IScopeItemKinds[K][]> {
    const ids = new Set(items.map((item) => item.id));
    const rewritten: IScopeItemKinds[K][] = [];
    await this.writeEach(kind, items, (list) => {
      if (!list.some((item) => ids.has(item.id))) return null;
      return list.map((current) => {
        if (!ids.has(current.id)) return current;
        const next = rewrite(current);
        rewritten.push(next);
        return next;
      });
    });
    return rewritten;
  }

  /**
   * Changes the lists holding these items (each item's own, from its scope and key), in one read
   * and one write. `change` gets a list as stored and the items given for it, and returns the list
   * to write, or null to leave it as it is.
   */
  private writeEach<K extends ScopeContentKind>(
    kind: K,
    items: IScopeItemKinds[K][],
    change: (list: IScopeItemKinds[K][], own: IScopeItemKinds[K][]) => IScopeItemKinds[K][] | null
  ): Promise<void> {
    if (items.length === 0) return Promise.resolve();
    const byList = new Map<string, IScopeItemKinds[K][]>();
    for (const item of items) {
      const key = storageKey(kind, item.scope, item.key);
      const own = byList.get(key);
      if (own) own.push(item);
      else byList.set(key, [item]);
    }
    return this.enqueue(async () => {
      const stored = await chromeApiService.storageGet(this.area, [...byList.keys()]);
      const lists: Record<string, IScopeItemKinds[K][]> = {};
      for (const [key, own] of byList) {
        const next = change(sortItems(kind, stored[key]), own);
        if (next) lists[key] = sortItems(kind, next);
      }
      if (Object.keys(lists).length > 0) await this.writeLists(lists);
    });
  }

  private async writeLists(lists: Record<string, unknown[]>): Promise<void> {
    const entries = Object.entries(lists);
    const kept = entries.filter(([, items]) => items.length > 0);
    const emptied = entries.filter(([, items]) => items.length === 0).map(([key]) => key);
    if (kept.length > 0) await chromeApiService.storageSet(this.area, Object.fromEntries(kept));
    await chromeApiService.storageRemove(this.area, emptied);
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this._queue.then(() => {
      if (!settingsService.loaded) throw new SettingsNotLoadedError();
      return task();
    });
    // A failed write is reported to its caller, but doesn't block the next ones.
    this._queue = result.catch(() => undefined);
    return result;
  }
}

export const scopeStoreService = ScopeStoreService.getInstance();

// `changes` applied to an item as an edit made at `now` (a to-do's through applyTodoEdit).
function applyEdit<K extends ScopeContentKind>(kind: K, current: IScopeItemKinds[K], changes: ScopeItemChanges<K>, now: Timestamp): IScopeItemKinds[K] {
  if (kind === 'todos') return applyTodoEdit(current as ITodo, changes, now) as IScopeItemKinds[K];
  return { ...current, ...changes, updatedAt: now };
}

// A site's own list first, then its pages' by key.
// Lists of one site: its own first, then its pages' by key, each in the order shown; empty ones left out.
function siteLists(lists: IStoredList[]): ISiteList[] {
  return [...lists]
    .sort(bySiteThenPage)
    .map(({ key, kind, value }) => {
      const [, scope = 'site', ...rest] = key.split(':');
      const list = { scope: scope as NoteScope, key: rest.join(':') };
      return kind === 'notes' ? { ...list, kind, items: sortItems('notes', value) } : { ...list, kind, items: sortItems('todos', value) };
    })
    .filter((list) => list.items.length > 0);
}

function bySiteThenPage(a: IStoredList, b: IStoredList): number {
  const rank = (list: IStoredList) => (list.key.split(':')[1] === 'site' ? 0 : 1);
  return rank(a) - rank(b) || a.key.localeCompare(b.key);
}

/**
 * Re-scopes the items of `sources` of that kind (but the target's own) to `scope`/`key`, adding
 * the lists to write to `lists`: the target with them (to-dos on top, in order; notes without
 * their position), and each source emptied.
 */
function moveListsTo<K extends ScopeContentKind>(
  kind: K,
  sources: IStoredList[],
  scope: NoteScope,
  key: string,
  stored: Record<string, unknown>,
  lists: Record<string, unknown[]>
): IMovedAll<K> {
  const to = storageKey(kind, scope, key);
  const from = sources.filter((list) => list.kind === kind && list.key !== to);
  const originals = from.flatMap((list) => sortItems(kind, list.value));
  if (originals.length === 0) return { originals: [], moved: [] };
  const target = sortItems(kind, stored[to]);
  const top = kind === 'todos' ? topPosition(target as ITodo[]) : 0;
  const moved = originals.map((current, index) => {
    const item = { ...current, scope, key };
    if (kind === 'todos') item.position = top - (originals.length - 1) + index;
    else delete item.position;
    return item;
  });
  for (const list of from) lists[list.key] = [];
  lists[to] = sortItems(kind, [...target, ...moved]);
  return { originals, moved };
}

// The lists an Undo of a move reads: where they were moved to, and where they came from.
function movedBackKeys<K extends ScopeContentKind>(kind: K, moved: IScopeItemKinds[K][], originals: IScopeItemKinds[K][]): string[] {
  const [first] = moved;
  const from = first ? [storageKey(kind, first.scope, first.key)] : [];
  return [...new Set([...from, ...originals.map((item) => storageKey(kind, item.scope, item.key))])];
}

/**
 * The lists to write to send the moved items still where they were moved (one list) back to
 * their originals' lists and places. Edits made since stay; one already back there isn't
 * duplicated; one moved away or deleted since is left so.
 */
function movedBack<K extends ScopeContentKind>(
  kind: K,
  moved: IScopeItemKinds[K][],
  originals: IScopeItemKinds[K][],
  stored: Record<string, unknown>
): Record<string, unknown[]> {
  const [first] = moved;
  if (!first) return {};
  const from = storageKey(kind, first.scope, first.key);
  const ids = new Set(moved.map((item) => item.id));
  const before = new Map(originals.map((item) => [item.id, item]));
  const source = sortItems(kind, stored[from]);
  const back = new Map<string, IScopeItemKinds[K][]>();
  for (const current of source) {
    const original = before.get(current.id);
    if (!original || !ids.has(current.id)) continue;
    const item = { ...current, scope: original.scope, key: original.key, position: original.position };
    if (original.position === undefined) delete item.position;
    const to = storageKey(kind, original.scope, original.key);
    back.set(to, [...(back.get(to) ?? []), item]);
  }
  if (back.size === 0) return {};
  const backIds = new Set([...back.values()].flat().map((item) => item.id));
  const lists: Record<string, unknown[]> = {};
  for (const [to, items] of back) lists[to] = sortItems(kind, [...sortItems(kind, stored[to]).filter((i) => !backIds.has(i.id)), ...items]);
  lists[from] = source.filter((i) => !backIds.has(i.id));
  return lists;
}
