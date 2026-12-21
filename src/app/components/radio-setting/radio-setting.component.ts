import {
  html,
  nutinFor,
  nutinIf,
  raw,
  translate,
} from '../../../core/index.js';
import { runAction } from '../../lib/ui/actions.js';
import { AppComponent } from '../base/app-component.js';

// A setting picked among a few options, saved as soon as it's picked (see RadioSettingComponent).
export interface IRadioSetting<T extends string> {
  // The inputs' name; the label's id is `settings-<name>-label` (the hint's, `settings-<name>-hint`).
  name: string;
  label: Nutin.MessageKey;
  hint?: Nutin.MessageKey;
  options: { value: T; label: Nutin.MessageKey }[];
  // The value saved.
  get: () => T;
  set: (value: T) => Promise<void>;
  // The toast's text when it can't be saved.
  error: Nutin.MessageKey;
}

interface IRadioSettingView {
  name: string;
  label: string;
  hint: string | null;
  options: { value: string; label: string; checked: boolean }[];
}

const templateFn = ({ name, label, hint, options }: IRadioSettingView) => html`__TEMPLATE_PLACEHOLDER__`;

/**
 * One setting of Settings as a labelled radio group: theme, text size, format. Saved when picked;
 * a failed save puts the saved value back. A value changed in another window is checked in place,
 * so the focus stays where it is.
 */
export class RadioSettingComponent<T extends string> extends AppComponent<HTMLElement, IRadioSettingView> {
  private readonly _setting: IRadioSetting<T>;

  constructor(mountTarget: HTMLElement, setting: IRadioSetting<T>) {
    super({ templateFn, mountTarget, config: RadioSettingComponent.viewOf(setting) });
    this._setting = setting;
    this.listen('settings-changed', () => this.showSaved());
  }

  private static viewOf<T extends string>({ name, label, hint, options, get }: IRadioSetting<T>): IRadioSettingView {
    const saved = get();
    return {
      name,
      label: translate(label),
      hint: hint ? translate(hint) : null,
      options: options.map(({ value, label }) => ({ value, label: translate(label), checked: value === saved })),
    };
  }

  protected async _pick(value: string): Promise<void> {
    const picked = this._setting.options.find((option) => option.value === value);
    if (!picked) return;
    await runAction(translate(this._setting.error), () => this._setting.set(picked.value), {
      onError: () => { if (!this.isDestroyed) this.showSaved(); },
    });
  }

  private showSaved(): void {
    const saved = this._setting.get();
    for (const input of this.element.querySelectorAll<HTMLInputElement>(`input[name="${this._setting.name}"]`)) {
      input.checked = input.value === saved;
    }
  }
}
