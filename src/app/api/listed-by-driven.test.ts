// S6 B2-5, W4 (npstorey/civic-ai-tools#346; hub ADR-0041): what a run records of the sources it showed the AI.
//
// THE RULE. `analysis.sources_offered` holds one entry per source shown to the AI, in directory order, as
// `{ sourceId, alias, reason, listedBy }`. A source is shown when the first list holds it or a search added it.
// `listedBy` is what put it there: `builder` for the first list under `fast-model-selection`, `shortlist` for the
// first list under any other rule, `search` for a source a search added. An all-sources run states the sources whose
// guidance and tools it was given, each `shortlist`. A source the run did not show has no entry: `considered` counts it.
//
// WHAT IS DRIVEN. The real `/api/compare-stream` and `/api/query-notebook` handlers over the real inventory file (the
// seam opened in this test only, `setInventoryForTests`), the real selection step, router search, loop core and
// packager. The model is a loopback server. The database client is replaced by one that records the usage row.
//
// THE SHAPE THAT CAN FAIL. One narrowed run holds all four cases at once: a source of the first list the model loads;
// a source outside it that its search finds, among sources the search did not find; an Ask-first source of the first
// list that is shown and never loaded; and a source turned off that the first list would otherwise hold. So an entry
// per manifest source, a list of the loaded sources only, a `listedBy` taken from the rule alone, a list kept to On
// sources, and one that names the turned-off source each fail.
//
// THE TWO THAT MUST NOT MOVE. The usage row's stored `sources_offered` (the On sources of the instance, listed or
// not), and the set a replay of a run at the eight is offered. A signed consistency attestation does not state that set.
//
// No live endpoint, no credential: every key is a placeholder and every address is loopback.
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
import ts from 'typescript';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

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
const DIALOG = path.join(SRC, 'components', 'evidence', 'AttestationDialog.tsx');
const DB_MODULE_URL = pathToFileURL(path.join(SRC, 'lib', 'db', 'index.ts')).href;

const QUESTION = 'How many restaurant inspections failed in 2025?';
const ANSWER = 'One figure was retrieved.';

// --- Loopback only ---------------------------------------------------------------------

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  if (url.hostname !== '127.0.0.1') throw new TypeError('fetch failed');
  return realFetch(input, init);
}) as typeof fetch;

// --- Module hooks: the request-scope stubs, and the database client -----------------------

const ROWS = ((globalThis as unknown as { __b25Rows?: unknown[] }).__b25Rows = []) as Array<Record<string, unknown>>;
const STUB_PREFIX = 'file:///s6-b2-5-listed-by-stub/';
const DRIVER_URL = pathToFileURL(path.join(SRC, 'lib/sandbox/driver.ts')).href;
const STUB_SOURCE: Record<string, string> = {
  'next/headers': `export async function headers() { return new Headers({ 'x-forwarded-for': '203.0.113.65' }); }`,
  'next-auth': `export async function getServerSession() { return globalThis.__b25Session ?? null; }`,
  '@/lib/auth': `export const authOptions = {};`,
  '@/lib/sandbox': `
     import { NotebookExecutionError } from ${JSON.stringify(DRIVER_URL)};
     export { NotebookExecutionError };
     export async function executeNotebook(notebook) {
       return { notebook, sandboxId: 'fixture-sandbox', executionDuration_ms: 1, pythonVersion: '3.13.0', libraries: {} };
     }`,
};
const DB_STUB = `
  export const db = {
    insert() {
      const chain = {
        values(values) { globalThis.__b25Rows.push(values); return chain; },
        onConflictDoUpdate() { return chain; },
        then(resolve, reject) { return Promise.resolve([]).then(resolve, reject); },
        catch(reject) { return Promise.resolve([]).catch(reject); },
      };
      return chain;
    },
  };`;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.prototype.hasOwnProperty.call(STUB_SOURCE, specifier)) {
      return { url: `${STUB_PREFIX}${encodeURIComponent(specifier)}.mjs`, format: 'module', shortCircuit: true };
    }
    let resolved: ResolveResult | null = null;
    if (specifier === 'next/server' || specifier === 'next/link') resolved = nextResolve(`${specifier}.js`, context);
    if (specifier.startsWith('@/')) {
      const base = path.join(SRC, specifier.slice(2));
      for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        try {
          if (fs.statSync(candidate).isFile()) { resolved = { url: pathToFileURL(candidate).href, shortCircuit: true }; break; }
        } catch { /* next extension */ }
      }
      if (!resolved) throw new Error(`S6 B2-5 listed-by test hook: cannot resolve ${specifier}`);
    }
    // A component's extensionless import of its neighbour (`./Dialog`).
    const parent = (context as { parentURL?: string }).parentURL;
    if (specifier.startsWith('.') && parent?.startsWith('file:') && parent.endsWith('.tsx') && !/\.tsx?$/.test(specifier)) {
      const base = path.resolve(path.dirname(fileURLToPath(parent)), specifier);
      const found = [`${base}.ts`, `${base}.tsx`].find((candidate) => fs.existsSync(candidate));
      if (found) resolved = { url: pathToFileURL(found).href, shortCircuit: true };
    }
    resolved ??= nextResolve(specifier, context);
    if (resolved.url === DB_MODULE_URL) return { url: `${STUB_PREFIX}db.mjs`, format: 'module', shortCircuit: true };
    return resolved;
  },
  load(url, context, nextLoad) {
    if (url === `${STUB_PREFIX}db.mjs`) return { format: 'module', source: DB_STUB, shortCircuit: true };
    if (url.startsWith(STUB_PREFIX)) {
      const key = decodeURIComponent(url.slice(STUB_PREFIX.length).replace(/\.mjs$/, ''));
      return { format: 'module', source: STUB_SOURCE[key], shortCircuit: true };
    }
    // S6 B3, W2: the consistency dialog, rendered over a record these drives made. Its tab is exported for the render.
    if (url.startsWith('file:') && url.endsWith('.tsx') && fileURLToPath(url).startsWith(SRC)) {
      const file = fileURLToPath(url);
      const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        fileName: file, compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      }).outputText;
      return { format: 'module', source: file === DIALOG ? `${out}\nexport { ConsistencyTab as __ConsistencyTab };\n` : out, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

// --- A loopback MCP server: it answers the guidance a load may ask for with a JSON-RPC error --------

const mcp = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const msg = body ? (JSON.parse(body) as { id?: unknown; method?: string }) : {};
  if (msg.id === undefined) { res.writeHead(202); res.end(); return; }
  const reply = (payload: Record<string, unknown>) => JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...payload });
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(msg.method === 'initialize'
    ? reply({ result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 's6-b2-5', version: '0' } } })
    : reply({ error: { code: -32603, message: 'fixture: no guidance here' } }));
});
await new Promise<void>((resolve) => mcp.listen(0, '127.0.0.1', () => resolve()));
mcp.unref();
const MCP_ORIGIN = `http://127.0.0.1:${(mcp.address() as AddressInfo).port}`;

// --- The loopback model ------------------------------------------------------------------------

type Json = Record<string, unknown>;
interface Script { load?: string; find?: string; selection: 'reversed' | 'unusable' }
let script: Script = { selection: 'reversed' };

const selection = await import('../../lib/mcp/source-selection.ts');
const promptAliases = (system: string): string[] => [...system.matchAll(/^- ([a-z0-9_]+):/gm)].map((match) => match[1]);
const systemOf = (body: Json): string => {
  const system = ((body.messages ?? []) as Array<{ role?: string; content?: unknown }>).find((m) => m.role === 'system');
  return typeof system?.content === 'string' ? system.content : '';
};
const isSelectionRequest = (body: Json) => systemOf(body).startsWith(selection.SELECTION_INSTRUCTIONS);

const MODEL_REQUESTS: Json[] = [];
const model = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Json;
    MODEL_REQUESTS.push(body);
    const usage = { prompt_tokens: 1200, completion_tokens: 80, total_tokens: 1280 };
    if (body.stream === true) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const frame = (payload: Json) =>
        `data: ${JSON.stringify({ id: 'chatcmpl-b2-5', object: 'chat.completion.chunk', created: 1, model: 'fake/model', ...payload })}\n\n`;
      res.write(frame({ choices: [{ index: 0, delta: { content: ANSWER }, finish_reason: null }] }));
      res.write(frame({ choices: [], usage }));
      res.end('data: [DONE]\n\n');
      return;
    }
    let message: Json = { role: 'assistant', content: ANSWER };
    if (isSelectionRequest(body)) {
      message = {
        role: 'assistant',
        // Reversed manifest order, so the list it makes is the directory's last 25; or no alias the directory holds.
        content: script.selection === 'reversed' ? promptAliases(systemOf(body)).reverse().join('\n') : 'not_a_source_anywhere',
      };
    } else {
      const turns = ((body.messages ?? []) as Array<{ role?: string }>).filter((m) => m.role === 'assistant').length;
      const calls = [
        ...(script.load ? [{ id: 'call-load', type: 'function', function: { name: 'load_source', arguments: JSON.stringify({ alias: script.load }) } }] : []),
        ...(script.find ? [{ id: 'call-find', type: 'function', function: { name: 'find_source', arguments: JSON.stringify({ query: script.find }) } }] : []),
      ];
      if (turns === 0 && calls.length > 0) message = { role: 'assistant', content: null, tool_calls: calls };
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      id: 'chatcmpl-b2-5', object: 'chat.completion', created: 1, model: 'fake/model',
      choices: [{ index: 0, message, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }], usage,
    }));
  });
});
await new Promise<void>((resolve) => model.listen(0, '127.0.0.1', () => resolve()));
model.unref();

// --- Environment, before any app module loads --------------------------------------------------

for (const name of [
  'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL', 'MODEL_API_KEY', 'OPENAI_API_KEY', 'MODEL_API_KIND', 'MODEL_API_AUTH',
  'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'EXECUTOR_DRIVER', 'SOURCE_ROUTING', 'SITE_CITED_VALUES',
]) {
  delete process.env[name];
}
process.env.RATE_LIMIT_SECRET = 'fixture';
process.env.SOCRATA_MCP_URL = `${MCP_ORIGIN}/socrata/mcp`;
process.env.DATA_COMMONS_MCP_URL = `${MCP_ORIGIN}/dc/mcp`;
process.env.DATA_COMMONS_API_KEY = 'placeholder';
process.env.CKAN_MCP_URL = `${MCP_ORIGIN}/ckan/mcp`;
process.env.NYC_CHARTER_HOSTING = 'sandbox';
process.env.NYC_CHECKBOOK_HOSTING = 'sandbox';
process.env.NYS_LEGISLATION_HOSTING = 'sandbox';
process.env.NYS_LEGISLATION_API_KEY = 'placeholder';
// Boston's OpenContext is not configured: a source of the inventory the instance does not have, so no run shows it.
delete process.env.BOSTON_OPENCONTEXT_MCP_URL;
process.env.OPENROUTER_API_KEY = 'placeholder-model-key-b2-5';
process.env.MODEL_API_BASE_URL = `http://127.0.0.1:${(model.address() as AddressInfo).port}/v1`;
const HAIKU = 'anthropic/claude-haiku-5.5';
process.env.MODEL_CATALOG = JSON.stringify([
  { id: HAIKU, name: 'Fixture Haiku', provider: 'Example Provider', supports_tools: true, endpointModel: 'fixture-endpoint-haiku', model: HAIKU, default: true, evaluator: 1 },
]);
const { REFERENCE_IDENTITY_ENV } = await import('../../lib/evidence/reference-identity-fixture.ts');
for (const [name, value] of Object.entries(REFERENCE_IDENTITY_ENV)) process.env[name] ??= value;
process.env.PUBLISHER_KEY_ID = 'platform:test-suite-kid';

const { _resetDefaultModelClientForTests } = await import('../../lib/model-client.ts');
_resetDefaultModelClientForTests();
const inventory = await import('../../lib/mcp/inventory.ts');
const { THE_EIGHT } = await import('../../lib/mcp/inventory-test-helpers.ts');
const { readMcpEnvFromProcess } = await import('../../lib/mcp/registry.ts');
const { consentCookieForTests } = await import('../../lib/sources/consent-cookie-for-tests.ts');
const { extractRunAttributes } = await import('@typedstandards/civic-typed-harness');
const { buildEvidencePackage } = await import('../../lib/evidence/packager.ts');
const { recordRoutingConfiguration, replayLoopOptionsForPackage, replayOfferedSet } = await import('../../lib/model-loop/replay-loop.ts');

const FILE = JSON.parse(fs.readFileSync(path.join(REPO, inventory.INVENTORY_FILE.path), 'utf8')) as { entries: Array<{ sourceId: string }> };
const ALL_IDS = FILE.entries.map((entry) => entry.sourceId);

// --- The four sources the narrowed run turns on, chosen from the file itself -------------------------

interface Entry { sourceId: string; alias: string }
inventory.setInventoryForTests({ document: FILE as never, admit: ALL_IDS });
const HUNDRED = inventory.loadedInventory().router;
const HUNDRED_IDS = HUNDRED.offeredSkillSources(readMcpEnvFromProcess());
const OFFERED: Entry[] = HUNDRED.manifest.filter((e) => HUNDRED_IDS.includes(e.sourceId)).map(({ sourceId, alias }) => ({ sourceId, alias }));
/** Turned off: the directory's last source, which the selection (the last 25) would otherwise hold. */
const OFF = OFFERED[OFFERED.length - 1];
const DIRECTORY = OFFERED.filter((e) => e !== OFF);
const FIRST_LIST = DIRECTORY.slice(-selection.SELECTION_CAP);
const UNLISTED = DIRECTORY.slice(0, -selection.SELECTION_CAP);
/** Loaded, On; and shown, Ask first, never loaded. */
const LOADED = FIRST_LIST[3];
const ASK_FIRST = FIRST_LIST[7];
/** A search that finds at least one source the first list does not hold, and leaves at least one out. */
const searchable = DIRECTORY.map((e) => e.sourceId);
const FOUND_BY = UNLISTED.map((e) => {
  const query = e.alias.replace(/_/g, ' ');
  const hits = HUNDRED.searchSources({ configured: readMcpEnvFromProcess(), query, space: searchable }).map((hit) => hit.sourceId);
  return { query, added: UNLISTED.filter((u) => hits.includes(u.sourceId)), wanted: e };
}).find(({ added, wanted }) => added.includes(wanted) && added.length < UNLISTED.length);
inventory.setInventoryForTests(null);

// --- The drives ---------------------------------------------------------------------------------

type RouteName = 'compare-stream' | 'query-notebook';
interface Drive { name: string; trace: Json; row: Json; loopRequests: Json[]; statedReplay: string[] }
interface Setting { route?: RouteName; admit?: readonly string[] | null; routing?: string; states?: Record<string, 'on' | 'ask-first' | 'off'>; picks?: string[]; script?: Script; rebuildFails?: true }

/** The prompt rebuilds `failRebuilds` made throw, by the router call each was. */
const FAILED_REBUILDS: string[] = [];
/**
 * S6 B3, W3: make every prompt over more than the first list's count throw, on the router this drive loaded. A list only
 * grows past that count when a search adds to it, so the first prompt and a load compose, and the rebuild after a search
 * does not.
 */
function failRebuilds(): void {
  const router = inventory.loadedInventory().router as unknown as Record<string, (input: { selection?: string[] }) => unknown>;
  for (const name of ['directoryPrompt', 'aliasedInLoopSystemPrompt']) {
    const compose = router[name];
    router[name] = (input) => {
      if ((input.selection?.length ?? 0) > selection.SELECTION_CAP) {
        FAILED_REBUILDS.push(name);
        throw new Error('fixture: the prompt over the grown list did not compose');
      }
      return compose(input);
    };
  }
}

const compareStreamRoute = await import('./compare-stream/route.ts');
const notebookRoute = await import('./query-notebook/route.ts');
const SESSION = globalThis as unknown as { __b25Session: unknown };

async function drive(name: string, setting: Setting): Promise<Drive> {
  const { route = 'compare-stream', admit = null, routing = 'in-loop', states = {}, picks } = setting;
  inventory.setInventoryForTests(admit === null ? null : { document: FILE as never, admit });
  if (setting.rebuildFails) failRebuilds();
  process.env.SOURCE_ROUTING = routing;
  script = setting.script ?? { selection: 'reversed' };
  const from = MODEL_REQUESTS.length;
  const rowsFrom = ROWS.length;
  if (route === 'query-notebook') SESSION.__b25Session = { user: { id: 'fixture-account' } };
  try {
    const request = new Request(`http://localhost/api/${route}`, {
      method: 'POST',
      headers: { cookie: consentCookieForTests(states) },
      body: JSON.stringify({ query: QUESTION, model: HAIKU, ...(route === 'compare-stream' ? { mcpOnly: true } : {}), ...(picks ? { picks } : {}) }),
    }) as never;
    const response = await (route === 'compare-stream' ? compareStreamRoute.POST(request) : notebookRoute.POST(request));
    const body = await response.text();
    for (let waited = 0; ROWS.length === rowsFrom && waited < 2_000; waited += 10) await new Promise((resolve) => setTimeout(resolve, 10));
    const events = body.split('\n').filter((l) => l.startsWith('data: ')).flatMap((l) => {
      try { return [JSON.parse(l.slice('data: '.length)) as Json]; } catch { return []; }
    });
    const trace = (events.find((e) => e.type === 'trace')?.data ?? events.find((e) => e.type === 'publish_inputs')?.trace) as Json | undefined;
    assert.ok(trace, `${name}: premise — the route emitted no trace:\n${body.slice(0, 800)}`);
    assert.equal(ROWS.length, rowsFrom + 1, `${name}: premise — the run wrote one usage row`);
    // A run whose search threw states no outcome on that search's span, and the harness refuses to package it. Its trace
    // is what is read.
    const pkg = setting.rebuildFails ? null : packageOf(trace!).pkg;
    return {
      name, trace: trace!, row: ROWS[rowsFrom],
      loopRequests: MODEL_REQUESTS.slice(from).filter((r) => !isSelectionRequest(r)),
      statedReplay: pkg === null ? [] : replayOfferedSet(pkg as never, readMcpEnvFromProcess()).sources,
    };
  } finally {
    SESSION.__b25Session = null;
    delete process.env.SOURCE_ROUTING;
    inventory.setInventoryForTests(null);
  }
}

function packageOf(trace: Json, contentProfile?: 'datHere') {
  return buildEvidencePackage({
    trace, prompt: QUESTION, output: ANSWER, toolCalls: [], model: HAIKU, tokenUsage: {}, promptVisibility: 'full_text',
    title: 'T', summary: 'S', captureMethod: 'chat-flow-stream', ...(contentProfile ? { contentProfile } : {}),
  });
}

type Listed = { sourceId: string; alias: string; reason: string; listedBy?: string };
/** The run's own statement, off its root span, as the harness reads it. */
const statedBy = (d: Drive): Listed[] => (extractRunAttributes(d.trace as never) as { sourcesOffered?: Listed[] }).sourcesOffered ?? [];
/** The signed record's, off the package the real packager builds from that trace. */
const recordedBy = (d: Drive): Listed[] =>
  ((packageOf(d.trace).pkg as unknown as { extensions: Record<string, { sourcesOffered?: Listed[] }> }).extensions['org.civicaitools.composition'].sourcesOffered) ?? [];

/** The aliases a request's `load_source` admits: what the AI was shown, read off what the model received. */
function shownTo(request: Json): string[] {
  const tools = (request.tools ?? []) as Array<{ function: { name: string; parameters?: { properties?: { alias?: { enum?: string[] } } } } }>;
  return tools.find((t) => t.function.name === 'load_source')?.function.parameters?.properties?.alias?.enum ?? [];
}

const NARROWED: Setting = {
  admit: ALL_IDS,
  states: { [ASK_FIRST.sourceId]: 'ask-first', [OFF.sourceId]: 'off' },
  script: { load: LOADED.alias, find: FOUND_BY?.query, selection: 'reversed' },
};
const NARROWED_STREAM = await drive('compare-stream, narrowed', NARROWED);
const NARROWED_NOTEBOOK = await drive('query-notebook, narrowed', { ...NARROWED, route: 'query-notebook' });
const FAILED = await drive('compare-stream, a selection that names no source', { ...NARROWED, script: { selection: 'unusable' } });

// The eight. Data Commons turned off, City Record on Ask first, Boston not configured.
// E8 (S6 B3): these runs' subject is a list with no step narrowing it, written at the eight; not the count.
const EIGHT_STATES = { 'data-commons': 'off', 'nyc-record': 'ask-first' } as const;
const EIGHT = await drive('compare-stream, the eight', { admit: THE_EIGHT, states: EIGHT_STATES });
const EIGHT_NOTEBOOK = await drive('query-notebook, the eight', { admit: THE_EIGHT, states: EIGHT_STATES, route: 'query-notebook' });
const PICKED = await drive('compare-stream, picked', { admit: THE_EIGHT, states: EIGHT_STATES, picks: ['nyc-charter', 'nyc-record'] });
const ALL_SOURCES = await drive('compare-stream, all-sources', { admit: THE_EIGHT, states: EIGHT_STATES, routing: 'all-sources' });

// --- The premises --------------------------------------------------------------------------------

test('premise: the narrowed run loads a listed source and its search adds a source the first list did not hold', () => {
  assert.ok(FOUND_BY, 'no query of the file finds an unlisted source');
  for (const d of [NARROWED_STREAM, NARROWED_NOTEBOOK]) {
    assert.deepEqual(shownTo(d.loopRequests[0]), FIRST_LIST.map((e) => e.alias), `${d.name}: the first list`);
    const after = shownTo(d.loopRequests[1]);
    assert.deepEqual(after, DIRECTORY.filter((e) => FIRST_LIST.includes(e) || FOUND_BY!.added.includes(e)).map((e) => e.alias), `${d.name}: the list after the search`);
    assert.ok(!after.includes(OFF.alias), 'the turned-off source is not shown');
    assert.ok(after.length < DIRECTORY.length, 'some sources were never shown');
  }
});

// --- W4 (red) --------------------------------------------------------------------------------------

for (const d of [NARROWED_STREAM, NARROWED_NOTEBOOK]) {
  test(`W4, ${d.name}: one entry per source shown, in directory order, each with what listed it`, () => {
    const found = FOUND_BY!.added.map((e) => e.sourceId);
    const expected = DIRECTORY
      .filter((e) => FIRST_LIST.includes(e) || found.includes(e.sourceId))
      .map((e) => ({
        sourceId: e.sourceId, alias: e.alias,
        reason: e === ASK_FIRST ? 'not-consented' : 'selected',
        listedBy: found.includes(e.sourceId) ? 'search' : 'builder',
      }));
    assert.deepEqual(statedBy(d), expected);
    assert.deepEqual(recordedBy(d), expected, 'the signed record states the same entries');
    // The four, by name.
    const of = (entry: Entry) => statedBy(d).find((row) => row.sourceId === entry.sourceId);
    assert.equal(of(LOADED)?.listedBy, 'builder', 'the source loaded from the first list');
    assert.equal(of(FOUND_BY!.wanted)?.listedBy, 'search', 'the source the search found');
    assert.deepEqual([of(ASK_FIRST)?.reason, of(ASK_FIRST)?.listedBy], ['not-consented', 'builder'], 'the Ask-first source, shown and not loaded');
    assert.equal(of(OFF), undefined, 'the turned-off source has no entry');
  });
}

test('W4, a selection that names no source: the directory whole under directory-set, each entry shortlist', () => {
  assert.deepEqual(statedBy(FAILED), DIRECTORY.map((e) => ({ ...e, reason: e === ASK_FIRST ? 'not-consented' : 'selected', listedBy: 'shortlist' })));
});

const EIGHT_SHOWN: Listed[] = [
  { sourceId: 'socrata', alias: 'socrata', reason: 'selected', listedBy: 'shortlist' },
  { sourceId: 'nyc-charter', alias: 'nyc_charter', reason: 'selected', listedBy: 'shortlist' },
  { sourceId: 'nyc-checkbook', alias: 'nyc_checkbook', reason: 'selected', listedBy: 'shortlist' },
  { sourceId: 'nyc-record', alias: 'nyc_record', reason: 'not-consented', listedBy: 'shortlist' },
  { sourceId: 'nys-legislation', alias: 'nys_legislation', reason: 'selected', listedBy: 'shortlist' },
  { sourceId: 'ckan-server', alias: 'ckan', reason: 'selected', listedBy: 'shortlist' },
];
for (const d of [EIGHT, EIGHT_NOTEBOOK]) {
  test(`W4, ${d.name}: the sources shown, each shortlist; the turned-off and the not-configured source have no entry`, () => {
    assert.deepEqual(statedBy(d), EIGHT_SHOWN);
    assert.deepEqual(recordedBy(d), EIGHT_SHOWN);
  });
}

test('W4, a picked run: the picks, each shortlist', () => {
  assert.deepEqual(statedBy(PICKED), EIGHT_SHOWN.filter((row) => ['nyc-charter', 'nyc-record'].includes(row.sourceId)));
});

test('W4, an all-sources run: the sources it was given, each shortlist; an Ask-first source was not given', () => {
  assert.deepEqual(statedBy(ALL_SOURCES), EIGHT_SHOWN.filter((row) => row.reason === 'selected'));
});

// --- S6 B3, W3: a search whose rebuild fails ----------------------------------------------------------

// The search finds a source the first list does not hold, and the prompt over the grown list does not compose. The run
// ends there, so the AI was shown the first list and nothing else. Two shapes, one per rebuild the search step has: no
// source loaded (`directoryPrompt`), and one loaded in the same turn (`aliasedInLoopSystemPrompt`). The narrowed run
// above is the contrast: the same search, its rebuild composed, states the found source as `search`.
for (const [label, load, rebuild] of [
  ['no source loaded', undefined, 'directoryPrompt'],
  ['one source loaded', LOADED.alias, 'aliasedInLoopSystemPrompt'],
] as const) {
  test(`W3, a search whose rebuild fails, ${label}: the trace lists the sources the AI was shown, and no other`, async () => {
    const from = FAILED_REBUILDS.length;
    const d = await drive(`compare-stream, a failed rebuild, ${label}`, { ...NARROWED, rebuildFails: true, script: { load, find: FOUND_BY!.query, selection: 'reversed' } });
    assert.deepEqual(FAILED_REBUILDS.slice(from), [rebuild], 'premise: the rebuild after the search threw, once');
    assert.equal(d.row.outcome, 'error', 'premise: the run ended there');
    const shown = d.loopRequests.flatMap(shownTo);
    assert.deepEqual([...new Set(shown)], FIRST_LIST.map((e) => e.alias), 'premise: every request of the run showed the first list');
    assert.deepEqual(statedBy(d).map((row) => row.alias), FIRST_LIST.map((e) => e.alias));
    assert.ok(statedBy(d).every((row) => row.listedBy === 'builder'), JSON.stringify(statedBy(d).filter((row) => row.listedBy !== 'builder')));
  });
}

// --- S6 B3, W2: a replay of a narrowed record -----------------------------------------------------------

const { __ConsistencyTab: ConsistencyTab } = (await import('../../components/evidence/AttestationDialog.tsx')) as unknown as { __ConsistencyTab: ComponentType<Json> };
/** The consistency dialog's text over one replay of a drive's record, with the two unsigned facts the replay route adds. */
function dialogOver(d: Drive): string {
  const pkg = packageOf(d.trace).pkg;
  return dialogOf(pkg, replayOfferedSet(pkg as never, readMcpEnvFromProcess()));
}
/** The same, over any package and the set the replay route states for it. */
function dialogOf(pkg: unknown, offeredSet: unknown): string {
  const routingConfiguration = recordRoutingConfiguration(pkg as never);
  const run = {
    toolCalls: [], output: ANSWER, tokenUsage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 }, durationMs: 1,
    offeredSet, ...(routingConfiguration ? { routingConfiguration } : {}),
  };
  return renderToStaticMarkup(createElement(ConsistencyTab, {
    apiKey: 'placeholder', numRuns: 1, setNumRuns: () => {}, status: 'done', progress: '', completedRuns: [run],
    metrics: { toolCallOverlap: 1, outputSimilarity: 1, consistencyClassification: 'highly_reproducible' },
    onRun: () => {}, onSubmit: () => {}, submitting: false,
  }));
}
const ONLY_LISTED = 'They can use only sources this analysis lists, not others that a search could have found.';
/** The two ruled sentences around it. */
const NO_SEARCH = 'Each of these replays shows the AI all the sources it can use, and none offers it a search.';
const NOT_APPLIED = 'The original analysis showed the AI its sources under the configuration below, which the replays do not apply again.';

for (const d of [NARROWED_STREAM, NARROWED_NOTEBOOK]) {
  test(`W2, ${d.name}: the dialog says the replays use only the sources the analysis lists`, () => {
    const html = dialogOver(d);
    assert.ok(html.includes('none offers it a search'), 'premise: the dialog shows the recorded configuration');
    assert.ok(html.includes(`and none offers it a search. ${ONLY_LISTED} The original analysis showed the AI`), html.slice(html.indexOf('Each of these replays'), html.indexOf('Each of these replays') + 400));
  });

  // What the sentence says, held against the record and against what the replay's model is given.
  test(`W2, ${d.name}: the record names no source a search could have found and did not, and the replay is given only listed ones`, async () => {
    const pkg = packageOf(d.trace).pkg;
    const listed = recordedBy(d).map((row) => row.sourceId);
    const reachable = DIRECTORY.filter((e) => !listed.includes(e.sourceId));
    assert.ok(reachable.length > 0, 'premise: a search could have found a source the run did not list');
    const stated = JSON.stringify({ ...(pkg as unknown as Json), prompt: null });
    for (const e of reachable) assert.ok(!stated.includes(`"${e.sourceId}"`), `the record names ${e.sourceId}, which the run did not list`);
    inventory.setInventoryForTests({ document: FILE as never, admit: ALL_IDS });
    try {
      const options = await replayLoopOptionsForPackage({ pkg: pkg as never, client: {} as never, endpointModel: 'fixture-endpoint-haiku', requestSettings: undefined, prompt: QUESTION });
      const given = shownTo({ tools: options.tools as unknown });
      assert.deepEqual(given, recordedBy(d).filter((row) => row.reason === 'selected').map((row) => row.alias), 'the listed sources that were enabled, in directory order');
      assert.ok(!(options.tools as Array<{ function: { name: string } }>).some((t) => t.function.name === 'find_source'), 'the replay offers no search');
    } finally {
      inventory.setInventoryForTests(null);
    }
  });
}

test('W2, a record whose run offered no search: the dialog says nothing of it', () => {
  for (const d of [EIGHT, PICKED, FAILED, ALL_SOURCES]) {
    for (const sentence of [NO_SEARCH, ONLY_LISTED, NOT_APPLIED]) assert.ok(!dialogOver(d).includes(sentence), `${d.name}: ${sentence}`);
  }
});

// --- S6 B3: when the dialog says the replays use only the listed sources -----------------------------------

// The sentence is true only of a replay narrowed to a list the record states. This site's own narrowed run always states
// one; a record posted from elsewhere can state a search and no list, and its replay is offered every source the
// replayer has On. Each shape below is the narrowed run's own trace with its statement of the sources offered replaced,
// packaged by the real packager, and read by the functions the replay route reads it with. The replayer has every source
// of the instance On, as the route passes the replayer's selection, so a replay that is not narrowed holds all of them.
/** The narrowed run's trace, its `analysis.sources_offered` replaced, or removed for `null`. */
function withStatedSources(stated: Listed[] | null): Json {
  const trace = structuredClone(NARROWED_STREAM.trace) as { resourceSpans: Array<{ scopeSpans: Array<{ spans: Array<{ attributes?: Array<{ key: string; value: Json }> }> }> }> };
  let replaced = 0;
  for (const span of trace.resourceSpans.flatMap((r) => r.scopeSpans.flatMap((s) => s.spans))) {
    span.attributes = span.attributes?.flatMap((attribute) => {
      if (attribute.key !== 'analysis.sources_offered') return [attribute];
      replaced += 1;
      return stated === null ? [] : [{ key: attribute.key, value: { stringValue: JSON.stringify(stated) } }];
    });
  }
  assert.equal(replaced, 1, 'premise: the run states its sources once');
  return trace as unknown as Json;
}

const EVERY_SOURCE_ON = OFFERED.map((e) => e.sourceId);
const aliasOf = (sourceId: string) => OFFERED.find((e) => e.sourceId === sourceId)?.alias;
/** The paragraph the dialog shows before the recorded configuration. */
const introOf = (html: string) => /<p[^>]*>(Each of these replays[^<]*)<\/p>/.exec(html)?.[1];

interface Shape { name: string; pkg: () => unknown; from: 'sourcesOffered' | 'mcpServers' | 'none'; offered: string[]; shows: boolean }
const SHAPES: Shape[] = [
  {
    name: 'the narrowed record this site makes',
    pkg: () => packageOf(NARROWED_STREAM.trace).pkg,
    from: 'sourcesOffered', offered: recordedBy(NARROWED_STREAM).filter((row) => row.reason === 'selected').map((row) => row.sourceId), shows: true,
  },
  {
    name: 'a search stated, and no list',
    pkg: () => packageOf(withStatedSources(null)).pkg,
    from: 'none', offered: EVERY_SOURCE_ON, shows: false,
  },
  {
    name: 'a search stated, no list, and the set taken from the record\'s servers',
    pkg: () => packageOf(withStatedSources(null), 'datHere').pkg,
    from: 'mcpServers', offered: ['socrata', 'data-commons', 'nyc-charter', 'nyc-checkbook', 'nys-legislation', 'ckan-server'], shows: false,
  },
  {
    name: 'an empty list',
    pkg: () => packageOf(withStatedSources([])).pkg,
    from: 'sourcesOffered', offered: [], shows: false,
  },
  {
    name: 'a list whose every source was not enabled',
    pkg: () => packageOf(withStatedSources(recordedBy(NARROWED_STREAM).map((row) => ({ ...row, reason: 'not-consented' })))).pkg,
    from: 'sourcesOffered', offered: [], shows: false,
  },
];

for (const shape of SHAPES) {
  test(`the replay sentence, ${shape.name}: it ${shape.shows ? 'shows' : 'does not show'}, and the two ruled sentences do`, async () => {
    inventory.setInventoryForTests({ document: FILE as never, admit: ALL_IDS });
    try {
      const pkg = shape.pkg();
      // What a replay of it is offered, as the route states it and as the replay's model is given it.
      const offered = replayOfferedSet(pkg as never, readMcpEnvFromProcess(), EVERY_SOURCE_ON);
      assert.deepEqual([offered.from, offered.sources, offered.lacking], [shape.from, shape.offered, []]);
      const options = await replayLoopOptionsForPackage({
        pkg: pkg as never, client: {} as never, endpointModel: 'fixture-endpoint-haiku', requestSettings: undefined, prompt: QUESTION,
        replayerSelection: EVERY_SOURCE_ON, composeSystemPrompt: async () => '',
      });
      assert.deepEqual(shownTo({ tools: options.tools as unknown }), shape.offered.map(aliasOf), 'the sources the replay\'s model can load');
      if (shape.offered.length === 0) assert.deepEqual(options.tools, [], 'the replay\'s model is given no tool');

      const intro = introOf(dialogOf(pkg, offered));
      assert.equal(intro, [NO_SEARCH, ...(shape.shows ? [ONLY_LISTED] : []), NOT_APPLIED].join(' '));
      // The two readers agree. With every source On, what the record's list names is what is offered and what is lacking.
      assert.equal(intro?.includes(ONLY_LISTED), offered.from === 'sourcesOffered' && offered.sources.length + offered.lacking.length > 0);
    } finally {
      inventory.setInventoryForTests(null);
    }
  });
}

// The sentence follows the record's list, not what the replayer has On: a replayer with none of the listed sources On is
// offered nothing, as for an empty list, and the record still states one.
test('the replay sentence, a replayer with none of the listed sources On: it shows, as the record states a list', () => {
  inventory.setInventoryForTests({ document: FILE as never, admit: ALL_IDS });
  try {
    const { pkg } = packageOf(NARROWED_STREAM.trace);
    const listed = recordedBy(NARROWED_STREAM).map((row) => row.sourceId);
    const offered = replayOfferedSet(pkg as never, readMcpEnvFromProcess(), EVERY_SOURCE_ON.filter((id) => !listed.includes(id)));
    assert.deepEqual([offered.from, offered.sources, offered.lacking], ['sourcesOffered', [], []]);
    assert.equal(introOf(dialogOf(pkg, offered)), [NO_SEARCH, ONLY_LISTED, NOT_APPLIED].join(' '));
  } finally {
    inventory.setInventoryForTests(null);
  }
});

// --- What must not move (pins, green at the base) -----------------------------------------------------

test('the pin: the usage row stores the On sources of the instance, listed or not, as before', () => {
  const on = (entries: readonly Entry[]) => entries.filter((e) => e !== ASK_FIRST).map((e) => e.sourceId).sort().join(',');
  for (const d of [NARROWED_STREAM, NARROWED_NOTEBOOK, FAILED]) assert.equal(d.row.sourcesOffered, on(DIRECTORY), d.name);
  for (const d of [EIGHT, EIGHT_NOTEBOOK, ALL_SOURCES]) {
    assert.equal(d.row.sourcesOffered, 'ckan-server,nyc-charter,nyc-checkbook,nys-legislation,socrata', d.name);
  }
});

test('the pin: a replay of a run at the eight is offered the set it was before', () => {
  for (const d of [EIGHT, EIGHT_NOTEBOOK, ALL_SOURCES]) {
    assert.deepEqual(d.statedReplay, ['socrata', 'nyc-charter', 'nyc-checkbook', 'nys-legislation', 'ckan-server'], d.name);
  }
});
