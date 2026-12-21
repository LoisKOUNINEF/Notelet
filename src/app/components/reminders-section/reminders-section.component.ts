import {
  html,
  nutinIf,
  raw,
  translate,
} from '../../../core/index.js';
import { runAction } from '../../lib/ui/actions.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { AppComponent } from '../base/app-component.js';

interface IRemindersSectionView {
  // "Show overdue to-dos when Notelet opens".
  reminders: boolean;
  // "Include to-dos due today" (off while the reminder is).
  remindToday: boolean;
}

const templateFn = ({ reminders, remindToday }: IRemindersSectionView) => html`__TEMPLATE_PLACEHOLDER__`;

/**
 * Settings' "Reminders": the overdue reminder (see OverdueDialogComponent) on or off, and whether
 * it includes to-dos due today. Saved when switched; changes made elsewhere (another window, the
 * reminder's "Don't show this again") are shown in place.
 */
export class RemindersSectionComponent extends AppComponent<HTMLElement, IRemindersSectionView> {
  constructor(mountTarget: HTMLElement) {
    super({ templateFn, mountTarget, config: { reminders: settingsService.remindersEnabled, remindToday: settingsService.remindTodayEnabled } });
    this.listen('settings-changed', () => this.showSaved());
  }

  protected async _setReminders(enabled: boolean): Promise<void> {
    await runAction(translate('error_reminders'), () => settingsService.setRemindersEnabled(enabled), {
      onError: () => { if (!this.isDestroyed) this.showSaved(); },
    });
  }

  protected async _setRemindToday(enabled: boolean): Promise<void> {
    await runAction(translate('error_reminders'), () => settingsService.setRemindTodayEnabled(enabled), {
      onError: () => { if (!this.isDestroyed) this.showSaved(); },
    });
  }

  // Both switches as saved; "Include to-dos due today" only applies while reminders are on.
  private showSaved(): void {
    const reminders = this.element.querySelector<HTMLInputElement>('.settings-panel__reminders');
    const today = this.element.querySelector<HTMLInputElement>('.settings-panel__reminders-today');
    if (reminders) reminders.checked = settingsService.remindersEnabled;
    if (today) {
      today.checked = settingsService.remindTodayEnabled;
      today.disabled = !settingsService.remindersEnabled;
    }
  }
}
