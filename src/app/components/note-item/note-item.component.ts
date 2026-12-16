import {
  Component,
  html,
  joinList,
  // @ts-ignore : function used in HTML template
  nutinIf,
  // @ts-ignore : function used in HTML template
  raw,
  translate,
} from '../../../core/index.js';
import { runAction } from '../../lib/actions.js';
import { editOnClick } from '../../lib/card-click.js';
import { copyWithToast } from '../../lib/clipboard.js';
import { downloadWithToast } from '../../lib/download.js';
import { notesFile } from '../../lib/file-names.js';
import { fitScrollers, onWidthChange, overflowsOneLine, requireElement } from '../../lib/dom.js';
import { getEditDraft } from '../../lib/drafts.js';
import { noteLine, noteMessage } from '../../lib/labels.js';
import {
  // @ts-ignore : function used in HTML template
  renderMarkdown,
  renderSummary,
} from '../../lib/markdown.js';
import { byData } from '../../lib/focus.js';
import { removeOverlays } from '../../lib/overlays.js';
import { noteText } from '../../lib/plain-text.js';
import {
  // @ts-ignore : function used in HTML template
  formatDateTime,
  formatTimeAgo,
} from '../../lib/pipes.js';
import { statsText, textStats } from '../../lib/text-stats.js';
import { notifierService } from '../../services/notifier/notifier.service.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { ItemMenuComponent } from '../item-menu/item-menu.component.js';
import { NOTE_COMPOSER_INPUT } from '../note-composer/note-composer.component.js';
import { NoteEditorComponent, type INoteEditDraft } from '../note-editor/note-editor.component.js';

interface INoteItemView {
  note: INote;
  editing: boolean;
  edited: boolean;
  reorderable: boolean;
  // How the handle and the "⋯" trigger name this note (see noteLabel).
  name: string;
  // Folding the text hides lines after the first: its arrow always shows. A single line gets it only
  // while too long to fit on one (measured, see fitArrows).
  canCollapse: boolean;
  collapsed: boolean;
  // The name cut to one line, by its own arrow (shown while it doesn't fit on one, see fitArrows).
  nameCollapsed: boolean;
  // Its text's first line, its Markdown rendered: what a note shows (under its name, if any) when folded.
  summary: Nutin.Template;
  // More lines follow the summary: it ends with dots.
  more: boolean;
  // The list is selecting items: a checkbox replaces the actions (see ReorderableList).
  selecting: boolean;
  selected: boolean;
  // Its length, in the tooltip shown on hovering its text (not while editing: the editor counts live).
  stats: string;
}

// What the note list passes to each item, besides the note (see createCatalogComponents).
export interface INoteItemOptions {
  // Where "Move to this site/page" sends it.
  keys: IScopeKeys;
  // Shows the grab handle (when there are at least two notes). The list's <a11y-reorder> runs the gestures.
  reorderable: boolean;
  // The list is selecting items; whether this one is, and how to tell the list it changed.
  selecting: boolean;
  isSelected: (id: string) => boolean;
  onSelect: (id: string, selected: boolean) => void;
}

type NoteMenuAction = 'copy' | 'download' | 'move';

// @ts-ignore : variable(s) used in HTML template
const templateFn = ({ note, editing, edited, reorderable, name, canCollapse, collapsed, nameCollapsed, summary, more, selecting, selected, stats }: INoteItemView) => html`__TEMPLATE_PLACEHOLDER__`;

/**
 * One note: its name if it has one, its text, when it was last edited, and its actions (Edit,
 * Delete, and the rest in a "⋯" menu). A click on it opens it for editing too, like Edit. Its arrow
 * folds it down to its name and first line (saved on the note), shown when that hides something:
 * lines after the first, or the end of a line too long for one. Edit mode swaps all that for
 * the note editor in place; the list then keeps it as-is while other notes change.
 */
export class NoteItemComponent extends Component<HTMLElement, INoteItemView> {
  private _note: INote;
  private _index: number;
  private _options: INoteItemOptions;
  private _editor: NoteEditorComponent | null = null;
  private _resizeObserver: ResizeObserver | null = null;
  private _stopFittingTables: () => void = () => {};

  constructor(mountTarget: HTMLElement, config: INote & { index: number }, options: INoteItemOptions) {
    const { index, ...note } = config;
    // The item's own root is the <article>, directly inside the catalog's <li>.
    super({
      templateFn,
      mountTarget,
      tagName: 'article',
      props: { className: options.selecting && options.isSelected(note.id) ? 'note-item note-item--selected' : 'note-item' },
      // An edit left open when this note last went away comes back, still open.
      config: NoteItemComponent.viewOf(note, options, getEditDraft('note', note.id) !== null),
    });
    // Lets the list find this note's controls again after it re-renders (see requestFocus).
    this.element.dataset.noteId = note.id;
    this._note = note;
    this._index = index;
    this._options = options;
    // Only its own <time> changes: an edit in progress isn't re-rendered away.
    this.listen('minute-tick', () => {
      const time = this.element.querySelector('.note-item__meta time');
      if (time) time.textContent = formatTimeAgo(this._note.updatedAt);
    });
    // A new text size changes what fits: its arrows and wide tables are measured again.
    this.listen('text-size-changed', () => {
      if (this.config.editing) return;
      if (this.element.querySelector(TABLE)) this.fitTables();
      if (!this.config.canCollapse || this._note.name) this.fitArrows();
    });
  }

  private static viewOf(note: INote, options: INoteItemOptions, editing: boolean): INoteItemView {
    const lines = note.text.split('\n').filter((line) => line.trim());
    return {
      canCollapse: lines.length > 1,
      collapsed: !!note.collapsed,
      nameCollapsed: !!note.nameCollapsed,
      summary: renderSummary(note.text),
      more: lines.length > 1,
      note,
      editing,
      edited: note.updatedAt !== note.createdAt,
      reorderable: options.reorderable,
      name: noteLabel(note),
      selecting: options.selecting,
      selected: options.selecting && options.isSelected(note.id),
      stats: editing || options.selecting ? '' : statsText(textStats(note.text)),
    };
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    if (this.config.editing) {
      return [{
        selector: 'note-editor',
        factory: (el) => (this._editor = new NoteEditorComponent(el, {
          note: this._note,
          draft: getEditDraft<INoteEditDraft>('note', this._note.id),
          onSave: (text, name, { outside }) => void this.save(text, name, outside),
          onCancel: () => this.cancel(),
        })),
      }];
    }
    return [{
      selector: 'item-menu',
      factory: (el) => new ItemMenuComponent<NoteMenuAction>(el, {
        id: `note-${this._note.id}`,
        name: this.config.name,
        actions: [
          { value: 'copy', label: translate('action_copy') },
          { value: 'download', label: translate('action_download') },
          { value: 'move', label: translate(this._note.scope === 'page' ? 'action_move_to_site' : 'action_move_to_page') },
        ],
        onAction: (action) => this.onMenuAction(action),
      }),
    }];
  }

  protected override onBeforeRender(): void {
    // The length tooltip is an overlay on <body> (see lib/overlays.ts).
    removeOverlays(this.element, OVERLAYS);
    this._resizeObserver?.disconnect();
    this._stopFittingTables();
    super.onBeforeRender();
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    if (this.config.editing) return;
    // While selecting, a click on it checks it instead.
    this.eventListeners.push(editOnClick(this.element, () => (this.config.selecting ? this.selectBox()?.click() : this._edit())));
    if (this.element.querySelector(TABLE)) {
      this.fitTables();
      this._stopFittingTables = onWidthChange(this.element, () => this.fitTables());
    }
    if (this.config.canCollapse && !this._note.name) return;
    this.fitArrows();
    // The article's width, which its arrows don't change: showing one can't undo the measure.
    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(() => this.fitArrows());
      this._resizeObserver.observe(this.element);
    }
  }

  protected override onBeforeDestroy(): void {
    removeOverlays(this.element, OVERLAYS);
    this._resizeObserver?.disconnect();
    this._stopFittingTables();
    super.onBeforeDestroy();
  }

  // Each arrow shows only while folding would hide something: the name's while it doesn't fit on
  // one line (wrapped, or cut when folded), the text's too when it's a single line.
  private fitArrows(): void {
    const nameToggle = this.element.querySelector<HTMLElement>('.note-item__name-toggle');
    const name = this.element.querySelector<HTMLElement>('.note-item__name');
    if (nameToggle && name) nameToggle.hidden = !overflowsOneLine(name);
    if (this.config.canCollapse) return;
    const toggle = this.element.querySelector<HTMLElement>('.note-item__toggle');
    const line = this.element.querySelector<HTMLElement>('.note-item__text, .note-item__summary');
    if (toggle && line) toggle.hidden = !overflowsOneLine(line);
  }

  // A table too wide for the panel scrolls sideways: reachable by keyboard meanwhile, named after its columns.
  private fitTables(): void {
    fitScrollers(this.element, TABLE, (table) => translate('markdown_table_label', joinList(
      [...table.querySelectorAll('th')].map((th) => th.textContent ?? ''), 'list')));
  }

  // @ts-ignore : function used in HTML template
  private _select(selected: boolean): void {
    this.element.classList.toggle('note-item--selected', selected);
    this._options.onSelect(this._note.id, selected);
  }

  private selectBox(): HTMLInputElement | null {
    return this.element.querySelector<HTMLInputElement>('.note-item__select-box');
  }

  private _edit(): void {
    this.setView(true);
    this._editor?.focus();
  }

  private cancel(): void {
    this.closeEditor();
    requireElement(this.element, '.note-item__edit').focus();
  }

  // Back to view mode, the edit dropped; the focus is left to the caller.
  private closeEditor(): void {
    this._editor?.close();
    this.setView(false);
  }

  // Folded right away; the stored note then comes back as a new list item, focus on its arrow.
  // @ts-ignore : function used in HTML template
  private async _toggleCollapsed(): Promise<void> {
    const collapsed = !this.config.collapsed;
    this.config = { ...this.config, collapsed };
    this.render();
    this.element.querySelector<HTMLElement>('.note-item__toggle')?.focus();
    await runAction(noteMessage('error_update', this._note), () => scopeStoreService.setCollapsed('notes', this._note, collapsed), {
      focus: [this.own('.note-item__toggle')],
      onError: () => {
        this.config = { ...this.config, collapsed: !collapsed };
        this.render();
      },
    });
  }

  // The name cut to one line (or shown whole) right away, apart from the text; saved like a fold.
  // @ts-ignore : function used in HTML template
  private async _toggleNameCollapsed(): Promise<void> {
    const nameCollapsed = !this.config.nameCollapsed;
    this.config = { ...this.config, nameCollapsed };
    this.render();
    this.element.querySelector<HTMLElement>('.note-item__name-toggle')?.focus();
    await runAction(noteMessage('error_update', this._note), () => scopeStoreService.setNameCollapsed(this._note, nameCollapsed), {
      focus: [this.own('.note-item__name-toggle')],
      onError: () => {
        this.config = { ...this.config, nameCollapsed: !nameCollapsed };
        this.render();
      },
    });
  }

  // From a click outside the editor (`outside`), the focus stays where that click put it.
  private async save(text: string, name: string, outside: boolean): Promise<void> {
    if (text === this._note.text && name === (this._note.name ?? '')) {
      if (outside) this.closeEditor();
      else this.cancel();
      return;
    }

    // The saved note comes back through `scope-content-changed` as a new list item, in view mode:
    // this one goes away with no draft to keep.
    this._editor?.close();
    // No name: none stored (storage drops `undefined`).
    await runAction(noteMessage('error_save', this._note), () => scopeStoreService.update('notes', this._note, { text, name: name || undefined }), {
      focus: outside ? undefined : [this.own('.note-item__edit')],
      onError: () => this._editor?.reopen(),
    });
  }

  private onMenuAction(action: NoteMenuAction): void {
    switch (action) {
      case 'copy': void this.copy(); break;
      case 'download': void this.download(); break;
      case 'move': void this.move(); break;
    }
  }

  // "Copy to clipboard": its name and text, as typed, or without Markdown with Format .txt (see lib/plain-text.ts).
  private async copy(): Promise<void> {
    const note = this._note;
    await copyWithToast(noteText(note, { plainText: settingsService.format === 'txt' }), noteMessage('toast_copied', note));
  }

  // "Download": a file named after it, in the Format setting (see lib/file-names.ts).
  private async download(): Promise<void> {
    await downloadWithToast(notesFile([this._note], settingsService.format));
  }

  private async move(): Promise<void> {
    const note = this._note;
    const moved = await runAction(noteMessage('error_move', note), () => scopeStoreService.move('notes', note, this._options.keys), {
      focus: this.focusAfterLeaving(),
    });
    if (moved) {
      notifierService.undoable(noteMessage(note.scope === 'page' ? 'toast_moved_to_site' : 'toast_moved_to_page', note), () => scopeStoreService.moveBack('notes', moved, note), noteMessage('error_move_back', note), 'success');
    }
  }

  // @ts-ignore : function used in HTML template
  private async _delete(): Promise<void> {
    const note = this._note;
    const deleted = await runAction(noteMessage('error_delete', note), async () => {
      await scopeStoreService.remove('notes', note);
      return true;
    }, { focus: this.focusAfterLeaving() });
    if (deleted) notifierService.undoable(noteMessage('toast_deleted', note), () => scopeStoreService.restore('notes', note), noteMessage('error_restore', note));
  }

  // One of this note's controls, found again once the list has re-rendered it.
  private own(control: string): string {
    return `${byData('note-id', this._note.id)} ${control}`;
  }

  // Once this note leaves the list, the next one takes its index (applied once the list has
  // re-rendered); else the previous one, else the composer.
  private focusAfterLeaving(): string[] {
    return [
      `[data-index="${this._index}"] .note-item__edit`,
      `[data-index="${this._index - 1}"] .note-item__edit`,
      NOTE_COMPOSER_INPUT,
    ];
  }

  private setView(editing: boolean): void {
    this._editor = null;
    this.config = NoteItemComponent.viewOf(this._note, this._options, editing);
    this.render();
  }
}

// The wrapper of its overlays: the length tooltip.
const OVERLAYS = '.note-item__overlays';

// A table's wrapper in the rendered text (see lib/markdown.ts).
const TABLE = '.markdown__table';

// Longest name read out for a note: a long note would otherwise be read in full on every control.
const LABEL_LENGTH = 60;

/**
 * How a note is named by its controls (Edit/Delete descriptions, the handle, the "⋯" trigger)
 * and while it's moved: its name if it has one, else its text's first line (see noteLine), cut to a
 * readable length.
 */
export function noteLabel(note: INote): string {
  const label = note.name || noteLine(note.text ?? '') || translate('note_label_fallback');
  return label.length > LABEL_LENGTH ? `${label.slice(0, LABEL_LENGTH - 1).trimEnd()}…` : label;
}
