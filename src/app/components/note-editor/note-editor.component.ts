import {
  Component,
  html,
  nutinIf,
  translate,
} from '../../../core/index.js';
import { isPlainEnter } from '../../lib/form-keys.js';
import { lineField, requireText } from '../../lib/form-fields.js';
import { requireElement } from '../../lib/dom.js';
import { EditSession } from '../../lib/ui/edit-session.js';
import { noteTextField, noteTextOf } from '../../lib/note-field.js';
import {
  markdownCheatSheet,
} from '../../lib/markdown-help.js';
import { submitShortcut } from '../../lib/platform.js';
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
}

const templateFn = ({ id, text, name, restored }: INoteEditorView) => html`__TEMPLATE_PLACEHOLDER__`;

// A note in edit mode: its optional name and its text, in place of the note until saved or cancelled.
export class NoteEditorComponent extends Component<HTMLElement, INoteEditorView> {
  private readonly _onSave: INoteEditorConfig['onSave'];
  private readonly _onCancel: INoteEditorConfig['onCancel'];
  private readonly _note: INote;
  private readonly _session: EditSession;
  private _stopCounting: () => void = () => {};

  constructor(mountTarget: HTMLElement, { note, draft, onSave, onCancel }: INoteEditorConfig) {
    const text = draft?.text ?? note.text;
    const name = draft?.name ?? note.name ?? '';
    super({ templateFn, mountTarget, config: { id: note.id, text, name, restored: !!draft } });
    this._note = note;
    this._session = new EditSession({ kind: 'note', id: note.id, restored: !!draft, draft: () => this.draft() });
    this._onSave = onSave;
    this._onCancel = onCancel;
  }

  // The note item closes the editor itself (save, cancel): no draft to keep.
  public close(): void {
    this._session.close();
  }

  // A save that failed: the edit is still open, and kept if the editor goes away.
  public reopen(): void {
    this._session.reopen();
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
        onPreviewChange: (on) => this.showField(!on),
      }),
    }];
  }

  protected override onBeforeRender(): void {
    this._stopCounting();
    super.onBeforeRender();
  }

  protected override onBeforeDestroy(): void {
    this._stopCounting();
    this._session.end();
    super.onBeforeDestroy();
  }

  // What's typed, as a draft (see EditSession): null while unchanged, undefined before it's rendered.
  private draft(): INoteEditDraft | null | undefined {
    const textarea = this.element.querySelector<HTMLTextAreaElement>('.note-editor__input');
    const nameInput = this.element.querySelector<HTMLTextAreaElement>('.note-editor__name');
    if (!textarea || !nameInput) return undefined;
    const text = textarea.value;
    const name = nameInput.value;
    return text === this._note.text && name === (this._note.name ?? '') ? null : { text, name };
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    requireText(this.textarea);
    // The name wraps like a checklist's (no length limit). A click outside saves (closes it if unchanged).
    this.eventListeners.push(
      ...lineField(requireElement<HTMLTextAreaElement>(this.element, '.note-editor__name'), { submitOn: 'ctrl-enter' }),
      ...this._session.listen(this.element, { onEscape: () => this._cancel(), onOutside: () => this.submit(true) }),
    );
    // Its formatting shortcuts (see the toolbar above it), and its length, kept up to date in place.
    const count = noteTextField(this.textarea, requireElement(this.element, '.note-editor__count'));
    this.eventListeners.push(...count.listeners);
    this._stopCounting = count.stop;
  }

  // Focuses the text, caret at the end.
  public focus(): void {
    const input = this.textarea;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }

  // The text field, hidden while the toolbar previews it (see FormatToolbarComponent).
  private showField(shown: boolean): void {
    const field = this.element.querySelector<HTMLTextAreaElement>('.note-editor__input');
    if (field) field.hidden = !shown;
  }

  private get textarea(): HTMLTextAreaElement {
    return requireElement(this.element, '.note-editor__input');
  }

  // In the name, Enter goes on to the text (as in a checklist's items: the next field).
  protected _onNameKeydown(event: KeyboardEvent): void {
    if (!isPlainEnter(event)) return;
    event.preventDefault();
    this.focus();
  }

  protected _save(): void {
    this.submit(false);
  }

  // Blank text is left as it is: the form says why on submit, and an outside click does nothing.
  private submit(outside: boolean): void {
    if (this._session.closed) return;
    const text = noteTextOf(this.textarea);
    // Nothing left to keep: deleting a note is its own action.
    if (!text) return;
    this._onSave(text, requireElement<HTMLTextAreaElement>(this.element, '.note-editor__name').value.trim(), { outside });
  }

  protected _cancel(): void {
    this._onCancel();
  }
}
