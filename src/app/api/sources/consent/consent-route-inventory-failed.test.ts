// S6 B3, the consent route on a failed inventory check (contract r2 §4, "The consent route (S6, F8)"; r1 §2 F8).
//
// THE CRITERION. On a failed check, the PUT states and PUT change handlers, in both stores, and PATCH signed in answer
// 503 in the words and code GET answers. DELETE and PATCH signed out keep their answers, 200 and 400 `no_notices`, and
// neither reads the inventory.
//
// WHAT IS DRIVEN. The real route module (`route.ts`), each handler called with a real `Request`, on the surface harness's
// stubs (the session, the consent row store). The check is failed through the loader's test hook: the file's own document
// with ONE byte changed, checked against the file's hash, so `loadedInventory()` throws `InventoryIntegrityError`, as a
// deployment whose file was altered would.
//
// WHAT MAKES IT ABLE TO FAIL. Each handler is driven with a body that reaches the inventory read (a valid shape), so a
// handler that reads it unguarded throws here. The GET's answer is read first and the others are compared with it, not
// with words written here. The same PUT, PUT change and PATCH are driven with the check passing and are shown NOT to
// answer 503, so a route that answered 503 always would fail. DELETE and PATCH signed out are driven under the failed
// check: a handler that read the inventory would throw or answer 503 there.
//
// RED at the head before this item: the five throws of r1 F8 (PUT states, both stores; PUT change, both stores; PATCH
// signed in), each an `InventoryIntegrityError` out of `current()`.
//
// Run with: npm test

import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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

const inventory = await load('lib/mcp/inventory.ts');
const route = await load('app/api/sources/consent/route.ts');

const FILE = path.join(SRC, 'lib', 'mcp', 'inventory', 'civic-inventory.2026-12-20.1.json');
const RAW = fs.readFileSync(FILE, 'utf8');
assert.ok(RAW.includes('Chicago Open Data'), 'premise: the file names "Chicago Open Data"');
const CHANGED = JSON.parse(RAW.replace('Chicago Open Data', 'Chicagp Open Data'));

const ORIGIN = 'https://site.fixture.example';
const DB_ID = '5e775e77-5e77-4e77-8e77-5e775e775e77';
const SIGNED_IN = () => { sessions.server = { user: { id: 'gh-fixture-account', dbId: DB_ID } }; };
const SIGNED_OUT = () => { sessions.server = null; };
const FAIL = () => inventory.setInventoryForTests({ document: CHANGED });
afterEach(() => {
  inventory.setInventoryForTests(null);
  sessions.rows.clear();
  SIGNED_OUT();
});

const req = (method: string, body?: unknown) =>
  new Request(`${ORIGIN}/api/sources/consent`, { method, headers: { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const PUT_STATES = { states: { socrata: 'on' }, flowsVersion: 'fixture-version' };
const PUT_CHANGE = { change: { scope: 'source', sourceId: 'socrata', state: 'on' }, flowsVersion: 'fixture-version' };
const PATCH_BODY = { flowsVersion: 'fixture-version' };

/** A handler's answer; a throw is caught and returned as such, so the red names it. */
async function answer(handler: (r: Request) => Promise<Response>, request: Request): Promise<{ status: number; body: Record<string, unknown> } | { threw: string }> {
  try {
    const response = await handler(request);
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  } catch (error) {
    return { threw: `${(error as Error).name}: ${(error as Error).message}` };
  }
}

/** What GET answers on the failed check: the words and code the others must answer in. */
async function getAnswer(): Promise<{ status: number; body: Record<string, unknown> }> {
  const got = await answer(route.GET, req('GET'));
  assert.ok(!('threw' in got), `premise: GET threw: ${JSON.stringify(got)}`);
  return got as { status: number; body: Record<string, unknown> };
}

test('F8 premise: on the failed check GET answers 503, with the inventory error\'s words and code', async () => {
  FAIL();
  const got = await getAnswer();
  assert.equal(got.status, 503);
  assert.equal(typeof got.body.error, 'string');
  assert.equal(got.body.code, new inventory.InventoryIntegrityError('x').code);
});

const DRIVES: Array<{ name: string; who: () => void; method: 'PUT' | 'PATCH'; body: unknown }> = [
  { name: 'PUT states, signed out (the cookie)', who: SIGNED_OUT, method: 'PUT', body: PUT_STATES },
  { name: 'PUT states, signed in (the row)', who: SIGNED_IN, method: 'PUT', body: PUT_STATES },
  { name: 'PUT change, signed out (the cookie)', who: SIGNED_OUT, method: 'PUT', body: PUT_CHANGE },
  { name: 'PUT change, signed in (the row)', who: SIGNED_IN, method: 'PUT', body: PUT_CHANGE },
  { name: 'PATCH, signed in', who: SIGNED_IN, method: 'PATCH', body: PATCH_BODY },
];

for (const drive of DRIVES) {
  test(`F8: ${drive.name} answers 503 in GET's words and code on the failed check`, async () => {
    FAIL();
    const expected = await getAnswer();
    drive.who();
    const got = await answer(route[drive.method], req(drive.method, drive.body));
    assert.ok(!('threw' in got), `${drive.name} threw: ${JSON.stringify(got)}`);
    assert.deepEqual(got, expected);
  });

  test(`F8 control: ${drive.name} does not answer 503 with the check passing`, async () => {
    drive.who();
    const got = await answer(route[drive.method], req(drive.method, drive.body));
    assert.ok(!('threw' in got), `${drive.name} threw with the check passing: ${JSON.stringify(got)}`);
    assert.notEqual((got as { status: number }).status, 503);
  });
}

test('F8: DELETE keeps its answer, 200, in both stores, and does not read the inventory (driven on the failed check)', async () => {
  FAIL();
  SIGNED_OUT();
  const out = await answer(route.DELETE, req('DELETE'));
  assert.deepEqual(out, { status: 200, body: { inForce: false, store: 'cookie' } });
  SIGNED_IN();
  const inn = await answer(route.DELETE, req('DELETE'));
  assert.deepEqual(inn, { status: 200, body: { inForce: false, store: 'row' } });
});

test('F8: PATCH signed out keeps its answer, 400 no_notices, and does not read the inventory (driven on the failed check)', async () => {
  FAIL();
  SIGNED_OUT();
  const got = await answer(route.PATCH, req('PATCH', PATCH_BODY));
  assert.ok(!('threw' in got), `PATCH signed out threw: ${JSON.stringify(got)}`);
  assert.equal((got as { status: number }).status, 400);
  assert.equal((got as { body: Record<string, unknown> }).body.code, 'no_notices');
});
