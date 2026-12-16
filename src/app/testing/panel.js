// Everything a component test needs from the panel's runtime: a fake `chrome`, the services,
// the pipes, and toasts captured instead of shown.
import { ANNOUNCE_DELAY, LIVE_ANNOUNCER_CLASS } from 'a11y-elements/core';
import { registerPipes, useEventBus } from '#root/dist/src/core/index.js';
import { MockEventBus } from '#root/tools/testin-nutin/mocks/mock-event-bus.js';
import { registerAppPipes } from '#root/dist/src/app/lib/pipes.js';
import { clearRequestedFocus } from '#root/dist/src/app/lib/focus.js';
import { clearDrafts } from '#root/dist/src/app/lib/drafts.js';
import { activeTabService } from '#root/dist/src/app/services/active-tab/active-tab.service.js';
import { scopeStoreService } from '#root/dist/src/app/services/scope-store/scope-store.service.js';
import { notifierService } from '#root/dist/src/app/services/notifier/notifier.service.js';
import { settingsService } from '#root/dist/src/app/services/settings/settings.service.js';
import { installFakeChrome, uninstallFakeChrome } from './fake-chrome.js';

export { KEYS } from './fixtures.js';

let pipesRegistered = false;
let currentBus = null;

export async function startPanel({ url = 'https://example.com/docs', settings, browser } = {}) {
  resetAnnouncer();
  const bus = new MockEventBus();
  useEventBus(bus);
  currentBus = bus;
  const fake = installFakeChrome({ url, browser });
  for (const [name, value] of Object.entries(settings ?? {})) fake.storage.local.data.set(`settings:${name}`, value);
  if (!pipesRegistered) {
    silenceConsole('warn', () => registerPipes());
    registerAppPipes();
    pipesRegistered = true;
  }
  await settingsService.init();
  scopeStoreService.init();
  await activeTabService.init();

  const toasts = [];
  const notify = spyOn(notifierService, '_notify').andCallFake((message, options) => toasts.push({ message, ...options }));

  return {
    bus,
    fake,
    toasts,
    async stop() {
      notify.restore();
      clearRequestedFocus();
      clearDrafts();
      activeTabService.dispose();
      scopeStoreService.dispose();
      settingsService.dispose();
      uninstallFakeChrome();
      document.getElementById('app').innerHTML = '';
      useEventBus(null);
      currentBus = null;
    },
  };
}

// The storage, the store's `scope-content-changed` and the renders it triggers all resolve as promises.
export async function settle() {
  await flushPromises();
  await flushPromises();
}

export function keydown(target, key, options = {}) {
  target.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }));
}

export function typeInto(textarea, text) {
  textarea.value = text;
  textarea.dispatchEvent(new window.Event('input', { bubbles: true }));
}

// A mouse click as a browser sends it: a press, then the click (element.click() alone is a
// keyboard-like click, with no press). `at` gets the press when it's elsewhere (a drag).
export function mouseClick(target, { at = target, button = 0 } = {}) {
  pointer('pointerdown', at, 0, { button });
  target.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button }));
}

// A pointer event as the reorder gestures expect it.
export function pointer(type, target, clientY, extra = {}) {
  const Ctor = window.PointerEvent ?? window.MouseEvent;
  const event = new Ctor(type, { bubbles: true, cancelable: true, clientY, button: 0, pointerId: 1, isPrimary: true, ...extra });
  if (!('pointerId' in event) || event.pointerId === undefined) Object.defineProperty(event, 'pointerId', { value: extra.pointerId ?? 1 });
  if (!('isPrimary' in event) || event.isPrimary === undefined) Object.defineProperty(event, 'isPrimary', { value: extra.isPrimary ?? true });
  target.dispatchEvent(event);
}

export function layOut(selector, height) {
  $$(selector).forEach((el, i) => {
    el.getBoundingClientRect = () => ({ top: i * height, height, bottom: (i + 1) * height, left: 0, right: 300, width: 300 });
  });
}

// Whether useFakeTimers() is in effect (getTimerCount() throws otherwise).
function fakeTimersOn() {
  try {
    getTimerCount();
    return true;
  } catch {
    return false;
  }
}

// a11y-elements' announcer is page-wide and outlives each test: an announcement made under fake
// timers that were swapped before it was spoken would hold every later one back. Removing its
// regions makes it start afresh with new ones. (A region left in an earlier suite's window is
// already taken for gone.)
export function resetAnnouncer() {
  document.querySelectorAll(`.${LIVE_ANNOUNCER_CLASS}`).forEach((region) => region.remove());
}

// What a11y-elements' polite announcer region says, once its delayed update has run: the fake
// clock is advanced when installed, else (real timers) the delay is waited out. A repeated
// message gets an invisible trailing no-break space (so it's read again): left out here.
export async function spoken() {
  if (fakeTimersOn()) advanceTimersByTime(ANNOUNCE_DELAY);
  else await new Promise((resolve) => setTimeout(resolve, ANNOUNCE_DELAY + 20));
  return (document.querySelector(`.${LIVE_ANNOUNCER_CLASS}[aria-live="polite"]`)?.textContent ?? '').replace(/\u00A0$/, '');
}

// How many listeners each app event has on the panel's bus.
export function busListenerCounts() {
  return Object.fromEntries(Object.entries(currentBus.handlers).map(([event, list]) => [event, list.length]).filter(([, count]) => count > 0));
}

// A promise to resolve or reject from outside, e.g. to hold a storage write.
export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
