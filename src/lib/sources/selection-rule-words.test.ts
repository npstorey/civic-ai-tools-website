// S6 B2, contract r2 §4a (npstorey/civic-ai-tools#346; the seat's 7847049135 and 7847184562): the privacy page's
// sentence on the first step (W509) and the Learn page's (W510), built from the per-model switch and the catalog, as
// B0b's words file builds them (its building rule, words.md:136): sentence 2 lists the models the rule is on for, from
// the catalog; sentence 3's "for a question asked of …" names the same Claude models sentence 2 names, and is dropped
// when sentence 2 names Claude Haiku 5.5 alone; W510 adds a sentence for MiMo-V2.6-Flash's own questions only if the rule
// is on for it. W509 adds none: its selection call goes where its answer goes (the seat's 7847184562).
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

test('premise: the switch is on for Claude Haiku 5.5 and MiMo-V2.6-Flash, each selecting for itself, and off for the other two', () => {
  assert.deepEqual(selection.SELECTOR_BY_MODEL, { [HAIKU]: HAIKU, [MIMO]: MIMO, [SONNET]: null, [OPUS]: null });
  assert.equal(selection.SELECTION_CAP, 25);
});

test('§4a W509 and W510 (red): the rule on for Claude Haiku 5.5 alone builds the ruled words, word for word', () => {
  const haikuAlone = models({ [HAIKU]: HAIKU, [MIMO]: null, [SONNET]: null, [OPUS]: null });
  assert.deepEqual(haikuAlone, [{ name: 'Claude Haiku 5.5', selector: 'Claude Haiku 5.5', claude: true }]);
  assert.equal(words('selectionPrivacyWords')(haikuAlone, 25), W509_RULED);
  assert.equal(words('selectionLearnWords')(haikuAlone, 25), W510_RULED);
});

test('§4a W509 and W510 (red): the switch as it stands names both models in sentence 2', () => {
  const now = models();
  assert.deepEqual(now.map((m) => m.name), ['Claude Haiku 5.5', 'MiMo-V2.6-Flash']);
  assert.equal(
    words('selectionPrivacyWords')(now, selection.SELECTION_CAP),
    'When there are more than 25 sources to choose from, a first step narrows the list to the sources the AI is shown. ' +
      'That step runs only for a question asked of Claude Haiku 5.5 or MiMo-V2.6-Flash. ' +
      'For a question asked of Claude Haiku 5.5, that step sends your question to Claude Haiku 5.5 at the same AI provider.',
  );
  assert.equal(
    words('selectionLearnWords')(now, selection.SELECTION_CAP),
    'When there are more than 25 sources to choose from, a first step narrows the list to 25 at most. ' +
      'That step runs only for a question asked of Claude Haiku 5.5 or MiMo-V2.6-Flash. ' +
      'For a question asked of Claude Haiku 5.5, Claude Haiku 5.5 makes that step. ' +
      'MiMo-V2.6-Flash makes that step for its own questions.',
  );
});

test('§4a (red): sentence 2 is the switch\'s: a switch with one more model changes it', () => {
  const more = models({ [HAIKU]: HAIKU, [MIMO]: MIMO, [SONNET]: HAIKU, [OPUS]: null });
  assert.deepEqual(more.map((m) => m.name), ['Claude Haiku 5.5', 'Claude Sonnet 5.5', 'MiMo-V2.6-Flash']);
  const privacy = words('selectionPrivacyWords')(more, 25);
  assert.ok(
    privacy?.includes('That step runs only for a question asked of Claude Haiku 5.5, Claude Sonnet 5.5 or MiMo-V2.6-Flash.'),
    `sentence 2 did not follow the switch: ${privacy}`,
  );
  assert.ok(
    privacy?.includes('For a question asked of Claude Haiku 5.5 or Claude Sonnet 5.5, that step sends your question to Claude Haiku 5.5 at the same AI provider.'),
    `sentence 3 did not name the Claude models sentence 2 names: ${privacy}`,
  );
});

test('§4a (red): the decoy: a switch on for no model has no sentence', () => {
  const none = models({ [HAIKU]: null, [MIMO]: null, [SONNET]: null, [OPUS]: null });
  assert.deepEqual(none, []);
  assert.equal(words('selectionPrivacyWords')(none, 25), null);
  assert.equal(words('selectionLearnWords')(none, 25), null);
});
