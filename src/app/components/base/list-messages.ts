// The messages about several items of a list at once (selected, or all), for each kind: whole
// sentences, as each language agrees their words with the count and the kind.
export interface IListMessages {
  // "Delete all": the dialog's title on each tab, and its message.
  deleteAllTitle: Record<NoteScope, Nutin.MessageKey>;
  deleteAllConfirm: Nutin.PluralBase;
  deleteFailed: Nutin.MessageKey;
  deleted: Nutin.PluralBase;
  restoreFailed: Nutin.MessageKey;
  moveFailed: Nutin.MessageKey;
  movedToSite: Nutin.PluralBase;
  movedToPage: Nutin.PluralBase;
  moveBackFailed: Nutin.MessageKey;
  copied: Nutin.PluralBase;
  downloading: Nutin.PluralBase;
}

export const LIST_MESSAGES: Record<ScopeContentKind, IListMessages> = {
  notes: {
    deleteAllTitle: { page: 'confirm_delete_all_notes_page', site: 'confirm_delete_all_notes_site' },
    deleteAllConfirm: 'confirm_delete_all_notes',
    deleteFailed: 'error_delete_notes',
    deleted: 'toast_notes_deleted',
    restoreFailed: 'error_restore_notes',
    moveFailed: 'error_move_notes',
    movedToSite: 'toast_notes_moved_to_site',
    movedToPage: 'toast_notes_moved_to_page',
    moveBackFailed: 'error_move_notes_back',
    copied: 'toast_notes_copied',
    downloading: 'toast_notes_downloading',
  },
  todos: {
    deleteAllTitle: { page: 'confirm_delete_all_todos_page', site: 'confirm_delete_all_todos_site' },
    deleteAllConfirm: 'confirm_delete_all_todos',
    deleteFailed: 'error_delete_todos',
    deleted: 'toast_todos_deleted',
    restoreFailed: 'error_restore_todos',
    moveFailed: 'error_move_todos',
    movedToSite: 'toast_todos_moved_to_site',
    movedToPage: 'toast_todos_moved_to_page',
    moveBackFailed: 'error_move_todos_back',
    copied: 'toast_todos_copied',
    downloading: 'toast_todos_downloading',
  },
};
