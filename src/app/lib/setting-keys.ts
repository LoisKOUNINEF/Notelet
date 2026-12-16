// Where the settings are stored: each one its own item, `settings:<name>`, always in the local area
// (they say where the notes are). Pure, with no imports: the background script reads the settings
// the badge follows with them (see src/extension/background.ts).

export const SETTINGS_STORAGE_AREA = 'local';

const PREFIX = 'settings:';

export function settingKey<N extends string>(name: N): `${typeof PREFIX}${N}` {
  return `${PREFIX}${name}`;
}
