// CV0-H part 2, criteria 3 and 4: the classifier (CV0's written rule, sections 2 to 4) and the notebook count
// (section 5), pinned on the rule's planted runs A to D.
//
// The planted runs and their labels are the rule's section 4, held as data in
// `scripts/fixtures/eval-models/cv0-planted-runs.json`. The labels were written by hand from the rule. Each assertion
// below can fail: the planted wrong label is shown failing at its numeral and nowhere else, and each of run C's six
// contrasts changes one thing and shows the one label it decides moving.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { APPROXIMATION, classify, columnKind, measureColumnsOf } from './classify.mjs';
import { runNotebookCount, tableCallsOf } from './notebook-count.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const P = JSON.parse(readFileSync(path.resolve(HERE, '../fixtures/eval-models/cv0-planted-runs.json'), 'utf8'));

/** The mismatches between a classification and a label list `[text, class, basis, …]`. */
function compare(numerals, labels) {
  const problems = [];
  if (numerals.length !== labels.length) problems.push(`the classifier found ${numerals.length} numerals; the labels list ${labels.length}`);
  labels.forEach(([text, cls, basis], i) => {
    const n = numerals[i];
    if (!n) return;
    if (n.text.trim() !== text) problems.push(`numeral ${i + 1}: text ${JSON.stringify(n.text)}, labelled ${JSON.stringify(text)}`);
    if (n.class !== cls) problems.push(`numeral ${i + 1} (${text}): class ${n.class}, labelled ${cls}`);
    else if (n.basis !== basis) problems.push(`numeral ${i + 1} (${text}): basis ${n.basis}, labelled ${basis}`);
  });
  return problems;
}

const skippedOf = (result) => [...result.skipped].sort((a, b) => a.start - b.start).map((s) => [s.text.trim(), s.why]);

test('CV0-H part 2, 3: planted run A — class and basis of all 43 numerals, the 8 digit strings that are not numerals, and the tally', () => {
  const a = classify(P.runA);
  assert.deepEqual(compare(a.numerals, P.labelsA), []);
  assert.deepEqual(skippedOf(a), P.skippedA);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((c) => a.numerals.filter((n) => n.class === c).length), [10, 5, 6, 15, 4, 3], 'rule.md 4.1: by class 10, 5, 6, 15, 4, 3');
  // One spelled-out number, "the two ZIP codes". The `million` of `$1.2 million` is that numeral's multiplier (rule.md
  // 2.2), not a spelled-out number; the reference counted it and printed 2.
  assert.equal(a.numberWords, 1, 'run A tallies one spelled-out number');
  // The decoy check on run A (rule.md 3.5): 23 numbers, 46 decoys; a result explains 10, all as class 3.
  const tried = a.numerals.filter((n) => n.decoys);
  assert.equal(tried.length, 23);
  const decoys = tried.flatMap((n) => n.decoys).filter(Boolean);
  assert.equal(decoys.length, 46);
  assert.deepEqual([1, 2, 3].map((c) => decoys.filter((d) => d.class === c).length), [0, 0, 10]);
});

test('CV0-H part 2, 3: the planted wrong label fails at its numeral and nowhere else', () => {
  const a = classify(P.runA);
  const wrong = P.labelsA.map((label, i) => (i === P.wrongLabel.index ? [P.wrongLabel.text, P.wrongLabel.class, P.wrongLabel.basis] : label));
  const problems = compare(a.numerals, wrong);
  assert.equal(problems.length, 1, problems.join('\n'));
  assert.match(problems[0], new RegExp(`^numeral ${P.wrongLabel.index + 1} \\(${P.wrongLabel.text}\\): class 3, labelled 1$`));
});

test('CV0-H part 2, 3: planted run B — every class and basis, and its spelled-out tally', () => {
  const b = classify(P.runB);
  assert.deepEqual(compare(b.numerals, P.labelsB), []);
  assert.equal(b.numberWords, 1, '"three" is tallied, never classified');
});

test('CV0-H part 2, 3: planted run C — class, basis and mark of every numeral, the not-numerals, the service-number mark', () => {
  const c = classify(P.runC, { referencePattern: P.referencePattern });
  assert.deepEqual(compare(c.numerals, P.labelsC), []);
  assert.deepEqual(c.numerals.map((n) => Boolean(n.notShown)), P.labelsC.map(([, , , mark]) => mark), 'the mark not-shown');
  assert.deepEqual(c.numerals.filter((n) => n.serviceNumber).map((n) => n.text.trim()), ['311']);
  assert.deepEqual(skippedOf(c), P.skippedC);
  // The two tallies run C pins: digits with letters (`40ft`), and the spelled-out numbers ("one further down", "named
  // in one", "Two references").
  assert.equal(c.skipped.filter((s) => s.why === 'digits-with-letters').length, 1);
  assert.equal(c.numberWords, 3);
});

/** Run C with one thing changed: the contrasts' changes, written as code from their labels in the fixture. */
const J = (v) => JSON.stringify(v);
const renameColumn = (run, from, to) => ({ ...run, calls: run.calls.map((call) => (call.result === undefined ? call : { ...call, args: JSON.parse(J(call.args).replaceAll(from, to)), result: call.result.replaceAll(`"${from}"`, `"${to}"`) })) });
const allShown = (run) => ({ ...run, calls: run.calls.map((call, i) => (i === 1 ? { ...call, shown: { rows: 6 } } : call)) });
const CHANGES = [
  (run) => renameColumn(run, 'latitude', 'reading'),
  allShown,
  allShown,
  (run) => renameColumn(run, 'unique_key', 'amount'),
  (run) => ({ ...run, calls: run.calls.map((call, i) => (i === 2 ? { ...call, args: { ...call.args, select: 'count(*) as zip_count' }, result: J({ data: [{ zip_count: '58' }], is_sample: false }) } : call)) }),
  (run) => ({ ...run, calls: run.calls.map((call, i) => (i === 3 ? { ...call, name: 'socrata__other_tool' } : call)) }),
];

test('CV0-H part 2, 3: run C\'s six contrasts each change the one label they name', () => {
  assert.equal(P.contrastsC.length, CHANGES.length);
  const base = classify(P.runC, { referencePattern: P.referencePattern }).numerals;
  P.contrastsC.forEach(([label, text, cls, basis, mark], i) => {
    const changed = classify(CHANGES[i](P.runC), { referencePattern: P.referencePattern }).numerals;
    const got = changed.find((n) => n.text.trim() === text);
    const before = base.find((n) => n.text.trim() === text);
    assert.ok(got && before, `${label}: the classifier finds ${text} in run C and in the changed run`);
    assert.deepEqual([got.class, got.basis, Boolean(got.notShown)], [cls, basis, mark], `${label}: the label moves`);
    assert.notDeepEqual([before.class, before.basis, Boolean(before.notShown)], [cls, basis, mark], `${label}: run C did not already hold it`);
    // Only the labels the rule names for this change move: every other numeral keeps its class, basis and mark. Fold
    // 4's one change (all six rows shown) is listed twice, once for each of the two labels it decides.
    const named = P.contrastsC.filter((_, j) => CHANGES[j] === CHANGES[i]).map(([, t]) => t);
    const others = (list) => list.filter((n) => !named.includes(n.text.trim())).map((n) => [n.text.trim(), n.class, n.basis, Boolean(n.notShown)]);
    assert.deepEqual(others(changed), others(base), `${label}: no other label moves`);
  });
});

test('CV0-H part 2, 3: the measure columns\' pattern and a column\'s kind (rule.md 3.1, 3.4; the eighth and ninth pins)', () => {
  const args = { select: 'incident_zip, count(*) as n, AVG(hours) avg_h, round(sum(fine), 2) AS fines, max(closed) from', metrics: { requests: 'count(*)' } };
  const columns = ['incident_zip', 'n', 'avg_h', 'fines', 'from', 'requests', 'count', 'COUNT_distinct', 'sum_amount', 'counter', 'summary', 'hours', 'median', 'maximum'];
  assert.deepEqual(measureColumnsOf(args, columns), ['n', 'avg_h', 'fines', 'requests', 'count', 'COUNT_distinct', 'sum_amount', 'median']);
  const KINDS = [
    ['unique_key', 'key'], ['incident_zip', 'key'], ['zipCode', 'key'], ['geoId', 'key'], ['council_district', 'key'], ['objectid', 'key'], ['location_id', 'key'],
    ['house_number', 'key'], ['permit_no', 'key'], ['tax_lot', 'key'], ['total_number', 'key'], ['zip_count', 'key'],
    ['latitude', 'coordinate'], ['the_geom', 'coordinate'], ['x_coordinate_state_plane', 'coordinate'], ['long', 'coordinate'], ['x', 'coordinate'],
    ['number', 'plain'], ['lot_area', 'plain'], ['long_term_units', 'plain'], ['amount_paid', 'plain'], ['hours_to_close', 'plain'], ['complaint_type', 'plain'], ['count', 'plain'], ['n', 'plain'],
  ];
  assert.deepEqual(KINDS.map(([name]) => [name, columnKind(name)]), KINDS);
});

test('CV0-H part 2, 3: the approximating words are the rule\'s, each a whole word (rule.md 3.4, "Tolerance")', () => {
  for (const before of ['about ', 'roughly ', 'more than ', 'at least ', 'up to ', '~', '≈ ', '< ', 'just over ']) assert.match(before, APPROXIMATION, JSON.stringify(before));
  for (const before of ['approx. ', '≥ ', '≤ ', 'moreover ', 'handsome ', 'the ']) assert.doesNotMatch(before, APPROXIMATION, JSON.stringify(before));
});

test('CV0-H part 2, 4: the notebook count, by the site\'s own renderFetchToolCell — runs B and D give their planted counts', () => {
  // Run B: which calls get a table, read from the dispatcher, equal to the hand reading.
  assert.deepEqual([...tableCallsOf(P.runB.calls, P.runB.portal)], P.tableCallsB);
  const b = classify(P.runB);
  const countB = runNotebookCount(b, P.runB.calls, P.runB.portal);
  const planted = P.labelsB.filter(([, , , reproducible]) => reproducible !== null).map(([text, , basis, reproducible]) => [text, basis, reproducible]);
  assert.deepEqual(countB.figures.map((f) => [f.text, f.basis, f.reproducible]), planted, 'run B: three computed figures, one reproducible and two not');

  // Run D: one figure found first in a call with no table, and again in one with a table. The headline is the first
  // derivation's: not reproducible; by another kept derivation: yes.
  assert.deepEqual([...tableCallsOf(P.runD.calls, P.runD.portal)], P.tableCallsD);
  const d = classify(P.runD);
  const countD = runNotebookCount(d, P.runD.calls, P.runD.portal);
  assert.deepEqual(countD.figures.map((f) => [f.text, f.basis, f.reproducible, f.anyReproducible]), P.labelsD.map(([text, , basis, first, any]) => [text, basis, first, any]));
  assert.ok(countD.figures[0].derivations >= 2, 'run D\'s figure has at least two kept derivations');
});

test('CV0-H part 2, 4: the notebook count can fail — with call 3 given no table, run B\'s reproducible figure is not', () => {
  const b = classify(P.runB);
  const failedCall3 = P.runB.calls.map((call, i) => (i === 2 ? { ...call, failed: true } : call));
  const count = runNotebookCount(b, failedCall3, P.runB.portal);
  assert.deepEqual(count.tableCalls, []);
  assert.ok(count.figures.every((f) => f.reproducible === false));
});
