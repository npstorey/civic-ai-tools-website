// npstorey/civic-ai-tools#379: what a run that calls the U.S. Census source leaves in its record, its notebook and its
// replay comparison.
//
// WHAT IS DRIVEN. `/api/compare-stream`'s real `POST` with the sources chosen in the loop, the real streaming loop
// against a scripted model, the real MCP client and hosting lifecycle against a stand-in for the hosted server, and the
// real packager. The sandbox SDK is a stub that creates nothing. The model loads the source and makes three calls: two
// that are answered and differ only in their variables, and one the server refuses.
//
// SHAPED TO FAIL. The refused call is on a dataset no answered call names, so a reader that states the refused call's
// dataset as read cannot pass by de-duplication; the two answered calls share every argument but one, so a comparison
// key that leaves out an argument makes them one.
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
const STUB_PREFIX = 'file:///us-census-record-stub/';
const STUB_SOURCE: Record<string, string> = {
  '@vercel/sandbox': `export const Sandbox = { getOrCreate: (params) => globalThis.__censusRecordSdk(params) }; export class APIError extends Error {}`,
  'next/headers': `export async function headers() { return new Headers({ 'x-forwarded-for': '203.0.113.65' }); }`,
  'next-auth': `export async function getServerSession() { return { user: { id: 'fixture-account' } }; }`,
  '@/lib/auth': `export const authOptions = {};`,
  '@/lib/rate-limit': `
    export async function checkRateLimit() { return { remaining: 99, limit: 100, resetAt: 0 }; }
    export function isRateLimited() { return false; }
    export async function incrementRateLimit() {}
    export async function consumeRateLimit(...a) { const info = await checkRateLimit(...a); await incrementRateLimit(...a); return info; }
    export function getMissingRateLimitSecretError() { return null; }`,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.hasOwn(STUB_SOURCE, specifier)) {
      return { url: `${STUB_PREFIX}${encodeURIComponent(specifier)}.mjs`, format: 'module', shortCircuit: true };
    }
    if (specifier === 'next/server') return nextResolve('next/server.js', context);
    const parent = (context as { parentURL?: string }).parentURL;
    const base = specifier.startsWith('@/')
      ? path.join(SRC, specifier.slice(2))
      : specifier.startsWith('.') && !path.extname(specifier) && parent?.startsWith('file:')
        ? path.resolve(path.dirname(fileURLToPath(parent)), specifier)
        : undefined;
    if (base !== undefined) {
      for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
  load(loadUrl, context, nextLoad) {
    if (loadUrl.startsWith(STUB_PREFIX)) {
      return { format: 'module', source: STUB_SOURCE[decodeURIComponent(loadUrl.slice(STUB_PREFIX.length).replace(/\.mjs$/, ''))], shortCircuit: true };
    }
    return nextLoad(loadUrl, context);
  },
});

// --- The stand-in for the hosted server ---------------------------------------------

type Json = Record<string, unknown>;
const DATASET = 'acs/acs5';
const REFUSED_DATASET = 'pep/charv';
const PURL = 'pkg:npm/%40cyanheads/census-mcp-server@0.9.2';
const REFUSAL = 'variable_not_found: POP is not a variable of this dataset.';
const received: Array<{ tool: string; args: Json }> = [];

const standIn = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const msg = body ? (JSON.parse(body) as { id?: unknown; method?: string; params?: { name?: string; arguments?: Json } }) : {};
  const reply = (payload: Json) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id ?? null, ...payload }));
  };
  if (req.url === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); return; }
  if (msg.method === 'server/discover') return reply({ result: { supportedVersions: ['2026-07-28'], capabilities: { tools: {} } } });
  if (msg.method === 'tools/call') {
    const args = msg.params?.arguments ?? {};
    received.push({ tool: String(msg.params?.name), args });
    if (args.dataset === REFUSED_DATASET) return reply({ result: { content: [{ type: 'text', text: REFUSAL }], isError: true } });
    return reply({ result: { content: [{ type: 'text', text: '# New York\n\n| Variable | Estimate |\n|---|---|\n| B01003_001E | 19,872,319 |' }], structuredContent: { dataset: DATASET, count: 1 } } });
  }
  if (msg.id === undefined) { res.writeHead(202); res.end(); return; }
  reply({ error: { code: -32601, message: 'Method not found' } });
});
await new Promise<void>((resolve) => standIn.listen(0, '127.0.0.1', () => resolve()));
standIn.unref();
const ORIGIN = `http://127.0.0.1:${(standIn.address() as AddressInfo).port}`;

/** By name, as the SDK keeps them: created once, then the same one. */
const sandboxes = new Map<string, unknown>();
(globalThis as unknown as { __censusRecordSdk: (p: { name: string; onCreate?: (h: unknown) => Promise<void> }) => Promise<unknown> }).__censusRecordSdk = async (params) => {
  const known = sandboxes.get(params.name);
  if (known) return known;
  const handle = {
    domain: () => ORIGIN,
    currentSession: () => ({ sessionId: 'us-census-record-session' }),
    expiresAt: new Date(Date.now() + 600_000),
    extendTimeout: async () => {},
    writeFiles: async () => {},
    update: async () => {},
    delete: async () => {},
    runCommand: async (p: { detached?: boolean }) => p.detached
      ? { logs: async function* () { yield { stream: 'stdout', data: 'BRIDGE_READY {}' }; } }
      : { exitCode: 0, stdout: async () => '', stderr: async () => '' },
  };
  await params.onCreate?.(handle);
  sandboxes.set(params.name, handle);
  return handle;
};

// --- The environment, before the client's registry is built -------------------------

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  if (url.hostname !== '127.0.0.1') throw new TypeError('fetch failed');
  return realFetch(input, init);
}) as typeof fetch;

for (const name of [
  'BOSTON_OPENCONTEXT_MCP_URL', 'CKAN_MCP_URL', 'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'DATA_COMMONS_API_KEY',
  'MODEL_API_KIND', 'MODEL_API_AUTH', 'MODEL_API_VERSION', 'MODEL_CATALOG', 'MODEL_CATALOG_PATH', 'OPENROUTER_API_KEY',
  'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL', 'EXECUTOR_DRIVER', 'VERCEL_ENV', 'VERCEL_TOKEN',
]) delete process.env[name];
Object.assign(process.env, {
  SOCRATA_MCP_URL: 'http://127.0.0.1:9/socrata',
  DATA_COMMONS_MCP_URL: 'http://127.0.0.1:9/dc/mcp',
  CENSUS_HOSTING: 'sandbox',
  CENSUS_API_KEY: 'placeholder-not-a-key-census-record',
  SOURCE_BRIDGE_SECRET: 'us-census-record-placeholder-0123456789abcdef',
  SOURCE_ROUTING: 'in-loop',
  MODEL_API_KEY: 'placeholder-model-us-census-record',
  PUBLISHER_KEY_ID: 'platform:test-suite-kid',
});
const { REFERENCE_IDENTITY_ENV } = await import('../../lib/evidence/reference-identity-fixture.ts');
for (const [name, value] of Object.entries(REFERENCE_IDENTITY_ENV)) process.env[name] ??= value;

const { loadedInventory } = await import('../../lib/mcp/inventory.ts');
const { consentCookieForTests } = await import('../../lib/sources/consent-cookie-for-tests.ts');
const { buildFlowsStatementFor } = await import('../../lib/flows/statement.ts');
const { startScriptedModelServer } = await import('../../lib/model-loop/test-harness.ts');
const { _resetDefaultModelClientForTests } = await import('../../lib/model-client.ts');
const { getDefaultModel } = await import('@/lib/model-resolver');
const { buildEvidencePackage } = await import('../../lib/evidence/packager.ts');
const { canonicalizeToolCall } = await import('../../lib/evidence/tool-call-identity.ts');
const { computeConsistencyMetrics } = await import('../../lib/evidence/consistency-metrics.ts');
const { formatDataSourcesSummary } = await import('../../lib/evidence/data-sources.ts');
const { generateNotebook } = await import('../../lib/notebook.ts');
const { renderFetchToolCell } = await import('../../lib/notebook-author/tool-to-cell.ts');
const compareRoute = (await import('./compare-stream/route.ts')) as { POST: (request: Request) => Promise<Response> };

const ENTRY = loadedInventory().manifest.find((entry) => entry.sourceId === 'us-census')!;

// --- The drive ------------------------------------------------------------------------

const PROMPT = 'How many people live in New York State?';
const ANSWER = 'New York State has 19,872,319 people.';
const QUERY = 'census__census_query_data';
const FIRST = { dataset: DATASET, year: 2023, variables: ['B01003_001E'], geography_level: 'state', fips: '36' };
const SECOND = { ...FIRST, variables: ['B19013_001E'] };
const REFUSED = { dataset: REFUSED_DATASET, year: 2023, variables: ['POP'], geography_level: 'state', fips: '36' };

const scripted = await startScriptedModelServer([
  { toolCalls: [{ id: 'l1', name: 'load_source', args: { alias: 'census' } }] },
  { toolCalls: [{ id: 'c1', name: QUERY, args: FIRST }, { id: 'c2', name: QUERY, args: SECOND }] },
  { toolCalls: [{ id: 'c3', name: QUERY, args: REFUSED }] },
  { content: ANSWER },
]);
const MODEL_ID = getDefaultModel().id;
process.env.MODEL_API_BASE_URL = scripted.url;
_resetDefaultModelClientForTests();
const statement = buildFlowsStatementFor(null);
const states = Object.fromEntries(statement.sources.map((s) => [s.sourceId, ['socrata', 'us-census'].includes(s.sourceId) ? 'on' : 'off'])) as Record<string, 'on' | 'off'>;
let events: Json[] = [];
try {
  const response = await compareRoute.POST(new Request('http://localhost/api/compare-stream', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: consentCookieForTests(states, statement) },
    body: JSON.stringify({ query: PROMPT, model: MODEL_ID, mcpOnly: true }),
  }));
  const text = await Promise.race([
    response.text(),
    new Promise<string>((_, reject) => setTimeout(() => reject(new Error('the response stream did not close within 20 s')), 20_000).unref()),
  ]);
  events = text.split('\n').filter((line) => line.startsWith('data: ')).map((line) => JSON.parse(line.slice('data: '.length)) as Json);
} finally {
  await new Promise<void>((resolve) => scripted.server.close(() => resolve()));
}

interface Call { name: string; args: Json; failed?: boolean }
interface OtlpSpan { name: string; parentSpanId?: string; attributes: Array<{ key: string; value: { stringValue?: string; intValue?: string; boolValue?: boolean } }> }
const trace = events.find((e) => e.type === 'trace')?.data as Json;
const calls = ((events.find((e) => e.type === 'complete' && e.panel === 'withMcp')?.data as { tools_called?: unknown[] } | undefined)?.tools_called ?? []) as Call[];
const { pkg } = buildEvidencePackage({
  trace,
  prompt: PROMPT,
  output: ANSWER,
  toolCalls: calls as never,
  model: 'vendor/model-fixture-1',
  tokenUsage: { promptTokens: 10, completionTokens: 5 },
  promptVisibility: 'full_text',
  title: 'New York population',
  summary: 'New York population.',
  type: 'content/analysis/v1',
  captureMethod: 'chat-flow-stream',
});
const record = JSON.parse(JSON.stringify(pkg)) as Json;

const spans = (record.trace as { resourceSpans: Array<{ scopeSpans: Array<{ spans: OtlpSpan[] }> }> }).resourceSpans.flatMap((r) => r.scopeSpans.flatMap((s) => s.spans));
const attribute = (span: OtlpSpan | undefined, key: string) => {
  const value = span?.attributes.find((a) => a.key === key)?.value;
  return value?.stringValue ?? value?.intValue ?? value?.boolValue;
};
const root = spans.find((span) => !span.parentSpanId);
const queries = calls.filter((call) => call.name === QUERY);

test('premise: the source was loaded, and three calls reached it, one of them refused', () => {
  assert.deepEqual(received, [FIRST, SECOND, REFUSED].map((args) => ({ tool: 'census_query_data', args })));
  assert.equal(sandboxes.size, 1, 'more than one sandbox');
  assert.deepEqual(queries.map((call) => [call.args, call.failed === true]), [[FIRST, false], [SECOND, false], [REFUSED, true]]);
});

test('the record names the server the run ran, by its pinned package and commit', () => {
  const servers = JSON.parse(String(attribute(root, 'analysis.mcp_servers'))) as Array<{ url: string; name: string }>;
  assert.deepEqual(servers.filter((server) => server.name === 'us-census'), [{ url: PURL, name: 'us-census' }]);
  const { components } = (record.extensions as Record<string, { components: Array<{ id: string; version?: string }> }>)['org.civicaitools.composition'];
  assert.deepEqual(components.filter((component) => component.id === ENTRY.id), [{ id: ENTRY.id, version: '0.9.2+59c61eca983c' }]);
});

test('dataSources holds one entry for the source and nothing of the refused call\'s dataset', () => {
  const sources = record.dataSources as Array<{ sourceId: string; catalogType: string; portalUrl: string; datasetId?: string }>;
  assert.deepEqual(sources.map((s) => [s.sourceId, s.catalogType, s.portalUrl, s.datasetId]), [['us-census', 'npm-package', PURL, undefined]]);
  assert.ok(!JSON.stringify(sources).includes(REFUSED_DATASET));
  // The record page's "Data sources used" line is this summary.
  assert.equal(formatDataSourcesSummary(sources as never), 'U.S. Census');
});

test('the trace holds each call under the source, and states the refused one as refused', () => {
  const toolSpans = spans.filter((span) => span.name === 'mcp_tool_call' && attribute(span, 'tool.name') === QUERY);
  assert.deepEqual(toolSpans.map((span) => attribute(span, 'mcp.source')), ['us-census', 'us-census', 'us-census']);
  assert.deepEqual(toolSpans.map((span) => attribute(span, 'error') === true), [false, false, true]);
  // An answer is an entity of the graph; a refusal made none.
  assert.deepEqual(toolSpans.map((span) => attribute(span, 'tool.response_hash') !== undefined), [true, true, false]);
  const graph = (record.provenance as { '@graph': Json[] })['@graph'];
  const activities = graph.filter((node) => node['civic:upstreamToolName'] === 'census_query_data');
  assert.deepEqual(activities.map((node) => [node['civic:sourceId'], node['civic:failed'] === true]), [['us-census', false], ['us-census', false], ['us-census', true]]);
  const generatedBy = graph.filter((node) => node['civic:sourceId'] === 'us-census' && node['prov:wasGeneratedBy']).map((node) => (node['prov:wasGeneratedBy'] as { '@id': string })['@id']);
  assert.deepEqual(generatedBy, activities.slice(0, 2).map((node) => node['@id']), 'the graph states an answer from the refused call');
});

test('the comparison key: two calls that differ only in their variables are two keys, and a refused call is a third', () => {
  const keys = queries.map((call) => canonicalizeToolCall(call));
  assert.equal(new Set(keys).size, 3, keys.join('\n'));
  assert.ok(keys.every((key) => key.startsWith(`${QUERY}:`)), keys.join('\n'));
  const run = (call: Call) => ({ toolCalls: [call], output: ANSWER, tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 }, durationMs: 0 });
  assert.equal(computeConsistencyMetrics([run(queries[0]), run(queries[1])] as never).toolCallOverlap, 0, 'two runs that asked for different variables overlap');
});

const textOf = (cells: ReadonlyArray<{ source: string[] | string }>) => cells.map((cell) => (Array.isArray(cell.source) ? cell.source.join('') : cell.source)).join('\n');

test('both notebooks state each answered call as a step not reproduced and the refused one as returning no data, with no address', () => {
  const skeleton = textOf(generateNotebook(PROMPT, null, calls as never, ANSWER, { origin: null, host: null, platformTitle: null } as never).cells);
  assert.equal((skeleton.match(/This step called `census_query_data`/g) ?? []).length, 2, skeleton);
  assert.equal((skeleton.match(/The request could not be completed, so it returned no data\./g) ?? []).length, 1, skeleton);
  assert.doesNotMatch(skeleton, /https?:\/\//, skeleton);

  const steps = queries.map((call) => renderFetchToolCell(call as never, { dataFrameIndex: 1, defaultPortal: '' }));
  assert.deepEqual(steps.map((step) => step?.cells.some((cell) => cell.cell_type === 'code')), [false, false, false]);
  const executed = steps.map((step) => textOf(step!.cells));
  for (const text of executed.slice(0, 2)) assert.ok(text.includes('`@cyanheads/census-mcp-server@0.9.2`'), text);
  assert.doesNotMatch(executed[2], /which the instance runs from/, executed[2]);
});
