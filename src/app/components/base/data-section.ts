import { renderKeepingFocus } from '../../lib/focus.js';
import { removeOverlays } from '../../lib/overlays.js';
import type { IStoredState, StoredItemsSource } from '../../lib/ui/stored-items.js';
import { AppComponent } from './app-component.js';

export interface IDataSectionParts {
  // The "nothing yet" tooltips: overlays on <body> (see lib/overlays.ts).
  overlays: string;
  // The controls whose focus survives a re-render, in fallback order.
  focusable: string[];
}

/**
 * A Settings section acting on every stored note and to-do: Backup, Delete, Copy and download.
 * It follows what's stored through Settings' StoredItemsSource; its own task (an export, a download) runs once at a
 * time, the buttons disabled meanwhile (work). Each render keeps the focus on the control that had it.
 */
export abstract class DataSectionComponent<V> extends AppComponent<HTMLElement, V> {
  protected stored: IStoredState;
  private readonly _parts: IDataSectionParts;
  private readonly _unsubscribe: () => void;
  private _working = false;

  constructor(mountTarget: HTMLElement, templateFn: (view: V) => Nutin.Template, empty: V, source: StoredItemsSource, parts: IDataSectionParts) {
    super({ templateFn, mountTarget, config: empty });
    this.stored = source.state;
    this._parts = parts;
    this._unsubscribe = source.subscribe((stored) => {
      this.stored = stored;
      this.refresh();
    });
  }

  protected override onBeforeRender(): void {
    removeOverlays(this.element, this._parts.overlays);
    super.onBeforeRender();
  }

  protected override onBeforeDestroy(): void {
    this._unsubscribe();
    removeOverlays(this.element, this._parts.overlays);
    super.onBeforeDestroy();
  }

  // Its own task running, or the notes moving.
  protected get busy(): boolean {
    return this._working || this.stored.blocked;
  }

  // None stored (known): the buttons are aria-disabled, their tooltips say why.
  protected get nothingStored(): boolean {
    return this.stored.items?.length === 0;
  }

  protected abstract view(): V;

  protected refresh(): void {
    if (this.isDestroyed) return;
    renderKeepingFocus(this.element, this._parts.focusable, () => this.rerender(this.view()));
  }

  // Runs `task` with the buttons disabled, once at a time.
  protected async work(task: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this._working = true;
    this.refresh();
    try {
      await task();
    } finally {
      this._working = false;
      this.refresh();
    }
  }
}
