// S6 B2 (npstorey/civic-ai-tools#346; website contract r1 §4): the selection, at the routes.
//
// B2-1 (red). With the real inventory file loaded, every source it can offer configured and none turned off, an Auto
// run on a model the rule is on for (Haiku 5.5, MiMo-V2.6-Flash; B0a = C, GA3) lists at most 25, its routing
// configuration states the rule and `cap: '25'`, `find_source` is offered, and the trace holds the selection's span.
// THE PER-MODEL SWITCH. B2 built GA3 D5 = B (Sonnet 5.5 and Opus 5.5 listed the directory set whole). S6 B3 builds
// GR2-2 (contract r2 §1c, §4 B3-4): Sonnet 5.5 and Opus 5.5 are selected by Haiku 5.5, the selection request under Haiku
// 5.5's wire name and the span naming Haiku 5.5. A fifth catalog model the map does not name lists the directory set
// whole, with no selection request and no span; a Sonnet 5.5 run whose selection names no source lists it whole too,
// and its span says the selection failed. No other run at the hundred lists the hundred whole.
// B2-2 (pin). With 25 or fewer listed sources a run is as today: rule `directory-set`, no selection, no search. Driven
// at today's eight (the seam as the app keeps it) and at exactly 25; a drive at 26 shows the boundary can fail.
//
// WHAT IS DRIVEN. The real `/api/compare-stream`, `/api/query-notebook` and `/api/compare` handlers, as
// `in-loop-routing-driven.test.ts` drives them (`module.registerHooks()` resolves `@/` and stubs the modules that need a
// request scope, a sign-in provider or a sandbox). The seam is opened in this test only, through the loader's hook
// (`setInventoryForTests`, every id of the file). The model is a loopback server: the selection's own request is told
// apart by its instructions (`SELECTION_INSTRUCTIONS`), and is answered with every alias its prompt lists, in REVERSE
// manifest order, then an alias no source has. No selector is stubbed: the real selection call reaches the loopback.
//
// WHAT MAKES IT ABLE TO FAIL. The reply ranks the LAST sources of the manifest first, so a selection that kept the
// first 25 in manifest order lists the wrong sources; the listed set must come back in manifest order, so one that kept
// the reply's order fails; and the unknown alias must not be listed. The selection prompt lists, and the unnamed
// model's drive's first request offers, every source this configuration offers, read from the loaded router. A
// selection sent under the answering model's wire name fails the Sonnet 5.5 and Opus 5.5 rows.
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

const QUESTION = 'How many restaurant inspections failed in 2025?';
const ANSWER = 'One figure was retrieved.';

// --- Loopback only ---------------------------------------------------------------------

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  if (url.hostname !== '127.0.0.1') throw new TypeError('fetch failed');
  return realFetch(input, init);
}) as typeof fetch;

// --- Module hooks ------------------------------------------------------------------------

const STUB_PREFIX = 'file:///s6-b2-selection-stub/';
const DRIVER_URL = pathToFileURL(path.join(SRC, 'lib/sandbox/driver.ts')).href;
const STUB_SOURCE: Record<string, string> = {
  // The second fix leg's drives come from another address (`DriveOptions.from`): the anonymous limit is ten a day, and the
  // drives before them use all ten.
  'next/headers': `export async function headers() { return new Headers({ 'x-forwarded-for': globalThis.__b2ForwardedFor ?? '203.0.113.62' }); }`,
  'next-auth': `export async function getServerSession() { return globalThis.__b2Session ?? null; }`,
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
      throw new Error(`S6 B2 selection test hook: cannot resolve ${specifier}`);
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

// --- A loopback MCP server: counts every request; nothing here should reach it -----------------

const MCP_REQUESTS: string[] = [];
const mcp = http.createServer(async (req, res) => {
  for await (const chunk of req) void chunk;
  MCP_REQUESTS.push(req.url ?? '');
  res.writeHead(500);
  res.end();
});
await new Promise<void>((resolve) => mcp.listen(0, '127.0.0.1', () => resolve()));
mcp.unref();
const MCP_ORIGIN = `http://127.0.0.1:${(mcp.address() as AddressInfo).port}`;

// --- The loopback model ------------------------------------------------------------------------

const selection = await import('../../lib/mcp/source-selection.ts');
const SELECTION_REPLY_UNKNOWN = 'not_a_source_anywhere';
/** S6 B3: while `namesNone` is set, the selection is answered with the unknown alias alone (a selection naming no source). */
const SELECTION_REPLY = { namesNone: false };

/** The aliases a selection prompt lists, in the order it lists them (manifest order). */
function promptAliases(system: string): string[] {
  return [...system.matchAll(/^- ([a-z0-9_]+):/gm)].map((match) => match[1]);
}

const MODEL_REQUESTS: Array<{ body: Record<string, unknown> }> = [];
const systemOf = (body: Record<string, unknown>): string => {
  const messages = (body.messages ?? []) as Array<{ role?: string; content?: unknown }>;
  const system = messages.find((m) => m.role === 'system');
  return typeof system?.content === 'string' ? system.content : '';
};
const isSelectionRequest = (body: Record<string, unknown>) =>
  selection.SELECTION_INSTRUCTIONS !== '' && systemOf(body).startsWith(selection.SELECTION_INSTRUCTIONS);

const model = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
    MODEL_REQUESTS.push({ body });
    const usage = { prompt_tokens: 1200, completion_tokens: 80, total_tokens: 1280 };
    if (body.stream === true) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const frame = (payload: Record<string, unknown>) =>
        `data: ${JSON.stringify({ id: 'chatcmpl-s6-b2', object: 'chat.completion.chunk', created: 1, model: 'fake/model', ...payload })}\n\n`;
      res.write(frame({ choices: [{ index: 0, delta: { content: ANSWER }, finish_reason: null }] }));
      res.write(frame({ choices: [], usage }));
      res.end('data: [DONE]\n\n');
      return;
    }
    const content = isSelectionRequest(body)
      ? (SELECTION_REPLY.namesNone ? SELECTION_REPLY_UNKNOWN : [...promptAliases(systemOf(body)).reverse(), SELECTION_REPLY_UNKNOWN].join('\n'))
      : ANSWER;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      id: 'chatcmpl-s6-b2', object: 'chat.completion', created: 1, model: 'fake/model',
      choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
      usage,
    }));
  });
});
await new Promise<void>((resolve) => model.listen(0, '127.0.0.1', () => resolve()));
model.unref();
const MODEL_ORIGIN = `http://127.0.0.1:${(model.address() as AddressInfo).port}`;

// --- Environment, before any app module loads --------------------------------------------------

for (const name of [
  'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL', 'MODEL_API_KEY', 'OPENAI_API_KEY', 'MODEL_API_KIND', 'MODEL_API_AUTH',
  'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'EXECUTOR_DRIVER', 'SOURCE_ROUTING', 'SITE_CITED_VALUES',
]) {
  delete process.env[name];
}
process.env.RATE_LIMIT_SECRET = 'fixture';
// Every source the file can offer, configured (the hosted ones in their sandbox setting, which a listing never wakes).
process.env.SOCRATA_MCP_URL = `${MCP_ORIGIN}/socrata/mcp`;
process.env.DATA_COMMONS_MCP_URL = `${MCP_ORIGIN}/dc/mcp`;
process.env.DATA_COMMONS_API_KEY = 'placeholder';
process.env.BOSTON_OPENCONTEXT_MCP_URL = `${MCP_ORIGIN}/boston/mcp`;
process.env.CKAN_MCP_URL = `${MCP_ORIGIN}/ckan/mcp`;
process.env.NYC_CHARTER_HOSTING = 'sandbox';
process.env.NYC_CHECKBOOK_HOSTING = 'sandbox';
process.env.NYS_LEGISLATION_HOSTING = 'sandbox';
process.env.NYS_LEGISLATION_API_KEY = 'placeholder';
process.env.OPENROUTER_API_KEY = 'placeholder-model-key-s6-b2';
process.env.MODEL_API_BASE_URL = `${MODEL_ORIGIN}/v1`;
// The four models, declared by their catalog ids, each at a fixture endpoint name.
const HAIKU = 'anthropic/claude-haiku-5.5';
const MIMO = 'xiaomi/mimo-v2.6-flash';
const SONNET = 'anthropic/claude-sonnet-5.5';
const OPUS = 'anthropic/claude-opus-5.5';
// S6 B3: a fifth model the selector map does not name, so a run on it shows the directory set whole at the hundred.
const UNLISTED = 'example/unlisted-model';
const endpointOf = (id: string) => `fixture-endpoint-${id.split('/')[1]}`;
process.env.MODEL_CATALOG = JSON.stringify([
  { id: HAIKU, name: 'Fixture Haiku', provider: 'Example Provider', supports_tools: true, endpointModel: endpointOf(HAIKU), model: HAIKU, default: true, evaluator: 1 },
  { id: MIMO, name: 'Fixture MiMo', provider: 'Example Provider', supports_tools: true, endpointModel: endpointOf(MIMO), model: MIMO },
  { id: SONNET, name: 'Fixture Sonnet', provider: 'Example Provider', supports_tools: true, endpointModel: endpointOf(SONNET), model: SONNET, evaluator: 2 },
  { id: OPUS, name: 'Fixture Opus', provider: 'Example Provider', supports_tools: true, endpointModel: endpointOf(OPUS), model: OPUS },
  { id: UNLISTED, name: 'Fixture Unlisted', provider: 'Example Provider', supports_tools: true, endpointModel: endpointOf(UNLISTED), model: UNLISTED },
]);
const { REFERENCE_IDENTITY_ENV } = await import('../../lib/evidence/reference-identity-fixture.ts');
for (const [name, value] of Object.entries(REFERENCE_IDENTITY_ENV)) process.env[name] ??= value;
process.env.PUBLISHER_KEY_ID = 'platform:test-suite-kid';

const { _resetDefaultModelClientForTests } = await import('../../lib/model-client.ts');
_resetDefaultModelClientForTests();
const inventory = await import('../../lib/mcp/inventory.ts');
const { readMcpEnvFromProcess } = await import('../../lib/mcp/registry.ts');
const { consentCookieForTests } = await import('../../lib/sources/consent-cookie-for-tests.ts');

const FILE = JSON.parse(fs.readFileSync(path.join(REPO, inventory.INVENTORY_FILE.path), 'utf8')) as { entries: Array<{ sourceId: string }> };
const ALL_IDS = FILE.entries.map((entry) => entry.sourceId);

// --- The drives ---------------------------------------------------------------------------------

type Json = Record<string, unknown>;
interface Drive { name: string; body: string; requests: Json[]; mcpRequests: number }

const NOTEBOOK_SESSION = globalThis as unknown as { __b2Session: unknown };
/** The second fix leg's drives: a consent with stored states, and environment variables unset for the one run. */
interface DriveOptions { states?: Record<string, 'on' | 'off' | 'ask-first'>; unset?: readonly string[]; from?: string }
const FORWARDED_FOR = globalThis as unknown as { __b2ForwardedFor?: string };
let driveOptions: DriveOptions = {};
const post = (route: string, body: unknown) =>
  new Request(`http://localhost${route}`, { method: 'POST', headers: { cookie: consentCookieForTests(driveOptions.states ?? {}) }, body: JSON.stringify(body) }) as never;

const compareStreamRoute = await import('./compare-stream/route.ts');
const notebookRoute = await import('./query-notebook/route.ts');
const compareRoute = await import('./compare/route.ts');

type RouteName = 'compare-stream' | 'query-notebook' | 'compare';
async function drive(name: string, route: RouteName, modelId: string, admit: readonly string[] | null, options: DriveOptions = {}): Promise<Drive> {
  inventory.setInventoryForTests(admit === null ? null : { document: FILE as never, admit });
  process.env.SOURCE_ROUTING = 'in-loop';
  driveOptions = options;
  if (options.from !== undefined) FORWARDED_FOR.__b2ForwardedFor = options.from;
  const saved = Object.fromEntries((options.unset ?? []).map((key) => [key, process.env[key]]));
  for (const key of options.unset ?? []) delete process.env[key];
  const from = MODEL_REQUESTS.length;
  const mcpFrom = MCP_REQUESTS.length;
  try {
    let response: Response;
    if (route === 'compare-stream') {
      response = await compareStreamRoute.POST(post('/api/compare-stream', { query: QUESTION, model: modelId, mcpOnly: true }));
    } else if (route === 'compare') {
      response = await compareRoute.POST(post('/api/compare', { query: QUESTION, model: modelId }));
    } else {
      NOTEBOOK_SESSION.__b2Session = { user: { id: 'fixture-account' } };
      try {
        response = await notebookRoute.POST(post('/api/query-notebook', { query: QUESTION, model: modelId }));
      } finally {
        NOTEBOOK_SESSION.__b2Session = null;
      }
    }
    const body = await response.text();
    return { name, body, requests: MODEL_REQUESTS.slice(from).map((r) => r.body), mcpRequests: MCP_REQUESTS.length - mcpFrom };
  } finally {
    delete process.env.SOURCE_ROUTING;
    inventory.setInventoryForTests(null);
    driveOptions = {};
    delete FORWARDED_FOR.__b2ForwardedFor;
    for (const [key, value] of Object.entries(saved)) if (value !== undefined) process.env[key] = value;
  }
}

// The directory at exactly 25 and at 26: the first 25 (26) sources the file offers under this configuration, admitted.
// Every source offered here, by alias in manifest order: the directory set whole, since every source is On.
inventory.setInventoryForTests({ document: FILE as never, admit: ALL_IDS });
const OFFERED_IDS = inventory.loadedInventory().router.offeredSkillSources(readMcpEnvFromProcess());
const OFFERED_ENTRIES = inventory.loadedInventory().router.manifest.filter((entry) => OFFERED_IDS.includes(entry.sourceId));
const OFFERED_ALIASES = OFFERED_ENTRIES.map((entry) => entry.alias);
inventory.setInventoryForTests(null);

const HAIKU_RUN = await drive('compare-stream, Haiku 5.5, the hundred', 'compare-stream', HAIKU, ALL_IDS);
const MIMO_RUN = await drive('compare-stream, MiMo-V2.6-Flash, the hundred', 'compare-stream', MIMO, ALL_IDS);
const SONNET_RUN = await drive('compare-stream, Sonnet 5.5, the hundred', 'compare-stream', SONNET, ALL_IDS);
const OPUS_RUN = await drive('compare-stream, Opus 5.5, the hundred', 'compare-stream', OPUS, ALL_IDS);
const UNLISTED_RUN = await drive('compare-stream, a model the map does not name, the hundred', 'compare-stream', UNLISTED, ALL_IDS);
SELECTION_REPLY.namesNone = true;
const SONNET_NAMES_NONE_RUN = await drive('compare-stream, Sonnet 5.5, the hundred, a selection naming no source', 'compare-stream', SONNET, ALL_IDS);
SELECTION_REPLY.namesNone = false;
const NOTEBOOK_RUN = await drive('query-notebook, Haiku 5.5, the hundred', 'query-notebook', HAIKU, ALL_IDS);
const COMPARE_RUN = await drive('compare, Haiku 5.5, the hundred', 'compare', HAIKU, ALL_IDS);
// E8 (S6 B3): this drive's subject is that no selection is made at or below 25 sources, shown at the eight; not the count.
// Before B3 `null` (the file as the app loads it) was the eight; since B3 it is every entry, so the eight are named.
const { THE_EIGHT } = await import('../../lib/mcp/inventory-test-helpers.ts');
const EIGHT_RUN = await drive('compare-stream, Haiku 5.5, the seam', 'compare-stream', HAIKU, THE_EIGHT);
const TWENTY_FIVE_RUN = await drive('compare-stream, Haiku 5.5, 25 sources', 'compare-stream', HAIKU, OFFERED_IDS.slice(0, 25));
const TWENTY_SIX_RUN = await drive('compare-stream, Haiku 5.5, 26 sources', 'compare-stream', HAIKU, OFFERED_IDS.slice(0, 26));

// The second fix leg (the seat's 7869439142): the same runs with `CKAN_MCP_URL` unset (production's configuration), and
// one with a source the reader stored Off. The Off source is one the flows statement names (the consent cookie stores a
// state only for those), offered here, and neither Socrata nor the CKAN server, so the two shapes stay apart.
const CKAN_ID = 'ckan-server';
const { buildFlowsStatementFor } = await import('../../lib/flows/statement.ts');
const STATEMENT_IDS = buildFlowsStatementFor(null).sources.map((source) => source.sourceId);
const OFF_ID = OFFERED_IDS.find((id) => STATEMENT_IDS.includes(id) && id !== 'socrata' && id !== CKAN_ID)!;
const SECOND_LEG_FROM = '203.0.113.63';
const NO_CKAN = { unset: ['CKAN_MCP_URL'], from: SECOND_LEG_FROM } as const;
const CKAN_UNSET_HAIKU_RUN = await drive('compare-stream, Haiku 5.5, the hundred, CKAN_MCP_URL unset', 'compare-stream', HAIKU, ALL_IDS, NO_CKAN);
const CKAN_UNSET_SONNET_RUN = await drive('compare-stream, Sonnet 5.5, the hundred, CKAN_MCP_URL unset', 'compare-stream', SONNET, ALL_IDS, NO_CKAN);
const CKAN_UNSET_NOTEBOOK_RUN = await drive('query-notebook, Haiku 5.5, the hundred, CKAN_MCP_URL unset', 'query-notebook', HAIKU, ALL_IDS, NO_CKAN);
const CKAN_UNSET_UNLISTED_RUN = await drive('compare-stream, a model the map does not name, the hundred, CKAN_MCP_URL unset', 'compare-stream', UNLISTED, ALL_IDS, NO_CKAN);
const ONE_OFF_RUN = await drive('compare-stream, Haiku 5.5, the hundred, one source stored Off', 'compare-stream', HAIKU, ALL_IDS, { states: { [OFF_ID]: 'off' }, from: SECOND_LEG_FROM });

// --- Readers -------------------------------------------------------------------------------------

type Tool = { function: { name: string; parameters?: { properties?: { alias?: { enum?: string[] } } } } };
const toolsOf = (request: Json) => (request.tools ?? []) as Tool[];
const toolNames = (request: Json) => toolsOf(request).map((tool) => tool.function.name);
const loadEnum = (request: Json) => toolsOf(request).find((tool) => tool.function.name === 'load_source')?.function.parameters?.properties?.alias?.enum ?? [];

function selectionRequests(d: Drive): Json[] {
  return d.requests.filter((r) => isSelectionRequest(r));
}

function firstLoopRequest(d: Drive): Json {
  const first = d.requests.find((r) => toolNames(r).includes('load_source'));
  assert.ok(first, `${d.name}: premise — no request offered load_source:\n${d.body.slice(0, 800)}`);
  return first!;
}

interface Span { name: string; parentSpanId?: string; attributes: Array<{ key: string; value: { stringValue?: string; intValue?: string; boolValue?: boolean } }> }

function traceOf(d: Drive): Json {
  const events = d.body.split('\n').filter((l) => l.startsWith('data: ')).flatMap((l) => {
    try { return [JSON.parse(l.slice('data: '.length)) as Json]; } catch { return []; }
  });
  const trace = (events.find((e) => e.type === 'trace')?.data ?? events.find((e) => e.type === 'publish_inputs')?.trace) as Json | undefined;
  assert.ok(trace, `${d.name}: premise — the route emitted no trace:\n${d.body.slice(0, 800)}`);
  return trace!;
}

const spansOf = (trace: Json): Span[] =>
  (trace as { resourceSpans: Array<{ scopeSpans: Array<{ spans: Span[] }> }> }).resourceSpans[0].scopeSpans[0].spans;
const attrsOf = (span: Span): Record<string, string | boolean | undefined> =>
  Object.fromEntries(span.attributes.map((a) => [a.key, a.value.stringValue ?? a.value.intValue ?? a.value.boolValue]));

function rootOf(d: Drive): Record<string, string | boolean | undefined> {
  const root = spansOf(traceOf(d)).find((s) => !s.parentSpanId);
  assert.ok(root, `${d.name}: premise — the trace has no root span`);
  return attrsOf(root!);
}

const configurationOf = (d: Drive) => JSON.parse(String(rootOf(d)['analysis.routing_configuration'])) as { rule: { id: string; version: string }; cap: string; search: unknown };
const consideredOf = (d: Drive) => JSON.parse(String(rootOf(d)['analysis.considered'])) as { total: number; listed: number; rule: string; ruleVersion: string };

/** The directory the Haiku 5.5 drive's selection chose from: the aliases its prompt lists. */
function selectionDirectory(d: Drive): string[] {
  const requests = selectionRequests(d);
  assert.equal(requests.length, 1, `${d.name}: one selection request`);
  return promptAliases(systemOf(requests[0]));
}

/** What the reply should select: the last 25 of the directory (the reply ranks them first), in manifest order. */
const expectedListed = (directory: readonly string[]) => directory.slice(-selection.SELECTION_CAP);

// --- B2-1 (red) --------------------------------------------------------------------------------

// S6 B3 (GR2-2, contract r2 §1c and §4 B3-4): Sonnet 5.5 and Opus 5.5 join the loop, each selected by Haiku 5.5. The
// selection request goes out under Haiku 5.5's wire name, the span names Haiku 5.5, and the run's own requests stay the
// answering model's.
for (const [d, answering, declared] of [[HAIKU_RUN, HAIKU, HAIKU], [MIMO_RUN, MIMO, MIMO], [SONNET_RUN, SONNET, HAIKU], [OPUS_RUN, OPUS, HAIKU]] as const) {
  test(`B2-1 and B3-4, ${d.name}: the run's own requests go to the answering model, and the selection is ${declared === answering ? 'its own' : 'Haiku 5.5\'s'}`, () => {
    assert.equal(firstLoopRequest(d).model, endpointOf(answering));
    const [request] = selectionRequests(d);
    assert.ok(request, 'one selection request');
    assert.equal(request.model, endpointOf(declared));
  });

  test(`B2-1, ${d.name}: the run lists at most 25, chosen by the selection, with find_source offered`, () => {
    const first = firstLoopRequest(d);
    const listed = loadEnum(first);
    assert.ok(listed.length <= selection.SELECTION_CAP, `lists ${listed.length}, more than 25`);
    const directory = selectionDirectory(d);
    assert.deepEqual(directory, OFFERED_ALIASES, 'the selection chooses from the directory set whole');
    assert.ok(directory.length > selection.SELECTION_CAP, `premise: the directory holds more than 25 (${directory.length})`);
    assert.deepEqual(listed, expectedListed(directory), 'the selection\'s 25, in manifest order, and no unknown alias');
    assert.ok(toolNames(first).includes('find_source'), 'find_source is offered');
    assert.ok(!listed.includes(SELECTION_REPLY_UNKNOWN));
    // The selection is the mapped selector's (B0a = C; GR2-2), sent no tools, and holds the question.
    const [request] = selectionRequests(d);
    assert.equal(request.model, endpointOf(declared));
    assert.equal(request.tools, undefined, 'the selection call sends no tools');
    assert.ok(JSON.stringify(request.messages).includes(QUESTION));
    assert.equal(d.mcpRequests, 0, 'no source was contacted');
  });

  test(`B2-1, ${d.name}: the routing configuration states the rule and cap '25', and the trace holds the selection's span`, () => {
    const configuration = configurationOf(d);
    assert.deepEqual(configuration.rule, { id: selection.SELECTION_RULE.id, version: selection.SELECTION_RULE.version });
    assert.equal(configuration.cap, '25');
    assert.notEqual(configuration.search, 'none');
    const considered = consideredOf(d);
    assert.equal(considered.rule, selection.SELECTION_RULE.id);
    assert.equal(considered.listed, selection.SELECTION_CAP);
    const spans = spansOf(traceOf(d)).filter((s) => s.name === selection.SELECTION_SPAN_NAME);
    assert.equal(spans.length, 1, 'one selection span');
    const attrs = attrsOf(spans[0]);
    assert.equal(attrs['gen_ai.request.model'], declared);
    assert.equal(attrs['gen_ai.response.prompt_tokens'], '1200');
    assert.equal(attrs['gen_ai.response.completion_tokens'], '80');
  });
}

test('B2-1, query-notebook, Haiku 5.5: lists 25 with find_source, and the trace holds the selection span under the rule', () => {
  const first = firstLoopRequest(NOTEBOOK_RUN);
  assert.deepEqual(loadEnum(first), expectedListed(selectionDirectory(NOTEBOOK_RUN)));
  assert.ok(toolNames(first).includes('find_source'));
  assert.equal(configurationOf(NOTEBOOK_RUN).cap, '25');
  assert.equal(configurationOf(NOTEBOOK_RUN).rule.id, selection.SELECTION_RULE.id);
  assert.equal(spansOf(traceOf(NOTEBOOK_RUN)).filter((s) => s.name === selection.SELECTION_SPAN_NAME).length, 1);
});

test('B2-1, compare, Haiku 5.5: lists 25 with find_source (this route writes no trace)', () => {
  const first = firstLoopRequest(COMPARE_RUN);
  assert.deepEqual(loadEnum(first), expectedListed(selectionDirectory(COMPARE_RUN)));
  assert.ok(toolNames(first).includes('find_source'));
});

// --- The per-model switch (S6 B3, GR2-2; it replaces GA3 D5 = B's "Sonnet 5.5 and Opus 5.5 list the whole") -------------
//
// The rule is on for all four served models, so a model the map does not name is what lists the directory set whole at
// the hundred. The unit suite (`selection-rule.test.ts`) shows the same assertion able to fail: a planted map entry for
// that model makes its list 25.

test(`the switch, ${UNLISTED_RUN.name}: the directory set whole, rule directory-set, no selection request or span, no search`, () => {
  const d = UNLISTED_RUN;
  assert.equal(selectionRequests(d).length, 0, 'no selection request');
  const first = firstLoopRequest(d);
  assert.equal(first.model, endpointOf(UNLISTED));
  assert.ok(OFFERED_ALIASES.length > selection.SELECTION_CAP, `premise: more than 25 offered (${OFFERED_ALIASES.length})`);
  assert.deepEqual(loadEnum(first), OFFERED_ALIASES, 'the directory set whole');
  assert.deepEqual(toolNames(first), ['load_source']);
  assert.deepEqual(configurationOf(d).rule, { id: 'directory-set', version: '1' });
  assert.equal(configurationOf(d).cap, 'none');
  assert.equal(spansOf(traceOf(d)).filter((s) => s.name === selection.SELECTION_SPAN_NAME).length, 0);
});

test(`B3-4, ${SONNET_NAMES_NONE_RUN.name}: lists the directory set whole under directory-set, and the record says the selection failed`, () => {
  const d = SONNET_NAMES_NONE_RUN;
  const [request] = selectionRequests(d);
  assert.ok(request, 'one selection request');
  assert.equal(request.model, endpointOf(HAIKU));
  assert.deepEqual(loadEnum(firstLoopRequest(d)), OFFERED_ALIASES, 'the directory set whole');
  assert.deepEqual(configurationOf(d).rule, { id: 'directory-set', version: '1' });
  assert.equal(configurationOf(d).cap, 'none');
  const spans = spansOf(traceOf(d)).filter((s) => s.name === selection.SELECTION_SPAN_NAME);
  assert.equal(spans.length, 1, 'the selection span is on the trace');
  assert.equal(attrsOf(spans[0])['selection.outcome'], 'failed', 'stated on the record');
  assert.equal(attrsOf(spans[0])['gen_ai.request.model'], HAIKU);
});

test('B3-4: of the hundred\'s runs, only the unnamed model\'s and the failed selection\'s list the hundred whole', () => {
  const whole = [HAIKU_RUN, MIMO_RUN, SONNET_RUN, OPUS_RUN, NOTEBOOK_RUN, COMPARE_RUN, UNLISTED_RUN, SONNET_NAMES_NONE_RUN]
    .filter((d) => loadEnum(firstLoopRequest(d)).length === OFFERED_ALIASES.length)
    .map((d) => d.name);
  assert.deepEqual(whole, [UNLISTED_RUN.name, SONNET_NAMES_NONE_RUN.name]);
});

// --- B2-2 (pin) ----------------------------------------------------------------------------------

for (const [d, size] of [[EIGHT_RUN, undefined], [TWENTY_FIVE_RUN, 25]] as const) {
  test(`B2-2, ${d.name}: rule directory-set, no selection, no search`, () => {
    assert.equal(selectionRequests(d).length, 0, 'no selection request');
    const first = firstLoopRequest(d);
    if (size !== undefined) assert.equal(loadEnum(first).length, size, `premise: the directory holds ${size}`);
    assert.deepEqual(toolNames(first), ['load_source']);
    assert.deepEqual(configurationOf(d).rule, { id: 'directory-set', version: '1' });
    assert.equal(configurationOf(d).cap, 'none');
    assert.equal(configurationOf(d).search, 'none');
    assert.equal(spansOf(traceOf(d)).filter((s) => s.name === selection.SELECTION_SPAN_NAME).length, 0);
  });
}

test('B2-2, the boundary can fail: at 26 sources the same run selects 25 and offers find_source', () => {
  assert.equal(selectionDirectory(TWENTY_SIX_RUN).length, 26);
  const first = firstLoopRequest(TWENTY_SIX_RUN);
  assert.equal(loadEnum(first).length, 25);
  assert.ok(toolNames(first).includes('find_source'));
  assert.equal(configurationOf(TWENTY_SIX_RUN).cap, '25');
});

// --- B2-6: "Shown to the AI, not loaded" names only what the AI was shown ---------------------------
//
// The run's own trace, read by the chooser the run's surfaces read it with. The Haiku 5.5 run listed 25 of 99 and loaded
// none. THE DECOY: those 25 were shown and not loaded, so each is named; the 74 the selection left out were never shown,
// so none of them is. A chooser that named every source this question could use, or that emptied the group under the
// rule, fails. The unnamed model's run, under directory-set, was shown all 99 and names them all. Since B2-5 the runs'
// lists carry `listedBy`, so the group is the v2 bundle's.

const { chooserFromTrace, sourceReaderName } = await import('../../lib/flows/source-chooser.ts');
const readerNamesOf = (aliases: readonly string[]) =>
  aliases.map((alias) => sourceReaderName(OFFERED_ENTRIES.find((entry) => entry.alias === alias)!.sourceId, alias)).sort();
/** The second group's names, off a chooser read from a run or a record. */
const shownNotLoadedOf = (chooser: ReturnType<typeof chooserFromTrace>, label: string) => {
  const groups = chooser?.method === 'in-loop' ? chooser.v2?.groups : undefined;
  assert.ok(groups, `${label}: premise — the chooser reads the v2 groups`);
  return groups!.shownNotLoaded.map((source) => source.name).sort();
};
const runShownNotLoaded = (d: Drive) => shownNotLoadedOf(chooserFromTrace(traceOf(d)), d.name);

test('B2-6, compare-stream, Haiku 5.5, the hundred: the second group names the 25 shown and not loaded, and none of the 74 not shown', () => {
  const shown = loadEnum(firstLoopRequest(HAIKU_RUN));
  assert.equal(shown.length, selection.SELECTION_CAP, 'premise: 25 shown');
  const notShown = OFFERED_ALIASES.filter((alias) => !shown.includes(alias));
  assert.ok(notShown.length > 0, 'premise: some sources were not shown');
  const named = runShownNotLoaded(HAIKU_RUN);
  for (const name of readerNamesOf(notShown)) assert.ok(!named.includes(name), `"${name}" was not shown, and is named as shown`);
  assert.deepEqual(named, readerNamesOf(shown), 'the decoy: every source shown and not loaded is named');
});

test('B2-6, query-notebook, Haiku 5.5: the second group names only the 25 shown', () => {
  assert.deepEqual(runShownNotLoaded(NOTEBOOK_RUN), readerNamesOf(loadEnum(firstLoopRequest(NOTEBOOK_RUN))));
});

test('B2-6, the record page: a record of the Haiku 5.5 run, its fields read from the run\'s root span, names only the 25 shown', async () => {
  const { chooserFromPackage } = await import('../../lib/flows/source-chooser.ts');
  const root = rootOf(HAIKU_RUN);
  const field = (key: string) => JSON.parse(String(root[key]));
  // The record's composition and environment blocks, as the packager writes them from these attributes (ADR-0033 §C, §E).
  const pkg = {
    producerProfile: 'ai-assisted-analysis/civicaitools-v2',
    extensions: {
      'org.civicaitools.composition': { routing: field('analysis.routing'), considered: field('analysis.considered'), sourcesOffered: field('analysis.sources_offered'), components: field('analysis.components') },
      'org.civicaitools.environment': { toolDefinitions: field('analysis.tool_definitions') },
    },
    trace: traceOf(HAIKU_RUN),
  };
  assert.deepEqual(shownNotLoadedOf(chooserFromPackage(pkg), 'the record'), readerNamesOf(loadEnum(firstLoopRequest(HAIKU_RUN))));
});

// S6 B3 (GR2-2): the Sonnet 5.5 run is narrowed by Haiku 5.5 now, so it names only its 25; the directory-set pin moves to
// the model the map does not name.
test('B2-6 and B3-4, compare-stream, Sonnet 5.5, the hundred: the second group names only the 25 Haiku 5.5 chose', () => {
  assert.deepEqual(runShownNotLoaded(SONNET_RUN), readerNamesOf(loadEnum(firstLoopRequest(SONNET_RUN))));
});

test('B2-6 pin, a model the map does not name, the hundred: under directory-set the second group names every source, all shown', () => {
  assert.deepEqual(runShownNotLoaded(UNLISTED_RUN), readerNamesOf(OFFERED_ALIASES));
});

// --- W507's count (S6 B3 fix leg; the seat's ruling 7868946812, item 1) --------------------------------------------------
//
// The step row counts the sources the app admits, since a held source is not one "this question could use". MEASURED
// FIRST, by these drives: the file holds 104 entries, the loader holds one (`nyc-record-server`), and the selection's own
// request lists 99 aliases, none of them the held one's. The held entry never reaches the selector's candidates. (This
// leg moved the record's `considered.total` to the admitted count too; leg D returned it to the file's count.)
//
// WHAT MAKES IT ABLE TO FAIL. The file's count (104) differs from the admitted count (103) by exactly the held entry, and
// the admitted count from the candidates' (99) by exactly the four sources these drives do not set up; a row that read the
// file's count or the admitted count fails, a record that read the selection's list fails, and the premise fails if
// either of the two ever reached the selection.
//
// S6 B3 second fix leg (the seat's 7869439142): the row's count is the length of the list the selection was given, not
// the admitted count. In these drives every admitted source but the four of `NOT_SET_UP_IDS` is configured and none is
// stored Off, so that list is 99 and the row pins below read 99; the section after this one drives the cases where it is 98.
// S6 B3 leg D (the seat's 7870298121): the record's `considered.total` is the file's count again, from its own source, so
// the record pins below read 104 (see "The two totals").
//
// The inventory file `2026-12-28.1` (npstorey/civic-ai-tools#379) adds `us-census`, admitted by the loader. It has its own
// switch, which these drives do not set, so no run is given it: every candidates' count here is what it was.
//
// The inventory file `2026-12-31.1` (#927) adds NYC 311, NYC Council and the NY Data Registry, admitted by the loader.
// This app reads no switch for them (#916), so no run is given one: the file's count moves and the candidates' do not.

const HELD_ID = 'nyc-record-server';
/** The admitted sources these drives do not set up, named, so that any other source missing from a run's list fails. */
const NOT_SET_UP_IDS: readonly string[] = ['us-census', 'nyc-311', 'nyc-council', 'ny-data-registry'];
const ADMITTED_COUNT = FILE.entries.length - 1;
/** What a run with every other source set up and none stored Off is given. */
const CANDIDATES_COUNT = ADMITTED_COUNT - NOT_SET_UP_IDS.length;
const selectionMessagesOf = (d: Drive): string[] =>
  d.body.split('\n').filter((l) => l.startsWith('data: ')).flatMap((l) => {
    try {
      const event = JSON.parse(l.slice('data: '.length)) as Json;
      return event.phase === 'source_selection' && typeof event.message === 'string' ? [event.message] : [];
    } catch { return []; }
  });
const W507 = (name: string, listed: number, total: number) =>
  `${name} narrowed the list to ${listed} of the ${total} sources this question could use, in a step before the AI answers. The AI can search for the others.`;

test('W507\'s count, premise (measured): the file holds 104 entries, one held and four not set up here, and none of them ever reaches the selection', () => {
  assert.equal(FILE.entries.length, 104);
  assert.ok(FILE.entries.some((entry) => entry.sourceId === HELD_ID), 'premise: the file carries the held entry');
  const loaded = inventory.loadedInventory();
  assert.deepEqual(loaded.held.map((entry) => entry.sourceId), [HELD_ID]);
  assert.equal(loaded.admitted.length, ADMITTED_COUNT);
  const heldAlias = loaded.manifest.find((entry) => entry.sourceId === HELD_ID)!.alias;
  const notSetUp = loaded.admitted.filter((entry) => !OFFERED_IDS.includes(entry.sourceId));
  assert.deepEqual(notSetUp.map((entry) => entry.sourceId), NOT_SET_UP_IDS, 'premise: the admitted sources these drives do not set up');
  for (const d of [HAIKU_RUN, MIMO_RUN, SONNET_RUN, OPUS_RUN, NOTEBOOK_RUN]) {
    const candidates = selectionDirectory(d);
    assert.equal(candidates.length, CANDIDATES_COUNT, `${d.name}: the selection chose from the admitted sources that are set up`);
    assert.ok(!candidates.includes(heldAlias), `${d.name}: the held entry reached the selection`);
    for (const entry of notSetUp) assert.ok(!candidates.includes(entry.alias), `${d.name}: ${entry.sourceId}, not set up, reached the selection`);
  }
});

for (const [d, name] of [[HAIKU_RUN, 'Claude Haiku 5.5'], [MIMO_RUN, 'MiMo-V2.6-Flash'], [SONNET_RUN, 'Claude Haiku 5.5'], [OPUS_RUN, 'Claude Haiku 5.5'], [NOTEBOOK_RUN, 'Claude Haiku 5.5']] as const) {
  test(`W507's count, ${d.name}: the step row reads 25 of the 99 sources the selection was given, every one admitted`, () => {
    assert.deepEqual(selectionMessagesOf(d), [W507(name, selection.SELECTION_CAP, CANDIDATES_COUNT)]);
  });

  test(`W507's count, ${d.name}: the record's considered.total is the file's 104, not the 99 the selection was given`, () => {
    assert.equal(selectionDirectory(d).length, CANDIDATES_COUNT, 'premise: the selection was given 99');
    assert.equal(consideredOf(d).total, FILE.entries.length);
  });
}

// --- The candidates' count (S6 B3 second fix leg; the seat's ruling 7869439142, item 1) ----------------------------------
//
// The `total` W507 prints is the length of the candidate list the selection call is actually given, measured at that
// call site: not a count re-derived from the inventory. (The second fix leg made `considered.total` that length too;
// leg D, the seat's 7870298121, returned it to the file's 104, so the record pins below read 104.) MEASURED FIRST (step 1, by the
// real `directorySet`, `inLoopListing` and `createInLoopRouting` with a capturing selector): with `CKAN_MCP_URL` unset
// the selection's candidates are 98, and with one source stored Off under the enforced gate they are 98 too
// (`directorySet` leaves a stored Off out, `routing-mode.ts:126`), while both numbers stayed the admitted count.
//
// WHAT MAKES IT ABLE TO FAIL. 98 differs from the configured 99 by exactly the unset source (or the Off one), and each
// expected count is read from the run's own selection request (the aliases its prompt lists) as well as written as a
// number, so a count taken from the inventory, or from a list other than the one the selection was given, fails. The
// configured case keeps 99, so a count that merely subtracted one fails there.

const CKAN_ALIAS = OFFERED_ENTRIES.find((entry) => entry.sourceId === CKAN_ID)!.alias;
const OFF_ALIAS = OFFERED_ENTRIES.find((entry) => entry.sourceId === OFF_ID)!.alias;

test('the candidates\' count, premise (measured): CKAN unset leaves the CKAN server out of the selection, a stored Off leaves its source out, 98 each', () => {
  assert.ok(OFFERED_IDS.includes(CKAN_ID), 'premise: the CKAN server is offered when configured');
  assert.ok(OFF_ID !== undefined, 'premise: a statement source to turn Off');
  assert.equal(selectionDirectory(HAIKU_RUN).length, CANDIDATES_COUNT, 'premise: the configured selection chose from 99');
  for (const d of [CKAN_UNSET_HAIKU_RUN, CKAN_UNSET_SONNET_RUN, CKAN_UNSET_NOTEBOOK_RUN]) {
    const candidates = selectionDirectory(d);
    assert.equal(candidates.length, CANDIDATES_COUNT - 1, `${d.name}: the candidates`);
    assert.deepEqual(candidates, OFFERED_ALIASES.filter((alias) => alias !== CKAN_ALIAS), `${d.name}: every offered source but the CKAN server`);
  }
  const offCandidates = selectionDirectory(ONE_OFF_RUN);
  assert.equal(offCandidates.length, CANDIDATES_COUNT - 1, `${ONE_OFF_RUN.name}: the candidates`);
  assert.deepEqual(offCandidates, OFFERED_ALIASES.filter((alias) => alias !== OFF_ALIAS), `${ONE_OFF_RUN.name}: every offered source but the Off one`);
});

for (const [d, name, total] of [
  [HAIKU_RUN, 'Claude Haiku 5.5', 99],
  [SONNET_RUN, 'Claude Haiku 5.5', 99],
  [NOTEBOOK_RUN, 'Claude Haiku 5.5', 99],
  [CKAN_UNSET_HAIKU_RUN, 'Claude Haiku 5.5', 98],
  [CKAN_UNSET_SONNET_RUN, 'Claude Haiku 5.5', 98],
  [CKAN_UNSET_NOTEBOOK_RUN, 'Claude Haiku 5.5', 98],
  [ONE_OFF_RUN, 'Claude Haiku 5.5', 98],
] as const) {
  test(`the candidates' count, ${d.name}: the step row reads 25 of the ${total} the selection was given`, () => {
    assert.equal(selectionDirectory(d).length, total, 'premise: the selection request lists that many');
    assert.deepEqual(selectionMessagesOf(d), [W507(name, selection.SELECTION_CAP, total)]);
  });

  test(`the candidates' count, ${d.name}: the record's considered.total is the file's 104, not the ${total} the selection was given`, () => {
    assert.equal(selectionDirectory(d).length, total, 'premise: the selection request lists that many');
    assert.equal(consideredOf(d).total, FILE.entries.length);
  });
}

// A run with no selection call (a model the rule is off for) lists the directory set whole, 98 here, and its record
// states the file's 104 (leg D; the second fix leg had it state the 98 it was given).
test(`the candidates' count, ${CKAN_UNSET_UNLISTED_RUN.name}: no selection, lists the 98 it was given, and considered.total is the file's 104`, () => {
  const d = CKAN_UNSET_UNLISTED_RUN;
  assert.equal(selectionRequests(d).length, 0, 'premise: no selection request');
  const listed = loadEnum(firstLoopRequest(d));
  assert.deepEqual(listed, OFFERED_ALIASES.filter((alias) => alias !== CKAN_ALIAS), 'premise: the directory set whole, less the CKAN server');
  assert.equal(consideredOf(d).listed, listed.length);
  assert.equal(consideredOf(d).listed, 98);
  assert.equal(consideredOf(d).total, FILE.entries.length);
});

// --- The two totals (S6 B3 leg D; the seat's ruling 7870298121) ----------------------------------------------------------
//
// Two numbers, from two named sources (item 3). The record's `considered.total` is the inventory file's entry count in
// every configuration (item 1): its published definition, "`total`, the inventory's entry count" (the harness README,
// ADR-0033 amendment 3). W507's `total` is the length of the candidate list the selection was given (item 2): 99 with
// every source but the four of `NOT_SET_UP_IDS` configured, 98 with `CKAN_MCP_URL` unset, one fewer per source stored Off.
//
// WHAT MAKES IT ABLE TO FAIL. In every drive here the two numbers differ, and each is read from its own place: the record
// from the root span's `analysis.considered`, the row from the `source_selection` event's message and its `selection`
// facts, and the candidates from the run's own selection request. A record that counted the run's list (99, 98, 26, 8)
// fails; a row that counted the file (104) fails. The 26-source drive admits a narrower set of the same file, as
// `admitTheEight()` does, so a record computed from the candidates or from the admitted set reads 26 and fails, and a row
// computed from the loaded inventory reads 104 and fails. The eight-source drive is `admitTheEight()`'s set itself.

const FILE_TOTAL = FILE.entries.length;
const selectionFactsOf = (d: Drive): Array<{ listed: number; total: number }> =>
  d.body.split('\n').filter((l) => l.startsWith('data: ')).flatMap((l) => {
    try {
      const event = JSON.parse(l.slice('data: '.length)) as Json;
      return event.phase === 'source_selection' && event.selection !== undefined ? [event.selection as { listed: number; total: number }] : [];
    } catch { return []; }
  });

test('the two totals, premise: the file holds 104 entries, the loader reads it so, and no run below is given 104', () => {
  assert.equal(FILE_TOTAL, 104);
  assert.equal(inventory.loadedInventory().total, FILE_TOTAL);
  for (const d of [HAIKU_RUN, CKAN_UNSET_HAIKU_RUN, ONE_OFF_RUN, TWENTY_SIX_RUN]) {
    assert.notEqual(selectionDirectory(d).length, FILE_TOTAL, `${d.name}: premise — the candidates are not the file`);
  }
});

for (const [d, name, rowTotal] of [
  [HAIKU_RUN, 'Claude Haiku 5.5', 99],
  [MIMO_RUN, 'MiMo-V2.6-Flash', 99],
  [SONNET_RUN, 'Claude Haiku 5.5', 99],
  [OPUS_RUN, 'Claude Haiku 5.5', 99],
  [NOTEBOOK_RUN, 'Claude Haiku 5.5', 99],
  [CKAN_UNSET_HAIKU_RUN, 'Claude Haiku 5.5', 98],
  [CKAN_UNSET_SONNET_RUN, 'Claude Haiku 5.5', 98],
  [CKAN_UNSET_NOTEBOOK_RUN, 'Claude Haiku 5.5', 98],
  [ONE_OFF_RUN, 'Claude Haiku 5.5', 98],
  [TWENTY_SIX_RUN, 'Claude Haiku 5.5', 26],
] as const) {
  test(`the two totals, ${d.name}: the record's considered.total is the file's 104`, () => {
    assert.equal(consideredOf(d).total, FILE_TOTAL);
    assert.equal(consideredOf(d).total, 104);
  });

  test(`the two totals, ${d.name}: the W507 row reads 25 of the ${rowTotal} the selection was given, not the record's 104`, () => {
    assert.equal(selectionDirectory(d).length, rowTotal, 'premise: the selection request lists that many');
    assert.deepEqual(selectionMessagesOf(d), [W507(name, selection.SELECTION_CAP, rowTotal)]);
    // compare-stream's event carries the row's facts beside its words; query-notebook's carries the words only.
    if (d.name.startsWith('compare-stream')) assert.deepEqual(selectionFactsOf(d).map((facts) => facts.total), [rowTotal]);
    else assert.deepEqual(selectionFactsOf(d), [], `${d.name}: premise — this route's event carries no facts`);
  });
}

// Neither number feeds the other (item 3), in one run: under a narrower admitted set (the 26-source drive, as
// `admitTheEight()` narrows it) the record states the file's 104 while the row states the run's 26.
test(`the two totals, ${TWENTY_SIX_RUN.name}: one run states 104 in its record and 26 in its row`, () => {
  const d = TWENTY_SIX_RUN;
  assert.equal(consideredOf(d).total, 104, 'the record');
  assert.deepEqual(selectionFactsOf(d).map((facts) => facts.total), [26], 'the row');
  assert.equal(consideredOf(d).listed, selection.SELECTION_CAP);
});

// A run with no selection call has no row, and its record still states the file's count: the unnamed model with
// `CKAN_MCP_URL` unset (given 98), and `admitTheEight()`'s set (given what of the eight this configuration offers).
for (const d of [CKAN_UNSET_UNLISTED_RUN, EIGHT_RUN]) {
  test(`the two totals, ${d.name}: no row, and the record's considered.total is the file's 104`, () => {
    assert.equal(selectionRequests(d).length, 0, 'premise: no selection request');
    assert.deepEqual(selectionMessagesOf(d), [], 'premise: no row');
    const given = loadEnum(firstLoopRequest(d)).length;
    assert.equal(consideredOf(d).listed, given, 'premise: it lists the list it was given');
    assert.ok(given < FILE_TOTAL, `premise: it was given ${given}, fewer than the file's 104`);
    assert.equal(consideredOf(d).total, 104);
  });
}
