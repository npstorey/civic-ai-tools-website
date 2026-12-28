// S6 B2, S5's second premise fix (npstorey/civic-ai-tools#346; website contract r1 §3.2 and §4): the record page's
// cost estimate prices each model's tokens at its own prices, the selection call included.
//
// WHAT IS DRIVEN. `adaptRecord` over a package whose trace holds the selection's span as the real `listedSetFor` writes
// it (a stubbed selector, named below) and the answer's inference. `pkg.cost` is the loop's own count and does not hold
// the selection call, which is made outside the loop (B2-0): the package keeps it as it is.
//
// WHAT MAKES IT ABLE TO FAIL. The selecting model (Haiku 5.5) and the answering model (Sonnet 5.5) are priced
// differently, and the selection's tokens are many against the answer's, so an estimate that leaves the selection
// out, or prices its tokens at the answering model's prices, shows a different figure. The decoy is a package with no
// selection span: its estimate is `pkg.cost` at the answering model's prices, as before.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adaptRecord } from './adapt-record.ts';
import { estimateCostUsd } from '../../lib/models.ts';
import { TraceBuilder, CIVICAITOOLS_TRACE_CONFIG } from '../../lib/evidence/trace.ts';
import type { ModelIdentity } from '../../lib/model-catalog.ts';
import { listedSetFor, type SourceSelector } from '../../lib/mcp/source-selection.ts';
import type { DirectoryEntry } from '../../lib/mcp/routing-mode.ts';

const HAIKU: ModelIdentity = { declared: 'anthropic/claude-haiku-5.5', endpointModel: 'fixture-endpoint-haiku' };
const SONNET = 'anthropic/claude-sonnet-5.5';
const SELECTION = { prompt_tokens: 15000, completion_tokens: 200 };
const ANSWER = { prompt: 4000, completion: 600 };

/** STUB (named): a selector that names the first source and reports the selection's usage; no model is called. */
const stubSelector: SourceSelector = async ({ directory }) => ({ aliases: [directory[0].alias], usage: SELECTION });

const DIRECTORY: DirectoryEntry[] = Array.from({ length: 30 }, (_, i) => ({ sourceId: `source-${i}`, alias: `source_${i}`, state: 'on' }) as DirectoryEntry);

async function trace(selection: boolean): Promise<unknown> {
  const b = new TraceBuilder(CIVICAITOOLS_TRACE_CONFIG);
  b.startRoot('analysis', {});
  if (selection) await listedSetFor({ model: HAIKU, question: 'q', directory: DIRECTORY, trace: { builder: b, parentSpanId: b.rootSpanId }, selector: stubSelector });
  const id = b.startSpan('llm_inference', b.rootSpanId, { 'gen_ai.system': 'openrouter', 'gen_ai.request.model': SONNET, 'gen_ai.inference_index': 0 });
  b.endSpan(id, { 'gen_ai.response.prompt_tokens': ANSWER.prompt, 'gen_ai.response.completion_tokens': ANSWER.completion });
  b.endRoot();
  return b.finalize();
}

/** The row's name, as the owner ruled it (2026-12-27, #771): the figure is the listed price, not the bill. */
const COST_LABEL = 'Estimated cost at the listed price';

async function estimate(selection: boolean): Promise<string | undefined> {
  return (await environment(selection)).find((item) => item.label === COST_LABEL)?.value;
}

async function environment(selection: boolean, answeredBy: string = SONNET): Promise<Array<{ label: string; value: string }>> {
  const pkg = {
    metadata: { schemaVersion: '0.1.0', packageId: 's5-cost', createdAt: '2026-12-18T00:00:00.000Z', signingKeyId: 'platform:fixture', captureMethod: 'chat-flow-stream', contentProfile: 'datHere' },
    prompt: { hash: 'd'.repeat(64), visibility: 'full_text', text: 'q' },
    queries: [],
    cost: { model: answeredBy, promptTokens: ANSWER.prompt, completionTokens: ANSWER.completion, totalTokens: ANSWER.prompt + ANSWER.completion, durationMs: 1000 },
    output: 'answer',
    summary: 'summary',
    dataSources: [],
    extensions: {},
    trace: await trace(selection),
  };
  const model = adaptRecord({
    stored: pkg,
    resolution: { pkg, outputIsBlob: false, outputBlobRef: null, skillTextIsBlob: false, skillTextBlobRef: null },
    row: { slug: 's5-cost', summary: 'summary', contentProfile: 'datHere', captureMethod: 'chat-flow-stream' },
    instance: 'records.example.test',
  } as never) as unknown as { disclosure: { environment: Array<{ label: string; value: string }> } };
  return model.disclosure.environment;
}

const shown = (usd: number) => `~$${usd.toFixed(usd < 0.01 ? 4 : 2)}`;
const priced = (model: string, prompt: number, completion: number): number => {
  const usd = estimateCostUsd(model, prompt, completion);
  assert.ok(usd !== null, `premise: ${model} has a price`);
  return usd!;
};

test('S5: the estimate prices the selection\'s tokens at the selecting model\'s prices, beside the answer\'s at its own', async () => {
  const answer = priced(SONNET, ANSWER.prompt, ANSWER.completion);
  const selection = priced(HAIKU.declared, SELECTION.prompt_tokens, SELECTION.completion_tokens);
  assert.notEqual(shown(answer + selection), shown(answer), 'premise: the selection moves the figure');
  assert.notEqual(shown(answer + selection), shown(priced(SONNET, ANSWER.prompt + SELECTION.prompt_tokens, ANSWER.completion + SELECTION.completion_tokens)), 'premise: one price over all tokens is another figure');
  assert.equal(await estimate(true), shown(answer + selection));
});

test('S5, the decoy: with no selection span, the estimate is the answer\'s tokens at its own prices, as before', async () => {
  assert.equal(await estimate(false), shown(priced(SONNET, ANSWER.prompt, ANSWER.completion)));
});

test('#771: the row says the estimate is at the listed price, once, and reads "—" for a model with no known price', async () => {
  const known = await environment(false);
  assert.deepEqual(known.filter((item) => /cost/i.test(item.label)).map((item) => item.label), [COST_LABEL]);
  const unknown = await environment(false, 'vendor/model-nobody-knows');
  assert.deepEqual(unknown.filter((item) => /cost/i.test(item.label)), [{ label: COST_LABEL, value: '—' }]);
});

// Contract r2 §4a, Q2 = A of the seat's 7847049135: the token rows count the selection call too, the same calls the
// estimate prices. Able to fail: the selection's tokens (15,000 and 200) are not zero, so rows that read `cost` alone
// show other figures. The decoy, with no selection span, shows `cost` as before.
const row = (items: Array<{ label: string; value: string }>, label: string) => items.find((item) => item.label === label)?.value;

test('Q3: the token rows count the selection call with the answer\'s', async () => {
  const items = await environment(true);
  assert.equal(row(items, 'Prompt tokens'), (ANSWER.prompt + SELECTION.prompt_tokens).toLocaleString());
  assert.equal(row(items, 'Completion tokens'), (ANSWER.completion + SELECTION.completion_tokens).toLocaleString());
  assert.equal(row(items, 'Total tokens'), (ANSWER.prompt + ANSWER.completion + SELECTION.prompt_tokens + SELECTION.completion_tokens).toLocaleString());
});

test('Q3, the decoy: with no selection span, the token rows are the record\'s cost, as before', async () => {
  const items = await environment(false);
  assert.equal(row(items, 'Prompt tokens'), ANSWER.prompt.toLocaleString());
  assert.equal(row(items, 'Completion tokens'), ANSWER.completion.toLocaleString());
  assert.equal(row(items, 'Total tokens'), (ANSWER.prompt + ANSWER.completion).toLocaleString());
});
