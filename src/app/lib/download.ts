import { notifierService } from '../services/notifier/notifier.service.js';
import { runAction } from './actions.js';
import type { ITextFile } from './file-names.js';
import { translate } from '../../core/index.js';

// Saves `data` (text, or bytes) as a file the browser downloads (to its downloads folder, or where the user picks):
// a link to it, clicked. Needs no `downloads` permission.
export function downloadFile(name: string, data: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  // Once the download has started.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Downloads `file`, then says so in a toast, "Downloading “Groceries.md”." by default (the browser
 * shows its own download too, but a screen reader doesn't read it); a failure says "Couldn't
 * download the file." and why. The toast shows on the click: a "Save as" dialog may follow, and
 * a download link tells the page nothing about it (saved, cancelled, blocked), so it never says
 * the file is saved. Nothing re-renders, so the focus stays where it is (the "⋯" menu returns it
 * to its trigger).
 */
export async function downloadWithToast(file: ITextFile, downloading: string = translate('toast_downloading', file.name)): Promise<boolean> {
  const done = await runAction(translate('error_download'), async () => {
    downloadFile(file.name, file.data as BlobPart, file.type);
    return true;
  });
  if (done) notifierService.success(downloading);
  return done ?? false;
}
