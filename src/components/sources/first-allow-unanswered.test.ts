// S4 W4-K3 (npstorey/civic-ai-tools#335; K3 option A): every source starts not answered yet where the site can ask.
//
// THE RULE. On a site that can ask at the pause (in-loop routing and the decision store set), the first-consent card's
// Allow enables no source: a first consent writes every configured source not answered yet (`ask-first`), signed in
// and signed out; Settings and the picker before a consent draw neither button pressed on any source; the card has no
// line naming sources Allow enables (S138) and no portal counts (S139). A reader with stored states keeps them, and
// their consent stays in force. K3 reverses C7 C (the first Allow also enabled Socrata and CKAN) and returns to DR-2 A.
//
// WHAT IS DRIVEN. The real card, Settings overlay and picker on the surface harness, reading and writing through the
// REAL `/api/flows`, `/api/sources/consent` and decision handlers, with the real client (`useSourceConsent.ts`).
// Production's seven sources, CKAN among them, so both sources C7 C enabled are configured. Signed out is the cookie;
// signed in is a session with a `dbId` and the row store held in memory (`CONSENT_SURFACE_STUBS`).
//
// WHAT MAKES IT ABLE TO FAIL. At `362518b` the first Allow writes Socrata and CKAN enabled, Settings and the picker draw
// Enable pressed on both before a consent, the card names them (S138[2]) and counts their portals (S139[2]), and
// Withdraw then Allow writes them enabled again. Every assertion below reads Socrata and CKAN, the two the base enables.
// The kept reading (criterion 5) is green at the base too, by design: it says the change asks no stored consent again.
//
// Run with: npm test

import { test, beforeEach } from 'node:test';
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
} from './surface-test-harness.ts';
import { FAKE_VERCEL_KV_MODULE, FakeDecisionKv } from '../../lib/sources/decision-store-for-tests.ts';

registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS, '@vercel/kv': FAKE_VERCEL_KV_MODULE, 'next/script': 'export default function Script() { return null; }' });

for (const name of [
  'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'NYS_LEGISLATION_API_KEY', 'DATA_COMMONS_MCP_URL',
  'DATA_COMMONS_API_KEY', 'BOSTON_OPENCONTEXT_MCP_URL', 'CKAN_MCP_URL', 'MODEL_API_BASE_URL', 'VERCEL_ENV', 'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET', 'OIDC_ISSUER', 'NEXT_PUBLIC_ANALYTICS_SERVICE', 'NEXT_PUBLIC_ANALYTICS_ID', 'NEXT_PUBLIC_GA_MEASUREMENT_ID',
  'APP_HOST', 'NEXTAUTH_URL', 'SITE_DEPLOYMENT_GUIDE_URL', 'NEXT_PUBLIC_CAPTURE_TRACES', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL',
  'DATABASE_URL',
]) delete process.env[name];
// Production's seven, on a site that can ask at the pause: in loop, with the decision store.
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
(globalThis as unknown as { __w2DecisionKv: FakeDecisionKv }).__w2DecisionKv = new FakeDecisionKv();

const ORIGIN = 'https://site.fixture.example';
const target = { addEventListener() {}, removeEventListener() {} };
Object.assign(globalThis as Record<string, unknown>, {
  window: { ...target, location: { href: `${ORIGIN}/settings`, origin: ORIGIN, pathname: '/settings', search: '' }, scrollTo() {} },
  document: { ...target, querySelector: () => null, querySelectorAll: () => [] },
});

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const Card = (await load('components/sources/ConsentCard.tsx')).default as ComponentType<Record<string, unknown>>;
const SettingsOverlay = (await load('components/settings/SettingsOverlay.tsx')).default as ComponentType<Record<string, unknown>>;
const PickerPanel = (await load('components/composer/picks/PickerPanel.tsx')).default as ComponentType<Record<string, unknown>>;
const client = await load('components/sources/useSourceConsent.ts');
const flowsRoute = await load('app/api/flows/route.ts');
const consentRoute = await load('app/api/sources/consent/route.ts');
const decisionRoute = await load('app/api/sources/consent/decision/route.ts');
const flows = await load('lib/flows/statement.ts');

// Taken (planning's W2 words lists, byte for byte): the card's effect sentence and its change line, which follow each
// other when the card names no source.
const S85 = 'Allow sends your question to the AI provider. It sends the searches the AI writes to data sources that are enabled or that you enable when asked.';
const S107 = 'Choose which data sources to enable, or withdraw consent, in Data source settings.';

const SEVEN = ['socrata', 'data-commons', 'nyc-charter', 'nyc-checkbook', 'nyc-record', 'nys-legislation', 'ckan-server'];
const DB_ID = 'f1257a11-0000-4000-8000-00000000c3a1';
type Store = 'cookie' | 'row';
const STORES: Store[] = ['cookie', 'row'];

/** Every surface mounted here: a red test that stops before its `unmount()` must not leave the page's consent store
 *  subscribed, with its snapshot and pending choices, for the next test (`consent-card-first-allow.test.ts` measured it). */
const mounted: Surface[] = [];

beforeEach(() => {
  for (const s of mounted.splice(0)) s.unmount();
  sessions.server = null;
  sessions.client = { status: 'unauthenticated', data: null };
  sessions.rows.clear();
});

/** The reader: signed out (the cookie), or signed in with an account (the row). */
function reader(store: Store): void {
  if (store === 'row') {
    sessions.server = { user: { id: 'gh-fixture-k3', dbId: DB_ID } };
    sessions.client = { status: 'authenticated', data: { user: { name: 'Fixture Reader' } } };
  } else {
    sessions.server = null;
    sessions.client = { status: 'unauthenticated', data: null };
  }
}

/** A fresh browser: its own cookie jar, answered by the real handlers. */
function answers(): ReturnType<typeof installFetch> {
  return installFetch(ORIGIN, {
    '/api/flows': () => flowsRoute.GET(),
    '/api/sources/consent/decision': (request: Request) => (decisionRoute[request.method] as (r: Request) => Promise<Response>)(request),
    '/api/sources/consent': (request: Request) => (consentRoute[request.method] as (r: Request) => Promise<Response>)(request),
  });
}

/** What the store holds now, through the route's own GET, read as the page's client reads it (marked). */
async function stored(): Promise<{ inForce: boolean; states: Record<string, string>; own: string[] }> {
  const body = (await (await fetch('/api/sources/consent?firstAllow=named', { method: 'GET' })).json()) as Mod;
  return {
    inForce: body.inForce,
    states: Object.fromEntries(Object.entries(body.states ?? {}).map(([id, e]) => [id, (e as Mod).state as string])),
    own: body.setOnItsOwn ?? [],
  };
}

/** A consent stored through the real first-consent PUT, as the current client sends it. */
async function consented(states: Record<string, string>): Promise<void> {
  const statement = await flows.buildFlowsStatement();
  const all = Object.fromEntries((statement.sources as Mod[]).map((s) => [s.sourceId as string, states[s.sourceId as string] ?? 'ask-first']));
  const written = await fetch('/api/sources/consent', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ states: all, own: [], ownComplete: true, flowsVersion: flows.statementHash(statement) }) });
  assert.equal(written.status, 200, `premise: the consent was written: ${await written.text()}`);
}

async function shown(element: ReturnType<typeof h>): Promise<Surface> {
  const s = await mount(element);
  mounted.push(s);
  await client.refreshConsent();
  await s.settle();
  return s;
}

const sectionOf = (s: Surface): HostElement => {
  const found = s.elements().filter((el) => el.type === 'section' && 'data-consent-card' in el.props);
  assert.equal(found.length, 1, `premise: one consent card section, found ${found.length}`);
  return found[0];
};
const rowOf = (s: Surface, id: string): HostElement => {
  const rows = s.elements().filter((el) => el.type === 'li' && el.props['data-source'] === id);
  assert.equal(rows.length, 1, `no one row for ${id} (found ${rows.length})`);
  return rows[0];
};
const groupOf = (s: Surface, classId: string): HostElement => {
  const found = s.elements().filter((el) => el.props['data-group'] === classId);
  assert.equal(found.length, 1, `no one group for ${classId} (found ${found.length})`);
  return found[0];
};
const allAskFirst = Object.fromEntries(SEVEN.map((id) => [id, 'ask-first']));

// --- Criterion 1: a first consent writes no source on --------------------------------------------------------------

for (const store of STORES) {
  test(`K3 criterion 1 (${store === 'row' ? 'signed in' : 'signed out'}): on a site that can ask, the card's Allow writes every configured source not answered yet`, async () => {
    reader(store);
    answers();
    const s = await shown(h(Card, { onAllow: () => undefined, onNotNow: () => undefined }));
    assert.equal((await stored()).inForce, false, 'premise: no consent is stored');
    await s.click(s.button('Allow'));
    const after = await stored();
    assert.equal(after.inForce, true, 'premise: Allow stored a consent');
    assert.deepEqual(Object.keys(after.states), SEVEN, 'premise: Allow stored a state for each of the seven');
    assert.deepEqual(after.states, allAskFirst, `the first Allow wrote: ${JSON.stringify(after.states)}`);
    assert.deepEqual(after.own, [], 'the first Allow marked a source set on its own');
    if (store === 'row') assert.ok(sessions.rows.has(DB_ID), 'premise: the signed-in Allow wrote the account\'s row');
    s.unmount();
  });
}

// --- Criterion 2: Settings and the picker before a consent ------------------------------------------------------------

test('K3 criterion 2 (Settings): before a consent, every source draws neither button pressed, and so does the Socrata group', async () => {
  answers();
  const s = await shown(h(SettingsOverlay, {}));
  assert.equal(client.consentSnapshot().status?.inForce, false, 'premise: no consent is stored');
  const drawn = Object.fromEntries(SEVEN.map((id) => [id, stateControl(rowOf(s, id)).shown]));
  assert.deepEqual(drawn, allAskFirst, `Settings before a consent draws: ${JSON.stringify(drawn)}`);
  assert.equal(stateControl(groupOf(s, 'socrata')).shown, 'ask-first', 'the Socrata group draws a button pressed');
  s.unmount();
});

test('K3 criterion 2 (the picker): before a consent, every source draws neither button pressed', async () => {
  answers();
  const s = await shown(h(PickerPanel, { docked: false }));
  assert.equal(client.consentSnapshot().status?.inForce, false, 'premise: no consent is stored');
  const drawn = Object.fromEntries(SEVEN.map((id) => [id, stateControl(rowOf(s, id)).shown]));
  assert.deepEqual(drawn, allAskFirst, `the picker before a consent draws: ${JSON.stringify(drawn)}`);
  s.unmount();
});

// --- Criterion 3: the card names no source Allow enables -----------------------------------------------------------------

test('K3 criterion 3 (the card): on a site that can ask, no S138 line and no S139 line; S107 follows S85', async () => {
  answers();
  const s = await shown(h(Card, { onAllow: () => undefined, onNotNow: () => undefined }));
  const text = textOf(sectionOf(s));
  assert.ok(text.includes(S85), `premise: the card rendered its effect sentence: ${text}`);
  assert.ok(!/Allow also enables/.test(text), `the card names sources Allow enables (S138): ${text}`);
  assert.equal(s.elements().filter((el) => el.type === 'ul' && 'data-first-allow' in el.props).length, 0, 'the card lists sources Allow enables');
  assert.ok(!text.includes("This site's directory lists"), `the card counts portals (S139): ${text}`);
  assert.ok(text.includes(`${S85} ${S107}`), `S107 does not follow S85: ${text}`);
  s.unmount();
});

// --- Criterion 5: a reader with stored states is not asked again ----------------------------------------------------------

for (const store of STORES) {
  test(`K3 criterion 5 (kept, ${store === 'row' ? 'signed in' : 'signed out'}): a reader with stored states keeps them, their consent stays in force, and a question runs`, async () => {
    reader(store);
    answers();
    // What C7 C's first Allow wrote, with one source the reader disabled.
    const states = { ...allAskFirst, socrata: 'on', 'ckan-server': 'on', 'nyc-charter': 'off' };
    await consented(states);
    const s = await shown(h(Card, { onAllow: () => undefined, onNotNow: () => undefined }));
    const after = await stored();
    assert.equal(after.inForce, true, 'a reader with stored states is asked again');
    assert.deepEqual(after.states, states, 'a stored state moved');
    let ran = false;
    let asked = false;
    const result = await client.guardQuestion(() => { ran = true; }, () => { asked = true; });
    assert.deepEqual({ result, ran, asked }, { result: 'ran', ran: true, asked: false }, 'the question was held or asked');
    s.unmount();
  });
}

// --- The staging read's first path: Withdraw consent, then Allow ---------------------------------------------------------

test('K3 reader path (signed in, states stored): "Withdraw consent" then Allow writes the new defaults, every source not answered yet', async () => {
  reader('row');
  answers();
  const states = { ...allAskFirst, socrata: 'on', 'ckan-server': 'on', 'nyc-charter': 'off' };
  await consented(states);
  const s = await shown(h(SettingsOverlay, {}));
  assert.equal(client.consentSnapshot().status?.inForce, true, 'premise: a consent is in force');
  await s.click(s.button('Withdraw consent'));
  const withdrawn = await stored();
  assert.equal(withdrawn.inForce, false, 'premise: Withdraw took the consent back');
  assert.deepEqual(withdrawn.states, {}, 'premise: Withdraw left stored states on the account');
  // Settings, before the new consent, draws the defaults the next Allow writes.
  const drawn = Object.fromEntries(SEVEN.map((id) => [id, stateControl(rowOf(s, id)).shown]));
  assert.deepEqual(drawn, allAskFirst, `Settings after Withdraw draws: ${JSON.stringify(drawn)}`);
  assert.equal(await client.allowConsent(), true, 'premise: Allow wrote');
  const after = await stored();
  assert.equal(after.inForce, true);
  assert.deepEqual(after.states, allAskFirst, `Allow after Withdraw wrote: ${JSON.stringify(after.states)}`);
  s.unmount();
});
