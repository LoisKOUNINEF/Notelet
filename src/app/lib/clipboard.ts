import { notifierService } from '../services/notifier/notifier.service.js';
import { runAction } from './actions.js';
import { translate } from '../../core/index.js';

/**
 * Puts `text` on the clipboard. The panel is focused and a click gives the page transient
 * activation, so no `clipboardWrite` permission is needed. Call it straight from the click, with
 * the text already built: an `await` before it would lose the activation.
 * Rejects when the API is missing or the browser refuses (panel not focused, policy).
 */
export function copyText(text: string): Promise<void> {
  const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
  if (!clipboard?.writeText) return Promise.reject(new Error('The clipboard is unavailable.'));
  return clipboard.writeText(text);
}

/**
 * Copies `text`, then says `copied` in a toast; a failure says "Couldn't copy to the clipboard."
 * and why. Nothing re-renders, so the focus stays where it is (the "⋯" menu returns it to its
 * trigger). Resolves to whether it was copied.
 */
export async function copyWithToast(text: string, copied: string): Promise<boolean> {
  const done = await runAction(translate('error_copy'), async () => {
    await copyText(text);
    return true;
  });
  if (done) notifierService.success(copied);
  return done ?? false;
}
