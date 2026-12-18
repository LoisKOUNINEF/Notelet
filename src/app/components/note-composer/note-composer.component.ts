import {
  Component,
  html,
  nutinIf,
  raw,
  translate,
} from '../../../core/index.js';
import { runAction } from '../../lib/ui/actions.js';
import { blockForm, draftOnInput, idleWhenBlank, requireText, resetTextValidation } from '../../lib/form-fields.js';
import { formKeys } from '../../lib/form-keys.js';
import { requireElement } from '../../lib/dom.js';
import { draftsService } from '../../services/drafts/drafts.service.js';
import { noteTextField, noteTextOf } from '../../lib/note-field.js';
import { noteMessage } from '../../lib/labels.js';
import {
  markdownCheatSheet,
} from '../../lib/markdown-help.js';
import { submitShortcut } from '../../lib/platform.js';
import type { ILiveCount } from '../../lib/text-stats.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { FormatToolbarComponent } from '../format-toolbar/format-toolbar.component.js';

export interface INoteComposerConfig {
  scope: NoteScope;
  key: string;
}

interface INoteComposerView {
  label: string;
  // The Markdown cheat sheet's id: one composer per scope.
  helpId: string;
  // The text's length: shown once something is typed (see noteTextField).
  countId: string;
  // The text field's, which the formatting toolbar controls.
  inputId: string;
  draft: string;
  // The note list is selecting notes: nothing can be added meanwhile (see setSelecting).
  blocked: boolean;
}

const templateFn = ({ label, helpId, countId, inputId, draft, blocked }: INoteComposerView) => html`__TEMPLATE_PLACEHOLDER__`;

// Its text field: where the focus goes once a note leaves the list.
export const NOTE_COMPOSER_INPUT = '.note-composer__input';

// What the hint says: how to add, or why it can't while the list is selecting.
function hint(blocked: boolean): string {
  return blocked ? translate('note_composer_blocked') : translate('hint_add', submitShortcut());
}

/**
 * A new note: its text, kept as a draft. Ctrl/Cmd+Enter (or "Add note") adds it.
 * Disabled while the note list is selecting notes, the hint saying why (see setSelecting).
 */
export class NoteComposerComponent extends Component<HTMLElement, INoteComposerView> {
  private readonly _scope: NoteScope;
  private readonly _key: string;
  private _count: ILiveCount | null = null;
  private _toolbar: FormatToolbarComponent | null = null;

  constructor(mountTarget: HTMLElement, { scope, key }: INoteComposerConfig) {
    super({
      templateFn,
      mountTarget,
      config: {
        label: translate(scope === 'page' ? 'note_composer_label_page' : 'note_composer_label_site'),
        helpId: `note-composer-${scope}-markdown-help`,
        countId: `note-composer-${scope}-count`,
        inputId: `note-composer-${scope}-input`,
        draft: draftsService.get(draftId(scope, key)),
        blocked: false,
      },
    });
    this._scope = scope;
    this._key = key;
  }

  // The text field, hidden while the toolbar previews it (see FormatToolbarComponent).
  private showField(shown: boolean): void {
    const field = this.element.querySelector<HTMLTextAreaElement>(NOTE_COMPOSER_INPUT);
    if (field) field.hidden = !shown;
  }

  private get input(): HTMLTextAreaElement {
    return requireElement(this.element, NOTE_COMPOSER_INPUT);
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    return [{
      selector: 'format-toolbar',
      factory: (el) => (this._toolbar = new FormatToolbarComponent(el, {
        id: `note-composer-${this._scope}`,
        fieldId: this.config.inputId,
        field: () => this.element.querySelector<HTMLTextAreaElement>(NOTE_COMPOSER_INPUT),
        helpId: this.config.helpId,
        onPreviewChange: (on) => this.showField(!on),
      })),
    }];
  }

  protected override onBeforeRender(): void {
    this._count?.stop();
    super.onBeforeRender();
  }

  protected override onBeforeDestroy(): void {
    this._count?.stop();
    super.onBeforeDestroy();
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    const input = this.input;
    requireText(input);
    // Its count hidden while there's nothing to count: the composer stays quiet until it's used.
    this._count = noteTextField(input, requireElement(this.element, '.note-composer__count'), { hideWhenEmpty: true });
    // Plain Enter adds a line; Ctrl/Cmd+Enter adds the note, from the button too.
    this.eventListeners.push(
      ...this._count.listeners,
      ...draftOnInput(input, draftId(this._scope, this._key)),
      ...idleWhenBlank(input),
      ...formKeys(requireElement<HTMLFormElement>(this.element, 'form')),
    );
  }

  // Disabled (its draft kept) while the note list is selecting, and back once it's done: patched in
  // place, what's typed stays as it is.
  public setSelecting(selecting: boolean): void {
    if (this.isDestroyed || selecting === this.config.blocked) return;
    this.config = { ...this.config, blocked: selecting };
    blockForm(this.element, '.note-composer__fieldset', '.note-composer__hint', hint(selecting), selecting);
  }

  protected async _add(): Promise<void> {
    if (this.config.blocked) return;
    const input = this.input;
    const typed = input.value;
    const text = noteTextOf(input);
    if (!text) return;

    // Ready for the next note right away, back from the preview; restored if the save fails.
    this._toolbar?.endPreview();
    input.value = '';
    resetTextValidation(input);
    this._count?.refresh();
    draftsService.set(draftId(this._scope, this._key), '');
    await runAction(noteMessage('error_add', { text }), () => scopeStoreService.addNote(this._scope, this._key, text), {
      focus: [NOTE_COMPOSER_INPUT],
      onError: () => {
        input.value = typed;
        this._count?.refresh();
        draftsService.set(draftId(this._scope, this._key), typed);
      },
    });
  }
}

function draftId(scope: NoteScope, key: string): string {
  return `note:${scope}:${key}`;
}
