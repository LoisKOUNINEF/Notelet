import {
  html,
  nutinIf,
  plural,
  raw,
  translate,
  translateHtml,
} from '../../../core/index.js';
import { AGES, DEFAULT_AGE, ageOption, cutoff, isAge, type Age } from '../../lib/ages.js';
import { countsOfItems, countsOfKeyed, countsText, countsTotal, type ICounts } from '../../lib/counts.js';
import { runAction } from '../../lib/ui/actions.js';
import type { StoredItemsSource } from '../../lib/ui/stored-items.js';
import { confirmService } from '../../services/confirm/confirm.service.js';
import { notifierService } from '../../services/notifier/notifier.service.js';
import { scopeStoreService } from '../../services/scope-store/scope-store.service.js';
import { settingsService } from '../../services/settings/settings.service.js';
import { DataSectionComponent } from '../base/data-section.js';

interface IDeleteDataView {
  ages: { value: Age; label: string; selected: boolean }[];
  // What each would delete, shown in its button's tooltip.
  olderText: string;
  allText: string;
  // Nothing to delete: the button is aria-disabled (still focusable), its tooltip says why.
  olderNothing: string | null;
  allNothing: string | null;
  // Counting, or the notes moving between storage areas: the buttons are disabled.
  disabled: boolean;
  // The notes moving between storage areas: the age can't be picked either.
  busy: boolean;
}

const templateFn = ({ ages, olderText, allText, olderNothing, allNothing, disabled, busy }: IDeleteDataView) => html`__TEMPLATE_PLACEHOLDER__`;

/**
 * Settings' "Delete everything" section: "Delete all older than <age>", then "Delete all notes
 * and to-dos". Both say how many notes and to-dos they'd delete, on every page and site, and are
 * disabled when that's none. Counts follow every change (here or in another window).
 */
export class DeleteDataComponent extends DataSectionComponent<IDeleteDataView> {
  private _age: Age = DEFAULT_AGE;

  constructor(mountTarget: HTMLElement, source: StoredItemsSource) {
    super(mountTarget, templateFn, DeleteDataComponent.emptyView(), source, {
      overlays: '.delete-data__overlays',
      focusable: ['.delete-data__select', '.delete-data__older-button', '.delete-data__all-button'],
    });
    this.config = this.view();
    // An item can cross the cutoff while Settings stays open. Only re-rendered when what the
    // "older than" button says changed: a re-render rebuilds the <select>, which would close its
    // popup if it's open.
    this.listen('minute-tick', () => {
      const { olderText, olderNothing } = this.view();
      if (olderText !== this.config.olderText || olderNothing !== this.config.olderNothing) this.refresh();
    });
  }

  private static emptyView(): IDeleteDataView {
    return { ages: [], olderText: '', allText: '', olderNothing: null, allNothing: null, disabled: true, busy: false };
  }

  protected _setAge(select: HTMLSelectElement): void {
    if (!isAge(select.value) || select.value === this._age) return;
    this._age = select.value;
    this.refresh();
  }

  protected async _deleteOlder(): Promise<void> {
    if (this.config.olderNothing) return;
    const age = ageOption(this._age);
    const old = this.oldCounts();
    const confirmed = await confirmService.ask({
      title: translate('delete_older_title', translate(age.label)),
      message: old
        ? plural('delete_older_message', countsTotal(old), countsText(old), translate(age.since))
        : translate('delete_older_message_unknown', translate(age.since)),
      confirmLabel: translate('button_delete'),
    });
    if (!confirmed) return;

    // From the moment it's confirmed: the popup may have stayed open a while.
    const removed = await runAction(translate('error_delete_older'), () => scopeStoreService.removeOlderThan(cutoff(this._age, Date.now())));
    if (!removed) return;
    const counts = countsOfKeyed(removed);
    if (countsTotal(counts) === 0) {
      notifierService.info(translate('toast_older_nothing', translate(age.label)));
      return;
    }
    notifierService.undoable(plural('toast_older_deleted', countsTotal(counts), countsText(counts)), () => scopeStoreService.restoreRemoved(removed), translate('error_restore_them'));
  }

  protected async _deleteEverything(): Promise<void> {
    if (this.config.allNothing) return;
    const all = this.allCounts();
    const message = all ? plural('delete_everything_message', countsTotal(all), countsText(all)) : translate('delete_everything_message_unknown');
    const synced = settingsService.storageArea === 'sync';
    const confirmed = await confirmService.ask({
      title: translate('delete_everything_title'),
      message: synced ? translate('toast_two_sentences', message, translate('delete_everything_synced')) : message,
      warning: translate('delete_everything_warning'),
      confirmLabel: translate('button_delete_everything_confirm'),
    });
    if (!confirmed) return;

    const cleared = await runAction(translate('error_delete_everything'), async () => {
      await scopeStoreService.clearEverything();
      return true;
    });
    if (cleared) notifierService.success(translate('toast_everything_deleted'));
  }

  // Null when unknown (still loading, or the load failed).
  private allCounts(): ICounts | null {
    const { items } = this.stored;
    return items ? countsOfItems(items) : null;
  }

  private oldCounts(): ICounts | null {
    const { items } = this.stored;
    if (!items) return null;
    const before = cutoff(this._age, Date.now());
    return countsOfItems(items.filter(({ item }) => item.updatedAt < before));
  }

  protected view(): IDeleteDataView {
    const { loading, blocked } = this.stored;
    const age = ageOption(this._age);
    const all = this.allCounts();
    const old = this.oldCounts();
    const none = (c: ICounts | null) => !!c && c.notes + c.todos === 0;
    // Nothing to say while counting (the buttons are disabled), or after a failed count.
    const known = (c: ICounts | null, text: (c: ICounts) => string) => (!loading && c ? text(c) : '');
    return {
      ages: AGES.map(({ value, label }) => ({ value, label: translate(label), selected: value === this._age })),
      olderText: known(old, (c) => (none(c) ? '' : plural('delete_older_tooltip', countsTotal(c), countsText(c), translate(age.since)))),
      allText: known(all, (c) => (none(c) ? '' : plural('delete_everything_message', countsTotal(c), countsText(c)))),
      olderNothing: !loading && none(old) ? translate('delete_older_nothing', translate(age.label)) : null,
      allNothing: !loading && none(all) ? translate('delete_everything_nothing') : null,
      disabled: blocked || loading,
      busy: blocked,
    };
  }
}
