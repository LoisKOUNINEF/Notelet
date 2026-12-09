import {
  html,
  nutinFor,
} from '../../core/index.js';
import { translate } from './i18n.js';
import { renderInline, renderMarkdown } from './markdown.js';

// One row of the cheat sheet: what to type, and how it shows (rendered by the notes' own renderer,
// so the two can't disagree). A heading shows as styled text: a real one would join the panel's
// headings.
function rows(): { syntax: string; result: Nutin.Template }[] {
  const examples: [string, boolean][] = [
    [`**${translate('markdown_example_bold')}**`, false],
    [`*${translate('markdown_example_italic')}*`, false],
    [`\`${translate('markdown_example_code')}\``, false],
    [`[${translate('markdown_example_link')}](https://example.com)`, false],
    [`# ${translate('markdown_example_heading')}`, true],
    [`- ${translate('markdown_example_bullet')}`, false],
    [`1. ${translate('markdown_example_numbered')}`, false],
    [`> ${translate('markdown_example_quote')}`, false],
    ['---', false],
    [`\\*${translate('markdown_example_escaped')}\\*`, false],
  ];
  return examples.map(([syntax, heading]) => ({
    syntax,
    result: heading ? html`<span class="markdown-help__heading">${renderInline(syntax.slice(2))}</span>` : renderMarkdown(syntax),
  }));
}

// The Markdown notes understand, as what to type beside how it shows.
export function markdownCheatSheet(): Nutin.Template {
  return html`<dl class="markdown-help">${nutinFor(rows(), (row) => html`<div class="markdown-help__row"><dt><code>${row.syntax}</code></dt><dd class="markdown">${row.result}</dd></div>`)}</dl>`;
}

/**
 * Shows or hides the cheat sheet a "Formatting" toggle (`aria-controls`) controls, patched in
 * place: a render would lose what's typed in the field beside it.
 */
export function toggleCheatSheet(toggle: HTMLElement): void {
  const sheet = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
  if (!sheet) return;
  const open = sheet.hidden;
  sheet.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
}
