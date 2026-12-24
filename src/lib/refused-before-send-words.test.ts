// Website #756 (S6 B4, npstorey/civic-ai-tools#346): how a call recorded `refused_before_send` reads, in the owner's words.
//
//   - Its sentence, verbatim. It stands alone on the step list (no "This request did not complete." in front) and in the
//     executed notebook's cell, which closes with the "was not sent" line, as `not_offered` and `base_changed` do.
//   - `not_configured` is also a call no source received, and keeps the reading it had in both places: the lead-in, and
//     the "returned no data" closing line. So "shows alone" and "never received" are two sets, not one.
//   - `NOT_RECEIVED` holds the kind: the call counts under no source.
//
// SHAPED TO FAIL. Each reading is made for the new kind beside `not_configured` and `timeout`, which take the other
// branch, so a branch that took every unsent kind, or every kind, reads wrong for one of them. In the count, the refused
// call stands beside an answered call to the same source, and its decoy is the same run with `unknown`.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FAILURE_REASON, renderFetchToolCell } from './notebook-author/tool-to-cell.ts';
import { describeQueryOutcome } from './evidence/query-step.ts';
import { NOT_RECEIVED } from './flows/source-chooser.ts';
import { whereItWentFromCalls } from './flows/where-it-went.ts';

const REASONS = FAILURE_REASON as Record<string, string>;
const REFUSED = 'The site that ran this question checked this request and did not send it.';
const NOT_CONFIGURED = 'No live data source was configured for this request, so it returned no data.';
const LEAD_IN = 'This request did not complete.';
const NOT_SENT = 'No code cell is generated for it — a request that was not sent cannot be reproduced.';
const NO_DATA = 'No code cell is generated for it — a request that returned no data cannot be reproduced.';

test('the sentence, verbatim', () => {
  assert.equal(REASONS.refused_before_send, REFUSED);
});

test('on the step list the sentence stands alone; not_configured and timeout keep the lead-in', () => {
  const outcome = (failureKind: string) => describeQueryOutcome({ failed: true, failureKind: failureKind as never }).text;
  assert.deepEqual(['refused_before_send', 'not_configured', 'timeout'].map(outcome), [REFUSED, `${LEAD_IN} ${NOT_CONFIGURED}`, `${LEAD_IN} ${REASONS.timeout}`]);
});

test('in the notebook cell the sentence is followed by the "was not sent" line; not_configured and timeout keep theirs', () => {
  const cell = (failureKind: string) => {
    const out = renderFetchToolCell(
      { name: 'socrata__get_data', args: { type: 'query', dataset_id: 'erm2-nwe9' }, failed: true, failureKind: failureKind as never },
      { dataFrameIndex: 1, defaultPortal: 'data.cityofnewyork.us' },
    );
    assert.ok(out, 'premise: a failed call renders a cell');
    return out.cells.map((c) => c.source.join('')).join('\n');
  };
  for (const [kind, reason, closing, other] of [['refused_before_send', REFUSED, NOT_SENT, NO_DATA], ['not_configured', NOT_CONFIGURED, NO_DATA, NOT_SENT], ['timeout', REASONS.timeout, NO_DATA, NOT_SENT]]) {
    const text = cell(kind);
    assert.ok(text.includes(reason), `${kind}: the cell does not state its reason:\n${text}`);
    assert.ok(text.includes(closing) && !text.includes(other), `${kind}: the wrong closing line:\n${text}`);
  }
});

test('a refused call is not a call its source received: NOT_RECEIVED holds the kind, beside the three it held', () => {
  assert.deepEqual([...NOT_RECEIVED].sort(), ['base_changed', 'not_configured', 'not_offered', 'refused_before_send']);
  const calls = (failureKind: string) => (whereItWentFromCalls({
    toolCalls: [
      { name: 'socrata__get_data', args: { dataset_id: 'erm2-nwe9' } },
      { name: 'socrata__get_data', args: { dataset_id: 'aaaa-1111', portal: 'data.cityofchicago.org' }, failed: true, failureKind },
    ],
    resolveSource: () => 'socrata',
    sourcesOffered: [{ sourceId: 'socrata', alias: 'socrata', reason: 'configured' }],
    model: 'fake/model',
    service: 'fixture service',
  }).reached.find((row) => row.kind === 'source') as { calls?: number } | undefined)?.calls;
  assert.deepEqual([calls('refused_before_send'), calls('unknown')], [1, 2]);
});
