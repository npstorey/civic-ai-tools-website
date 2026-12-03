// S4 W4-B (npstorey/civic-ai-tools#335; K2 = A, G0-4 as ruled 7388573885): "Disable all data sources".
//
// THE CHANGE. The consent route's `PUT { change: { scope: 'all', state: 'off' }, flowsVersion }` sets every configured
// source Off and clears every flag, on a consent in force, signed in (the account's row) and signed out (the cookie).
// The consent stays in force, so a question is refused by the send guard for no source On (`no_sources_on`), not asked
// for consent again.
//
// WHAT IS DRIVEN. The consent route's real GET and PUT, the real `/api/compare-stream` (its consent gate), and the
// client guard's predicate (`noSourceOnReason`, which `guardQuestion` reads), in the order a browser sends them, with
// one cookie jar between them that applies each response's `Set-Cookie` as a browser does. The harness is A5's
// (`withdraw-ends-browser-consent-driven.test.ts`): the same stubs, for the same reasons.
//
// WHAT MAKES IT ABLE TO FAIL. Before W4-B the route refuses the body (400 `invalid_consent`) and changes nothing, so
// every source keeps its state, Socrata stays On, and the question after it passes the gate and reaches the limiter.
// The contrast (before the change, the same question reaches the limiter) shows the drive can read "passed the gate";
// the guard's predicate is read on the states the route's own GET returns, under the most permissive pair (in loop,
// with the store), so 'every-off' cannot come from a site that cannot ask.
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

interface W4b { session: unknown; rows: Map<string, unknown>; limiter: number }
const globals = globalThis as unknown as { __w4bDisableAll: W4b };
globals.__w4bDisableAll = { session: null, rows: new Map(), limiter: 0 };

const STUB_PREFIX = 'file:///w4b-disable-all-stub/';
const STUB_SOURCE: Record<string, string> = {
  'next/headers': `export async function headers() { return new Headers({ 'x-forwarded-for': '203.0.113.46' }); }`,
  'next-auth': `export async function getServerSession() { return globalThis.__w4bDisableAll.session; }`,
  '@/lib/auth': `export const authOptions = {};`,
  '@/lib/rate-limit': `
    export async function checkRateLimit() { globalThis.__w4bDisableAll.limiter += 1; return { remaining: 0, limit: 1, resetAt: 0 }; }
    export function isRateLimited() { return true; }
    export async function incrementRateLimit() {}
    export async function consumeRateLimit(...a) { return checkRateLimit(...a); }
    export function getMissingRateLimitSecretError() { return null; }`,
  '@/lib/sandbox': `
    export class NotebookExecutionError extends Error {}
    export async function executeNotebook(notebook) { return { notebook, sandboxId: 'fixture-sandbox', executionDuration_ms: 1, pythonVersion: '3.13.0', libraries: {} }; }`,
  '@/lib/sources/consent-store': `
    const rows = () => globalThis.__w4bDisableAll.rows;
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
      throw new Error(`w4b disable-all test hook: cannot resolve ${specifier}`);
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
  'OIDC_CLIENT_SECRET', 'NEXT_PUBLIC_ANALYTICS_SERVICE', 'NEXT_PUBLIC_ANALYTICS_ID',
  'DATABASE_URL', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'SOURCE_ROUTING', 'MODEL_API_BASE_URL',
]) delete process.env[name];
// The built-in model endpoint and its catalog; no request reaches it (`fetch`, above).
process.env.MODEL_API_KEY = 'fixture-model-key-w4b';
process.env.SOCRATA_MCP_URL = 'https://socrata.fixture.example';
process.env.CKAN_MCP_URL = 'https://ckan.fixture.example/mcp';
process.env.EXECUTOR_DRIVER = 'none';

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Handler = (request: Request) => Promise<Response>;
const consentRoute = (await import('./sources/consent/route.ts')) as unknown as Record<'GET' | 'PUT', Handler>;
const compareStream = (await import('./compare-stream/route.ts')) as unknown as { POST: Handler };
const { CONSENT_COOKIE_NAME } = (await import('../../lib/sources/consent.ts')) as Mod;
const { getDefaultModel } = (await import('../../lib/model-resolver.ts')) as Mod;
const { noSourceOnReason } = (await import('../../components/sources/useSourceConsent.ts')) as Mod;

const ORIGIN = 'https://site.fixture.example';
const DB_ID = 'b4b4b4b4-0000-4000-8000-00000000b4b4';
const SIGNED_IN = { user: { id: 'gh-fixture-w4b', dbId: DB_ID } };

// --- The browser: one cookie jar, applied as a browser applies `Set-Cookie` ---------------------------------

type Jar = Map<string, string>;

function cookieHeader(jar: Jar): string | undefined {
  return jar.size === 0 ? undefined : [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
}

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

async function consent(jar: Jar, session: unknown, method: 'GET' | 'PUT', body?: unknown): Promise<Sent> {
  globals.__w4bDisableAll.session = session;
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

async function ask(jar: Jar, session: unknown): Promise<Asked> {
  globals.__w4bDisableAll.session = session;
  globals.__w4bDisableAll.limiter = 0;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const cookie = cookieHeader(jar);
  if (cookie) headers.cookie = cookie;
  const response = await compareStream.POST(new Request(`${ORIGIN}/api/compare-stream`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ query: 'How many fixture permits were issued?', model: getDefaultModel().id, mcpOnly: true }),
  }));
  apply(jar, response);
  const text = await response.text();
  const codes = text.split('\n').filter((line) => line.startsWith('data: ')).map((line) => (JSON.parse(line.slice('data: '.length)) as Mod).code);
  return { status: response.status, codes, limiter: globals.__w4bDisableAll.limiter };
}

/** A consent in force (Socrata On, every other configured source Ask first), and the question that then passes. */
async function consented(session: unknown): Promise<{ jar: Jar; ids: string[]; flowsVersion: string }> {
  globals.__w4bDisableAll.rows = new Map();
  const jar: Jar = new Map();
  const first = await consent(jar, session, 'GET');
  assert.equal(first.body.inForce, false, 'premise: no consent yet');
  const ids = Object.keys(first.body.defaults ?? {});
  assert.ok(ids.includes('socrata') && ids.length >= 2, `premise: Socrata and another source are configured, got ${ids.join(', ')}`);
  const states = Object.fromEntries(ids.map((id) => [id, id === 'socrata' ? 'on' : 'ask-first']));
  const allowed = await consent(jar, session, 'PUT', { states, flowsVersion: first.body.flowsVersion, own: [], ownComplete: true });
  assert.equal(allowed.status, 200, allowed.text);
  const served = await ask(jar, session);
  assert.equal(served.limiter, 1, `premise: with Socrata On the question passed the consent gate (codes ${JSON.stringify(served.codes)})`);
  return { jar, ids, flowsVersion: first.body.flowsVersion as string };
}

for (const { who, session } of [
  { who: 'signed out (the cookie)', session: null },
  { who: 'signed in (the account\'s row)', session: SIGNED_IN },
]) {
  test(`K2 = A (red), ${who}: "Disable all data sources" sets every configured source Off, the consent stays in force, and a question is refused for no source On`, async () => {
    const { jar, ids, flowsVersion } = await consented(session);

    const disabled = await consent(jar, session, 'PUT', { change: { scope: 'all', state: 'off' }, flowsVersion });
    assert.equal(disabled.status, 200, `the route refused { scope: 'all', state: 'off' }: ${disabled.text}`);
    assert.equal(disabled.body.inForce, true);
    if (session === null) assert.ok(disabled.setCookie?.startsWith(`${CONSENT_COOKIE_NAME}=`), 'signed out, the change set no consent cookie');
    else assert.equal(disabled.setCookie, null, 'signed in, the change touched the cookie');

    const next = await consent(jar, session, 'GET');
    assert.equal(next.body.inForce, true, `the consent is no longer in force after "Disable all": ${next.text}`);
    assert.deepEqual(ids.filter((id) => next.body.states?.[id]?.state !== 'off'), [], `a configured source is not Off: ${JSON.stringify(next.body.states)}`);
    assert.deepEqual(next.body.setOnItsOwn ?? [], [], 'a source is still set on its own');

    // The send guard (`guardQuestion` answers `none-on` on this predicate), under the most permissive pair.
    assert.equal(noSourceOnReason(ids, (id: string) => next.body.states?.[id]?.state, { routing: 'in-loop', store: true }), 'every-off', 'the send guard does not refuse with every source Off');

    const refused = await ask(jar, session);
    assert.equal(refused.limiter, 0, 'the question passed the consent gate with every source Off');
    assert.ok(refused.codes.length > 0, `no refusal was answered (status ${refused.status})`);
    assert.ok(refused.codes.every((code) => code === 'no_sources_on'), `the refusal is not no_sources_on: ${JSON.stringify(refused.codes)}`);
    assert.deepEqual(FETCHED, [], 'a request left the process');
  });
}

test('K2 = A: with no consent in force the change is refused 409 consent_required, and nothing is stored', async () => {
  globals.__w4bDisableAll.rows = new Map();
  const jar: Jar = new Map();
  const first = await consent(jar, null, 'GET');
  const refused = await consent(jar, null, 'PUT', { change: { scope: 'all', state: 'off' }, flowsVersion: first.body.flowsVersion });
  assert.ok(refused.status === 409 || refused.status === 400, `premise: a refusal, got ${refused.status}`);
  if (refused.status === 409) assert.equal(refused.body.code, 'consent_required');
  assert.equal(jar.size, 0, 'a cookie was set with no consent in force');
});

test('K2 = A (kept): "Enable all data sources" is unchanged: every source On, the consent in force', async () => {
  const { jar, ids, flowsVersion } = await consented(null);
  const enabled = await consent(jar, null, 'PUT', { change: { scope: 'all', state: 'on' }, flowsVersion });
  assert.equal(enabled.status, 200, enabled.text);
  const next = await consent(jar, null, 'GET');
  assert.deepEqual(ids.filter((id) => next.body.states?.[id]?.state !== 'on'), []);
});

test('K2 = A: any other state for the "all" scope is still refused', async () => {
  const { jar, flowsVersion } = await consented(null);
  const refused = await consent(jar, null, 'PUT', { change: { scope: 'all', state: 'ask-first' }, flowsVersion });
  assert.equal(refused.status, 400);
  assert.equal(refused.body.code, 'invalid_consent');
});
