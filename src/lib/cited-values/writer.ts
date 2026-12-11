/**
 * The writer: the answer as delivered, from the answer as the model wrote it (CV2a, website #837; bundle revision 6
 * row 31; G0-3 = A, W4_same_cell = A, W9 = A, D11 = (a); D2's draft rule, which the seat fixes on CV2a's table).
 *
 * THE THREE CHANGES (row 31, and no other). Each reference `[cite:N]` in the text as written is read in order:
 *   - N names a value the step read (`resolve(N)`): its shown text is written there. A copy of that value the model
 *     typed directly before the reference is taken out first (`copyBefore`, D2): the copy is replaced by the shown text
 *     where it stood, inside its emphasis markers, which stay, and the reference and the spaces before it are taken
 *     out. With no copy, the reference itself is replaced by the shown text. Either way the shown text's bytes are a
 *     place of that value.
 *   - N names nothing the step read, or the reference stands inside a fenced code block or an inline code span (D11 =
 *     (a)): it is taken out, with the spaces and tabs directly before it (W9 = A). A newline is never taken out, the
 *     model's own text in code stays, and no place is recorded in code.
 * A different number, a rounded one, a copy elsewhere and a copy after the reference stay as written (G0-3 = A).
 *
 * D2's RULE, in `copyBefore`, the one place it lives: r1's draft as the seat fixed it on CV2a's table (7599135226, (a)
 * and (b)):
 *   - "Directly before" is the text just before the reference, after skipping spaces and tabs (never a newline), then
 *     one closing `)` whose `(` stands directly before the candidate (a), then one closing emphasis marker (`**`, `__`,
 *     `*`, `_`) whose opening marker stands directly before the candidate. Inside parentheses the copy is replaced
 *     there, and the `(`, the `)` and the markers stay.
 *   - A number value's copy (a number, or text that is a plain decimal number with no leading zero, `isCopyNumber`,
 *     (b)) is the longest suffix there that reads as a decimal number (an optional sign, digits with optional `,`
 *     groups of three, an optional decimal part), starting at the text's start or after a character that is not a
 *     letter, a digit, `.`, `,`, `+` or `-`; it is a copy when it is the same decimal number (separators removed,
 *     trailing fractional zeros ignored). A text cell with a leading zero ("07302") is a text value here.
 *   - A text value's copy is a suffix equal to the value's text exactly, starting at the text's start or after a
 *     character that is not a letter or a digit.
 *   - A copy never reaches back into the text an earlier reference's change covered.
 *
 * PLACES are UTF-8 byte offsets into the delivered text (CV1a-5 = A, row 21), `[start, end]` with `end` just past the
 * shown text's last byte, by the step's number, in reading order.
 */
import { isCopyNumber, sameDecimal, valueText, type CitedValue } from './value.ts';

/** A reference as the model writes it: `[cite:N]`. */
export const REFERENCE_PATTERN = /\[cite:(\d+)\]/g;

/** What the step read for one of its numbers. */
export interface ResolvedReference {
  value: CitedValue;
  shown: string;
}

export interface WrittenAnswer {
  /** The delivered text. */
  text: string;
  /** Whether the delivered text differs from the text as written. */
  changed: boolean;
  /** Each written value's places, by the step's number, UTF-8 byte offsets into `text`, in reading order. */
  places: Map<number, Array<[number, number]>>;
}

/** The fenced code blocks and inline code spans of `text`, as `[start, end)` ranges. */
export function codeRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const fence = /^ {0,3}(`{3,}|~{3,})[^\n]*$/gm;
  let open: { start: number; marker: string } | undefined;
  for (let m = fence.exec(text); m; m = fence.exec(text)) {
    const marker = m[1];
    if (!open) {
      open = { start: m.index, marker };
    } else if (marker[0] === open.marker[0] && marker.length >= open.marker.length && m[0].trim() === marker) {
      ranges.push([open.start, m.index + m[0].length]);
      open = undefined;
    }
  }
  if (open) ranges.push([open.start, text.length]);
  const inFence = (at: number) => ranges.some(([s, e]) => at >= s && at < e);
  const spans: Array<[number, number]> = [];
  const ticks = /`+/g;
  for (let m = ticks.exec(text); m; m = ticks.exec(text)) {
    if (inFence(m.index)) continue;
    const run = m[0];
    const close = new RegExp(`(?<!\`)${run}(?!\`)`, 'g');
    close.lastIndex = m.index + run.length;
    const end = close.exec(text);
    if (!end || inFence(end.index)) continue;
    spans.push([m.index, end.index + run.length]);
    ticks.lastIndex = end.index + run.length;
  }
  return [...ranges, ...spans].sort((a, b) => a[0] - b[0]);
}

const isSpaceOrTab = (c: string | undefined) => c === ' ' || c === '\t';
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const NUMBER_SUFFIX = /[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/;
const EMPHASIS = ['**', '__', '*', '_'] as const;

/** The start of the spaces and tabs directly before `at`, not before `floor`. */
function spacesBefore(text: string, at: number, floor: number): number {
  let j = at;
  while (j > floor && isSpaceOrTab(text[j - 1])) j -= 1;
  return j;
}

/**
 * D2's draft rule: the copy of `value` the model typed directly before the reference at `at`, not reaching before
 * `floor`, as `[start, end)` and the start of the spaces before the reference; or `undefined`.
 */
export function copyBefore(text: string, at: number, floor: number, value: CitedValue): { start: number; end: number; spaces: number } | undefined {
  const spaces = spacesBefore(text, at, floor);
  // D2 (a) (7599135226): one closing `)` directly before the spaces is read first, the emphasis rule inside it, and the
  // candidate counts only where its `(` stands directly before it; then the text with no parenthesis, as the draft read.
  const ends: Array<{ end: number; paren: boolean }> = [];
  if (spaces - 1 >= floor && text[spaces - 1] === ')') ends.push({ end: spaces - 1, paren: true });
  ends.push({ end: spaces, paren: false });
  const candidates: Array<{ end: number; marker: string; paren: boolean }> = [];
  for (const { end: outer, paren } of ends) {
    for (const marker of EMPHASIS) {
      if (outer - marker.length >= floor && text.slice(outer - marker.length, outer) === marker) {
        candidates.push({ end: outer - marker.length, marker, paren });
        break;
      }
    }
    candidates.push({ end: outer, marker: '', paren });
  }
  for (const { end, marker, paren } of candidates) {
    const before = text.slice(floor, end);
    let start: number | undefined;
    if (isCopyNumber(value)) {
      const m = NUMBER_SUFFIX.exec(before);
      if (m) {
        const s = floor + m.index;
        const prior = text[s - 1];
        const bounded = s === 0 || prior === undefined || !(LETTER_OR_DIGIT.test(prior) || prior === '.' || prior === ',' || prior === '+' || prior === '-');
        if (bounded && sameDecimal(m[0].replace(/,/g, ''), valueText(value))) start = s;
      }
    } else {
      const wanted = valueText(value);
      if (wanted.length > 0 && before.endsWith(wanted)) {
        const s = end - wanted.length;
        const prior = text[s - 1];
        if (s === 0 || prior === undefined || !LETTER_OR_DIGIT.test(prior)) start = s;
      }
    }
    if (start === undefined) continue;
    if (marker !== '' && !(start - marker.length >= floor && text.slice(start - marker.length, start) === marker)) continue;
    const opened = start - marker.length;
    if (paren && !(opened - 1 >= floor && text[opened - 1] === '(')) continue;
    return { start, end, spaces };
  }
  return undefined;
}

interface Edit {
  from: number;
  to: number;
  insert: string;
  /** The step's number when `insert` is a value's shown text, a place. */
  place?: number;
}

/** The answer as delivered from `written`; `resolve(N)` is what the step read for its number N, or `undefined`. */
export function writeAnswer(written: string, resolve: (n: number) => ResolvedReference | undefined): WrittenAnswer {
  const code = codeRanges(written);
  const inCode = (at: number) => code.some(([s, e]) => at >= s && at < e);
  const edits: Edit[] = [];
  let floor = 0;
  for (const m of written.matchAll(REFERENCE_PATTERN)) {
    const at = m.index;
    const end = at + m[0].length;
    const resolved = inCode(at) ? undefined : resolve(Number(m[1]));
    if (!resolved) {
      edits.push({ from: spacesBefore(written, at, floor), to: end, insert: '' });
    } else {
      const copy = copyBefore(written, at, floor, resolved.value);
      if (copy) {
        edits.push({ from: copy.start, to: copy.end, insert: resolved.shown, place: Number(m[1]) });
        edits.push({ from: copy.spaces, to: end, insert: '' });
      } else {
        edits.push({ from: at, to: end, insert: resolved.shown, place: Number(m[1]) });
      }
    }
    floor = end;
  }
  let text = '';
  let cursor = 0;
  let bytes = 0;
  const places = new Map<number, Array<[number, number]>>();
  for (const edit of edits) {
    const kept = written.slice(cursor, edit.from);
    text += kept;
    bytes += Buffer.byteLength(kept, 'utf8');
    if (edit.place !== undefined) {
      const length = Buffer.byteLength(edit.insert, 'utf8');
      const list = places.get(edit.place) ?? [];
      list.push([bytes, bytes + length]);
      places.set(edit.place, list);
    }
    text += edit.insert;
    bytes += Buffer.byteLength(edit.insert, 'utf8');
    cursor = edit.to;
  }
  text += written.slice(cursor);
  return { text, changed: text !== written, places };
}
