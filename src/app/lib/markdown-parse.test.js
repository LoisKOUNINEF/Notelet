import { codeLines, emphasisSpans, sameInlineShape } from '#root/dist/src/app/lib/markdown-parse.js';

describe('emphasisSpans', () => {
  it('gives where each bold and italic opens and closes, nested and in links too', () => {
    expect(emphasisSpans('**a** b')).toEqual([{ kind: 'strong', openStart: 0, openEnd: 2, closeStart: 3, closeEnd: 5 }]);
    // Bold inside, italic around, as rendered: <em><strong>.
    expect(emphasisSpans('***x***')).toEqual([
      { kind: 'strong', openStart: 1, openEnd: 3, closeStart: 4, closeEnd: 6 },
      { kind: 'em', openStart: 0, openEnd: 1, closeStart: 6, closeEnd: 7 },
    ]);
    expect(emphasisSpans('[*a*](https://x.io)')).toEqual([{ kind: 'em', openStart: 1, openEnd: 2, closeStart: 3, closeEnd: 4 }]);
    expect(emphasisSpans('`*a*` 5*3*2 \\*b*')).toEqual([]);
  });
});

describe('codeLines', () => {
  it('gives the lines of each code block, its fences included', () => {
    expect([...codeLines('a\n```js\nb\n```\nc')]).toEqual([1, 2, 3]);
    // Blank lines before the text count: the indexes are the text's own.
    expect([...codeLines('\n\n```\nb\n```')]).toEqual([2, 3, 4]);
  });

  it('runs an unclosed block to the end of the text, its blank lines included', () => {
    expect([...codeLines('a\n```\nb\n\n')]).toEqual([1, 2, 3, 4]);
  });

  it('leaves out a fence in a list item\'s text, as it renders as text there', () => {
    expect([...codeLines('- item\n  ```\nafter')]).toEqual([]);
  });
});

describe('sameInlineShape', () => {
  it('sees lines with the same text, links and code as the same, their bold and italic aside', () => {
    expect(sameInlineShape('a **b** [c](https://x.io) `d`', 'a b [*c*](https://x.io) `d`')).toBe(true);
  });

  it('sees a link or code changed, broken or made', () => {
    expect(sameInlineShape('[c](https://x.io)', '[c](https://y.io)')).toBe(false);
    expect(sameInlineShape('`a*` b', '`a* b`')).toBe(false);
    expect(sameInlineShape('a b', '[a](https://x.io) b')).toBe(false);
  });
});
