// S6 B3, F1's record drive (npstorey/civic-ai-tools#346; B3 contract r2 §4, F1; the G0 drive owed by the first leg): a
// record built by the real loop with a call to a pack outside the eight names that pack by the name its file writes, in
// the record's "Data sources used" line, on the record page and in the notebook, with and without an `mcp.source` span.
//
// RED at the first leg's head (f479a2e):
//   - the notebook's load note, read from the code list (`tool-to-cell.ts`), says the run's load of `healthdata_gov`
//     "named no source of the directory: nothing loaded" although the record says it loaded (B3-L29 replaces it);
//   - a trace whose pack call carries no `mcp.source` resolves the call by the tool name to the pack's id, and no
//     registry entry names that id, so `dataSources` holds nothing for the one call that returned data.
//
// WHAT IS DRIVEN. `/api/compare-stream`'s real `POST`, in loop (`SOURCE_ROUTING=in-loop`), the real streaming loop
// against a scripted model, and the real MCP client against a loopback base that counts every request. The reader has
// Socrata and HealthData.gov On, every other source Off, so the run lists two and no selection runs. The model loads
// HealthData.gov and calls `healthdata_gov__get_data`. The run's trace and calls are packaged by the real packager
// (`buildEvidencePackage`), read by the record page's one renderer (`adaptRecord`) and by the notebook's load note
// (`renderDiscoverySummaryCell`).
//
// SHAPED TO FAIL. The pack is one nothing else in the run touches, on a dataset no other call names, and its name is
// the file's, which no code list holds: a reader that names it from the code list cannot print it. The run without
// `mcp.source` is the same run with that one attribute removed from every span, so the two can differ only by it.
//
// No network: every address is loopback and every key a placeholder.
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
const REPO = path.resolve(SRC, '..');

// --- Module hooks -------------------------------------------------------------

const STUB_PREFIX = 'file:///s6-b3-pack-record-stub/';
const STUB_SOURCE: Record<string, string> = {
  'next/headers': `export async function headers() { return new Headers({ 'x-forwarded-for': '203.0.113.64' }); }`,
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
      throw new Error(`s6-b3 test hook: cannot resolve ${specifier}`);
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

const RECEIVED: Array<{ path: string; method: string; tool?: string; args?: Record<string, unknown> }> = [];
const GR = JSON.parse(fs.readFileSync(path.join(HERE, '../../lib/mcp/fixtures/socrata-tools-at-gr.json'), 'utf8')) as { serverInfo: { name: string; version: string }; tools: unknown[] };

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
  res.end(`event: message\ndata: ${reply({ result: { content: [{ type: 'text', text: JSON.stringify({ data: [{ value: 7 }], total_rows: 1 }) }], isError: false } })}\n\n`);
});
await new Promise<void>((resolve) => mcp.listen(0, '127.0.0.1', () => resolve()));
mcp.unref();
const MCP_ORIGIN = `http://127.0.0.1:${(mcp.address() as AddressInfo).port}`;

for (const name of [
  'BOSTON_OPENCONTEXT_MCP_URL', 'CKAN_MCP_URL', 'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'DATA_COMMONS_API_KEY',
  'MODEL_API_KIND', 'MODEL_API_AUTH', 'MODEL_API_VERSION', 'MODEL_CATALOG', 'MODEL_CATALOG_PATH', 'OPENROUTER_API_KEY',
  'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL', 'EXECUTOR_DRIVER', 'SOURCE_ROUTING',
]) delete process.env[name];
process.env.MODEL_API_KEY = 'placeholder-model-key-s6-b3';
process.env.SOCRATA_MCP_URL = `${MCP_ORIGIN}/socrata/mcp`;
process.env.DATA_COMMONS_MCP_URL = `${MCP_ORIGIN}/dc/mcp`;
// The packager's instance identity, as every packaging test declares it.
const { REFERENCE_IDENTITY_ENV } = await import('../../lib/evidence/reference-identity-fixture.ts');
for (const [name, value] of Object.entries(REFERENCE_IDENTITY_ENV)) process.env[name] ??= value;
process.env.PUBLISHER_KEY_ID = 'platform:test-suite-kid';

// The app's own inventory, as it loads at module load: no seam opened.
const inventory = await import('../../lib/mcp/inventory.ts');
const { consentCookieForTests } = await import('../../lib/sources/consent-cookie-for-tests.ts');
const { buildFlowsStatementFor } = await import('../../lib/flows/statement.ts');
const { startScriptedModelServer } = await import('../../lib/model-loop/test-harness.ts');
const { _resetDefaultModelClientForTests } = await import('../../lib/model-client.ts');
const { getDefaultModel } = await import('@/lib/model-resolver');
const { buildEvidencePackage } = await import('../../lib/evidence/packager.ts');
const { adaptRecord } = await import('../../components/answer-view/adapt-record.ts');
const { renderDiscoverySummaryCell } = await import('../../lib/notebook-author/tool-to-cell.ts');
const { readerSourceName } = await import('../../lib/sources/source-name.ts');
const compareRoute = (await import('./compare-stream/route.ts')) as { POST: (request: Request) => Promise<Response> };

const HEALTH = inventory.loadedInventory().admitted.find((entry) => entry.sourceId === 'healthdata-gov');
/** The name the file writes for the pack, as a reader reads it. */
const HEALTH_NAME = HEALTH ? readerSourceName({ sourceId: HEALTH.sourceId, displayName: HEALTH.displayName }) : '';

// --- The drive ------------------------------------------------------------------------

type Json = Record<string, unknown>;
interface OtlpSpan { name?: string; attributes?: Array<{ key: string; value: { stringValue?: string; boolValue?: boolean } }> }

function spansOf(trace: unknown): OtlpSpan[] {
  const spans: OtlpSpan[] = [];
  const t = (trace ?? {}) as { resourceSpans?: Array<{ scopeSpans?: Array<{ spans?: OtlpSpan[] }> }> };
  for (const rs of t.resourceSpans ?? []) for (const ss of rs.scopeSpans ?? []) spans.push(...(ss.spans ?? []));
  return spans;
}

const HEALTH_ARGS = { type: 'query', dataset_id: 'abcd-1234', query: 'SELECT count(*)' };

const scripted = await startScriptedModelServer([
  { toolCalls: [{ id: 'l1', name: 'load_source', args: { alias: 'healthdata_gov' } }] },
  { toolCalls: [{ id: 'c1', name: 'healthdata_gov__get_data', args: HEALTH_ARGS }] },
  { content: 'One figure was retrieved.' },
]);
const MODEL_ID = getDefaultModel().id;
process.env.MODEL_API_BASE_URL = scripted.url;
process.env.SOURCE_ROUTING = 'in-loop';
_resetDefaultModelClientForTests();
const statement = buildFlowsStatementFor(null);
const states = Object.fromEntries(statement.sources.map((s) => [s.sourceId, ['socrata', 'healthdata-gov'].includes(s.sourceId) ? 'on' : 'off'])) as Record<string, 'on' | 'off'>;
const before = RECEIVED.length;
let events: Json[] = [];
try {
  const response = await compareRoute.POST(new Request('http://localhost/api/compare-stream', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: consentCookieForTests(states, statement) },
    body: JSON.stringify({ query: 'How many hospitals reported in 2025?', model: MODEL_ID, mcpOnly: true }),
  }));
  const text = await Promise.race([
    response.text(),
    new Promise<string>((_, reject) => setTimeout(() => reject(new Error('the response stream did not close within 20 s')), 20_000).unref()),
  ]);
  events = text.split('\n').filter((line) => line.startsWith('data: ')).map((line) => JSON.parse(line.slice('data: '.length)) as Json);
} finally {
  delete process.env.SOURCE_ROUTING;
  _resetDefaultModelClientForTests();
  await new Promise<void>((resolve) => scripted.server.close(() => resolve()));
}
const toolCallsSent = RECEIVED.slice(before).filter((r) => r.method === 'tools/call');
const TRACE = events.find((e) => e.type === 'trace')?.data as Json | undefined;
const TOOL_CALLS = ((events.find((e) => e.type === 'complete' && e.panel === 'withMcp')?.data as { tools_called?: unknown[] } | undefined)?.tools_called ?? []) as Array<Json & { name: string; args: Json }>;

/** The run's trace with `mcp.source` removed from every span. */
function withoutSourceAttribute(trace: Json): Json {
  const copy = JSON.parse(JSON.stringify(trace)) as Json;
  let removed = 0;
  for (const span of spansOf(copy)) {
    const before = span.attributes?.length ?? 0;
    span.attributes = span.attributes?.filter((a) => a.key !== 'mcp.source');
    removed += before - (span.attributes?.length ?? 0);
  }
  assert.ok(removed > 0, 'premise: the run\'s trace states mcp.source on some span');
  return copy;
}

function packageOf(trace: Json) {
  return buildEvidencePackage({
    trace,
    prompt: 'How many hospitals reported in 2025?',
    output: 'One figure was retrieved.',
    toolCalls: TOOL_CALLS as never,
    model: 'vendor/model-fixture-1',
    tokenUsage: { promptTokens: 10, completionTokens: 5 },
    promptVisibility: 'full_text',
    title: 'Hospital reports',
    summary: 'Hospital reports.',
    type: 'content/analysis/v1',
    captureMethod: 'chat-flow-stream',
    contentProfile: 'datHere',
    extensions: { 'org.civicaitools.notebook': { nbformat: 4, nbformat_minor: 5, cells: [], metadata: {} } },
  }).pkg;
}

type Loose = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function recordView(pkg: unknown): Loose {
  return adaptRecord({
    stored: pkg as never,
    resolution: null,
    row: { slug: 'fixture-record', summary: 'Hospital reports.', contentProfile: 'datHere', captureMethod: 'chat-flow-stream' } as never,
    instance: null,
    servedStatement: null,
  } as never) as Loose;
}

function usedSources(view: Loose): string | undefined {
  const sections = JSON.stringify(view);
  const environment = (view.sources?.environment ?? view.environment ?? findEnvironment(view)) as Array<{ label: string; value: string }> | undefined;
  return environment?.find((item) => item.label === 'Data sources used')?.value ?? (sections.match(/"label":"Data sources used","value":"([^"]*)"/)?.[1]);
}

function findEnvironment(value: unknown): Array<{ label: string; value: string }> | undefined {
  if (Array.isArray(value)) {
    if (value.some((item) => (item as { label?: unknown } | null)?.label === 'Data sources used')) return value as Array<{ label: string; value: string }>;
    for (const item of value) { const found = findEnvironment(item); if (found) return found; }
    return undefined;
  }
  if (value !== null && typeof value === 'object') {
    for (const item of Object.values(value)) { const found = findEnvironment(item); if (found) return found; }
  }
  return undefined;
}

function notebookNote(): string {
  const cell = renderDiscoverySummaryCell(TOOL_CALLS as never);
  const text = Array.isArray(cell?.source) ? cell!.source.join('') : String(cell?.source ?? '');
  return text.split('### Sources loaded')[1] ?? '';
}

test('F1 record premise: the run loaded HealthData.gov and its one data call reached the base with the pack\'s portal', () => {
  assert.ok(HEALTH && HEALTH.base === 'socrata', 'healthdata-gov is a Socrata pack in the file');
  assert.ok(HEALTH_NAME.startsWith('HealthData.gov'), `premise: the file's name for the pack: ${HEALTH_NAME}`);
  assert.ok(TRACE, `the route emitted no trace; its events: ${JSON.stringify(events.map((e) => e.type))}`);
  assert.deepEqual(toolCallsSent.map((r) => [r.path, r.tool, r.args?.portal]), [['/socrata/mcp', 'get_data', 'healthdata.gov']]);
  const load = TOOL_CALLS.find((call) => call.name === 'load_source');
  assert.equal(load?.loadOutcome, 'loaded', `the load's outcome: ${JSON.stringify(load)}`);
});

for (const [label, trace] of [['with mcp.source', () => TRACE!], ['without mcp.source', () => withoutSourceAttribute(TRACE!)]] as const) {
  test(`F1 record (${label}): the record's "Data sources used" names the pack by the file's name`, () => {
    const pkg = packageOf(trace());
    const sources = pkg.dataSources as Array<{ sourceId: string; datasetId?: string }>;
    assert.ok(sources.length > 0, `dataSources holds nothing for the call that returned data: ${JSON.stringify(sources)}`);
    const line = usedSources(recordView(pkg));
    assert.ok(line?.includes(HEALTH_NAME), `the record page's "Data sources used" reads ${JSON.stringify(line)}, not ${HEALTH_NAME}; dataSources ${JSON.stringify(sources)}`);
  });
}

test('F1 record: the notebook\'s load note states the pack\'s load as loaded (B3-L29)', () => {
  const note = notebookNote();
  assert.match(note, /- `healthdata_gov`: loaded/, `the note reads:\n${note}`);
  assert.doesNotMatch(note, /nothing loaded/, `the note reads:\n${note}`);
});
