/**
 * The reader's view of cited values, as data (CV3a, Sprint CV-1, website #837): the list read from a route's answer or a
 * record's bytes, the check of each place against the answer text drawn, the marks' tokens, and every line the marks,
 * the detail, the list and the count line say, through the words table (`words.ts`). Pure and browser-safe: no React,
 * no DOM, no `Buffer`. The adapters build the part from here (`src/components/answer-view/adapt-*.ts`) and the view
 * draws it (`CitedValues.tsx`).
 *
 * THE PLACE CHECK. A place is `[start, end]` in UTF-8 bytes of the answer text (CV1a-5 = A). An entry is marked only
 * when every one of its places starts and ends on a character boundary of the text, lies inside it, holds exactly the
 * entry's `shown`, and overlaps no place already marked; otherwise it is marked nowhere (`unmarked`), and is still
 * listed. On a record whose `output` is a BlobRef the packager checks no place (contract §5 item 6, Q4): this check,
 * against the text the page fetched and verified, is the only one, and the record page says how many it did not mark
 * (S9).
 *
 * THE MARKS' TOKENS. Each marked place's `shown` is replaced in the markdown by a token, `U+E000`, the entry's number,
 * `U+E001`, before the markdown is parsed, so a `shown` that carries markup is never parsed as markdown or HTML; the view
 * swaps each token for its mark after parsing (B5). A text that already holds either character is drawn with no marks.
 */
import type { CitedValueEntry } from './entry.ts';
import { valueText } from './value.ts';
import { citedWord } from './words.ts';

export const MARK_OPEN = '';
export const MARK_CLOSE = '';
/** A token as it stands in the marked markdown. */
export const MARK_TOKEN = /(\d+)/g;
export const markToken = (n: number): string => `${MARK_OPEN}${n}${MARK_CLOSE}`;

const isPosition = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1;
const isOffset = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

/**
 * The list as a route or a record states it, each entry read field by field; an entry that is not well formed is left
 * out, never repaired. `undefined` for anything that is not a non-empty list.
 */
export function readCitedValues(raw: unknown): CitedValueEntry[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: CitedValueEntry[] = [];
  for (const item of raw) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) continue;
    const e = item as Record<string, unknown>;
    const value = e.value;
    const valueOk = typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value));
    const places = Array.isArray(e.places) && e.places.length > 0 && e.places.every((p) => Array.isArray(p) && p.length === 2 && isOffset(p[0]) && isOffset(p[1]))
      ? (e.places as Array<[number, number]>).map((p) => [p[0], p[1]] as [number, number])
      : undefined;
    if (!isPosition(e.n) || !valueOk || typeof e.shown !== 'string' || e.shown.length === 0 || !isPosition(e.call) || !isPosition(e.row)
      || typeof e.column !== 'string' || e.column.length === 0 || places === undefined) continue;
    out.push({ n: e.n, value: value as CitedValueEntry['value'], shown: e.shown, call: e.call, row: e.row, column: e.column, places });
  }
  return out.length > 0 ? out : undefined;
}

/** The record's list: `extensions["org.civicaitools.cited-values"].values`, read; `undefined` when absent or empty. */
export function citedValuesOfExtensions(extensions: unknown, key: string): CitedValueEntry[] | undefined {
  if (extensions === null || typeof extensions !== 'object') return undefined;
  const ext = (extensions as Record<string, unknown>)[key];
  if (ext === null || typeof ext !== 'object') return undefined;
  return readCitedValues((ext as { values?: unknown }).values);
}

/** Each UTF-8 byte offset that is a character boundary of `text`, to its string index (the end included). */
function byteBoundaries(text: string): Map<number, number> {
  const map = new Map<number, number>();
  let bytes = 0;
  let index = 0;
  map.set(0, 0);
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    bytes += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    index += ch.length;
    map.set(bytes, index);
  }
  return map;
}

export interface PlacedMarks {
  /** The text with each marked place's `shown` replaced by its token; the text itself when nothing is marked. */
  markdown: string;
  /** The numbers of the entries marked. */
  marked: ReadonlySet<number>;
}

/** The place check and the tokens (this file's header). */
export function placeMarks(text: string, entries: readonly CitedValueEntry[]): PlacedMarks {
  if (text.includes(MARK_OPEN) || text.includes(MARK_CLOSE)) return { markdown: text, marked: new Set() };
  const boundaries = byteBoundaries(text);
  const taken: Array<[number, number]> = [];
  const ranges: Array<{ from: number; to: number; n: number }> = [];
  const marked = new Set<number>();
  for (const entry of entries) {
    const mine: Array<[number, number]> = [];
    let ok = true;
    for (const [start, end] of entry.places) {
      const from = boundaries.get(start);
      const to = boundaries.get(end);
      if (from === undefined || to === undefined || to <= from || text.slice(from, to) !== entry.shown) { ok = false; break; }
      if ([...taken, ...mine].some(([s, e]) => from < e && s < to)) { ok = false; break; }
      mine.push([from, to]);
    }
    if (!ok || marked.has(entry.n)) continue;
    marked.add(entry.n);
    taken.push(...mine);
    for (const [from, to] of mine) ranges.push({ from, to, n: entry.n });
  }
  if (ranges.length === 0) return { markdown: text, marked };
  ranges.sort((a, b) => a.from - b.from);
  let markdown = '';
  let cursor = 0;
  for (const r of ranges) {
    markdown += text.slice(cursor, r.from) + markToken(r.n);
    cursor = r.to;
  }
  return { markdown: markdown + text.slice(cursor), marked };
}

// --- The part ----------------------------------------------------------------------------------------------------------

/** How a call is named in the detail and the list. */
export type CallRef =
  /** The record page: one step per call (N1.call). */
  | { kind: 'step'; call: number }
  /** A run, where a step is a round that can hold several calls (N1.round.b). */
  | { kind: 'round'; round: number; place: number }
  /**
   * A call whose step the run did not record (N1.unplaced). `index`: its place in the list after the steps, where the
   * surface draws one (a Sandbox session's step view); absent where it draws none (the live answer).
   */
  | { kind: 'unplaced'; index?: number };

export function callRefText(ref: CallRef): string {
  if (ref.kind === 'step') return citedWord('N1.call', { call: ref.call });
  if (ref.kind === 'round') return citedWord('N1.round.b', { place: ref.place, round: ref.round });
  return citedWord('N1.unplaced');
}

/** CV3b: the detail's move to the call (D7.call, D7.round.b, D7.unplaced), named as `callRefText` names the call. */
export function moveLabel(ref: CallRef): string {
  if (ref.kind === 'step') return citedWord('D7.call', { call: ref.call });
  if (ref.kind === 'round') return citedWord('D7.round.b', { place: ref.place, round: ref.round });
  return citedWord('D7.unplaced');
}

/** One entry as the reader meets it. */
export interface CitedValueView {
  n: number;
  /** The value as the record states it, as text (`valueText`). */
  value: string;
  shown: string;
  call: number;
  row: number;
  column: string;
  /** The call's row count, where the run or the record states one. */
  resultRows: number | null;
  callRef: CallRef;
  /** How many places the answer holds it at. */
  places: number;
  /** Marked in the answer (every place passed the check). */
  marked: boolean;
}

/** The answer's cited values (contract §6.1 items 3 to 6). */
export interface CitedValuesPart {
  /** A run (live or Sandbox) or a published record's page: the detail's D6 lines differ. */
  surface: 'run' | 'published';
  /** In the list's order, `n` ascending. */
  entries: CitedValueView[];
  /** The answer is markdown, so marks are drawn in it; false for a notebook cell's outputs (S11's case, CV3b). */
  marksDrawn: boolean;
  /** How many entries are not marked because a place does not hold `shown` (S9); 0 where no marks are drawn. */
  unmarked: number;
}

/** The part, from the list, the place check's result, each call's row count and each call's name. */
export function buildCitedValuesPart(args: {
  surface: 'run' | 'published';
  entries: readonly CitedValueEntry[];
  marked: ReadonlySet<number>;
  marksDrawn: boolean;
  resultRowsOf: (call: number) => number | null;
  callRefOf: (call: number) => CallRef;
}): CitedValuesPart {
  const entries = [...args.entries].sort((a, b) => a.n - b.n).map((e): CitedValueView => ({
    n: e.n,
    value: valueText(e.value),
    shown: e.shown,
    call: e.call,
    row: e.row,
    column: e.column,
    resultRows: args.resultRowsOf(e.call),
    callRef: args.callRefOf(e.call),
    places: e.places.length,
    marked: args.marked.has(e.n),
  }));
  return { surface: args.surface, entries, marksDrawn: args.marksDrawn, unmarked: args.marksDrawn ? entries.filter((e) => !e.marked).length : 0 };
}

/**
 * Each call position of a run whose steps are rounds, named by its round and its place in the round: `groupCalls[g]` is
 * the call positions round `g + 1` holds, in order. A position no round holds is unplaced.
 */
export function roundCallRefs(groupCalls: readonly (readonly number[])[], unplacedCalls?: readonly number[]): (call: number) => CallRef {
  const at = new Map<number, CallRef>();
  groupCalls.forEach((calls, g) => calls.forEach((call, i) => at.set(call, { kind: 'round', round: g + 1, place: i + 1 })));
  // CV3b: a call the surface lists after its steps, by its place in that list.
  unplacedCalls?.forEach((call, index) => { if (!at.has(call)) at.set(call, { kind: 'unplaced', index }); });
  return (call) => at.get(call) ?? { kind: 'unplaced' };
}

// --- The lines -----------------------------------------------------------------------------------------------------------

/** The mark's accessible name (M1.a). */
export const markName = (e: CitedValueView): string => citedWord('M1.a', { n: e.n, shown: e.shown });

/** Where a detail was opened: from a mark in the answer, or from the list's line (CV3c, Q-B = B2). */
export type DetailOpenedFrom = 'mark' | 'list';

/**
 * The detail, line by line (D1.a, D3, D2.a.*, D5.A, D6.*, D9.b). CV3c (W24 = C, the seat's Q-B = B2): `value`, D3, is
 * `null` where the value's text equals the text shown where the detail opened, the mark's text (`shown`) from a mark or
 * the list line's text (`listShown`, cut at 120 characters with L5) from the list, since the reader already reads it
 * there; it is drawn wherever the two differ (a number shown with separators, a decimal shown with a trailing zero, a
 * value the list cut).
 */
export function detailLines(e: CitedValueView, surface: CitedValuesPart['surface'], from: DetailOpenedFrom): {
  heading: string; value: string | null; where: string; kept: string; again: string[]; states: string;
} {
  const callRef = callRefText(e.callRef);
  const where = e.resultRows === null
    ? citedWord('D2.a.unknown', { row: e.row, callRef, column: e.column })
    : e.resultRows === 1
      ? citedWord('D2.a.one', { callRef, column: e.column })
      : citedWord('D2.a.many', { row: e.row, resultRows: e.resultRows, callRef, column: e.column });
  return {
    heading: citedWord('D1.a', { n: e.n }),
    value: e.value === (from === 'list' ? listShown(e) : e.shown) ? null : citedWord('D3', { value: e.value }),
    where,
    kept: citedWord('D5.A'),
    again: surface === 'published' ? [citedWord('D6.record.A'), citedWord('D6.where.record')] : [citedWord('D6.run')],
    states: citedWord('D9.b', { callRef }),
  };
}

/** The longest `shown` a list line carries before it is cut (L5). */
export const LIST_SHOWN_LIMIT = 120;

/** The text a list line shows for the value: `shown`, cut at 120 characters with L5 where it is longer. */
export function listShown(e: Pick<CitedValueView, 'shown'>): string {
  const chars = Array.from(e.shown);
  return chars.length > LIST_SHOWN_LIMIT ? `${chars.slice(0, LIST_SHOWN_LIMIT).join('')}${citedWord('L5')}` : e.shown;
}

/** One line of the list (L2.a, L2.a.unknown, with L4 for a marked entry at several places and L5 for a long value). */
export function listLine(e: CitedValueView): string {
  const shown = listShown(e);
  const callRef = callRefText(e.callRef);
  const line = e.resultRows === null
    ? citedWord('L2.a.unknown', { n: e.n, shown, callRef, row: e.row, column: e.column })
    : citedWord('L2.a', { n: e.n, shown, callRef, row: e.row, resultRows: e.resultRows, column: e.column });
  // CV3c (W27 = B): "shown {p} times in the answer" only where the answer shows it there, a marked entry.
  return e.marked && e.places > 1 ? `${line} · ${citedWord('L4', { p: e.places })}` : line;
}

/** The count line (C1.a.*): the list's distinct entries (W4_same_cell = A), in the surface's form (W16 = B). */
export const countLine = (count: number, surface: CitedValuesPart['surface'] = 'run'): string =>
  (count === 1 ? citedWord('C1.a.one', {}, surface) : citedWord('C1.a.many', { count }, surface));
/** CV3b: the line over the list where the answer is a notebook cell's outputs, so no mark is drawn (S11.*, W18 = B). */
export const outputsLine = (count: number): string => (count === 1 ? citedWord('S11.one') : citedWord('S11.many', { count }));
/** The list's disclosure (L3.*). */
export const listToggle = (count: number): string => (count === 1 ? citedWord('L3.one') : citedWord('L3.many', { count }));
/** The list's heading (L1.a). */
export const listHeading = (): string => citedWord('L1.a');
/** The record page's line for entries not marked (S9.*). */
export const unmarkedLine = (j: number): string => (j === 1 ? citedWord('S9.one') : citedWord('S9.many', { j }));
