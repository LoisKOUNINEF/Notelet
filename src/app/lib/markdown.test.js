import { emphasisSpans, escapeMarkdown, portableMarkdown, renderInline, renderMarkdown, renderSummary, stripMarkdown } from '#root/dist/src/app/lib/markdown.js';

// The markup a template renders to, as the page would parse it.
const markup = (template) => {
  const div = document.createElement('div');
  div.innerHTML = String(template);
  return div.innerHTML;
};
const md = (text) => markup(renderMarkdown(text));
const inline = (line) => markup(renderInline(line));
const link = (href, text = href) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;

describe('markdown', () => {
  describe('blocks', () => {
    it('keeps a newline as a line break, and every blank line as one', () => {
      expect(md('One\ntwo')).toBe('<p>One\ntwo</p>');
      expect(md('One\n\ntwo')).toBe('<p>One</p><div class="markdown__gap"></div><p>two</p>');
      expect(md('One\n\n\n\ntwo')).toBe(`<p>One</p>${'<div class="markdown__gap"></div>'.repeat(3)}<p>two</p>`);
    });

    it('leaves out blank lines at either end, and keeps spaces inside lines', () => {
      expect(md('\n  \nText\n\n')).toBe('<p>Text</p>');
      expect(md('  indented\n    more')).toBe('<p>  indented\n    more</p>');
    });

    it('makes headings of "# " to "###### ", under the note\'s <h2>', () => {
      expect(md('# Big')).toBe('<h3>Big</h3>');
      expect(md('## Medium ##')).toBe('<h4>Medium</h4>');
      expect(md('### Small')).toBe('<h5>Small</h5>');
      expect(md('###### Deep')).toBe('<h5>Deep</h5>');
      expect(md('# **Bold** title')).toBe('<h3><strong>Bold</strong> title</h3>');
      expect(md('# C#')).toBe('<h3>C#</h3>');
    });

    it('makes bullet and numbered lists, keeping the number typed first', () => {
      expect(md('- milk\n* eggs\n+ bread')).toBe('<ul><li>milk</li><li>eggs</li><li>bread</li></ul>');
      expect(md('3. third\n4. fourth')).toBe('<ol start="3"><li>third</li><li>fourth</li></ol>');
      expect(md('- one\n1. two')).toBe('<ul><li>one</li></ul><ol start="1"><li>two</li></ol>');
    });

    it('starts a list, a heading or a quote right after a line of text', () => {
      expect(md('Groceries:\n- milk\n- eggs\nThat\'s all')).toBe('<p>Groceries:</p><ul><li>milk</li><li>eggs</li></ul><p>That\'s all</p>');
      expect(md('Intro\n# Title\n> quoted')).toBe('<p>Intro</p><h3>Title</h3><blockquote>quoted</blockquote>');
    });

    it('goes on with a list item on lines indented under it, without nesting lists', () => {
      expect(md('- milk\n  the oat one\n- eggs')).toBe('<ul><li>milk\nthe oat one</li><li>eggs</li></ul>');
      expect(md('- Groceries\n  - milk')).toBe('<ul><li>Groceries\n- milk</li></ul>');
      expect(md('  - a\n  - b')).toBe('<ul><li>a</li><li>b</li></ul>');
    });

    it('makes quotes of ">" lines, with no lazy continuation', () => {
      expect(md('> one\n>\n> two\nafter')).toBe('<blockquote>one\n\ntwo</blockquote><p>after</p>');
    });

    it('makes separators of "---", "***" and "___" lines alone', () => {
      expect(md('One\n---\nTwo')).toBe('<p>One</p><hr><p>Two</p>');
      expect(md('- - -\n* * *\n___')).toBe('<hr><hr><hr>');
      expect(md('- a\n---\n- b')).toBe('<ul><li>a</li></ul><hr><ul><li>b</li></ul>');
      expect(md('--\n--- and more\n-*-')).toBe('<p>--\n--- and more\n-*-</p>');
    });

    it('makes code blocks of ``` fences only, their text as typed', () => {
      expect(md('```js\nconst a = **b**;\n  <b>\n```\nafter')).toBe('<pre><code>const a = **b**;\n  &lt;b&gt;</code></pre><p>after</p>');
      expect(md('```\nunclosed\n# not a heading')).toBe('<pre><code>unclosed\n# not a heading</code></pre>');
    });
  });

  describe('tables', () => {
    const cells = (tag, row, align = row.map(() => 'none')) => row.map((cell, i) => `<${tag}${tag === 'th' ? ' scope="col"' : ''} class="markdown__cell--${align[i]}">${cell}</${tag}>`).join('');
    const table = (header, rows, align) => `<div class="markdown__table"><table><thead><tr>${cells('th', header, align)}</tr></thead>${rows.length ? `<tbody>${rows.map((row) => `<tr>${cells('td', row, align)}</tr>`).join('')}</tbody>` : ''}</table></div>`;

    it('makes a table of a header, a delimiter row and rows, their cells\' Markdown rendered', () => {
      expect(md('| Option | Size |\n| --- | --- |\n| **Ours** | `250` lines |\n| marked | 40 KB |'))
        .toBe(table(['Option', 'Size'], [['<strong>Ours</strong>', '<code>250</code> lines'], ['marked', '40 KB']]));
    });

    it('needs no outer pipes, and aligns columns from the delimiter row', () => {
      expect(md('a | b | c | d\n:-- | :-: | --: | -\n1 | 2 | 3 | 4'))
        .toBe(table(['a', 'b', 'c', 'd'], [['1', '2', '3', '4']], ['left', 'center', 'right', 'none']));
      expect(md('| Only |\n| --- |')).toBe(table(['Only'], []));
    });

    it('pads short rows, cuts long ones, and keeps escaped pipes in cells, code included', () => {
      expect(md('| a | b |\n|---|---|\n| 1 |\n| 1 | 2 | 3 |\n| `x \\| y` | a \\| b |'))
        .toBe(table(['a', 'b'], [['1', ''], ['1', '2'], ['<code>x | y</code>', 'a | b']]));
    });

    it('follows a line of text, and ends at a blank line, a line without a pipe or another block', () => {
      const ab = table(['a', 'b'], [['1', '2']]);
      expect(md('Sizes:\na | b\n--|--\n1 | 2\nAfter')).toBe(`<p>Sizes:</p>${ab}<p>After</p>`);
      expect(md('a | b\n--|--\n1 | 2\n\n3 | 4')).toBe(`${ab}<div class="markdown__gap"></div><p>3 | 4</p>`);
      expect(md('a | b\n--|--\n1 | 2\n- item | x')).toBe(`${ab}<ul><li>item | x</li></ul>`);
    });

    it('makes no table of text merely holding a pipe, nor of a delimiter row that doesn\'t match', () => {
      expect(md('a | b')).toBe('<p>a | b</p>');
      expect(md('Total | 5\n---')).toBe('<p>Total | 5</p><hr>');
      expect(md('a | b\n--- | --- | ---')).toBe('<p>a | b\n--- | --- | ---</p>');
      expect(md('a | b\n| -- | x |')).toBe('<p>a | b\n| -- | x |</p>');
    });

    it('escapes what cells hold', () => {
      expect(md('| <img src=x onerror=alert(1)> | [x](javascript:alert(1)) |\n|-|-|'))
        .toBe(table(['&lt;img src=x onerror=alert(1)&gt;', 'x'], []));
    });

    it('sums a table up by its header, and strips it to a table lined up', () => {
      expect(markup(renderSummary('| **Option** | Size |\n|-|-|\n| a | b |'))).toBe('<strong>Option</strong> · Size');
      expect(stripMarkdown('| **Option** | Size |\n|:-:|--:|\n| ours | a \\| b |\n| x |'))
        .toBe('| Option | Size   |\n| :----: | -----: |\n| ours   | a \\| b |\n| x      |        |');
    });
  });

  // MARKDOWN.md §3: text written without Markdown in mind renders as typed.
  describe('forgiving rules', () => {
    it('makes no code block of indented text', () => {
      expect(md('    pasted code')).toBe('<p>    pasted code</p>');
    });

    it('makes no heading of a "---" or "===" line under text: "---" is a separator', () => {
      expect(md('Total\n---')).toBe('<p>Total</p><hr>');
      expect(md('Total\n===')).toBe('<p>Total\n===</p>');
    });

    it('makes lists only for 1. to 99.', () => {
      expect(md('2024. A good year')).toBe('<p>2024. A good year</p>');
      expect(md('1.5 litres')).toBe('<p>1.5 litres</p>');
    });

    it('never formats inside a word', () => {
      expect(inline('file_name_v2')).toBe('file_name_v2');
      expect(inline('5*3*2')).toBe('5*3*2');
      expect(inline('snake_case_name and __init__')).toBe('snake_case_name and <strong>init</strong>');
    });

    it('never interprets HTML', () => {
      expect(md('<b>bold</b> <img src=x onerror=alert(1)>')).toBe('<p>&lt;b&gt;bold&lt;/b&gt; &lt;img src=x onerror=alert(1)&gt;</p>');
    });

    it('needs a space after # for a heading', () => {
      expect(md('#tag')).toBe('<p>#tag</p>');
      expect(md('#')).toBe('<p>#</p>');
    });

    it('lets a backslash keep a mark as typed', () => {
      expect(inline('\\*not italic\\*')).toBe('*not italic*');
      expect(md('\\# not a heading')).toBe('<p># not a heading</p>');
      expect(md('1\\. not a list')).toBe('<p>1. not a list</p>');
      expect(inline('C:\\Users\\me')).toBe('C:\\Users\\me');
    });
  });

  describe('inline', () => {
    it('makes bold and italic of * and _ at word edges', () => {
      expect(inline('**bold** and *italic* and _too_')).toBe('<strong>bold</strong> and <em>italic</em> and <em>too</em>');
      expect(inline('***both***')).toBe('<em><strong>both</strong></em>');
      expect(inline('**Note**: see (*this*).')).toBe('<strong>Note</strong>: see (<em>this</em>).');
    });

    it('leaves marks that open nothing or close nothing as typed', () => {
      expect(inline('** not bold**')).toBe('** not bold**');
      expect(inline('a * b * c')).toBe('a * b * c');
      expect(inline('**unclosed')).toBe('**unclosed');
    });

    it('makes code spans, their content as typed', () => {
      expect(inline('run `npm **test**` now')).toBe('run <code>npm **test**</code> now');
      expect(inline('``a ` b``')).toBe('<code>a ` b</code>');
      expect(inline('` x `')).toBe('<code>x</code>');
      expect(inline('`unclosed')).toBe('`unclosed');
    });

    it('makes links, opening in a new tab, to http, https and mailto only', () => {
      expect(inline('[Docs](https://example.com/a_b)')).toBe(link('https://example.com/a_b', 'Docs'));
      expect(inline('[**Me**](mailto:me@example.com)')).toBe(link('mailto:me@example.com', '<strong>Me</strong>'));
      expect(inline('[x](https://example.com/?q="a")')).toBe(link('https://example.com/?q=&quot;a&quot;', 'x'));
    });

    it('shows a link it can\'t open as its text alone, as in a pasted table of contents', () => {
      expect(inline('[First submission, **by hand**](#24-first-submission-by-hand)')).toBe('First submission, <strong>by hand</strong>');
      expect(inline('[x](javascript:alert(1)) [y](/relative)')).toBe('x y');
      expect(inline('[](#empty) [no target]')).toBe('[](#empty) [no target]');
    });

    it('makes links of bare URLs, without the punctuation ending the sentence', () => {
      expect(inline('See https://example.com/a_b_c.')).toBe(`See ${link('https://example.com/a_b_c')}.`);
      expect(inline('(at www.example.com)')).toBe(`(at ${link('https://www.example.com', 'www.example.com')})`);
      expect(inline('https://en.wikipedia.org/wiki/Foo_(bar)!')).toBe(`${link('https://en.wikipedia.org/wiki/Foo_(bar)')}!`);
      expect(inline('<https://example.com> <mailto:me@example.com>')).toBe(`${link('https://example.com')} ${link('mailto:me@example.com', 'me@example.com')}`);
      expect(inline('nothttps://example.com and https://')).toBe('nothttps://example.com and https://');
    });
  });

  describe('summary', () => {
    it('is the first line with content, its block mark dropped, its inline Markdown rendered', () => {
      expect(markup(renderSummary('\n# **Big** title\nmore'))).toBe('<strong>Big</strong> title');
      expect(markup(renderSummary('- milk\n- eggs'))).toBe('milk');
      expect(markup(renderSummary('>\n> quoted'))).toBe('quoted');
      expect(markup(renderSummary('  plain *text*'))).toBe('plain <em>text</em>');
    });

    it('shows a first line of code as code', () => {
      expect(markup(renderSummary('```\n\n  a **b**\n```'))).toBe('<code>a **b**</code>');
      expect(markup(renderSummary('```\n```\nafter'))).toBe('after');
      expect(markup(renderSummary('---\n\nafter'))).toBe('after');
      expect(markup(renderSummary(''))).toBe('');
    });
  });

  describe('stripMarkdown', () => {
    it('keeps the text as it reads rendered', () => {
      expect(stripMarkdown('# **Title**\n\n> *quoted* `code`\nSee [docs](https://example.com) or https://example.com'))
        .toBe('Title\n\nquoted code\nSee docs (https://example.com) or https://example.com');
    });

    it('keeps list markers as typed, and an item\'s next lines indented', () => {
      expect(stripMarkdown('- **milk**\n  oat\n3. eggs')).toBe('- milk\n  oat\n3. eggs');
    });

    it('keeps code as typed, without its fences', () => {
      expect(stripMarkdown('```\n**a**\n```')).toBe('**a**');
      expect(stripMarkdown('a\n* * *\n[b](#b)')).toBe('a\n---\nb');
    });

    it('keeps what isn\'t Markdown as typed', () => {
      expect(stripMarkdown('file_name_v2 costs 5*3*2 <b>')).toBe('file_name_v2 costs 5*3*2 <b>');
    });
  });

  describe('portableMarkdown', () => {
    it('makes a newline a hard break, as CommonMark would join the lines', () => {
      expect(portableMarkdown('Milk\nBread\n\nEggs')).toBe('Milk\\\nBread\n\nEggs');
      expect(portableMarkdown('> one\n> two')).toBe('> one\\\n> two');
    });

    it('sets blocks apart, so a separator never underlines the line above as a heading', () => {
      expect(portableMarkdown('Above\n---\nBelow')).toBe('Above\n\n---\n\nBelow');
      expect(portableMarkdown('Groceries:\n- milk\n3. eggs')).toBe('Groceries:\n\n- milk\n\n3. eggs');
    });

    it('keeps list markers, an item\'s next lines indented under it with hard breaks, a "- " there escaped', () => {
      expect(portableMarkdown('- **milk**\n  oat\n  - not a list\n10. ten\n    1. one')).toBe('- **milk**\\\n  oat\\\n  \\- not a list\n\n10. ten\\\n    1\\. one');
    });

    it('escapes a paragraph line CommonMark would read as an underline, and drops its indent', () => {
      expect(portableMarkdown('Title\n==\nText\n--\n      indented')).toBe('Title\\\n\\==\\\nText\\\n\\--\\\nindented');
    });

    it('keeps code as typed, in a fence longer than any it holds', () => {
      expect(portableMarkdown('````\n```\n  **a**\n````')).toBe('````\n```\n  **a**\n````');
      expect(portableMarkdown('```\nopen')).toBe('```\nopen\n```');
    });

    it('writes tables again, a pipe in a cell escaped', () => {
      expect(portableMarkdown('| **Option** | Size |\n|:-:|--:|\n| ours | a \\| b |\n| x |'))
        .toBe('| **Option** | Size |\n| :-: | --: |\n| ours | a \\| b |\n| x |  |');
    });

    it('keeps headings as typed, or one level down below a name', () => {
      expect(portableMarkdown('# One\n## Two\n#### Four')).toBe('# One\n\n## Two\n\n### Four');
      expect(portableMarkdown('# One\n## Two', { shiftHeadings: true })).toBe('## One\n\n### Two');
    });

    it('keeps inline marks and blank lines as typed', () => {
      expect(portableMarkdown('\n**Buy** [milk](https://example.com)\n\n\nnow\n')).toBe('**Buy** [milk](https://example.com)\n\n\nnow');
    });
  });

  describe('escapeMarkdown', () => {
    it('escapes marks, and a line start that would open a block', () => {
      expect(escapeMarkdown('Buy *cheap* milk_now [x] <b> a|b ~~c~~ `d` \\')).toBe('Buy \\*cheap\\* milk\\_now \\[x\\] \\<b\\> a\\|b \\~\\~c\\~\\~ \\`d\\` \\\\');
      expect(escapeMarkdown('# not a heading\n- not a list\n  12. nor this\n+ or this')).toBe('\\# not a heading\n\\- not a list\n  12\\. nor this\n\\+ or this');
    });

    it('leaves plain text as it is', () => {
      expect(escapeMarkdown('Call back about the invoice, 3 p.m. #1')).toBe('Call back about the invoice, 3 p.m. #1');
    });
  });
});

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
