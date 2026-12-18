import { html, nutinFor, translate, translateHtml, type SafeHtml } from '../../../core/index.js';
import { formatShortcut } from '../../lib/format-keys.js';
import { markdownCheatSheet } from '../../lib/markdown-help.js';
import { altModifierKey, modifierKey } from '../../lib/platform.js';

// A help question: its summary, then its paragraphs: a message each, or markup of its own.
interface IHelpTopic {
  summary: Nutin.MessageKey;
  paragraphs: (Nutin.MessageKey | ((browser: BrowserName) => Nutin.Template))[];
}

// Settings' "Help", in order.
const HELP_TOPICS: IHelpTopic[] = [
  {
    summary: 'help_basics',
    paragraphs: ['help_basics_tabs', 'help_basics_edit', 'help_basics_fold', 'help_basics_scope', 'help_basics_copy', 'help_basics_download'],
  },
  {
    summary: 'help_markdown',
    paragraphs: [
      'help_markdown_text',
      () => html`<p>${translate('help_markdown_toolbar', formatShortcut('bold'), formatShortcut('italic'), formatShortcut('bullets'), formatShortcut('numbers'))}</p>`,
      () => markdownCheatSheet(),
    ],
  },
  { summary: 'help_count', paragraphs: ['help_count_text'] },
  { summary: 'help_search', paragraphs: ['help_search_text'] },
  {
    summary: 'help_due',
    paragraphs: ['help_due_set', 'help_due_icon', 'help_due_find', 'help_due_checklists', 'help_due_reminder', 'help_due_calendar'],
  },
  {
    summary: 'help_checklists',
    paragraphs: ['help_checklists_write', 'help_checklists_check', 'help_checklists_move', 'help_checklists_convert', 'help_checklists_empty'],
  },
  { summary: 'help_reorder', paragraphs: ['help_reorder_how', 'help_reorder_order'] },
  { summary: 'help_find', paragraphs: ['help_find_pages', 'help_find_sites'] },
  { summary: 'help_undo', paragraphs: ['help_undo_toast', 'help_undo_settings', 'help_undo_everything'] },
  { summary: 'help_drafts', paragraphs: ['help_drafts_text'] },
  {
    summary: 'help_sync',
    paragraphs: [(browser) => html`<p>${translate('help_sync_quota', browser === 'firefox' ? 'Firefox' : 'Chrome')}</p>`, 'help_sync_local'],
  },
  { summary: 'help_unavailable', paragraphs: ['help_unavailable_text'] },
  { summary: 'help_shortcuts', paragraphs: [() => html`<p>${translateHtml('help_shortcuts_text', modifierKey(), altModifierKey())}</p>`] },
];

// Every help question, folded (<details>).
export function helpTopics(browser: BrowserName): SafeHtml {
  return html`${nutinFor(HELP_TOPICS, ({ summary, paragraphs }) => html`
    <details class="settings-panel__subsection">
      <summary>${translate(summary)}</summary>
      ${nutinFor(paragraphs, (paragraph) => (typeof paragraph === 'string' ? html`<p>${translate(paragraph)}</p>` : paragraph(browser)))}
    </details>`)}`;
}
