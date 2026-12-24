// R9 P1, criterion 2 (#669 D2): the card outlives the hold.
//
// THE RULING. After the hold's end (`expiresAt`, 60 s) the card keeps its
// equal Allow and Not now for the entry's life (600 s from the pause's
// start, `entryExpiresAt` on the event), with words that say the run went on
// without the answer and that an answer now applies to the reader's next
// question. Allow then posts to the decision route, which answers 200 and
// moves the source On (measured at G0); the card says the choice applies to
// the next question, and the panel shows the source On. Not now says nothing
// has changed. At the entry's end, or on a 404, the buttons go and the card
// says the question is no longer waiting; a 409 says an answer was already
// given. The Sources panel's row renders the same card for the same life.
// The run's own "moved on" state (`isComplete` on the step) changes the
// card's words, never its buttons (the seat's note 4).
//
// WHAT IS DRIVEN. The real card and the real Sources panel on R6's surface
// harness, the bus in `useSourceConsent.ts`, and the REAL decision route
// (`POST` and `GET`) over the fake store of `decision-store-for-tests.ts`
// (stubbed in as `@vercel/kv`), on ONE fake clock: node:test's mocked
// `setTimeout` and `Date` drive the card's timers and the store's expiry
// alike, so "the entry's end" is the same instant on both sides. The entry is
// written as the pause writes it (`{ sourceId }`, `EX 600`). The consent is
// the session cookie, written through the real consent route, so Allow's
// move of the source is the route's own. The isComplete legs drive the home
// page (`ProgressLog`) and `/ask` in notebook mode (`AnswerView`'s step
// view) through their real hooks on a held stream.
//
// THE SHAPE THAT CAN FAIL. Every after-hold leg is read at a time between the
// hold's end and the entry's end, where today's card already shows no
// buttons; the entry's-end leg is read one millisecond either side of 600 s.
//
// UX-2 P4b: during the hold the buttons are "Allow", "Don't allow" and "Allow
// all data sources" (items 8, 9; ASK2 = B); after it, "Allow" and "Don't allow"
// only (ruled W2, relay 26: the run has moved on and the card no longer asks);
// the after-hold words are item 39's; "Don't allow" turns the source Off (D7 C).
//
// Run with: npm test

import { afterEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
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
  stateControl,
  textOf,
  type HostElement,
  type Surface,
} from '../sources/surface-test-harness.ts';
import { FAKE_VERCEL_KV_MODULE, FakeDecisionKv } from '../../lib/sources/decision-store-for-tests.ts';

registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS, '@vercel/kv': FAKE_VERCEL_KV_MODULE, './BpmnViewer': 'export default function BpmnViewer() { return null; }' });

for (const name of [
  'NYC_CHARTER_HOSTING', 'DATA_COMMONS_MCP_URL', 'DATA_COMMONS_API_KEY', 'MODEL_API_BASE_URL', 'VERCEL_ENV', 'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET', 'OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'NEXT_PUBLIC_ANALYTICS_SERVICE', 'NEXT_PUBLIC_ANALYTICS_ID',
  'APP_HOST', 'NEXTAUTH_URL', 'SITE_DEPLOYMENT_GUIDE_URL', 'NEXT_PUBLIC_CAPTURE_TRACES',
]) delete process.env[name];
process.env.SOCRATA_MCP_URL = 'https://socrata.fixture.example';
process.env.BOSTON_OPENCONTEXT_MCP_URL = 'https://boston.fixture.example/mcp';
process.env.EXECUTOR_DRIVER = 'vercel-sandbox';
process.env.SOURCE_ROUTING = 'in-loop';
process.env.RATE_LIMIT_SECRET = 'fixture';
process.env.KV_REST_API_URL = 'https://kv.fixture.example';
process.env.KV_REST_API_TOKEN = 'fixture-kv-token';

const kv = new FakeDecisionKv();
(globalThis as unknown as { __w2DecisionKv: FakeDecisionKv }).__w2DecisionKv = kv;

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
  document: { ...target, querySelectorAll: () => [] },
});

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Json = Record<string, unknown>;
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
// E8 (S6 B3): the subject is the row card after a hold, whose buttons are the at-or-below-12 branch; not the count.
(await load('lib/mcp/inventory-test-helpers.ts')).admitTheEight();

const Card = (await load('components/answer-view/ConsentStep.tsx')).default as ComponentType<Json>;
const SourcesPanel = (await load('components/sources/SourcesPanel.tsx')).default as ComponentType;
const Home = (await load('app/(marketing)/page.tsx')).default as ComponentType;
const QuerySurface = (await load('components/shared/QuerySurface.tsx')).default as ComponentType<Record<string, unknown>>;
const bus = await load('components/sources/useSourceConsent.ts');
const flowsRoute = await load('app/api/flows/route.ts');
const consentRoute = await load('app/api/sources/consent/route.ts');
const decisionRoute = await load('app/api/sources/consent/decision/route.ts');
const { buildFlowsStatement, statementHash } = await load('lib/flows/statement.ts');

// --- The words, as the card must render them (as ruled after the research check) ----------

const ENDED = 'The question went on without your answer, so it did not use this source.';
const STILL = 'You can still answer for later questions.';
// UX-2 P4b (item 39 under D7 C): the after-hold choices and the decline's outcome.
// Moved by S4 W2b (npstorey/civic-ai-tools#335; OUTCOME_LINES A, POINTER (b)): S154, S156 and S157; the pointer now
// follows S156, and S157 when the setting moved.
const AFTER_CHOICES = "Enable: it is enabled for later questions. Don't enable: it is disabled for later questions.";
const ALLOWED_AFTER = 'You chose Enable. It is enabled for later questions.';
const DECLINED_AFTER = "You chose Don't enable. It is disabled for later questions.";
const POINTER = 'You can change this in Data source settings.';
/** The pause's buttons (UX-2 P4b, items 8 and 9; ASK2 = B): the pair, then the lighter third. Moved by S4 W2b: S100, S96. */
const PAUSE_BUTTONS = ['Enable', "Don't enable", 'Enable all data sources'];
/**
 * After the hold's end, the pair only. Ruled W2 (relay 26): once the hold has ended the run has moved on and the card
 * no longer asks, so "Allow all data sources", which promises the question goes on without asking again, would promise
 * what it cannot do. The card offers item 39's two afterChoices only.
 */
const AFTER_HOLD_BUTTONS = ['Enable', "Don't enable"];
const GONE = 'This question is no longer waiting for an answer.';
const DECIDED = 'An answer was already given for this question.';
const WAIT = 'The question waits up to a minute for your answer.';

// --- The fixture -----------------------------------------------------------------------------

const T0 = Date.parse('2026-10-29T12:00:00.000Z');
const statement = await buildFlowsStatement();
const BOSTON = statement.sources.find((s: { sourceId: string }) => s.sourceId === 'boston-opencontext');
let run = 0;
/** A key per pause per test (the harness can leave subscriptions on the bus between tests). */
const nextKey = () => `af7e${String(++run).padStart(4, '0')}0123456789abcdef01234567`;
const iso = (t: number) => new Date(t).toISOString();
const pauseAt = (key: string, start: number) => ({ key, source: BOSTON, outbound: [], links: statement.links, expiresAt: iso(start + 60_000), entryExpiresAt: iso(start + 600_000), holds: true });

const mounted: Surface[] = [];
afterEach(() => {
  for (const page of mounted.splice(0)) page.unmount();
  mock.timers.reset();
});

function answers() {
  return installFetch(ORIGIN, {
    '/api/models': () => new Response(JSON.stringify({ models: [{ id: 'fixture/model', name: 'Fixture model' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    '/api/flows': () => flowsRoute.GET(),
    '/api/sources/consent/decision': (request: Request) => (decisionRoute[request.method] as (r: Request) => Promise<Response>)(request),
    '/api/sources/consent': (request: Request) => (consentRoute[request.method] as (r: Request) => Promise<Response>)(request),
    '/api/compare-stream': held,
    '/api/query-notebook': held,
  });
}

async function consentWith(states: Record<string, string>): Promise<void> {
  const written = await fetch('/api/sources/consent', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ states: Object.fromEntries(statement.sources.map((s: { sourceId: string }) => [s.sourceId, states[s.sourceId] ?? 'on'])), flowsVersion: statementHash(statement) }),
  });
  assert.equal(written.status, 200, 'premise: the consent was written');
}

const ANON = () => {
  sessions.server = null;
  sessions.client = { status: 'unauthenticated', data: null };
};

function* within(node: unknown): Generator<HostElement> {
  if (Array.isArray(node)) { for (const c of node) yield* within(c); return; }
  if (node === null || typeof node !== 'object' || !('props' in (node as object))) return;
  const el = node as HostElement;
  if (typeof el.type === 'string') yield el;
  yield* within((el.props as { children?: unknown }).children);
}

interface CardRead { inRow: boolean; text: string; outcome: string | null; buttons: HostElement[] }

/** Every consent card on the surface, with whether it sits in a Sources panel row. */
function cards(surface: Surface): CardRead[] {
  const rows = surface.elements().filter((el) => el.props['data-source'] !== undefined);
  const inRow = new Set<unknown>();
  for (const row of rows) for (const el of within(row)) inRow.add(el);
  return surface.elements().filter((el) => el.props['data-part'] === 'consent-step').map((el) => {
    const inner = [...within(el.props.children)];
    const outcome = inner.find((x) => x.props['data-part'] === 'consent-outcome');
    return { inRow: inRow.has(el), text: textOf(el), outcome: outcome ? textOf(outcome) : null, buttons: inner.filter((x) => x.type === 'button') };
  });
}
const summary = (surface: Surface) => JSON.stringify(cards(surface).map(({ inRow, outcome, buttons, text }) => ({ inRow, outcome, buttons: buttons.map((b) => textOf(b)), text: text.slice(0, 160) })));
function stepsCard(surface: Surface): CardRead {
  const found = cards(surface).filter((c) => !c.inRow);
  assert.equal(found.length, 1, `expected one card in the run's steps: ${summary(surface)}`);
  return found[0];
}
/** The short box's buttons (`ConsentPausePrompt`), on a page that mounts it. */
function promptLabels(surface: Surface): string[] {
  const prompts = surface.elements().filter((el) => el.props['data-part'] === 'consent-pause-prompt');
  assert.equal(prompts.length, 1, `expected one short box, found ${prompts.length}`);
  return [...within(prompts[0].props.children)].filter((x) => x.type === 'button').map((x) => textOf(x));
}
function rowCards(surface: Surface): CardRead[] {
  return cards(surface).filter((c) => c.inRow);
}
const labels = (c: CardRead) => c.buttons.map((b) => textOf(b));
function buttonOf(c: CardRead, label: string): HostElement {
  const found = c.buttons.find((b) => textOf(b) === label);
  assert.ok(found, `the card has no ${label}: ${c.text.slice(0, 300)}`);
  return found!;
}
function bostonState(surface: Surface): string | undefined {
  const row = surface.elements().find((el) => el.props['data-source'] === 'boston-opencontext');
  assert.ok(row, 'premise: the panel has no Boston row');
  // S4 W2a: the row's control is two buttons; its pressed one is the state (`ask-first` for neither).
  return stateControl(row!).shown;
}

/**
 * The fake clock at T0, the entry written as the pause writes it, the pause
 * reported to the bus, and the run's card beside the real Sources panel.
 */
async function pausedOnClock(): Promise<{ page: Surface; key: string; tick: (ms: number) => Promise<void> }> {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T0 });
  ANON();
  answers();
  await consentWith({ 'boston-opencontext': 'ask-first' });
  const key = nextKey();
  assert.equal(await kv.set(`consent-decision:${key}`, { sourceId: 'boston-opencontext' }, { ex: 600, nx: true }), 'OK', 'premise: the entry was written');
  const pause = pauseAt(key, T0);
  bus.reportConsentPause(pause);
  const page = await mount(h('div', null, h(Card, { pause }), h(SourcesPanel)));
  mounted.push(page);
  await page.settle();
  assert.equal(bostonState(page), 'ask-first', 'premise: Boston is Ask first');
  // UX-2 HG: during the hold the short box holds the answers (not mounted here), so the card in the steps offers none;
  // the Sources row's card keeps them (D4 A).
  assert.deepEqual(labels(stepsCard(page)), [], `premise: the card in the steps offers none during the hold: ${summary(page)}`);
  assert.deepEqual(rowCards(page).map(labels), [PAUSE_BUTTONS], `premise: the row's card offers the buttons during the hold: ${summary(page)}`);
  const tick = async (ms: number) => {
    mock.timers.tick(ms);
    await page.settle();
  };
  return { page, key, tick };
}

// --- After the hold, before the entry's end ---------------------------------------------------

test('criterion 2: after the hold\'s end the card says the run went on without the answer, keeps Enable and Don\'t enable, and the panel row renders the same card', async () => {
  const { page, tick } = await pausedOnClock();
  await tick(60_000);
  const card = stepsCard(page);
  assert.deepEqual(labels(card), AFTER_HOLD_BUTTONS, `the card after the hold's end: ${card.text}`);
  for (const sentence of [ENDED, STILL, AFTER_CHOICES]) assert.ok(card.text.includes(sentence), `the card after the hold lacks "${sentence}": ${card.text}`);
  assert.ok(!card.text.includes(WAIT), 'the card still says the question waits');
  assert.equal(card.outcome, null, `the card shows an outcome before any answer: ${card.outcome}`);
  const row = rowCards(page);
  assert.equal(row.length, 1, `the row shows ${row.length} cards after the hold's end: ${summary(page)}`);
  assert.deepEqual(labels(row[0]), AFTER_HOLD_BUTTONS, 'the row\'s card lost its buttons at the hold\'s end');
  for (const sentence of [ENDED, STILL, AFTER_CHOICES]) assert.ok(row[0].text.includes(sentence), `the row's card lacks "${sentence}"`);
  // The two buttons stay equal (fix round 1).
  assert.deepEqual(card.buttons[0].props.style, card.buttons[1].props.style, 'the two buttons are styled differently after the hold');
});

test('criterion 2: Enable after the hold posts to the decision route (200), the card says it applies to later questions, with the pointer, and the panel shows the source enabled', async () => {
  const { page, key, tick } = await pausedOnClock();
  await tick(60_000);
  await tick(240_000);
  await page.click(buttonOf(stepsCard(page), 'Enable'));
  await page.settle();
  const stored = JSON.parse(kv.entries.get(`consent-decision:${key}`)?.value ?? '{}') as Json;
  assert.equal(stored.decision, 'allow', 'the decision route did not save the answer');
  const card = stepsCard(page);
  // POINTER (b): the pointer follows S156.
  assert.equal(card.outcome, `${ALLOWED_AFTER} ${POINTER}`, `the card after Enable: ${card.text}`);
  assert.deepEqual(labels(card), [], 'the buttons stay after a decision');
  assert.equal(bostonState(page), 'on', 'the panel does not show the source enabled after Enable');
  const row = rowCards(page);
  assert.ok(row.every((c) => c.outcome === `${ALLOWED_AFTER} ${POINTER}` && c.buttons.length === 0), `the row's card after Enable: ${summary(page)}`);
});

// UX-2 P4b, criterion 5 (D7 C, L11): "Don't enable" after the hold turns the source Off, and says so (S157).
test('criterion 2 (UX-2 P4b criterion 5): Don\'t enable after the hold says it is disabled for later questions, with the pointer, and the source is disabled', async () => {
  const { page, key, tick } = await pausedOnClock();
  await tick(120_000);
  await page.click(buttonOf(stepsCard(page), "Don't enable"));
  await page.settle();
  const stored = JSON.parse(kv.entries.get(`consent-decision:${key}`)?.value ?? '{}') as Json;
  assert.equal(stored.decision, 'off', 'the decision route did not save the Off decline');
  assert.equal(stepsCard(page).outcome, `${DECLINED_AFTER} ${POINTER}`, `the card after Don't enable: ${stepsCard(page).text}`);
  assert.equal(bostonState(page), 'off', 'Don\'t allow did not turn the source Off');
});

// S4 W4-B (K8 = A): the card in the steps says it waits for its answer (`data-awaits-answer` on its root) while its
// buttons show after the hold, so a phone-width analytics notice stays aside until it is answered. WHAT MAKES IT ABLE TO
// FAIL: the attribute is read during the hold (the short box asks then, so the card's buttons are not shown), after
// the hold, after Enable and at the entry's end, so an attribute set always, or one that outlives the buttons, fails;
// the row's card never carries it.
const awaitsOn = (surface: Surface) => surface.elements()
  .filter((el) => el.props['data-part'] === 'consent-step')
  .map((el) => [el.props['data-consent-place'], el.props['data-awaits-answer'] !== undefined]);

test('K8 = A (red): the steps card carries data-awaits-answer only while its buttons wait for an answer after the hold', async () => {
  const { page, tick } = await pausedOnClock();
  assert.ok(!awaitsOn(page).some(([place, waits]) => place === 'steps' && waits), `during the hold the steps card says it waits: ${JSON.stringify(awaitsOn(page))}`);
  assert.ok(!awaitsOn(page).some(([place, waits]) => place === 'row' && waits), `the row's card says it waits: ${JSON.stringify(awaitsOn(page))}`);
  await tick(60_000);
  assert.deepEqual(labels(stepsCard(page)), AFTER_HOLD_BUTTONS, 'premise: the buttons show after the hold');
  assert.ok(awaitsOn(page).some(([place, waits]) => place === 'steps' && waits), `after the hold the steps card does not say it waits: ${JSON.stringify(awaitsOn(page))}`);
  await page.click(buttonOf(stepsCard(page), 'Enable'));
  await page.settle();
  assert.deepEqual(labels(stepsCard(page)), [], 'premise: the buttons go after Enable');
  assert.deepEqual(awaitsOn(page).filter(([, waits]) => waits), [], 'a card still says it waits after it was answered');
});

test('K8 = A (red): at the entry\'s end the steps card stops saying it waits', async () => {
  const { page, tick } = await pausedOnClock();
  await tick(599_999);
  assert.ok(awaitsOn(page).some(([place, waits]) => place === 'steps' && waits), 'premise: the card waits just before the entry\'s end');
  await tick(1);
  assert.deepEqual(awaitsOn(page).filter(([, waits]) => waits), [], 'a card still says it waits after its entry ended');
});

// --- The entry's end, a 404 and a 409 ----------------------------------------------------------

test('criterion 2: the buttons stay until the entry\'s end, 600 s from the pause\'s start; then they go, the card says the question is no longer waiting, and the row\'s card goes', async () => {
  const { page, key, tick } = await pausedOnClock();
  await tick(599_999);
  assert.deepEqual(labels(stepsCard(page)), AFTER_HOLD_BUTTONS, `the buttons went before the entry's end: ${stepsCard(page).text}`);
  assert.equal(rowCards(page).length, 1, `the row's card went before the entry's end: ${summary(page)}`);
  await tick(1);
  const card = stepsCard(page);
  assert.deepEqual(labels(card), [], `the buttons outlived the entry: ${card.text}`);
  assert.equal(card.outcome, GONE, `the card at the entry's end: ${card.text}`);
  assert.equal(rowCards(page).length, 0, `the row keeps a card after the entry's end: ${summary(page)}`);
  // The server agrees, on the same clock: the entry is gone.
  const late = await fetch('/api/sources/consent/decision', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, decision: 'allow' }) });
  assert.equal(late.status, 404, 'premise: the store still holds the entry at 600 s');
});

test('criterion 2: a 404 after the hold (the entry gone early) takes the buttons and says the question is no longer waiting', async () => {
  const { page, key, tick } = await pausedOnClock();
  await tick(90_000);
  kv.entries.delete(`consent-decision:${key}`);
  await page.click(buttonOf(stepsCard(page), 'Enable'));
  await page.settle();
  const card = stepsCard(page);
  assert.equal(card.outcome, GONE, `the card after a 404: ${card.text}`);
  assert.deepEqual(labels(card), []);
});

test('criterion 2: a 409 after the hold (answered elsewhere) says an answer was already given', async () => {
  const { page, key, tick } = await pausedOnClock();
  await tick(90_000);
  await kv.set(`consent-decision:${key}`, { sourceId: 'boston-opencontext', decision: 'not-now' }, { xx: true, keepTtl: true });
  await page.click(buttonOf(stepsCard(page), 'Enable'));
  await page.settle();
  const card = stepsCard(page);
  assert.equal(card.outcome, DECIDED, `the card after a 409: ${card.text}`);
  assert.deepEqual(labels(card), []);
});

// --- The row shows the latest pause about its source -----------------------------------------------

test('criterion 2, the row: an earlier question\'s pause, unanswered and alive, never comes back in the row once a later pause about the same source is answered', async () => {
  const { page, tick } = await pausedOnClock();
  await tick(60_000);
  assert.equal(rowCards(page).length, 1, 'premise: the row shows the earlier pause after its hold');
  // A later question pauses on the same source; the reader answers it in the row while the run waits.
  const key = nextKey();
  assert.equal(await kv.set(`consent-decision:${key}`, { sourceId: 'boston-opencontext' }, { ex: 600, nx: true }), 'OK', 'premise: the entry was written');
  bus.reportConsentPause(pauseAt(key, Date.now()));
  await page.settle();
  const row = rowCards(page);
  assert.equal(row.length, 1, `the row shows ${row.length} cards: ${summary(page)}`);
  assert.ok(row[0].text.includes(WAIT), `the row does not show the later pause: ${row[0].text}`);
  await page.click(buttonOf(row[0], 'Enable'));
  await page.settle();
  bus.reportConsentPause(null);
  await page.settle();
  assert.equal(rowCards(page).length, 0, `the row brought back the earlier pause after the later one was answered: ${summary(page)}`);
});

// --- The run's moved-on state never hides the buttons (note 4) -----------------------------------

interface Held { response: Response; push: (event: Json) => void; close: () => void }
let streams: Held[] = [];
function held(): Response {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let closed = false;
  const body = new ReadableStream<Uint8Array>({ start(c) { controller = c; } });
  const enc = new TextEncoder();
  const stream: Held = {
    response: new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }),
    push: (event) => { if (!closed) controller.enqueue(enc.encode(`data: ${JSON.stringify(event)}\n\n`)); },
    close: () => { if (!closed) { closed = true; controller.close(); } },
  };
  streams.push(stream);
  return stream.response;
}
afterEach(() => {
  for (const s of streams.splice(0)) s.close();
});

async function ask(page: Surface): Promise<void> {
  const box = page.elements().find((el) => el.type === 'textarea' && el.props['aria-label'] === 'Ask a question about open data');
  assert.ok(box, 'premise: no question box');
  await page.type(box!, 'How many service requests did Boston record in 2025?');
  await page.submit(page.elements().find((el) => el.type === 'form' && page.elements().some((x) => x.type === 'textarea'))!);
}
const settle = async (page: Surface) => {
  await new Promise((resolve) => setTimeout(resolve, 50));
  await page.settle();
};

test('note 4, ProgressLog (the home page): the run moves on and completes with the question unanswered; the card in the steps changes its words and keeps both buttons', async () => {
  ANON();
  streams = [];
  answers();
  await consentWith({ 'boston-opencontext': 'ask-first' });
  const page = await mount(h(Home));
  mounted.push(page);
  await ask(page);
  const stream = streams[0];
  assert.ok(stream, 'premise: the page started a run');
  const pause = pauseAt(nextKey(), Date.now());
  stream.push({ type: 'progress', panel: 'withMcp', message: 'Loading the Boston OpenContext source', phase: 'tool_start', iteration: 1, args: { alias: 'boston_opencontext' }, toolName: 'load_source', operationType: 'load_source' });
  stream.push({ type: 'progress', panel: 'withMcp', message: 'Waiting for your answer about Boston OpenContext, which is set to Ask first', phase: 'consent_pause', pause });
  await settle(page);
  // UX-2 HG: during the hold the short box holds the answers, and the card in the steps none.
  assert.deepEqual(labels(stepsCard(page)), [], `premise: the card in the steps offers none during the hold: ${summary(page)}`);
  assert.deepEqual(promptLabels(page), PAUSE_BUTTONS, `premise: the short box offers the buttons during the hold: ${summary(page)}`);
  stream.push({ type: 'progress', panel: 'withMcp', message: 'Loaded the Boston OpenContext source', phase: 'tool_complete', iteration: 1, duration_ms: 60_000, toolName: 'load_source', operationType: 'load_source' });
  stream.push({ type: 'complete', panel: 'withMcp', data: { content: 'An answer.', duration_ms: 1, tools_called: [] } });
  stream.push({ type: 'complete', panel: 'withoutMcp', data: { content: 'An answer.', duration_ms: 1 } });
  stream.close();
  await settle(page);
  const card = stepsCard(page);
  assert.deepEqual(labels(card), AFTER_HOLD_BUTTONS, `the card in the steps lost its buttons when the run moved on: ${card.text}`);
  assert.ok(card.text.includes(ENDED) && card.text.includes(STILL), `the card after the run moved on: ${card.text}`);
});

test('note 4, AnswerView (/ask, notebook mode): the run moves on with the question unanswered; the card in the step view changes its words and keeps both buttons', async () => {
  sessions.server = { user: { id: 'gh-fixture-account', dbId: '99999999-9999-4999-8999-999999999999' } };
  sessions.client = { status: 'authenticated', data: { user: { name: 'Fixture' } } };
  sessions.rows.clear();
  streams = [];
  answers();
  await consentWith({ 'boston-opencontext': 'ask-first' });
  const page = await mount(h(QuerySurface, { presentation: 'answer-first', defaultMode: 'notebook' }));
  mounted.push(page);
  await ask(page);
  const stream = streams[0];
  assert.ok(stream, 'premise: the page started a run');
  const pause = pauseAt(nextKey(), Date.now());
  stream.push({ type: 'phase', name: 'A', message: 'Discovering datasets…' });
  stream.push({ type: 'phase_a_progress', message: 'Loading the Boston OpenContext source', phase: 'tool_start', iteration: 1, args: { alias: 'boston_opencontext' }, toolName: 'load_source', operationType: 'load_source' });
  stream.push({ type: 'phase_a_progress', message: 'Waiting for your answer about Boston OpenContext, which is set to Ask first', phase: 'consent_pause', pause });
  await settle(page);
  // UX-2 HG: during the hold the short box holds the answers, and the card in the steps none.
  assert.deepEqual(labels(stepsCard(page)), [], `premise: the card in the steps offers none during the hold: ${summary(page)}`);
  assert.deepEqual(promptLabels(page), PAUSE_BUTTONS, `premise: the short box offers the buttons during the hold: ${summary(page)}`);
  // The run goes on (its step view stays: the notebook has not arrived, #667 is not this test's).
  stream.push({ type: 'phase_a_progress', message: 'Loaded the Boston OpenContext source', phase: 'tool_complete', iteration: 1, duration_ms: 60_000, toolName: 'load_source', operationType: 'load_source' });
  stream.push({ type: 'phase_a_progress', message: 'Searching for datasets about service requests', phase: 'tool_start', iteration: 2, args: { query: 'service requests' }, toolName: 'search', operationType: 'search' });
  await settle(page);
  const card = stepsCard(page);
  assert.deepEqual(labels(card), AFTER_HOLD_BUTTONS, `the card in the step view lost its buttons when the run moved on: ${card.text}`);
  assert.ok(card.text.includes(ENDED) && card.text.includes(STILL), `the card after the run moved on: ${card.text}`);
});
