// The line patterns of the notes' Markdown (see markdown-parse.ts), shared by the renderer and the
// toolbar's edits (markdown-edit.ts), so both read a line the same way.

// A code fence: 3+ backticks, then an info string without one.
export const FENCE = /^ {0,3}(`{3,})[^`]*$/;
export const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
export const QUOTE = /^ {0,3}>[ \t]?(.*)$/;
// A list item: its indent, its marker ("-" or the number) and its text.
export const BULLET = /^( {0,3})([-*+])[ \t]+(.*)$/;
export const ORDERED = /^( {0,3})([1-9]\d?)\.[ \t]+(.*)$/;
// A separator: 3+ of the same "-", "*" or "_", spaces between them allowed.
export const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
// A line's block marker, what a list or a heading replaces: "# ", "- ", "3. ", "> ".
export const MARKER = /^ {0,3}(?:#{1,6}[ \t]+|[-*+][ \t]+|[1-9]\d?\.[ \t]+|>[ \t]?)/;

// The highest number a numbered item can have (ORDERED reads 1. to 99.).
export const MAX_NUMBER = 99;

// The fence that closes one opened by `open` ("```"): at least as many backticks, nothing after.
export function closingFence(open: string): RegExp {
  return new RegExp(`^ {0,3}\`{${open.length},}[ \\t]*$`);
}
