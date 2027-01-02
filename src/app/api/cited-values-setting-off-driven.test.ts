// CV2a (Sprint CV-1, website #837; contract §6.1 criterion 1, A1, and A8 with the setting off): the setting-off pin.
//
// WHAT IS PINNED. For four fixed scripted runs of the REAL `/api/compare-stream` handler, published through the REAL
// `/api/records` handler and packager, with the cited-values setting unset: the request count, the tools of every
// request, the system prompt of every request, every request body as the model endpoint received it, the delivered
// answer, and the packaged record's stored bytes. Each is a SHA-256 measured at the base (`d040fb7`, harness 0.16.0) by
// this file, before any cited-values code existed, so a change that reaches any of them with the setting off fails here.
//
// THE RUNS. "Auto" under all sources and in loop, a map-format run (both steps' precedent), and a run that ends on the
// answering turn (the exception path). Each answer carries a literal `[cite:1]` and a value typed before it, so a writer
// that ran with the setting off would change the delivered text and the record.
//
// WHAT IS FIXED BY CONSTRUCTION. `Date` is mocked to one instant and `crypto.getRandomValues` / `crypto.randomUUID` are
// a counter reset before each drive and each publish, so ids, times and the package id are the same on every run; the
// signing seams are stubbed (no signature is made); the two loopback servers sit on fixed ports (24861, 24862), because
// the flows statement's hash, and so the record's bytes, covers the sources' addresses. Nothing else is listed: every
// byte of each digested value is fixed.
//
// SHOWN ABLE TO FAIL. At the base, a plant of one trailing space on the pass-through answer and one character in the
// answering turn's request text turned all four pins red: the delivered and record digests of the three pass-through
// runs, and the body digest of the answering-turn run (the phase report's evidence). The same runs with the setting on
// differ from every pin (the setting-on comparison below).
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

const STUB_PREFIX = 'file:///civic-cv2-off-stub/';
const DRIVER_URL = pathToFileURL(path.join(SRC, 'lib/sandbox/driver.ts')).href;
const STUB_SOURCE: Record<string, string> = {
  'next/headers': `export async function headers() { return new Headers({ 'x-forwarded-for': '203.0.113.' + globalThis.__cv2off.requester }); }`,
  // CV2b: the Sandbox and replay drives sign in (`session`); every streaming and JSON drive reads none, as before.
  'next-auth': `export async function getServerSession() { return globalThis.__cv2off.session ?? null; }`,
  '@/lib/evidence/sealed-access': `export async function canReadRecord() { return true; }`,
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
    export async function putPackage(hash, pkg) { globalThis.__cv2off.stored.push(JSON.stringify(pkg)); return 'https://storage.invalid/pkg.json'; }
    export async function putCommittedPackage(pkg) { globalThis.__cv2off.stored.push(JSON.stringify(pkg)); return 'https://storage.invalid/sealed.json'; }
    export async function findBlob() { return null; }
    export async function putBlob() { return 'https://storage.invalid/blob'; }
    export async function getBlobText() { return null; }
    export async function getPackage(key) { return globalThis.__cv2off.packages[key] ?? null; }`,
  '@/lib/db': `
    const selectChain = { from: () => selectChain, where: () => selectChain, limit: async () => (globalThis.__cv2off.row ? [globalThis.__cv2off.row] : []) };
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
      throw new Error(`CV2 setting-off hook: cannot resolve ${specifier}`);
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
  /** CV2b: the signed-in session the Sandbox and replay drives read; none otherwise. */
  session?: { user: { id: string } };
  /** CV2b: the stored packages and the one row the replay drive reads. */
  packages: Record<string, unknown>;
  row?: Record<string, unknown>;
}
const G: Globals = { stored: [], requester: 0, packages: {} };
(globalThis as unknown as { __cv2off: Globals }).__cv2off = G;

// E8 (S6 B3): the subject is that the cited-values setting Off leaves requests byte-identical, pinned at the eight; not the count.
(await import('../../lib/mcp/inventory-test-helpers.ts')).admitTheEight();
const { consentCookieForTests } = (await import('../../lib/sources/consent-cookie-for-tests.ts')) as typeof import('../../lib/sources/consent-cookie-for-tests.ts');

// --- The source: each dataset's rows, as JSON text written by hand ------------------------------------------------------

/** Rows as the source writes them. Socrata writes every cell as text; the located rows give the map step a result. */
const DATASET_TEXT: Record<string, string> = {
  'cnt1-0001': '{"data":[{"borough":"Staten Island","count":"581937"},{"borough":"Bronx","count":"1694251"}],"total_rows":2}',
  'pts1-0001': '{"data":[{"name":"a","latitude":"40.712801","longitude":"-73.990001"},{"name":"b","latitude":"40.720002","longitude":"-73.980003"}],"total_rows":2}',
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
    res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'civic-cv2-off' });
    res.end(reply({ result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'civic-cv2-fixture', version: '0' } } }));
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
await new Promise<void>((resolve) => mcp.listen(24861, '127.0.0.1', () => resolve()));
mcp.unref();
const MCP_ORIGIN = `http://127.0.0.1:${(mcp.address() as AddressInfo).port}`;

// --- The model, following one script per drive ---------------------------------------------------------------------------

interface ScriptedCall { name: string; args: Record<string, unknown> }
/** The answer each drive's model writes: as the last turn's content, or, when that is empty, streamed on the answering turn. */
const ANSWER = 'Staten Island had 581,937 [cite:1] complaints — about a third of the Bronx\'s.';
let SCRIPT: ScriptedCall[] = [];
let FINAL_CONTENT = ANSWER;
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
      res.write(frame({ choices: [{ index: 0, delta: { content: ANSWER }, finish_reason: null }] }));
      res.write(frame({ choices: [], usage }));
      res.end('data: [DONE]\n\n');
      return;
    }
    const next = Array.isArray(body.tools) && body.tools.length > 0 ? SCRIPT[turn] : undefined;
    const toolCalls = next ? [{ id: `call-cv2-${turn}`, type: 'function', function: { name: next.name, arguments: JSON.stringify(next.args) } }] : undefined;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      id: 'chatcmpl-cv2', object: 'chat.completion', created: 1, model: 'fake/model',
      choices: [{ index: 0, message: { role: 'assistant', content: next ? null : FINAL_CONTENT, ...(toolCalls ? { tool_calls: toolCalls } : {}) }, finish_reason: next ? 'tool_calls' : 'stop' }],
      usage,
    }));
  });
});
await new Promise<void>((resolve) => model.listen(24862, '127.0.0.1', () => resolve()));
model.unref();
const MODEL_ORIGIN = `http://127.0.0.1:${(model.address() as AddressInfo).port}`;

// --- Environment, before any app module loads ------------------------------------------------------------------------------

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
// CV2b: the JSON route, the Sandbox route and the replay, driven the same way.
const compareRoute = (await import('./compare/route.ts')) as unknown as { POST: (request: Request) => Promise<Response> };
const notebookRoute = (await import('./query-notebook/route.ts')) as unknown as { POST: (request: Request) => Promise<Response> };
const replayRoute = (await import('./evidence/[slug]/replay/route.ts')) as unknown as {
  POST: (request: Request, ctx: { params: Promise<{ slug: string }> }) => Promise<Response>;
};

// --- The drives -------------------------------------------------------------------------------------------------------------

type Json = Record<string, unknown>;
const getData = (dataset: string): ScriptedCall => ({ name: 'socrata__get_data', args: { type: 'query', dataset_id: dataset, query: 'SELECT *' } });
const PLAIN_MAP = { id: 'plain-map', version: '1' } as const;

interface SettingRun {
  name: string;
  script: ScriptedCall[];
  routing?: 'in-loop';
  map?: boolean;
  /** The last turn's content; empty sends the run to the answering turn. */
  final?: string;
}

/** The four fixed runs. */
const RUNS: SettingRun[] = [
  { name: 'auto, all sources', script: [getData('cnt1-0001')] },
  { name: 'auto, in loop', script: [{ name: 'load_source', args: { alias: 'socrata' } }, getData('cnt1-0001')], routing: 'in-loop' },
  { name: 'map format', script: [getData('cnt1-0001'), getData('pts1-0001'), { name: 'present_result', args: { result: 2, label: 'name' } }], map: true },
  { name: 'answering turn', script: [getData('cnt1-0001')], final: '' },
];

const sha = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

interface Measured {
  requests: number;
  tools: string;
  systemPrompts: string;
  bodies: string;
  delivered: string;
  record: string;
}

/** The package each streaming drive stored, by run name: the replay drives replay the "auto, all sources" record. */
const STORED_BY_RUN = new Map<string, string>();
/** CV3a: each streaming drive's whole `complete` event for the with-data panel, its SHA-256, by run name ("(on)" with
 *  the setting on). */
const COMPLETE_BY_RUN = new Map<string, string>();

function events(text: string): Json[] {
  return text.split('\n').filter((l) => l.startsWith('data: ')).flatMap((l) => {
    try { return [JSON.parse(l.slice('data: '.length)) as Json]; } catch { return []; }
  });
}

/** Drive one run and publish it; its digests. `env` is set for the drive and the publish only. */
async function measure(run: SettingRun, env: Record<string, string> = {}): Promise<Measured> {
  for (const [k, v] of Object.entries(env)) process.env[k] = v;
  if (run.map) process.env.SITE_OUTPUT_FORMAT = 'on';
  if (run.routing) process.env.SOURCE_ROUTING = run.routing;
  SCRIPT = run.script;
  FINAL_CONTENT = run.final ?? ANSWER;
  MODEL_BODIES = [];
  MCP_REQUESTS = [];
  randomCounter = 0;
  G.requester += 1;
  try {
    const response = await compareStreamRoute.POST(new Request('http://localhost/api/compare-stream', {
      method: 'POST',
      headers: { cookie: COOKIE },
      body: JSON.stringify({ query: QUESTION, model: 'fixture-fast', portal: PORTAL, mcpOnly: true, ...(run.map ? { outputFormat: PLAIN_MAP } : {}) }),
    }) as never);
    const text = await response.text();
    const all = events(text);
    const trace = all.find((e) => e.type === 'trace')?.data;
    const complete = all.find((e) => e.type === 'complete' && e.panel === 'withMcp')?.data as { content?: string; tools_called?: Json[] } | undefined;
    assert.ok(trace && complete, `${run.name}: premise: the run completed and emitted its trace:\n${text.slice(0, 600)}`);
    const bodies = MODEL_BODIES.slice();
    const parsed = bodies.map((b) => JSON.parse(b) as Json);
    const systemPrompts = parsed.map((b) => ((b.messages ?? []) as Array<{ role?: string; content?: unknown }>).find((m) => m.role === 'system')?.content ?? null);
    G.stored = [];
    randomCounter = 0;
    const published = await recordsRoute.POST(new Request('http://localhost/api/records', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        trace, prompt: QUESTION, output: complete!.content, toolCalls: complete!.tools_called ?? [], model: 'fixture-fast',
        tokenUsage: { promptTokens: 10, completionTokens: 5 }, promptVisibility: 'full_text', captureMethod: 'chat-flow-stream',
        title: 'Fixture record', summary: 'A fixture.', visibility: 'sealed',
      }),
    }));
    assert.equal(published.status, 200, `${run.name}: the publish was refused: ${await published.clone().text()}`);
    assert.equal(G.stored.length, 1, `${run.name}: premise: the handler stored one package`);
    STORED_BY_RUN.set(`${run.name}${env.SITE_CITED_VALUES ? ' (on)' : ''}`, G.stored[0]);
    COMPLETE_BY_RUN.set(`${run.name}${env.SITE_CITED_VALUES ? ' (on)' : ''}`, sha(JSON.stringify(all.find((e) => e.type === 'complete' && e.panel === 'withMcp'))));
    return {
      requests: bodies.length,
      tools: sha(JSON.stringify(parsed.map((b) => b.tools ?? null))),
      systemPrompts: sha(JSON.stringify(systemPrompts)),
      bodies: sha(JSON.stringify(bodies)),
      delivered: sha(complete!.content ?? ''),
      record: sha(G.stored[0]),
    };
  } finally {
    for (const k of Object.keys(env)) delete process.env[k];
    delete process.env.SITE_OUTPUT_FORMAT;
    delete process.env.SOURCE_ROUTING;
  }
}

/** Measured at the base (`d040fb7`, harness 0.16.0) by this file, the setting unset. Re-pinned at S6 B1 (router 0.12.0
 *  to 0.13.1): the records move by the router's version, the inventory reference and City Record's pack 1.2, and the
 *  in-loop prompt and bodies by the directory's two freshness lines; 0.13.1 with those facts set back reproduces every
 *  value pinned before. The in-loop record moved again at the build (S6 B1, rider 2): `considered.total` is the file's
 *  100 entries, not the code list's 8; with the total set back to 8 the build reproduces the value before. Every record
 *  moved again at the build: the flows statement's hash the record carries moves by the file's `place` on every row and
 *  City Record's `base`; with those two fields left out of the rows the build reproduces each value before.
 *  Re-pinned at DC-FIX P3 (router 0.13.1 to 0.13.2, hub #255), each moved fact measured alone: `tools` by Data Commons'
 *  three tools; `systemPrompts` by the preamble's Data Commons line and the Data Commons guidance; `bodies` by those
 *  three; `record` by those three and the router's version. The in-loop run offers no Data Commons tool and carries no
 *  Data Commons words, so only its record moves, by the version and the tools with the inventory that states them.
 *  0.13.2 with those facts set back reproduces every value before; `delivered` does not move. Re-pinned at S6 B2-5
 *  (hub ADR-0041): each `record` moves by its `sourcesOffered` rows, now the sources shown, each with `listedBy`, and by
 *  the profile it declares, `civicaitools-v2`; no request, prompt or delivered answer moves. S6 B3 moves none of them.
 *  S7 W1 (the inventory file `2026-12-27.1`, npstorey/civic-ai-tools#371) moved the in-loop `record` alone, by the
 *  inventory reference it states; with the reference set back every value before returns. Re-pinned at router 0.15.0
 *  and the inventory file `2026-12-28.1` (npstorey/civic-ai-tools#379), each measured alone. The router alone moves the
 *  three all-sources runs' `systemPrompts` and `bodies` (the preamble's Data Commons line and the Data Commons, CKAN
 *  and Boston guidance) and their `record` (those and the router's version); the inventory then moves none of them. The
 *  in-loop run's `systemPrompts` and `bodies` move by the inventory alone (its Data Commons description, in the
 *  directory); its `record` by the router's version (`f3b735f5…`), then by the inventory reference, the file's 101
 *  entries and the directory. No `tools` and no `delivered` moves. Re-pinned at router 0.17.0 and the inventory file
 *  `2026-12-31.1` (#927), each measured alone; the router alone is 0.17.0 with the old file's NYC Checkbook pin moved,
 *  since 0.17.0 refuses the old pin. The router alone moves the three all-sources runs' `systemPrompts` and `bodies` (the
 *  preamble's Socrata and Data Commons lines and the Data Commons guidance with its worked example) and their `record`
 *  (those and the router's version); the inventory then moves none of them. The in-loop run's `systemPrompts` and
 *  `bodies` move by the router (the Socrata line, in the turns after Socrata is loaded: `7dfd8813…`, `d6425588…`), then by
 *  the inventory's Socrata and Data Commons descriptions in the directory; its `record` by those, the router's version
 *  (`e21d1237…`), the inventory reference and the file's 104 entries. No `tools` and no `delivered` moves. */
const PINS: Record<string, Measured> = {
  'auto, all sources': {
    requests: 2,
    tools: 'db3ae838b8d6620f45f39bbc48f11b4f3b08c4720ffddf6f635a184ef4f43c11',
    systemPrompts: 'de9719d6e100f48bd882c4cd8a5c72ceb33bb739d8e0985c21e919197136a707',
    bodies: '514593f63c48edeb9dd76400718ec8214057a3e7eda7df78a5f663c11cc0854c',
    delivered: '808b91f21a8d3800d5141fd8f2d6feec85fe134231d2f2415caac4a8eebd44ec',
    record: '242ac9dee4dfe3d29c64fe76d9b817b00286745445df1b017d1e74f5bf9049eb',
  },
  'auto, in loop': {
    requests: 3,
    tools: '06aa508bf4dcb45238527574a4e30f203c030e97fc74d761be390ae578fb99eb',
    systemPrompts: 'a37419e8779f8f3110e80c0b2586c6fda8062eadb247282d402f5efe9107c14b',
    bodies: '2d7405d6ec715b299e05014f7c1390b552f717e35f1d7540bb76fa945eeca92e',
    delivered: '808b91f21a8d3800d5141fd8f2d6feec85fe134231d2f2415caac4a8eebd44ec',
    record: '7b934124a265759deb57de52d517f8eba8940024a860d298be41a90338e2dd30',
  },
  'map format': {
    requests: 4,
    tools: '2dd15ea763a18447e4db655a1d8810fc4aef4f6909ae1d0029c4a51249951b5b',
    systemPrompts: 'fae445da551ca67ee9df74b7ff980ea9107376d506af57098deb77c88db99622',
    bodies: 'a28e684c5d89634fe2eef44f242529248f51fd8cd7ee29fb7ade1650c70f7937',
    delivered: '808b91f21a8d3800d5141fd8f2d6feec85fe134231d2f2415caac4a8eebd44ec',
    record: 'e784bd8ab88f089e193eef36697c2bc8da1ae889d3d20f9acc7c1263053b8f0c',
  },
  'answering turn': {
    requests: 3,
    tools: '07faca8a482f7ddce7b1da07ddfb1a2cd50bc12a8e4f9f71534882bc97ea6778',
    systemPrompts: 'faac310fc435f3c2010789fcc89913d49903b6ed45c68230f12ecf2516b0c87c',
    bodies: 'e66f08c40affb8c4e9fad4e773418648c44feb4012727b11e507f95fa2acb431',
    delivered: '808b91f21a8d3800d5141fd8f2d6feec85fe134231d2f2415caac4a8eebd44ec',
    record: '3de4f58596f4baf50183da62262c24edfe0f87ed20de9b2c267c25390a15b843',
  },
};

const MEASURED = new Map<string, Measured>();
for (const run of RUNS) MEASURED.set(run.name, await measure(run));

for (const run of RUNS) {
  test(`setting off (pin), ${run.name}: the request count, every request's tools, system prompt and body, the delivered answer and the record are the base's`, (t) => {
    const measured = MEASURED.get(run.name)!;
    t.diagnostic(`${run.name}: ${JSON.stringify(measured)}`);
    assert.deepEqual(measured, PINS[run.name]);
  });
}

// CV3a (contract §6.1 item 1, B10 with the setting off): the streaming route's whole `complete` event for the with-data
// panel, every field and its order, is the base's. Measured at the base (`69a9bdd`) by this file, the setting unset.
const COMPLETE_PINS: Record<string, string> = {
  'auto, all sources': '98035c65389c5c0eba32fd7be42a2e5b3254ff101b214232d5657b2a2f0dc1cd',
  'auto, in loop': '48a649045736bfd2c6fd96ba2ae71b1eeef7fe962a638a153d3019e392ccdc3f',
  'map format': 'f8326db88f6e37e7f81cfb206d952e6cdf222ebc43db53d7a9204cf6805e6467',
  'answering turn': 'e7f700dc55b992d57fffc1bffbf22433985008777939b8b5e7042a4eab5e8a77',
};
for (const run of RUNS) {
  test(`setting off (pin), ${run.name}: the streaming route's whole complete event is the base's (CV3a)`, (t) => {
    t.diagnostic(`${run.name}: complete ${COMPLETE_BY_RUN.get(run.name)}`);
    assert.equal(COMPLETE_BY_RUN.get(run.name), COMPLETE_PINS[run.name]);
  });
}

// The same runs with the setting on: each differs from its pin in the tools offered, the system prompt and the bodies,
// so this comparison reports a change that reaches any of them (the instrument shown able to fail).
const MEASURED_ON = new Map<string, Measured>();
for (const run of RUNS) MEASURED_ON.set(run.name, await measure(run, { SITE_CITED_VALUES: 'on' }));
for (const run of RUNS) {
  test(`setting on (red), ${run.name}: the same comparison reports the difference`, () => {
    const on = MEASURED_ON.get(run.name)!;
    const pin = PINS[run.name];
    assert.notEqual(on.tools, pin.tools, 'the tools offered differ');
    assert.notEqual(on.systemPrompts, pin.systemPrompts, 'the system prompt differs');
    assert.notEqual(on.bodies, pin.bodies, 'the bodies differ');
    assert.equal(on.requests, pin.requests, 'no request is added (A8)');
  });
}

// --- CV2b (contract §6.2 criterion 1): the same pin on the JSON route, the Sandbox route and the replay ------------------
//
// Each route's fixed scripted run, with the setting unset: the request count and every request's tools, system prompt and
// body, and what the route delivers (the JSON route's `withMcp`, the Sandbox route's events and the record published from
// them, the replay's body). Measured at the base (`d040fb7`) by this file, in a worktree of that commit with this file
// copied in; the replay replays the record the "auto, all sources" drive stored. The JSON route's two halves run at once,
// so its bodies are digested in sorted order. Shown able to fail: the same runs with the setting on differ.

interface RouteMeasured {
  requests: number;
  tools: string;
  systemPrompts: string;
  bodies: string;
  delivered: string;
  record?: string;
}

/** The digests of the model requests a drive made, sorted when the route makes them concurrently. */
function requestDigests(bodies: string[], sorted: boolean): Pick<RouteMeasured, 'requests' | 'tools' | 'systemPrompts' | 'bodies'> {
  const ordered = sorted ? bodies.slice().sort() : bodies;
  const parsed = ordered.map((b) => JSON.parse(b) as Json);
  return {
    requests: ordered.length,
    tools: sha(JSON.stringify(parsed.map((b) => b.tools ?? null))),
    systemPrompts: sha(JSON.stringify(parsed.map((b) => ((b.messages ?? []) as Array<{ role?: string; content?: unknown }>).find((m) => m.role === 'system')?.content ?? null))),
    bodies: sha(JSON.stringify(ordered)),
  };
}

function startDrive(script: ScriptedCall[], final: string | undefined, env: Record<string, string>): void {
  for (const [k, v] of Object.entries(env)) process.env[k] = v;
  SCRIPT = script;
  FINAL_CONTENT = final ?? ANSWER;
  MODEL_BODIES = [];
  MCP_REQUESTS = [];
  randomCounter = 0;
  G.requester += 1;
}

function endDrive(env: Record<string, string>): void {
  for (const k of Object.keys(env)) delete process.env[k];
  delete G.session;
  delete G.row;
}

/** The JSON route (`/api/compare`): one run, its `withMcp` half as delivered. */
async function measureJson(env: Record<string, string> = {}): Promise<RouteMeasured> {
  startDrive([getData('cnt1-0001')], undefined, env);
  try {
    const response = await compareRoute.POST(new Request('http://localhost/api/compare', {
      method: 'POST',
      headers: { cookie: COOKIE, 'content-type': 'application/json' },
      body: JSON.stringify({ query: QUESTION, model: 'fixture-fast', portal: PORTAL }),
    }));
    const body = (await response.json()) as { withMcp?: Json };
    assert.equal(response.status, 200, `JSON route: premise: the run completed: ${JSON.stringify(body).slice(0, 400)}`);
    return { ...requestDigests(MODEL_BODIES, true), delivered: sha(JSON.stringify(body.withMcp)) };
  } finally {
    endDrive(env);
  }
}

/** The Sandbox route (`/api/query-notebook`): one run, its events, and the record published from them as the page does. */
async function measureNotebook(env: Record<string, string> = {}): Promise<RouteMeasured> {
  startDrive([getData('cnt1-0001')], undefined, env);
  G.session = { user: { id: `fixture-account-${G.requester}` } };
  try {
    const response = await notebookRoute.POST(new Request('http://localhost/api/query-notebook', {
      method: 'POST',
      headers: { cookie: COOKIE, 'content-type': 'application/json' },
      body: JSON.stringify({ query: QUESTION, model: 'fixture-fast', portal: PORTAL }),
    }));
    const text = await response.text();
    const all = events(text);
    const inputs = all.find((e) => e.type === 'publish_inputs') as { trace?: Json; answer?: string } | undefined;
    assert.ok(inputs?.trace, `Sandbox route: premise: the run completed and emitted its publish inputs:\n${text.slice(0, 600)}`);
    const toolCalls = all.filter((e) => e.type === 'phase_a_tool_call').map(({ type: _type, ...call }) => call); // eslint-disable-line @typescript-eslint/no-unused-vars
    const digests = requestDigests(MODEL_BODIES, false);
    G.stored = [];
    randomCounter = 0;
    const published = await recordsRoute.POST(new Request('http://localhost/api/records', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        trace: inputs!.trace, prompt: QUESTION, output: inputs!.answer, toolCalls, model: 'fixture-fast',
        tokenUsage: { promptTokens: 10, completionTokens: 5 }, promptVisibility: 'full_text', captureMethod: 'chat-flow-stream',
        title: 'Fixture record', summary: 'A fixture.', visibility: 'sealed',
      }),
    }));
    assert.equal(published.status, 200, `Sandbox route: the publish was refused: ${await published.clone().text()}`);
    return { ...digests, delivered: sha(JSON.stringify(all)), record: sha(G.stored[0]) };
  } finally {
    endDrive(env);
  }
}

/** The replay (`/api/records/[slug]/replay`): the "auto, all sources" record replayed, its body as delivered. */
async function measureReplay(env: Record<string, string> = {}): Promise<RouteMeasured> {
  startDrive([getData('cnt1-0001')], undefined, env);
  const stored = STORED_BY_RUN.get('auto, all sources');
  assert.ok(stored, 'replay: premise: the streaming drive stored a record to replay');
  G.session = { user: { id: `fixture-account-${G.requester}` } };
  G.packages['cv2-replay-key'] = JSON.parse(stored!);
  G.row = { slug: 'cv2-replay-fixture', basePackageStorageKey: 'cv2-replay-key', visibility: 'public', creatorId: 'fixture-account' };
  try {
    const response = await replayRoute.POST(new Request('http://localhost/api/records/cv2-replay-fixture/replay', {
      method: 'POST',
      headers: { cookie: COOKIE, 'content-type': 'application/json' },
      body: JSON.stringify({ modelApiKey: 'placeholder-model-key-cv2-replay' }),
    }), { params: Promise.resolve({ slug: 'cv2-replay-fixture' }) });
    const body = (await response.json()) as Json;
    assert.equal(response.status, 200, `replay: premise: the replay completed: ${JSON.stringify(body).slice(0, 400)}`);
    return { ...requestDigests(MODEL_BODIES, false), delivered: sha(JSON.stringify(body)) };
  } finally {
    endDrive(env);
  }
}

const ROUTE_DRIVES: Record<string, (env?: Record<string, string>) => Promise<RouteMeasured>> = {
  'JSON route': measureJson,
  'Sandbox route': measureNotebook,
  replay: measureReplay,
};

/** Measured at the base (`d040fb7`) by this file, the setting unset. Re-pinned at S6 B1 (router 0.13.1): the Sandbox
 *  route's notebook and record move by the router's version and City Record's pack 1.2, as `PINS` above, and again at
 *  the build by the flows statement's hash, as `PINS` above. Re-pinned at DC-FIX P3 (router 0.13.2) by the same facts
 *  as `PINS`; the Sandbox route's `delivered` and `record` also move by the router's version, and the JSON route's and
 *  the replay's `delivered` do not move. Re-pinned at S6 B2-5: the Sandbox route's `delivered` (it carries the trace) and
 *  `record` move by the `sourcesOffered` rows, and `record` by the profile declared, as `PINS` above; the other two routes do
 *  not move. Re-pinned at router 0.15.0 (npstorey/civic-ai-tools#379), by the router alone, as `PINS`; the Sandbox
 *  route's `delivered` and `record` also move by the router's version. The inventory file `2026-12-28.1` moves none.
 *  Re-pinned at router 0.17.0 (#927), by the router alone, as `PINS`; the Sandbox route's `delivered` and `record` also
 *  move by the router's version. The inventory file `2026-12-31.1` moves none. */
const ROUTE_PINS: Record<string, RouteMeasured> = {
  'JSON route': {
    requests: 3,
    tools: '07faca8a482f7ddce7b1da07ddfb1a2cd50bc12a8e4f9f71534882bc97ea6778',
    systemPrompts: 'f81cf4f7da9283ca7c3b84df4d38996c9b15a102216e5986d226a3618e32b950',
    bodies: 'fbc70fa13091ddd7ead8dbbed7406e5f83d6ea628ced693e2d36bdb5894c70d0',
    delivered: '3dff8d96d491d23de44160fed65d19195f96a2c3b38e31e3d3126dcdf2e25749',
  },
  'Sandbox route': {
    requests: 2,
    tools: 'db3ae838b8d6620f45f39bbc48f11b4f3b08c4720ffddf6f635a184ef4f43c11',
    systemPrompts: 'de9719d6e100f48bd882c4cd8a5c72ceb33bb739d8e0985c21e919197136a707',
    bodies: '514593f63c48edeb9dd76400718ec8214057a3e7eda7df78a5f663c11cc0854c',
    delivered: 'ab44ab80589658e0eb07b8878d11d0af6f61591b4029f903e2c52503789fefb7',
    record: 'c5e7e38727121ee66b0db18c7e9cfef911379cd095c1e1df1ed9c930a63b0f3c',
  },
  replay: {
    requests: 2,
    tools: 'db3ae838b8d6620f45f39bbc48f11b4f3b08c4720ffddf6f635a184ef4f43c11',
    systemPrompts: 'de9719d6e100f48bd882c4cd8a5c72ceb33bb739d8e0985c21e919197136a707',
    bodies: '514593f63c48edeb9dd76400718ec8214057a3e7eda7df78a5f663c11cc0854c',
    delivered: '3788305574d81ab6dd8504c42ef284aa92a58ffc54939918dd2528a76a4c220e',
  },
};

const ROUTE_MEASURED = new Map<string, RouteMeasured>();
const ROUTE_MEASURED_ON = new Map<string, RouteMeasured>();
for (const [name, drive] of Object.entries(ROUTE_DRIVES)) ROUTE_MEASURED.set(name, await drive());
for (const [name, drive] of Object.entries(ROUTE_DRIVES)) ROUTE_MEASURED_ON.set(name, await drive({ SITE_CITED_VALUES: 'on' }));

for (const name of Object.keys(ROUTE_DRIVES)) {
  test(`setting off (pin), ${name}: the request count, every request's tools, system prompt and body, and what the route delivers are the base's`, (t) => {
    const measured = ROUTE_MEASURED.get(name)!;
    t.diagnostic(`${name}: ${JSON.stringify(measured)}`);
    assert.deepEqual(measured, ROUTE_PINS[name]);
  });
  test(`setting on (red), ${name}: the same comparison reports the difference, with no request added`, () => {
    const on = ROUTE_MEASURED_ON.get(name)!;
    const off = ROUTE_MEASURED.get(name)!;
    assert.notEqual(on.tools, off.tools, 'the tools offered differ');
    assert.notEqual(on.systemPrompts, off.systemPrompts, 'the system prompt differs');
    assert.notEqual(on.bodies, off.bodies, 'the bodies differ');
    assert.equal(on.requests, off.requests, 'no request is added (A8)');
  });
}

test('premise: no source received a call to a site step, and the answering-turn run took the answering turn', () => {
  assert.ok(!MCP_REQUESTS.some((r) => r.name === 'cite_values' || r.name === 'present_result'));
  assert.equal(MEASURED.get('answering turn')!.requests, MEASURED.get('auto, all sources')!.requests + 1, 'the answering-turn run made one more request');
});
