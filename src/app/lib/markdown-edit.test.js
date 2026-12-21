import { continueList, setHeading, spaceAfterEmphasis, tidyEmphasis, toggleInline, toggleList } from '#root/dist/src/app/lib/markdown-edit.js';
import { renderMarkdown } from '#root/dist/src/app/lib/markdown-render.js';

// A field's state written as text: "|" is the caret, "‹" and "›" a selection.
function state(text) {
  const caret = text.indexOf('|');
  if (caret >= 0) {
    const value = text.slice(0, caret) + text.slice(caret + 1);
    return { value, start: caret, end: caret };
  }
  const start = text.indexOf('‹');
  const end = text.indexOf('›') - 1;
  return { value: text.replace('‹', '').replace('›', ''), start, end };
}

function written({ value, start, end }) {
  if (start === end) return value.slice(0, start) + '|' + value.slice(start);
  return `${value.slice(0, start)}‹${value.slice(start, end)}›${value.slice(end)}`;
}

const bold = (text) => written(toggleInline(state(text), '**'));
const italic = (text) => written(toggleInline(state(text), '*'));
const bullets = (text) => written(toggleList(state(text), 'bullet'));
const numbers = (text) => written(toggleList(state(text), 'numbered'));
const heading = (text, level) => written(setHeading(state(text), level));
const enter = (text) => {
  const next = continueList(state(text));
  return next && written(next);
};

const markup = (text) => {
  const div = document.createElement('div');
  div.innerHTML = String(renderMarkdown(text));
  return div.innerHTML;
};

describe('toggleInline', () => {
  it('wraps a selection, and unwraps it again', () => {
    expect(bold('Buy ‹milk› now')).toBe('Buy **‹milk›** now');
    expect(bold('Buy **‹milk›** now')).toBe('Buy ‹milk› now');
    expect(italic('Buy ‹milk› now')).toBe('Buy *‹milk›* now');
    expect(italic('Buy *‹milk›* now')).toBe('Buy ‹milk› now');
  });

  it('unwraps a selection holding its marks', () => {
    expect(bold('Buy ‹**milk**› now')).toBe('Buy ‹milk› now');
    expect(italic('Buy ‹*milk*› now')).toBe('Buy ‹milk› now');
  });

  it('leaves the spaces at the selection\'s edges outside the marks', () => {
    expect(bold('Buy‹ milk ›now')).toBe('Buy **‹milk›** now');
  });

  it('widens a selection inside a word to the whole word, which Markdown never formats', () => {
    expect(bold('un‹believ›able')).toBe('**‹unbelievable›**');
    expect(bold('the gr‹een tr›ee')).toBe('the **‹green tree›**');
  });

  it('formats the word around the caret, keeping the caret in it', () => {
    expect(bold('Buy mi|lk now')).toBe('Buy **mi|lk** now');
    expect(bold('Buy **mi|lk** now')).toBe('Buy mi|lk now');
    expect(italic('Buy milk|')).toBe('Buy *milk|*');
  });

  it('inserts the marks around the caret between words, and takes them out on a second press', () => {
    expect(bold('Buy | now')).toBe('Buy **|** now');
    expect(bold('Buy **|** now')).toBe('Buy | now');
    expect(italic('|')).toBe('*|*');
    expect(italic('*|*')).toBe('|');
  });

  it('formats each line of a selection on its own, skipping blank ones', () => {
    expect(bold('‹one\n\ntwo›')).toBe('**‹one**\n\n**two›**');
    expect(bold('**‹one**\n\n**two›**')).toBe('‹one\n\ntwo›');
  });

  it('formats the lines that aren\'t yet when only some are', () => {
    expect(bold('‹**one**\ntwo›')).toBe('**‹one**\n**two›**');
  });

  it('combines bold and italic, and takes either off', () => {
    expect(italic('**‹both›**')).toBe('***‹both›***');
    expect(bold('***‹both›***')).toBe('*‹both›*');
    expect(italic('***‹both›***')).toBe('**‹both›**');
    expect(markup('***both***')).toBe('<p><em><strong>both</strong></em></p>');
  });

  it('gives what the notes render as bold and italic', () => {
    const value = toggleInline(state('Buy ‹milk›, now'), '**').value;
    expect(markup(value)).toBe('<p>Buy <strong>milk</strong>, now</p>');
    // After an elision: "’" is punctuation, so the word after it can take marks on its own.
    expect(markup(toggleInline(state('l’‹arbre›'), '*').value)).toBe('<p>l’<em>arbre</em></p>');
  });

  it('takes bold off part of a longer bold, keeping the rest bold', () => {
    expect(bold('**hello ‹world›**')).toBe('**hello** ‹world›');
    expect(bold('**‹hello› world**')).toBe('‹hello› **world**');
    expect(bold('**one ‹two› three**')).toBe('**one** ‹two› **three**');
    expect(italic('*one ‹two› three*')).toBe('*one* ‹two› *three*');
    expect(bold('**hello wo|rld**')).toBe('**hello** wo|rld');
  });

  it('merges bold put back next to bold, and bold over part of bold, into one', () => {
    expect(bold('**hello** ‹world›')).toBe('**hello ‹world›**');
    expect(bold('**hel‹lo** wor›ld')).toBe('**‹hello world›**');
    expect(bold('‹one **two› three**')).toBe('**‹one two› three**');
  });

  it('keeps italic inside bold, and bold around italic, as they were', () => {
    expect(italic('**hello ‹world›**')).toBe('**hello *‹world›***');
    expect(bold('**hello *‹world›***')).toBe('**hello** *‹world›*');
    expect(markup('**hello** *world*')).toBe('<p><strong>hello</strong> <em>world</em></p>');
  });

  it('splits at the spaces where marks can\'t go next to punctuation', () => {
    // "**bravo-foxtrot**" without "foxtrot" would be "**bravo-**foxtrot", which doesn't close.
    expect(bold('**bravo-‹foxtrot›**')).toBe('bravo-‹foxtrot›');
    expect(bold('**alpha bravo-‹foxtrot›**')).toBe('**alpha** bravo-‹foxtrot›');
  });

  it('reads "_" as italic\'s mark around a word, and as part of the word inside it', () => {
    expect(italic('_ho|tel_')).toBe('ho|tel');
    expect(italic('_‹hotel›_')).toBe('‹hotel›');
    expect(bold('file_na|me')).toBe('**file_na|me**');
  });

  it('formats the word next to the marks the caret is in, never breaking them', () => {
    expect(italic('**alpha india*|*')).toBe('**alpha *india|***');
    expect(bold('**alpha india*|*')).toBe('**alpha** india|');
    expect(bold('**alpha*|* india')).toBe('alpha| india');
  });

  it('steps out of bold or italic at its edge, and back in, the text unchanged', () => {
    // Bold, type, Bold again: what's typed next isn't bold.
    expect(bold('Buy |')).toBe('Buy **|**');
    expect(bold('Buy **milk|**')).toBe('Buy **milk**|');
    expect(bold('Buy **milk**|')).toBe('Buy **milk|**');
    expect(bold('**|milk**')).toBe('|**milk**');
    expect(bold('|**milk**')).toBe('**|milk**');
    expect(italic('*milk|*')).toBe('*milk*|');
    expect(italic('_milk|_')).toBe('_milk_|');
    // Out of the bold, still in the italic around it.
    expect(bold('***milk|***')).toBe('***milk**|*');
    expect(italic('***milk**|*')).toBe('***milk***|');
    // Inside a word, the whole word as before; at a plain word's end, that word.
    expect(bold('**mi|lk**')).toBe('mi|lk');
    expect(bold('milk|')).toBe('**milk|**');
    // Italic at bold's edge formats the word, inside the bold.
    expect(italic('**milk|**')).toBe('***milk|***');
  });

  it('splits "__" bold with "__", which is what pairs with it', () => {
    expect(bold('__hotel ‹alpha›__')).toBe('__hotel__ ‹alpha›');
    expect(markup('__hotel__ alpha')).toBe('<p><strong>hotel</strong> alpha</p>');
  });

  it('takes italic off a selection over several italic runs, each kept apart', () => {
    expect(italic('*golf ‹foxtrot* _echo›_ charlie')).toBe('*golf* ‹foxtrot echo› charlie');
    expect(italic('‹*a* _b_›')).toBe('‹a b›');
    expect(bold('‹**a** **b**›')).toBe('‹a b›');
  });

  it('never puts marks in a link\'s address, nor across a link or code', () => {
    expect(bold('See [the docs](https://x.io) ‹today›')).toBe('See [the docs](https://x.io) **‹today›**');
    expect(bold('See ‹[the docs](https://x.io)›')).toBe('See **‹[the docs](https://x.io)›**');
    expect(bold('See [‹the docs›](https://x.io)')).toBe('See [**‹the docs›**](https://x.io)');
    // Partly in the link: left as it is.
    expect(bold('See [the ‹docs](https://x.io) today›')).toBe('See [the ‹docs](https://x.io) today›');
    expect(bold('[hotel](ht‹tps›://x.io)')).toBe('[hotel](ht‹tps›://x.io)');
  });

  it('formats a line\'s text, never its marker', () => {
    expect(bold('|- milk')).toBe('- **|milk**');
    expect(bold('‹# Title›')).toBe('# **‹Title›**');
    expect(bold('‹1. one\n2. two›')).toBe('1. **‹one**\n2. **two›**');
  });

  it('leaves code as it is', () => {
    expect(bold('`co|de`')).toBe('`co|de`');
    expect(bold('```\nco|de\n```')).toBe('```\nco|de\n```');
    expect(bold('‹one\n```\ncode\n```›')).toBe('**‹one›**\n```\ncode\n```');
  });

  it('formats after a "```" in a list item\'s text, which renders as text, not code', () => {
    expect(bold('- item\n  ```\nso|me')).toBe('- item\n  ```\n**so|me**');
  });

  it('leaves a selection of spaces alone', () => {
    expect(bold('a‹   ›b')).toBe('a‹   ›b');
  });
});

describe('toggleList', () => {
  it('turns the lines touched into a bulleted list, and back', () => {
    expect(bullets('‹one\ntwo›')).toBe('- ‹one\n- two›');
    expect(bullets('- ‹one\n- two›')).toBe('‹one\ntwo›');
  });

  it('counts every bullet mark as a bullet, and writes "- "', () => {
    expect(bullets('‹* one\n+ two›')).toBe('‹one\ntwo›');
    expect(bullets('‹* one\ntwo›')).toBe('- ‹one\n- two›');
  });

  it('numbers the lines touched from 1, and takes the numbers off', () => {
    expect(numbers('‹one\ntwo\nthree›')).toBe('1. ‹one\n2. two\n3. three›');
    expect(numbers('1. ‹one\n2. two›')).toBe('‹one\ntwo›');
  });

  it('converts between bullets and numbers, renumbering', () => {
    expect(numbers('- ‹one\n- two›')).toBe('1. ‹one\n2. two›');
    expect(numbers('‹4. one\ntwo›')).toBe('1. ‹one\n2. two›');
    expect(bullets('1. ‹one\n2. two›')).toBe('- ‹one\n- two›');
  });

  it('replaces a heading or a quote: a line is one block', () => {
    expect(bullets('‹# Title\n> quote›')).toBe('- ‹Title\n- quote›');
  });

  it('skips blank lines, separators and code', () => {
    expect(bullets('‹one\n\n---\n```\ncode\n```\ntwo›')).toBe('- ‹one\n\n---\n```\ncode\n```\n- two›');
  });

  it('applies to the caret\'s line, the caret moving with its text', () => {
    expect(bullets('Buy mi|lk')).toBe('- Buy mi|lk');
    expect(bullets('|Buy milk')).toBe('- |Buy milk');
    expect(bullets('- Buy mi|lk')).toBe('Buy mi|lk');
  });

  it('starts a list on an empty line', () => {
    expect(bullets('one\n|')).toBe('one\n- |');
    expect(numbers('|')).toBe('1. |');
  });

  it('leaves out a line the selection only reaches the start of', () => {
    expect(bullets('‹one\n›two')).toBe('- ‹one\n›two');
  });

  it('gives what the notes render as lists', () => {
    expect(markup(toggleList(state('‹one\ntwo›'), 'numbered').value)).toBe('<ol start="1"><li>one</li><li>two</li></ol>');
  });
});

describe('setHeading', () => {
  it('makes the lines touched headings of each size, and normal text again', () => {
    expect(heading('Tit|le', 1)).toBe('# Tit|le');
    expect(heading('# Tit|le', 2)).toBe('## Tit|le');
    expect(heading('## Tit|le', 3)).toBe('### Tit|le');
    expect(heading('### Tit|le', 0)).toBe('Tit|le');
    expect(heading('Tit|le', 0)).toBe('Tit|le');
  });

  it('replaces a list or quote marker', () => {
    expect(heading('‹- one\n> two›', 1)).toBe('# ‹one\n# two›');
  });

  it('skips blank lines and code, and starts a heading on an empty line', () => {
    expect(heading('‹one\n\n```\ncode\n```›', 2)).toBe('## ‹one\n\n```\ncode\n```›');
    expect(heading('|', 1)).toBe('# |');
    expect(heading('|', 0)).toBe('|');
  });

  it('gives what the notes render as headings, one level under the name', () => {
    expect(markup(setHeading(state('Title|'), 1).value)).toBe('<h3>Title</h3>');
    expect(markup(setHeading(state('Title|'), 3).value)).toBe('<h5>Title</h5>');
  });
});

describe('continueList', () => {
  it('starts the next item at the end of one', () => {
    expect(enter('- one|')).toBe('- one\n- |');
    expect(enter('* one|')).toBe('* one\n* |');
    expect(enter('3. three|')).toBe('3. three\n4. |');
    expect(enter('  - one|\nafter')).toBe('  - one\n  - |\nafter');
  });

  it('ends the list on an empty item, its marker taken out', () => {
    expect(enter('- one\n- |')).toBe('- one\n|');
    expect(enter('1. one\n2. |')).toBe('1. one\n|');
  });

  it('leaves Enter alone elsewhere', () => {
    expect(enter('- o|ne')).toBe(null);
    expect(enter('plain|')).toBe(null);
    expect(enter('‹- one›')).toBe(null);
    expect(enter('---|')).toBe(null);
    expect(enter('```\n- one|')).toBe(null);
    expect(enter('99. last|')).toBe(null);
  });
});

describe('spaceAfterEmphasis', () => {
  const typing = (text, typed) => {
    const next = spaceAfterEmphasis(state(text), typed);
    return next && written(next);
  };

  it('puts a space before a letter or digit typed right after bold or italic marks', () => {
    expect(typing('**milk**|', 'x')).toBe('**milk** x|');
    expect(typing('*milk*|', '2')).toBe('*milk* 2|');
    expect(typing('_milk_|', 'é')).toBe('_milk_ é|');
    expect(markup('**milk** x')).toBe('<p><strong>milk</strong> x</p>');
  });

  it('leaves punctuation, spaces, other places and code alone', () => {
    expect(typing('**milk**|', ',')).toBe(null);
    expect(typing('**milk**|', ' ')).toBe(null);
    expect(typing('**milk|**', 'x')).toBe(null);
    expect(typing('milk|', 'x')).toBe(null);
    expect(typing('`**milk**|`', 'x')).toBe(null);
    expect(typing('‹**milk**›', 'x')).toBe(null);
  });
});

describe('tidyEmphasis', () => {
  it('takes the spaces typed inside bold and italic marks out, so they render', () => {
    expect(tidyEmphasis('**hello **world')).toBe('**hello** world');
    expect(tidyEmphasis('say ** hello**')).toBe('say **hello**');
    expect(tidyEmphasis('a**b ** c')).toBe('a**b ** c');
    expect(tidyEmphasis('**hello **.')).toBe('**hello**.');
    expect(tidyEmphasis('x **a b **y and *c *d')).toBe('x **a b** y and *c* d');
    expect(tidyEmphasis('***both ***x')).toBe('***both*** x');
    expect(tidyEmphasis('__under __x')).toBe('__under__ x');
    expect(tidyEmphasis('- **one **two\n# *Big *title')).toBe('- **one** two\n# *Big* title');
    expect(markup(tidyEmphasis('**hello **world'))).toBe('<p><strong>hello</strong> world</p>');
  });

  it('leaves what isn\'t meant as formatting, or still wouldn\'t render, as typed', () => {
    for (const text of [
      '5 * 3 * 2', '5 *3 *2', '*.txt *.md', '** spaced **', '* item*', 'file_name _x',
      '`**code **here`', '```\n**code **here\n```', '**fine** text', '',
    ]) expect(tidyEmphasis(text)).toBe(text);
  });
});
