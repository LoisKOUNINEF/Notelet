import { html, nutinFor, translate } from '../../core/index.js';
import { renderInline, renderMarkdown } from './markdown-render.js';

// One example of the cheat sheet: what to type, and for a heading, its text alone.
interface IExample {
  syntax: string;
  heading?: string;
}

function examples(): IExample[] {
  const heading = translate('markdown_example_heading');
  return [
    { syntax: `**${translate('markdown_example_bold')}**` },
    { syntax: `*${translate('markdown_example_italic')}*` },
    { syntax: `\`${translate('markdown_example_code')}\`` },
    { syntax: `[${translate('markdown_example_link')}](https://example.com)` },
    { syntax: `# ${heading}`, heading },
    { syntax: `- ${translate('markdown_example_bullet')}` },
    { syntax: `1. ${translate('markdown_example_numbered')}` },
    { syntax: `> ${translate('markdown_example_quote')}` },
    { syntax: '---' },
    { syntax: `\\*${translate('markdown_example_escaped')}\\*` },
  ];
}

// How an example shows, rendered by the notes' own renderer, so the two can't disagree. A heading
// shows as styled text: a real one would join the panel's headings.
function resultOf({ syntax, heading }: IExample): Nutin.Template {
  return heading === undefined ? renderMarkdown(syntax) : html`<span class="markdown-help__heading">${renderInline(heading)}</span>`;
}

// The Markdown notes understand, as what to type beside how it shows.
export function markdownCheatSheet(): Nutin.Template {
  return html`<dl class="markdown-help">${nutinFor(examples(), (example) => html`<div class="markdown-help__row"><dt><code>${example.syntax}</code></dt><dd class="markdown">${resultOf(example)}</dd></div>`)}</dl>`;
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
