import {
  Component,
  html,
  nutinFor,
  translate,
} from '../../../core/index.js';
import { applyFormat, formatShortcut, type FormatAction } from '../../lib/format-keys.js';
import { toggleCheatSheet } from '../../lib/markdown-help.js';
import { tidyEmphasis } from '../../lib/markdown-edit.js';
import { delegateActions, removeOverlays } from '../../lib/overlays.js';
import { MarkdownPreviewComponent } from '../markdown-preview/markdown-preview.component.js';

export interface IFormatToolbarConfig {
  // The ids' prefix (`note-<id>`, `note-composer-page`): its buttons are `<id>-format-bold`...
  id: string;
  // The field it formats: its id (the toolbar's aria-controls), and how to find it when a button is used.
  fieldId: string;
  field: () => HTMLTextAreaElement | null;
  // The Markdown cheat sheet its "?" button shows and hides (toggleCheatSheet).
  helpId: string;
  // When Preview starts or ends: the field's owner hides the field meanwhile, or shows it again.
  onPreviewChange: (on: boolean) => void;
}

interface IFormatButton {
  action: FormatAction;
  label: string;
  tooltip: string;
  icon: Nutin.Template;
}

interface IFormatToolbarView {
  id: string;
  fieldId: string;
  helpId: string;
  buttons: IFormatButton[];
  headings: { action: FormatAction; label: string }[];
  headingTooltip: string;
  icons: Record<'heading' | 'preview' | 'help', Nutin.Template>;
}

const templateFn = ({ id, fieldId, helpId, buttons, headings, headingTooltip, icons }: IFormatToolbarView) => html`__TEMPLATE_PLACEHOLDER__`;

// Drawn for Notelet, in the Settings icon's style: 24×24, stroked with the text's colour.
const icon = (paths: Nutin.Template): Nutin.Template =>
  html`<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;

const ICONS = {
  bold: () => icon(html`<path stroke-width="2.5" d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z"/>`),
  italic: () => icon(html`<path d="M10 5h8M6 19h8M14 5l-4 14"/>`),
  bullets: () => icon(html`<path d="M10 6h10M10 12h10M10 18h10"/><circle cx="5" cy="6" r="1" fill="currentColor"/><circle cx="5" cy="12" r="1" fill="currentColor"/><circle cx="5" cy="18" r="1" fill="currentColor"/>`),
  numbers: () => icon(html`<path d="M11 6h9M11 12h9M11 18h9"/><path stroke-width="1.5" d="M4 4.5l1.5-1v5M3.5 14.5a1.5 1.5 0 0 1 3 .5c0 1-3 2-3 3.5h3"/>`),
  heading: () => icon(html`<path d="M5 5v14M13 5v14M5 12h8"/><path stroke-width="1.5" d="M16.5 15.5l2.5 2.5 2.5-2.5"/>`),
  preview: () => icon(html`<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>`),
  help: () => icon(html`<circle cx="12" cy="12" r="9.5"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".75" fill="currentColor"/>`),
};

// Each button's mark, shown in its tooltip with a word in it ("**text**"), so the stars it adds
// make sense.
const BUTTONS: { action: FormatAction; label: Nutin.MessageKey; icon: keyof typeof ICONS; mark: (text: string, item: string) => string }[] = [
  { action: 'bold', label: 'format_bold', icon: 'bold', mark: (text) => `**${text}**` },
  { action: 'italic', label: 'format_italic', icon: 'italic', mark: (text) => `*${text}*` },
  { action: 'bullets', label: 'format_bullets', icon: 'bullets', mark: (_text, item) => `- ${item}` },
  { action: 'numbers', label: 'format_numbers', icon: 'numbers', mark: (_text, item) => `1. ${item}` },
];

const HEADINGS: { action: FormatAction; label: Nutin.MessageKey }[] = [
  { action: 'heading-1', label: 'format_heading_large' },
  { action: 'heading-2', label: 'format_heading_medium' },
  { action: 'heading-3', label: 'format_heading_small' },
  { action: 'heading-0', label: 'format_heading_none' },
];

const ACTIONS = new Set<string>([...BUTTONS, ...HEADINGS].map((entry) => entry.action));

/**
 * The formatting buttons above a note's text field (note editor and composer): bold, italic, lists
 * and a menu of heading sizes, then Preview and the Markdown cheat sheet ("?").
 * - Each format button adds the Markdown marks to the field's selection (see lib/markdown-edit.ts),
 *   undoable like typing, and leaves the focus in the field. A mouse press doesn't take the focus
 *   or the selection from the field.
 * - Preview shows the text as it will show once added or saved, in place of the field, until
 *   pressed again: the field's owner only hides it (onPreviewChange), its text, undo history and
 *   selection kept. The format buttons are disabled meanwhile.
 * - One Tab stop, arrow keys between the buttons (<a11y-toolbar>). Disabled with its form's
 *   fieldset (the composer, while selecting).
 * The tooltips and the menu are overlays on <body> (see lib/overlays.ts).
 */
export class FormatToolbarComponent extends Component<HTMLElement, IFormatToolbarView> {
  private readonly _id: string;
  private readonly _field: () => HTMLTextAreaElement | null;
  private readonly _onPreviewChange: (on: boolean) => void;
  private _preview: MarkdownPreviewComponent | null = null;
  private _previewing = false;

  constructor(mountTarget: HTMLElement, { id, fieldId, field, helpId, onPreviewChange }: IFormatToolbarConfig) {
    const prefix = `${id}-format`;
    const text = translate('format_example_text');
    const item = translate('format_example_item');
    super({
      templateFn,
      mountTarget,
      props: { className: 'format-toolbar' },
      config: {
        id: prefix,
        fieldId,
        helpId,
        buttons: BUTTONS.map(({ action, label, icon: name, mark }) => ({
          action,
          label: translate(label),
          tooltip: translate('format_tooltip', translate(label), formatShortcut(action), mark(text, item)),
          icon: ICONS[name](),
        })),
        headings: HEADINGS.map(({ action, label }) => ({ action, label: translate(label) })),
        headingTooltip: translate('format_tooltip_plain', translate('format_heading'), `# ${text}`),
        icons: { heading: ICONS.heading(), preview: ICONS.preview(), help: ICONS.help() },
      },
    });
    this._id = prefix;
    this._field = field;
    this._onPreviewChange = onPreviewChange;
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    return [{ selector: 'preview', factory: (el) => (this._preview = new MarkdownPreviewComponent(el)) }];
  }

  // Back to the field, e.g. once the composer has added the note.
  public endPreview(): void {
    if (this._previewing) this._setPreview(false);
  }

  protected override onBeforeRender(): void {
    // A render makes a new Preview button and preview: the field comes back first.
    this.endPreview();
    removeOverlays(this.element, '.format-toolbar__overlays');
    super.onBeforeRender();
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    // A press on a button keeps the focus, and so the selection, in the field.
    const keepFocus: EventListener = (event) => {
      if ((event.target as Element).closest('.format-toolbar__format')) event.preventDefault();
    };
    this.element.addEventListener('mousedown', keepFocus);
    this.eventListeners.push([this.element, 'mousedown', keepFocus]);
    const menu = delegateActions(`${this._id}-heading-menu`, (action) => this._format(action), this.element);
    if (menu) this.eventListeners.push(menu);
    // A form refused while previewing (an empty text): the field comes back, for its message.
    const field = this._field();
    if (field) {
      const onInvalid: EventListener = () => this.endPreview();
      field.addEventListener('invalid', onInvalid);
      this.eventListeners.push([field, 'invalid', onInvalid]);
    }
  }

  protected override onBeforeDestroy(): void {
    this.endPreview();
    removeOverlays(this.element, '.format-toolbar__overlays');
    super.onBeforeDestroy();
  }

  // Applied to the field's selection, which it keeps while unfocused; the focus goes back to it
  // (a menu item's too: the menu then closes without taking it back).
  protected _format(action: string): void {
    const field = this._field();
    // :disabled, not .disabled: the composer disables its fieldset, not the field itself.
    if (!field || field.matches(':disabled') || this._previewing || !ACTIONS.has(action)) return;
    field.focus();
    applyFormat(field, action as FormatAction);
  }

  protected _togglePreview(): void {
    this._setPreview(!this._previewing);
  }

  protected _toggleHelp(): void {
    const toggle = this.element.querySelector<HTMLElement>('.format-toolbar__help');
    if (toggle) toggleCheatSheet(toggle);
  }

  // The focus stays on the Preview button, as on any toggle.
  private _setPreview(on: boolean): void {
    const field = this._field();
    if (!field) return;
    this._previewing = on;
    if (on) this._preview?.show(tidyEmphasis(field.value), field.offsetHeight);
    else this._preview?.hide();
    this._onPreviewChange(on);
    this.element.querySelector('.format-toolbar__preview')?.setAttribute('aria-pressed', String(on));
    for (const button of this.element.querySelectorAll<HTMLButtonElement>('.format-toolbar__format')) button.disabled = on;
  }
}
