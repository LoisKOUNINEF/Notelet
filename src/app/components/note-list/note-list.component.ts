import {
  html,
  // @ts-ignore : function used in HTML template
  nutinIf,
} from '../../../core/index.js';
import { runAction } from '../../lib/actions.js';
import { plural, translate } from '../../lib/i18n.js';
import type { MessageKey } from '../../lib/message-keys.js';
import { notesFile, notesZip, type ITextFile } from '../../lib/file-names.js';
import { notesText, type TextFormat } from '../../lib/plain-text.js';
import { inOrder } from '../../lib/unchanged.js';
import { confirmService } from '../../services/confirm/confirm.service.js';
import { notifierService } from '../../services/notifier/notifier.service.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { ItemOptionsCache, ReorderableList } from '../base/reorderable-list.js';
import { NOTE_COMPOSER_INPUT } from '../note-composer/note-composer.component.js';
import { NoteItemComponent, type INoteItemOptions } from '../note-item/note-item.component.js';

export interface INoteListConfig {
  scope: NoteScope;
  keys: IScopeKeys;
  notes: INote[];
  // Selecting started or stopped: the panel disables the note composer meanwhile.
  onSelectingChange?: (selecting: boolean) => void;
}

interface INoteListView {
  notes: INote[];
  reorderable: boolean;
  selecting: boolean;
  label: string;
  emptyText: string;
}

// @ts-ignore : variable(s) used in HTML template
const templateFn = ({ notes, reorderable, selecting, label, emptyText }: INoteListView) => html`__TEMPLATE_PLACEHOLDER__`;

const EMPTY_TEXT: Record<NoteScope, MessageKey> = {
  page: 'notes_empty_page',
  site: 'notes_empty_site',
};

/**
 * The notes of one scope. Only the notes that changed are re-created when new ones come in, so a
 * note being edited keeps its draft while another one is added or deleted (see ReorderableList).
 */
export class NoteListComponent extends ReorderableList<INote, INoteListView> {
  private readonly _scope: NoteScope;
  private readonly _key: string;
  private readonly _keys: IScopeKeys;
  private readonly _itemOptions = new ItemOptionsCache<INoteItemOptions>();
  private readonly _onSelectingChange: ((selecting: boolean) => void) | undefined;

  constructor(mountTarget: HTMLElement, { scope, keys, notes, onSelectingChange }: INoteListConfig) {
    super({ templateFn, mountTarget, config: NoteListComponent.viewOf(scope, notes, null, false) }, notes, {
      kind: 'notes',
      scope,
      key: keys[scope],
      listSelector: '[data-catalog="notes"]',
      handleSelector: '.note-item__handle',
      idAttribute: 'note-id',
      keys,
      composerInput: NOTE_COMPOSER_INPUT,
    });
    this._scope = scope;
    this._key = keys[scope];
    this._keys = keys;
    this._onSelectingChange = onSelectingChange;
  }

  protected override onSelectingChange(selecting: boolean): void {
    this._onSelectingChange?.(selecting);
  }

  // Gone while selecting (should the composer outlive it): the composer isn't left disabled.
  protected override onBeforeDestroy(): void {
    if (this.selecting) this._onSelectingChange?.(false);
    super.onBeforeDestroy();
  }

  private static viewOf(scope: NoteScope, notes: INote[], order: string[] | null, selecting: boolean): INoteListView {
    return {
      // While a note is picked up and moved, the order it's being moved through.
      notes: order ? inOrder(notes, order) : notes,
      // Not while selecting: the checkboxes take the handles' place.
      reorderable: notes.length > 1 && !selecting,
      selecting,
      label: translate(scope === 'page' ? 'notes_list_page' : 'notes_list_site'),
      emptyText: translate(EMPTY_TEXT[scope]),
    };
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    const { reorderable, selecting } = this.config;
    return [...this.createCatalogComponents({
      items: this.config.notes,
      selector: 'notes',
      elementName: 'note',
      elementTag: 'li',
      component: NoteItemComponent,
      props: this._itemOptions.get([reorderable, selecting], () => ({
        keys: this._keys, reorderable, selecting, isSelected: this.isSelected, onSelect: this.onSelect,
      })),
      // An unchanged note keeps its item (and an edit in progress); an edited one has a new updatedAt.
      keepBy: (note: INote) => note.id,
    }), this.selectionBarChild()];
  }

  protected view(): INoteListView {
    return NoteListComponent.viewOf(this._scope, this.items, this.previewOrder, this.selecting);
  }

  protected reordered(notes: INote[], order: string[]): INote[] {
    return inOrder(notes, order);
  }

  protected clipboardText(notes: INote[]): string {
    return notesText(notes, { plainText: settingsService.copyPlainText });
  }

  protected textFile(notes: INote[], format: TextFormat): ITextFile {
    return notesFile(notes, format);
  }

  protected zipFile(notes: INote[]): ITextFile {
    return notesZip(notes, settingsService.zipFormat);
  }

  // @ts-ignore : function used in HTML template
  private async _deleteAll(): Promise<void> {
    const confirmed = await confirmService.ask({
      title: translate(this._scope === 'page' ? 'confirm_delete_all_notes_page' : 'confirm_delete_all_notes_site'),
      message: plural('confirm_delete_all_notes', this.items.length),
      confirmLabel: translate('button_delete_all'),
    });
    if (!confirmed) return;

    const removed = await runAction(translate('error_delete_notes'), () => scopeStoreService.removeAll('notes', this._scope, this._key), {
      focus: [NOTE_COMPOSER_INPUT],
    });
    if (removed) {
      notifierService.undoable(plural('toast_notes_deleted', removed.length), () => scopeStoreService.restoreMany('notes', removed), translate('error_restore_notes'));
    }
  }
}
