import { Service } from '../../../core/index.js';

/**
 * To-dos to show with their date picker open when they're next rendered open: askReopen() adds
 * one when the user wants a new date for an overdue to-do they reopen, before the reopen is
 * saved; the save re-creates the to-do's item, whose constructor (TodoItemComponent) takes the
 * request, using it up. A failed save drops it, so a later render doesn't open the picker out of
 * the blue. Kept here, not in the item: the item that asked is destroyed by the save, and a new
 * one shows the reopened to-do.
 */
export class DuePickRequestsService extends Service<DuePickRequestsService> {
  private readonly _ids = new Set<string>();

  constructor() {
    super();
    this.registerCleanup(() => this._ids.clear());
  }

  public add(id: string): void {
    this._ids.add(id);
  }

  // Whether this open to-do was asked to show its date picker (once: the request is used up).
  public take(todo: ITodo): boolean {
    if (todo.done) return false;
    return this._ids.delete(todo.id);
  }

  // Drops a request whose reopen failed.
  public drop(id: string): void {
    this._ids.delete(id);
  }
}

export const duePickRequestsService = DuePickRequestsService.getInstance();
