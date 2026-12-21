import {
  Component,
  html,
  nutinIf,
  raw,
  translate,
  translateHtml,
} from '../../../core/index.js';
import { runAction } from '../../lib/ui/actions.js';
import { blockForm, draftOnInput, fitHeight, lineField, idleWhenBlank, requireText, resetTextValidation } from '../../lib/form-fields.js';
import { formKeys } from '../../lib/form-keys.js';
import { requireElement } from '../../lib/dom.js';
import { draftsService } from '../../services/drafts/drafts.service.js';
import { DueField, dueMin } from '../../lib/due-field.js';
import { isDueDate } from '../../lib/due-dates.js';
import { todoMessage } from '../../lib/labels.js';
import { submitShortcut } from '../../lib/platform.js';
import { keptItems } from '../../services/scope-store/scope-items.js';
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

const templateFn = ({ scope, draft, checklistMode, due, dueMin, blocked }: ITodoComposerView) => html`__TEMPLATE_PLACEHOLDER__`;

// What's typed in the quick add (see snapshot).
interface IComposerSnapshot {
  text: string;
  items: IChecklistItem[];
  due: string;
}

// Where the focus goes once a to-do leaves the list.
export const TODO_COMPOSER_INPUT = '.todo-composer__input';

/**
 * The quick add, on top of the to-dos. A single to-do: one line, Enter adds it.
 * "Checklist" turns it into a checklist: the line becomes its name, with one field per item below.
 * Removing every item makes it single again.
 * What's typed is kept as drafts.
 * Disabled while the list is selecting to-dos, the hint saying why (see setSelecting).
 */
export class TodoComposerComponent extends Component<HTMLElement, ITodoComposerView> {
  private readonly _scope: NoteScope;
  private readonly _key: string;
  private readonly _items: IChecklistItem[];
  private _checklist: ChecklistFieldsComponent | null = null;
  // The items' text is handed over on change and on destroy: also when the panel closes.
  private readonly _stopKeeping = draftsService.keepDraftsOf(() => this.saveItemsDraft());
  private readonly _dueField = new DueField(this.element, 'todo-composer');

  constructor(mountTarget: HTMLElement, { scope, key }: ITodoComposerConfig) {
    const draftItems = draftsService.getJson<IChecklistItem[]>(itemsDraftId(scope, key));
    const items = Array.isArray(draftItems) ? draftItems : [];
    // A date kept from an earlier day may be past by now: dropped.
    const due = draftsService.get(dueDraftId(scope, key));
    super({
      templateFn,
      mountTarget,
      config: { scope, draft: draftsService.get(draftId(scope, key)), checklistMode: items.length > 0, due: isDueDate(due) && due >= dueMin() ? due : '', dueMin: dueMin(), blocked: false },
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
    this.eventListeners.push(...draftOnInput(input, draftId(this._scope, this._key)), ...lineField(input), ...idleWhenBlank(input));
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

  protected _addChecklistItem(): void {
    if (this.config.blocked) return;
    if (!this.config.checklistMode) this.setChecklistMode(true);
    const named = this.input.value.trim() !== '';
    this.checklist.add(undefined, { focus: named });
    if (!named) this.input.focus();
  }

  protected _revealDue(): void {
    if (this.config.blocked) return;
    this._dueField.reveal();
  }

  protected _removeDue(): void {
    this._dueField.remove();
    this.saveDueDraft();
  }

  protected _onDueChange(): void {
    this.saveDueDraft();
  }

  protected async _add(): Promise<void> {
    if (this.config.blocked) return;
    const typed = this.snapshot();
    const text = typed.text.trim();
    if (!text) return;
    // Items left empty are dropped: none left, it's a single to-do.
    const items = keptItems(typed.items);
    // Ready for the next one; back as typed if the save fails.
    this.clear();
    await runAction(todoMessage('error_add', { text, items }), () => scopeStoreService.addTodo(this._scope, this._key, text, items, typed.due || undefined), {
      focus: [TODO_COMPOSER_INPUT],
      onError: () => this.restore(typed),
    });
  }

  // What's typed: the text, the items and the date.
  private snapshot(): IComposerSnapshot {
    return { text: this.input.value, items: this.checklist.values(), due: this._dueField.value };
  }

  // Shows `typed` in the quick add, its drafts saved: a checklist when it has items.
  private restore({ text, items, due }: IComposerSnapshot): void {
    // First: it re-renders.
    this.setChecklistMode(items.length > 0);
    this.checklist.reset(items);
    this.saveItemsDraft();
    this.input.value = text;
    fitHeight(this.input);
    draftsService.set(draftId(this._scope, this._key), text);
    this._dueField.value = due;
    this.saveDueDraft();
  }

  // Emptied after an add: no error shown for the empty field until the next submit attempt.
  private clear(): void {
    this.restore({ text: '', items: [], due: '' });
    resetTextValidation(this.input);
  }

  // Re-rendered; what's typed comes back from its draft.
  private setChecklistMode(checklistMode: boolean): void {
    if (checklistMode === this.config.checklistMode) return;
    this.config = { ...this.config, draft: this.input.value, due: this._dueField.value, dueMin: dueMin(), checklistMode };
    this.render();
  }

  // Created with the first render, kept across the others.
  private get checklist(): ChecklistFieldsComponent {
    if (!this._checklist) throw new Error('The checklist fields are rendered with the composer.');
    return this._checklist;
  }

  private saveDueDraft(): void {
    draftsService.set(dueDraftId(this._scope, this._key), this._dueField.value);
  }

  private saveItemsDraft(): void {
    const items = this._checklist?.values() ?? [];
    draftsService.setJson(itemsDraftId(this._scope, this._key), items.length > 0 ? items : null);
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
