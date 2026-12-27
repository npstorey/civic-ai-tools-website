// S7 W0 (npstorey/civic-ai-tools#371): where a page or a running answer tells the reader about the first step, it gives
// the step's model and its outcome, whether the step narrowed the list of sources or did not.
//
// THE WORDS. The running answer's row for a step that narrowed is the ruled one (W507). Every other sentence is the
// published guidance's own (`civicaitools-v2`, `trace.selectionSpan.requestModel`), read here from the bundle, whose
// bytes `selection-record-page.test.ts` holds to the digest the installed verify-core names.
//
// WHAT IS DRIVEN. The real pages (the home page, `/ask` in notebook mode, `/explore`) on the surface harness, their
// questions answered by the real `/api/compare-stream` and `/api/query-notebook` handlers over the real inventory file,
// the real selection step and the real loop. The model is a stand-in behind `fetch`, by path; nothing listens on a port.
// The AI's replies are held, so a running answer is read while it runs: once before the AI has replied, and once after it
// has asked for a source, when the run shows a step of the AI's. The record is the real packager's, from the same trace.
//
// THE THREE OUTCOMES: a selection that named 25 sources; a request the provider refused; an answer that named no source.
// The question goes to Claude Sonnet 5.5 and Claude Haiku 5.5 makes the step, so a line that named the answering model
// fails.
//
// THE RUNS WITH NO STEP (each of which sends no selection request): 25 sources, a reader's picks, a model the switch does
// not name, and a model whose selector this instance's catalog does not serve. None shows a line on the step.
//
// No live endpoint, no credential: every key is a placeholder.
//
// Run with: npm test

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ComponentType } from 'react';
import {
  CONSENT_SURFACE_STUBS,
  SRC,
  h,
  installFetch,
  mount,
  registerSurfaceHooks,
  sessions,
  textOf,
  type HostElement,
  type Surface,
} from '../sources/surface-test-harness.ts';

const DRIVER_URL = pathToFileURL(path.join(SRC, 'lib/sandbox/driver.ts')).href;
registerSurfaceHooks({
  ...CONSENT_SURFACE_STUBS,
  './BpmnViewer': 'export default function BpmnViewer() { return null; }',
  // Each run comes from its own address: the anonymous limit is ten a day.
  'next/headers': `export async function headers() { return new Headers({ 'x-forwarded-for': '203.0.113.' + (globalThis.__w0Run ?? 1) }); }`,
  '@/lib/sandbox': `
    import { NotebookExecutionError } from ${JSON.stringify(DRIVER_URL)};
    export { NotebookExecutionError };
    export async function executeNotebook(notebook) {
      return { notebook, sandboxId: 'fixture-sandbox', executionDuration_ms: 1, pythonVersion: '3.13.0', libraries: {} };
    }`,
});

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Json = Record<string, unknown>;
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;

// --- Environment, before any app module loads --------------------------------------------------------------------------

for (const name of [
  'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL', 'MODEL_API_KEY', 'OPENAI_API_KEY', 'MODEL_API_KIND', 'MODEL_API_AUTH', 'KV_REST_API_URL',
  'KV_REST_API_TOKEN', 'SITE_CITED_VALUES', 'BOSTON_OPENCONTEXT_MCP_URL', 'CKAN_MCP_URL', 'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING',
  'NYS_LEGISLATION_HOSTING', 'DATA_COMMONS_MCP_URL', 'DATA_COMMONS_API_KEY', 'VERCEL_ENV', 'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET',
  'OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'NEXT_PUBLIC_ANALYTICS_SERVICE', 'NEXT_PUBLIC_ANALYTICS_ID', 'APP_HOST',
  'NEXTAUTH_URL', 'SITE_DEPLOYMENT_GUIDE_URL', 'NEXT_PUBLIC_CAPTURE_TRACES',
]) delete process.env[name];
process.env.SOCRATA_MCP_URL = 'https://socrata.fixture.example/mcp';
process.env.EXECUTOR_DRIVER = 'vercel-sandbox';
process.env.RATE_LIMIT_SECRET = 'fixture';
process.env.SOURCE_ROUTING = 'in-loop';
process.env.OPENROUTER_API_KEY = 'placeholder-model-key-w0';
process.env.MODEL_API_BASE_URL = 'https://model.fixture.example/v1';
const HAIKU = 'anthropic/claude-haiku-5.5';
const SONNET = 'anthropic/claude-sonnet-5.5';
const UNNAMED = 'example/unlisted-model';
const catalogOf = (...ids: string[]) => JSON.stringify(ids.map((id, i) => (
  { id, name: `Fixture ${id}`, provider: 'Example Provider', supports_tools: true, endpointModel: `fixture-endpoint-${id.split('/')[1]}`, model: id, ...(i === 0 ? { default: true, evaluator: 1 } : {}) })));
const CATALOG = catalogOf(SONNET, HAIKU, UNNAMED);
process.env.MODEL_CATALOG = CATALOG;

const ORIGIN = 'https://site.fixture.example';
const storage = new Map<string, string>();
const target = { addEventListener() {}, removeEventListener() {} };
Object.assign(globalThis as Record<string, unknown>, {
  window: {
    ...target,
    sessionStorage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => { storage.set(k, String(v)); }, removeItem: (k: string) => { storage.delete(k); } },
    location: { href: `${ORIGIN}/`, origin: ORIGIN, pathname: '/' },
    scrollTo() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
  },
  document: { ...target },
});

const { REFERENCE_IDENTITY_ENV } = await load('lib/evidence/reference-identity-fixture.ts');
for (const [name, value] of Object.entries(REFERENCE_IDENTITY_ENV as Record<string, string>)) process.env[name] ??= value;
process.env.PUBLISHER_KEY_ID = 'platform:test-suite-kid';

const selection = await load('lib/mcp/source-selection.ts');
const inventory = await load('lib/mcp/inventory.ts');
const { _resetModelCatalogForTests } = await load('lib/model-resolver.ts');
const { consentCookieForTests } = await load('lib/sources/consent-cookie-for-tests.ts');
const { buildFlowsStatement, statementHash } = await load('lib/flows/statement.ts');
const { buildEvidencePackage } = await load('lib/evidence/packager.ts');
const { producerProfileOfRun } = await load('lib/evidence/trace.ts');
const { chooserFromTrace } = await load('lib/flows/source-chooser.ts');
const { whereItWentFromPackage } = await load('lib/flows/where-it-went.ts');
const { applyProgressEvent } = await load('lib/answer-view/steps.ts');
const flowsRoute = await load('app/api/flows/route.ts');
const consentRoute = await load('app/api/sources/consent/route.ts');
const compareStreamRoute = await load('app/api/compare-stream/route.ts');
const notebookRoute = await load('app/api/query-notebook/route.ts');
const Home = (await load('app/(marketing)/page.tsx')).default as ComponentType;
const QuerySurface = (await load('components/shared/QuerySurface.tsx')).default as ComponentType<Record<string, unknown>>;
const McpFlowDiagram = (await load('components/explore/McpFlowDiagram.tsx')).default as ComponentType;
const ProgressLog = (await load('components/ProgressLog.tsx')).default as ComponentType<Record<string, unknown>>;
const WhereItWent = (await load('components/answer-view/WhereItWent.tsx')).default as ComponentType<{ model: unknown }>;

// --- The words -----------------------------------------------------------------------------------------------------------

const BUNDLE = JSON.parse(fs.readFileSync(path.join(SRC, 'lib/flows/fixtures/civicaitools-v2.bundle.json'), 'utf8')) as { fields: Array<{ id: string; sentence: string }> };
const GUIDANCE = BUNDLE.fields.find((f) => f.id === 'trace.selectionSpan.requestModel')?.sentence ?? '';
/** A sentence of the guidance on the step's model, asserted to stand in it, its `{model}` filled. */
function said(template: string, model: string): string {
  assert.ok(GUIDANCE.includes(`'${template}'`), `the bundle does not say: ${template}`);
  return template.replace('{model}', model);
}
const STEP_MODEL = 'Claude Haiku 5.5';
const NARROWED = said('Narrowed the list of sources shown to the AI: {model}', STEP_MODEL);
const TRIED = said('Tried to narrow the list of sources shown to the AI, and did not: {model}', STEP_MODEL);
/** W507, the running answer's own ruled line. */
const W507 = (total: number) =>
  `${STEP_MODEL} narrowed the list to 25 of the ${total} sources this question could use, in a step before the AI answers. The AI can search for the others.`;
/** Any sentence on the step, in any of its words. */
const ANY_STEP_LINE = /[Nn]arrowed the list|[Tt]ried to narrow|Narrowing the list/;

// --- The model stand-in -----------------------------------------------------------------------------------------------------

type Outcome = 'narrowed' | 'request refused' | 'no source named';
const OUTCOMES: Outcome[] = ['narrowed', 'request refused', 'no source named'];
const model = {
  outcome: 'narrowed' as Outcome,
  requests: [] as Json[],
  /** Whether the AI's replies wait for `release`; a reply released once stays released. */
  held: false,
  gates: [] as Array<() => void>,
};
const systemOf = (body: Json): string => {
  const system = ((body.messages ?? []) as Array<{ role?: string; content?: unknown }>).find((m) => m.role === 'system');
  return typeof system?.content === 'string' ? system.content : '';
};
const isSelection = (body: Json) => systemOf(body).startsWith(selection.SELECTION_INSTRUCTIONS);
const promptAliases = (body: Json): string[] => [...systemOf(body).matchAll(/^- ([a-z0-9_]+):/gm)].map((match) => match[1]);
const QUESTION = 'How many permits were issued in 2025?';
const ANSWER = 'One figure was retrieved.';

/** A body whose text is written when the gate opens: the response has begun, and the reply has not arrived. */
function heldBody(text: string): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      if (model.held) await new Promise<void>((resolve) => { model.gates.push(resolve); });
      try {
        controller.enqueue(new TextEncoder().encode(text));
        controller.close();
      } catch { /* the reader has gone */ }
    },
  });
}
const usage = { prompt_tokens: 1200, completion_tokens: 80, total_tokens: 1280 };
const completion = (message: Json, finish = 'stop') => JSON.stringify({
  id: 'chatcmpl-w0', object: 'chat.completion', created: 1, model: 'fake/model', choices: [{ index: 0, message, finish_reason: finish }], usage,
});
async function answerModel(request: Request): Promise<Response> {
  const body = JSON.parse(await request.text()) as Json;
  model.requests.push(body);
  const json = { 'Content-Type': 'application/json' };
  if (isSelection(body)) {
    if (model.outcome === 'request refused') return new Response(JSON.stringify({ error: { message: 'fixture: refused' } }), { status: 400, headers: json });
    const content = model.outcome === 'narrowed' ? promptAliases(body).reverse().join('\n') : 'not_a_source_anywhere';
    return new Response(completion({ role: 'assistant', content }), { status: 200, headers: json });
  }
  if (body.stream === true) {
    const frame = (payload: Json) => `data: ${JSON.stringify({ id: 'chatcmpl-w0', object: 'chat.completion.chunk', created: 1, model: 'fake/model', ...payload })}\n\n`;
    const text = `${frame({ choices: [{ index: 0, delta: { content: ANSWER }, finish_reason: null }] })}${frame({ choices: [], usage })}data: [DONE]\n\n`;
    return new Response(heldBody(text), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  }
  // The first turn asks for a source of the list the AI was shown; the next answers.
  const loadTool = ((body.tools ?? []) as Array<{ function: { name: string; parameters?: { properties?: { alias?: { enum?: string[] } } } } }>).find((t) => t.function.name === 'load_source');
  const turns = ((body.messages ?? []) as Array<{ role?: string }>).filter((m) => m.role === 'assistant').length;
  const alias = loadTool?.function.parameters?.properties?.alias?.enum?.[0];
  const text = turns === 0 && alias !== undefined
    ? completion({ role: 'assistant', content: null, tool_calls: [{ id: 'call-load', type: 'function', function: { name: 'load_source', arguments: JSON.stringify({ alias }) } }] }, 'tool_calls')
    : completion({ role: 'assistant', content: ANSWER });
  return new Response(heldBody(text), { status: 200, headers: json });
}
/** The one reply being waited for, sent. */
function releaseOne(): void {
  const gate = model.gates.shift();
  assert.ok(gate, 'premise: a reply of the AI\'s is held');
  gate();
}
function releaseAll(): void {
  model.held = false;
  for (const gate of model.gates.splice(0)) gate();
}
/** The source server: it refuses the guidance a load asks for, so a load ends without data. */
async function answerMcp(request: Request): Promise<Response> {
  const msg = JSON.parse((await request.text()) || '{}') as { id?: unknown; method?: string };
  if (msg.id === undefined) return new Response(null, { status: 202 });
  const payload = msg.method === 'initialize'
    ? { result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'w0', version: '0' } } }
    : { error: { code: -32603, message: 'fixture: no guidance here' } };
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...payload }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

// --- The routes, behind the pages ----------------------------------------------------------------------------------------------

/** Every stream a route has answered with, as text, in order. */
const bodies: Array<Promise<string>> = [];
const kept = (post: (request: Request) => Promise<Response>) => async (request: Request) => {
  (globalThis as unknown as { __w0Run: number }).__w0Run = bodies.length + 1;
  const response = await post(request);
  if (!response.body) return response;
  const [toPage, toTest] = response.body.tee();
  bodies.push(new Response(toTest).text());
  return new Response(toPage, { status: response.status, headers: response.headers });
};
installFetch(ORIGIN, {
  '/v1/chat/completions': answerModel,
  '/mcp': answerMcp,
  '/api/models': () => new Response(JSON.stringify({ models: [{ id: SONNET, name: 'Claude Sonnet 5.5' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
  '/api/flows': () => flowsRoute.GET(),
  '/api/sources/consent': (request) => (consentRoute[request.method] as (r: Request) => Promise<Response>)(request),
  '/api/compare-stream': kept(compareStreamRoute.POST),
  '/api/query-notebook': kept(notebookRoute.POST),
});

const eventsOf = (body: string): Json[] => body.split('\n').filter((l) => l.startsWith('data: ')).flatMap((l) => {
  try { return [JSON.parse(l.slice('data: '.length)) as Json]; } catch { return []; }
});
function traceIn(events: Json[], label: string): Json {
  const trace = (events.find((e) => e.type === 'trace')?.data ?? events.find((e) => e.type === 'publish_inputs')?.trace) as Json | undefined;
  assert.ok(trace, `${label}: premise, the route sent its trace: ${JSON.stringify(events).slice(0, 600)}`);
  return trace;
}

// --- Reading ---------------------------------------------------------------------------------------------------------------------

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Wait until `ready`, or fail saying what the page reads. */
async function until(surface: Surface, what: string, ready: () => boolean): Promise<void> {
  for (let waited = 0; waited < 20_000; waited += 20) {
    await surface.settle();
    if (ready()) return;
    await wait(20);
  }
  assert.fail(`${what} did not happen; the page reads: ${surface.text().slice(0, 1500)}`);
}
const parts = (surface: Surface, name: string): HostElement[] => surface.elements().filter((el) => el.props['data-part'] === name);
const whereItWentText = (surface: Surface): string => parts(surface, 'where-it-went').map((el) => textOf(el)).join(' ');
const count = (text: string, sentence: string) => text.split(sentence).length - 1;

/** The section "Where this question went" of the record the real packager writes from a run's trace. */
async function recordPage(trace: Json): Promise<string> {
  // The publish route names a chat run's profile this way.
  const producerProfile = producerProfileOfRun(trace);
  const { pkg } = buildEvidencePackage({
    producerProfile, trace, prompt: QUESTION, output: ANSWER, toolCalls: [], model: SONNET, tokenUsage: {}, promptVisibility: 'full_text', title: 'T', summary: 'S', captureMethod: 'chat-flow-stream',
  });
  assert.equal(pkg.producerProfile, 'ai-assisted-analysis/civicaitools-v2', 'premise: the record is a v2 record');
  const section = await mount(h(WhereItWent, { model: whereItWentFromPackage(pkg, null) }));
  const text = section.text();
  section.unmount();
  return text;
}
/** The same section as a finished answer shows it, its chooser read from the run's trace. */
async function finishedSection(trace: Json, events: Json[]): Promise<string> {
  const flows = events.map((e) => e.flows ?? (e.data as Json | undefined)?.flows).find((f) => f !== undefined && f !== null) as Json | undefined;
  assert.ok(flows, 'premise: the run\'s end states where the question went');
  const section = await mount(h(WhereItWent, { model: { ...flows, chooser: chooserFromTrace(trace) } }));
  const text = section.text();
  section.unmount();
  return text;
}

const statement = await buildFlowsStatement();
async function allowEverySource(): Promise<void> {
  const written = await fetch('/api/sources/consent', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ states: Object.fromEntries(statement.sources.map((s: { sourceId: string }) => [s.sourceId, 'on'])), flowsVersion: statementHash(statement) }),
  });
  assert.equal(written.status, 200, 'premise: the consent was written');
}
function one(surface: Surface, what: string, pick: (el: HostElement) => boolean): HostElement {
  const found = surface.elements().filter(pick);
  assert.equal(found.length, 1, `expected one ${what}, found ${found.length}; the page reads: ${surface.text().slice(0, 500)}`);
  return found[0];
}

interface PageUnderTest { name: string; element: () => ReturnType<typeof h>; notebook?: true; explore?: true }
const PAGES: PageUnderTest[] = [
  { name: 'the home page (/api/compare-stream)', element: () => h(Home) },
  { name: '/ask in notebook mode (/api/query-notebook)', element: () => h(QuerySurface, { presentation: 'answer-first', defaultMode: 'notebook' }), notebook: true },
  { name: '/explore (/api/compare-stream)', element: () => h(McpFlowDiagram), explore: true },
];

interface Reading { waiting: string; stepping: string; finished: string; whereItWent: string; trace: Json; events: Json[]; selections: Json[] }
/** One question asked on a page, read twice while it runs and once when it has finished. */
async function ask(under: PageUnderTest, outcome: Outcome): Promise<Reading> {
  Object.assign(model, { outcome, held: true });
  model.requests.length = 0;
  model.gates.length = 0;
  if (under.notebook) {
    sessions.server = { user: { id: 'gh-fixture-account', dbId: '99999999-9999-4999-8999-999999999999' } };
    sessions.client = { status: 'authenticated', data: { user: { name: 'Fixture' } } };
  } else {
    sessions.server = null;
    sessions.client = { status: 'unauthenticated', data: null };
  }
  await allowEverySource();
  const page = await mount(under.element());
  try {
    if (under.explore) await page.click(page.button('Try your own'));
    const box = one(page, 'question box', (el) => el.type === 'textarea' && el.props['aria-label'] === 'Ask a question about open data');
    await page.type(box, QUESTION);
    const at = bodies.length;
    await page.submit(one(page, 'question form', (el) => el.type === 'form'));
    const loop = () => model.requests.filter((r) => ((r.tools ?? []) as unknown[]).length > 0).length;
    await until(page, 'the AI\'s first request', () => loop() === 1 && model.gates.length > 0);
    await wait(50);
    await page.settle();
    const waiting = page.text();
    // Every other request held (the home page's answer with no sources) stays held; the loop's first reply goes.
    const first = model.requests.findIndex((r) => ((r.tools ?? []) as unknown[]).length > 0);
    const heldBefore = model.requests.slice(0, first).filter((r) => !isSelection(r)).length;
    model.gates.unshift(...model.gates.splice(heldBefore, 1));
    releaseOne();
    await until(page, 'the AI\'s second request', () => loop() === 2);
    await wait(50);
    await page.settle();
    const stepping = page.text();
    releaseAll();
    const events = eventsOf(await bodies[at]);
    await until(page, 'the finished answer', () => (under.explore ? page.text().includes(ANSWER) : whereItWentText(page) !== ''));
    await wait(50);
    await page.settle();
    return { waiting, stepping, finished: page.text(), whereItWent: whereItWentText(page), trace: traceIn(events, `${under.name}, ${outcome}`), events, selections: model.requests.filter(isSelection) };
  } finally {
    releaseAll();
    page.unmount();
  }
}

const readings = new Map<string, Reading>();
for (const under of PAGES) {
  for (const outcome of OUTCOMES) readings.set(`${under.name}, ${outcome}`, await ask(under, outcome));
}
const readingOf = (under: PageUnderTest, outcome: Outcome) => readings.get(`${under.name}, ${outcome}`)!;

interface Span { name: string; attributes: Array<{ key: string; value: { stringValue?: string } }> }
const selectionSpan = (trace: Json) => (trace as { resourceSpans: Array<{ scopeSpans: Array<{ spans: Span[] }> }> }).resourceSpans[0].scopeSpans[0].spans.filter((s) => s.name === 'source_selection');
const outcomeOf = (span: Span) => span.attributes.find((a) => a.key === 'selection.outcome')?.value.stringValue;

after(() => {
  inventory.setInventoryForTests(null);
  _resetModelCatalogForTests();
});

// --- The three outcomes ------------------------------------------------------------------------------------------------------------

for (const under of PAGES) {
  for (const outcome of OUTCOMES) {
    const narrowed = outcome === 'narrowed';
    const r = readingOf(under, outcome);

    test(`premise, ${under.name}, ${outcome}: one selection request, and its span states the outcome`, () => {
      assert.equal(r.selections.length, 1);
      assert.equal(r.selections[0].model, 'fixture-endpoint-claude-haiku-5.5', 'Claude Haiku 5.5 makes the step');
      const spans = selectionSpan(r.trace);
      assert.equal(spans.length, 1);
      assert.equal(outcomeOf(spans[0]), narrowed ? 'selected' : 'failed');
    });

    test(`a running answer, ${under.name}, ${outcome}: names the step's model and its outcome, before the AI replies and once it has asked for a source`, () => {
      const line = narrowed ? W507(promptAliases(r.selections[0]).length) : TRIED;
      for (const [when, text] of [['before the AI replies', r.waiting], ['once the AI has asked for a source', r.stepping]] as const) {
        assert.equal(count(text, line), 1, `${when}: "${line}" once; the page reads: ${text.slice(0, 1500)}`);
        assert.equal(ANY_STEP_LINE.test(text.replace(line, '')), false, `${when}: no other line on the step: ${text.slice(0, 1500)}`);
      }
    });

    // /explore shows a run and no "Where this question went".
    if (under.explore) continue;

    test(`a finished answer, ${under.name}, ${outcome}: "Where this question went" names the step's model and its outcome`, () => {
      assert.equal(count(r.whereItWent, narrowed ? NARROWED : TRIED), 1, `the section reads: ${r.whereItWent.slice(0, 1500)}`);
      assert.equal(r.whereItWent.includes(narrowed ? 'Tried to narrow' : NARROWED), false, 'the other outcome\'s sentence');
    });

    test(`a record page, ${under.name}, ${outcome}: "Where this question went" names the step's model and its outcome`, async () => {
      const text = await recordPage(r.trace);
      assert.equal(count(text, narrowed ? NARROWED : TRIED), 1, `the section reads: ${text.slice(0, 1500)}`);
      assert.equal(text.includes(narrowed ? 'Tried to narrow' : NARROWED), false, 'the other outcome\'s sentence');
    });
  }
}

// --- The runs with no step -------------------------------------------------------------------------------------------------------------

const FILE = JSON.parse(fs.readFileSync(path.join(SRC, '..', inventory.INVENTORY_FILE.path), 'utf8')) as { entries: Array<{ sourceId: string }> };
const { readMcpEnvFromProcess } = await load('lib/mcp/registry.ts');
const OFFERED: string[] = inventory.loadedInventory().router.offeredSkillSources(readMcpEnvFromProcess());

interface NoStep { why: string; model: string; admit?: string[]; picks?: string[]; catalog?: string }
const NO_STEP: NoStep[] = [
  { why: '25 sources', model: SONNET, admit: OFFERED.slice(0, selection.SELECTION_CAP) },
  { why: 'a reader\'s picks', model: SONNET, picks: OFFERED.slice(0, 2) },
  { why: 'a model the switch does not name', model: UNNAMED },
  { why: 'a selector this instance does not serve', model: SONNET, catalog: catalogOf(SONNET, UNNAMED) },
];

async function drive(route: 'compare-stream' | 'query-notebook', run: Omit<NoStep, 'why'>): Promise<{ events: Json[]; selections: number }> {
  Object.assign(model, { outcome: 'narrowed', held: false });
  model.requests.length = 0;
  inventory.setInventoryForTests(run.admit ? { document: FILE, admit: run.admit } : null);
  process.env.MODEL_CATALOG = run.catalog ?? CATALOG;
  _resetModelCatalogForTests();
  sessions.server = route === 'query-notebook' ? { user: { id: 'fixture-account' } } : null;
  try {
    const request = new Request(`http://localhost/api/${route}`, {
      method: 'POST', headers: { cookie: consentCookieForTests() },
      body: JSON.stringify({ query: QUESTION, model: run.model, ...(route === 'compare-stream' ? { mcpOnly: true } : {}), ...(run.picks ? { picks: run.picks } : {}) }),
    });
    const at = bodies.length;
    await kept(route === 'compare-stream' ? compareStreamRoute.POST : notebookRoute.POST)(request);
    return { events: eventsOf(await bodies[at]), selections: model.requests.filter(isSelection).length };
  } finally {
    inventory.setInventoryForTests(null);
    process.env.MODEL_CATALOG = CATALOG;
    _resetModelCatalogForTests();
    sessions.server = null;
  }
}

/** A running answer's steps, from the events a route sent. */
async function runningSteps(events: Json[]): Promise<string> {
  const log = events.filter((e) => (e.type === 'progress' && e.panel === 'withMcp') || e.type === 'phase_a_progress')
    .reduce((steps, event) => applyProgressEvent(steps, event, 0), { progressLog: [], progressGroups: [] }) as { progressLog: Array<{ iteration?: number }>; progressGroups: unknown[] };
  const rows = await mount(h(ProgressLog, { groups: log.progressGroups, standaloneEntries: log.progressLog.filter((e) => !e.iteration), variant: 'with-mcp', isActive: true, isComplete: false }));
  const text = rows.text();
  rows.unmount();
  return text;
}

for (const route of ['compare-stream', 'query-notebook'] as const) {
  test(`the control, ${route}: over 25 sources, on a model with a selector, the same reading finds the step's line`, async () => {
    assert.ok(OFFERED.length > selection.SELECTION_CAP, `premise: ${OFFERED.length} sources offered`);
    const { events, selections } = await drive(route, { model: SONNET });
    assert.equal(selections, 1);
    assert.match(await runningSteps(events), ANY_STEP_LINE);
    assert.ok((await finishedSection(traceIn(events, route), events)).includes(NARROWED));
  });

  for (const { why, ...run } of NO_STEP) {
    test(`no step, ${route}, ${why}: no selection request, and no line on a step in the running answer, the finished answer or the record`, async () => {
      const { events, selections } = await drive(route, run);
      assert.equal(selections, 0, 'no selection request');
      const trace = traceIn(events, `${route}, ${why}`);
      assert.equal(selectionSpan(trace).length, 0, 'no selection span');
      assert.equal(events.some((e) => e.phase === 'source_selection'), false, 'no first-step event');
      const running = await runningSteps(events);
      assert.ok(running.length > 0, 'premise: the run shows its steps');
      assert.doesNotMatch(running, ANY_STEP_LINE);
      // "No first step narrowing it" is the guidance's phrase for a list no step made (`listedBy: 'shortlist'`).
      for (const text of [await finishedSection(trace, events), await recordPage(trace)]) assert.doesNotMatch(text, ANY_STEP_LINE);
    });
  }
}
