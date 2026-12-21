import { html, nutinFor, nutinIf } from '../../core/index.js';
import { parseBlocks, parseInline, summaryOf, type Block, type Inline, type Lines, type TableBlock } from './markdown-parse.js';

// The notes' Markdown as templates (see markdown-parse.ts for its rules): everything through
// html``, so text is escaped, and nothing goes through raw().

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
function renderTable({ align, header, rows }: TableBlock): Nutin.Template {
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

// What a folded note shows: its first line with content, its inline Markdown rendered (see summaryOf).
export function renderSummary(text: string): Nutin.Template {
  const summary = summaryOf(text);
  if (!summary) return '';
  if ('cells' in summary) return html`${nutinFor(summary.cells, (cell, column) => html`${nutinIf(column > 0, ' · ')}${renderInline(cell)}`)}`;
  return summary.code ? html`<code>${summary.line}</code>` : renderInline(summary.line);
}
