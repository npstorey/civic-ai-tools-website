// S6 B2-5, W6 (npstorey/civic-ai-tools#346; hub ADR-0041): a record that declares `civicaitools-v1`, or no profile, reads
// as it did before `civicaitools-v2`: the same groups, "Not requested", "which this site has no words for", and no line
// for the sources not shown.
//
// THE PIN. `fixtures/chooser-v1-at-main.json` holds what `source-chooser.ts` at main `315f0ae6` read from each record: the
// chooser itself, its lines and its card. It was written by running that commit's own module over the five published
// records in this folder and over the built ones the file carries whole (`pkg`, `trace`). This test reads the same inputs
// with the module here and compares all three.
//
// WHAT CAN FAIL. The built records carry what a v2 page reads and a v1 page must not: the tools the run offered, a
// routing configuration with a cap, a selection's rule and span, and one list marked `listedBy`. Each kind of rule, a
// search, a pack, a load refused and a trace stored by reference has a record. A run's trace whose list has no `listedBy`
// is one main's own runs wrote, so it reads as the v1 record it is published as.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chooserCardItems, chooserFromPackage, chooserFromTrace, chooserLines, type SourceChooser } from './source-chooser.ts';

interface Case { name: string; file?: string; pkg?: unknown; trace?: unknown; main: unknown }
const FIXTURES = new URL('./fixtures/', import.meta.url);
const read = (name: string): unknown => JSON.parse(fs.readFileSync(new URL(name, FIXTURES), 'utf8'));
const { cases } = read('chooser-v1-at-main.json') as { cases: Case[] };

const asJson = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const readingOf = (chooser: SourceChooser) => asJson({ chooser, lines: chooserLines(chooser), card: chooserCardItems(chooser) });

test('premise: the file holds the published records, records that declare v1, records that declare nothing, and runs', () => {
  assert.equal(cases.filter((c) => c.file).length, 5);
  const profiles = cases.filter((c) => c.pkg).map((c) => (c.pkg as { producerProfile?: string }).producerProfile);
  assert.ok(profiles.includes('ai-assisted-analysis/civicaitools-v1') && profiles.includes(undefined));
  assert.equal(cases.filter((c) => c.trace).length, 3);
});

for (const c of cases) {
  test(`as at main 315f0ae6: ${c.name}`, () => {
    const chooser = c.trace ? chooserFromTrace(c.trace) : chooserFromPackage(c.pkg ?? read(c.file!));
    assert.ok(chooser);
    assert.deepEqual(readingOf(chooser), c.main);
  });
}
