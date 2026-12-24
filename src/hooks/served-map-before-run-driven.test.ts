// S6 B3, F2 (npstorey/civic-ai-tools#346; B3's cold read F2, the seat's 7871234922): every run path reads the sources map
// the picker's answer serves before the run's events render, and a failed read is read again at the next run.
//
// THE DEFECT. The map reached a browser only through the question box's picker read (`entries.ts`, from `QueryForm`) and
// the record page (`ServeSourceMap`). `/explore` runs the same in-loop `/api/compare-stream` through its own hook,
// `useLiveTrace`, and mounts neither, so its browser readers named a pack outside the eight from the static eight:
// `healthdata_gov__get_data` read as "Healthdata Gov" / "Calling healthdata_gov__get_data...". On `/ask` a failed picker
// read was not made again until the question box mounted again, and a run sent while the read was in flight did not
// wait for it.
//
// THE CHANGE (`entries.ts`, the three run hooks): each run path awaits `loadPickerEntries()` before it opens its stream.
// A read that answered is not made again; one in flight is awaited, not doubled; one that failed is made again.
//
// WHAT IS DRIVEN. The real hooks on R6's surface harness: `/explore`'s `useLiveTrace` (a probe drawing the real
// `LiveResponsePanel` as `McpFlowDiagram` does) and `/ask`'s `useStreamingComparison` and `useNotebookStream`, each
// started by a click. The picker's answer is the real route's (`/api/sources/picker`), served behind the harness's
// `fetch`; the run's stream is a held `ReadableStream`. The browser readers are read through their own exports at the
// moment the run's stream is requested, before any of its events can render, and again once they have.
//
// SHAPED TO FAIL. `healthdata-gov` is a pack only the file names, so every reader returns a different string before and
// after the map is served (the premise test pins both). The failed-read cases fail the first read and answer the second,
// so a path that never reads, or reads only once, stays on the static strings.
//
// BLIND SPOTS, stated. When the second read also fails, the run goes on over the static map (the run is not held for
// it). The page component `McpFlowDiagram` is not mounted: its call of `liveTrace.start` is read, not driven.
//
// Run with: npm test

import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ComponentType } from 'react';
import { CONSENT_SURFACE_STUBS, SRC, h, installFetch, mount, registerSurfaceHooks, sessions, textOf, type Surface } from '../components/sources/surface-test-harness.ts';

registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS });
sessions.server = null;
sessions.client = { status: 'unauthenticated', data: null };

for (const name of ['BOSTON_OPENCONTEXT_MCP_URL', 'CKAN_MCP_URL', 'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL']) delete process.env[name];
process.env.SOCRATA_MCP_URL = 'http://127.0.0.1:9/socrata/mcp';

const ORIGIN = 'https://site.fixture.example';
const target = { addEventListener() {}, removeEventListener() {} };
Object.assign(globalThis as Record<string, unknown>, {
  window: {
    ...target,
    location: { href: `${ORIGIN}/explore`, origin: ORIGIN, pathname: '/explore' },
    scrollTo() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
  },
  document: { ...target },
});

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Json = Record<string, unknown>;
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const { useLiveTrace } = await load('hooks/useLiveTrace.ts');
const { useStreamingComparison } = await load('hooks/useStreamingComparison.ts');
const { useNotebookStream } = await load('hooks/useNotebookStream.ts');
const LiveResponsePanel = (await load('components/explore/LiveResponsePanel.tsx')).default as ComponentType<Record<string, unknown>>;
const served = await load('lib/mcp/served-sources.ts');
const entries = await load('components/composer/picks/entries.ts');
const { displayNameForSource } = await load('lib/evidence/data-sources.ts');
const { formatToolProgress } = await load('lib/streaming.ts');
const { upstreamToolName } = await load('lib/mcp/operation-types.ts');
const { readerSourceName } = await load('lib/sources/source-name.ts');
const pickerRoute = await load('app/api/sources/picker/route.ts');

// The picker's answer, read from the real route over the loaded router; then the browser's state: no loaded router,
// which no browser module ever holds.
const ANSWER = await (await pickerRoute.GET()).text();
served.serveLoadedRouter(null);
const HEALTH = (JSON.parse(ANSWER) as { sourceMap: { sources: Array<{ sourceId: string; displayName: string }> } }).sourceMap.sources
  .find((source) => source.sourceId === 'healthdata-gov');

const TOOL = 'healthdata_gov__get_data';
const ARGS = { type: 'query', dataset_id: 'abcd-1234', query: 'SELECT count(*)' };
interface Readers { name: string; progress: string; upstream: string }
const readersNow = (): Readers => ({ name: displayNameForSource('healthdata-gov'), progress: formatToolProgress(TOOL, ARGS), upstream: upstreamToolName(TOOL) });
const STATIC: Readers = { name: 'Healthdata Gov', progress: `Calling ${TOOL}...`, upstream: TOOL };
const SERVED: Readers = { name: HEALTH ? readerSourceName(HEALTH) : '(no healthdata-gov in the picker\'s map)', progress: 'Querying dataset abcd-1234', upstream: 'get_data' };

const EVENTS: Json[] = [
  { type: 'progress', message: 'Loading the HealthData.gov source', phase: 'tool_start', iteration: 1, toolName: 'load_source', operationType: 'load_source', args: { alias: 'healthdata_gov' } },
  { type: 'progress', message: 'Loading the HealthData.gov source', phase: 'tool_complete', iteration: 1, toolName: 'load_source', operationType: 'load_source', duration_ms: 10 },
  { type: 'progress', message: 'Querying dataset abcd-1234', phase: 'tool_start', iteration: 2, toolName: TOOL, operationType: 'query', args: ARGS },
];

// --- The page: a picker answer that can fail, a held run stream, the readers read when the stream is requested ---------

interface Run { readers: Readers; push: () => void; close: () => void }
let runs: Run[] = [];
let sent: Array<{ method: string; path: string }> = [];
let pickerAnswers: Array<'ok' | 'fail' | Promise<'ok' | 'fail'>> = [];
const mounted: Surface[] = [];

function stream(): Response {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let closed = false;
  const body = new ReadableStream<Uint8Array>({ start(c) { controller = c; } });
  const encoder = new TextEncoder();
  runs.push({
    readers: readersNow(),
    push: () => { for (const event of EVENTS) if (!closed) controller.enqueue(encoder.encode(`data: ${JSON.stringify({ ...event, panel: 'withMcp' })}\n\n`)); },
    close: () => { if (!closed) { closed = true; controller.close(); } },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

async function picker(): Promise<Response> {
  const next = await (pickerAnswers.shift() ?? 'ok');
  return next === 'ok'
    ? new Response(ANSWER, { status: 200, headers: { 'Content-Type': 'application/json' } })
    : Response.json({ error: 'The source inventory could not be read.' }, { status: 503 });
}

beforeEach(() => {
  served.serveSourceMap(null);
  entries.resetPickerEntriesForTests();
  runs = [];
  pickerAnswers = [];
  const fetchLog = installFetch(ORIGIN, {
    '/api/sources/picker': picker,
    '/api/compare-stream': stream,
    '/api/query-notebook': stream,
  });
  sent = fetchLog.sent;
});
afterEach(() => {
  for (const run of runs) run.close();
  for (const page of mounted.splice(0)) page.unmount();
  served.serveSourceMap(null);
  entries.resetPickerEntriesForTests();
});

const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

/** `/explore`'s hook and panel, as `McpFlowDiagram` draws them. */
function Explore() {
  const live = useLiveTrace();
  return h('div', null,
    h('button', { type: 'button', onClick: () => live.start('How many?', 'fixture/model', '') }, 'Start'),
    h('div', { 'data-part': 'panel' },
      h(LiveResponsePanel, {
        content: live.responseContent, elapsedMs: live.elapsedMs, iterationCount: live.currentIteration,
        isComplete: live.status === 'complete' || live.status === 'cancelled', isRunning: live.status === 'running',
        progressLog: live.progressLog, progressGroups: live.progressGroups, toolsCalled: live.toolsCalled, queryText: 'How many?',
      }),
    ),
  );
}

/** `/ask`'s two run hooks, as `QuerySurface` starts them. */
function Ask() {
  const comparison = useStreamingComparison();
  const notebook = useNotebookStream();
  return h('div', null,
    h('button', { type: 'button', onClick: () => { void comparison.startComparison('How many?', 'fixture/model', '', { mcpOnly: true }); } }, 'Ask'),
    h('button', { type: 'button', onClick: () => { void notebook.start('How many?', 'fixture/model', ''); } }, 'Notebook'),
  );
}

async function page(component: () => unknown): Promise<Surface> {
  const surface = await mount(h(component as never));
  mounted.push(surface);
  return surface;
}

const paths = () => sent.map((request) => request.path);

test('premise: before the map is served the readers read the static eight; after, the file\'s name', () => {
  assert.ok(HEALTH, 'the picker\'s answer carries healthdata-gov');
  assert.equal(served.loadedRouterServed(), false, 'premise: the browser state holds no loaded router');
  assert.deepEqual(readersNow(), STATIC);
  served.serveSourceMap(JSON.parse(ANSWER).sourceMap);
  assert.deepEqual(readersNow(), SERVED);
  assert.notEqual(SERVED.name, STATIC.name);
});

test('F2 (red), /explore: the run reads the picker\'s map before its stream opens, so healthdata_gov__get_data reads "HealthData.gov (…)" and "Querying dataset …"', async () => {
  const surface = await page(Explore);
  await surface.click(surface.button('Start'));
  await tick();
  await surface.settle();
  assert.equal(runs.length, 1, `premise: the run started (requests: ${JSON.stringify(paths())})`);
  assert.deepEqual(runs[0].readers, SERVED, 'the readers when the run\'s stream was requested');
  assert.deepEqual(paths(), ['/api/sources/picker', '/api/compare-stream'], 'the picker read, then the run');
  runs[0].push();
  await tick();
  await surface.settle();
  const panel = textOf(surface.elements().find((el) => el.props['data-part'] === 'panel')!);
  assert.ok(panel.includes('Querying dataset abcd-1234'), `premise: the run's events rendered: ${panel.slice(0, 300)}`);
  assert.deepEqual(readersNow(), SERVED, 'the readers once the events rendered');
});

test('F2 (red), /explore: a failed picker read is made again at the next run', async () => {
  pickerAnswers = ['fail', 'ok'];
  const surface = await page(Explore);
  await surface.click(surface.button('Start'));
  await tick();
  assert.equal(runs.length, 1, `premise: the run goes on when the read fails (requests: ${JSON.stringify(paths())})`);
  assert.deepEqual(runs[0].readers, STATIC, 'premise: with the read failed, the static map');
  await surface.click(surface.button('Start'));
  await tick();
  assert.equal(runs.length, 2, `premise: the second run started (requests: ${JSON.stringify(paths())})`);
  assert.deepEqual(runs[1].readers, SERVED, 'the second run read the map before its stream opened');
  assert.deepEqual(paths(), ['/api/sources/picker', '/api/compare-stream', '/api/sources/picker', '/api/compare-stream']);
  await surface.click(surface.button('Start'));
  await tick();
  assert.deepEqual(paths().slice(4), ['/api/compare-stream'], 'a read that answered is not made again');
});

test('F2 (red), /ask: the question box\'s read failed; the comparison run makes it again before its stream opens', async () => {
  pickerAnswers = ['fail', 'ok'];
  // The question box's read at mount (`QueryForm`), which fails.
  await entries.loadPickerEntries();
  assert.equal(entries.getPickerEntries(), null, 'premise: the read failed');
  assert.deepEqual(readersNow(), STATIC);
  const surface = await page(Ask);
  await surface.click(surface.button('Ask'));
  await tick();
  assert.equal(runs.length, 1, `premise: the run started (requests: ${JSON.stringify(paths())})`);
  assert.deepEqual(runs[0].readers, SERVED, 'the readers when the run\'s stream was requested');
  assert.deepEqual(paths(), ['/api/sources/picker', '/api/sources/picker', '/api/compare-stream']);
});

test('F2 (red), /ask: a run sent while the question box\'s read is in flight waits for it, and does not read twice', async () => {
  let answer!: (value: 'ok') => void;
  pickerAnswers = [new Promise<'ok'>((resolve) => { answer = resolve; })];
  const atMount = entries.loadPickerEntries();
  const surface = await page(Ask);
  await surface.click(surface.button('Ask'));
  await tick();
  assert.deepEqual(paths(), ['/api/sources/picker'], 'the run\'s stream waits for the read in flight');
  answer('ok');
  await atMount;
  await tick();
  assert.equal(runs.length, 1, `premise: the run started (requests: ${JSON.stringify(paths())})`);
  assert.deepEqual(runs[0].readers, SERVED);
  assert.deepEqual(paths(), ['/api/sources/picker', '/api/compare-stream']);
});

test('F2 (red), /ask notebook: a failed read is made again before the notebook run\'s stream opens', async () => {
  pickerAnswers = ['fail', 'ok'];
  await entries.loadPickerEntries();
  assert.deepEqual(readersNow(), STATIC, 'premise: the read failed');
  const surface = await page(Ask);
  await surface.click(surface.button('Notebook'));
  await tick();
  assert.equal(runs.length, 1, `premise: the run started (requests: ${JSON.stringify(paths())})`);
  assert.deepEqual(runs[0].readers, SERVED);
  assert.deepEqual(paths(), ['/api/sources/picker', '/api/sources/picker', '/api/query-notebook']);
});
