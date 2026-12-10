// CV2a (Sprint CV-1, website #837): the citing step's pieces, driven directly. The route-driven criteria are in
// `src/app/api/cited-values-driven.test.ts`; this file drives the rules each rests on, on inputs shaped so each
// assertion can fail.
//
//   - precision (7495646815): the five cells of the ruling's own instrument, read from JSON text as a source writes it;
//   - D2's draft rule (criterion 3): a copy typed before a reference, in bold, a multi-word text value, a rounded and a
//     different number, a copy after the reference, the spaces left by an unresolved reference, a newline never taken;
//   - D11 = (a): a reference in code is taken out and the code's own text stays;
//   - the list (criterion 4): renumbered in reading order, one entry for a cell named twice with both places, places as
//     UTF-8 byte offsets on a non-ASCII answer, no entry without a place;
//   - the step's refusals (criterion 2), and the row field beside a column already named `row` (criterion 8).
//
// At the base none of these modules exists, and every test fails at its first assertion.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const importOrNull = (file: string): Promise<Mod | null> => import(pathToFileURL(path.join(HERE, file)).href).catch(() => null);
const RAW = await importOrNull('raw-json.ts');
const VALUE = await importOrNull('value.ts');
const WRITER = await importOrNull('writer.ts');
const STEP = await importOrNull('step.ts');

const need = (mod: Mod | null, name: string): Mod => {
  assert.ok(mod, `the module ${name} exists`);
  return mod!;
};

/** A source's result as it writes it: JSON text with numbers in the source's own digits. */
const PRECISION_RESULT =
  '{"data":[{"name":"a","big":12345678901234567890,"edge":9007199254740993,"tenth":0.10000000000000001,"pop":1694251,"rate":2.50,"note":null}],"total_rows":1}';

test('precision (red): of the ruling\'s five cells, the first three are recorded as the source\'s digits and the last two as numbers', () => {
  const { rawRowsOf } = need(RAW, 'raw-json.ts');
  const { recordedValue } = need(VALUE, 'value.ts');
  const row = rawRowsOf(PRECISION_RESULT).rows[0];
  assert.equal(recordedValue(row.big), '12345678901234567890');
  assert.equal(recordedValue(row.edge), '9007199254740993');
  assert.equal(recordedValue(row.tenth), '0.10000000000000001');
  assert.equal(recordedValue(row.pop), 1694251);
  assert.equal(recordedValue(row.rate), 2.5);
  assert.equal(recordedValue(row.name), 'a');
  assert.equal(recordedValue(row.note), undefined, 'a null cell has no value to cite');
  // The premise the ruling rests on: JSON.parse loses the first three.
  const parsed = JSON.parse(PRECISION_RESULT).data[0];
  assert.notEqual(String(parsed.edge), '9007199254740993');
});

test('precision (red): a shown text is written from the recorded digits, never from a double', () => {
  const { shownText } = need(VALUE, 'value.ts');
  assert.equal(shownText('9007199254740993', 'edge'), '9,007,199,254,740,993');
  assert.equal(shownText('0.10000000000000001', 'tenth'), '0.10000000000000001');
  assert.equal(shownText(2.5, 'rate'), '2.5');
  assert.equal(shownText('581937', 'count'), '581,937');
  assert.equal(shownText('Staten Island', 'borough'), 'Staten Island');
  assert.equal(shownText('01234', 'incident_zip'), '01234', 'a leading zero is an identifier, written as returned');
});

const resolver = (cells: Record<number, { value: unknown; shown: string }>) => (n: number) => cells[n];

test('D2 draft (red): a copy typed directly before the reference is taken out; the shown text stands where the copy stood', () => {
  const { writeAnswer } = need(WRITER, 'writer.ts');
  const out = writeAnswer('Staten Island had 581,937 [cite:1] complaints.', resolver({ 1: { value: '581937', shown: '581,937' } }));
  assert.equal(out.text, 'Staten Island had 581,937 complaints.');
  assert.equal(out.changed, true);
  const plain = writeAnswer('Staten Island had 581937 [cite:1] complaints.', resolver({ 1: { value: '581937', shown: '581,937' } }));
  assert.equal(plain.text, 'Staten Island had 581,937 complaints.', 'a copy without separators is the same decimal number');
});

test('D2 draft (red): a digit the AI typed beside the reference does not change the value: a different or rounded number stays as written', () => {
  const { writeAnswer } = need(WRITER, 'writer.ts');
  const cell = resolver({ 1: { value: '581937', shown: '581,937' } });
  assert.equal(writeAnswer('It had 581,938 [cite:1] complaints.', cell).text, 'It had 581,938 581,937 complaints.');
  assert.equal(writeAnswer('It had 582,000 [cite:1] complaints.', cell).text, 'It had 582,000 581,937 complaints.');
  assert.equal(writeAnswer('It had [cite:1] (581,937) complaints.', cell).text, 'It had 581,937 (581,937) complaints.', 'a copy after the reference stays');
});

test('D2 draft (red): a copy in bold keeps its markers; a multi-word text value is one copy', () => {
  const { writeAnswer } = need(WRITER, 'writer.ts');
  const bold = writeAnswer('It had **581,937** [cite:1] complaints.', resolver({ 1: { value: 581937, shown: '581,937' } }));
  assert.equal(bold.text, 'It had **581,937** complaints.');
  const words = writeAnswer('The most was in Staten Island [cite:2].', resolver({ 2: { value: 'Staten Island', shown: 'Staten Island' } }));
  assert.equal(words.text, 'The most was in Staten Island.');
  const notWords = writeAnswer('The most was in West Staten Island [cite:2].', resolver({ 2: { value: 'Staten Island', shown: 'Staten Island' } }));
  assert.equal(notWords.text, 'The most was in West Staten Island.', 'a suffix after a space is a copy');
  const glued = writeAnswer('The most was in xStaten Island [cite:2].', resolver({ 2: { value: 'Staten Island', shown: 'Staten Island' } }));
  assert.equal(glued.text, 'The most was in xStaten Island Staten Island.', 'a suffix after a letter is not a copy');
});

test('W9 (red): an unresolved reference is taken out with the spaces and tabs before it, never a newline', () => {
  const { writeAnswer } = need(WRITER, 'writer.ts');
  assert.equal(writeAnswer('The total was 12 \t[cite:9] in all.', resolver({})).text, 'The total was 12 in all.');
  assert.equal(writeAnswer('The total:\n[cite:9] more.', resolver({})).text, 'The total:\n more.');
  const out = writeAnswer('Nothing cited here [cite:4].', resolver({}));
  assert.equal(out.changed, true);
  assert.equal(out.places.size, 0);
});

test('A7 (red): an answer with no reference is delivered as written, unchanged', () => {
  const { writeAnswer } = need(WRITER, 'writer.ts');
  const text = 'Staten Island had 581,937 complaints [in all].';
  const out = writeAnswer(text, resolver({ 1: { value: '581937', shown: '581,937' } }));
  assert.equal(out.text, text);
  assert.equal(out.changed, false);
});

test('D11 = (a) (red): a reference in a code block or an inline code span is taken out, the code\'s own text stays, and no place is recorded there', () => {
  const { writeAnswer } = need(WRITER, 'writer.ts');
  const cell = resolver({ 1: { value: '581937', shown: '581,937' } });
  const fenced = writeAnswer('Count:\n```python\ntotal = 581937 [cite:1]\n```\nIt was [cite:1].', cell);
  assert.equal(fenced.text, 'Count:\n```python\ntotal = 581937\n```\nIt was 581,937.');
  assert.equal(fenced.places.get(1).length, 1, 'one place, outside the code');
  assert.equal(writeAnswer('Use `x = [cite:1]` here.', cell).text, 'Use `x =` here.');
});

test('the list (red): one entry for a cell named twice, both places; renumbered in reading order; UTF-8 byte places on a non-ASCII answer; no entry without a place', () => {
  const { createCiteStep } = need(STEP, 'step.ts');
  const step = createCiteStep();
  const result = '[{"borough":"Staten Island","count":"581937"},{"borough":"Bronx","count":"1694251"}]';
  const context = { calls: [{ name: 'socrata__get_data', args: { dataset_id: 'abcd-1234' } }], results: [result], shownRows: [2] };
  const reply = step.cite({ citations: [{ call: 1, row: 2, column: 'count' }, { call: 1, row: 1, column: 'count' }, { call: 1, row: 1, column: 'borough' }] }, context);
  assert.equal(reply.outcome, 'accepted');
  const again = step.cite({ citations: [{ call: 1, row: 1, column: 'count' }] }, context);
  assert.match(again.text, /^Citation 2 is "581937"/, 'a cell named again gets its number again');
  const written = 'Café: Staten Island had [cite:2] — the Bronx [cite:1]; again, [cite:2].';
  const delivered = step.write(written);
  assert.equal(delivered, 'Café: Staten Island had 581,937 — the Bronx 1,694,251; again, 581,937.');
  const list = step.citedValues();
  assert.deepEqual(list.map((e: Mod) => Object.keys(e)), [0, 1].map(() => ['n', 'value', 'shown', 'call', 'row', 'column', 'places']));
  assert.deepEqual(list.map((e: Mod) => [e.n, e.value, e.row]), [[1, '581937', 1], [2, '1694251', 2]], 'renumbered in reading order; the borough cell has no place and is not listed');
  const bytes = Buffer.from(delivered, 'utf8');
  for (const e of list) {
    assert.ok(e.places.length >= 1);
    for (const [s, end] of e.places) assert.equal(bytes.subarray(s, end).toString('utf8'), e.shown);
  }
  assert.equal(list[0].places.length, 2, 'the cell named twice has both places');
  assert.notEqual(list[0].places[0][0], delivered.indexOf('581,937'), 'premise: a character offset would differ on this answer');
});

test('the step (red): each location it cannot read is refused with a sentence and no number', () => {
  const { createCiteStep } = need(STEP, 'step.ts');
  const step = createCiteStep();
  const rows = '{"data":[{"name":"a","n":"5","empty":null,"parts":{"x":1}},{"name":"b","n":"7"}],"total_rows":2}';
  const context = {
    calls: [
      { name: 'load_source', args: { alias: 'socrata' }, operationType: 'load_source' },
      { name: 'socrata__get_data', args: { dataset_id: 'abcd-1234' } },
      { name: 'socrata__get_data', args: { dataset_id: 'fail-0001' }, failed: true },
      { name: 'socrata__get_data', args: { dataset_id: 'text-0001' } },
    ],
    results: [undefined, rows, undefined, 'not rows at all'],
    shownRows: [undefined, 1, undefined, undefined],
  };
  const cases: Array<[Mod, RegExp]> = [
    [{ call: 9, row: 1, column: 'n' }, /not one of your earlier tool calls/],
    [{ call: 1, row: 1, column: 'n' }, /one of this site's own steps/],
    [{ call: 3, row: 1, column: 'n' }, /that call failed/],
    [{ call: 4, row: 1, column: 'n' }, /not a table of rows/],
    [{ call: 2, row: 1, column: 'nope' }, /a column you named is not in its rows/],
    [{ call: 2, row: 3, column: 'n' }, /has no row 3/],
    [{ call: 2, row: 2, column: 'n' }, /did not show you row 2/],
    [{ call: 2, row: 1, column: 'empty' }, /has no value in column empty/],
    [{ call: 2, row: 1, column: 'parts' }, /made of parts/],
  ];
  for (const [location, sentence] of cases) {
    const reply = step.cite({ citations: [location] }, context);
    assert.equal(reply.outcome, 'refused', JSON.stringify(location));
    assert.match(reply.text, sentence, JSON.stringify(location));
    assert.doesNotMatch(reply.text, /\[cite:\d+\]|Citation \d/, `${JSON.stringify(location)}: a refusal gives no number`);
  }
  assert.equal(step.cite({ citations: [] }, context).outcome, 'refused', 'an empty list');
  assert.equal(step.cite(undefined, context).outcome, 'refused', 'arguments that did not parse');
  assert.equal(step.cite({ citations: [{ call: 2, row: 1, column: 'n' }, { call: 9, row: 1, column: 'n' }] }, context).outcome, 'partly-accepted');
});

test('criterion 8 (red): a result that already has a column named row is numbered in another field, the column kept, and the model is told the field', () => {
  const { numberRowsForModel } = need(STEP, 'step.ts');
  const out = numberRowsForModel('{"data":[{"row":"x","v":9007199254740993},{"row":"y","v":2.50}],"total_rows":2}');
  assert.equal(out.text, '{"data":[{"_row":1,"row":"x","v":9007199254740993},{"_row":2,"row":"y","v":2.50}],"total_rows":2}');
  assert.match(out.note, /field named _row/);
  const plain = numberRowsForModel('[{"a":1}]');
  assert.equal(plain.text, '[{"row":1,"a":1}]');
  assert.equal(plain.note, '');
  assert.equal(numberRowsForModel('not json').text, 'not json');
});
