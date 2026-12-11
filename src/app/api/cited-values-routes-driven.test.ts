// CV2b (Sprint CV-1, website #837; contract §6.2 criteria 1, 2 and 6, and the brief's share items 4 and 5): the citing
// step on every route that runs the loop, with the setting on. The streaming route's criteria are CV2a's
// (`cited-values-driven.test.ts`); the setting-off pin on every route is `cited-values-setting-off-driven.test.ts`.
//
// WHAT IS DRIVEN. The REAL route handlers (`/api/compare`, `/api/query-notebook`, `/api/records/[slug]/replay`,
// `/api/compare-stream`) and the REAL publish handler and packager, against a loopback source and a scripted model
// endpoint; no model is called and nothing is spent.
//
//   - the JSON route: the delivered text, `tools_called[]`, the step never sent to a source, `withMcp.flows`, on the
//     ordinary path and on the blocking answering turn; no count in the body (D8 = A);
//   - the Sandbox route: criteria 1 to 6 of §6.1 on its run, all sources and in loop; D10 = (a), a repeated call kept at
//     its position so the record's `queries[]` is the model's numbering; the notebook (no cell names the citing call;
//     the synthesis cell shows the delivered text; D11 = (a), a reference in the answer's python block taken out); the
//     answering turn held (D6 = A);
//   - the replay: a record with cited values replays, setting on and off; the step answered by the site; the blocking
//     answering turn written;
//   - the hold's progress line on the streaming route, "Writing the answer…" with the setting on, the base's line off.
//
// SHAPED TO FAIL. At CV2a's head none of these routes offers the step: the scripted model's `cite_values` call goes to
// the transport as an unknown tool and fails, the answer keeps its raw references, the Sandbox route drops the repeated
// call so the list's call numbers name the wrong queries (the publish is refused), and the notebook renders the failed
// call as a step cell. Each test fails at an assertion.
//
// Run with: npm test

import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import * as nodeModule from 'node:module';
import type { AddressInfo } from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';

mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-10T12:00:00.000Z') });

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
const PORTAL = 'data.example.org';
const QUESTION = 'How many complaints were filed in each borough?';

const STUB_PREFIX = 'file:///civic-cv2b-routes-stub/';
const DRIVER_URL = pathToFileURL(path.join(SRC, 'lib/sandbox/driver.ts')).href;
const STUB_SOURCE: Record<string, string> = {
  'next/headers': `export async function headers() { return new Headers({ 'x-forwarded-for': '203.0.113.' + globalThis.__cv2b.requester }); }`,
  'next-auth': `export async function getServerSession() { return globalThis.__cv2b.session ?? null; }`,
  '@/lib/auth': `export const authOptions = {};`,
  '@/lib/api-auth': `
    export async function resolveRequestUser() { return { userId: 'fixture-account', scopes: ['records:publish'], method: 'bearer' }; }
    export function hasPublishScope() { return true; }`,
  '@/lib/sandbox': `
    import { NotebookExecutionError } from ${JSON.stringify(DRIVER_URL)};
    export { NotebookExecutionError };
    export async function executeNotebook(notebook) {
      return { notebook, sandboxId: 'fixture-sandbox', executionDuration_ms: 1, pythonVersion: '3.13.0', libraries: {} };
    }`,
  '@/lib/evidence/sealed-access': `export async function canReadRecord() { return true; }`,
  '@/lib/evidence/unsigned-tier': `
    export function evaluateSealCommitGate() { return null; }
    export function evaluateUnsignedRecordPublishGate() { return null; }`,
  '@/lib/evidence/signing': `
    export function getConfiguredKeyId() { return 'fixture-kid'; }
    export function getActiveSigner() { return { bindingTier: 'self-asserted', identifier: 'fixture.invalid', displayName: 'Fixture' }; }
    export function signPackage() { return null; }
    export async function getRfc3161Timestamp() { return null; }
    export async function publishToRekor() { return null; }`,
  '@/lib/storage': `
    export async function putPackage(hash, pkg) { globalThis.__cv2b.stored.push(JSON.stringify(pkg)); return 'https://storage.invalid/pkg.json'; }
    export async function putCommittedPackage(pkg) { globalThis.__cv2b.stored.push(JSON.stringify(pkg)); return 'https://storage.invalid/sealed.json'; }
    export async function findBlob() { return null; }
    export async function putBlob() { return 'https://storage.invalid/blob'; }
    export async function getBlobText() { return null; }
    export async function getPackage(key) { return globalThis.__cv2b.packages[key] ?? null; }`,
  '@/lib/db': `
    const selectChain = { from: () => selectChain, where: () => selectChain, limit: async () => (globalThis.__cv2b.row ? [globalThis.__cv2b.row] : []) };
    export const db = { select() { return selectChain; }, insert() { return { values: async () => {} }; } };`,
  '@/lib/evidence/publication': `
    export async function emitPublicationPair() { return { publishesNodeId: 'p', locatedAtNodeId: 'l' }; }`,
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
      throw new Error(`CV2b routes hook: cannot resolve ${specifier}`);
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
    if (loadUrl.startsWith('file:') && loadUrl.endsWith('.json') && !loadUrl.includes('/node_modules/')) {
      const json = fs.readFileSync(fileURLToPath(loadUrl), 'utf8');
      return { format: 'module', source: `export default ${json};`, shortCircuit: true };
    }
    return nextLoad(loadUrl, context);
  },
});

interface Globals {
  stored: string[];
  requester: number;
  session?: { user: { id: string } };
  packages: Record<string, unknown>;
  row?: Record<string, unknown>;
}
const G: Globals = { stored: [], requester: 0, packages: {} };
(globalThis as unknown as { __cv2b: Globals }).__cv2b = G;

const { consentCookieForTests } = (await import('../../lib/sources/consent-cookie-for-tests.ts')) as typeof import('../../lib/sources/consent-cookie-for-tests.ts');

// --- The source ------------------------------------------------------------------------------------------------------------

/** Rows as the source writes them; `prec-0001` carries a number the cut's re-serialisation changes. */
const DATASET_TEXT: Record<string, string> = {
  'cnt1-0001': '{"data":[{"borough":"Staten Island","count":"581937"},{"borough":"Bronx","count":"1694251"}],"total_rows":2}',
  'prec-0001': '{"data":[{"name":"edge","v":9007199254740993}],"total_rows":1}',
};

let MCP_REQUESTS: Array<{ method?: string; name?: string }> = [];
const mcp = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const msg = body ? (JSON.parse(body) as { id?: unknown; method?: string; params?: { name?: string; arguments?: Record<string, unknown> } }) : {};
  MCP_REQUESTS.push({ method: msg.method, name: msg.params?.name });
  if (msg.id === undefined) { res.writeHead(202); res.end(); return; }
  const reply = (payload: Record<string, unknown>) => JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...payload });
  if (msg.method === 'initialize') {
    res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'civic-cv2b' });
    res.end(reply({ result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'civic-cv2b-fixture', version: '0' } } }));
    return;
  }
  if (msg.method === 'prompts/get') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(reply({ error: { code: -32603, message: 'fixture: no skill guidance here' } }));
    return;
  }
  const text = DATASET_TEXT[String(msg.params?.arguments?.dataset_id)] ?? DATASET_TEXT['cnt1-0001'];
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.end(`event: message\ndata: ${reply({ result: { content: [{ type: 'text', text }] } })}\n\n`);
});
await new Promise<void>((resolve) => mcp.listen(0, '127.0.0.1', () => resolve()));
mcp.unref();
const MCP_ORIGIN = `http://127.0.0.1:${(mcp.address() as AddressInfo).port}`;

// --- The model ---------------------------------------------------------------------------------------------------------------

interface ScriptedCall { name: string; args: Record<string, unknown> }
let SCRIPT: ScriptedCall[] = [];
/** The last tool-offering turn's content; empty sends the run to the answering turn. */
let FINAL_CONTENT = '';
/** The answering turn's text, streamed or blocking. */
let TURN_TEXT = '';
let MODEL_BODIES: Array<Record<string, unknown>> = [];
const model = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
    MODEL_BODIES.push(body);
    const messages = (body.messages ?? []) as Array<{ role?: string; tool_calls?: unknown }>;
    const turn = messages.filter((m) => m.role === 'assistant' && m.tool_calls).length;
    const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
    if (body.stream === true) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const frame = (payload: Record<string, unknown>) =>
        `data: ${JSON.stringify({ id: 'chatcmpl-cv2b', object: 'chat.completion.chunk', created: 1, model: 'fake/model', ...payload })}\n\n`;
      res.write(frame({ choices: [{ index: 0, delta: { content: TURN_TEXT }, finish_reason: null }] }));
      res.write(frame({ choices: [], usage }));
      res.end('data: [DONE]\n\n');
      return;
    }
    const offered = Array.isArray(body.tools) && body.tools.length > 0;
    const next = offered ? SCRIPT[turn] : undefined;
    const content = next ? null : offered ? FINAL_CONTENT : messages.some((m) => m.role === 'tool') ? TURN_TEXT : 'A plain answer.';
    const toolCalls = next ? [{ id: `call-cv2b-${turn}`, type: 'function', function: { name: next.name, arguments: JSON.stringify(next.args) } }] : undefined;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      id: 'chatcmpl-cv2b', object: 'chat.completion', created: 1, model: 'fake/model',
      choices: [{ index: 0, message: { role: 'assistant', content, ...(toolCalls ? { tool_calls: toolCalls } : {}) }, finish_reason: next ? 'tool_calls' : 'stop' }],
      usage,
    }));
  });
});
await new Promise<void>((resolve) => model.listen(0, '127.0.0.1', () => resolve()));
model.unref();
const MODEL_ORIGIN = `http://127.0.0.1:${(model.address() as AddressInfo).port}`;

// --- Environment -------------------------------------------------------------------------------------------------------------

for (const name of [
  'DATA_COMMONS_API_KEY', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL', 'SITE_SEAL_ONLY', 'SITE_OUTPUT_FORMAT', 'SITE_CITED_VALUES', 'MODEL_API_KEY',
  'OPENAI_API_KEY', 'MODEL_API_KIND', 'MODEL_API_AUTH', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'EXECUTOR_DRIVER',
  'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'SOURCE_ROUTING', 'SOCRATA_APP_TOKEN', 'DC_API_KEY',
  'CKAN_MCP_URL', 'BOSTON_MCP_URL',
]) {
  delete process.env[name];
}
process.env.RATE_LIMIT_SECRET = 'fixture';
process.env.SOCRATA_MCP_URL = `${MCP_ORIGIN}/socrata/mcp`;
process.env.DATA_COMMONS_MCP_URL = `${MCP_ORIGIN}/dc/mcp`;
process.env.OPENROUTER_API_KEY = 'placeholder-model-key-cv2b';
process.env.MODEL_API_BASE_URL = `${MODEL_ORIGIN}/v1`;
process.env.MODEL_CATALOG = JSON.stringify([
  {
    id: 'fixture-fast', name: 'Fixture Model', provider: 'Example Provider', supports_tools: true,
    endpointModel: 'example-fixture-deployment', model: 'vendor/model-fixture-1', default: true, evaluator: 1,
  },
]);
const { REFERENCE_IDENTITY_ENV } = await import('../../lib/evidence/reference-identity-fixture.ts');
for (const [name, value] of Object.entries(REFERENCE_IDENTITY_ENV)) process.env[name] ??= value;
process.env.PUBLISHER_KEY_ID = 'fixture-kid';

const { _resetDefaultModelClientForTests } = await import('../../lib/model-client.ts');
_resetDefaultModelClientForTests();

const COOKIE = consentCookieForTests();
const compareRoute = (await import('./compare/route.ts')) as unknown as { POST: (request: Request) => Promise<Response> };
const notebookRoute = (await import('./query-notebook/route.ts')) as unknown as { POST: (request: Request) => Promise<Response> };
const compareStreamRoute = (await import('./compare-stream/route.ts')) as unknown as { POST: (request: Request) => Promise<Response> };
const recordsRoute = (await import('./records/route.ts')) as unknown as { POST: (request: Request) => Promise<Response> };
const replayRoute = (await import('./evidence/[slug]/replay/route.ts')) as unknown as {
  POST: (request: Request, ctx: { params: Promise<{ slug: string }> }) => Promise<Response>;
};
const verifyCore = await import('@typedstandards/verify-core');
const { ed25519ph, ed25519 } = await import('@noble/curves/ed25519.js');

// --- Helpers -----------------------------------------------------------------------------------------------------------------

type Json = Record<string, unknown>;
const sha = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');
const getData = (dataset: string): ScriptedCall => ({ name: 'socrata__get_data', args: { type: 'query', dataset_id: dataset, query: 'SELECT *' } });
const cite = (...citations: Array<{ call: number; row: number; column: string }>): ScriptedCall => ({ name: 'cite_values', args: { citations } });
const KEY = 'org.civicaitools.cited-values';

function events(text: string): Json[] {
  return text.split('\n').filter((l) => l.startsWith('data: ')).flatMap((l) => {
    try { return [JSON.parse(l.slice('data: '.length)) as Json]; } catch { return []; }
  });
}

interface Drive { script: ScriptedCall[]; final?: string; turn?: string; env?: Record<string, string> }

function begin(d: Drive): void {
  process.env.SITE_CITED_VALUES = 'on';
  for (const [k, v] of Object.entries(d.env ?? {})) process.env[k] = v;
  SCRIPT = d.script;
  FINAL_CONTENT = d.final ?? '';
  TURN_TEXT = d.turn ?? '';
  MODEL_BODIES = [];
  MCP_REQUESTS = [];
  G.requester += 1;
  G.session = { user: { id: `fixture-account-${G.requester}` } };
}

function end(d: Drive): void {
  delete process.env.SITE_CITED_VALUES;
  for (const k of Object.keys(d.env ?? {})) delete process.env[k];
  delete G.session;
  delete G.row;
}

const sentToSource = () => MCP_REQUESTS.filter((r) => r.method === 'tools/call').map((r) => String(r.name));
const toolNamesOf = (body: Record<string, unknown>) => ((body.tools ?? []) as Array<{ function?: { name?: string } }>).map((t) => t.function?.name);

interface JsonRun { status: number; withMcp: Json; sent: string[]; bodies: Array<Record<string, unknown>> }
async function driveJson(d: Drive): Promise<JsonRun> {
  begin(d);
  try {
    const response = await compareRoute.POST(new Request('http://localhost/api/compare', {
      method: 'POST',
      headers: { cookie: COOKIE, 'content-type': 'application/json' },
      body: JSON.stringify({ query: QUESTION, model: 'fixture-fast', portal: PORTAL }),
    }));
    const body = (await response.json()) as { withMcp?: Json };
    return { status: response.status, withMcp: body.withMcp ?? {}, sent: sentToSource(), bodies: MODEL_BODIES.slice() };
  } finally {
    end(d);
  }
}

interface NotebookRun { text: string; all: Json[]; answer: string; trace: Json; toolCalls: Json[]; sent: string[]; publish: { status: number; body: string; stored?: Json } }
async function driveNotebook(d: Drive): Promise<NotebookRun> {
  begin(d);
  try {
    const response = await notebookRoute.POST(new Request('http://localhost/api/query-notebook', {
      method: 'POST',
      headers: { cookie: COOKIE, 'content-type': 'application/json' },
      body: JSON.stringify({ query: QUESTION, model: 'fixture-fast', portal: PORTAL }),
    }));
    const text = await response.text();
    const all = events(text);
    const inputs = all.find((e) => e.type === 'publish_inputs') as { trace?: Json; answer?: string } | undefined;
    assert.ok(inputs?.trace, `premise: the Sandbox run completed:\n${text.slice(0, 800)}`);
    const toolCalls = all.filter((e) => e.type === 'phase_a_tool_call').map((e) => Object.fromEntries(Object.entries(e).filter(([k]) => k !== 'type')));
    const sent = sentToSource();
    // Published as the page publishes a Sandbox session: the notebook rides in its extension.
    const notebook = all.find((e) => e.type === 'notebook')?.notebook;
    G.stored = [];
    const published = await recordsRoute.POST(new Request('http://localhost/api/records', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        trace: inputs!.trace, prompt: QUESTION, output: inputs!.answer, toolCalls, model: 'fixture-fast',
        tokenUsage: { promptTokens: 10, completionTokens: 5 }, promptVisibility: 'full_text', captureMethod: 'chat-flow-stream',
        title: 'Fixture record', summary: 'A fixture.', visibility: 'sealed', contentProfile: 'datHere',
        extensions: { 'org.civicaitools.notebook': notebook },
      }),
    }));
    const publishBody = await published.text();
    return {
      text, all, answer: String(inputs!.answer), trace: inputs!.trace as Json, toolCalls, sent,
      publish: { status: published.status, body: publishBody, ...(G.stored[0] ? { stored: JSON.parse(G.stored[0]) as Json } : {}) },
    };
  } finally {
    end(d);
  }
}

interface ReplayRun { status: number; body: Json; sent: string[]; bodies: Array<Record<string, unknown>> }
async function driveReplay(d: Drive, pkg: Json, on: boolean): Promise<ReplayRun> {
  begin(d);
  if (!on) delete process.env.SITE_CITED_VALUES;
  G.packages['cv2b-replay-key'] = pkg;
  G.row = { slug: 'cv2b-replay', basePackageStorageKey: 'cv2b-replay-key', visibility: 'public', creatorId: 'fixture-account' };
  try {
    const response = await replayRoute.POST(new Request('http://localhost/api/records/cv2b-replay/replay', {
      method: 'POST',
      headers: { cookie: COOKIE, 'content-type': 'application/json' },
      body: JSON.stringify({ modelApiKey: 'placeholder-model-key-cv2b-replay' }),
    }), { params: Promise.resolve({ slug: 'cv2b-replay' }) });
    return { status: response.status, body: (await response.json()) as Json, sent: sentToSource(), bodies: MODEL_BODIES.slice() };
  } finally {
    end(d);
  }
}

async function driveStream(d: Drive, on: boolean): Promise<Json[]> {
  begin(d);
  if (!on) delete process.env.SITE_CITED_VALUES;
  try {
    const response = await compareStreamRoute.POST(new Request('http://localhost/api/compare-stream', {
      method: 'POST',
      headers: { cookie: COOKIE },
      body: JSON.stringify({ query: QUESTION, model: 'fixture-fast', portal: PORTAL, mcpOnly: true }),
    }));
    return events(await response.text());
  } finally {
    end(d);
  }
}

type Span = { name: string; parentSpanId?: string; attributes: Array<{ key: string; value: { stringValue?: string; intValue?: number; boolValue?: boolean } }> };
const spansOf = (trace: Json): Span[] => (trace as { resourceSpans: Array<{ scopeSpans: Array<{ spans: Span[] }> }> }).resourceSpans[0].scopeSpans[0].spans;
const attrs = (span: Span) => Object.fromEntries(span.attributes.map((a) => [a.key, a.value.stringValue ?? a.value.intValue ?? a.value.boolValue]));
const cellText = (cell: { source?: unknown }) => (Array.isArray(cell.source) ? cell.source.join('') : String(cell.source ?? ''));

// --- The drives --------------------------------------------------------------------------------------------------------------

const WRITTEN = 'Staten Island had 581,937 [cite:1] complaints, and [cite:7] more.';
const DELIVERED = 'Staten Island had 581,937 complaints, and more.';

const JSON_ORDINARY = await driveJson({ script: [getData('cnt1-0001'), cite({ call: 1, row: 1, column: 'count' })], final: WRITTEN });
const JSON_TURN = await driveJson({ script: [getData('cnt1-0001'), cite({ call: 1, row: 1, column: 'count' })], final: '', turn: WRITTEN });
const JSON_PLAIN = await driveJson({ script: [getData('cnt1-0001')], final: 'Staten Island had 581,937 complaints.' });

/** The Sandbox run: a repeated call (D10), a cell the cut changes, a refused location, a python block with a reference (D11). */
const SANDBOX_WRITTEN = 'The Bronx had 1694251 [cite:1] complaints; the edge value was [cite:2], and [cite:5] more.\n\n```python\nprint("total", 1694251 [cite:1])\n```';
const SANDBOX_DELIVERED = 'The Bronx had 1,694,251 complaints; the edge value was 9,007,199,254,740,993, and more.\n\n```python\nprint("total", 1694251)\n```';
const SANDBOX = await driveNotebook({
  script: [getData('cnt1-0001'), getData('cnt1-0001'), getData('prec-0001'), cite({ call: 2, row: 2, column: 'count' }, { call: 3, row: 1, column: 'v' }, { call: 9, row: 1, column: 'v' })],
  final: SANDBOX_WRITTEN,
});
const SANDBOX_IN_LOOP = await driveNotebook({
  script: [{ name: 'load_source', args: { alias: 'socrata' } }, getData('cnt1-0001'), cite({ call: 2, row: 1, column: 'count' })],
  final: 'Staten Island had [cite:1] complaints.',
  env: { SOURCE_ROUTING: 'in-loop' },
});
const SANDBOX_TURN = await driveNotebook({ script: [getData('cnt1-0001'), cite({ call: 1, row: 1, column: 'count' })], final: '', turn: WRITTEN });

// --- The JSON route ----------------------------------------------------------------------------------------------------------

test('JSON route (red): the delivered text has the value at each reference and no reference, on the ordinary path and on the blocking answering turn', () => {
  for (const [name, run] of [['ordinary', JSON_ORDINARY], ['answering turn', JSON_TURN]] as const) {
    assert.equal(run.status, 200, name);
    assert.equal(run.withMcp.content, DELIVERED, name);
  }
});

test('JSON route (red): tools_called[] records the citing call as the site\'s own step, and no source received it', () => {
  for (const run of [JSON_ORDINARY, JSON_TURN]) {
    const calls = run.withMcp.tools_called as Json[];
    assert.deepEqual(calls.map((c) => c.name), ['socrata__get_data', 'cite_values']);
    const citing = calls[1];
    assert.equal(citing.operationType, 'cite_values');
    assert.equal(citing.citeOutcome, 'accepted');
    assert.ok(!('failed' in citing), 'the citing call is never failed');
    assert.deepEqual(run.sent, ['get_data'], 'only the source call reached the source, by its upstream name');
    assert.equal(toolNamesOf(run.bodies.find((b) => Array.isArray(b.tools))!).at(-1), 'cite_values', 'cite_values is offered after every other tool');
  }
});

// A pin here: the route's resolver names no source for `cite_values`, so the flows were already equal at CV2a's head (the
// failed call credited none). The class test drives a resolver that names one for every tool, which is its red.
test('JSON route (pin): withMcp.flows is the flows of the same run without the citing call', () => {
  assert.deepEqual(JSON_ORDINARY.withMcp.flows, JSON_PLAIN.withMcp.flows);
  assert.ok(!JSON.stringify(JSON_ORDINARY.withMcp.flows).includes('cite_values'));
});

// CV3a (contract §6.1 item 1, Q7) widens this: a cited answer's `withMcp` carries the list as `cited_values`, after the
// base's fields; still no count (D8 = A). A run that cites nothing carries exactly the base's fields.
test('JSON route (red), D8 = A: the body adds no count; withMcp carries the base\'s fields, flows, and the list', () => {
  assert.deepEqual(Object.keys(JSON_ORDINARY.withMcp), ['content', 'duration_ms', 'tokens_used', 'tools_called', 'flows', 'cited_values']);
  assert.deepEqual(Object.keys(JSON_PLAIN.withMcp), ['content', 'duration_ms', 'tokens_used', 'tools_called', 'flows']);
  assert.equal((JSON_ORDINARY.withMcp.tools_called as Json[])[1].citeOutcome, 'accepted', 'premise: the step ran');
});

// --- CV3a: the list beside the answer on every answer route (contract §6.1 item 1; B10; Q7) -----------------------------
//
// Each route's answer carries `cited_values`: the entries with CV1a-13's keys in order, the same list the run's root span
// states (`analysis.cited_values`) where the route writes a trace; absent when nothing is cited; and the answer text holds
// no reference. Setting off, every byte is the base's: the pins in `cited-values-setting-off-driven.test.ts` (the JSON
// route's `withMcp`, every Sandbox event, and, from CV3a, the streaming route's whole `complete` event).
//
// SHAPED TO FAIL. At the base no route carries the field, so each assertion on it fails; the plain runs below are driven
// with the setting on and the step offered, so a route that wrote an empty list would fail the absence assertions.

const ENTRY_KEYS = ['n', 'value', 'shown', 'call', 'row', 'column', 'places'];
const EXPECTED_LIST = [{ n: 1, value: '581937', shown: '581,937', call: 1, row: 1, column: 'count', places: [[18, 25]] }];

const rootListOf = (trace: Json): unknown => {
  const root = attrs(spansOf(trace).find((s) => !s.parentSpanId)!);
  return typeof root['analysis.cited_values'] === 'string' ? JSON.parse(root['analysis.cited_values'] as string) : undefined;
};
const completeOf = (all: Json[]): Json => (all.find((e) => e.type === 'complete' && e.panel === 'withMcp')?.data ?? {}) as Json;
const traceOf = (all: Json[]): Json => all.find((e) => e.type === 'trace')?.data as Json;

function assertList(list: unknown, content: string, label: string): void {
  assert.ok(Array.isArray(list) && list.length > 0, `${label}: carries cited_values`);
  for (const entry of list as Json[]) {
    assert.deepEqual(Object.keys(entry), ENTRY_KEYS, `${label}: CV1a-13's keys, in order`);
    for (const [s, e] of entry.places as Array<[number, number]>) {
      assert.equal(Buffer.from(content, 'utf8').subarray(s, e).toString('utf8'), entry.shown, `${label}: each place's bytes in the answer are shown`);
    }
  }
  assert.ok(!content.includes('[cite:'), `${label}: the answer text holds no reference`);
}

const STREAM_CITED = await driveStream({ script: [getData('cnt1-0001'), cite({ call: 1, row: 1, column: 'count' })], final: WRITTEN }, true);
const STREAM_PLAIN = await driveStream({ script: [getData('cnt1-0001')], final: 'Staten Island had 581,937 complaints.' }, true);
const SANDBOX_PLAIN = await driveNotebook({ script: [getData('cnt1-0001')], final: 'Staten Island had 581,937 complaints.' });

test('CV3a B10 (red), streaming route: complete.data for withMcp carries cited_values, equal to the root span\'s attribute', () => {
  const data = completeOf(STREAM_CITED);
  assert.equal(data.content, DELIVERED);
  assertList(data.cited_values, String(data.content), 'streaming');
  assert.deepEqual(data.cited_values, EXPECTED_LIST);
  assert.deepEqual(data.cited_values, rootListOf(traceOf(STREAM_CITED)), 'the same list as analysis.cited_values');
});

test('CV3a B10 (red), streaming route: a run that cites nothing carries no cited_values, with the step offered', () => {
  const data = completeOf(STREAM_PLAIN);
  assert.ok(typeof data.content === 'string' && data.content.length > 0, 'premise: the run completed');
  assert.ok(!('cited_values' in data));
  assert.equal(rootListOf(traceOf(STREAM_PLAIN)), undefined, 'premise: the root span states no list');
});

test('CV3a B10 (red), JSON route: withMcp carries cited_values; absent when nothing is cited', () => {
  for (const [name, run] of [['ordinary', JSON_ORDINARY], ['answering turn', JSON_TURN]] as const) {
    assertList(run.withMcp.cited_values, String(run.withMcp.content), `JSON ${name}`);
    assert.deepEqual(run.withMcp.cited_values, EXPECTED_LIST, name);
  }
  assert.ok(!('cited_values' in JSON_PLAIN.withMcp));
});

test('CV3a B10 (red), Sandbox route: the answer event carries cited_values, equal to the root span\'s attribute; absent when nothing is cited', () => {
  for (const [name, run] of [['all sources', SANDBOX], ['in loop', SANDBOX_IN_LOOP], ['answering turn', SANDBOX_TURN]] as const) {
    const answer = run.all.find((e) => e.type === 'phase_a_answer')!;
    assert.equal(answer.content, run.answer, `${name}: premise: the answer event's text is the published answer`);
    assertList(answer.cited_values, String(answer.content), `Sandbox ${name}`);
    assert.deepEqual(answer.cited_values, rootListOf(run.trace), `${name}: the same list as analysis.cited_values`);
  }
  const plain = SANDBOX_PLAIN.all.find((e) => e.type === 'phase_a_answer')!;
  assert.ok(typeof plain.content === 'string', 'premise: the plain run answered');
  assert.ok(!('cited_values' in plain));
  assert.equal(rootListOf(SANDBOX_PLAIN.trace), undefined, 'premise: the root span states no list');
});

// --- The Sandbox route -------------------------------------------------------------------------------------------------------

/** Every event of a Sandbox run but `metadata`, whose composed system prompt carries the guidance, and so the words
 *  "[cite:1]" by design (D9): the events an answer's text can reach. */
const answerEvents = (run: NotebookRun) => JSON.stringify(run.all.filter((e) => e.type !== 'metadata'));

test('Sandbox D10 = (a) (red): with the step offered, every call is sent in order, a repeat included, so queries[] is the model\'s numbering', () => {
  assert.deepEqual(SANDBOX.toolCalls.map((c) => [c.name, (c.args as Json).dataset_id ?? null]), [
    ['socrata__get_data', 'cnt1-0001'], ['socrata__get_data', 'cnt1-0001'], ['socrata__get_data', 'prec-0001'], ['cite_values', null],
  ]);
  assert.equal(SANDBOX.publish.status, 200, SANDBOX.publish.body);
  assert.deepEqual(((SANDBOX.publish.stored!.queries ?? []) as Json[]).map((q) => q.tool), ['socrata__get_data', 'socrata__get_data', 'socrata__get_data', 'cite_values']);
});

test('Sandbox criterion 3 (red): the delivered answer has the shown text at each reference; an unresolved one and one in the python block are taken out', () => {
  assert.equal(SANDBOX.answer, SANDBOX_DELIVERED);
  assert.ok(!answerEvents(SANDBOX).includes('[cite:'), 'no reference reached any event of the stream');
});

test('Sandbox criterion 2 (red): the step reads the whole result, refuses a call that does not exist, and is recorded as its own span, never sent to a source', () => {
  const span = spansOf(SANDBOX.trace).filter((s) => s.name === 'mcp_tool_call').map(attrs).find((a) => a['tool.operation_type'] === 'cite_values');
  assert.ok(span, 'a citing span');
  assert.equal(span!['tool.name'], 'cite_values');
  assert.equal(span!['tool.cite_outcome'], 'partly-accepted');
  for (const key of ['mcp.source', 'error', 'mcp.server.id']) assert.ok(!(key in span!), key);
  assert.deepEqual(SANDBOX.sent, ['get_data', 'get_data', 'get_data'], 'the source received the three source calls by their upstream name');
  const citingCall = SANDBOX.toolCalls.find((c) => c.name === 'cite_values')!;
  assert.equal(citingCall.operationType, 'cite_values');
});

test('Sandbox criteria 4 and 6 (red): the record lists each value at its call, row and column, read from the whole result', async () => {
  assert.equal(SANDBOX.publish.status, 200, `the publish was refused: ${SANDBOX.publish.body}`);
  const pkg = SANDBOX.publish.stored!;
  assert.ok(((pkg.extensions ?? {}) as Json)[KEY], 'the record carries the cited values');
  const values = ((pkg.extensions as Json)[KEY] as { values: Json[] }).values;
  assert.deepEqual(values.map((v) => [v.n, v.value, v.shown, v.call, v.row, v.column]), [
    [1, '1694251', '1,694,251', 2, 2, 'count'],
    [2, '9007199254740993', '9,007,199,254,740,993', 3, 1, 'v'],
  ]);
  const bytes = Buffer.from(String(pkg.output), 'utf8');
  for (const v of values) {
    for (const [s, e] of v.places as Array<[number, number]>) assert.equal(bytes.subarray(s, e).toString('utf8'), v.shown);
    const query = (pkg.queries as Json[])[(v.call as number) - 1];
    const raw = DATASET_TEXT[String((query.arguments as Json).dataset_id)];
    const cell = new RegExp(`"${v.column}":"?([0-9]+)`).exec(raw.split('},{')[(v.row as number) - 1])?.[1];
    assert.equal(cell, String(v.value), `the value at call ${v.call}, row ${v.row}, column ${v.column} of the whole result`);
  }
  assert.equal(String(pkg.output), SANDBOX_DELIVERED);
});

test('Sandbox criterion 5 (red): output.hash is the record output\'s hash and output.written_hash the text as written; the root span states the list', () => {
  const spans = spansOf(SANDBOX.trace);
  const synthesis = attrs(spans.filter((s) => s.name === 'synthesis').at(-1)!);
  assert.equal(synthesis['output.hash'], sha(SANDBOX_DELIVERED));
  assert.equal(synthesis['output.written_hash'], sha(SANDBOX_WRITTEN));
  const root = attrs(spans.find((s) => !s.parentSpanId)!);
  assert.ok(typeof root['analysis.cited_values'] === 'string', 'the root span states the list (D1)');
  assert.ok(!JSON.stringify(SANDBOX.publish.stored).includes('[cite:'), 'the text as written is in no record byte');
});

test('Sandbox criterion 6 (red): the record built from the Sandbox run\'s publish inputs carries the list and verifies at the verify-core the branch holds', async () => {
  const { buildEvidencePackage } = await import('../../lib/evidence/packager.ts');
  const built = buildEvidencePackage({
    trace: SANDBOX.trace, prompt: QUESTION, output: SANDBOX.answer, toolCalls: SANDBOX.toolCalls as never, model: 'vendor/model-fixture-1',
    tokenUsage: { promptTokens: 10, completionTokens: 5 }, promptVisibility: 'full_text', title: 'Cited', summary: 'Cited.',
    type: 'content/analysis/v1', captureMethod: 'chat-flow-stream', contentProfile: 'datHere',
    extensions: { 'org.civicaitools.notebook': SANDBOX.all.find((e) => e.type === 'notebook')?.notebook },
    signer: { bindingTier: 'platform', identifier: 'fixture-kid', displayName: 'Fixture host' },
  } as never);
  const pkg = built.pkg as unknown as Json;
  const packageHash = built.hash;
  assert.ok(((pkg.extensions ?? {}) as Json)[KEY], 'the record carries the list');
  const seed = Uint8Array.from(Array.from({ length: 32 }, (_unused, i) => (i * 17 + 3) & 0xff));
  const spki = Buffer.concat([Buffer.from([0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00]), Buffer.from(ed25519.getPublicKey(seed))]).toString('base64');
  const kid = String((pkg.metadata as Json).signingKeyId);
  const signature = { signature: Buffer.from(ed25519ph.sign(new TextEncoder().encode(packageHash), seed)).toString('base64'), publicKey: spki, algorithm: 'Ed25519ph', kid };
  const registry = { keys: [{ kid, publicKey: spki, status: 'active', activatedAt: '2026-01-01T00:00:00.000Z', deprecatedAt: null, revokedAt: null, signerIdentity: pkg.signer }] };
  const result = await verifyCore.verifyEvidence(
    { package: pkg as never, packageHash, signature: signature as never, rekorEntryId: null, lifecycle: null },
    { registry: registry as never, fetch: (() => { throw new Error('verify-core touched the network'); }) as never },
  );
  assert.equal(result.signatureValid, true);
  assert.equal(result.contentHash?.status, 'ok');
});

test('Sandbox notebook (red): no cell names the citing call; the synthesis cell shows the delivered text and its python block holds no reference (D11 = (a))', () => {
  const notebook = SANDBOX.all.find((e) => e.type === 'notebook')!.notebook as { cells: Array<{ source?: unknown; metadata?: { role?: string } }> };
  for (const cell of notebook.cells) assert.ok(!cellText(cell).includes('cite_values'), `a cell names the citing call:\n${cellText(cell).slice(0, 300)}`);
  const synthesis = notebook.cells.find((c) => c.metadata?.role === 'synthesis');
  assert.ok(synthesis, 'premise: a synthesis cell');
  const source = cellText(synthesis!);
  assert.ok(source.includes('print("total", 1694251)'), source);
  assert.ok(source.includes(JSON.stringify(SANDBOX_DELIVERED)), 'the cell\'s fallback displays the record\'s output, the values set in');
  assert.ok(!source.includes('[cite:'), 'no reference in the synthesis cell');
});

test('Sandbox in loop (red): the step rides the in-loop session; the record lists the value at the load\'s following call', () => {
  assert.equal(SANDBOX_IN_LOOP.answer, 'Staten Island had 581,937 complaints.');
  assert.equal(SANDBOX_IN_LOOP.publish.status, 200, SANDBOX_IN_LOOP.publish.body);
  const values = (((SANDBOX_IN_LOOP.publish.stored!.extensions as Json)[KEY]) as { values: Json[] }).values;
  assert.deepEqual(values.map((v) => [v.value, v.call, v.row, v.column]), [['581937', 2, 1, 'count']]);
});

test('Sandbox D6 = A (red): on the answering turn no reference reaches any event, and the published answer is the written one', () => {
  assert.equal(SANDBOX_TURN.answer, DELIVERED);
  assert.ok(!answerEvents(SANDBOX_TURN).includes('[cite:'));
  assert.equal(SANDBOX_TURN.publish.status, 200, SANDBOX_TURN.publish.body);
});

// --- The replay --------------------------------------------------------------------------------------------------------------

/** A record with cited values, as the replay reads one: its question, model, calls (the citing call among them), its list
 *  and its trace's citing span and root attribute. Fixed here, so the replay is driven whatever the drives above did. */
const CITED_VALUES_ENTRY = { n: 1, value: '581937', shown: '581,937', call: 1, row: 1, column: 'count', places: [[18, 25]] };
const CITED_RECORD: Json = {
  prompt: { text: QUESTION },
  cost: { model: 'vendor/model-fixture-1' },
  queries: [
    { tool: 'socrata__get_data', operationType: 'query', arguments: { type: 'query', dataset_id: 'cnt1-0001', query: 'SELECT *', portal: PORTAL }, portal: PORTAL },
    { tool: 'cite_values', operationType: 'cite_values', arguments: { citations: [{ call: 1, row: 1, column: 'count' }] } },
  ],
  dataSources: [],
  output: 'Staten Island had 581,937 complaints.',
  extensions: { [KEY]: { values: [CITED_VALUES_ENTRY] } },
  trace: {
    resourceSpans: [{ scopeSpans: [{ spans: [
      { name: 'analysis', spanId: 'r', attributes: [{ key: 'analysis.cited_values', value: { stringValue: JSON.stringify([CITED_VALUES_ENTRY]) } }] },
      { name: 'mcp_tool_call', spanId: 'c', parentSpanId: 'r', attributes: [
        { key: 'tool.name', value: { stringValue: 'cite_values' } }, { key: 'tool.operation_type', value: { stringValue: 'cite_values' } },
        { key: 'tool.cite_outcome', value: { stringValue: 'accepted' } },
      ] },
    ] }] }],
  },
};

test('replay (red): a record with cited values replays; with the setting on the step is answered by the site and the answer is written', async () => {
  const pkg = CITED_RECORD;
  assert.equal(Buffer.from(String(pkg.output)).subarray(18, 25).toString(), '581,937', 'premise: the fixture record\'s place holds its shown text');
  const on = await driveReplay({ script: [getData('cnt1-0001'), cite({ call: 1, row: 1, column: 'count' })], final: WRITTEN }, pkg, true);
  assert.equal(on.status, 200, JSON.stringify(on.body).slice(0, 400));
  assert.equal(on.body.output, DELIVERED);
  const calls = on.body.toolCalls as Json[];
  assert.deepEqual(calls.map((c) => c.name), ['socrata__get_data', 'cite_values']);
  assert.equal(calls[1].citeOutcome, 'accepted');
  assert.deepEqual(on.sent, ['get_data']);
  const turn = await driveReplay({ script: [getData('cnt1-0001'), cite({ call: 1, row: 1, column: 'count' })], final: '', turn: WRITTEN }, pkg, true);
  assert.equal(turn.status, 200);
  assert.equal(turn.body.output, DELIVERED, 'the blocking answering turn is written');
});

test('replay (pin): the same record replays with the setting off, offering no citing step', async () => {
  const off = await driveReplay({ script: [getData('cnt1-0001')], final: 'Staten Island had 581,937 complaints.' }, CITED_RECORD, false);
  assert.equal(off.status, 200, JSON.stringify(off.body).slice(0, 400));
  assert.equal(off.body.output, 'Staten Island had 581,937 complaints.');
  for (const body of off.bodies) assert.ok(!toolNamesOf(body).includes('cite_values'));
});

// --- The hold's progress line -------------------------------------------------------------------------------------------------

const progressOf = (all: Json[]) => all.filter((e) => e.type === 'progress').map((e) => String((e as { message?: unknown }).message ?? (e.data as Json | undefined)?.message ?? ''));

test('the hold\'s progress line (red): with the setting on, the streaming route\'s answering turn reads "Writing the answer…"; off, the base\'s line', async () => {
  const drive = { script: [getData('cnt1-0001'), cite({ call: 1, row: 1, column: 'count' })], final: '', turn: WRITTEN };
  const on = progressOf(await driveStream(drive, true));
  assert.ok(on.includes('Writing the answer…'), on.join(' | '));
  assert.ok(!on.includes('Generating final response...'), on.join(' | '));
  const off = progressOf(await driveStream({ script: [getData('cnt1-0001')], final: '', turn: 'Staten Island had 581,937 complaints.' }, false));
  assert.ok(off.includes('Generating final response...'), off.join(' | '));
  assert.ok(!off.includes('Writing the answer…'), off.join(' | '));
});

// CV3c (contract §16.2 item 3; the seat's Q-A = A2): the held progress event says whether the run's citing step read at
// least one value before the answering turn (`accepted` or `partly-accepted`), so the live view can stand W25's
// annotation under the held line only then. One field, on the held event, with the setting on only; the signed record
// reads no progress event. SHAPED TO FAIL: before CV3c the held event carries no field, so every case below fails, and a
// field set from the hold alone (true on every held run) fails the refused run and the run with no citing call.
const heldOf = (all: Json[]) => all.filter((e) => e.type === 'progress' && e.message === 'Writing the answer…');
const FIELD = 'citedValuesRead';

test('CV3c Q-A = A2 (red): the held event carries citedValuesRead, true where the citing step read a value, false where it read none or never ran', async () => {
  const cases: Array<[string, ScriptedCall[], string, boolean]> = [
    ['accepted', [getData('cnt1-0001'), cite({ call: 1, row: 1, column: 'count' })], WRITTEN, true],
    ['partly-accepted', [getData('cnt1-0001'), cite({ call: 1, row: 1, column: 'count' }, { call: 9, row: 1, column: 'count' })], WRITTEN, true],
    ['refused', [getData('cnt1-0001'), cite({ call: 9, row: 1, column: 'count' })], 'Staten Island had 581,937 complaints.', false],
    ['no citing call', [getData('cnt1-0001')], 'Staten Island had 581,937 complaints.', false],
  ];
  for (const [name, script, turn, read] of cases) {
    const all = await driveStream({ script, final: '', turn }, true);
    const held = heldOf(all);
    assert.equal(held.length, 1, `${name}: premise: one held line (${held.length})`);
    assert.equal(held[0][FIELD], read, `${name}: ${FIELD} on the held event is ${read}: ${JSON.stringify(held[0])}`);
    const elsewhere = all.filter((e) => e !== held[0] && Object.hasOwn(e, FIELD));
    assert.equal(elsewhere.length, 0, `${name}: no other event carries the field`);
  }
  // With the setting off nothing is held: the base's line, and no event carries the field.
  const off = await driveStream({ script: [getData('cnt1-0001')], final: '', turn: 'Staten Island had 581,937 complaints.' }, false);
  assert.ok(progressOf(off).includes('Generating final response...'), 'off: the base\'s line');
  assert.equal(off.filter((e) => Object.hasOwn(e, FIELD)).length, 0, 'off: no event carries the field');
});
