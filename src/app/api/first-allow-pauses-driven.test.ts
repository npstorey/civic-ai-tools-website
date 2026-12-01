// S4 W4-K3 (npstorey/civic-ai-tools#335; K3 option A): after a first Allow, a data question's first source load
// pauses where it ran before.
//
// THE RULE. On a site that can ask at the pause (in-loop routing and the decision store set), the first-consent card's
// Allow enables no source: every configured source starts not answered yet, so the first load of any source asks the
// reader (`ConsentPause`). Before K3 the first Allow also enabled Socrata and CKAN (C7 C), and a load of either ran with
// no pause.
//
// WHAT IS DRIVEN. The first Allow is the REAL client's (`refreshConsent`, then `allowConsent`, from
// `useSourceConsent.ts`) against the REAL `/api/sources/consent`, `/api/flows` and decision handlers, so the states the
// question meets are the ones the first Allow wrote, never a fixture that sets them. The question then goes through the
// REAL `/api/compare-stream` handler with the real gate, prompt composer, MCP client and loop core, as
// `all-ask-first-driven.test.ts` drives it. The model is a loopback server that loads Socrata, then answers; the three
// sources are one loopback MCP server on three paths. STUBS: `next/headers`, `next-auth` and `@/lib/auth` (a session per
// drive: a `dbId` for the row, none for the cookie); the consent row store (in memory); `@vercel/kv` (the fake store).
//
// THE SHAPE THAT CAN FAIL. The model loads SOCRATA, one of the two sources the base's first Allow enabled, so the base
// runs that load with no pause and this suite is red there. A model that loaded Data Commons would pause at the base too,
// and could not tell the two apart. The contrast drive is a reader who enabled Socrata in Settings before Allow: the
// same load runs with no pause on both trees, so "no pause" is a reading this drive can produce.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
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

const QUESTION = 'How many building permits did the city issue in 2025?';
const ANSWER = 'One figure was retrieved.';
const DB_ID = 'f1257a11-0000-4000-8000-00000000c3a0';
const SIGNED_IN_ROW = { user: { id: 'gh-fixture-k3', dbId: DB_ID } };
const ORIGIN = 'https://site.fixture.example';

// --- The outbound recorder: loopback only -------------------------------------------

const realFetch = globalThis.fetch;
const loopbackFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  if (url.hostname !== '127.0.0.1') throw new TypeError('fetch failed');
  return realFetch(input, init);
}) as typeof fetch;
globalThis.fetch = loopbackFetch;

// --- Module hooks ----------------------------------------------------------------------

interface Row { userId: string; states: Record<string, { state: string; since: string }>; flowsHash: string; flowsStatement: unknown; consentedAt: Date; updatedAt: Date }
interface Globals {
  __k3Pauses: { session: unknown; rows: Map<string, Row> };
  __w2DecisionKv: FakeDecisionKv;
}
const globals = globalThis as unknown as Globals;
globals.__k3Pauses = { session: null, rows: new Map() };
globals.__w2DecisionKv = new FakeDecisionKv();

const STUB_PREFIX = 'file:///civic-k3-pauses-stub/';
const STUB_SOURCE: Record<string, string> = {
  'next/headers': `export async function headers() { return new Headers({ 'x-forwarded-for': '203.0.113.93' }); }`,
  'next-auth': `export async function getServerSession() { return globalThis.__k3Pauses.session; }`,
  '@/lib/auth': `export const authOptions = {};`,
  '@vercel/kv': FAKE_VERCEL_KV_MODULE,
  '@/lib/sources/consent-store': `
    const rows = () => globalThis.__k3Pauses.rows;
    export async function readConsentRow(userId) { const row = rows().get(userId); return row ? structuredClone(row) : null; }
    export async function writeConsentRow(userId, row) {
      const prior = rows().get(userId);
      const now = new Date();
      rows().set(userId, structuredClone({ userId, states: row.states, flowsHash: row.flowsHash, flowsStatement: row.flowsStatement, consentedAt: prior?.consentedAt ?? now, updatedAt: now }));
    }
    export async function deleteConsentRow(userId) { rows().delete(userId); }`,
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
      if (file === null) throw new Error(`K3 pauses test hook: cannot resolve ${specifier}`);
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
    if (url.startsWith('file:') && url.endsWith('.json')) {
      return { format: 'module', source: `export default ${fs.readFileSync(fileURLToPath(url), 'utf8')};`, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

// --- The loopback MCP sources ------------------------------------------------------------

const RECEIVED: string[] = [];
const ONE_ROW = JSON.stringify({ data: [{ count: '41' }], total_rows: 1 });
const mcp = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const msg = body ? (JSON.parse(body) as { id?: unknown; method?: string }) : {};
  RECEIVED.push(`${new URL(req.url ?? '/', 'http://127.0.0.1').pathname} ${msg.method ?? ''}`);
  if (msg.id === undefined) { res.writeHead(202); res.end(); return; }
  const reply = (payload: Record<string, unknown>) => JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...payload });
  if (msg.method === 'initialize') {
    res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'civic-k3' });
    res.end(reply({ result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'civic-k3-fixture', version: '0' } } }));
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

// --- The loopback model: load Socrata, then answer ---------------------------------------

type Call = { id: string; type: 'function'; function: { name: string; arguments: string } };
const call = (id: string, name: string, args: Record<string, unknown>): Call => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });

function turnFor(body: Json): Call[] | null {
  const tools = ((body.tools ?? []) as Array<{ function: { name: string } }>).map((t) => t.function.name);
  const assistantTurns = ((body.messages ?? []) as Array<{ role?: string }>).filter((m) => m.role === 'assistant').length;
  if (assistantTurns === 0 && tools.includes('load_source')) return [call('call-load-socrata', 'load_source', { alias: 'socrata' })];
  return null;
}

const model = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Json;
    const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
    if (body.stream === true) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const frame = (payload: Json) => `data: ${JSON.stringify({ id: 'chatcmpl-k3', object: 'chat.completion.chunk', created: 1, model: 'fake/model', ...payload })}\n\n`;
      res.write(frame({ choices: [{ index: 0, delta: { content: ANSWER }, finish_reason: null }] }));
      res.write(frame({ choices: [], usage }));
      res.end('data: [DONE]\n\n');
      return;
    }
    const toolCalls = turnFor(body);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      id: 'chatcmpl-k3', object: 'chat.completion', created: 1, model: 'fake/model',
      choices: [{ index: 0, message: { role: 'assistant', content: toolCalls ? null : ANSWER, ...(toolCalls ? { tool_calls: toolCalls } : {}) }, finish_reason: toolCalls ? 'tool_calls' : 'stop' }],
      usage,
    }));
  });
});
await new Promise<void>((resolve) => model.listen(0, '127.0.0.1', () => resolve()));
model.unref();
const MODEL_ORIGIN = `http://127.0.0.1:${(model.address() as AddressInfo).port}`;

// --- Environment, before any app module loads: a site that can ask, with Socrata, Data Commons and CKAN ----------------

for (const name of [
  'DATA_COMMONS_API_KEY', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL', 'MODEL_API_KEY', 'OPENAI_API_KEY',
  'MODEL_API_KIND', 'MODEL_API_AUTH', 'EXECUTOR_DRIVER', 'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING',
  'NYS_LEGISLATION_HOSTING', 'BOSTON_OPENCONTEXT_MCP_URL', 'APP_HOST', 'NEXTAUTH_URL', 'DATABASE_URL',
  'NEXT_PUBLIC_ANALYTICS_SERVICE', 'NEXT_PUBLIC_ANALYTICS_ID', 'NEXT_PUBLIC_GA_MEASUREMENT_ID',
]) delete process.env[name];
process.env.RATE_LIMIT_SECRET = 'fixture';
process.env.SOURCE_ROUTING = 'in-loop';
process.env.KV_REST_API_URL = 'https://kv.fixture.example';
process.env.KV_REST_API_TOKEN = 'fixture-kv-token';
process.env.SOCRATA_MCP_URL = `${MCP_ORIGIN}/socrata/mcp`;
process.env.DATA_COMMONS_MCP_URL = `${MCP_ORIGIN}/dc/mcp`;
process.env.CKAN_MCP_URL = `${MCP_ORIGIN}/ckan/mcp`;
process.env.OPENROUTER_API_KEY = 'fixture';
process.env.MODEL_API_BASE_URL = `${MODEL_ORIGIN}/v1`;
process.env.MODEL_CATALOG = JSON.stringify([
  { id: 'fixture-fast', name: 'Fixture Model', provider: 'Example Provider', supports_tools: true, endpointModel: 'example-fixture-deployment', model: 'vendor/model-fixture-1', default: true, evaluator: 1 },
]);
const { REFERENCE_IDENTITY_ENV } = await import('../../lib/evidence/reference-identity-fixture.ts');
for (const [name, value] of Object.entries(REFERENCE_IDENTITY_ENV)) process.env[name] ??= value;
process.env.PUBLISHER_KEY_ID = 'platform:test-suite-kid';

const { _resetDefaultModelClientForTests } = await import('../../lib/model-client.ts');
_resetDefaultModelClientForTests();
const compareStreamRoute = (await import('./compare-stream/route.ts')) as Mod;
const consentRoute = (await import('./sources/consent/route.ts')) as Mod;
const flowsRoute = (await import('./flows/route.ts')) as Mod;
const decisionRoute = (await import('./sources/consent/decision/route.ts')) as Mod;
const client = (await import('../../components/sources/useSourceConsent.ts')) as Mod;

// --- The first Allow, as the page's client sends it -----------------------------------------

type Store = 'row' | 'cookie';
const sessionFor = (store: Store) => (store === 'row' ? SIGNED_IN_ROW : null);

/**
 * The page's client, against the real handlers: `refreshConsent` (the marked read, the statement, the routing), then,
 * when `before` names one, a source enabled in Settings before the consent (`setSourceState`, kept on the page), then
 * `allowConsent`. Returns the cookie the browser then holds (signed out), and the states the route stored, read back.
 */
async function firstAllow(store: Store, before?: string): Promise<{ cookie?: string; stored: Record<string, string>; inForce: boolean; configured: string[] }> {
  globals.__k3Pauses.session = sessionFor(store);
  globals.__k3Pauses.rows.clear();
  const jar = new Map<string, string>();
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, ORIGIN);
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    const cookie = [...jar].map(([n, v]) => `${n}=${v}`).join('; ');
    if (cookie) headers.set('cookie', cookie);
    const body = typeof init?.body === 'string' && method !== 'GET' ? init.body : undefined;
    const request = new Request(url.href, { method, headers, ...(body ? { body } : {}) });
    let response: Response;
    if (url.pathname === '/api/flows') response = await flowsRoute.GET(request);
    else if (url.pathname === '/api/sources/consent/decision') response = await decisionRoute[method](request);
    else if (url.pathname === '/api/sources/consent') response = await consentRoute[method](request);
    else response = new Response('{}', { status: 599 });
    const set = response.headers.get('set-cookie');
    if (set) {
      const pair = set.split(';')[0];
      jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
    }
    return response;
  }) as typeof fetch;
  try {
    await client.refreshConsent();
    const snapshot = client.consentSnapshot();
    assert.equal(snapshot.status?.inForce, false, `premise (${store}): no consent is stored before the first Allow`);
    assert.equal(snapshot.routing, 'in-loop', 'premise: the site routes in loop');
    assert.equal(snapshot.store, true, 'premise: the decision store is set');
    if (before) assert.equal(await client.setSourceState(before, 'on'), true, `premise: ${before} enabled in Settings before the consent`);
    assert.equal(await client.allowConsent(), true, `premise (${store}): the client's Allow wrote`);
    const read = (await (await fetch('/api/sources/consent?firstAllow=named')).json()) as { inForce: boolean; states?: Record<string, { state: string }> };
    const configured = (((await (await fetch('/api/flows')).json()) as { sources: Array<{ sourceId: string }> }).sources).map((s) => s.sourceId);
    return {
      ...(jar.size > 0 ? { cookie: [...jar].map(([n, v]) => `${n}=${v}`).join('; ') } : {}),
      stored: Object.fromEntries(Object.entries(read.states ?? {}).map(([id, s]) => [id, s.state])),
      inForce: read.inForce,
      configured,
    };
  } finally {
    globalThis.fetch = loopbackFetch;
  }
}

// --- One question through /api/compare-stream ------------------------------------------------

interface Drive { status: number; body: string; events: Json[]; decided: number[]; received: string[] }

const parse = (line: string): Json | null => {
  if (!line.startsWith('data: ')) return null;
  try { return JSON.parse(line.slice('data: '.length)) as Json; } catch { return null; }
};
const pauseOf = (e: Json) => (e.type === 'progress' && e.phase === 'consent_pause' ? (e.pause as Json) : undefined);

async function postAllow(key: string): Promise<number> {
  const response = (await decisionRoute.POST(new Request(`${ORIGIN}/api/sources/consent/decision`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ key, decision: 'allow' }),
  }))) as Response;
  return response.status;
}

async function ask(store: Store, cookie: string | undefined): Promise<Drive> {
  globals.__k3Pauses.session = sessionFor(store);
  const receivedBefore = RECEIVED.length;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (cookie) headers.cookie = cookie;
  const response = (await compareStreamRoute.POST(new Request(`${ORIGIN}/api/compare-stream`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ query: QUESTION, model: 'fixture-fast', portal: 'data.example.org', mcpOnly: true }),
  }))) as Response;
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
      if (pause && typeof pause.key === 'string' && decided.length === 0) decided.push(await postAllow(pause.key));
    }
  }
  return { status: response.status, body, events, decided, received: RECEIVED.slice(receivedBefore) };
}

const allAskFirst = (ids: readonly string[]) => Object.fromEntries(ids.map((id) => [id, 'ask-first']));

// --- The drives, in order, before any test ---------------------------------------------------

const FIRST: Record<Store, Awaited<ReturnType<typeof firstAllow>>> = {} as never;
const ASKED: Record<Store, Drive> = {} as never;
for (const store of ['row', 'cookie'] as const) {
  FIRST[store] = await firstAllow(store);
  ASKED[store] = await ask(store, FIRST[store].cookie);
}
// The contrast: a reader who enabled Socrata in Settings before the first Allow (signed in).
const CONTRAST_FIRST = await firstAllow('row', 'socrata');
const CONTRAST = await ask('row', CONTRAST_FIRST.cookie);

// --- Criterion 4 ---------------------------------------------------------------------------------

for (const store of ['row', 'cookie'] as const) {
  test(`K3 criterion 4 (${store}): after the client's first Allow on a site that can ask, the question's first source load pauses`, () => {
    const first = FIRST[store];
    const d = ASKED[store];
    // What the first Allow wrote, read back through the route: the drive's input, not a fixture's.
    assert.equal(first.inForce, true, `premise (${store}): the first Allow put a consent in force`);
    assert.deepEqual(first.configured, ['socrata', 'data-commons', 'nyc-record', 'ckan-server'], 'premise: the sources this site configures');
    assert.deepEqual(first.stored, allAskFirst(first.configured), `(${store}) the first Allow wrote: ${JSON.stringify(first.stored)}`);
    if (store === 'cookie') assert.ok(first.cookie, 'premise: the signed-out Allow set the consent cookie');
    // The question: the gate let it through, and the first load (Socrata) asked the reader.
    assert.equal(d.status, 200);
    assert.equal(d.events.find((e) => e.type === 'error'), undefined, `(${store}) the route refused: ${d.body.slice(0, 400)}`);
    const pauses = d.events.filter((e) => pauseOf(e));
    assert.equal(pauses.length, 1, `(${store}) the stream carried ${pauses.length} consent_pause events; the load of Socrata ran with no pause:\n${d.body.slice(0, 600)}`);
    const pause = pauseOf(pauses[0])!;
    assert.equal(pause.holds, true, 'the pause did not hold');
    assert.equal((pause.source as Json).sourceId, 'socrata', 'the pause is not for the source the model loaded');
    assert.deepEqual(d.decided, [200], 'the Allow posted with the pause\'s key was not answered 200');
    assert.ok(d.events.some((e) => e.type === 'complete' && e.panel === 'withMcp'), `(${store}) the run did not complete after Allow`);
  });
}

test('K3 criterion 4 (contrast, signed in): a reader who enabled Socrata in Settings before the first Allow is not asked when it loads', () => {
  assert.equal(CONTRAST_FIRST.stored.socrata, 'on', `premise: the reader's Settings choice was written: ${JSON.stringify(CONTRAST_FIRST.stored)}`);
  assert.equal(CONTRAST.status, 200);
  assert.equal(CONTRAST.events.find((e) => e.type === 'error'), undefined, `the route refused: ${CONTRAST.body.slice(0, 400)}`);
  assert.equal(CONTRAST.events.filter((e) => pauseOf(e)).length, 0, `the load of an enabled source paused:\n${CONTRAST.body.slice(0, 600)}`);
  assert.ok(CONTRAST.events.some((e) => e.type === 'complete' && e.panel === 'withMcp'), 'the run did not complete');
});
