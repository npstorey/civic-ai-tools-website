// socrata-mcp-server#110, and the hosted CKAN server's key after it: the website
// sends `X-Trusted-Client-Key` to each of the two servers with that server's own
// key, and a key goes nowhere else.
//
// THE RULE. With `SOCRATA_TRUSTED_CLIENT_KEY` set, every request the website
// makes to the Socrata MCP server carries its value as `X-Trusted-Client-Key`;
// with `CKAN_TRUSTED_CLIENT_KEY` set, every request to the CKAN MCP server
// carries that one's (each server exempts a request whose header equals its own
// key from its per-caller limits). Each value is a secret: neither server
// receives the other's, no other server receives either, and neither appears in
// anything the website writes for a run — no response a route streams (the
// trace, the publish inputs, the notebook), no record package built from that
// trace, no request to the model, no log line.
//
// WHAT IS DRIVEN. The REAL `/api/compare-stream`, `/api/compare`,
// `/api/query-notebook` and `/api/evidence/[slug]/replay` handlers, through the
// real MCP client, the real loop core, the real trace builder and the real
// packager, as in `a-run-records-its-inputs-driven.test.ts`. The model is a
// loopback server that makes three calls and then answers: one of the Socrata
// server's own tools, one of the CKAN server's own, and one of a pack's (NYC
// City Record, whose calls go to its base, the Socrata server). The Socrata,
// CKAN and Data Commons servers are one loopback MCP server on three paths that
// records every request's headers. Stubs, each scoped to what needs a
// request scope, a sign-in provider, a sandbox or a database: `next/headers`,
// `next-auth`, `@/lib/auth`, `@/lib/sandbox` (an executor that returns the
// notebook it was given), and, for the replay route only, `@/lib/db`,
// `@/lib/storage` and `@/lib/evidence/sealed-access` (one record row and its
// package).
//
// A PACK OVER THE CKAN SERVER is not driven here: the inventory holds none, and
// the site refuses to serve one (`servedSourceMapOf`). Its routing to the CKAN
// server's own object, key included, is asserted in
// `src/lib/mcp/registry.test.ts`.
//
// THE DECOYS. Each key is a fresh random value per run (`decoy-…`), never a real
// key, and the two differ, so a key at the wrong server cannot read as the right
// one. The byte search runs over each one's plain form and its Base64 form.
//
// WHAT MAKES THE SEARCH ABLE TO FAIL. Two premises run before it: each decoy is
// shown arriving at its server (so the value really flowed through the
// code under test), and a canary line logged inside the capture is found by the
// same search (so the capture sees what the website logs).
//
// The unset case — no header at all — is asserted in
// `src/lib/mcp/registry.test.ts`: the client builds its registry once at module
// load, so one process holds one configuration.
//
// No live endpoint, no credential: every key is a placeholder and every address
// is loopback.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import * as nodeModule from 'node:module';
import type { AddressInfo } from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';

// `module.registerHooks()` is Node 22.15+ but not in the pinned `@types/node`.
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

const formsOf = (key: string) => [key, Buffer.from(key, 'utf8').toString('base64')];
const SOCRATA_DECOY = `decoy-socrata-trusted-client-key-${randomBytes(12).toString('hex')}`;
const CKAN_DECOY = `decoy-ckan-trusted-client-key-${randomBytes(12).toString('hex')}`;
const CANARY = `canary-${randomBytes(8).toString('hex')}`;

const PORTAL = 'data.example.org';
const QUESTION = 'How many potholes were reported in 2025?';
const ANSWER = 'One figure was retrieved.';

// --- The log capture: every console method and both streams --------------------

const CAPTURED: string[] = [];
const render = (args: unknown[]) => args.map((a) => {
  if (typeof a === 'string') return a;
  if (a instanceof Error) return `${a.name}: ${a.message}\n${a.stack ?? ''}`;
  try { return JSON.stringify(a); } catch { return String(a); }
}).join(' ');
for (const method of ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const) {
  const original = console[method].bind(console);
  console[method] = (...args: unknown[]) => { CAPTURED.push(render(args)); original(...args); };
}
for (const stream of [process.stdout, process.stderr]) {
  const original = stream.write.bind(stream) as (...args: unknown[]) => boolean;
  stream.write = ((chunk: unknown, ...rest: unknown[]) => {
    CAPTURED.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString('utf8'));
    return original(chunk, ...rest);
  }) as typeof stream.write;
}

// --- The outbound recorder: loopback only -----------------------------------

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  if (url.hostname !== '127.0.0.1') throw new TypeError('fetch failed');
  return realFetch(input, init);
}) as typeof fetch;

// --- Module hooks ------------------------------------------------------------

interface Globals { __trustedKeyReplay: { row: Record<string, unknown> | null; packages: Record<string, unknown> }; __notebookSession: unknown }
const globals = globalThis as unknown as Globals;
globals.__trustedKeyReplay = { row: null, packages: {} };
globals.__notebookSession = null;

const STUB_PREFIX = 'file:///trusted-client-key-stub/';
const DRIVER_URL = pathToFileURL(path.join(SRC, 'lib/sandbox/driver.ts')).href;
const STUB_SOURCE: Record<string, string> = {
  'next/headers': `export async function headers() { return new Headers({ 'x-forwarded-for': '203.0.113.45' }); }`,
  'next-auth': `export async function getServerSession() { return globalThis.__notebookSession ?? null; }`,
  '@/lib/auth': `export const authOptions = {};`,
  '@/lib/sandbox': `
     import { NotebookExecutionError } from ${JSON.stringify(DRIVER_URL)};
     export { NotebookExecutionError };
     export async function executeNotebook(notebook) {
       return { notebook, sandboxId: 'fixture-sandbox', executionDuration_ms: 1, pythonVersion: '3.13.0', libraries: {} };
     }`,
};
// Stubbed for the replay route alone: one record row, its package, readable.
const REPLAY_ROUTE_URL = pathToFileURL(path.join(SRC, 'app/api/evidence/[slug]/replay/route.ts')).href;
const REPLAY_STUB_SOURCE: Record<string, string> = {
  '@/lib/evidence/sealed-access': `export async function canReadRecord() { return true; }`,
  '@/lib/storage': `export async function getPackage(key) { return globalThis.__trustedKeyReplay.packages[key] ?? null; }`,
  '@/lib/db': `
    export const db = {
      select() {
        const chain = { from: () => chain, where: () => chain, limit: async () => [globalThis.__trustedKeyReplay.row] };
        return chain;
      },
    };`,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    const parent = (context as { parentURL?: string }).parentURL;
    if (parent === REPLAY_ROUTE_URL && Object.hasOwn(REPLAY_STUB_SOURCE, specifier)) {
      return { url: `${STUB_PREFIX}replay/${encodeURIComponent(specifier)}.mjs`, format: 'module', shortCircuit: true };
    }
    if (Object.hasOwn(STUB_SOURCE, specifier)) {
      return { url: `${STUB_PREFIX}${encodeURIComponent(specifier)}.mjs`, format: 'module', shortCircuit: true };
    }
    if (specifier === 'next/server') return nextResolve('next/server.js', context);
    if (specifier.startsWith('@/')) {
      const base = path.join(SRC, specifier.slice(2));
      for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        try {
          if (fs.statSync(candidate).isFile()) return { url: pathToFileURL(candidate).href, shortCircuit: true };
        } catch { /* next extension */ }
      }
      throw new Error(`trusted-client-key test hook: cannot resolve ${specifier}`);
    }
    if (specifier.startsWith('.') && !path.extname(specifier) && parent?.startsWith('file:')) {
      const base = path.resolve(path.dirname(fileURLToPath(parent)), specifier);
      for (const candidate of [`${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        if (fs.existsSync(candidate)) return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith(`${STUB_PREFIX}replay/`)) {
      const key = decodeURIComponent(url.slice(`${STUB_PREFIX}replay/`.length).replace(/\.mjs$/, ''));
      return { format: 'module', source: REPLAY_STUB_SOURCE[key], shortCircuit: true };
    }
    if (url.startsWith(STUB_PREFIX)) {
      const key = decodeURIComponent(url.slice(STUB_PREFIX.length).replace(/\.mjs$/, ''));
      return { format: 'module', source: STUB_SOURCE[key], shortCircuit: true };
    }
    if (url.startsWith('file:') && url.endsWith('.json')) {
      const json = fs.readFileSync(fileURLToPath(url), 'utf8');
      return { format: 'module', source: `export default ${json};`, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const { consentCookieForTests } = (await import('../../lib/sources/consent-cookie-for-tests.ts')) as typeof import('../../lib/sources/consent-cookie-for-tests.ts');

// --- The loopback MCP sources, recording every request's headers ---------------

interface Received { path: string; method: string; tool?: string; args?: Record<string, unknown>; headers: http.IncomingHttpHeaders }
const RECEIVED: Received[] = [];
// The Socrata path answers its handshake and its list as the server at its pinned release does, so a pack's base check matches.
const GR = JSON.parse(fs.readFileSync(path.join(SRC, 'lib/mcp/fixtures/socrata-tools-at-gr.json'), 'utf8')) as { serverInfo: { name: string; version: string }; tools: unknown[] };
const ONE_ROW = JSON.stringify({ data: [{ count: '512' }], total_rows: 1 });
const SOCRATA_PATH = '/socrata/mcp';
const CKAN_PATH = '/ckan/mcp';
const DATA_COMMONS_PATH = '/dc/mcp';
const mcp = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const msg = body ? (JSON.parse(body) as { id?: unknown; method?: string; params?: { name?: string; arguments?: Record<string, unknown> } }) : {};
  const at = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
  RECEIVED.push({
    path: at,
    method: req.method === 'DELETE' ? 'DELETE' : (msg.method ?? ''),
    ...(msg.method === 'tools/call' ? { tool: msg.params?.name, args: msg.params?.arguments } : {}),
    headers: req.headers,
  });
  if (req.method === 'DELETE' || msg.id === undefined) { res.writeHead(202); res.end(); return; }
  const reply = (payload: Record<string, unknown>) => JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...payload });
  if (msg.method === 'initialize') {
    res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'trusted-key-fixture' });
    res.end(reply({ result: { protocolVersion: '2024-11-05', capabilities: { tools: {}, prompts: {} }, serverInfo: at === SOCRATA_PATH ? GR.serverInfo : { name: 'trusted-key-fixture', version: '0' } } }));
    return;
  }
  if (msg.method === 'tools/list') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(reply({ result: { tools: at === SOCRATA_PATH ? GR.tools : [] } }));
    return;
  }
  if (msg.method === 'prompts/get') {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`event: message\ndata: ${reply({ result: { messages: [{ content: { type: 'text', text: 'Fixture skill guidance.' } }] } })}\n\n`);
    return;
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.end(`event: message\ndata: ${reply({ result: { content: [{ type: 'text', text: ONE_ROW }] } })}\n\n`);
});
await new Promise<void>((resolve) => mcp.listen(0, '127.0.0.1', () => resolve()));
mcp.unref();
const MCP_ORIGIN = `http://127.0.0.1:${(mcp.address() as AddressInfo).port}`;

// --- The loopback model: a call of each kind, then the answer ------------------

const PACK_DATASET = 'dg92-zbpx';

const MODEL_REQUESTS: string[] = [];
const model = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf8');
    MODEL_REQUESTS.push(`${JSON.stringify(req.headers)}\n${raw}`);
    const body = JSON.parse(raw) as Record<string, unknown>;
    const messages = (body.messages ?? []) as Array<{ role?: string }>;
    const pickTools = Array.isArray(body.tools) && body.tools.length > 0 && !messages.some((m) => m.role === 'tool');
    const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
    if (body.stream === true) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const frame = (payload: Record<string, unknown>) =>
        `data: ${JSON.stringify({ id: 'chatcmpl-tk', object: 'chat.completion.chunk', created: 1, model: 'fake/model', ...payload })}\n\n`;
      res.write(frame({ choices: [{ index: 0, delta: { content: ANSWER }, finish_reason: null }] }));
      res.write(frame({ choices: [], usage }));
      res.end('data: [DONE]\n\n');
      return;
    }
    const toolCalls = [
      { id: 'call-socrata', type: 'function', function: { name: 'socrata__get_data', arguments: JSON.stringify({ type: 'query', dataset_id: 'aaaa-1111', limit: 1 }) } },
      { id: 'call-ckan', type: 'function', function: { name: 'ckan__ckan_package_search', arguments: JSON.stringify({ server_url: 'https://ckan-portal.example.org', q: 'potholes' }) } },
      { id: 'call-pack', type: 'function', function: { name: 'nyc_record__get_data', arguments: JSON.stringify({ type: 'query', dataset_id: PACK_DATASET, limit: 1 }) } },
    ];
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      id: 'chatcmpl-tk',
      object: 'chat.completion',
      created: 1,
      model: 'fake/model',
      choices: [{
        index: 0,
        message: { role: 'assistant', content: pickTools ? null : ANSWER, ...(pickTools ? { tool_calls: toolCalls } : {}) },
        finish_reason: pickTools ? 'tool_calls' : 'stop',
      }],
      usage,
    }));
  });
});
await new Promise<void>((resolve) => model.listen(0, '127.0.0.1', () => resolve()));
model.unref();
const MODEL_ORIGIN = `http://127.0.0.1:${(model.address() as AddressInfo).port}`;

// --- Environment, before any app module loads ----------------------------------

for (const name of [
  'DATA_COMMONS_API_KEY', 'BOSTON_OPENCONTEXT_MCP_URL', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL',
  'MODEL_API_KEY', 'OPENAI_API_KEY', 'MODEL_API_KIND', 'MODEL_API_AUTH', 'MODEL_API_VERSION', 'KV_REST_API_URL',
  'KV_REST_API_TOKEN', 'EXECUTOR_DRIVER', 'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING',
  'SOURCE_ROUTING',
]) {
  delete process.env[name];
}
process.env.RATE_LIMIT_SECRET = 'fixture';
process.env.SOCRATA_MCP_URL = `${MCP_ORIGIN}${SOCRATA_PATH}`;
process.env.SOCRATA_TRUSTED_CLIENT_KEY = SOCRATA_DECOY;
process.env.CKAN_MCP_URL = `${MCP_ORIGIN}${CKAN_PATH}`;
process.env.CKAN_TRUSTED_CLIENT_KEY = CKAN_DECOY;
process.env.DATA_COMMONS_MCP_URL = `${MCP_ORIGIN}${DATA_COMMONS_PATH}`;
process.env.OPENROUTER_API_KEY = 'placeholder-model-key-trusted-key';
process.env.MODEL_API_BASE_URL = `${MODEL_ORIGIN}/v1`;
process.env.MODEL_CATALOG = JSON.stringify([
  {
    id: 'fixture-fast', name: 'Fixture Model', provider: 'Example Provider', supports_tools: true,
    endpointModel: 'example-fixture-deployment', model: 'vendor/model-fixture-1', default: true, evaluator: 1,
  },
]);
const { REFERENCE_IDENTITY_ENV } = await import('../../lib/evidence/reference-identity-fixture.ts');
for (const [name, value] of Object.entries(REFERENCE_IDENTITY_ENV)) process.env[name] ??= value;
process.env.PUBLISHER_KEY_ID = 'platform:test-suite-kid';

const { _resetDefaultModelClientForTests } = await import('../../lib/model-client.ts');
_resetDefaultModelClientForTests();
const { buildEvidencePackage } = await import('../../lib/evidence/packager.ts');

// --- The drives -------------------------------------------------------------------

type Handler = (request: Request, ctx?: unknown) => Promise<Response>;
const post = (route: string, body: unknown) =>
  new Request(`http://localhost${route}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: consentCookieForTests() }, body: JSON.stringify(body) });

interface Drive { name: string; status: number; body: string; requests: Received[] }
const DRIVES: Drive[] = [];
async function drive(name: string, run: () => Promise<Response>): Promise<Drive> {
  const from = RECEIVED.length;
  const response = await run();
  const body = await response.text();
  const d = { name, status: response.status, body, requests: RECEIVED.slice(from) };
  DRIVES.push(d);
  return d;
}

function signedIn(handler: Handler): Handler {
  return async (...args) => {
    globals.__notebookSession = { user: { id: 'fixture-account' } };
    try { return await handler(...args); } finally { globals.__notebookSession = null; }
  };
}

const compareStream = (await import('./compare-stream/route.ts')) as unknown as { POST: Handler };
const compare = (await import('./compare/route.ts')) as unknown as { POST: Handler };
const notebook = (await import('./query-notebook/route.ts')) as unknown as { POST: Handler };
const replayRoute = (await import('./evidence/[slug]/replay/route.ts')) as unknown as { POST: Handler };

console.warn(`[trusted-key test] capture premise: ${CANARY}`);

const COMPARE_STREAM = await drive('/api/compare-stream', () =>
  compareStream.POST(post('/api/compare-stream', { query: QUESTION, model: 'fixture-fast', portal: PORTAL, mcpOnly: true })));
const COMPARE = await drive('/api/compare', () =>
  compare.POST(post('/api/compare', { query: QUESTION, model: 'fixture-fast', portal: PORTAL })));
const NOTEBOOK = await drive('/api/query-notebook', () =>
  signedIn(notebook.POST)(post('/api/query-notebook', { query: QUESTION, portal: PORTAL })));

// --- Readers -------------------------------------------------------------------------

type Json = Record<string, unknown>;
function events(d: Drive): Json[] {
  return d.body.split('\n').filter((l) => l.startsWith('data: ')).flatMap((l) => {
    try { return [JSON.parse(l.slice('data: '.length)) as Json]; } catch { return []; }
  });
}
function traceOf(d: Drive): Json {
  const all = events(d);
  const trace = (all.find((e) => e.type === 'trace')?.data ?? all.find((e) => e.type === 'publish_inputs')?.trace) as Json | undefined;
  assert.ok(trace, `${d.name}: premise — the route emitted no trace:\n${d.body.slice(0, 600)}`);
  return trace!;
}
function toolCallsOf(d: Drive): Array<{ name: string; args: Record<string, unknown> }> {
  return events(d).filter((e) => e.type === 'phase_a_tool_call' || e.type === 'tool_call').map((e) => ({
    name: e.name as string,
    args: (e.args ?? {}) as Record<string, unknown>,
  }));
}

// The record package each streaming route's trace becomes at publish, by the real packager.
const PACKAGES: Array<{ name: string; bytes: string }> = [];
for (const d of [COMPARE_STREAM, NOTEBOOK]) {
  const { pkg } = buildEvidencePackage({
    trace: traceOf(d),
    prompt: QUESTION,
    output: ANSWER,
    toolCalls: toolCallsOf(d) as never,
    model: 'vendor/model-fixture-1',
    tokenUsage: { promptTokens: 10, completionTokens: 5 },
    promptVisibility: 'full_text',
    title: 'Potholes',
    summary: 'Potholes.',
    type: 'content/analysis/v1',
    captureMethod: 'chat-flow-stream',
    contentProfile: 'datHere',
    extensions: { 'org.civicaitools.notebook': { nbformat: 4, nbformat_minor: 5, cells: [], metadata: {} } },
  });
  PACKAGES.push({ name: `record built from ${d.name}`, bytes: JSON.stringify(pkg) });
}

// The replay of that record, through the real replay route.
const REPLAY_PACKAGE = JSON.parse(PACKAGES[0].bytes) as Json;
globals.__trustedKeyReplay.packages['pkg/tk.json'] = REPLAY_PACKAGE;
globals.__trustedKeyReplay.row = { id: 'rec-tk', slug: 'tk', basePackageStorageKey: 'pkg/tk.json', visibility: 'public', creatorId: 'fixture-account' };
const REPLAY = await drive('/api/evidence/[slug]/replay', () =>
  signedIn(replayRoute.POST)(post('/api/evidence/tk/replay', { modelApiKey: 'placeholder-model-key-trusted-key-replay' }), { params: Promise.resolve({ slug: 'tk' }) }));

// --- Each server receives its own key ------------------------------------------------

const KEYED = [
  { server: 'Socrata', path: SOCRATA_PATH, key: SOCRATA_DECOY, tool: 'get_data' },
  { server: 'CKAN', path: CKAN_PATH, key: CKAN_DECOY, tool: 'ckan_package_search' },
] as const;

for (const d of [COMPARE_STREAM, COMPARE, NOTEBOOK, REPLAY]) {
  for (const { server, path: at, key, tool } of KEYED) {
    test(`${d.name}: every request to the ${server} server carries X-Trusted-Client-Key with that server's configured value`, () => {
      assert.equal(d.status, 200, `${d.name}: premise — the route answered:\n${d.body.slice(0, 600)}`);
      const requests = d.requests.filter((r) => r.path === at);
      assert.ok(requests.some((r) => r.tool === tool), `${d.name}: premise — the run called ${tool} (saw ${JSON.stringify(requests.map((r) => [r.method, r.tool]))})`);
      for (const r of requests) {
        assert.equal(r.headers['x-trusted-client-key'], key, `${d.name}: a ${r.method} request to the ${server} server lacked its key`);
      }
    });
  }

  test(`${d.name}: a pack's call carries the key of the server it is sent to`, () => {
    const calls = d.requests.filter((r) => r.method === 'tools/call' && r.args?.dataset_id === PACK_DATASET);
    assert.deepEqual(calls.map((r) => [r.path, r.tool]), [[SOCRATA_PATH, 'get_data']], `${d.name}: premise — the pack's call reached its base once`);
    assert.equal(calls[0].headers['x-trusted-client-key'], SOCRATA_DECOY);
  });
}

for (const { server, path: at, key } of KEYED) {
  test(`the runs made more than one kind of request to the ${server} server, and each carried its key`, () => {
    const requests = RECEIVED.filter((r) => r.path === at);
    const methods = new Set(requests.map((r) => r.method));
    assert.ok(methods.has('tools/call'), `premise — a tool call reached ${server}`);
    assert.ok(methods.size >= 2, `premise — more than tool calls were sent (the handshake): ${[...methods].join(', ')}`);
    for (const r of requests) assert.equal(r.headers['x-trusted-client-key'], key, r.method);
  });
}

test('neither server receives the other\'s key, and no other server and no model request receives either', () => {
  assert.notEqual(SOCRATA_DECOY, CKAN_DECOY, 'premise — the two keys differ');
  for (const { server, path: at, key } of KEYED) {
    const elsewhere = RECEIVED.filter((r) => r.path !== at);
    for (const other of [...KEYED.map((k) => k.path), DATA_COMMONS_PATH].filter((p) => p !== at)) {
      assert.ok(elsewhere.some((r) => r.path === other), `premise — ${other} was reached`);
    }
    for (const r of elsewhere) {
      assert.ok(!formsOf(key).some((f) => JSON.stringify(r.headers).includes(f)), `${r.path} ${r.method} received the ${server} key's bytes`);
    }
    assert.ok(MODEL_REQUESTS.length > 0, 'premise — the model was asked');
    for (const raw of MODEL_REQUESTS) assert.ok(!formsOf(key).some((f) => raw.includes(f)), `a model request carried the ${server} key`);
  }
  for (const r of RECEIVED.filter((x) => !KEYED.some((k) => k.path === x.path))) {
    assert.ok(!('x-trusted-client-key' in r.headers), `${r.path} ${r.method} received X-Trusted-Client-Key`);
  }
});

// --- Each key is in nothing the website writes ---------------------------------------

test('the capture sees what the website logs (premise of the byte search)', () => {
  assert.ok(CAPTURED.some((line) => line.includes(CANARY)), 'the canary line was not captured');
  assert.ok(CAPTURED.length > 1, 'premise — the routes logged during the drives');
});

for (const { server, path: at, key } of KEYED) {
  test(`the ${server} key appears in no route response, record package, or log line written for a run`, () => {
    assert.ok(RECEIVED.some((r) => r.path === at && r.headers['x-trusted-client-key'] === key), `premise — the key arrived at the ${server} server`);
    const haystacks: Array<{ name: string; text: string }> = [
      ...DRIVES.map((d) => ({ name: `${d.name} response`, text: d.body })),
      ...PACKAGES.map((p) => ({ name: p.name, text: p.bytes })),
      { name: 'log output', text: CAPTURED.join('\n') },
    ];
    const records = haystacks.filter((h) => h.name.startsWith('record built from'));
    assert.ok(records.length > 0 && records.every((h) => h.text.includes(`${MCP_ORIGIN}${at}`)), `premise — each record names the ${server} server's address`);
    for (const { name, text } of haystacks) {
      for (const form of formsOf(key)) {
        assert.ok(!text.includes(form), `${name} carries the ${server} trusted-client key`);
      }
    }
  });
}
