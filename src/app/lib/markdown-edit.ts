// Formatting a note's text from the toolbar and its shortcuts: each function takes the field's
// text and selection, and gives back the new text and selection, as Markdown that
// lib/markdown-parse.ts reads. Pure: lib/textarea-edit.ts applies the result to the field.
import { codeLines, emphasisSpans, sameInlineShape, type IEmphasisSpan } from './markdown-parse.js';
import { BULLET, MARKER, MAX_NUMBER, ORDERED, RULE } from './markdown-syntax.js';

// A textarea's state: its text, and its selection (`start === end`: a caret).
export interface IEditState {
  value: string;
  start: number;
  end: number;
}

export type InlineMarker = '**' | '*';
export type ListKind = 'bullet' | 'numbered';
// 1–3: "#" to "###" (Large, Medium, Small); 0: normal text.
export type HeadingLevel = 0 | 1 | 2 | 3;

const LETTER = /[\p{L}\p{N}\p{M}]/u;
const isLetter = (char: string | undefined): boolean => char !== undefined && LETTER.test(char);
// Whether the character at `offset` is part of a word: a letter or digit, or a "_" between two
// ("file_name"). A "_" against a space or a mark is italic's ("_word_").
const isWord = (value: string, offset: number): boolean =>
  value[offset] === '_' ? isLetter(value[offset - 1]) && isLetter(value[offset + 1]) : isLetter(value[offset]);

interface ILine {
  start: number;
  text: string;
  // In a ``` block, its fences included, as the notes render it (see codeLines): left as it is.
  code: boolean;
}

function linesOf(value: string): ILine[] {
  const code = codeLines(value);
  let start = 0;
  return value.split('\n').map((text, index) => {
    const line = { start, text, code: code.has(index) };
    start += text.length + 1;
    return line;
  });
}

// The index of the line holding `offset`.
function lineAt(lines: ILine[], offset: number): number {
  let index = 0;
  while (index + 1 < lines.length && (lines[index + 1] as ILine).start <= offset) index++;
  return index;
}

// The lines a selection touches: a selection ending at the very start of a line leaves it out.
function touched(lines: ILine[], { start, end }: IEditState): number[] {
  const first = lineAt(lines, start);
  let last = lineAt(lines, end);
  if (last > first && (lines[last] as ILine).start === end) last--;
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

// A change to the start of some lines: `cut` characters replaced by `insert`.
interface IPrefixEdit {
  cut: number;
  insert: string;
}

/**
 * Applies prefix edits to their lines. An offset in an edited line moves with its text; one inside
 * the replaced prefix goes to the end of the new one (a caret before "- " lands after it).
 */
function editPrefixes(state: IEditState, lines: ILine[], edits: Map<number, IPrefixEdit>): IEditState {
  const map = (offset: number): number => {
    const index = lineAt(lines, offset);
    let shift = 0;
    for (const [line, { cut, insert }] of edits) if (line < index) shift += insert.length - cut;
    const edit = edits.get(index);
    if (!edit) return offset + shift;
    const column = offset - (lines[index] as ILine).start;
    const moved = column < edit.cut ? edit.insert.length : column - edit.cut + edit.insert.length;
    return (lines[index] as ILine).start + shift + moved;
  };
  const value = lines.map((line, index) => {
    const edit = edits.get(index);
    return edit ? edit.insert + line.text.slice(edit.cut) : line.text;
  }).join('\n');
  return { value, start: map(state.start), end: map(state.end) };
}

// The lines a list or heading applies to: not blank, not a separator, not code.
function formattable(lines: ILine[], indexes: number[]): number[] {
  return indexes.filter((index) => {
    const { text, code } = lines[index] as ILine;
    return !code && text.trim() !== '' && !RULE.test(text);
  });
}

const markerLength = (text: string): number => MARKER.exec(text)?.[0].length ?? 0;

// A single blank line under the caret: formatting it starts that block there ("- ", "# ").
function blankLine(lines: ILine[], indexes: number[]): number | null {
  const [index] = indexes;
  return indexes.length === 1 && index !== undefined && !(lines[index] as ILine).code && !(lines[index] as ILine).text.trim() ? index : null;
}

/**
 * Sets the block marker of every line the selection touches that can have one (see formattable):
 * `markers` gives each its own, in place of the one it has (a heading's, a quote's, a list's).
 * With none, a single blank line under the caret gets `onBlank`, starting that block there; ''
 * leaves it as it is.
 */
function setMarkers(state: IEditState, markers: (targets: ILine[]) => string[], onBlank: string): IEditState {
  const lines = linesOf(state.value);
  const indexes = touched(lines, state);
  const targets = formattable(lines, indexes);
  const edits = new Map<number, IPrefixEdit>();
  if (targets.length) {
    const inserts = markers(targets.map((index) => lines[index] as ILine));
    targets.forEach((index, n) => edits.set(index, { cut: markerLength((lines[index] as ILine).text), insert: inserts[n] as string }));
  } else {
    const blank = blankLine(lines, indexes);
    if (blank === null || !onBlank) return state;
    edits.set(blank, { cut: (lines[blank] as ILine).text.length, insert: onBlank });
  }
  return editPrefixes(state, lines, edits);
}

/**
 * Bullets or numbers on every line the selection touches (blank lines and code aside). Lines all
 * of that kind already lose their markers; otherwise each gets one, in place of a heading, quote
 * or other list's: numbers count from 1.
 */
export function toggleList(state: IEditState, kind: ListKind): IEditState {
  const pattern = kind === 'bullet' ? BULLET : ORDERED;
  const marker = (n: number): string => (kind === 'bullet' ? '- ' : `${n + 1}. `);
  return setMarkers(state, (targets) => {
    const remove = targets.every(({ text }) => pattern.test(text));
    return targets.map((_, n) => (remove ? '' : marker(n)));
  }, marker(0));
}

/**
 * Makes every line the selection touches a heading of `level` ("#", "##", "###"), or normal text
 * (0), in place of a list, quote or other heading marker. Blank lines and code are left alone.
 */
export function setHeading(state: IEditState, level: HeadingLevel): IEditState {
  const insert = level ? `${'#'.repeat(level)} ` : '';
  return setMarkers(state, (targets) => targets.map(() => insert), insert);
}

// How many `*` run from `at`: forwards (`step` 1), or backwards, before it (-1).
function starsAround(value: string, at: number, step: 1 | -1): number {
  const first = step === 1 ? at : at - 1;
  let count = 0;
  while (value[first + step * count] === '*') count++;
  return count;
}

// Whether `offset` is in one of the spans' opening or closing marks.
const inMarks = (spans: IEmphasisSpan[], offset: number): boolean => spans.some((span) =>
  (offset >= span.openStart && offset < span.openEnd) || (offset >= span.closeStart && offset < span.closeEnd));

// The text to format on one line: its edge spaces and marks left out, widened to whole words
// (lib/markdown-parse.ts never formats inside a word). Null when there's no text.
function core(value: string, start: number, end: number): { start: number; end: number } | null {
  while (start < end && /[\s*_]/.test(value[start] as string) && !isWord(value, start)) start++;
  while (end > start && /[\s*_]/.test(value[end - 1] as string) && !isWord(value, end - 1)) end--;
  if (start === end) return null;
  while (isWord(value, start - 1) && isWord(value, start)) start--;
  while (isWord(value, end - 1) && isWord(value, end)) end++;
  return { start, end };
}

// Where a line's inline text starts: after its block marker ("- ", "# ", "> ") or its indent, as
// lib/markdown-parse.ts reads it.
const contentStart = (text: string): number => markerLength(text) || (/^[ \t]*/.exec(text)?.[0].length ?? 0);

// A line's bold and italic, as offsets in the whole text.
function spansOf(line: ILine): IEmphasisSpan[] {
  const offset = line.start + contentStart(line.text);
  return emphasisSpans(line.text.slice(contentStart(line.text))).map((span) => ({
    kind: span.kind,
    openStart: span.openStart + offset,
    openEnd: span.openEnd + offset,
    closeStart: span.closeStart + offset,
    closeEnd: span.closeEnd + offset,
  }));
}

// Characters inserted (`insert`) and taken out (`remove`) at `at`.
interface IEdit {
  at: number;
  remove: number;
  insert: string;
}

// One line's text to format, and what the edit means for it.
interface ISegment {
  line: number;
  start: number;
  end: number;
  // The innermost span of the kind toggled holding all of it: it's formatted already.
  holder: IEmphasisSpan | undefined;
}

// How one line is meant to read once edited: which of its old characters have the toggled kind.
type Expected = (offset: number, had: boolean) => boolean;

type Unwrap = 'split' | 'spaces' | 'whole';

// Whether a character is text: not a space, and not one of the line's bold or italic marks.
function isText(value: string, spans: IEmphasisSpan[], offset: number): boolean {
  return !/\s/.test(value[offset] as string) && !inMarks(spans, offset);
}

/**
 * The edits that take `kind` off a segment. `split` keeps the rest of its span formatted, as a
 * word processor does: "**hello world**" without "world" is "**hello** world", the new marks
 * right against the text they close and open (outside spaces and other marks). Marks can't
 * always go there: "**bravo-foxtrot**" without "bravo" would be "bravo**-foxtrot**", which
 * doesn't open. So `spaces` splits at the spaces around the segment instead ("bravo-foxtrot"
 * loses it), and `whole` takes the span off altogether (see formatSegments).
 */
function unwrapEdits(value: string, spans: IEmphasisSpan[], { start, end, holder }: ISegment, mode: Unwrap): { edits: IEdit[]; expected: Expected } {
  const span = holder as IEmphasisSpan;
  const edits: IEdit[] = [];
  // The span's own marks close and open the parts around the segment: "__" pairs with "__" only.
  const own = value.slice(span.openStart, span.openEnd);
  if (mode === 'spaces') {
    while (start > span.openEnd && !/\s/.test(value[start - 1] as string)) start--;
    while (end < span.closeStart && !/\s/.test(value[end] as string)) end++;
  }
  // The last text before the segment, and the first after it, inside the span.
  let before = start;
  while (before > span.openEnd && !isText(value, spans, before - 1)) before--;
  let after = end;
  while (after < span.closeStart && !isText(value, spans, after)) after++;
  if (mode === 'whole' || before === span.openEnd) {
    edits.push({ at: span.openStart, remove: span.openEnd - span.openStart, insert: '' });
  } else {
    edits.push({ at: before, remove: 0, insert: own });
  }
  if (mode === 'whole' || after === span.closeStart) {
    edits.push({ at: span.closeStart, remove: span.closeEnd - span.closeStart, insert: '' });
  } else {
    edits.push({ at: after, remove: 0, insert: own });
  }
  // What loses `kind`: the segment, and the spaces between it and the new marks.
  const off = mode === 'whole' ? [span.openEnd, span.closeStart] : [before, after];
  return { edits, expected: (offset, had) => (offset >= (off[0] as number) && offset < (off[1] as number) ? false : had) };
}

/**
 * The edits that give `kind` to a segment. Spans of that kind it overlaps are merged into one
 * ("**hel**lo" made bold whole is "**hello**"), so marks never nest or cross. With `neighbours`,
 * so are those only spaces keep apart from it: "**hello** world" with "world" made bold is
 * "**hello world**", as before it was taken off.
 */
function wrapEdits(value: string, spans: IEmphasisSpan[], { start, end }: ISegment, kind: IEmphasisSpan['kind'], marker: string, neighbours: boolean): { edits: IEdit[]; expected: Expected } {
  const spaces = (from: number, to: number): boolean => /^\s+$/.test(value.slice(from, to));
  const overlapping = spans.filter((span) => span.kind === kind && (
    (span.openStart < end && span.closeEnd > start)
    || (neighbours && span.closeEnd <= start && spaces(span.closeEnd, start))
    || (neighbours && span.openStart >= end && spaces(end, span.openStart))));
  const from = Math.min(start, ...overlapping.map((span) => span.openStart));
  const to = Math.max(end, ...overlapping.map((span) => span.closeEnd));
  const edits: IEdit[] = [];
  for (const span of overlapping) {
    edits.push({ at: span.openStart, remove: span.openEnd - span.openStart, insert: '' });
    edits.push({ at: span.closeStart, remove: span.closeEnd - span.closeStart, insert: '' });
  }
  edits.push({ at: from, remove: 0, insert: marker }, { at: to, remove: 0, insert: marker });
  return { edits, expected: (offset, had) => (offset >= from && offset < to ? true : had) };
}

// The edits applied, from the end so their offsets hold. At one offset, what's taken out goes first.
function applyEdits(value: string, edits: IEdit[]): string {
  const sorted = [...edits].sort((a, b) => b.at - a.at || b.remove - a.remove);
  let out = value;
  for (const { at, remove, insert } of sorted) out = out.slice(0, at) + insert + out.slice(at + remove);
  return out;
}

// Where an offset lands once the edits are made. `before`: an insert right at it comes before it
// (the start of a selection), else after it (its end).
function mapOffset(edits: IEdit[], offset: number, before: boolean): number {
  let shift = 0;
  for (const { at, remove, insert } of edits) {
    if (at < offset || (at === offset && before && !remove)) shift += insert.length - Math.min(remove, Math.max(0, offset - at));
  }
  return offset + shift;
}

// Each text character of a line (its marks left out) with the formatting it renders with.
function formatted(line: ILine): { char: string; offset: number; em: boolean; strong: boolean }[] {
  const spans = spansOf(line);
  const within = (offset: number, kind: IEmphasisSpan['kind']): boolean =>
    spans.some((span) => span.kind === kind && offset >= span.openEnd && offset < span.closeStart);
  const chars = [];
  for (let offset = line.start + contentStart(line.text); offset < line.start + line.text.length; offset++) {
    if (inMarks(spans, offset)) continue;
    chars.push({ char: line.text[offset - line.start] as string, offset, em: within(offset, 'em'), strong: within(offset, 'strong') });
  }
  return chars;
}

/**
 * Whether the edited lines render as meant: the same text, each character with the toggled kind
 * as `expected` says and the other kind unchanged, and every line the same kind of block (a mark
 * at a line's start mustn't make it a list item or a separator).
 */
function rendersAsMeant(before: ILine[], after: ILine[], lines: Map<number, Expected>, kind: IEmphasisSpan['kind']): boolean {
  const other = kind === 'em' ? 'strong' : 'em';
  for (const [index, expected] of lines) {
    const old = before[index] as ILine;
    const now = after[index] as ILine;
    if (contentStart(old.text) !== contentStart(now.text) || RULE.test(now.text) !== RULE.test(old.text)) return false;
    // Its links and code as they were (no marks in an address, none breaking a link).
    if (!sameInlineShape(old.text.slice(contentStart(old.text)), now.text.slice(contentStart(now.text)))) return false;
    const was = formatted(old);
    const is = formatted(now);
    if (was.length !== is.length) return false;
    for (let i = 0; i < was.length; i++) {
      const a = was[i] as (typeof was)[number];
      const b = is[i] as (typeof is)[number];
      if (a.char !== b.char || a[other] !== b[other] || b[kind] !== expected(a.offset, a[kind])) return false;
    }
  }
  return true;
}

/**
 * Formats the segments, or takes `kind` off them. Each edit is checked against how the result
 * renders (see rendersAsMeant): a split the rules can't write is made at the spaces around the
 * segment, else the whole span is taken off (see unwrapEdits), and anything else
 * that wouldn't render as meant (inside `code`, or next to marks that pair otherwise) is left as it
 * is: null.
 */
function formatSegments(value: string, lines: ILine[], segments: ISegment[], kind: IEmphasisSpan['kind'], marker: string): { value: string; edits: IEdit[] } | null {
  const off = segments.every((segment) => segment.holder);
  const attempt = (mode: Unwrap | 'neighbours' | 'alone'): { value: string; edits: IEdit[] } | null => {
    const edits: IEdit[] = [];
    const expected = new Map<number, Expected>();
    for (const segment of segments) {
      // Formatted already while others aren't: those are formatted, this one left as it is.
      if (!off && segment.holder) continue;
      const spans = spansOf(lines[segment.line] as ILine);
      const planned = mode === 'neighbours' || mode === 'alone'
        ? wrapEdits(value, spans, segment, kind, marker, mode === 'neighbours')
        : unwrapEdits(value, spans, segment, mode);
      edits.push(...planned.edits);
      // Several segments on a line (one per run, see byRuns): their expectations one after the other.
      const before = expected.get(segment.line);
      expected.set(segment.line, before ? (offset, had) => planned.expected(offset, before(offset, had)) : planned.expected);
    }
    const next = applyEdits(value, edits);
    return rendersAsMeant(lines, linesOf(next), expected, kind) ? { value: next, edits } : null;
  };
  return off ? attempt('split') ?? attempt('spaces') ?? attempt('whole') : attempt('neighbours') ?? attempt('alone');
}

/**
 * A segment over several runs of `kind` with nothing but spaces between them ("*a* _b_"): already
 * formatted, as a whole, so taken off each run, one segment per run. Any other segment as it is.
 */
function byRuns(value: string, lines: ILine[], segment: ISegment, kind: IEmphasisSpan['kind']): ISegment[] {
  if (segment.holder) return [segment];
  const line = lines[segment.line] as ILine;
  const inside = formatted(line).filter(({ char, offset }) => offset >= segment.start && offset < segment.end && !/\s/.test(char));
  if (!inside.length || !inside.every((char) => char[kind])) return [segment];
  const runs = spansOf(line).filter((span) => span.kind === kind);
  // The outermost runs only: a run inside another goes with it.
  const outer = runs.filter((span) => !runs.some((other) => other !== span && other.openStart <= span.openStart && span.closeEnd <= other.closeEnd));
  const parts: ISegment[] = [];
  for (const span of outer) {
    const found = core(value, Math.max(segment.start, span.openEnd), Math.min(segment.end, span.closeStart));
    if (found && found.start < found.end) parts.push({ line: segment.line, start: found.start, end: found.end, holder: span });
  }
  return parts.length ? parts : [segment];
}

// The segment to format on a line, and the span of that kind already holding it, if any.
function segmentOf(lines: ILine[], line: number, start: number, end: number, kind: IEmphasisSpan['kind']): ISegment {
  const holder = spansOf(lines[line] as ILine)
    .filter((span) => span.kind === kind && span.openEnd <= start && end <= span.closeStart)
    .sort((a, b) => b.openEnd - a.openEnd)[0];
  return { line, start, end, holder };
}

// Where a caret at an edge of one of the spans goes: from inside to outside its marks, or back.
function stepOver(spans: IEmphasisSpan[], caret: number): number | null {
  for (const span of spans) {
    if (caret === span.closeStart) return span.closeEnd;
    if (caret === span.openEnd) return span.openStart;
  }
  for (const span of spans) {
    if (caret === span.closeEnd) return span.closeStart;
    if (caret === span.openStart) return span.openEnd;
  }
  return null;
}

/**
 * Bold (`**`) or italic (`*`) on the selection, or off when it already has it. Each line of the
 * selection is formatted on its own (emphasis doesn't cross lines), its edge spaces left out and
 * widened to whole words. Taking it off part of a longer bold or italic keeps the rest formatted.
 * A caret formats the word it's in, or inserts the marks around it. Code is left as it is, and so
 * is anything the edit couldn't write so that it renders as meant (see formatSegments).
 */
export function toggleInline(state: IEditState, marker: InlineMarker): IEditState {
  return state.start === state.end ? toggleAtCaret(state, marker) : toggleSelection(state, marker);
}

// A caret: the word it's in formatted, or the caret moved over the marks at its edge, or an
// empty pair of marks put in, or taken out again.
function toggleAtCaret(state: IEditState, marker: InlineMarker): IEditState {
  const { value } = state;
  const size = marker.length;
  const kind = marker === '**' ? 'strong' : 'em';
  const lines = linesOf(value);
  const line = lineAt(lines, state.start);
  const { code, start: lineStart, text } = lines[line] as ILine;
  if (code) return state;
  // In a line's marker ("- ", "# "): from the start of its text.
  const caret = Math.max(state.start, lineStart + contentStart(text));
  // An empty pair from a previous press, on its own: taken out again. Not marks around a word
  // ("**bold*|*"): those belong to the word.
  if (starsAround(value, caret, -1) === size && starsAround(value, caret, 1) === size && !isWord(value, caret - size - 1) && !isWord(value, caret + size)) {
    return { value: value.slice(0, caret - size) + value.slice(caret + size), start: caret - size, end: caret - size };
  }
  // At an edge of a run of that kind: in or out of it, the text unchanged, so what's typed next is
  // formatted or not, as in a word processor ("**word|**" → "**word**|", and back).
  const edge = stepOver(spansOf(lines[line] as ILine).filter((span) => span.kind === kind), caret);
  if (edge !== null) return { value, start: edge, end: edge };
  const word = wordAt(value, caret);
  if (!word) {
    // Between words: the marks, the caret between them, for what's typed next.
    return { value: value.slice(0, caret) + marker + marker + value.slice(caret), start: caret + size, end: caret + size };
  }
  const { start, end } = word;
  const result = formatSegments(value, lines, [segmentOf(lines, line, start, end, kind)], kind, marker);
  if (!result) return state;
  // The caret stays where it was in the word, or at its edge when it was in the marks.
  const moved = mapOffset(result.edits, start, true) + Math.min(Math.max(caret - start, 0), end - start);
  return { value: result.value, start: moved, end: moved };
}

// The word at the caret, or the one on the other side of the `*` it touches ("**word*|*"); null
// between words.
function wordAt(value: string, caret: number): { start: number; end: number } | null {
  let start = caret;
  let end = caret;
  while (isWord(value, start - 1)) start--;
  while (isWord(value, end)) end++;
  if (start < end) return { start, end };
  const before = starsAround(value, caret, -1);
  const after = starsAround(value, caret, 1);
  if (isWord(value, caret - before - 1)) {
    end = caret - before;
    start = end;
    while (isWord(value, start - 1)) start--;
    return { start, end };
  }
  if (isWord(value, caret + after)) {
    start = caret + after;
    end = start;
    while (isWord(value, end)) end++;
    return { start, end };
  }
  return null;
}

// A selection: each line's part of it formatted, or unformatted, the selection kept over that text.
function toggleSelection(state: IEditState, marker: InlineMarker): IEditState {
  const { value } = state;
  const kind = marker === '**' ? 'strong' : 'em';
  const lines = linesOf(value);
  const segments: ISegment[] = [];
  for (const index of touched(lines, state)) {
    const line = lines[index] as ILine;
    if (line.code) continue;
    // Its text only: the line's marker ("- ", "# ") is left as it is.
    const found = core(value, Math.max(state.start, line.start + contentStart(line.text)), Math.min(state.end, line.start + line.text.length));
    if (found) segments.push(segmentOf(lines, index, found.start, found.end, kind));
  }
  const first = segments[0];
  const last = segments.at(-1);
  if (!first || !last) return state;
  const result = formatSegments(value, lines, segments.flatMap((segment) => byRuns(value, lines, segment, kind)), kind, marker);
  if (!result) return state;
  // The selection over the text formatted, its marks outside it.
  return { value: result.value, start: mapOffset(result.edits, first.start, true), end: mapOffset(result.edits, last.end, false) };
}

/**
 * Enter at the end of a list item: the next item's marker on a new line ("- ", "4. "). On an
 * empty item, its marker goes instead, ending the list. Null when Enter should just add a line:
 * a selection, a caret before the end of the line, code, a line that isn't an item, or a numbered
 * list at its last number.
 */
export function continueList(state: IEditState): IEditState | null {
  if (state.start !== state.end) return null;
  const lines = linesOf(state.value);
  const line = lines[lineAt(lines, state.start)] as ILine;
  if (line.code || state.start !== line.start + line.text.length || RULE.test(line.text)) return null;
  const bullet = BULLET.exec(line.text);
  const ordered = bullet ? null : ORDERED.exec(line.text);
  const match = bullet ?? ordered;
  if (!match) return null;
  const [, indent, mark, text] = match as unknown as [string, string, string, string];
  if (!text.trim()) {
    return { value: state.value.slice(0, line.start) + state.value.slice(state.start), start: line.start, end: line.start };
  }
  let next: string;
  if (ordered) {
    const number = Number(mark) + 1;
    if (number > MAX_NUMBER) return null;
    next = `${number}.`;
  } else {
    next = mark;
  }
  const insert = `\n${indent}${next} `;
  const caret = state.start + insert.length;
  return { value: state.value.slice(0, state.start) + insert + state.value.slice(state.start), start: caret, end: caret };
}

const WORD_START = /^[\p{L}\p{N}]/u;

/**
 * Typing `typed` right after a bold or italic run's closing marks ("**bold**|" + "x"): a space goes
 * first, since marks glued to a letter don't close ("**bold**x" shows its stars). Null when the
 * typing needs nothing: not a letter or digit, a selection, code, or no run closing at the caret.
 */
export function spaceAfterEmphasis(state: IEditState, typed: string): IEditState | null {
  if (state.start !== state.end || !WORD_START.test(typed)) return null;
  const lines = linesOf(state.value);
  const line = lines[lineAt(lines, state.start)] as ILine;
  if (line.code || !spansOf(line).some((span) => span.closeEnd === state.start)) return null;
  const caret = state.start + 1 + typed.length;
  return { value: `${state.value.slice(0, state.start)} ${typed}${state.value.slice(state.start)}`, start: caret, end: caret };
}

// A run of 1–3 "*" or "_" around a word or words, with spaces against the marks on one side only:
// "**hello **world", "** hello**". Its text starts and ends with a letter or digit, and has a letter.
const SPACED_RUN = /(\*{1,3}|_{1,3})([ \t]*)([\p{L}\p{N}](?:[^*_\n]*?[\p{L}\p{N}])?)([ \t]*)\1/gu;

// Fixes a line can get, at most: each moves the search on, so this only guards against a rule
// that would find the same run again.
const MAX_TIDY_PASSES = 50;

/**
 * Takes the spaces out of bold and italic marks that hold them on one side ("**hello **world" →
 * "**hello** world"), as typed by hand: such marks never render. A space goes outside the marks,
 * except against punctuation or a line's edge, where it's dropped ("**hello **." → "**hello**.").
 * Only changes that make the run render, and change nothing else's formatting, are kept: "5 * 3 * 2", spaced on both sides, stays, and so do
 * code, list and heading markers, and runs that would still not render (inside words, in `code`).
 * Used on a note's text when it's added or saved, and in the preview.
 */
export function tidyEmphasis(value: string): string {
  const lines = linesOf(value);
  let changed = false;
  const out = lines.map((line) => {
    if (line.code) return line.text;
    const head = contentStart(line.text);
    let text = line.text;
    // Each fix starts the search again on the new text, after it.
    for (let from = head, pass = 0; pass < MAX_TIDY_PASSES; pass++) {
      const fixed = tidyOnce(text, head, from);
      if (!fixed) break;
      text = fixed.text;
      from = fixed.next;
      changed = true;
    }
    return text;
  });
  return changed ? out.join('\n') : value;
}

// Punctuation that sits against the word before it, or after it: no space kept there.
const CLOSING = /[\s.,;:!?)\]}'"’”…]/u;
const OPENING = /[\s(\[{'"‘“]/u;

function tidyOnce(text: string, head: number, from: number): { text: string; next: number } | null {
  const pattern = new RegExp(SPACED_RUN.source, SPACED_RUN.flags);
  pattern.lastIndex = from;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    const [whole, marks, inner, words, trailing] = match as unknown as [string, string, string, string, string];
    const at = match.index;
    const end = at + whole.length;
    pattern.lastIndex = at + 1;
    // One side only, and runs of exactly these marks. Words, not numbers alone ("5 *3 *2").
    if (!inner === !trailing || text[at - 1] === marks[0] || text[end] === marks[0] || !/\p{L}/u.test(words)) continue;
    // The spaces go outside the marks, unless that's against a space, punctuation or the line's edge.
    const before = inner && at > head && !OPENING.test(text[at - 1] ?? ' ') ? inner : '';
    // Punctuation followed by a letter starts a word (".txt"): the space stays before it.
    const closes = CLOSING.test(text[end] ?? ' ') && !/[\p{L}\p{N}]/u.test(text[end + 1] ?? '');
    const after = trailing && end < text.length && !closes ? trailing : '';
    const next = `${text.slice(0, at)}${before}${marks}${words}${marks}${after}${text.slice(end)}`;
    const wordsAt = at + before.length + marks.length;
    if (contentStart(next) !== head || RULE.test(next) !== RULE.test(text)) continue;
    const runMarks = (offset: number): boolean => offset < at + marks.length || offset >= end - marks.length;
    if (!onlyGains(text, next, wordsAt, wordsAt + words.length, (offset) => offset >= at && offset < end && runMarks(offset))) continue;
    return { text: next, next: wordsAt + words.length + marks.length + after.length };
  }
  return null;
}

// Whether the tidied line shows the same text, its words now formatted, and the rest as it was:
// the run's new marks mustn't pair with marks around it instead. Spaces aside, which move, and the
// run's marks, which were text.
function onlyGains(text: string, next: string, start: number, end: number, runMark: (offset: number) => boolean): boolean {
  const was = formatted({ start: 0, text, code: false }).filter(({ char, offset }) => !/\s/.test(char) && !runMark(offset));
  const is = formatted({ start: 0, text: next, code: false }).filter(({ char }) => !/\s/.test(char));
  if (was.length !== is.length) return false;
  let gained = false;
  for (let i = 0; i < was.length; i++) {
    const a = was[i] as (typeof was)[number];
    const b = is[i] as (typeof is)[number];
    if (a.char !== b.char) return false;
    const inside = b.offset >= start && b.offset < end;
    if (inside ? (a.em && !b.em) || (a.strong && !b.strong) : a.em !== b.em || a.strong !== b.strong) return false;
    if (inside && (a.em !== b.em || a.strong !== b.strong)) gained = true;
  }
  return gained;
}
