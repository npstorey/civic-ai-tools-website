// GR1-B part 2 (npstorey/civic-ai-tools#335; DECLINED-BY-GROUP = A, the owner's card answer): how the answer names a
// source refused with its group. After "Don't enable any of the {n}", a source of that group the question loads later
// is not used, and no question is put about it. The step's line and the run's sentence say so in the card's drafted
// words, each with and without a source's name, and the site's unshown where-line copy moves to match. All three turn on
// the group answer (the load record's `loadByGroup`), never on `loadAsked: false` alone: a decline from a run that holds
// no pause keeps its present words (contract note 13), which #896 part 1 has since moved to "was not allowed when the AI
// last asked for it": true too where the reader enabled the source after the refusal.
//
// THE SHAPE THAT CAN FAIL. Each line is read for one record twice, with the group answer and without it, so a
// formatter that ignores the field reads the same line both times and fails the first assertion.
//
// RED AT af529df: the field is read by nothing, so a source refused with its group reads "declined when you were
// asked", and the where-line copy has no form for it.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNarrativeSummary, formatToolResult } from './streaming.ts';
import { WHERE_IT_WENT_REASONS } from './sources/copy.ts';
import { whereItWentFromCalls } from './flows/where-it-went.ts';

const LOAD = 'load_source';
const UNKNOWN_ALIAS = '{"alias":"x"} `injected`';

// The card's words, verbatim (cards.md draft 6, lines 64 and 68-69).
const STEP_NAMED = 'The NYC Checkbook source was not used for this question, because of your answer about another source in its group';
const STEP_UNNAMED = 'A source was not used for this question, because of your answer about another source in its group';
const RUN_NAMED = 'did not use the NYC Checkbook source, because of your answer about another source in its group';
const RUN_UNNAMED = 'did not use a source, because of your answer about another source in its group';
const WHERE = 'Not used for this question, because of your answer about another source in its group.';

// The record's field, passed where the red commit's signatures do not yet take it.
const stepLine = formatToolResult as (...args: unknown[]) => string | null;
const narrative = buildNarrativeSummary as (calls: unknown[]) => string;
const reasons = WHERE_IT_WENT_REASONS as Record<string, string>;

const declined = (alias: string, byGroup: boolean) => ({
  name: LOAD,
  args: { alias },
  operationType: 'load_source',
  loadOutcome: 'declined',
  loadAsked: false,
  ...(byGroup ? { loadByGroup: true } : {}),
});

test('GR1-B part 2, DECLINED-BY-GROUP (red): the step\'s line for a source refused with its group, with and without its name', () => {
  assert.equal(stepLine({ alias: 'nyc_checkbook' }, undefined, LOAD, 'declined', undefined, true), STEP_NAMED);
  assert.equal(stepLine({ alias: UNKNOWN_ALIAS }, undefined, LOAD, 'declined', undefined, true), STEP_UNNAMED);
});

test('GR1-B part 2, DECLINED-BY-GROUP (moved by #896 part 1): the step\'s line for a decline with no group answer, with and without its name', () => {
  assert.equal(stepLine({ alias: 'nyc_checkbook' }, undefined, LOAD, 'declined'), 'The NYC Checkbook source was not allowed when the AI last asked for it');
  assert.equal(stepLine({ alias: UNKNOWN_ALIAS }, undefined, LOAD, 'declined', undefined, false), 'A source was not allowed when the AI last asked for it');
});

test('GR1-B part 2, DECLINED-BY-GROUP (red): the run\'s sentence for a source refused with its group, with and without its name; a decline with no group answer reads #896\'s form', () => {
  const named = narrative([declined('nyc_checkbook', true)]);
  assert.ok(named.includes(RUN_NAMED), named);
  const unnamed = narrative([declined(UNKNOWN_ALIAS, true)]);
  assert.ok(unnamed.includes(RUN_UNNAMED), unnamed);
  // The same record without the group answer, `loadAsked: false` included (contract note 13).
  const plain = narrative([declined('nyc_checkbook', false)]);
  assert.ok(plain.includes('asked to use the NYC Checkbook source, which was not allowed when the AI last asked for it'), plain);
});

test('GR1-B part 2, DECLINED-BY-GROUP (red): the where-line copy has the card\'s form for a source refused with its group, and "Where this question went" reads it from the group answer only', () => {
  assert.equal(reasons.declinedByGroup, WHERE);
  // S125[8] stays for a source declined when asked.
  assert.equal(WHERE_IT_WENT_REASONS.declined, 'Declined when asked, so not used for this question.');
  const offered = [{ sourceId: 'nyc-checkbook', alias: 'nyc_checkbook', reason: 'not-consented' }];
  const read = (byGroup: boolean, noPause = false) =>
    whereItWentFromCalls({
      toolCalls: [declined('nyc_checkbook', byGroup)] as never,
      resolveSource: () => undefined,
      sourcesOffered: offered as never,
      model: 'fixture/model',
      service: 'fixture',
      noPause,
    }).notReached.find((row) => row.sourceId === 'nyc-checkbook')?.whyNotSent;
  assert.equal(read(true), WHERE, 'the source refused with its group');
  assert.equal(read(false), 'Declined when asked, so not used for this question.', 'a decline with no group answer');
  assert.equal(read(false, true), 'Not enabled: not asked for this question.', 'a decline from a run that holds no pause');
});
