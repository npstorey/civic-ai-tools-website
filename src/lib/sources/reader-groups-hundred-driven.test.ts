// S6 B3, B3-2 with S1 (npstorey/civic-ai-tools#346; B3 contract r2 §4, B3-2): at the hundred, the groups a reader sees
// come from each row's `base`, and equal the server's classes; and the pins the anchor's B3-2 names hold at the hundred.
//
// RED at the first leg's head (f479a2e): the client's groups read the code list's eight (`reader-groups.ts:28`), so of
// the 99 rows of the statement in force 97 are alone, Socrata's group holds two (Socrata and NYC City Record), and the
// pause offers no class answer about HealthData.gov (`pauseScope` = alone), while the server's classes
// (`classes.ts:23-25` over the loaded inventory) put 93 sources in Socrata's class.
//
// WHAT IS DRIVEN. The real flows statement over the app's loaded inventory (no seam opened), every server configured,
// read by the real `readerBlocks` and `pauseScope`, against the real `sourceClasses` over the same manifest. The consent
// leg drives the real `PUT` of `/api/sources/consent` and the real consent gate (`consentInForce`) in both stores, the
// cookie and the account's row (an in-memory row stands in for the database, as the S4 stores suite does), first with
// the app narrowed to the eight (`setInventoryForTests` with `admit`), then at the hundred.
//
// SHAPED TO FAIL. The consent given at the eight holds sources in two states, so a store that dropped or re-stated one
// is seen; the source read at the hundred (HealthData.gov) is one the eight never named.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as nodeModule from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FAKE_VERCEL_KV_MODULE, FakeDecisionKv } from './decision-store-for-tests.ts';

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

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const REPO = path.resolve(SRC, '..');
const CONSENT_STORE_FILE = path.join(SRC, 'lib', 'sources', 'consent-store.ts');
const ANALYTICS_TAG_FILE = path.join(SRC, 'lib', 'analytics.tsx');
const ANALYTICS_CONFIG_FILE = path.join(SRC, 'lib', 'analytics-config.ts');

interface Row { userId: string; states: Record<string, Json>; flowsHash: string; flowsStatement: Json; consentedAt: Date; updatedAt: Date }
interface Globals { __b3groups: { session: unknown; rows: Map<string, Row> }; __w2DecisionKv: FakeDecisionKv }
const globals = globalThis as unknown as Globals;
globals.__b3groups = { session: null, rows: new Map() };
globals.__w2DecisionKv = new FakeDecisionKv(() => 1_800_000_000_000);

const STUB_PREFIX = 'file:///s6-b3-groups-stub/';
const STUB_SOURCE: Record<string, string> = {
  'next-auth': `export async function getServerSession() { return globalThis.__b3groups.session; }`,
  '@/lib/auth': `export const authOptions = {};`,
  '@vercel/kv': FAKE_VERCEL_KV_MODULE,
  'consent-store': `
    const rows = () => globalThis.__b3groups.rows;
    export async function readConsentRow(userId) { const row = rows().get(userId); return row ? structuredClone(row) : null; }
    export async function writeConsentRow(userId, row) {
      const prior = rows().get(userId);
      const now = row.now ?? new Date();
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
      if (file === null) throw new Error(`s6-b3 groups test hook: cannot resolve ${specifier}`);
    } else {
      const parent = (context as { parentURL?: string }).parentURL;
      if (specifier.startsWith('.') && parent?.startsWith('file:') && !parent.startsWith(STUB_PREFIX)) {
        file = firstFile(path.resolve(path.dirname(fileURLToPath(parent)), specifier));
      }
    }
    if (file === CONSENT_STORE_FILE) return stub('consent-store');
    if (file === ANALYTICS_TAG_FILE) return { url: pathToFileURL(ANALYTICS_CONFIG_FILE).href, shortCircuit: true };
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

// --- Every server configured, on a site that can ask ----------------------------------------------------------------

for (const name of [
  'SOCRATA_MCP_URL', 'DATA_COMMONS_MCP_URL', 'DATA_COMMONS_API_KEY', 'BOSTON_OPENCONTEXT_MCP_URL', 'CKAN_MCP_URL',
  'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'NYS_LEGISLATION_API_KEY',
  'MODEL_API_BASE_URL', 'VERCEL_ENV', 'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'OIDC_ISSUER', 'OIDC_CLIENT_ID',
  'OIDC_CLIENT_SECRET', 'NEXT_PUBLIC_ANALYTICS_SERVICE', 'NEXT_PUBLIC_ANALYTICS_ID',
  'APP_HOST', 'NEXTAUTH_URL', 'SITE_DEPLOYMENT_GUIDE_URL', 'DATABASE_URL', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL',
]) delete process.env[name];
process.env.SOCRATA_MCP_URL = 'https://socrata.fixture.example';
process.env.DATA_COMMONS_MCP_URL = 'https://dc.fixture.example/mcp';
process.env.BOSTON_OPENCONTEXT_MCP_URL = 'https://boston.fixture.example/mcp';
process.env.CKAN_MCP_URL = 'https://ckan.fixture.example/mcp';
process.env.NYC_CHARTER_HOSTING = 'sandbox';
process.env.NYC_CHECKBOOK_HOSTING = 'sandbox';
process.env.NYS_LEGISLATION_HOSTING = 'sandbox';
process.env.NYS_LEGISLATION_API_KEY = 'fixture-legislation-key';
process.env.EXECUTOR_DRIVER = 'none';
process.env.SOURCE_ROUTING = 'in-loop';
process.env.KV_REST_API_URL = 'https://kv.fixture.example';
process.env.KV_REST_API_TOKEN = 'fixture-kv-token';
process.env.RATE_LIMIT_SECRET = 'fixture';

const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const inventory = await load('lib/mcp/inventory.ts');
const flows = await load('lib/flows/statement.ts');
const groups = await load('lib/sources/reader-groups.ts');
const classes = await load('lib/sources/classes.ts');
const consent = await load('lib/sources/consent.ts');
const routingMode = await load('lib/mcp/routing-mode.ts');
const registry = await load('lib/mcp/registry.ts');
const consentRoute = await load('app/api/sources/consent/route.ts');
const gateModule = await load('lib/sources/consent-gate.ts');
const { CIVIC_MANIFEST } = (await import('@typedstandards/civic-typed-router')) as Mod;

const FILE = JSON.parse(fs.readFileSync(path.join(REPO, inventory.INVENTORY_FILE.path), 'utf8')) as Json;
const EIGHT: string[] = CIVIC_MANIFEST.map((entry: Json) => entry.sourceId);

const STATEMENT: Json = await flows.buildFlowsStatement();
const ROWS: Json[] = STATEMENT.sources;
const IDS: string[] = ROWS.map((row) => row.sourceId);

/** The server's classes over the manifest the statement was built from, limited to its rows. */
function serverClasses(): Array<{ id: string; members: string[] }> {
  return classes.sourceClasses(inventory.loadedInventory().admitted, IDS);
}

/** The client's blocks as classes: each block's class id (a source alone is its own) and its members. */
function clientClasses(): Array<{ id: string; members: string[] }> {
  return groups.readerBlocks(ROWS).map((block: Json) => (block.kind === 'group'
    ? { id: block.classId, members: block.members.map((m: Json) => m.sourceId) }
    : { id: block.source.base ?? block.source.sourceId, members: [block.source.sourceId] }));
}

test('B3-2 premise: the statement in force lists the 99 offerable sources of the file, HealthData.gov a Socrata pack among them', () => {
  assert.equal(ROWS.length, 99, `the statement lists ${ROWS.length} sources`);
  assert.equal(ROWS.find((row) => row.sourceId === 'healthdata-gov')?.base, 'socrata');
  const server = serverClasses();
  assert.equal(server.length, 7, `the server's classes: ${server.map((k) => `${k.id}(${k.members.length})`).join(', ')}`);
  assert.equal(server.find((k) => k.id === 'socrata')?.members.length, 93);
});

test('B3-2 (red): the client\'s groups come from each row\'s base: 7 blocks, Socrata\'s group of 93, equal to the server\'s classes', () => {
  const blocks = groups.readerBlocks(ROWS) as Json[];
  const alone = blocks.filter((block) => block.kind === 'alone').length;
  assert.equal(blocks.length, 7, `the client lists ${blocks.length} blocks, ${alone} of them alone`);
  const socrata = blocks.find((block) => block.kind === 'group' && block.classId === 'socrata');
  assert.equal(socrata?.members.length, 93, `Socrata's group holds ${socrata?.members.length}`);
  assert.equal(socrata?.name, 'Sources reached through Socrata');
  assert.deepEqual(clientClasses(), serverClasses());
});

test('B3-2 (red): the pause about HealthData.gov offers the class answer, n = 93, "Sources reached through Socrata"', () => {
  const scope = groups.pauseScope(ROWS, 'healthdata-gov') as Json;
  assert.equal(scope.kind, 'class', `pauseScope(healthdata-gov) = ${JSON.stringify(scope)}`);
  assert.equal(scope.classId, 'socrata');
  assert.equal(scope.n, 93);
  assert.equal(scope.phrase, 'sources reached through Socrata');
  assert.deepEqual(scope.members, serverClasses().find((k) => k.id === 'socrata')?.members);
});

test('B3-2 pin, the class key: a pack\'s class is its base\'s id, a server\'s its own', () => {
  for (const row of ROWS) {
    assert.equal(classes.classIdOf(row), row.base ?? row.sourceId, row.sourceId);
  }
});

test('B3-2 pin, the cookie at the hundred: the second form is 33 bytes and 11 per source, inside the 4,096 bound', () => {
  const states = Object.fromEntries(ROWS.map((row) => [row.sourceId, { state: 'on', since: '2026-12-01', version: row.version }]));
  const value = consent.encodeConsentCookie({ v: 2, flows: STATEMENT.version, states });
  assert.equal(Buffer.from(value, 'base64url').length, 33 + 11 * ROWS.length);
  assert.equal(consent.CONSENT_COOKIE_BOUND, 4096);
  assert.ok(consent.cookieFits(value), `a cookie naming all ${ROWS.length} sources takes ${consent.consentCookieSize(value)} bytes`);
  assert.deepEqual(Object.keys(consent.decodeConsentCookie(value, IDS)?.states ?? {}).sort(), [...IDS].sort(), 'every entry decodes to its source');
});

test('B3-2 pin, the pause threshold: twelve or fewer sources offer "all"; a thirteenth offers the class', () => {
  assert.equal(groups.PAUSE_CLASS_ANSWERS_ABOVE, 12);
  const socrataRows = ROWS.filter((row) => (row.base ?? row.sourceId) === 'socrata');
  assert.equal(groups.pauseScope(socrataRows.slice(0, 12), socrataRows[1].sourceId).kind, 'all');
  assert.equal(groups.pauseScope(socrataRows.slice(0, 13), socrataRows[1].sourceId).kind, 'class');
});

test('B3-2 pin, a new source is asked about first: a source with no stored state is Ask first in the directory set', () => {
  const set = routingMode.directorySet(registry.readMcpEnvFromProcess(), { enforced: true, states: { socrata: 'on', 'nyc-record': 'off' } }) as Json[];
  assert.equal(set.find((entry) => entry.sourceId === 'healthdata-gov')?.state, 'ask-first');
  assert.equal(set.find((entry) => entry.sourceId === 'socrata')?.state, 'on');
  assert.equal(set.some((entry) => entry.sourceId === 'nyc-record'), false, 'an Off source is left out');
});

// --- A consent given at the eight, read at the hundred, in both stores ------------------------------------------------

const DB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ORIGIN = 'https://site.fixture.example';

for (const store of ['cookie', 'row'] as const) {
  test(`B3-2: a consent given at the eight stays in force at the hundred (${store})`, async () => {
    const session = store === 'row' ? { user: { id: 'gh-fixture', dbId: DB } } : null;
    globals.__b3groups.rows.clear();
    let cookie: string | undefined;
    try {
      inventory.setInventoryForTests({ document: FILE, admit: EIGHT });
      const atEight: Json = await flows.buildFlowsStatement();
      const eightIds: string[] = atEight.sources.map((s: Json) => s.sourceId);
      assert.ok(eightIds.length <= 8 && eightIds.includes('nyc-record'), `premise: the app narrowed to the eight lists ${eightIds.join(', ')}`);
      const given = Object.fromEntries(eightIds.map((id, i) => [id, i % 2 === 0 ? 'on' : 'off']));
      globals.__b3groups.session = session;
      const response = (await consentRoute.PUT(new Request(`${ORIGIN}/api/sources/consent`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ states: given, flowsVersion: flows.statementHash(atEight) }),
      }))) as Response;
      assert.equal(response.status, 200, `premise: the consent was written at the eight: ${await response.clone().text()}`);
      cookie = response.headers.get('set-cookie')?.split(';')[0];

      inventory.setInventoryForTests(null);
      const decision = (await gateModule.consentInForce(
        new Request(`${ORIGIN}/api/compare-stream`, { method: 'POST', headers: cookie && store === 'cookie' ? { cookie } : {} }),
        session,
        { routing: 'in-loop', store: true },
      )) as Json;
      assert.equal(decision.ok, true, `the consent given at the eight is not in force at the hundred: ${JSON.stringify(decision.payload ?? decision).slice(0, 400)}`);
      assert.equal(decision.statement.sources.length, 99, 'premise: the gate read the statement at the hundred');
      for (const [id, state] of Object.entries(given)) assert.equal(decision.states[id], state, `${id} keeps its state`);
      assert.equal(Object.hasOwn(decision.states, 'healthdata-gov'), false, 'a source the eight never named has no stored state');
    } finally {
      inventory.setInventoryForTests(null);
      globals.__b3groups.session = null;
    }
  });
}
