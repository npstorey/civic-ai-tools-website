// D7 = C (the owner's ruling 7601195736; Sprint CV-1, website #837): the rule `shownText` writes a cited value's shown
// text by. Thousands separators on every number, except a value whose column's whole name, or the last part of that
// name, is one of zip, zipcode, postcode, id, code, fips, geoid, bbl, bin, year, yr or number; that value is written as
// returned. A name is split on `_`, on `-` and on a change of case. Unchanged under every rule: text, a number whose
// whole-number part starts with a zero, and every decimal digit, as returned.
//
// THE CASES are the card's: the five `incident_number` cells of CV0's sitting (CV2a's D7 table, its `incident_number`
// lines), the card's example columns, and its controls, which the anchor rule and C write alike.
//
// WHAT MAKES IT ABLE TO FAIL. At the commit before C, `shownText` is the anchor rule, which writes every case of the
// tests marked red with separators (`26,091,571`, `11,201`, `2,025`, `48,817,392`, `12,345`). The controls pass on
// both sides: they are the shapes in which C must not differ from the anchor rule, `code_violations` among them (a name
// part on the list that is not the last part).
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anchorShownRule, shownText } from './value.ts';
import { createCiteStep } from './step.ts';

const INCIDENT_NUMBERS = ['26091571', '26122251', '26134283', '26134940', '26135803'];
const WORDS = ['zip', 'zipcode', 'postcode', 'id', 'code', 'fips', 'geoid', 'bbl', 'bin', 'year', 'yr', 'number'];

test('D7 = C (red): the five incident_number cells of the sitting are written as returned', () => {
  for (const value of INCIDENT_NUMBERS) {
    assert.equal(shownText(value, 'incident_number'), value, `${value} as text`);
    assert.equal(shownText(Number(value), 'incident_number'), value, `${value} recorded as a number`);
  }
});

test('D7 = C (red): the card\'s example columns are written as returned: a ZIP code, a year, a fiscal year, an id, a count named number', () => {
  const cases: Array<[string, string | number, string]> = [
    ['incident_zip', '11201', '11201'],
    ['year', '2025', '2025'],
    ['year', 2025, '2025'],
    ['fiscal_year', '2025', '2025'],
    ['complaint_id', '48817392', '48817392'],
    ['total_number', '12345', '12345'],
    ['fiscal_year', '2025.50', '2025.50'],
  ];
  for (const [column, value, shown] of cases) assert.equal(shownText(value, column), shown, `${column}: ${value}`);
});

test('D7 = C (red): every word on the list, as the whole name and as the last part after `_`, `-` or a change of case', () => {
  for (const word of WORDS) {
    const camel = `count${word[0].toUpperCase()}${word.slice(1)}`;
    for (const column of [word, `count_${word}`, `count-${word}`, camel]) {
      assert.equal(shownText('48817392', column), '48817392', column);
    }
  }
  assert.equal(shownText('2025', 'fiscalYear'), '2025', 'the card\'s own case-change example');
});

test('D7 = C (pin): the controls are written as the anchor rule writes them', () => {
  const controls: Array<[string, string | number, string]> = [
    ['count', '1564', '1,564'],
    ['num_employees', '75', '75'],
    ['avg', '115838.537214006528', '115,838.537214006528'],
    ['code_violations', '12345', '12,345'],
    ['year_count', '2025', '2,025'],
    ['numbers', '12345', '12,345'],
  ];
  for (const [column, value, shown] of controls) {
    assert.equal(shownText(value, column), shown, `${column}: ${value}`);
    assert.equal(shownText(value, column), anchorShownRule(value, column), `${column}: C writes it as the anchor rule does`);
  }
});

test('D7 = C (pin): text, a whole-number part starting with a zero, and every decimal digit are as returned', () => {
  assert.equal(shownText('Staten Island', 'borough_code'), 'Staten Island');
  assert.equal(shownText('01234', 'count'), '01234');
  assert.equal(shownText('01234', 'incident_zip'), '01234');
  assert.equal(shownText('1234.50', 'amount'), '1,234.50');
  assert.equal(shownText(true, 'is_code'), 'true');
});

test('D7 = C (red): through the step, an incident_number cell is written into the answer and the list as returned, beside a count with separators', () => {
  const step = createCiteStep();
  const result = '{"data":[{"incident_number":"26135803","count":"1564"}],"total_rows":1}';
  const context = { calls: [{ name: 'socrata__get_data', args: { dataset_id: 'abcd-1234' } }], results: [result], shownRows: [1] };
  const reply = step.cite({ citations: [{ call: 1, row: 1, column: 'incident_number' }, { call: 1, row: 1, column: 'count' }] } as never, context as never);
  assert.equal(reply.outcome, 'accepted');
  assert.equal(step.write('Incident [cite:1] drew [cite:2] responses.'), 'Incident 26135803 drew 1,564 responses.');
  assert.deepEqual(
    step.citedValues().map((e) => [e.column, e.value, e.shown]),
    [['incident_number', '26135803', '26135803'], ['count', '1564', '1,564']],
  );
});
