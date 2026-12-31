// npstorey/civic-ai-tools#379: what a reader's first Allow does with U.S. Census, and what the card and the consent route
// say of it.
//
//   - Census set up, on a site that can ask: a first Allow enables Socrata, CKAN and U.S. Census. The card names the
//     three and counts three. Every other source, Data Commons among them, starts not answered yet.
//   - Census not set up: the two sources, as before, and no Census name anywhere on the card.
//   - A stored consent reads back as it was stored, in the cookie and on the account's row.
//
// WHAT IS DRIVEN. The real card on the surface harness, reading and writing through the real `/api/flows`,
// `/api/sources/consent` and decision handlers, over the inventory file as the site loads it (not cut to the eight).
//
// THE SHAPES THAT CAN FAIL. The stored consent turns Socrata Off, Census Off and Data Commons On, the reverse of what a
// first Allow gives each of them, so a read that filled in a default would move one of the three. The list is read off
// the card and compared with what the route stored after the click.
//
// RED AT f088009: a first Allow leaves U.S. Census not answered yet, and the card names two sources.
//
// Run with: npm test

import { test, beforeEach, afterEach } from 'node:test';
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
  textOf,
  type Surface,
} from './surface-test-harness.ts';
import { FAKE_VERCEL_KV_MODULE, FakeDecisionKv } from '../../lib/sources/decision-store-for-tests.ts';
import { within } from '../ui/ui-test-helpers.ts';

registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS, '@vercel/kv': FAKE_VERCEL_KV_MODULE, 'next/script': 'export default function Script() { return null; }' });

for (const name of [
  'BOSTON_OPENCONTEXT_MCP_URL', 'DATA_COMMONS_API_KEY', 'MODEL_API_BASE_URL', 'VERCEL_ENV', 'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET',
  'OIDC_ISSUER', 'NEXT_PUBLIC_ANALYTICS_SERVICE', 'NEXT_PUBLIC_ANALYTICS_ID', 'APP_HOST', 'NEXTAUTH_URL',
  'SITE_DEPLOYMENT_GUIDE_URL', 'NEXT_PUBLIC_CAPTURE_TRACES', 'DATABASE_URL',
]) delete process.env[name];
Object.assign(process.env, {
  SOCRATA_MCP_URL: 'https://socrata.fixture.example',
  DATA_COMMONS_MCP_URL: 'https://dc.fixture.example/mcp',
  NYC_CHARTER_HOSTING: 'sandbox',
  NYC_CHECKBOOK_HOSTING: 'sandbox',
  NYS_LEGISLATION_HOSTING: 'sandbox',
  NYS_LEGISLATION_API_KEY: 'placeholder-not-a-key',
  CKAN_MCP_URL: 'https://ckan.fixture.example/mcp',
  SOURCE_ROUTING: 'in-loop',
  KV_REST_API_URL: 'https://kv.fixture.example',
  KV_REST_API_TOKEN: 'placeholder',
  EXECUTOR_DRIVER: 'none',
  RATE_LIMIT_SECRET: 'fixture',
});
(globalThis as unknown as { __w2DecisionKv: FakeDecisionKv }).__w2DecisionKv = new FakeDecisionKv();

const ORIGIN = 'https://site.fixture.example';
const CENSUS = 'us-census';
const CENSUS_NAME = 'U.S. Census';

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const Card = (await load('components/sources/ConsentCard.tsx')).default as ComponentType<Record<string, unknown>>;
const flowsRoute = await load('app/api/flows/route.ts');
const consentRoute = await load('app/api/sources/consent/route.ts');
const decisionRoute = await load('app/api/sources/consent/decision/route.ts');
const flows = await load('lib/flows/statement.ts');

function setUpCensus(yes: boolean): void {
  if (yes) Object.assign(process.env, { CENSUS_HOSTING: 'sandbox', CENSUS_API_KEY: 'placeholder-not-a-key' });
  else {
    delete process.env.CENSUS_HOSTING;
    delete process.env.CENSUS_API_KEY;
  }
}

beforeEach(() => {
  sessions.server = null;
  sessions.client = { status: 'unauthenticated', data: null };
  sessions.rows.clear();
  setUpCensus(false);
});

const mounted: Surface[] = [];
afterEach(() => {
  for (const s of mounted.splice(0)) s.unmount();
});

const answers = () =>
  installFetch(ORIGIN, {
    '/api/flows': () => flowsRoute.GET(),
    '/api/sources/consent/decision': (request: Request) => (decisionRoute[request.method] as (r: Request) => Promise<Response>)(request),
    '/api/sources/consent': (request: Request) => (consentRoute[request.method] as (r: Request) => Promise<Response>)(request),
  });

async function card(): Promise<Surface> {
  const s = await mount(h(Card, { onAllow: () => undefined, onNotNow: () => undefined }));
  mounted.push(s);
  await s.settle();
  return s;
}

const cardText = (s: Surface): string => {
  const [section] = s.elements().filter((el) => el.type === 'section' && 'data-consent-card' in el.props);
  assert.ok(section, 'premise: the consent card renders');
  return textOf(section);
};

function listOf(s: Surface): { lead: string; names: string[] } {
  const els = s.elements();
  const lead = els.find((el) => el.type === 'p' && /^Allow also enables /.test(textOf(el)));
  const list = els.find((el) => el.type === 'ul' && 'data-first-allow' in el.props);
  assert.ok(lead && list, `premise: the card lists what Allow enables: ${s.text()}`);
  return { lead: textOf(lead), names: within(list).filter((el) => el.type === 'li').map((li) => textOf(li)) };
}

interface Stored { store: string; inForce: boolean; states: Record<string, string>; defaults: Record<string, string> }
async function stored(): Promise<Stored> {
  const body = (await (await fetch('/api/sources/consent?firstAllow=named', { method: 'GET' })).json()) as Mod;
  return {
    store: body.store,
    inForce: body.inForce,
    states: Object.fromEntries(Object.entries(body.states ?? {}).map(([id, e]) => [id, (e as Mod).state as string])),
    defaults: body.defaults,
  };
}
const onOf = (states: Record<string, string>) => Object.entries(states).filter(([, s]) => s === 'on').map(([id]) => id).sort();

for (const { setUp, enabled, lead, names } of [
  { setUp: true, enabled: ['ckan-server', 'socrata', CENSUS], lead: 'Allow also enables these three core data sources:', names: ['CKAN', 'Socrata', CENSUS_NAME] },
  { setUp: false, enabled: ['ckan-server', 'socrata'], lead: 'Allow also enables these two core data sources:', names: ['CKAN', 'Socrata'] },
]) {
  const when = setUp ? 'Census set up' : 'Census not set up';

  test(`${when}: the consent route's first-Allow defaults enable ${enabled.join(', ')}; Data Commons and every other source start not answered yet`, async () => {
    setUpCensus(setUp);
    answers();
    const { defaults } = await stored();
    assert.equal(Object.hasOwn(defaults, CENSUS), setUp, 'premise: the route answers for Census only where it is set up');
    assert.deepEqual(onOf(defaults), enabled);
    assert.equal(defaults['data-commons'], 'ask-first', 'Data Commons is not Ask first');
    assert.deepEqual([...new Set(Object.entries(defaults).filter(([id]) => !enabled.includes(id)).map(([, s]) => s))], ['ask-first']);
  });

  test(`${when}: the card names and counts the sources a first Allow enables, and Allow writes exactly those`, async () => {
    setUpCensus(setUp);
    answers();
    const shown = await card();
    const listed = listOf(shown);
    assert.equal(listed.lead, lead);
    assert.deepEqual([...listed.names].sort(), names);
    assert.equal(cardText(shown).includes('Census'), setUp, `the card's text: ${cardText(shown)}`);
    await shown.click(shown.button('Allow'));
    const after = await stored();
    assert.equal(after.inForce, true, 'premise: Allow stored a consent');
    assert.deepEqual(onOf(after.states), enabled);
    assert.equal(after.states['data-commons'], 'ask-first');
  });
}

test('Census set up, on a site that cannot ask: Census keeps the inventory\'s own default, Ask first', async () => {
  setUpCensus(true);
  delete process.env.SOURCE_ROUTING;
  try {
    answers();
    assert.equal((await stored()).defaults[CENSUS], 'ask-first');
  } finally {
    process.env.SOURCE_ROUTING = 'in-loop';
  }
});

for (const store of ['cookie', 'row'] as const) {
  test(`a stored consent (${store}) reads back unchanged: Census Off and Socrata Off stay Off, Data Commons On stays On`, async () => {
    setUpCensus(true);
    if (store === 'row') sessions.server = { user: { id: 'fixture', dbId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' } } as never;
    answers();
    const statement = await flows.buildFlowsStatement();
    const own: Record<string, string> = { socrata: 'off', [CENSUS]: 'off', 'data-commons': 'on' };
    const states = Object.fromEntries((statement.sources as Mod[]).map((s) => [s.sourceId, own[s.sourceId] ?? 'ask-first'])) as Record<string, string>;
    const written = await fetch('/api/sources/consent', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ states, own: Object.keys(own), ownComplete: true, flowsVersion: flows.statementHash(statement) }),
    });
    assert.equal(written.status, 200, await written.clone().text());
    const after = await stored();
    assert.deepEqual([after.store, after.inForce], [store, true]);
    assert.deepEqual(after.states, states);
  });
}
