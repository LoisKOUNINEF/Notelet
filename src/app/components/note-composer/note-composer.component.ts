import {
  Component,
  html,
  // @ts-ignore : function used in HTML template
  raw,
  translate,
} from '../../../core/index.js';
import { runAction } from '../../lib/actions.js';
import { blockForm, formKeys, requireElement, requireText } from '../../lib/dom.js';
import { getDraft, setDraft } from '../../lib/drafts.js';
import { formatKeys } from '../../lib/format-keys.js';
import { tidyEmphasis } from '../../lib/markdown-edit.js';
import { noteMessage } from '../../lib/labels.js';
import {
  // @ts-ignore : function used in HTML template
  markdownCheatSheet,
} from '../../lib/markdown-help.js';
import { submitShortcut } from '../../lib/platform.js';
import {
  // @ts-ignore : function used in HTML template
  statsText,
  // @ts-ignore : function used in HTML template
  textStats,
  liveCount,
  type ILiveCount,
} from '../../lib/text-stats.js';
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
  // The text's length: shown once something is typed (see liveCount).
  countId: string;
  // The text field's, which the formatting toolbar controls.
  inputId: string;
  draft: string;
  // The note list is selecting notes: nothing can be added meanwhile (see setSelecting).
  blocked: boolean;
}

// @ts-ignore : variable(s) used in HTML template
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
  private _scope: NoteScope;
  private _key: string;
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
        draft: getDraft(draftId(scope, key)),
        blocked: false,
      },
    });
    this._scope = scope;
    this._key = key;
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
    // Hidden while there's nothing to count: the composer stays quiet until it's used.
    this._count = liveCount(input, requireElement(this.element, '.note-composer__count'), { hideWhenEmpty: true });
    this.eventListeners.push(...this._count.listeners);
    // Its formatting shortcuts, and Enter going on with a list (see the toolbar above it).
    this.eventListeners.push(...formatKeys(input));
    const onInput = () => setDraft(draftId(this._scope, this._key), input.value);
    input.addEventListener('input', onInput);
    // Plain Enter adds a line; Ctrl/Cmd+Enter adds the note, from the button too.
    this.eventListeners.push([input, 'input', onInput], ...formKeys(requireElement<HTMLFormElement>(this.element, 'form')));
  }

  // Disabled (its draft kept) while the note list is selecting, and back once it's done: patched in
  // place, what's typed stays as it is.
  public setSelecting(selecting: boolean): void {
    if (this.isDestroyed || selecting === this.config.blocked) return;
    this.config = { ...this.config, blocked: selecting };
    blockForm(this.element, '.note-composer__fieldset', '.note-composer__hint', hint(selecting), selecting);
  }


  // @ts-ignore : function used in HTML template
  private async _add(): Promise<void> {
    if (this.config.blocked) return;
    const input = this.input;
    const typed = input.value;
    // Bold and italic marks typed with a space inside, which wouldn't render, tidied (see tidyEmphasis).
    const text = tidyEmphasis(typed).trim();
    if (!text) return;

    // Ready for the next note right away, back from the preview; restored if the save fails.
    this._toolbar?.endPreview();
    input.value = '';
    this._count?.refresh();
    setDraft(draftId(this._scope, this._key), '');
    await runAction(noteMessage('error_add', { text }), () => scopeStoreService.addNote(this._scope, this._key, text), {
      focus: [NOTE_COMPOSER_INPUT],
      onError: () => {
        input.value = typed;
        this._count?.refresh();
        setDraft(draftId(this._scope, this._key), typed);
      },
    });
  }
}

function draftId(scope: NoteScope, key: string): string {
  return `note:${scope}:${key}`;
}
