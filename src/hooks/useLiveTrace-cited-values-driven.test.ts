// CV3c2 (Sprint CV-1, website #837; contract §16.2 item 3, the seat's Q-A = A2): `/explore`'s held line carries the
// annotation its run earned. `/explore` draws its steps with the same `ProgressLog` the comparison does, through
// `LiveResponsePanel` and `McpResponseDisplay`, but its steps are folded by its own hook, `useLiveTrace`, not by the
// comparison's `applyProgressEvent`. The streaming route sends `citedValuesRead` on the held progress event
// (`cited-values-routes-driven.test.ts` drives `/api/compare-stream` with `/explore`'s body and pins it); this suite
// asks whether the field survives `/explore`'s hook to the drawn line.
//
// WHAT IS DRIVEN. The real hook, `useLiveTrace`: a probe calls it, starts a run on click, and renders the real
// `LiveResponsePanel` with the props `McpFlowDiagram` passes it (`McpFlowDiagram.tsx:500-512`), on R6's surface harness.
// The run's stream is a `ReadableStream` behind the harness's `fetch`, held open while the steps are read, so the panel
// is in its running state and draws `ProgressLog`'s active view; the hook parses it with the real `connectSSE`. The page
// component itself is not mounted: its pass-through of `liveTrace.progressLog` is read, not driven.
//
// SHAPED TO FAIL. Before CV3c2 the hook builds each entry from positional parameters with no slot for the field, so every
// held line carries the base's annotation: the `true` case fails at the drawn line and at the entry, and the `false` case
// fails at the entry (it carries no `citedValuesRead`). The field absent (the setting off: nothing is held, the base's
// line) is the control on both sides: the base's annotation, and no key on the entry.
//
// Run with: npm test

import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ComponentType } from 'react';
import { CONSENT_SURFACE_STUBS, SRC, h, installFetch, mount, registerSurfaceHooks, sessions, textOf, type Surface } from '../components/sources/surface-test-harness.ts';

registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS });
sessions.server = null;
sessions.client = { status: 'unauthenticated', data: null };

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
const LiveResponsePanel = (await load('components/explore/LiveResponsePanel.tsx')).default as ComponentType<Record<string, unknown>>;
const { getEducationalAnnotation } = await load('lib/streaming.ts');
const { citedWord } = (await load('lib/cited-values/words.ts')) as { citedWord: (id: string) => string };

/** B's annotation, as ruled (W25 = B); `words-fold.test.ts` pins `held.annotation` to these bytes. */
const HELD_ANNOTATION = 'The AI is writing its answer. This site then writes in the cited values.';
const HELD_LINE = citedWord('held.line');
const BASE_LINE = 'Generating final response...';
const BASE_ANNOTATION = getEducationalAnnotation('synthesize') as string;
const FIELD = 'citedValuesRead';

// --- The held stream -------------------------------------------------------------------------------------------------

interface Held { response: Response; push: (event: Json) => void; close: () => void }

function heldStream(): Held {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let closed = false;
  const body = new ReadableStream<Uint8Array>({ start(c) { controller = c; } });
  const encoder = new TextEncoder();
  return {
    response: new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }),
    push: (event) => { if (!closed) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`)); },
    close: () => { if (!closed) { closed = true; controller.close(); } },
  };
}

let streams: Held[] = [];
const mounted: Surface[] = [];
afterEach(() => {
  for (const stream of streams) stream.close();
  for (const page of mounted.splice(0)) page.unmount();
});

/** The hook, and `/explore`'s panel drawn from it as `McpFlowDiagram` draws it; the run's entries beside it. */
function Probe() {
  const live = useLiveTrace();
  return h('div', null,
    h('button', { type: 'button', onClick: () => live.start('How many complaints?', 'fixture/model', 'data.example.org') }, 'Start'),
    h('pre', { 'data-part': 'log' }, JSON.stringify(live.progressLog)),
    h('div', { 'data-part': 'panel' },
      h(LiveResponsePanel, {
        content: live.responseContent,
        elapsedMs: live.elapsedMs,
        iterationCount: live.currentIteration,
        isComplete: live.status === 'complete' || live.status === 'cancelled',
        isRunning: live.status === 'running',
        progressLog: live.progressLog,
        progressGroups: live.progressGroups,
        toolsCalled: live.toolsCalled,
        ...(live.citedValues !== undefined ? { citedValues: live.citedValues } : {}),
        queryText: 'How many complaints?',
      }),
    ),
  );
}

/** Runs `/explore`'s hook over a stream ending in `last`, held open; returns the panel's text and the run's entries. */
async function exploreView(last: Json): Promise<{ panel: string; log: Json[] }> {
  streams = [];
  installFetch(ORIGIN, {
    '/api/compare-stream': () => {
      const stream = heldStream();
      streams.push(stream);
      return stream.response;
    },
  });
  const page = await mount(h(Probe));
  mounted.push(page);
  await page.click(page.button('Start'));
  assert.equal(streams.length, 1, 'premise: the run started');
  const get = { type: 'query', dataset_id: 'cnt1-0001' };
  const events: Json[] = [
    { type: 'progress', message: 'Reading your question...', phase: 'analyze' },
    { type: 'progress', message: 'Querying cnt1-0001', phase: 'tool_start', iteration: 1, toolName: 'socrata__get_data', operationType: 'query', args: get },
    { type: 'progress', message: 'Querying cnt1-0001', phase: 'tool_complete', iteration: 1, toolName: 'socrata__get_data', operationType: 'query', duration_ms: 300 },
    { type: 'progress', message: 'Analyzing results and deciding next step...', phase: 'thinking', iteration: 1 },
    last,
  ];
  for (const event of events) streams[0].push({ ...event, panel: 'withMcp' });
  await new Promise((resolve) => setTimeout(resolve, 50));
  await page.settle();
  const part = (name: string) => textOf(page.elements().find((el) => el.props['data-part'] === name)!);
  return { panel: part('panel'), log: JSON.parse(part('log')) as Json[] };
}

const lineEntry = (log: Json[], message: string): Json => {
  const found = log.filter((e) => e.message === message && e.phase === 'synthesize');
  assert.equal(found.length, 1, `premise: one entry for "${message}" (${found.length}): ${JSON.stringify(log)}`);
  return found[0];
};

test('CV3c2 Q-A = A2 (red), /explore: a held event whose citing step read a value draws B\'s annotation under the held line', async () => {
  assert.notEqual(HELD_ANNOTATION, BASE_ANNOTATION, 'premise: the two annotations differ');
  const { panel, log } = await exploreView({ type: 'progress', message: HELD_LINE, phase: 'synthesize', [FIELD]: true });
  assert.ok(panel.includes(HELD_LINE), `premise: the held line is drawn: ${panel}`);
  assert.ok(panel.includes(HELD_ANNOTATION), `a value was read: B's annotation stands under the held line: ${panel}`);
  assert.ok(!panel.includes(BASE_ANNOTATION), 'and not the base\'s');
  assert.equal(lineEntry(log, HELD_LINE)[FIELD], true, 'the hook carries the field onto the held line\'s entry');
});

test('CV3c2 Q-A = A2 (red), /explore: a held event whose citing step read none draws the base\'s annotation, and its entry says so', async () => {
  const { panel, log } = await exploreView({ type: 'progress', message: HELD_LINE, phase: 'synthesize', [FIELD]: false });
  assert.ok(panel.includes(HELD_LINE), `premise: the held line is drawn: ${panel}`);
  assert.equal(lineEntry(log, HELD_LINE)[FIELD], false, 'the hook carries the field onto the held line\'s entry, false as sent');
  assert.ok(panel.includes(BASE_ANNOTATION), `no value was read: the base's annotation: ${panel}`);
  assert.ok(!panel.includes(HELD_ANNOTATION), 'B\'s annotation would name cited values the answer will not have');
});

test('CV3c2 control, /explore with the setting off: no field on the event, the base\'s line and annotation, no key on any entry', async () => {
  const { panel, log } = await exploreView({ type: 'progress', message: BASE_LINE, phase: 'synthesize' });
  assert.ok(panel.includes(BASE_LINE) && panel.includes(BASE_ANNOTATION), `the base's line and annotation: ${panel}`);
  assert.ok(!panel.includes(HELD_LINE) && !panel.includes(HELD_ANNOTATION), panel);
  assert.equal(lineEntry(log, BASE_LINE)[FIELD], undefined, 'premise: the base\'s line\'s entry');
  assert.equal(log.filter((e) => Object.hasOwn(e, FIELD)).length, 0, 'absent stays absent: no entry carries the key');
});
