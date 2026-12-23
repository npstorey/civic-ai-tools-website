// S6 B2 (npstorey/civic-ai-tools#346; website contract r1 §4, the seat's S4): the selection's span is named
// `source_selection`, the published profile's name for it, and it enters neither the record page's model row
// (`whereItWentFromSpans`, `where-it-went.ts`) nor the signed harness graph (`buildProvenanceGraph`).
//
// THE SHAPES THAT CAN FAIL. The selecting model and the answering model differ (Haiku 5.5 selects, Sonnet 5.5
// answers), so a reading that took the selection's model is seen. The control is the same trace with the span named
// `llm_inference`: it fails both readings. For the model row the control is a run with the selection's span and no
// answer span, since a row that reads the answer's span past the selection's would pass the control on the full trace.
//
// The span is built by the real `listedSetFor` with a stubbed selector (named below), so its name and attributes are
// the module's own.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildProvenanceGraph, CIVICAITOOLS_PROVENANCE_CONFIG } from '@typedstandards/civic-typed-harness';
import { TraceBuilder, CIVICAITOOLS_TRACE_CONFIG } from '../evidence/trace.ts';
import type { ModelIdentity } from '../model-catalog.ts';
import { SELECTION_SPAN_NAME, listedSetFor, type SourceSelector } from '../mcp/source-selection.ts';
import type { DirectoryEntry } from '../mcp/routing-mode.ts';
import { spansOfTrace } from './source-chooser.ts';
import { whereItWentFromSpans } from './where-it-went.ts';

const HAIKU: ModelIdentity = { declared: 'anthropic/claude-haiku-5.5', endpointModel: 'fixture-endpoint-haiku' };
const SONNET = 'anthropic/claude-sonnet-5.5';

/** STUB (named): a selector that names the first source and reports usage; no model is called. */
const stubSelector: SourceSelector = async ({ directory }) => ({ aliases: [directory[0].alias], usage: { prompt_tokens: 15000, completion_tokens: 200 } });

const DIRECTORY: DirectoryEntry[] = Array.from({ length: 30 }, (_, i) => ({ sourceId: `source-${i}`, alias: `source_${i}`, state: 'on' }) as DirectoryEntry);

type Json = Record<string, unknown>;

/** A run's trace: the root, the selection's span as `listedSetFor` writes it (renamed to `name` for the control), then the answer's inference by Sonnet 5.5 unless `answer` is false. */
async function traceWith(name: string, answer = true): Promise<Json> {
  const b = new TraceBuilder(CIVICAITOOLS_TRACE_CONFIG);
  b.startRoot('analysis', {});
  await listedSetFor({ model: HAIKU, question: 'q', directory: DIRECTORY, trace: { builder: b, parentSpanId: b.rootSpanId }, selector: stubSelector });
  if (answer) {
    const id = b.startSpan('llm_inference', b.rootSpanId, { 'gen_ai.system': 'openrouter', 'gen_ai.request.model': SONNET, 'gen_ai.inference_index': 0 });
    b.endSpan(id, { 'gen_ai.response.prompt_tokens': 4000, 'gen_ai.response.completion_tokens': 600 });
  }
  b.endRoot();
  const trace = b.finalize() as unknown as Json;
  const selection = (spansOfTrace(trace) as Json[]).filter((s) => s.name === SELECTION_SPAN_NAME);
  assert.equal(selection.length, 1, 'premise: the trace holds the selection\'s span');
  // The control: the same span under the answer's name.
  if (name !== SELECTION_SPAN_NAME) selection[0].name = name;
  assert.equal((spansOfTrace(trace) as Json[]).filter((s) => s.name === name).length, answer && name === 'llm_inference' ? 2 : 1, 'premise: the renamed span is the trace\'s own');
  return trace;
}

function modelRow(trace: Json): string | null {
  const reading = whereItWentFromSpans({ spans: spansOfTrace(trace)!, sourcesOffered: [] }) as unknown as { reached: Array<{ kind: string; model?: string | null }> };
  return reading.reached.find((r) => r.kind === 'model')?.model ?? null;
}

function inferenceActivities(trace: Json): Json[] {
  const input = { packageId: 'selection-span-test', promptHash: 'b'.repeat(64), outputText: 'x', model: SONNET };
  const graph = buildProvenanceGraph(trace as never, input, CIVICAITOOLS_PROVENANCE_CONFIG) as unknown as { '@graph'?: Json[] };
  const nodes = graph['@graph'] ?? (graph as unknown as Json[]);
  return nodes.filter((n) => String(n['@id'] ?? '').includes(':inference:'));
}

/** The property: the selection's span is in neither reading. */
async function enteredNeither(name: string): Promise<void> {
  assert.equal(modelRow(await traceWith(name, false)), null, `${name}: the model row read the selection's span on a run with no answer span`);
  const full = await traceWith(name);
  assert.equal(modelRow(full), SONNET, `${name}: the model row does not name the answering model`);
  const activities = inferenceActivities(full);
  assert.equal(activities.length, 1, `${name}: the signed graph holds ${activities.length} inference activities, not the answer's one`);
  assert.ok(!JSON.stringify(activities).includes(HAIKU.declared), `${name}: an inference activity names the selecting model`);
}

test('S4: the selection\'s span is named source_selection', () => {
  assert.equal(SELECTION_SPAN_NAME, 'source_selection');
});

test('S4: the selection\'s span enters neither the record page\'s model row nor the signed harness graph', async () => {
  await enteredNeither(SELECTION_SPAN_NAME);
});

test('S4, the control: the same span named llm_inference enters both', async () => {
  const control = await traceWith('llm_inference', false);
  assert.equal(modelRow(control), HAIKU.declared, 'the control: the model row names the selecting model');
  assert.equal(inferenceActivities(await traceWith('llm_inference')).length, 2, 'the control: the signed graph holds the selection as an inference activity');
  await assert.rejects(enteredNeither('llm_inference'));
});

// S5, the first premise's fix (contract r1 §3.2 and §4): the model row names the answering model, not the selector, even
// where a selection's span carries the answer's name ahead of the answer's own. Able to fail: the selecting model
// (Haiku 5.5) is not the answering model (Sonnet 5.5), and its span comes first.
test('S5: with a selection span named llm_inference ahead of the answer\'s, the model row names the answering model', async () => {
  const trace = await traceWith('llm_inference');
  assert.equal((spansOfTrace(trace) as Json[]).filter((s) => s.name === 'llm_inference').length, 2, 'premise: two llm_inference spans');
  assert.equal(modelRow(await traceWith('llm_inference', false)), HAIKU.declared, 'premise: the first is the selection\'s, by Haiku 5.5');
  assert.equal(modelRow(trace), SONNET);
});
