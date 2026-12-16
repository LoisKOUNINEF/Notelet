import {
  Component,
  html,
  // @ts-ignore : function used in HTML template
  nutinIf,
  // @ts-ignore : function used in HTML template
  raw,
  translate,
} from '../../../core/index.js';
import { announce } from 'a11y-elements/core';
import { formKeys, lineField, outsideClick, requireElement, requireText } from '../../lib/dom.js';
import { keepDraftsOf, setEditDraft } from '../../lib/drafts.js';
import { dueMin, dueValid, dueValue, removeDue, revealDue } from '../../lib/due-field.js';
import { submitShortcut } from '../../lib/platform.js';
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

// What a save hands over: `due` is '' to remove the date.
export interface ITodoEdit {
  text: string;
  items: IChecklistItem[];
  takenOut: IChecklistItem[];
  due: string;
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

// @ts-ignore : variable(s) used in HTML template
const templateFn = ({ text, restored, hasItems, takenOut, due, dueMin }: ITodoEditorView) => html`__TEMPLATE_PLACEHOLDER__`;

/**
 * A to-do in edit mode, single or checklist: its name, and one field per item
 * Adding an item to a single to-do makes it a checklist on save
 * Removing them all makes a checklist single.
 */
export class TodoEditorComponent extends Component<HTMLElement, ITodoEditorView> {
  private _text: string;
  private _fields: IChecklistItem[];
  private _takenOut: IChecklistItem[];
  private _due: string;
  private _onSave: ITodoEditorConfig['onSave'];
  private _onCancel: ITodoEditorConfig['onCancel'];
  private readonly _todo: ITodo;
  private readonly _restored: boolean;
  private _announced = false;
  // Saved or cancelled: nothing to keep when the editor goes away.
  private _closed = false;
  // Also kept when the panel closes (see keepDraftsOf).
  private readonly _stopKeeping = keepDraftsOf(() => this.saveDraft());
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
    this._restored = !!draft;
    this._text = text;
    this._fields = fields;
    this._takenOut = takenOut;
    this._onSave = onSave;
    this._onCancel = onCancel;
  }

  // The to-do item closes the editor itself (save, cancel): no draft to keep.
  public close(): void {
    this._closed = true;
    setEditDraft('todo', this._todo.id, null);
  }

  // A save that failed: the edit is still open, and kept if the editor goes away.
  public reopen(): void {
    this._closed = false;
  }

  // Shows the due date field, if hidden, and focuses it ("Set due date…").
  public focusDue(): void {
    revealDue(this.element, 'todo-editor', this._todo.due);
  }

  // Focuses the name, caret at the end.
  public focus(itemId?: string): void {
    const input = (itemId && this._checklist?.fieldOf(itemId)) || this.input;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }

  protected override onBeforeDestroy(): void {
    this._stopKeeping();
    this.saveDraft();
    super.onBeforeDestroy();
  }

  // The edit as a draft, unless closed (saved or cancelled), unchanged, or not rendered yet.
  private saveDraft(): void {
    if (this._closed || !this.element.querySelector('.todo-editor__input')) return;
    this.collect();
    const unchanged = this._text === this._todo.text && sameFields(this._fields, this._todo.items ?? []) && this._takenOut.length === 0
      && this._due === (this._todo.due ?? '');
    setEditDraft('todo', this._todo.id, unchanged ? null : { text: this._text, items: this._fields, takenOut: this._takenOut, ...(this._due ? { due: this._due } : {}) });
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    requireText(this.input);
    // Enter in the name saves, as in a one-line field. Ctrl/Cmd+Enter saves and Escape cancels
    // from anywhere in the editor, buttons included.
    this.eventListeners.push(
      ...lineField(this.input),
      ...formKeys(requireElement<HTMLFormElement>(this.element, 'form'), { onEscape: () => this._cancel() }),
      // A click elsewhere in the panel saves too (closes it if unchanged).
      ...outsideClick(this.element, () => this.submit(true)),
    );
    if (this._restored && !this._announced) {
      this._announced = true;
      announce(translate('editor_restored'));
    }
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

  // @ts-ignore : function used in HTML template
  private _addField(): void {
    this.checklist.add();
  }

  // @ts-ignore : function used in HTML template
  // "Put back": a taken-out item returns to the end of the fields.
  private _putBack(id: string): void {
    const item = this._takenOut.find((taken) => taken.id === id);
    if (!item) return;
    this._takenOut = this._takenOut.filter((taken) => taken.id !== id);
    this.refresh();
    this.checklist.add(item);
  }

  // @ts-ignore : function used in HTML template
  private _revealDue(): void {
    revealDue(this.element, 'todo-editor', this._todo.due);
  }

  // @ts-ignore : function used in HTML template
  private _removeDue(): void {
    removeDue(this.element, 'todo-editor');
  }

  // @ts-ignore : function used in HTML template
  private _save(): void {
    this.submit(false);
  }

  // A blank name is left as it is: the form says why on submit, and an outside click does nothing.
  private submit(outside: boolean): void {
    if (this._closed) return;
    this.collect();
    const text = this._text.trim();
    // Like a blank name: a past date typed in is refused, the field saying why on submit.
    if (!text || !dueValid(this.element, 'todo-editor')) return;
    const kept = (items: IChecklistItem[]) => items.map((f) => ({ ...f, text: f.text.trim() })).filter((f) => f.text);
    this._onSave({ text, items: kept(this._fields), takenOut: kept(this._takenOut), due: this._due }, { outside });
  }

  private _cancel(): void {
    this._onCancel();
  }

  // What's been typed, back into the state.
  private collect(): void {
    this._text = this.input.value;
    this._fields = this.checklist.values();
    this._due = dueValue(this.element, 'todo-editor');
  }

  // Re-renders, with what's been typed in the name.
  // Items' fields are kept
  private refresh(): void {
    this.collect();
    this.config = { ...this.config, text: this._text, hasItems: this._fields.length > 0, takenOut: this._takenOut, due: this._due, dueMin: dueMin(this._todo.due) };
    this.render();
  }
}

function sameFields(a: IChecklistItem[], b: IChecklistItem[]): boolean {
  return a.length === b.length && a.every((item, i) => item.id === b[i]?.id && item.text === b[i]?.text);
}
