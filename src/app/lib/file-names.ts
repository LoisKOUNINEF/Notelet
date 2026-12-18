import { cutAtWord } from './labels.js';
import type { TextFormat } from './plain-text.js';
import { pageLabelOf } from './scope-keys.js';

// File and folder names for downloads (see download-files.ts): safe on every system, and unique.

// How long a name taken from an item gets: enough to recognize it in a downloads folder.
const NAME_LENGTH = 50;

// Characters no system accepts in a file name (Windows' list is the longest), control ones included.
const FORBIDDEN = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;

// Names Windows keeps for devices, whatever follows them after a dot ("con.txt", "nul.backup.md").
const RESERVED = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])$/i;

/**
 * A file name made from `base` (an item's name or text): characters no system accepts left out,
 * spaces made single, no dot or space at either end (Windows drops them), cut to 50 characters at
 * a word, and a name Windows keeps for itself ("CON") given a "_". `fallback` when nothing is left.
 * Neither is translated: file names are identifiers, as the backup's `notelet-` prefix.
 */
export function fileName(base: string, extension: TextFormat | 'json', fallback: string): string {
  return `${cleanName(base) || fallback}.${extension}`;
}

// `base` as a file or folder name, without its extension (see fileName): '' when nothing is left.
export function cleanName(base: string): string {
  const name = cutAtWord(base.replace(FORBIDDEN, ' ').replace(/\s+/g, ' ').trim(), NAME_LENGTH).replace(/^[\s.]+|[\s.]+$/g, '');
  return name && RESERVED.test(name.split('.')[0] ?? '') ? `${name}_` : name;
}

// A site's file or folder name: its host, made safe ("site" when nothing is left).
export function siteName(site: string): string {
  return cleanName(site) || 'site';
}

// A page's folder in a site's ZIP: its path, "/" made "-" ("/docs/install" → "docs-install").
export function pageFolder(key: string): string {
  return cleanName(pageLabelOf(key).replace(/^\//, '').replace(/\//g, '-')) || 'home';
}

/**
 * The same names, a repeated one numbered as browsers do ("Groceries.md", "Groceries (2).md"),
 * compared as Windows and macOS do: case and Unicode normalization ignored.
 */
export function uniqueNames(names: string[], extensions = true): string[] {
  const taken = new Set<string>();
  const key = (name: string) => name.normalize('NFC').toLowerCase();
  return names.map((name) => {
    // The number goes before the extension, never into a folder ("notes/v1.2/Plan.md").
    const dot = extensions ? name.lastIndexOf('.') : -1;
    const [stem, extension] = dot > name.lastIndexOf('/') + 1 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    let unique = name;
    for (let n = 2; taken.has(key(unique)); n++) unique = `${stem} (${n})${extension}`;
    taken.add(key(unique));
    return unique;
  });
}
