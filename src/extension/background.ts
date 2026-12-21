// Extension background script: the toolbar action (and, in Chrome, its Alt+Shift+N shortcut)
// toggles the side panel, and its badge counts the to-dos the reminder lists. Chrome runs it as a
// service worker, Firefox as a background script: no state is kept between events.
import { countDue, type IDueCount } from '../app/lib/due-count.js';
import { kindOf } from '../app/lib/scope-keys.js';
import { settingKey, SETTINGS_STORAGE_AREA } from '../app/lib/setting-keys.js';
import type { SettingName } from '../app/services/settings/settings.service.js';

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
// The settings it follows, as settings.service.ts stores them.
const SETTINGS = {
  area: settingKey<SettingName>('storageArea'),
  reminders: settingKey<SettingName>('remindersEnabled'),
  today: settingKey<SettingName>('remindTodayEnabled'),
};
const SETTING_KEYS = new Set<string>(Object.values(SETTINGS));
const MIDNIGHT_ALARM = 'notelet-midnight';
// The light theme's --color-danger and --color-warning: both read with white text.
const OVERDUE_COLOR = '#783024';
const TODAY_COLOR = '#886818';

// Refreshes run one after the other: each reads storage once the previous one has set the badge,
// so a refresh started by an earlier change can't overwrite a later one's count.
let refreshing: Promise<void> = Promise.resolve();

function refreshBadge(): Promise<void> {
  refreshing = refreshing.then(updateBadge);
  return refreshing;
}

async function updateBadge(): Promise<void> {
  try {
    const settings = await chrome.storage[SETTINGS_STORAGE_AREA].get(Object.values(SETTINGS));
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
// A change that can change the count: a to-do list (in either area: another window, another
// device's sync, a move between areas) or a setting it follows. Not the drafts, saved in the
// session area while typing.
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'session') return;
  if (Object.keys(changes).some((key) => kindOf(key) === 'todos' || SETTING_KEYS.has(key))) void refreshBadge();
});
chrome.runtime.onStartup.addListener(() => {
  armMidnight();
  void refreshBadge();
});
chrome.runtime.onInstalled.addListener(() => {
  armMidnight();
  void refreshBadge();
});
