import {
  Component,
  html,
  // @ts-ignore : function used in HTML template
  nutinIf,
  translate,
} from '../../../core/index.js';
import { announce } from 'a11y-elements/core';
import { formKeys, isPlainEnter, lineField, outsideClick, requireElement, requireText } from '../../lib/dom.js';
import { keepDraftsOf, setEditDraft } from '../../lib/drafts.js';
import { formatKeys } from '../../lib/format-keys.js';
import { tidyEmphasis } from '../../lib/markdown-edit.js';
import {
  // @ts-ignore : function used in HTML template
  markdownCheatSheet,
} from '../../lib/markdown-help.js';
import { submitShortcut } from '../../lib/platform.js';
import { liveCount, statsText, textStats } from '../../lib/text-stats.js';
import { FormatToolbarComponent } from '../format-toolbar/format-toolbar.component.js';

// What an edit in progress holds, kept as a draft if the editor goes away unsaved.
export interface INoteEditDraft {
  text: string;
  name: string;
}

export interface INoteEditorConfig {
  note: INote;
  // An earlier, unsaved edit of this note to start from.
  draft?: INoteEditDraft | null;
  // `name` is trimmed: '' for no name. `outside`: from a click outside the editor (see outsideClick),
  // which keeps the focus where it went.
  onSave: (text: string, name: string, options: { outside: boolean }) => void;
  onCancel: () => void;
}

interface INoteEditorView {
  // The note's id, for the ids in the editor.
  id: string;
  text: string;
  name: string;
  restored: boolean;
  // The text's length when the editor opens; kept up to date in place (see liveCount).
  count: string;
}

// @ts-ignore : variable(s) used in HTML template
const templateFn = ({ id, text, name, restored, count }: INoteEditorView) => html`__TEMPLATE_PLACEHOLDER__`;

// A note in edit mode: its optional name and its text, in place of the note until saved or cancelled.
export class NoteEditorComponent extends Component<HTMLElement, INoteEditorView> {
  private _onSave: INoteEditorConfig['onSave'];
  private _onCancel: INoteEditorConfig['onCancel'];
  private readonly _note: INote;
  private readonly _restored: boolean;
  private _announced = false;
  // Saved or cancelled: nothing to keep when the editor goes away.
  private _closed = false;
  // Also kept when the panel closes (see keepDraftsOf).
  private readonly _stopKeeping = keepDraftsOf(() => this.saveDraft());
  private _stopCounting: () => void = () => {};

  constructor(mountTarget: HTMLElement, { note, draft, onSave, onCancel }: INoteEditorConfig) {
    const text = draft?.text ?? note.text;
    const name = draft?.name ?? note.name ?? '';
    super({ templateFn, mountTarget, config: { id: note.id, text, name, restored: !!draft, count: statsText(textStats(text)) } });
    this._note = note;
    this._restored = !!draft;
    this._onSave = onSave;
    this._onCancel = onCancel;
  }

  // The note item closes the editor itself (save, cancel): no draft to keep.
  public close(): void {
    this._closed = true;
    setEditDraft('note', this._note.id, null);
  }

  // A save that failed: the edit is still open, and kept if the editor goes away.
  public reopen(): void {
    this._closed = false;
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    const id = this._note.id;
    return [{
      selector: 'format-toolbar',
      factory: (el) => new FormatToolbarComponent(el, {
        id: `note-${id}`,
        fieldId: `note-${id}-input`,
        field: () => this.element.querySelector<HTMLTextAreaElement>('.note-editor__input'),
        helpId: `note-${id}-markdown-help`,
      }),
    }];
  }

  protected override onBeforeRender(): void {
    this._stopCounting();
    super.onBeforeRender();
  }

  protected override onBeforeDestroy(): void {
    this._stopCounting();
    this._stopKeeping();
    this.saveDraft();
    super.onBeforeDestroy();
  }

  // The edit as a draft, unless closed (saved or cancelled), unchanged, or not rendered yet.
  private saveDraft(): void {
    const textarea = this.element.querySelector<HTMLTextAreaElement>('.note-editor__input');
    const nameInput = this.element.querySelector<HTMLTextAreaElement>('.note-editor__name');
    if (this._closed || !textarea || !nameInput) return;
    const text = textarea.value;
    const name = nameInput.value;
    const unchanged = text === this._note.text && name === (this._note.name ?? '');
    setEditDraft('note', this._note.id, unchanged ? null : { text, name });
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    requireText(this.textarea);
    // The name wraps like a checklist's (no length limit). Ctrl/Cmd+Enter saves and Escape
    // cancels from anywhere in the editor, buttons included.
    this.eventListeners.push(
      ...lineField(requireElement<HTMLTextAreaElement>(this.element, '.note-editor__name'), { submitOn: 'ctrl-enter' }),
      ...formKeys(requireElement<HTMLFormElement>(this.element, 'form'), { onEscape: () => this._cancel() }),
      // A click elsewhere in the panel saves too (closes it if unchanged).
      ...outsideClick(this.element, () => this.submit(true)),
    );
    // Its formatting shortcuts, and Enter going on with a list (see the toolbar above it).
    this.eventListeners.push(...formatKeys(this.textarea));
    const count = liveCount(this.textarea, requireElement(this.element, '.note-editor__count'));
    this.eventListeners.push(...count.listeners);
    this._stopCounting = count.stop;
    if (this._restored && !this._announced) {
      this._announced = true;
      announce(translate('editor_restored'));
    }
  }

  // Focuses the text, caret at the end.
  public focus(): void {
    const input = this.textarea;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }

  private get textarea(): HTMLTextAreaElement {
    return requireElement(this.element, '.note-editor__input');
  }

  // In the name, Enter goes on to the text (as in a checklist's items: the next field).
  // @ts-ignore : function used in HTML template
  private _onNameKeydown(event: KeyboardEvent): void {
    if (!isPlainEnter(event)) return;
    event.preventDefault();
    this.focus();
  }

  // @ts-ignore : function used in HTML template
  private _save(): void {
    this.submit(false);
  }

  // Blank text is left as it is: the form says why on submit, and an outside click does nothing.
  private submit(outside: boolean): void {
    if (this._closed) return;
    // Bold and italic marks typed with a space inside, which wouldn't render, tidied (see tidyEmphasis).
    const text = tidyEmphasis(this.textarea.value).trim();
    // Nothing left to keep: deleting a note is its own action.
    if (!text) return;
    this._onSave(text, requireElement<HTMLTextAreaElement>(this.element, '.note-editor__name').value.trim(), { outside });
  }

  private _cancel(): void {
    this._onCancel();
  }


}
