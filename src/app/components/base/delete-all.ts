import { plural, translate } from '../../../core/index.js';
import { runUndoable } from '../../lib/ui/actions.js';
import { confirmService } from '../../services/confirm/confirm.service.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { LIST_MESSAGES } from './list-messages.js';

/**
 * A list's "Delete all": once confirmed, every note or to-do of the list (`kind` in `scope` at
 * `key`, `count` of them) deleted in one write, with Undo. The focus then goes to `focus`.
 */
export async function deleteAll(kind: ScopeContentKind, scope: NoteScope, key: string, count: number, focus: string[]): Promise<void> {
  const messages = LIST_MESSAGES[kind];
  const confirmed = await confirmService.ask({
    title: translate(messages.deleteAllTitle[scope]),
    message: plural(messages.deleteAllConfirm, count),
    confirmLabel: translate('button_delete_all'),
  });
  if (!confirmed) return;
  await runUndoable(translate(messages.deleteFailed), () => scopeStoreService.removeAll(kind, scope, key), (removed) => ({
    message: plural(messages.deleted, removed.length),
    undo: () => scopeStoreService.restoreMany(kind, removed),
    failure: translate(messages.restoreFailed),
  }), { focus });
}
