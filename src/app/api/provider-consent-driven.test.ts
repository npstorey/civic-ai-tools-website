// The requirement: a withdrawn consent holds on every route that sends a question, or text from it, to the AI provider.
// Each such route reads the consent in force before any request to the provider, refuses with the typed consent refusal
// when none is in force, and needs the base consent only: a consent in force with no source On does not refuse it.
//
// WHAT IS DRIVEN. The real consent route (GET, PUT, DELETE), the real consent gate, and the real handlers of every
// route in the class that is not one of the four question routes, at both of their addresses, with one cookie jar
// between the requests that applies each response's `Set-Cookie` as a browser does. The real publish dialog
// (`PublishEvidenceDialog.tsx`, on its test harness) for what a refusal shows a reader.
//
// STUBS, and why: `next-auth`, `@/lib/auth` and `@/lib/api-auth` (the session and the publisher, set per step);
// `@/lib/sources/consent-store` (an in-memory row per account, so a keep, a write and a delete are read back);
// `@/lib/sources/consent-enforced` (the switch as shipped, which one test turns off); `next/headers`; `@/lib/db` and
// `@/lib/storage` (one sealed record and its package; every write is counted); `@/lib/evidence/sealed-access`; and,
// for one handler only, the signing, lifecycle and publication modules it imports. `fetch` is replaced by one that
// records every request and refuses it with a 403, so nothing leaves the process and the model client does not retry.
//
// WHAT MAKES IT ABLE TO FAIL. Each refusal is read beside a control in which the same handler, from the same browser,
// with a consent in force, reaches the AI provider: a drive that could not see a request would fail the control. The
// consent with every source Off is first shown refused `no_sources_on` by the gate the question routes read, so the
// fixture is the shape that refusal is about. The re-asked consent is first shown refused `consent_required` by that
// gate, on the row and on the cookie.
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

interface Drive {
  session: unknown;
  bearer: string | null;
  rows: Map<string, Record<string, unknown>>;
  pkg: unknown;
  writes: string[];
}
const globals = globalThis as unknown as { __providerConsent: Drive; __providerConsentSwitch: (on: boolean) => void };
globals.__providerConsent = { session: null, bearer: null, rows: new Map(), pkg: null, writes: [] };

const DB_ID = 'c0c0c0c0-0000-4000-8000-00000000c0c0';
const RECORD = {
  id: 'rec-fixture',
  slug: 'fixture-record',
  creatorId: DB_ID,
  visibility: 'sealed',
  basePackageHash: 'f'.repeat(64),
  basePackageStorageKey: 'evidence-packages/committed/fixture.json',
  basePackageSignature: 'fixture-signature',
};

const STUB_PREFIX = 'file:///provider-consent-stub/';
const STUB_SOURCE: Record<string, string> = {
  'next/headers': `export async function headers() { return new Headers({ 'x-forwarded-for': '203.0.113.46' }); } export async function cookies() { return { get() { return undefined; } }; }`,
  'next-auth': `export async function getServerSession() { return globalThis.__providerConsent.session; }`,
  '@/lib/auth': `export const authOptions = {};`,
  '@/lib/api-auth': `
    export async function resolveRequestUser() {
      const d = globalThis.__providerConsent;
      if (d.bearer) return { userId: d.bearer, method: 'bearer', scopes: ['records:publish'], tokenId: 'fixture-token' };
      const s = d.session;
      return s && s.user ? { userId: ${JSON.stringify(DB_ID)}, method: 'cookie', scopes: ['*'] } : null;
    }
    export function hasPublishScope() { return true; }`,
  '@/lib/sources/consent-enforced': `
    export let CONSENT_GATE_ENFORCED = true;
    globalThis.__providerConsentSwitch = (on) => { CONSENT_GATE_ENFORCED = on; };`,
  '@/lib/sources/consent-store': `
    const rows = () => globalThis.__providerConsent.rows;
    export async function readConsentRow(userId) { return rows().get(userId) ?? null; }
    export async function writeConsentRow(userId, row) {
      const prior = rows().get(userId);
      const now = new Date();
      rows().set(userId, { userId, states: row.states, flowsHash: row.flowsHash, flowsStatement: row.flowsStatement, consentedAt: prior?.consentedAt ?? now, updatedAt: now });
    }
    export async function deleteConsentRow(userId) { rows().delete(userId); }`,
  '@/lib/evidence/sealed-access': `export async function canReadRecord() { return true; }`,
  '@/lib/storage': `
    const d = () => globalThis.__providerConsent;
    export async function getPackage() { return d().pkg; }
    export async function putPackage() { d().writes.push('putPackage'); return 'https://blob.fixture.example/canonical.json'; }
    export async function deletePackageBlob() { d().writes.push('deletePackageBlob'); }`,
  '@/lib/db': `
    const d = () => globalThis.__providerConsent;
    const record = ${JSON.stringify(RECORD)};
    export const db = {
      select() {
        const chain = { from: () => chain, where: () => chain, limit: async () => [record] };
        return chain;
      },
      update() {
        d().writes.push('update');
        const chain = {
          set: () => chain,
          where: () => chain,
          returning: async () => [{ id: record.id }],
          then: (resolve, reject) => Promise.resolve(undefined).then(resolve, reject),
        };
        return chain;
      },
      insert() { d().writes.push('insert'); throw new Error('no insert in this test'); },
    };`,
};
/** Stubbed only where the publish handler imports them: other modules in the drive read the real ones. */
const PUBLISH_ONLY: Record<string, string> = {
  '@/lib/evidence/unsigned-tier': `
    export function evaluateSealCommitGate() { return null; }
    export function evaluateUnsignedRecordPublishGate() { return null; }`,
  '@/lib/evidence/lifecycle': `
    export const storedPackage = () => async () => null;
    export async function resolveRecordAttestations() { return { state: 'none', lifecycle: { status: 'active' } }; }`,
  '@/lib/evidence/publication': `
    export async function emitPublicationPair() {
      globalThis.__providerConsent.writes.push('emitPublicationPair');
      return { publishesNodeId: 'fixture-publishes', locatedAtNodeId: 'fixture-located' };
    }`,
};
const PUBLISH_FILE = path.join(SRC, 'app', 'api', 'evidence', '[slug]', 'publish', 'route.ts');

registerHooks({
  resolve(specifier, context, nextResolve) {
    const parent = (context as { parentURL?: string }).parentURL;
    if (Object.prototype.hasOwnProperty.call(STUB_SOURCE, specifier)) {
      return { url: `${STUB_PREFIX}${encodeURIComponent(specifier)}.mjs`, format: 'module', shortCircuit: true };
    }
    if (Object.prototype.hasOwnProperty.call(PUBLISH_ONLY, specifier) && parent?.startsWith('file:') && fileURLToPath(parent) === PUBLISH_FILE) {
      return { url: `${STUB_PREFIX}publish-only/${encodeURIComponent(specifier)}.mjs`, format: 'module', shortCircuit: true };
    }
    if (specifier === 'next/server') return nextResolve('next/server.js', context);
    if (specifier.startsWith('@/')) {
      const base = path.join(SRC, specifier.slice(2));
      for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        try {
          if (fs.statSync(candidate).isFile()) return { url: pathToFileURL(candidate).href, shortCircuit: true };
        } catch { /* next candidate */ }
      }
      throw new Error(`provider consent test hook: cannot resolve ${specifier}`);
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
    if (loadUrl.startsWith(`${STUB_PREFIX}publish-only/`)) {
      const key = decodeURIComponent(loadUrl.slice(`${STUB_PREFIX}publish-only/`.length).replace(/\.mjs$/, ''));
      return { format: 'module', source: PUBLISH_ONLY[key], shortCircuit: true };
    }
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

// --- The environment, before any app module loads -----------------------------------------------------------------

for (const name of [
  'BOSTON_OPENCONTEXT_MCP_URL', 'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'CKAN_MCP_URL',
  'DATA_COMMONS_MCP_URL', 'DATA_COMMONS_API_KEY', 'MODEL_API_KIND', 'MODEL_API_AUTH', 'MODEL_API_VERSION', 'MODEL_CATALOG_PATH',
  'OPENROUTER_API_KEY', 'OPENAI_API_KEY', 'OPENAI_BASE_URL', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL', 'SITE_OUTPUT_FORMAT',
  'SITE_SEAL_ONLY', 'VERCEL_ENV', 'APP_HOST', 'NEXTAUTH_URL', 'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'OIDC_ISSUER',
  'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'NEXT_PUBLIC_ANALYTICS_SERVICE', 'NEXT_PUBLIC_ANALYTICS_ID',
  'NEXT_PUBLIC_GA_MEASUREMENT_ID', 'DATABASE_URL', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'SOURCE_ROUTING',
]) delete process.env[name];
const PROVIDER_ORIGIN = 'https://model.fixture.example';
process.env.MODEL_API_BASE_URL = `${PROVIDER_ORIGIN}/v1`;
process.env.MODEL_API_KEY = 'fixture-model-key';
process.env.SOCRATA_MCP_URL = 'https://socrata.fixture.example';
process.env.EXECUTOR_DRIVER = 'none';
process.env.MODEL_CATALOG = JSON.stringify([
  { id: 'fixture-fast', name: 'Fixture Model', provider: 'Example Provider', supports_tools: true, endpointModel: 'fixture-analysis', model: 'vendor/model-fixture-1', default: true, evaluator: 2 },
  { id: 'fixture-judge', name: 'Fixture Judge', provider: 'Example Provider', supports_tools: true, endpointModel: 'fixture-judge', model: 'vendor/model-judge-1', evaluator: 1 },
  { id: 'fixture-summary', name: 'Fixture Summariser', provider: 'Example Provider', supports_tools: true, endpointModel: 'fixture-summary', model: 'vendor/model-summary-1', summarizer: true, selectable: false },
]);
process.env.PUBLISHER_PLATFORM_AGENT_TITLE = 'Fixture Instance';
process.env.PUBLISHER_SITE_ORIGIN = 'https://fixture.invalid';
process.env.PUBLISHER_KEY_ID = 'fixture-kid';

// Every request is recorded. A request to the AI provider is answered by `PROVIDER_ANSWER` (a refusal, unless a test
// sets a completion); a request to the site's own API is handed to the handler the page would reach; any other
// request is refused.
const FETCHED: string[] = [];
let PROVIDER_ANSWER: () => Response = () => new Response(JSON.stringify({ error: { message: 'refused by the test' } }), { status: 403, headers: { 'content-type': 'application/json' } });
type SiteAnswer = (input: string, init?: RequestInit) => Promise<Response>;
let SITE: SiteAnswer | null = null;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  FETCHED.push(url);
  if (url.startsWith(PROVIDER_ORIGIN)) return PROVIDER_ANSWER();
  if (url.startsWith('/') && SITE) return SITE(url, init);
  return new Response(null, { status: 403 });
}) as typeof fetch;

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Handler = (request: Request, context?: unknown) => Promise<Response>;
const consentRoute = (await import('./sources/consent/route.ts')) as unknown as Record<'GET' | 'PUT' | 'DELETE', Handler>;
const ADDRESSES = {
  summary: [
    ['the first address', ((await import('./evidence/generate-summary/route.ts')) as Mod).POST as Handler],
    ['the second address', ((await import('./records/generate-summary/route.ts')) as Mod).POST as Handler],
  ],
  evaluation: [
    ['the first address', ((await import('./evidence/[slug]/evaluate/route.ts')) as Mod).POST as Handler],
    ['the second address', ((await import('./records/[slug]/evaluate/route.ts')) as Mod).POST as Handler],
  ],
  publication: [
    ['the first address', ((await import('./evidence/[slug]/publish/route.ts')) as Mod).POST as Handler],
    ['the second address', ((await import('./records/[slug]/publish/route.ts')) as Mod).POST as Handler],
  ],
} as const;
type Member = keyof typeof ADDRESSES;
const MEMBERS: Member[] = ['summary', 'evaluation', 'publication'];
const LABEL: Record<Member, string> = { summary: 'the summary draft', evaluation: "a reader's evaluation", publication: "a publication's evaluation" };
const { CONSENT_COOKIE_NAME } = (await import('../../lib/sources/consent.ts')) as Mod;
const { consentInForce } = (await import('../../lib/sources/consent-gate.ts')) as Mod;
const { friendlyStreamError } = (await import('../../lib/streaming.ts')) as Mod;
const { buildFlowsStatementFor } = (await import('../../lib/flows/statement.ts')) as Mod;
const { consentCookieForTests } = (await import('../../lib/sources/consent-cookie-for-tests.ts')) as Mod;
const { buildEvidencePackage } = (await import('../../lib/evidence/packager.ts')) as Mod;

const QUESTION = 'How many fixture permits were issued near the fixture park?';
globals.__providerConsent.pkg = buildEvidencePackage({
  trace: { resourceSpans: [] },
  prompt: QUESTION,
  output: 'Nine permits were issued.',
  toolCalls: [],
  model: 'vendor/model-fixture-1',
  tokenUsage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
  duration_ms: 1000,
  promptVisibility: 'full_text',
  title: 'Fixture permits',
  captureMethod: 'chat-flow-stream',
}).pkg;

const ORIGIN = 'https://site.fixture.example';
const SIGNED_IN = { user: { id: 'gh-fixture-provider', dbId: DB_ID } };
/** Signed in, with a session that carries no account id: the gate then reads the browser's cookie. */
const SIGNED_IN_NO_DB = { user: { id: 'gh-fixture-provider' } };

// --- The browser: one cookie jar --------------------------------------------------------------------------------

type Jar = Map<string, string>;
const cookieHeader = (jar: Jar) => (jar.size === 0 ? undefined : [...jar].map(([n, v]) => `${n}=${v}`).join('; '));
function apply(jar: Jar, response: Response): void {
  const header = response.headers.get('set-cookie');
  if (!header) return;
  const [pair, ...attributes] = header.split(';');
  const at = pair.indexOf('=');
  const name = pair.slice(0, at).trim();
  if (attributes.some((a) => /^\s*max-age\s*=\s*0\s*$/i.test(a))) jar.delete(name);
  else jar.set(name, pair.slice(at + 1).trim());
}

async function consent(jar: Jar, session: unknown, method: 'GET' | 'PUT' | 'DELETE', body?: unknown): Promise<Mod> {
  globals.__providerConsent.session = session;
  const headers: Record<string, string> = { Accept: 'application/json' };
  const cookie = cookieHeader(jar);
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const url = method === 'GET' ? `${ORIGIN}/api/sources/consent?firstAllow=named` : `${ORIGIN}/api/sources/consent`;
  const response = await consentRoute[method](new Request(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  apply(jar, response);
  const text = await response.text();
  assert.ok(response.status < 300, `premise: the consent route answered ${response.status}: ${text}`);
  return JSON.parse(text) as Mod;
}

const statesFor = (defaults: Mod, state: (id: string) => string) => Object.fromEntries(Object.keys(defaults).map((id) => [id, state(id)]));
const allowStates = (defaults: Mod) => {
  assert.ok(Object.keys(defaults).includes('socrata'), 'premise: Socrata is configured');
  return statesFor(defaults, (id) => (id === 'socrata' ? 'on' : 'ask-first'));
};

/** A consent given signed out, then sign-in: the account keeps it. */
async function consentedThenSignedIn(): Promise<Jar> {
  globals.__providerConsent.rows = new Map();
  const jar: Jar = new Map();
  const first = await consent(jar, null, 'GET');
  assert.equal(first.inForce, false, 'premise: a fresh browser holds no consent');
  await consent(jar, null, 'PUT', { states: allowStates(first.defaults), flowsVersion: first.flowsVersion, own: [], ownComplete: true });
  assert.ok(jar.has(CONSENT_COOKIE_NAME), 'premise: the signed-out Allow set the consent cookie');
  const signIn = await consent(jar, SIGNED_IN, 'GET');
  assert.equal(signIn.inForce, true, 'premise: the sign-in read is in force');
  assert.ok(globals.__providerConsent.rows.has(DB_ID), 'premise: the account holds the consent');
  return jar;
}

/** The same, then a signed-in withdraw and the read that follows it. */
async function withdrawn(): Promise<Jar> {
  const jar = await consentedThenSignedIn();
  await consent(jar, SIGNED_IN, 'DELETE');
  const after = await consent(jar, SIGNED_IN, 'GET');
  assert.equal(after.inForce, false, 'premise: no consent is in force after the withdraw');
  return jar;
}

interface Sent { status: number; body: Mod; provider: string[]; writes: string[] }

/** One request to `member` at `handler`, from the browser holding `jar`, under `session`. */
async function send(member: Member, handler: Handler, jar: Jar, session: unknown, publishBody: Mod = {}): Promise<Sent> {
  globals.__providerConsent.session = session;
  globals.__providerConsent.writes = [];
  const from = FETCHED.length;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const cookie = cookieHeader(jar);
  if (cookie) headers.cookie = cookie;
  const slug = { params: Promise.resolve({ slug: RECORD.slug }) };
  let response: Response;
  if (member === 'summary') {
    response = await handler(new Request(`${ORIGIN}/api/records/generate-summary`, { method: 'POST', headers, body: JSON.stringify({ prompt: QUESTION, output: 'Nine permits were issued.', toolCalls: [] }) }));
  } else if (member === 'evaluation') {
    response = await handler(new Request(`${ORIGIN}/api/records/${RECORD.slug}/evaluate`, { method: 'POST', headers, body: JSON.stringify({ modelApiKey: 'fixture', evaluatorModel: 'fixture-judge' }) }), slug);
  } else {
    response = await handler(new Request(`${ORIGIN}/api/records/${RECORD.slug}/publish`, { method: 'POST', headers, body: JSON.stringify(publishBody) }), slug);
  }
  apply(jar, response);
  const text = await response.text();
  let body: Mod = {};
  try { body = JSON.parse(text) as Mod; } catch { body = { text }; }
  return { status: response.status, body, provider: FETCHED.slice(from).filter((u) => u.startsWith(PROVIDER_ORIGIN)), writes: [...globals.__providerConsent.writes] };
}

/** The typed consent refusal the question routes answer, 403. */
function assertConsentRefusal(sent: Sent, where: string, base = true): void {
  assert.equal(sent.status, 403, `${where}: answered ${sent.status} ${JSON.stringify(sent.body)}`);
  assert.deepEqual(Object.keys(sent.body), ['error', 'code', 'flowsVersion', 'reask'], `${where}: not the typed consent refusal`);
  assert.equal(sent.body.code, 'consent_required', `${where}: code`);
  assert.equal(sent.body.error, friendlyStreamError({ code: 'consent_required' }), `${where}: not the reader text the question routes answer`);
  assert.equal(typeof sent.body.flowsVersion, 'string', `${where}: no statement version`);
  assert.equal(sent.body.reask.base, base, `${where}: what is re-asked`);
  assert.deepEqual(sent.provider, [], `${where}: a request reached the AI provider`);
  assert.deepEqual(sent.writes, [], `${where}: the refused call wrote something`);
}

// --- A1: a withdrawn consent holds ---------------------------------------------------------------------------------

for (const member of MEMBERS) {
  test(`A1 (${LABEL[member]}): a withdrawn consent holds: refused 403 with the typed consent refusal at both addresses, before any request to the AI provider; with a consent in force it reaches the provider`, async () => {
    const inForce = await consentedThenSignedIn();
    for (const [where, handler] of ADDRESSES[member]) {
      const control = await send(member, handler, inForce, SIGNED_IN);
      assert.ok(control.provider.length > 0, `premise (${where}): with a consent in force it reaches the AI provider (${control.status} ${JSON.stringify(control.body)})`);
    }
    const jar = await withdrawn();
    for (const [where, handler] of ADDRESSES[member]) {
      assertConsentRefusal(await send(member, handler, jar, SIGNED_IN), `after the withdraw, ${where}`);
    }
  });
}

// --- A1: what the summary refusal shows a reader ----------------------------------------------------------------------

const { mountPublishDialog } = (await import('../../components/publish-dialog-test-harness.ts')) as Mod;
const DIALOG_PROPS = {
  queryText: QUESTION,
  output: 'Nine permits were issued.\n\nOne request returned the figure.',
  toolCalls: [],
  evidenceTrace: { resourceSpans: [] },
  model: 'fixture-fast',
  portal: 'data.example.org',
  promptTokens: 11,
  completionTokens: 7,
  duration_ms: 1234,
};
const DEFAULT_SUMMARY = 'Nine permits were issued.';
const MODEL_SUMMARY = 'This analysis counts fixture permits.';

/** Open the publish dialog in the browser holding `jar`; its requests reach the real summary handler. */
async function openDialog(jar: Jar): Promise<{ summary: string; provider: string[] }> {
  const pending: Promise<unknown>[] = [];
  const summaryHandler = ADDRESSES.summary[1][1];
  const from = FETCHED.length;
  SITE = (url, init) => {
    if (url === '/api/records/signing-status') return Promise.resolve(Response.json({ signingConfigured: true, sealOnly: false }));
    if (url === '/api/records/generate-summary') {
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      const cookie = cookieHeader(jar);
      if (cookie) headers.cookie = cookie;
      const answer = summaryHandler(new Request(`${ORIGIN}${url}`, { method: 'POST', headers, body: init?.body as string }));
      pending.push(answer);
      return answer;
    }
    return Promise.resolve(new Response(null, { status: 404 }));
  };
  try {
    const dialog = await mountPublishDialog(DIALOG_PROPS);
    for (let i = 0; i < 10 && pending.length === 0; i += 1) await dialog.settle();
    assert.equal(pending.length, 1, 'premise: the dialog asked for its summary once');
    await Promise.allSettled(pending);
    await dialog.settle();
    await dialog.settle();
    return { summary: String(dialog.summaryField().props.value), provider: FETCHED.slice(from).filter((u) => u.startsWith(PROVIDER_ORIGIN)) };
  } finally {
    SITE = null;
  }
}

test('A1 (the summary draft): with no consent in force the publish dialog keeps its default summary and nothing reaches the AI provider; with one in force it shows the drafted summary', async () => {
  const completion = () => Response.json({ id: 'chatcmpl-fixture', object: 'chat.completion', created: 1, model: 'fixture-summary', choices: [{ index: 0, message: { role: 'assistant', content: MODEL_SUMMARY }, finish_reason: 'stop' }] });
  const priorAnswer = PROVIDER_ANSWER;
  PROVIDER_ANSWER = completion;
  globals.__providerConsent.session = SIGNED_IN;
  try {
    const inForce = await consentedThenSignedIn();
    globals.__providerConsent.session = SIGNED_IN;
    const control = await openDialog(inForce);
    assert.equal(control.summary, MODEL_SUMMARY, 'premise: with a consent in force the dialog shows the drafted summary');
    assert.equal(control.provider.length, 1, 'premise: the draft was asked of the AI provider');
    const jar = await withdrawn();
    globals.__providerConsent.session = SIGNED_IN;
    const refused = await openDialog(jar);
    assert.deepEqual(refused.provider, [], 'the dialog\'s summary request reached the AI provider with no consent in force');
    assert.equal(refused.summary, DEFAULT_SUMMARY, 'the dialog does not keep its default summary');
  } finally {
    PROVIDER_ANSWER = priorAnswer;
  }
});

// --- A2: the base consent only --------------------------------------------------------------------------------------

test('A2: a consent in force with every source Off still lets each through to the AI provider, though the question routes refuse it', async () => {
  globals.__providerConsent.rows = new Map();
  const jar: Jar = new Map();
  const first = await consent(jar, SIGNED_IN, 'GET');
  await consent(jar, SIGNED_IN, 'PUT', { states: statesFor(first.defaults, () => 'off'), flowsVersion: first.flowsVersion, own: [], ownComplete: true });
  const gate = await consentInForce(new Request(`${ORIGIN}/api/compare`, { method: 'POST' }), SIGNED_IN);
  assert.equal(gate.ok, false, 'premise: the question routes\' gate refuses this consent');
  assert.equal(gate.payload.code, 'no_sources_on', 'premise: refused because no source is On');
  for (const member of MEMBERS) {
    for (const [where, handler] of ADDRESSES[member]) {
      const sent = await send(member, handler, jar, SIGNED_IN);
      assert.ok(sent.provider.length > 0, `${LABEL[member]}, ${where}: refused with every source Off (${sent.status} ${JSON.stringify(sent.body)})`);
    }
  }
});

// --- A3: a consent asked again --------------------------------------------------------------------------------------

test('A3: a consent asked again under the re-ask rule is refused, on the account\'s row and on the browser\'s cookie, before any request to the AI provider', async () => {
  // The row: stored under a statement that lacked a recipient the statement in force names.
  const jar = await consentedThenSignedIn();
  const row = globals.__providerConsent.rows.get(DB_ID)!;
  const stored = row.flowsStatement as Mod;
  assert.ok(Array.isArray(stored.recipients) && stored.recipients.length > 1, 'premise: the statement names more than one recipient');
  row.flowsStatement = { ...stored, recipients: stored.recipients.slice(1) };
  const rowGate = await consentInForce(new Request(`${ORIGIN}/api/compare`, { method: 'POST' }), SIGNED_IN);
  assert.equal(rowGate.ok, false, 'premise: the row is asked again');
  assert.equal(rowGate.payload.reask.base, true, 'premise: the base consent is asked again');
  for (const member of MEMBERS) {
    for (const [where, handler] of ADDRESSES[member]) assertConsentRefusal(await send(member, handler, jar, SIGNED_IN), `${LABEL[member]}, ${where}, row`);
  }

  // The cookie: stored under a statement version the statement in force has moved past.
  globals.__providerConsent.rows = new Map();
  const statement = buildFlowsStatementFor(null);
  const earlier = `${statement.version[0] === '0' ? '1' : '0'}${statement.version.slice(1)}`;
  assert.notEqual(earlier, statement.version, 'premise: an earlier version differs');
  const old = consentCookieForTests({}, { ...statement, version: earlier });
  const cookieJar: Jar = new Map([[CONSENT_COOKIE_NAME, old.slice(CONSENT_COOKIE_NAME.length + 1)]]);
  const cookieGate = await consentInForce(new Request(`${ORIGIN}/api/compare`, { method: 'POST', headers: { cookie: cookieHeader(cookieJar)! } }), SIGNED_IN_NO_DB);
  assert.equal(cookieGate.ok, false, 'premise: the cookie is asked again');
  assert.equal(cookieGate.payload.reask.base, true, 'premise: the base consent is asked again');
  for (const member of MEMBERS) {
    for (const [where, handler] of ADDRESSES[member]) assertConsentRefusal(await send(member, handler, cookieJar, SIGNED_IN_NO_DB), `${LABEL[member]}, ${where}, cookie`);
  }
});

// --- A5: a publication with no consent in force ----------------------------------------------------------------------

test('A5: with no consent in force, a publication whose evaluation would run is refused before any request to the AI provider and makes no record, for a token too; one that skips the evaluation publishes', async () => {
  globals.__providerConsent.rows = new Map();
  const [, publish] = ADDRESSES.publication[1];
  globals.__providerConsent.bearer = DB_ID;
  try {
    assertConsentRefusal(await send('publication', publish, new Map(), null), 'a token publisher with no consent on the account');
    const skipped = await send('publication', publish, new Map(), null, { runEvaluation: false });
    assert.equal(skipped.status, 200, `runEvaluation: false did not publish: ${JSON.stringify(skipped.body)}`);
    assert.equal(skipped.body.published, true);
    assert.deepEqual(skipped.provider, [], 'runEvaluation: false reached the AI provider');
    assert.ok(skipped.writes.includes('emitPublicationPair'), 'premise: the drive reaches the publication');
  } finally {
    globals.__providerConsent.bearer = null;
  }
});

// --- The switch -------------------------------------------------------------------------------------------------------

test('the switch: with the consent gate off, each proceeds with no consent in force, as the question routes do', async () => {
  const jar = await withdrawn();
  globals.__providerConsentSwitch(false);
  try {
    const gate = await consentInForce(new Request(`${ORIGIN}/api/compare`, { method: 'POST' }), SIGNED_IN);
    assert.equal(gate.ok, true, 'premise: the question routes\' gate lets a question through when off');
    for (const member of MEMBERS) {
      for (const [where, handler] of ADDRESSES[member]) {
        const sent = await send(member, handler, jar, SIGNED_IN);
        assert.ok(sent.provider.length > 0, `${LABEL[member]}, ${where}: refused with the gate off (${sent.status} ${JSON.stringify(sent.body)})`);
      }
    }
  } finally {
    globals.__providerConsentSwitch(true);
  }
});
