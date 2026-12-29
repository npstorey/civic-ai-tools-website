// One answer for a record's lifecycle (specification v0.1.21 sections 6.2, 8.10 and 9.2, checks #2, #10 and #14): the
// verify route, the record page's read and verify-core called directly agree, and a route that writes stops before it
// writes when the record's history could not be read.
//
// WHAT IS DRIVEN. The real verify, withdraw, reinstate, publish and map-send route handlers, the real resolver
// (`src/lib/evidence/lifecycle.ts`), the real node builder and signing under keys made in this process, and verify-core.
// The seams replaced: `next-auth` and `@/lib/auth` (the session), `@/lib/db` (one record, one user, a statement table,
// in memory), `@/lib/storage` (an in-memory blob map) and the served registry file (one the test fills). `fetch` is
// recorded: it answers the map provider's address and refuses every other, so the timestamp and log requests fail and
// are seen.
//
// THE COMPARISON is of whole results. The route's reply is compared member by member with `verifyRecord` run on the same
// bytes, and the lifecycle with `verifyLifecycleChain`, given the inputs each case of `lifecycle-parity-fixture.ts`
// states by hand. A node that cannot be fetched goes to verify-core as an entry that holds no node.
//
// "NOTHING IS WRITTEN" is read as: the record row unchanged, no statement row, no blob put or deleted, and no request
// out. Every signature these routes make is followed by a timestamp request, so no request means no signature.
// The control for each is the same route with the history read, where all of these do change.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as nodeModule from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  fixturePackage, parityCases, registryEntry, signHash, statement, statementRow,
  type FixtureKey, type FixtureRegistryEntry, type FixtureStatement, type ParityCase,
} from '../../lib/evidence/lifecycle-parity-fixture.ts';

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

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, '..', '..');
const STUB_PREFIX = 'file:///lifecycle-one-answer-stub/';
const STORAGE_INDEX = path.join(SRC, 'lib/storage/index.ts');

const STUB_SOURCE: Record<string, string> = {
  'next-auth': `export async function getServerSession() { return globalThis.__lc.session; }`,
  '@/lib/auth': `export const authOptions = {};`,
  '@/lib/db': `
    import { evidenceRecords, attestationNodes, users } from '@/lib/db/schema';
    const W = () => globalThis.__lc;
    function rowsOf(table) {
      if (table === users) return [{ id: W().userId }];
      if (table === evidenceRecords) return [{ ...W().record }];
      if (table === attestationNodes) {
        if (W().queryFails) throw new Error('fixture: the statement table did not answer');
        return W().nodes.map((n) => ({ ...n }));
      }
      throw new Error('fixture: unexpected table');
    }
    export const db = {
      select() {
        let table;
        const chain = {
          from(t) { table = t; return chain; },
          where() { return chain; },
          orderBy() { return chain; },
          limit: async (n) => rowsOf(table).slice(0, n),
          then: (resolve, reject) => Promise.resolve().then(() => rowsOf(table)).then(resolve, reject),
        };
        return chain;
      },
      insert(table) {
        return { values: async (v) => {
          if (table !== attestationNodes) throw new Error('fixture: unexpected insert');
          for (const row of Array.isArray(v) ? v : [v]) W().nodes.push({ ...row, createdAt: new Date() });
        } };
      },
      update(table) {
        return { set: (v) => ({ where: () => {
          if (table !== evidenceRecords) throw new Error('fixture: unexpected update');
          Object.assign(W().record, v);
          const done = Promise.resolve([{ id: W().record.id }]);
          return { returning: () => done, then: (resolve, reject) => done.then(resolve, reject) };
        } }) };
      },
    };`,
  '@/lib/storage': `
    const W = () => globalThis.__lc;
    const text = (url) => (W().blobs.has(url) ? JSON.stringify(W().blobs.get(url)) : null);
    export async function putPackage(id, pkg) { const url = 'https://storage.invalid/' + id; W().touched.push('put ' + url); W().blobs.set(url, JSON.parse(JSON.stringify(pkg))); return url; }
    export async function getPackage(url) { const t = text(url); return t === null ? null : JSON.parse(t); }
    export async function getPackageText(url) { return text(url); }
    export async function deletePackageBlob(url) { W().touched.push('delete ' + url); W().blobs.delete(url); }
    export async function findBlob() { return null; }
    export async function putBlob() { throw new Error('fixture: no blob put'); }
    export async function getBlobText() { return null; }
    export async function listBlobs() { return { items: [], hasMore: false }; }
    export async function deleteBlob() { throw new Error('fixture: no blob deleted'); }`,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.prototype.hasOwnProperty.call(STUB_SOURCE, specifier)) {
      return { url: `${STUB_PREFIX}${encodeURIComponent(specifier)}.mjs`, format: 'module', shortCircuit: true };
    }
    if (specifier === 'next/server') return nextResolve('next/server.js', context);
    if (/^next\/[a-z-]+$/.test(specifier)) return nextResolve(`${specifier}.js`, context);
    const parent = (context as { parentURL?: string }).parentURL;
    if (specifier.startsWith('.') && parent?.startsWith('file:') && path.resolve(path.dirname(fileURLToPath(parent)), specifier) === STORAGE_INDEX) {
      return { url: `${STUB_PREFIX}${encodeURIComponent('@/lib/storage')}.mjs`, format: 'module', shortCircuit: true };
    }
    if (specifier.startsWith('@/')) {
      const base = path.join(SRC, specifier.slice(2));
      for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        try {
          if (fs.statSync(candidate).isFile()) return { url: pathToFileURL(candidate).href, shortCircuit: true };
        } catch { /* next candidate */ }
      }
      throw new Error(`lifecycle test hook: cannot resolve ${specifier}`);
    }
    if (specifier.startsWith('.') && !path.extname(specifier) && parent?.startsWith('file:')) {
      const base = path.resolve(path.dirname(fileURLToPath(parent)), specifier);
      for (const candidate of [`${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        if (fs.existsSync(candidate)) return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
  load(loadUrl, context, nextLoad) {
    if (loadUrl.startsWith(STUB_PREFIX)) {
      const key = decodeURIComponent(loadUrl.slice(STUB_PREFIX.length).replace(/\.mjs$/, ''));
      return { format: 'module', source: STUB_SOURCE[key], shortCircuit: true };
    }
    if (loadUrl.startsWith('file:') && loadUrl.endsWith('.json') && !loadUrl.includes('/node_modules/')) {
      // The served registry is the one the test fills; every other file is itself.
      if (loadUrl.endsWith('/evidence-public-keys.json')) {
        return { format: 'module', source: 'export default globalThis.__lc.registry;', shortCircuit: true };
      }
      const json = fs.readFileSync(fileURLToPath(loadUrl), 'utf8');
      return { format: 'module', source: `export default ${json};`, shortCircuit: true };
    }
    return nextLoad(loadUrl, context);
  },
});

type Row = Record<string, unknown>;
interface Globals {
  session: unknown; userId: string; record: Row; nodes: Row[]; blobs: Map<string, unknown>;
  touched: string[]; queryFails: boolean; registry: { keys: FixtureRegistryEntry[] };
}
const USER_ID = 'a1000000-0000-4000-8000-000000000001';
const G: Globals = {
  session: { user: { id: 'gh-fixture' } }, userId: USER_ID, record: {}, nodes: [], blobs: new Map(),
  touched: [], queryFails: false, registry: { keys: [] },
};
(globalThis as unknown as { __lc: Globals }).__lc = G;

const PROVIDER = 'https://maps.fixture.invalid';
const FETCHED: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  FETCHED.push(url);
  if (url.startsWith(PROVIDER)) {
    return new Response(JSON.stringify({ url: `${PROVIDER}/m/fixture`, expiresAt: '2026-12-12T00:00:00.000Z', editToken: 'fixture' }), { status: 201, headers: { 'content-type': 'application/json' } });
  }
  throw new TypeError('fetch failed');
}) as typeof fetch;

// --- The environment: a key made here, the reference identity, the map setting on -----------------------------------

const { REFERENCE_IDENTITY_ENV, REFERENCE_SIGNER_IDENTITY, REFERENCE_SITE_ORIGIN } = await import('../../lib/evidence/reference-identity-fixture.ts');
for (const name of Object.keys(process.env)) {
  if (/^(PUBLISHER|EVIDENCE)_/.test(name)) delete process.env[name];
}
for (const name of ['SITE_SEAL_ONLY', 'APP_HOST', 'MARKETING_HOST', 'HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy']) delete process.env[name];
for (const [name, value] of Object.entries(REFERENCE_IDENTITY_ENV)) process.env[name.replace(/^EVIDENCE_/, 'PUBLISHER_')] = value;
process.env.SITE_OUTPUT_FORMAT = 'on';
const pair = crypto.generateKeyPairSync('ed25519');
const SITE_KEY: FixtureKey = {
  privateKeyB64: pair.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
  publicKey: pair.publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
  kid: 'fixture:site-key',
};
process.env.PUBLISHER_SIGNING_KEY = SITE_KEY.privateKeyB64;
process.env.PUBLISHER_KEY_ID = SITE_KEY.kid;

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Handler = (request: Request, ctx: { params: Promise<{ slug: string }> }) => Promise<Response>;
const { NextRequest } = (await import('next/server')) as unknown as { NextRequest: new (input: string, init?: RequestInit) => Request };
const verifyRoute = (await import('./evidence/[slug]/verify/route.ts')) as unknown as { GET: Handler };
const withdrawRoute = (await import('./evidence/[slug]/withdraw/route.ts')) as unknown as { POST: Handler };
const reinstateRoute = (await import('./evidence/[slug]/reinstate/route.ts')) as unknown as { POST: Handler };
const publishRoute = (await import('./evidence/[slug]/publish/route.ts')) as unknown as { POST: Handler };
const mapRoute = (await import('./map-send/route.ts')) as unknown as { POST: (request: Request) => Promise<Response> };
const { setMapProviderForTests } = (await import('../../lib/output-format/map-send.ts')) as Mod;
setMapProviderForTests({ base: PROVIDER, timeoutMs: 1000 });
const { resolveRecordAttestations, loadCarriedLifecycleAttestations } = (await import('../../lib/evidence/lifecycle.ts')) as Mod;
const { clearTrustRegistryCache } = (await import('../../lib/evidence/verify.ts')) as Mod;
const { verifyRecord, verifyLifecycleChain, rejectingChecks } = (await import('@typedstandards/verify-core')) as Mod;

const SLUG = 'a-fixture-record';
const PACKAGE_KEY = 'https://storage.invalid/sealed/record';

function hold(c: Pick<ParityCase, 'pkg' | 'packageHash' | 'registry' | 'statements'> & { signature: unknown }, over: Row = {}): void {
  G.registry.keys = c.registry;
  clearTrustRegistryCache();
  G.queryFails = false;
  G.touched = [];
  FETCHED.length = 0;
  G.blobs = new Map([[PACKAGE_KEY, c.pkg]]);
  G.nodes = c.statements.map((s, i) => {
    const key = `https://storage.invalid/statement-${i}`;
    if (s.stored) G.blobs.set(key, s.node);
    return statementRow(s, c.packageHash, key);
  });
  G.record = {
    id: 'record-1', slug: SLUG, creatorId: USER_ID, visibility: 'public',
    basePackageHash: c.packageHash, basePackageStorageKey: PACKAGE_KEY,
    basePackageSignature: c.signature ? JSON.stringify({ nodeId: c.packageHash, ...(c.signature as Row) }) : null,
    basePackageRfc3161Timestamp: null, basePackageRekorEntryId: null, basePackageRekorInclusionProof: null, basePackageRekorEntryBody: null,
    withdrawnAt: null, withdrawnReason: null, withdrawalSignature: null, withdrawalTimestamp: null,
    reinstatedAt: null, reinstatedReason: null, reinstatementSignature: null, reinstatementTimestamp: null,
    ...over,
  };
}

const params = () => ({ params: Promise.resolve({ slug: SLUG }) });
async function verifyReply(): Promise<Mod> {
  const res = await verifyRoute.GET(new NextRequest(`${REFERENCE_SITE_ORIGIN}/api/records/${SLUG}/verify`), params());
  assert.equal(res.status, 200);
  return (await res.json()) as Mod;
}
const json = (v: unknown) => JSON.parse(JSON.stringify(v)) as Mod;

/** verify-core's own answer for a case: the statements it carries, with no node where none can be fetched. */
function libraryLifecycle(c: ParityCase): Mod | null {
  if (c.statements.length === 0) return null;
  return verifyLifecycleChain(
    c.statements.map((s) => ({ node: s.stored ? s.node : null, nodeId: s.nodeId, signature: s.signature, hasTimestamp: false, hasRekor: false })),
    c.packageHash,
    c.signerIdentifier,
    { ...(c.recordKeyCounts ? { targetPublicKey: c.signature!.publicKey } : {}), registry: { keys: c.registry }, registryProvenance: 'declared-url' },
  );
}
function libraryResult(c: ParityCase): Promise<Mod> {
  const lifecycleResolution = libraryLifecycle(c);
  return verifyRecord(
    { package: c.pkg, packageHash: c.packageHash, signature: c.signature },
    { registry: { keys: c.registry }, registryProvenance: 'declared-url', ...(lifecycleResolution ? { lifecycleResolution } : {}) },
  );
}

// --- Criteria 2 and 3: the fixture set through both doors ----------------------------------------------------------

/** The reply's members that a `verifyRecord` result holds under the same name. */
const SAME_NAME = [
  'hashMatch', 'envelopeIntegrity', 'signatureValid', 'signatureFailReason', 'rekorVerified', 'rekorInclusion', 'rekorCheck', 'rekorTime',
  'rekorIntegratedTime', 'hasTimestamp', 'rfc3161', 'keyTrust', 'blobRefsVerified', 'blobRefs', 'contentCanonicalization', 'contentHash',
  'nodeId', 'typeResolution', 'signerIdentity', 'signingKeyIdConsistency', 'captureMethodVocab', 'contentProfile', 'systemPrompt', 'lifecycle',
] as const;

for (const c of parityCases()) {
  test(`one answer: the verify route and verify-core agree on ${c.name}`, async () => {
    hold(c);
    const reply = await verifyReply();
    const library = await libraryResult(c);
    // The premises: verify-core reads the case as its name says.
    assert.equal(library.lifecycle.status, c.expect.status, 'verify-core\'s status');
    assert.equal(rejectingChecks(library).length > 0, c.expect.rejected, 'verify-core rejects the record or does not');

    const { details, lifecycleHistoryState, ...rest } = reply;
    const expected = json(Object.fromEntries(SAME_NAME.map((name) => [name, library[name]])));
    assert.deepEqual(rest, expected);
    assert.equal(lifecycleHistoryState, c.expect.state);
    assert.deepEqual(details, json({
      storedHash: c.packageHash, recomputedHash: library.recomputedHash, hasSigning: library.hasSigning,
      hasRekor: library.hasRekor, rekor: library.rekorDetails, kid: library.kid,
    }));
    assert.deepEqual(rejectingChecks(reply), rejectingChecks(library), 'the reply holds what the rejecting rule reads');
  });

  test(`one answer: the record page's read and verify-core agree on ${c.name}`, async () => {
    hold(c);
    const read = await resolveRecordAttestations(G.record, async () => c.pkg);
    const library = libraryLifecycle(c) ?? { status: 'active', source: 'none', chain: [] };
    assert.deepEqual(json(read.lifecycle), json(library));
    assert.equal(read.state, c.expect.state);
  });
}

test('one answer: a reply keeps every member it had', async () => {
  hold(parityCases()[0]);
  const reply = await verifyReply();
  for (const name of [
    'hashMatch', 'signatureValid', 'rekorVerified', 'rekorInclusion', 'hasTimestamp', 'rfc3161', 'keyTrust', 'blobRefsVerified', 'blobRefs',
    'contentCanonicalization', 'contentHash', 'nodeId', 'typeResolution', 'signerIdentity', 'captureMethodVocab', 'lifecycle', 'details',
  ]) assert.ok(name in reply, name);
  assert.deepEqual(Object.keys(reply.details).sort(), ['hasRekor', 'hasSigning', 'kid', 'recomputedHash', 'rekor', 'storedHash']);
});

test('one answer: no value of a row stands in for the signed node\'s own', async () => {
  const c = parityCases()[1];
  hold(c);
  for (const n of G.nodes) {
    n.signer = { bindingTier: 'platform', identifier: 'platform:row-value', displayName: 'Row value' };
    n.payload = { reason: 'row value', effectiveAt: '2020-01-01T00:00:00.000Z', priorWithdrawalNodeId: 'row value' };
    n.createdAt = new Date('2020-01-01T00:00:00.000Z');
  }
  const { lifecycle } = await resolveRecordAttestations(G.record, async () => c.pkg);
  assert.deepEqual(json(lifecycle), json(libraryLifecycle(c)));
  hold(parityCases()[4]);
  const unfetched = await resolveRecordAttestations(G.record, async () => c.pkg);
  assert.deepEqual(unfetched.lifecycle.chain, [], 'a row whose node was not fetched adds no event');
});

// --- Section 8.10.4 and the three states ----------------------------------------------------------------------------

const WITHDRAWN_COLUMNS = { withdrawnAt: new Date('2026-05-01T00:00:00.000Z'), withdrawnReason: 'column withdrawal' };

test('history state: a record with no statement row reads "none", and its columns are still read (section 8.10.4)', async () => {
  const c = parityCases()[3];
  hold(c, WITHDRAWN_COLUMNS);
  const read = await resolveRecordAttestations(G.record, async () => { throw new Error('the package is not needed'); });
  assert.deepEqual([read.state, read.lifecycle.status, read.lifecycle.source], ['none', 'withdrawn', 'legacy-columns']);
});

test('history state: publication rows alone read "none", and a withdrawal in the columns still stands (section 8.10.4)', async () => {
  const key = SITE_KEY;
  const { pkg, packageHash } = fixturePackage(key, REFERENCE_SIGNER_IDENTITY, 'publication-only');
  const publishes = statement(key, { type: 'attestation/publishes/v1', targetNodeId: packageHash, signer: REFERENCE_SIGNER_IDENTITY, publicationHost: 'fixture.invalid', createdAt: '2026-11-02T00:00:00.000Z' });
  for (const stored of [true, false]) {
    hold({ pkg, packageHash, signature: signHash(packageHash, key), registry: [], statements: [{ ...publishes, stored }] }, WITHDRAWN_COLUMNS);
    const read = await resolveRecordAttestations(G.record, async () => pkg);
    assert.equal(read.state, 'none', `a publication row ${stored ? 'fetched' : 'not fetched'} does not make the history unreadable`);
    assert.deepEqual([read.lifecycle.status, read.lifecycle.source], ['withdrawn', 'legacy-columns']);
  }
});

test('history state: a query that fails reads "unreadable", never "none"', async () => {
  const c = parityCases()[3];
  hold(c);
  G.queryFails = true;
  const read = await resolveRecordAttestations(G.record, async () => c.pkg);
  assert.equal(read.state, 'unreadable');
  assert.equal((await verifyReply()).lifecycleHistoryState, 'unreadable');
});

test('history state: a statement read without the record\'s package reads "unreadable"', async () => {
  const c = parityCases()[1];
  hold(c);
  assert.equal((await resolveRecordAttestations(G.record, async () => null)).state, 'unreadable');
  assert.equal((await resolveRecordAttestations(G.record, async () => { throw new Error('fixture: no store'); })).state, 'unreadable');
  assert.equal((await resolveRecordAttestations(G.record, async () => c.pkg)).state, 'read');
});

test('history state: a row whose node was fetched and does not hold is "read", and rejects the record (section 8.8.1)', async () => {
  const c = parityCases()[1];
  hold(c);
  const [altered] = c.statements;
  G.blobs.set('https://storage.invalid/statement-0', { ...altered.node, reason: 'altered after signing' });
  const reply = await verifyReply();
  assert.equal(reply.lifecycleHistoryState, 'read');
  assert.equal(reply.lifecycle.failedAttestations?.length, 1);
  assert.ok((rejectingChecks(reply) as Array<{ check: string }>).some((r) => r.check === '#10'));
});

test('one answer: the record\'s own key counts only when the record\'s signature verifies under it (section 8.10.1)', async () => {
  const c = parityCases()[6];
  const other = signHash('f'.repeat(64), SITE_KEY);
  hold({ ...c, signature: { ...c.signature!, signature: other.signature } });
  const read = await resolveRecordAttestations(G.record, async () => c.pkg);
  assert.equal(read.state, 'read');
  assert.equal(read.lifecycle.status, 'active');
  assert.equal(read.lifecycle.chain[0]?.signerMatchesTarget, false);
});

test('carried statements: a query that fails is thrown, never an empty list, and a node left out is logged', async () => {
  const c = parityCases()[1];
  hold(c);
  G.queryFails = true;
  await assert.rejects(loadCarriedLifecycleAttestations(c.packageHash), /the statement table did not answer/);
  hold(c);
  const warned: string[] = [];
  const warn = console.warn;
  console.warn = (...args: unknown[]) => { warned.push(args.join(' ')); };
  try {
    assert.equal((await loadCarriedLifecycleAttestations(c.packageHash)).length, c.statements.length);
    assert.deepEqual(warned, [], 'control: every node carried, nothing logged');
    G.blobs.delete('https://storage.invalid/statement-0');
    assert.equal((await loadCarriedLifecycleAttestations(c.packageHash)).length, c.statements.length - 1);
  } finally {
    console.warn = warn;
  }
  assert.equal(warned.length, 1);
  assert.match(warned[0], /^\[lifecycle\] 1 of \d+ signed statements could not be fetched/);
});

// --- Criterion 5: each route that writes, in each state -------------------------------------------------------------

const REFUSAL = "This record's status history could not be read, so nothing was changed. Try again.";
const MAP = {
  name: 'The 1 mapped row from dataset pts1-0001', description: '', basemap: null, extent: { zoom: { mode: 'range', min: 0, max: 22 } }, view: null, legend: null,
  features: [{ type: 'Feature', id: '1', geometry: { type: 'Point', coordinates: [-73.990001, 40.712801] }, properties: { name: 'Noise' } }],
};

type History = 'none' | 'withdrawn' | 'reinstated';
function siteRecord(history: History, over: Row = {}): FixtureStatement[] {
  const base = fixturePackage(SITE_KEY, REFERENCE_SIGNER_IDENTITY, 'site-record').pkg;
  delete base.contentHash;
  const pkg: Row = { ...base, extensions: { 'org.civicaitools.output-format': { preset: { id: 'plain-map', version: '1' }, outcome: { drawn: true }, counts: { returned: 1, drawn: 1, withoutLocation: 0, beyondCap: 0 }, map: MAP } } };
  const packageHash = crypto.createHash('sha256').update(JSON.stringify(pkg), 'utf8').digest('hex');
  const withdrawal = statement(SITE_KEY, { type: 'attestation/withdraws/v1', targetNodeId: packageHash, signer: REFERENCE_SIGNER_IDENTITY, reason: 'fixture withdrawal', createdAt: '2026-11-02T00:00:00.000Z' });
  const reinstatement = statement(SITE_KEY, { type: 'attestation/reinstates/v1', targetNodeId: packageHash, signer: REFERENCE_SIGNER_IDENTITY, reason: 'fixture reinstatement', priorWithdrawalNodeId: withdrawal.nodeId, createdAt: '2026-11-03T00:00:00.000Z' });
  const statements = history === 'none' ? [] : history === 'withdrawn' ? [withdrawal] : [withdrawal, reinstatement];
  hold({ pkg, packageHash, signature: signHash(packageHash, SITE_KEY), registry: [registryEntry(SITE_KEY, REFERENCE_SIGNER_IDENTITY.identifier)], statements: statements.map((s) => ({ ...s, stored: true })) }, over);
  return statements;
}

async function post(handler: Handler, body: unknown): Promise<{ status: number; body: Mod }> {
  const res = await handler(new NextRequest(`${REFERENCE_SITE_ORIGIN}/api/records/${SLUG}/action`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), params());
  return { status: res.status, body: (await res.json()) as Mod };
}
const withdraw = () => post(withdrawRoute.POST, { reason: 'fixture' });
const reinstate = () => post(reinstateRoute.POST, { reason: 'fixture' });
const publish = () => post(publishRoute.POST, { runEvaluation: false });
async function sendMap(): Promise<{ status: number; body: Mod }> {
  const res = await mapRoute.POST(new NextRequest(`${REFERENCE_SITE_ORIGIN}/api/map-send`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: REFERENCE_SITE_ORIGIN, 'sec-fetch-site': 'same-origin' }, body: JSON.stringify({ record: SLUG }),
  }));
  return { status: res.status, body: (await res.json()) as Mod };
}

const SEALED = { visibility: 'sealed' };
const ROUTES: Array<{
  name: string; act: () => Promise<{ status: number; body: Mod }>;
  /** The record with no statement row, on which the route goes on. */
  none: () => void;
  /** The record with its history read, on which the route goes on. */
  read: () => void;
  refusal: { status: number; body: unknown };
}> = [
  { name: 'withdraw', act: withdraw, none: () => { siteRecord('none'); }, read: () => { siteRecord('reinstated'); }, refusal: { status: 503, body: { error: REFUSAL } } },
  { name: 'reinstate', act: reinstate, none: () => { siteRecord('none', WITHDRAWN_COLUMNS); }, read: () => { siteRecord('withdrawn'); }, refusal: { status: 503, body: { error: REFUSAL } } },
  { name: 'publish', act: publish, none: () => { siteRecord('none', SEALED); }, read: () => { siteRecord('reinstated', SEALED); }, refusal: { status: 503, body: { error: REFUSAL } } },
  { name: 'map-send', act: sendMap, none: () => { siteRecord('none'); }, read: () => { siteRecord('reinstated'); }, refusal: { status: 502, body: { outcome: 'failed' } } },
];

const snapshot = () => ({ record: { ...G.record }, rows: G.nodes.length, blobs: [...G.blobs.keys()] });

/** Each way the history can be unreadable; the first two keep the package at hand. */
const UNREADABLE: Array<{ how: string; make: () => void; needsStatement: boolean }> = [
  { how: 'the query fails', make: () => { G.queryFails = true; }, needsStatement: false },
  { how: 'a statement\'s node cannot be fetched', make: () => { G.blobs.delete('https://storage.invalid/statement-0'); }, needsStatement: true },
  { how: 'the record\'s package cannot be fetched', make: () => { G.blobs.delete(PACKAGE_KEY); }, needsStatement: true },
];

for (const route of ROUTES) {
  test(`${route.name}, history "none": the route goes on`, async () => {
    route.none();
    const before = snapshot();
    const res = await route.act();
    assert.equal(res.status, 200, JSON.stringify(res.body));
    if (route.name === 'map-send') assert.equal(FETCHED.length, 1, 'the map was sent');
    else assert.notDeepEqual(snapshot(), before, 'the control: this route writes');
  });

  test(`${route.name}, history "read": the route goes on with the library's status`, async () => {
    route.read();
    const before = snapshot();
    const res = await route.act();
    assert.equal(res.status, 200, JSON.stringify(res.body));
    if (route.name === 'map-send') assert.equal(FETCHED.length, 1, 'the map was sent');
    else {
      assert.notDeepEqual(snapshot(), before, 'the control: this route writes');
      assert.ok(FETCHED.length > 0, 'the control: a signature here is followed by a request');
    }
  });

  for (const { how, make, needsStatement } of UNREADABLE) {
    test(`${route.name}, history "unreadable" (${how}): refused, and nothing is written, signed or sent`, async () => {
      if (needsStatement) route.read(); else route.none();
      make();
      const before = snapshot();
      const res = await route.act();
      assert.deepEqual([res.status, res.body], [route.refusal.status, route.refusal.body]);
      assert.deepEqual(snapshot(), before, 'the row, the statement rows and the blobs are as they were');
      assert.deepEqual(G.touched, [], 'no blob was put or deleted');
      assert.deepEqual(FETCHED, [], 'no request left, so nothing was timestamped, logged or sent');
    });
  }
}

test('the routes still refuse by status: withdraw a withdrawn record, reinstate an active one, publish or send a withdrawn one', async () => {
  siteRecord('withdrawn');
  assert.equal((await withdraw()).status, 400);
  siteRecord('reinstated');
  assert.equal((await reinstate()).status, 400);
  siteRecord('withdrawn', SEALED);
  assert.equal((await publish()).status, 400);
  siteRecord('withdrawn');
  assert.equal((await sendMap()).status, 404);
  siteRecord('none', { ...SEALED, ...WITHDRAWN_COLUMNS });
  assert.equal((await publish()).status, 400, 'a withdrawal in the old columns still stops a publish');
  assert.deepEqual(FETCHED, []);
});
