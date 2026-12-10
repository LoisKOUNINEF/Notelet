import { translate } from '../../../core/index.js';

// Until the settings are read, which area holds the notes is unknown.
export class SettingsNotLoadedError extends Error {
  constructor() {
    super(translate('error_settings_not_loaded'));
    this.name = 'SettingsNotLoadedError';
  }
}

// A file Import can't read
export class InvalidBackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidBackupError';
  }
}
