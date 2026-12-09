import {
  html,
  // @ts-ignore : function used in HTML template
  nutinIf,
  // @ts-ignore : function used in HTML template
  raw,
} from '../../../core/index.js';
import { runAction } from '../../lib/actions.js';
import { failureMessage } from '../../lib/errors.js';
import { applyRequestedFocus, renderKeepingFocus } from '../../lib/focus.js';
import { translate } from '../../lib/i18n.js';
import type { MessageKey } from '../../lib/message-keys.js';
import { activeTabService } from '../../services/active-tab/active-tab.service.js';
import { notifierService } from '../../services/notifier/notifier.service.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { AppComponent } from '../base/app-component.js';
import { SiteRowComponent, type ISiteRowOptions } from '../site-row/site-row.component.js';

export interface ISiteManagerOptions {
  // "Back to settings".
  onBack: () => void;
}

interface ISiteManagerView {
  loading: boolean;
  empty: boolean;
  orders: { value: SitesOrder; label: string; selected: boolean }[];
}

// @ts-ignore : variable(s) used in HTML template
const templateFn = ({ loading, empty, orders }: ISiteManagerView) => html`__TEMPLATE_PLACEHOLDER__`;

// Where the focus goes when this page opens.
export const SITE_MANAGER_TITLE = '#site-manager-title';
const ORDER_SELECT = '.site-manager__select';

const ORDERS: { value: SitesOrder; label: MessageKey }[] = [
  { value: 'recent', label: 'site_order_recent' },
  { value: 'oldest', label: 'site_order_oldest' },
  { value: 'az', label: 'site_order_az' },
  { value: 'za', label: 'site_order_za' },
];

const COMPARE: Record<SitesOrder, (a: ISiteSummary, b: ISiteSummary) => number> = {
  recent: (a, b) => b.lastEdited - a.lastEdited || a.site.localeCompare(b.site),
  oldest: (a, b) => a.lastEdited - b.lastEdited || a.site.localeCompare(b.site),
  az: (a, b) => a.site.localeCompare(b.site),
  za: (a, b) => b.site.localeCompare(a.site),
};

// Controls rebuilt on every render (the order changing, the list reloading) whose focus is kept.
const FOCUSABLE = [ORDER_SELECT, '.site-manager__back'];

/**
 * Settings' "Manage by site" page: every site with notes or to-dos (its pages' included), in the
 * order picked (a setting), each opening its home page, with a "⋯" menu (opening it in a new tab,
 * moving it all to the active tab's site or page, deleting a kind) and a "Delete all" (see
 * SiteRowComponent). Follows every change, here or in
 * another window; the rows are kept across those reloads.
 */
export class SiteManagerComponent extends AppComponent<HTMLElement, ISiteManagerView> {
  private _sites: ISiteSummary[] | null = null;
  private _order: SitesOrder = settingsService.sitesOrder;
  private _onBack: () => void;
  private _rowOptions: ISiteRowOptions = { currentSite: activeTabService.keys?.site ?? null, lastFocus: ORDER_SELECT };
  private _loadId = 0;

  constructor(mountTarget: HTMLElement, { onBack }: ISiteManagerOptions) {
    super({ templateFn, mountTarget, config: { loading: true, empty: false, orders: [] } });
    this._onBack = onBack;
    this.config = this.view();
    this.listen('scope-content-changed', () => void this.load());
    this.listen('storage-area-changed', () => void this.load());
    // Another tab or page: new row options rebuild the rows, "(current)" moving with it.
    this.listen('active-scope-changed', ({ keys }) => {
      const currentSite = keys?.site ?? null;
      if (currentSite === this._rowOptions.currentSite) return;
      this._rowOptions = { ...this._rowOptions, currentSite };
      this.refresh();
    });
    void this.load();
  }

  public override registerChildren(): Nutin.ComponentConfig[] {
    return this.createCatalogComponents({
      items: [...(this._sites ?? [])].sort(COMPARE[this._order]),
      selector: 'sites',
      elementName: 'site',
      elementTag: 'li',
      component: SiteRowComponent,
      props: this._rowOptions,
      keepBy: (site: ISiteSummary) => site.site,
    });
  }

  protected override onAfterRender(): void {
    super.onAfterRender();
    applyRequestedFocus(this.element);
  }

  private async load(): Promise<void> {
    const loadId = ++this._loadId;
    let sites: ISiteSummary[];
    try {
      sites = await scopeStoreService.listSites();
    } catch (error) {
      if (loadId !== this._loadId) return;
      notifierService.error(failureMessage(translate('error_list_sites'), error));
      // What was shown stays, or an empty list rather than a spinner left turning.
      sites = this._sites ?? [];
    }
    if (loadId !== this._loadId) return;
    this._sites = sites;
    this.refresh();
  }

  // @ts-ignore : function used in HTML template
  private async _setOrder(select: HTMLSelectElement): Promise<void> {
    const order = ORDERS.find(({ value }) => value === select.value)?.value;
    if (!order || order === this._order) return;
    this._order = order;
    this.refresh();
    await runAction(translate('error_save_setting'), () => settingsService.setSitesOrder(order));
  }

  // @ts-ignore : function used in HTML template
  private _back(): void {
    this._onBack();
  }

  private view(): ISiteManagerView {
    return {
      loading: this._sites === null,
      empty: this._sites?.length === 0,
      orders: ORDERS.map(({ value, label }) => ({ value, label: translate(label), selected: value === this._order })),
    };
  }

  // Re-renders, keeping the focus on the order or "Back" if one had it (the rows keep theirs).
  private refresh(): void {
    renderKeepingFocus(this.element, FOCUSABLE, () => this.rerender(this.view()));
  }
}

