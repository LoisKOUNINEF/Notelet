// Extension background script: the toolbar action (and, in Chrome, its Alt+Shift+N shortcut)
// toggles the side panel, and its badge counts the to-dos the reminder lists. Chrome runs it as a
// service worker, Firefox as a background script: no state is kept between events.
import { countDue, type IDueCount } from '../app/lib/due-count.js';

// Firefox's sidebar API, which @types/chrome doesn't know.
declare const browser: { sidebarAction: { toggle(): Promise<void> } };

if (chrome.sidePanel) {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((error: unknown) => console.error('Could not set the side panel behavior:', error));
} else {
  // Firefox: toggle() only works from a user action, so it's called right in the click handler.
  chrome.action.onClicked.addListener(() => {
    browser.sidebarAction.toggle().catch((error: unknown) => console.error('Could not toggle the sidebar:', error));
  });
}

// The badge: the open to-dos overdue (and, with "Include to-dos due today", due today), as the
// reminder lists them; none while Settings → Reminders is off. Red with an overdue one, else yellow.
// The settings are the keys settings.service.ts writes, always in the local area.
const SETTINGS = { area: 'settings:storageArea', reminders: 'settings:remindersEnabled', today: 'settings:remindTodayEnabled' };
const MIDNIGHT_ALARM = 'notelet-midnight';
// The light theme's --color-danger and --color-warning: both read with white text.
const OVERDUE_COLOR = '#783024';
const TODAY_COLOR = '#886818';

async function refreshBadge(): Promise<void> {
  try {
    const settings = await chrome.storage.local.get(Object.values(SETTINGS));
    const enabled = settings[SETTINGS.reminders] !== false;
    const area = settings[SETTINGS.area] === 'sync' ? chrome.storage.sync : chrome.storage.local;
    const count = enabled ? countDue(await area.get(null), Date.now(), { today: settings[SETTINGS.today] !== false }) : { overdue: 0, today: 0 };
    await showCount(count);
  } catch (error) {
    // Left as it was: the next change, or midnight, tries again.
    console.error('Could not update the badge:', error);
  }
}

async function showCount({ overdue, today }: IDueCount): Promise<void> {
  const total = overdue + today;
  await chrome.action.setBadgeText({ text: total > 0 ? String(total) : '' });
  if (total > 0) {
    await chrome.action.setBadgeBackgroundColor({ color: overdue > 0 ? OVERDUE_COLOR : TODAY_COLOR });
    await chrome.action.setBadgeTextColor?.({ color: '#ffffff' });
  }
  // The tooltip says what the number is: screen readers read it, not the badge.
  const name = chrome.i18n.getMessage('ext_action_title');
  const parts = [
    overdue > 0 ? plural('badge_overdue', overdue) : '',
    today > 0 ? plural('badge_due_today', today) : '',
  ].filter(Boolean);
  const counts = parts.length === 2 ? chrome.i18n.getMessage('badge_counts_both', parts) : parts[0];
  await chrome.action.setTitle({ title: counts ? chrome.i18n.getMessage('badge_title', [name, counts]) : name });
}

// `<base>_one` or `<base>_other` for `count`, in the browser's language (as core's plural()).
function plural(base: string, count: number): string {
  const form = new Intl.PluralRules(chrome.i18n.getUILanguage()).select(count) === 'one' ? 'one' : 'other';
  return chrome.i18n.getMessage(`${base}_${form}`, [String(count)]);
}

// Today's to-dos become overdue at local midnight: the alarm fires then, and sets the next one.
function armMidnight(): void {
  const next = new Date();
  next.setHours(24, 0, 5, 0);
  void chrome.alarms.create(MIDNIGHT_ALARM, { when: next.getTime() });
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== MIDNIGHT_ALARM) return;
  armMidnight();
  void refreshBadge();
});
// Any change: a list (in either area), a setting, another window, another device's sync.
chrome.storage.onChanged.addListener(() => void refreshBadge());
chrome.runtime.onStartup.addListener(() => {
  armMidnight();
  void refreshBadge();
});
chrome.runtime.onInstalled.addListener(() => {
  armMidnight();
  void refreshBadge();
});
