// CV2b (Sprint CV-1, website #837; contract §4.7 and §6.2 criterion 5): the site-step class. A citing call is the site's
// own step, as a load, a search and a present call are, and every reader that counts sources, builds a record, a flows
// line, a notebook cell or a call's operation type treats it so. The rule is the class, so this file asserts it of each
// reader classified (a), on one citing call:
//
//   - never a source reached, never a flows recipient (`whereItWentFromCalls`, `whereItWentFromSpans`);
//   - never a `dataSources[]` entry (`buildDataSources`), never a "Data sources used" item (`dataSourcesLine`);
//   - never a notebook step cell and never a discovery call (`renderFetchToolCell`, `renderDiscoverySummaryCell`,
//     `synthesizeNotebook`);
//   - never sent to `executeToolCall` (the loop);
//   - never a source's call in the evaluation harness's pause check (`pauseCheck`).
//
// SHAPED TO FAIL. The flows reader is handed a resolver that names a source for EVERY tool name, so a citing call it
// does not skip is credited to that source; the notebook builder is handed a citing call that no renderer names, which
// is the shape that falls into the discovery summary; the pause check is handed a citing call after the source's load,
// where a call with no alias reads as a call before a load. At CV2a's head the flows, the notebook and the pause check
// each fail at an assertion; the others are pins, shown here so a later change to them is caught.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import OpenAI from 'openai';
import { whereItWentFromCalls, whereItWentFromSpans } from '../flows/where-it-went.ts';
import { buildDataSources } from '../evidence/data-sources.ts';
import { dataSourcesLine } from '../evidence/data-sources-line.ts';
import { renderDiscoverySummaryCell, renderFetchToolCell } from '../notebook-author/tool-to-cell.ts';
import { synthesizeNotebook } from '../notebook-author/synthesize.ts';
import { runToolLoop } from '../model-loop/run-tool-loop.ts';
import { startScriptedModelServer } from '../model-loop/test-harness.ts';
import { createCiteStep, withCiteTool } from './step.ts';
import { pauseCheck } from '../../../scripts/eval-checks.mjs';

const PORTAL = 'data.example.org';
const SOURCE_CALL = {
  name: 'socrata__get_data',
  args: { type: 'query', dataset_id: 'cnt1-0001', query: 'SELECT *', portal: PORTAL },
  operationType: 'query',
  resultSummary: { rows: 2, columns: 2 },
  duration_ms: 1,
};
const CITING_CALL = {
  name: 'cite_values',
  args: { citations: [{ call: 1, row: 1, column: 'count' }] },
  operationType: 'cite_values',
  citeOutcome: 'accepted',
  duration_ms: 0,
};

const attr = (key: string, value: string) => ({ key, value: { stringValue: value } });
const SOURCE_SPAN = { name: 'mcp_tool_call', attributes: [attr('tool.name', SOURCE_CALL.name), attr('tool.operation_type', 'query'), attr('tool.arguments', JSON.stringify(SOURCE_CALL.args)), attr('mcp.source', 'socrata'), attr('tool.dataset_id', 'cnt1-0001')] };
const CITING_SPAN = { name: 'mcp_tool_call', attributes: [attr('tool.name', 'cite_values'), attr('tool.operation_type', 'cite_values'), attr('tool.arguments', JSON.stringify(CITING_CALL.args)), attr('tool.cite_outcome', 'accepted')] };
const MODEL_SPAN = { name: 'llm_inference', attributes: [attr('gen_ai.request.model', 'vendor/model'), attr('gen_ai.system', 'openai')] };
const traceOf = (spans: unknown[]) => ({ resourceSpans: [{ scopeSpans: [{ spans }] }] });
const OFFERED = [
  { sourceId: 'socrata', alias: 'socrata', reason: 'configured' },
  { sourceId: 'data-commons', alias: 'data_commons', reason: 'configured' },
] as never;

test('the class (red): a citing call is never a source reached nor a flows recipient, read from the run\'s calls', () => {
  // A resolver that names a source for every tool name: a citing call the reader does not skip is credited to it.
  const everyName = () => 'data-commons';
  const flows = (toolCalls: unknown[]) =>
    whereItWentFromCalls({ toolCalls: toolCalls as never, resolveSource: everyName, sourcesOffered: OFFERED, statement: null, model: 'vendor/model', service: 'openai' });
  assert.deepEqual(flows([CITING_CALL]), flows([]));
  assert.deepEqual(flows([{ ...CITING_CALL, name: 'example__cite_values' }]), flows([]), 'by its operation type, whatever its name');
});

test('the class (pin): a citing span is never a source reached nor a flows recipient, read from a record\'s spans', () => {
  const flows = (spans: unknown[]) => whereItWentFromSpans({ spans, sourcesOffered: OFFERED, statement: null });
  assert.deepEqual(flows([MODEL_SPAN, SOURCE_SPAN, CITING_SPAN]), flows([MODEL_SPAN, SOURCE_SPAN]));
  assert.deepEqual(flows([MODEL_SPAN, CITING_SPAN]), flows([MODEL_SPAN]));
});

test('the class (pin): a citing call is never a dataSources[] entry, and never an item of the "Data sources used" line', () => {
  const now = '2026-12-10T12:00:00.000Z';
  const withCiting = buildDataSources([SOURCE_CALL, CITING_CALL] as never, traceOf([MODEL_SPAN, SOURCE_SPAN, CITING_SPAN]) as never, now);
  const without = buildDataSources([SOURCE_CALL] as never, traceOf([MODEL_SPAN, SOURCE_SPAN]) as never, now);
  assert.deepEqual(withCiting, without);
  assert.ok(withCiting.length > 0, 'premise: the source call is an entry');
  assert.equal(buildDataSources([CITING_CALL] as never, traceOf([CITING_SPAN]) as never, now).length, 0);
  assert.equal(dataSourcesLine(without, traceOf([SOURCE_SPAN, CITING_SPAN])), dataSourcesLine(without, traceOf([SOURCE_SPAN])));
});

test('the class (red): a citing call is never a notebook step cell nor a discovery call', () => {
  assert.equal(renderFetchToolCell(CITING_CALL as never, { dataFrameIndex: 0, defaultPortal: PORTAL } as never), null, 'no step cell');
  assert.equal(renderDiscoverySummaryCell([CITING_CALL] as never, PORTAL), null, 'no discovery summary for a citing call alone');
  const synthesis = synthesizeNotebook({
    query: 'How many complaints?', defaultPortal: PORTAL, modelName: 'vendor/model', modelAccess: 'an API',
    finalAnswer: 'Staten Island had 581,937 complaints.', toolCalls: [SOURCE_CALL, CITING_CALL] as never,
  } as never);
  const cells = (synthesis.notebook as { cells: Array<{ source?: unknown }> }).cells;
  const text = cells.map((c) => (Array.isArray(c.source) ? c.source.join('') : String(c.source ?? ''))).join('\n');
  assert.ok(!text.includes('cite_values'), 'no cell names the citing call');
  assert.ok(text.includes('cnt1-0001'), 'premise: the source call has its cell');
});

test('the class (pin): a citing call is never sent to executeToolCall', async () => {
  const scripted = await startScriptedModelServer([
    { toolCalls: [{ id: 'a', name: 'socrata__get_data', args: SOURCE_CALL.args }] },
    { toolCalls: [{ id: 'b', name: 'cite_values', args: CITING_CALL.args }] },
    { content: 'Staten Island had [cite:1] complaints.' },
  ]);
  const sent: string[] = [];
  try {
    const step = createCiteStep();
    const result = await runToolLoop({
      client: new OpenAI({ baseURL: scripted.url, apiKey: 'placeholder-cv2b-class' }),
      endpointModel: 'fake/model',
      prompt: 'How many complaints?',
      systemPrompt: 'A system prompt.',
      tools: withCiteTool([{ type: 'function', function: { name: 'socrata__get_data', description: 'x', parameters: { type: 'object', properties: {} } } }], step),
      executeToolCall: async (name: string) => {
        sent.push(name);
        return '{"data":[{"borough":"Staten Island","count":"581937"}],"total_rows":1}';
      },
      citeStep: step,
      finalTurn: 'blocking',
    } as never);
    assert.deepEqual(sent, ['socrata__get_data']);
    assert.equal(result.content, 'Staten Island had 581,937 complaints.');
  } finally {
    await new Promise((resolve) => scripted.server.close(resolve));
  }
});

test('the class (red): in the evaluation harness\'s pause check, a citing call is not a source\'s call made before its load', () => {
  const load = { name: 'load_source', args: { alias: 'socrata' }, operationType: 'load_source', loadOutcome: 'loaded' };
  const check = pauseCheck({ consent: { mode: 'every-source-on' }, toolCalls: [load, SOURCE_CALL, CITING_CALL] });
  assert.deepEqual(check.noCallBeforeLoad, { pass: true, calls: [] });
});
