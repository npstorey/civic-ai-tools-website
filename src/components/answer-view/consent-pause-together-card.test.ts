// S6 B2 (npstorey/civic-ai-tools#346; website contract r1 §4, B2-3): the one card, card 3 = A with "Enable these / Don't
// enable these" — W301 to W306, W311 and W314 to W317, with today's wait line and pointers (T301 to T303).
//
// WHAT IS DRIVEN. The real compact prompt (`ConsentPausePrompt`) and the real step card, on R6's surface harness,
// through the bus in `useSourceConsent.ts` and the REAL `/api/flows`, `/api/sources/consent` and decision handlers over
// the fake decision store, on node:test's mocked clock, at production's seven sources. The pause is the one card's: its
// payload carries `together` and its entry `members`, as `createConsentPause` writes them for a run whose list a rule
// shortened (driven in `src/lib/model-loop/consent-pause-together.test.ts`).
//
// THE SHAPES THAT CAN FAIL. Five members of a listed twelve, so the counts read "five of the twelve", as the words file
// writes them; two configured sources are not members, so a write that moved every source, or the asking source alone,
// is seen in the cookie read back after the click. The one-member form is driven beside it.
//
// RED AT THE BASE: the card reads the asking source's own pause — "The AI has asked to use Socrata…", Enable, Don't
// enable and "Enable all data sources" — and no answer moves more than that one source.
//
// Run with: npm test

import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { type ComponentType } from 'react';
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
import { FAKE_VERCEL_KV_MODULE, FakeDecisionKv } from '../../lib/sources/decision-store-for-tests.ts';

registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS, '@vercel/kv': FAKE_VERCEL_KV_MODULE });

for (const name of [
  'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'NYS_LEGISLATION_API_KEY', 'DATA_COMMONS_MCP_URL',
  'DATA_COMMONS_API_KEY', 'BOSTON_OPENCONTEXT_MCP_URL', 'CKAN_MCP_URL', 'MODEL_API_BASE_URL', 'VERCEL_ENV', 'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET', 'OIDC_ISSUER', 'NEXT_PUBLIC_ANALYTICS_SERVICE', 'NEXT_PUBLIC_ANALYTICS_ID',
  'APP_HOST', 'NEXTAUTH_URL', 'SITE_DEPLOYMENT_GUIDE_URL', 'NEXT_PUBLIC_CAPTURE_TRACES', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL',
  'DATABASE_URL',
]) delete process.env[name];
// Production's seven (as the W2b suite configures them).
process.env.SOCRATA_MCP_URL = 'https://socrata.fixture.example';
process.env.DATA_COMMONS_MCP_URL = 'https://dc.fixture.example/mcp';
process.env.NYC_CHARTER_HOSTING = 'sandbox';
process.env.NYC_CHECKBOOK_HOSTING = 'sandbox';
process.env.NYS_LEGISLATION_HOSTING = 'sandbox';
process.env.NYS_LEGISLATION_API_KEY = 'fixture-key';
process.env.CKAN_MCP_URL = 'https://ckan.fixture.example/mcp';
process.env.SOURCE_ROUTING = 'in-loop';
process.env.KV_REST_API_URL = 'https://kv.fixture.example';
process.env.KV_REST_API_TOKEN = 'fixture-kv';
process.env.EXECUTOR_DRIVER = 'none';
process.env.RATE_LIMIT_SECRET = 'fixture';
const kv = new FakeDecisionKv();
(globalThis as unknown as { __w2DecisionKv: FakeDecisionKv }).__w2DecisionKv = kv;

const ORIGIN = 'https://site.fixture.example';
const target = { addEventListener() {}, removeEventListener() {} };
Object.assign(globalThis as Record<string, unknown>, {
  window: {
    ...target,
    location: { href: `${ORIGIN}/`, origin: ORIGIN, pathname: '/', search: '' },
    scrollTo() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
  },
  document: { ...target, querySelectorAll: () => [], querySelector: () => null },
});

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Json = Record<string, unknown>;
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;

const stepModule = await load('components/answer-view/ConsentStep.tsx');
const Card = stepModule.default as ComponentType<Json>;
const Prompt = stepModule.ConsentPausePrompt as ComponentType;
const bus = await load('components/sources/useSourceConsent.ts');
const flowsRoute = await load('app/api/flows/route.ts');
const consentRoute = await load('app/api/sources/consent/route.ts');
const decisionRoute = await load('app/api/sources/consent/decision/route.ts');
const flows = await load('lib/flows/statement.ts');
const consent = await load('lib/sources/consent.ts');
const sourceName = await load('lib/sources/source-name.ts');
const decisionLib = await load('lib/sources/decision.ts');
const registry = await load('lib/mcp/registry.ts');

// --- The ruled words (B0b's words file, card 3 = A), byte for byte -----------------------------------------------------

const W = {
  W301: 'Five of the twelve sources for this question are not answered yet. Nothing has been sent to them.',
  W302: "Enable these sends them the AI's searches, now and for later questions. Don't enable these sends them nothing and disables them.",
  W303: 'Enable these five',
  W304: "Don't enable these five",
  W305: 'You chose Enable these five. They are enabled now.',
  W306: "You chose Don't enable these five. They are disabled now, and nothing is sent to them.",
  W311: 'You did not answer in time, so these five were not used for this question. Nothing was sent to them. They are still not answered.',
  W314: 'The site asked about five of the twelve sources for this question.',
  W315: 'One of the twelve sources for this question is not answered yet. Nothing has been sent to it.',
  W316: 'The site asked about one of the twelve sources for this question.',
  W317: 'You did not answer in time, so it was not used for this question. Nothing was sent to it. It is still not answered.',
  T301: 'The question waits up to a minute for your answer.',
  T302: 'You can change this in Data source settings at any time.',
  T303: 'You can change this in Data source settings.',
};
const PAIR = ['Enable', "Don't enable"];
const ALL = 'Enable all data sources';

const FIVE = ['socrata', 'data-commons', 'nyc-charter', 'nyc-checkbook', 'nys-legislation'];
const LISTED = 12;
const T0 = Date.parse('2026-12-18T12:00:00.000Z');

const mounted: Surface[] = [];
beforeEach(() => {
  flows.setFlowsSourceInputsForTests(null);
  sessions.server = null;
  sessions.client = { status: 'unauthenticated', data: null };
  sessions.rows.clear();
});
afterEach(() => {
  for (const page of mounted.splice(0)) page.unmount();
  mock.timers.reset();
});

type Net = ReturnType<typeof installFetch>;
let run = 0;
const nextKey = () => `b2c3${String(++run).padStart(4, '0')}0123456789abcdef01234567`;
const iso = (t: number) => new Date(t).toISOString();

interface Paused { page: Surface; net: Net; ids: string[]; tick: (ms: number) => Promise<void> }

/** The clock at T0, every source Ask first but for `set`, the one card's entry and its report, and the prompt with the
 *  step card. `moveThrows`: the decision route saves the answer and its move throws. */
async function paused(members: string[], set: Record<string, string> = {}, moveThrows = false): Promise<Paused> {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T0 });
  const net = installFetch(ORIGIN, {
    '/api/flows': () => flowsRoute.GET(),
    '/api/sources/consent/decision': (request: Request) => (decisionRoute[request.method] as (r: Request) => Promise<Response>)(moveThrows ? moveFails(request) : request),
    '/api/sources/consent': (request: Request) => (consentRoute[request.method] as (r: Request) => Promise<Response>)(request),
  });
  const statement = (await flows.buildFlowsStatement()) as Json;
  const sources = statement.sources as Mod[];
  const ids = sources.map((s) => s.sourceId as string);
  const states = Object.fromEntries(ids.map((id) => [id, set[id] ?? 'ask-first']));
  const written = await fetch('/api/sources/consent', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ states, own: [], flowsVersion: flows.statementHash(statement) }) });
  assert.equal(written.status, 200, `premise: the consent was written: ${await written.text()}`);
  for (const id of members) assert.ok(ids.includes(id), `premise: ${id} is configured`);
  assert.ok(ids.length > members.length, 'premise: a configured source is not a member');
  const key = nextKey();
  assert.equal(await kv.set(`consent-decision:${key}`, { sourceId: members[0], members }, { ex: 600, nx: true }), 'OK', 'premise: the entry was written');
  const source = sources.find((s) => s.sourceId === members[0]);
  const together = { members: members.map((id) => ({ sourceId: id, name: sourceName.readerSourceName(sources.find((s) => s.sourceId === id)) })), listed: LISTED };
  const pause = { key, source, outbound: [], links: statement.links, expiresAt: iso(T0 + 60_000), entryExpiresAt: iso(T0 + 600_000), holds: true, together };
  bus.reportConsentPause(pause);
  await bus.refreshConsent();
  const page = await mount(h('div', null, h(Prompt), h(Card, { pause })));
  mounted.push(page);
  await page.settle();
  net.clear();
  return { page, net, ids, tick: async (ms: number) => { mock.timers.tick(ms); await page.settle(); } };
}

// --- Reading -----------------------------------------------------------------------------------------------------------

function* inside(node: unknown): Generator<HostElement> {
  if (Array.isArray(node)) { for (const c of node) yield* inside(c); return; }
  if (node === null || typeof node !== 'object' || !('props' in (node as object))) return;
  const el = node as HostElement;
  if (typeof el.type === 'string') yield el;
  yield* inside((el.props as { children?: unknown }).children);
}
const all = (node: HostElement) => [...inside(node.props.children)];
type Rendering = 'prompt' | 'step card';
function renderingOf(page: Surface, which: Rendering): HostElement | undefined {
  if (which === 'prompt') return page.elements().find((el) => el.props['data-part'] === 'consent-pause-prompt');
  return page.elements().find((el) => el.props['data-part'] === 'consent-step');
}
function need(page: Surface, which: Rendering): HostElement {
  const node = renderingOf(page, which);
  assert.ok(node, `the ${which} is not rendered: ${page.text().slice(0, 400)}`);
  return node!;
}
const buttonsIn = (node: HostElement) => all(node).filter((el) => el.type === 'button').map((b) => textOf(b));
function buttonIn(node: HostElement, label: string): HostElement {
  const found = all(node).filter((el) => el.type === 'button' && textOf(el) === label);
  assert.equal(found.length, 1, `no one "${label}" here: ${buttonsIn(node).join(' | ')}`);
  return found[0];
}
const headingOf = (node: HostElement) => {
  const heading = all(node).find((el) => el.props['data-part'] === 'consent-heading');
  assert.ok(heading, `no heading here: ${textOf(node).slice(0, 300)}`);
  return { text: textOf(heading!), name: (node.props['aria-label'] as string | undefined) ?? null };
};
const outcomeIn = (node: HostElement): string | null => {
  const found = all(node).find((el) => el.props['data-part'] === 'consent-outcome');
  return found ? textOf(found) : null;
};
const decisionsPosted = (net: Net) => net.sent.filter((r) => r.method === 'POST' && r.path === '/api/sources/consent/decision').map((r) => (JSON.parse(r.body) as Json).decision);
function cookieStates(net: Net, ids: string[]): Record<string, string> {
  const cookie = consent.readConsentCookie(new Request(`${ORIGIN}/`, { headers: { cookie: [...net.jar].map(([k, v]) => `${k}=${v}`).join('; ') } }), ids);
  return Object.fromEntries(Object.entries((cookie?.states ?? {}) as Record<string, { state: string }>).map(([id, s]) => [id, s.state]));
}
async function answer(p: Paused, label: string): Promise<void> {
  await p.page.click(buttonIn(need(p.page, 'prompt'), label));
  await p.page.settle();
}

// =====================================================================================================================

test('B2-3, the one card (red): while it waits, the prompt and the step card head with W301; the prompt says W302 and offers W303 and W304 only; the wait line and the pointer are today\'s', async () => {
  const p = await paused(FIVE);
  for (const which of ['prompt', 'step card'] as const) {
    const node = need(p.page, which);
    assert.equal(headingOf(node).text, W.W301, `the ${which}'s heading`);
    assert.equal(headingOf(node).name, W.W301, `the ${which}'s accessible name`);
  }
  const prompt = need(p.page, 'prompt');
  assert.ok(textOf(prompt).includes(W.W302), `the prompt does not say W302: ${textOf(prompt)}`);
  assert.deepEqual(buttonsIn(prompt), [W.W303, W.W304]);
  assert.ok(textOf(prompt).includes(W.T302), 'the prompt has no pointer to Data source settings');
  assert.ok(textOf(need(p.page, 'step card')).includes(W.T301), 'the step card has no wait line');
  assert.ok(!textOf(prompt).includes(ALL), 'the one card offers "Enable all data sources"');
});

test('B2-3, the one card (red): the step card lists the five by name', async () => {
  const p = await paused(FIVE);
  const card = textOf(need(p.page, 'step card'));
  for (const name of ['Socrata', 'Data Commons', 'NYC Charter', 'NYC Checkbook', 'NYS Open Legislation']) {
    assert.ok(card.includes(name), `the step card does not name ${name}: ${card}`);
  }
});

test('B2-3, the one card (red): W303 posts allow-these and enables the five, and no other source; the card reads W314 and W305 with the pointer', async () => {
  const p = await paused(FIVE);
  await answer(p, W.W303);
  assert.deepEqual(decisionsPosted(p.net), ['allow-these']);
  const states = cookieStates(p.net, p.ids);
  for (const id of p.ids) assert.equal(states[id], FIVE.includes(id) ? 'on' : 'ask-first', id);
  const card = need(p.page, 'step card');
  assert.equal(headingOf(card).text, W.W314);
  assert.equal(outcomeIn(card), `${W.W305} ${W.T303}`);
});

test('B2-3, the one card (red): W304 posts off-these and disables the five, and no other source; the card reads W314 and W306 with the pointer', async () => {
  const p = await paused(FIVE);
  await answer(p, W.W304);
  assert.deepEqual(decisionsPosted(p.net), ['off-these']);
  const states = cookieStates(p.net, p.ids);
  for (const id of p.ids) assert.equal(states[id], FIVE.includes(id) ? 'off' : 'ask-first', id);
  const card = need(p.page, 'step card');
  assert.equal(headingOf(card).text, W.W314);
  assert.equal(outcomeIn(card), `${W.W306} ${W.T303}`);
});

test('B2-3, the one card (red): its minute ends unanswered: the step card reads W314 and W311, with no answer to give', async () => {
  const p = await paused(FIVE);
  await p.tick(61_000);
  assert.equal(renderingOf(p.page, 'prompt'), undefined, 'premise: the prompt is gone once the hold ends');
  const card = need(p.page, 'step card');
  assert.equal(headingOf(card).text, W.W314);
  assert.ok(textOf(card).includes(W.W311), `the card does not say W311: ${textOf(card)}`);
  assert.deepEqual(buttonsIn(card), []);
});

// S6 B2, contract r2 §4a (the seat's 7847049135): "Enable these" whose move did not take. The decision route writes the
// decision first and moves the consent after (`answerConsentDecision`, `decision.ts`); when the move throws it answers
// 200 with `moved: false`, and the decision it wrote stands. The run's pause (`createConsentPause`, the one the streaming
// routes hand the run) reads that decision as `allow-these` for the card's members, and the run takes it as Enable for
// each (`routing-mode.ts`, the one card's branch): the AI's searches for this question are sent to them, as S113 says of
// one source. The line says so, and this test pins the run's answer and the line together.
//
// THE SHAPE THAT CAN FAIL. The move throws (the request's cookie cannot be read), so the cookie read back after the click
// still holds the five Ask first; the pause is the run's real one, polled to its answer. The drafted line of r1 said only
// that they could not be enabled for later questions, and fails here.
const W_TOGETHER_ALLOWED_NOT_MOVED = "You chose Enable these five. The AI's searches for this question are sent to them. They could not be enabled for later questions. You can enable them in Data source settings.";

/** The request as the decision route reads it, except that its headers cannot be read: the consent's move throws. */
function moveFails(request: Request): Request {
  return new Proxy(request, {
    get(target, prop) {
      if (prop === 'headers') return { get() { throw new Error('fixture: the consent cannot be read'); } };
      const value = Reflect.get(target, prop, target) as unknown;
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
}

test('B2-3, Enable these whose move did not take (red): the run is answered Enable these for the five, and the card says the AI\'s searches are sent to them', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T0 });
  const net = installFetch(ORIGIN, {
    '/api/flows': () => flowsRoute.GET(),
    '/api/sources/consent/decision': (request: Request) => (decisionRoute.POST as (r: Request) => Promise<Response>)(moveFails(request)),
    '/api/sources/consent': (request: Request) => (consentRoute[request.method] as (r: Request) => Promise<Response>)(request),
  });
  const statement = (await flows.buildFlowsStatement()) as Json;
  const ids = (statement.sources as Mod[]).map((s) => s.sourceId as string);
  const written = await fetch('/api/sources/consent', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ states: Object.fromEntries(ids.map((id) => [id, 'ask-first'])), own: [], flowsVersion: flows.statementHash(statement) }) });
  assert.equal(written.status, 200, `premise: the consent was written: ${await written.text()}`);
  // The run's pause, polled once the reader has answered.
  let answered!: () => void;
  const reply = new Promise<void>((resolve) => { answered = resolve; });
  const pause = decisionLib.createConsentPause({ store: kv, statement, configured: registry.readMcpEnvFromProcess(), now: () => Date.now(), sleep: () => reply });
  let reported: Json | undefined;
  const asking = pause.ask(FIVE[0], (payload: Json) => { reported = payload; bus.reportConsentPause(payload); }, { members: FIVE, listed: LISTED }) as Promise<Json>;
  for (let i = 0; i < 200 && reported === undefined; i++) await new Promise((resolve) => setImmediate(resolve));
  assert.ok(reported && reported.holds === true, 'premise: the run\'s pause held, on the one card');
  await bus.refreshConsent();
  const page = await mount(h('div', null, h(Prompt), h(Card, { pause: reported })));
  mounted.push(page);
  await page.settle();
  net.clear();
  const logged: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => { logged.push(args.map(String).join(' ')); };
  try {
    await page.click(buttonIn(need(page, 'prompt'), W.W303));
    await page.settle();
  } finally {
    console.error = original;
  }
  answered();
  const result = await asking;
  assert.deepEqual(decisionsPosted(net), ['allow-these']);
  assert.deepEqual(logged, ['[consent-decision] the decision was saved, but the consent could not be moved'], 'premise: the route saved the decision and the move threw');
  const states = cookieStates(net, ids);
  for (const id of FIVE) assert.notEqual(states[id], 'on', `premise: the move did not take, and ${id} is ${states[id]}`);
  // What is sent: the run's answer is Enable these, for the five, which the run takes as Enable for each.
  assert.deepEqual(result, { decision: 'allow-these', held: true, members: FIVE });
  // The line says it.
  assert.equal(outcomeIn(need(page, 'step card')), W_TOGETHER_ALLOWED_NOT_MOVED);
});

// S6 B2, the research check's fold (L3, the seat's read of it): "Don't enable these" whose move did not take, traced as
// the Enable these case above. The route writes the decision first, so the run's pause reads `off-these` for the card's
// members and the run takes it as Don't enable for each: nothing is sent to them for this question (the run's side,
// every source receiving no request, is pinned in `src/lib/model-loop/consent-pause-together.test.ts`). The line says
// so, and this test pins the run's answer and the line together.
//
// THE SHAPE THAT CAN FAIL. The move throws, so the cookie read back after the click still holds the five Ask first; the
// pause is the run's real one, polled to its answer. r2's line ("…, but they could not be disabled for later questions.
// …") never said what is not sent, and fails here.
const W_TOGETHER_DECLINED_NOT_MOVED = "You chose Don't enable these five. From now on, nothing is sent to them for this question. They could not be disabled for later questions. You can disable them in Data source settings.";

test('B2-3 fold, L3: Don\'t enable these whose move did not take (red): the run is answered Don\'t enable these for the five, and the card says nothing is sent to them', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T0 });
  const net = installFetch(ORIGIN, {
    '/api/flows': () => flowsRoute.GET(),
    '/api/sources/consent/decision': (request: Request) => (decisionRoute.POST as (r: Request) => Promise<Response>)(moveFails(request)),
    '/api/sources/consent': (request: Request) => (consentRoute[request.method] as (r: Request) => Promise<Response>)(request),
  });
  const statement = (await flows.buildFlowsStatement()) as Json;
  const ids = (statement.sources as Mod[]).map((s) => s.sourceId as string);
  const written = await fetch('/api/sources/consent', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ states: Object.fromEntries(ids.map((id) => [id, 'ask-first'])), own: [], flowsVersion: flows.statementHash(statement) }) });
  assert.equal(written.status, 200, `premise: the consent was written: ${await written.text()}`);
  let answered!: () => void;
  const reply = new Promise<void>((resolve) => { answered = resolve; });
  const pause = decisionLib.createConsentPause({ store: kv, statement, configured: registry.readMcpEnvFromProcess(), now: () => Date.now(), sleep: () => reply });
  let reported: Json | undefined;
  const asking = pause.ask(FIVE[0], (payload: Json) => { reported = payload; bus.reportConsentPause(payload); }, { members: FIVE, listed: LISTED }) as Promise<Json>;
  for (let i = 0; i < 200 && reported === undefined; i++) await new Promise((resolve) => setImmediate(resolve));
  assert.ok(reported && reported.holds === true, 'premise: the run\'s pause held, on the one card');
  await bus.refreshConsent();
  const page = await mount(h('div', null, h(Prompt), h(Card, { pause: reported })));
  mounted.push(page);
  await page.settle();
  net.clear();
  const logged: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => { logged.push(args.map(String).join(' ')); };
  try {
    await page.click(buttonIn(need(page, 'prompt'), W.W304));
    await page.settle();
  } finally {
    console.error = original;
  }
  answered();
  const result = await asking;
  assert.deepEqual(decisionsPosted(net), ['off-these']);
  assert.deepEqual(logged, ['[consent-decision] the decision was saved, but the consent could not be moved'], 'premise: the route saved the decision and the move threw');
  const states = cookieStates(net, ids);
  for (const id of FIVE) assert.equal(states[id], 'ask-first', `premise: the move did not take, and ${id} is ${states[id]}`);
  // What is sent: the run's answer is Don't enable these, for the five, which the run takes as Don't enable for each.
  assert.deepEqual(result, { decision: 'off-these', held: true, members: FIVE });
  // The line says it.
  assert.equal(outcomeIn(need(page, 'step card')), W_TOGETHER_DECLINED_NOT_MOVED);
});

test('B2-3, the one card with one member (red): W315 while it waits, with the pause\'s own Enable and Don\'t enable; W316 and W317 when its minute ends', async () => {
  const p = await paused(['socrata']);
  const prompt = need(p.page, 'prompt');
  assert.equal(headingOf(prompt).text, W.W315);
  assert.deepEqual(buttonsIn(prompt), PAIR);
  assert.equal(headingOf(need(p.page, 'step card')).text, W.W315);
  await p.tick(61_000);
  const card = need(p.page, 'step card');
  assert.equal(headingOf(card).text, W.W316);
  assert.ok(textOf(card).includes(W.W317), `the card does not say W317: ${textOf(card)}`);
  assert.deepEqual(buttonsIn(card), []);
});

// #896 part 2 (the owner's ruling of 2026-12-29, C1 and C5): the one card's "nothing is sent to them" where a source the
// reader enabled, not a member, uses a member's server. NYC City Record runs on Socrata's.
const STILL_SENDS = 'can still send requests through it';
const LINE = 'Data sources you enabled that use its server can still send requests through it.';
const LINES = 'Data sources you enabled that use one of their servers can still send requests through it.';
const C5 = `You chose Don't enable these five. They are disabled now. ${LINES}`;
const C5_NOT_MOVED = `You chose Don't enable these five. From now on, they are not used for this question. ${LINES} They could not be disabled for later questions. You can disable them in Data source settings.`;
const RECORD_ON = { 'nyc-record': 'on' };

test('#896 C1, C5 (red): with NYC City Record On, the one card says the plural line after W302, and after Don\'t enable these', async () => {
  const p = await paused(FIVE, RECORD_ON);
  assert.ok(textOf(need(p.page, 'prompt')).includes(`${W.W302} ${LINES}`), textOf(need(p.page, 'prompt')));
  await answer(p, W.W304);
  const states = cookieStates(p.net, p.ids);
  assert.deepEqual([states.socrata, states['nyc-record']], ['off', 'on'], 'premise: the five moved, and not NYC City Record');
  assert.equal(outcomeIn(need(p.page, 'step card')), `${C5} ${W.T303}`);
});

test('#896 C5 (red): the same answer whose move did not take reads the ruled words', async () => {
  const p = await paused(FIVE, RECORD_ON, true);
  const original = console.error;
  console.error = () => {};
  try {
    await answer(p, W.W304);
  } finally {
    console.error = original;
  }
  assert.equal(outcomeIn(need(p.page, 'step card')), C5_NOT_MOVED);
});

test('#896 (red): the one card with one member, Socrata, says the singular line, before and after Don\'t enable', async () => {
  const p = await paused(['socrata'], RECORD_ON);
  assert.ok(textOf(need(p.page, 'prompt')).includes(`disables it. ${LINE}`), textOf(need(p.page, 'prompt')));
  await answer(p, PAIR[1]);
  assert.equal(outcomeIn(need(p.page, 'step card')), `You chose Don't enable. It is disabled now. ${LINE} ${W.T303}`);
});

test('#896: no member\'s server is used by an enabled source outside the card: today\'s words', async () => {
  const four = ['data-commons', 'nyc-charter', 'nyc-checkbook', 'nys-legislation'];
  for (const [members, set, count] of [
    [four, { socrata: 'on', 'nyc-record': 'on' }, 'four'],
    [[...four, 'nyc-record'], { socrata: 'on' }, 'five'],
    [['socrata', 'nyc-record', 'nyc-charter'], {}, 'three'],
  ] as Array<[string[], Record<string, string>, string]>) {
    const p = await paused(members, set);
    assert.ok(!textOf(need(p.page, 'prompt')).includes(STILL_SENDS), `${members}: ${textOf(need(p.page, 'prompt'))}`);
    await answer(p, `Don't enable these ${count}`);
    assert.equal(outcomeIn(need(p.page, 'step card')), `You chose Don't enable these ${count}. They are disabled now, and nothing is sent to them. ${W.T303}`);
    for (const page of mounted.splice(0)) page.unmount();
    mock.timers.reset();
  }
});
