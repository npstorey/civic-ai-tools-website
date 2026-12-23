// The selection's own rules (S6 B2, B2-1), below the routes: what a selector's answer becomes, and what a failed
// selection lists. The routes' drive is `src/app/api/source-selection-driven.test.ts`.
//
// STUB, named: `scriptedSelector` stands in for the model call (`modelSelector`); the route-level test drives the real
// call against a loopback endpoint. Every assertion here is about what `listedSetFor` does with an answer.
//
// WHAT MAKES IT ABLE TO FAIL. The directory holds 30, so the rule is on; the answers rank the last sources first, repeat
// one, and name aliases the directory does not list, so a selection that kept the reply's order, its repeats, or an
// unknown alias, or that kept more than 25, lists the wrong set.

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
  selectorModelFor,
  type SelectorAnswer,
  type SourceSelector,
} from './source-selection.ts';

const HAIKU: ModelIdentity = { declared: 'anthropic/claude-haiku-5.5', endpointModel: 'fixture-endpoint-haiku' };
const SONNET: ModelIdentity = { declared: 'anthropic/claude-sonnet-5.5', endpointModel: 'fixture-endpoint-sonnet' };
const UNNAMED: ModelIdentity = { declared: 'example/unlisted-model', endpointModel: 'fixture-endpoint-unlisted' };

const DIRECTORY: DirectoryEntry[] = Array.from({ length: 30 }, (_, i) => ({
  sourceId: `source-${String(i).padStart(2, '0')}`,
  alias: `alias_${String(i).padStart(2, '0')}`,
  state: i % 7 === 0 ? 'ask-first' : 'on',
}));
const ALIASES = DIRECTORY.map((entry) => entry.alias);

/** STUB: a selector that answers `answer`, or throws where `answer` is an Error; it counts its calls. */
function scriptedSelector(answer: SelectorAnswer | Error): SourceSelector & { calls: number } {
  const selector = Object.assign(async () => {
    selector.calls += 1;
    if (answer instanceof Error) throw answer;
    return answer;
  }, { calls: 0 });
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

test('the switch: Sonnet 5.5 and a model the map does not name never select; Haiku 5.5 selects for itself', async () => {
  assert.equal(selectorModelFor(SONNET), undefined);
  assert.equal(selectorModelFor(UNNAMED), undefined);
  assert.equal(selectorModelFor(HAIKU), HAIKU);
  for (const model of [SONNET, UNNAMED]) {
    const selector = scriptedSelector({ aliases: ALIASES });
    const listing = await listedSetFor({ model, question: 'q', directory: DIRECTORY, selector });
    assert.equal(selector.calls, 0, `${model.declared}: no selection call`);
    assert.deepEqual(listing, { listed: DIRECTORY, rule: DIRECTORY_SET_RULE, cap: 'none' });
  }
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
