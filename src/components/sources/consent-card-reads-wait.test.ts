// S4 fix round, GR1-B (npstorey/civic-ai-tools#335), finding 2, shape W as the seat ruled it (7447366991): the
// first-consent card's Allow waits until the card knows what it enables.
//
// THE DEFECT (driven at b2214a6 by GR1-B's G0). With the decision read (`GET /api/sources/consent/decision`) failing,
// the card shows no list (S138), no count (S44) and no loading line, and Allow is enabled: on an in-loop site it writes
// Socrata and CKAN On with no list naming them, and on a site that cannot ask it writes five of seven On with no line
// saying so. Nothing reads the decision again: a failed read still sets `loaded`, so the read-again callers never fire.
//
// THE FIX (W, with the G0's two corrections):
//   - Allow and the existing "Reading where a question can go…" line wait on all four reads (status, statement,
//     routing, store), not on `known`, which also needs a configured source;
//   - one retry sits inside the decision read (`readRouting`), which every refresh passes through;
//   - no new words. The cost, accepted: if the read keeps failing, Allow stays disabled until a reload.
//
// WHAT IS DRIVEN. The real card on the surface harness, signed out, with the REAL flows, consent and decision handlers
// behind it, and the decision GET made to fail by the fetch double: always (the cost), once (the retry), by a 500 and by
// a throw. Production's seven sources, on an in-loop site with the decision store (a) and on a site that cannot ask (b).
// After a click on an enabled Allow the cookie is read back through the consent route's GET.
//
// Run with: npm test

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ComponentType } from 'react';
import { CONSENT_SURFACE_STUBS, SRC, h, installFetch, mount, registerSurfaceHooks, sessions, textOf, type Surface } from './surface-test-harness.ts';
import { FAKE_VERCEL_KV_MODULE, FakeDecisionKv } from '../../lib/sources/decision-store-for-tests.ts';

registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS, '@vercel/kv': FAKE_VERCEL_KV_MODULE, 'next/script': 'export default function Script() { return null; }' });

for (const name of [
  'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'NYS_LEGISLATION_API_KEY', 'DATA_COMMONS_MCP_URL',
  'DATA_COMMONS_API_KEY', 'BOSTON_OPENCONTEXT_MCP_URL', 'CKAN_MCP_URL', 'MODEL_API_BASE_URL', 'VERCEL_ENV', 'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET', 'OIDC_ISSUER', 'NEXT_PUBLIC_ANALYTICS_SERVICE', 'NEXT_PUBLIC_ANALYTICS_ID',
  'APP_HOST', 'NEXTAUTH_URL', 'SITE_DEPLOYMENT_GUIDE_URL', 'NEXT_PUBLIC_CAPTURE_TRACES', 'DATABASE_URL', 'SOURCE_ROUTING',
]) delete process.env[name];
process.env.SOCRATA_MCP_URL = 'https://socrata.fixture.example';
process.env.DATA_COMMONS_MCP_URL = 'https://dc.fixture.example/mcp';
process.env.NYC_CHARTER_HOSTING = 'sandbox';
process.env.NYC_CHECKBOOK_HOSTING = 'sandbox';
process.env.NYS_LEGISLATION_HOSTING = 'sandbox';
process.env.NYS_LEGISLATION_API_KEY = 'fixture-key';
process.env.CKAN_MCP_URL = 'https://ckan.fixture.example/mcp';
process.env.KV_REST_API_URL = 'https://kv.fixture.example';
process.env.KV_REST_API_TOKEN = 'fixture-kv';
process.env.EXECUTOR_DRIVER = 'none';
process.env.RATE_LIMIT_SECRET = 'fixture';
(globalThis as unknown as { __w2DecisionKv: FakeDecisionKv }).__w2DecisionKv = new FakeDecisionKv();

const ORIGIN = 'https://site.fixture.example';
type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const Card = (await load('components/sources/ConsentCard.tsx')).default as ComponentType<Record<string, unknown>>;
const flowsRoute = await load('app/api/flows/route.ts');
const consentRoute = await load('app/api/sources/consent/route.ts');
const decisionRoute = await load('app/api/sources/consent/decision/route.ts');
const flows = await load('lib/flows/statement.ts');
const consentStore = await load('components/sources/useSourceConsent.ts');

const LOADING = 'Reading where a question can go…';
const LIST_LEAD = /^Allow also enables /;
const COUNT = /^Allow enables /;

beforeEach(() => {
  flows.setFlowsSourceInputsForTests(null);
  sessions.server = null;
  sessions.client = { status: 'unauthenticated', data: null };
});
const mounted: Surface[] = [];
afterEach(() => {
  for (const s of mounted.splice(0)) s.unmount();
});

/**
 * The decision GET fails `failures` times (a 500, or a throw), then answers through the real handler; `Infinity` never
 * answers. `statusFails` makes the consent status GET answer 500 instead.
 */
function answers(failures: number, how: 'status-500' | 'throw' = 'status-500', statusFails = false) {
  let failed = 0;
  return installFetch(ORIGIN, {
    '/api/flows': () => flowsRoute.GET(),
    '/api/sources/consent/decision': (request: Request) => {
      if (request.method === 'GET' && failed < failures) {
        failed += 1;
        if (how === 'throw') throw new TypeError('fixture: the network failed');
        return new Response(JSON.stringify({ error: 'fixture failure' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
      }
      return (decisionRoute[request.method] as (r: Request) => Promise<Response>)(request);
    },
    '/api/sources/consent': (request: Request) =>
      statusFails && request.method === 'GET'
        ? new Response(JSON.stringify({ error: 'fixture failure' }), { status: 500, headers: { 'Content-Type': 'application/json' } })
        : (consentRoute[request.method] as (r: Request) => Promise<Response>)(request),
  });
}

async function storedOn(): Promise<{ inForce: boolean; on: string[] }> {
  const body = (await (await fetch('/api/sources/consent?firstAllow=named', { method: 'GET' })).json()) as Mod;
  const states = Object.entries(body.states ?? {}).map(([id, e]) => [id, (e as Mod).state as string]);
  return { inForce: body.inForce === true, on: states.filter(([, s]) => s === 'on').map(([id]) => id).sort() };
}

interface Seen {
  allowDisabled: boolean;
  loading: boolean;
  list: boolean;
  count: boolean;
  decisionGets: number;
  s: Surface;
}

async function show(net: ReturnType<typeof answers>): Promise<Seen> {
  const s = await mount(h(Card, { onAllow: () => undefined, onNotNow: () => undefined }));
  mounted.push(s);
  await s.settle();
  const els = s.elements();
  const section = els.find((el) => el.type === 'section')!;
  const allow = els.find((el) => el.type === 'button' && textOf(el) === 'Allow')!;
  return {
    allowDisabled: allow.props.disabled === true,
    loading: textOf(section).includes(LOADING),
    list: els.some((el) => el.type === 'p' && LIST_LEAD.test(textOf(el))),
    count: els.some((el) => el.type === 'p' && COUNT.test(textOf(el))),
    decisionGets: net.sent.filter((r) => r.method === 'GET' && r.path === '/api/sources/consent/decision').length,
    s,
  };
}

function setSite(site: 'a' | 'b'): void {
  if (site === 'a') process.env.SOURCE_ROUTING = 'in-loop';
  else delete process.env.SOURCE_ROUTING;
}

// --- Red at b2214a6: the G0's shapes (a) and (b), the read failing every time -----------------------------------------

test('GR1-B 2 (a): an in-loop site with a store, the decision read failing every time: Allow is disabled and the loading line shows, with no list and no count', async () => {
  setSite('a');
  const net = answers(Infinity);
  const seen = await show(net);
  assert.equal(seen.allowDisabled, true, `W: Allow is enabled with the decision unread (list ${seen.list}, count ${seen.count}, loading line ${seen.loading})`);
  assert.equal(seen.loading, true, 'W: the card does not say it is still reading');
  assert.equal(seen.list, false, 'premise: no list while the routing is unread');
  assert.equal(seen.count, false, 'premise: no count while the routing is unread');
});

test('GR1-B 2 (b): a site that cannot ask, the decision read failing every time: Allow is disabled and the loading line shows, with no count', async () => {
  setSite('b');
  const net = answers(Infinity);
  const seen = await show(net);
  assert.equal(seen.allowDisabled, true, `W: Allow is enabled with the decision unread (list ${seen.list}, count ${seen.count}, loading line ${seen.loading})`);
  assert.equal(seen.loading, true, 'W: the card does not say it is still reading');
  assert.equal(seen.count, false, 'premise: no count while the routing is unread');
});

test('GR1-B 2, the four reads: with the consent status unread (its GET answers 500) and the rest read, Allow is disabled and the loading line shows', async () => {
  setSite('a');
  const net = answers(0, 'status-500', true);
  const seen = await show(net);
  assert.equal(consentStore.consentSnapshot().statement !== null, true, 'premise: the statement was read');
  assert.equal(consentStore.consentSnapshot().status, null, 'premise: the status was not read');
  assert.equal(seen.allowDisabled, true, 'W: Allow is enabled with the consent status unread');
  assert.equal(seen.loading, true, 'W: the card does not say it is still reading');
});

// --- The retry: one inside the decision read --------------------------------------------------------------------------

for (const how of ['status-500', 'throw'] as const) {
  test(`GR1-B 2 (a), the retry (${how === 'throw' ? 'a throw' : 'a 500'} once, then an answer): Allow enables, the list shows, and Allow writes what the list names`, async () => {
    setSite('a');
    const net = answers(1, how);
    const seen = await show(net);
    assert.equal(seen.decisionGets, 2, `the decision was read ${seen.decisionGets} times, not once and once again`);
    assert.equal(seen.allowDisabled, false, 'Allow stays disabled after the read answered on its retry');
    assert.equal(seen.loading, false, 'the loading line stays after every read answered');
    assert.equal(seen.list, true, 'no list after the routing was read');
    const allow = seen.s.elements().find((el) => el.type === 'button' && textOf(el) === 'Allow')!;
    await seen.s.click(allow);
    await seen.s.settle();
    assert.deepEqual(await storedOn(), { inForce: true, on: ['ckan-server', 'socrata'] }, 'Allow did not write the two sources the list names');
  });
}

test('GR1-B 2 (b), the retry (a 500 once, then an answer): Allow enables and the count shows', async () => {
  setSite('b');
  const net = answers(1);
  const seen = await show(net);
  assert.equal(seen.decisionGets, 2, `the decision was read ${seen.decisionGets} times, not once and once again`);
  assert.equal(seen.allowDisabled, false, 'Allow stays disabled after the read answered on its retry');
  assert.equal(seen.loading, false, 'the loading line stays after every read answered');
  assert.equal(seen.count, true, 'no count after the routing was read');
});

test('GR1-B 2, the cost: a decision read that fails twice is read no more on its own, and Allow stays disabled', async () => {
  setSite('a');
  const net = answers(Infinity);
  const seen = await show(net);
  await seen.s.settle();
  assert.equal(seen.decisionGets, 2, `the decision was read ${seen.decisionGets} times, not once and once again`);
  assert.equal(net.sent.filter((r) => r.method === 'GET' && r.path === '/api/sources/consent/decision').length, 2, 'the decision was read again on its own');
  assert.equal(seen.allowDisabled, true, 'Allow enabled with the decision unread');
});

test('GR1-B 2, kept: with every read answering at once, the decision is read once and Allow is enabled with the list', async () => {
  setSite('a');
  const net = answers(0);
  const seen = await show(net);
  assert.equal(seen.decisionGets, 1, 'a read that answered was read again');
  assert.equal(seen.allowDisabled, false);
  assert.equal(seen.loading, false);
  assert.equal(seen.list, true);
});
