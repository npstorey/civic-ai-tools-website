// #870: a record that was withdrawn and then reinstated can be withdrawn again, and every reader agrees on its status.
//
// THE CONTRACT (the issue's four requirements). The spec allows any number of withdraw-and-reinstate cycles (§8.10.1:
// "no spec-level cycle limit"). Each withdrawal is its own signed `attestation/withdraws/v1` node targeting the content
// node. The current status is read from the newest signer-matched withdraw or reinstate node, not from whether
// `withdrawnAt` was ever set, and the column mirror records the newest withdrawal. The record page, the public list and
// verification agree after a second withdrawal.
//
// WHAT IS DRIVEN. The real withdraw and reinstate route handlers (`src/app/api/evidence/[slug]/{withdraw,reinstate}`),
// with the real node builder, the real Ed25519ph signing under an ephemeral key generated in this process, the real
// lifecycle resolver (`src/lib/evidence/lifecycle.ts`) and verify-core. The seams replaced: `next-auth` and
// `@/lib/auth` (the session), `@/lib/db` (one evidence row, one user, an attestation table, all in memory, answered by
// which table a query names) and `@/lib/storage` (an in-memory blob map). `fetch` refuses every request, so the RFC 3161
// and Rekor calls fail and the routes store null for both, as they do when those services are down.
//
// THE READERS, after withdraw, reinstate, withdraw:
//   - the record page: `resolveRecordAttestations` (the page's call) and `lifecycleHistory` (its Status History rows);
//   - the public list: the column predicate `/api/records/list` filters on (`list/route.ts`: listed iff `withdrawnAt` is
//     null or `reinstatedAt` is set) and `EvidenceIndex.tsx` marks rows by (withdrawn iff `withdrawnAt` and not
//     `reinstatedAt`), over the row the routes left;
//   - verification: verify-core's `verifyLifecycleChain` over the signed nodes the commitment and bundle carry
//     (`loadCarriedLifecycleAttestations`), which checks each node's hash and signature itself, and the commitment's
//     `lifecycle` summary (`buildCommitmentLifecycle`), which verify-core's state-depth path reads.
//
// WHAT MAKES IT ABLE TO FAIL. At website main `ec114fe8` the withdraw route refuses any record whose `withdrawnAt` is
// set ("Single-cycle parity"), so the second withdrawal answers 400, no second node exists, and every reader still reads
// the record as active. Each step's timestamps are kept apart (`tick`) so the chain's order is the order driven, not a
// tie broken by nodeId.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as nodeModule from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
const STUB_PREFIX = 'file:///withdraw-again-stub/';
const STORAGE_INDEX = path.join(SRC, 'lib/storage/index.ts');

const STUB_SOURCE: Record<string, string> = {
  'next-auth': `export async function getServerSession() { return globalThis.__wa.session; }`,
  '@/lib/auth': `export const authOptions = {};`,
  // Answered by the table a query names. Reads of the evidence row return a copy, so a route sees the row as stored.
  '@/lib/db': `
    import { evidenceRecords, attestationNodes, users } from '@/lib/db/schema';
    const W = () => globalThis.__wa;
    function rowsOf(table) {
      if (table === users) return [{ id: W().userId }];
      if (table === evidenceRecords) return [{ ...W().record }];
      if (table === attestationNodes) return W().nodes.map((n) => ({ ...n }));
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
          W().nodes.push({ ...v, createdAt: new Date() });
        } };
      },
      update(table) {
        return { set: (v) => ({ where: async () => {
          if (table !== evidenceRecords) throw new Error('fixture: unexpected update');
          Object.assign(W().record, v);
        } }) };
      },
    };`,
  '@/lib/storage': `
    const W = () => globalThis.__wa;
    export async function putPackage(id, pkg) { const url = 'https://storage.invalid/' + id; W().blobs.set(url, JSON.parse(JSON.stringify(pkg))); return url; }
    export async function getPackage(url) { return W().blobs.has(url) ? JSON.parse(JSON.stringify(W().blobs.get(url))) : null; }`,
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
      throw new Error(`withdraw-again test hook: cannot resolve ${specifier}`);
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
      const json = fs.readFileSync(fileURLToPath(loadUrl), 'utf8');
      return { format: 'module', source: `export default ${json};`, shortCircuit: true };
    }
    return nextLoad(loadUrl, context);
  },
});

type Row = Record<string, unknown>;
interface WaGlobals { session: unknown; userId: string; record: Row; nodes: Row[]; blobs: Map<string, unknown> }
const USER_ID = 'a8700000-0000-4000-8000-000000000870';
const CONTENT_NODE_ID = 'c870'.repeat(16);
const G: WaGlobals = { session: null, userId: USER_ID, record: {}, nodes: [], blobs: new Map() };
(globalThis as unknown as { __wa: WaGlobals }).__wa = G;

// Nothing leaves the process: the RFC 3161 and Rekor calls fail, as when those services are down.
const FETCHED: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL) => {
  FETCHED.push(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  throw new TypeError('fetch failed');
}) as typeof fetch;

// --- The environment: an ephemeral key, the reference identity -----------------------------------------------------

const { REFERENCE_IDENTITY_ENV, REFERENCE_SIGNER_IDENTITY } = await import('../../lib/evidence/reference-identity-fixture.ts');
for (const name of Object.keys(process.env)) {
  if (/^(PUBLISHER|EVIDENCE)_/.test(name)) delete process.env[name];
}
for (const [name, value] of Object.entries(REFERENCE_IDENTITY_ENV)) {
  process.env[name.replace(/^EVIDENCE_/, 'PUBLISHER_')] = value;
}
const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
const PUBLIC_KEY_B64 = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
process.env.PUBLISHER_SIGNING_KEY = privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
process.env.PUBLISHER_KEY_ID = 'fixture-870';

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Handler = (request: Request, ctx: { params: Promise<{ slug: string }> }) => Promise<Response>;
const withdrawRoute = (await import('./evidence/[slug]/withdraw/route.ts')) as unknown as { POST: Handler };
const reinstateRoute = (await import('./evidence/[slug]/reinstate/route.ts')) as unknown as { POST: Handler };
const { resolveRecordAttestations, loadCarriedLifecycleAttestations } = (await import('../../lib/evidence/lifecycle.ts')) as Mod;
const { lifecycleHistory } = (await import('../../lib/evidence/lifecycle-history.ts')) as Mod;
const { buildCommitmentLifecycle } = (await import('../../lib/evidence/commitment.ts')) as Mod;
const { verifyLifecycleChain, verifyAttestationNode } = (await import('../../lib/evidence/verify.ts')) as Mod;
const { signPackage } = (await import('../../lib/evidence/signing.ts')) as Mod;
const { evaluateSealCommitGate } =(await import('../../lib/evidence/unsigned-tier.ts')) as Mod;

const SLUG = 'a-record-withdrawn-twice-870';
const SESSION = { user: { id: 'gh-fixture-870' } };

/** The record's package, whose `signer` the statements are read against, and its signature by the instance's key. */
const PACKAGE_KEY = 'https://storage.invalid/content-870';
const PACKAGE = { signer: REFERENCE_SIGNER_IDENTITY };
const PACKAGE_SIGNATURE = JSON.stringify(signPackage(CONTENT_NODE_ID));

function freshRecord(over: Row = {}): Row {
  return {
    id: 'r870', slug: SLUG, creatorId: USER_ID, basePackageHash: CONTENT_NODE_ID,
    basePackageStorageKey: PACKAGE_KEY, basePackageSignature: PACKAGE_SIGNATURE,
    withdrawnAt: null, withdrawnReason: null, withdrawalSignature: null, withdrawalTimestamp: null,
    reinstatedAt: null, reinstatedReason: null, reinstatementSignature: null, reinstatementTimestamp: null,
    ...over,
  };
}

function reset(over: Row = {}): void {
  G.session = SESSION;
  G.record = freshRecord(over);
  G.nodes = [];
  G.blobs = new Map([[PACKAGE_KEY, PACKAGE]]);
}

/** Keep each step's timestamps apart, so chain order is the order driven. */
const tick = () => new Promise((r) => setTimeout(r, 5));

async function post(route: { POST: Handler }, action: string, reason: string): Promise<{ status: number; body: Mod }> {
  await tick();
  const response = await route.POST(
    new Request(`https://site.fixture.example/api/records/${SLUG}/${action}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reason }),
    }) as never,
    { params: Promise.resolve({ slug: SLUG }) },
  );
  return { status: response.status, body: (await response.json()) as Mod };
}
const withdraw = (reason: string) => post(withdrawRoute, 'withdraw', reason);
const reinstate = (reason: string) => post(reinstateRoute, 'reinstate', reason);

/** The row as the column readers take it: Dates, as drizzle returns them. */
function storedRow(): Row {
  const r = G.record;
  const asDate = (v: unknown) => (v instanceof Date ? v : v ? new Date(String(v)) : null);
  return { ...r, withdrawnAt: asDate(r.withdrawnAt), reinstatedAt: asDate(r.reinstatedAt) };
}

/** `/api/records/list` lists a public row iff `withdrawnAt` is null or `reinstatedAt` is set (`list/route.ts`). */
const listedOnPublicList = (r: Row) => r.withdrawnAt === null || r.reinstatedAt !== null;
/** `EvidenceIndex.tsx` marks a row withdrawn iff `withdrawnAt` is set and `reinstatedAt` is not. */
const markedWithdrawnOnList = (r: Row) => !!r.withdrawnAt && !r.reinstatedAt;

interface Readers { page: string; history: string[]; listed: boolean; listMarked: boolean; verifier: string; commitment: string | null }

async function readAll(): Promise<Readers> {
  const row = storedRow();
  const { lifecycle } = await resolveRecordAttestations(row, async () => PACKAGE);
  const carried = await loadCarriedLifecycleAttestations(CONTENT_NODE_ID);
  const offline = verifyLifecycleChain(carried, CONTENT_NODE_ID, REFERENCE_SIGNER_IDENTITY.identifier, { targetPublicKey: PUBLIC_KEY_B64 });
  return {
    page: lifecycle.status,
    history: (lifecycleHistory(lifecycle) as Array<{ kind: string; statedReason?: string }>).map((h) => `${h.kind}: ${h.statedReason}`),
    listed: listedOnPublicList(row),
    listMarked: markedWithdrawnOnList(row),
    verifier: offline.status,
    commitment: buildCommitmentLifecycle(row)?.status ?? null,
  };
}

test('#870 fixture: this instance can sign, so the routes reach their lifecycle checks', () => {
  assert.equal(evaluateSealCommitGate(), null);
});

test('#870: withdraw, reinstate, withdraw — the second withdrawal is accepted and is its own signed node', async () => {
  reset();
  const first = await withdraw('first withdrawal');
  assert.equal(first.status, 200, JSON.stringify(first.body));
  const back = await reinstate('reinstated after review');
  assert.equal(back.status, 200, JSON.stringify(back.body));
  const second = await withdraw('second withdrawal');
  assert.equal(second.status, 200, `the second withdrawal: ${JSON.stringify(second.body)}`);

  const withdrawals = G.nodes.filter((n) => n.type === 'attestation/withdraws/v1');
  assert.equal(withdrawals.length, 2, 'two withdraws nodes');
  assert.notEqual(withdrawals[0].nodeId, withdrawals[1].nodeId, 'each withdrawal is its own node');
  assert.equal(second.body.attestationNodeId, withdrawals[1].nodeId);
  for (const n of withdrawals) {
    assert.equal(n.targetNodeId, CONTENT_NODE_ID, 'each withdrawal targets the content node');
    const node = G.blobs.get(n.storageKey as string) as Row;
    assert.equal(node.targetNodeId, CONTENT_NODE_ID, 'the signed node names the content node');
    assert.equal(node.type, 'attestation/withdraws/v1');
    const verdict = verifyAttestationNode(node, n.nodeId, JSON.parse(n.signature as string));
    assert.deepEqual([verdict.nodeIdMatches, verdict.signatureValid], [true, true], 'the node hashes to its id and its signature verifies');
  }

  // The column mirror records the newest withdrawal, and holds no reinstatement from the earlier cycle.
  assert.equal(G.record.withdrawnReason, 'second withdrawal');
  assert.equal((G.record.withdrawnAt as Date).toISOString(), second.body.withdrawnAt);
  assert.equal(G.record.reinstatedAt, null);
  assert.equal(G.record.reinstatedReason, null);
});

test('#870: after the second withdrawal the record page, the public list and verification agree it is withdrawn', async () => {
  reset();
  assert.equal((await withdraw('first withdrawal')).status, 200);
  assert.deepEqual(await readAll(), {
    page: 'withdrawn', history: ['withdrawn: first withdrawal'], listed: false, listMarked: true, verifier: 'withdrawn', commitment: 'withdrawn',
  }, 'after the first withdrawal');
  assert.equal((await reinstate('reinstated after review')).status, 200);
  assert.deepEqual(await readAll(), {
    page: 'active', history: ['withdrawn: first withdrawal', 'reinstated: reinstated after review'], listed: true, listMarked: false, verifier: 'active', commitment: 'active',
  }, 'after the reinstatement');
  await withdraw('second withdrawal');
  assert.deepEqual(await readAll(), {
    page: 'withdrawn',
    history: ['withdrawn: first withdrawal', 'reinstated: reinstated after review', 'withdrawn: second withdrawal'],
    listed: false, listMarked: true, verifier: 'withdrawn', commitment: 'withdrawn',
  }, 'after the second withdrawal');
});

test('#870: the page\'s Status History lists each event in chain order, where the newest-only fields could not', async () => {
  reset();
  await withdraw('first withdrawal');
  await reinstate('reinstated after review');
  await withdraw('second withdrawal');
  const { lifecycle } = await resolveRecordAttestations(storedRow(), async () => PACKAGE);
  // Before #870 the page printed one "Withdrawn" row from `withdrawnAt` and one "Reinstated" row from `reinstatedAt`:
  // the newest of each, so the second withdrawal stood above the first cycle's reinstatement.
  assert.equal(lifecycle.withdrawnReason, 'second withdrawal');
  assert.equal(lifecycle.reinstatedReason, 'reinstated after review');
  assert.ok(lifecycle.withdrawnAt > lifecycle.reinstatedAt, 'the newest withdrawal is later than the reinstatement it would have stood above');
  const rows = lifecycleHistory(lifecycle) as Array<{ kind: string; at: string }>;
  assert.deepEqual(rows.map((r) => r.kind), ['withdrawn', 'reinstated', 'withdrawn']);
  assert.deepEqual(rows.map((r) => r.at), [...rows.map((r) => r.at)].sort(), 'the rows are in time order');
});

test('#870: a second reinstatement points back to the second withdrawal, the immediately-prior one (§8.10.1)', async () => {
  reset();
  await withdraw('first withdrawal');
  await reinstate('first reinstatement');
  const second = await withdraw('second withdrawal');
  assert.equal(second.status, 200, JSON.stringify(second.body));
  const again = await reinstate('second reinstatement');
  assert.equal(again.status, 200, JSON.stringify(again.body));

  const reinstatements = G.nodes.filter((n) => n.type === 'attestation/reinstates/v1');
  assert.equal(reinstatements.length, 2);
  const signed = G.blobs.get(reinstatements[1].storageKey as string) as Row;
  assert.equal(signed.priorWithdrawalNodeId, second.body.attestationNodeId, 'the signed node names the second withdrawal');
  const readers = await readAll();
  assert.deepEqual([readers.page, readers.listed, readers.verifier, readers.commitment], ['active', true, 'active', 'active']);
});

test('#870: withdrawing a withdrawn record and reinstating an active one are still refused', async () => {
  reset();
  assert.equal((await reinstate('never withdrawn')).status, 400, 'reinstating a record never withdrawn');
  await withdraw('first withdrawal');
  assert.equal((await withdraw('again while withdrawn')).status, 400, 'withdrawing a withdrawn record');
  await reinstate('back');
  assert.equal((await reinstate('again while active')).status, 400, 'reinstating a reinstated record');
  assert.equal(G.nodes.length, 2, 'no node was emitted for a refused request');
});

test('#870: a pre-chain record reinstated in the legacy columns is not withdrawn again over its history', async () => {
  reset({
    withdrawnAt: new Date('2026-05-01T00:00:00.000Z'), withdrawnReason: 'legacy withdrawal',
    reinstatedAt: new Date('2026-05-02T00:00:00.000Z'), reinstatedReason: 'legacy reinstatement',
  });
  const refused = await withdraw('withdraw a legacy record again');
  assert.equal(refused.status, 409, JSON.stringify(refused.body));
  assert.equal(G.nodes.length, 0, 'no node emitted');
  assert.equal(G.record.withdrawnReason, 'legacy withdrawal', 'the legacy columns are untouched');
  assert.equal(G.record.reinstatedReason, 'legacy reinstatement');
});

test('#870 fixture: no request left the process except the refused TSA and Rekor calls', () => {
  for (const url of FETCHED) assert.ok(!/civicaitools\.org/.test(url), `no request to the reference deployment: ${url}`);
});
