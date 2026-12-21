import {
  html,
  nutinIf,
  translate,
} from '../../../core/index.js';
import { notesFile, notesZip } from '../../lib/download-files.js';
import { notesText } from '../../lib/plain-text.js';
import { inOrder } from '../../lib/ordering.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { deleteAll } from '../base/delete-all.js';
import { ItemOptionsCache, ReorderableList } from '../base/reorderable-list.js';
import { SelectionController } from '../base/selection-controller.js';
import { NOTE_COMPOSER_INPUT, NoteComposerComponent } from '../note-composer/note-composer.component.js';
import { NoteItemComponent, type INoteItemOptions } from '../note-item/note-item.component.js';

export interface INoteListConfig {
  scope: NoteScope;
  // The active tab's keys, read when they're needed: a kept site list stays across the site's pages.
  keys: () => IScopeKeys;
  notes: INote[];
}

interface INoteListView {
  notes: INote[];
  reorderable: boolean;
  selecting: boolean;
  label: string;
  emptyText: string;
}

const templateFn = ({ notes, reorderable, selecting, label, emptyText }: INoteListView) => html`__TEMPLATE_PLACEHOLDER__`;

// What the list is called on each tab, and what it says while empty.
const TEXTS: Record<NoteScope, { label: Nutin.MessageKey; empty: Nutin.MessageKey }> = {
  page: { label: 'notes_list_page', empty: 'notes_empty_page' },
  site: { label: 'notes_list_site', empty: 'notes_empty_site' },
};

/**
 * The notes of one scope, under their composer (disabled while selecting). Only the notes that changed are re-created when new ones come in, so a
 * note being edited keeps its draft while another one is added or deleted (see ReorderableList).
 */
export class NoteListComponent extends ReorderableList<INote, INoteListView> {
  private readonly _scope: NoteScope;
  private readonly _key: string;
  private readonly _keys: () => IScopeKeys;
  private readonly _itemOptions = new ItemOptionsCache<INoteItemOptions>();
  private readonly _selection: SelectionController<INote>;
  private _composer: NoteComposerComponent | null = null;

  constructor(mountTarget: HTMLElement, { scope, keys, notes }: INoteListConfig) {
    super({ templateFn, mountTarget, config: NoteListComponent.viewOf(scope, notes, null, false) }, notes, {
      kind: 'notes',
      scope,
      key: keys()[scope],
      listSelector: '[data-catalog="notes"]',
      handleSelector: '.note-item__handle',
      idAttribute: 'note-id',
    });
    this._scope = scope;
    // The same while the list is kept (the scope panel keeps it on the same scope and key).
    this._key = keys()[scope];
    this._keys = keys;
    this._selection = new SelectionController<INote>({
      kind: 'notes',
      scope,
      keys,
      composerInput: NOTE_COMPOSER_INPUT,
      items: () => this.items,
      refresh: () => this.refresh(),
      gone: () => this.isDestroyed,
      onSelectingChange: (selecting) => this._composer?.setSelecting(selecting),
    }, {
      toText: (notes) => notesText(notes, { plainText: settingsService.format === 'txt' }),
      toFile: notesFile,
      toZip: (notes) => notesZip(notes, settingsService.format),
    });
  }

  private static viewOf(scope: NoteScope, notes: INote[], order: string[] | null, selecting: boolean): INoteListView {
    return {
      // While a note is picked up and moved, the order it's being moved through.
      notes: order ? inOrder(notes, order) : notes,
      // Two or more: their grab handles show (a class on the list: the items stay as they are). Not
      // while selecting: the checkboxes take the handles' place.
      reorderable: notes.length > 1 && !selecting,
      selecting,
      label: translate(TEXTS[scope].label),
      emptyText: translate(TEXTS[scope].empty),
    };
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    const { selecting } = this.config;
    return [...this.createCatalogComponents({
      items: this.config.notes,
      selector: 'notes',
      elementName: 'note',
      elementTag: 'li',
      component: NoteItemComponent,
      props: this._itemOptions.get([selecting], () => ({
        keys: this._keys, selecting, isSelected: this._selection.isSelected, onSelect: this._selection.onSelect,
      })),
      // An unchanged note keeps its item (and an edit in progress); an edited one has a new updatedAt.
      keepBy: (note: INote) => note.id,
    }), {
      selector: 'note-composer',
      factory: (el) => (this._composer = new NoteComposerComponent(el, { scope: this._scope, key: this._key })),
      keep: 'composer',
    }, this._selection.barChild()];
  }

  protected override onAfterRender(): void {
    const escape = this._selection.afterRender(this.element);
    if (escape) this.eventListeners.push(escape);
    super.onAfterRender();
  }

  protected view(): INoteListView {
    return NoteListComponent.viewOf(this._scope, this.items, this.previewOrder, this._selection.active);
  }

  // The footer's "Select" button.
  protected _select(): void {
    this._selection.start();
  }

  protected reordered(notes: INote[], order: string[]): INote[] {
    return inOrder(notes, order);
  }

  protected async _deleteAll(): Promise<void> {
    await deleteAll('notes', this._scope, this._key, this.items.length, [NOTE_COMPOSER_INPUT]);
  }
}
