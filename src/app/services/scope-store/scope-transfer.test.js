import { importedContent, migratedContent } from '#root/dist/src/app/services/scope-store/scope-transfer.js';
import { QuotaExceededError } from '#root/dist/src/app/services/scope-store/sync-quota.js';
import { installFakeChrome, uninstallFakeChrome } from '../../testing/fake-chrome.js';

const note = (id, updatedAt, text = id) => ({ id, scope: 'site', key: 'example.com', text, createdAt: 1, updatedAt });
const list = (value, key = 'notes:site:example.com') => ({ key, kind: 'notes', value });
const TIGHT = { total: 10, perItem: 10, items: 1 };
const thrown = (fn) => {
  try {
    fn();
    return null;
  } catch (error) {
    return error;
  }
};

describe('migratedContent', () => {
  beforeEach(() => installFakeChrome());
  afterEach(() => uninstallFakeChrome());

  it('merges the source into the target, the copy edited last winning', () => {
    const merged = migratedContent([list([note('a', 2, 'new'), note('b', 1)])], [list([note('a', 1, 'old')])], null);
    expect(merged['notes:site:example.com'].map((n) => n.text).sort()).toEqual(['b', 'new']);
  });

  it('refuses a result too large for the quota given', () => {
    expect(thrown(() => migratedContent([list([note('a', 1)])], [], TIGHT))).toBeInstanceOf(QuotaExceededError);
  });
});

describe('importedContent', () => {
  beforeEach(() => installFakeChrome());
  afterEach(() => uninstallFakeChrome());

  it('counts what\'s new or newer, and writes only the lists that change', () => {
    const existing = [list([note('a', 5)]), list([note('x', 1)], 'notes:site:example.org')];
    const incoming = [list([note('a', 3), note('b', 1)]), list([note('x', 1)], 'notes:site:example.org')];
    const { imported, lists } = importedContent(existing, incoming, null);
    expect(imported).toEqual({ notes: 1, todos: 0 });
    expect(Object.keys(lists)).toEqual(['notes:site:example.com']);
    expect(lists['notes:site:example.com'].map((n) => [n.id, n.updatedAt]).sort()).toEqual([['a', 5], ['b', 1]]);
  });

  it('checks the quota only when something changes', () => {
    const same = [list([note('a', 1)])];
    expect(importedContent(same, same, TIGHT)).toEqual({ imported: { notes: 0, todos: 0 }, lists: {} });
    expect(thrown(() => importedContent([], same, TIGHT))).toBeInstanceOf(QuotaExceededError);
  });
});
