import { AppEventBus } from '../../core/index.js';
import { settingsService } from '../services/settings/settings.service.js';

// `<html data-text-size>` picks `--content-font-size` in styles/_styles.scss; absent, the default size.
export function applyTextSize(size: TextSize): void {
  const root = document.documentElement;
  if (size === 'default') root.removeAttribute('data-text-size');
  else root.dataset.textSize = size;
}

/**
 * Applies the saved text size, and each change (here or in another window). A real change emits
 * `text-size-changed`: what's measured from the text (fold arrows, wide tables) is measured again,
 * since only its width is watched. Returns the unsubscribe.
 */
export function initTextSize(): () => void {
  let current = settingsService.textSize;
  applyTextSize(current);
  const update = () => {
    if (settingsService.textSize === current) return;
    current = settingsService.textSize;
    applyTextSize(current);
    AppEventBus.emit('text-size-changed');
  };
  AppEventBus.subscribe('settings-changed', update);
  return () => AppEventBus.off('settings-changed', update);
}
