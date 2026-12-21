import { escapeMarkdown, portableMarkdown, stripMarkdown } from '#root/dist/src/app/lib/markdown-text.js';

describe('markdown-text', () => {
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

    it('writes a table with its columns lined up', () => {
      expect(stripMarkdown('| **Option** | Size |\n|:-:|--:|\n| ours | a \\| b |\n| x |'))
        .toBe('| Option | Size   |\n| :----: | -----: |\n| ours   | a \\| b |\n| x      |        |');
    });

    it('lines a table up by the width its cells take in a monospace font', () => {
      // Wide characters and emoji take two columns; "é" typed as "e" and an accent takes one.
      expect(stripMarkdown('| a | b |\n|-|-|\n| 日本 | 👍🏽 |\n| cafe\u0301 | ❤️ |'))
        .toBe('| a    | b   |\n| ---- | --- |\n| 日本 | 👍🏽  |\n| cafe\u0301 | ❤️  |');
    });
  });

  describe('portableMarkdown', () => {
    it('gives a bullet list\'s items its first item\'s mark, as other apps would start a new list', () => {
      expect(portableMarkdown('- a\n* b\n+ c')).toBe('- a\n- b\n- c');
      expect(portableMarkdown('* a\n- b\n  more')).toBe('* a\n* b\\\n  more');
    });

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
      expect(portableMarkdown('# One\n## Two', { headingDepth: 1 })).toBe('## One\n\n### Two');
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
