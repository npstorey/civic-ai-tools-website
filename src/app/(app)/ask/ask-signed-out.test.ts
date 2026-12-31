// `/ask` for a signed-out reader (#550): the question form where the site asks for a password and says so
// (`SITE_ASK_SIGNED_OUT=on`), the sign-in panel everywhere else.
//
// THE RULE. `SITE_ASK_SIGNED_OUT=on` offers the form to a signed-out reader only while the site-wide username and
// password work (`askSignedOutInForce`). Without them, or with them misconfigured, the page is the panel, as it is with
// the password alone. The form is the surface a signed-in reader gets, in the shape the home page gives a signed-out
// reader: a standard run, the harness menu's signed-out form, no Session type, no Output format. An address that asks
// for sign-in (`?signin=1`) still gets the panel.
//
// WHAT IS REAL. The `/ask` page (its async server component), `QuerySurface`, `QueryForm`, the harness menu, the hooks
// that send a question, the consent and flows routes, and the home page it is compared with. STUBS: the session, the
// provider list, the first-run probe, `next/*`, `next-auth/react`, the model list, and the answer stream.
//
// BLIND SPOTS, stated. No browser and no Next server: whether the page's module graph splits into server and client
// code correctly is the built server's run, not this file's.
//
// Run with: npm test

import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ComponentType, ReactElement } from 'react';
import {
  CONSENT_SURFACE_STUBS,
  SRC,
  h,
  installFetch,
  mount,
  registerSurfaceHooks,
  sessions,
  textOf,
  type HostElement,
  type Surface,
} from '../../../components/sources/surface-test-harness.ts';

type Json = Record<string, unknown>;
type Option = { id: string; name: string };
const G = globalThis as unknown as { __askSignIns: Array<{ id: string | null; callbackUrl: string | null }>; __askProviders: Option[]; __askPublished: boolean };
G.__askSignIns = [];
G.__askProviders = [];
G.__askPublished = true;

registerSurfaceHooks({
  ...CONSENT_SURFACE_STUBS,
  'next-auth/react': CONSENT_SURFACE_STUBS['next-auth/react'].replace(
    'export async function signIn() {}',
    'export async function signIn(id, options) { globalThis.__askSignIns.push({ id: id ?? null, callbackUrl: options?.callbackUrl ?? null }); }',
  ),
  '@/lib/auth-providers': 'export function buildProviders() { return globalThis.__askProviders; }',
  '@/lib/db/creator-evidence': 'export async function hasPublishedEvidence() { return globalThis.__askPublished; }',
});

// --- The instance and the tab ------------------------------------------------------------------------------------

const env = process.env as Record<string, string | undefined>;
const GATE: Json = { SITE_GATE_USERNAME: 'reader', SITE_GATE_PASSWORD: 'fixture password' }; // gitleaks:allow
const CASE_SETTINGS = [
  'SITE_GATE_USERNAME', 'SITE_GATE_PASSWORD', 'SITE_ASK_SIGNED_OUT', 'SITE_HIDE_COMPARISON',
  'PUBLISHER_SIGNING_KEY', 'PUBLISHER_KEY_ID', 'EVIDENCE_SIGNING_KEY', 'EVIDENCE_KEY_ID',
];
for (const name of [
  ...CASE_SETTINGS, 'NYC_CHARTER_HOSTING', 'DATA_COMMONS_MCP_URL', 'DATA_COMMONS_API_KEY', 'MODEL_API_BASE_URL', 'VERCEL_ENV',
  'APP_HOST', 'MARKETING_HOST', 'APP_ONLY', 'NEXTAUTH_URL', 'SITE_DEPLOYMENT_GUIDE_URL', 'NEXT_PUBLIC_CAPTURE_TRACES',
]) delete env[name];
env.SOCRATA_MCP_URL = 'https://socrata.fixture.example';
env.EXECUTOR_DRIVER = 'vercel-sandbox';

const ORIGIN = 'https://site.fixture.example';
const storage = new Map<string, string>();
const location = { href: `${ORIGIN}/ask`, origin: ORIGIN, pathname: '/ask', search: '', hash: '' };
function at(address: string): void {
  const url = new URL(address, ORIGIN);
  Object.assign(location, { href: url.href, origin: url.origin, pathname: url.pathname, search: url.search, hash: url.hash });
}
const target = { addEventListener() {}, removeEventListener() {} };
Object.assign(globalThis as Json, {
  window: {
    ...target,
    location,
    sessionStorage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => { storage.set(k, String(v)); }, removeItem: (k: string) => { storage.delete(k); } },
    history: { replaceState(_state: unknown, _unused: string, url: string) { at(url); }, pushState() {} },
    scrollTo() {},
    scrollBy() {},
    innerHeight: 852,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
  },
  document: { ...target, querySelector: () => null, querySelectorAll: () => [] },
});

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
type Params = Record<string, string | string[] | undefined>;
const AskPage = (await load('app/(app)/ask/page.tsx')).default as (props: { searchParams: Promise<Params> }) => Promise<ReactElement>;
const Home = (await load('app/(marketing)/page.tsx')).default as ComponentType;
const { HostLinksProvider } = await load('components/HostLinksProvider.tsx');
const { SignInOptionsProvider } = await load('components/SignInOptionsProvider.tsx');
const { cancelConsentPauses } = await load('components/sources/useSourceConsent.ts');
const flowsRoute = await load('app/api/flows/route.ts');
const consentRoute = await load('app/api/sources/consent/route.ts');
const { MODE_STORAGE_KEY } = await load('lib/query-presentation.ts');
const { buildFlowsStatement,statementHash } = await load('lib/flows/statement.ts');
const statement = await buildFlowsStatement();
const SOURCE_IDS: string[] = statement.sources.map((s: { sourceId: string }) => s.sourceId);

const NONE: Option[] = [];
const ONE: Option[] = [{ id: 'github', name: 'GitHub' }];
const TWO: Option[] = [{ id: 'github', name: 'GitHub' }, { id: 'oidc', name: 'Fixture SSO' }];
const READER = { signedIn: false };
const ACCOUNT = { signedIn: true };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const sse = (events: Json[]) => new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });

/** Every question sent, by route. */
let sent: Array<{ path: string; body: Json }> = [];
const TOOL_CALL = { name: 'get_data', operationType: 'query', args: { type: 'query', portal: 'data.cityofnewyork.us', dataset_id: 'fixt-0001' }, duration_ms: 1 };

interface Mounting { settings?: Json; providers?: Option[]; signedIn: boolean; firstRun?: boolean; signInHref?: string | null }

async function mountOn(element: () => Promise<ReactElement>, m: Mounting): Promise<Surface> {
  for (const name of CASE_SETTINGS) delete env[name];
  Object.assign(env, m.settings ?? {});
  G.__askProviders = m.providers ?? ONE;
  G.__askPublished = !m.firstRun;
  sessions.server = m.signedIn ? { user: { id: 'gh-fixture-account' } } : null;
  sessions.client = m.signedIn ? { status: 'authenticated', data: { user: { name: 'Fixture' } } } : { status: 'unauthenticated', data: null };
  installFetch(ORIGIN, {
    '/api/models': () => json({ models: [{ id: 'fixture/first', name: 'Fixture first', tag: 'recommended' }, { id: 'fixture/second', name: 'Fixture second', tag: 'premium' }] }),
    '/api/flows': () => flowsRoute.GET(),
    '/api/sources/consent/decision': () => json({ routing: 'in-loop', store: true }),
    '/api/sources/consent': (request: Request) => (consentRoute[request.method] as (r: Request) => Promise<Response>)(request),
    '/api/rate-limit': () => json({ remaining: 7, limit: 10, resets_at: '2099-01-01T00:00:00.000Z', authenticated: m.signedIn }),
    '/api/compare-stream': async (request: Request) => {
      const body = JSON.parse(await request.text() || '{}') as Json;
      sent.push({ path: '/api/compare-stream', body });
      const panels = body.mcpOnly ? ['withMcp'] : ['withoutMcp', 'withMcp'];
      return sse(panels.map((panel) => ({ type: 'complete', panel, data: { content: `A fixture answer (${panel}).`, duration_ms: 1, tools_called: panel === 'withMcp' ? [TOOL_CALL] : [] } })));
    },
    '/api/query-notebook': async (request: Request) => {
      sent.push({ path: '/api/query-notebook', body: JSON.parse(await request.text() || '{}') as Json });
      return json({ error: 'fixture' }, 500);
    },
  });
  const states = Object.fromEntries(SOURCE_IDS.map((id) => [id, 'on']));
  const consent = await fetch('/api/sources/consent', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ states, flowsVersion: statementHash(statement) }) });
  assert.equal(consent.status, 200, 'premise: the consent write');
  const s = await mount(h(HostLinksProvider, { value: { marketingOrigin: '', signInHref: m.signInHref ?? null } }, h(SignInOptionsProvider, { value: G.__askProviders }, await element())));
  mounted.push(s);
  await settle(s);
  return s;
}

/** The `/ask` page at `address`, as the root layout mounts it. */
function askAt(address: string, m: Mounting): Promise<Surface> {
  at(address);
  const params: Params = Object.fromEntries(new URL(address, ORIGIN).searchParams);
  return mountOn(() => AskPage({ searchParams: Promise.resolve(params) }), m);
}
function homeAt(m: Mounting): Promise<Surface> {
  at('/');
  return mountOn(async () => h(Home), m);
}

const mounted: Surface[] = [];
beforeEach(() => {
  storage.clear();
  sessions.rows.clear();
  sessions.pushed.length = 0;
  G.__askSignIns.length = 0;
  sent = [];
});
afterEach(() => {
  for (const s of mounted.splice(0)) s.unmount();
  cancelConsentPauses();
});
async function settle(s: Surface, ms = 40): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
  await s.settle();
}

// --- Reading a page ------------------------------------------------------------------------------------------------

const box = (s: Surface): HostElement | undefined => s.elements().find((el) => el.type === 'textarea' && el.props.id === 'query');
const panelButtons = (s: Surface): string[] => s.elements().filter((el) => el.type === 'button' && /^Sign in with /.test(textOf(el))).map((el) => textOf(el));
/** Which of the two a page is; both or neither is an error. */
function shape(s: Surface): 'form' | 'panel' {
  const form = box(s) !== undefined;
  const panel = panelButtons(s).length > 0 || /no sign-in provider configured/.test(s.text());
  assert.notEqual(form, panel, `the page holds ${form ? 'both the form and the panel' : 'neither the form nor the panel'}: ${s.text().slice(0, 300)}`);
  return form ? 'form' : 'panel';
}

async function openMenu(s: Surface): Promise<HostElement[]> {
  const inside = (root: HostElement) => s.elements().filter((el) => textOf(root) !== '' && isWithin(root, el));
  const menu = s.elements().find((el) => el.props['data-part'] === 'harness-menu');
  assert.ok(menu, 'premise: the harness menu');
  const trigger = inside(menu).find((el) => el.props['aria-haspopup'] === 'menu');
  assert.ok(trigger, 'premise: its trigger');
  await s.click(trigger);
  await settle(s);
  return s.elements().filter((el) => ['menuitem', 'menuitemradio'].includes(String(el.props.role)));
}
function isWithin(root: HostElement, el: HostElement): boolean {
  const walk = (node: unknown): boolean => {
    if (Array.isArray(node)) return node.some(walk);
    if (node === null || typeof node !== 'object' || !('props' in node)) return false;
    return node === el || walk((node as HostElement).props.children);
  };
  return walk(root);
}
/** An open menu's rows: each item's words, whole. */
const menuRows = async (s: Surface): Promise<string[]> => (await openMenu(s)).map((el) => textOf(el));

async function ask(s: Surface, question: string): Promise<void> {
  const field = box(s);
  assert.ok(field, `premise: the question box: ${s.text().slice(0, 300)}`);
  await s.type(field, question);
  const form = s.elements().find((el) => el.type === 'form' && isWithin(el, box(s)!));
  await s.submit(form!);
  await settle(s, 150);
}

// --- Which readers get the form --------------------------------------------------------------------------------------

const ON = { SITE_ASK_SIGNED_OUT: 'on' };

test('#550: a signed-out reader gets the form only with SITE_ASK_SIGNED_OUT on and the site password working; every other setting shows the panel', async () => {
  const cases: Array<[string, Json, 'form' | 'panel']> = [
    ['the switch on, the password on', { ...GATE, ...ON }, 'form'],
    ['the switch on, no password', { ...ON }, 'panel'],
    ['the switch on, the username without its password', { SITE_GATE_USERNAME: 'reader', ...ON }, 'panel'],
    ['the switch on, a blank password', { ...GATE, SITE_GATE_PASSWORD: '', ...ON }, 'panel'],
    ['the password alone', { ...GATE }, 'panel'],
    ['the switch off, the password on', { ...GATE, SITE_ASK_SIGNED_OUT: 'off' }, 'panel'],
    ['a switch value that is not one', { ...GATE, SITE_ASK_SIGNED_OUT: 'true' }, 'panel'],
    ['nothing set', {}, 'panel'],
  ];
  const read: Record<string, string> = {};
  for (const providers of [ONE, TWO, NONE]) {
    for (const [name, settings] of cases) read[`${name}, ${providers.length} provider(s)`] = shape(await askAt('/ask', { ...READER, settings, providers }));
  }
  const want: Record<string, string> = {};
  for (const providers of [ONE, TWO, NONE]) for (const [name, , wanted] of cases) want[`${name}, ${providers.length} provider(s)`] = wanted;
  assert.deepEqual(read, want);
});

test('#550: a signed-in reader gets the form whatever the settings say, and the signed-in one', async () => {
  for (const settings of [{}, { ...GATE }, { ...GATE, ...ON }]) {
    const s = await askAt('/ask', { ...ACCOUNT, settings });
    assert.equal(shape(s), 'form', JSON.stringify(Object.keys(settings)));
    assert.match((await menuRows(s)).join('\n'), /Session type/, 'a signed-in reader lost the Session type');
  }
});

test('#550: an address that asks for sign-in still gets the panel, or starts the one provider, with the form in force', async () => {
  const settings = { ...GATE, ...ON };
  const two = await askAt('/ask?signin=1', { ...READER, settings, providers: TWO });
  assert.equal(shape(two), 'panel');
  assert.deepEqual(panelButtons(two), ['Sign in with GitHub', 'Sign in with Fixture SSO']);
  assert.deepEqual(G.__askSignIns, [], 'with two providers a sign-in started on its own');

  const one = await askAt('/ask?signin=1', { ...READER, settings, providers: ONE });
  assert.equal(box(one), undefined, 'the form is on the page that starts a sign-in');
  assert.match(one.text(), /Taking you to sign in with GitHub/);
  assert.deepEqual(G.__askSignIns, [{ id: 'github', callbackUrl: '/ask' }]);

  // The twin: any other value is not a request to sign in.
  assert.equal(shape(await askAt('/ask?signin=yes', { ...READER, settings, providers: TWO })), 'form');
});

// --- What the form is -------------------------------------------------------------------------------------------------

test('#550: the signed-out form\'s harness menu is the one the home page shows the same reader, where sign-in is offered', async () => {
  const settings = { ...GATE, ...ON };
  for (const providers of [ONE, TWO]) {
    const onAsk = await menuRows(await askAt('/ask', { ...READER, settings, providers }));
    const onHome = await menuRows(await homeAt({ ...READER, settings, providers }));
    assert.deepEqual(onAsk, onHome, `${providers.length} provider(s)`);
    assert.doesNotMatch(onAsk.join('\n'), /Session type|Output format/);
    assert.match(onAsk.join('\n'), /Sign in for more options/);
  }
});

test('#550: a signed-out question runs a standard session with one answer; the same question signed in runs a Sandbox session', async () => {
  const settings = { ...GATE, ...ON };
  for (const providers of [ONE, TWO, NONE]) {
    sent = [];
    const s = await askAt('/ask', { ...READER, settings, providers });
    await ask(s, 'How many permits were issued last year?');
    assert.deepEqual(sent.map((q) => [q.path, q.body.mcpOnly]), [['/api/compare-stream', true]], `${providers.length} provider(s)`);
    assert.match(s.text(), /A fixture answer \(withMcp\)\./, 'the answer is not on the page');
  }
  sent = [];
  await ask(await askAt('/ask', { ...ACCOUNT, settings }), 'How many permits were issued last year?');
  assert.deepEqual(sent.map((q) => q.path), ['/api/query-notebook']);
});

test('#550: a Session type stored in the tab by a signed-in visit does not make a signed-out question a Sandbox one', async () => {
  storage.set(MODE_STORAGE_KEY, 'notebook');
  await ask(await askAt('/ask', { ...READER, settings: { ...GATE, ...ON } }), 'How many permits were issued last year?');
  assert.deepEqual(sent.map((q) => q.path), ['/api/compare-stream']);
});

test('#550: the signed-out form shows no "Getting started" note, whose steps need an account', async () => {
  const s = await askAt('/ask', { ...READER, settings: { ...GATE, ...ON }, firstRun: true });
  assert.equal(shape(s), 'form');
  assert.doesNotMatch(s.text(), /Getting started/);
});

test('#550: /ask?source=<id> signed out opens that source\'s settings on the form, as signed in and as the home page does', async () => {
  const id = SOURCE_IDS[0];
  await askAt(`/ask?source=${encodeURIComponent(id)}`, { ...READER, settings: { ...GATE, ...ON } });
  assert.deepEqual(sessions.pushed, [`/settings?source=${encodeURIComponent(id)}`]);
  sessions.pushed.length = 0;
  await askAt('/ask?source=not-a-source', { ...READER, settings: { ...GATE, ...ON } });
  assert.deepEqual(sessions.pushed, []);
});
