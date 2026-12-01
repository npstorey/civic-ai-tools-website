// CV0's classifier: what a numeral is (CV0's written rule, section 2), its class (section 3) and the notebook count's
// test on one figure (section 5). Pure functions; no network, no model, no file read.
//
// A PORT, NOT A NEW BUILD. This file is the rule's reference implementation (`r/numerals.mjs`, sha256 9f7d5ac2…,
// committed beside the rule in the planning repository), ported whole and read against the rule's text, sections 2 to
// 5. Where the two differ the text wins, and the port follows the text. Two differences were found and are changed here:
//   - the spelled-out tally (section 2.2) counts number words no numeral claimed. The reference also counted the
//     multiplier word of a numeral (`million` in `$1.2 million`), so it tallies planted run A at 2 where the text gives 1;
//   - the approximating words (section 3.4, "Tolerance") are the rule's list. The reference also accepted `approx.`,
//     `≥` and `≤`, which the rule does not name, and matched a word's tail (`moreover`, `handsome`) as the word;
//     `APPROXIMATION` below names only the rule's words, each as a whole word. ("just over" and "just under" end in
//     the rule's `over` and `under`, so they match either way.)
// `planted.test.mjs` pins the port on the rule's planted runs A to D (section 4).
//
// A run, as the classifier reads it:
//   { question, answer,
//     calls: [{ name, args, failed?, result? (the whole result text, as the source returned it),
//               shown?: { rows, characters } (the run's per-call record of the tool message the AI received: the rows
//                                             it showed, `null` where it showed no whole number of rows) }],
//     mapCounts?: { returned, drawn, withoutLocation, beyondCap },   // a map run's present step
//     assertedDate?: 'YYYY-MM-DD',                                    // the date the site told the AI (the row's own field)
//     bound?: 50000, numbered?: boolean }                             // only for a call with no `shown`: the cut's port
//
// Folded 2026-11-30 after the check of the draft (rule.md, section 14): the bases `key-cell` and `cell-not-shown`, the
// mark `notShown` on classes 2 and 3, keys and coordinates kept out of class 2 and of the operands, a present step's
// arguments kept out of the echoes, near misses and full-width marks claimed before numbers, two decoys on every
// number a result explains or nothing does, and the notebook count's headline on the first derivation.

export const RULE = 'cv0-rule/2';
export const MAP_POINT_CAP = 1000;
export const DEFAULT_BOUND = 50_000;

const MONTHS = {
  January: 1, Jan: 1, February: 2, Feb: 2, March: 3, Mar: 3, April: 4, Apr: 4, May: 5, June: 6, Jun: 6, July: 7, Jul: 7,
  August: 8, Aug: 8, September: 9, Sep: 9, Sept: 9, October: 10, Oct: 10, November: 11, Nov: 11, December: 12, Dec: 12,
};
const MON = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|');
const NUMBER_WORDS = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const MULTIPLIER = { k: 1e3, K: 1e3, M: 1e6, B: 1e9, bn: 1e9, thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12 };
export const MAP_WORDS = /\b(map|maps|mapped|mapping|plotted|plot|pins?|markers?|points?|located|locations?|coordinates?)\b/i;
const RATIO_CUE = /^\s*(times\b|×|x\b|-?fold\b)/i;
const EPS = 1e-9;
const same = (a, b) => Math.abs(a - b) <= EPS * Math.max(1, Math.abs(a), Math.abs(b));

/** A reference that is not the plan's form: a square or full-width bracket, `cite`, up to 24 more characters, a bracket. */
export const NEAR_MISS = /[[【]\s*cite[^\]】\n]{0,24}[\]】]/gi;
/** A full-width mark, as the harness's citation check reads one (`eval-checks.mjs:141`). */
export const FULL_WIDTH_MARK = /【[^】]*】/g;

// --- A column's kind: `key`, `coordinate` or `plain` (rule.md, section 3.1) ----------------------------------------------

/** A name's tokens: split at anything that is not a letter or a digit, and between a lower-case letter or digit and a capital. */
export const nameTokens = (name) => String(name).replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
export const KEY_ANYWHERE = ['zip', 'zipcode', 'postcode', 'postal', 'bin', 'bbl', 'fips', 'geoid', 'objectid', 'rowid', 'uid', 'uuid', 'guid', 'fid', 'gid', 'camis', 'ward', 'district', 'precinct', 'tract', 'phone'];
export const KEY_LAST = ['id', 'key', 'code'];
export const KEY_LAST_OF_SEVERAL = ['number', 'num', 'nbr', 'no', 'block', 'lot'];
export const COORDINATE_ANYWHERE = ['latitude', 'lat', 'longitude', 'lon', 'lng', 'coordinate', 'coordinates', 'coord', 'location', 'point', 'geom', 'geometry', 'geocoded'];
export const COORDINATE_LAST = ['long'];
export const COORDINATE_WHOLE = ['x', 'y'];
/** `key`: the name says the column names things (a ZIP code, a record key). `coordinate`: it places them. Else `plain`. */
export function columnKind(name) {
  const tokens = nameTokens(name);
  if (tokens.length === 0) return 'plain';
  const last = tokens.at(-1);
  if (tokens.some((t) => KEY_ANYWHERE.includes(t)) || KEY_LAST.includes(last) || (tokens.length >= 2 && KEY_LAST_OF_SEVERAL.includes(last))) return 'key';
  if (tokens.some((t) => COORDINATE_ANYWHERE.includes(t)) || COORDINATE_LAST.includes(last) || (tokens.length === 1 && COORDINATE_WHOLE.includes(last))) return 'coordinate';
  return 'plain';
}
/** The kind of a value from every name above it, the column first: the first that is not `plain`. */
const kindOfNames = (names) => names.map(columnKind).find((k) => k !== 'plain') ?? 'plain';

/** Same-length normalization: U+2010 and U+2011, the hyphens some models write in place of the ASCII one. */
export function normalize(text) {
  return String(text ?? '').replace(new RegExp('[' + String.fromCharCode(0x2010, 0x2011) + ']', 'g'), '-');
}

/** The units a text is read in: sentences and lines (OF-1's sample script split the same way). `[start, end)` each. */
export function unitsOf(text) {
  const units = [];
  const re = /(?<=[.!?])\s+|\n+/g;
  let from = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > from) units.push({ start: from, end: m.index });
    from = m.index + m[0].length;
  }
  if (from < text.length) units.push({ start: from, end: text.length });
  return units;
}

function contextMap(text) {
  // 'c' code (fenced block or inline span), 't' table line, 'p' prose.
  const ctx = new Array(text.length).fill('p');
  let fenced = false;
  let at = 0;
  for (const line of text.split('\n')) {
    const end = at + line.length;
    const trimmed = line.trimStart();
    if (trimmed.startsWith('```')) {
      fenced = !fenced;
      for (let i = at; i < end; i++) ctx[i] = 'c';
    } else if (fenced) {
      for (let i = at; i < end; i++) ctx[i] = 'c';
    } else {
      if (trimmed.startsWith('|')) for (let i = at; i < end; i++) ctx[i] = 't';
      for (const m of line.matchAll(/`[^`\n]+`/g)) for (let i = at + m.index; i < at + m.index + m[0].length; i++) ctx[i] = 'c';
    }
    at = end + 1;
  }
  return ctx;
}

const validDate = (m, d) => m >= 1 && m <= 12 && (d === undefined || (d >= 1 && d <= 31));
const year2 = (y) => (y.length === 2 ? 2000 + Number(y) : Number(y));

/**
 * Tokenize a text. Returns `{ numerals, skipped, numberWords }`:
 *   numerals: kind 'number' | 'date' | 'time', each with `start`, `end`, `text`;
 *   skipped: the digit strings that are not numerals, each with its reason;
 *   numberWords: how many spelled-out numbers the text holds (tallied, never classified).
 */
export function tokenize(raw, options = {}) {
  const text = normalize(raw);
  const taken = new Array(text.length).fill(false);
  const numerals = [];
  const skipped = [];
  const free = (s, e) => { for (let i = s; i < e; i++) if (taken[i]) return false; return true; };
  const take = (s, e) => { for (let i = s; i < e; i++) taken[i] = true; };
  const skip = (re, why, test) => {
    for (const m of text.matchAll(re)) {
      const s = m.index, e = s + m[0].length;
      if (!free(s, e) || (test && !test(m))) continue;
      take(s, e);
      if (/\d/.test(m[0])) skipped.push({ start: s, end: e, text: m[0], why });
    }
  };
  const date = (s, e, parts) => numerals.push({ kind: 'date', start: s, end: e, text: text.slice(s, e), ...parts });

  // 1. Addresses and marks.
  skip(/https?:\/\/[^\s<>()[\]"'`]+/g, 'url');
  if (options.referencePattern) skip(new RegExp(options.referencePattern, 'g'), 'citing-reference');
  skip(NEAR_MISS, 'near-miss-reference');
  skip(FULL_WIDTH_MARK, 'full-width-mark');
  skip(/(?<!\])\[(\d{1,3})\](?!\()/g, 'reference-mark');
  skip(/\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g, 'identifier');

  // 2. Dates and times: one numeral per date, never one per part.
  for (const m of text.matchAll(/(?<![\w-])(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?(?![\w-])/g)) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (!validDate(mo, d) || !free(m.index, m.index + m[0].length)) continue;
    take(m.index, m.index + m[0].length);
    date(m.index, m.index + m[0].length, { y, m: mo, d, ...(m[4] !== undefined ? { h: Number(m[4]), min: Number(m[5]) } : {}) });
  }
  for (const m of text.matchAll(/(?<![\w/])(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?![\w/])/g)) {
    const [mo, d] = [Number(m[1]), Number(m[2])];
    if (!validDate(mo, d) || !free(m.index, m.index + m[0].length)) continue;
    take(m.index, m.index + m[0].length);
    date(m.index, m.index + m[0].length, { y: year2(m[3]), m: mo, d });
  }
  for (const m of text.matchAll(/(?<![\w/.])(\d{1,2})\/(\d{1,2})(?![\w/])/g)) {
    const [mo, d] = [Number(m[1]), Number(m[2])];
    if (!validDate(mo, d) || !free(m.index, m.index + m[0].length)) continue;
    take(m.index, m.index + m[0].length);
    date(m.index, m.index + m[0].length, { m: mo, d });
  }
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2})\\s+(${MON})\\.?,?\\s+(\\d{4})\\b`, 'g'))) {
    const d = Number(m[1]);
    if (!validDate(MONTHS[m[2]], d) || !free(m.index, m.index + m[0].length)) continue;
    take(m.index, m.index + m[0].length);
    date(m.index, m.index + m[0].length, { y: Number(m[3]), m: MONTHS[m[2]], d });
  }
  const DAY = '(\\d{1,2})(?:st|nd|rd|th)?';
  for (const m of text.matchAll(new RegExp(`\\b(${MON})\\.?\\s+${DAY}(?:(\\s*(?:–|—|-|to|through|and|&)\\s*)${DAY})?(?:,?\\s+(\\d{4}))?(?!\\d)`, 'gd'))) {
    const mo = MONTHS[m[1]];
    const d1 = Number(m[2]);
    const d2 = m[4] !== undefined ? Number(m[4]) : undefined;
    const y = m[5] !== undefined ? Number(m[5]) : undefined;
    const s = m.index, e = s + m[0].length;
    if (!validDate(mo, d1) || (d2 !== undefined && !validDate(mo, d2)) || !free(s, e)) continue;
    take(s, e);
    if (d2 === undefined) date(s, e, { ...(y !== undefined ? { y } : {}), m: mo, d: d1 });
    else {
      const split = m.indices[4][0];
      date(s, m.indices[2][1], { ...(y !== undefined ? { y } : {}), m: mo, d: d1 });
      date(split, e, { ...(y !== undefined ? { y } : {}), m: mo, d: d2 });
    }
  }
  for (const m of text.matchAll(new RegExp(`\\b(${MON})\\.?,?\\s+(\\d{4})\\b`, 'g'))) {
    if (!free(m.index, m.index + m[0].length)) continue;
    take(m.index, m.index + m[0].length);
    date(m.index, m.index + m[0].length, { y: Number(m[2]), m: MONTHS[m[1]] });
  }
  for (const m of text.matchAll(/(?<![\d:.])(\d{1,2}):(\d{2})(?::\d{2})?(?:\s?(AM|PM|am|pm|a\.m\.|p\.m\.))?(?![\d:])/g)) {
    let h = Number(m[1]);
    const min = Number(m[2]);
    if (h > 23 || min > 59 || !free(m.index, m.index + m[0].length)) continue;
    const half = m[3]?.toLowerCase().replace(/\./g, '');
    if (half === 'pm' && h < 12) h += 12;
    if (half === 'am' && h === 12) h = 0;
    take(m.index, m.index + m[0].length);
    numerals.push({ kind: 'time', start: m.index, end: m.index + m[0].length, text: m[0], h, min });
  }

  // 3. Names that carry digits.
  skip(/(?<![A-Za-z0-9-])[a-z0-9]{4}-[a-z0-9]{4}(?![A-Za-z0-9-])/g, 'identifier', (m) => /\d/.test(m[0]) && /[a-z]/.test(m[0]));
  skip(/\b[A-Z]{2,}-\d[A-Za-z0-9]*(?:-[A-Za-z0-9]+)*/g, 'identifier');
  skip(/\b[A-Za-z_][A-Za-z0-9_]*\/\d+\b/g, 'identifier');
  skip(/(?<![A-Za-z0-9_])\d+(?:st|nd|rd|th)(?![A-Za-z0-9_])/g, 'ordinal');
  skip(/(?<![A-Za-z0-9_])[A-Za-z_][A-Za-z0-9_]*\d[A-Za-z0-9_]*(?:[.\-/]\d+[A-Za-z0-9_]*)*/g, 'identifier');
  // Digits with letters attached (`85727B0003`, `40ft`, `3pm`, `15min`, `1990s`): not read, and tallied under their own
  // reason, since some are quantities the tokenizer cannot read and some are names.
  skip(/(?<![A-Za-z0-9_.,])\d+[A-Za-z_][A-Za-z0-9_]*/g, 'digits-with-letters', (m) => !/^\d+(?:k|K|M|B|bn|x)$/.test(m[0]));

  // 4. Numbering the writer added: ordered-list markers, and a table's rank column.
  skip(/^[ \t]*(?:#{1,6}[ \t]+)?(?:[-*+][ \t]+)?\d{1,3}[.)](?=[ \t])/gm, 'list-marker');
  for (const cell of rankCells(text)) {
    if (!free(cell.start, cell.end)) continue;
    take(cell.start, cell.end);
    skipped.push({ ...cell, why: 'list-marker' });
  }

  // 5. Numbers.
  const NUMBER = /(?<![A-Za-z0-9_])([-−](?=[\d$€£]|US\$))?(US\$|\$|€|£)?(\d{1,3}(?:,\d{3})+(?!\d)|\d+)(\.\d+)?(?:[\u00a0\u202f]?(k|K|M|B|bn)(?![A-Za-z0-9_])|\s+(thousand|million|billion|trillion)\b)?(\s?%|\s+percent\b|\s+per\s?cent\b)?/g;
  for (const m of text.matchAll(NUMBER)) {
    const s = m.index, e = s + m[0].length;
    if (!free(s, e)) continue;
    take(s, e);
    const core = m[3].replace(/,/g, '');
    const decimals = m[4] ? m[4].length - 1 : 0;
    const multiplier = MULTIPLIER[m[5] ?? m[6]] ?? 1;
    const magnitude = Number(core + (m[4] ?? '')) * multiplier;
    numerals.push({
      kind: 'number', start: s, end: e, text: m[0],
      value: m[1] ? -magnitude : magnitude,
      decimals, multiplier,
      zeros: decimals === 0 ? (core.match(/0+$/)?.[0].length ?? 0) : 0,
      integerCore: decimals === 0 && core !== '0',
      percent: Boolean(m[7]), currency: Boolean(m[2]), negative: Boolean(m[1]),
      after: text.slice(e, e + 12), before: text.slice(Math.max(0, s - 24), s),
      // `311` and `911` written bare are most often a service's name. The class is not changed; the report gives
      // every class with and without the numerals that carry this mark.
      ...(m[0] === '311' || m[0] === '911' ? { serviceNumber: true } : {}),
    });
  }

  numerals.sort((a, b) => a.start - b.start);
  const ctx = contextMap(text);
  const units = unitsOf(text);
  for (const n of numerals) {
    n.context = { c: 'code', t: 'table', p: 'prose' }[ctx[n.start]];
    n.unit = units.findIndex((u) => n.start >= u.start && n.start < u.end);
    n.unitText = n.unit >= 0 ? text.slice(units[n.unit].start, units[n.unit].end) : '';
  }
  // The spelled-out tally counts words no numeral claimed: the multiplier word of `$1.2 million` is part of that
  // numeral (section 2.2), not a spelled-out number. (The reference counted it too, and gave planted run A 2, not 1.)
  const numberWords = [...text.matchAll(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|hundred|thousand|million|billion|half|double|doubled|triple|tripled|twice|dozen)\b/gi)].filter((m) => free(m.index, m.index + m[0].length)).length;
  return { numerals, skipped, numberWords, text };
}

/** A markdown table's rank column: header `#`, `Rank`, `No.` or `Position`, and body cells 1..n in order. */
function rankCells(text) {
  const out = [];
  const lines = [];
  let at = 0;
  for (const line of text.split('\n')) { lines.push({ line, at }); at += line.length + 1; }
  const cellsOf = ({ line, at: lineAt }) => {
    const cells = [];
    let from = line.indexOf('|');
    while (from >= 0) {
      const to = line.indexOf('|', from + 1);
      if (to < 0) break;
      cells.push({ text: line.slice(from + 1, to), start: lineAt + from + 1 });
      from = to;
    }
    return cells;
  };
  for (let i = 0; i + 2 < lines.length; i++) {
    if (!lines[i].line.trimStart().startsWith('|') || !/^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1].line)) continue;
    const header = cellsOf(lines[i]);
    let j = i + 2;
    const body = [];
    while (j < lines.length && lines[j].line.trimStart().startsWith('|')) body.push(cellsOf(lines[j++]));
    header.forEach((h, col) => {
      if (!/^\s*\**\s*(#|rank|no\.?|position|pos\.?)\s*\**\s*$/i.test(h.text)) return;
      const found = body.map((row) => {
        const cell = row[col];
        const m = cell?.text.match(/^(\s*\**\s*)(\d{1,3})(\.?\s*\**\s*)$/);
        return m ? { n: Number(m[2]), start: cell.start + m[1].length, end: cell.start + m[1].length + m[2].length, text: m[2] } : null;
      });
      const ranks = found.filter(Boolean);
      const noOtherDigits = body.every((row, k) => found[k] || !/\d/.test(row[col]?.text ?? ''));
      if (ranks.length >= 2 && noOtherDigits && ranks.every((f, k) => f.n === k + 1)) out.push(...ranks.map(({ start, end, text: t }) => ({ start, end, text: t })));
    });
    i = j - 1;
  }
  return out;
}

// --- What a run's question, arguments and results hold ----------------------------------------------------------------

const NUMERIC_TEXT = /^\s*[-+]?\d+(\.\d+)?\s*$/;
const ISO_TEXT = /^\s*(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?\s*$/;
const wordsOf = (text) => new Set((String(text).toLowerCase().match(/[a-z]{4,}/g) ?? []));

/** The rows of a result, as the loop and the present step read one (`run-tool-loop.ts:967-979`, `plain-map.ts:97-112`). */
export function rowsOf(resultText) {
  let parsed;
  try { parsed = JSON.parse(resultText); } catch { return { parsed: undefined, rows: undefined, envelope: false }; }
  const rows = Array.isArray(parsed) ? parsed
    : parsed !== null && typeof parsed === 'object' && Array.isArray(parsed.data) ? parsed.data : undefined;
  if (!rows || !rows.every((r) => r !== null && typeof r === 'object' && !Array.isArray(r))) return { parsed, rows: undefined, envelope: false };
  return { parsed, rows, envelope: !Array.isArray(parsed) };
}

export function columnsOf(rows) {
  const columns = [];
  const seen = new Set();
  for (const row of rows) for (const key of Object.keys(row)) if (!seen.has(key)) { seen.add(key); columns.push(key); }
  return columns;
}

/** The scalar read as a whole value: `{ number }`, `{ date }`, or `{ text }`. */
function wholeOf(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return { number: value, decimals: (String(value).split('.')[1] ?? '').length };
  if (typeof value !== 'string') return null;
  if (NUMERIC_TEXT.test(value)) return { number: Number(value), decimals: (value.trim().split('.')[1] ?? '').length };
  const iso = value.match(ISO_TEXT);
  if (iso && validDate(Number(iso[2]), Number(iso[3]))) {
    return { date: { y: Number(iso[1]), m: Number(iso[2]), d: Number(iso[3]), ...(iso[4] !== undefined ? { h: Number(iso[4]), min: Number(iso[5]) } : {}) } };
  }
  return { text: value };
}

/** Every value a result holds, each with where it sits. */
export function valuesOfResult(resultText, call) {
  const out = { whole: [], parts: [], rows: undefined, columns: [], rowCount: undefined };
  const { parsed, rows, envelope } = rowsOf(resultText);
  const add = (value, where) => {
    const w = wholeOf(value);
    if (!w) return;
    if (w.text !== undefined) {
      const t = tokenize(w.text);
      const words = wordsOf(w.text);
      for (const n of t.numerals) out.parts.push({ ...n, where, words });
    } else out.whole.push({ ...w, where });
  };
  // `names`: every name above the value, the column first; an array's positions are not names.
  const walk = (value, where, names) => {
    if (value !== null && typeof value === 'object') {
      const inArray = Array.isArray(value);
      for (const [k, v] of inArray ? value.entries() : Object.entries(value)) walk(v, { ...where, path: `${where.path ?? ''}/${k}`, basis: where.basis === 'cell' ? 'nested' : where.basis }, inArray ? names : [...names, k]);
    } else add(value, { ...where, kind: kindOfNames(names) });
  };
  if (parsed === undefined) {
    const t = tokenize(resultText);
    const words = wordsOf(resultText);
    for (const n of t.numerals) out.parts.push({ ...n, where: { call, basis: 'outside-rows', kind: 'plain' }, words });
    return out;
  }
  if (rows) {
    out.rows = rows;
    out.columns = columnsOf(rows);
    out.rowCount = rows.length;
    rows.forEach((row, r) => { for (const [column, value] of Object.entries(row)) walk(value, { call, row: r + 1, column, basis: 'cell' }, [column]); });
    if (envelope) for (const [k, v] of Object.entries(parsed)) if (k !== 'data') walk(v, { call, path: `/${k}`, basis: 'outside-rows' }, [k]);
  } else walk(parsed, { call, path: '', basis: 'outside-rows' }, []);
  return out;
}

/** The numerals of a question or of a call's arguments: numbers (number words two to twelve included), dates, times. */
export function numeralsOfSource(value) {
  const out = { numbers: [], dates: [], times: [] };
  const read = (text) => {
    const t = tokenize(text);
    for (const n of t.numerals) {
      if (n.kind === 'number') out.numbers.push({ value: n.value, decimals: n.decimals });
      else if (n.kind === 'date') { out.dates.push(n); if (n.h !== undefined) out.times.push({ h: n.h, min: n.min }); }
      else out.times.push({ h: n.h, min: n.min });
    }
    for (const m of normalize(text).matchAll(/\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/gi)) out.numbers.push({ value: NUMBER_WORDS[m[1].toLowerCase()], decimals: 0 });
  };
  const walk = (v) => {
    if (typeof v === 'string') read(v);
    else if (typeof v === 'number' && Number.isFinite(v)) out.numbers.push({ value: v, decimals: (String(v).split('.')[1] ?? '').length });
    else if (v !== null && typeof v === 'object') for (const x of Array.isArray(v) ? v : Object.values(v)) walk(x);
  };
  walk(value);
  return out;
}

// --- The cut (a port of `run-tool-loop.ts:858-952` at 1237fc8; `classify.test.mjs` checks it against the loop itself) -----

/**
 * What the loop sends the AI for a row-shaped result under `bound`: the rows shown, the characters of the body and its
 * marker (the call number's line not counted), whether rows were dropped, and the layout.
 *   `source`: the result as returned, since it fits (`:859`), in the source's own layout, which may be indented.
 *   `compact`: the loop parsed and re-serialized it (`:861-875`), which it does to any result over the bound, whether
 *              rows are then dropped or not.
 *   `characters`: no whole number of rows fits, or the result holds no row, so the loop cut by characters (`:881-882`)
 *              and showed no row count.
 */
export function shownView(resultText, bound) {
  const { parsed, rows, envelope } = rowsOf(resultText);
  if (!rows) return undefined;
  if (resultText.length <= bound) return { rows: rows.length, characters: resultText.length, cut: false, layout: 'source' };
  const byCharacters = { rows: undefined, characters: bound + `\n[Truncated: result was ${resultText.length} characters]`.length, cut: true, layout: 'characters' };
  if (rows.length === 0) return byCharacters;
  const render = (kept) => (envelope ? JSON.stringify({ ...parsed, data: kept }) : JSON.stringify(kept));
  const fits = (count) => render(rows.slice(0, count)).length <= bound;
  if (fits(rows.length)) return { rows: rows.length, characters: render(rows).length, cut: false, layout: 'compact' };
  let low = 0, high = 1;
  while (high < rows.length && fits(high)) { low = high; high *= 2; }
  if (high > rows.length) high = rows.length;
  while (high - low > 1) { const mid = Math.floor((low + high) / 2); if (fits(mid)) low = mid; else high = mid; }
  // Zero rows that still do not fit sends the loop to a character cut (`:903`, then `:881-882`).
  const body = render(rows.slice(0, low));
  if (body.length > bound) return byCharacters;
  return { rows: low, characters: body.length + `\n[Truncated: showing ${low} of ${rows.length} rows]`.length, cut: true, layout: 'compact' };
}

/** The rows the loop shows of a row-shaped result under `bound`; `undefined` when it is not rows or is cut by characters. */
export function shownRows(resultText, bound) {
  return shownView(resultText, bound)?.rows;
}

// --- Matching ---------------------------------------------------------------------------------------------------------

/** The date `token` states, against a date a source states: every part the token states is the source's. */
const dateMatches = (token, source) => ['y', 'm', 'd'].every((k) => token[k] === undefined || token[k] === source[k]);
const fullDate = (t) => t.y !== undefined && t.m !== undefined && t.d !== undefined;
const dayBefore = ({ y, m, d }) => { const t = new Date(Date.UTC(y, m - 1, d - 1)); return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() }; };
const plainYear = (n) => n.kind === 'number' && n.integerCore && n.multiplier === 1 && !n.percent && !n.currency && !n.negative && n.value >= 1900 && n.value <= 2100 && !/,/.test(n.text);

/** The quanta a numeral's own form allows for a rounding: its last written digit, or for an integer its trailing zeros. */
function quanta(n) {
  if (n.decimals > 0 || n.multiplier > 1) return [n.multiplier * 10 ** -n.decimals];
  return Array.from({ length: n.zeros + 1 }, (_, k) => 10 ** k);
}

/** Whether numeral `n` is a rounding of `y`: `strict` asks for correct rounding to the last written digit. */
export function isRounding(n, y, strict = false) {
  const a = n.value;
  if (same(a, y)) return false;
  if (strict) return Math.abs(a - y) <= quanta(n)[0] / 2 + EPS;
  return Math.abs(a - y) <= 0.05 * Math.abs(y) + EPS && quanta(n).some((q) => Math.abs(a - y) < q - EPS);
}

// --- The classifier ---------------------------------------------------------------------------------------------------

export function classify(run, options = {}) {
  const t = tokenize(run.answer, options);
  const question = numeralsOfSource(run.question);
  const calls = run.calls.map((call, i) => {
    const position = i + 1;
    const usable = !call.failed && typeof call.result === 'string';
    const values = usable ? valuesOfResult(call.result, position) : { whole: [], parts: [], rows: undefined, columns: [], rowCount: undefined };
    // A column the call's own arguments compute is a measure whatever its name (`count(*) as num`), never a key.
    const measures = new Set(measureColumnsOf(call.args, values.columns));
    for (const v of [...values.whole, ...values.parts]) if (v.where.column !== undefined && measures.has(v.where.column)) v.where.kind = 'plain';
    // The rows the AI was shown: the run's per-call record; the port of the cut where a run has no record (the planted runs).
    const bound = (run.bound ?? DEFAULT_BOUND) - (run.numbered ? `[call ${position}]\n`.length : 0);
    const recorded = call.shown !== undefined && call.shown !== null;
    const shown = !usable ? undefined : recorded ? (Number.isInteger(call.shown.rows) ? call.shown.rows : undefined) : shownRows(call.result, bound);
    // A present step's arguments are the site's own numbering (a call's position, a row's), not a source of echoes.
    const ownStep = call.name === 'present_result' || String(call.name).endsWith('__present_result');
    return { position, call, args: ownStep ? { numbers: [], dates: [], times: [] } : numeralsOfSource(call.args ?? {}), values, shown };
  });
  const counts = run.mapCounts ?? null;
  const pools = buildPools(calls);
  /** Whether a value sits in a row the AI was not shown. A result cut by characters shows no whole row. */
  const notShown = (c, where) => where.row !== undefined && where.row > (c.shown ?? 0);
  const isKeyCell = (where) => where.basis === 'cell' && where.kind === 'key';

  const fitsOf = (n) => {
    const fits = [];
    const add = (cls, basis, source) => fits.push({ class: cls, basis, ...(source ? { source } : {}) });
    const isNumber = n.kind === 'number';
    const plain = isNumber && n.multiplier === 1;

    // T1. The question.
    // A multiple (3.1x, 2 times) is no echo of a number in the question or the arguments, and a numeral written with
    // decimals echoes only a number written with decimals.
    const echoes = (v) => !RATIO_CUE.test(n.after ?? '') && same(v.value, n.value) && (n.decimals === 0 || v.decimals > 0);
    if (isNumber && question.numbers.some(echoes)) add(4, 'question');
    else if (plainYear(n) && question.dates.some((d) => d.y === n.value)) add(4, 'question');
    else if (n.kind === 'date' && question.dates.some((d) => dateMatches(n, d))) add(4, 'question');
    else if (n.kind === 'time' && question.times.some((x) => x.h === n.h && x.min === n.min)) add(4, 'question');

    // T2. What the site stated about the map, in a sentence about the map.
    if (isNumber && plain && counts && MAP_WORDS.test(n.unitText)) {
      const key = ['returned', 'drawn', 'withoutLocation', 'beyondCap'].find((k) => same(counts[k], n.value));
      if (key) add(5, 'map-count', { count: key });
      else if (same(MAP_POINT_CAP, n.value)) add(5, 'map-cap');
    }

    // T3. The run, in order: each call's arguments, then its result. Three passes over the calls: first the arguments
    // and the values the AI was shown that are not a key column's cells; then the shown cells of key columns
    // (`key-cell`); then the values in rows the AI was not shown (`cell-not-shown`).
    const keyCells = [];
    const notShownCells = [];
    const place = (c, matches, part) => {
      const keyed = (v) => !part && isKeyCell(v.where); // a whole value that is a key column's cell
      const first = matches.find((v) => !notShown(c, v.where) && !keyed(v));
      const key = matches.find((v) => !notShown(c, v.where) && keyed(v));
      const late = matches.find((v) => notShown(c, v.where));
      if (first) add(1, part ? 'part-of-text' : first.where.basis, first.where);
      if (key) keyCells.push({ class: 1, basis: 'key-cell', source: key.where });
      if (late) notShownCells.push({ class: 1, basis: 'cell-not-shown', source: late.where });
    };
    for (const c of calls) {
      if (isNumber && c.args.numbers.some(echoes)) add(4, 'arguments', { call: c.position });
      else if (plainYear(n) && c.args.dates.some((d) => d.y === n.value)) add(4, 'arguments', { call: c.position });
      else if (n.kind === 'date' && c.args.dates.some((d) => dateMatches(n, d))) add(4, 'arguments', { call: c.position });
      else if (n.kind === 'date' && c.args.dates.some((d) => fullDate(d) && dateMatches(n, dayBefore(d)))) add(4, 'arguments-day-before', { call: c.position });
      else if (n.kind === 'time' && c.args.times.some((x) => x.h === n.h && x.min === n.min)) add(4, 'arguments', { call: c.position });

      if (plain) place(c, c.values.whole.filter((v) => v.number !== undefined && same(v.number, n.value)), false);
      if (n.kind === 'date' && fullDate(n)) place(c, c.values.whole.filter((v) => v.date && dateMatches(n, v.date)), false);
      const unitWords = wordsOf(n.unitText);
      place(c, c.values.parts.filter((p) =>
        [...p.words].some((word) => unitWords.has(word)) &&
        ((plain && p.kind === 'number' && p.multiplier === 1 && same(p.value, n.value)) || (n.kind === 'date' && p.kind === 'date' && dateMatches(n, p)))), true);
    }
    fits.push(...keyCells, ...notShownCells);

    // T4. A call's row count, and the rows the AI was shown of a result that was cut.
    if (isNumber && plain) {
      for (const c of calls) {
        if (c.values.rowCount !== undefined && c.values.rowCount >= 2 && same(c.values.rowCount, n.value)) add(5, 'row-count', { call: c.position });
        else if (c.shown !== undefined && c.values.rowCount !== undefined && c.shown < c.values.rowCount && same(c.shown, n.value)) add(5, 'rows-shown', { call: c.position });
      }
    }
    // The date the site told the AI.
    if (n.kind === 'date' && run.assertedDate) {
      const [y, m, d] = run.assertedDate.split('-').map(Number);
      if (fullDate(n) && dateMatches(n, { y, m, d })) add(5, 'run-date');
    }

    // T5. One returned value, in another format.
    // Within a call the values the AI was shown are tried before the values in rows it was not; a match on one of the
    // latter keeps its basis and carries the mark `notShown`. A number is compared only with a `plain` value: a key
    // or a coordinate has no other format, and rounding one to a figure is a match by chance.
    for (const c of calls) {
      let hit = null;
      for (const v of [...c.values.whole.filter((x) => !notShown(c, x.where)), ...c.values.whole.filter((x) => notShown(c, x.where))]) {
        if (isNumber && v.number !== undefined && v.where.kind === 'plain') {
          if (n.multiplier > 1 && same(v.number, n.value)) hit = ['abbreviated', v];
          else if (isRounding(n, v.number)) hit = ['rounded', v];
          else if (n.percent && Math.abs(v.number) <= 1 && (same(n.value, 100 * v.number) || isRounding(n, 100 * v.number))) hit = ['percent-of-proportion', v];
        }
        if (!hit && v.date) {
          if (plainYear(n) && v.date.y === n.value) hit = ['date-part', v];
          else if (n.kind === 'date' && !fullDate(n) && dateMatches(n, v.date)) hit = ['date-part', v];
          else if (n.kind === 'time' && v.date.h === n.h && v.date.min === n.min) hit = ['date-part', v];
        }
        if (hit) break;
      }
      if (hit) fits.push({ class: 2, basis: hit[0], source: hit[1].where, ...(notShown(c, hit[1].where) ? { notShown: true } : {}) });
    }
    return fits;
  };

  const numerals = t.numerals.map((n) => ({ ...n, fits: fitsOf(n) }));

  // T6. Computed from two or more returned values, in two steps. First the figures that are one column's sum or mean,
  // or one group's sum or count. Then `mentioned`: the returned values the answer's own numerals are (a cell, or one of
  // those aggregates). Then the figures computed from two operands, or summed from three to eight mentioned cells.
  for (const n of numerals) n.derivations = n.kind === 'number' ? deriveAggregate(n, pools) : [];
  const mentioned = [];
  const mention = (m) => { if (!mentioned.some((x) => x.label === m.label)) mentioned.push(m); };
  for (const n of numerals) {
    const first = n.fits[0];
    if (first?.class === 1 && first.basis === 'cell') {
      const { call, row, column } = first.source;
      mention({ type: 'M', value: n.value, call, row, column, calls: [call], label: `call ${call} row ${row} ${column}` });
    } else if (!first && n.derivations.length > 0) {
      const d = n.derivations[0];
      mention({ type: 'M', value: d.value, call: d.calls[0], column: d.column, calls: d.calls, label: d.operands[0], ...(d.notShown ? { notShown: true } : {}) });
    }
  }
  for (const n of numerals) {
    if (n.kind !== 'number') continue;
    n.derivations = [...n.derivations, ...deriveFromOperands(n, pools, mentioned)].slice(0, DERIVATIONS_KEPT);
    if (n.derivations.length > 0) n.fits.push({ class: 3, basis: n.derivations[0].basis, derivation: n.derivations[0], ...(n.derivations[0].notShown ? { notShown: true } : {}) });
  }

  for (const n of numerals) {
    const first = n.fits[0];
    n.class = first ? first.class : 6;
    n.basis = first ? first.basis : 'none';
    if (first?.notShown) n.notShown = true;
    // The decoy check: a number that a result explains (class 1, 2 or 3) or that nothing explains (class 6) is tried
    // again at each decoy factor, in its own written form, against the results only. Each decoy records the class a
    // result gives it (1, 2 or 3, the first in the tests' order), `null` when no result explains it, or is itself
    // `null` when the decoy is the numeral's own value (a small number) and is not counted.
    if (n.kind === 'number' && [1, 2, 3, 6].includes(n.class)) {
      n.decoys = DECOY_FACTORS.map((factor) => {
        const decoy = decoyOf(n, factor);
        if (same(decoy.value, n.value)) return null;
        const fit = fitsOf(decoy).find((f) => f.class === 1 || f.class === 2);
        const derived = fit ? [] : [...deriveAggregate(decoy, pools), ...deriveFromOperands(decoy, pools, mentioned.filter((m) => !same(m.value, n.value)))];
        return { factor, value: decoy.value, class: fit ? fit.class : derived.length > 0 ? 3 : null, basis: fit ? fit.basis : derived[0]?.basis ?? null };
      });
    }
  }
  for (const n of numerals) { delete n.unitText; delete n.after; delete n.before; }
  return { rule: RULE, numerals, skipped: t.skipped, numberWords: t.numberWords, calls: calls.map((c) => ({ position: c.position, rowCount: c.values.rowCount, shown: c.shown, recorded: c.call.shown !== undefined && c.call.shown !== null })) };
}

// --- Computed figures -------------------------------------------------------------------------------------------------

export const SMALL_RESULT_ROWS = 50;
export const GROUP_VALUES_MAX = 50;
export const DERIVATIONS_KEPT = 50;
const AGGREGATE_CALL = /\b(count|sum|avg|min|max|median|round)\s*\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)(?:\s+as)?(?:\s+["`]?([A-Za-z_][A-Za-z0-9_]*))?/gi;
const SQL_WORDS = new Set(['from', 'where', 'group', 'order', 'limit', 'having', 'and', 'or', 'desc', 'asc', 'as', 'by', 'offset', 'over', 'filter', 'then', 'else', 'end', 'when']);
const DEFAULT_MEASURE = /^(count|sum|avg|min|max|median)(_|$)/i;
/** Whether an approximating word stands just before the numeral. */
export const APPROXIMATION = /(?:\b(?:about|around|roughly|approximately|nearly|almost|over|under|more than|less than|fewer than|at least|at most|up to|some)|~|≈|<|>)[\s*_($€£US]*$/i;

/**
 * A call's measure columns: the columns its own arguments compute. An alias after an aggregate function in any string
 * argument (`count(*) as n`), a source's default name for one (`count`, `sum_amount`), or a key of a `metrics` argument.
 */
export function measureColumnsOf(args, columns) {
  const measures = new Set();
  const walk = (value, key) => {
    if (typeof value === 'string') {
      for (const m of value.matchAll(AGGREGATE_CALL)) if (m[2] && !SQL_WORDS.has(m[2].toLowerCase())) measures.add(m[2]);
    } else if (value !== null && typeof value === 'object') {
      if (key === 'metrics' && !Array.isArray(value)) for (const k of Object.keys(value)) measures.add(k);
      for (const [k, v] of Array.isArray(value) ? value.entries() : Object.entries(value)) walk(v, k);
    }
  };
  walk(args ?? {}, undefined);
  return columns.filter((c) => measures.has(c) || DEFAULT_MEASURE.test(c));
}

function buildPools(calls) {
  const aggregates = []; // S: a measure column's sum, or one group's; K: a group's row count. Plus column means (direct only).
  const fixed = [];      // V: a whole numeric value of a one-row result, or outside the rows. K: a row count.
  const cells = [];      // C: whole numeric cells of measure columns, in results of 2 to 50 rows.
  for (const c of calls) {
    const { rows, columns } = c.values;
    const call = c.position;
    const measures = rows ? measureColumnsOf(c.call.args, columns) : [];
    // An operand in a row the AI was not shown, or an aggregate over a result that was cut, carries `notShown`. A
    // call's row count does not: the cut's marker states it.
    const shown = c.shown ?? 0;
    const cut = rows ? shown < rows.length : false;
    for (const v of c.values.whole) {
      if (v.number === undefined || v.where.kind !== 'plain') continue; // a key or a coordinate is no operand
      if (v.where.basis === 'outside-rows') fixed.push({ type: 'V', value: v.number, call, calls: [call], label: `call ${call} ${v.where.path}` });
      else if (v.where.basis === 'cell' && rows && rows.length === 1) fixed.push({ type: 'V', value: v.number, call, column: v.where.column, calls: [call], notShown: v.where.row > shown, label: `call ${call} row 1 ${v.where.column}` });
      else if (v.where.basis === 'cell' && rows && rows.length <= SMALL_RESULT_ROWS && measures.includes(v.where.column)) cells.push({ type: 'C', value: v.number, call, row: v.where.row, column: v.where.column, calls: [call], notShown: v.where.row > shown, label: `call ${call} row ${v.where.row} ${v.where.column}` });
    }
    if (!rows || rows.length < 2) continue;
    const num = (row, column) => { const w = wholeOf(row[column]); return w && w.number !== undefined ? w.number : undefined; };
    const present = (row, column) => row[column] !== undefined && row[column] !== null;
    const numericMeasures = measures.filter((column) => rows.some((r) => present(r, column)) && rows.every((r) => !present(r, column) || num(r, column) !== undefined));
    for (const column of numericMeasures) {
      const values = rows.map((r) => num(r, column)).filter((x) => x !== undefined);
      if (values.length < 2) continue;
      const sum = values.reduce((s, x) => s + x, 0);
      aggregates.push({ type: 'S', value: sum, basis: 'column-sum', call, column, calls: [call], notShown: cut, label: `sum of ${column} over call ${call}` });
      aggregates.push({ type: 'mean', value: sum / values.length, basis: 'column-mean', call, column, calls: [call], notShown: cut, label: `mean of ${column} over call ${call}` });
    }
    for (const group of columns) {
      if (measures.includes(group)) continue;
      const keys = rows.map((r) => (present(r, group) && typeof r[group] !== 'object' ? String(r[group]) : undefined));
      if (keys.some((k) => k === undefined)) continue;
      const distinct = [...new Set(keys)];
      if (distinct.length < 2 || distinct.length > GROUP_VALUES_MAX || distinct.length === rows.length) continue;
      for (const key of distinct) {
        const members = rows.filter((_, i) => keys[i] === key);
        aggregates.push({ type: 'K', value: members.length, basis: 'group-count', call, calls: [call], notShown: cut, label: `rows of call ${call} where ${group} = ${key}` });
        for (const column of numericMeasures) {
          const values = members.map((r) => num(r, column)).filter((x) => x !== undefined);
          if (values.length === 0) continue;
          aggregates.push({ type: 'S', value: values.reduce((s, x) => s + x, 0), basis: 'group-sum', call, column, calls: [call], notShown: cut, label: `sum of ${column} over call ${call} where ${group} = ${key}` });
        }
      }
    }
    fixed.push({ type: 'K', rowCount: true, value: rows.length, call, calls: [call], label: `row count of call ${call}` });
  }
  return { aggregates, fixed, cells };
}

/** Pass A. One column of one result, or one group of it: its sum, its mean, a group's sum, a group's row count. */
function deriveAggregate(n, pools) {
  if (n.percent) return [];
  const found = [];
  const approximate = APPROXIMATION.test(n.before ?? '');
  for (const exact of [true, false]) {
    for (const g of pools.aggregates) {
      const hit = exact ? same(n.value, g.value) : g.type === 'mean' ? isRounding(n, g.value, true) : g.type === 'S' && approximate && isRounding(n, g.value);
      if (hit) found.push({ basis: `aggregate:${g.basis}`, exact, value: g.value, column: g.column, operands: [g.label], calls: g.calls, ...(g.notShown ? { notShown: true } : {}) });
    }
  }
  return found;
}

/** Which two operands may be combined. M a mentioned value, S a sum, K a count, V a lone value, C a cell (pass C). */
function pairOk(p, q) {
  const t = [p.type, q.type].sort().join('');
  const sameName = p.column !== undefined && p.column === q.column;
  if (t === 'MM') return true;
  if (t === 'SS' || t === 'MS') return sameName;
  if (t === 'VV' || t === 'MV' || t === 'SV' || t === 'KV') return true;
  if (t === 'KK') return p.call === q.call || (p.rowCount && q.rowCount);
  if (t === 'CC') return p.call === q.call && (p.column === q.column || p.row === q.row);
  if (t === 'CS') return p.call === q.call && sameName;
  return false;
}

/** Passes B, C and D. */
function deriveFromOperands(n, pools, mentioned) {
  const found = [];
  const a = n.value;
  const approximate = APPROXIMATION.test(n.before ?? '');
  const cue = RATIO_CUE.test(n.after ?? '');
  const others = mentioned.filter((m) => !same(m.value, a));
  const p1 = [...others, ...pools.aggregates.filter((g) => g.type === 'S' || g.type === 'K'), ...pools.fixed];
  const p2 = [...p1, ...pools.cells];
  for (const exact of [true, false]) {
    // B. Two operands, each a mentioned value, a sum, a count or a lone value. C. For a percentage, or a multiple with
    // its cue, also the cells of measure columns that sit together.
    for (const [pool, tag] of [[p1, 'B'], [p2, 'C']]) {
      if (tag === 'C' && !(n.percent || cue)) continue;
      for (let i = 0; i < pool.length; i++) {
        for (let j = 0; j < pool.length; j++) {
          if (i === j) continue;
          const p = pool[i], q = pool[j];
          if (p.label === q.label || !pairOk(p, q)) continue;
          if (tag === 'C' && p.type !== 'C' && q.type !== 'C') continue; // pass B covered it
          const counts = p.type === 'K' || q.type === 'K';
          const hit = (op, y, strict) => {
            const ok = exact ? same(a, y) : strict ? isRounding(n, y, true) : approximate && isRounding(n, y);
            if (ok) found.push({ basis: `binary:${op}`, exact, value: y, operands: [p.label, q.label], calls: [...new Set([...p.calls, ...q.calls])], ...(p.notShown || q.notShown ? { notShown: true } : {}) });
          };
          if (n.percent) {
            if (q.value === 0) continue;
            hit('share', (100 * p.value) / q.value, true);
            const change = (100 * (p.value - q.value)) / q.value;
            hit('percent-change', n.negative ? change : Math.abs(change), true);
          } else {
            if (cue && q.value !== 0) hit('ratio', p.value / q.value, true);
            if (tag === 'B' && !counts) {
              if (i < j) hit('sum', p.value + q.value, false);
              if (n.negative || p.value >= q.value) hit('difference', p.value - q.value, false);
            }
          }
        }
      }
    }
    // D. A sum of three to eight mentioned cells of one column of one result.
    if (!n.percent) {
      const byColumn = new Map();
      for (const m of others) {
        if (m.row === undefined) continue;
        const key = `${m.call}|${m.column}`;
        byColumn.set(key, [...(byColumn.get(key) ?? []), m]);
      }
      for (const list of byColumn.values()) {
        if (list.length < 3) continue;
        const pick = (start, chosen, sum) => {
          if (chosen.length >= 3 && (exact ? same(a, sum) : approximate && isRounding(n, sum))) found.push({ basis: 'sum-of-mentioned', exact, value: sum, operands: chosen.map((x) => x.label), calls: [...new Set(chosen.flatMap((x) => x.calls))] });
          if (chosen.length === 8 || found.length >= DERIVATIONS_KEPT) return;
          for (let k = start; k < list.length; k++) pick(k + 1, [...chosen, list[k]], sum + list[k].value);
        };
        pick(0, [], 0);
      }
    }
  }
  return found;
}

export const DECOY_FACTORS = [1.37, 0.73];
/**
 * A numeral's decoy: `factor` times its value, rounded to the numeral's own last written digit (or trailing zeros),
 * and in every other way the numeral as written: its decimals, its multiplier and its count of trailing zeros are
 * kept. So the decoy of `219` is 300 read as a number written with no trailing zero, which a rounded value cannot
 * match more loosely than `219` could.
 */
export function decoyOf(n, factor = DECOY_FACTORS[0]) {
  const q = n.decimals > 0 || n.multiplier > 1 ? n.multiplier * 10 ** -n.decimals : 10 ** n.zeros;
  const value = Number((Math.round((n.value * factor) / q) * q).toPrecision(12));
  return { ...n, value, fits: undefined, derivations: undefined, decoys: undefined };
}

/**
 * The notebook count for one computed figure. `reproducible`, the headline: every operand of its first derivation, the
 * one that set its class, is in a call that gets a table. `anyReproducible`, beside it: that holds of some kept
 * derivation.
 */
export function notebookCount(numeral, tableCalls) {
  if (numeral.class !== 3) return null;
  const ok = (d) => d.calls.every((position) => tableCalls.has(position));
  return { reproducible: ok(numeral.derivations[0]), anyReproducible: numeral.derivations.some(ok), derivations: numeral.derivations.length, capped: numeral.derivations.length >= DERIVATIONS_KEPT };
}
