// F-B4 (S6 B3, the seat's ruling 6), the replay's reader of the static map: a replay of a record that offered or loaded
// a source this site serves is offered that source, whether or not it is one of the eight the static router names.
//
// `replayOfferedSet` (`replay-loop.ts`) is the one decision both of its readers take: `replayLoopOptionsForPackage`
// lists the set in loop (a record of an in-loop run replays over the same narrowed set) and narrows the tools, the
// prompt and the transport by it, and the replay route states it in its response, `lacking` included. At the hundred a
// record of an in-loop run can offer and load HealthData.gov, a Socrata pack outside the eight.
//
// WHAT MAKES IT ABLE TO FAIL. Every set names HealthData.gov (outside the eight) beside City Record (inside), so a reader
// of the static eight keeps the second and drops the first, or names it among the sources this site lacks. A decoy id
// the site does not serve sits beside them and must still be named lacking.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CIVIC_MANIFEST } from '@typedstandards/civic-typed-router';

for (const name of ['DATA_COMMONS_API_KEY', 'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'BOSTON_OPENCONTEXT_MCP_URL',
  'SOURCE_ROUTING', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL', 'CKAN_MCP_URL']) {
  delete process.env[name];
}
// Nothing is sent: the decision is pure over the configuration; the base only has to be configured.
process.env.SOCRATA_MCP_URL = 'http://127.0.0.1:9/socrata/mcp';
process.env.DATA_COMMONS_MCP_URL = 'http://127.0.0.1:9/dc/mcp';

const inventory = await import('../mcp/inventory.ts');
const { readMcpEnvFromProcess } = await import('../mcp/registry.ts');
const { replayOfferedSet } = await import('./replay-loop.ts');

const configured = readMcpEnvFromProcess();
const OUTSIDE = 'healthdata-gov';
const INSIDE = 'nyc-record';

function loadSpan(alias: string) {
  return {
    spanId: `load-${alias}`,
    parentSpanId: 'root',
    attributes: [
      { key: 'tool.name', value: { stringValue: 'load_source' } },
      { key: 'tool.operation_type', value: { stringValue: 'load_source' } },
      { key: 'tool.load_outcome', value: { stringValue: 'loaded' } },
      { key: 'tool.arguments', value: { stringValue: JSON.stringify({ alias }) } },
    ],
  };
}

/** A record of an in-loop run that offered `offered` and whose trace shows `loaded` loaded. */
function inLoopRecord(offered: Array<{ sourceId: string; alias: string }>, loaded: string[]) {
  return {
    extensions: {
      'org.civicaitools.composition': {
        routing: { method: 'in-loop' },
        sourcesOffered: offered.map((row) => ({ ...row, reason: 'selected' })),
      },
    },
    trace: { resourceSpans: [{ scopeSpans: [{ spans: [{ spanId: 'root', attributes: [] }, ...loaded.map(loadSpan)] }] }] },
  };
}

test('F-B4 premise: the app serves every source its inventory admits, and HealthData.gov is a Socrata pack it serves outside the eight', () => {
  const admitted = inventory.loadedInventory().admitted;
  // 100 at the 2026-12-28.1 inventory; 103 at 2026-12-31.1 (#927), which admits three more with no switch here.
  assert.equal(admitted.length, 103);
  assert.equal(admitted.find((entry) => entry.sourceId === OUTSIDE)?.base, 'socrata');
  assert.ok(!CIVIC_MANIFEST.some((entry) => entry.sourceId === OUTSIDE), 'HealthData.gov is one of the eight');
});

test('F-B4: a replay of a record that offered a served source outside the eight is offered it, and lacks only what the site does not serve', () => {
  const offered = replayOfferedSet(inLoopRecord([
    { sourceId: OUTSIDE, alias: 'healthdata_gov' },
    { sourceId: INSIDE, alias: 'nyc_record' },
    { sourceId: 'not-a-source', alias: 'not_a_source' },
  ], ['healthdata_gov']), configured);
  assert.equal(offered.from, 'sourcesOffered');
  assert.deepEqual([...offered.sources].sort(), [OUTSIDE, INSIDE].sort());
  assert.deepEqual(offered.lacking, ['not-a-source']);
});

test('F-B4: a replay of an all-sources record carries the eight\'s tools, and names lacking only what the site does not serve', () => {
  // An all-sources record at the hundred states every served source offered (`composeSystemPrompt`'s `sourcesOffered`)
  // while its tools carried the eight's. Its replay runs on the same tools, so its set is the eight's; a served source
  // the tools do not carry is not a source this site lacks.
  const record = inLoopRecord([
    { sourceId: OUTSIDE, alias: 'healthdata_gov' },
    { sourceId: INSIDE, alias: 'nyc_record' },
    { sourceId: 'not-a-source', alias: 'not_a_source' },
  ], []);
  delete (record.extensions['org.civicaitools.composition'] as { routing?: unknown }).routing;
  const offered = replayOfferedSet(record, configured);
  assert.deepEqual(offered.sources, [INSIDE]);
  assert.deepEqual(offered.lacking, ['not-a-source']);
});

test('F-B4: a source the record\'s trace shows loaded and its set does not state is named, outside the eight as inside', () => {
  const offered = replayOfferedSet(inLoopRecord([{ sourceId: 'socrata', alias: 'socrata' }], ['healthdata_gov', 'nyc_record']), configured);
  assert.deepEqual([...(offered.loadedUnstated ?? [])].sort(), [OUTSIDE, INSIDE].sort());
});
