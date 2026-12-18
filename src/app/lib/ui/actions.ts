import { notifierService } from '../../services/notifier/notifier.service.js';
import { failureMessage } from '../errors.js';
import { clearRequestedFocus, requestFocus } from '../focus.js';

export interface IActionOptions {
  // Where the focus goes once the save re-renders the list (see requestFocus), in order of preference.
  focus?: string[];
  // Puts back what the action showed ahead of the save.
  onError?: () => void;
}

/**
 * Runs what a user action saves. If it fails, `onError` puts things back, the focus request is
 * dropped (nothing re-renders to apply it) and a toast says `failure` ("Couldn't delete the note.")
 * and why. Resolves to the task's result, or undefined when it failed.
 */
export async function runAction<T>(failure: string, task: () => Promise<T>, { focus, onError }: IActionOptions = {}): Promise<T | undefined> {
  if (focus) requestFocus(...focus);
  try {
    return await task();
  } catch (error) {
    // Before the request is dropped: a rollback's re-render can still apply it.
    onError?.();
    clearRequestedFocus();
    notifierService.error(failureMessage(failure, error));
    return undefined;
  }
}

/**
 * Runs `task` as runAction() does, then says `success` in a toast. Nothing re-renders, so the
 * focus stays where it is. Resolves to whether it worked.
 */
export async function runWithToast(failure: string, task: () => Promise<void> | void, success: string): Promise<boolean> {
  const done = await runAction(failure, async () => {
    await task();
    return true;
  });
  if (done) notifierService.success(success);
  return done ?? false;
}

// The toast offering to undo what an action saved.
export interface IUndoToast {
  message: string;
  undo: () => Promise<unknown>;
  // What a failed Undo says ("Couldn't restore the note.").
  failure: string;
  tone?: 'info' | 'success' | 'warning';
}

/**
 * Runs `task` as runAction() does, then shows the toast `toast` gives for its result, with Undo
 * (null: none, e.g. nothing was changed). Resolves to the task's result, or undefined when it failed.
 */
export async function runUndoable<T>(failure: string, task: () => Promise<T>, toast: (result: T) => IUndoToast | null, options: IActionOptions = {}): Promise<T | undefined> {
  const result = await runAction(failure, task, options);
  if (result === undefined) return undefined;
  const offer = toast(result);
  if (offer) notifierService.undoable(offer.message, offer.undo, offer.failure, offer.tone);
  return result;
}

/**
 * Folds or unfolds an item at once (`show` renders it so, focus on its arrow), then saves it; a
 * failed save shows it as it was. The stored item then comes back as a new one: `arrow` finds its
 * arrow again, for the focus.
 */
export async function foldOptimistically(collapsed: boolean, show: (collapsed: boolean) => void, save: () => Promise<unknown>, { failure, arrow }: { failure: string; arrow: string }): Promise<void> {
  show(collapsed);
  await runAction(failure, save, { focus: [arrow], onError: () => show(!collapsed) });
}
