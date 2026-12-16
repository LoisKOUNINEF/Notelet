import { excerpt, fold, highlight, prepareEntries, queryWords, search } from '#root/dist/src/app/lib/search.js';
import { KEYS } from '../testing/fixtures.js';

const OTHER_PAGE = 'https://example.com/blog';
const ELSEWHERE = 'https://other.org/a';

const note = (id, text, extra = {}) => ({ kind: 'notes', item: { id, scope: 'page', key: KEYS.page, text, createdAt: 1, updatedAt: 1, ...extra } });
const todo = (id, text, extra = {}) => ({ kind: 'todos', item: { id, scope: 'page', key: KEYS.page, text, done: false, doneAt: null, createdAt: 1, updatedAt: 1, ...extra } });

const filters = (extra = {}) => ({ notes: true, todos: true, reach: 'here', keys: KEYS, limit: 50, ...extra });
const ids = (outcome) => outcome.groups.flatMap((group) => group.results.map((result) => result.entry.item.id));
const find = (stored, query, extra) => search(prepareEntries(stored, 'en'), query, filters(extra));
const shown = (parts) => parts.map((part) => (part.match ? `[${part.text}]` : part.text)).join('');

describe('fold', () => {
  it('lowercases and takes accents off, and knows where each character came from', () => {
    expect(fold('Été', 'en').folded).toBe('ete');
    expect(fold('CAFÉ crème', 'en').folded).toBe('cafe creme');
    // A letter and a combining accent: one letter folded, its map pointing at the letter.
    const combined = fold('café!', 'en');
    expect(combined.folded).toBe('cafe!');
    expect(combined.map).toEqual([0, 1, 2, 3, 5, 6]);
  });

  it('leaves letters that are more than an accent apart as they are', () => {
    expect(fold('Straße œuvre', 'en').folded).toBe('straße œuvre');
  });

  it('gives the query\'s words, folded, once each', () => {
    expect(queryWords('  Milk  MILK été ', 'en')).toEqual(['milk', 'ete']);
    expect(queryWords('   ', 'en')).toEqual([]);
  });
});

describe('highlight', () => {
  it('marks every match in the original text, accents and case kept', () => {
    expect(shown(highlight(fold('Été à Évian, été', 'en'), ['ete']))).toBe('[Été] à Évian, [été]');
    expect(shown(highlight(fold('café au lait', 'en'), ['cafe']))).toBe('[café] au lait');
  });

  it('joins overlapping matches', () => {
    expect(shown(highlight(fold('groceries', 'en'), ['gro', 'roc']))).toBe('[groc]eries');
  });
});

describe('search', () => {
  it('finds items holding every word, in any field and order, accents and case aside', () => {
    const stored = [
      note('a', 'Été à la plage'),
      todo('b', 'Shop', { items: [{ id: 'i', text: 'Milk', done: false }] }),
      note('c', 'Milk only'),
    ];
    expect(ids(find(stored, 'ETE plage'))).toEqual(['a']);
    expect(ids(find(stored, 'milk shop'))).toEqual(['b']);
    // In its title first, then in a checklist's item.
    expect(ids(find(stored, 'mil'))).toEqual(['c', 'b']);
    expect(ids(find(stored, 'grocer'))).toEqual([]);
  });

  it('finds a note by its name, and by its text without its Markdown', () => {
    const stored = [note('a', 'Buy **bread** and [jam](https://jam.io)', { name: 'Groceries' })];
    expect(ids(find(stored, 'groceries bread'))).toEqual(['a']);
    expect(ids(find(stored, 'jam.io'))).toEqual(['a']);
    expect(ids(find(stored, '**'))).toEqual([]);
  });

  it('finds nothing for a blank query, or with no kind picked', () => {
    const stored = [note('a', 'Milk')];
    expect(find(stored, '  ').total).toBe(0);
    expect(find(stored, 'milk', { notes: false, todos: false }).total).toBe(0);
    expect(ids(find([note('a', 'Milk'), todo('b', 'Milk')], 'milk', { notes: false }))).toEqual(['b']);
  });

  it('reaches this page and site, the whole site, or all sites, each holding the one before', () => {
    const stored = [
      note('page', 'milk'),
      note('site', 'milk', { scope: 'site', key: KEYS.site }),
      note('other-page', 'milk', { key: OTHER_PAGE }),
      note('elsewhere', 'milk', { key: ELSEWHERE }),
      note('elsewhere-site', 'milk', { scope: 'site', key: 'other.org' }),
    ];
    expect(ids(find(stored, 'milk', { reach: 'here' }))).toEqual(['page', 'site']);
    expect(ids(find(stored, 'milk', { reach: 'site' }))).toEqual(['page', 'site', 'other-page']);
    expect(find(stored, 'milk', { reach: 'all' }).total).toBe(5);
    // On a page that can't have notes: everywhere, whatever the reach.
    expect(find(stored, 'milk', { reach: 'here', keys: null }).total).toBe(5);
  });

  it('groups by place: this page, this site, its other pages, then elsewhere by latest edit', () => {
    const stored = [
      note('old-elsewhere', 'milk', { key: ELSEWHERE, updatedAt: 1 }),
      note('new-elsewhere', 'milk', { scope: 'site', key: 'other.org', updatedAt: 9 }),
      note('other-page', 'milk', { key: OTHER_PAGE }),
      note('site', 'milk', { scope: 'site', key: KEYS.site }),
      note('page', 'milk'),
    ];
    const outcome = find(stored, 'milk', { reach: 'all' });
    expect(outcome.groups.map((group) => [group.rank, group.key])).toEqual([
      [0, KEYS.page], [1, KEYS.site], [2, OTHER_PAGE], [3, 'other.org'], [3, ELSEWHERE],
    ]);
  });

  it('puts matches in the title first, then the latest edited', () => {
    const stored = [
      note('text-new', 'About\nmilk', { updatedAt: 9 }),
      note('title-old', 'Milk\nmore', { updatedAt: 1 }),
      note('title-new', 'Milk run', { updatedAt: 5 }),
    ];
    expect(ids(find(stored, 'milk'))).toEqual(['title-new', 'title-old', 'text-new']);
  });

  it('gives at most `limit` results, and counts them all', () => {
    const stored = Array.from({ length: 60 }, (_, i) => note(`n${i}`, `milk ${i}`, { updatedAt: i }));
    const outcome = find(stored, 'milk', { limit: 50 });
    expect(outcome.total).toBe(60);
    expect(ids(outcome).length).toBe(50);
    expect(ids(outcome)[0]).toBe('n59');
  });
});

describe('excerpt', () => {
  const entry = (stored) => prepareEntries([stored], 'en')[0];

  it('shows the text around the first match, cut at spaces with "…"', () => {
    const long = `${'word '.repeat(20)}the milk is here ${'more '.repeat(30)}`;
    const cut = excerpt(entry(note('a', `Title\n${long}`)), ['milk'], 'en');
    expect(cut.text.startsWith('…')).toBe(true);
    expect(cut.text.endsWith('…')).toBe(true);
    expect(cut.text).toContain('the milk is here');
    expect(cut.text.length).toBeLessThan(110);
  });

  it('shows the start of the text when the match is in the title, and nothing without text', () => {
    expect(excerpt(entry(note('a', 'Milk\nBread and jam')), ['milk'], 'en').text).toBe('Bread and jam');
    expect(excerpt(entry(note('a', 'Milk')), ['milk'], 'en')).toBe(null);
  });

  it('shows a checklist\'s matching item, and a note\'s text without its Markdown', () => {
    const checklist = todo('b', 'Shop', { items: [{ id: 'i', text: 'Bread', done: false }, { id: 'j', text: 'Milk', done: true }] });
    expect(excerpt(entry(checklist), ['milk'], 'en').text).toBe('Milk');
    expect(excerpt(entry(note('a', 'Title\n- **Milk** and [jam](https://jam.io)')), ['milk'], 'en').text).toBe('- Milk and jam (https://jam.io)');
  });
});

describe('search by due date', () => {
  // Noon local time, 2026-12-10: "today".
  const NOW = new Date(2026, 11, 10, 12).getTime();
  const due = (extra) => filters({ reach: 'all', now: NOW, ...extra });
  const stored = [
    todo('late', 'Pay invoice', { due: '2026-12-03' }),
    todo('later', 'Plan trip', { due: '2026-12-30' }),
    todo('today', 'Call back', { due: '2026-12-10' }),
    todo('tomorrow', 'Pay rent', { due: '2026-12-11' }),
    todo('done', 'Pay old bill', { due: '2026-12-01', done: true }),
    todo('none', 'Pay someday'),
    note('note', 'Pay attention'),
    todo('site-late', 'Site task', { scope: 'site', key: KEYS.site, due: '2026-12-01' }),
  ];

  it('lists every open to-do the filter picks, with nothing typed', () => {
    expect(ids(find(stored, '', due({ due: 'overdue' })))).toEqual(['site-late', 'late']);
    expect(ids(find(stored, '', due({ due: 'soon' })))).toEqual(['today', 'tomorrow']);
    expect(ids(find(stored, '', due({ due: 'dated' }))).sort()).toEqual(['late', 'later', 'site-late', 'today', 'tomorrow']);
  });

  it('still finds nothing for a blank query without a filter', () => {
    expect(find(stored, '', due()).total).toBe(0);
  });

  it('narrows a query to the filter, leaving out notes, done to-dos and undated ones', () => {
    expect(ids(find(stored, 'pay', due({ due: 'dated' })))).toEqual(['late', 'tomorrow']);
    expect(find(stored, 'pay', due({ due: 'any' })).total).toBe(5);
  });

  it('orders by due date in each place, and places by their earliest date', () => {
    const outcome = find(stored, '', due({ due: 'dated' }));
    expect(outcome.groups.map((group) => group.scope)).toEqual(['site', 'page']);
    expect(outcome.groups[1].results.map((r) => r.entry.item.id)).toEqual(['late', 'today', 'tomorrow', 'later']);
  });

  it('lists the open to-dos due on one day (the calendar), with nothing typed', () => {
    expect(ids(find(stored, '', due({ dueOn: '2026-12-10' })))).toEqual(['today']);
    expect(ids(find(stored, '', due({ dueOn: '2026-12-01' })))).toEqual(['site-late']);
    expect(find(stored, '', due({ dueOn: '2026-12-02' })).total).toBe(0);
  });

  it('takes a day and a kind of date together, and a query on top', () => {
    expect(ids(find(stored, '', due({ dueOn: '2026-12-03', due: 'overdue' })))).toEqual(['late']);
    expect(find(stored, '', due({ dueOn: '2026-12-03', due: 'soon' })).total).toBe(0);
    expect(ids(find(stored, 'pay', due({ dueOn: '2026-12-11' })))).toEqual(['tomorrow']);
    expect(find(stored, 'call', due({ dueOn: '2026-12-11' })).total).toBe(0);
  });

  it('finds nothing by due date while to-dos are left out', () => {
    expect(find(stored, '', due({ due: 'overdue', todos: false })).total).toBe(0);
  });
});
