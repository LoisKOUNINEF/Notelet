import { countsText, countsTotal } from '#root/dist/src/app/lib/counts.js';
import { installFakeChrome, uninstallFakeChrome } from '../testing/fake-chrome.js';

describe('countsText', () => {
  beforeEach(() => installFakeChrome());
  afterEach(() => uninstallFakeChrome());

  it('joins the counts that aren\'t zero, each in the singular for one', () => {
    expect(countsText({ notes: 2, todos: 1 })).toBe('2 notes and 1 to-do');
    expect(countsText({ notes: 0, todos: 3 })).toBe('3 to-dos');
    expect(countsText({ notes: 1, todos: 0 })).toBe('1 note');
    expect(countsText({ notes: 1, todos: 2 }, 'list')).toBe('1 note, 2 to-dos');
    expect(countsText({ notes: 0, todos: 0 })).toBe('');
    expect(countsTotal({ notes: 2, todos: 1 })).toBe(3);
  });
});
