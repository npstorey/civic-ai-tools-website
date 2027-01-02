// F-B4 (S6 B3, the seat's ruling 6): a reader's pick of a source the app serves is kept, whether or not the source is
// one of the eight the static router names. At the hundred the app admits 100 sources (`inventory.ts`), and the picks
// (`src/lib/sources/picks.ts`, the one server function every route that takes a question reads) must read the set the
// app serves: a pick of HealthData.gov, a Socrata pack outside the eight, is a pick of a served source.
//
// WHAT MAKES IT ABLE TO FAIL. Each assertion names a source outside the eight (`healthdata-gov`) beside one inside them
// (`nyc-record`), so a reader of the static eight keeps the second and drops the first. Decoys sit beside the survivor:
// an id the inventory does not hold, a repeat, and a pick the reader has set Off, each of which must add nothing.
//
// S7 W1 (npstorey/civic-ai-tools#371): the set is the run's own router's. An in-loop run reads the 100; an `all-sources`
// run offers the static router's eight, so the same pick counts in the first and not in the second. Every assertion
// names the run's routing.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CIVIC_MANIFEST } from '@typedstandards/civic-typed-router';

for (const name of ['DATA_COMMONS_API_KEY', 'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'BOSTON_OPENCONTEXT_MCP_URL',
  'SOURCE_ROUTING', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL', 'CKAN_MCP_URL']) {
  delete process.env[name];
}
// A loopback address nothing answers: these functions are pure and send nothing; the base only has to be configured.
process.env.SOCRATA_MCP_URL = 'http://127.0.0.1:9/socrata/mcp';
process.env.DATA_COMMONS_MCP_URL = 'http://127.0.0.1:9/dc/mcp';

const inventory = await import('../mcp/inventory.ts');
const { readMcpEnvFromProcess } = await import('../mcp/registry.ts');
const { pickedRunOf, picksFromBody } = (await import('./picks.ts')) as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const configured = readMcpEnvFromProcess();
const OUTSIDE = 'healthdata-gov';
const INSIDE = 'nyc-record';

test('F-B4 premise: the app serves every source its inventory admits, and HealthData.gov is a Socrata pack it serves outside the eight', () => {
  const admitted = inventory.loadedInventory().admitted;
  // 100 at the 2026-12-28.1 inventory; 103 at 2026-12-31.1 (#927), which admits three more with no switch here.
  assert.equal(admitted.length, 103);
  assert.equal(admitted.find((entry) => entry.sourceId === OUTSIDE)?.base, 'socrata');
  assert.equal(admitted.find((entry) => entry.sourceId === INSIDE)?.base, 'socrata');
  assert.ok(!CIVIC_MANIFEST.some((entry) => entry.sourceId === OUTSIDE), 'HealthData.gov is one of the eight');
  assert.ok(CIVIC_MANIFEST.some((entry) => entry.sourceId === INSIDE), 'City Record is not one of the eight');
});

test('F-B4: a question\'s body keeps a pick of a served source outside the eight, and drops an id the app does not serve', () => {
  assert.deepEqual(
    picksFromBody({ picks: [OUTSIDE, 'not-a-source', INSIDE, OUTSIDE] }),
    { kind: 'picked', ids: [OUTSIDE, INSIDE] },
  );
});

test('F-B4: a pick of a served source outside the eight, On, survives and is the run\'s selection', () => {
  const run = pickedRunOf([OUTSIDE], configured, { enforced: true, states: { [OUTSIDE]: 'on' } }, false, 'in-loop');
  assert.deepEqual(run.survivors, [OUTSIDE]);
  assert.deepEqual(run.selection, [OUTSIDE]);
  assert.equal(run.usable, true, 'a run whose one pick survives On is not refused no_picks_usable');
});

test('F-B4: beside a pick inside the eight, both survive; the reader\'s Off still drops it', () => {
  const both = pickedRunOf([OUTSIDE, INSIDE], configured, { enforced: true, states: { [OUTSIDE]: 'on', [INSIDE]: 'on' } }, false, 'in-loop');
  assert.deepEqual([...both.survivors].sort(), [OUTSIDE, INSIDE].sort());
  const off = pickedRunOf([OUTSIDE, INSIDE], configured, { enforced: true, states: { [OUTSIDE]: 'off', [INSIDE]: 'on' } }, false, 'in-loop');
  assert.deepEqual(off.survivors, [INSIDE]);
});

test('F-B4: a pick outside the eight with no stored state is asked about first, as any pick is', () => {
  const run = pickedRunOf([OUTSIDE], configured, { enforced: true, states: {} }, true, 'in-loop');
  assert.deepEqual(run.survivors, [OUTSIDE]);
  assert.deepEqual(run.selection, []);
  assert.equal(run.usable, true, 'a run that can pause keeps an Ask-first pick');
  assert.equal(pickedRunOf([OUTSIDE], configured, { enforced: true, states: {} }, false, 'in-loop').usable, false);
});

test('S7 W1: on an all-sources run a pick outside the eight does not count; alone, the question is refused', () => {
  const on = { enforced: true, states: { [OUTSIDE]: 'on', [INSIDE]: 'on' } };
  const alone = pickedRunOf([OUTSIDE], configured, on, false, 'all-sources');
  assert.deepEqual([alone.survivors, alone.selection, alone.usable], [[], [], false]);
  // The dormant gate reads every source On; the run's router still decides.
  assert.equal(pickedRunOf([OUTSIDE], configured, { enforced: false, states: {} }, false, 'all-sources').usable, false);
  // Beside a pick the run offers, the question goes on with that one.
  const both = pickedRunOf([OUTSIDE, INSIDE], configured, on, false, 'all-sources');
  assert.deepEqual([both.survivors, both.selection, both.usable], [[INSIDE], [INSIDE], true]);
});

test('S7 W1: the picks an all-sources run keeps are the sources its own prompt and record are composed from', async () => {
  const { composeSystemPrompt } = await import('../mcp/socrata-skill.ts');
  const every = inventory.loadedInventory().admitted.map((entry) => entry.sourceId as string);
  const on = { enforced: true, states: Object.fromEntries(every.map((id) => [id, 'on'])) };
  const composed = await composeSystemPrompt({ configured });
  const offered = composed.sourcesOffered.filter((source) => source.reason === 'configured').map((source) => source.sourceId);
  assert.ok(offered.length > 1, `premise: ${offered.join(', ')}`);
  assert.deepEqual(pickedRunOf(every, configured, on, false, 'all-sources').survivors, offered);
});
