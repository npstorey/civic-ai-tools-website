// #881: the question box's placeholder, before any question, reads the owner's ruled words on every instance.
//
// THE RULE (the owner's ruling on #881, 2026-12-21). The undocked box's placeholder reads exactly "Ask a question about
// public data", on the home page and on a portal-locked instance alike; the example chips carry the concrete
// questions. The docked box's "Ask another question" is `composer-dock.test.ts`'s, not this file's.
//
// WHAT IS DRIVEN. The home page component (`src/app/(marketing)/page.tsx`), signed out, on the surface harness, once
// with no portal lock and once locked to a non-NYC portal (`SITE_PORTAL_LOCKED=1`, `SITE_DEFAULT_PORTAL`).
//
// WHAT MAKES IT ABLE TO FAIL. At the base (`8f15f087`) `QueryForm.tsx:514` passes a fixed example question about one
// New York City topic, which names NYC on the Chicago-locked instance too: both tests are red there, at the assertion.
//
// BLIND SPOTS, stated. `/ask`'s mount renders the same `QueryForm` and is not driven here; the words are a literal
// prop, so no instance setting reaches them.
//
// Run with: npm test

import { afterEach, beforeEach, test } from 'node:test';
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
  type HostElement,
  type Surface,
} from '../sources/surface-test-harness.ts';
import { within } from '../ui/ui-test-helpers.ts';

registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS });

for (const name of [
  'NYC_CHARTER_HOSTING', 'DATA_COMMONS_MCP_URL', 'DATA_COMMONS_API_KEY', 'MODEL_API_BASE_URL', 'VERCEL_ENV', 'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET', 'OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'NEXT_PUBLIC_ANALYTICS_SERVICE', 'NEXT_PUBLIC_ANALYTICS_ID',
  'APP_HOST', 'NEXTAUTH_URL', 'SITE_DEPLOYMENT_GUIDE_URL', 'NEXT_PUBLIC_CAPTURE_TRACES',
  'BOSTON_OPENCONTEXT_MCP_URL', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL',
]) delete process.env[name];
process.env.SOCRATA_MCP_URL = 'https://socrata.fixture.example';
process.env.EXECUTOR_DRIVER = 'vercel-sandbox';

const ORIGIN = 'https://site.fixture.example';
const storage = new Map<string, string>();
const target = { addEventListener() {}, removeEventListener() {} };
Object.assign(globalThis as Record<string, unknown>, {
  window: {
    ...target,
    sessionStorage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => { storage.set(k, String(v)); }, removeItem: (k: string) => { storage.delete(k); } },
    location: { href: `${ORIGIN}/`, origin: ORIGIN, pathname: '/' },
    scrollTo() {},
    innerHeight: 852,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
  },
  document: { ...target, querySelector: () => null, querySelectorAll: () => [] },
});

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;

const Home = (await load('app/(marketing)/page.tsx')).default as ComponentType;
const { cancelConsentPauses } = await load('components/sources/useSourceConsent.ts');
const { isPortalLocked, getDefaultPortal } = await load('lib/site-config.ts');
const flowsRoute = await load('app/api/flows/route.ts');
const consentRoute = await load('app/api/sources/consent/route.ts');

// The ruled words, literal here: a test that read them from the module would pass on any words.
const PLACEHOLDER = 'Ask a question about public data';
const CHICAGO = 'data.cityofchicago.org';

function answers() {
  return installFetch(ORIGIN, {
    '/api/models': () => new Response(JSON.stringify({ models: [{ id: 'fixture/model', name: 'Fixture model' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    '/api/flows': () => flowsRoute.GET(),
    '/api/sources/consent': (request: Request) => (consentRoute[request.method] as (r: Request) => Promise<Response>)(request),
  });
}

const mounted: Surface[] = [];
beforeEach(() => {
  storage.clear();
  sessions.rows.clear();
  sessions.server = null;
  sessions.client = { status: 'unauthenticated', data: null };
});
afterEach(() => {
  for (const p of mounted.splice(0)) p.unmount();
  cancelConsentPauses();
  delete process.env.SITE_PORTAL_LOCKED;
  delete process.env.SITE_DEFAULT_PORTAL;
});

async function mountHome(): Promise<Surface> {
  answers();
  const p = await mount(h(Home));
  mounted.push(p);
  await new Promise((resolve) => setTimeout(resolve, 50));
  await p.settle();
  return p;
}

function boxOf(surface: Surface): HostElement {
  const composers = surface.elements().filter((el) => el.props['data-part'] === 'composer');
  assert.equal(composers.length, 1, `expected one data-part="composer", found ${composers.length}`);
  const boxes = within(composers[0]).filter((el) => el.type === 'textarea');
  assert.equal(boxes.length, 1, `expected one question box inside the composer, found ${boxes.length}`);
  return boxes[0];
}

test('#881, the home page: before a question the box\'s placeholder reads "Ask a question about public data"', async () => {
  assert.equal(isPortalLocked(), false, 'premise: no portal lock');
  const page = await mountHome();
  assert.equal(boxOf(page).props.placeholder, PLACEHOLDER);
});

test('#881, a portal-locked instance (Chicago): the box\'s placeholder reads "Ask a question about public data" and names no city', async () => {
  process.env.SITE_PORTAL_LOCKED = '1';
  process.env.SITE_DEFAULT_PORTAL = CHICAGO;
  assert.equal(isPortalLocked(), true, 'premise: the instance is portal-locked');
  assert.equal(getDefaultPortal(), CHICAGO, 'premise: locked to Chicago');
  const page = await mountHome();
  const placeholder = boxOf(page).props.placeholder;
  assert.equal(placeholder, PLACEHOLDER);
  assert.doesNotMatch(String(placeholder), /NYC|New York/, 'the placeholder names New York on a Chicago instance');
});
