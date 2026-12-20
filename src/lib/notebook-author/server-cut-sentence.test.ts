// CV-S S2F (website #857), acceptance S2F-2 (the cold read's F2; the seat's ruling F2 = A): the notebook says when the
// CKAN server cut the answer the analysis saw, and the fact it reads reaches no record key, span attribute or signed byte.
//
// WHAT IS DRIVEN. The one loop (`runToolLoop`) with the citing step, the site's own offer of the CKAN tools
// (`mcpTools`), the trace builder, then the notebook writer the Sandbox route calls (`synthesizeNotebook`), given the
// loop's call records as `query-notebook/route.ts` gives them (`tools_called`, read as `PhaseAToolCall[]`), and the
// packager (`buildEvidencePackage`) given the same records as the publish route is. The source answers with the
// committed captures (`scripts/fixtures/cv-sources/ckan/f40d0f55/`, README there).
//
// SHAPED TO FAIL. `server-cut.json` is a result the server cut itself: 154 records kept, `_truncated: true`,
// `_original_count: 3000`, for a call whose `limit` is 3,000. `search-json.json` is one it did not cut: 5 records and
// neither member. A sentence that ignored the cut, or stated one on the uncut call, fails by its words.
//
// Run with: npm test

import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import OpenAI from 'openai';
import type { ChatCompletionTool } from 'openai/resources/chat/completions';
import { runToolLoop, type ToolCallRecord, type ToolLoopOptions } from '../model-loop/run-tool-loop.ts';
import { startScriptedModelServer } from '../model-loop/test-harness.ts';
import { createCiteStep, withCiteTool } from '../cited-values/step.ts';
import { TraceBuilder, CIVICAITOOLS_TRACE_CONFIG } from '../evidence/trace.ts';
import { buildEvidencePackage, type PackageInput } from '../evidence/packager.ts';
import { REFERENCE_IDENTITY_ENV } from '../evidence/reference-identity-fixture.ts';
import { mcpTools } from '../mcp/tools.ts';
import { synthesizeNotebook } from './synthesize.ts';
import type { PhaseAToolCall } from './tool-to-cell.ts';

const FIXTURE_KID = 'platform:test-suite-kid';
process.env.PUBLISHER_KEY_ID = FIXTURE_KID;
process.env.EVIDENCE_KEY_ID = FIXTURE_KID;
for (const [name, value] of Object.entries(REFERENCE_IDENTITY_ENV)) process.env[name] = value;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const CAPTURES = path.join(ROOT, 'scripts/fixtures/cv-sources/ckan/f40d0f55');
const captureText = (file: string): string =>
  (JSON.parse(fs.readFileSync(path.join(CAPTURES, file), 'utf8')) as { result: { content: Array<{ type: string; text: string }> } }).result.content
    .filter((item) => item.type === 'text').map((item) => item.text).join('\n');

const SEARCH = 'ckan__ckan_datastore_search';
const PORTAL = 'https://ckan.portal-s2f.example.test';
const RESOURCE = '5a1c0f3e-0000-4c05-8000-000000000311';
const CKAN_TOOLS: ChatCompletionTool[] = mcpTools.filter((t) => t.type === 'function' && t.function.name.startsWith('ckan__'));

/** The ruled sentence (seat, F2 = A). */
const CUT_SENTENCE =
  'Original execution returned 154 rows: the CKAN server kept 154 of the 3000 rows the portal sent it, to stay under its size limit. ' +
  'The fetch below asks the portal directly, so it can return more rows than the analysis saw.';

type Attr = { key: string; value?: unknown };
type Spans = { resourceSpans: Array<{ scopeSpans: Array<{ spans: Array<{ name: string; attributes?: Attr[] }> }> }> };

/** One citing run with one datastore call answered with `text`, then an answer. */
async function drive(limit: number, text: string): Promise<{ calls: ToolCallRecord[]; trace: unknown; spanKeys: string[] }> {
  const scripted = await startScriptedModelServer([
    { toolCalls: [{ id: 'a', name: SEARCH, args: { server_url: PORTAL, resource_id: RESOURCE, limit } }] },
    { content: 'An answer.' },
  ]);
  try {
    const builder = new TraceBuilder(CIVICAITOOLS_TRACE_CONFIG);
    builder.startRoot('analysis', {});
    const citeStep = createCiteStep();
    const options: ToolLoopOptions = {
      client: new OpenAI({ baseURL: scripted.url, apiKey: 'fixture' }),
      endpointModel: 'fake/model',
      requestSettings: undefined,
      prompt: 'A question.',
      systemPrompt: 'A system prompt.',
      tools: withCiteTool(CKAN_TOOLS, citeStep),
      executeToolCall: async (_name, args) => {
        assert.equal(args.response_format, 'json', 'premise: the citing run asks the server for JSON');
        return text;
      },
      finalTurn: 'blocking',
      trace: { builder, parentSpanId: builder.rootSpanId, resolveToolSource: () => 'ckan-server' },
      citeStep,
    };
    const result = await runToolLoop(options);
    builder.endRoot();
    const trace = builder.finalize();
    const span = (trace as unknown as Spans).resourceSpans[0].scopeSpans[0].spans.find((s) => s.name === 'mcp_tool_call');
    return { calls: result.toolCalls, trace, spanKeys: (span?.attributes ?? []).map((a) => a.key).sort() };
  } finally {
    await new Promise((resolve) => scripted.server.close(resolve));
  }
}

/** The markdown of the notebook's step for the run's one datastore call, written as the Sandbox route writes it. */
function stepMarkdown(calls: ToolCallRecord[]): string {
  const { notebook } = synthesizeNotebook({
    query: 'A question.',
    defaultPortal: '',
    modelName: 'fake/model',
    modelAccess: 'through a test',
    finalAnswer: 'An answer.',
    // As `query-notebook/route.ts` reads the loop's records.
    toolCalls: calls as PhaseAToolCall[],
    generatedAt: '2026-12-18T00:00:00.000Z',
  });
  const steps = notebook.cells
    .filter((cell) => cell.cell_type === 'markdown')
    .map((cell) => (Array.isArray(cell.source) ? cell.source.join('') : cell.source))
    .filter((source) => source.includes(`resource \`${RESOURCE}\``));
  assert.equal(steps.length, 1, 'premise: one step for the one datastore call');
  return steps[0];
}

test('S2F-2 (red): the step for a call the CKAN server cut states the cut in the ruled sentence, with 154 and 3000', async () => {
  const run = await drive(3000, captureText('server-cut.json'));
  assert.deepEqual(run.calls[0].resultSummary, { rows: 154, columns: 13 }, 'premise: the record states the rows delivered');
  const markdown = stepMarkdown(run.calls);
  assert.ok(markdown.includes(CUT_SENTENCE), markdown);
  assert.ok(!markdown.includes('Original execution returned 154 rows.'), 'the uncut sentence is replaced, not repeated');
});

test('S2F-2 (red): an uncut call keeps "Original execution returned 5 rows." alone', async () => {
  const run = await drive(5, captureText('search-json.json'));
  const markdown = stepMarkdown(run.calls);
  const lines = markdown.split('\n').filter((line) => line.startsWith('Original execution'));
  assert.deepEqual(lines, ['Original execution returned 5 rows.']);
  assert.ok(!/CKAN server kept|size limit|asks the portal directly/.test(markdown), markdown);
});

const FIXED_PACKAGE_ID = '00000000-0000-4000-8000-000000000857';
const FIXED_NOW = '2026-12-18T12:00:00.000Z';
function packageHash(calls: ToolCallRecord[], trace: unknown): string {
  const input: PackageInput = {
    trace: trace as PackageInput['trace'],
    prompt: 'A question.',
    output: 'An answer.',
    toolCalls: calls,
    model: 'openai/gpt-4o',
    tokenUsage: { promptTokens: 100, completionTokens: 20 },
    promptVisibility: 'full_text',
    title: 'Test',
    summary: 'Test summary.',
    type: 'content/analysis/v1',
  };
  mock.method(crypto, 'randomUUID', () => FIXED_PACKAGE_ID as ReturnType<typeof crypto.randomUUID>);
  mock.timers.enable({ apis: ['Date'], now: new Date(FIXED_NOW).getTime() });
  try {
    const { pkg, hash } = buildEvidencePackage(input);
    assert.equal(pkg.metadata.packageId, FIXED_PACKAGE_ID, 'premise: the build is deterministic');
    assert.ok(!JSON.stringify(pkg).includes('serverCut'), 'the package names the field');
    return hash;
  } finally {
    mock.timers.reset();
    mock.restoreAll();
  }
}

test('S2F-2 (red), the readers: the record carries the cut; the span and the signed package do not', async () => {
  const cut = await drive(3000, captureText('server-cut.json'));
  const uncut = await drive(5, captureText('search-json.json'));
  // The loop's record: the field the notebook reads (read by name, so this file states no type the base lacks).
  const recorded = cut.calls[0] as unknown as Record<string, unknown>;
  assert.deepEqual(recorded.serverCut, { kept: 154, of: 3000 });
  assert.equal(Object.hasOwn(uncut.calls[0], 'serverCut'), false, 'an uncut call carries no field');
  // The span: the cut call's attributes are the uncut call's, by name.
  assert.deepEqual(cut.spanKeys, uncut.spanKeys);
  // The signed package: the same bytes with and without the field (`queries[]` maps its keys one by one).
  const without = cut.calls.map((call) => {
    const copy = { ...call } as Record<string, unknown>;
    delete copy.serverCut;
    return copy as unknown as ToolCallRecord;
  });
  assert.equal(packageHash(cut.calls, cut.trace), packageHash(without, cut.trace));
});
