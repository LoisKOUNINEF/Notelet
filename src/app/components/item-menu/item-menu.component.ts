import {
  Component,
  html,
  nutinFor,
  nutinIf,
  raw,
  translate,
} from '../../../core/index.js';
import { delegateActions, removeOverlays } from '../../lib/overlays.js';

export interface IMenuAction<A extends string> {
  value: A;
  label: string;
  // Shown and read out, but skipped by the arrow keys and inert (aria-disabled, like the settings' buttons).
  disabled?: boolean;
}

export interface IItemMenuConfig<A extends string> {
  // The item's id prefix (`note-<id>`): the trigger is `<id>-more`, the menu `<id>-menu`.
  id: string;
  // How the trigger names its item ("More actions for: <name>", item_menu_label).
  name: string;
  actions: IMenuAction<A>[];
  onAction: (action: A) => void;
  // Added to the "⋯" button's classes, for a parent to find it again after a render.
  triggerClass?: string;
}

interface IItemMenuView {
  id: string;
  name: string;
  actions: IMenuAction<string>[];
  triggerClass: string;
}

const templateFn = ({ id, name, actions, triggerClass }: IItemMenuView) => html`__TEMPLATE_PLACEHOLDER__`;

/**
 * A note's or a to-do's "⋯" button and the menu it opens. The menu is an a11y-elements overlay,
 * which moves itself to <body>: this component removes it on every render and when destroyed, and
 * delegates its clicks (see lib/overlays.ts).
 */
export class ItemMenuComponent<A extends string> extends Component<HTMLElement, IItemMenuView> {
  private readonly _id: string;
  private _actions: A[];
  private readonly _onAction: (action: A) => void;

  constructor(mountTarget: HTMLElement, { id, name, actions, onAction, triggerClass = '' }: IItemMenuConfig<A>) {
    super({ templateFn, mountTarget, tagName: 'span', props: { className: 'item-menu' }, config: { id, name, actions, triggerClass } });
    this._id = id;
    this._actions = enabled(actions);
    this._onAction = onAction;
  }

  // Other actions than shown (the to-do list's checklists came or went): rendered again, the focus
  // kept on the trigger. Nothing happens when they're the same.
  public setActions(actions: IMenuAction<A>[]): void {
    const same = actions.length === this.config.actions.length
      && actions.every((action, i) => action.value === this.config.actions[i]?.value && action.label === this.config.actions[i]?.label && !!action.disabled === !!this.config.actions[i]?.disabled);
    if (same || this.isDestroyed) return;
    const trigger = this.element.querySelector('.item-menu__trigger');
    const focused = !!trigger && trigger === document.activeElement;
    this._actions = enabled(actions);
    this.config = { ...this.config, actions };
    this.render();
    if (focused) this.element.querySelector<HTMLElement>('.item-menu__trigger')?.focus();
  }

  protected override onBeforeRender(): void {
    removeOverlays(this.element, '.item-menu__overlays');
    super.onBeforeRender();
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    const menu = delegateActions(`${this._id}-menu`, (action) => {
      const picked = this._actions.find((value) => value === action);
      if (picked) this._onAction(picked);
    });
    if (menu) this.eventListeners.push(menu);
  }

  protected override onBeforeDestroy(): void {
    removeOverlays(this.element, '.item-menu__overlays');
    super.onBeforeDestroy();
  }
}

// The actions that do something when picked: a disabled one doesn't.
function enabled<A extends string>(actions: IMenuAction<A>[]): A[] {
  return actions.filter((action) => !action.disabled).map((action) => action.value);
}
