// S4 W2c fix round 1 (npstorey/civic-ai-tools#335): the first Allow's new defaults go only to a marked read.
//
// THE GAP. A page loaded before this deploy keeps the client it loaded: its card names no source the first Allow
// enables, and its read of the consent route is a bare `GET /api/sources/consent`. Its Allow writes the served
// `defaults` where nothing is stored. Served C7 C's defaults (Socrata and CKAN On), that Allow would enable two sources
// its card never named.
//
// THE RULE. `GET /api/sources/consent?firstAllow=named` (the marker, sent by this PR's client, whose card names the
// list) is served C7 C's defaults where the site can ask. An unmarked read there is served every configured source Ask
// first, the defaults the old card was written for. Where the site cannot ask, both are served the manifest's
// `consentDefault`, as before. Every GET answer is `Cache-Control: no-store`.
//
// WHAT IS DRIVEN. The route's real `GET` and `PUT`, the real flows statement and the real consent module, loaded with
// `module.registerHooks` as the route tests are; the head's client (`useSourceConsent.ts`) for its read. STUBS:
// `next-auth` and `@/lib/auth` (a session set per call), the consent row store (in memory), `@vercel/kv` (the fake the
// pause suites use). Production's seven sources, CKAN among them, so both first-Allow sources are configured. The base
// client's own code, run against these handlers, is driven outside this suite; this file pins the same write through the
// base's request shape: an unmarked read, its states built by the base's rule (the served default where nothing is
// stored), and a PUT with `own: []` and no `ownComplete`.
//
// WHAT MAKES IT ABLE TO FAIL. At `b95a78c` the route ignores the marker and serves Socrata and CKAN On to every read
// where the site can ask, so criteria 1 and 2 read two sources On, and the client sends no marker.
//
// MOVED BY S4 W4-K3 (K3 option A): the first Allow's list is empty, so criterion 3's marked read is served every
// source Ask first, as the unmarked read is; at `362518b` it reads Socrata and CKAN On. The marker stays (the machinery
// is kept), and criterion 3 still reads that the client sends it.
//
// Run with: npm test

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as nodeModule from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FAKE_VERCEL_KV_MODULE, FakeDecisionKv } from '../../../../lib/sources/decision-store-for-tests.ts';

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

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, '..', '..', '..', '..');
const CONSENT_STORE_FILE = path.join(SRC, 'lib', 'sources', 'consent-store.ts');

interface Globals { __w2cFr1: { session: unknown; rows: Map<string, Json> }; __w2DecisionKv: FakeDecisionKv }
const globals = globalThis as unknown as Globals;
globals.__w2cFr1 = { session: null, rows: new Map() };
globals.__w2DecisionKv = new FakeDecisionKv();

const STUB_PREFIX = 'file:///s4-w2c-fr1-marker-stub/';
const STUB_SOURCE: Record<string, string> = {
  'next-auth': 'export async function getServerSession() { return globalThis.__w2cFr1.session; }',
  '@/lib/auth': 'export const authOptions = {};',
  '@vercel/kv': FAKE_VERCEL_KV_MODULE,
  'consent-store': `
    const rows = () => globalThis.__w2cFr1.rows;
    export async function readConsentRow(userId) { const row = rows().get(userId); return row ? structuredClone(row) : null; }
    export async function writeConsentRow(userId, row) {
      const prior = rows().get(userId);
      const now = new Date();
      rows().set(userId, structuredClone({ userId, states: row.states, flowsHash: row.flowsHash, flowsStatement: row.flowsStatement, consentedAt: prior?.consentedAt ?? now, updatedAt: now }));
    }
    export async function deleteConsentRow(userId) { rows().delete(userId); }`,
};
const stub = (key: string): ResolveResult => ({ url: `${STUB_PREFIX}${encodeURIComponent(key)}.mjs`, format: 'module', shortCircuit: true });

function firstFile(base: string): string | null {
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch { /* next candidate */ }
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.prototype.hasOwnProperty.call(STUB_SOURCE, specifier)) return stub(specifier);
    if (specifier === 'next/server') return nextResolve('next/server.js', context);
    let file: string | null = null;
    if (specifier.startsWith('@/')) {
      file = firstFile(path.join(SRC, specifier.slice(2)));
      if (file === null) throw new Error(`s4-w2c-fr1 marker test hook: cannot resolve ${specifier}`);
    } else {
      const parent = (context as { parentURL?: string }).parentURL;
      if (specifier.startsWith('.') && parent?.startsWith('file:') && !parent.startsWith(STUB_PREFIX)) {
        file = firstFile(path.resolve(path.dirname(fileURLToPath(parent)), specifier));
      }
    }
    if (file === CONSENT_STORE_FILE) return stub('consent-store');
    if (file !== null) return { url: pathToFileURL(file).href, shortCircuit: true };
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith(STUB_PREFIX)) {
      const key = decodeURIComponent(url.slice(STUB_PREFIX.length).replace(/\.mjs$/, ''));
      return { format: 'module', source: STUB_SOURCE[key], shortCircuit: true };
    }
    if (url.startsWith('file:') && url.endsWith('.json')) {
      return { format: 'module', source: `export default ${fs.readFileSync(fileURLToPath(url), 'utf8')};`, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

// --- Production's seven, CKAN among them -----------------------------------------------------------------------------

for (const name of [
  'BOSTON_OPENCONTEXT_MCP_URL', 'DATA_COMMONS_API_KEY', 'MODEL_API_BASE_URL', 'VERCEL_ENV', 'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET',
  'OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'NEXT_PUBLIC_ANALYTICS_SERVICE', 'NEXT_PUBLIC_ANALYTICS_ID',
  'NEXT_PUBLIC_GA_MEASUREMENT_ID', 'APP_HOST', 'NEXTAUTH_URL', 'SITE_DEPLOYMENT_GUIDE_URL', 'DATABASE_URL', 'FLOWS_MANIFEST',
  'CIVIC_MANIFEST', 'SOURCE_ROUTING', 'KV_REST_API_URL', 'KV_REST_API_TOKEN',
]) delete process.env[name];
Object.assign(process.env, {
  SOCRATA_MCP_URL: 'https://socrata.fixture.example',
  DATA_COMMONS_MCP_URL: 'https://dc.fixture.example/mcp',
  NYC_CHARTER_HOSTING: 'sandbox',
  NYC_CHECKBOOK_HOSTING: 'sandbox',
  NYS_LEGISLATION_HOSTING: 'sandbox',
  NYS_LEGISLATION_API_KEY: 'fixture-legislation-key',
  CKAN_MCP_URL: 'https://ckan.fixture.example/mcp',
  EXECUTOR_DRIVER: 'none',
  RATE_LIMIT_SECRET: 'fixture',
});

const STORE_PAIR = { KV_REST_API_URL: 'https://kv.fixture.example', KV_REST_API_TOKEN: 'fixture-kv-token' };
/** The site can ask (the consent gate's own `canAsk`): in-loop routing with the decision store pair set. */
const CAN_ASK = { SOURCE_ROUTING: 'in-loop', ...STORE_PAIR };
/** The three sites that cannot ask, as `consent-defaults-driven.test.ts` drives them. */
const CANNOT_ASK: Array<[string, Record<string, string>]> = [
  ['all-sources with the store', { ...STORE_PAIR }],
  ['in-loop with no store', { SOURCE_ROUTING: 'in-loop' }],
  ['all-sources with no store', {}],
];
const SITE_VARIABLES = ['SOURCE_ROUTING', 'KV_REST_API_URL', 'KV_REST_API_TOKEN'];
function site(env: Record<string, string>): void {
  for (const name of SITE_VARIABLES) delete process.env[name];
  Object.assign(process.env, env);
}

const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const consentRoute = await load('app/api/sources/consent/route.ts');
const flowsRoute = await load('app/api/flows/route.ts');
const decisionRoute = await load('app/api/sources/consent/decision/route.ts');
const { CIVIC_MANIFEST } = (await import('@typedstandards/civic-typed-router')) as unknown as { CIVIC_MANIFEST: Array<{ sourceId: string; consentDefault?: string }> };

const ORIGIN = 'https://site.fixture.example';
const DB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SEVEN = ['socrata', 'data-commons', 'nyc-charter', 'nyc-checkbook', 'nyc-record', 'nys-legislation', 'ckan-server'];
const MARKED = '/api/sources/consent?firstAllow=named';
const UNMARKED = '/api/sources/consent';

type Store = 'cookie' | 'row';
const STORES: Store[] = ['cookie', 'row'];
/** A reader: a store, and the cookie it carries. */
interface Reader { store: Store; cookie?: string }

beforeEach(() => {
  globals.__w2cFr1.rows.clear();
  globals.__w2cFr1.session = null;
  site(CAN_ASK);
});

async function call(reader: Reader, method: 'GET' | 'PUT', url: string, body?: unknown): Promise<Response> {
  globals.__w2cFr1.session = reader.store === 'row' ? { user: { id: 'gh-fixture', dbId: DB } } : null;
  const request = new Request(`${ORIGIN}${url}`, {
    method,
    headers: { 'content-type': 'application/json', ...(reader.cookie ? { cookie: reader.cookie } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const response = (await consentRoute[method](request)) as Response;
  const set = response.headers.get('set-cookie');
  if (set) reader.cookie = set.split(';')[0];
  return response;
}

const read = async (reader: Reader, url: string): Promise<Json> => {
  const response = await call(reader, 'GET', url);
  assert.equal(response.status, 200);
  return (await response.json()) as Json;
};

const allAskFirst = (ids: readonly string[]) => Object.fromEntries(ids.map((id) => [id, 'ask-first']));
// The first Allow's defaults on a site that can ask. S4 W4-K3 (K3 option A) empties C7 C's list (Socrata and CKAN On),
// so the marked read is served what the unmarked one is: every configured source ask-first.
const firstAllow = (ids: readonly string[]) => allAskFirst(ids);
const manifestOf = (ids: readonly string[]) => Object.fromEntries(ids.map((id) => [id, CIVIC_MANIFEST.find((e) => e.sourceId === id)?.consentDefault ?? 'ask-first']));
const flat = (states: Record<string, { state: string }> | undefined) => Object.fromEntries(Object.entries(states ?? {}).map(([id, s]) => [id, s.state]));

// --- Criterion 1: an unmarked read, on a site that can ask --------------------------------------------------------------

for (const store of STORES) {
  test(`W2c fix round 1, criterion 1 (${store}, no consent stored): on a site that can ask, an unmarked read serves every configured source Ask first`, async () => {
    const body = await read({ store }, UNMARKED);
    assert.equal(body.store, store, 'premise: the read reached the store named');
    assert.equal(body.inForce, false, 'premise: no consent is stored');
    assert.equal(body.states, undefined, 'premise: no consent is stored');
    assert.deepEqual(Object.keys(body.defaults), SEVEN, 'premise: production\'s seven, CKAN among them, are configured');
    assert.deepEqual(body.defaults, allAskFirst(SEVEN), `the unmarked read's defaults: ${JSON.stringify(body.defaults)}`);
  });
}

// --- Criterion 2: the base client's Allow, in its request shape -------------------------------------------------------

for (const store of STORES) {
  test(`W2c fix round 1, criterion 2 (${store}): the base client's Allow, from an unmarked read, writes no source On`, async () => {
    const reader: Reader = { store };
    // The base client's read (`useSourceConsent.ts:198` at 5a9fe0d): no parameter.
    const status = await read(reader, UNMARKED);
    const statement = (await (await flowsRoute.GET(new Request(`${ORIGIN}/api/flows`))).json()) as Json;
    const ids = (statement.sources as Json[]).map((s) => s.sourceId as string);
    assert.deepEqual(ids, SEVEN, 'premise: the statement lists the seven');
    // The base's `currentStates` (`:364-370` at 5a9fe0d): with nothing stored, each source's served default, else Ask first.
    assert.ok(!status.states || Object.keys(status.states).length === 0, 'premise: nothing is stored, so the base writes the served defaults');
    const states = Object.fromEntries(ids.map((id) => [id, (status.defaults as Record<string, string>)?.[id] ?? 'ask-first']));
    // The base's `allowConsent` (`:427-435` at 5a9fe0d): `{ states, own, flowsVersion }`, no `ownComplete`.
    const written = await call(reader, 'PUT', UNMARKED, { states, own: [], flowsVersion: status.flowsVersion });
    assert.equal(written.status, 200, await written.clone().text());
    const after = await read(reader, UNMARKED);
    assert.equal(after.inForce, true, 'premise: the Allow put a consent in force');
    const stored = flat(after.states);
    assert.deepEqual(Object.keys(stored), SEVEN, 'premise: the Allow stored a state for each of the seven');
    assert.deepEqual(Object.entries(stored).filter(([, s]) => s === 'on').map(([id]) => id), [], `the base's Allow enabled sources its card did not name: ${JSON.stringify(stored)}`);
  });
}

// --- Criterion 3: a marked read, and the client that sends it -----------------------------------------------------------

for (const store of STORES) {
  test(`W2c fix round 1, criterion 3 as K3 moves it (${store}, no consent stored): a marked read on a site that can ask serves every source Ask first, Socrata and CKAN included`, async () => {
    const body = await read({ store }, MARKED);
    assert.equal(body.inForce, false, 'premise: no consent is stored');
    assert.deepEqual(body.defaults, firstAllow(SEVEN), `the marked read's defaults: ${JSON.stringify(body.defaults)}`);
  });
}

test('W2c fix round 1, criterion 3 as K3 moves it: this client\'s read of the consent carries the marker, and it is served the first Allow\'s list, now every source Ask first', async () => {
  const client = await load('components/sources/useSourceConsent.ts');
  const real = globalThis.fetch;
  const reads: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, ORIGIN);
    const method = (init?.method ?? 'GET').toUpperCase();
    if (method === 'GET' && url.pathname === '/api/sources/consent') reads.push(`${url.pathname}${url.search}`);
    const request = new Request(url.href, { method, headers: new Headers(init?.headers) });
    if (url.pathname === '/api/flows') return flowsRoute.GET(request);
    if (url.pathname === '/api/sources/consent/decision') return decisionRoute[method](request);
    if (url.pathname === '/api/sources/consent') return consentRoute[method](request);
    return new Response('{}', { status: 599 });
  }) as typeof fetch;
  try {
    await client.refreshConsent();
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(reads, [MARKED], `the client's read of the consent: ${JSON.stringify(reads)}`);
  const status = client.consentSnapshot().status as Json;
  assert.deepEqual(status?.defaults, firstAllow(SEVEN), `the defaults the client holds: ${JSON.stringify(status?.defaults)}`);
});

// --- Criterion 4: a site that cannot ask --------------------------------------------------------------------------------

for (const [name, env] of CANNOT_ASK) {
  for (const store of STORES) {
    test(`W2c fix round 1, criterion 4 (${name}, ${store}): a site that cannot ask serves the manifest's defaults to the marked and the unmarked read alike`, async () => {
      site(env);
      const marked = await read({ store }, MARKED);
      const unmarked = await read({ store }, UNMARKED);
      const expected = manifestOf(SEVEN);
      assert.ok(Object.values(expected).filter((s) => s === 'on').length >= 2, `premise: the manifest's defaults are not all Ask first: ${JSON.stringify(expected)}`);
      assert.deepEqual(unmarked.defaults, expected, `${name}: the unmarked read's defaults`);
      assert.deepEqual(marked.defaults, expected, `${name}: the marked read's defaults`);
    });
  }
}

// --- Criterion 5: no cache keeps either answer ------------------------------------------------------------------------

for (const store of STORES) {
  for (const stored of [false, true]) {
    test(`W2c fix round 1, criterion 5 (${store}, ${stored ? 'a consent stored' : 'no consent stored'}): the marked and the unmarked read are each Cache-Control: no-store`, async () => {
      const reader: Reader = { store };
      if (stored) {
        const status = await read(reader, MARKED);
        const written = await call(reader, 'PUT', UNMARKED, { states: Object.fromEntries(SEVEN.map((id, i) => [id, ['on', 'ask-first', 'off'][i % 3]])), own: [], flowsVersion: status.flowsVersion });
        assert.equal(written.status, 200, await written.clone().text());
      }
      for (const url of [MARKED, UNMARKED]) {
        const response = await call(reader, 'GET', url);
        assert.equal(response.status, 200);
        const body = (await response.json()) as Json;
        assert.equal(body.store, store, 'premise: the read reached the store named');
        assert.equal(body.inForce, stored, `premise: ${stored ? 'a consent is in force' : 'no consent is stored'}`);
        assert.equal(response.headers.get('cache-control'), 'no-store', `${url} (${store}): Cache-Control`);
      }
    });
  }
}
