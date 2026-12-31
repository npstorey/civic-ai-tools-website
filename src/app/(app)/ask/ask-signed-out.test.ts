// `/ask` for a signed-out reader (#550): the question form where the site asks for a password and says so
// (`SITE_ASK_SIGNED_OUT=on`), the sign-in panel everywhere else.
//
// THE RULE. `SITE_ASK_SIGNED_OUT=on` offers the form to a signed-out reader only while the site-wide username and
// password work (`askSignedOutInForce`). Without them, or with them misconfigured, the page is the panel, as it is with
// the password alone. The form is the surface a signed-in reader gets, in the shape the home page gives a signed-out
// reader: a standard run, the harness menu's signed-out form, no Session type, no Output format. An address that asks
// for sign-in (`?signin=1`) still gets the panel. Two more settings of the same page follow, each with its own rule
// above its tests: `SITE_HIDE_COMPARISON`, and an instance with no signing key.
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
  'next/image': 'export default function Image() { return null; }',
  '@/lib/auth-providers':'export function buildProviders() { return globalThis.__askProviders; }',
  '@/lib/db/creator-evidence': 'export async function hasPublishedEvidence() { return globalThis.__askPublished; } export async function findDbUserByAccountKey() { return null; }',
});

// --- The instance and the tab ------------------------------------------------------------------------------------

const env = process.env as Record<string, string | undefined>;
const GATE: Json = { SITE_GATE_USERNAME: 'reader', SITE_GATE_PASSWORD: 'fixture password' }; // gitleaks:allow
/** An instance that signs. The setting's presence is what is read, so the value is no key. */
const KEY: Json = { PUBLISHER_SIGNING_KEY: 'fixture', PUBLISHER_KEY_ID: 'fixture:1' }; // gitleaks:allow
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
const askModule = await load('app/(app)/ask/page.tsx');
const AskPage = askModule.default as (props: { searchParams: Promise<Params> }) => Promise<ReactElement>;
const Home = (await load('app/(marketing)/page.tsx')).default as ComponentType;
const { HostLinksProvider } = await load('components/HostLinksProvider.tsx');
const { SignInOptionsProvider } = await load('components/SignInOptionsProvider.tsx');
const { OutputFormatProvider } = await load('components/OutputFormatProvider.tsx');
const { OUTPUT_FORMAT_STORAGE_KEY, offeredOutputFormats, storedOutputFormatValue } = await load('lib/output-format/registry.ts');
const Header = (await load('components/Header.tsx')).default as ComponentType<Json>;
const { resolveAskHref, resolveDashboardHref, resolvePublicSiteHref, APP_ROOT_ACTION } = await load('lib/host-routing.ts');
const { resolveHostLinks } = await load('lib/host-links.ts');
const { resolveSessionAffordance } = await load('lib/allowed-origins.ts');
// By file, so these are the real ones: the pages take `@/lib/auth` by name, which is the stub above.
const DashboardPage = (await load('app/(app)/dashboard/page.tsx')).default as (props: Json) => Promise<ReactElement>;
const DevicePage = (await load('app/(app)/auth/device/page.tsx')).default as (props: { searchParams: Promise<Params> }) => Promise<ReactElement>;
const { authOptions } = await load('lib/auth.ts');
// next-auth's own handler, by file: the package does not export it by name.
const { AuthHandler } = (await import(pathToFileURL(path.join(SRC, '../node_modules/next-auth/core/index.js')).href)) as Mod;
const { cancelConsentPauses } = await load('components/sources/useSourceConsent.ts');
const flowsRoute = await load('app/api/flows/route.ts');
const consentRoute = await load('app/api/sources/consent/route.ts');
const { COMPARISON_STORAGE_KEY, MODE_STORAGE_KEY } = await load('lib/query-presentation.ts');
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

interface Mounting { settings?: Json; providers?: Option[]; signedIn: boolean; firstRun?: boolean; signInHref?: string | null; formats?: unknown }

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
      return sse([
        ...panels.map((panel) => ({ type: 'complete', panel, data: { content: `A fixture answer (${panel}).`, duration_ms: 1, tools_called: panel === 'withMcp' ? [TOOL_CALL] : [] } })),
        // The run's trace, which makes the finished answer one that can be published.
        { type: 'trace', panel: 'withMcp', data: { steps: [] } },
      ]);
    },
    '/api/query-notebook': async (request: Request) => {
      sent.push({ path: '/api/query-notebook', body: JSON.parse(await request.text() || '{}') as Json });
      return json({ error: 'fixture' }, 500);
    },
  });
  const states = Object.fromEntries(SOURCE_IDS.map((id) => [id, 'on']));
  const consent = await fetch('/api/sources/consent', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ states, flowsVersion: statementHash(statement) }) });
  assert.equal(consent.status, 200, 'premise: the consent write');
  const page = await element();
  const withFormats = m.formats === undefined ? page : h(OutputFormatProvider, { value: m.formats }, page);
  const s = await mount(h(HostLinksProvider, { value: { marketingOrigin: '', signInHref: m.signInHref ?? null } }, h(SignInOptionsProvider, { value: G.__askProviders }, withFormats)));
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
  // With a signing key: without one, no reader is shown it.
  const settings = { ...GATE, ...ON, ...KEY };
  const s = await askAt('/ask', { ...READER, settings, firstRun: true });
  assert.equal(shape(s), 'form');
  assert.doesNotMatch(s.text(), /Getting started/);
  assert.match((await askAt('/ask', { ...ACCOUNT, settings, firstRun: true })).text(), /Getting started/, 'the twin: signed in, the first time');
});

test('#550: /ask?source=<id> signed out opens that source\'s settings on the form, as signed in and as the home page does', async () => {
  const id = SOURCE_IDS[0];
  await askAt(`/ask?source=${encodeURIComponent(id)}`, { ...READER, settings: { ...GATE, ...ON } });
  assert.deepEqual(sessions.pushed, [`/settings?source=${encodeURIComponent(id)}`]);
  sessions.pushed.length = 0;
  await askAt('/ask?source=not-a-source', { ...READER, settings: { ...GATE, ...ON } });
  assert.deepEqual(sessions.pushed, []);
});

test('#550: an output format stored in the tab by a signed-in visit is not sent by the signed-out form, whose menu does not show it', async () => {
  const formats = offeredOutputFormats({ SITE_OUTPUT_FORMAT: 'on' });
  assert.ok(formats?.length > 0, 'premise: a format is offered');
  storage.set(OUTPUT_FORMAT_STORAGE_KEY, storedOutputFormatValue(formats[0]));
  storage.set(MODE_STORAGE_KEY, 'standard');
  const settings = { ...GATE, ...ON };
  const signedOut = await askAt('/ask', { ...READER, settings, formats });
  await ask(signedOut, 'How many permits were issued last year?');
  await ask(await askAt('/ask', { ...ACCOUNT, settings, formats }), 'How many permits were issued last year?');
  assert.deepEqual(sent.map((q) => q.body.outputFormat ?? null), [null, { id: formats[0].id, version: formats[0].version }], 'signed out, then signed in');
});

// --- Every way to sign in, with the form in force ------------------------------------------------------------------
//
// THE CENSUS. What sends a reader to sign in is one of three things: a provider started in place (`signIn(id)`), a link
// built from `resolveHostLinks` or `resolveSignInAffordance` (both hold `/ask?signin=1`), or a redirect from the server
// (next-auth's `pages.signIn`, which is also where a failed sign-in returns, and the dashboard's for a signed-out
// reader). The record page's "Add one" is the second kind, from the same two resolvers, and is not driven here.

/** With a signing key: an instance with none shows a signed-out reader no publish control (the last section). */
const IN_FORCE = { ...GATE, ...ON, ...KEY };

/** Where an address on this site leaves a signed-out reader. `/` is followed as the app host's proxy does. */
async function landing(address: string, providers: Option[], settings: Json = IN_FORCE): Promise<string> {
  const opened = new URL(address, ORIGIN);
  const onAsk = opened.pathname === '/' ? new URL(APP_ROOT_ACTION.destination, ORIGIN) : opened;
  assert.equal(onAsk.pathname, '/ask', `${address} does not open /ask`);
  const from = G.__askSignIns.length;
  const s = await askAt(`${onAsk.pathname}${onAsk.search}`, { ...READER, settings, providers });
  const started = G.__askSignIns.slice(from).map((c) => c.id);
  return started.length > 0 ? `starts ${started.join(' ')}` : shape(s);
}

/** A click on a control: the providers it starts, and the address its link opens after its own click handler ran. */
async function press(s: Surface, control: HostElement): Promise<string> {
  const from = G.__askSignIns.length;
  if (control.type !== 'a') {
    await s.click(control);
    const started = G.__askSignIns.slice(from).map((c) => `${c.id} -> ${c.callbackUrl ?? 'the current address'}`);
    return `starts ${started.join(' ')}`;
  }
  const anchor = { href: new URL(String(control.props.href), ORIGIN).href };
  (control.props.onClick as ((event: unknown) => void) | undefined)?.({ currentTarget: anchor, target: anchor, preventDefault() {}, stopPropagation() {}, button: 0 });
  return anchor.href;
}

const controlsReading = (s: Surface, words: RegExp): HostElement[] => s.elements().filter((el) => (el.type === 'a' || el.type === 'button') && words.test(textOf(el)));

/** The signed-out form's own ways to sign in, after an answer: the account line, the menu's button, the publish control. */
async function formControls(address: string, m: Partial<Mounting>): Promise<Record<string, string>> {
  const s = await askAt(address, { ...READER, settings: IN_FORCE, ...m });
  await ask(s, 'How many permits were issued last year?');
  const line = controlsReading(s, /^Sign in$/);
  const publish = controlsReading(s, /^Sign in to publish$/);
  assert.deepEqual([line.length, publish.length], [1, 1], `premise: the account line's and the publish control's: ${s.text().slice(-600)}`);
  const read = { 'account line': await press(s, line[0]), publish: await press(s, publish[0]) };
  const menu = (await openMenu(s)).filter((el) => /^Sign in for more options$/.test(textOf(el)));
  assert.equal(menu.length, 1, 'premise: the menu\'s sign-in item');
  return { ...read, menu: await press(s, menu[0]) };
}

test('#550 census: from the signed-out form, each way to sign in starts the one provider, or opens the panel that lists two', async () => {
  assert.deepEqual(await formControls('/ask', { providers: ONE }), {
    'account line': 'starts github -> the current address', publish: 'starts github -> the current address', menu: 'starts github -> the current address',
  });
  const panel = `${ORIGIN}/ask?signin=1`;
  assert.deepEqual(await formControls('/ask', { providers: TWO }), { 'account line': panel, publish: panel, menu: panel });
  assert.equal(await landing(panel, TWO), 'panel');
  // An instance with an app host links to it, whatever the number of providers.
  const across = { signInHref: `${ORIGIN}/ask?signin=1` };
  assert.deepEqual(await formControls('/ask', { providers: ONE, ...across }), { 'account line': panel, publish: panel, menu: panel });
  assert.equal(await landing(panel, ONE), 'starts github');
});

test('#550 census: from /ask?source=<id>, each of those keeps the source, as the header\'s sign-in does', async () => {
  const id = SOURCE_IDS[0];
  const kept = `${ORIGIN}/ask?signin=1&source=${encodeURIComponent(id)}`;
  assert.deepEqual(await formControls(`/ask?source=${encodeURIComponent(id)}`, { providers: TWO }), { 'account line': kept, publish: kept, menu: kept });
  // In place, next-auth returns to the current address, which holds it.
  assert.deepEqual(await formControls(`/ask?source=${encodeURIComponent(id)}`, { providers: ONE }), {
    'account line': 'starts github -> the current address', publish: 'starts github -> the current address', menu: 'starts github -> the current address',
  });
});

test('#550 census: the header\'s sign-in, in every topology, starts the provider or opens the panel', async () => {
  const read: Record<string, string> = {};
  const topologies: Array<[string, Record<string, string>]> = [
    ['one host', {}], ['app only', { APP_ONLY: '1' }], ['two hosts', { APP_HOST: 'site.fixture.example', MARKETING_HOST: 'www.fixture.example' }],
  ];
  for (const [name, topology] of topologies) {
    for (const providers of [ONE, TWO]) {
      const links = resolveHostLinks(topology);
      const probe = resolveSessionAffordance(topology);
      const s = await mountOn(async () => h(Header, {
        dashboardHref: resolveDashboardHref(topology), askHref: resolveAskHref(topology), publicSiteHref: resolvePublicSiteHref(topology),
        marketingOrigin: links.marketingOrigin, signInHref: links.signInHref, brandName: 'Fixture Site', showRoadmap: true, signInOptions: providers,
        ...(probe !== null ? { sessionProbe: probe } : {}),
      }), { ...READER, settings: IN_FORCE, providers });
      const control = s.elements().find((el) => (el.type === 'a' || el.type === 'button') && String(el.props.className ?? '').includes('ui-button-primary'));
      assert.ok(control, `premise: the header's sign-in control (${name})`);
      const opened = await press(s, control);
      read[`${name}, ${providers.length}`] = opened.startsWith('starts') ? 'starts github' : await landing(opened, providers);
    }
  }
  assert.deepEqual(read, {
    'one host, 1': 'starts github', 'one host, 2': 'panel',
    'app only, 1': 'starts github', 'app only, 2': 'panel',
    'two hosts, 1': 'starts github', 'two hosts, 2': 'panel',
  });
});

test('#550 census: the page that approves a device keeps its own panel, and its own return address', async () => {
  for (const providers of [ONE, TWO]) {
    const s = await mountOn(() => DevicePage({ searchParams: Promise.resolve({ user_code: 'BCDF-GHJK' }) }), { ...READER, settings: IN_FORCE, providers });
    assert.deepEqual(panelButtons(s), providers.map((p) => `Sign in with ${p.name}`));
    G.__askSignIns.length = 0;
    await s.click(s.button('Sign in with GitHub'));
    assert.match(G.__askSignIns[0].callbackUrl ?? '', /^\/auth\/device\?user_code=/);
  }
});

/** Where next-auth's own sign-in page sends a reader, which is also where a failed sign-in ends. */
async function nextAuthSignInPage(settings: Json, error?: string): Promise<string> {
  for (const name of CASE_SETTINGS) delete env[name];
  Object.assign(env, settings);
  env.NEXTAUTH_URL = ORIGIN;
  try {
    const answer = await AuthHandler({
      req: new Request(`${ORIGIN}/api/auth/signin${error ? `?error=${error}` : ''}`),
      options: { ...authOptions, secret: 'fixture secret' }, // gitleaks:allow
    });
    return String(answer.redirect);
  } finally {
    delete env.NEXTAUTH_URL;
  }
}
async function dashboardSignedOut(settings: Json): Promise<string> {
  for (const name of CASE_SETTINGS) delete env[name];
  Object.assign(env, settings);
  sessions.server = null;
  return DashboardPage({}).then(() => 'rendered', (error: Error) => error.message.replace(/^redirect /, ''));
}

test('#550 census: a failed sign-in and a signed-out visit to the dashboard show the panel, and start nothing on their own', async () => {
  const read: Record<string, string> = {};
  for (const providers of [ONE, TWO]) {
    read[`failed sign-in, ${providers.length}`] = await landing(await nextAuthSignInPage(IN_FORCE, 'OAuthCallback'), providers);
    read[`next-auth's sign-in page, ${providers.length}`] = await landing(await nextAuthSignInPage(IN_FORCE), providers);
    read[`dashboard, ${providers.length}`] = await landing(await dashboardSignedOut(IN_FORCE), providers);
  }
  // Not "starts github" with one provider: a provider that fails would be started again after each failure.
  assert.deepEqual(read, {
    'failed sign-in, 1': 'panel', "next-auth's sign-in page, 1": 'panel', 'dashboard, 1': 'panel',
    'failed sign-in, 2': 'panel', "next-auth's sign-in page, 2": 'panel', 'dashboard, 2': 'panel',
  });
});

test('#550 census: with the form not in force, those two addresses are what they were, byte for byte', async () => {
  const callback = encodeURIComponent(ORIGIN);
  for (const settings of [{}, { ...GATE }, { ...ON }, { ...GATE, SITE_GATE_PASSWORD: '', ...ON }]) {
    const name = JSON.stringify(Object.keys(settings));
    assert.equal(await nextAuthSignInPage(settings, 'OAuthCallback'), `/?callbackUrl=${callback}&error=OAuthCallback`, name);
    assert.equal(await dashboardSignedOut(settings), '/', name);
  }
});

// --- SITE_HIDE_COMPARISON -------------------------------------------------------------------------------------------
//
// On, `/ask` has no comparison: no item in the menu, no control on an answer, and a choice stored in the tab before the
// setting is not read, so every question is one model call. The home page is the comparison, and is as it was. Each
// reading starts from a stored "on", the one state in which a surface that only hid its controls would still compare.

const HIDE = { SITE_HIDE_COMPARISON: 'on' };
const COMPARE_ITEM = /^Compare with a second harness/;
const RUN_COMPARISON = /Without data tools/;

/** What a page offers and sends about the comparison, for one question asked with `stored` in the tab. */
async function comparisonOn(open: (m: Mounting) => Promise<Surface>, m: Mounting, stored: 'on' | null): Promise<Json> {
  storage.clear();
  storage.set(MODE_STORAGE_KEY, 'standard');
  if (stored !== null) storage.set(COMPARISON_STORAGE_KEY, stored);
  sent = [];
  const s = await open(m);
  const item = (await menuRows(s)).some((row) => COMPARE_ITEM.test(row));
  await ask(s, 'How many permits were issued last year?');
  const control = controlsReading(s, RUN_COMPARISON).length > 0;
  const text = s.text();
  s.unmount();
  mounted.splice(mounted.indexOf(s), 1);
  return {
    item, control,
    oneAnswer: sent.map((q) => q.body.mcpOnly === true),
    answers: ['withoutMcp', 'withMcp'].filter((panel) => text.includes(`A fixture answer (${panel}).`)),
  };
}
const onAsk = (m: Mounting): Promise<Surface> => askAt('/ask', m);
/** Who asks: signed in, signed out with a provider, and signed out with none, whose menu is the full one. */
const ASKERS: Array<[string, Mounting]> = [
  ['signed in', { ...ACCOUNT }], ['signed out, one provider', { ...READER, providers: ONE }], ['signed out, no provider', { ...READER, providers: NONE }],
];

test('#550: with SITE_HIDE_COMPARISON on, /ask offers no comparison, and a stored "on" is not read: every question is one model call', async () => {
  const read: Json = {};
  const want: Json = {};
  for (const [who, m] of ASKERS) {
    for (const stored of ['on', null] as const) {
      read[`${who}, stored ${stored}`] = await comparisonOn(onAsk, { ...m, settings: { ...IN_FORCE, ...HIDE } }, stored);
      want[`${who}, stored ${stored}`] = { item: false, control: false, oneAnswer: [true], answers: ['withMcp'] };
    }
  }
  // The password has no part in it: a signed-in reader with the setting alone.
  read['no password'] = await comparisonOn(onAsk, { ...ACCOUNT, settings: HIDE }, 'on');
  want['no password'] = { item: false, control: false, oneAnswer: [true], answers: ['withMcp'] };
  assert.deepEqual(read, want);
});

test('#550: with SITE_HIDE_COMPARISON off, unset or not a value, /ask offers the comparison and runs a stored "on" with both answers', async () => {
  for (const settings of [{}, { SITE_HIDE_COMPARISON: 'off' }, { SITE_HIDE_COMPARISON: 'true' }]) {
    const read: Json = {};
    for (const [who, m] of ASKERS) {
      for (const stored of ['on', null] as const) read[`${who}, stored ${stored}`] = await comparisonOn(onAsk, { ...m, settings: { ...IN_FORCE, ...settings } }, stored);
    }
    // The menu's signed-out form has no item for it; with no provider the full menu is shown. The control is on a
    // one-answer run only.
    const both = { control: false, oneAnswer: [false], answers: ['withoutMcp', 'withMcp'] };
    const one = { control: true, oneAnswer: [true], answers: ['withMcp'] };
    assert.deepEqual(read, {
      'signed in, stored on': { item: true, ...both }, 'signed in, stored null': { item: true, ...one },
      'signed out, one provider, stored on': { item: false, ...both }, 'signed out, one provider, stored null': { item: false, ...one },
      'signed out, no provider, stored on': { item: true, ...both }, 'signed out, no provider, stored null': { item: true, ...one },
    }, JSON.stringify(settings));
  }
});

test('#550: the home page compares, with SITE_HIDE_COMPARISON on as with it off', async () => {
  for (const settings of [{}, HIDE, { ...IN_FORCE, ...HIDE }]) {
    for (const [who, m] of ASKERS) {
      const read = await comparisonOn(homeAt, { ...m, settings }, null);
      assert.deepEqual(read, { item: false, control: false, oneAnswer: [false], answers: ['withoutMcp', 'withMcp'] }, `${who} ${JSON.stringify(Object.keys(settings))}`);
    }
  }
});

// --- An instance with no signing key ---------------------------------------------------------------------------------
//
// THE RULE. With no key an answer cannot be published, so `/ask` does not say it can: the page's description, the
// sign-in panel, the line above the form, the "Getting started" note, a signed-out reader's publish control, and the
// line under the box after a first answer. Every other word on the page is the one an instance with a key shows. So
// each page is read whole, twice, and the one is the other with these sentences exchanged and nothing else: a word
// lost, added or changed anywhere on either page fails. The key's words are written out here, so a change to them
// fails too. The home page says what it said.

const A1 = {
  key: 'Ask a question about public data and publish the answer as a signed analysis, as a package anyone can verify.',
  none: 'Ask a question about public data and get an answer built from live sources.',
};
const A2 = {
  key: 'This is the signed-in workspace: ask a question in plain language, get an answer built from live public data, and publish it as a signed analysis anyone can verify independently.',
  none: 'This is the signed-in workspace: ask a question in plain language and get an answer built from live public data.',
};
const A3 = {
  key: 'Sign in to ask a question against live public data and publish the result.',
  none: 'Sign in to ask a question against live public data.',
};
const A4 = {
  key: 'Ask in plain language. The answer is built from live public data, and you can publish it as a signed analysis anyone can verify independently.',
  none: 'Ask in plain language. The answer is built from live public data.',
};
const A5 = {
  key: 'Getting started. Ask a question below and the answer is assembled from live public data, with every query it ran shown alongside the result. When an answer is worth keeping, publish it. Publishing creates a signed analysis: a permanent record of the answer and how it was produced, which anyone can verify independently. It is listed on your dashboard.',
  none: '',
};
const A6_CONTROL = { key: 'Sign in to publish', none: '' };
const A6_LINE = { key: 'Sign in first, then re-run your query.', none: '' };
const A7 = {
  key: 'A new question replaces this answer. To keep this answer, publish it first.',
  none: 'A new question replaces this answer.',
};

/** Every element that holds words of its own, as its words, in page order: a page read whole. */
const wordsOf = (s: Surface): string[] => s.elements()
  .filter((el) => { const children = [el.props.children].flat(Infinity); return children.some((c) => typeof c === 'string' || typeof c === 'number'); })
  .map((el) => textOf(el).replace(/\s+/g, ' ').trim())
  .filter((words) => words !== '');

/** `page` with each sentence exchanged; each has to be there, once. */
function exchanged(page: string[], sentences: Array<{ key: string; none: string }>): string[] {
  let read = page;
  for (const { key, none } of sentences) {
    assert.equal(read.filter((words) => words === key).length, 1, `with a key, this is not on the page once: ${key}\n${read.join('\n')}`);
    read = read.flatMap((words) => (words !== key ? [words] : none === '' ? [] : [none]));
  }
  return read;
}

/** The page, whole, with a key and with none, after a question where one is asked. */
async function keyAndNone(open: (m: Mounting) => Promise<Surface>, m: Mounting, settings: Json, question?: string): Promise<{ key: string[]; none: string[] }> {
  const read: string[][] = [];
  for (const signing of [KEY, {}]) {
    storage.clear();
    storage.set(MODE_STORAGE_KEY, 'standard');
    const s = await open({ ...m, settings: { ...settings, ...signing } });
    if (question !== undefined) await ask(s, question);
    read.push(wordsOf(s));
    s.unmount();
    mounted.splice(mounted.indexOf(s), 1);
  }
  return { key: read[0], none: read[1] };
}
const QUESTION = 'How many permits were issued last year?';
const SIGNED_OUT_FORM = { ...GATE, ...ON };

test('#550: with no signing key, /ask\'s description does not say an answer can be published; with one it is as it was', async () => {
  const description = async (settings: Json): Promise<unknown> => {
    for (const name of CASE_SETTINGS) delete env[name];
    Object.assign(env, settings);
    return (askModule.generateMetadata ? await askModule.generateMetadata() : askModule.metadata).description;
  };
  assert.deepEqual([await description(KEY), await description({}), await description(KEY)], [A1.key, A1.none, A1.key]);
  // Half a key is none.
  assert.equal(await description({ PUBLISHER_KEY_ID: KEY.PUBLISHER_KEY_ID }), A1.none);
});

test('#550: with no signing key, the sign-in panel says what a sign-in gives here, and is otherwise the same', async () => {
  const panel = (m: Mounting) => askAt('/ask', m);
  for (const providers of [ONE, TWO]) {
    const read = await keyAndNone(panel, { ...READER, providers }, {});
    assert.deepEqual(read.none, exchanged(read.key, [A2, A3]), `${providers.length} provider(s)`);
  }
  const noWayIn = await keyAndNone(panel, { ...READER, providers: NONE }, {});
  assert.deepEqual(noWayIn.none, exchanged(noWayIn.key, [A2]));
});

test('#550: with no signing key, the form\'s framing does not say an answer can be published, and shows no "Getting started" note', async () => {
  const first = await keyAndNone(onAsk, { ...ACCOUNT, firstRun: true }, {});
  assert.deepEqual(first.none, exchanged(first.key.filter((words) => words !== 'Getting started.'), [A4, A5]));
  const later = await keyAndNone(onAsk, { ...ACCOUNT }, {});
  assert.deepEqual(later.none, exchanged(later.key, [A4]));
  const signedOut = await keyAndNone(onAsk, { ...READER }, SIGNED_OUT_FORM);
  assert.deepEqual(signedOut.none, exchanged(signedOut.key, [A4]));
});

test('#550: with no signing key, a finished answer shows a signed-out reader no publish control and no line under it', async () => {
  for (const [name, m] of [
    ['one provider', { providers: ONE }], ['two providers', { providers: TWO }], ['an app host', { providers: ONE, signInHref: `${ORIGIN}/ask?signin=1` }],
  ] as Array<[string, Partial<Mounting>]>) {
    const read = await keyAndNone(onAsk, { ...READER, ...m }, SIGNED_OUT_FORM, QUESTION);
    assert.deepEqual(read.none, exchanged(read.key, [A6_CONTROL, A6_LINE]), name);
  }
});

test('#550: with no signing key, a finished answer shows a signed-in reader the same publish control, and a line under the box that does not say to publish', async () => {
  const read = await keyAndNone(onAsk, { ...ACCOUNT }, {}, QUESTION);
  assert.ok(read.key.includes('Publish'), 'premise: the signed-in publish control');
  assert.deepEqual(read.none, exchanged(read.key, [A7]));
});

test('#550: the home page says the same with a signing key and with none, its publish control included', async () => {
  for (const m of [{ ...READER, providers: ONE }, { ...READER, providers: TWO }, { ...ACCOUNT }] as Mounting[]) {
    const read = await keyAndNone(homeAt, m, SIGNED_OUT_FORM, QUESTION);
    assert.ok(read.key.includes(m.signedIn ? 'Publish' : 'Sign in to publish'), `premise: its publish control: ${read.key.join('\n')}`);
    if (m.signedIn) assert.ok(read.key.includes(A7.key), 'premise: its first-time line');
    assert.deepEqual(read.none, read.key);
    const before = await keyAndNone(homeAt, m, SIGNED_OUT_FORM);
    assert.deepEqual(before.none, before.key);
  }
});
