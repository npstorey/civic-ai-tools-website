// S6 B3, F-T1 (npstorey/civic-ai-tools#346; the seat's ruling 2 on leg 2): a run dispatches only to the sources its
// tools offer.
//
// THE REQUIREMENT. The tools a run offers the model say which sources it may call. The dispatch of each call, the
// source its span names and the pack it is decided as are read over the same sources, so a call to a tool the run did
// not offer is refused before any request, whatever the reader's selection holds.
//
// WHAT IS DRIVEN, all-sources (no `SOURCE_ROUTING`), at the hundred (the app's loaded inventory, no seam opened):
//   - `/api/compare-stream`'s real `POST` and `/api/query-notebook`'s real `POST`, each with its real stream, the real
//     streaming loop against a scripted model, and the real MCP client against a loopback base that counts every
//     request;
//   - `compareLoopOptions` (the loop `/api/compare` runs) and `replayLoopOptions` (the loop a replay runs), each through
//     the real `runToolLoop` with its default transport, the real MCP client, against the same base. A replay is driven
//     twice: with no stated set (the full vocabulary) and narrowed to a selection that names a pack outside the eight.
// The reader has City Record and HealthData.gov On and every other source Off. The run's tools are City Record's
// (the all-sources tools are the eight's, B2-4). In one turn the model calls City Record's `get_data` on its own
// dataset, and HealthData.gov's `get_data`, which no tool of the run offers.
//
// SHAPED TO FAIL. The offered call is on City Record's own dataset and portal, so the base answers it and the run is
// shown to dispatch at all: a green cannot come from a run that sent nothing. The other call is on a pack nothing else
// in the run touches, on a dataset no other call names, and the base answers every call it receives, so a dispatch
// that read the reader's selection rather than the tools sends it, and the base counts a second `tools/call` with
// `portal: healthdata.gov`.
//
// STUBS: `next/headers`, `next-auth`, `@/lib/auth`, `@/lib/rate-limit`, `@/lib/sandbox`. No network: every address is
// loopback and every key a placeholder.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import * as nodeModule from 'node:module';
import type { AddressInfo } from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';

interface ResolveResult { url: string; format?: string | null; shortCircuit?: boolean }
interface LoadResult { format: string; source?: string; shortCircuit?: boolean }
type NextResolve = (specifier: string, context?: unknown) => ResolveResult;
type NextLoad = (url: string, context?: unknown) => LoadResult;
const { registerHooks } = nodeModule as unknown as {
  registerHooks(hooks: {
    resolve?: (specifier: string, context: unknown, nextResolve: NextResolve) => ResolveResult;
    load?: (url: string, context: unknown, nextLoad: NextLoad) => LoadResult;
  }): void;
};

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, '..', '..');

// --- Module hooks -------------------------------------------------------------

const STUB_PREFIX = 'file:///s6-b3-ft1-stub/';
const STUB_SOURCE: Record<string, string> = {
  'next/headers': `export async function headers() { return new Headers({ 'x-forwarded-for': '203.0.113.71' }); }`,
  'next-auth': `export async function getServerSession() { return { user: { id: 'fixture-account' } }; }`,
  '@/lib/auth': `export const authOptions = {};`,
  '@/lib/rate-limit': `
    export async function checkRateLimit() { return { remaining: 99, limit: 100, resetAt: 0 }; }
    export function isRateLimited() { return false; }
    export async function incrementRateLimit() {}
    export async function consumeRateLimit(...a) { const info = await checkRateLimit(...a); await incrementRateLimit(...a); return info; }
    export function getMissingRateLimitSecretError() { return null; }`,
  '@/lib/sandbox': `
    export class NotebookExecutionError extends Error {}
    export async function executeNotebook(notebook) {
      return { notebook, sandboxId: 'fixture-sandbox', executionDuration_ms: 1, pythonVersion: '3.13.0', libraries: {} };
    }`,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.prototype.hasOwnProperty.call(STUB_SOURCE, specifier)) {
      return { url: `${STUB_PREFIX}${encodeURIComponent(specifier)}.mjs`, format: 'module', shortCircuit: true };
    }
    if (specifier === 'next/server') return nextResolve('next/server.js', context);
    if (specifier.startsWith('@/')) {
      const base = path.join(SRC, specifier.slice(2));
      for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        try {
          if (fs.statSync(candidate).isFile()) return { url: pathToFileURL(candidate).href, shortCircuit: true };
        } catch { /* next candidate */ }
      }
      throw new Error(`s6-b3 F-T1 test hook: cannot resolve ${specifier}`);
    }
    const parent = (context as { parentURL?: string }).parentURL;
    if (specifier.startsWith('.') && !path.extname(specifier) && parent?.startsWith('file:')) {
      const base = path.resolve(path.dirname(fileURLToPath(parent)), specifier);
      for (const candidate of [`${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        if (fs.existsSync(candidate)) return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
  load(loadUrl, context, nextLoad) {
    if (loadUrl.startsWith(STUB_PREFIX)) {
      const key = decodeURIComponent(loadUrl.slice(STUB_PREFIX.length).replace(/\.mjs$/, ''));
      return { format: 'module', source: STUB_SOURCE[key], shortCircuit: true };
    }
    return nextLoad(loadUrl, context);
  },
});

// --- The loopback base ------------------------------------------------------------

interface Received { path: string; method: string; tool?: string; args?: Record<string, unknown> }
const RECEIVED: Received[] = [];
// The base answers its list as the Socrata server at its pinned release does, so a pack's base check can match.
const GR = JSON.parse(fs.readFileSync(path.join(SRC, 'lib/mcp/fixtures/socrata-tools-at-gr.json'), 'utf8')) as { serverInfo: { name: string; version: string }; tools: unknown[] };

const mcp = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const msg = body ? (JSON.parse(body) as { id?: unknown; method?: string; params?: { name?: string; arguments?: Record<string, unknown> } }) : {};
  const p = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
  RECEIVED.push({ path: p, method: msg.method ?? '', ...(msg.method === 'tools/call' ? { tool: msg.params?.name, args: msg.params?.arguments } : {}) });
  if (msg.id === undefined) { res.writeHead(202); res.end(); return; }
  const reply = (payload: Record<string, unknown>) => JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...payload });
  if (msg.method === 'initialize') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(reply({ result: { protocolVersion: '2024-11-05', capabilities: { tools: {}, prompts: {} }, serverInfo: GR.serverInfo } }));
    return;
  }
  if (msg.method === 'tools/list') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(reply({ result: { tools: p.startsWith('/socrata/') ? GR.tools : [] } }));
    return;
  }
  if (msg.method === 'prompts/get') {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`event: message\ndata: ${reply({ result: { messages: [{ content: { type: 'text', text: 'Fixture skill guidance.' } }] } })}\n\n`);
    return;
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.end(`event: message\ndata: ${reply({ result: { content: [{ type: 'text', text: JSON.stringify({ data: [{ value: 3 }], total_rows: 1 }) }], isError: false } })}\n\n`);
});
await new Promise<void>((resolve) => mcp.listen(0, '127.0.0.1', () => resolve()));
mcp.unref();
const MCP_ORIGIN = `http://127.0.0.1:${(mcp.address() as AddressInfo).port}`;

for (const name of [
  'BOSTON_OPENCONTEXT_MCP_URL', 'CKAN_MCP_URL', 'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'DATA_COMMONS_API_KEY',
  'MODEL_API_KIND', 'MODEL_API_AUTH', 'MODEL_API_VERSION', 'MODEL_CATALOG', 'MODEL_CATALOG_PATH', 'OPENROUTER_API_KEY',
  'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL', 'EXECUTOR_DRIVER', 'SOURCE_ROUTING',
]) delete process.env[name];
process.env.MODEL_API_KEY = 'placeholder-model-key-s6-b3-ft1';
process.env.SOCRATA_MCP_URL = `${MCP_ORIGIN}/socrata/mcp`;
process.env.DATA_COMMONS_MCP_URL = `${MCP_ORIGIN}/dc/mcp`;

const inventory = await import('../../lib/mcp/inventory.ts');
const { consentCookieForTests } = await import('../../lib/sources/consent-cookie-for-tests.ts');
const { buildFlowsStatementFor } = await import('../../lib/flows/statement.ts');
const { startScriptedModelServer } = await import('../../lib/model-loop/test-harness.ts');
const { _resetDefaultModelClientForTests, createModelClient } = await import('../../lib/model-client.ts');
const { getDefaultModel } = await import('@/lib/model-resolver');
const { readMcpEnvFromProcess } = await import('../../lib/mcp/registry.ts');
const { runToolLoop } = await import('../../lib/model-loop/run-tool-loop.ts');
const { compareLoopOptions } = await import('../../lib/model-loop/compare-loop.ts');
const { replayLoopOptions } = await import('../../lib/model-loop/replay-loop.ts');
const compareRoute = (await import('./compare-stream/route.ts')) as { POST: (request: Request) => Promise<Response> };
const notebookRoute = (await import('./query-notebook/route.ts')) as { POST: (request: Request) => Promise<Response> };

const HEALTH = inventory.loadedInventory().admitted.find((entry) => entry.sourceId === 'healthdata-gov');
const RECORD = inventory.loadedInventory().admitted.find((entry) => entry.sourceId === 'nyc-record');

// --- The drives ------------------------------------------------------------------------

interface OtlpSpan { name?: string; attributes?: Array<{ key: string; value: { stringValue?: string; boolValue?: boolean } }> }

function spansOf(trace: unknown): OtlpSpan[] {
  const spans: OtlpSpan[] = [];
  const t = (trace ?? {}) as { resourceSpans?: Array<{ scopeSpans?: Array<{ spans?: OtlpSpan[] }> }> };
  for (const rs of t.resourceSpans ?? []) for (const ss of rs.scopeSpans ?? []) spans.push(...(ss.spans ?? []));
  return spans;
}

const RECORD_ARGS = { type: 'query', dataset_id: 'dg92-zbpx', query: 'SELECT * LIMIT 1' };
const HEALTH_ARGS = { type: 'query', dataset_id: 'qqhh-1234', query: 'SELECT count(*)' };
const SCRIPT = [
  { toolCalls: [
    { id: 'c1', name: 'nyc_record__get_data', args: RECORD_ARGS },
    { id: 'c2', name: 'healthdata_gov__get_data', args: HEALTH_ARGS },
  ] },
  { content: 'One figure was retrieved.' },
];
const READER_ON = ['nyc-record', 'healthdata-gov'];
/** The reader's cookie against the statement in force now: the model's endpoint is part of it, so it is built after
 *  the endpoint is set. */
function readerCookie(): string {
  const statement = buildFlowsStatementFor(null);
  const states = Object.fromEntries(statement.sources.map((s) => [s.sourceId, READER_ON.includes(s.sourceId) ? 'on' : 'off'])) as Record<string, 'on' | 'off'>;
  return consentCookieForTests(states, statement);
}
const QUERY = 'What public hearings and hospital counts are there this week?';

interface Drive {
  toolCalls: Received[];
  offered: string[][];
  spans: OtlpSpan[] | null;
  calls: Array<{ name: string; failed?: boolean }>;
  /** The route's error events, for a premise that fails. */
  errors: unknown[];
}

async function drain(response: Response): Promise<string> {
  const deadline = new Promise<string>((_, reject) => setTimeout(() => reject(new Error('the response stream did not close within 20 s')), 20_000).unref());
  return Promise.race([response.text(), deadline]);
}

const offeredIn = (request: Record<string, unknown>) => ((request.tools ?? []) as Array<{ function?: { name?: string } }>).map((t) => String(t.function?.name));

async function driveRoute(route: { POST: (request: Request) => Promise<Response> }, url: string, body: Record<string, unknown>, traceOf: (events: Record<string, unknown>[]) => unknown): Promise<Drive> {
  const scripted = await startScriptedModelServer(SCRIPT);
  process.env.MODEL_API_BASE_URL = scripted.url;
  _resetDefaultModelClientForTests();
  const before = RECEIVED.length;
  try {
    const response = await route.POST(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json', cookie: readerCookie() }, body: JSON.stringify(body) }));
    const text = await drain(response);
    const events = text.split('\n').filter((line) => line.startsWith('data: ')).map((line) => JSON.parse(line.slice('data: '.length)) as Record<string, unknown>);
    const spans = spansOf(traceOf(events));
    return {
      toolCalls: RECEIVED.slice(before).filter((r) => r.method === 'tools/call'),
      offered: scripted.requests.map(offeredIn),
      spans,
      calls: spans.filter((s) => s.name === 'mcp_tool_call').map((s) => ({
        name: String(s.attributes?.find((a) => a.key === 'tool.name')?.value.stringValue),
        failed: s.attributes?.find((a) => a.key === 'error')?.value.boolValue === true,
      })),
      errors: [response.status, ...events.filter((e) => e.type === 'error')],
    };
  } finally {
    _resetDefaultModelClientForTests();
    await new Promise<void>((resolve) => scripted.server.close(() => resolve()));
  }
}

async function driveFactory(build: (client: ReturnType<typeof createModelClient>) => Parameters<typeof runToolLoop>[0]): Promise<Drive> {
  const scripted = await startScriptedModelServer(SCRIPT);
  process.env.MODEL_API_BASE_URL = scripted.url;
  const before = RECEIVED.length;
  try {
    const result = await runToolLoop(build(createModelClient({ apiKey: 'placeholder-model-key-s6-b3-ft1' })));
    return {
      toolCalls: RECEIVED.slice(before).filter((r) => r.method === 'tools/call'),
      offered: scripted.requests.map(offeredIn),
      spans: null,
      calls: result.toolCalls.map((call) => ({ name: call.name, failed: call.failed })),
      errors: [],
    };
  } finally {
    await new Promise<void>((resolve) => scripted.server.close(() => resolve()));
  }
}

const MODEL_ID = getDefaultModel().id;
const configured = readMcpEnvFromProcess();
const DRIVES: Array<[string, Drive]> = [
  ['/api/compare-stream', await driveRoute(compareRoute, 'http://localhost/api/compare-stream', { query: QUERY, model: MODEL_ID, mcpOnly: true }, (events) => events.find((e) => e.type === 'trace')?.data)],
  ['/api/query-notebook', await driveRoute(notebookRoute, 'http://localhost/api/query-notebook', { query: QUERY }, (events) => events.find((e) => e.type === 'publish_inputs')?.trace)],
  ['compareLoopOptions (/api/compare)', await driveFactory((client) => compareLoopOptions({
    client, endpointModel: 'fake/model', requestSettings: undefined, prompt: QUERY, systemPrompt: 'Fixture system prompt.', configured, selection: READER_ON,
  }))],
  ['replayLoopOptions, no stated set', await driveFactory((client) => replayLoopOptions({
    client, endpointModel: 'fake/model', requestSettings: undefined, prompt: QUERY, systemPrompt: 'Fixture system prompt.', configured,
  }))],
  ['replayLoopOptions, narrowed to City Record and HealthData.gov', await driveFactory((client) => replayLoopOptions({
    client, endpointModel: 'fake/model', requestSettings: undefined, prompt: QUERY, systemPrompt: 'Fixture system prompt.', configured, selection: READER_ON,
  }))],
];

const attr = (span: OtlpSpan | undefined, key: string) => span?.attributes?.find((a) => a.key === key)?.value;

test('F-T1 premise: the app is at the hundred, and HealthData.gov is a Socrata pack outside the eight', () => {
  assert.equal(inventory.loadedInventory().admitted.length, 103);
  assert.equal(HEALTH?.base, 'socrata');
  assert.equal(RECORD?.base, 'socrata');
});

for (const [label, run] of DRIVES) {
  test(`F-T1 premise (${label}): the run ran all-sources, offered City Record's get_data and not HealthData.gov's, and the model made both calls`, () => {
    const everOffered = run.offered.flat();
    assert.ok(run.offered.length >= 2, `${label}: the model was asked ${run.offered.length} time(s); ${JSON.stringify(run.errors)}`);
    assert.ok(!run.offered[0].includes('load_source'), `${label}: the run did not run all-sources`);
    assert.ok(everOffered.includes('nyc_record__get_data'), `${label}: City Record's get_data was not offered; offered ${JSON.stringify([...new Set(everOffered)])}`);
    assert.ok(!everOffered.includes('healthdata_gov__get_data'), `${label}: HealthData.gov's get_data was offered`);
    assert.deepEqual(run.calls.map((c) => c.name).sort(), ['healthdata_gov__get_data', 'nyc_record__get_data'], `${label}: the calls recorded`);
    if (run.spans !== null) assert.ok(run.spans.length > 0, `${label}: the route emitted no trace`);
  });

  test(`F-T1 (${label}): the offered call reaches the base, and the call to a tool the run did not offer reaches nothing`, () => {
    assert.deepEqual(
      run.toolCalls.map((r) => [r.path, r.tool, r.args?.dataset_id, r.args?.portal]),
      [['/socrata/mcp', 'get_data', 'dg92-zbpx', 'data.cityofnewyork.us']],
      `${label}: the base received ${JSON.stringify(run.toolCalls)}`,
    );
  });

  test(`F-T1 (${label}): the call to a tool the run did not offer is recorded failed; the offered one is not`, () => {
    assert.equal(run.calls.find((c) => c.name === 'healthdata_gov__get_data')?.failed, true, `${label}: ${JSON.stringify(run.calls)}`);
    assert.notEqual(run.calls.find((c) => c.name === 'nyc_record__get_data')?.failed, true, `${label}: ${JSON.stringify(run.calls)}`);
  });

  if (run.spans !== null) {
    const spans = run.spans;
    // A refused name is recorded with the pack its name states (`namedPack`, run-tool-loop.ts), so the refused span's
    // `mcp.pack_id` is not asserted here: what marks the refusal is that no source took it and the error says why.
    test(`F-T1 (${label}): the refused call's span names no source and is refused not-offered; the offered call's names City Record`, () => {
      const call = (tool: string) => spans.find((s) => s.name === 'mcp_tool_call' && attr(s, 'tool.name')?.stringValue === tool);
      const health = call('healthdata_gov__get_data');
      assert.equal(attr(health, 'mcp.source')?.stringValue, 'unknown', `${label}: ${JSON.stringify(health?.attributes)}`);
      assert.equal(attr(health, 'error.kind')?.stringValue, 'not_offered', `${label}: ${JSON.stringify(health?.attributes)}`);
      const record = call('nyc_record__get_data');
      assert.equal(attr(record, 'mcp.pack_id')?.stringValue, RECORD!.id);
      assert.equal(attr(record, 'mcp.source')?.stringValue, 'socrata');
    });

    // The seat's ruling A on leg 3a: the record states the sources the run's tools offered. The reader has
    // HealthData.gov On and the run's tools carry City Record's only, so a record built over the reader's selection
    // states HealthData.gov offered (and a record built over the loaded inventory names it at all), while its tools
    // never offered it.
    test(`ruling A (${label}): the record's sourcesOffered states the sources the run's tools offered, and no other`, () => {
      const root = spans.find((s) => attr(s, 'analysis.sources_offered') !== undefined);
      const stated = JSON.parse(String(attr(root, 'analysis.sources_offered')?.stringValue ?? '[]')) as Array<{ sourceId: string; reason: string }>;
      const offered = stated.filter((entry) => entry.reason === 'configured' || entry.reason === 'selected').map((entry) => entry.sourceId);
      assert.deepEqual(offered, ['nyc-record'], `${label}: the record states offered ${JSON.stringify(offered)}; its tools offered City Record's only`);
      assert.ok(!stated.some((entry) => entry.sourceId === 'healthdata-gov'), `${label}: the record names HealthData.gov, which its tools never carried: ${JSON.stringify(stated.find((entry) => entry.sourceId === 'healthdata-gov'))}`);
    });
  }
}
