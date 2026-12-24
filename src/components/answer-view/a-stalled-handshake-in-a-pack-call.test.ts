// Website #894 (S6 B4, npstorey/civic-ai-tools#346): a pack's call can be recorded `timeout` when its request was never
// sent, so a `timeout` is no proof that a request went through the pack's base's server.
//
// HOW. The base check reads the base's list and keeps that read five minutes from when it was answered. The client keeps
// the handshake the list was read on five minutes from when the handshake was read, which is earlier. Between the two, the
// check passes on what it holds while the pack's own call shakes hands again before its `tools/call`. When that handshake
// stalls, the client's own bound ("did not respond within") or the loop's bound on the call ends it, and either is recorded
// `timeout`.
//
// WHAT IS DRIVEN. The one tool loop through `/api/compare`'s factory, in loop, with its own base check, and the real MCP
// client, against a loopback stand-in for the Socrata server. The clock is mocked (`Date` only). A 45-second bound is run in
// 150 ms (`shortBound`), so nothing here waits it out. The server was shaken hands with 4 minutes 50 seconds before the run,
// and takes 20 seconds to answer the list the check reads.
//
// SHAPED TO FAIL. The same run without the stall sends its call and is answered (the contrast), so the empty list of
// `tools/call`s below is the stall's doing. A base check that stalls instead is its own case: `unavailable`, by type.
//
// Run with: npm test

import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import type { ToolCallRecord } from '../../lib/model-loop/run-tool-loop.ts';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GR = JSON.parse(fs.readFileSync(path.join(SRC, 'lib', 'mcp', 'fixtures', 'socrata-tools-at-gr.json'), 'utf8')) as { serverInfo: { name: string; version: string }; tools: unknown[] };

const T0 = Date.parse('2026-12-24T12:00:00Z');
const SECOND = 1000;

// --- The bound, run short -------------------------------------------------------------------------------------------------

/** The client's bound on each request, and the loop's on each call: `MCP_TIMEOUT_MS`, `COMPARE_MCP_TOOL_TIMEOUT_MS`. */
const BOUND_MS = 45_000;
let shortBound = false;
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = ((fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) =>
  realSetTimeout(fn, shortBound && ms === BOUND_MS ? 150 : ms, ...args)) as typeof globalThis.setTimeout;

// --- The server -------------------------------------------------------------------------------------------------------------

const seen: Array<{ method: string; at: number }> = [];
/** What the server leaves unanswered from the next list on: nothing, the next handshake, or the list itself. */
let stall: 'nothing' | 'handshake' | 'list' = 'nothing';
/** True once the run's own list has been asked for: the handshakes before it are answered. */
let listed = false;
const held: http.ServerResponse[] = [];
let sessions = 0;
const server = http.createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  if (req.method === 'DELETE') { res.writeHead(200); res.end(); return; }
  const body = JSON.parse(raw) as { id?: unknown; method?: string };
  seen.push({ method: String(body.method), at: Date.now() });
  const answer = (status: number, payload: Record<string, unknown>, headers: Record<string, string> = {}) => {
    res.writeHead(status, { 'content-type': 'application/json', ...headers });
    res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id ?? null, ...payload }));
  };
  if (body.id === undefined) { res.writeHead(202); res.end(); return; }
  if (body.method === 'server/discover') { answer(400, { error: { code: -32601, message: 'Method not found' } }); return; }
  if (body.method === 'initialize') {
    if (stall === 'handshake' && listed) { held.push(res); return; }
    sessions += 1;
    answer(200, { result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: GR.serverInfo } }, { 'mcp-session-id': `s-${sessions}` });
    return;
  }
  if (body.method === 'tools/list') {
    listed = true;
    if (stall === 'list') { held.push(res); return; }
    // The answer takes 20 seconds, on the mocked clock.
    mock.timers.setTime(Date.now() + 20 * SECOND);
    answer(200, { result: { tools: GR.tools } });
    return;
  }
  answer(200, { result: { content: [{ type: 'text', text: JSON.stringify({ data: [{ notice: 'fixture row' }], total_rows: 1 }) }] } });
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
server.unref();

// --- The configuration ------------------------------------------------------------------------------------------------------

for (const name of [
  'SITE_DEFAULT_PORTAL', 'SITE_PORTAL_LOCKED', 'SOURCE_ROUTING', 'BOSTON_OPENCONTEXT_MCP_URL', 'DATA_COMMONS_API_KEY',
  'CKAN_MCP_URL', 'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING',
]) delete process.env[name];
process.env.SOCRATA_MCP_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
process.env.DATA_COMMONS_MCP_URL = 'http://127.0.0.1:9/mcp';
process.env.OPENROUTER_API_KEY = 'not-a-credential-s6-bc';

const { startScriptedModelServer } = await import('../../lib/model-loop/test-harness.ts');
const { runToolLoop } = await import('../../lib/model-loop/run-tool-loop.ts');
const { compareLoopOptions, COMPARE_MCP_TOOL_TIMEOUT_MS } = await import('../../lib/model-loop/compare-loop.ts');
const { _resetDefaultModelClientForTests, getModelClient } = await import('../../lib/model-client.ts');
const { callMcpTool } = await import('../../lib/mcp/client.ts');
const { readMcpEnvFromProcess } = await import('../../lib/mcp/registry.ts');
const { REFERENCE_IDENTITY_ENV, REFERENCE_SIGNER_IDENTITY } = await import('../../lib/evidence/reference-identity-fixture.ts');
for (const [name, value] of Object.entries(REFERENCE_IDENTITY_ENV)) process.env[name] ??= value;
process.env.PUBLISHER_KEY_ID = 'platform:test-suite-kid';
const { TraceBuilder, CIVICAITOOLS_TRACE_CONFIG, producerProfileOfRun, runRecordAttributes } = await import('../../lib/evidence/trace.ts');
const { buildEvidencePackage } = await import('../../lib/evidence/packager.ts');
const { chooserFromPackage, chooserFromTrace, chooserLines } = await import('../../lib/flows/source-chooser.ts');
const { createInLoopRouting, directorySet, sourcesShown, DIRECTORY_SET_RULE } = await import('../../lib/mcp/routing-mode.ts');

const configured = readMcpEnvFromProcess();
const states = { socrata: 'on', 'nyc-record': 'on', 'data-commons': 'on' } as const;
const directory = directorySet(configured, { enforced: true, states });

// --- One run ----------------------------------------------------------------------------------------------------------------

type Json = Record<string, unknown>;
type Attr = { key: string; value?: { stringValue?: string; boolValue?: boolean; intValue?: number | string } };
interface Run { calls: ToolCallRecord[]; call: ToolCallRecord; span: Record<string, unknown>; methods: string[]; trace: Json }

let hour = 0;
/**
 * One run: Socrata, City Record and Data Commons offered, City Record loaded and called once. The server was first asked
 * something 4 minutes 50 seconds earlier. `loopBound`: the loop's own bound on the call, where it is to end first.
 */
async function run(stalled: typeof stall, loopBound = 10 * 60 * SECOND): Promise<Run> {
  hour += 1;
  const start = T0 + hour * 3600 * SECOND;
  stall = 'nothing';
  listed = false;
  mock.timers.setTime(start);
  await callMcpTool('socrata__get_data', { type: 'query', dataset_id: 'aaaa-1111', portal: 'data.cityofnewyork.us', query: 'SELECT 1' });
  mock.timers.setTime(start + 290 * SECOND);
  stall = stalled;
  shortBound = stalled !== 'nothing';
  const from = seen.length;
  const model = await startScriptedModelServer([
    { toolCalls: [{ id: 'load', name: 'load_source', args: { alias: 'nyc_record' } }] },
    { toolCalls: [{ id: 'pack', name: 'nyc_record__get_data', args: { type: 'query', query: 'SELECT 1' } }] },
    { content: 'An answer.' },
  ]);
  process.env.MODEL_API_BASE_URL = model.url;
  _resetDefaultModelClientForTests();
  const inLoop = await createInLoopRouting({ configured, directory, searchable: directory, rule: DIRECTORY_SET_RULE, selection: Object.keys(states) });
  const builder = new TraceBuilder(CIVICAITOOLS_TRACE_CONFIG);
  builder.startRoot('analysis', {});
  try {
    const { toolCalls } = await runToolLoop({
      ...compareLoopOptions({
        client: getModelClient(), endpointModel: 'fake/model', requestSettings: undefined, prompt: 'What did the City Record publish?',
        systemPrompt: inLoop.firstSystemPrompt, configured, inLoop,
      }),
      toolTimeoutMs: loopBound,
      trace: { builder, parentSpanId: builder.rootSpanId, resolveToolSource: inLoop.resolveToolSource },
    });
    builder.endRoot(runRecordAttributes({
      assertedDate: inLoop.assertedDate, mcpServers: [{ url: process.env.SOCRATA_MCP_URL!, name: 'socrata' }],
      sourcesOffered: sourcesShown(inLoop.sourcesOffered, inLoop), ...inLoop.record(),
    }));
    const trace = builder.finalize() as unknown as Json;
    const spans = (trace as unknown as { resourceSpans: Array<{ scopeSpans: Array<{ spans: Array<{ name: string; attributes?: Attr[] }> }> }> })
      .resourceSpans[0].scopeSpans[0].spans.filter((s) => s.name === 'mcp_tool_call');
    const span = Object.fromEntries((spans[1].attributes ?? []).map((a) => [a.key, a.value?.stringValue ?? a.value?.boolValue ?? a.value?.intValue]));
    return { calls: toolCalls, call: toolCalls[1], span, methods: seen.slice(from).map((s) => s.method), trace };
  } finally {
    shortBound = false;
    for (const res of held.splice(0)) res.destroy();
    await new Promise((resolve) => model.server.close(resolve));
    _resetDefaultModelClientForTests();
  }
}

mock.timers.enable({ apis: ['Date'], now: T0 });
let ANSWERED: Run, CLIENT_BOUND: Run, LOOP_BOUND: Run, SLOW_CHECK: Run;
try {
  ANSWERED = await run('nothing');
  CLIENT_BOUND = await run('handshake');
  SLOW_CHECK = await run('list');
  // Last: the loop's bound ends the call while the client's handshake is still in flight, and a later call would join it.
  LOOP_BOUND = await run('handshake', 100);
} finally {
  mock.timers.reset();
}
const recorded = (r: Run) => ({ failed: r.call.failed === true, kind: r.call.failureKind ?? null, spanKind: r.span['error.kind'] ?? null, source: r.span['mcp.source'], pack: String(r.span['mcp.pack_id']).split('@')[0] });

test('premise, the contrast: with nothing stalled, the check passes, the pack\'s call shakes hands again and is sent and answered', () => {
  assert.equal(COMPARE_MCP_TOOL_TIMEOUT_MS, BOUND_MS, 'the bound this file runs short is not the loop\'s');
  assert.deepEqual(ANSWERED.methods, ['tools/list', 'initialize', 'notifications/initialized', 'tools/call']);
  assert.deepEqual(recorded(ANSWERED), { failed: false, kind: null, spanKind: null, source: 'socrata', pack: 'nyc-record' });
});

for (const [name, r] of [['the client\'s own bound', CLIENT_BOUND], ['the loop\'s bound on the call', LOOP_BOUND]] as const) {
  test(`a pack call whose base check passed and whose own handshake stalls, ended by ${name}: recorded timeout, and the server received no tools/call`, () => {
    assert.deepEqual(r.methods, ['tools/list', 'initialize'], 'not the check\'s list, then one handshake, and nothing after it');
    assert.deepEqual(recorded(r), { failed: true, kind: 'timeout', spanKind: 'timeout', source: 'socrata', pack: 'nyc-record' });
  });
}

test('a base check whose list stalls: recorded unavailable, never timeout, and the server received no tools/call', () => {
  assert.deepEqual(SLOW_CHECK.methods, ['tools/list']);
  assert.deepEqual(recorded(SLOW_CHECK), { failed: true, kind: 'unavailable', spanKind: 'unavailable', source: 'socrata', pack: 'nyc-record' });
});

// --- What the run's own view and its record's page say of the base -----------------------------------------------------------

/** The lines for the sources enabled at the start, shown and not loaded: the run's own view, then the record's page. */
function shownNotLoaded(r: Run): Array<string[] | undefined> {
  const { pkg } = buildEvidencePackage({
    trace: r.trace, prompt: 'What did the City Record publish?', output: 'An answer.', toolCalls: r.calls as never, model: 'vendor/model-fixture-1',
    tokenUsage: { promptTokens: 10, completionTokens: 5 }, promptVisibility: 'full_text', title: 'City Record', summary: 'City Record.',
    type: 'content/analysis/v1', captureMethod: 'chat-flow-stream', contentProfile: 'datHere', signer: REFERENCE_SIGNER_IDENTITY as never, producerProfile: producerProfileOfRun(r.trace)!,
    extensions: { 'org.civicaitools.notebook': { nbformat: 4, nbformat_minor: 5, cells: [], metadata: {} } },
  });
  return [chooserFromTrace(r.trace)!, chooserFromPackage(JSON.parse(JSON.stringify(pkg)))].map((chooser) => chooserLines(chooser).find((line) => line.text === 'Shown to the AI, not loaded:')?.items?.filter((item) => item.includes(' — Enabled when ')));
}
const LISTED = 'Listed by what chose the first list, with no first step narrowing it.';
/** Data Commons, enabled too, is the source no pack used. */
const both = (socrata: string) => {
  const items = [`Socrata — ${socrata} ${LISTED}`, `Data Commons — Enabled when this question was sent, but not used. ${LISTED}`];
  return [items, items];
};

test('the base\'s line after a stalled handshake, and after a base check that stalled: enabled, but not loaded', () => {
  for (const r of [CLIENT_BOUND, LOOP_BOUND, SLOW_CHECK]) assert.deepEqual(shownNotLoaded(r), both('Enabled when this question was sent, but not loaded.'));
});

test('the base\'s line after the same call was answered: a loaded source\'s requests went through its server', () => {
  assert.deepEqual(shownNotLoaded(ANSWERED), both('Enabled when this question was sent. Not loaded, but requests to a loaded source went through its server.'));
});
