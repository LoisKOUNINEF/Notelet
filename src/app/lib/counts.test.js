import { countsOfItems, countsOfKeyed, countsOfLists, countsText, countsTotal } from '#root/dist/src/app/lib/counts.js';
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

describe('countsOfLists, countsOfKeyed, countsOfItems', () => {
  it('counts lists of one kind each', () => {
    const lists = [{ kind: 'notes', items: [1, 2] }, { kind: 'todos', items: [1] }, { kind: 'notes', items: [3] }];
    expect(countsOfLists(lists)).toEqual({ notes: 3, todos: 1 });
    expect(countsOfLists([])).toEqual({ notes: 0, todos: 0 });
  });

  it('counts lists by storage key, leaving other keys out', () => {
    const lists = { 'notes:page:https://a.com/': [1, 2], 'todos:site:a.com': [1], 'settings:theme': [1] };
    expect(countsOfKeyed(lists)).toEqual({ notes: 2, todos: 1 });
  });

  it('counts items by their kind', () => {
    expect(countsOfItems([{ kind: 'todos' }, { kind: 'notes' }, { kind: 'todos' }])).toEqual({ notes: 1, todos: 2 });
  });
});
