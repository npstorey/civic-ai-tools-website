/**
 * A cited cell's value as the record states it, its shown text, and the decimal comparison both rest on (CV2a, website
 * #837; bundle revision 6 rows 16 and 17; the precision ruling 7495646815; D7 = C, the owner's ruling 7601195736).
 *
 * THE VALUE (`recordedValue`, row 16). Text stays text and a boolean stays a boolean. A cell the source wrote as a JSON
 * number is recorded as a number only where the double `JSON.parse` reads from it, written as RFC 8785 writes it (the
 * ECMAScript number-to-string `JSON.stringify` applies), is the same decimal number as the source's text; otherwise it
 * is recorded as text, the digits exactly as the source wrote them. So `1694251` and `2.50` are numbers (2.50 is
 * recorded as 2.5), and `12345678901234567890`, `9007199254740993` and `0.10000000000000001` are text. A cell that is
 * null, a list or an object has no value to cite (`undefined`).
 *
 * THE SHOWN TEXT (`shownText`, row 17) is D7's, ruled C by the owner: this function is the one place its rule lives.
 * Thousands separators on every number (the anchor's rule: a number, or text that reads as a plain decimal number, is
 * written with its integer part grouped in threes by `,`, its sign and its decimal part as written), except a value
 * whose column's whole name, or the last part of that name, is one of zip, zipcode, postcode, id, code, fips, geoid,
 * bbl, bin, year, yr or number; that value is written as returned. A name is split on `_`, on `-` and on a change of
 * case. Unchanged under every rule: text, a number whose whole-number part starts with a zero (an identifier such as a
 * ZIP code written "01234"), and every decimal digit, as returned. Written from the value, never from the model's text;
 * from a number recorded as text, from those digits. The candidate rules beside it (`SHOWN_RULES`) are what CV2a's D7
 * table compared.
 */
import { RawNumber, type RawJson } from './raw-json.ts';

/** A cited value as the record states it. */
export type CitedValue = string | number | boolean;

/** A decimal number in a normal form: sign, digits with no leading or trailing zero, and a power of ten. Zero is
 *  `{ negative: false, digits: '', exponent: 0 }`. */
interface Decimal {
  negative: boolean;
  digits: string;
  exponent: number;
}

const DECIMAL = /^([+-]?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/;

/** `text` read as an exact decimal number (an optional sign, digits, an optional decimal part and exponent), or
 *  `undefined` when it is not one. */
export function decimalOf(text: string): Decimal | undefined {
  const m = DECIMAL.exec(text);
  if (!m) return undefined;
  const fraction = m[3] ?? '';
  let digits = `${m[2]}${fraction}`.replace(/^0+/, '');
  let exponent = Number(m[4] ?? '0') - fraction.length;
  if (!Number.isFinite(exponent)) return undefined;
  const trailing = /0+$/.exec(digits);
  if (trailing) {
    digits = digits.slice(0, trailing.index);
    exponent += trailing[0].length;
  }
  if (digits === '') return { negative: false, digits: '', exponent: 0 };
  return { negative: m[1] === '-', digits, exponent };
}

/** Whether two texts are the same decimal number (exact decimals; trailing fractional zeros and a leading `+` ignored). */
export function sameDecimal(a: string, b: string): boolean {
  const x = decimalOf(a);
  const y = decimalOf(b);
  return x !== undefined && y !== undefined && x.negative === y.negative && x.digits === y.digits && x.exponent === y.exponent;
}

/** A cell's value as the record states it, or `undefined` for a cell with no single value (null, a list, an object). */
export function recordedValue(cell: RawJson | undefined): CitedValue | undefined {
  if (typeof cell === 'string' || typeof cell === 'boolean') return cell;
  if (cell instanceof RawNumber) {
    const double = Number(cell.raw);
    return Number.isFinite(double) && sameDecimal(cell.raw, JSON.stringify(double)) ? double : cell.raw;
  }
  return undefined;
}

/** The value's text, as a number value's copy and the shown text are compared and written from: a number as RFC 8785
 *  writes it, text as it is, a boolean as `true` or `false`. */
export function valueText(value: CitedValue): string {
  return typeof value === 'number' ? JSON.stringify(value) : String(value);
}

/** A plain decimal number as text: an optional sign, digits, an optional decimal part; no separator, no exponent. */
const PLAIN_NUMBER = /^([+-]?)(\d+)(\.\d+)?$/;

/** Whether a value is a number for D2's and D7's rules: a number, or text that reads as a plain decimal number. */
export function isNumberValue(value: CitedValue): boolean {
  return typeof value === 'number' || (typeof value === 'string' && PLAIN_NUMBER.test(value));
}

/** D2 (b)'s plain decimal number (7599135226): an optional sign, digits with no separators and no exponent, no leading
 *  zero unless the whole-number part is a single `0`, then an optional fraction. */
const COPY_NUMBER = /^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?$/;

/**
 * Whether a value is a number for D2's copy match, and for that alone (the seat's fix, 7599135226 (b)): a number, or
 * text that is a plain decimal number (`COPY_NUMBER`). A text cell with a leading zero ("07302") stays a text value, so
 * only its exact text is its copy. The record's value is the source's text either way, and the shown text follows its
 * own rule (`shownText`), which this does not read.
 */
export function isCopyNumber(value: CitedValue): boolean {
  return typeof value === 'number' || (typeof value === 'string' && COPY_NUMBER.test(value));
}

const grouped = (integer: string): string => integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** A shown rule: the text written for a value from the named column. */
export type ShownRule = (value: CitedValue, column: string) => string;

/** The anchor's rule: thousands separators for every number (D7's draft, built). */
export const anchorShownRule: ShownRule = (value) => {
  const text = valueText(value);
  if (!isNumberValue(value)) return text;
  const m = PLAIN_NUMBER.exec(text);
  if (!m) return text; // a number RFC 8785 writes with an exponent is written as it is
  const [, sign, integer, decimals = ''] = m;
  if (integer.length > 1 && integer.startsWith('0')) return text;
  return `${sign}${grouped(integer)}${decimals}`;
};

/** The column-name parts r0's rule reads (split on `_`, `-` or a case change). */
const IDENTIFIER_PARTS = new Set(['zip', 'zipcode', 'postcode', 'id', 'code', 'fips', 'geoid', 'bbl', 'bin', 'year', 'yr']);
const columnParts = (column: string): string[] =>
  column.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split(/[_\-\s]+/).filter((p) => p.length > 0);

/** r0's rule (contract r0, D7): separators on an integer part of five or more digits; four or fewer, and any value
 *  whose column has a part in `IDENTIFIER_PARTS`, as returned; decimals as returned. */
export const r0ShownRule: ShownRule = (value, column) => {
  const text = valueText(value);
  if (!isNumberValue(value)) return text;
  if (columnParts(column).some((part) => IDENTIFIER_PARTS.has(part))) return text;
  const m = PLAIN_NUMBER.exec(text);
  if (!m) return text;
  const [, sign, integer, decimals = ''] = m;
  if (integer.length < 5 || integer.startsWith('0')) return text;
  return `${sign}${grouped(integer)}${decimals}`;
};

/** D7 = C's words (7601195736): a value from a column whose whole name, or the last part of that name, is one of these
 *  is written as returned. */
const AS_RETURNED_NAMES = new Set(['zip', 'zipcode', 'postcode', 'id', 'code', 'fips', 'geoid', 'bbl', 'bin', 'year', 'yr', 'number']);

/** A column name's parts as D7 = C splits it: on `_`, on `-`, and on a change of case (a lower-case letter or a digit
 *  before a capital), each part in lower case. `columnParts` above, r0's, also splits on white space, which the ruling
 *  does not name, so C does not use it. */
const namePartsForC = (column: string): string[] =>
  column.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split(/[_-]+/).filter((p) => p.length > 0);

/** Whether D7 = C writes a value from `column` as returned. */
export function writtenAsReturned(column: string): boolean {
  const parts = namePartsForC(column);
  return AS_RETURNED_NAMES.has(column.toLowerCase()) || (parts.length > 0 && AS_RETURNED_NAMES.has(parts[parts.length - 1]));
}

/** D7 = C (the owner's ruling 7601195736): the anchor's rule, except a value from a column `writtenAsReturned` names,
 *  which is written as returned. */
export const cShownRule: ShownRule = (value, column) => (writtenAsReturned(column) ? valueText(value) : anchorShownRule(value, column));

/** Every candidate rule CV2a's D7 table compared, by name, and C, the ruled one. */
export const SHOWN_RULES: Readonly<Record<string, ShownRule>> = Object.freeze({
  anchor: anchorShownRule,
  r0: r0ShownRule,
  C: cShownRule,
});

/** The shown text of a value from `column`: D7's rule, in this one place (C, the owner's ruling 7601195736). */
export function shownText(value: CitedValue, column: string): string {
  return cShownRule(value, column);
}
