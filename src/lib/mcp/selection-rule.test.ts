// The selection's own rules (S6 B2, B2-1), below the routes: what a selector's answer becomes, and what a failed
// selection lists. The routes' drive is `src/app/api/source-selection-driven.test.ts`.
//
// STUB, named: `scriptedSelector` stands in for the model call (`modelSelector`); the route-level test drives the real
// call against a loopback endpoint. Every assertion here is about what `listedSetFor` does with an answer.
//
// WHAT MAKES IT ABLE TO FAIL. The directory holds 30, so the rule is on; the answers rank the last sources first, repeat
// one, and name aliases the directory does not list, so a selection that kept the reply's order, its repeats, or an
// unknown alias, or that kept more than 25, lists the wrong set.
//
// S6 B3 (GR2-2, contract r2 §1c): the switch's tests below were rewritten from "Sonnet 5.5 never selects" to "Sonnet 5.5
// and Opus 5.5 are selected by Haiku 5.5". Haiku 5.5's identity is read from this instance's catalog (the built-in one
// here), so a selection sent under the answering model's wire name fails them.

import test from 'node:test';
import assert from 'node:assert/strict';

import { CIVICAITOOLS_TRACE_CONFIG, TraceBuilder } from '../evidence/trace.ts';
import type { ModelIdentity } from '../model-catalog.ts';
import { DIRECTORY_SET_RULE, type DirectoryEntry } from './routing-mode.ts';
import {
  chosenAliases,
  listedSetFor,
  SELECTION_CAP,
  SELECTION_RULE,
  SELECTION_SPAN_NAME,
  SELECTOR_BY_MODEL,
  selectorModelFor,
  type SelectorAnswer,
  type SelectorInput,
  type SourceSelector,
} from './source-selection.ts';
import { modelIdentityForDeclared } from '../model-resolver.ts';

const HAIKU: ModelIdentity = { declared: 'anthropic/claude-haiku-5.5', endpointModel: 'fixture-endpoint-haiku' };
const MIMO: ModelIdentity = { declared: 'xiaomi/mimo-v2.6-flash', endpointModel: 'fixture-endpoint-mimo' };
const SONNET: ModelIdentity = { declared: 'anthropic/claude-sonnet-5.5', endpointModel: 'fixture-endpoint-sonnet' };
const OPUS: ModelIdentity = { declared: 'anthropic/claude-opus-5.5', endpointModel: 'fixture-endpoint-opus' };
const UNNAMED: ModelIdentity = { declared: 'example/unlisted-model', endpointModel: 'fixture-endpoint-unlisted' };

const DIRECTORY: DirectoryEntry[] = Array.from({ length: 30 }, (_, i) => ({
  sourceId: `source-${String(i).padStart(2, '0')}`,
  alias: `alias_${String(i).padStart(2, '0')}`,
  state: i % 7 === 0 ? 'ask-first' : 'on',
}));
const ALIASES = DIRECTORY.map((entry) => entry.alias);

/** STUB: a selector that answers `answer`, or throws where `answer` is an Error; it counts its calls and keeps its inputs. */
function scriptedSelector(answer: SelectorAnswer | Error): SourceSelector & { calls: number; inputs: SelectorInput[] } {
  const selector = Object.assign(async (input: SelectorInput) => {
    selector.calls += 1;
    selector.inputs.push(input);
    if (answer instanceof Error) throw answer;
    return answer;
  }, { calls: 0, inputs: [] as SelectorInput[] });
  return selector;
}

const spanNamed = (builder: TraceBuilder, name: string) => {
  const spans = builder.finalize().resourceSpans[0].scopeSpans[0].spans;
  return spans.filter((span) => span.name === name);
};
const attr = (span: { attributes: Array<{ key: string; value: Record<string, unknown> }> }, key: string) => {
  const found = span.attributes.find((a) => a.key === key)?.value;
  return found === undefined ? undefined : String(Object.values(found)[0]);
};

test('a selection lists what the model ranked, known aliases only, each once, at most 25, in directory order', async () => {
  const ranked = [...ALIASES].reverse();
  const selector = scriptedSelector({ aliases: ['not_a_source', ranked[0], ranked[0], ...ranked], usage: { prompt_tokens: 900, completion_tokens: 60 } });
  const builder = new TraceBuilder(CIVICAITOOLS_TRACE_CONFIG);
  builder.startRoot('analysis', {});
  const listing = await listedSetFor({ model: HAIKU, question: 'q', directory: DIRECTORY, selector, trace: { builder, parentSpanId: builder.rootSpanId } });
  assert.equal(selector.calls, 1);
  assert.deepEqual(listing.rule, SELECTION_RULE);
  assert.equal(listing.cap, String(SELECTION_CAP));
  assert.deepEqual(listing.listed.map((entry) => entry.alias), ALIASES.slice(5), 'the 25 the model ranked first, in directory order');
  const [span] = spanNamed(builder, SELECTION_SPAN_NAME);
  assert.ok(span, 'the selection has its span');
  assert.equal(span.parentSpanId, builder.rootSpanId);
  assert.equal(attr(span, 'gen_ai.request.model'), HAIKU.declared);
  assert.equal(attr(span, 'gen_ai.response.prompt_tokens'), '900');
  assert.equal(attr(span, 'gen_ai.response.completion_tokens'), '60');
  assert.equal(attr(span, 'selection.outcome'), 'selected');
});

test('the selection span never carries the question', async () => {
  const question = 'a distinctive question about street trees';
  const selector = scriptedSelector({ aliases: ALIASES });
  const builder = new TraceBuilder(CIVICAITOOLS_TRACE_CONFIG);
  builder.startRoot('analysis', {});
  await listedSetFor({ model: HAIKU, question, directory: DIRECTORY, selector, trace: { builder, parentSpanId: builder.rootSpanId } });
  const [span] = spanNamed(builder, SELECTION_SPAN_NAME);
  assert.ok(span);
  assert.equal(JSON.stringify(span).includes('street trees'), false);
});

test('a selection that throws lists the directory set whole under directory-set, and its span says it failed', async () => {
  const selector = scriptedSelector(new Error('endpoint refused'));
  const builder = new TraceBuilder(CIVICAITOOLS_TRACE_CONFIG);
  builder.startRoot('analysis', {});
  const listing = await listedSetFor({ model: HAIKU, question: 'q', directory: DIRECTORY, selector, trace: { builder, parentSpanId: builder.rootSpanId } });
  assert.equal(selector.calls, 1);
  assert.deepEqual(listing, { listed: DIRECTORY, rule: DIRECTORY_SET_RULE, cap: 'none' });
  const [span] = spanNamed(builder, SELECTION_SPAN_NAME);
  assert.equal(attr(span, 'selection.outcome'), 'failed');
  assert.equal(attr(span, 'gen_ai.response.prompt_tokens'), undefined, 'no count the endpoint did not report');
});

test('a selection that names no source of the directory lists the directory set whole under directory-set', async () => {
  const selector = scriptedSelector({ aliases: ['not_a_source', 'nor_this'] });
  const listing = await listedSetFor({ model: HAIKU, question: 'q', directory: DIRECTORY, selector });
  assert.equal(selector.calls, 1);
  assert.deepEqual(listing, { listed: DIRECTORY, rule: DIRECTORY_SET_RULE, cap: 'none' });
});

// --- The switch, as GR2-2 rules it (S6 B3, contract r2 §1c and §4 B3-4) -----------------------------------------------
//
// Sonnet 5.5 and Opus 5.5 are selected by Haiku 5.5: the selection call goes out under Haiku 5.5's own identity (the
// catalog's entry for it: its wire name and request settings, not the answering model's), and the span names Haiku 5.5.
// Haiku 5.5 and MiMo-V2.6-Flash select for themselves. A model the map does not name lists the directory set whole,
// and a planted entry for it makes its list 25, so that assertion can fail.

test('the switch (GR2-2): Sonnet 5.5 and Opus 5.5 are selected by Haiku 5.5, by Haiku 5.5\'s own identity', () => {
  const haikuServed = modelIdentityForDeclared(HAIKU.declared);
  assert.equal(haikuServed.declared, HAIKU.declared, 'premise: this instance serves Haiku 5.5');
  for (const model of [SONNET, OPUS]) {
    const selector = selectorModelFor(model);
    assert.ok(selector, `${model.declared}: the rule is on`);
    assert.equal(selector.declared, HAIKU.declared, `${model.declared}: Haiku 5.5 selects`);
    assert.equal(selector.endpointModel, haikuServed.endpointModel, `${model.declared}: the call goes out under Haiku 5.5's wire name`);
    assert.notEqual(selector.endpointModel, model.endpointModel);
    assert.deepEqual(selector.requestSettings, haikuServed.requestSettings, `${model.declared}: Haiku 5.5's request settings, not the answering model's`);
  }
  assert.equal(selectorModelFor(HAIKU), HAIKU, 'Haiku 5.5 selects for itself, by the run\'s own identity');
  assert.equal(selectorModelFor(MIMO), MIMO, 'MiMo-V2.6-Flash selects for itself');
  assert.equal(selectorModelFor(UNNAMED), undefined, 'a model the map does not name never selects');
});

for (const model of [SONNET, OPUS]) {
  test(`the switch (GR2-2), ${model.declared}: one selection call by Haiku 5.5 lists 25 under the rule, and the span names Haiku 5.5`, async () => {
    const ranked = [...ALIASES].reverse();
    const selector = scriptedSelector({ aliases: ranked, usage: { prompt_tokens: 900, completion_tokens: 60 } });
    const builder = new TraceBuilder(CIVICAITOOLS_TRACE_CONFIG);
    builder.startRoot('analysis', {});
    const listing = await listedSetFor({ model, question: 'q', directory: DIRECTORY, selector, trace: { builder, parentSpanId: builder.rootSpanId } });
    assert.equal(selector.calls, 1);
    assert.equal(selector.inputs[0].model.declared, HAIKU.declared, 'the selector is asked as Haiku 5.5');
    assert.deepEqual(listing.rule, SELECTION_RULE);
    assert.equal(listing.cap, '25');
    assert.deepEqual(listing.listed.map((entry) => entry.alias), ALIASES.slice(5));
    assert.equal(listing.narrowed?.selector, HAIKU.declared, 'the step row reports Haiku 5.5 as the model that narrowed');
    const [span] = spanNamed(builder, SELECTION_SPAN_NAME);
    assert.ok(span, 'the selection has its span');
    assert.equal(attr(span, 'gen_ai.request.model'), HAIKU.declared);
    assert.equal(attr(span, 'selection.outcome'), 'selected');
  });

  test(`the switch (GR2-2), ${model.declared}: a selection that names no source lists the directory set whole, and the span says it failed (pin)`, async () => {
    const selector = scriptedSelector({ aliases: ['not_a_source'] });
    const builder = new TraceBuilder(CIVICAITOOLS_TRACE_CONFIG);
    builder.startRoot('analysis', {});
    const listing = await listedSetFor({ model, question: 'q', directory: DIRECTORY, selector, trace: { builder, parentSpanId: builder.rootSpanId } });
    assert.equal(selector.calls, 1);
    assert.deepEqual(listing, { listed: DIRECTORY, rule: DIRECTORY_SET_RULE, cap: 'none' });
    const [span] = spanNamed(builder, SELECTION_SPAN_NAME);
    assert.equal(attr(span, 'selection.outcome'), 'failed', 'stated on the record');
  });
}

test('the switch: a model the map does not name lists the directory set whole; a planted entry for it makes its list 25', async () => {
  const unplanted = scriptedSelector({ aliases: [...ALIASES].reverse() });
  const whole = await listedSetFor({ model: UNNAMED, question: 'q', directory: DIRECTORY, selector: unplanted });
  assert.equal(unplanted.calls, 0, 'no selection call');
  assert.deepEqual(whole, { listed: DIRECTORY, rule: DIRECTORY_SET_RULE, cap: 'none' });

  const planted = scriptedSelector({ aliases: [...ALIASES].reverse() });
  const plantedMap = { ...SELECTOR_BY_MODEL, [UNNAMED.declared]: UNNAMED.declared };
  const narrowed = await listedSetFor({ model: UNNAMED, question: 'q', directory: DIRECTORY, selector: planted, selectorMap: plantedMap });
  assert.equal(planted.calls, 1, 'the planted entry turns the rule on');
  assert.equal(narrowed.listed.length, SELECTION_CAP);
  assert.deepEqual(narrowed.rule, SELECTION_RULE);
});

test('at 25 sources no selection call is made', async () => {
  const selector = scriptedSelector({ aliases: ALIASES });
  const listing = await listedSetFor({ model: HAIKU, question: 'q', directory: DIRECTORY.slice(0, 25), selector });
  assert.equal(selector.calls, 0);
  assert.deepEqual(listing.rule, DIRECTORY_SET_RULE);
});

test('chosenAliases keeps rank order, drops repeats and unknowns, and stops at the cap', () => {
  assert.deepEqual(chosenAliases(['alias_03', 'x', 'alias_01', 'alias_03', 'alias_02'], DIRECTORY, 2), ['alias_03', 'alias_01']);
});
