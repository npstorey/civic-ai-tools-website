// S6 B2, contract r2 §4a (npstorey/civic-ai-tools#346; the seat's 7847049135 and 7847184562): the privacy page's
// sentence on the first step (W509) and the Learn page's (W510), built from the per-model switch and the catalog, as
// B0b's words file builds them (its building rule, words.md:136): sentence 2 lists the models the rule is on for, from
// the catalog; sentence 3's "for a question asked of …" names the same Claude models sentence 2 names, and is dropped
// when sentence 2 names Claude Haiku 5.5 alone; W510 adds a sentence for MiMo-V2.6-Flash's own questions only if the rule
// is on for it. W509 adds none: its selection call goes where its answer goes (the seat's 7847184562).
// The research check's fold (the seat's read of it) then changed W509's sentence 3 and W510's sentences 3 and 4 by the
// switch's shape; the ruled words for Claude Haiku 5.5 alone stay pinned. Its tests are at the end of this file.
//
// THE SHAPES THAT CAN FAIL. The ruled example (the rule on for Claude Haiku 5.5 alone) must come out word for word as
// words.md rules it; the switch as it stands (Claude Haiku 5.5 and MiMo-V2.6-Flash) must name both; and a switch with
// one more model must change sentence 2, so a sentence typed out rather than read from the switch fails.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as copy from './copy.ts';
import * as selection from '../mcp/source-selection.ts';
import { BUILT_IN_CATALOG, type CatalogEntry } from '../model-catalog.ts';

interface RuleModel { name: string; selector: string; claude: boolean }
type Words = (models: readonly RuleModel[], cap: number) => string | null;
type Models = (catalog: readonly CatalogEntry[], map?: Readonly<Record<string, string | null>>) => RuleModel[];

const exported = (module: object, name: string): unknown => (module as Record<string, unknown>)[name];

function words(name: 'selectionPrivacyWords' | 'selectionLearnWords'): Words {
  const fn = exported(copy, name);
  assert.equal(typeof fn, 'function', `copy.ts exports ${name}`);
  return fn as Words;
}

function models(map?: Readonly<Record<string, string | null>>): RuleModel[] {
  const fn = exported(selection, 'selectionRuleModels');
  assert.equal(typeof fn, 'function', 'source-selection.ts exports selectionRuleModels');
  return (fn as Models)(BUILT_IN_CATALOG, map);
}

const HAIKU = 'anthropic/claude-haiku-5.5';
const SONNET = 'anthropic/claude-sonnet-5.5';
const OPUS = 'anthropic/claude-opus-5.5';
const MIMO = 'xiaomi/mimo-v2.6-flash';

// words.md:74 and :75, as ruled (card 5 = B).
const W509_RULED =
  'When there are more than 25 sources to choose from, a first step narrows the list to the sources the AI is shown. ' +
  'That step runs only for a question asked of Claude Haiku 5.5. That step sends your question to Claude Haiku 5.5 at the same AI provider.';
const W510_RULED =
  'When there are more than 25 sources to choose from, a first step narrows the list to 25 at most. ' +
  'That step runs only for a question asked of Claude Haiku 5.5. Claude Haiku 5.5 makes that step.';

// S6 B3 (GR2-2, contract r2 §1c): the map has four entries. Claude Haiku 5.5 and MiMo-V2.6-Flash select for themselves;
// Claude Sonnet 5.5 and Claude Opus 5.5 are selected by Claude Haiku 5.5.
test('premise (GR2-2): the switch is on for all four models; Claude Sonnet 5.5 and Claude Opus 5.5 are selected by Claude Haiku 5.5', () => {
  assert.deepEqual(selection.SELECTOR_BY_MODEL, { [HAIKU]: HAIKU, [MIMO]: MIMO, [SONNET]: HAIKU, [OPUS]: HAIKU });
  assert.equal(selection.SELECTION_CAP, 25);
});

test('§4a W509 and W510 (red): the rule on for Claude Haiku 5.5 alone builds the ruled words, word for word', () => {
  const haikuAlone = models({ [HAIKU]: HAIKU, [MIMO]: null, [SONNET]: null, [OPUS]: null });
  assert.deepEqual(haikuAlone, [{ name: 'Claude Haiku 5.5', selector: 'Claude Haiku 5.5', claude: true }]);
  assert.equal(words('selectionPrivacyWords')(haikuAlone, 25), W509_RULED);
  assert.equal(words('selectionLearnWords')(haikuAlone, 25), W510_RULED);
});

test('§4a (red): sentence 2 is the switch\'s: a switch with one more model changes it', () => {
  const more = models({ [HAIKU]: HAIKU, [MIMO]: MIMO, [SONNET]: HAIKU, [OPUS]: null });
  assert.deepEqual(more.map((m) => m.name), ['Claude Haiku 5.5', 'Claude Sonnet 5.5', 'MiMo-V2.6-Flash']);
  const privacy = words('selectionPrivacyWords')(more, 25);
  assert.ok(
    privacy?.includes('That step runs only for a question asked of Claude Haiku 5.5, Claude Sonnet 5.5 or MiMo-V2.6-Flash.'),
    `sentence 2 did not follow the switch: ${privacy}`,
  );
});

test('§4a (red): the decoy: a switch on for no model has no sentence', () => {
  const none = models({ [HAIKU]: null, [MIMO]: null, [SONNET]: null, [OPUS]: null });
  assert.deepEqual(none, []);
  assert.equal(words('selectionPrivacyWords')(none, 25), null);
  assert.equal(words('selectionLearnWords')(none, 25), null);
});

// --- The research check's fold (the seat's read of it): W509's sentence 3, by the switch's shape -------------------------
//
// Three shapes. (1) Every model the rule is on for makes its own step, as today's switch does: one sentence sends the
// question to "the model you asked", the models listed as sentence 2 lists them. (2) The rule on for Claude Haiku 5.5
// alone: the ruled W509, word for word (pinned above). (3) Any other switch: one sentence per model, naming its selector.
// Every model list here is read from a map through `selectionRuleModels`, never typed out: a switch of three models that
// each make their own step must list three, so a sentence written for today's two fails.

const W509_FIRST_TWO = (runsFor: string) =>
  'When there are more than 25 sources to choose from, a first step narrows the list to the sources the AI is shown. ' +
  `That step runs only for a question asked of ${runsFor}. `;

// B2's switch (Claude Haiku 5.5 and MiMo-V2.6-Flash, each its own step), named as a map since GR2-2 moved the switch on.
const B2_SWITCH = { [HAIKU]: HAIKU, [MIMO]: MIMO, [SONNET]: null, [OPUS]: null };

test('fold, W509 (red): B2\'s switch, each model its own step: sentence 3 sends the question to the model you asked', () => {
  const now = models(B2_SWITCH);
  assert.deepEqual(now.map((m) => [m.name, m.selector]), [['Claude Haiku 5.5', 'Claude Haiku 5.5'], ['MiMo-V2.6-Flash', 'MiMo-V2.6-Flash']], 'premise: each model selects for itself');
  assert.equal(
    words('selectionPrivacyWords')(now, selection.SELECTION_CAP),
    W509_FIRST_TWO('Claude Haiku 5.5 or MiMo-V2.6-Flash') +
      'That step sends your question to the model you asked, Claude Haiku 5.5 or MiMo-V2.6-Flash, at the same AI provider.',
  );
});

test('fold, W509 (red): another switch where each model makes its own step lists the map\'s models, not today\'s two', () => {
  const three = models({ [HAIKU]: HAIKU, [SONNET]: SONNET, [MIMO]: MIMO, [OPUS]: null });
  assert.deepEqual(three.map((m) => m.name), ['Claude Haiku 5.5', 'Claude Sonnet 5.5', 'MiMo-V2.6-Flash']);
  assert.equal(
    words('selectionPrivacyWords')(three, 25),
    W509_FIRST_TWO('Claude Haiku 5.5, Claude Sonnet 5.5 or MiMo-V2.6-Flash') +
      'That step sends your question to the model you asked, Claude Haiku 5.5, Claude Sonnet 5.5 or MiMo-V2.6-Flash, at the same AI provider.',
  );
});

test('fold, W509 (red): any other switch: one sentence per model names its selector', () => {
  const other = models({ [HAIKU]: HAIKU, [MIMO]: MIMO, [SONNET]: HAIKU, [OPUS]: null });
  assert.deepEqual(other.map((m) => [m.name, m.selector]), [
    ['Claude Haiku 5.5', 'Claude Haiku 5.5'],
    ['Claude Sonnet 5.5', 'Claude Haiku 5.5'],
    ['MiMo-V2.6-Flash', 'MiMo-V2.6-Flash'],
  ], 'premise: Claude Sonnet 5.5 does not make its own step');
  assert.equal(
    words('selectionPrivacyWords')(other, 25),
    W509_FIRST_TWO('Claude Haiku 5.5, Claude Sonnet 5.5 or MiMo-V2.6-Flash') +
      'For a question asked of Claude Haiku 5.5, that step sends your question to Claude Haiku 5.5 at the same AI provider. ' +
      'For a question asked of Claude Sonnet 5.5, that step sends your question to Claude Haiku 5.5 at the same AI provider. ' +
      'For a question asked of MiMo-V2.6-Flash, that step sends your question to MiMo-V2.6-Flash at the same AI provider.',
  );
});

test('fold, W509 (red): one model other than Claude\'s, alone, takes the per-model sentence', () => {
  const mimoAlone = models({ [HAIKU]: null, [MIMO]: MIMO, [SONNET]: null, [OPUS]: null });
  assert.deepEqual(mimoAlone.map((m) => m.name), ['MiMo-V2.6-Flash']);
  assert.equal(
    words('selectionPrivacyWords')(mimoAlone, 25),
    W509_FIRST_TWO('MiMo-V2.6-Flash') + 'For a question asked of MiMo-V2.6-Flash, that step sends your question to MiMo-V2.6-Flash at the same AI provider.',
  );
});

// --- The research check's fold: W510's sentences 3 and 4, by the switch's shape -------------------------------------------
//
// The same three shapes. (1) Every model makes its own step, as today's switch does: sentences 3 and 4 merge into one, the
// models joined by "and". (2) Claude Haiku 5.5 alone: the ruled W510 (pinned above). (3) Any other switch: the per-model
// sentences as before.

const W510_FIRST_TWO = (runsFor: string) =>
  'When there are more than 25 sources to choose from, a first step narrows the list to 25 at most. ' +
  `That step runs only for a question asked of ${runsFor}. `;

test('fold, W510 (red): B2\'s switch, each model its own step: one sentence says each makes that step for their own questions', () => {
  const now = models(B2_SWITCH);
  assert.deepEqual(now.map((m) => [m.name, m.selector]), [['Claude Haiku 5.5', 'Claude Haiku 5.5'], ['MiMo-V2.6-Flash', 'MiMo-V2.6-Flash']], 'premise: each model selects for itself');
  assert.equal(
    words('selectionLearnWords')(now, selection.SELECTION_CAP),
    W510_FIRST_TWO('Claude Haiku 5.5 or MiMo-V2.6-Flash') + 'Claude Haiku 5.5 and MiMo-V2.6-Flash each make that step for their own questions.',
  );
});

test('fold, W510 (red): another switch where each model makes its own step joins the map\'s models, not today\'s two', () => {
  const three = models({ [HAIKU]: HAIKU, [SONNET]: SONNET, [MIMO]: MIMO, [OPUS]: null });
  assert.deepEqual(three.map((m) => m.name), ['Claude Haiku 5.5', 'Claude Sonnet 5.5', 'MiMo-V2.6-Flash']);
  assert.equal(
    words('selectionLearnWords')(three, 25),
    W510_FIRST_TWO('Claude Haiku 5.5, Claude Sonnet 5.5 or MiMo-V2.6-Flash') +
      'Claude Haiku 5.5, Claude Sonnet 5.5 and MiMo-V2.6-Flash each make that step for their own questions.',
  );
});

test('fold, W510: any other switch keeps the per-model sentences', () => {
  const other = models({ [HAIKU]: HAIKU, [MIMO]: MIMO, [SONNET]: HAIKU, [OPUS]: null });
  assert.equal(
    words('selectionLearnWords')(other, 25),
    W510_FIRST_TWO('Claude Haiku 5.5, Claude Sonnet 5.5 or MiMo-V2.6-Flash') +
      'For a question asked of Claude Haiku 5.5 or Claude Sonnet 5.5, Claude Haiku 5.5 makes that step. ' +
      'MiMo-V2.6-Flash makes that step for its own questions.',
  );
  const mimoAlone = models({ [HAIKU]: null, [MIMO]: MIMO, [SONNET]: null, [OPUS]: null });
  assert.equal(words('selectionLearnWords')(mimoAlone, 25), W510_FIRST_TWO('MiMo-V2.6-Flash') + 'MiMo-V2.6-Flash makes that step for its own questions.');
});

// --- GR2-2 (S6 B3, contract r2 §1c): the sentences at the four-entry map, read from the map as it stands -----------------
//
// No new words: the map's value changes and the sentences follow it by the "any other switch" shape above. Sentence 2
// lists four models; W509 names each model's selector, so Claude Sonnet 5.5 and Claude Opus 5.5 send the question to
// Claude Haiku 5.5; W510 groups the three Claude models under Claude Haiku 5.5.

test('GR2-2 (red): W509 and W510 at the four-entry map name four models and Claude Haiku 5.5 as the Claude models\' selector', () => {
  const four = models();
  assert.deepEqual(four.map((m) => [m.name, m.selector]), [
    ['Claude Haiku 5.5', 'Claude Haiku 5.5'],
    ['Claude Sonnet 5.5', 'Claude Haiku 5.5'],
    ['Claude Opus 5.5', 'Claude Haiku 5.5'],
    ['MiMo-V2.6-Flash', 'MiMo-V2.6-Flash'],
  ]);
  const runsFor = 'Claude Haiku 5.5, Claude Sonnet 5.5, Claude Opus 5.5 or MiMo-V2.6-Flash';
  assert.equal(
    words('selectionPrivacyWords')(four, selection.SELECTION_CAP),
    W509_FIRST_TWO(runsFor) +
      'For a question asked of Claude Haiku 5.5, that step sends your question to Claude Haiku 5.5 at the same AI provider. ' +
      'For a question asked of Claude Sonnet 5.5, that step sends your question to Claude Haiku 5.5 at the same AI provider. ' +
      'For a question asked of Claude Opus 5.5, that step sends your question to Claude Haiku 5.5 at the same AI provider. ' +
      'For a question asked of MiMo-V2.6-Flash, that step sends your question to MiMo-V2.6-Flash at the same AI provider.',
  );
  assert.equal(
    words('selectionLearnWords')(four, selection.SELECTION_CAP),
    W510_FIRST_TWO(runsFor) +
      'For a question asked of Claude Haiku 5.5, Claude Sonnet 5.5 or Claude Opus 5.5, Claude Haiku 5.5 makes that step. ' +
      'MiMo-V2.6-Flash makes that step for its own questions.',
  );
});
