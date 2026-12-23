// S6 B2 (npstorey/civic-ai-tools#346; website contract r1 §4, the seat's S4 as restated): the selection's span is named
// `source_selection`, the published profile's name for it. The signed harness graph (`buildProvenanceGraph`) holds it as
// an activity of the model that made the selection. It is neither the record page's model row (`whereItWentFromSpans`,
// `where-it-went.ts`) nor an activity of the model that answered.
//
// THE SHAPES THAT CAN FAIL. The selecting model and the answering model differ (Haiku 5.5 selects, Sonnet 5.5
// answers), so a reading that took one for the other is seen, and the control reads the same trace with the two
// swapped. A second control is the same trace with the span named `llm_inference`, which reads as an inference of the
// answering model. For the model row that control is a run with the selection's span and no answer span, since a row
// that reads the answer's span past the selection's would pass it on the full trace.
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

/** The signed graph's nodes for the trace. The run's own model, the one that answered, is Sonnet 5.5. */
function graphOf(trace: Json): Json[] {
  const input = { packageId: 'selection-span-test', promptHash: 'b'.repeat(64), outputText: 'x', model: SONNET };
  const graph = buildProvenanceGraph(trace as never, input, CIVICAITOOLS_PROVENANCE_CONFIG) as unknown as { '@graph'?: Json[] };
  return graph['@graph'] ?? (graph as unknown as Json[]);
}
const typesOf = (node: Json): string[] => ([] as string[]).concat(node['@type'] as string | string[]);
const activitiesOf = (nodes: Json[]) => nodes.filter((n) => typesOf(n).includes('prov:Activity'));
const isInference = (node: Json) => String(node['@id'] ?? '').includes(':inference:');
const inferenceActivities = (trace: Json): Json[] => activitiesOf(graphOf(trace)).filter(isInference);
/** The model a node's activity is associated with, by the title of the agent it points at. */
function associatedModel(nodes: Json[], activity: Json): unknown {
  const agent = (activity['prov:wasAssociatedWith'] as { '@id'?: string } | undefined)?.['@id'];
  return nodes.find((n) => n['@id'] === agent && typesOf(n).includes('prov:Agent'))?.['dcterms:title'];
}

/**
 * The property: the graph's activities are one by `selecting`, which is no inference, and the answer's one inference, by
 * `answering`; and the model row names `answering`, or no model where the answer has no span.
 */
async function anActivityOfItsOwn(name: string, selecting: string, answering: string): Promise<void> {
  const full = await traceWith(name);
  const nodes = graphOf(full);
  const activities = activitiesOf(nodes);
  assert.deepEqual(
    activities.filter((a) => !isInference(a)).map((a) => associatedModel(nodes, a)), [selecting],
    `${name}: the graph does not hold the selection as one activity of ${selecting}`,
  );
  assert.deepEqual(
    activities.filter(isInference).map((a) => associatedModel(nodes, a)), [answering],
    `${name}: the graph's inferences are not ${answering}'s one`,
  );
  assert.equal(modelRow(full), answering, `${name}: the model row does not name the answering model`);
  assert.equal(modelRow(await traceWith(name, false)), null, `${name}: the model row read the selection's span on a run with no answer span`);
}

test('S4: the selection\'s span is named source_selection', () => {
  assert.equal(SELECTION_SPAN_NAME, 'source_selection');
});

test('S4: the signed graph holds the selection as an activity of the selecting model, and it is neither the model row nor the answering model\'s activity', async () => {
  await anActivityOfItsOwn(SELECTION_SPAN_NAME, HAIKU.declared, SONNET);
});

test('S4, the control: with the two models swapped, the same reading fails', async () => {
  await assert.rejects(anActivityOfItsOwn(SELECTION_SPAN_NAME, SONNET, HAIKU.declared), /does not hold the selection as one activity of anthropic\/claude-sonnet-5\.5/);
});

test('S4, the control: the same span named llm_inference is read as the answer\'s in both places', async () => {
  const control = await traceWith('llm_inference', false);
  assert.equal(modelRow(control), HAIKU.declared, 'the control: the model row names the selecting model');
  assert.equal(inferenceActivities(await traceWith('llm_inference')).length, 2, 'the control: the signed graph holds the selection as an inference activity');
  await assert.rejects(anActivityOfItsOwn('llm_inference', HAIKU.declared, SONNET), /does not hold the selection/);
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
