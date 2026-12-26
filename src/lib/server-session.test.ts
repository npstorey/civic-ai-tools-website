// The one session read (`src/lib/server-session.ts`, #892 row 2): with no
// sign-in secret set, a production server answers "signed out" instead of
// failing the request, and with a secret set it answers what next-auth does.
//
// THE DEFECT. In production next-auth refuses to run without a secret:
// `getServerSession` throws "There is a problem with the server configuration"
// (`next-auth/core/lib/assert.js`, `next-auth/next/index.js`). An instance
// brought up without `NEXTAUTH_SECRET`, which the deployment guide says is
// allowed until sign-in is wanted, therefore answered every page and route that
// reads the session with a 500, `/ask`, the consent read and the query routes
// among them.
//
// WHAT IS REAL. next-auth itself, `@/lib/auth` and its options, every page and
// route handler driven, the consent module, the flows statement and the model
// resolver. `NODE_ENV` is `production` throughout. STUBS, and why:
// `next/headers` (no request scope outside Next; it answers with the headers
// and cookies a drive sets, to next-auth and to the routes alike);
// `next/navigation`, `next/link` and `next-auth/react` (the surface harness's);
// `fetch` (refused and counted: no drive here may send anything).
// `DATABASE_URL` is unset and the real database handle is in place, so a caller
// that reached the database before refusing would throw rather than answer.
//
// THE CENSUS. The callers are derived, not listed: every JavaScript or
// TypeScript file `git ls-files` names, tests excepted, is parsed, and one that
// reads the session is found by its import. It fails when a file takes
// `getServerSession` (or its older name) from `next-auth`, takes the package
// whole (a namespace import, a `require`, a dynamic `import`), or calls a
// function of that name it did not import from the shared module. Each derived
// caller must have a drive in CALLERS below, and each entry there must still be
// a caller. The files that reach the session through `resolveRequestUser`
// (`src/lib/api-auth.ts`) are derived the same way and driven too.
//
// BLIND SPOTS, stated.
//   - A session read by another road: `getToken` (`next-auth/jwt`), which
//     `/api/session-status` uses, or `NextAuth(authOptions)`, the sign-in
//     handler. Neither calls `getServerSession`, and neither is changed.
//   - A caller that imports the shared module and re-exports its function is
//     seen as a caller; what imports it from there is not. The third census
//     assertion refuses such a re-export.
//   - A file not yet staged is not in `git ls-files`.
//   - One request per caller. A handler with several branches is driven to the
//     refusal its session read decides, not through every branch behind it.
//   - Not `next build`'s output: `next-auth` is loaded by Node, not bundled, and
//     "once per process" is measured in one process.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import * as nodeModule from 'node:module';
import type { ReactElement } from 'react';
import ts from 'typescript';
import { CONSENT_SURFACE_STUBS, SRC, mount, registerSurfaceHooks } from '../components/sources/surface-test-harness.ts';

const REPO_ROOT = path.resolve(SRC, '..');
const ORIGIN = 'https://records.example.test';

// --- The process, as an instance with no sign-in secret runs it ---------------------

const env = process.env as Record<string, string | undefined>;
for (const name of [
  'NEXTAUTH_SECRET', 'AUTH_SECRET', 'DATABASE_URL', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'APP_HOST', 'MARKETING_HOST',
  'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'SIGN_IN_ALLOWLIST',
  'MODEL_API_KIND', 'MODEL_API_AUTH', 'MODEL_API_VERSION', 'MODEL_API_BASE_URL', 'MODEL_CATALOG', 'MODEL_CATALOG_PATH',
  'OPENROUTER_API_KEY', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL', 'SITE_SEAL_ONLY', 'SITE_OUTPUT_FORMAT', 'EXECUTOR_DRIVER',
  'BLOB_READ_WRITE_TOKEN', 'VERCEL', 'VERCEL_ENV', 'VERCEL_URL', 'AUTH_TRUST_HOST',
]) delete env[name];
env.NODE_ENV = 'production';
env.NEXTAUTH_URL = ORIGIN;
// Placeholders: a query route refuses for want of these before it reads the session.
env.MODEL_API_KEY = 'placeholder-model-key';
env.RATE_LIMIT_SECRET = randomBytes(24).toString('hex');
env.SOCRATA_MCP_URL = 'http://127.0.0.1:9/socrata';
// The upload grant refuses inside the driver's own protocol, so a driver that needs no platform credential is named.
env.BLOB_DRIVER = 's3';
env.S3_ENDPOINT = 'http://127.0.0.1:9';
env.S3_BUCKET = 'placeholder';

/** The request `next/headers` answers with. */
interface RequestScope { headers: Record<string, string>; cookies: Record<string, string> }
const scope: RequestScope = { headers: {}, cookies: {} };
(globalThis as unknown as { __w892Scope: RequestScope }).__w892Scope = scope;

const { 'next-auth': _sessionStub, '@/lib/auth': _optionsStub, ...SURFACE } = CONSENT_SURFACE_STUBS;
void _sessionStub;
void _optionsStub;
registerSurfaceHooks(SURFACE);

// `next/headers` has a hook of its own: next-auth loads it with `require`, so its stand-in is CommonJS, which the
// surface harness's are not. Typed here because the installed `@types/node` predates `registerHooks`.
interface HookResult { url?: string; format?: string; source?: string; shortCircuit?: boolean }
type Next = (first: string, context: unknown) => HookResult;
const { registerHooks } = nodeModule as unknown as {
  registerHooks(hooks: { resolve(specifier: string, context: unknown, next: Next): HookResult; load(url: string, context: unknown, next: Next): HookResult }): void;
};
const HEADERS_URL = 'file:///w892-next-headers-stub.cjs';
registerHooks({
  resolve: (specifier, context, next) => (specifier === 'next/headers' ? { url: HEADERS_URL, format: 'commonjs', shortCircuit: true } : next(specifier, context)),
  load: (url, context, next) => (url === HEADERS_URL ? {
    format: 'commonjs',
    shortCircuit: true,
    source: `
      const S = globalThis.__w892Scope;
      exports.headers = async () => new Headers({ 'x-forwarded-for': '203.0.113.92', ...S.headers });
      exports.cookies = async () => ({ getAll: () => Object.entries(S.cookies).map(([name, value]) => ({ name, value })) });`,
  } : next(url, context)),
});

const FETCHED: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL) => {
  FETCHED.push(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  throw new TypeError('fetch failed');
}) as typeof fetch;

/** Every line logged through `console`, kept for the log assertions and not printed. */
const LOGGED: string[] = [];
for (const level of ['error', 'warn', 'info', 'log'] as const) {
  console[level] = (...args: unknown[]) => { LOGGED.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a) ?? String(a))).join(' ')); };
}

// --- What is driven ------------------------------------------------------------------

const { NextRequest } = await import('next/server.js');
const nextAuth = (await import('next-auth')) as unknown as { getServerSession(options: unknown): Promise<unknown> };
const { authOptions } = await import('@/lib/auth');
const { encode } = await import('next-auth/jwt');
const { getDefaultModel } = await import('@/lib/model-resolver');

/** The module under test, by a specifier typed `string` so the commit that adds this test alone type-checks. */
const SHARED: string = '@/lib/server-session';
const shared = (await import(SHARED).catch(() => null)) as { getServerSession(): Promise<unknown> } | null;
const readSession = (): Promise<unknown> => {
  assert.ok(shared, 'src/lib/server-session.ts does not exist');
  return shared.getServerSession();
};

type Params = Record<string, string>;
type Handler = (request: InstanceType<typeof NextRequest>, context: { params: Promise<Params> }) => Promise<Response>;
type Module = Record<string, unknown>;
const load = async (specifier: string): Promise<Module> => (await import(specifier)) as Module;

/** What a caller answered: a page's text, a redirect's address, or a response's status and `error`/`code`. */
async function route(specifier: string, method: string, init: { path?: string; body?: unknown; params?: Params; headers?: Record<string, string> } = {}): Promise<{ status: number; code?: unknown; body: string }> {
  const handler = (await load(specifier))[method] as Handler;
  const request = new NextRequest(`${ORIGIN}${init.path ?? '/api/driven'}`, {
    method,
    headers: { 'content-type': 'application/json', origin: ORIGIN, host: new URL(ORIGIN).host, ...init.headers },
    ...(method === 'GET' ? {} : { body: JSON.stringify(init.body ?? {}) }),
  });
  const response = await handler(request, { params: Promise.resolve(init.params ?? {}) });
  const body = await response.text();
  let code: unknown;
  try { code = (JSON.parse(body) as { code?: unknown }).code; } catch { /* not JSON: a stream */ }
  return { status: response.status, ...(code === undefined ? {} : { code }), body };
}

async function page(specifier: string): Promise<string> {
  const render = (await load(specifier)).default as (props: { searchParams: Promise<Params> }) => Promise<ReactElement>;
  const surface = await mount(await render({ searchParams: Promise.resolve({}) }));
  try { return surface.text(); } finally { surface.unmount(); }
}

const QUESTION = { query: 'How many permits were issued last year?', model: getDefaultModel().id };
const SLUG = { params: { slug: 'driven-record' } };

/** An observation is what a drive returns when the caller answered signed out; `refuses` says a sign-in is needed there. */
interface Caller { refuses: boolean; drive: () => Promise<void> }

const refused = (specifier: string, method: string, init: Parameters<typeof route>[2] = {}): Caller => ({
  refuses: true,
  drive: async () => {
    const answer = await route(specifier, method, init);
    assert.equal(answer.status, 401, `${method} ${specifier} answered ${answer.status}: ${answer.body.slice(0, 300)}`);
  },
});

const NO_PROVIDER = /no sign-in provider configured/i;

const CALLERS: Record<string, Caller> = {
  'src/app/(app)/ask/page.tsx': {
    refuses: true,
    drive: async () => assert.match(await page('@/app/(app)/ask/page'), NO_PROVIDER, 'the signed-out panel'),
  },
  'src/app/(app)/auth/device/page.tsx': {
    refuses: true,
    drive: async () => {
      const text = await page('@/app/(app)/auth/device/page');
      assert.match(text, /Authorize device/);
      assert.match(text, NO_PROVIDER, 'the signed-out panel');
    },
  },
  'src/app/(app)/dashboard/page.tsx': {
    refuses: true,
    drive: async () => { await assert.rejects(page('@/app/(app)/dashboard/page'), { message: 'redirect /' }); },
  },
  'src/app/api/auth/device/approve/route.ts': refused('@/app/api/auth/device/approve/route', 'POST', { body: { user_code: 'ABCD-EFGH' } }),
  'src/app/api/auth/device/lookup/route.ts': refused('@/app/api/auth/device/lookup/route', 'GET', { path: '/api/auth/device/lookup?user_code=ABCD-EFGH' }),
  'src/app/api/auth/tokens/[id]/route.ts': refused('@/app/api/auth/tokens/[id]/route', 'DELETE', { params: { id: 'driven-token' } }),
  'src/app/api/auth/tokens/route.ts': refused('@/app/api/auth/tokens/route', 'GET'),
  'src/app/api/evidence/[slug]/attestations/route.ts': refused('@/app/api/evidence/[slug]/attestations/route', 'POST', SLUG),
  'src/app/api/evidence/[slug]/evaluate/route.ts': refused('@/app/api/evidence/[slug]/evaluate/route', 'POST', SLUG),
  'src/app/api/evidence/[slug]/publish/route.ts': refused('@/app/api/evidence/[slug]/publish/route', 'POST', SLUG),
  'src/app/api/evidence/[slug]/reinstate/route.ts': refused('@/app/api/evidence/[slug]/reinstate/route', 'POST', SLUG),
  'src/app/api/evidence/[slug]/replay/route.ts': refused('@/app/api/evidence/[slug]/replay/route', 'POST', SLUG),
  'src/app/api/evidence/[slug]/withdraw/route.ts': refused('@/app/api/evidence/[slug]/withdraw/route', 'POST', SLUG),
  'src/app/api/evidence/generate-summary/route.ts': refused('@/app/api/evidence/generate-summary/route', 'POST'),
  'src/app/api/query-notebook/route.ts': refused('@/app/api/query-notebook/route', 'POST', { body: QUESTION }),
  'src/lib/api-auth.ts': {
    refuses: true,
    drive: async () => {
      const { resolveRequestUser } = (await load('@/lib/api-auth')) as { resolveRequestUser(request: Request): Promise<unknown> };
      assert.equal(await resolveRequestUser(new NextRequest(`${ORIGIN}/api/evidence`)), null);
    },
  },
  'src/lib/evidence/sealed-access.ts': {
    refuses: true,
    drive: async () => {
      const gate = (await load('@/lib/evidence/sealed-access')) as {
        sessionUserIsCreator(record: unknown): Promise<boolean>;
        canReadRecord(request: Request, record: unknown): Promise<boolean>;
      };
      const sealed = { visibility: 'sealed', creatorId: 'account-1' };
      assert.equal(await gate.sessionUserIsCreator(sealed), false, 'a sealed record opened to a signed-out reader on its page');
      assert.equal(await gate.canReadRecord(new NextRequest(`${ORIGIN}/api/evidence/driven-record`), sealed), false, 'a sealed record opened to a signed-out request');
    },
  },
  // No sign-in is needed below: each answers a signed-out reader, and its own refusal is not about the session.
  'src/app/api/compare/route.ts': {
    refuses: false,
    drive: async () => {
      const answer = await route('@/app/api/compare/route', 'POST', { body: QUESTION });
      assert.deepEqual({ status: answer.status, code: answer.code }, { status: 403, code: 'consent_required' }, answer.body.slice(0, 300));
    },
  },
  'src/app/api/compare-stream/route.ts': {
    refuses: false,
    drive: async () => {
      const answer = await route('@/app/api/compare-stream/route', 'POST', { body: QUESTION });
      assert.match(answer.body, /"consent_required"/, answer.body.slice(0, 300));
    },
  },
  'src/app/api/rate-limit/route.ts': {
    refuses: false,
    drive: async () => {
      const answer = await route('@/app/api/rate-limit/route', 'GET');
      assert.equal(answer.status, 200, answer.body.slice(0, 300));
      assert.equal((JSON.parse(answer.body) as { authenticated?: unknown }).authenticated, false);
    },
  },
  'src/app/api/sources/consent/route.ts': {
    refuses: false,
    drive: async () => {
      const read = await route('@/app/api/sources/consent/route', 'GET', { path: '/api/sources/consent' });
      assert.equal(read.status, 200, read.body.slice(0, 300));
      const { inForce, store, flowsVersion } = JSON.parse(read.body) as { inForce: unknown; store: unknown; flowsVersion: string };
      assert.deepEqual({ inForce, store }, { inForce: false, store: 'cookie' });
      const stored = await route('@/app/api/sources/consent/route', 'PUT', { path: '/api/sources/consent', body: { states: { socrata: 'on' }, flowsVersion } });
      assert.equal(stored.status, 200, stored.body.slice(0, 300));
      const withdrawn = await route('@/app/api/sources/consent/route', 'DELETE', { path: '/api/sources/consent' });
      assert.equal(withdrawn.status, 200, withdrawn.body.slice(0, 300));
      // The one handler here that needs an account refuses.
      const dismissed = await route('@/app/api/sources/consent/route', 'PATCH', { path: '/api/sources/consent', body: { flowsVersion } });
      assert.deepEqual({ status: dismissed.status, code: dismissed.code }, { status: 400, code: 'no_notices' });
    },
  },
  'src/app/api/sources/consent/decision/route.ts': {
    refuses: false,
    drive: async () => {
      const answer = await route('@/app/api/sources/consent/decision/route', 'POST', { body: { key: 'a'.repeat(32), decision: 'allow' } });
      // No key-value store is configured, so no pause was ever minted here.
      assert.equal(answer.status, 503, answer.body.slice(0, 300));
    },
  },
};

/** The files that reach the session through `resolveRequestUser` alone. */
const THROUGH_API_AUTH: Record<string, () => Promise<void>> = {
  'src/app/api/evidence/route.ts': refused('@/app/api/evidence/route', 'POST').drive,
  'src/app/api/evidence/[slug]/publish/route.ts': CALLERS['src/app/api/evidence/[slug]/publish/route.ts'].drive,
  'src/lib/evidence/sealed-access.ts': CALLERS['src/lib/evidence/sealed-access.ts'].drive,
  'src/app/api/blob/upload-token/route.ts': refused('@/app/api/blob/upload-token/route', 'POST', {
    body: {
      type: 'blob.generate-client-token',
      payload: { pathname: `evidence-refs/${'0'.repeat(64)}.json`, clientPayload: null, multipart: false, contentType: 'application/json', contentLength: 2 },
    },
  }).drive,
};

/** Run `body` with the secrets as given: `authOptions.secret` is what `NEXTAUTH_SECRET` was when the module loaded. */
async function withSecrets(secrets: { options?: string; nextauth?: string; auth?: string }, body: () => Promise<void>): Promise<void> {
  const set = (name: string, value: string | undefined) => { if (value === undefined) delete env[name]; else env[name] = value; };
  authOptions.secret = secrets.options;
  set('NEXTAUTH_SECRET', secrets.nextauth);
  set('AUTH_SECRET', secrets.auth);
  try { await body(); } finally {
    authOptions.secret = undefined;
    set('NEXTAUTH_SECRET', undefined);
    set('AUTH_SECRET', undefined);
    scope.headers = {};
    scope.cookies = {};
  }
}

const SECRET = randomBytes(32).toString('base64');
const CONFIGURED = { options: SECRET, nextauth: SECRET };

/** A session cookie as this instance's sign-in writes it (https origin, so the `__Secure-` name). */
async function signedInCookies(secret: string): Promise<Record<string, string>> {
  return { '__Secure-next-auth.session-token': await encode({ secret, token: { sub: '4242', name: 'Fixture Reader' } }) };
}

// --- No secret -------------------------------------------------------------------------

test('no sign-in secret: /ask renders its signed-out panel', () => withSecrets({}, CALLERS['src/app/(app)/ask/page.tsx'].drive));
test('no sign-in secret: GET /api/sources/consent answers a signed-out reader', () => withSecrets({}, CALLERS['src/app/api/sources/consent/route.ts'].drive));
test('no sign-in secret: /api/compare reaches the consent check', () => withSecrets({}, CALLERS['src/app/api/compare/route.ts'].drive));

test('no sign-in secret: every caller answers a signed-out reader, and each that needs a sign-in refuses', async (t) => {
  for (const [file, caller] of Object.entries(CALLERS)) {
    await t.test(`${caller.refuses ? 'refuses' : 'answers'}: ${file}`, () => withSecrets({}, caller.drive));
  }
  for (const [file, drive] of Object.entries(THROUGH_API_AUTH)) {
    await t.test(`refuses through resolveRequestUser: ${file}`, () => withSecrets({}, drive));
  }
  assert.deepEqual(FETCHED, [], 'a drive sent a request');
});

test('no sign-in secret: a session cookie signs nobody in', () => withSecrets({}, async () => {
  scope.cookies = await signedInCookies(SECRET);
  assert.equal(await readSession(), null);
}));

/**
 * next-auth reads the three places with `??` (`next-auth/next/index.js`), so an empty string is taken as the secret and
 * the next place is not read, and `assert.js` then refuses it as no secret. The shared read answers null on exactly the
 * settings next-auth throws on; each row says which.
 */
const EMPTY_CASES: Array<{ name: string; secrets: { options?: string; nextauth?: string; auth?: string }; none: boolean }> = [
  { name: 'nothing set', secrets: {}, none: true },
  { name: 'NEXTAUTH_SECRET empty', secrets: { options: '', nextauth: '' }, none: true },
  { name: 'NEXTAUTH_SECRET empty and AUTH_SECRET set: the empty value hides it', secrets: { options: '', nextauth: '', auth: SECRET }, none: true },
  { name: 'AUTH_SECRET empty', secrets: { auth: '' }, none: true },
  { name: 'NEXTAUTH_SECRET set', secrets: CONFIGURED, none: false },
  { name: 'only the environment\'s NEXTAUTH_SECRET set, after the options were built', secrets: { nextauth: SECRET }, none: false },
  { name: 'only AUTH_SECRET set', secrets: { auth: SECRET }, none: false },
];
for (const { name, secrets, none } of EMPTY_CASES) {
  test(`which settings count as no secret: ${name}`, () => withSecrets(secrets, async () => {
    scope.cookies = await signedInCookies(SECRET);
    if (none) {
      await assert.rejects(nextAuth.getServerSession(authOptions), /problem with the server configuration/, 'next-auth itself accepts this setting');
      assert.equal(await readSession(), null);
    } else {
      const session = (await readSession()) as { user?: { id?: string } } | null;
      assert.equal(session?.user?.id, '4242');
    }
  }));
}

test('the server log says once per process which variable is unset, and prints no value', async () => {
  await withSecrets({}, async () => { await readSession(); await readSession(); });
  const lines = LOGGED.filter((line) => line.startsWith('[server-session]'));
  assert.deepEqual(lines, [
    '[server-session] NEXTAUTH_SECRET is not set, so sign-in is unavailable and every reader is answered as signed out. Set it and restart the server to turn sign-in on.',
  ]);
});

// --- A secret set: nothing changes -------------------------------------------------------

test('a secret set: every caller answers a signed-out reader as before', async (t) => {
  for (const [file, caller] of Object.entries(CALLERS)) await t.test(file, () => withSecrets(CONFIGURED, caller.drive));
});

test('a secret set: the read is next-auth\'s own, signed in and signed out', () => withSecrets(CONFIGURED, async () => {
  assert.equal(await readSession(), null);
  assert.equal(await nextAuth.getServerSession(authOptions), null);
  scope.cookies = await signedInCookies(SECRET);
  const own = (await nextAuth.getServerSession(authOptions)) as { user?: { id?: string } } | null;
  assert.equal(own?.user?.id, '4242', 'the fixture cookie no longer signs its reader in');
  assert.deepEqual(await readSession(), own);
  // Through a route: the reader's own quota, keyed on the account.
  const limit = await route('@/app/api/rate-limit/route', 'GET');
  assert.equal((JSON.parse(limit.body) as { authenticated?: unknown }).authenticated, true);
}));

test('a secret set: any other failure still throws', () => withSecrets(CONFIGURED, async () => {
  scope.cookies = { '__Secure-next-auth.callback-url': 'not a url' };
  await assert.rejects(nextAuth.getServerSession(authOptions), /problem with the server configuration/, 'the fixture no longer makes next-auth fail');
  await assert.rejects(readSession(), /problem with the server configuration/);
}));

test('outside production next-auth runs without a secret, and the read is still its own', () => withSecrets({}, async () => {
  env.NODE_ENV = 'development';
  try {
    assert.equal(await nextAuth.getServerSession(authOptions), null);
    assert.equal(await readSession(), null);
    scope.cookies = { '__Secure-next-auth.callback-url': 'not a url' };
    await assert.rejects(readSession(), /problem with the server configuration/, 'the read did not reach next-auth');
  } finally { env.NODE_ENV = 'production'; }
}));

// --- The census -----------------------------------------------------------------------------

const SHARED_MODULE = 'src/lib/server-session.ts';
const SESSION_READS = new Set(['getServerSession', 'unstable_getServerSession']);

interface Reading { direct: string[]; shared: boolean; unimported: string[]; reexported: string[]; resolvesUser: boolean }

/** Read one file's imports and calls. `direct` and `unimported` name what the census refuses. */
function readSource(file: string, text: string): Reading {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, /x$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const at = (node: ts.Node) => `${file}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}`;
  const reading: Reading = { direct: [], shared: false, unimported: [], reexported: [], resolvesUser: false };
  const isPackage = (node: ts.Node | undefined): boolean => node !== undefined && ts.isStringLiteralLike(node) && /^next-auth(\/next)?$/.test(node.text);
  const isShared = (node: ts.Node | undefined): boolean => node !== undefined && ts.isStringLiteralLike(node) && /(^@\/lib|(^|\/)\.{1,2}(\/.*)?)\/server-session(\.ts)?$/.test(node.text);
  const local = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && node.importClause && !node.importClause.isTypeOnly) {
      const named = node.importClause.namedBindings;
      if (isPackage(node.moduleSpecifier) && named) {
        if (ts.isNamespaceImport(named)) reading.direct.push(`${at(node)} takes next-auth whole`);
        else for (const el of named.elements) if (!el.isTypeOnly && SESSION_READS.has((el.propertyName ?? el.name).text)) reading.direct.push(`${at(el)} imports ${(el.propertyName ?? el.name).text} from next-auth`);
      }
      if (isShared(node.moduleSpecifier) && named && ts.isNamedImports(named)) {
        reading.shared = true;
        for (const el of named.elements) local.add(el.name.text);
      }
    }
    if (ts.isExportDeclaration(node) && (isPackage(node.moduleSpecifier) || isShared(node.moduleSpecifier)) && !node.isTypeOnly) reading.reexported.push(at(node));
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const loads = callee.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(callee) && callee.text === 'require');
      if (loads && isPackage(node.arguments[0])) reading.direct.push(`${at(node)} loads next-auth whole`);
      const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : '';
      if (SESSION_READS.has(name) && !(ts.isIdentifier(callee) && local.has(name))) reading.unimported.push(`${at(node)} calls ${name}(`);
      if (name === 'resolveRequestUser') reading.resolvesUser = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return reading;
}

const readings = new Map<string, Reading>();
for (const file of execFileSync('git', ['ls-files', '-z', '--full-name'], { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\0')) {
  if (!/\.(c|m)?[jt]sx?$/.test(file) || /\.test\.(c|m)?[jt]sx?$/.test(file) || !fs.existsSync(path.join(REPO_ROOT, file))) continue;
  readings.set(file, readSource(file, fs.readFileSync(path.join(REPO_ROOT, file), 'utf8')));
}

test('census: the session is read through the shared module and nowhere else', () => {
  assert.ok(readings.size > 100, `git ls-files yielded ${readings.size} source files: the scan has stopped measuring`);
  const outside = [...readings].filter(([file]) => file !== SHARED_MODULE).flatMap(([, r]) => [...r.direct, ...r.unimported, ...r.reexported]);
  assert.deepEqual(outside, [], `read the session with getServerSession() from @/lib/server-session:\n  ${outside.join('\n  ')}`);
  assert.equal(readings.get(SHARED_MODULE)?.direct.length, 1, 'the shared module itself no longer reads next-auth');
});

test('census: every caller is driven above, and every drive is of a caller', () => {
  const callers = [...readings].filter(([, r]) => r.shared || r.unimported.length > 0).map(([file]) => file).filter((file) => file !== SHARED_MODULE).sort();
  assert.deepEqual(callers, Object.keys(CALLERS).sort());
  const throughApiAuth = [...readings].filter(([, r]) => r.resolvesUser).map(([file]) => file).sort();
  assert.deepEqual(throughApiAuth, Object.keys(THROUGH_API_AUTH).sort());
});

test('census: the scan sees each form it refuses', () => {
  const seen = (text: string) => { const r = readSource('fixture.ts', text); return { refused: [...r.direct, ...r.unimported, ...r.reexported].length, shared: r.shared }; };
  assert.deepEqual(seen("import { getServerSession } from 'next-auth'; await getServerSession(o);"), { refused: 2, shared: false });
  assert.deepEqual(seen("import { getServerSession as read } from 'next-auth/next'; await read(o);"), { refused: 1, shared: false });
  assert.deepEqual(seen("import { unstable_getServerSession } from 'next-auth';"), { refused: 1, shared: false });
  assert.deepEqual(seen("import * as auth from 'next-auth'; await auth.getServerSession(o);"), { refused: 2, shared: false });
  assert.deepEqual(seen("const { getServerSession } = await import('next-auth'); await getServerSession(o);"), { refused: 2, shared: false });
  assert.deepEqual(seen("const auth = require('next-auth');"), { refused: 1, shared: false });
  assert.deepEqual(seen("export { getServerSession } from '@/lib/server-session';"), { refused: 1, shared: false });
  assert.deepEqual(seen("import { getServerSession } from '@/lib/server-session'; await getServerSession();"), { refused: 0, shared: true });
  assert.deepEqual(seen("import { getServerSession } from './server-session.ts'; await getServerSession();"), { refused: 0, shared: true });
  assert.deepEqual(seen("import NextAuth from 'next-auth'; import type { NextAuthOptions } from 'next-auth'; NextAuth(o);"), { refused: 0, shared: false });
  assert.deepEqual(seen("// getServerSession(authOptions)\nconst prose = 'getServerSession(';"), { refused: 0, shared: false });
});
