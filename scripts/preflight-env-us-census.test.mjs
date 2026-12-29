// npstorey/civic-ai-tools#379: the preflight's rows for the hosted source
// `us-census`: its switch and its key, as NYS Open Legislation's are, and the
// bridge secret and the per-switch credential check read its switch too.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENV_SPEC, evaluateEnv, renderReport } from './preflight-env.mjs';

const SWITCH = 'CENSUS_HOSTING';
const KEY = 'CENSUS_API_KEY';
const SENTINEL = 'KEY-SENTINEL-DO-NOT-LEAK';
const complete = () => Object.fromEntries(ENV_SPEC.filter((s) => s.tier === 'required').map((s) => [s.name, 'present']));
const rowOf = (name) => ENV_SPEC.find((s) => s.name === name);

test('the switch and the key are declared as the other keyed hosted source\'s are', () => {
  const shape = (name) => {
    const { tier, allowedValues, requiredWhenValue, onlyWhen } = rowOf(name) ?? {};
    return { tier, allowedValues, requiredWhenValue, onlyWhen };
  };
  assert.deepEqual(shape(SWITCH), shape('NYS_LEGISLATION_HOSTING'));
  assert.deepEqual(shape(KEY), { ...shape('NYS_LEGISLATION_API_KEY'), requiredWhenValue: { [SWITCH]: 'sandbox' } });
  assert.equal(shape(SWITCH).tier, 'optional', 'premise: the other source\'s row is optional');
});

test('the switch on without its key, or without the bridge secret, is refused naming what is missing and never a value', () => {
  const keyless = evaluateEnv({ ...complete(), [SWITCH]: 'sandbox', SOURCE_BRIDGE_SECRET: 'present' });
  assert.equal(keyless.ok, false);
  assert.deepEqual(keyless.missingRequired.map((r) => r.name), [KEY]);
  assert.deepEqual(keyless.hostedSourceErrors, [{ switch: SWITCH, missing: [KEY] }]);
  const secretless = evaluateEnv({ ...complete(), [SWITCH]: 'sandbox', [KEY]: SENTINEL });
  assert.equal(secretless.ok, false);
  assert.deepEqual(secretless.missingRequired.map((r) => r.name), ['SOURCE_BRIDGE_SECRET']);
  assert.ok(!renderReport(secretless).includes(SENTINEL));
  const both = evaluateEnv({ ...complete(), [SWITCH]: 'sandbox', [KEY]: SENTINEL, SOURCE_BRIDGE_SECRET: 'present' });
  assert.equal(both.ok, true);
  assert.ok(!renderReport(both).includes(SENTINEL));
  // The key alone, its switch unset, is not a refusal.
  assert.equal(evaluateEnv({ ...complete(), [KEY]: SENTINEL }).ok, true);
});
