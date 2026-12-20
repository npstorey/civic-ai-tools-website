// A5 (S4, npstorey/civic-ai-tools#335; the seat's ruling 7320375831): a signed-in "Withdraw consent" also ends the
// browser's consent.
//
// THE PATH. A reader answers the consent signed out (the consent cookie), then signs in: the first GET keeps that
// consent on the account (R9 P4, `keepCookieConsent`). Settings' "Withdraw consent" sends DELETE, and the client reads
// the consent again at once (`write` → `refreshConsent`, `useSourceConsent.ts`). Until A5 the signed-in DELETE removed
// the account's row and left the cookie, so that next GET found no row and a cookie in force, and kept the cookie's
// consent on the account again: the withdraw was undone by the read that followed it.
//
// WHAT IS DRIVEN. The consent route's real GET, PUT and DELETE, and the real `/api/compare-stream` (its consent gate,
// `consentInForce`), in the order a browser sends them, with one cookie jar between them that applies each response's
// `Set-Cookie` the way a browser does: a value is stored, a `Max-Age=0` deletes it. The test never removes a cookie
// itself, so a read that is not in force cannot come from the test dropping the cookie.
//
// STUBS, and why: `next-auth` and `@/lib/auth` (the session, set per step: none, then one with a `dbId`);
// `@/lib/sources/consent-store` (an in-memory row per account id, so a keep, a write and a delete are read back);
// `next/headers`; `@/lib/rate-limit` (counts its calls and answers "limited", so a question that passes the consent
// gate stops at the limiter with a 429 and calls no model and no source); `@/lib/sandbox`, `@/lib/db`, `@/lib/storage`
// and `@/lib/evidence/sealed-access` (modules the route's imports load). `fetch` is replaced by one that records and
// refuses every request, so nothing leaves the process.
//
// WHAT MAKES IT ABLE TO FAIL. At 362518b the signed-in DELETE sets no cookie, so the jar still holds the consent cookie
// at the read that follows, and that read answers in force with `keptFromCookie`; the signed-out read after it is in
// force on the cookie; and the question after it passes the consent gate and reaches the limiter. The query route's
// contrast (before the withdraw, the same question reaches the limiter) shows the drive can read "passed the gate".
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

// --- Module hooks ---------------------------------------------------------------

interface A5 { session: unknown; rows: Map<string, unknown>; limiter: number }
const globals = globalThis as unknown as { __a5Withdraw: A5 };
globals.__a5Withdraw = { session: null, rows: new Map(), limiter: 0 };

const STUB_PREFIX = 'file:///a5-withdraw-stub/';
const STUB_SOURCE: Record<string, string> = {
  'next/headers': `export async function headers() { return new Headers({ 'x-forwarded-for': '203.0.113.45' }); }`,
  'next-auth': `export async function getServerSession() { return globalThis.__a5Withdraw.session; }`,
  '@/lib/auth': `export const authOptions = {};`,
  '@/lib/rate-limit': `
    export async function checkRateLimit() { globalThis.__a5Withdraw.limiter += 1; return { remaining: 0, limit: 1, resetAt: 0 }; }
    export function isRateLimited() { return true; }
    export async function incrementRateLimit() {}
    export async function consumeRateLimit(...a) { return checkRateLimit(...a); }
    export function getMissingRateLimitSecretError() { return null; }`,
  '@/lib/sandbox': `
    export class NotebookExecutionError extends Error {}
    export async function executeNotebook(notebook) { return { notebook, sandboxId: 'fixture-sandbox', executionDuration_ms: 1, pythonVersion: '3.13.0', libraries: {} }; }`,
  '@/lib/sources/consent-store': `
    const rows = () => globalThis.__a5Withdraw.rows;
    export async function readConsentRow(userId) { return rows().get(userId) ?? null; }
    export async function writeConsentRow(userId, row) {
      const prior = rows().get(userId);
      const now = new Date();
      rows().set(userId, { userId, states: row.states, flowsHash: row.flowsHash, flowsStatement: row.flowsStatement, consentedAt: prior?.consentedAt ?? now, updatedAt: now });
    }
    export async function deleteConsentRow(userId) { rows().delete(userId); }`,
  '@/lib/evidence/sealed-access': `export async function canReadRecord() { return true; }`,
  '@/lib/storage': `export async function getPackage() { return null; }`,
  '@/lib/db': `
    export const db = {
      select() {
        const chain = { from: () => chain, where: () => chain, limit: async () => [] };
        return chain;
      },
    };`,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.prototype.hasOwnProperty.call(STUB_SOURCE, specifier)) {
      return { url: `${STUB_PREFIX}${encodeURIComponent(specifier)}.mjs`, format: 'module', shortCircuit: true };
    }
    if (specifier === 'next/server') return nextResolve('next/server.js', context);
    if (specifier.startsWith('@/')) {
      const base = path.join(SRC, specifier.slice(2));
      for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        try {
          if (fs.statSync(candidate).isFile()) return { url: pathToFileURL(candidate).href, shortCircuit: true };
        } catch { /* next candidate */ }
      }
      throw new Error(`a5 withdraw test hook: cannot resolve ${specifier}`);
    }
    const parent = (context as { parentURL?: string }).parentURL;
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
    if (loadUrl.startsWith('file:') && loadUrl.endsWith('.json')) {
      const json = fs.readFileSync(fileURLToPath(loadUrl), 'utf8');
      return { format: 'module', source: `export default ${json};`, shortCircuit: true };
    }
    return nextLoad(loadUrl, context);
  },
});

// Nothing leaves the process: every request is recorded and refused.
const FETCHED: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL) => {
  FETCHED.push(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  throw new TypeError('fetch failed');
}) as typeof fetch;

for (const name of [
  'BOSTON_OPENCONTEXT_MCP_URL', 'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'CKAN_MCP_URL',
  'DATA_COMMONS_MCP_URL', 'DATA_COMMONS_API_KEY', 'MODEL_API_KIND', 'MODEL_API_AUTH', 'MODEL_API_VERSION', 'MODEL_CATALOG',
  'MODEL_CATALOG_PATH', 'OPENROUTER_API_KEY', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL', 'SITE_OUTPUT_FORMAT', 'VERCEL_ENV',
  'APP_HOST', 'NEXTAUTH_URL', 'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'OIDC_ISSUER', 'OIDC_CLIENT_ID',
  'OIDC_CLIENT_SECRET', 'NEXT_PUBLIC_ANALYTICS_SERVICE', 'NEXT_PUBLIC_ANALYTICS_ID', 'NEXT_PUBLIC_GA_MEASUREMENT_ID',
  'DATABASE_URL', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'SOURCE_ROUTING', 'MODEL_API_BASE_URL',
]) delete process.env[name];
// The built-in model endpoint and its catalog; no request reaches it (`fetch`, above).
process.env.MODEL_API_KEY = 'fixture-model-key-a5';
process.env.SOCRATA_MCP_URL = 'https://socrata.fixture.example';
process.env.EXECUTOR_DRIVER = 'none';

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Handler = (request: Request) => Promise<Response>;
const consentRoute = (await import('./sources/consent/route.ts')) as unknown as Record<'GET' | 'PUT' | 'DELETE', Handler>;
const compareStream = (await import('./compare-stream/route.ts')) as unknown as { POST: Handler };
const { CONSENT_COOKIE_NAME } = (await import('../../lib/sources/consent.ts')) as Mod;
const { getDefaultModel } = (await import('../../lib/model-resolver.ts')) as Mod;

const ORIGIN = 'https://site.fixture.example';
const DB_ID = 'a5a5a5a5-0000-4000-8000-00000000a5a5';
const SIGNED_IN = { user: { id: 'gh-fixture-a5', dbId: DB_ID } };

// --- The browser: one cookie jar, applied as a browser applies `Set-Cookie` ---------------------------------

/** A browser's cookies for the site, by name. Only `apply` changes it. */
type Jar = Map<string, string>;

function cookieHeader(jar: Jar): string | undefined {
  return jar.size === 0 ? undefined : [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
}

/** Apply a response's `Set-Cookie` to the jar: a `Max-Age=0` deletes the cookie, anything else stores its value. */
function apply(jar: Jar, response: Response): string | null {
  const header = response.headers.get('set-cookie');
  if (!header) return null;
  const [pair, ...attributes] = header.split(';');
  const at = pair.indexOf('=');
  const name = pair.slice(0, at).trim();
  if (attributes.some((a) => /^\s*max-age\s*=\s*0\s*$/i.test(a))) jar.delete(name);
  else jar.set(name, pair.slice(at + 1).trim());
  return header;
}

interface Sent { status: number; body: Mod; setCookie: string | null; text: string }

/** One request to the consent route from the browser holding `jar`, under `session`. */
async function consent(jar: Jar, session: unknown, method: 'GET' | 'PUT' | 'DELETE', body?: unknown): Promise<Sent> {
  globals.__a5Withdraw.session = session;
  const headers: Record<string, string> = { Accept: 'application/json' };
  const cookie = cookieHeader(jar);
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const url = method === 'GET' ? `${ORIGIN}/api/sources/consent?firstAllow=named` : `${ORIGIN}/api/sources/consent`;
  const response = await consentRoute[method](new Request(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  const setCookie = apply(jar, response);
  const text = await response.text();
  return { status: response.status, body: JSON.parse(text) as Mod, setCookie, text };
}

interface Asked { status: number; codes: unknown[]; limiter: number }

/** A data question through `/api/compare-stream` from the browser holding `jar`, under `session`. */
async function ask(jar: Jar, session: unknown): Promise<Asked> {
  globals.__a5Withdraw.session = session;
  globals.__a5Withdraw.limiter = 0;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const cookie = cookieHeader(jar);
  if (cookie) headers.cookie = cookie;
  const request = new Request(`${ORIGIN}/api/compare-stream`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ query: 'How many fixture permits were issued?', model: getDefaultModel().id, mcpOnly: true }),
  });
  const response = await compareStream.POST(request);
  apply(jar, response);
  const text = await response.text();
  const codes = text.split('\n').filter((line) => line.startsWith('data: ')).map((line) => (JSON.parse(line.slice('data: '.length)) as Mod).code);
  return { status: response.status, codes, limiter: globals.__a5Withdraw.limiter };
}

/** The states the first Allow sends: Socrata On, every other configured source Ask first. */
function allowStates(defaults: Mod): Record<string, string> {
  const ids = Object.keys(defaults);
  assert.ok(ids.includes('socrata'), `premise: Socrata is configured, got ${ids.join(', ')}`);
  return Object.fromEntries(ids.map((id) => [id, id === 'socrata' ? 'on' : 'ask-first']));
}

/**
 * Consent given signed out (the cookie), then sign-in (the GET keeps it on the account). Returns the browser's jar and
 * the sign-in read.
 */
async function consentedSignedOutThenSignedIn(): Promise<{ jar: Jar; signIn: Sent }> {
  globals.__a5Withdraw.rows = new Map();
  const jar: Jar = new Map();
  const first = await consent(jar, null, 'GET');
  assert.equal(first.body.inForce, false, 'premise: a fresh browser holds no consent');
  const allowed = await consent(jar, null, 'PUT', { states: allowStates(first.body.defaults), flowsVersion: first.body.flowsVersion, own: [], ownComplete: true });
  assert.equal(allowed.status, 200, allowed.text);
  assert.ok(jar.has(CONSENT_COOKIE_NAME), 'premise: the signed-out Allow set the consent cookie');
  const signIn = await consent(jar, SIGNED_IN, 'GET');
  return { jar, signIn };
}

// --- Criterion 4 (kept): R9 P4's keep at sign-in ----------------------------------------------------------

test('A5 criterion 4 (kept): a consent given signed out, then sign-in, is kept on the account, in force', async () => {
  const { jar, signIn } = await consentedSignedOutThenSignedIn();
  assert.equal(signIn.body.inForce, true, `the sign-in read is not in force: ${signIn.text}`);
  assert.equal(signIn.body.store, 'row');
  assert.equal(signIn.body.keptFromCookie, true, 'the sign-in read does not say the consent was kept from the cookie');
  assert.equal(signIn.body.states.socrata.state, 'on', 'the row does not hold the cookie\'s states');
  assert.ok(globals.__a5Withdraw.rows.has(DB_ID), 'no row was written for the account');
  assert.equal(signIn.setCookie, null, 'the sign-in read touched the cookie');
  assert.ok(jar.has(CONSENT_COOKIE_NAME), 'the sign-in read cleared the cookie');
});

// --- Criterion 1: the withdraw holds ------------------------------------------------------------------------

test('A5 criterion 1: consent signed out, sign in, "Withdraw consent" signed in, then the next read is not in force and the account holds no row', async () => {
  const { jar, signIn } = await consentedSignedOutThenSignedIn();
  assert.equal(signIn.body.inForce, true, 'premise: the sign-in read kept the consent');
  assert.equal(signIn.body.keptFromCookie, true, 'premise: kept from the cookie');

  const withdrawn = await consent(jar, SIGNED_IN, 'DELETE');
  assert.equal(withdrawn.status, 200, withdrawn.text);
  assert.equal(withdrawn.body.inForce, false);
  assert.equal(globals.__a5Withdraw.rows.has(DB_ID), false, 'premise: the DELETE removed the row');

  // The client's read after the write, with the cookies the browser now holds.
  const next = await consent(jar, SIGNED_IN, 'GET');
  assert.equal(next.body.inForce, false, `the withdraw did not hold: the next read is in force again (${next.text})`);
  assert.equal('keptFromCookie' in next.body, false, 'the next read kept the browser\'s consent on the account again');
  assert.equal(globals.__a5Withdraw.rows.has(DB_ID), false, 'the account holds a row after the withdraw and the next read');
  assert.equal(jar.has(CONSENT_COOKIE_NAME), false, 'the browser still holds the consent cookie after a signed-in withdraw');
});

// --- Criterion 2: the browser's consent has ended -------------------------------------------------------------

test('A5 criterion 2: after a signed-in withdraw, a signed-out read from the same browser is not in force either', async () => {
  const { jar } = await consentedSignedOutThenSignedIn();
  await consent(jar, SIGNED_IN, 'DELETE');
  await consent(jar, SIGNED_IN, 'GET');
  const signedOut = await consent(jar, null, 'GET');
  assert.equal(signedOut.body.store, 'cookie');
  assert.equal(signedOut.body.inForce, false, `the browser's consent outlived the withdraw: ${signedOut.text}`);
});

// --- Criterion 3 (kept): a signed-in withdraw with no consent cookie -----------------------------------------

test('A5 criterion 3 (kept): a signed-in withdraw with no consent cookie removes the row, answers as before, and the next read is not in force', async () => {
  globals.__a5Withdraw.rows = new Map();
  const jar: Jar = new Map();
  const first = await consent(jar, SIGNED_IN, 'GET');
  assert.equal(first.body.inForce, false, 'premise: no consent yet');
  const allowed = await consent(jar, SIGNED_IN, 'PUT', { states: allowStates(first.body.defaults), flowsVersion: first.body.flowsVersion, own: [], ownComplete: true });
  assert.equal(allowed.status, 200, allowed.text);
  assert.equal(allowed.setCookie, null, 'premise: a signed-in Allow sets no cookie');
  assert.equal(jar.size, 0, 'premise: the browser holds no cookie');
  const before = await consent(jar, SIGNED_IN, 'GET');
  assert.equal(before.body.inForce, true, 'premise: the consent is in force on the account');

  const withdrawn = await consent(jar, SIGNED_IN, 'DELETE');
  assert.equal(withdrawn.status, 200);
  assert.equal(withdrawn.text, JSON.stringify({ inForce: false, store: 'row' }), 'the DELETE\'s answer changed');
  assert.equal(withdrawn.setCookie, null, 'a withdraw from a browser holding no consent cookie set a cookie');
  assert.equal(globals.__a5Withdraw.rows.has(DB_ID), false, 'the DELETE left the row');
  const next = await consent(jar, SIGNED_IN, 'GET');
  assert.equal(next.body.inForce, false, `the read after the withdraw is in force: ${next.text}`);
});

// --- Criterion 5: the query gate --------------------------------------------------------------------------------

test('A5 criterion 5: after the withdraw, a data question through /api/compare-stream is refused for no consent, signed in and signed out', async () => {
  const { jar } = await consentedSignedOutThenSignedIn();
  // The contrast: with the consent in force the same question passes the gate and stops at the limiter.
  const served = await ask(jar, SIGNED_IN);
  assert.equal(served.limiter, 1, `premise: before the withdraw the question passed the consent gate (codes ${JSON.stringify(served.codes)})`);
  assert.equal(served.status, 429, 'premise: the limiter stub answers "limited"');

  await consent(jar, SIGNED_IN, 'DELETE');
  await consent(jar, SIGNED_IN, 'GET');

  const signedIn = await ask(jar, SIGNED_IN);
  assert.equal(signedIn.limiter, 0, 'the question passed the consent gate after the withdraw (signed in)');
  assert.ok(signedIn.codes.length > 0, `no refusal was answered (status ${signedIn.status})`);
  assert.ok(signedIn.codes.every((code) => code === 'consent_required'), `signed in: ${JSON.stringify(signedIn.codes)}`);

  const signedOut = await ask(jar, null);
  assert.equal(signedOut.limiter, 0, 'the question passed the consent gate after the withdraw (signed out, same browser)');
  assert.ok(signedOut.codes.length > 0, `no refusal was answered (status ${signedOut.status})`);
  assert.ok(signedOut.codes.every((code) => code === 'consent_required'), `signed out: ${JSON.stringify(signedOut.codes)}`);
  assert.deepEqual(FETCHED, [], 'a request left the process');
});
