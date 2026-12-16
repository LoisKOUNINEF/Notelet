import {
  html,
  nutinFor,
  nutinIf,
} from '../../core/index.js';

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
// Everything renders through html``: text is escaped, and nothing goes through raw().

// One line of a list item, a quote or a paragraph.
type Lines = string[];

// A table column's alignment, from its delimiter cell (":--", ":-:", "--:", "---").
type Align = 'left' | 'center' | 'right' | 'none';

type Block =
  | { kind: 'gap' }
  | { kind: 'paragraph'; lines: Lines }
  | { kind: 'heading'; level: 3 | 4 | 5; text: string }
  | { kind: 'quote'; lines: Lines }
  // `markers` as typed ("-", "3."), for stripMarkdown().
  | { kind: 'list'; ordered: boolean; start: number; items: { marker: string; lines: Lines }[] }
  | { kind: 'code'; lines: Lines }
  | { kind: 'rule' }
  // Rows as long as the header: padded with empty cells, or cut.
  | { kind: 'table'; align: Align[]; header: Lines; rows: Lines[] };

const FENCE = /^ {0,3}(`{3,})[^`]*$/;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const QUOTE = /^ {0,3}>[ \t]?(.*)$/;
const BULLET = /^ {0,3}([-*+])[ \t]+(.*)$/;
const ORDERED = /^ {0,3}([1-9]\d?)\.[ \t]+(.*)$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;

const isBlank = (line: string): boolean => !line.trim();

// How far a line is indented, a tab counting as 4 spaces.
const indentOf = (line: string): number => (/^[ \t]*/.exec(line)?.[0] ?? '').replace(/\t/g, '    ').length;

// A list item's marker and text, or null.
function listItem(line: string): { ordered: boolean; marker: string; number: number; text: string } | null {
  const bullet = BULLET.exec(line);
  if (bullet) return { ordered: false, marker: bullet[1] as string, number: 0, text: bullet[2] as string };
  const ordered = ORDERED.exec(line);
  if (ordered) return { ordered: true, marker: `${ordered[1]}.`, number: Number(ordered[1]), text: ordered[2] as string };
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
function startsBlock(line: string): boolean {
  return FENCE.test(line) || !!heading(line) || RULE.test(line) || QUOTE.test(line) || !!listItem(line);
}

// The text's blocks, its blank lines at either end left out.
function parseBlocks(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let first = 0;
  let last = lines.length - 1;
  while (first <= last && isBlank(lines[first] as string)) first++;
  while (last >= first && isBlank(lines[last] as string)) last--;

  const blocks: Block[] = [];
  let i = first;
  while (i <= last) {
    const line = lines[i] as string;
    if (isBlank(line)) {
      blocks.push({ kind: 'gap' });
      i++;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      // Up to a fence at least as long, or to the end of the text.
      const close = new RegExp(`^ {0,3}\`{${(fence[1] as string).length},}[ \\t]*$`);
      const code: Lines = [];
      i++;
      while (i <= last && !close.test(lines[i] as string)) code.push(lines[i++] as string);
      i++;
      blocks.push({ kind: 'code', lines: code });
      continue;
    }
    const title = heading(line);
    if (title) {
      blocks.push({ kind: 'heading', ...title });
      i++;
      continue;
    }
    if (RULE.test(line)) {
      blocks.push({ kind: 'rule' });
      i++;
      continue;
    }
    const table = tableAt(lines, i, last);
    if (table) {
      const rows: Lines[] = [];
      for (i += 2; i <= last && !isBlank(lines[i] as string) && !startsBlock(lines[i] as string); i++) {
        const cells = splitRow(lines[i] as string);
        if (!cells) break;
        rows.push(table.header.map((_, column) => cells[column] ?? ''));
      }
      blocks.push({ kind: 'table', ...table, rows });
      continue;
    }
    if (QUOTE.test(line)) {
      const quoted: Lines = [];
      for (let match; i <= last && (match = QUOTE.exec(lines[i] as string)); i++) quoted.push(match[1] as string);
      blocks.push({ kind: 'quote', lines: quoted });
      continue;
    }
    const item = listItem(line);
    if (item) {
      const list: Extract<Block, { kind: 'list' }> = { kind: 'list', ordered: item.ordered, start: item.number, items: [] };
      const indent = indentOf(line);
      while (i <= last) {
        const next = lines[i] as string;
        const nextItem = listItem(next);
        // Indented 2+ spaces deeper than the list: the item goes on (a "- " there included).
        if (list.items.length && !isBlank(next) && indentOf(next) >= indent + 2) {
          list.items[list.items.length - 1]?.lines.push(next.trim());
        } else if (nextItem && nextItem.ordered === list.ordered && !RULE.test(next)) {
          list.items.push({ marker: nextItem.marker, lines: [nextItem.text] });
        } else {
          break;
        }
        i++;
      }
      blocks.push(list);
      continue;
    }
    const paragraph: Lines = [line];
    for (i++; i <= last && !isBlank(lines[i] as string) && !startsBlock(lines[i] as string) && !tableAt(lines, i, last); i++) {
      paragraph.push(lines[i] as string);
    }
    blocks.push({ kind: 'paragraph', lines: paragraph });
  }
  return blocks;
}

// --- Inline ---------------------------------------------------------------------------------

type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'link'; href: string; children: Inline[] }
  | { kind: 'em' | 'strong'; children: Inline[] }
  // A link's text without its link, when its target isn't one to open.
  | { kind: 'label'; children: Inline[] }
  // A run of * or _ that may open or close emphasis; what's left of it renders as text.
  // `at`: where the run starts in the line, for emphasisSpans().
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

// A run of * or _ at `start`: which of opening and closing its neighbours allow.
function delimiter(line: string, start: number, char: '*' | '_', base: number): Delimiter {
  let end = start;
  while (line[end] === char) end++;
  const before = line[start - 1] ?? ' ';
  const after = line[end] ?? ' ';
  const left = !WHITESPACE.test(after) && (!PUNCTUATION.test(after) || WHITESPACE.test(before) || PUNCTUATION.test(before));
  const right = !WHITESPACE.test(before) && (!PUNCTUATION.test(before) || WHITESPACE.test(after) || PUNCTUATION.test(after));
  // Inside a word (flanking on both sides), neither * nor _ formats: `5*3*2`, `file_name_v2`.
  return {
    kind: 'delimiter', char, at: base + start, count: end - start, length: end - start,
    canOpen: left && (!right || PUNCTUATION.test(before)),
    canClose: right && (!left || PUNCTUATION.test(after)),
  };
}

// One line's inline nodes, emphasis not resolved yet.
// `base`: where `line` starts in the line it's from (a link's text), and `spans`, where emphasis
// found in a link's text is listed (see emphasisSpans).
function tokenize(line: string, links: boolean, base = 0, spans?: IEmphasisSpan[]): Inline[] {
  const nodes: Inline[] = [];
  let text = '';
  const push = (node: Inline): void => {
    if (text) nodes.push({ kind: 'text', text });
    text = '';
    nodes.push(node);
  };
  let i = 0;
  while (i < line.length) {
    const char = line[i] as string;
    const rest = line.slice(i);
    if (char === '\\' && ESCAPABLE.test(line[i + 1] ?? '')) {
      text += line[i + 1];
      i += 2;
    } else if (char === '`') {
      const ticks = /^`+/.exec(rest)?.[0] as string;
      const close = line.indexOf(ticks, i + ticks.length);
      // Exactly as many backticks, not part of a longer run.
      let end = close;
      while (end !== -1 && (line[end + ticks.length] === '`' || line[end - 1] === '`')) end = line.indexOf(ticks, end + 1);
      if (end === -1) {
        text += ticks;
        i += ticks.length;
      } else {
        let code = line.slice(i + ticks.length, end);
        if (/^ .*[^ ].* $/.test(code)) code = code.slice(1, -1);
        push({ kind: 'code', text: code });
        i = end + ticks.length;
      }
    } else if (links && char === '<' && ANGLE_LINK.test(rest)) {
      const url = (ANGLE_LINK.exec(rest) as RegExpExecArray)[1] as string;
      push({ kind: 'link', href: url, children: [{ kind: 'text', text: url.replace(/^mailto:/i, '') }] });
      i += url.length + 2;
    } else if (links && char === '[' && linkAt(line, i)) {
      const link = linkAt(line, i) as { textEnd: number; href: string; end: number };
      const label = line.slice(i + 1, link.textEnd);
      if (label.trim()) {
        const children = resolveEmphasis(tokenize(label, false, base + i + 1, spans), spans);
        push(SAFE_URL.test(link.href) ? { kind: 'link', href: link.href, children } : { kind: 'label', children });
        i = link.end;
      } else {
        text += char;
        i++;
      }
    } else if (links && /[hw]/i.test(char) && (i === 0 || BEFORE_URL.test(line[i - 1] as string)) && BARE_URL.test(rest)) {
      const url = trimUrl((BARE_URL.exec(rest) as RegExpExecArray)[0]);
      if (/^(?:https?:\/\/|www\.)[\w-]/i.test(url)) {
        push({ kind: 'link', href: /^www\./i.test(url) ? `https://${url}` : url, children: [{ kind: 'text', text: url }] });
        i += url.length;
      } else {
        text += char;
        i++;
      }
    } else if (char === '*' || char === '_') {
      const run = delimiter(line, i, char, base);
      push(run);
      i += run.length;
    } else {
      text += char;
      i++;
    }
  }
  if (text) nodes.push({ kind: 'text', text });
  return nodes;
}

// Pairs * and _ runs into <em> and <strong>, as CommonMark does (its "rule of 3" included).
function resolveEmphasis(nodes: Inline[], spans?: IEmphasisSpan[]): Inline[] {
  for (let closer = 0; closer < nodes.length; closer++) {
    const close = nodes[closer] as Inline;
    if (close.kind !== 'delimiter' || !close.canClose) continue;
    while (close.count > 0) {
      let opener = closer - 1;
      for (; opener >= 0; opener--) {
        const open = nodes[opener] as Inline;
        if (open.kind !== 'delimiter' || open.char !== close.char || !open.canOpen || open.count === 0) continue;
        const both = open.canClose || close.canOpen;
        if (both && (open.length + close.length) % 3 === 0 && (open.length % 3 !== 0 || close.length % 3 !== 0)) continue;
        break;
      }
      if (opener < 0) break;
      const open = nodes[opener] as Delimiter;
      const used = open.count >= 2 && close.count >= 2 ? 2 : 1;
      // The opener's marks used are its last ones (next to the text), the closer's its first.
      const openEnd = open.at + open.count;
      const closeStart = close.at + close.length - close.count;
      spans?.push({ kind: used === 2 ? 'strong' : 'em', openStart: openEnd - used, openEnd, closeStart, closeEnd: closeStart + used });
      open.count -= used;
      close.count -= used;
      const wrapped: Inline = { kind: used === 2 ? 'strong' : 'em', children: nodes.slice(opener + 1, closer) };
      nodes.splice(opener + 1, closer - opener - 1, wrapped);
      closer = opener + 2;
    }
  }
  return nodes;
}

const parseInline = (line: string): Inline[] => resolveEmphasis(tokenize(line, true));

function renderNodes(nodes: Inline[]): Nutin.Template {
  return html`${nutinFor(nodes, (node) => renderNode(node))}`;
}

function renderNode(node: Inline): Nutin.Template {
  switch (node.kind) {
    case 'text': return node.text;
    case 'delimiter': return node.char.repeat(node.count);
    case 'code': return html`<code>${node.text}</code>`;
    case 'em': return html`<em>${renderNodes(node.children)}</em>`;
    case 'strong': return html`<strong>${renderNodes(node.children)}</strong>`;
    case 'label': return renderNodes(node.children);
    case 'link': return html`<a href="${node.href}" target="_blank" rel="noopener noreferrer">${renderNodes(node.children)}</a>`;
  }
}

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

// --- Public ---------------------------------------------------------------------------------

// One bold or italic span of a line, as offsets in it: its opening marks, then its closing ones.
export interface IEmphasisSpan {
  kind: 'em' | 'strong';
  openStart: number;
  openEnd: number;
  closeStart: number;
  closeEnd: number;
}

/**
 * Where a line's bold and italic are, as the notes render it (the text of a list item, quote or
 * heading, after its marker): for the toolbar's edits (lib/markdown-edit.ts), which check what
 * they write renders as meant.
 */
export function emphasisSpans(line: string): IEmphasisSpan[] {
  const spans: IEmphasisSpan[] = [];
  resolveEmphasis(tokenize(line, true, 0, spans), spans);
  return spans;
}

/**
 * A line's text with its links and code marked, bold and italic left out (their marks too, once
 * paired): lib/markdown-edit.ts checks an edit keeps it, so marks put in a link's address, or that
 * break a link or code, are refused.
 */
export function inlineShape(line: string): string {
  return shapeOf(parseInline(line));
}

function shapeOf(nodes: Inline[]): string {
  return nodes.map((node) => {
    switch (node.kind) {
      case 'text': return node.text;
      case 'delimiter': return node.char.repeat(node.count);
      case 'code': return `\u0001code\u0002${node.text}\u0001`;
      case 'em':
      case 'strong': return shapeOf(node.children);
      case 'label': return `\u0001label\u0002${shapeOf(node.children)}\u0001`;
      case 'link': return `\u0001link\u0002${node.href}\u0002${shapeOf(node.children)}\u0001`;
    }
  }).join('');
}

// One line's inline Markdown (bold, italic, code, links), as a template.
export function renderInline(line: string): Nutin.Template {
  return renderNodes(parseInline(line));
}

// Lines joined by line breaks: kept as typed under `white-space: pre-wrap`, never across emphasis.
function renderLines(lines: Lines): Nutin.Template {
  return html`${nutinFor(lines, (line, index) => html`${nutinIf(index > 0, '\n')}${renderInline(line)}`)}`;
}

function renderBlock(block: Block): Nutin.Template {
  switch (block.kind) {
    case 'gap': return html`<div class="markdown__gap"></div>`;
    case 'rule': return html`<hr>`;
    case 'table': return renderTable(block);
    case 'paragraph': return html`<p>${renderLines(block.lines)}</p>`;
    case 'quote': return html`<blockquote>${renderLines(block.lines)}</blockquote>`;
    case 'code': return html`<pre><code>${block.lines.join('\n')}</code></pre>`;
    case 'heading':
      return html`${nutinIf(block.level === 3, () => html`<h3>${renderInline(block.text)}</h3>`)
        .nutinElse(() => nutinIf(block.level === 4, () => html`<h4>${renderInline(block.text)}</h4>`)
          .nutinElse(() => html`<h5>${renderInline(block.text)}</h5>`))}`;
    case 'list': {
      const items = nutinFor(block.items, (item) => html`<li>${renderLines(item.lines)}</li>`);
      return html`${nutinIf(block.ordered, () => html`<ol start="${block.start}">${items}</ol>`).nutinElse(() => html`<ul>${items}</ul>`)}`;
    }
  }
}

// A table in a wrapper that scrolls sideways when it's too wide for the panel (see fitScrollers in
// lib/dom.ts); its cells aligned by class, never by style.
function renderTable({ align, header, rows }: Extract<Block, { kind: 'table' }>): Nutin.Template {
  const cells = (row: Lines, head: boolean) => nutinFor(row, (cell, column) => nutinIf(head, () => html`<th scope="col" class="markdown__cell--${align[column]}">${renderInline(cell)}</th>`)
    .nutinElse(() => html`<td class="markdown__cell--${align[column]}">${renderInline(cell)}</td>`));
  return html`<div class="markdown__table"><table><thead><tr>${cells(header, true)}</tr></thead>${nutinIf(rows.length > 0, () => html`<tbody>${nutinFor(rows, (row) => html`<tr>${cells(row, false)}</tr>`)}</tbody>`)}</table></div>`;
}

/**
 * A note's text as rendered Markdown: its blocks, with no whitespace between them, for a
 * container with `white-space: pre-wrap` (the `markdown` class) that keeps each line as typed.
 */
export function renderMarkdown(text: string): Nutin.Template {
  return html`${nutinFor(parseBlocks(text), (block) => renderBlock(block))}`;
}

// A note's first line with content, without its block marker ("# ", "- ", "> "): a line of code
// is marked as such, a table gives its header's cells, separators are skipped.
function summaryLine(text: string): { line: string; code: boolean } | { cells: Lines } | null {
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

// What a folded note shows: its first line with content, its inline Markdown rendered (see summaryLine).
export function renderSummary(text: string): Nutin.Template {
  const summary = summaryLine(text);
  if (!summary) return '';
  if ('cells' in summary) return html`${nutinFor(summary.cells, (cell, column) => html`${nutinIf(column > 0, ' · ')}${renderInline(cell)}`)}`;
  return summary.code ? html`<code>${summary.line}</code>` : renderInline(summary.line);
}

// The same line as plain text, for labels (see stripMarkdown).
export function summaryText(text: string): string {
  const summary = summaryLine(text);
  if (!summary) return '';
  if ('cells' in summary) return summary.cells.map((cell) => plainNodes(parseInline(cell))).join(' · ');
  return summary.code ? summary.line : plainNodes(parseInline(summary.line));
}

/**
 * The text as it reads once rendered, for plain-text uses (labels, copy, .txt): no emphasis or
 * code marks, no "#" or ">", links as "text (url)" (or their text alone, see tokenize), separators
 * as "---", tables with their columns lined up. List markers stay ("- ", "2. "), and
 * an item's continuation lines are indented by 2 spaces; code keeps its lines, without fences.
 */
export function stripMarkdown(text: string): string {
  const plain = (line: string): string => plainNodes(parseInline(line));
  return parseBlocks(text).flatMap((block) => {
    switch (block.kind) {
      case 'gap': return [''];
      case 'rule': return ['---'];
      case 'table': return plainTable(block, plain);
      case 'code': return block.lines;
      case 'heading': return [plain(block.text)];
      case 'list': return block.items.flatMap((item) => item.lines.map((line, index) => (index === 0 ? `${item.marker} ${plain(line)}` : `  ${plain(line)}`)));
      default: return block.lines.map(plain);
    }
  }).join('\n');
}

// A table as plain text: still a pipe table, its columns padded to line up in a monospace font.
function plainTable({ align, header, rows }: Extract<Block, { kind: 'table' }>, plain: (line: string) => string): Lines {
  const text = (row: Lines): Lines => row.map((cell) => plain(cell).replace(/\|/g, '\\|'));
  const head = text(header);
  const body = rows.map(text);
  const widths = head.map((cell, column) => Math.max(3, cell.length, ...body.map((row) => (row[column] as string).length)));
  const line = (row: Lines): string => `| ${row.map((cell, column) => cell.padEnd(widths[column] as number)).join(' | ')} |`;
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
    case 'list': return block.items.flatMap(({ marker, lines }) => {
      const indent = ' '.repeat(marker.length + 1);
      return hardBreaks(lines.map((line, index) => (index === 0 ? line : unblock(line))))
        .map((line, index) => (index === 0 ? `${marker} ${line}` : `${indent}${line}`));
    });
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

function portableTable({ align, header, rows }: Extract<Block, { kind: 'table' }>): Lines {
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
