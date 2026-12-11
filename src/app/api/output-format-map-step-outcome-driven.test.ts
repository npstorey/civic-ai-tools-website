// OF4 criterion 6 (Sprint OF-1, website #810; the cold read's finding 1): each map step states its own outcome.
//
// One question asked in a map format, run by the REAL `/api/compare-stream` handler, loop and trace builder, and
// published through the REAL `/api/records` handler and packager, as `output-format-map-driven.test.ts` drives its
// runs. The seams replaced are that file's: `next/headers`, `next-auth`, `@/lib/auth`, `@/lib/api-auth`, `@/lib/sandbox`,
// `@/lib/evidence/unsigned-tier`, `@/lib/evidence/signing`, `@/lib/storage`, `@/lib/db`, `@/lib/evidence/publication`.
// The model and the MCP source are loopback servers.
//
// THE SHAPE (the red pin as `of3-of4-carried.md` states it, the seat's 7263920805): two data calls, call 1 returning one
// row with a location and call 2 three rows, two of them with one; then three map choices: a label call 1 lacks
// (refused), call 1 (accepted, 1 of 1 mapped), call 2 (accepted, 2 of 3 mapped). The record states the third choice.
//
// WHAT MAKES IT ABLE TO FAIL. The three choices have three different outcomes, and only the third is the run's. At
// `69a9bdd9` every map step reads the run's one W10 line (`withMapStepLabel`, `buildRecordStepView`'s `mapLine`,
// `adapt-record.ts`'s section D), so the refused and the replaced step read "This site mapped 2 of 3 rows from …" too,
// and each surface's test fails at its assertion.
//
// PORTS. The servers take OS-assigned ports. `output-format-map-driven.test.ts` fixes its ports because its record pins
// cover the flows statement's hash, which covers the sources' addresses; this file pins no record byte.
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

// --- The words the fix states (G0B-DRAFT, awaiting G0b) ----------------------------------------------------------------
//
// The two sentences live with the map's other words (`map-words.ts`, `MAP_STEP_REFUSED` and `MAP_STEP_REPLACED`), where
// the words census reads them; G0b's ruled texts replace them there, byte for byte. Read through a computed path so
// this file typechecks at a base that has neither.
const WORDS = (await import(pathToFileURL(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'lib/output-format/map-words.ts')).href)) as Record<string, unknown>;
const FINDING1_REFUSED_DRAFT = WORDS.MAP_STEP_REFUSED as string;
const FINDING1_REPLACED_DRAFT = WORDS.MAP_STEP_REPLACED as string;

// --- A fixed clock and fixed randomness, before any app module loads -----------------------------------------------

mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-20T12:00:00.000Z') });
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
const KEY = 'org.civicaitools.output-format';
const QUESTION = 'Where were the complaints filed?';
const ANSWER = 'The complaints cluster in two places.';

// --- Module hooks (`output-format-map-driven.test.ts`'s, less its ProgressLog hook) ------------------------------------

const STUB_PREFIX = 'file:///civic-of4-f1-stub/';
const STORAGE_INDEX = path.join(SRC, 'lib/storage/index.ts');
const DRIVER_URL = pathToFileURL(path.join(SRC, 'lib/sandbox/driver.ts')).href;
const STUB_SOURCE: Record<string, string> = {
  'next/headers': `export async function headers() { return new Headers({ 'x-forwarded-for': '203.0.113.' + globalThis.__of4f1.requester }); }`,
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
    export async function putPackage(hash, pkg) { globalThis.__of4f1.stored.push(JSON.stringify(pkg)); return 'https://storage.invalid/pkg.json'; }
    export async function putCommittedPackage(pkg) { globalThis.__of4f1.stored.push(JSON.stringify(pkg)); return 'https://storage.invalid/sealed.json'; }
    export async function findBlob() { return null; }
    export async function putBlob(pathname, body) { globalThis.__of4f1.blobs.set(pathname, body); return 'https://storage.invalid/blob'; }
    export async function getBlobText() { return null; }
    export async function listBlobs() { return { items: [], hasMore: false }; }
    export async function deleteBlob() {}`,
  '@/lib/db': `
    const selectChain = { from: () => selectChain, where: () => selectChain, limit: async () => [] };
    export const db = {
      select() { return selectChain; },
      insert() { return { values: async () => {} }; },
    };`,
  '@/lib/evidence/publication': `
    export async function emitPublicationPair() { return { publishesNodeId: 'p', locatedAtNodeId: 'l' }; }`,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.prototype.hasOwnProperty.call(STUB_SOURCE, specifier)) {
      return { url: `${STUB_PREFIX}${encodeURIComponent(specifier)}.mjs`, format: 'module', shortCircuit: true };
    }
    if (specifier === 'next/server') return nextResolve('next/server.js', context);
    if (/^next\/[a-z-]+$/.test(specifier)) return nextResolve(`${specifier}.js`, context);
    if (specifier.startsWith('@/')) {
      const base = path.join(SRC, specifier.slice(2));
      for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        try {
          if (fs.statSync(candidate).isFile()) return { url: pathToFileURL(candidate).href, shortCircuit: true };
        } catch { /* next candidate */ }
      }
      throw new Error(`OF4 finding 1 test hook: cannot resolve ${specifier}`);
    }
    const parent = (context as { parentURL?: string }).parentURL;
    // OF4 hygiene (item 8): a module that imports the store by its relative path (`prompt-blob.ts`) reaches the stub too.
    if (specifier.startsWith('.') && parent?.startsWith('file:') && path.resolve(path.dirname(fileURLToPath(parent)), specifier) === STORAGE_INDEX) {
      return { url: `${STUB_PREFIX}${encodeURIComponent('@/lib/storage')}.mjs`, format: 'module', shortCircuit: true };
    }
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

interface Of4F1Globals { stored: string[]; requester: number; blobs: Map<string, string> }
const GLOBALS: Of4F1Globals = { stored: [], requester: 0, blobs: new Map() };
(globalThis as unknown as { __of4f1: Of4F1Globals }).__of4f1 = GLOBALS;

const { consentCookieForTests } = (await import('../../lib/sources/consent-cookie-for-tests.ts')) as typeof import('../../lib/sources/consent-cookie-for-tests.ts');

// --- The rows each dataset answers with -----------------------------------------------------------------------------

type Row = Record<string, unknown>;
/** Call 1's dataset: one row, with a location. */
const ONE_DATASET = 'one1-0001';
/** Call 2's dataset: three rows, the first and third with a location. */
const THREE_DATASET = 'thr3-0001';
const DATASETS: Record<string, Row[]> = {
  [ONE_DATASET]: [{ complaint_type: 'Noise', latitude: '40.701001', longitude: '-73.901001' }],
  [THREE_DATASET]: [
    { complaint_type: 'Heat', latitude: '40.720002', longitude: '-73.980003' },
    { complaint_type: 'Noise' },
    { complaint_type: 'Rodent', latitude: '40.750005', longitude: '-73.950004' },
  ],
};

const mcp = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const msg = body ? (JSON.parse(body) as { id?: unknown; method?: string; params?: { arguments?: Record<string, unknown> } }) : {};
  if (msg.id === undefined) { res.writeHead(202); res.end(); return; }
  const reply = (payload: Record<string, unknown>) => JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...payload });
  if (msg.method === 'initialize') {
    res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'civic-of4-f1' });
    res.end(reply({ result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'civic-of4-f1-fixture', version: '0' } } }));
    return;
  }
  if (msg.method === 'prompts/get') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(reply({ error: { code: -32603, message: 'fixture: no skill guidance here' } }));
    return;
  }
  const rows = DATASETS[String(msg.params?.arguments?.dataset_id)] ?? [];
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.end(`event: message\ndata: ${reply({ result: { content: [{ type: 'text', text: JSON.stringify({ data: rows, total_rows: rows.length }) }] } })}\n\n`);
});
await new Promise<void>((resolve) => mcp.listen(0, '127.0.0.1', () => resolve()));
mcp.unref();
const MCP_ORIGIN = `http://127.0.0.1:${(mcp.address() as AddressInfo).port}`;

// --- The model, following the script of tool calls ------------------------------------------------------------------

interface SentMessage { role?: string; tool_calls?: unknown[] }
interface ScriptedCall { name: string; args: Record<string, unknown> }
let SCRIPT: ScriptedCall[] = [];
const model = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
    const messages = (body.messages ?? []) as SentMessage[];
    const turn = messages.filter((m) => m.role === 'assistant' && m.tool_calls).length;
    const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
    if (body.stream === true) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const frame = (payload: Record<string, unknown>) =>
        `data: ${JSON.stringify({ id: 'chatcmpl-of4-f1', object: 'chat.completion.chunk', created: 1, model: 'fake/model', ...payload })}\n\n`;
      res.write(frame({ choices: [{ index: 0, delta: { content: ANSWER }, finish_reason: null }] }));
      res.write(frame({ choices: [], usage }));
      res.end('data: [DONE]\n\n');
      return;
    }
    const next = Array.isArray(body.tools) && body.tools.length > 0 ? SCRIPT[turn] : undefined;
    const toolCalls = next ? [{ id: `call-of4-f1-${turn}`, type: 'function', function: { name: next.name, arguments: JSON.stringify(next.args) } }] : undefined;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      id: 'chatcmpl-of4-f1',
      object: 'chat.completion',
      created: 1,
      model: 'fake/model',
      choices: [{ index: 0, message: { role: 'assistant', content: next ? null : ANSWER, ...(toolCalls ? { tool_calls: toolCalls } : {}) }, finish_reason: next ? 'tool_calls' : 'stop' }],
      usage,
    }));
  });
});
await new Promise<void>((resolve) => model.listen(0, '127.0.0.1', () => resolve()));
model.unref();
const MODEL_ORIGIN = `http://127.0.0.1:${(model.address() as AddressInfo).port}`;

// --- Environment, before any app module loads --------------------------------------------------------------------

for (const name of [
  'DATA_COMMONS_API_KEY', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL', 'SITE_SEAL_ONLY', 'SITE_OUTPUT_FORMAT', 'MODEL_API_KEY',
  'OPENAI_API_KEY', 'MODEL_API_KIND', 'MODEL_API_AUTH', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'EXECUTOR_DRIVER',
  'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'SOURCE_ROUTING', 'SOCRATA_APP_TOKEN', 'DC_API_KEY',
  'CKAN_MCP_URL', 'BOSTON_MCP_URL',
]) {
  delete process.env[name];
}
process.env.RATE_LIMIT_SECRET = 'fixture';
process.env.SOCRATA_MCP_URL = `${MCP_ORIGIN}/socrata/mcp`;
process.env.DATA_COMMONS_MCP_URL = `${MCP_ORIGIN}/dc/mcp`;
process.env.OPENROUTER_API_KEY = 'placeholder-model-key-of4-f1';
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

// --- The drive: the site's own "Map" ----------------------------------------------------------------------------------

type Json = Record<string, unknown>;
const PLAIN_MAP = { id: 'plain-map', version: '1' } as const;
const getData = (dataset: string): ScriptedCall => ({ name: 'socrata__get_data', args: { type: 'query', dataset_id: dataset, query: 'SELECT *' } });
const present = (result: number, label: string): ScriptedCall => ({ name: 'present_result', args: { result, label } });

const COOKIE = consentCookieForTests();
const compareStreamRoute = await import('./compare-stream/route.ts');
const recordsRoute = (await import('./records/route.ts')) as unknown as { POST: (request: Request) => Promise<Response> };

SCRIPT = [
  getData(ONE_DATASET),
  getData(THREE_DATASET),
  present(1, 'not_a_column'),
  present(1, 'complaint_type'),
  present(2, 'complaint_type'),
];
GLOBALS.requester = 1;
process.env.SITE_OUTPUT_FORMAT = 'on';
const DRIVE = await (async () => {
  try {
    const response = await compareStreamRoute.POST(new Request('http://localhost/api/compare-stream', {
      method: 'POST',
      headers: { cookie: COOKIE },
      body: JSON.stringify({ query: QUESTION, model: 'fixture-fast', portal: PORTAL, mcpOnly: true, outputFormat: PLAIN_MAP }),
    }) as never);
    return { status: response.status, text: await response.text() };
  } finally {
    delete process.env.SITE_OUTPUT_FORMAT;
  }
})();

// --- Readers --------------------------------------------------------------------------------------------------------

function events(): Json[] {
  return DRIVE.text.split('\n').filter((l) => l.startsWith('data: ')).flatMap((l) => {
    try { return [JSON.parse(l.slice('data: '.length)) as Json]; } catch { return []; }
  });
}
function traceOf(): Json {
  const trace = events().find((e) => e.type === 'trace')?.data as Json | undefined;
  assert.ok(trace, `premise: the route emitted no trace (status ${DRIVE.status}):\n${DRIVE.text.slice(0, 600)}`);
  return trace!;
}
function toolCallsOf(): Json[] {
  const complete = events().find((e) => e.type === 'complete' && e.panel === 'withMcp')?.data as { tools_called?: Json[] } | undefined;
  assert.ok(complete, `premise: the run did not complete:\n${DRIVE.text.slice(0, 600)}`);
  return complete!.tools_called ?? [];
}

let RECORD: Json | undefined;
/** The run published through the real handler, with its own calls; the package as stored. */
async function recordOf(): Promise<Json> {
  if (RECORD) return RECORD;
  GLOBALS.stored = [];
  process.env.SITE_OUTPUT_FORMAT = 'on';
  const res = await recordsRoute.POST(new Request('http://localhost/api/records', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      trace: traceOf(),
      prompt: QUESTION,
      output: ANSWER,
      toolCalls: toolCallsOf(),
      model: 'fixture-fast',
      tokenUsage: { promptTokens: 10, completionTokens: 5 },
      promptVisibility: 'full_text',
      captureMethod: 'chat-flow-stream',
      title: 'Fixture record',
      summary: 'A fixture.',
      visibility: 'sealed',
    }),
  })).finally(() => { delete process.env.SITE_OUTPUT_FORMAT; });
  assert.equal(res.status, 200, `the publish was refused: ${await res.clone().text()}`);
  assert.equal(GLOBALS.stored.length, 1, 'premise: the handler stored one package');
  RECORD = JSON.parse(GLOBALS.stored[0]) as Json;
  return RECORD;
}

const { handleComparisonEvent } = (await import('../../hooks/useStreamingComparison.ts')) as typeof import('../../hooks/useStreamingComparison.ts');
const { adaptComparison } = await import('../../components/answer-view/adapt-comparison.ts');
const { adaptRecord } = await import('../../components/answer-view/adapt-record.ts');
const { buildNarrativeSummary } = await import('../../lib/streaming.ts');

type HookDispatch = Parameters<typeof handleComparisonEvent>[1];
type HookState = Exclude<Parameters<HookDispatch>[0], (...args: never[]) => unknown>;
type HookEvent = Parameters<typeof handleComparisonEvent>[0];

/** The live view's model once the stream ends: every event folded in by the page's hook, then adapted. */
function liveModel() {
  const panel = { content: '', progress: null, progressLog: [], progressGroups: [], isComplete: false };
  let state: HookState = { withoutMcp: { ...panel }, withMcp: { ...panel }, isLoading: true, error: null, evidenceTrace: null, mcpOnly: true } as HookState;
  const setState: HookDispatch = (update) => { state = typeof update === 'function' ? update(state) : update; };
  for (const event of events()) {
    if (typeof event.type !== 'string' || (event.panel !== undefined && event.panel !== 'withMcp')) continue;
    handleComparisonEvent({ ...event, panel: 'withMcp' } as HookEvent, setState);
  }
  const live = state.withMcp as HookState['withMcp'] & { tools_called?: unknown[]; duration_ms?: number; flows?: unknown; keptMap?: string };
  assert.ok(live.isComplete, 'premise: the live panel completed');
  // OF4 criterion 1: the kept map the run stated, as the panel hands it to the view (absent at a base with none).
  const kept: object = live.keptMap !== undefined ? { keptMap: live.keptMap } : {};
  return adaptComparison({
    content: live.content, isComplete: true, isActive: false, queryText: QUESTION, toolsCalled: (live.tools_called ?? []) as never,
    progressGroups: live.progressGroups, progressLog: live.progressLog, duration_ms: live.duration_ms, model: 'fixture-fast', portal: PORTAL,
    evidenceTrace: state.evidenceTrace, instance: null, flows: live.flows as never,
    ...kept,
  });
}
const recordModel = async () => adaptRecord({ stored: (await recordOf()) as never, resolution: null, row: { slug: 'of4-f1', summary: 'S', contentProfile: 'default', captureMethod: 'chat-flow-stream' }, instance: null, servedStatement: null });

/** W10's line for the third choice, the one the record states. */
const W10_THIRD = `This site mapped 2 of 3 rows from dataset ${THREE_DATASET}`;
/** Each map step's text, in call order, after the fix: refused, replaced, then the record's own. */
const EXPECTED = [FINDING1_REFUSED_DRAFT, FINDING1_REPLACED_DRAFT, `${W10_THIRD}.`];
/** The same on the live steps, whose W10 label carries no full stop (`withMapStepLabel`). */
const EXPECTED_LIVE = [FINDING1_REFUSED_DRAFT, FINDING1_REPLACED_DRAFT, W10_THIRD];

// --- Premises ---------------------------------------------------------------------------------------------------------

test('OF4 finding 1 premise: the run is the red pin\'s shape, and its record states the third choice, 2 of 3 drawn', async () => {
  assert.equal(DRIVE.status, 200);
  const calls = toolCallsOf();
  assert.deepEqual(calls.map((c) => c.name), ['socrata__get_data', 'socrata__get_data', 'present_result', 'present_result', 'present_result']);
  assert.deepEqual(calls.slice(0, 2).map((c) => (c.resultSummary as { rows?: number } | undefined)?.rows), [1, 3], 'premise: one row, then three');
  assert.deepEqual(calls.slice(2).map((c) => c.presentOutcome), ['refused', 'accepted', 'accepted']);
  assert.deepEqual(calls.slice(2).map((c) => c.args), [
    { result: 1, label: 'not_a_column' }, { result: 1, label: 'complaint_type' }, { result: 2, label: 'complaint_type' },
  ]);
  const ext = ((await recordOf()).extensions as Json)[KEY] as Json;
  assert.deepEqual(ext.outcome, { drawn: true });
  assert.deepEqual(ext.counts, { returned: 3, drawn: 2, withoutLocation: 1, beyondCap: 0 });
});

// --- Criterion 6 (red): each map step states its own outcome, on each surface -------------------------------------------

test('OF4 criterion 6 (red): the live steps state each map choice\'s own outcome', () => {
  const groups = (liveModel().steps as { groups: Array<{ label: string; entries: Array<{ phase: string; operationType?: string; toolName?: string }> }> }).groups;
  const mapGroups = groups.filter((g) => g.entries.some((e) => e.phase === 'tool_start' && (e.operationType === 'present_result' || e.toolName === 'present_result')));
  assert.equal(mapGroups.length, 3, `premise: three map steps: ${JSON.stringify(groups.map((g) => g.label))}`);
  assert.deepEqual(mapGroups.map((g) => g.label), EXPECTED_LIVE);
});

test('OF4 criterion 6 (red): the record page\'s steps state each map choice\'s own outcome', async () => {
  const steps = ((await recordModel()).steps as { view: { steps: Array<{ label: string; calls: Array<{ outcome: string }> }> } }).view.steps;
  const mapSteps = steps.filter((s) => s.label === 'Choosing what to map');
  assert.equal(mapSteps.length, 3, `premise: three map steps: ${JSON.stringify(steps.map((s) => s.label))}`);
  assert.deepEqual(mapSteps.map((s) => s.calls[0].outcome), EXPECTED);
});

test('OF4 criterion 6 (red): section D states each map choice\'s own outcome', async () => {
  const d = (await recordModel()).disclosure.recordTrace!;
  const mapEntries = d.filter((e) => e.label.startsWith('present_result'));
  assert.equal(mapEntries.length, 3, `premise: three map entries: ${JSON.stringify(d.map((e) => e.label))}`);
  assert.deepEqual(mapEntries.map((e) => e.outcome), EXPECTED);
});

test('OF4 criterion 6 (pin): the summary clause names the record\'s choice, as at the base', () => {
  const summary = buildNarrativeSummary(toolCallsOf() as never);
  assert.ok(summary.endsWith(`, then chose rows from dataset ${THREE_DATASET} for this site to map.`), summary);
});

// --- OF4 criteria 1 and 2 (red): the run keeps the map it drew, and says so; both views name what a click sends -----------
//
// This file holds the one drive of the real route with a Map run, so the kept map is read here: the store (the stub)
// holds the record's own map bytes under their hash's key, the trace event states that hash beside the trace (never in
// it: the trace is what a record signs), and the live view and the record page each name what the button sends.

test('OF4 criterion 2 (red): the run keeps its map by the hash of its bytes, and the trace event states that hash beside the trace', async () => {
  const ext = ((await recordOf()).extensions as Json)[KEY] as Json;
  const bytes = JSON.stringify(ext.map);
  const hash = nodeCrypto.createHash('sha256').update(bytes, 'utf8').digest('hex');
  const event = events().find((e) => e.type === 'trace');
  assert.equal(event?.keptMap, hash, `the trace event states ${JSON.stringify(event?.keptMap)}`);
  assert.equal(GLOBALS.blobs.get(`evidence-refs/${hash}.map.json`), bytes, 'the store does not hold the map\'s bytes under its key');
  assert.ok(!JSON.stringify(event?.data).includes(hash), 'the trace itself carries the kept map\'s hash');
});

test('OF4 criterion 1 (red): the live view names the kept map, and the record page names the record, for the button', async () => {
  const hash = events().find((e) => e.type === 'trace')?.keptMap;
  assert.deepEqual((liveModel() as { mapSend?: unknown }).mapSend, { run: hash });
  assert.deepEqual(((await recordModel()) as { mapSend?: unknown }).mapSend, { record: 'of4-f1' });
});
