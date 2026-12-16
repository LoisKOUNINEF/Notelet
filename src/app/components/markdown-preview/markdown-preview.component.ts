import {
  Component,
  html,
  // @ts-ignore : function used in HTML template
  nutinIf,
  // @ts-ignore : function used in HTML template
  translate,
} from '../../../core/index.js';
// @ts-ignore : function used in HTML template
import { renderMarkdown } from '../../lib/markdown.js';

interface IMarkdownPreviewView {
  text: string;
}

// @ts-ignore : variable(s) used in HTML template
const templateFn = ({ text }: IMarkdownPreviewView) => html`__TEMPLATE_PLACEHOLDER__`;

/**
 * A note's text as it will show once added or saved, in place of its field (the formatting
 * toolbar's Preview button). Hidden until shown; its placeholder gives it its id, role and name.
 */
export class MarkdownPreviewComponent extends Component<HTMLElement, IMarkdownPreviewView> {
  constructor(mountTarget: HTMLElement) {
    super({ templateFn, mountTarget, props: { className: 'markdown-preview markdown' }, config: { text: '' } });
  }

  // At least as tall as the field it stands in for, so the panel doesn't jump.
  public show(text: string, minHeight: number): void {
    this.config.text = text.trim();
    this.render();
    this.element.style.minHeight = minHeight > 0 ? `${minHeight}px` : '';
    this.element.hidden = false;
  }

  public hide(): void {
    this.element.hidden = true;
  }
}
