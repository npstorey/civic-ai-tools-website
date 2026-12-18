// CV-S S2 (website #857): a CKAN cell cited, and CKAN rows mapped, through the REAL `/api/compare-stream` handler with
// the CKAN server configured, published through the REAL `/api/records` handler and packager, checked at verify-core,
// and read back as the record page reads it (`adaptRecord`, `AnswerView`). Acceptance S2-1, S2-5, the route's half of
// S2-2 and S2-3.
//
// WHAT IS DRIVEN. The route, the consent gate (every source On, the CKAN server among them), the prompt composer, the
// MCP client, the loop core, the trace builder, the publish handler, the packager and the record's view are the real
// ones; the seams replaced are the ones `cited-values-driven.test.ts` replaces. The model and the sources are loopback
// servers on fixed ports (24865, 24866). The CKAN server's stand-in answers a datastore call with the pinned server's
// own captured result (`scripts/fixtures/cv-sources/ckan/f40d0f55/`, README there): its JSON when the call carries
// `response_format: "json"`, its markdown otherwise, as the server does. The model never passes `response_format`.
//
// WHAT MAKES IT ABLE TO FAIL. At the base no CKAN tool is declared: the site sends the model's arguments, the server
// answers markdown, the citing step refuses the cell (`not-rows`), the answer is delivered without it, the record
// carries no list and no row count, and the map step draws nothing. Every red below fails at an assertion there.
//
// Run with: npm test

import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import nodeCrypto from 'node:crypto';
import * as nodeModule from 'node:module';
import type { AddressInfo } from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-18T12:00:00.000Z') });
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
const CAPTURES = path.join(SRC, '..', 'scripts', 'fixtures', 'cv-sources', 'ckan', 'f40d0f55');
const QUESTION = 'How long were the first service requests open?';
/** The portal the model names: an argument only. The server's stand-in reads no portal and nothing leaves the host. */
const PORTAL = 'https://ckan.portal-s2.example.test';
const RESOURCE = '5a1c0f3e-0000-4c05-8000-000000000311';

const STUB_PREFIX = 'file:///civic-cvs2-stub/';
const DRIVER_URL = pathToFileURL(path.join(SRC, 'lib/sandbox/driver.ts')).href;
const STUB_SOURCE: Record<string, string> = {
  'next/headers': `export async function headers() { return new Headers({ 'x-forwarded-for': '203.0.113.' + globalThis.__cvs2.requester }); }
    export async function cookies() { return { get() { return undefined; }, getAll() { return []; }, has() { return false; } }; }`,
  'next-auth': `export async function getServerSession() { return null; } export default function NextAuth() { return () => new Response(null, { status: 404 }); }`,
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
    export function getActiveKeyId() { return 'fixture-kid'; }
    export function getActiveSigner() { return { bindingTier: 'self-asserted', identifier: 'fixture.invalid', displayName: 'Fixture' }; }
    export function signPackage() { return null; }
    export async function getRfc3161Timestamp() { return null; }
    export async function publishToRekor() { return null; }
    export function transparencyLogEntryUrl(id) { return 'https://log.invalid/' + id; }`,
  '@/lib/storage': `
    export async function putPackage(hash, pkg) { globalThis.__cvs2.stored.push(JSON.stringify(pkg)); return 'https://storage.invalid/pkg.json'; }
    export async function putCommittedPackage(pkg) { globalThis.__cvs2.stored.push(JSON.stringify(pkg)); return 'https://storage.invalid/sealed.json'; }
    export async function findBlob() { return null; }
    export async function putBlob() { return 'https://storage.invalid/blob'; }
    export async function getBlobText() { return null; }`,
  '@/lib/db': `
    const selectChain = { from: () => selectChain, where: () => selectChain, limit: async () => [] };
    export const db = { select() { return selectChain; }, insert() { return { values: async () => {} }; } };`,
  '@/lib/evidence/publication': `
    export async function emitPublicationPair() { return { publishesNodeId: 'p', locatedAtNodeId: 'l' }; }`,
};

const candidatesFor = (base: string) => [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')];
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.prototype.hasOwnProperty.call(STUB_SOURCE, specifier)) {
      return { url: `${STUB_PREFIX}${encodeURIComponent(specifier)}.mjs`, format: 'module', shortCircuit: true };
    }
    if (specifier === 'next/server') return nextResolve('next/server.js', context);
    if (/^next\/[a-z-]+$/.test(specifier)) return nextResolve(`${specifier}.js`, context);
    if (specifier.startsWith('@/')) {
      for (const candidate of candidatesFor(path.join(SRC, specifier.slice(2)))) {
        try {
          if (fs.statSync(candidate).isFile()) return { url: pathToFileURL(candidate).href, shortCircuit: true };
        } catch { /* next candidate */ }
      }
      throw new Error(`CV-S S2 hook: cannot resolve ${specifier}`);
    }
    const parent = (context as { parentURL?: string }).parentURL;
    if (specifier.startsWith('.') && !path.extname(specifier) && parent?.startsWith('file:')) {
      for (const candidate of candidatesFor(path.resolve(path.dirname(fileURLToPath(parent)), specifier)).slice(1)) {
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
    // The record view's components, transpiled as `output-format-publish-driven.test.ts` transpiles them.
    if (loadUrl.startsWith('file:') && loadUrl.endsWith('.tsx') && fileURLToPath(loadUrl).startsWith(SRC)) {
      const file = fileURLToPath(loadUrl);
      const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        fileName: file,
        compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      });
      return { format: 'module', source: out.outputText, shortCircuit: true };
    }
    return nextLoad(loadUrl, context);
  },
});

interface Globals { stored: string[]; requester: number }
const G: Globals = { stored: [], requester: 0 };
(globalThis as unknown as { __cvs2: Globals }).__cvs2 = G;

// --- The sources: the CKAN server's stand-in, answering as the pinned server does ----------------------------------------

const capturedResult = (file: string): Record<string, unknown> =>
  (JSON.parse(fs.readFileSync(path.join(CAPTURES, file), 'utf8')) as { result: Record<string, unknown> }).result;
const DATASTORE: Record<string, { json: Record<string, unknown>; markdown: Record<string, unknown> }> = {
  ckan_datastore_search: { json: capturedResult('search-json.json'), markdown: capturedResult('search-markdown.json') },
  ckan_datastore_search_sql: { json: capturedResult('sql-json.json'), markdown: capturedResult('sql-markdown.json') },
};
const router = await import('@typedstandards/civic-typed-router');
const CKAN = router.CIVIC_MANIFEST.find((entry) => entry.sourceId === 'ckan-server')!;
const LISTED = (CKAN.tools as unknown as Array<{ type: string; function: { name: string; description?: string; parameters?: unknown } }>)
  .filter((t) => t.type === 'function')
  .map((t) => ({ name: t.function.name, description: t.function.description, inputSchema: t.function.parameters }));

let SENT: Array<{ path: string; name?: string; args?: Record<string, unknown> }> = [];
const mcp = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const msg = body ? (JSON.parse(body) as { id?: unknown; method?: string; params?: { name?: string; arguments?: Record<string, unknown> } }) : {};
  if (msg.method === 'tools/call') SENT.push({ path: String(req.url), name: msg.params?.name, args: msg.params?.arguments });
  if (msg.id === undefined) { res.writeHead(202); res.end(); return; }
  const reply = (payload: Record<string, unknown>) => {
    res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'civic-cvs2' });
    res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...payload }));
  };
  if (msg.method === 'initialize') return reply({ result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'civic-cvs2-fixture', version: '0' } } });
  if (msg.method === 'tools/list') return reply({ result: { tools: String(req.url).startsWith('/ckan') ? LISTED : [] } });
  if (msg.method !== 'tools/call') return reply({ error: { code: -32603, message: 'fixture: nothing here' } });
  const datastore = String(req.url).startsWith('/ckan') ? DATASTORE[String(msg.params?.name)] : undefined;
  if (!datastore) return reply({ result: { isError: true, content: [{ type: 'text', text: 'fixture: no such tool here' }] } });
  return reply({ result: msg.params?.arguments?.response_format === 'json' ? datastore.json : datastore.markdown });
});
await new Promise<void>((resolve) => mcp.listen(24865, '127.0.0.1', () => resolve()));
mcp.unref();
const MCP_ORIGIN = `http://127.0.0.1:${(mcp.address() as AddressInfo).port}`;

// --- The model -----------------------------------------------------------------------------------------------------------------

interface ScriptedCall { name: string; args: Record<string, unknown> }
let SCRIPT: ScriptedCall[] = [];
let FINAL = '';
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
        `data: ${JSON.stringify({ id: 'chatcmpl-cvs2', object: 'chat.completion.chunk', created: 1, model: 'fake/model', ...payload })}\n\n`;
      res.write(frame({ choices: [{ index: 0, delta: { content: FINAL }, finish_reason: null }] }));
      res.write(frame({ choices: [], usage }));
      res.end('data: [DONE]\n\n');
      return;
    }
    const next = Array.isArray(body.tools) && body.tools.length > 0 ? SCRIPT[turn] : undefined;
    const toolCalls = next ? [{ id: `call-cvs2-${turn}`, type: 'function', function: { name: next.name, arguments: JSON.stringify(next.args) } }] : undefined;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      id: 'chatcmpl-cvs2', object: 'chat.completion', created: 1, model: 'fake/model',
      choices: [{ index: 0, message: { role: 'assistant', content: next ? null : FINAL, ...(toolCalls ? { tool_calls: toolCalls } : {}) }, finish_reason: next ? 'tool_calls' : 'stop' }],
      usage,
    }));
  });
});
await new Promise<void>((resolve) => model.listen(24866, '127.0.0.1', () => resolve()));
model.unref();
const MODEL_ORIGIN = `http://127.0.0.1:${(model.address() as AddressInfo).port}`;

// --- Environment ---------------------------------------------------------------------------------------------------------------

for (const name of [
  'DATA_COMMONS_API_KEY', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL', 'SITE_SEAL_ONLY', 'SITE_OUTPUT_FORMAT', 'SITE_CITED_VALUES', 'MODEL_API_KEY',
  'OPENAI_API_KEY', 'MODEL_API_KIND', 'MODEL_API_AUTH', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'EXECUTOR_DRIVER', 'MAX_TOOL_RESULT_CHARS',
  'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'SOURCE_ROUTING', 'SOCRATA_APP_TOKEN', 'DC_API_KEY',
  'BOSTON_MCP_URL', 'BOSTON_OPENCONTEXT_MCP_URL', 'NEXT_PUBLIC_ANALYTICS_SERVICE', 'NEXT_PUBLIC_ANALYTICS_ID',
]) {
  delete process.env[name];
}
process.env.RATE_LIMIT_SECRET = 'fixture';
process.env.SOCRATA_MCP_URL = `${MCP_ORIGIN}/socrata/mcp`;
process.env.DATA_COMMONS_MCP_URL = `${MCP_ORIGIN}/dc/mcp`;
process.env.CKAN_MCP_URL = `${MCP_ORIGIN}/ckan/mcp`;
process.env.OPENROUTER_API_KEY = 'placeholder-model-key-cvs2';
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

const { consentCookieForTests } = await import('../../lib/sources/consent-cookie-for-tests.ts');
const COOKIE = consentCookieForTests();
const compareStreamRoute = await import('./compare-stream/route.ts');
const recordsRoute = (await import('./records/route.ts')) as unknown as { POST: (request: Request) => Promise<Response> };
const { buildEvidencePackage } = await import('../../lib/evidence/packager.ts');
const verifyCore = await import('@typedstandards/verify-core');
const { ed25519ph, ed25519 } = await import('@noble/curves/ed25519.js');

// --- The drives ----------------------------------------------------------------------------------------------------------------

type Json = Record<string, unknown>;
const SEARCH = 'ckan__ckan_datastore_search';
/** The model's datastore call: no `response_format`, as a model that reads the offered schema writes it. */
const search: ScriptedCall = { name: SEARCH, args: { server_url: PORTAL, resource_id: RESOURCE, limit: 5 } };
const cite = (...citations: Array<{ call: number; row: number; column: string }>): ScriptedCall => ({ name: 'cite_values', args: { citations } });
const PLAIN_MAP = { id: 'plain-map', version: '1' } as const;

interface Drive { name: string; text: string; bodies: string[]; sent: typeof SENT }
async function drive(name: string, script: ScriptedCall[], final: string, options: { map?: boolean } = {}): Promise<Drive> {
  process.env.SITE_CITED_VALUES = 'on';
  if (options.map) process.env.SITE_OUTPUT_FORMAT = 'on';
  SCRIPT = script;
  FINAL = final;
  MODEL_BODIES = [];
  SENT = [];
  randomCounter = 0;
  G.requester += 1;
  try {
    const response = await compareStreamRoute.POST(new Request('http://localhost/api/compare-stream', {
      method: 'POST',
      headers: { cookie: COOKIE },
      body: JSON.stringify({ query: QUESTION, model: 'fixture-fast', mcpOnly: true, ...(options.map ? { outputFormat: PLAIN_MAP } : {}) }),
    }) as never);
    return { name, text: await response.text(), bodies: MODEL_BODIES.slice(), sent: SENT.slice() };
  } finally {
    delete process.env.SITE_CITED_VALUES;
    delete process.env.SITE_OUTPUT_FORMAT;
  }
}

/** Row 1 of the capture: `days_open` 782, `neighborhood` "Riverside", `precinct` "1811", `location_zipcode` "02119". */
const WRITTEN = 'The first request was open [cite:1] days, in [cite:2], precinct [cite:3], ZIP code [cite:4].';
const DELIVERED = 'The first request was open 782 days, in Riverside, precinct 1,811, ZIP code 02119.';
const CITED = await drive('a CKAN cell cited', [
  search,
  cite({ call: 1, row: 1, column: 'days_open' }, { call: 1, row: 1, column: 'neighborhood' }, { call: 1, row: 1, column: 'precinct' }, { call: 1, row: 1, column: 'location_zipcode' }),
], WRITTEN);
const MAPPED = await drive('CKAN rows mapped', [search, { name: 'present_result', args: { result: 1, label: 'neighborhood' } }], 'Five requests.', { map: true });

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
const lastToolMessages = (d: Drive): string[] => {
  const last = JSON.parse(d.bodies[d.bodies.length - 1]) as { messages: Array<{ role?: string; content?: unknown }> };
  return last.messages.filter((m) => m.role === 'tool').map((m) => String(m.content));
};
type Tool = { function?: { name?: string; parameters?: { properties?: Record<string, unknown>; required?: string[] } } };
const offered = (body: string, name: string): Tool | undefined => ((JSON.parse(body) as { tools?: Tool[] }).tools ?? []).find((t) => t.function?.name === name);
const sourceSpan = (d: Drive): Json => attrs(spansOf(d).find((s) => s.name === 'mcp_tool_call' && attrs(s)['tool.name'] === SEARCH)!);

async function publish(d: Drive): Promise<Json> {
  G.stored = [];
  randomCounter = 0;
  const { content, tools_called } = completeOf(d);
  const res = await recordsRoute.POST(new Request('http://localhost/api/records', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      trace: traceOf(d), prompt: QUESTION, output: content, toolCalls: tools_called, model: 'fixture-fast',
      tokenUsage: { promptTokens: 10, completionTokens: 5 }, promptVisibility: 'full_text', captureMethod: 'chat-flow-stream',
      title: 'Fixture record', summary: 'A fixture.', visibility: 'sealed',
    }),
  }));
  const body = await res.text();
  assert.equal(res.status, 200, `${d.name}: the publish was refused: ${body}`);
  return JSON.parse(G.stored[0]) as Json;
}
const KEY = 'org.civicaitools.cited-values';
const valuesOf = (pkg: Json): Json[] | undefined => ((pkg.extensions as Json | undefined)?.[KEY] as { values?: Json[] } | undefined)?.values;

function packaged(d: Drive): { pkg: Json; hash: string } {
  const { content, tools_called } = completeOf(d);
  const built = buildEvidencePackage({
    trace: traceOf(d), prompt: QUESTION, output: content, toolCalls: tools_called as never, model: 'vendor/model-fixture-1',
    tokenUsage: { promptTokens: 10, completionTokens: 5 }, promptVisibility: 'full_text', title: 'Cited', summary: 'Cited.',
    type: 'content/analysis/v1', captureMethod: 'chat-flow-stream', contentProfile: 'datHere',
    extensions: { 'org.civicaitools.notebook': { nbformat: 4, nbformat_minor: 5, cells: [], metadata: {} } },
    signer: { bindingTier: 'platform', identifier: 'fixture-kid', displayName: 'Fixture host' },
  } as never);
  return { pkg: built.pkg as unknown as Json, hash: built.hash };
}

test('premise: both drives completed and emitted a trace, and the CKAN server was offered and called', () => {
  for (const d of [CITED, MAPPED]) {
    completeOf(d);
    traceOf(d);
    assert.ok(offered(d.bodies[0], SEARCH), `${d.name}: ${SEARCH} was not offered`);
    assert.deepEqual(d.sent.map((s) => [s.path, s.name]), [['/ckan/mcp', 'ckan_datastore_search']], `${d.name}: the calls the sources received`);
  }
});

// --- S2-2, on the route: the offer, the call sent, the record and the span ----------------------------------------------------

test('S2-2 (red): with cited values on, the offered ckan__ckan_datastore_search takes no response_format; the call is sent, recorded and spanned with json', () => {
  for (const body of CITED.bodies) {
    const tool = offered(body, SEARCH);
    if (!tool) continue;
    assert.equal(Object.hasOwn(tool.function?.parameters?.properties ?? {}, 'response_format'), false, 'the offered schema takes response_format');
  }
  const expected = { server_url: PORTAL, resource_id: RESOURCE, limit: 5, response_format: 'json' };
  assert.deepEqual(CITED.sent[0].args, expected, 'the arguments the server received');
  assert.deepEqual(completeOf(CITED).tools_called[0].args, expected, 'the arguments the record states');
  assert.deepEqual(JSON.parse(String(sourceSpan(CITED)['tool.arguments'])), expected, 'the arguments the span states');
});

// --- S2-1: a CKAN cell cited, written, recorded, verified and marked ---------------------------------------------------------

test('S2-1 (red): the citation of four CKAN cells is accepted, and the answer is written with their shown text', () => {
  const reply = lastToolMessages(CITED)[1];
  assert.doesNotMatch(reply, /not a table of rows/, 'the step refused the call as not rows');
  assert.equal(attrs(spansOf(CITED).find((s) => s.name === 'mcp_tool_call' && attrs(s)['tool.operation_type'] === 'cite_values')!)['tool.cite_outcome'], 'accepted');
  assert.equal(completeOf(CITED).content, DELIVERED);
});

test('S2-1 (red), S2-3 (red): the record states the list, the call\'s rows delivered and its columns; verify-core passes it unchanged', async () => {
  const pkg = await publish(CITED);
  assert.deepEqual(valuesOf(pkg), [
    { n: 1, value: 782, shown: '782', call: 1, row: 1, column: 'days_open', places: [[27, 30]] },
    { n: 2, value: 'Riverside', shown: 'Riverside', call: 1, row: 1, column: 'neighborhood', places: [[40, 49]] },
    { n: 3, value: '1811', shown: '1,811', call: 1, row: 1, column: 'precinct', places: [[60, 65]] },
    { n: 4, value: '02119', shown: '02119', call: 1, row: 1, column: 'location_zipcode', places: [[76, 81]] },
  ]);
  const query = (pkg.queries as Json[])[0];
  assert.equal(query.resultRows, 5, 'records.length, never total (3,000)');
  assert.equal(query.resultColumns, 13);
  const { pkg: built, hash: packageHash } = packaged(CITED);
  assert.ok(valuesOf(built)?.length === 4, 'premise: the packaged record carries the list');
  const seed = Uint8Array.from(Array.from({ length: 32 }, (_unused, i) => (i * 17 + 3) & 0xff));
  const spki = Buffer.concat([Buffer.from([0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00]), Buffer.from(ed25519.getPublicKey(seed))]).toString('base64');
  const kid = String((built.metadata as Json).signingKeyId);
  const signature = { signature: Buffer.from(ed25519ph.sign(new TextEncoder().encode(packageHash), seed)).toString('base64'), publicKey: spki, algorithm: 'Ed25519ph', kid };
  const registry = { keys: [{ kid, publicKey: spki, status: 'active', activatedAt: '2026-01-01T00:00:00.000Z', deprecatedAt: null, revokedAt: null, signerIdentity: built.signer }] };
  const result = await verifyCore.verifyEvidence(
    { package: built as never, packageHash, signature: signature as never, rekorEntryId: null, lifecycle: null },
    { registry: registry as never, fetch: (() => { throw new Error('verify-core touched the network'); }) as never },
  );
  assert.equal(result.hashMatch, true);
  assert.equal(result.signatureValid, true);
  assert.equal(result.contentHash?.status, 'ok');
  const env = (built.extensions as Json)['org.civicaitools.environment'] as { toolDefinitions?: Tool[] };
  const recorded = env.toolDefinitions?.find((t) => t.function?.name === SEARCH);
  assert.ok(recorded, 'premise: the record states the offered tools');
  assert.equal(Object.hasOwn(recorded!.function?.parameters?.properties ?? {}, 'response_format'), false, 'S2-2: the recorded offer takes no response_format');
});

const { adaptRecord } = (await import('../../components/answer-view/adapt-record.ts')) as unknown as { adaptRecord: (input: Json) => Json };
const { createElement } = await import('react');
const { renderToStaticMarkup } = (await import('react-dom/server')) as unknown as { renderToStaticMarkup: (element: unknown) => string };
type AnyComponent = import('react').ComponentType<Record<string, unknown>>;
const { default: AnswerView } = (await import('../../components/answer-view/AnswerView.tsx')) as unknown as { default: AnyComponent };
const { AnswerLayoutsProvider } = (await import('../../components/answer-view/AnswerLayoutsProvider.tsx')) as unknown as { AnswerLayoutsProvider: AnyComponent };
const { SessionProvider } = (await import('next-auth/react')) as unknown as { SessionProvider: AnyComponent };
const { ANSWER_FIRST } = (await import('../../lib/answer-layout/index.ts')) as unknown as { ANSWER_FIRST: unknown };

test('S2-1 (red): the record page marks each cited CKAN value, in the list\'s order', async () => {
  const pkg = await publish(CITED);
  const model = adaptRecord({ stored: pkg, resolution: null, row: { slug: 'cvs2', summary: 'S', contentProfile: 'default', captureMethod: 'chat-flow-stream' }, instance: null, servedStatement: null });
  const html = renderToStaticMarkup(createElement(SessionProvider, { session: null }, createElement(AnswerLayoutsProvider, { value: { default: ANSWER_FIRST, offered: [ANSWER_FIRST] } }, createElement(AnswerView, { model }))));
  const marks = [...html.matchAll(/<button[^>]*data-part="cited-mark"[^>]*data-cited-n="(\d+)"/g)].map((m) => m[1]);
  // The page draws the answer twice, in its place and again in F (`answer-view-layout.test.ts`, "one mark in the answer
  // and one in F, the answer again"), so each copy carries the four marks in order.
  assert.deepEqual(marks, ['1', '2', '3', '4', '1', '2', '3', '4']);
  for (const shown of ['782', 'Riverside', '1,811', '02119']) assert.ok(html.includes(shown), `the page shows ${shown}`);
});

// --- S2-5: a map over a CKAN call's rows -------------------------------------------------------------------------------------

test('S2-5 (red): a map format over the CKAN call\'s rows is drawn, from the rows\' own coordinates', () => {
  const present = attrs(spansOf(MAPPED).find((s) => s.name === 'mcp_tool_call' && attrs(s)['tool.operation_type'] === 'present_result')!);
  assert.equal(present['tool.present_outcome'], 'accepted');
  const root = attrs(spansOf(MAPPED).find((s) => !s.parentSpanId)!);
  const result = JSON.parse(String(root['analysis.output_format_result'])) as { outcome: { drawn: boolean }; counts: { returned: number; drawn: number }; map: { features: Array<{ geometry: { coordinates: number[] } }> } };
  assert.equal(result.outcome.drawn, true, JSON.stringify(result).slice(0, 300));
  assert.deepEqual([result.counts.returned, result.counts.drawn], [5, 5]);
  assert.deepEqual(result.map.features[0].geometry.coordinates, [-71.03788, 42.354285], 'row 1\'s longitude and latitude');
});
