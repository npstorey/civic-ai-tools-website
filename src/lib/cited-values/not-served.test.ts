// CV2b (Sprint CV-1, website #837; contract §6.2 criterion 4, A14): where a record's answer is not served, its cited
// values are not served either.
//
// THE PATHS (the phase report lists each with its lines, from a census of every route and page that serves a stored
// package or part of one). A sealed record read by anyone but its creator is refused 404 on every content path, and
// its commitment carries neither `extensions` nor the trace: nothing of the record's cited values is served there. A
// withdrawn record and a record whose question is hash-only still serve their answer, so neither is a path where the
// answer is not served. The one path that withholds the answer while it serves other parts of the record is the record
// page, when the answer is a stored blob it could not fetch or whose bytes did not verify: the page shows a sentence in
// the answer's place and still shows steps read from the trace and blocks read from the extensions. That is the path
// driven here, through the page's one adapter (`adaptRecord`).
//
// SHAPED TO FAIL. The same record adapted with its answer served carries the shown text (the instrument can see a cited
// value); withheld, the model must carry neither the shown text nor the value, though the record states both twice, in
// its extension and in its trace's root attribute.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { adaptRecord } from '../../components/answer-view/adapt-record.ts';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'flows', 'fixtures');
const base = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'record-2f32d9.package.json'), 'utf8')) as Json;

const OUTPUT = 'The count was 7,777,777 in all.';
const ENTRY = { n: 1, value: '7777777', shown: '7,777,777', call: 1, row: 1, column: 'cnt', places: [[14, 23]] };

/** The fixture record carrying a cited value: its output, its extension and its trace's root attribute. */
function citedRecord(): Json {
  const pkg = structuredClone(base);
  pkg.output = OUTPUT;
  pkg.extensions = { ...(pkg.extensions ?? {}), 'org.civicaitools.cited-values': { values: [ENTRY] } };
  const spans = pkg.trace.resourceSpans[0].scopeSpans[0].spans as Json[];
  const root = spans.find((s) => !s.parentSpanId)!;
  root.attributes = [...root.attributes, { key: 'analysis.cited_values', value: { stringValue: JSON.stringify([ENTRY]) } }];
  return pkg;
}

const model = (resolution: Json | null): string =>
  JSON.stringify(adaptRecord({
    stored: citedRecord(), resolution, row: { slug: 'fixture', summary: 'fixture', contentProfile: null, captureMethod: null }, instance: null, servedStatement: null,
  } as never));

test('A14 (pin): premise: with the answer served, the page model carries the cited value, so this instrument can see one', () => {
  assert.equal(Buffer.from(OUTPUT).subarray(14, 23).toString(), '7,777,777', 'premise: the place holds the shown text');
  assert.ok(model(null).includes('7,777,777'));
});

for (const [why, resolution] of [
  ['the answer\'s blob could not be fetched', { outputUnavailable: true }],
  ['the answer\'s blob did not verify', { outputMismatch: true }],
] as const) {
  test(`A14 (pin): where ${why}, the record page serves no cited value: neither the shown text nor the value`, () => {
    const served = model(resolution);
    assert.ok(!served.includes('7,777,777'), 'the shown text');
    assert.ok(!served.includes('7777777'), 'the value');
    assert.ok(!served.includes('analysis.cited_values'), 'the root attribute');
  });
}
