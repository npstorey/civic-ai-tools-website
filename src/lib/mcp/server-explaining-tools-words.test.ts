// Website #927: the words the step list gives the three tools NYC Checkbook's server has from 1.9.0 that say what the
// server is, not what its data holds. Without words of their own they would read "to call about_data" and so on.
//
// The words name no data source, because another source's server can have the same three tools. Each is checked through
// the two readers of the phrase: the one the loop records (`generateToolReason`) and the one the step list prints
// (`stepSentence`), in the name the model is offered and the bare one a record can carry.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepSentence } from '../answer-view/steps.ts';
import { generateToolReason } from '../streaming.ts';
import { loadedInventory } from './inventory.ts';

/** The approved words, and a call's own arguments, which none of them repeats. */
const WORDS: Readonly<Record<string, readonly [string, Readonly<Record<string, unknown>>]>> = {
  whats_changed: ["to read what changed in this data source's tools", { since: '2026-11-01', tag: 'Correction', limit: 5 }],
  about_betanyc: ["to read about BetaNYC, which publishes this data source's tools", {}],
  about_data: ["to read where this data source's data comes from", { topic: 'spending' }],
};

const CHECKBOOK = loadedInventory().admitted.find((entry) => entry.sourceId === 'nyc-checkbook')!;

test('the source offers the three tools, after its ten that read records', () => {
  assert.equal(CHECKBOOK.toolNames.length, 13);
  assert.deepEqual(CHECKBOOK.toolNames.slice(10), Object.keys(WORDS));
});

test('each of the three reads in its approved words, in either spelling, with arguments or none', () => {
  for (const [tool, [words, args]] of Object.entries(WORDS)) {
    for (const name of [`${CHECKBOOK.alias}__${tool}`, tool]) {
      for (const given of [args, {}]) {
        assert.equal(generateToolReason(given, name), words, name);
        assert.equal(stepSentence({ name, args: given }), words, name);
      }
    }
  }
});

test('the words are these three tools\' alone: the ten that read records keep theirs', () => {
  const approved = new Set(Object.values(WORDS).map(([words]) => words));
  const others = CHECKBOOK.toolNames.filter((tool) => !Object.hasOwn(WORDS, tool));
  assert.equal(others.length, 10);
  for (const tool of others) {
    const reason = generateToolReason({}, `${CHECKBOOK.alias}__${tool}`);
    assert.equal(reason, `to call ${tool}`);
    assert.equal(approved.has(reason), false, tool);
  }
});
