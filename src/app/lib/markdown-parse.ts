import { BULLET, closingFence, FENCE, HEADING, ORDERED, QUOTE, RULE } from './markdown-syntax.js';

// The light Markdown notes are written in (see ../notelet-docs/Next_Features/MARKDOWN.md): bold,
// italic, code, links, lists, headings and quotes, with forgiving rules so text written without
// Markdown in mind looks as typed:
// - a newline stays a line break, and every blank line stays one (each is a gap);
// - no indented code (fences only), no setext headings, no raw HTML (it shows as typed); a line
//   of "---" (or "***", "___") alone is a separator, never the line above's underline;
// - a heading needs "# " with a space; lists need "- ", "* ", "+ " or "1."–"99." and a space;
// - emphasis never formats inside a word (`file_name_v2`, `5*3*2`), and never crosses a line;
// - a line indented by 2+ spaces under a list item continues it (no nested lists);
// - tables (GitHub's pipe tables) need a delimiter row holding a "|" ("| --- | :-: |") under their
//   header, with as many cells: text merely holding a "|" stays text;
// - links only to http:, https: and mailto:, bare URLs included; any other link ("#section" in a
//   pasted table of contents, a relative path) shows its text alone.
// This file reads the text into blocks and inline nodes; markdown-render.ts shows them (through
// html`` only: text is escaped, and nothing goes through raw()), markdown-text.ts writes them as
// plain text or standard Markdown.

// One line of a list item, a quote or a paragraph.
export type Lines = string[];

// A table column's alignment, from its delimiter cell (":--", ":-:", "--:", "---").
export type Align = 'left' | 'center' | 'right' | 'none';

export type Block =
  | { kind: 'gap' }
  | { kind: 'paragraph'; lines: Lines }
  | { kind: 'heading'; level: 3 | 4 | 5; text: string }
  | { kind: 'quote'; lines: Lines }
  // `markers` as typed ("-", "3."), for stripMarkdown().
  | { kind: 'list'; ordered: boolean; start: number; items: { marker: string; lines: Lines }[] }
  // `from` and `to`: the lines it takes in the text, its fences included (see codeLines).
  | { kind: 'code'; lines: Lines; from: number; to: number }
  | { kind: 'rule' }
  // Rows as long as the header: padded with empty cells, or cut.
  | { kind: 'table'; align: Align[]; header: Lines; rows: Lines[] };

export type TableBlock = Extract<Block, { kind: 'table' }>;

export const isBlank = (line: string): boolean => !line.trim();

// How far a line is indented, a tab counting as 4 spaces.
const indentOf = (line: string): number => (/^[ \t]*/.exec(line)?.[0] ?? '').replace(/\t/g, '    ').length;

// A list item's marker and text, or null.
function listItem(line: string): { ordered: boolean; marker: string; number: number; text: string } | null {
  const bullet = BULLET.exec(line);
  if (bullet) return { ordered: false, marker: bullet[2] as string, number: 0, text: bullet[3] as string };
  const ordered = ORDERED.exec(line);
  if (ordered) return { ordered: true, marker: `${ordered[2]}.`, number: Number(ordered[2]), text: ordered[3] as string };
  return null;
}

function heading(line: string): { level: 3 | 4 | 5; text: string } | null {
  const match = HEADING.exec(line);
  if (!match || !match[2]?.trim()) return null;
  // The note's name is the <h2>: # → h3, ## → h4, ### and deeper → h5.
  return { level: Math.min((match[1] as string).length + 2, 5) as 3 | 4 | 5, text: match[2] };
}

// A table row's cells, trimmed (outer pipes optional, "\|" a pipe in a cell), or null without
// an unescaped "|".
function splitRow(line: string): Lines | null {
  let row = line.trim();
  if (!/(?:^|[^\\])\|/.test(row)) return null;
  if (row.startsWith('|')) row = row.slice(1);
  if (row.endsWith('|') && !row.endsWith('\\|')) row = row.slice(0, -1);
  return row.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'));
}

// A table's delimiter row: each column's alignment, or null.
function delimiterRow(line: string): Align[] | null {
  const cells = splitRow(line);
  if (!cells || !cells.every((cell) => /^:?-+:?$/.test(cell))) return null;
  return cells.map((cell) => {
    if (cell.startsWith(':') && cell.endsWith(':')) return 'center';
    if (cell.endsWith(':')) return 'right';
    return cell.startsWith(':') ? 'left' : 'none';
  });
}

// A table starting at `lines[i]`: a header, then a delimiter row with as many cells.
function tableAt(lines: Lines, i: number, last: number): { header: Lines; align: Align[] } | null {
  if (i + 1 > last) return null;
  const header = splitRow(lines[i] as string);
  const align = header && delimiterRow(lines[i + 1] as string);
  return header && align && align.length === header.length ? { header, align } : null;
}

// Whether `line` starts a block other than a paragraph: it ends the paragraph before it.
export function startsBlock(line: string): boolean {
  return FENCE.test(line) || !!heading(line) || RULE.test(line) || QUOTE.test(line) || !!listItem(line);
}

// --- Blocks ---------------------------------------------------------------------------------

// A block read from the line at `i`, and the line after it.
interface IRead {
  block: Block;
  next: number;
}

// Reads the block at `lines[i]` (`last`: the text's last line with content), or null when the
// line doesn't start one of its kind.
type BlockReader = (lines: Lines, i: number, last: number) => IRead | null;

function readGap(lines: Lines, i: number): IRead | null {
  return isBlank(lines[i] as string) ? { block: { kind: 'gap' }, next: i + 1 } : null;
}

// Up to a fence at least as long, or to the end of the text.
function readFence(lines: Lines, i: number, last: number): IRead | null {
  const fence = FENCE.exec(lines[i] as string);
  if (!fence) return null;
  const close = closingFence(fence[1] as string);
  const code: Lines = [];
  let next = i + 1;
  while (next <= last && !close.test(lines[next] as string)) code.push(lines[next++] as string);
  const closed = next <= last;
  return { block: { kind: 'code', lines: code, from: i, to: closed ? next : lines.length - 1 }, next: next + 1 };
}

function readHeading(lines: Lines, i: number): IRead | null {
  const title = heading(lines[i] as string);
  return title ? { block: { kind: 'heading', ...title }, next: i + 1 } : null;
}

function readRule(lines: Lines, i: number): IRead | null {
  return RULE.test(lines[i] as string) ? { block: { kind: 'rule' }, next: i + 1 } : null;
}

// Its rows: every line holding a "|" up to a blank one, or one starting another block.
function readTable(lines: Lines, i: number, last: number): IRead | null {
  const table = tableAt(lines, i, last);
  if (!table) return null;
  const rows: Lines[] = [];
  let next = i + 2;
  for (; next <= last && !isBlank(lines[next] as string) && !startsBlock(lines[next] as string); next++) {
    const cells = splitRow(lines[next] as string);
    if (!cells) break;
    rows.push(table.header.map((_, column) => cells[column] ?? ''));
  }
  return { block: { kind: 'table', ...table, rows }, next };
}

function readQuote(lines: Lines, i: number, last: number): IRead | null {
  const quoted: Lines = [];
  let next = i;
  for (let match; next <= last && (match = QUOTE.exec(lines[next] as string)); next++) quoted.push(match[1] as string);
  return quoted.length ? { block: { kind: 'quote', lines: quoted }, next } : null;
}

// Items of the same kind (bullets or numbers), each going on over the lines indented under it.
function readList(lines: Lines, i: number, last: number): IRead | null {
  const item = listItem(lines[i] as string);
  if (!item) return null;
  const list: Extract<Block, { kind: 'list' }> = { kind: 'list', ordered: item.ordered, start: item.number, items: [] };
  const indent = indentOf(lines[i] as string);
  let next = i;
  for (; next <= last; next++) {
    const line = lines[next] as string;
    const nextItem = listItem(line);
    // Indented 2+ spaces deeper than the list: the item goes on (a "- " there included).
    if (list.items.length && !isBlank(line) && indentOf(line) >= indent + 2) {
      list.items[list.items.length - 1]?.lines.push(line.trim());
    } else if (nextItem && nextItem.ordered === list.ordered && !RULE.test(line)) {
      list.items.push({ marker: nextItem.marker, lines: [nextItem.text] });
    } else {
      break;
    }
  }
  return { block: list, next };
}

// Lines up to a blank one, or one starting another block or a table.
function readParagraph(lines: Lines, i: number, last: number): IRead {
  const paragraph: Lines = [lines[i] as string];
  let next = i + 1;
  for (; next <= last && !isBlank(lines[next] as string) && !startsBlock(lines[next] as string) && !tableAt(lines, next, last); next++) {
    paragraph.push(lines[next] as string);
  }
  return { block: { kind: 'paragraph', lines: paragraph }, next };
}

// In the order they're tried: a line that starts none of them is a paragraph's.
const READERS: BlockReader[] = [readGap, readFence, readHeading, readRule, readTable, readQuote, readList];

// The text's blocks, its blank lines at either end left out.
export function parseBlocks(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let first = 0;
  let last = lines.length - 1;
  while (first <= last && isBlank(lines[first] as string)) first++;
  while (last >= first && isBlank(lines[last] as string)) last--;

  const blocks: Block[] = [];
  for (let i = first; i <= last;) {
    const read = READERS.reduce<IRead | null>((found, reader) => found ?? reader(lines, i, last), null) ?? readParagraph(lines, i, last);
    blocks.push(read.block);
    i = read.next;
  }
  return blocks;
}

/**
 * The indexes of the text's lines that are code, fences included, as the notes render it: for the
 * toolbar's edits (lib/markdown-edit.ts), which leave code as it is. A fence never closed holds
 * every line after it; a "```" in a list item's text is that text.
 */
export function codeLines(text: string): Set<number> {
  const lines = new Set<number>();
  for (const block of parseBlocks(text)) {
    if (block.kind !== 'code') continue;
    for (let line = block.from; line <= block.to; line++) lines.add(line);
  }
  return lines;
}

// A note's first line with content, without its block marker ("# ", "- ", "> "): a line of code
// is marked as such, a table gives its header's cells, separators are skipped. For what a folded
// note shows (renderSummary) and its label (summaryText).
export function summaryOf(text: string): { line: string; code: boolean } | { cells: Lines } | null {
  for (const block of parseBlocks(text)) {
    switch (block.kind) {
      case 'gap':
      case 'rule': continue;
      case 'heading': return { line: block.text, code: false };
      case 'table': return { cells: block.header };
      case 'list': return { line: (block.items[0] as { lines: Lines }).lines[0] as string, code: false };
      default: {
        const line = block.lines.find((content) => !isBlank(content));
        if (line !== undefined) return { line: line.trim(), code: block.kind === 'code' };
      }
    }
  }
  return null;
}

// --- Inline ---------------------------------------------------------------------------------

// Where a bold or italic span's marks are in its line: its opening ones, then its closing ones.
interface IEmphasisMarks {
  openStart: number;
  openEnd: number;
  closeStart: number;
  closeEnd: number;
}

export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'link'; href: string; children: Inline[] }
  | ({ kind: 'em' | 'strong'; children: Inline[] } & IEmphasisMarks)
  // A link's text without its link, when its target isn't one to open.
  | { kind: 'label'; children: Inline[] }
  // A run of * or _ that may open or close emphasis; what's left of it renders as text.
  // `at`: where the run starts in the line, for the marks of the emphasis it makes.
  | { kind: 'delimiter'; char: '*' | '_'; at: number; count: number; length: number; canOpen: boolean; canClose: boolean };

type Delimiter = Extract<Inline, { kind: 'delimiter' }>;

const ESCAPABLE = /[!-/:-@[-`{-~]/;
const PUNCTUATION = /[\p{P}\p{S}]/u;
const WHITESPACE = /\s/u;
const SAFE_URL = /^(?:https?:\/\/[^\s<>]+|mailto:[^\s<>]+)$/i;
const ANGLE_LINK = /^<((?:https?:\/\/|mailto:)[^\s<>]+)>/i;
const BARE_URL = /^(?:https?:\/\/|www\.)[^\s<]+/i;
// What may come right before a bare URL: the start, a space, or an opening mark.
const BEFORE_URL = /[\s(*_~"'[]/;

// A bare URL without what ends the sentence around it: trailing punctuation, an unbalanced ")".
function trimUrl(url: string): string {
  let end = url.length;
  for (;;) {
    const last = url[end - 1] as string;
    if (/[.,:;!?'"*_~]/.test(last)) end--;
    else if (last === ')' && count(url.slice(0, end), '(') < count(url.slice(0, end), ')')) end--;
    else return url.slice(0, end);
  }
}

const count = (text: string, char: string): number => text.split(char).length - 1;

// [text](url): the text's end and the url, or null. The text may hold balanced brackets.
function linkAt(line: string, start: number): { textEnd: number; href: string; end: number } | null {
  let depth = 0;
  for (let i = start; i < line.length; i++) {
    const char = line[i];
    if (char === '\\') i++;
    else if (char === '[') depth++;
    else if (char === ']' && --depth === 0) {
      const target = /^\(\s*<?([^\s<>()]*(?:\([^\s<>()]*\)[^\s<>()]*)*)>?\s*\)/.exec(line.slice(i + 1));
      if (!target) return null;
      return { textEnd: i, href: target[1] as string, end: i + 1 + target[0].length };
    }
  }
  return null;
}

// What a token reader found at a line's offset: a node, or text kept as typed; and where reading goes on.
type Token = { node: Inline; next: number } | { text: string; next: number };

// `links`: whether links are read (not in a link's own text). `base`: where the line starts in
// the one it's from (a link's text), for the emphasis marks' offsets.
interface IScan {
  links: boolean;
  base: number;
}

// Reads the token at `line[i]`, or null when the character there doesn't start one of its kind.
type TokenReader = (line: string, i: number, scan: IScan) => Token | null;

// "\*": the character as typed.
function readEscape(line: string, i: number): Token | null {
  return line[i] === '\\' && ESCAPABLE.test(line[i + 1] ?? '') ? { text: line[i + 1] as string, next: i + 2 } : null;
}

// `code`, between runs of exactly as many backticks; an unclosed run is text.
function readCode(line: string, i: number): Token | null {
  if (line[i] !== '`') return null;
  const ticks = /^`+/.exec(line.slice(i))?.[0] as string;
  // Exactly as many backticks, not part of a longer run.
  let end = line.indexOf(ticks, i + ticks.length);
  while (end !== -1 && (line[end + ticks.length] === '`' || line[end - 1] === '`')) end = line.indexOf(ticks, end + 1);
  if (end === -1) return { text: ticks, next: i + ticks.length };
  let code = line.slice(i + ticks.length, end);
  if (/^ .*[^ ].* $/.test(code)) code = code.slice(1, -1);
  return { node: { kind: 'code', text: code }, next: end + ticks.length };
}

// <https://example.com>, <mailto:a@b.c>.
function readAngleLink(line: string, i: number, { links }: IScan): Token | null {
  const match = links && line[i] === '<' ? ANGLE_LINK.exec(line.slice(i)) : null;
  if (!match) return null;
  const url = match[1] as string;
  return { node: { kind: 'link', href: url, children: [{ kind: 'text', text: url.replace(/^mailto:/i, '') }] }, next: i + url.length + 2 };
}

// [text](url), its text's emphasis resolved on its own; a link to anything else than a safe URL
// is its text alone. Empty text isn't a link.
function readLink(line: string, i: number, { links, base }: IScan): Token | null {
  const link = links && line[i] === '[' ? linkAt(line, i) : null;
  const label = link ? line.slice(i + 1, link.textEnd) : '';
  if (!link || !label.trim()) return null;
  const children = resolveEmphasis(tokenize(label, { links: false, base: base + i + 1 }));
  return { node: SAFE_URL.test(link.href) ? { kind: 'link', href: link.href, children } : { kind: 'label', children }, next: link.end };
}

// https://example.com or www.example.com, after a space or an opening mark, without what ends the sentence.
function readBareUrl(line: string, i: number, { links }: IScan): Token | null {
  if (!links || !/[hw]/i.test(line[i] as string) || (i > 0 && !BEFORE_URL.test(line[i - 1] as string))) return null;
  const match = BARE_URL.exec(line.slice(i));
  const url = match ? trimUrl(match[0]) : '';
  if (!/^(?:https?:\/\/|www\.)[\w-]/i.test(url)) return null;
  return { node: { kind: 'link', href: /^www\./i.test(url) ? `https://${url}` : url, children: [{ kind: 'text', text: url }] }, next: i + url.length };
}

// A run of * or _: which of opening and closing its neighbours allow.
function readDelimiter(line: string, start: number, { base }: IScan): Token | null {
  const char = line[start];
  if (char !== '*' && char !== '_') return null;
  let end = start;
  while (line[end] === char) end++;
  const before = line[start - 1] ?? ' ';
  const after = line[end] ?? ' ';
  const left = !WHITESPACE.test(after) && (!PUNCTUATION.test(after) || WHITESPACE.test(before) || PUNCTUATION.test(before));
  const right = !WHITESPACE.test(before) && (!PUNCTUATION.test(before) || WHITESPACE.test(after) || PUNCTUATION.test(after));
  // Inside a word (flanking on both sides), neither * nor _ formats: `5*3*2`, `file_name_v2`.
  const node: Delimiter = {
    kind: 'delimiter', char, at: base + start, count: end - start, length: end - start,
    canOpen: left && (!right || PUNCTUATION.test(before)),
    canClose: right && (!left || PUNCTUATION.test(after)),
  };
  return { node, next: end };
}

// In the order they're tried: a character that starts none of them is text.
const TOKENS: TokenReader[] = [readEscape, readCode, readAngleLink, readLink, readBareUrl, readDelimiter];

// One line's inline nodes, emphasis not resolved yet.
function tokenize(line: string, scan: IScan): Inline[] {
  const nodes: Inline[] = [];
  let text = '';
  for (let i = 0; i < line.length;) {
    const token = TOKENS.reduce<Token | null>((found, reader) => found ?? reader(line, i, scan), null);
    if (!token) {
      text += line[i];
      i++;
    } else if ('text' in token) {
      text += token.text;
      i = token.next;
    } else {
      if (text) nodes.push({ kind: 'text', text });
      text = '';
      nodes.push(token.node);
      i = token.next;
    }
  }
  if (text) nodes.push({ kind: 'text', text });
  return nodes;
}

// Pairs * and _ runs into <em> and <strong>, as CommonMark does (its "rule of 3" included).
function resolveEmphasis(nodes: Inline[]): Inline[] {
  for (let closer = 0; closer < nodes.length; closer++) {
    const close = nodes[closer] as Inline;
    if (close.kind !== 'delimiter' || !close.canClose) continue;
    while (close.count > 0) {
      const opener = openerOf(nodes, closer, close);
      if (opener < 0) break;
      const open = nodes[opener] as Delimiter;
      const used = open.count >= 2 && close.count >= 2 ? 2 : 1;
      // The opener's marks used are its last ones (next to the text), the closer's its first.
      const openEnd = open.at + open.count;
      const closeStart = close.at + close.length - close.count;
      open.count -= used;
      close.count -= used;
      const wrapped: Inline = {
        kind: used === 2 ? 'strong' : 'em', children: nodes.slice(opener + 1, closer),
        openStart: openEnd - used, openEnd, closeStart, closeEnd: closeStart + used,
      };
      nodes.splice(opener + 1, closer - opener - 1, wrapped);
      closer = opener + 2;
    }
  }
  return nodes;
}

// The nearest run before `closer` that `close` can pair with, or -1.
function openerOf(nodes: Inline[], closer: number, close: Delimiter): number {
  for (let opener = closer - 1; opener >= 0; opener--) {
    const open = nodes[opener] as Inline;
    if (open.kind !== 'delimiter' || open.char !== close.char || !open.canOpen || open.count === 0) continue;
    const both = open.canClose || close.canOpen;
    if (both && (open.length + close.length) % 3 === 0 && (open.length % 3 !== 0 || close.length % 3 !== 0)) continue;
    return opener;
  }
  return -1;
}

// One line's inline nodes (bold, italic, code, links).
export const parseInline = (line: string): Inline[] => resolveEmphasis(tokenize(line, { links: true, base: 0 }));

// One bold or italic span of a line, as offsets in it: its opening marks, then its closing ones.
export interface IEmphasisSpan extends IEmphasisMarks {
  kind: 'em' | 'strong';
}

/**
 * Where a line's bold and italic are, as the notes render it (the text of a list item, quote or
 * heading, after its marker): for the toolbar's edits (lib/markdown-edit.ts), which check what
 * they write renders as meant. Inner spans first, in the order they close.
 */
export function emphasisSpans(line: string): IEmphasisSpan[] {
  const spans: IEmphasisSpan[] = [];
  const walk = (nodes: Inline[]): void => {
    for (const node of nodes) {
      if ('children' in node) walk(node.children);
      if (node.kind === 'em' || node.kind === 'strong') {
        const { kind, openStart, openEnd, closeStart, closeEnd } = node;
        spans.push({ kind, openStart, openEnd, closeStart, closeEnd });
      }
    }
  };
  walk(parseInline(line));
  return spans;
}

// A line's text with its links, link labels and code as nodes, bold and italic left out (their
// marks too, once paired), the text around them merged.
type Shape = { kind: 'text' | 'code'; text: string } | { kind: 'label'; children: Shape[] } | { kind: 'link'; href: string; children: Shape[] };

function shapeOf(nodes: Inline[]): Shape[] {
  const shape: Shape[] = [];
  const add = (part: Shape): void => {
    const previous = shape.at(-1);
    // A run of marks all paired is empty: nothing to add.
    if (part.kind === 'text' && !part.text) return;
    if (part.kind === 'text' && previous?.kind === 'text') previous.text += part.text;
    else shape.push(part);
  };
  for (const node of nodes) {
    switch (node.kind) {
      case 'text': add({ kind: 'text', text: node.text }); break;
      case 'delimiter': add({ kind: 'text', text: node.char.repeat(node.count) }); break;
      case 'code': add({ kind: 'code', text: node.text }); break;
      case 'em':
      case 'strong': shapeOf(node.children).forEach(add); break;
      case 'label': add({ kind: 'label', children: shapeOf(node.children) }); break;
      case 'link': add({ kind: 'link', href: node.href, children: shapeOf(node.children) }); break;
    }
  }
  return shape;
}

/**
 * Whether two lines have the same text, links and code, their bold and italic aside:
 * lib/markdown-edit.ts checks an edit keeps them, so marks put in a link's address, or that break a
 * link or code, are refused.
 */
export function sameInlineShape(a: string, b: string): boolean {
  return JSON.stringify(shapeOf(parseInline(a))) === JSON.stringify(shapeOf(parseInline(b)));
}
