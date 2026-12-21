import { parseBlocks, parseInline, startsBlock, summaryOf, type Block, type Inline, type Lines, type TableBlock } from './markdown-parse.js';

// The notes' Markdown written out again (see markdown-parse.ts for its rules): as plain text that
// reads as it renders (labels, copies, .txt files), or as standard Markdown (.md files).

function plainNodes(nodes: Inline[]): string {
  return nodes.map((node) => {
    switch (node.kind) {
      case 'text':
      case 'code': return node.text;
      case 'delimiter': return node.char.repeat(node.count);
      case 'em':
      case 'strong':
      case 'label': return plainNodes(node.children);
      case 'link': {
        const text = plainNodes(node.children);
        return text === node.href || `https://${text}` === node.href || `mailto:${text}` === node.href ? text : `${text} (${node.href})`;
      }
    }
  }).join('');
}

const plain = (line: string): string => plainNodes(parseInline(line));

// A note's first line with content as plain text, for labels (see summaryOf).
export function summaryText(text: string): string {
  const summary = summaryOf(text);
  if (!summary) return '';
  if ('cells' in summary) return summary.cells.map(plain).join(' · ');
  return summary.code ? summary.line : plain(summary.line);
}

/**
 * The text as it reads once rendered, for plain-text uses (labels, copy, .txt): no emphasis or
 * code marks, no "#" or ">", links as "text (url)" (or their text alone, see readLink), separators
 * as "---", tables with their columns lined up. List markers stay ("- ", "2. "), and
 * an item's continuation lines are indented by 2 spaces; code keeps its lines, without fences.
 */
export function stripMarkdown(text: string): string {
  return parseBlocks(text).flatMap((block) => {
    switch (block.kind) {
      case 'gap': return [''];
      case 'rule': return ['---'];
      case 'table': return plainTable(block);
      case 'code': return block.lines;
      case 'heading': return [plain(block.text)];
      case 'list': return block.items.flatMap((item) => item.lines.map((line, index) => (index === 0 ? `${item.marker} ${plain(line)}` : `  ${plain(line)}`)));
      default: return block.lines.map(plain);
    }
  }).join('\n');
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

// East Asian wide and fullwidth characters: Hangul, CJK ideographs, kana, fullwidth forms.
const WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u{20000}-\u{2fffd}\u{30000}-\u{3fffd}]/u;
// Shown as an emoji: one by default ("👍"), or made one by U+FE0F ("❤️").
const EMOJI = /\p{Emoji_Presentation}|\uFE0F/u;

/**
 * How many columns `text` takes in a monospace font, as text editors and terminals draw it: a
 * character as seen ("é" typed as "e" and an accent, "👍🏽") is one, or two when it's wide.
 */
function displayWidth(text: string): number {
  let width = 0;
  for (const { segment } of graphemes.segment(text)) width += WIDE.test(segment) || EMOJI.test(segment) ? 2 : 1;
  return width;
}

// A table as plain text: still a pipe table, its columns padded to line up in a monospace font.
function plainTable({ align, header, rows }: TableBlock): Lines {
  const text = (row: Lines): Lines => row.map((cell) => plain(cell).replace(/\|/g, '\\|'));
  const head = text(header);
  const body = rows.map(text);
  const widths = head.map((cell, column) => Math.max(3, displayWidth(cell), ...body.map((row) => displayWidth(row[column] as string))));
  const pad = (cell: string, column: number): string => cell + ' '.repeat((widths[column] as number) - displayWidth(cell));
  const line = (row: Lines): string => `| ${row.map(pad).join(' | ')} |`;
  const dashes = align.map((side, column) => {
    const width = widths[column] as number;
    if (side === 'center') return `:${'-'.repeat(width - 2)}:`;
    if (side === 'right') return `${'-'.repeat(width - 1)}:`;
    return side === 'left' ? `:${'-'.repeat(width - 1)}` : '-'.repeat(width);
  });
  return [line(head), `| ${dashes.join(' | ')} |`, ...body.map(line)];
}

export interface IPortableOptions {
  // How many heading levels sit above the note in its file: its own headings go that many levels
  // down. 1 for a named note, its name the file's "# " heading (as in the panel, where the name is
  // the <h2> and "#" an <h3>); more in a file of several places (see placesFileText). Capped at "######".
  headingDepth?: number;
}

/**
 * The text as standard Markdown (CommonMark, with GitHub's tables), for .md files: it reads in
 * other apps as it does here. Each block is written again from what Notelet parsed:
 * - a newline in a paragraph, quote or list item becomes a hard break (a trailing "\"), since
 *   CommonMark joins the lines otherwise;
 * - blocks are apart, by a blank line: a separator never makes the line above a heading, and a
 *   list always starts its own block;
 * - a bullet list's items all take its first item's mark: CommonMark starts a new list at another;
 * - paragraph lines lose their leading indent (4 spaces would make code), and a line of "=" or
 *   "-" alone keeps its first one escaped (it would underline the line above as a heading);
 * - code keeps its lines, in a ``` fence; tables are written again, cell by cell.
 * Left as differences: HTML (shown as typed here, rendered elsewhere), emphasis inside a word
 * ("5*3*2"), and a run of blank lines, which CommonMark makes one.
 */
export function portableMarkdown(text: string, { headingDepth = 0 }: IPortableOptions = {}): string {
  const out: Lines = [];
  let apart = true;
  for (const block of parseBlocks(text)) {
    if (block.kind === 'gap') {
      out.push('');
      apart = true;
      continue;
    }
    if (!apart) out.push('');
    out.push(...portableBlock(block, headingDepth));
    apart = false;
  }
  return out.join('\n');
}

function portableBlock(block: Exclude<Block, { kind: 'gap' }>, headingDepth: number): Lines {
  switch (block.kind) {
    case 'heading': return [`${'#'.repeat(Math.min(block.level - 2 + headingDepth, 6))} ${block.text.trim()}`];
    case 'rule': return ['---'];
    case 'code': {
      // Longer than any run of backticks starting one of its lines (a ```` fence may hold ```).
      const longest = Math.max(2, ...block.lines.map((line) => /^ {0,3}(`*)/.exec(line)?.[1]?.length ?? 0));
      const fence = '`'.repeat(longest + 1);
      return [fence, ...block.lines, fence];
    }
    case 'table': return portableTable(block);
    case 'quote': return hardBreaks(block.lines.map((line) => unblock(line.trim()))).map((line) => (line ? `> ${line}` : '>'));
    case 'list': {
      const bullet = block.items[0]?.marker ?? '-';
      return block.items.flatMap(({ marker: typed, lines }) => {
        const marker = block.ordered ? typed : bullet;
        const indent = ' '.repeat(marker.length + 1);
        return hardBreaks(lines.map((line, index) => (index === 0 ? line : unblock(line))))
          .map((line, index) => (index === 0 ? `${marker} ${line}` : `${indent}${line}`));
      });
    }
    default: return hardBreaks(block.lines.map((line) => unblock(line.trim())));
  }
}

// A trailing "\" on every line followed by another one: a hard line break in CommonMark (none
// next to a blank line, where the text breaks anyway).
function hardBreaks(lines: Lines): Lines {
  return lines.map((line, index) => {
    const next = lines[index + 1];
    return line.trim() && next?.trim() ? `${line.trimEnd()}\\` : line.trimEnd();
  });
}

// A line that CommonMark would read as a block mark inside a paragraph or a list item's text
// (a "=" or "-" underline, a "- " or "# " in a continued item), escaped to stay text.
function unblock(line: string): string {
  if (!/^(?:=+|-+)[ \t]*$/.test(line) && !startsBlock(line)) return line;
  // "1." is escaped at its dot: a backslash before a digit stays as typed.
  return /^\d/.test(line) ? line.replace(/^(\d+)([.)])/, '$1\\$2') : `\\${line}`;
}

function portableTable({ align, header, rows }: TableBlock): Lines {
  const row = (cells: Lines): string => `| ${cells.map((cell) => cell.replace(/\|/g, '\\|')).join(' | ')} |`;
  const dashes = align.map((side) => ({ left: ':--', center: ':-:', right: '--:', none: '---' })[side]);
  return [row(header), `| ${dashes.join(' | ')} |`, ...rows.map(row)];
}

/**
 * Plain text (a note's name, a to-do) made to read as typed in a Markdown file: its marks
 * escaped (`*cheap*` stays as typed), and a line's start that would open a block ("# ", "- ",
 * "1. ", "> ") too.
 */
export function escapeMarkdown(text: string): string {
  return text.split('\n').map((line) => line
    .replace(/[\\`*_[\]<>~|]/g, '\\$&')
    .replace(/^(\s*)([#+=-])/, '$1\\$2')
    .replace(/^(\s*\d+)([.)])/, '$1\\$2')).join('\n');
}
