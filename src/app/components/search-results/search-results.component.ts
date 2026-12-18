import {
  Component,
  html,
  nutinFor,
  nutinIf,
  translate,
} from '../../../core/index.js';
import type { ITextPart } from '../../lib/search.js';
import type { ISearchResultsView } from '../../lib/search-view.js';

export interface ISearchResultsOptions {
  // `background`: Ctrl/⌘+click or a middle click, for a new tab behind this one.
  onOpen: (index: number, background: boolean) => void;
  // "Show more" and "Search wider": only shown when the view offers them (`more`, `wider`).
  onMore?: () => void;
  onWider?: () => void;
}

interface ISearchResultsConfig {
  view: ISearchResultsView;
}

const templateFn = ({ view }: ISearchResultsConfig) => html`__TEMPLATE_PLACEHOLDER__`;

// A text's parts, the matches in <mark>: all of it escaped by `html`.
const marked = (parts: ITextPart[]): Nutin.Template =>
  html`${nutinFor(parts, (part) => (part.match ? html`<mark>${part.text}</mark>` : part.text))}`;

export const SEARCH_RESULT = '.search-results__result';

/**
 * The search screen's results, or the message in their place. Rendered on its own on each search
 * (show), so the field and filters above keep their focus and caret. Its clicks go to the panel.
 */
export class SearchResultsComponent extends Component<HTMLElement, ISearchResultsConfig> {
  private readonly _options: ISearchResultsOptions;

  constructor(mountTarget: HTMLElement, view: ISearchResultsView, options: ISearchResultsOptions) {
    super({ templateFn, mountTarget, props: { className: 'search-results' }, config: { view } });
    this._options = options;
  }

  public show(view: ISearchResultsView): void {
    this.config = { view };
    this.render();
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    // A middle click (no "click" event): the page in a new tab, as a Ctrl/⌘+click.
    const onAuxClick = (event: Event): void => {
      const button = (event.target as Element).closest<HTMLElement>(SEARCH_RESULT);
      if (!button || (event as MouseEvent).button !== 1) return;
      event.preventDefault();
      this._options.onOpen(Number(button.dataset.index), true);
    };
    this.element.addEventListener('auxclick', onAuxClick);
    this.eventListeners.push([this.element, 'auxclick', onAuxClick]);
  }

  protected _open(index: string, event: MouseEvent): void {
    this._options.onOpen(Number(index), event.ctrlKey || event.metaKey);
  }

  protected _more(): void {
    this._options.onMore?.();
  }

  protected _wider(): void {
    this._options.onWider?.();
  }
}
