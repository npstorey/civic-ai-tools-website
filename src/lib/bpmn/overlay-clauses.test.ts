// npstorey/civic-ai-tools#379: which calls the flow diagram draws query clauses for (`./animation.ts`, `buildOverlay`).
//
// The overlay draws a call's `select`, `where`, `group`, `order` and `limit` as SELECT, WHERE, GROUP BY, ORDER BY and
// LIMIT. A U.S. Census call's `group` is the code of a published table and its `limit` a page of results, so neither is
// a clause of a query: no clause is drawn for a call to that source.
//
// THE SHAPE THAT CAN FAIL. Every tool of the map in force is driven with all five arguments, so a condition written on a
// tool's name or on one argument is read against each of the source's eight tools and against every other source's. What
// the others draw is pinned to the text drawn before the change, and so is every recorded trace on /explore.
//
// RED AT 7aa43819: `census_query_data` drew "GROUP BY B01003" over "LIMIT 5".
//
// BLIND SPOT. In a browser the source is read from the map the picker's answer serves; a run made after both reads of it
// failed keeps the static map, which does not name the source.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { TraceEvent } from './traces.ts';
import { CONSENT_SURFACE_STUBS, SRC, registerSurfaceHooks } from '../../components/sources/surface-test-harness.ts';

registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS });
type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
await load('lib/mcp/inventory.ts');
const { sourceMap } = await load('lib/mcp/served-sources.ts');
const { buildOverlay } = await load('lib/bpmn/animation.ts');
const { TRACES } = await load('lib/bpmn/traces.ts');

const start = (toolName: string | undefined, args: Record<string, unknown>): TraceEvent => ({ relativeMs: 0, phase: 'tool_start', message: 'a call', iteration: 1, ...(toolName === undefined ? {} : { toolName }), args });
const ALL = { select: 'a', where: 'b', group: 'c', order: 'd', limit: 5 };
const targets = [...sourceMap().dispatchMap.values()] as Array<{ exposedName: string; upstreamName: string; sourceId: string }>;
const census = targets.filter((target) => target.sourceId === 'us-census');
const others = targets.filter((target) => target.sourceId !== 'us-census');

test('premise: the map in force holds the source\'s eight tools and every other source\'s', () => {
  assert.equal(census.length, 8);
  assert.ok(new Set(others.map((target) => target.sourceId)).size > 90);
});

test('no clause is drawn for a U.S. Census call', () => {
  assert.equal(buildOverlay(start('census__census_query_data', { dataset: 'acs/acs5', year: 2023, group: 'B01003', limit: 5 })), null);
  assert.equal(buildOverlay(start('census__census_compare_geographies', { variables: ['B01003_001E'], limit: 5 })), null);
  for (const { exposedName } of census) assert.equal(buildOverlay(start(exposedName, ALL)), null, exposedName);
});

test('what every other source\'s call draws has not moved', () => {
  const whole = { nodeId: 'task_ai_constructs_call', content: 'SELECT a\nWHERE b\n...', type: 'soql' };
  for (const { exposedName } of others) {
    assert.deepEqual(buildOverlay(start(exposedName, ALL)), whole, exposedName);
    assert.deepEqual(buildOverlay(start(exposedName, { limit: 5 })), { ...whole, content: 'LIMIT 5' }, exposedName);
  }
  // A call a trace names bare, and one it does not name.
  for (const name of ['get_data', undefined]) assert.deepEqual(buildOverlay(start(name, ALL)), whole, String(name));
  assert.deepEqual(buildOverlay(start('get_data', { type: 'catalog', query: 'trees' })), { ...whole, content: 'Searching: "trees"', type: 'info' });
});

test('what the recorded traces on /explore draw has not moved', () => {
  const drawn = (TRACES as Array<{ id: string; events: TraceEvent[] }>).map((trace) => [trace.id, trace.events.map((event) => buildOverlay(event))]);
  assert.ok(JSON.stringify(drawn).includes('GROUP BY'), 'premise: a recorded trace draws a clause');
  assert.equal(createHash('sha256').update(JSON.stringify(drawn)).digest('hex'), 'be8936e86bb33bf8a3e95f302e7125e0749775c50ad5bafb750f401a18c59a2e');
});
