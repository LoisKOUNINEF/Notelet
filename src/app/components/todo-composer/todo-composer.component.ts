import {
  Component,
  html,
  // @ts-ignore : function used in HTML template
  raw,
  translate,
  // @ts-ignore : function used in HTML template
  translateHtml,
} from '../../../core/index.js';
import { runAction } from '../../lib/actions.js';
import { blockForm, fitHeight, formKeys, lineField, requireElement, requireText } from '../../lib/dom.js';
import { getDraft, getJsonDraft, keepDraftsOf, setDraft, setJsonDraft } from '../../lib/drafts.js';
import { dueMin, dueValue, removeDue, revealDue, setDueValue } from '../../lib/due-field.js';
import { isDueDate } from '../../lib/todo-due.js';
import { todoMessage } from '../../lib/labels.js';
import { submitShortcut } from '../../lib/platform.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { ChecklistFieldsComponent } from '../checklist-fields/checklist-fields.component.js';

export interface ITodoComposerConfig {
  scope: NoteScope;
  key: string;
}

interface ITodoComposerView {
  scope: NoteScope;
  draft: string;
  // A checklist being written: the field is its name, its items are fields below.
  checklistMode: boolean;
  // Its due date, '' for none.
  due: string;
  // The earliest date the field takes: today (see dueMin).
  dueMin: string;
  // The to-do list is selecting to-dos: nothing can be added meanwhile (see setSelecting).
  blocked: boolean;
}

// @ts-ignore : variable(s) used in HTML template
const templateFn = ({ scope, draft, checklistMode, due, dueMin, blocked }: ITodoComposerView) => html`__TEMPLATE_PLACEHOLDER__`;

// Where the focus goes once a to-do leaves the list.
export const TODO_COMPOSER_INPUT = '.todo-composer__input';


/**
 * The quick add, on top of the to-dos. A single to-do: one line, Enter adds it.
 * "Checklist" turns it into a checklist: the line becomes its name, with one field per item below
 * Removing every item makes it single again.
 * What's typed is kept as drafts.
 * Disabled while the list is selecting to-dos, the hint saying why (see setSelecting).
 */
export class TodoComposerComponent extends Component<HTMLElement, ITodoComposerView> {
  private _scope: NoteScope;
  private _key: string;
  private _items: IChecklistItem[];
  private _checklist: ChecklistFieldsComponent | null = null;
  // The items' text is handed over on change and on destroy: also when the panel closes.
  private readonly _stopKeeping = keepDraftsOf(() => this.saveItemsDraft());

  constructor(mountTarget: HTMLElement, { scope, key }: ITodoComposerConfig) {
    const draftItems = getJsonDraft<IChecklistItem[]>(itemsDraftId(scope, key));
    const items = Array.isArray(draftItems) ? draftItems : [];
    // A date kept from an earlier day may be past by now: dropped.
    const due = getDraft(dueDraftId(scope, key));
    super({
      templateFn,
      mountTarget,
      config: { scope, draft: getDraft(draftId(scope, key)), checklistMode: items.length > 0, due: isDueDate(due) && due >= dueMin() ? due : '', dueMin: dueMin(), blocked: false },
    });
    this._scope = scope;
    this._key = key;
    this._items = items;
  }

  private get input(): HTMLTextAreaElement {
    return requireElement(this.element, TODO_COMPOSER_INPUT);
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    return [{
      selector: 'checklist-fields',
      factory: (el) => (this._checklist = new ChecklistFieldsComponent(el, {
        items: this._items,
        label: translate('todo_composer_items'),
        className: 'todo-composer__items',
        onEscape: () => this.input.focus(),
        onLastRemoved: () => {
          this.setChecklistMode(false);
          requireElement(this.element, '.todo-composer__checklist').focus();
        },
        onChange: () => this.saveItemsDraft(),
      })),
      keep: 'fields',
    }];
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    const input = this.input;
    requireText(input);
    const onInput = () => setDraft(draftId(this._scope, this._key), input.value);
    input.addEventListener('input', onInput);
    this.eventListeners.push([input, 'input', onInput], ...lineField(input));
    // In checklist mode Enter in an item adds the next one: Ctrl/Cmd+Enter adds the checklist from anywhere.
    this.eventListeners.push(...formKeys(requireElement<HTMLFormElement>(this.element, 'form')));
  }

  // Items typed but not added yet survive a tab switch, like the name.
  protected override onBeforeDestroy(): void {
    this._stopKeeping();
    this.saveItemsDraft();
    super.onBeforeDestroy();
  }

  // Disabled (its checklist's fields too, its drafts kept) while the list is selecting, and back
  // once it's done: patched in place, what's typed stays as it is.
  public setSelecting(selecting: boolean): void {
    if (this.isDestroyed || selecting === this.config.blocked) return;
    this.config = { ...this.config, blocked: selecting };
    blockForm(this.element, '.todo-composer__fieldset', '.todo-composer__hint', hint(this.config.checklistMode, selecting), selecting);
  }

  // @ts-ignore : function used in HTML template
  private _addChecklistItem(): void {
    if (this.config.blocked) return;
    if (!this.config.checklistMode) this.setChecklistMode(true);
    const named = this.input.value.trim() !== '';
    this.checklist.add(undefined, named);
    if (!named) this.input.focus();
  }

  // @ts-ignore : function used in HTML template
  private _revealDue(): void {
    if (this.config.blocked) return;
    revealDue(this.element, 'todo-composer');
  }

  // @ts-ignore : function used in HTML template
  private _removeDue(): void {
    removeDue(this.element, 'todo-composer');
    this.saveDueDraft();
  }

  // @ts-ignore : function used in HTML template
  private _onDueChange(): void {
    this.saveDueDraft();
  }

  // @ts-ignore : function used in HTML template
  private async _add(): Promise<void> {
    if (this.config.blocked) return;
    const input = this.input;
    const text = input.value.trim();
    if (!text) return;
    const checklist = this.checklist;
    const fields = checklist.values();
    // Items left empty are dropped: none left, it's a single to-do.
    const items = fields.map((field) => ({ ...field, text: field.text.trim() })).filter((field) => field.text);
    const due = dueValue(this.element, 'todo-composer');

    // Ready for the next one; restored if the save fails.
    input.value = '';
    fitHeight(input);
    setDraft(draftId(this._scope, this._key), '');
    setDueValue(this.element, 'todo-composer', '');
    this.saveDueDraft();
    checklist.reset([]);
    this.setChecklistMode(false);
    await runAction(todoMessage('error_add', { text, items }), () => scopeStoreService.addTodo(this._scope, this._key, text, items, due || undefined), {
      focus: [TODO_COMPOSER_INPUT],
      onError: () => {
        setDraft(draftId(this._scope, this._key), text);
        if (fields.length > 0) this.setChecklistMode(true);
        setDueValue(this.element, 'todo-composer', due);
        this.saveDueDraft();
        checklist.reset(fields);
        this.input.value = text;
        fitHeight(this.input);
      },
    });
  }

  // Re-rendered; what's typed comes back from its draft.
  private setChecklistMode(checklistMode: boolean): void {
    if (checklistMode === this.config.checklistMode) return;
    this.config = { ...this.config, draft: this.input.value, due: dueValue(this.element, 'todo-composer'), dueMin: dueMin(), checklistMode };
    this.render();
  }

  // Created with the first render, kept across the others.
  private get checklist(): ChecklistFieldsComponent {
    if (!this._checklist) throw new Error('The checklist fields are rendered with the composer.');
    return this._checklist;
  }

  private saveDueDraft(): void {
    setDraft(dueDraftId(this._scope, this._key), dueValue(this.element, 'todo-composer'));
  }

  private saveItemsDraft(): void {
    const items = this._checklist?.values() ?? [];
    setJsonDraft(itemsDraftId(this._scope, this._key), items.length > 0 ? items : null);
  }
}

// "Enter to add", or Ctrl/Cmd+Enter for a checklist (Enter adds the next item there); while the
// list is selecting, why nothing can be added.
function hint(checklistMode: boolean, blocked: boolean): string {
  if (blocked) return translate('todo_composer_blocked');
  return translate('hint_add', checklistMode ? submitShortcut() : translate('key_enter'));
}

function draftId(scope: NoteScope, key: string): string {
  return `todo:${scope}:${key}`;
}

function dueDraftId(scope: NoteScope, key: string): string {
  return `todo-due:${scope}:${key}`;
}

function itemsDraftId(scope: NoteScope, key: string): string {
  return `todo-items:${scope}:${key}`;
}
