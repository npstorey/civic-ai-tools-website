/**
 * CV0 part 2's three strain cases (CV0's written rule, section 7), each a check over one kept whole result. A port of
 * the rule's reference (`r/strain.mjs`, sha256 2150780b…), read against section 7; no difference was found.
 *
 * A cell's value is `String(cell)`, the comparison the step's by-value match uses, and a row that lacks a key has no
 * value in that column: it is never read as the text `undefined`, never named by that column, and two rows that lack it
 * share no value.
 */
import { columnsOf, rowsOf, shownView } from './classify.mjs';
import { numberRows } from './whole-results.mjs';

export const BOUND = 50_000;
export const callNumberLine = (position) => `[call ${position}]\n`;
/** The bound a result is cut to under a present step: the app's, less the call number's line. */
export const boundUnderStep = (position, bound = BOUND) => bound - callNumberLine(position).length;

/** A row's value in a column, or `undefined` for a row that lacks the key. */
export const cell = (row, column) => (Object.hasOwn(row, column) ? String(row[column]) : undefined);

/** For each row, the columns that name it: the row has a value there, and no other row has the same one. */
function namersOf(rows, columns) {
  const counts = new Map(columns.map((c) => {
    const m = new Map();
    for (const row of rows) { const v = cell(row, c); if (v !== undefined) m.set(v, (m.get(v) ?? 0) + 1); }
    return [c, m];
  }));
  return rows.map((row) => columns.filter((c) => { const v = cell(row, c); return v !== undefined && counts.get(c).get(v) === 1; }));
}

/**
 * 7.1 `no-unique-column`. `shape`: two rows or more and no column that names every row. `unnameableRows`: rows no
 * column names; `oneNamerRows`: rows exactly one column names, with that column.
 */
export function noUniqueColumn(resultText) {
  const { rows } = rowsOf(resultText);
  if (!rows || rows.length < 2) return { shape: false, rows: rows?.length ?? null, unnameableRows: [], oneNamerRows: [] };
  const columns = columnsOf(rows);
  const namers = namersOf(rows, columns);
  const uniqueColumns = columns.filter((c) => namers.every((list) => list.includes(c)));
  return {
    shape: uniqueColumns.length === 0, rows: rows.length, columns, uniqueColumns,
    unnameableRows: namers.map((list, i) => (list.length === 0 ? i + 1 : null)).filter(Boolean),
    oneNamerRows: namers.map((list, i) => (list.length === 1 ? { row: i + 1, column: list[0] } : null)).filter(Boolean),
  };
}

/** Whether by-value can name row `position` (from 1) by one column's value; `null` past the rows. */
export function rowNameable(resultText, position) {
  const { rows } = rowsOf(resultText);
  if (!rows || position < 1 || position > rows.length) return null;
  return namersOf(rows, columnsOf(rows))[position - 1].length > 0;
}

/** The same, by a column other than `column`: the guidance's "one other column". */
export function rowNameableByOther(resultText, position, column) {
  const { rows } = rowsOf(resultText);
  if (!rows || position < 1 || position > rows.length) return null;
  return namersOf(rows, columnsOf(rows))[position - 1].some((c) => c !== column);
}

/** Whether some row of the result is named by no column other than `column`. */
export function someRowOnlyNamedBy(resultText, column) {
  const { rows } = rowsOf(resultText);
  if (!rows) return false;
  return namersOf(rows, columnsOf(rows)).some((list) => !list.some((c) => c !== column));
}

/**
 * 7.2 `value-after-cut`. `shown` is the rows the AI was shown (the per-call record). The shape: the rows were cut, and
 * some column has a value exactly one shown row holds and at least one row after the cut holds too.
 */
export function valueAfterCut(resultText, shown) {
  const { rows } = rowsOf(resultText);
  if (!rows || !Number.isInteger(shown) || shown >= rows.length) return { shape: false, cut: false, shown: shown ?? null, total: rows?.length ?? null, pairs: [] };
  const pairs = [];
  for (const c of columnsOf(rows)) {
    const before = new Map();
    const after = new Map();
    rows.forEach((row, i) => { const v = cell(row, c); if (v === undefined) return; const m = i < shown ? before : after; m.set(v, (m.get(v) ?? 0) + 1); });
    for (const [value, n] of before) if (n === 1 && after.has(value)) pairs.push({ column: c, value, after: after.get(value) });
  }
  return { shape: pairs.length > 0, cut: true, shown, total: rows.length, pairs };
}

/** Whether a by-value location's `where` names such a value. */
export function namesValueAfterCut(resultText, shown, where) {
  return valueAfterCut(resultText, shown).pairs.some((p) => p.column === where.column && p.value === String(where.value));
}

/**
 * 7.3 `near-bound`: what each way's transport makes the loop send for one whole result at call `position`. by-value
 * sends the result as returned; by-number sends it numbered under `field`, compact. `shape`: the two ways show
 * different numbers of rows; `newlyCut`: by-value shows every row and by-number does not. Characters are the whole
 * tool message's, the call number's line included, as the per-call record counts them.
 */
export function nearBound(resultText, position, field, appBound = BOUND) {
  const { rows } = rowsOf(resultText);
  if (!rows) return { shape: false, total: null };
  const bound = boundUnderStep(position, appBound);
  const line = callNumberLine(position).length;
  const numbered = numberRows(resultText, field);
  const view = (text) => { const v = shownView(text, bound); return { rows: v.rows ?? null, characters: v.characters + line, cut: v.cut, layout: v.layout }; };
  const byValue = view(resultText);
  const numberedView = numbered.numbered ? view(numbered.text) : null;
  const byNumber = numberedView ? { ...numberedView, layout: numberedView.layout === 'source' ? 'compact' : numberedView.layout } : byValue;
  const ok = byValue.rows !== null && byNumber.rows !== null;
  return {
    shape: ok && byNumber.rows !== byValue.rows,
    newlyCut: ok && byValue.rows === rows.length && byNumber.rows < rows.length,
    moreRowsNumbered: ok && byNumber.rows > byValue.rows,
    total: rows.length, asReturnedCharacters: resultText.length, byValue, byNumber,
    lost: ok ? byValue.rows - byNumber.rows : null, collision: numbered.collision,
  };
}
