// S6 B3, B3-0a (npstorey/civic-ai-tools#346; B3 contract r2 §4): a call to a pack outside the eight dispatches to
// its base, with its own filter, through the real loop.
//
// RED at B2's head: with the inventory file's every id admitted, the dispatch read the static router's map, which holds
// the eight only (`registry.ts:802`, `dispatchTargetOf`; `:732`, `routeToolCall`; `:757`, `resolveServerForTool`), so a
// `healthdata_gov__get_data` call had no dispatch target and no source, and no request reached the base.
//
// WHAT IS DRIVEN. `/api/compare-stream`'s real `POST`, in loop (`SOURCE_ROUTING=in-loop`), the real streaming loop
// against a scripted model, and the real MCP client against a loopback base that counts every request. The reader has
// Socrata, HealthData.gov and Chicago Open Data On, every other source Off, so the run lists three and no selection runs.
// The model loads both packs, then calls `healthdata_gov__get_data` with no portal, and `data_cityofchicago_org__get_data`
// naming a portal outside Chicago's.
//
// SHAPED TO FAIL. The rejected call is on a pack nothing else in the run touches, on a dataset no other call names, so
// a span that named the wrong pack, or a refusal that came from the dispatch rather than the filter, cannot de-duplicate
// into a green: the base must receive exactly one `tools/call`, the HealthData.gov one with its own portal injected, and
// the Chicago call's span must name Chicago's pack and be refused before the send.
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

const STUB_PREFIX = 'file:///s6-b3-pack-dispatch-stub/';
const STUB_SOURCE: Record<string, string> = {
  'next/headers': `export async function headers() { return new Headers({ 'x-forwarded-for': '203.0.113.63' }); }`,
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
// The base answers its list as the Socrata server at its pinned release does, so a pack's base check can match.
const GR = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../../lib/mcp/fixtures/socrata-tools-at-gr.json'), 'utf8')) as { serverInfo: { name: string; version: string }; tools: unknown[] };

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

const inventory = await import('../../lib/mcp/inventory.ts');
const FILE = JSON.parse(fs.readFileSync(path.join(REPO, inventory.INVENTORY_FILE.path), 'utf8')) as { entries: Array<{ sourceId: string }> };
const ALL_IDS = FILE.entries.map((entry) => entry.sourceId);
// The file's every id admitted. At B2's head this opens the seam; once B3 removes it, it is what the app loads.
inventory.setInventoryForTests({ document: FILE as never, admit: ALL_IDS });

const { consentCookieForTests } = await import('../../lib/sources/consent-cookie-for-tests.ts');
const { buildFlowsStatementFor } = await import('../../lib/flows/statement.ts');
const { startScriptedModelServer } = await import('../../lib/model-loop/test-harness.ts');
const { _resetDefaultModelClientForTests } = await import('../../lib/model-client.ts');
const { getDefaultModel } = await import('@/lib/model-resolver');
const registry = await import('../../lib/mcp/registry.ts');
const compareRoute = (await import('./compare-stream/route.ts')) as { POST: (request: Request) => Promise<Response> };

const HEALTH = inventory.loadedInventory().admitted.find((entry) => entry.sourceId === 'healthdata-gov');
const CHICAGO = inventory.loadedInventory().admitted.find((entry) => entry.sourceId === 'data-cityofchicago-org');

// --- The drive ------------------------------------------------------------------------

interface OtlpSpan { name?: string; attributes?: Array<{ key: string; value: { stringValue?: string; boolValue?: boolean } }> }

function spansOf(trace: unknown): OtlpSpan[] {
  const spans: OtlpSpan[] = [];
  const t = (trace ?? {}) as { resourceSpans?: Array<{ scopeSpans?: Array<{ spans?: OtlpSpan[] }> }> };
  for (const rs of t.resourceSpans ?? []) for (const ss of rs.scopeSpans ?? []) spans.push(...(ss.spans ?? []));
  return spans;
}

const HEALTH_ARGS = { type: 'query', dataset_id: 'abcd-1234', query: 'SELECT count(*)' };
const CHICAGO_OUTSIDE = { type: 'query', dataset_id: 'wxyz-9876', portal: 'data.sfgov.org', query: 'SELECT * LIMIT 1' };

const scripted = await startScriptedModelServer([
  { toolCalls: [
    { id: 'l1', name: 'load_source', args: { alias: 'healthdata_gov' } },
    { id: 'l2', name: 'load_source', args: { alias: 'data_cityofchicago_org' } },
  ] },
  { toolCalls: [
    { id: 'c1', name: 'healthdata_gov__get_data', args: HEALTH_ARGS },
    { id: 'c2', name: 'data_cityofchicago_org__get_data', args: CHICAGO_OUTSIDE },
  ] },
  { content: 'One figure was retrieved.' },
]);
// The built-in catalog's default, read while the built-in endpoint is in force.
const MODEL_ID = getDefaultModel().id;
process.env.MODEL_API_BASE_URL = scripted.url;
process.env.SOURCE_ROUTING = 'in-loop';
_resetDefaultModelClientForTests();
const statement = buildFlowsStatementFor(null);
const states = Object.fromEntries(statement.sources.map((s) => [s.sourceId, ['socrata', 'healthdata-gov', 'data-cityofchicago-org'].includes(s.sourceId) ? 'on' : 'off'])) as Record<string, 'on' | 'off'>;
const before = RECEIVED.length;
let events: Record<string, unknown>[] = [];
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
  events = text.split('\n').filter((line) => line.startsWith('data: ')).map((line) => JSON.parse(line.slice('data: '.length)) as Record<string, unknown>);
} finally {
  delete process.env.SOURCE_ROUTING;
  _resetDefaultModelClientForTests();
  await new Promise<void>((resolve) => scripted.server.close(() => resolve()));
}
const during = RECEIVED.slice(before);
const toolCalls = during.filter((r) => r.method === 'tools/call');
const spans = spansOf(events.find((e) => e.type === 'trace')?.data);
const attr = (span: OtlpSpan | undefined, key: string) => span?.attributes?.find((a) => a.key === key)?.value;
const callSpan = (tool: string) => spans.find((s) => s.name === 'mcp_tool_call' && attr(s, 'tool.name')?.stringValue === tool);
const offeredIn = (request: Record<string, unknown> | undefined) =>
  ((request?.tools ?? []) as Array<{ function?: { name?: string } }>).map((t) => t.function?.name);

test('B3-0a premise: the file holds both packs outside the eight, and the run listed and loaded them', () => {
  assert.ok(HEALTH && HEALTH.base === 'socrata', 'healthdata-gov is a Socrata pack in the file');
  assert.ok(CHICAGO && CHICAGO.base === 'socrata', 'data-cityofchicago-org is a Socrata pack in the file');
  assert.ok(spans.length > 0, `the route emitted no trace; its events: ${JSON.stringify(events.map((e) => e.type))}`);
  const everOffered = scripted.requests.flatMap(offeredIn);
  assert.ok(everOffered.includes('healthdata_gov__get_data'), `premise: HealthData.gov's get_data was not offered; offered ${JSON.stringify([...new Set(everOffered)])}`);
  assert.ok(everOffered.includes('data_cityofchicago_org__get_data'), 'premise: Chicago\'s get_data was not offered');
});

test('B3-0a (red): healthdata_gov__get_data has a dispatch target and a source, under the run\'s loaded set', () => {
  const configured = registry.readMcpEnvFromProcess();
  assert.equal(registry.dispatchTargetOf('healthdata_gov__get_data', configured, ['healthdata-gov']), 'healthdata_gov__get_data');
  assert.equal(registry.routedSourceId('healthdata_gov__get_data', configured, ['healthdata-gov']), 'socrata');
});

test('B3-0a (red): the HealthData.gov call reaches its base once, with its own portal, and the Chicago call reaches nothing', () => {
  assert.deepEqual(toolCalls.map((r) => [r.path, r.tool]), [['/socrata/mcp', 'get_data']], `the base received ${JSON.stringify(toolCalls)}`);
  assert.equal(toolCalls[0]?.args?.portal, 'healthdata.gov', 'the pack\'s portal was injected');
  assert.equal(toolCalls[0]?.args?.dataset_id, HEALTH_ARGS.dataset_id);
});

test('B3-0a (red): each call\'s span names its own pack; the HealthData.gov call is its base\'s and the Chicago call is refused by its filter', () => {
  const health = callSpan('healthdata_gov__get_data');
  assert.ok(health, 'no span for the HealthData.gov call');
  assert.equal(attr(health, 'mcp.pack_id')?.stringValue, HEALTH!.id);
  assert.equal(attr(health, 'mcp.source')?.stringValue, 'socrata');
  assert.notEqual(attr(health, 'error')?.boolValue, true, `the HealthData.gov call failed: ${JSON.stringify(health?.attributes)}`);
  const chicago = callSpan('data_cityofchicago_org__get_data');
  assert.ok(chicago, 'no span for the Chicago call');
  assert.equal(attr(chicago, 'mcp.pack_id')?.stringValue, CHICAGO!.id, 'the refused call names Chicago\'s pack');
  assert.equal(attr(chicago, 'error')?.boolValue, true);
});
