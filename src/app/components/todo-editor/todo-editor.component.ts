import {
  Component,
  html,
  nutinIf,
  raw,
  translate,
} from '../../../core/index.js';
import { lineField, requireText } from '../../lib/form-fields.js';
import { requireElement } from '../../lib/dom.js';
import { EditSession } from '../../lib/ui/edit-session.js';
import { DueField, dueMin } from '../../lib/due-field.js';
import { submitShortcut } from '../../lib/platform.js';
import type { ITodoEdit } from '../../services/scope-store/scope-store.service.js';
import { isUnchangedEdit, keptItems } from '../../services/scope-store/scope-items.js';
import { ChecklistFieldsComponent } from '../checklist-fields/checklist-fields.component.js';

// What an edit in progress holds, kept as a draft if the editor goes away unsaved.
export interface ITodoEditDraft {
  text: string;
  items: IChecklistItem[];
  // Items taken out of the checklist: single to-dos once saved.
  takenOut?: IChecklistItem[];
  // Its due date ('' for none); absent in drafts kept before due dates.
  due?: string;
}

export interface ITodoEditorConfig {
  todo: ITodo;
  // An earlier, unsaved edit of this to-do to start from.
  draft?: ITodoEditDraft | null;
  // Items left empty are dropped; with none left, it's a single to-do again.
  // The ones taken out become single to-dos. `outside`: from a click outside the editor (see
  // outsideClick), which keeps the focus where it went.
  onSave: (edit: ITodoEdit, options: { outside: boolean }) => void;
  onCancel: () => void;
}

interface ITodoEditorView {
  text: string;
  restored: boolean;
  // Has items: the name is a checklist's.
  hasItems: boolean;
  takenOut: IChecklistItem[];
  due: string;
  // The earliest date the field takes (see dueMin).
  dueMin: string;
}

const templateFn = ({ text, restored, hasItems, takenOut, due, dueMin }: ITodoEditorView) => html`__TEMPLATE_PLACEHOLDER__`;

/**
 * A to-do in edit mode, single or checklist: its name, and one field per item.
 * Adding an item to a single to-do makes it a checklist on save.
 * Removing them all makes a checklist single.
 */
export class TodoEditorComponent extends Component<HTMLElement, ITodoEditorView> {
  private _text: string;
  private _fields: IChecklistItem[];
  private _takenOut: IChecklistItem[];
  private _due: string;
  private readonly _onSave: ITodoEditorConfig['onSave'];
  private readonly _onCancel: ITodoEditorConfig['onCancel'];
  private readonly _todo: ITodo;
  private readonly _session: EditSession;
  private readonly _dueField = new DueField(this.element, 'todo-editor');
  private _checklist: ChecklistFieldsComponent | null = null;

  constructor(mountTarget: HTMLElement, { todo, draft, onSave, onCancel }: ITodoEditorConfig) {
    const text = draft?.text ?? todo.text;
    const fields = draft?.items ?? todo.items ?? [];
    const takenOut = draft?.takenOut ?? [];
    const due = draft?.due ?? todo.due ?? '';
    super({
      templateFn,
      mountTarget,
      props: { className: 'todo-editor' },
      config: { text, restored: !!draft, hasItems: fields.length > 0, takenOut, due, dueMin: dueMin(todo.due) },
    });
    this._due = due;
    this._todo = todo;
    this._session = new EditSession({ kind: 'todo', id: todo.id, restored: !!draft, draft: () => this.draft() });
    this._text = text;
    this._fields = fields;
    this._takenOut = takenOut;
    this._onSave = onSave;
    this._onCancel = onCancel;
  }

  // The to-do item closes the editor itself (save, cancel): no draft to keep.
  public close(): void {
    this._session.close();
  }

  // A save that failed: the edit is still open, and kept if the editor goes away.
  public reopen(): void {
    this._session.reopen();
  }

  // Focuses the name, caret at the end.
  public focus(itemId?: string): void {
    const input = (itemId && this._checklist?.fieldOf(itemId)) || this.input;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }

  protected override onBeforeDestroy(): void {
    this._session.end();
    super.onBeforeDestroy();
  }

  // What's typed, as a draft (see EditSession): null while unchanged, undefined before it's rendered.
  private draft(): ITodoEditDraft | null | undefined {
    if (!this.element.querySelector('.todo-editor__input')) return undefined;
    this.collect();
    const edit = { text: this._text, items: this._fields, takenOut: this._takenOut, due: this._due };
    // The fields hold no checks to compare.
    if (isUnchangedEdit(this._todo, edit, { done: false })) return null;
    return { text: this._text, items: this._fields, takenOut: this._takenOut, ...(this._due ? { due: this._due } : {}) };
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    requireText(this.input);
    // Enter in the name saves, as in a one-line field. A click outside saves (closes it if unchanged).
    this.eventListeners.push(
      ...lineField(this.input),
      ...this._session.listen(this.element, { onEscape: () => this._cancel(), onOutside: () => this.submit(true) }),
    );
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    return [{
      selector: 'checklist-fields',
      factory: (el) => (this._checklist = new ChecklistFieldsComponent(el, {
        items: this._fields,
        label: translate('todo_editor_items'),
        caption: true,
        className: 'todo-editor__items',
        onEscape: () => this._cancel(),
        onLastRemoved: () => requireElement(this.element, '.todo-editor__add-item').focus(),
        onTakeOut: (item) => {
          this._takenOut = [...this._takenOut, item];
          this.refresh();
        },
        // The name's label says whether it's a checklist's.
        onChange: () => {
          if ((this.checklist.count > 0) !== this.config.hasItems) this.refresh();
        },
      })),
      keep: 'fields',
    }];
  }

  private get input(): HTMLTextAreaElement {
    return requireElement(this.element, '.todo-editor__input');
  }

  // Created with the first render, kept across the others.
  private get checklist(): ChecklistFieldsComponent {
    if (!this._checklist) throw new Error('The checklist fields are rendered with the editor.');
    return this._checklist;
  }

  protected _addField(): void {
    this.checklist.add();
  }

  // "Put back": a taken-out item returns to the end of the fields.
  protected _putBack(id: string): void {
    const item = this._takenOut.find((taken) => taken.id === id);
    if (!item) return;
    this._takenOut = this._takenOut.filter((taken) => taken.id !== id);
    this.refresh();
    this.checklist.add(item);
  }

  protected _revealDue(): void {
    this._dueField.reveal(this._todo.due);
  }

  protected _removeDue(): void {
    this._dueField.remove();
  }

  protected _save(): void {
    this.submit(false);
  }

  // A blank name is left as it is: the form says why on submit, and an outside click does nothing.
  private submit(outside: boolean): void {
    if (this._session.closed) return;
    this.collect();
    const text = this._text.trim();
    // Like a blank name: a past date typed in is refused, the field saying why on submit.
    if (!text || !this._dueField.valid) return;
    this._onSave({ text, items: keptItems(this._fields), takenOut: keptItems(this._takenOut), due: this._due }, { outside });
  }

  protected _cancel(): void {
    this._onCancel();
  }

  // What's been typed, back into the state.
  private collect(): void {
    this._text = this.input.value;
    this._fields = this.checklist.values();
    this._due = this._dueField.value;
  }

  // Re-renders, with what's been typed in the name. The items' fields are kept.
  private refresh(): void {
    this.collect();
    this.config = { ...this.config, text: this._text, hasItems: this._fields.length > 0, takenOut: this._takenOut, due: this._due, dueMin: dueMin(this._todo.due) };
    this.render();
  }
}
