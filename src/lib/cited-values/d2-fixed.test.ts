// CV2b (Sprint CV-1, website #837): D2's rule as the seat fixed it on CV2a's table (ruling 7599135226). The draft rule
// (r1 §5) with two changes, each driven here on inputs shaped so the assertion can fail:
//
//   (a) a copy in parentheses: the text just before the reference, past spaces and tabs, may end with one `)` whose `(`
//       stands directly before the candidate; the emphasis rule applies inside the parentheses, the copy is replaced by
//       the shown text inside them, and the reference and the spaces before it are taken out. The seven places of CV2a's
//       D2 table (its lines 256, 257, 258, 545, 546, 548 and 549) are the cases, rebuilt from the table's own text.
//   (b) a text cell counts as a number value for the copy match only when it is a plain decimal number: an optional
//       sign, digits with no separators and no exponent, no leading zero unless the whole-number part is a single `0`,
//       then an optional fraction. A text cell with a leading zero ("07302") stays a text value; the record's value is
//       the source's text either way, and the shown text follows the built rule (D7, open, untouched here).
//
// At CV2a's head (`1c36727`) the parenthesis cases deliver "(706) 706" and the leading-zero case takes "7302" out as a
// copy of "07302": each test fails at its first assertion.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeAnswer } from './writer.ts';
import { shownText } from './value.ts';

type Cell = { value: string | number; shown: string };
const resolver = (cells: Record<number, Cell>) => (n: number) => cells[n];
const cellOf = (value: string | number, column = 'count'): Cell => ({ value, shown: shownText(value, column) });

/** The bytes at each place of number `n`, read back from the delivered text. */
function placed(text: string, places: Map<number, Array<[number, number]>>, n: number): string[] {
  const bytes = Buffer.from(text, 'utf8');
  return (places.get(n) ?? []).map(([s, e]) => bytes.subarray(s, e).toString('utf8'));
}

test('D2 (a), table lines 256 to 258 (red): "Ward 28 (706) [cite:2]" reads "Ward 28 (706)", with the place on the value', () => {
  const written = 'It edged out Ward 28 (706) [cite:2], Ward 4 (604) [cite:3], and Ward 6 (588) [cite:4].';
  const out = writeAnswer(written, resolver({ 2: cellOf('706'), 3: cellOf('604'), 4: cellOf('588') }));
  assert.equal(out.text, 'It edged out Ward 28 (706), Ward 4 (604), and Ward 6 (588).');
  for (const [n, shown] of [[2, '706'], [3, '604'], [4, '588']] as const) {
    assert.deepEqual(placed(out.text, out.places, n), [shown], `citation ${n}: one place, on the value inside the parentheses`);
  }
  const at = Buffer.from(out.text, 'utf8').indexOf('(706)') + 1;
  assert.deepEqual(out.places.get(2), [[at, at + 3]], 'the place is the bytes of the value, not of the parentheses');
});

test('D2 (a), table lines 545 and 546 (red): a copy with separators in parentheses is replaced by the shown text inside them', () => {
  const written = 'Electrical led [cite:1], followed by Sidewalk Shed (1,961) [cite:2] and Plumbing (1,616) [cite:3].';
  const out = writeAnswer(written, resolver({ 1: cellOf('3003'), 2: cellOf('1961'), 3: cellOf('1616') }));
  assert.equal(out.text, 'Electrical led 3,003, followed by Sidewalk Shed (1,961) and Plumbing (1,616).');
  assert.deepEqual(placed(out.text, out.places, 2), ['1,961']);
  assert.deepEqual(placed(out.text, out.places, 3), ['1,616']);
});

test('D2 (a), table lines 548 and 549 (red): a copy written without separators in parentheses gets the shown text there', () => {
  const written = 'Manhattan led all boroughs with 4,778 permits [cite:4] — more than Brooklyn (3331) [cite:5] and Queens (2,619) [cite:6].';
  const out = writeAnswer(written, resolver({ 4: cellOf('4778'), 5: cellOf('3331'), 6: cellOf('2619') }));
  assert.equal(out.text, 'Manhattan led all boroughs with 4,778 permits 4,778 — more than Brooklyn (3,331) and Queens (2,619).');
  assert.deepEqual(placed(out.text, out.places, 5), ['3,331']);
  assert.deepEqual(placed(out.text, out.places, 6), ['2,619']);
});

test('D2 (a) (red): the emphasis rule applies inside the parentheses, and the markers stay', () => {
  const out = writeAnswer('Ward 28 (**706**) [cite:2] was second.', resolver({ 2: cellOf('706') }));
  assert.equal(out.text, 'Ward 28 (**706**) was second.');
  assert.deepEqual(placed(out.text, out.places, 2), ['706']);
});

test('D2 (a) (red at its third case): only a `(` directly before the candidate, and only the same number, makes a copy in parentheses', () => {
  const cell = resolver({ 2: cellOf('706') });
  assert.equal(writeAnswer('Ward 28 (about 706) [cite:2].', cell).text, 'Ward 28 (about 706) 706.', 'a word between "(" and the number');
  assert.equal(writeAnswer('Ward 28 (705) [cite:2].', cell).text, 'Ward 28 (705) 706.', 'a different number stays as written');
  assert.equal(writeAnswer('Ward 28 (700) (706) [cite:2].', cell).text, 'Ward 28 (700) (706).', 'the nearer parentheses only');
  assert.equal(writeAnswer('Ward 28 [cite:2] (706).', cell).text, 'Ward 28 706 (706).', 'a copy after the reference stays (G0-3 = A)');
  assert.equal(writeAnswer('Ward 28 (706)) [cite:2].', cell).text, 'Ward 28 (706)) 706.', 'one closing parenthesis, not two');
  const words = resolver({ 1: { value: 'Ward 28 (North)', shown: 'Ward 28 (North)' } });
  assert.equal(writeAnswer('Most was Ward 28 (North) [cite:1].', words).text, 'Most was Ward 28 (North).', 'a text value that ends in ")" is still its own copy');
});

test('D2 (b) (red): a leading-zero text cell stays a text value; a typed number without the zero is not its copy', () => {
  const cell = resolver({ 1: { value: '07302', shown: shownText('07302', 'incident_zip') } });
  assert.equal(shownText('07302', 'incident_zip'), '07302', 'premise: the built shown rule writes it as returned');
  assert.equal(writeAnswer('The ZIP code was 7302 [cite:1].', cell).text, 'The ZIP code was 7302 07302.');
  assert.equal(writeAnswer('The ZIP code was 07302 [cite:1].', cell).text, 'The ZIP code was 07302.', 'its exact text is its copy');
  assert.equal(writeAnswer('The ZIP code was 7,302 [cite:1].', cell).text, 'The ZIP code was 7,302 07302.');
  const zeros = resolver({ 1: cellOf('00', 'n') });
  assert.equal(writeAnswer('It was 0 [cite:1].', zeros).text, 'It was 0 00.', 'a whole-number part of two zeros has a leading zero');
  assert.equal(writeAnswer('It was 00 [cite:1].', zeros).text, 'It was 00.', 'its exact text is its copy');
});

test('D2 (b) (pin): a plain decimal text cell, with a sign, a single leading zero or a fraction, is a number value for the copy', () => {
  assert.equal(writeAnswer('It had 581,937 [cite:1].', resolver({ 1: cellOf('581937') })).text, 'It had 581,937.');
  assert.equal(writeAnswer('The rate was 0.50 [cite:1].', resolver({ 1: cellOf('0.5', 'rate') })).text, 'The rate was 0.5.');
  assert.equal(writeAnswer('The change was -12 [cite:1].', resolver({ 1: cellOf('-12', 'change') })).text, 'The change was -12.');
  assert.equal(writeAnswer('The change was 12 [cite:1].', resolver({ 1: cellOf('+12', 'change') })).text, 'The change was +12.', 'premise: "+12" and "12" are the same decimal');
  assert.equal(writeAnswer('It was 100 [cite:1].', resolver({ 1: cellOf('1e2', 'n') })).text, 'It was 100 1e2.', 'an exponent is not a plain decimal');
  assert.equal(writeAnswer('It was 1000 [cite:1].', resolver({ 1: cellOf('1,000', 'n') })).text, 'It was 1000 1,000.', 'separators in the cell: a text value');
  assert.equal(writeAnswer('It was 0.25 [cite:1].', resolver({ 1: cellOf(0.25, 'rate') })).text, 'It was 0.25.', 'a cell written as a JSON number is a number');
});
