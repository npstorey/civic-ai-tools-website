// CV2a (Sprint CV-1, website #837; contract §6.1 criteria 2 to 6, 8 and 11, M5, and D6 = A): cited values on the
// streaming route, with the setting on, run by the REAL `/api/compare-stream` handler and published through the REAL
// `/api/records` handler and packager.
//
// WHAT IS DRIVEN. The route, the consent gate, the limiter, the prompt composer, the MCP client, the loop core, the
// trace builder, the publish handler and the packager are the real ones; the seams replaced are the ones
// `cited-values-setting-off-driven.test.ts` replaces. The model and the source are loopback servers on fixed ports
// (24863, 24864). The source writes each result as JSON text by hand, so a cell can hold digits a double cannot.
// `MAX_TOOL_RESULT_CHARS` is 1,500 here, so the precision dataset's result is cut for the model, and the cut's
// re-serialisation changes `9007199254740993` and `2.50` in the model's copy (the premise criterion 2 needs).
//
// WHAT MAKES IT ABLE TO FAIL. At the base no step exists: the route offers no `cite_values`, a call to it goes to the
// source, the answer is delivered as written with every reference in it, and the record carries no list. Every red below
// fails at an assertion there.
//
// Run with: npm test

import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import nodeCrypto, { createHash } from 'node:crypto';
import * as nodeModule from 'node:module';
import type { AddressInfo } from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';

mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-10T12:00:00.000Z') });
let randomCounter = 0;
const fixedRandomValues = <T extends ArrayBufferView | null>(array: T): T => {
  if (array) {
    const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (Math.imul(randomCounter++ + 1, 2654435761) >>> 24) & 0xff;
  }
  return array;
};
const fixedUuid = () => {
  const hex = Array.from({ length: 16 }, () => ((randomCounter++ * 37 + 11) & 0xff).toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}` as `${string}-${string}-${string}-${string}-${string}`;
};
Object.defineProperty(globalThis.crypto, 'getRandomValues', { value: fixedRandomValues, configurable: true, writable: true });
Object.defineProperty(globalThis.crypto, 'randomUUID', { value: fixedUuid, configurable: true, writable: true });
(nodeCrypto as unknown as { randomUUID: () => string }).randomUUID = fixedUuid;
nodeModule.syncBuiltinESMExports();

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
const QUESTION = 'How many complaints were filed in Staten Island?';

const STUB_PREFIX = 'file:///civic-cv2-stub/';
const DRIVER_URL = pathToFileURL(path.join(SRC, 'lib/sandbox/driver.ts')).href;
const STUB_SOURCE: Record<string, string> = {
  'next/headers': `export async function headers() { return new Headers({ 'x-forwarded-for': '203.0.113.' + globalThis.__cv2.requester }); }`,
  'next-auth': `export async function getServerSession() { return null; }`,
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
    export async function putPackage(hash, pkg) { globalThis.__cv2.stored.push(JSON.stringify(pkg)); return 'https://storage.invalid/pkg.json'; }
    export async function putCommittedPackage(pkg) { globalThis.__cv2.stored.push(JSON.stringify(pkg)); return 'https://storage.invalid/sealed.json'; }
    export async function findBlob() { return null; }
    export async function putBlob() { return 'https://storage.invalid/blob'; }
    export async function getBlobText() { return null; }`,
  '@/lib/db': `
    const selectChain = { from: () => selectChain, where: () => selectChain, limit: async () => [] };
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
      throw new Error(`CV2 hook: cannot resolve ${specifier}`);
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

interface Globals { stored: string[]; requester: number }
const G: Globals = { stored: [], requester: 0 };
(globalThis as unknown as { __cv2: Globals }).__cv2 = G;

const { consentCookieForTests } = (await import('../../lib/sources/consent-cookie-for-tests.ts')) as typeof import('../../lib/sources/consent-cookie-for-tests.ts');

// --- The source ------------------------------------------------------------------------------------------------------------

/** Row 1 of the precision dataset: the precision ruling's five cells, as the source writes them, and a text cell. */
const PRECISION_ROW = '{"name":"a","big":12345678901234567890,"edge":9007199254740993,"tenth":0.10000000000000001,"pop":1694251,"rate":2.50,"note":null,"borough":"Staten Island"}';
/** 40 rows after it, so the result is cut at the 1,500-character bound. */
const PADDING = Array.from({ length: 40 }, (_unused, i) => `{"name":"pad-${i + 2}","pop":${1000 + i},"filler":"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"}`);
const PRECISION_TEXT = `{"data":[${[PRECISION_ROW, ...PADDING].join(',')}],"total_rows":41}`;
const DATASET_TEXT: Record<string, string> = {
  'prec-0001': PRECISION_TEXT,
  'cnt1-0001': '{"data":[{"borough":"Staten Island","count":"581937"},{"borough":"Bronx","count":"1694251"}],"total_rows":2}',
  'pts1-0001': '{"data":[{"name":"a","latitude":"40.712801","longitude":"-73.990001"},{"name":"b","latitude":"40.720002","longitude":"-73.980003"}],"total_rows":2}',
  'rowc-0001': '{"data":[{"row":"x","v":"11"},{"row":"y","v":"12"}],"total_rows":2}',
  'text-0001': 'The dataset has 41 rows and 8 columns.',
};

let MCP_CALLS: Array<{ name?: string; dataset?: unknown }> = [];
const mcp = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const msg = body ? (JSON.parse(body) as { id?: unknown; method?: string; params?: { name?: string; arguments?: Record<string, unknown> } }) : {};
  if (msg.method === 'tools/call') MCP_CALLS.push({ name: msg.params?.name, dataset: msg.params?.arguments?.dataset_id });
  if (msg.id === undefined) { res.writeHead(202); res.end(); return; }
  const reply = (payload: Record<string, unknown>) => JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...payload });
  if (msg.method === 'initialize') {
    res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'civic-cv2' });
    res.end(reply({ result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'civic-cv2-fixture', version: '0' } } }));
    return;
  }
  if (msg.method === 'prompts/get') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(reply({ error: { code: -32603, message: 'fixture: no skill guidance here' } }));
    return;
  }
  const dataset = String(msg.params?.arguments?.dataset_id);
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  if (dataset === 'fail-0001') {
    res.end(`event: message\ndata: ${reply({ result: { isError: true, content: [{ type: 'text', text: 'fixture: the source failed' }] } })}\n\n`);
    return;
  }
  const text = DATASET_TEXT[dataset] ?? DATASET_TEXT['cnt1-0001'];
  res.end(`event: message\ndata: ${reply({ result: { content: [{ type: 'text', text }] } })}\n\n`);
});
await new Promise<void>((resolve) => mcp.listen(24863, '127.0.0.1', () => resolve()));
mcp.unref();
const MCP_ORIGIN = `http://127.0.0.1:${(mcp.address() as AddressInfo).port}`;

// --- The model ---------------------------------------------------------------------------------------------------------------

/** A scripted turn: a tool call with arguments, or with raw argument text (`raw`) that does not parse. */
interface ScriptedCall { name: string; args?: Record<string, unknown>; raw?: string }
let SCRIPT: ScriptedCall[] = [];
let FINAL = '';
let STREAMED = '';
let MODEL_BODIES: string[] = [];
const model = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf8');
    MODEL_BODIES.push(raw);
    const body = JSON.parse(raw) as Record<string, unknown>;
    const messages = (body.messages ?? []) as Array<{ role?: string; tool_calls?: unknown }>;
    const turn = messages.filter((m) => m.role === 'assistant' && m.tool_calls).length;
    const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
    if (body.stream === true) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const frame = (payload: Record<string, unknown>) =>
        `data: ${JSON.stringify({ id: 'chatcmpl-cv2', object: 'chat.completion.chunk', created: 1, model: 'fake/model', ...payload })}\n\n`;
      // In pieces, so a reference streamed as it came is split across tokens as a model's would be.
      for (let i = 0; i < STREAMED.length; i += 7) res.write(frame({ choices: [{ index: 0, delta: { content: STREAMED.slice(i, i + 7) }, finish_reason: null }] }));
      res.write(frame({ choices: [], usage }));
      res.end('data: [DONE]\n\n');
      return;
    }
    const next = Array.isArray(body.tools) && body.tools.length > 0 ? SCRIPT[turn] : undefined;
    const toolCalls = next ? [{ id: `call-cv2-${turn}`, type: 'function', function: { name: next.name, arguments: next.raw ?? JSON.stringify(next.args) } }] : undefined;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      id: 'chatcmpl-cv2', object: 'chat.completion', created: 1, model: 'fake/model',
      choices: [{ index: 0, message: { role: 'assistant', content: next ? null : FINAL, ...(toolCalls ? { tool_calls: toolCalls } : {}) }, finish_reason: next ? 'tool_calls' : 'stop' }],
      usage,
    }));
  });
});
await new Promise<void>((resolve) => model.listen(24864, '127.0.0.1', () => resolve()));
model.unref();
const MODEL_ORIGIN = `http://127.0.0.1:${(model.address() as AddressInfo).port}`;

// --- Environment ---------------------------------------------------------------------------------------------------------------

for (const name of [
  'DATA_COMMONS_API_KEY', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL', 'SITE_SEAL_ONLY', 'SITE_OUTPUT_FORMAT', 'SITE_CITED_VALUES', 'MODEL_API_KEY',
  'OPENAI_API_KEY', 'MODEL_API_KIND', 'MODEL_API_AUTH', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'EXECUTOR_DRIVER',
  'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'SOURCE_ROUTING', 'SOCRATA_APP_TOKEN', 'DC_API_KEY',
  'CKAN_MCP_URL', 'BOSTON_MCP_URL',
]) {
  delete process.env[name];
}
process.env.MAX_TOOL_RESULT_CHARS = '1500';
process.env.RATE_LIMIT_SECRET = 'fixture';
process.env.SOCRATA_MCP_URL = `${MCP_ORIGIN}/socrata/mcp`;
process.env.DATA_COMMONS_MCP_URL = `${MCP_ORIGIN}/dc/mcp`;
process.env.OPENROUTER_API_KEY = 'placeholder-model-key-cv2';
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
const compareStreamRoute = await import('./compare-stream/route.ts');
const recordsRoute = (await import('./records/route.ts')) as unknown as { POST: (request: Request) => Promise<Response> };
const { buildEvidencePackage } = await import('../../lib/evidence/packager.ts');
const verifyCore = await import('@typedstandards/verify-core');
const { ed25519ph, ed25519 } = await import('@noble/curves/ed25519.js');
type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const importOrNull = (relative: string): Promise<Mod | null> => import(pathToFileURL(path.join(SRC, relative)).href).catch(() => null);
const RAW = await importOrNull('lib/cited-values/raw-json.ts');

// --- The drives ----------------------------------------------------------------------------------------------------------------

type Json = Record<string, unknown>;
const getData = (dataset: string): ScriptedCall => ({ name: 'socrata__get_data', args: { type: 'query', dataset_id: dataset, query: 'SELECT *' } });
const cite = (...citations: Array<{ call: number; row: number; column: string }>): ScriptedCall => ({ name: 'cite_values', args: { citations } });
const PLAIN_MAP = { id: 'plain-map', version: '1' } as const;
const sha = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

interface Drive { name: string; text: string; bodies: string[]; mcp: Array<{ name?: string; dataset?: unknown }>; written: string }
async function drive(name: string, script: ScriptedCall[], answer: { final?: string; streamed?: string }, options: { on?: boolean; routing?: 'in-loop'; map?: boolean } = {}): Promise<Drive> {
  if (options.on !== false) process.env.SITE_CITED_VALUES = 'on';
  if (options.map) process.env.SITE_OUTPUT_FORMAT = 'on';
  if (options.routing) process.env.SOURCE_ROUTING = options.routing;
  SCRIPT = script;
  FINAL = answer.final ?? '';
  STREAMED = answer.streamed ?? '';
  MODEL_BODIES = [];
  MCP_CALLS = [];
  randomCounter = 0;
  G.requester += 1;
  try {
    const response = await compareStreamRoute.POST(new Request('http://localhost/api/compare-stream', {
      method: 'POST',
      headers: { cookie: COOKIE },
      body: JSON.stringify({ query: QUESTION, model: 'fixture-fast', portal: PORTAL, mcpOnly: true, ...(options.map ? { outputFormat: PLAIN_MAP } : {}) }),
    }) as never);
    return { name, text: await response.text(), bodies: MODEL_BODIES.slice(), mcp: MCP_CALLS.slice(), written: answer.final || answer.streamed || '' };
  } finally {
    delete process.env.SITE_CITED_VALUES;
    delete process.env.SITE_OUTPUT_FORMAT;
    delete process.env.SOURCE_ROUTING;
  }
}

/** Every cell of row 1 of the precision dataset, and one row past the cut. */
const MAIN_CITATIONS = [
  { call: 1, row: 1, column: 'edge' }, { call: 1, row: 1, column: 'rate' }, { call: 1, row: 1, column: 'big' },
  { call: 1, row: 1, column: 'tenth' }, { call: 1, row: 1, column: 'pop' }, { call: 1, row: 1, column: 'borough' },
  { call: 1, row: 30, column: 'pop' },
];
/** The AI's answer: a different digit beside [cite:1], a copy in bold, a copy before [cite:5], one cell twice, an
 *  unresolved reference, and non-ASCII text before the first value so a character offset would fail. */
const MAIN_WRITTEN = 'Über die Zählung: edge 9007199254740992 [cite:1]; rate **2.50** [cite:2]; big [cite:3]; tenth [cite:4]; pop 1,694,251 [cite:5]; in [cite:6], and again [cite:6]; unknown [cite:9] here.';
const MAIN_DELIVERED = 'Über die Zählung: edge 9007199254740992 9,007,199,254,740,993; rate **2.5**; big 12,345,678,901,234,567,890; tenth 0.10000000000000001; pop 1,694,251; in Staten Island, and again Staten Island; unknown here.';
const MAIN = await drive('cited, ordinary path', [getData('prec-0001'), cite(...MAIN_CITATIONS)], { final: MAIN_WRITTEN });
const MAIN_OFF = await drive('the same first call, setting off', [getData('prec-0001')], { final: 'No figures.' }, { on: false });
const REFUSALS = await drive('every refusal', [
  { name: 'load_source', args: { alias: 'socrata' } }, getData('prec-0001'), getData('fail-0001'), getData('text-0001'),
  cite({ call: 99, row: 1, column: 'pop' }, { call: 1, row: 1, column: 'pop' }, { call: 3, row: 1, column: 'pop' }, { call: 4, row: 1, column: 'pop' },
    { call: 2, row: 1, column: 'nope' }, { call: 2, row: 999, column: 'pop' }, { call: 2, row: 1, column: 'note' }, { call: 2, row: 30, column: 'pop' }),
], { final: 'No figure could be cited.' }, { routing: 'in-loop' });
const EMPTY = await drive('an empty list', [getData('cnt1-0001'), cite()], { final: 'Nothing cited.' });
const UNPARSED = await drive('arguments that do not parse', [getData('cnt1-0001'), { name: 'cite_values', raw: '{"citations": [' }], { final: 'Nothing cited.' });
const NONE_ON = await drive('nothing cited, setting on', [getData('cnt1-0001')], { final: 'Staten Island had 581,937 complaints.' });
const NONE_OFF = await drive('nothing cited, setting off', [getData('cnt1-0001')], { final: 'Staten Island had 581,937 complaints.' }, { on: false });
const ONLY_REMOVED = await drive('only an unresolved reference', [getData('cnt1-0001')], { final: 'Staten Island had 581,937 [cite:3] complaints.' });
const STREAMED_WRITTEN = 'Staten Island had 581,937 [cite:1] complaints, and [cite:7] more.';
const ANSWERING = await drive('cited, answering turn', [getData('cnt1-0001'), cite({ call: 1, row: 1, column: 'count' })], { streamed: STREAMED_WRITTEN });
const MAP_CITE = await drive('map format with the setting on', [getData('cnt1-0001'), getData('pts1-0001'), { name: 'present_result', args: { result: 2, label: 'name' } }, cite({ call: 1, row: 1, column: 'count' })], { final: 'Staten Island had 581,937 [cite:1] complaints.' }, { map: true });
const COLLISION = await drive('a column already named row', [getData('rowc-0001'), cite({ call: 1, row: 2, column: 'row' })], { final: 'The second was [cite:1].' });

// --- Readers -------------------------------------------------------------------------------------------------------------------

interface Span { name: string; parentSpanId?: string; attributes: Array<{ key: string; value: { stringValue?: string; intValue?: string; boolValue?: boolean } }> }
function events(d: Drive): Json[] {
  return d.text.split('\n').filter((l) => l.startsWith('data: ')).flatMap((l) => {
    try { return [JSON.parse(l.slice('data: '.length)) as Json]; } catch { return []; }
  });
}
function traceOf(d: Drive): Json {
  const trace = events(d).find((e) => e.type === 'trace')?.data as Json | undefined;
  assert.ok(trace, `${d.name}: premise: the route emitted no trace:\n${d.text.slice(0, 600)}`);
  return trace!;
}
const spansOf = (d: Drive): Span[] => (traceOf(d) as { resourceSpans: Array<{ scopeSpans: Array<{ spans: Span[] }> }> }).resourceSpans[0].scopeSpans[0].spans;
const attrs = (span: Span) => Object.fromEntries(span.attributes.map((a) => [a.key, a.value.stringValue ?? a.value.intValue ?? a.value.boolValue]));
function completeOf(d: Drive): { content: string; tools_called: Json[] } {
  const complete = events(d).find((e) => e.type === 'complete' && e.panel === 'withMcp')?.data as { content?: string; tools_called?: Json[] } | undefined;
  assert.ok(complete, `${d.name}: premise: the run did not complete:\n${d.text.slice(0, 600)}`);
  return { content: complete!.content ?? '', tools_called: complete!.tools_called ?? [] };
}
const streamed = (d: Drive): string => events(d).filter((e) => e.type === 'token' && e.panel === 'withMcp').map((e) => String(e.content)).join('');
const citeSpans = (d: Drive) => spansOf(d).filter((s) => s.name === 'mcp_tool_call' && attrs(s)['tool.operation_type'] === 'cite_values').map(attrs);
const synthesis = (d: Drive) => attrs(spansOf(d).filter((s) => s.name === 'synthesis').at(-1)!);
const lastToolMessages = (d: Drive): string[] => {
  const last = JSON.parse(d.bodies[d.bodies.length - 1]) as { messages: Array<{ role?: string; content?: unknown }> };
  return last.messages.filter((m) => m.role === 'tool').map((m) => String(m.content));
};
const toolNames = (body: string): string[] => ((JSON.parse(body) as { tools?: Array<{ function?: { name?: string } }> }).tools ?? []).map((t) => t.function?.name ?? '');

async function publish(d: Drive, extra: Json = {}): Promise<{ status: number; body: string; pkg?: Json }> {
  G.stored = [];
  randomCounter = 0;
  const { content, tools_called } = completeOf(d);
  const res = await recordsRoute.POST(new Request('http://localhost/api/records', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      trace: traceOf(d), prompt: QUESTION, output: content, toolCalls: tools_called, model: 'fixture-fast',
      tokenUsage: { promptTokens: 10, completionTokens: 5 }, promptVisibility: 'full_text', captureMethod: 'chat-flow-stream',
      title: 'Fixture record', summary: 'A fixture.', visibility: 'sealed', ...extra,
    }),
  }));
  const body = await res.text();
  return { status: res.status, body, pkg: res.status === 200 ? (JSON.parse(G.stored[0]) as Json) : undefined };
}
const RECORDS = new Map<Drive, Json>();
async function recordOf(d: Drive): Promise<Json> {
  if (!RECORDS.has(d)) {
    const published = await publish(d);
    assert.equal(published.status, 200, `${d.name}: the publish was refused: ${published.body}`);
    RECORDS.set(d, published.pkg!);
  }
  return RECORDS.get(d)!;
}
const KEY = 'org.civicaitools.cited-values';
const valuesOf = (pkg: Json): Json[] | undefined => ((pkg.extensions as Json | undefined)?.[KEY] as { values?: Json[] } | undefined)?.values;

test('premise: every drive completed and emitted its trace', () => {
  for (const d of [MAIN, MAIN_OFF, REFUSALS, EMPTY, UNPARSED, NONE_ON, NONE_OFF, ONLY_REMOVED, ANSWERING, MAP_CITE, COLLISION]) {
    completeOf(d);
    traceOf(d);
  }
});

// --- Criterion 2: the step ---------------------------------------------------------------------------------------------------

test('criterion 2 (red): the step is offered as cite_values, and the offered name is the span\'s tool.name and operation type', () => {
  for (const body of MAIN.bodies) assert.equal(toolNames(body).filter((n) => n === 'cite_values').length, 1, 'every request offers cite_values once');
  const spans = citeSpans(MAIN);
  assert.equal(spans.length, 1);
  assert.equal(spans[0]['tool.name'], 'cite_values');
  assert.equal(spans[0]['tool.operation_type'], 'cite_values');
});

test('criterion 2 (red): the step is never sent to a source, and is recorded as its own call and span with tool.cite_outcome', () => {
  for (const d of [MAIN, REFUSALS, EMPTY, UNPARSED, ANSWERING, MAP_CITE, COLLISION]) {
    assert.ok(!d.mcp.some((c) => String(c.name).includes('cite_values')), `${d.name}: a source received the citing call`);
    const call = completeOf(d).tools_called.find((c) => c.name === 'cite_values');
    assert.ok(call, `${d.name}: no citing call recorded`);
    assert.equal(call!.operationType, 'cite_values');
    assert.ok(!call!.failed, `${d.name}: a citing call recorded as failed`);
    const span = citeSpans(d)[0];
    for (const refused of ['error', 'mcp.source', 'mcp.server.id', 'mcp.alias', 'mcp.pack_id', 'tool.upstream_name']) {
      assert.ok(!(refused in span), `${d.name}: the citing span carries ${refused}`);
    }
  }
  assert.equal(citeSpans(MAIN)[0]['tool.cite_outcome'], 'partly-accepted');
  assert.equal(citeSpans(REFUSALS)[0]['tool.cite_outcome'], 'refused');
  assert.equal(citeSpans(EMPTY)[0]['tool.cite_outcome'], 'refused', 'an empty list');
  assert.equal(citeSpans(UNPARSED)[0]['tool.cite_outcome'], 'refused', 'arguments that did not parse');
});

// CV3b2 (contract §15, N_S4 = B): the citing call's purpose phrase is the reason the loop records on the call, which the
// card's reason line reads. At CV3b's head it is "to call cite_values". With the setting off no call is a citing call, and
// every byte of the run and its record is the base's: `cited-values-setting-off-driven.test.ts` pins that.
test('CV3b2 S4.b (red): a cited run\'s record carries "to name the values it cites" as the citing call\'s reason', () => {
  for (const d of [MAIN, REFUSALS, EMPTY, UNPARSED, ANSWERING, MAP_CITE, COLLISION]) {
    const calls = completeOf(d).tools_called.filter((c) => c.name === 'cite_values');
    assert.equal(calls.length, 1, `${d.name}: premise: one citing call`);
    assert.equal(calls[0].reason, 'to name the values it cites', `${d.name}: the citing call's reason`);
  }
  for (const d of [MAIN_OFF, NONE_OFF]) {
    assert.ok(!completeOf(d).tools_called.some((c) => c.name === 'cite_values' || c.operationType === 'cite_values'), `${d.name}: a citing call with the setting off`);
  }
});

test('criterion 2 (red): a cell in a shown row is read from the whole result, not from the cut text the model was shown', async () => {
  const shownCopy = lastToolMessages(MAIN)[0];
  assert.match(shownCopy, /^\[call 1\]\n/);
  assert.match(shownCopy, /\[Truncated: showing \d+ of 41 rows\]$/, 'premise: the result was cut for the model');
  assert.ok(shownCopy.includes('9007199254740992') && !shownCopy.includes('9007199254740993'), 'premise: the cut re-serialised the edge cell');
  assert.ok(shownCopy.includes('"rate":2.5,') && !shownCopy.includes('2.50'), 'premise: the cut re-serialised the rate cell');
  const values = valuesOf(await recordOf(MAIN)) ?? [];
  const byColumn = Object.fromEntries(values.map((v) => [v.column, v.value]));
  assert.equal(byColumn.edge, '9007199254740993');
});

test('criterion 2 (red): a row past the cut, and every location the step cannot read, is refused with a sentence and no number', () => {
  const mainReply = lastToolMessages(MAIN)[1];
  assert.match(mainReply, /did not show you row 30/);
  const reply = lastToolMessages(REFUSALS).at(-1)!;
  for (const sentence of [/call 99: it is not one of your earlier tool calls/, /call 1: it is one of this site's own steps/, /call 3: that call failed/, /call 4: its result is not a table of rows/,
    /a column you named is not in its rows/, /it has no row 999/, /has no value in column note/, /did not show you row 30/]) {
    assert.match(reply, sentence);
  }
  assert.doesNotMatch(reply, /Citation \d|\[cite:/, 'a refusal gives no number');
});

// --- Criterion 3: the writer, both paths (D6 = A) -------------------------------------------------------------------------------

test('criterion 3 (red): the delivered answer has the shown text at each reference; a digit typed beside it does not change it; copies taken out by D2\'s draft; the unresolved reference taken out', () => {
  assert.equal(completeOf(MAIN).content, MAIN_DELIVERED);
  assert.ok(!streamed(MAIN).includes('[cite:'), 'no reference reaches the reader\'s stream');
  assert.equal(streamed(MAIN), MAIN_DELIVERED, 'the stream is the delivered answer');
});

test('criterion 3 (red, D6 = A): on the answering turn the answer is held whole, rewritten, and no raw reference reaches the reader\'s stream', () => {
  assert.equal(ANSWERING.bodies.filter((b) => (JSON.parse(b) as Json).stream === true).length, 1, 'premise: the run took the answering turn');
  const tokens = streamed(ANSWERING);
  assert.ok(!tokens.includes('[cite:'), `a raw reference reached the stream: ${tokens}`);
  assert.equal(tokens, 'Staten Island had 581,937 complaints, and more.');
  assert.equal(completeOf(ANSWERING).content, 'Staten Island had 581,937 complaints, and more.');
});

test('criterion 3 (red): an answer with no reference is delivered as the base delivers it', () => {
  assert.equal(completeOf(NONE_ON).content, completeOf(NONE_OFF).content);
  assert.equal(streamed(NONE_ON), streamed(NONE_OFF));
});

test('M5 (pin): with the step offered and nothing cited, the run makes the same number of model requests as with the setting off', () => {
  assert.ok(toolNames(NONE_ON.bodies[0]).includes('cite_values'), 'premise: the step was offered');
  assert.equal(NONE_ON.bodies.length, NONE_OFF.bodies.length);
});

// --- Criterion 4: the list ---------------------------------------------------------------------------------------------------

test('criterion 4 (red): the list is { n, value, shown, call, row, column, places }, numbered in reading order, places are UTF-8 byte offsets of output holding shown', async () => {
  const pkg = await recordOf(MAIN);
  const values = valuesOf(pkg);
  assert.ok(values, 'the record carries the list');
  for (const v of values!) assert.deepEqual(Object.keys(v), ['n', 'value', 'shown', 'call', 'row', 'column', 'places']);
  assert.deepEqual(values!.map((v) => v.n), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(values!.map((v) => v.column), ['edge', 'rate', 'big', 'tenth', 'pop', 'borough']);
  const output = Buffer.from(String(pkg.output), 'utf8');
  const all: number[][] = [];
  for (const v of values!) {
    for (const [s, e] of v.places as number[][]) {
      assert.equal(output.subarray(s, e).toString('utf8'), v.shown);
      all.push([s, e]);
    }
  }
  all.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < all.length; i++) assert.ok(all[i][0] >= all[i - 1][1], 'no two places overlap');
  assert.equal((values!.find((v) => v.column === 'borough')!.places as unknown[]).length, 2, 'the cell named twice is one entry with both places');
  assert.notEqual((values![0].places as number[][])[0][0], String(pkg.output).indexOf('9,007,199,254,740,993'), 'premise: a character offset would differ');
});

test('criterion 4 (red): each call names a queries[] entry a source answered, and the value at the record\'s row and column in the whole result equals the record\'s value', async () => {
  assert.ok(RAW, 'premise: the raw-number reader exists');
  const pkg = await recordOf(MAIN);
  const queries = pkg.queries as Json[];
  for (const v of valuesOf(pkg) ?? []) {
    const q = queries[(v.call as number) - 1];
    assert.ok(q && !q.failed && q.operationType !== 'cite_values', `call ${String(v.call)} names a source's answered call`);
    const rows: Array<Record<string, unknown>> = RAW!.rawRowsOf(PRECISION_TEXT).rows;
    const cell: unknown = rows[(v.row as number) - 1][v.column as string];
    const sourceText: unknown = cell !== null && typeof cell === 'object' && 'raw' in cell ? (cell as { raw: string }).raw : cell;
    assert.equal(String(v.value), String(sourceText) === '2.50' ? '2.5' : String(sourceText), `${String(v.column)}: the whole result's cell`);
  }
});

test('criterion 4 (red, precision): read back from the signed package, the first three cells are text equal to the source\'s digits and the last two are numbers', async () => {
  const pkg = await recordOf(MAIN);
  const byColumn = Object.fromEntries((valuesOf(pkg) ?? []).map((v) => [v.column, v.value]));
  assert.equal(byColumn.big, '12345678901234567890');
  assert.equal(byColumn.edge, '9007199254740993');
  assert.equal(byColumn.tenth, '0.10000000000000001');
  assert.equal(byColumn.pop, 1694251);
  assert.equal(byColumn.rate, 2.5);
  const stored = JSON.stringify(pkg);
  assert.ok(stored.includes('"value":"9007199254740993"') && stored.includes('"value":2.5,'), 'the stored package carries them so');
});

// --- Criterion 5: the trace --------------------------------------------------------------------------------------------------

test('criterion 5 (red): a cited answer\'s output.hash is the record output\'s hash, output.written_hash is the hash of the text as written, and the written text is in no record byte', async () => {
  const pkg = await recordOf(MAIN);
  const span = synthesis(MAIN);
  assert.equal(span['output.hash'], sha(String(pkg.output)));
  assert.equal(span['output.written_hash'], sha(MAIN_WRITTEN));
  const bytes = JSON.stringify(pkg);
  assert.ok(!bytes.includes('9007199254740992 [cite:1]') && !bytes.includes('**2.50** [cite:2]'), 'the text as written is in no record byte');
  const answeringPkg = await recordOf(ANSWERING);
  assert.equal(synthesis(ANSWERING)['output.hash'], sha(String(answeringPkg.output)));
  assert.equal(synthesis(ANSWERING)['output.written_hash'], sha(STREAMED_WRITTEN));
});

test('criterion 5 (red): an answer whose only change was a removed reference carries output.written_hash and no cited-values key; one with no change carries neither', async () => {
  const removed = await recordOf(ONLY_REMOVED);
  assert.equal(completeOf(ONLY_REMOVED).content, 'Staten Island had 581,937 complaints.');
  assert.ok(synthesis(ONLY_REMOVED)['output.written_hash'], 'written_hash where a reference was taken out');
  assert.equal(valuesOf(removed), undefined);
  assert.ok(!(KEY in ((removed.extensions ?? {}) as Json)));
  const none = await recordOf(NONE_ON);
  assert.ok(!('output.written_hash' in synthesis(NONE_ON)));
  assert.ok(!(KEY in ((none.extensions ?? {}) as Json)));
});

// --- Criterion 6: the record -------------------------------------------------------------------------------------------------

function packaged(d: Drive, overrides: Json = {}): { pkg: Json; hash: string } {
  const { content, tools_called } = completeOf(d);
  const built = buildEvidencePackage({
    trace: traceOf(d), prompt: QUESTION, output: content, toolCalls: tools_called as never, model: 'vendor/model-fixture-1',
    tokenUsage: { promptTokens: 10, completionTokens: 5 }, promptVisibility: 'full_text', title: 'Cited', summary: 'Cited.',
    type: 'content/analysis/v1', captureMethod: 'chat-flow-stream', contentProfile: 'datHere',
    extensions: { 'org.civicaitools.notebook': { nbformat: 4, nbformat_minor: 5, cells: [], metadata: {} } },
    signer: { bindingTier: 'platform', identifier: 'fixture-kid', displayName: 'Fixture host' },
    ...overrides,
  } as never);
  return { pkg: built.pkg as unknown as Json, hash: built.hash };
}

test('criterion 6 (red): a packaged record carries the key exactly when the list is non-empty, and verifies at the verify-core the branch holds', async () => {
  const { pkg, hash: packageHash } = packaged(MAIN);
  assert.ok(valuesOf(pkg)?.length, 'premise: the record carries the list');
  for (const d of [NONE_ON, ONLY_REMOVED, EMPTY, REFUSALS]) assert.ok(!(KEY in ((packaged(d).pkg.extensions ?? {}) as Json)), `${d.name}: no list, no key`);
  const seed = Uint8Array.from(Array.from({ length: 32 }, (_unused, i) => (i * 17 + 3) & 0xff));
  const spki = Buffer.concat([Buffer.from([0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00]), Buffer.from(ed25519.getPublicKey(seed))]).toString('base64');
  const kid = String((pkg.metadata as Json).signingKeyId);
  const signature = { signature: Buffer.from(ed25519ph.sign(new TextEncoder().encode(packageHash), seed)).toString('base64'), publicKey: spki, algorithm: 'Ed25519ph', kid };
  const registry = { keys: [{ kid, publicKey: spki, status: 'active', activatedAt: '2026-01-01T00:00:00.000Z', deprecatedAt: null, revokedAt: null, signerIdentity: pkg.signer }] };
  const result = await verifyCore.verifyEvidence(
    { package: pkg as never, packageHash, signature: signature as never, rekorEntryId: null, lifecycle: null },
    { registry: registry as never, fetch: (() => { throw new Error('verify-core touched the network'); }) as never },
  );
  assert.equal(result.hashMatch, true);
  assert.equal(result.signatureValid, true);
  assert.equal(result.contentHash?.status, 'ok');
});

test('the core move, criterion 4 (red): a record with cited values, declaring this site\'s v1 producer profile, verifies at verify-core 0.17.0, whose row for that profile pins revision 6', async () => {
  const PROFILE = 'ai-assisted-analysis/civicaitools-v1';
  const installed = (await import('@typedstandards/verify-core/package.json', { with: { type: 'json' } })).default.version;
  assert.equal(installed, '0.17.0', 'the branch does not hold verify-core 0.17.0');
  const row = (verifyCore.PRODUCER_PROFILE_SUBTYPES as Record<string, { bundle?: { sha256: string } }>)[PROFILE];
  assert.equal(row?.bundle?.sha256, 'e1f6ddf5255f7cc9b172ac9077457df93624f37c2224b7a0a61d82fc0f128a19', 'the installed row does not pin revision 6');
  const { pkg, hash: packageHash } = packaged(MAIN, { producerProfile: PROFILE });
  assert.ok(valuesOf(pkg)?.length, 'premise: the record carries cited values');
  assert.equal(pkg.producerProfile, PROFILE, 'premise: the record declares the profile');
  const seed = Uint8Array.from(Array.from({ length: 32 }, (_unused, i) => (i * 29 + 5) & 0xff));
  const spki = Buffer.concat([Buffer.from([0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00]), Buffer.from(ed25519.getPublicKey(seed))]).toString('base64');
  const kid = String((pkg.metadata as Json).signingKeyId);
  const signature = { signature: Buffer.from(ed25519ph.sign(new TextEncoder().encode(packageHash), seed)).toString('base64'), publicKey: spki, algorithm: 'Ed25519ph', kid };
  const registry = { keys: [{ kid, publicKey: spki, status: 'active', activatedAt: '2026-01-01T00:00:00.000Z', deprecatedAt: null, revokedAt: null, signerIdentity: pkg.signer }] };
  const result = await verifyCore.verifyEvidence(
    { package: pkg as never, packageHash, signature: signature as never, rekorEntryId: null, lifecycle: null },
    { registry: registry as never, fetch: (() => { throw new Error('verify-core touched the network'); }) as never },
  );
  assert.equal(result.hashMatch, true);
  assert.equal(result.signatureValid, true);
  assert.equal(result.contentHash?.status, 'ok');
  assert.equal(result.contentProfile?.status, 'ok', 'the profile and the content profile are consistent under the installed table');
  assert.equal(result.captureMethodVocab?.status, 'ok', 'the capture method is in the profile\'s vocabulary');
});

test('criterion 6 (red): the bundle rows read true of the record: the offer in toolDefinitions, the citing activity, civic:citeOutcome, no source for the step', async () => {
  // A datHere record, as this site's own runs publish: the environment block is the harness's under datHere only.
  const { pkg } = packaged(MAIN);
  const env = (pkg.extensions as Json)['org.civicaitools.environment'] as { toolDefinitions?: Array<{ function?: { name?: string } }> };
  assert.equal(env.toolDefinitions?.at(-1)?.function?.name, 'cite_values', 'fields[10]: cite_values is in the offered tools, last');
  const graph = JSON.stringify(pkg.provenance);
  assert.ok(graph.includes('"civic:citeOutcome":"partly-accepted"'), 'fields[57]: the citing activity states its outcome');
  assert.ok(!graph.includes('mcp-server:unknown'), 'fields[29]: no source agent for the step');
  const sources = JSON.stringify(pkg.dataSources);
  assert.ok(!sources.includes('cite_values'), 'fields[29]: no dataSources entry for the step');
  for (const v of valuesOf(pkg)!) {
    assert.ok(['string', 'number', 'boolean'].includes(typeof v.value), 'fields[16]');
    assert.ok(typeof v.shown === 'string' && (v.shown as string).length > 0, 'fields[17]');
  }
});

test('criterion 6 (red, D1): the packager writes the key from the root span only: a request\'s key is replaced, removed when the span states none, and a list whose places do not hold shown is refused before anything is stored', async () => {
  const planted = { values: [{ n: 1, value: 'planted', shown: 'planted', call: 1, row: 1, column: 'x', places: [[0, 7]] }] };
  const notebook = { 'org.civicaitools.notebook': { nbformat: 4, nbformat_minor: 5, cells: [], metadata: {} } };
  const replaced = packaged(MAIN, { extensions: { ...notebook, [KEY]: planted } }).pkg;
  assert.notDeepEqual(valuesOf(replaced), planted.values, 'replaced by the root span\'s');
  assert.equal((valuesOf(replaced) ?? []).length, 6);
  const removed = packaged(NONE_ON, { extensions: { ...notebook, [KEY]: planted } }).pkg;
  assert.ok(!(KEY in ((removed.extensions ?? {}) as Json)), 'removed when the span states none');
  const refused = await publish(MAIN, { output: completeOf(MAIN).content.replace('9,007', '8,007') });
  assert.equal(refused.status, 400, refused.body);
  assert.equal((JSON.parse(refused.body) as Json).code, 'cited_values_invalid');
  assert.equal(G.stored.length, 0, 'nothing was stored');
});

// --- Criterion 8: a source call's record ----------------------------------------------------------------------------------------

test('criterion 8 (red): with the setting on, a source call\'s response hash and size are the base\'s for the same result; a column named row keeps its column', () => {
  const span = (d: Drive) => attrs(spansOf(d).find((s) => s.name === 'mcp_tool_call' && attrs(s)['tool.dataset_id'] === 'prec-0001')!);
  assert.equal(span(MAIN)['tool.response_hash'], span(MAIN_OFF)['tool.response_hash']);
  assert.equal(span(MAIN)['tool.response_size_bytes'], span(MAIN_OFF)['tool.response_size_bytes']);
  assert.ok(lastToolMessages(MAIN)[0].includes('"row":1,"name":"a"'), 'premise: the rows were numbered for the model');
  const copy = lastToolMessages(COLLISION)[0];
  assert.match(copy, /^\[call 1\]\nThis site numbered the rows of this result in a field named _row/);
  assert.ok(copy.includes('{"_row":1,"row":"x","v":"11"}'), copy);
  assert.equal(completeOf(COLLISION).content, 'The second was y.');
});

// --- Criterion 11: a map-format run with the setting on --------------------------------------------------------------------------

test('criterion 11 (red): a map-format run offers both steps, every answer carries one [call N] line, and each step is recorded with its own operation type', () => {
  for (const body of MAP_CITE.bodies) {
    const names = toolNames(body);
    assert.ok(names.includes('present_result') && names.includes('cite_values'), names.join(','));
  }
  for (const message of lastToolMessages(MAP_CITE)) assert.equal(message.match(/\[call \d+\]\n/g)?.length, 1, message.slice(0, 80));
  const calls = completeOf(MAP_CITE).tools_called;
  assert.equal(calls.find((c) => c.name === 'present_result')?.operationType, 'present_result');
  assert.equal(calls.find((c) => c.name === 'cite_values')?.operationType, 'cite_values');
  assert.equal(completeOf(MAP_CITE).content, 'Staten Island had 581,937 complaints.');
});
