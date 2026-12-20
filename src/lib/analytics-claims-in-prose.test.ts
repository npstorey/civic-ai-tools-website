// S4 fix round, GR1-B (npstorey/civic-ai-tools#335), findings 7 and 8: two prose claims about analytics that the code
// they describe moved past.
//   - 7: `docs/deploy.md`'s row for SITE_OPERATOR_STATES_ANALYTICS_HISTORY paraphrased the history sentence's earlier
//     words ("sending nothing to Google Analytics"); the sentence the privacy page renders says "its pages load nothing
//     from Google Analytics" (K7-W = A, `ANALYTICS_HISTORY_SENTENCES`).
//   - 8: the root layout's comment over the tag gate described the telling form for Plausible ("Plausible's until the
//     reader turns it off"); since S4 W4 (K1 = B) every service asks, so every tag renders only after Allow.
//
// WHAT MAKES IT ABLE TO FAIL. Each claim is read from its file and compared with words DERIVED from the code: the
// clause from the rendered sentence's constant, and the asking form from every analytics recipient's `notice` and from
// `tagRendersFor`. A recipient taking the telling form again fails the premise, so the comment's claim is checked
// against the rule it states rather than pinned alone.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { registerSurfaceHooks, SRC } from '../components/sources/surface-test-harness.ts';

registerSurfaceHooks({ 'next/script': 'export default function Script() { return null; }' });

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const facts = await load('lib/privacy-facts.ts');
const notice = await load('lib/analytics-notice.ts');

test('GR1-B 7: docs/deploy.md\'s SITE_OPERATOR_STATES_ANALYTICS_HISTORY row states the history sentence\'s current words', () => {
  const first = facts.ANALYTICS_HISTORY_SENTENCES[0] as string;
  const at = first.indexOf('its pages load');
  assert.ok(at > 0, `premise: the history sentence carries its clause: ${first}`);
  const clause = first.slice(at).replace(/\.$/, '');
  const deploy = fs.readFileSync(path.join(SRC, '..', 'docs', 'deploy.md'), 'utf8');
  const rows = deploy.split('\n').filter((line) => line.startsWith('| `SITE_OPERATOR_STATES_ANALYTICS_HISTORY` |'));
  assert.equal(rows.length, 1, `premise: one row for the variable, found ${rows.length}`);
  assert.ok(!rows[0].includes('sending nothing to Google Analytics'), 'the row still paraphrases the sentence\'s earlier words ("sending nothing to Google Analytics")');
  assert.ok(rows[0].includes(clause), `the row does not state the sentence's words "${clause}"`);
});

test('GR1-B 8: the root layout\'s comment over the tag gate states the asking form: every service\'s tag renders only after Allow', () => {
  const recipients = Object.entries(facts.ANALYTICS_RECIPIENTS as Record<string, { notice: string }>);
  assert.ok(recipients.length >= 2, 'premise: the analytics services are listed');
  assert.deepEqual(recipients.filter(([, r]) => r.notice !== 'asks').map(([service]) => service), [], 'premise: a service takes the telling form, so the comment\'s claim would be false');
  assert.equal(notice.tagRendersFor('asks', null), false, 'premise: under the asking form a tag renders before an answer');
  assert.equal(notice.tagRendersFor('asks', { v: 1, service: 'plausible', at: 0, answer: 'allow' }), true, 'premise: under the asking form a tag does not render after Allow');

  const layout = fs.readFileSync(path.join(SRC, 'app', 'layout.tsx'), 'utf8');
  const gate = layout.indexOf('<AnalyticsSiteProvider');
  assert.ok(gate > 0, 'premise: the layout mounts the analytics site provider');
  const open = layout.lastIndexOf('{/*', gate);
  const close = layout.indexOf('*/}', open);
  assert.ok(open > 0 && close > open && close < gate && layout.slice(close + 3, gate).trim() === '', 'premise: a comment sits directly above the provider');
  const comment = layout.slice(open + 3, close).replace(/\s+/g, ' ').trim();
  assert.ok(!/turns? (it|analytics) off/.test(comment), `the comment still describes the telling form: ${comment}`);
  assert.ok(comment.includes('every service\'s tag renders only after the reader allows it'), `the comment does not state the asking form for every service: ${comment}`);
});
