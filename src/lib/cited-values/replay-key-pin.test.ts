// CV3b (Sprint CV-1, website #837; contract §5 item 8, the seat's 7600850503): the replay's citing call is a fact to
// keep, pinned here. A replay run with the setting on returns its `cite_values` call among its `toolCalls` (the replay
// route returns the loop's records unfiltered), and the consistency attestation keys every returned call by
// `canonicalizeToolCall`: the call's name and the canonical JSON of all its arguments. So the citing call enters the
// keys exactly as the site's other own steps, `load_source` and `present_result`, do: by name and arguments, a rejected
// one with the rejection suffix, never dropped and never collapsed to its name.
//
// SHAPED TO FAIL. Each pair of runs below is identical but for one site step's arguments, so a key that left the step out
// or keyed it by its name alone scores the pair as fully overlapping (1), and the pin reads 0.33 (one shared key of
// three, as `computeConsistencyMetrics` rounds it); a run pair whose site
// steps are equal scores 1.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalizeToolCall } from '../evidence/tool-call-identity.ts';
import { computeConsistencyMetrics, type ReplayResult } from '../evidence/consistency-metrics.ts';

const DATA = { name: 'socrata__get_data', args: { type: 'query', dataset_id: 'cnt1-0001', query: 'SELECT *' } };
const run = (toolCalls: ReplayResult['toolCalls']): ReplayResult => ({
  toolCalls,
  output: 'The Bronx had 1,694,251 complaints.',
  tokenUsage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
  durationMs: 1,
});

// Each argument object is written with its keys in canonical (sorted) order, so JSON.stringify is its canonical JSON.
const SITE_STEPS: Array<[string, Record<string, unknown>, Record<string, unknown>]> = [
  ['load_source', { alias: 'socrata' }, { alias: 'data_commons' }],
  ['present_result', { label: 'name', result: 1 }, { label: 'borough', result: 1 }],
  ['cite_values', { citations: [{ call: 1, column: 'count', row: 2 }] }, { citations: [{ call: 1, column: 'count', row: 1 }] }],
];

test('CV3b item 8 (pin): each site step, the citing call among them, is keyed by its name and the canonical JSON of its arguments', () => {
  for (const [name, a] of SITE_STEPS) {
    const key = canonicalizeToolCall({ name, args: a });
    assert.ok(key.startsWith(`${name}:`), `${name}: keyed by its name (${key})`);
    assert.equal(key, `${name}:${JSON.stringify(a)}`, `${name}: then the canonical JSON of its arguments`);
    assert.notEqual(canonicalizeToolCall({ name, args: a, failed: true }), key, `${name}: a rejected one is keyed apart`);
  }
});

test('CV3b item 8 (pin): two replays that differ only in one site step\'s arguments do not overlap fully, the citing call as load and present calls', () => {
  const overlaps: Record<string, number> = {};
  for (const [name, a, b] of SITE_STEPS) {
    const differ = computeConsistencyMetrics([run([DATA, { name, args: a }]), run([DATA, { name, args: b }])]);
    const same = computeConsistencyMetrics([run([DATA, { name, args: a }]), run([DATA, { name, args: a }])]);
    overlaps[name] = differ.toolCallOverlap;
    assert.equal(differ.toolCallOverlap, 0.33, `${name}: the step's arguments enter the key (one shared call of three)`);
    assert.equal(same.toolCallOverlap, 1, `${name}: equal steps overlap fully`);
  }
  assert.equal(new Set(Object.values(overlaps)).size, 1, `the citing call scores as the other site steps do: ${JSON.stringify(overlaps)}`);
});
