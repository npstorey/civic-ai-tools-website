// S6 B3, B3-3 (npstorey/civic-ai-tools#346; contract r2 §4): enabling the Socrata group at the hundred, signed out, writes
// a cookie that fits.
//
// THE CRITERION. Signed out, enabling the Socrata group at the hundred through the class `PUT change` writes a cookie that
// fits: 1,429 bytes for 93 (the name, the `=` and the value, as `consentCookieSize` counts them against the 4,096 bound).
//
// WHAT IS DRIVEN. The real consent route (`route.ts`): GET for the version, the first consent's Allow (`PUT states`, one
// source given, so the cookie starts with one entry), then the class `PUT change` with the cookie that Allow set, all
// with real `Request`s on the surface harness's stubs, at the hundred (the inventory file as the app loads it, the
// Socrata address set).
//
// WHAT MAKES IT ABLE TO FAIL (the criterion's red). The same drive with 182 example packs planted over Socrata (through
// the statement's test hook, A14, on top of the loaded inventory's own inputs), so the class holds 275: its cookie would
// be 4,099 bytes, and the route answers 422 `consent_cookie_full` and sets no cookie. The 93 entries are read back from
// the cookie's own bytes (33 + 11 per entry), not inferred.
//
// Run with: npm test

import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CONSENT_SURFACE_STUBS, SRC, registerSurfaceHooks, sessions } from '../../../../components/sources/surface-test-harness.ts';

registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS });

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const REPO = path.resolve(SRC, '..');

const { ENV_SPEC } = (await import(pathToFileURL(path.join(REPO, 'scripts', 'preflight-env.mjs')).href)) as { ENV_SPEC: { name: string }[] };
for (const name of [...ENV_SPEC.map((row) => row.name), 'http_proxy', 'https_proxy', 'no_proxy']) delete process.env[name];
Object.assign(process.env, { RATE_LIMIT_SECRET: 'fixture', SOCRATA_MCP_URL: 'https://socrata.fixture.example/mcp', EXECUTOR_DRIVER: 'none' });

const route = await load('app/api/sources/consent/route.ts');
const flows = await load('lib/flows/statement.ts');
const consent = await load('lib/sources/consent.ts');
const groups = await load('lib/sources/reader-groups.ts');

const ORIGIN = 'https://site.fixture.example';
afterEach(() => {
  flows.setFlowsSourceInputsForTests(null);
  sessions.rows.clear();
  sessions.server = null;
});

const req = (method: string, body?: unknown, cookie?: string) =>
  new Request(`${ORIGIN}/api/sources/consent`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

/** The `name=value` pair a `Set-Cookie` header sets, or null. */
const pairOf = (response: Response): string | null => {
  const header = response.headers.get('set-cookie');
  return header === null ? null : header.split(';')[0];
};

/** GET's version, the first consent's Allow for the Socrata source alone, then the class change On. */
async function enableSocrataGroup(): Promise<{ first: Response; change: Response; firstPair: string }> {
  sessions.server = null;
  const got = await route.GET(req('GET'));
  const { flowsVersion } = (await got.json()) as { flowsVersion: string };
  const first = await route.PUT(req('PUT', { states: { socrata: 'on' }, flowsVersion }));
  assert.equal(first.status, 200, `premise: the first consent was written: ${await first.clone().text()}`);
  const firstPair = pairOf(first);
  assert.ok(firstPair, 'premise: the first consent set a cookie');
  const change = await route.PUT(req('PUT', { change: { scope: 'class', classId: 'socrata', state: 'on' }, flowsVersion }, firstPair));
  return { first, change, firstPair };
}

/** The Socrata class as the routes group it, at the inputs in force. */
async function socrataClass(): Promise<number> {
  const statement = await flows.buildFlowsStatement();
  const block = groups.readerBlocks(statement.sources).find((b: Mod) => b.kind === 'group' && b.classId === 'socrata');
  return block ? block.members.length : 0;
}

test('B3-3: signed out, the class PUT change enabling the Socrata group at the hundred writes a cookie of 1,429 bytes for 93', async () => {
  assert.equal(await socrataClass(), 93, 'premise: the Socrata group holds 93 at the hundred');
  const { change } = await enableSocrataGroup();
  assert.equal(change.status, 200, await change.clone().text());
  const pair = pairOf(change);
  assert.ok(pair, 'the class change set no cookie');
  const value = pair.slice(`${consent.CONSENT_COOKIE_NAME}=`.length);
  assert.equal(consent.consentCookieSize(value), 1429);
  assert.equal(pair.length, 1429);
  const bytes = Buffer.from(value, 'base64url');
  assert.equal(bytes[0], 2, 'the second form');
  assert.equal((bytes.length - 33) / 11, 93, 'the cookie does not hold 93 entries');
  const states = ((await change.json()) as { states: Record<string, { state: string }> }).states;
  assert.equal(Object.values(states).filter((s) => s.state === 'on').length, 93);
});

test('B3-3 red, planted: with 182 example packs over Socrata (the class at 275) the same change does not fit, answers 422 consent_cookie_full and sets no cookie', async () => {
  const real = flows.flowsSourceInputs();
  const socrata = real.manifest.find((e: Mod) => e.sourceId === 'socrata');
  const pack = real.manifest.find((e: Mod) => e.sourceId === 'healthdata-gov');
  assert.ok(socrata && pack, 'premise: the loaded inventory holds the Socrata source and HealthData.gov');
  const extra = Array.from({ length: 182 }, (_, i) => ({
    ...pack,
    sourceId: `example-pack-${String(i).padStart(3, '0')}`,
    alias: `example_pack_${i}`,
    displayName: `Example pack ${i}`,
  }));
  const extraIds = new Set(extra.map((e) => e.sourceId));
  flows.setFlowsSourceInputsForTests({
    manifest: [...real.manifest, ...extra],
    variantInForce: (entry: Mod) => real.variantInForce(extraIds.has(entry.sourceId) ? pack : entry),
    addressFor: (id: string) => real.addressFor(extraIds.has(id) ? 'healthdata-gov' : id),
  });
  assert.equal(await socrataClass(), 275, 'premise: the planted class holds 275');
  const { change } = await enableSocrataGroup();
  assert.equal(change.status, 422, await change.clone().text());
  assert.equal(((await change.json()) as { code: string }).code, 'consent_cookie_full');
  assert.equal(pairOf(change), null, 'a refused change set a cookie');
});
