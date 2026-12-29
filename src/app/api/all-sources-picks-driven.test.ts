// S7 W1 (npstorey/civic-ai-tools#371): on an `all-sources` run a pick counts only if that run offers the source. A
// question none of whose picks counts is refused, `no_picks_usable`, before the model or any source is called, on each
// of the three routes that take a question.
//
// WHAT IS DRIVEN. The real `/api/compare-stream`, `/api/query-notebook` and `/api/compare` handlers, as
// `reader-picks-driven.test.ts` drives them: a loopback model and loopback MCP servers, each recording every request.
// No live endpoint, no credential.
//
// THE FIXTURE. The app as it loads: 100 sources. Socrata and Data Commons are configured and every source is On. The picks
// are HealthData.gov and CDC, two Socrata packs of the inventory file outside the eight an `all-sources` run offers.
//
// WHAT MAKES IT ABLE TO FAIL. The same picks on the same routes in loop are run, and list exactly those two sources; a
// question that adds one source the `all-sources` run offers is run on that one; and a question with no picks is run. So
// a route that refused every pick outside the eight in both modes, or every question with one such pick, fails.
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

// --- Module hooks ------------------------------------------------------------------------------------------------

const STUB_PREFIX = 'file:///civic-s7-w1-stub/';
const DRIVER_URL = pathToFileURL(path.join(SRC, 'lib/sandbox/driver.ts')).href;
const STUB_SOURCE: Record<string, string> = {
  'next/headers': `export async function headers() { return new Headers({ 'x-forwarded-for': '203.0.113.71' }); }`,
  'next-auth': `export async function getServerSession() { return globalThis.__notebookSession ?? null; }`,
  '@/lib/auth': `export const authOptions = {};`,
  '@/lib/sandbox': `
     import { NotebookExecutionError } from ${JSON.stringify(DRIVER_URL)};
     export { NotebookExecutionError };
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
        } catch { /* next extension */ }
      }
      throw new Error(`S7 W1 test hook: cannot resolve ${specifier}`);
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith(STUB_PREFIX)) {
      const key = decodeURIComponent(url.slice(STUB_PREFIX.length).replace(/\.mjs$/, ''));
      return { format: 'module', source: STUB_SOURCE[key], shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

// --- The loopback MCP sources and the loopback model, recording every request ---------------------------------------

const MCP: Array<{ path: string; method?: string }> = [];
const mcp = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const msg = body ? (JSON.parse(body) as { id?: unknown; method?: string }) : {};
  MCP.push({ path: req.url ?? '', method: msg.method });
  if (msg.id === undefined) { res.writeHead(202); res.end(); return; }
  const reply = (payload: Record<string, unknown>) => JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...payload });
  res.writeHead(200, { 'content-type': 'application/json', ...(msg.method === 'initialize' ? { 'mcp-session-id': 'civic-s7-w1' } : {}) });
  if (msg.method === 'initialize') {
    res.end(reply({ result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'civic-s7-w1-fixture', version: '0' } } }));
  } else if (msg.method === 'tools/list') {
    res.end(reply({ result: { tools: [] } }));
  } else {
    res.end(reply({ error: { code: -32603, message: 'fixture: nothing here' } }));
  }
});
await new Promise<void>((resolve) => mcp.listen(0, '127.0.0.1', () => resolve()));
mcp.unref();
const MCP_ORIGIN = `http://127.0.0.1:${(mcp.address() as AddressInfo).port}`;

const ANSWER = 'No figure was retrieved.';
const MODEL_REQUESTS: Array<Record<string, unknown>> = [];
const model = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
    MODEL_REQUESTS.push(body);
    const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
    if (body.stream === true) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const frame = (payload: Record<string, unknown>) =>
        `data: ${JSON.stringify({ id: 'chatcmpl-s7-w1', object: 'chat.completion.chunk', created: 1, model: 'fake/model', ...payload })}\n\n`;
      res.write(frame({ choices: [{ index: 0, delta: { content: ANSWER }, finish_reason: null }] }));
      res.write(frame({ choices: [], usage }));
      res.end('data: [DONE]\n\n');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      id: 'chatcmpl-s7-w1', object: 'chat.completion', created: 1, model: 'fake/model',
      choices: [{ index: 0, message: { role: 'assistant', content: ANSWER }, finish_reason: 'stop' }], usage,
    }));
  });
});
await new Promise<void>((resolve) => model.listen(0, '127.0.0.1', () => resolve()));
model.unref();

// --- Environment, before any app module loads --------------------------------------------------------------------

const { ENV_SPEC } = (await import(pathToFileURL(path.join(SRC, '..', 'scripts', 'preflight-env.mjs')).href)) as { ENV_SPEC: { name: string }[] };
for (const { name } of ENV_SPEC) delete process.env[name];
process.env.RATE_LIMIT_SECRET = 'fixture';
process.env.SOCRATA_MCP_URL = `${MCP_ORIGIN}/socrata/mcp`;
process.env.DATA_COMMONS_MCP_URL = `${MCP_ORIGIN}/dc/mcp`;
process.env.OPENROUTER_API_KEY = 'placeholder-model-key-s7-w1';
process.env.MODEL_API_BASE_URL = `http://127.0.0.1:${(model.address() as AddressInfo).port}/v1`;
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
const { CIVIC_MANIFEST } = await import('@typedstandards/civic-typed-router');
const { loadedInventory } = await import('../../lib/mcp/inventory.ts');
const { consentCookieForTests } = await import('../../lib/sources/consent-cookie-for-tests.ts');

// --- The drives --------------------------------------------------------------------------------------------------

type Json = Record<string, unknown>;
interface Drive { status: number; text: string; requests: Json[]; mcp: Array<{ path: string; method?: string }> }

const COOKIE = consentCookieForTests();
const PORTAL = 'data.example.org';
const QUESTION = 'How many hospitals reported in 2025?';
/** Two sources the site serves and an `all-sources` run does not offer. */
const OUTSIDE = ['healthdata-gov', 'data-cdc-gov'];

const post = (route: string, body: unknown) =>
  new Request(`http://localhost${route}`, { method: 'POST', headers: { cookie: COOKIE }, body: JSON.stringify(body) }) as never;

async function drive(routing: 'in-loop' | 'all-sources', run: () => Promise<Response>): Promise<Drive> {
  process.env.SOURCE_ROUTING = routing;
  const from = MODEL_REQUESTS.length;
  const mcpFrom = MCP.length;
  try {
    const response = await run();
    const text = await response.text();
    return { status: response.status, text, requests: MODEL_REQUESTS.slice(from), mcp: MCP.slice(mcpFrom) };
  } finally {
    delete process.env.SOURCE_ROUTING;
  }
}

const compareStreamRoute = await import('./compare-stream/route.ts');
const notebookRoute = await import('./query-notebook/route.ts');
const compareRoute = await import('./compare/route.ts');
const SESSION = globalThis as unknown as { __notebookSession: unknown };
const ROUTES: Array<[string, (extra: Json) => Promise<Response>]> = [
  ['/api/compare-stream', (extra) => compareStreamRoute.POST(post('/api/compare-stream', { query: QUESTION, model: 'fixture-fast', portal: PORTAL, mcpOnly: true, ...extra }))],
  ['/api/query-notebook', async (extra) => {
    // This route requires sign-in.
    SESSION.__notebookSession = { user: { id: 'fixture-account' } };
    try { return await notebookRoute.POST(post('/api/query-notebook', { query: QUESTION, portal: PORTAL, ...extra })); } finally { SESSION.__notebookSession = null; }
  }],
  ['/api/compare', (extra) => compareRoute.POST(post('/api/compare', { query: QUESTION, model: 'fixture-fast', portal: PORTAL, ...extra }))],
];

// --- Readers ---------------------------------------------------------------------------------------------------------

/** The refusal's code, from the JSON body or the stream's first error event; undefined when the run went on. */
function refusalCode(d: Drive): unknown {
  const events = d.text.split('\n').filter((line) => line.startsWith('data: ')).flatMap((line) => {
    try { return [JSON.parse(line.slice('data: '.length)) as Json]; } catch { return []; }
  });
  if (events.length > 0) return events.find((event) => event.type === 'error')?.code;
  return (JSON.parse(d.text) as Json).code;
}
type ToolSchema = { function: { name: string; parameters?: { properties?: { alias?: { enum?: string[] } } } } };
const firstTools = (d: Drive): ToolSchema[] => {
  const first = d.requests.find((request) => Array.isArray(request.tools) && request.tools.length > 0);
  assert.ok(first, `no model request offered a tool (status ${d.status}): ${d.text.slice(0, 400)}`);
  return first!.tools as ToolSchema[];
};
/** The sources a run's tools belong to, by the alias before `__`. */
const toolAliases = (d: Drive): string[] => [...new Set(firstTools(d).map((tool) => tool.function.name.split('__')[0]))].sort();

test('premise: the site serves both picks, set up and On; neither is one of the eight an all-sources run offers', () => {
  const admitted = loadedInventory().admitted;
  assert.equal(admitted.length, 100);
  for (const id of OUTSIDE) {
    assert.equal(admitted.find((entry) => entry.sourceId === id)?.base, 'socrata', id);
    assert.ok(!CIVIC_MANIFEST.some((entry) => entry.sourceId === id), id);
  }
});

for (const [name, ask] of ROUTES) {
  test(`${name}, all-sources: a question whose picks are all outside what the run offers is refused, and nothing is sent`, async () => {
    const d = await drive('all-sources', () => ask({ picks: OUTSIDE }));
    assert.equal(refusalCode(d), 'no_picks_usable', `answered ${d.status}: ${d.text.slice(0, 400)}`);
    assert.equal(d.status, name === '/api/compare-stream' ? 200 : 403);
    assert.equal(d.requests.length, 0, 'the model was called');
    assert.equal(d.mcp.length, 0, 'a source was called');
  });

  test(`${name}, in loop (decoy): the same picks run, and the run lists exactly those two sources`, async () => {
    const d = await drive('in-loop', () => ask({ picks: OUTSIDE }));
    assert.equal(refusalCode(d), undefined, d.text.slice(0, 400));
    const tools = firstTools(d);
    assert.deepEqual(tools.map((tool) => tool.function.name), ['load_source']);
    assert.deepEqual([...tools[0].function.parameters!.properties!.alias!.enum!].sort(), OUTSIDE.map((id) => id.replaceAll('-', '_')).sort());
  });

  test(`${name}, all-sources (decoy): with one pick the run offers, it runs on that one; with no picks, on every source set up`, async () => {
    const one = await drive('all-sources', () => ask({ picks: [...OUTSIDE, 'socrata'] }));
    assert.equal(refusalCode(one), undefined, one.text.slice(0, 400));
    assert.deepEqual(toolAliases(one), ['socrata']);
    const auto = await drive('all-sources', () => ask({}));
    assert.equal(refusalCode(auto), undefined, auto.text.slice(0, 400));
    assert.deepEqual(toolAliases(auto), ['data_commons', 'nyc_record', 'socrata']);
  });
}
