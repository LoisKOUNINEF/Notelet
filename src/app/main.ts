import 'a11y-elements/components/checkbox';
import 'a11y-elements/components/input';
import 'a11y-elements/components/radio-group';
import 'a11y-elements/components/reorder';
import 'a11y-elements/components/select';
import 'a11y-elements/components/switch';
import 'a11y-elements/components/spinner';
import 'a11y-elements/components/textarea';
import 'a11y-elements/components/toolbar';
import 'a11y-elements/components/visually-hidden';
import 'a11y-elements/overlays/dropdown';
import 'a11y-elements/overlays/emergency-dialog';
import 'a11y-elements/overlays/modal';
import 'a11y-elements/overlays/snackbar';
import 'a11y-elements/overlays/tooltip';
import { registerPipes, translate } from '../core/index.js';
import { SidebarComponent } from './components/sidebar/sidebar.component.js';
import { initDrafts } from './lib/drafts.js';
import { failureMessage } from './lib/errors.js';
import { applyDocumentLocale } from './lib/i18n.js';
import { initTextSize } from './lib/text-size.js';
import { initTheme } from './lib/theme.js';
import { registerAppPipes } from './lib/pipes.js';
import { activeTabService } from './services/active-tab/active-tab.service.js';
import { clockService } from './services/clock/clock.service.js';
import { notifierService } from './services/notifier/notifier.service.js';
import { scopeStoreService } from './services/scope-store/scope-store.service.js';
import { settingsService } from './services/settings/settings.service.js';

class App {
  constructor() {
    registerPipes();
    registerAppPipes();
    new SidebarComponent('#app').render();
  }
}

// Each step that can fail is reported, and the panel still mounts: a blank panel would say nothing.
// `failure` says what couldn't be done ("Couldn't load your settings.").
async function start(failure: Nutin.MessageKey, run: () => unknown): Promise<void> {
  try {
    await run();
  } catch (error) {
    notifierService.error(translate('error_reopen_panel', failureMessage(translate(failure), error)));
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  // First: everything after it, toasts included, is in the page's language.
  applyDocumentLocale();
  // Settings first: they say which storage area the notes are in.
  await start('error_start_settings', () => settingsService.init());
  // Before the panel mounts: it shows in the chosen theme and text size from the start.
  initTheme();
  initTextSize();
  await start('error_start_watch', () => scopeStoreService.init());
  await start('error_start_tab', () => activeTabService.init());
  // Unsaved text from the panel's last opening.
  await start('error_start_drafts', () => initDrafts());
  clockService.start();
  new App();
});
