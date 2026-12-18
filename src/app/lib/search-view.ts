import { translate } from '../../core/index.js';
import { formatTimeAgo } from './pipes.js';
import { hostLabelOf, pageLabelOf } from './scope-keys.js';
import { excerpt, highlight, type ISearchEntry, type ISearchGroup, type ISearchOutcome, type ITextPart } from './search.js';
import { dueTooltip } from './todo-due.js';

// How search results are shown (SearchResultsComponent), for the search and the calendar alike.

// One result as shown: its parts, the matches marked.
export interface ISearchResultView {
  // Its place in the panel's flat list of shown results (see SearchPanelComponent).
  index: number;
  title: ITextPart[];
  meta: string;
  excerpt: ITextPart[] | null;
}

export interface ISearchResultsView {
  // 'message': a prompt or "No matches." (with "Search wider"); empty with no kind picked (the
  // field's label asks for one).
  state: 'message' | 'results';
  message: string;
  // The "Search wider" button's label, or null when there's nothing wider.
  wider: string | null;
  count: string;
  groups: { heading: string; results: ISearchResultView[] }[];
  more: boolean;
}

/**
 * The outcome's groups as shown, the matches of `words` marked, and the entries in the order shown:
 * what a result's index points to.
 */
export function resultGroups(outcome: ISearchOutcome, words: string[], now: Timestamp): { shown: ISearchEntry[]; groups: ISearchResultsView['groups'] } {
  const shown: ISearchEntry[] = [];
  const groups = outcome.groups.map((group) => ({
    heading: groupHeading(group),
    results: group.results.map(({ entry }) => {
      const cut = excerpt(entry, words);
      shown.push(entry);
      return {
        index: shown.length - 1,
        title: highlight(entry.title, words),
        meta: resultMeta(entry, now),
        excerpt: cut ? highlight(cut, words) : null,
      };
    }),
  }));
  return { shown, groups };
}

// "This page", "This site", another page of the site, or another site's page or site.
export function groupHeading({ scope, key, rank }: ISearchGroup): string {
  if (rank === 0) return translate('search_group_page');
  if (rank === 1) return translate('search_group_site');
  if (scope === 'site') return translate('search_group_other_site', key);
  // Another page: with its host when it's on another site.
  return rank === 2 ? pageLabelOf(key) : `${hostLabelOf(key)}${pageLabelOf(key)}`;
}

// "To-do · 2 days ago", and an open to-do's due date: "To-do · 2 days ago · Due tomorrow".
export function resultMeta({ kind, checklist, done, due, item }: ISearchEntry, now: Timestamp): string {
  const name = translate(kind === 'notes' ? 'search_result_note' : checklist ? 'search_result_checklist' : 'search_result_todo');
  const age = formatTimeAgo(item.updatedAt);
  if (done) return translate('search_result_meta_done', name, age);
  return due ? translate('search_result_meta_due', name, age, dueTooltip(due, now)) : translate('search_result_meta', name, age);
}

const FLASH = 'item-revealed';
const FLASH_TIME = 2000;
// Each highlighted element's timer: a new flash restarts it, so the first one can't cut it short.
const flashTimers = new WeakMap<Element, number>();

// Highlights the element `selector` finds for a moment (a search result's card, once shown in its list): a
// class, removed after 2 s (see _styles.scss: no fade under reduced motion).
export function flashItem(selector: string): void {
  const element = document.querySelector(selector);
  if (!element) return;
  window.clearTimeout(flashTimers.get(element));
  element.classList.add(FLASH);
  flashTimers.set(element, window.setTimeout(() => {
    element.classList.remove(FLASH);
    flashTimers.delete(element);
  }, FLASH_TIME));
}
