import { liveCount, statsText, textStats } from '#root/dist/src/app/lib/text-stats.js';
import { installFakeChrome, uninstallFakeChrome } from '../testing/fake-chrome.js';

describe('textStats', () => {
  it('counts nothing in an empty text, and spaces as characters only', () => {
    expect(textStats('')).toEqual({ words: 0, characters: 0 });
    expect(textStats('   ')).toEqual({ words: 0, characters: 3 });
  });

  it('leaves line breaks out of the characters, spaces in', () => {
    expect(textStats('one two')).toEqual({ words: 2, characters: 7 });
    expect(textStats('one\ntwo')).toEqual({ words: 2, characters: 6 });
    expect(textStats('one\r\ntwo\n\n')).toEqual({ words: 2, characters: 6 });
  });

  it('counts an emoji or a letter typed with a combining accent as one character', () => {
    expect(textStats('👍').characters).toBe(1);
    // A family: several emoji joined into one.
    expect(textStats('👨‍👩‍👧').characters).toBe(1);
    // "été" typed as e + a combining accent: 5 code points, 3 characters.
    expect(textStats('e\u0301te\u0301').characters).toBe(3);
    expect(textStats('🇫🇷').characters).toBe(1);
  });

  it('counts words without punctuation, numbers included', () => {
    expect(textStats('Hello, world! It costs 12.50 — really?').words).toBe(6);
    expect(textStats('file_name_v2').words).toBe(1);
  });

  it('counts a French elision as one word, as word processors do', () => {
    expect(textStats('l’arbre et l\'eau', 'fr').words).toBe(3);
  });

  it('counts Markdown marks as typed characters, but not as words', () => {
    expect(textStats('**bold**')).toEqual({ words: 1, characters: 8 });
    expect(textStats('# Title\n- item\n> quote\n---')).toEqual({ words: 3, characters: 23 });
  });
});

describe('statsText', () => {
  beforeEach(() => installFakeChrome());
  afterEach(() => uninstallFakeChrome());

  it('says how many words and characters, in the singular for one', () => {
    expect(statsText({ words: 12, characters: 68 })).toBe('12 words · 68 characters');
    expect(statsText({ words: 1, characters: 1 })).toBe('1 word · 1 character');
    expect(statsText({ words: 0, characters: 0 })).toBe('0 words · 0 characters');
  });

  it('writes the numbers as the language does', () => {
    expect(statsText({ words: 1204, characters: 7350 }, 'en')).toBe('1,204 words · 7,350 characters');
    expect(statsText({ words: 1204, characters: 7350 }, 'fr')).toBe('1 204 words · 7 350 characters');
  });
});

describe('liveCount', () => {
  let field;
  let count;
  let live;

  const type = (text) => {
    field.value = text;
    field.dispatchEvent(new window.Event('input', { bubbles: true }));
  };

  beforeEach(() => {
    installFakeChrome();
    useFakeTimers();
    field = document.body.appendChild(document.createElement('textarea'));
    count = document.body.appendChild(document.createElement('p'));
  });

  afterEach(() => {
    live.listeners.forEach(([target, name, listener]) => target.removeEventListener(name, listener));
    field.remove();
    count.remove();
    useRealTimers();
    uninstallFakeChrome();
  });

  it('counts once per frame, however many inputs came first', () => {
    live = liveCount(field, count);
    const segment = spyOn(Intl.Segmenter.prototype, 'segment');
    type('a');
    type('ab');
    type('ab cd');
    expect(count.textContent).toBe('');
    runAllTimers();
    expect(count.textContent).toBe('2 words · 5 characters');
    // One grapheme pass and one word pass.
    expect(segment.callCount).toBe(2);
    segment.restore();
  });

  it('counts again right away on refresh, a waiting frame dropped', () => {
    live = liveCount(field, count);
    type('one');
    field.value = 'one two';
    live.refresh();
    expect(count.textContent).toBe('2 words · 7 characters');
    field.value = 'changed later';
    runAllTimers();
    expect(count.textContent).toBe('2 words · 7 characters');
  });

  it('drops a waiting count once stopped', () => {
    live = liveCount(field, count);
    count.textContent = 'before';
    type('one');
    live.stop();
    runAllTimers();
    expect(count.textContent).toBe('before');
  });

  it('hides the count and empties it while the field is empty, when asked', () => {
    live = liveCount(field, count, { hideWhenEmpty: true });
    type('Hi');
    runAllTimers();
    expect(count.hidden).toBe(false);
    expect(count.textContent).toBe('1 word · 2 characters');
    type('');
    runAllTimers();
    expect(count.hidden).toBe(true);
    expect(count.textContent).toBe('');
  });
});
