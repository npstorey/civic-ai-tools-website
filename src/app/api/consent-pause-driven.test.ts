// #644 W2 — the pause at the routes: who may hold, what the wire carries, and
// what the record does not.
//
// WHAT IS DRIVEN. The REAL `/api/compare-stream`, `/api/query-notebook`,
// `/api/compare` and `/api/sources/consent/decision` handlers, the real
// prompt composer, MCP client, loop core, trace builder and packager, as
// `in-loop-routing-driven.test.ts` drives them, with `SOURCE_ROUTING=in-loop`.
// The model is a loopback server; the three sources are one loopback MCP
// server on three paths. STUBS: `next/headers`, `next-auth` and `@/lib/auth`
// (a signed-in session with a `dbId`, so the consent is the row); the consent
// row store (in memory, by specifier and by its resolved path, since
// `decision.ts` imports it relatively); `@/lib/sandbox` (the notebook runs
// nowhere); `@vercel/kv` (the fake store of `decision-store-for-tests.ts`,
// which the rate limiter and the pause both reach, so no request leaves).
//
// Criterion 1, its two route legs: the JSON compare route records `declined`
// with no event and no hold; replay passes no hold, and a replayed load emits
// no `consent_pause`.
//
// The wire (step 3): `compare-stream` carries `consent_pause` as a progress
// event with no iteration and the pause's fields; `query-notebook` forwards
// it as a `phase_a_progress` line with the same fields. A decision posted to
// the decision route with the event's key ends the hold within one poll.
//
// Criterion 7, the byte census, on a held run decided Allow, driven and
// packaged: its trace and its package contain none of the key, the raw
// `dbId`, its reader code, or the decision token as stored; the token is
// matched against an unheld control run, because a bare "allow" can appear
// in model text. The load span carries the base's five attributes. The census
// is shown catching a planted key in the trace and the package first.
//
// R9 P1 (#669 D2, the seat's note 1): the wire's pause also carries
// `entryExpiresAt`, and the census above is re-run over a payload that has it.
// (#668, note 3), measured first and then built: a reader who drops the
// stream mid-hold (the request's signal aborted, or the response body
// cancelled, each on its own) ends the hold `no-answer` at the next poll; an
// Allow posted afterwards finds the entry (200, left for the reader's card)
// and the run does not go on to the source.
//
// No live endpoint, no credential: every key is a placeholder and every
// address is loopback.
//
// Run with: npm test

import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import * as nodeModule from 'node:module';
import type { AddressInfo } from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FAKE_VERCEL_KV_MODULE, FakeDecisionKv } from '../../lib/sources/decision-store-for-tests.ts';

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

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Json = Record<string, unknown>;

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, '..', '..');
const CONSENT_STORE_FILE = path.join(SRC, 'lib', 'sources', 'consent-store.ts');

const QUESTION = 'How many service requests did Boston record in 2025?';
const ANSWER = 'One figure was retrieved.';
const DB_ID = '5ca1ab1e-0000-4000-8000-00000000f00d';

// --- The outbound recorder: loopback only -------------------------------------------

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  if (url.hostname !== '127.0.0.1') throw new TypeError('fetch failed');
  return realFetch(input, init);
}) as typeof fetch;

// --- Module hooks ----------------------------------------------------------------------

interface Row { userId: string; states: Record<string, { state: string; since: string }>; flowsHash: string; flowsStatement: unknown; consentedAt: Date; updatedAt: Date }
interface Globals { __w2Routes: { session: unknown; rows: Map<string, Row> }; __w2DecisionKv: FakeDecisionKv }
const globals = globalThis as unknown as Globals;
globals.__w2Routes = { session: { user: { id: 'gh-fixture-w2', dbId: DB_ID } }, rows: new Map() };
const kv = new FakeDecisionKv();
globals.__w2DecisionKv = kv;

const STUB_PREFIX = 'file:///civic-r8-w2-routes-stub/';
const DRIVER_URL = pathToFileURL(path.join(SRC, 'lib/sandbox/driver.ts')).href;
const CONSENT_STORE_STUB = `
  const rows = () => globalThis.__w2Routes.rows;
  export async function readConsentRow(userId) { return rows().get(userId) ?? null; }
  export async function writeConsentRow(userId, row) {
    const prior = rows().get(userId);
    const now = row.now ?? new Date();
    rows().set(userId, { userId, states: row.states, flowsHash: row.flowsHash, flowsStatement: row.flowsStatement, consentedAt: prior?.consentedAt ?? now, updatedAt: now });
  }
  export async function deleteConsentRow(userId) { rows().delete(userId); }`;
const STUB_SOURCE: Record<string, string> = {
  'next/headers': `export async function headers() { return new Headers({ 'x-forwarded-for': '203.0.113.77' }); }`,
  'next-auth': `export async function getServerSession() { return globalThis.__w2Routes.session; }`,
  '@/lib/auth': `export const authOptions = {};`,
  '@vercel/kv': FAKE_VERCEL_KV_MODULE,
  '@/lib/sources/consent-store': CONSENT_STORE_STUB,
  '@/lib/sandbox': `
     import { NotebookExecutionError } from ${JSON.stringify(DRIVER_URL)};
     export { NotebookExecutionError };
     export async function executeNotebook(notebook) {
       return { notebook, sandboxId: 'fixture-sandbox', executionDuration_ms: 1, pythonVersion: '3.13.0', libraries: {} };
     }`,
};
const stub = (key: string): ResolveResult => ({ url: `${STUB_PREFIX}${encodeURIComponent(key)}.mjs`, format: 'module', shortCircuit: true });

function firstFile(base: string): string | null {
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch { /* next candidate */ }
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.prototype.hasOwnProperty.call(STUB_SOURCE, specifier)) return stub(specifier);
    if (specifier === 'next/server') return nextResolve('next/server.js', context);
    let file: string | null = null;
    if (specifier.startsWith('@/')) {
      file = firstFile(path.join(SRC, specifier.slice(2)));
      if (file === null) throw new Error(`R8 W2 test hook: cannot resolve ${specifier}`);
    } else {
      const parent = (context as { parentURL?: string }).parentURL;
      if (specifier.startsWith('.') && parent?.startsWith('file:') && !parent.startsWith(STUB_PREFIX)) {
        file = firstFile(path.resolve(path.dirname(fileURLToPath(parent)), specifier));
      }
    }
    if (file === CONSENT_STORE_FILE) return stub('@/lib/sources/consent-store');
    if (file !== null) return { url: pathToFileURL(file).href, shortCircuit: true };
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith(STUB_PREFIX)) {
      const key = decodeURIComponent(url.slice(STUB_PREFIX.length).replace(/\.mjs$/, ''));
      return { format: 'module', source: STUB_SOURCE[key], shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

// --- The loopback MCP sources ------------------------------------------------------------

const ONE_ROW = JSON.stringify({ data: [{ count: '77' }], total_rows: 1 });
const SOCRATA_AT_GR = JSON.parse(fs.readFileSync(path.join(SRC, 'lib', 'mcp', 'fixtures', 'socrata-tools-at-gr.json'), 'utf8')) as { serverInfo: { name: string; version: string }; tools: unknown[] };
/** Every request the sources were sent, as `<path> <method>` (R9 P1's dropped-stream legs count them). */
const MCP_CALLS: string[] = [];
/** Every tool call the sources were sent, with its arguments (GR1-B part 2 reads which dataset each one named). */
const MCP_TOOL_CALLS: Array<{ path: string; name: unknown; arguments: Json }> = [];
const mcp = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const msg = body ? (JSON.parse(body) as { id?: unknown; method?: string; params?: { name?: unknown; arguments?: Json } }) : {};
  MCP_CALLS.push(`${req.url ?? ''} ${msg.method ?? ''}`);
  if (msg.method === 'tools/call') MCP_TOOL_CALLS.push({ path: req.url ?? '', name: msg.params?.name, arguments: msg.params?.arguments ?? {} });
  if (msg.id === undefined) { res.writeHead(202); res.end(); return; }
  const reply = (payload: Record<string, unknown>) => JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...payload });
  if (msg.method === 'initialize') {
    res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'civic-r8-w2' });
    // Socrata reports the server and lists the tools it did at the GR read, so a pack's base check finds its pin, as
    // `in-loop-routing-driven.test.ts` serves them (GR1-B part 2, flag 1).
    const serverInfo = (req.url ?? '').startsWith('/socrata/') ? SOCRATA_AT_GR.serverInfo : { name: 'civic-r8-w2-fixture', version: '0' };
    res.end(reply({ result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo } }));
    return;
  }
  if (msg.method === 'tools/list') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(reply({ result: { tools: (req.url ?? '').startsWith('/socrata/') ? SOCRATA_AT_GR.tools : [] } }));
    return;
  }
  if (msg.method === 'prompts/get') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(reply({ error: { code: -32603, message: 'fixture: no skill guidance here' } }));
    return;
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.end(`event: message\ndata: ${reply({ result: { content: [{ type: 'text', text: ONE_ROW }] } })}\n\n`);
});
await new Promise<void>((resolve) => mcp.listen(0, '127.0.0.1', () => resolve()));
mcp.unref();
const MCP_ORIGIN = `http://127.0.0.1:${(mcp.address() as AddressInfo).port}`;

// --- The loopback model: load Boston, then use it if it was loaded, then answer ---------

type Call = { id: string; type: 'function'; function: { name: string; arguments: string } };
const call = (id: string, name: string, args: Record<string, unknown>): Call => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });

/** A test's own tool turns, by assistant turn (S4 W2b fix round 2); null, the turns below. */
let SCRIPT: Array<Call[] | null> | null = null;

function turnFor(body: Json): Call[] | null {
  const tools = ((body.tools ?? []) as Array<{ function: { name: string } }>).map((t) => t.function.name);
  if (tools.length === 0) return null;
  const assistantTurns = ((body.messages ?? []) as Array<{ role?: string }>).filter((m) => m.role === 'assistant').length;
  if (SCRIPT) return SCRIPT[assistantTurns] ?? null;
  if (assistantTurns === 0) return [call('call-load-boston', 'load_source', { alias: 'boston_opencontext' })];
  if (assistantTurns === 1 && tools.includes('boston_opencontext__ckan__query_data')) return [call('call-boston', 'boston_opencontext__ckan__query_data', { resource_id: 'r-1', limit: 1 })];
  return null;
}

/** How many requests the model endpoint was sent. */
let MODEL_REQUESTS = 0;
/** The messages of each request the model endpoint was sent (GR1-B part 2 reads what the model was told). */
const MODEL_MESSAGES: Array<Array<{ role?: string; tool_call_id?: string; content?: unknown }>> = [];
const model = http.createServer((req, res) => {
  MODEL_REQUESTS += 1;
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Json;
    MODEL_MESSAGES.push((body.messages ?? []) as Array<{ role?: string; tool_call_id?: string; content?: unknown }>);
    const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
    if (body.stream === true) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const frame = (payload: Json) => `data: ${JSON.stringify({ id: 'chatcmpl-r8-w2', object: 'chat.completion.chunk', created: 1, model: 'fake/model', ...payload })}\n\n`;
      res.write(frame({ choices: [{ index: 0, delta: { content: ANSWER }, finish_reason: null }] }));
      res.write(frame({ choices: [], usage }));
      res.end('data: [DONE]\n\n');
      return;
    }
    const toolCalls = turnFor(body);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      id: 'chatcmpl-r8-w2', object: 'chat.completion', created: 1, model: 'fake/model',
      choices: [{ index: 0, message: { role: 'assistant', content: toolCalls ? null : ANSWER, ...(toolCalls ? { tool_calls: toolCalls } : {}) }, finish_reason: toolCalls ? 'tool_calls' : 'stop' }],
      usage,
    }));
  });
});
await new Promise<void>((resolve) => model.listen(0, '127.0.0.1', () => resolve()));
model.unref();
const MODEL_ORIGIN = `http://127.0.0.1:${(model.address() as AddressInfo).port}`;

// --- Environment, before any app module loads -----------------------------------------------

for (const name of [
  'DATA_COMMONS_API_KEY', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL', 'MODEL_API_KEY', 'OPENAI_API_KEY',
  'MODEL_API_KIND', 'MODEL_API_AUTH', 'EXECUTOR_DRIVER', 'NYC_CHARTER_HOSTING', 'SOURCE_ROUTING', 'APP_HOST', 'NEXTAUTH_URL',
]) delete process.env[name];
process.env.RATE_LIMIT_SECRET = 'fixture-w2-secret';
// This file drives more than 25 runs as one signed-in reader (GR1-B part 2 added the last): the limit is raised here so
// a later test is not refused by the count of the earlier ones.
process.env.AUTHENTICATED_RATE_LIMIT = '200';
process.env.KV_REST_API_URL = 'https://kv.fixture.example';
process.env.KV_REST_API_TOKEN = 'fixture-kv-token';
process.env.SOCRATA_MCP_URL = `${MCP_ORIGIN}/socrata/mcp`;
process.env.DATA_COMMONS_MCP_URL = `${MCP_ORIGIN}/dc/mcp`;
process.env.BOSTON_OPENCONTEXT_MCP_URL = `${MCP_ORIGIN}/boston/mcp`;
process.env.OPENROUTER_API_KEY = 'placeholder-model-key-r8-w2';
process.env.MODEL_API_BASE_URL = `${MODEL_ORIGIN}/v1`;
process.env.MODEL_CATALOG = JSON.stringify([
  { id: 'fixture-fast', name: 'Fixture Model', provider: 'Example Provider', supports_tools: true, endpointModel: 'example-fixture-deployment', model: 'vendor/model-fixture-1', default: true, evaluator: 1 },
]);
const { REFERENCE_IDENTITY_ENV } = await import('../../lib/evidence/reference-identity-fixture.ts');
for (const [name, value] of Object.entries(REFERENCE_IDENTITY_ENV)) process.env[name] ??= value;
process.env.PUBLISHER_KEY_ID = 'platform:test-suite-kid';

const { _resetDefaultModelClientForTests } = await import('../../lib/model-client.ts');
_resetDefaultModelClientForTests();
const { buildFlowsStatement, statementHash } = (await import('../../lib/flows/statement.ts')) as Mod;
const { buildEvidencePackage } = await import('../../lib/evidence/packager.ts');
const compareStreamRoute = (await import('./compare-stream/route.ts')) as Mod;
const notebookRoute = (await import('./query-notebook/route.ts')) as Mod;
const compareRoute = (await import('./compare/route.ts')) as Mod;
const { replayLoopOptionsForPackage } = await import('../../lib/model-loop/replay-loop.ts');
const { runToolLoop } = await import('../../lib/model-loop/run-tool-loop.ts');
const { createModelClient } = await import('../../lib/model-client.ts');
const { generateNotebook } = await import('../../lib/notebook.ts');
const { getInstanceAttribution } = await import('../../lib/site-config.ts');
const streaming = (await import('../../lib/streaming.ts')) as Mod;
const { whereItWentFromSpans } = await import('../../lib/flows/where-it-went.ts');

/** What W2 adds (specifiers typed `string`, so the red commit type-checks). */
const DECISION_ROUTE: string = pathToFileURL(path.join(HERE, 'sources', 'consent', 'decision', 'route.ts')).href;
const DECISION: string = pathToFileURL(path.join(SRC, 'lib', 'sources', 'decision.ts')).href;
const decisionRoute = (await import(DECISION_ROUTE).catch(() => null)) as Mod | null;
const decision = (await import(DECISION).catch(() => null)) as Mod | null;

// --- The consent in force: the row ------------------------------------------------------

async function setRow(states: Record<string, string>): Promise<void> {
  const statement = await buildFlowsStatement();
  globals.__w2Routes.rows.set(DB_ID, {
    userId: DB_ID,
    states: Object.fromEntries(statement.sources.map((s: { sourceId: string }) => [s.sourceId, { state: states[s.sourceId] ?? 'on', since: '2026-10-21' }])),
    flowsHash: statementHash(statement),
    flowsStatement: statement,
    consentedAt: new Date('2026-10-21T00:00:00Z'),
    updatedAt: new Date('2026-10-21T00:00:00Z'),
  });
}
const BOSTON_ASK_FIRST = { 'boston-opencontext': 'ask-first' };

// --- Driving a streaming route, answering the pause as it arrives --------------------------

interface Drive { events: Json[]; body: string; decided: number[] }

function parse(line: string): Json | null {
  if (!line.startsWith('data: ')) return null;
  try { return JSON.parse(line.slice('data: '.length)) as Json; } catch { return null; }
}

async function postDecision(key: string, choice: 'allow' | 'not-now'): Promise<number> {
  assert.ok(decisionRoute, 'src/app/api/sources/consent/decision/route.ts does not exist');
  const response = await decisionRoute!.POST(new Request('http://localhost/api/sources/consent/decision', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ key, decision: choice }),
  }));
  return response.status;
}

/** Read a stream to its end; on the first event that carries a pause key, decide. */
async function readAnswering(response: Response, choice: 'allow' | 'not-now' | null, pauseOf: (e: Json) => Json | undefined): Promise<Drive> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffered = '';
  let body = '';
  const events: Json[] = [];
  const decided: number[] = [];
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    const text = decoder.decode(value, { stream: true });
    body += text;
    buffered += text;
    const lines = buffered.split('\n');
    buffered = lines.pop() ?? '';
    for (const line of lines) {
      const event = parse(line);
      if (!event) continue;
      events.push(event);
      const pause = pauseOf(event);
      if (pause && choice && typeof pause.key === 'string' && decided.length === 0) decided.push(await postDecision(pause.key, choice));
    }
  }
  return { events, body, decided };
}

const streamBody = { query: QUESTION, model: 'fixture-fast', portal: 'data.example.org', mcpOnly: true };
const request = (route: string, body: unknown) => new Request(`http://localhost${route}`, { method: 'POST', body: JSON.stringify(body) }) as never;
const comparePause = (e: Json) => (e.type === 'progress' && e.phase === 'consent_pause' ? (e.pause as Json) : undefined);
const notebookPause = (e: Json) => (e.type === 'phase_a_progress' && e.phase === 'consent_pause' ? (e.pause as Json) : undefined);

async function driveCompareStream(states: Record<string, string>, choice: 'allow' | 'not-now' | null): Promise<Drive> {
  await setRow(states);
  process.env.SOURCE_ROUTING = 'in-loop';
  try {
    const response = (await compareStreamRoute.POST(request('/api/compare-stream', streamBody))) as Response;
    return await readAnswering(response, choice, comparePause);
  } finally {
    delete process.env.SOURCE_ROUTING;
  }
}

const HELD = await driveCompareStream(BOSTON_ASK_FIRST, 'allow');
const CONTROL = await driveCompareStream({}, null);

// --- Readers -------------------------------------------------------------------------------

type Span = { name: string; parentSpanId?: string; attributes: Array<{ key: string; value: { stringValue?: string; intValue?: string; boolValue?: boolean } }> };
function traceOf(d: Drive): Json {
  const trace = (d.events.find((e) => e.type === 'trace')?.data ?? d.events.find((e) => e.type === 'publish_inputs')?.trace) as Json | undefined;
  assert.ok(trace, `premise — the route emitted no trace:\n${d.body.slice(0, 600)}`);
  return trace!;
}
function spans(trace: Json): Span[] {
  return (trace as { resourceSpans: Array<{ scopeSpans: Array<{ spans: Span[] }> }> }).resourceSpans[0].scopeSpans[0].spans;
}
function loadSpanAttributes(trace: Json): Array<Record<string, unknown>> {
  return spans(trace).filter((s) => s.name === 'mcp_tool_call')
    .map((s) => Object.fromEntries(s.attributes.map((a) => [a.key, a.value.stringValue ?? a.value.intValue ?? a.value.boolValue])))
    .filter((a) => a['tool.operation_type'] === 'load_source');
}
function toolCallsOf(d: Drive): Array<Json> {
  const complete = d.events.find((e) => e.type === 'complete' && e.panel === 'withMcp');
  const called = (complete?.data as { tools_called?: unknown[] } | undefined)?.tools_called;
  assert.ok(Array.isArray(called), 'premise — no completed tool calls');
  return called as Json[];
}
function packageOf(d: Drive) {
  return buildEvidencePackage({
    trace: traceOf(d),
    prompt: QUESTION,
    output: ANSWER,
    toolCalls: toolCallsOf(d) as never,
    model: 'vendor/model-fixture-1',
    tokenUsage: { promptTokens: 10, completionTokens: 5 },
    promptVisibility: 'full_text',
    title: 'Service requests',
    summary: 'Service requests.',
    type: 'content/analysis/v1',
    captureMethod: 'chat-flow-stream',
    contentProfile: 'datHere',
    extensions: { 'org.civicaitools.notebook': { nbformat: 4, nbformat_minor: 5, cells: [], metadata: {} } },
  });
}

/** Every census value found in `text`, by name. */
function censusHits(text: string, values: Record<string, string>): string[] {
  return Object.entries(values).filter(([, value]) => value.length > 0 && text.includes(value)).map(([name]) => name);
}
const count = (text: string, needle: string) => text.split(needle).length - 1;

// --- The wire ------------------------------------------------------------------------------

test('step 3: compare-stream carries consent_pause as a progress event with no iteration and the pause\'s fields', () => {
  const pauses = HELD.events.filter((e) => comparePause(e));
  assert.equal(pauses.length, 1, `the stream carried ${pauses.length} pause events:\n${HELD.body.slice(0, 800)}`);
  const event = pauses[0];
  assert.equal(event.panel, 'withMcp');
  assert.equal(Object.hasOwn(event, 'iteration'), false);
  const pause = event.pause as Json;
  assert.equal(pause.holds, true);
  assert.match(String(pause.key), /^[0-9a-f]{32}$/);
  assert.equal((pause.source as Json).sourceId, 'boston-opencontext');
  assert.ok(typeof event.message === 'string' && (event.message as string).length > 0, 'the pause event carries no reader line');
  assert.ok(!String(event.message).includes(String(pause.key)), 'the reader line carries the key');
  assert.equal(Object.hasOwn(event, 'args'), false, 'the pause event carries args');
  // R9 P1 (note 1): the entry's end, from the hold's own start: the hold's end plus the difference of the two bounds.
  assert.equal(typeof pause.entryExpiresAt, 'string', 'the pause event carries no entryExpiresAt');
  assert.equal(Date.parse(String(pause.entryExpiresAt)) - Date.parse(String(pause.expiresAt)), 540_000, `expiresAt ${String(pause.expiresAt)}, entryExpiresAt ${String(pause.entryExpiresAt)}`);
});

test('step 2: the decision posted with the event\'s key is answered 200, and the load records loaded', () => {
  assert.deepEqual(HELD.decided, [200]);
  assert.deepEqual(loadSpanAttributes(traceOf(HELD)).map((a) => a['tool.load_outcome']), ['loaded']);
  assert.ok(toolCallsOf(HELD).some((c) => c.name === 'boston_opencontext__ckan__query_data'), 'after Allow the run did not use the source');
  // Allow moved the source to On in the row the gate reads.
  assert.equal(globals.__w2Routes.rows.get(DB_ID)?.states['boston-opencontext'].state, 'on', 'Allow did not move the source to On');
});

test('the control run holds nothing: no pause event and no entry', () => {
  assert.equal(CONTROL.events.filter((e) => comparePause(e)).length, 0);
  assert.deepEqual(loadSpanAttributes(traceOf(CONTROL)).map((a) => a['tool.load_outcome']), ['loaded']);
});

// --- Criterion 7: the census -------------------------------------------------------------

function heldCensus(): Record<string, string> {
  assert.ok(decision, 'src/lib/sources/decision.ts does not exist');
  const pause = HELD.events.map(comparePause).find(Boolean) as Json | undefined;
  assert.ok(pause, 'premise — the held run carried no pause');
  const key = String(pause!.key);
  const stored = kv.entries.get(`${decision!.DECISION_KEY_PREFIX}${key}`);
  assert.ok(stored, 'premise — the store holds no entry for the key');
  const token = '"decision":"allow"';
  assert.ok(stored!.value.includes(token), `premise — the stored entry does not hold the token as matched: ${stored!.value}`);
  return { key, dbId: DB_ID, readerCode: decision!.readerCode(DB_ID, 'fixture-w2-secret'), storedEntry: stored!.value };
}

test('criterion 7: the census catches a key planted in the trace and in the package', () => {
  const values = heldCensus();
  const trace = traceOf(HELD);
  const planted = JSON.parse(JSON.stringify(trace)) as Json;
  spans(planted)[0].attributes.push({ key: 'planted', value: { stringValue: values.key } });
  assert.deepEqual(censusHits(JSON.stringify(planted), values), ['key']);
  const pkg = packageOf(HELD).pkg as unknown as Json;
  assert.deepEqual(censusHits(JSON.stringify({ ...pkg, planted: `x${values.readerCode}x` }), values), ['readerCode']);
});

test('criterion 7: the held run\'s trace and package contain none of the key, the dbId, its reader code or the stored entry', () => {
  const values = heldCensus();
  assert.deepEqual(censusHits(JSON.stringify(traceOf(HELD)), values), [], 'the trace');
  assert.deepEqual(censusHits(JSON.stringify(packageOf(HELD).pkg), values), [], 'the package');
});

test('criterion 7: the decision token, matched as stored, appears in the held run no more than in the unheld control', () => {
  heldCensus();
  const token = '"decision":"allow"';
  for (const [what, held, control] of [
    ['trace', JSON.stringify(traceOf(HELD)), JSON.stringify(traceOf(CONTROL))],
    ['package', JSON.stringify(packageOf(HELD).pkg), JSON.stringify(packageOf(CONTROL).pkg)],
  ] as const) {
    assert.equal(count(held, token), count(control, token), `the ${what} carries the stored token`);
    assert.equal(count(held, token), 0, `the ${what} carries the stored token`);
  }
});

test('criterion 7: the held load span carries no attribute beyond the base\'s five', () => {
  const [span] = loadSpanAttributes(traceOf(HELD));
  // The property kept: nothing of the pause beyond the base's five. S2-B W5 (G0-B1 A, npstorey/civic-ai-tools#309)
  // adds the bundle's tool.load_asked, true: the held pause put a question.
  assert.deepEqual(Object.keys(span).sort(), ['tool.arguments', 'tool.duration_ms', 'tool.load_asked', 'tool.load_outcome', 'tool.name', 'tool.operation_type']);
  assert.equal(span['tool.load_asked'], true, 'the held pause does not state that a question was put');
});

// --- query-notebook forwards the pause ----------------------------------------------------

test('step 3: query-notebook forwards consent_pause as a phase_a_progress line with the pause\'s fields; Not now records declined', async () => {
  await setRow(BOSTON_ASK_FIRST);
  process.env.SOURCE_ROUTING = 'in-loop';
  let drive: Drive;
  try {
    const response = (await notebookRoute.POST(request('/api/query-notebook', { query: QUESTION, portal: 'data.example.org' }))) as Response;
    drive = await readAnswering(response, 'not-now', notebookPause);
  } finally {
    delete process.env.SOURCE_ROUTING;
  }
  const forwarded = drive.events.filter((e) => notebookPause(e));
  assert.equal(forwarded.length, 1, `query-notebook forwarded ${forwarded.length} pause lines:\n${drive.body.slice(0, 800)}`);
  const pause = forwarded[0].pause as Json;
  assert.equal(pause.holds, true);
  assert.equal((pause.source as Json).sourceId, 'boston-opencontext');
  assert.equal(Object.hasOwn(forwarded[0], 'iteration'), false);
  assert.deepEqual(drive.decided, [200]);
  const trace = traceOf(drive);
  assert.deepEqual(loadSpanAttributes(trace).map((a) => a['tool.load_outcome']), ['declined']);
  assert.ok(!JSON.stringify(trace).includes(String(pause.key)), 'the key reached the notebook run\'s trace');
});

// --- Criterion 1: who may not hold ----------------------------------------------------------

test('criterion 1: the JSON compare route records declined with no event and no hold', async () => {
  await setRow(BOSTON_ASK_FIRST);
  kv.calls.length = 0;
  process.env.SOURCE_ROUTING = 'in-loop';
  const started = Date.now();
  let body: Json;
  try {
    const response = (await compareRoute.POST(request('/api/compare', { query: QUESTION, model: 'fixture-fast', portal: 'data.example.org' }))) as Response;
    body = (await response.json()) as Json;
  } finally {
    delete process.env.SOURCE_ROUTING;
  }
  const elapsed = Date.now() - started;
  const calls = JSON.stringify(body);
  assert.match(calls, /"loadOutcome":"declined"/, `the compare route did not record declined: ${calls.slice(0, 600)}`);
  assert.ok(!calls.includes('consent_pause'));
  assert.deepEqual(kv.calls.filter((c) => c.key.startsWith('consent-decision:')), [], 'the compare route wrote or polled a decision entry');
  assert.ok(elapsed < 5_000, `the compare route held for ${elapsed} ms`);
});

test('S4 W2b fix round 1, item 4 (red): the JSON compare route, which asks no one, words its Ask-first load "Not enabled: not asked for this question." (S125[6]), not "Declined when asked"', async () => {
  await setRow(BOSTON_ASK_FIRST);
  process.env.SOURCE_ROUTING = 'in-loop';
  let body: Json;
  try {
    const response = (await compareRoute.POST(request('/api/compare', { query: QUESTION, model: 'fixture-fast', portal: 'data.example.org' }))) as Response;
    body = (await response.json()) as Json;
  } finally {
    delete process.env.SOURCE_ROUTING;
  }
  assert.match(JSON.stringify(body), /"loadOutcome":"declined"/, 'premise: the compare route recorded declined');
  const rows = (((body.withMcp as Json).flows as Json).notReached ?? []) as Array<{ sourceId: string; whyNotSent: string }>;
  const boston = rows.find((row) => row.sourceId === 'boston-opencontext');
  assert.ok(boston, `premise: Boston is listed as not reached: ${JSON.stringify(rows)}`);
  assert.equal(boston!.whyNotSent, 'Not enabled: not asked for this question.');
});

test('criterion 1: replay passes no hold, and a replayed load emits no consent_pause', async () => {
  kv.calls.length = 0;
  const pkg = {
    prompt: { text: QUESTION },
    queries: [],
    dataSources: [],
    extensions: {
      'org.civicaitools.composition': {
        assertedDate: '2026-10-21',
        sourcesOffered: [
          { sourceId: 'socrata', alias: 'socrata', reason: 'selected' },
          { sourceId: 'data-commons', alias: 'data_commons', reason: 'selected' },
          { sourceId: 'boston-opencontext', alias: 'boston', reason: 'selected' },
        ],
        components: [{ id: '@typedstandards/civic-typed-router', version: '0.6.0' }],
        routing: { method: 'in-loop', version: '0.6.0' },
        definitionHash: '0'.repeat(64),
      },
    },
  };
  const options = await replayLoopOptionsForPackage({
    pkg: pkg as never,
    client: createModelClient({ apiKey: 'placeholder-model-key-r8-w2' }),
    endpointModel: 'example-fixture-deployment',
    requestSettings: undefined,
    prompt: QUESTION,
  });
  assert.ok(options.loadStep, 'premise — an in-loop record replays with the load step');
  const events: Json[] = [];
  const result = await runToolLoop({ ...options, onEvent: (event) => events.push(event as unknown as Json) });
  assert.deepEqual(events.filter((e) => e.type === 'consent_pause'), []);
  assert.deepEqual(result.toolCalls.filter((c) => c.operationType === 'load_source').map((c) => c.loadOutcome), ['loaded']);
  assert.deepEqual(kv.calls.filter((c) => c.key.startsWith('consent-decision:')), []);
});

// --- R9 P1 (#668, note 3): the reader drops the stream mid-hold ------------------------------

interface Dropped { key: string; readsAtDrop: number; readsAfter: number; allowStatus: number; bostonCalls: number; rest: Drive | null }

/**
 * Start a held run, read to its pause, then drop the stream the way `how`
 * says: `signal` aborts the request's signal and goes on reading the body
 * (so the run's trace can be read to its end), `cancel` cancels the body and
 * aborts nothing. Waits, counts the hold's reads of the store, posts Allow
 * with the pause's key, waits again, and counts the calls to Boston.
 */
async function dropMidHold(route: 'compare-stream' | 'query-notebook', how: 'signal' | 'cancel'): Promise<Dropped> {
  await setRow(BOSTON_ASK_FIRST);
  const controller = new AbortController();
  process.env.SOURCE_ROUTING = 'in-loop';
  let response: Response;
  try {
    const body = route === 'compare-stream' ? streamBody : { query: QUESTION, portal: 'data.example.org' };
    const req = new Request(`http://localhost/api/${route}`, { method: 'POST', body: JSON.stringify(body), signal: controller.signal });
    response = (await (route === 'compare-stream' ? compareStreamRoute : notebookRoute).POST(req as never)) as Response;
  } finally {
    delete process.env.SOURCE_ROUTING;
  }
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let key: string | null = null;
  while (key === null) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    key = /"key":"([0-9a-f]{32})"/.exec(text)?.[1] ?? null;
  }
  assert.ok(key, `premise: the run did not pause:\n${text.slice(0, 600)}`);
  const name = `consent-decision:${key}`;
  const reads = () => kv.calls.filter((c) => c.op === 'get' && c.key === name).length;
  const bostonBefore = MCP_CALLS.filter((c) => c.startsWith('/boston/mcp tools/call')).length;
  // Let the hold poll first, so a hold that never polled could not pass.
  await new Promise((resolve) => setTimeout(resolve, 1_200));
  assert.ok(reads() >= 1, 'premise: the hold never read the store');
  if (how === 'signal') controller.abort();
  else await reader.cancel();
  // One poll may already be in flight when the stream goes.
  await new Promise((resolve) => setTimeout(resolve, 600));
  const readsAtDrop = reads();
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  const readsAfter = reads();
  const allowStatus = await postDecision(key!, 'allow');
  // Read what is left of the stream (the signal leg's body was never cancelled), or wait as long.
  let rest: Drive | null = null;
  if (how === 'signal') {
    const tail = await readAnswering(new Response(new ReadableStream({ async pull(c) { const { value, done } = await reader.read(); if (done) c.close(); else c.enqueue(value); } })), null, () => undefined);
    rest = { events: tail.events, body: text + tail.body, decided: [] };
  } else {
    await new Promise((resolve) => setTimeout(resolve, 1_500));
  }
  const bostonCalls = MCP_CALLS.filter((c) => c.startsWith('/boston/mcp tools/call')).length - bostonBefore;
  return { key: key!, readsAtDrop, readsAfter, allowStatus, bostonCalls, rest };
}

for (const how of ['signal', 'cancel'] as const) {
  test(`R9 P1 (#668): compare-stream, the stream dropped mid-hold (${how === 'signal' ? 'the request\'s signal aborted' : 'the response body cancelled'}): the hold stops polling, and an Allow posted afterwards is saved but the run does not go on to the source`, async () => {
    const modelBefore = MODEL_REQUESTS;
    const d = await dropMidHold('compare-stream', how);
    assert.equal(d.readsAfter, d.readsAtDrop, `the hold kept reading the store after the stream was dropped: ${d.readsAtDrop} reads at the drop, ${d.readsAfter} 1.5 s later`);
    // The entry is left for the reader's card (D2): the answer is saved, and moves the source On for later questions.
    assert.equal(d.allowStatus, 200, 'the entry was not left for the reader');
    assert.equal(d.bostonCalls, 0, `the run went on to the source after the stream was dropped (${d.bostonCalls} call(s) to Boston)`);
    assert.ok(MODEL_REQUESTS > modelBefore, 'premise: the model was never asked');
    if (d.rest) {
      // The record says what it says for any hold that ended unanswered: no-answer, and the base's five attributes.
      const trace = traceOf(d.rest);
      const loads = loadSpanAttributes(trace);
      assert.deepEqual(loads.map((a) => a['tool.load_outcome']), ['no-answer']);
      // The property kept: the base's five, nothing of the pause; S2-B W5 adds tool.load_asked, true (the pause held).
      assert.deepEqual(Object.keys(loads[0]).sort(), ['tool.arguments', 'tool.duration_ms', 'tool.load_asked', 'tool.load_outcome', 'tool.name', 'tool.operation_type']);
      assert.equal(loads[0]['tool.load_asked'], true, 'the held pause does not state that a question was put');
      assert.ok(!JSON.stringify(trace).includes(d.key), 'the key reached the trace');
    }
  });
}

test('R9 P1 (#668): query-notebook, the request\'s signal aborted mid-hold: the hold stops polling, and an Allow posted afterwards does not reach the source', async () => {
  const d = await dropMidHold('query-notebook', 'signal');
  assert.equal(d.readsAfter, d.readsAtDrop, `the hold kept reading the store after the stream was dropped: ${d.readsAtDrop} reads at the drop, ${d.readsAfter} 1.5 s later`);
  assert.equal(d.allowStatus, 200, 'the entry was not left for the reader');
  assert.equal(d.bostonCalls, 0, `the run went on to the source after the stream was dropped (${d.bostonCalls} call(s) to Boston)`);
});

// --- S4 W2b fix round 2, item 2: the live run's "Where this question went" after a class answer -------------------
//
// The seat's ruling on W2b's flag 1: a member loaded on another source's answer reads form 6 on the live routes, as a
// record's page already does from the span's `tool.load_asked: false`. The live section is built from the run's
// tool-call records (`whereItWentFromCalls`), so the record carries the answer's `asked` as `loadAsked`.
//
// THE SHAPE THAT CAN FAIL. Socrata and NYC City Record are one class, both Ask first. The model loads Socrata; the
// reader answers its pause with the class answer (`allow-class`, posted to the real decision route); the model then
// loads NYC City Record, which loads on that answer and is never asked about itself. THE CONTRAST: the same two loads,
// each answered Enable at its own pause, so NYC City Record is asked itself and reads S125[7]. Neither run calls a data
// tool, so both members are listed as not reached, with the reasons their loads give.
//
// Criterion 3: the package built from the class run's records, which carry the new field, is byte for byte the package
// built from the same records without it, notebook included (`generateNotebook`, as the publish dialog builds it). The
// comparison is shown able to fail: a field the packager maps, moved by one, moves the bytes.

const S125_7 = 'Accepted when asked, but not used for this question.';
// Moved by S4 W2 final words round (OA-1379, G09 B).
const FORM_6 = 'Enabled for this question by an answer about another source, but not used.';
const CLASS_ASK_FIRST = { socrata: 'ask-first', 'nyc-record': 'ask-first' };
const CLASS_SCRIPT: Array<Call[] | null> = [
  [call('call-load-socrata', 'load_source', { alias: 'socrata' })],
  [call('call-load-record', 'load_source', { alias: 'nyc_record' })],
  null,
];
type LiveRoute = 'compare-stream' | 'query-notebook';

async function postChoice(key: string, choice: string): Promise<number> {
  assert.ok(decisionRoute, 'src/app/api/sources/consent/decision/route.ts does not exist');
  const response = await decisionRoute!.POST(new Request('http://localhost/api/sources/consent/decision', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ key, decision: choice }),
  }));
  return response.status;
}

/** Read a stream to its end, answering the n-th pause with `choices[n]`. */
async function readAnsweringEach(response: Response, choices: string[], pauseOf: (e: Json) => Json | undefined): Promise<Drive & { pauses: number }> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffered = '';
  let body = '';
  const events: Json[] = [];
  const decided: number[] = [];
  let pauses = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    const text = decoder.decode(value, { stream: true });
    body += text;
    buffered += text;
    const lines = buffered.split('\n');
    buffered = lines.pop() ?? '';
    for (const line of lines) {
      const event = parse(line);
      if (!event) continue;
      events.push(event);
      const pause = pauseOf(event);
      if (!pause || typeof pause.key !== 'string') continue;
      pauses += 1;
      if (decided.length < choices.length) decided.push(await postChoice(pause.key, choices[decided.length]));
    }
  }
  return { events, body, decided, pauses };
}

async function driveClassRun(route: LiveRoute, choices: string[]): Promise<Drive & { pauses: number }> {
  await setRow(CLASS_ASK_FIRST);
  SCRIPT = CLASS_SCRIPT;
  process.env.SOURCE_ROUTING = 'in-loop';
  try {
    const response = route === 'compare-stream'
      ? (await compareStreamRoute.POST(request('/api/compare-stream', streamBody))) as Response
      : (await notebookRoute.POST(request('/api/query-notebook', { query: QUESTION, portal: 'data.example.org' }))) as Response;
    return await readAnsweringEach(response, choices, route === 'compare-stream' ? comparePause : notebookPause);
  } finally {
    SCRIPT = null;
    delete process.env.SOURCE_ROUTING;
  }
}

/** The live section's reason for each source not reached, from the route's own event. */
function liveReasons(d: Drive, route: LiveRoute): Record<string, string> {
  const flows = route === 'compare-stream'
    ? ((d.events.find((e) => e.type === 'complete' && e.panel === 'withMcp')?.data as Json | undefined)?.flows as Json | undefined)
    : (d.events.find((e) => e.type === 'phase' && e.name === 'complete')?.flows as Json | undefined);
  assert.ok(flows, `premise — the ${route} run carried no "Where this question went":\n${d.body.slice(0, 800)}`);
  return Object.fromEntries(((flows!.notReached ?? []) as Array<{ sourceId: string; whyNotSent: string }>).map((row) => [row.sourceId, row.whyNotSent]));
}

const loadsOf = (d: Drive) => loadSpanAttributes(traceOf(d)).map((a) => [JSON.parse(String(a['tool.arguments'])).alias, a['tool.load_outcome'], a['tool.load_asked']]);

for (const route of ['compare-stream', 'query-notebook'] as const) {
  test(`S4 W2b fix round 2, item 2 (red): ${route}, after the class answer about Socrata, the live "Where this question went" reads form 6 for NYC City Record, loaded on that answer, and S125[7] for Socrata, asked`, async () => {
    const d = await driveClassRun(route, ['allow-class']);
    assert.equal(d.pauses, 1, `premise: the run paused ${d.pauses} times`);
    assert.deepEqual(d.decided, [200], 'premise: the class answer was taken');
    // The span (B7): Socrata asked, NYC City Record loaded on the class answer with no question put.
    assert.deepEqual(loadsOf(d), [['socrata', 'loaded', true], ['nyc_record', 'loaded', false]], 'premise: the run\'s loads');
    const why = liveReasons(d, route);
    assert.equal(why.socrata, S125_7, 'Socrata, asked');
    assert.equal(why['nyc-record'], FORM_6, 'NYC City Record, loaded on the answer about Socrata');
  });

  test(`S4 W2b fix round 2, item 2 (contrast): ${route}, NYC City Record asked itself reads S125[7]`, async () => {
    const d = await driveClassRun(route, ['allow', 'allow']);
    assert.equal(d.pauses, 2, `premise: the run paused ${d.pauses} times`);
    assert.deepEqual(d.decided, [200, 200], 'premise: both answers were taken');
    assert.deepEqual(loadsOf(d), [['socrata', 'loaded', true], ['nyc_record', 'loaded', true]], 'premise: the run\'s loads');
    const why = liveReasons(d, route);
    assert.equal(why.socrata, S125_7, 'Socrata, asked');
    assert.equal(why['nyc-record'], S125_7, 'NYC City Record, asked itself');
  });
}

const FIXED_PACKAGE_ID = '00000000-0000-4000-8000-0000000002b2';
const FIXED_NOW = '2026-11-28T12:00:00.000Z';

/** The package a publish builds from these records, notebook included, with its id and clock fixed. */
function packageFrom(trace: Json, toolCalls: Json[]): { json: string; hash: string } {
  mock.method(crypto, 'randomUUID', () => FIXED_PACKAGE_ID as ReturnType<typeof crypto.randomUUID>);
  mock.timers.enable({ apis: ['Date'], now: new Date(FIXED_NOW).getTime() });
  try {
    const notebook = generateNotebook(QUESTION, 'data.example.org', toolCalls as never, ANSWER, getInstanceAttribution(), { promptVisibility: 'full_text' });
    const { pkg, hash } = buildEvidencePackage({
      trace,
      prompt: QUESTION,
      output: ANSWER,
      toolCalls: toolCalls as never,
      model: 'vendor/model-fixture-1',
      tokenUsage: { promptTokens: 10, completionTokens: 5 },
      promptVisibility: 'full_text',
      title: 'Service requests',
      summary: 'Service requests.',
      type: 'content/analysis/v1',
      captureMethod: 'chat-flow-stream',
      contentProfile: 'datHere',
      extensions: { 'org.civicaitools.notebook': notebook },
    });
    return { json: JSON.stringify(pkg), hash };
  } finally {
    mock.timers.reset();
    mock.restoreAll();
  }
}

test('S4 W2b fix round 2, criterion 3 (red at its premise): the class run\'s load records carry loadAsked, and the package built from them is byte for byte the package built without it; the span\'s tool.load_asked is unchanged', async () => {
  const d = await driveClassRun('compare-stream', ['allow-class']);
  const trace = traceOf(d);
  // The span, unchanged: what B7's record reads.
  assert.deepEqual(loadsOf(d), [['socrata', 'loaded', true], ['nyc_record', 'loaded', false]], 'the span\'s tool.load_asked');
  const calls = toolCallsOf(d);
  const loads = calls.filter((c) => c.operationType === 'load_source');
  assert.deepEqual(loads.map((c) => c.loadAsked), [true, false], 'premise: the run\'s load records carry loadAsked, as the span does');
  const without = calls.map((c) => Object.fromEntries(Object.entries(c).filter(([k]) => k !== 'loadAsked')));
  assert.equal(JSON.stringify(without).includes('loadAsked'), false, 'premise: the copy carries no loadAsked');
  const withField = packageFrom(trace, calls);
  assert.equal(packageFrom(trace, calls).json, withField.json, 'premise: the build is deterministic');
  const withoutField = packageFrom(trace, without);
  assert.equal(withField.json, withoutField.json, 'the package moved with the new field');
  assert.equal(withField.hash, withoutField.hash, 'the package hash moved with the new field');
  // No query entry carries the record's field. The provenance graph's `civic:loadAsked` is the span's, in both builds.
  const pkg = JSON.parse(withField.json) as Json;
  assert.deepEqual((pkg.queries as Json[]).filter((q) => Object.hasOwn(q, 'loadAsked')), [], 'a query entry carries loadAsked');
  assert.deepEqual([...withField.json.matchAll(/"civic:loadAsked":(true|false)/g)].map((m) => m[1]), ['true', 'false'], 'the graph\'s civic:loadAsked, from the span');
  // The instrument can fail: a field the packager maps, moved by one on the first load, moves the bytes.
  const moved = without.map((c, i) => (i === calls.indexOf(loads[0]) ? { ...c, duration_ms: Number(c.duration_ms) + 1 } : c));
  assert.notEqual(packageFrom(trace, moved).hash, withoutField.hash, 'the comparison cannot see a change the packager maps');
});

test('S4 W2b fix round 2 (a cost, measured): the JSON compare route\'s records now show loadAsked on a load to an API client', async () => {
  await setRow(BOSTON_ASK_FIRST);
  process.env.SOURCE_ROUTING = 'in-loop';
  let body: Json;
  try {
    const response = (await compareRoute.POST(request('/api/compare', { query: QUESTION, model: 'fixture-fast', portal: 'data.example.org' }))) as Response;
    body = (await response.json()) as Json;
  } finally {
    delete process.env.SOURCE_ROUTING;
  }
  const loads = (((body.withMcp as Json).tools_called ?? []) as Json[]).filter((c) => c.operationType === 'load_source');
  assert.deepEqual(loads.map((c) => [c.loadOutcome, c.loadAsked]), [['declined', false]]);
});

// --- GR1-B part 2 (npstorey/civic-ai-tools#335): the owner's card answers, on the routes that pause -----------------
//
// GROUP-REFUSAL = A. From the reader's answer "Don't enable any of the {n}" on, the question sends nothing more to any
// source in the group it disabled, one it had already loaded included: a later call to such a source is refused before
// it is sent, recorded as not sent, and the model is told through `describeToolFailureForLlm`.
//
// THE SHAPE THAT CAN FAIL. Socrata, On at the run's start, is loaded and called on one dataset before the pause; the
// reader answers NYC City Record's pause (the same group) with the group refusal; the model then calls Socrata again on
// a dataset nothing else in the run touched. Each source call is counted at the loopback server, by its dataset, so a
// call that was sent cannot read as refused; the call before the answer is counted the same way, so an instrument that
// saw no call at all cannot pass. The record is read last: the trace, the package's data sources, the run's sentence,
// the provenance line, and "Where this question went" live and from the spans.
//
// DECLINED-BY-GROUP = A. A source refused with its group, loaded later in the run, reads the card's two new lines (the
// step's line, the run's sentence) and the unshown where-line copy, all turning on the group answer: a decline from a
// run that holds no pause (the JSON compare route) keeps its present words.

const BEFORE_DATASET = 'aaaa-1111';
const AFTER_DATASET = 'bbbb-2222';
const GROUP_REFUSAL_STATES = { socrata: 'on', 'nyc-record': 'ask-first' };
const GROUP_REFUSAL_SCRIPT: Array<Call[] | null> = [
  [call('call-load-socrata', 'load_source', { alias: 'socrata' })],
  [call('call-before', 'socrata__get_data', { type: 'query', dataset_id: BEFORE_DATASET, limit: 1 })],
  [call('call-load-record', 'load_source', { alias: 'nyc_record' })],
  [call('call-after', 'socrata__get_data', { type: 'query', dataset_id: AFTER_DATASET, limit: 1 })],
  null,
];
const RECORD_NAME = 'NYC City Record';
const STEP_BY_GROUP = `The ${RECORD_NAME} source was not used for this question, because of your answer about another source in its group`;
const RUN_BY_GROUP = `did not use the ${RECORD_NAME} source, because of your answer about another source in its group`;
const WHERE_BY_GROUP = 'Not used for this question, because of your answer about another source in its group.';

interface GroupDrive extends Drive { pauses: number; sentBefore: number; sentAfter: number; told: string | undefined }

async function driveGroupRun(route: LiveRoute, choices: string[]): Promise<GroupDrive> {
  await setRow(GROUP_REFUSAL_STATES);
  const toolCallsBefore = MCP_TOOL_CALLS.length;
  const modelBefore = MODEL_MESSAGES.length;
  SCRIPT = GROUP_REFUSAL_SCRIPT;
  process.env.SOURCE_ROUTING = 'in-loop';
  let d: Drive & { pauses: number };
  try {
    const response = route === 'compare-stream'
      ? (await compareStreamRoute.POST(request('/api/compare-stream', streamBody))) as Response
      : (await notebookRoute.POST(request('/api/query-notebook', { query: QUESTION, portal: 'data.example.org' }))) as Response;
    d = await readAnsweringEach(response, choices, route === 'compare-stream' ? comparePause : notebookPause);
  } finally {
    SCRIPT = null;
    delete process.env.SOURCE_ROUTING;
  }
  const sent = MCP_TOOL_CALLS.slice(toolCallsBefore);
  const onDataset = (id: string) => sent.filter((c) => c.path === '/socrata/mcp' && c.arguments.dataset_id === id).length;
  // What the model was told for the call after the answer, from the last request that carries it.
  const told = MODEL_MESSAGES.slice(modelBefore).flat().filter((m) => m.role === 'tool' && m.tool_call_id === 'call-after').map((m) => String(m.content)).pop();
  return { ...d, sentBefore: onDataset(BEFORE_DATASET), sentAfter: onDataset(AFTER_DATASET), told };
}

/** The span of the call that named `datasetId`, as attributes. */
function callSpan(trace: Json, datasetId: string): Record<string, unknown> {
  const found = spans(trace).filter((s) => s.name === 'mcp_tool_call')
    .map((s) => Object.fromEntries(s.attributes.map((a) => [a.key, a.value.stringValue ?? a.value.intValue ?? a.value.boolValue])))
    .filter((a) => a['tool.dataset_id'] === datasetId);
  assert.equal(found.length, 1, `premise: one span names ${datasetId}`);
  return found[0];
}

for (const route of ['compare-stream', 'query-notebook'] as const) {
  test(`GR1-B part 2, GROUP-REFUSAL (red): ${route}, after "Don't enable any of the {n}", a call to a group source the question loaded before the answer is refused before it is sent`, async () => {
    const d = await driveGroupRun(route, ['off-class']);
    assert.equal(d.pauses, 1, `premise: the run paused ${d.pauses} times`);
    assert.deepEqual(d.decided, [200], 'premise: the group refusal was taken');
    assert.deepEqual(loadsOf(d), [['socrata', 'loaded', false], ['nyc_record', 'declined', true]], 'premise: the run\'s loads');
    assert.equal(d.sentBefore, 1, 'premise: the call before the answer reached Socrata');
    assert.equal(d.sentAfter, 0, `the call after "Don't enable any of the {n}" reached Socrata (${d.sentAfter} request(s) naming ${AFTER_DATASET})`);
    const span = callSpan(traceOf(d), AFTER_DATASET);
    assert.equal(span.error, true, 'the refused call is not recorded as failed');
    assert.equal(span['error.kind'], 'not_offered', 'the refused call is not recorded as not sent');
    assert.equal(Object.hasOwn(span, 'tool.response_hash'), false, 'the refused call\'s span records a response');
    assert.ok(d.told?.includes(streaming.NOT_OFFERED_FOR_LLM), `the model was not told through describeToolFailureForLlm: ${d.told}`);
  });
}

test('GR1-B part 2, GROUP-REFUSAL (decoy): the same run answered "Don\'t enable" for NYC City Record alone sends the call after the answer to Socrata', async () => {
  const d = await driveGroupRun('compare-stream', ['off']);
  assert.equal(d.pauses, 1, `premise: the run paused ${d.pauses} times`);
  assert.equal(d.sentBefore, 1, 'premise: the call before the answer reached Socrata');
  assert.equal(d.sentAfter, 1, 'the instrument cannot see a call sent after the answer');
});

test('GR1-B part 2, GROUP-REFUSAL (red; the record, read last): the refused call is on a dataset nothing else touched, and no output says it reached its source', async (t) => {
  const d = await driveGroupRun('compare-stream', ['off-class']);
  assert.equal(d.sentBefore, 1, 'premise: the call before the answer reached Socrata');
  const trace = traceOf(d);
  const calls = toolCallsOf(d);
  const after = calls.find((c) => (c.args as Json).dataset_id === AFTER_DATASET);
  assert.ok(after, 'premise: the run recorded the call after the answer');
  assert.equal(after!.failed, true, 'the record does not say the call failed');
  assert.equal(after!.failureKind, 'not_offered', 'the record does not say the call was not sent');
  // The signed package's data sources (`buildDataSources`): the call before the answer, not the one after.
  const pkg = JSON.parse(packageFrom(trace, calls).json) as Json;
  const dataSources = JSON.stringify(pkg.dataSources);
  assert.ok(dataSources.includes(BEFORE_DATASET), `premise: the data sources name the call that was sent: ${dataSources}`);
  assert.ok(!dataSources.includes(AFTER_DATASET), `the data sources name the refused call's dataset: ${dataSources}`);
  // The run's sentence (`buildNarrativeSummary`) and the provenance line (`buildProvenanceLine`).
  const narrative = String(streaming.buildNarrativeSummary(calls));
  assert.ok(narrative.includes(BEFORE_DATASET), `premise: the run's sentence names the dataset that was queried: ${narrative}`);
  // A rejected call is narrated as an attempt that did not complete (#384 P8), never as a query that happened: the
  // refused call's dataset appears only in that form.
  const attempt = `tried to query dataset ${AFTER_DATASET}, but the request did not complete`;
  assert.ok(narrative.includes(attempt), `the run's sentence does not state the refused call as not completed: ${narrative}`);
  assert.ok(!narrative.split(attempt).join('').includes(AFTER_DATASET), `the run's sentence names the refused call's dataset as used: ${narrative}`);
  const provenance = String(streaming.buildProvenanceLine(calls));
  assert.ok(provenance.includes(BEFORE_DATASET), `premise: the provenance line names the dataset that was queried: ${provenance}`);
  assert.ok(!provenance.includes(AFTER_DATASET), `the provenance line names the refused call's dataset: ${provenance}`);
  // "Where this question went", live (the route's own event) and from the spans (as a record's page reads it).
  const live = (d.events.find((e) => e.type === 'complete' && e.panel === 'withMcp')?.data as Json | undefined)?.flows as Json | undefined;
  assert.ok(live, 'premise: the run carried "Where this question went"');
  const liveSocrata = ((live!.reached ?? []) as Array<{ sourceId?: string; calls?: number }>).find((row) => row.sourceId === 'socrata');
  assert.equal(liveSocrata?.calls, 1, `"Where this question went" (live) counts Socrata's calls as ${liveSocrata?.calls}`);
  const fromSpans = whereItWentFromSpans({ spans: spans(trace), sourcesOffered: [], statement: null });
  const spanSocrata = fromSpans.reached.find((row) => row.kind === 'source' && row.sourceId === 'socrata') as { calls?: number } | undefined;
  assert.equal(spanSocrata?.calls, 1, `"Where this question went" (from the spans) counts Socrata's calls as ${spanSocrata?.calls}`);
  // The outputs as read, for the record of the run.
  t.diagnostic(`span: ${JSON.stringify(callSpan(trace, AFTER_DATASET))}`);
  t.diagnostic(`dataSources: ${dataSources}`);
  t.diagnostic(`narrative: ${narrative}`);
  t.diagnostic(`provenance: ${provenance}`);
  t.diagnostic(`where (live): ${JSON.stringify(live!.reached)}`);
});

/** Each load's step line, from the route's own events, in order. */
function loadStepLines(d: Drive, route: LiveRoute): string[] {
  const type = route === 'compare-stream' ? 'progress' : 'phase_a_progress';
  return d.events.filter((e) => e.type === type && e.phase === 'tool_result' && e.toolName === 'load_source').map((e) => String(e.message));
}

for (const route of ['compare-stream', 'query-notebook'] as const) {
  test(`GR1-B part 2, DECLINED-BY-GROUP (red): ${route}, a source refused with its group reads the card's step line and where-line; the source asked keeps "declined when you were asked"`, async () => {
    const d = await driveClassRun(route, ['off-class']);
    assert.equal(d.pauses, 1, `premise: the run paused ${d.pauses} times`);
    assert.deepEqual(loadsOf(d), [['socrata', 'declined', true], ['nyc_record', 'declined', false]], 'premise: the run\'s loads');
    const steps = loadStepLines(d, route);
    assert.equal(steps.length, 2, `premise: two load lines: ${JSON.stringify(steps)}`);
    assert.equal(steps[0], 'The Socrata source was declined when you were asked, so it was not used for this question', 'the source asked');
    assert.equal(steps[1], STEP_BY_GROUP, 'the source refused with its group');
    const why = liveReasons(d, route);
    assert.equal(why.socrata, 'Declined when asked, so not used for this question.', 'the source asked (S125[8])');
    assert.equal(why['nyc-record'], WHERE_BY_GROUP, 'the source refused with its group');
  });
}

test('GR1-B part 2, DECLINED-BY-GROUP (red): compare-stream, the run\'s sentence names a source refused with its group by the card\'s words', async () => {
  const d = await driveClassRun('compare-stream', ['off-class']);
  assert.deepEqual(loadsOf(d), [['socrata', 'declined', true], ['nyc_record', 'declined', false]], 'premise: the run\'s loads');
  const narrative = String(streaming.buildNarrativeSummary(toolCallsOf(d)));
  assert.ok(narrative.includes('did not use the Socrata source, which was declined when you were asked'), `the source asked: ${narrative}`);
  assert.ok(narrative.includes(RUN_BY_GROUP), `the source refused with its group: ${narrative}`);
});

test('GR1-B part 2, DECLINED-BY-GROUP (pin; contract note 13): a decline from the JSON compare route, which holds no pause, keeps its present words in the step line, the run\'s sentence and the where-line', async () => {
  await setRow(BOSTON_ASK_FIRST);
  process.env.SOURCE_ROUTING = 'in-loop';
  let body: Json;
  try {
    const response = (await compareRoute.POST(request('/api/compare', { query: QUESTION, model: 'fixture-fast', portal: 'data.example.org' }))) as Response;
    body = (await response.json()) as Json;
  } finally {
    delete process.env.SOURCE_ROUTING;
  }
  const calls = ((body.withMcp as Json).tools_called ?? []) as Json[];
  const load = calls.find((c) => c.operationType === 'load_source');
  assert.ok(load, 'premise: the run made a load');
  assert.deepEqual([load!.loadOutcome, load!.loadAsked], ['declined', false], 'premise: declined, with no question put');
  const step = streaming.formatToolResult(load!.args, undefined, load!.name, load!.loadOutcome, undefined, load!.loadByGroup);
  assert.equal(step, 'The Boston OpenContext source was declined when you were asked, so it was not used for this question', 'the step line moved');
  const narrative = String(streaming.buildNarrativeSummary(calls));
  assert.ok(narrative.includes('did not use the Boston OpenContext source, which was declined when you were asked'), `the run's sentence moved: ${narrative}`);
  const rows = (((body.withMcp as Json).flows as Json).notReached ?? []) as Array<{ sourceId: string; whyNotSent: string }>;
  assert.equal(rows.find((row) => row.sourceId === 'boston-opencontext')?.whyNotSent, 'Not enabled: not asked for this question.', 'the where-line moved');
});

// --- GR1-B part 2, the seat's ruling 7467833080 (flag 1): no request of any kind after the group refusal ------------
//
// GROUP-REFUSAL = A says nothing more is sent to a source of the group it disabled. A pack's call is preceded by the
// loop core's freshness check of its base (a tool-list request, at most once per five minutes of the run), so a call to
// a disabled pack the run had loaded but not yet called reached the base before the refusal.
//
// THE SHAPE THAT CAN FAIL. NYC City Record, a pack over Socrata and On at the start, is loaded and not called; the
// reader answers Socrata's pause (the same group) with the group refusal; the model then calls the pack. Every request
// the loopback sources receive is counted from the moment the pause arrives, whatever its method, so a tool-list
// request reads as a request. THE DECOY: the same run answered "Don't enable" for Socrata alone, which leaves the pack
// enabled, sends that call, so the count sees requests made after the answer. THE PIN: a pack called once before the
// answer is still counted as reached by "Where this question went", so the change does not cost the call that was made.

const PACK_CALL = (id: string) => call(id, 'nyc_record__get_data', { type: 'query', query: 'sidewalk repair', limit: 1 });

async function driveCountingAfterPause(route: LiveRoute, states: Record<string, string>, script: Array<Call[] | null>, choices: string[]): Promise<Drive & { pauses: number; afterAnswer: string[] }> {
  await setRow(states);
  let at = -1;
  const pauseOf = (e: Json) => {
    const pause = route === 'compare-stream' ? comparePause(e) : notebookPause(e);
    if (pause && typeof pause.key === 'string' && at < 0) at = MCP_CALLS.length;
    return pause;
  };
  SCRIPT = script;
  process.env.SOURCE_ROUTING = 'in-loop';
  let d: Drive & { pauses: number };
  try {
    const response = route === 'compare-stream'
      ? (await compareStreamRoute.POST(request('/api/compare-stream', streamBody))) as Response
      : (await notebookRoute.POST(request('/api/query-notebook', { query: QUESTION, portal: 'data.example.org' }))) as Response;
    d = await readAnsweringEach(response, choices, pauseOf);
  } finally {
    SCRIPT = null;
    delete process.env.SOURCE_ROUTING;
  }
  assert.ok(at >= 0, 'premise: the run paused');
  return { ...d, afterAnswer: MCP_CALLS.slice(at) };
}

const PACK_LOADED_STATES = { 'nyc-record': 'on', socrata: 'ask-first' };
const PACK_LOADED_SCRIPT: Array<Call[] | null> = [
  [call('call-load-record', 'load_source', { alias: 'nyc_record' })],
  [call('call-load-socrata', 'load_source', { alias: 'socrata' })],
  [PACK_CALL('call-pack-after')],
  null,
];

for (const route of ['compare-stream', 'query-notebook'] as const) {
  test(`GR1-B part 2, GROUP-REFUSAL, flag 1 (red): ${route}, after "Don't enable any of the {n}", a call to a group pack loaded and not yet called sends no request of any kind, its base's tool list included`, async () => {
    const d = await driveCountingAfterPause(route, PACK_LOADED_STATES, PACK_LOADED_SCRIPT, ['off-class']);
    assert.equal(d.pauses, 1, `premise: the run paused ${d.pauses} times`);
    assert.deepEqual(d.decided, [200], 'premise: the group refusal was taken');
    assert.deepEqual(loadsOf(d), [['nyc_record', 'loaded', false], ['socrata', 'declined', true]], 'premise: the run\'s loads');
    const span = spans(traceOf(d)).filter((s) => s.name === 'mcp_tool_call')
      .map((s) => Object.fromEntries(s.attributes.map((a) => [a.key, a.value.stringValue ?? a.value.intValue ?? a.value.boolValue])))
      .find((a) => a['tool.name'] === 'nyc_record__get_data');
    assert.equal(span?.['error.kind'], 'not_offered', 'premise: the pack call is recorded as not sent');
    assert.deepEqual(d.afterAnswer, [], `requests reached the sources after the answer: ${JSON.stringify(d.afterAnswer)}`);
  });
}

test('GR1-B part 2, GROUP-REFUSAL, flag 1 (decoy): the same run answered "Don\'t enable" for Socrata alone sends the pack\'s call after the answer', async () => {
  const d = await driveCountingAfterPause('compare-stream', PACK_LOADED_STATES, PACK_LOADED_SCRIPT, ['off']);
  assert.equal(d.pauses, 1, `premise: the run paused ${d.pauses} times`);
  assert.ok(d.afterAnswer.some((c) => c === '/socrata/mcp tools/call'), `the instrument cannot see a request sent after the answer: ${JSON.stringify(d.afterAnswer)}`);
});

test('GR1-B part 2, GROUP-REFUSAL, flag 1 (pin): a group pack called before the answer is still counted as reached by "Where this question went", and its call after the answer is refused', async () => {
  const d = await driveCountingAfterPause('compare-stream', PACK_LOADED_STATES, [
    [call('call-load-record', 'load_source', { alias: 'nyc_record' })],
    [PACK_CALL('call-pack-before')],
    [call('call-load-socrata', 'load_source', { alias: 'socrata' })],
    [PACK_CALL('call-pack-after')],
    null,
  ], ['off-class']);
  assert.equal(d.pauses, 1, `premise: the run paused ${d.pauses} times`);
  assert.ok(!d.afterAnswer.includes('/socrata/mcp tools/call'), `the pack's call after the answer was sent: ${JSON.stringify(d.afterAnswer)}`);
  const live = (d.events.find((e) => e.type === 'complete' && e.panel === 'withMcp')?.data as Json | undefined)?.flows as Json | undefined;
  assert.ok(live, 'premise: the run carried "Where this question went"');
  const pack = ((live!.reached ?? []) as Array<{ sourceId?: string; calls?: number }>).find((row) => row.sourceId === 'nyc-record');
  assert.equal(pack?.calls, 1, `"Where this question went" counts NYC City Record's calls as ${pack?.calls}: ${JSON.stringify(live!.reached)}`);
});

// --- GR1-B flag 2 (the owner's ruling A, 7495749439): a source called before the answer ----------------------------
//
// The card's ruled lines for a source refused with its group say it "was not used for this question". For a source the
// question called before the reader's "Don't enable any of the {n}" and loaded again after it, that is false. Draft A's
// "again" forms show only when the record holds a call to that source before the answer. A `load_source` step is not a
// call to the source: a source loaded but not called before the answer keeps the card's ruled lines, word for word.
//
// THE SHAPE THAT CAN FAIL, on each side of the condition. Socrata, On at the start, is loaded; in one run it is then
// called on a dataset (counted at the loopback server, so the call is shown sent), in the other it is not. The reader
// answers NYC City Record's pause (the same group) with the group refusal, and the model loads Socrata again, which is
// declined with its group. Both runs hold the same load records in the same order; only the call differs, so a line
// that turned on anything but the call would read the same in both.

const AGAIN_STEP = 'The Socrata source was not used again for this question, because of your answer about another source in its group';
const AGAIN_STEP_UNNAMED = 'A source was not used again for this question, because of your answer about another source in its group';
const AGAIN_RUN = 'did not use the Socrata source again, because of your answer about another source in its group';
const AGAIN_RUN_UNNAMED = 'did not use a source again, because of your answer about another source in its group';
const RULED_STEP = 'The Socrata source was not used for this question, because of your answer about another source in its group';
const RULED_STEP_UNNAMED = 'A source was not used for this question, because of your answer about another source in its group';
const RULED_RUN = 'did not use the Socrata source, because of your answer about another source in its group';
const RULED_RUN_UNNAMED = 'did not use a source, because of your answer about another source in its group';
const NO_SUCH_ALIAS = '{"x":1}';

const CALLED_BEFORE_SCRIPT: Array<Call[] | null> = [
  [call('call-load-socrata', 'load_source', { alias: 'socrata' })],
  [call('call-before', 'socrata__get_data', { type: 'query', dataset_id: BEFORE_DATASET, limit: 1 })],
  [call('call-load-record', 'load_source', { alias: 'nyc_record' })],
  [call('call-load-socrata-again', 'load_source', { alias: 'socrata' })],
  null,
];
const LOADED_NOT_CALLED_SCRIPT: Array<Call[] | null> = [
  [call('call-load-socrata', 'load_source', { alias: 'socrata' })],
  [call('call-load-record', 'load_source', { alias: 'nyc_record' })],
  [call('call-load-socrata-again', 'load_source', { alias: 'socrata' })],
  null,
];
const FLAG2_LOADS = [['socrata', 'loaded', false], ['nyc_record', 'declined', true], ['socrata', 'declined', false]];

async function driveFlag2(route: LiveRoute, script: Array<Call[] | null>): Promise<Drive & { pauses: number; sentBefore: number }> {
  await setRow(GROUP_REFUSAL_STATES);
  const toolCallsBefore = MCP_TOOL_CALLS.length;
  SCRIPT = script;
  process.env.SOURCE_ROUTING = 'in-loop';
  let d: Drive & { pauses: number };
  try {
    const response = route === 'compare-stream'
      ? (await compareStreamRoute.POST(request('/api/compare-stream', streamBody))) as Response
      : (await notebookRoute.POST(request('/api/query-notebook', { query: QUESTION, portal: 'data.example.org' }))) as Response;
    d = await readAnsweringEach(response, ['off-class'], route === 'compare-stream' ? comparePause : notebookPause);
  } finally {
    SCRIPT = null;
    delete process.env.SOURCE_ROUTING;
  }
  const sentBefore = MCP_TOOL_CALLS.slice(toolCallsBefore).filter((c) => c.path === '/socrata/mcp' && c.arguments.dataset_id === BEFORE_DATASET).length;
  assert.equal(d.pauses, 1, `premise: the run paused ${d.pauses} times`);
  assert.deepEqual(d.decided, [200], 'premise: the group refusal was taken');
  assert.deepEqual(loadsOf(d), FLAG2_LOADS, 'premise: the run\'s loads');
  return { ...d, sentBefore };
}

/** The step line and the run's sentence a record's second Socrata load reads, named and with its name removed. */
function againReadings(calls: Json[]): { step: string; stepUnnamed: string; run: string; runUnnamed: string } {
  const loads = calls.filter((c) => c.operationType === 'load_source');
  assert.equal(loads.length, 3, `premise: three load records: ${JSON.stringify(loads)}`);
  const reload = loads[2];
  assert.deepEqual([(reload.args as Json).alias, reload.loadOutcome, reload.loadByGroup], ['socrata', 'declined', true], 'premise: the second Socrata load was refused with its group');
  const unnamed = { ...reload, args: { ...(reload.args as Json), alias: NO_SUCH_ALIAS } };
  const stepOf = (c: Json) => String(streaming.formatToolResult(c.args, undefined, c.name, c.loadOutcome, undefined, c.loadByGroup, c.loadCalledBefore));
  return {
    step: stepOf(reload),
    stepUnnamed: stepOf(unnamed),
    run: String(streaming.buildNarrativeSummary(calls)),
    runUnnamed: String(streaming.buildNarrativeSummary(calls.map((c) => (c === reload ? unnamed : c)))),
  };
}

for (const route of ['compare-stream', 'query-notebook'] as const) {
  test(`GR1-B flag 2 (red): ${route}, a source called before "Don't enable any of the {n}", then loaded again and refused with its group, reads draft A's "again" step line`, async () => {
    const d = await driveFlag2(route, CALLED_BEFORE_SCRIPT);
    assert.equal(d.sentBefore, 1, 'premise: the call before the answer reached Socrata');
    const steps = loadStepLines(d, route);
    assert.equal(steps.length, 3, `premise: three load lines: ${JSON.stringify(steps)}`);
    assert.equal(steps[1], `The ${RECORD_NAME} source was declined when you were asked, so it was not used for this question`, 'the source asked');
    assert.equal(steps[2], AGAIN_STEP, 'the source called before the answer, refused with its group');
  });

  test(`GR1-B flag 2 (pin): ${route}, a source loaded but not called before "Don't enable any of the {n}", then refused with its group, keeps the card's ruled step line`, async () => {
    const d = await driveFlag2(route, LOADED_NOT_CALLED_SCRIPT);
    assert.equal(d.sentBefore, 0, 'premise: no call reached Socrata');
    const steps = loadStepLines(d, route);
    assert.equal(steps.length, 3, `premise: three load lines: ${JSON.stringify(steps)}`);
    assert.equal(steps[2], RULED_STEP, 'a source loaded but not called: the card\'s ruled step line moved');
  });
}

test('GR1-B flag 2 (red; the record, read last): compare-stream, the record of a source called before the answer reads draft A\'s "again" forms in the step line and the run\'s sentence, named and unnamed', async (t) => {
  const d = await driveFlag2('compare-stream', CALLED_BEFORE_SCRIPT);
  assert.equal(d.sentBefore, 1, 'premise: the call before the answer reached Socrata');
  const calls = toolCallsOf(d);
  const before = calls.find((c) => (c.args as Json).dataset_id === BEFORE_DATASET);
  assert.ok(before && before.failed !== true, `premise: the record holds the call before the answer, answered: ${JSON.stringify(before)}`);
  const read = againReadings(calls);
  t.diagnostic(`step: ${read.step}`);
  t.diagnostic(`run: ${read.run}`);
  assert.equal(read.step, AGAIN_STEP, 'the step line, named');
  assert.equal(read.stepUnnamed, AGAIN_STEP_UNNAMED, 'the step line, unnamed');
  assert.ok(read.run.includes(AGAIN_RUN), `the run's sentence, named: ${read.run}`);
  assert.ok(read.runUnnamed.includes(AGAIN_RUN_UNNAMED), `the run's sentence, unnamed: ${read.runUnnamed}`);
  assert.ok(!read.run.includes(RULED_RUN), `the run's sentence still says the source was not used: ${read.run}`);
});

test('GR1-B flag 2 (pin; the record, read last): compare-stream, the record of a source loaded but not called before the answer keeps the card\'s ruled lines in the step line and the run\'s sentence, named and unnamed', async (t) => {
  const d = await driveFlag2('compare-stream', LOADED_NOT_CALLED_SCRIPT);
  assert.equal(d.sentBefore, 0, 'premise: no call reached Socrata');
  const calls = toolCallsOf(d);
  assert.equal(calls.filter((c) => c.operationType !== 'load_source').length, 0, `premise: the record holds no call but loads: ${JSON.stringify(calls)}`);
  const read = againReadings(calls);
  t.diagnostic(`step: ${read.step}`);
  t.diagnostic(`run: ${read.run}`);
  assert.equal(read.step, RULED_STEP, 'the step line, named');
  assert.equal(read.stepUnnamed, RULED_STEP_UNNAMED, 'the step line, unnamed');
  assert.ok(read.run.includes(RULED_RUN), `the run's sentence, named: ${read.run}`);
  assert.ok(read.runUnnamed.includes(RULED_RUN_UNNAMED), `the run's sentence, unnamed: ${read.runUnnamed}`);
  assert.ok(!read.run.includes(AGAIN_RUN), `the run's sentence says "again" for a source never called: ${read.run}`);
});
