// #550: an upload is granted only where the site can sign what the upload is for.
//
// THE RULE. A file uploaded through `POST /api/blob/upload-token` is a part of a record. A site that cannot sign makes
// no record, and `POST /api/evidence` says so right after the caller and scope checks. The upload route gives the same
// refusal at the same point, status and body unchanged, and no storage driver is asked for a grant.
//
// WHAT IS DRIVEN. The two real route handlers, the real caller check (`src/lib/api-auth.ts`), the real signing check
// (`evaluateSealCommitGate`), and both real storage drivers with the real libraries under them: `handleUpload` of
// `@vercel/blob/client`, and the AWS SDK's `getSignedUrl`. Neither makes a request to mint a grant, and `fetch` here
// refuses every one. The seams replaced: `next-auth` and `@/lib/auth` (the session), and `@/lib/db` (one account, one
// API token). The two library calls that mint are wrapped to count: `caps` is one policy answer handed to a driver to
// mint from, and `signed` is one S3 URL signed.
//
// WHAT MAKES IT ABLE TO FAIL. Each refused case differs from a granted one in the signing settings alone: same caller,
// same body, same driver. The granted case shows the driver mints and the counters count.
//
// ONE DRIVER PER ROUTE INSTANCE. `src/lib/storage/index.ts` keeps the first driver it builds, so each driver has its own
// copy of the route and of that module, named by a query on the module's address.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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
const STUB_PREFIX = 'file:///upload-token-signing-stub/';

const STUB_SOURCE: Record<string, string> = {
  'next-auth': `export async function getServerSession() { return globalThis.__uts.session; }`,
  '@/lib/auth': `export const authOptions = {};`,
  // Answered by the table a query names. The token's own columns (scope, expiry, revocation) are read by the real check.
  '@/lib/db': `
    import { apiTokens, users } from '@/lib/db/schema';
    const G = () => globalThis.__uts;
    export const db = {
      select() {
        let table;
        const chain = {
          from(t) { table = t; return chain; },
          where() { return chain; },
          limit: async () => {
            if (table === users) return [{ id: 'account-1' }];
            if (table === apiTokens) return G().token ? [G().token] : [];
            throw new Error('fixture: unexpected table');
          },
        };
        return chain;
      },
      update() { return { set: () => ({ where: async () => {} }) }; },
    };`,
  '@vercel/blob/client': `
    import * as real from '@vercel/blob/client?real';
    export function handleUpload(options) {
      return real.handleUpload({
        ...options,
        onBeforeGenerateToken: async (...args) => {
          const caps = await options.onBeforeGenerateToken(...args);
          globalThis.__uts.caps += 1;
          return caps;
        },
      });
    }`,
  '@aws-sdk/s3-request-presigner': `
    import * as real from '@aws-sdk/s3-request-presigner?real';
    export function getSignedUrl(...args) { globalThis.__uts.signed += 1; return real.getSignedUrl(...args); }`,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    // Resolved as this file resolves it: the stub's own address is not on disk.
    if (specifier.endsWith('?real')) return nextResolve(specifier.slice(0, -'?real'.length), { ...(context as object), parentURL: import.meta.url });
    if (Object.prototype.hasOwnProperty.call(STUB_SOURCE, specifier)) {
      return { url: `${STUB_PREFIX}${encodeURIComponent(specifier)}.mjs`, format: 'module', shortCircuit: true };
    }
    if (specifier === 'next/server') return nextResolve('next/server.js', context);
    if (/^next\/[a-z-]+$/.test(specifier)) return nextResolve(`${specifier}.js`, context);
    const parent = (context as { parentURL?: string }).parentURL;
    if (specifier.startsWith('@/')) {
      const base = path.join(SRC, specifier.slice(2));
      for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        try {
          if (fs.statSync(candidate).isFile()) {
            const url = pathToFileURL(candidate);
            if (specifier === '@/lib/storage' && parent) url.search = new URL(parent).search;
            return { url: url.href, shortCircuit: true };
          }
        } catch { /* next candidate */ }
      }
      throw new Error(`upload-token signing test hook: cannot resolve ${specifier}`);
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

interface Globals { session: unknown; token: Record<string, unknown> | null; caps: number; signed: number }
const G: Globals = { session: null, token: null, caps: 0, signed: 0 };
(globalThis as unknown as { __uts: Globals }).__uts = G;

const FETCHED: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL) => {
  FETCHED.push(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  throw new TypeError('fetch failed');
}) as typeof fetch;

// --- The environment ---------------------------------------------------------------------------------------------

for (const name of Object.keys(process.env)) {
  if (/^(PUBLISHER|EVIDENCE|S3|BLOB|VERCEL)_/.test(name) || /^https?_proxy$/i.test(name)) delete process.env[name];
}
// Made up. The Vercel library reads the store id from the token's fourth part and signs the grant itself.
process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_fixturestore_madeup'; // gitleaks:allow
process.env.VERCEL_BLOB_CALLBACK_URL = 'https://site.fixture.example';
process.env.S3_BUCKET = 'fixture';
process.env.S3_ENDPOINT = 'http://127.0.0.1:9';
process.env.S3_ACCESS_KEY_ID = 'fixture'; // gitleaks:allow
process.env.S3_SECRET_ACCESS_KEY = 'fixture'; // gitleaks:allow

// Made up and unusable: the signing check reads whether each is set, and nothing here signs.
const PAIR = {
  PUBLISHER_SIGNING_KEY: 'fixture-not-a-key', // gitleaks:allow
  PUBLISHER_KEY_ID: 'fixture-kid',
};
const IDENTITY = {
  PUBLISHER_SITE_ORIGIN: 'https://site.fixture.example',
  PUBLISHER_SIGNER_BINDING_TIER: 'self-asserted',
  PUBLISHER_SIGNER_IDENTIFIER: 'site.fixture.example',
  PUBLISHER_SIGNER_DISPLAY_NAME: 'Fixture publisher',
  PUBLISHER_PLATFORM_AGENT_TITLE: 'Fixture platform',
};

interface SigningState { name: string; env: Record<string, string>; refusal: { status: number; code: string } | null }
const STATES: SigningState[] = [
  { name: 'the signing pair and the identity set', env: { ...PAIR, ...IDENTITY }, refusal: null },
  { name: 'no signing key', env: { ...IDENTITY }, refusal: { status: 403, code: 'unsigned_tier' } },
  { name: 'a signing key and no key id', env: { PUBLISHER_SIGNING_KEY: PAIR.PUBLISHER_SIGNING_KEY, ...IDENTITY }, refusal: { status: 500, code: 'signing_key_id_missing' } },
  { name: 'the signing pair and no identity', env: { ...PAIR }, refusal: { status: 500, code: 'instance_identity_missing' } },
];

async function inState<T>(state: SigningState, run: () => Promise<T>): Promise<T> {
  const names = [...Object.keys(PAIR), ...Object.keys(IDENTITY)];
  for (const name of names) delete process.env[name];
  Object.assign(process.env, state.env);
  try {
    return await run();
  } finally {
    for (const name of names) delete process.env[name];
  }
}

// --- The callers ----------------------------------------------------------------------------------------------------

const tokenRow = (scope: string) => ({
  id: 'token-1', userId: 'account-1', scope, revokedAt: null, lastUsedAt: new Date(), expiresAt: new Date(Date.now() + 3_600_000),
});
interface Caller { name: string; session: unknown; token: Record<string, unknown> | null; bearer: boolean }
const SESSION: Caller = { name: 'a session', session: { user: { id: 'gh-1' } }, token: null, bearer: false };
const BEARER: Caller = { name: 'a Bearer token', session: null, token: tokenRow('records:publish'), bearer: true };
const PRIOR_SCOPE: Caller = { name: 'a Bearer token with the prior-era scope', session: null, token: tokenRow('evidence:publish'), bearer: true };
const NO_SCOPE: Caller = { name: 'a Bearer token without the publish scope', session: null, token: tokenRow('records:read'), bearer: true };
const NOBODY: Caller = { name: 'no caller', session: null, token: null, bearer: false };
const UNKNOWN_TOKEN: Caller = { name: 'an unknown Bearer token beside a session', session: { user: { id: 'gh-1' } }, token: null, bearer: true };

type Handler = { POST: (request: Request) => Promise<Response> };
const at = (rel: string) => pathToFileURL(path.join(SRC, rel)).href;
const { NextRequest } = (await import('next/server')) as unknown as { NextRequest: new (input: string, init?: RequestInit) => Request };
const { MISSING_PUBLISH_SCOPE_ERROR } = await import('../../lib/publish-scope.ts');
const { evaluateSealCommitGate } = await import('../../lib/evidence/unsigned-tier.ts');
const evidenceRoute = (await import('./evidence/route.ts')) as unknown as Handler;
const DRIVERS = ['vercel-blob', 's3'] as const;
type Driver = (typeof DRIVERS)[number];
const uploadRoutes = Object.fromEntries(
  await Promise.all(DRIVERS.map(async (driver) => [driver, (await import(`${at('app/api/blob/upload-token/route.ts')}?driver=${driver}`)) as Handler])),
) as Record<Driver, Handler>;

interface Answer { status: number; body: Record<string, unknown> }

async function post(route: Handler, url: string, caller: Caller, body: unknown): Promise<Answer> {
  G.session = caller.session;
  G.token = caller.token;
  G.caps = 0;
  G.signed = 0;
  const response = await route.POST(new NextRequest(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(caller.bearer ? { authorization: 'Bearer evpub_fixture' } : {}) },
    body: JSON.stringify(body),
  }));
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

const PATHNAME = `evidence-refs/${'ab'.repeat(32)}.json`;
const BAD_PATHNAME = 'evidence-refs/not-a-hash.json';

async function upload(driver: Driver, caller: Caller, pathname = PATHNAME): Promise<Answer> {
  process.env.BLOB_DRIVER = driver;
  return post(uploadRoutes[driver], 'https://site.fixture.example/api/blob/upload-token', caller, {
    type: 'blob.generate-client-token',
    payload: { pathname, clientPayload: null, multipart: false, contentType: 'application/json', contentLength: 2 },
  });
}
const createRecord = (caller: Caller) => post(evidenceRoute, 'https://site.fixture.example/api/evidence', caller, {});

const minted = { 'vercel-blob': () => G.caps, s3: () => G.signed } satisfies Record<Driver, () => number>;

// --- The rule ------------------------------------------------------------------------------------------------------

test('premise: each signing state is the one its name says', async () => {
  for (const state of STATES) {
    const refusal = await inState(state, async () => evaluateSealCommitGate());
    assert.deepEqual(refusal && { status: refusal.status, code: refusal.body.code }, state.refusal, state.name);
  }
});

for (const driver of DRIVERS) {
  for (const caller of [SESSION, BEARER, PRIOR_SCOPE]) {
    for (const state of STATES) {
      test(`${driver}, ${caller.name}, ${state.name}: ${state.refusal ? `refused ${state.refusal.status} ${state.refusal.code}, as record creation is` : 'granted'}`, () =>
        inState(state, async () => {
          const answer = await upload(driver, caller);
          if (state.refusal === null) {
            assert.equal(answer.status, 200, JSON.stringify(answer.body));
            if (driver === 's3') assert.match(String(answer.body.url), /^http:\/\/127\.0\.0\.1:9\/fixture\/evidence-refs\/.*X-Amz-Signature=/);
            else assert.match(String(answer.body.clientToken), /^vercel_blob_client_fixturestore_/);
            assert.equal(minted[driver](), 1, 'premise: the counter counts a grant');
            return;
          }
          const mintedForRefusal = minted[driver]();
          const record = await createRecord(caller);
          assert.equal(record.status, state.refusal.status, `premise: record creation refuses: ${JSON.stringify(record.body)}`);
          assert.equal(record.body.code, state.refusal.code, 'premise: record creation refuses for this state');
          assert.deepEqual(answer, record, 'the upload route and record creation answer differently');
          assert.equal(mintedForRefusal, 0, 'the driver was asked for a grant');
        }));
    }
  }

  // The order: caller, scope, then signing, then the path.
  for (const state of STATES) {
    test(`${driver}, ${state.name}: no caller is 401 and a caller without the scope is refused as before`, () =>
      inState(state, async () => {
        for (const caller of [NOBODY, UNKNOWN_TOKEN]) {
          assert.deepEqual(await upload(driver, caller), { status: 401, body: { error: 'Authentication required' } }, caller.name);
          assert.equal(minted[driver](), 0, caller.name);
        }
        assert.deepEqual(await upload(driver, NO_SCOPE), { status: 400, body: { error: MISSING_PUBLISH_SCOPE_ERROR } });
        assert.equal(minted[driver](), 0);
      }));

    test(`${driver}, ${state.name}: a path outside the pattern is ${state.refusal ? 'refused for the signing state first' : 'refused for the path'}`, () =>
      inState(state, async () => {
        const answer = await upload(driver, SESSION, BAD_PATHNAME);
        if (state.refusal === null) {
          assert.deepEqual(answer, { status: 400, body: { error: 'Invalid pathname: expected evidence-refs/<sha256 hex>[.ext]' } });
        } else {
          assert.deepEqual({ status: answer.status, code: answer.body.code }, state.refusal);
        }
        assert.equal(minted[driver](), 0);
      }));
  }
}

test('nothing left the process', () => {
  assert.deepEqual(FETCHED, []);
});
