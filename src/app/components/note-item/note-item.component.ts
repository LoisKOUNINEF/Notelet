import {
  Component,
  html,
  joinList,
  nutinIf,
  raw,
  translate,
} from '../../../core/index.js';
import { foldOptimistically, runUndoable } from '../../lib/ui/actions.js';
import { saveEdit } from '../../lib/ui/edit-session.js';
import { editOnClick } from '../../lib/card-click.js';
import { copyWithToast } from '../../lib/ui/clipboard.js';
import { downloadWithToast } from '../../lib/ui/download.js';
import { notesFile } from '../../lib/download-files.js';
import { fitScrollers, overflowsOneLine, requireElement, WidthWatcher } from '../../lib/dom.js';
import { draftsService } from '../../services/drafts/drafts.service.js';
import { noteLabel, noteMessage } from '../../lib/labels.js';
import {
  renderMarkdown,
  renderSummary,
} from '../../lib/markdown-render.js';
import { byData } from '../../lib/selectors.js';
import { focusAfterLeaving } from '../../lib/focus.js';
import { removeOverlays } from '../../lib/overlays.js';
import { noteText } from '../../lib/plain-text.js';
import { editedAgo, patchTimeAgo, timeAgo } from '../../lib/ui/time-ago.js';
import { statsText, textStats } from '../../lib/text-stats.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { ItemMenuComponent } from '../item-menu/item-menu.component.js';
import { NOTE_COMPOSER_INPUT } from '../note-composer/note-composer.component.js';
import { NoteEditorComponent, type INoteEditDraft } from '../note-editor/note-editor.component.js';

interface INoteItemView {
  note: INote;
  editing: boolean;
  edited: boolean;
  // How the handle and the "⋯" trigger name this note (see noteLabel).
  name: string;
  // Folding the text hides lines after the first: its arrow always shows. A single line gets it only
  // while too long to fit on one (measured, see fitArrows).
  canCollapse: boolean;
  collapsed: boolean;
  // The name cut to one line, by its own arrow (shown while it doesn't fit on one, see fitArrows).
  nameCollapsed: boolean;
  // Its text's first line, its Markdown rendered: what a note shows (under its name, if any) when
  // folded, ending with dots when more lines follow (canCollapse).
  summary: Nutin.Template;
  // What Edit and Delete are described by: its name, else its text as shown (folded or not).
  describedBy: string;
  // The list is selecting items: a checkbox replaces the actions (see SelectionController).
  selecting: boolean;
  selected: boolean;
  // Its length, in the tooltip shown on hovering its text (not while editing: the editor counts live).
  stats: string;
}

// What the note list passes to each item, besides the note (see createCatalogComponents).
// Its grab handle shows while the list has two notes or more (see NoteListComponent).
export interface INoteItemOptions {
  // Where "Move to this site/page" sends it: the active tab's keys as of the move (a kept site
  // list stays across the site's pages).
  keys: () => IScopeKeys;
  // The list is selecting items; whether this one is, and how to tell the list it changed.
  selecting: boolean;
  isSelected: (id: string) => boolean;
  onSelect: (id: string, selected: boolean) => void;
}

type NoteMenuAction = 'copy' | 'download' | 'move';

const templateFn = ({ note, editing, edited, name, canCollapse, collapsed, nameCollapsed, summary, describedBy, selecting, selected, stats }: INoteItemView) => html`__TEMPLATE_PLACEHOLDER__`;

// A note's card in the list, found by its id.
export function noteCard(id: string): string {
  return byData('note-id', id);
}

// Where a focus sent to a note lands (a search result opened, see SidebarComponent): its Edit
// button, else its grab handle.
export function noteFocusTargets(id: string): string[] {
  return ['.note-item__edit', '.note-item__handle'].map((control) => `${noteCard(id)} ${control}`);
}

/**
 * One note: its name if it has one, its text, when it was last edited, and its actions (Edit,
 * Delete, and the rest in a "⋯" menu). A click on it opens it for editing too, like Edit. Its arrow
 * folds it down to its name and first line (saved on the note), shown when that hides something:
 * lines after the first, or the end of a line too long for one. Edit mode swaps all that for
 * the note editor in place; the list then keeps it as-is while other notes change.
 */
export class NoteItemComponent extends Component<HTMLElement, INoteItemView> {
  private readonly _note: INote;
  private readonly _options: INoteItemOptions;
  private _editor: NoteEditorComponent | null = null;
  private readonly _arrowsWidth = new WidthWatcher();
  private readonly _tablesWidth = new WidthWatcher();

  constructor(mountTarget: HTMLElement, config: INote & { index: number }, options: INoteItemOptions) {
    const { index: _index, ...note } = config;
    // The item's own root is the <article>, directly inside the catalog's <li>.
    super({
      templateFn,
      mountTarget,
      tagName: 'article',
      props: { className: options.selecting && options.isSelected(note.id) ? 'note-item note-item--selected' : 'note-item' },
      // An edit left open when this note last went away comes back, still open.
      config: NoteItemComponent.viewOf(note, options, draftsService.getEdit('note', note.id) !== null),
    });
    // Lets the list find this note's controls again after it re-renders (see requestFocus).
    this.element.dataset.noteId = note.id;
    this._note = note;
    this._options = options;
    // Only its own <time> changes: an edit in progress isn't re-rendered away.
    this.listen('minute-tick', () => patchTimeAgo(this.element, '.note-item__meta time', this._note.updatedAt));
    // A new text size changes what fits: its arrows and wide tables are measured again.
    this.listen('text-size-changed', () => {
      if (this.config.editing) return;
      if (this.element.querySelector(TABLE)) this.fitTables();
      if (this.needsArrowFit) this.fitArrows();
    });
  }

  private static viewOf(note: INote, options: INoteItemOptions, editing: boolean): INoteItemView {
    const lines = note.text.split('\n').filter((line) => line.trim());
    return {
      canCollapse: lines.length > 1,
      collapsed: !!note.collapsed,
      nameCollapsed: !!note.nameCollapsed,
      summary: renderSummary(note.text),
      describedBy: describedBy(note, !!note.collapsed),
      note,
      editing,
      edited: note.updatedAt !== note.createdAt,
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
          draft: draftsService.getEdit<INoteEditDraft>('note', this._note.id),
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
    this._arrowsWidth.stop();
    this._tablesWidth.stop();
    super.onBeforeRender();
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    if (this.config.editing) return;
    // While selecting, a click on it checks it instead.
    this.eventListeners.push(editOnClick(this.element, () => (this.config.selecting ? this.selectBox()?.click() : this._edit())));
    if (this.element.querySelector(TABLE)) this._tablesWidth.start(this.element, () => this.fitTables());
    // On the article's width, which its arrows don't change: showing one can't undo the measure.
    if (this.needsArrowFit) this._arrowsWidth.start(this.element, () => this.fitArrows());
  }

  protected override onBeforeDestroy(): void {
    removeOverlays(this.element, OVERLAYS);
    this._arrowsWidth.stop();
    this._tablesWidth.stop();
    super.onBeforeDestroy();
  }

  // An arrow is measured (see fitArrows): the name's, or the text's when it's a single line. A
  // multi-line note without a name has only the text's, always shown.
  private get needsArrowFit(): boolean {
    return !this.config.canCollapse || !!this._note.name;
  }

  // Each arrow shows only while folding would hide something: the name's while it doesn't fit on
  // one line (wrapped, or cut when folded), the text's too when it's a single line.
  private fitArrows(): void {
    const nameToggle = this.element.querySelector<HTMLElement>(NAME_ARROW);
    const name = this.element.querySelector<HTMLElement>('.note-item__name');
    if (nameToggle && name) nameToggle.hidden = !overflowsOneLine(name);
    if (this.config.canCollapse) return;
    const toggle = this.element.querySelector<HTMLElement>(ARROW);
    const line = this.element.querySelector<HTMLElement>('.note-item__text, .note-item__summary');
    if (toggle && line) toggle.hidden = !overflowsOneLine(line);
  }

  // A table too wide for the panel scrolls sideways: reachable by keyboard meanwhile, named after its columns.
  private fitTables(): void {
    fitScrollers(this.element, TABLE, (table) => translate('markdown_table_label', joinList(
      [...table.querySelectorAll('th')].map((th) => th.textContent ?? ''), 'list')));
  }

  protected _select(selected: boolean): void {
    this.element.classList.toggle('note-item--selected', selected);
    this._options.onSelect(this._note.id, selected);
  }

  private selectBox(): HTMLInputElement | null {
    return this.element.querySelector<HTMLInputElement>('.note-item__select-box');
  }

  protected _edit(): void {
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
  protected async _toggleCollapsed(): Promise<void> {
    const collapsed = !this.config.collapsed;
    await foldOptimistically(collapsed, (folded) => this.showFold({ collapsed: folded }, ARROW), () => scopeStoreService.setCollapsed('notes', this._note, collapsed), {
      failure: noteMessage('error_update', this._note),
      arrow: this.own(ARROW),
    });
  }

  // The name cut to one line (or shown whole) right away, apart from the text; saved like a fold.
  protected async _toggleNameCollapsed(): Promise<void> {
    const nameCollapsed = !this.config.nameCollapsed;
    await foldOptimistically(nameCollapsed, (folded) => this.showFold({ nameCollapsed: folded }, NAME_ARROW), () => scopeStoreService.setNameCollapsed(this._note, nameCollapsed), {
      failure: noteMessage('error_update', this._note),
      arrow: this.own(NAME_ARROW),
    });
  }

  // Shown folded or not, focus on the arrow that did it.
  private showFold(fold: Partial<Pick<INoteItemView, 'collapsed' | 'nameCollapsed'>>, arrow: string): void {
    this.config = { ...this.config, ...fold, describedBy: describedBy(this._note, fold.collapsed ?? this.config.collapsed) };
    this.render();
    this.element.querySelector<HTMLElement>(arrow)?.focus();
  }

  // From a click outside the editor (`outside`), the focus stays where that click put it.
  private async save(text: string, name: string, outside: boolean): Promise<void> {
    await saveEdit({ editor: this._editor, close: () => this.closeEditor(), cancel: () => this.cancel() }, {
      unchanged: text === this._note.text && name === (this._note.name ?? ''),
      outside,
      failure: noteMessage('error_save', this._note),
      // No name: none stored (storage drops `undefined`).
      save: () => scopeStoreService.update('notes', this._note, { text, name: name || undefined }),
      focus: [this.own('.note-item__edit')],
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

  // "Download": a file named after it, in the Format setting (see lib/download-files.ts).
  private async download(): Promise<void> {
    await downloadWithToast(notesFile([this._note], settingsService.format));
  }

  private async move(): Promise<void> {
    const note = this._note;
    await runUndoable(noteMessage('error_move', note), () => scopeStoreService.move('notes', note, this._options.keys()), (moved) => ({
      message: noteMessage(note.scope === 'page' ? 'toast_moved_to_site' : 'toast_moved_to_page', note),
      undo: () => scopeStoreService.moveBack('notes', moved, note),
      failure: noteMessage('error_move_back', note),
      tone: 'success',
    }), { focus: this.focusAfterLeaving() });
  }

  protected async _delete(): Promise<void> {
    const note = this._note;
    await runUndoable(noteMessage('error_delete', note), async () => {
      await scopeStoreService.remove('notes', note);
      return true;
    }, () => ({ message: noteMessage('toast_deleted', note), undo: () => scopeStoreService.restore('notes', note), failure: noteMessage('error_restore', note) }), {
      focus: this.focusAfterLeaving(),
    });
  }

  // One of this note's controls, found again once the list has re-rendered it.
  private own(control: string): string {
    return `${noteCard(this._note.id)} ${control}`;
  }

  // Once this note leaves the list, the next one takes its position (applied once the list has
  // re-rendered); else the previous one, else the composer. Read when the action starts.
  private focusAfterLeaving(): string[] {
    return focusAfterLeaving(this.element, { idAttribute: 'note-id', control: '.note-item__edit', fallback: [NOTE_COMPOSER_INPUT] });
  }

  private setView(editing: boolean): void {
    this._editor = null;
    this.config = NoteItemComponent.viewOf(this._note, this._options, editing);
    this.render();
  }
}

// The wrapper of its overlays: the length tooltip.
const OVERLAYS = '.note-item__overlays';

// The text's arrow, and the name's.
const ARROW = '.note-item__toggle';
const NAME_ARROW = '.note-item__name-toggle';

// A table's wrapper in the rendered text (see lib/markdown-render.ts).
const TABLE = '.markdown__table';

// What its Edit and Delete are described by: its name, else its text as shown.
function describedBy(note: INote, collapsed: boolean): string {
  return `note-${note.id}-${note.name ? 'name' : collapsed ? 'summary' : 'text'}`;
}
