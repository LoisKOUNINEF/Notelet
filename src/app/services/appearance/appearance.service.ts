import { AppEventBus, Service } from '../../../core/index.js';
import { settingsService } from '../settings/settings.service.js';

/**
 * Settings → Appearance, on the page: the theme (`<html data-theme>`, which picks the tokens in
 * styles/_styles.scss; absent, they follow the device) and the text size (`<html data-text-size>`,
 * which picks `--content-font-size`; absent, the default size). init() applies the saved ones, then
 * each change, here or in another window, until dispose(). A real change of size emits
 * `text-size-changed`: what's measured from the text (fold arrows, wide tables) is measured again,
 * since only its width is watched.
 */
export class AppearanceService extends Service<AppearanceService> {
  private _textSize: TextSize | null = null;

  constructor() {
    super();
  }

  public init(): void {
    this.applyTheme(settingsService.theme);
    this._textSize = settingsService.textSize;
    this.applyTextSize(this._textSize);
    const update = () => {
      this.applyTheme(settingsService.theme);
      if (settingsService.textSize === this._textSize) return;
      this._textSize = settingsService.textSize;
      this.applyTextSize(this._textSize);
      AppEventBus.emit('text-size-changed');
    };
    AppEventBus.subscribe('settings-changed', update);
    this.registerCleanup(() => {
      AppEventBus.off('settings-changed', update);
      this._textSize = null;
    });
  }

  public applyTheme(theme: ThemeName): void {
    setRootData('theme', theme === 'system' ? null : theme);
  }

  public applyTextSize(size: TextSize): void {
    setRootData('text-size', size === 'default' ? null : size);
  }
}

export const appearanceService = AppearanceService.getInstance();

// Sets `<html data-<name>>`, or removes it (null).
function setRootData(name: string, value: string | null): void {
  const root = document.documentElement;
  if (value === null) root.removeAttribute(`data-${name}`);
  else root.setAttribute(`data-${name}`, value);
}
