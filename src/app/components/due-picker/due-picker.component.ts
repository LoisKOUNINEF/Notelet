import {
  Component,
  html,
  // @ts-ignore : function used in HTML template
  nutinIf,
  translate,
} from '../../../core/index.js';
import { isDueDate } from '../../lib/todo-due.js';

export interface IDuePickerOptions {
  // The field's label ("Due date", "New due date").
  label: string;
  // The date shown at first ('' for none).
  value?: string;
  // The earliest date it accepts, and what it says under the field before then.
  min: string;
  minMessage: string;
  // The submit button's text ("Set", "Postpone").
  setLabel?: string;
  // Offers "Remove date" (only with onRemove).
  canRemove?: boolean;
  // The id of what the date is for (a to-do's text), read with the field.
  describedBy?: string;
  onSet: (due: string) => void;
  onRemove?: () => void;
  onCancel: () => void;
}

interface IDuePickerView {
  label: string;
  value: string;
  min: string;
  minMessage: string;
  setLabel: string;
  canRemove: boolean;
}

// @ts-ignore : variable(s) used in HTML template
const templateFn = ({ label, value, min, minMessage, setLabel, canRemove }: IDuePickerView) => html`__TEMPLATE_PLACEHOLDER__`;

/**
 * A row to pick a due date: a native date field (the browser's own calendar, opened at once where it
 * allows it), "Set", "Remove date" when there's one to remove, and "Cancel" (or Escape).
 * Nothing is saved while typing: a year typed digit by digit makes several dates. Set (or Enter)
 * saves once the form's own check passes: a date, from `min` on.
 */
export class DuePickerComponent extends Component<HTMLElement, IDuePickerView> {
  private readonly _options: IDuePickerOptions;

  constructor(mountTarget: HTMLElement, options: IDuePickerOptions) {
    super({
      templateFn,
      mountTarget,
      props: { className: 'due-picker' },
      config: {
        label: options.label,
        value: options.value ?? '',
        min: options.min,
        minMessage: options.minMessage,
        setLabel: options.setLabel ?? translate('due_picker_set'),
        canRemove: !!(options.canRemove && options.onRemove),
      },
    });
    this._options = options;
  }

  /**
   * Focuses the field, then opens the browser's calendar: right after a click (a menu item), the
   * browser allows it; elsewhere it refuses, and the focused field is there to type in.
   */
  public open(): void {
    const input = this.input;
    if (!input) return;
    input.focus();
    try {
      input.showPicker?.();
    } catch {
      // Not after a user action, or not for this field in this browser: typing works.
    }
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    // Only when given: an empty aria-describedby points at nothing.
    const { describedBy } = this._options;
    if (describedBy) this.input?.setAttribute('aria-describedby', describedBy);
    const onKeydown = (event: Event): void => {
      if ((event as KeyboardEvent).key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      this._options.onCancel();
    };
    this.element.addEventListener('keydown', onKeydown);
    this.eventListeners.push([this.element, 'keydown', onKeydown]);
  }

  private get input(): HTMLInputElement | null {
    return this.element.querySelector<HTMLInputElement>('.due-picker__input');
  }

  // @ts-ignore : function used in HTML template
  // A submit: the form has already refused an empty or too early date.
  private _set(): void {
    const due = this.input?.value ?? '';
    if (isDueDate(due) && (this.input?.validity.valid ?? false)) this._options.onSet(due);
  }

  // @ts-ignore : function used in HTML template
  private _remove(): void {
    this._options.onRemove?.();
  }

  // @ts-ignore : function used in HTML template
  private _cancel(): void {
    this._options.onCancel();
  }
}
