// The requirement: a "Don't allow" holds in every open tab of the site, and each tab's notice and Analytics tab say
// only what is true there. Driven on the surface harness, with two tabs of one browser.
//
// WHAT IS DRIVEN. The real components (`AnalyticsSiteProvider`, `AnalyticsGate`, `AnalyticsNotice`, `SettingsOverlay`
// on its Analytics tab), on the site the root layout builds from the statement in force (`analyticsSiteFor`), over a
// browser storage held in this file. Tab A is the mounted page. Tab B is another tab of the same browser: what it does
// reaches tab A only as a browser delivers it, a write to the shared storage (the value the site's own rules write,
// `nextAnalyticsMemory`) followed by a `storage` event on tab A's window. Tab B's own page is not mounted, so nothing
// tab B would run in its own page runs here. Stubbed: `next/link`, `next/navigation` and `next/script` (a `<script>`
// carrying its props, so "no tag" means no element was handed to Next), as in `analytics-notice-surface.test.ts`.
//
// WHAT MAKES EACH ABLE TO FAIL.
//   - Plausible: the loaded script is a stand-in that, asked for a pageview, POSTs the page's engagement through
//     `window.fetch` within the call, as the vendor's script does; the page's own `fetch` records what reaches it. A tab
//     that runs nothing on another tab's answer asks the script for nothing, and the count reads zero.
//   - Google Analytics: the switch Google documents (`ga-disable-<id>`) is read on tab A's window, and the tag's cookies
//     are planted in the jar before tab B's answer and read after it.
//   - The sentences are read whole, so a line that keeps tab A's earlier answer, or claims a removal that did not
//     happen, fails.
//   - Kept: an Allow in tab B must leave tab A's tag rendered, its switch not disabled and its script not stopped; a
//     "Don't allow" in tab A itself must stop the script exactly once, so a stop run twice fails.
// BLIND SPOTS: no real browser, vendor script or network. The vendor's script is a stand-in for the one call the stop
// makes; what the real script sends afterwards is measured in a browser, not here.
//
// Run with: npm test

import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import type { ComponentType } from 'react';
import { CONSENT_SURFACE_STUBS, SRC, h, installFetch, mount, registerSurfaceHooks, textOf, type Surface } from '../sources/surface-test-harness.ts';

const REACT_URL = pathToFileURL(createRequire(import.meta.url).resolve('react')).href;
registerSurfaceHooks({
  ...CONSENT_SURFACE_STUBS,
  'next/navigation': `
    const S = globalThis.__w3Sessions;
    export function useRouter() { return { push(url) { S.pushed.push(url); }, replace(url) { S.pushed.push(url); }, refresh() {}, back() {}, prefetch() {} }; }
    export function usePathname() { return '/'; }
    export function useSearchParams() { return new URLSearchParams(''); }
    export function redirect(url) { throw new Error('redirect ' + url); }
    export function notFound() { throw new Error('not found'); }`,
  'next/script': `
    import { createElement } from ${JSON.stringify(REACT_URL)};
    export default function Script(props) {
      return createElement('script', { 'data-src': props.src ?? '', 'data-id': props.id ?? '', 'data-inline': typeof props.children === 'string' ? props.children : '' });
    }`,
});

// --- The browser: one storage and one cookie jar, shared by its tabs; tab A's window ---------------------------------

const KEY = 'civicaitools.analyticsNotice';
const store = new Map<string, string>();
type Listener = { on: string; type: string; fn?: (event?: unknown) => void };
const listeners: Listener[] = [];
const target = (on: string) => ({
  addEventListener: (type: string, fn?: (event?: unknown) => void) => { listeners.push({ on, type, fn }); },
  removeEventListener: (type: string, fn?: (event?: unknown) => void) => {
    const at = listeners.findIndex((l) => l.on === on && l.type === type && l.fn === fn);
    if (at >= 0 && fn !== undefined) listeners.splice(at, 1);
  },
});
const plausibleCalls: unknown[][] = [];
const fakeWindow: Record<string, unknown> = {
  ...target('window'),
  localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, String(v)); }, removeItem: (k: string) => { store.delete(k); } },
  sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  location: { href: 'https://site.fixture.example/', origin: 'https://site.fixture.example', hostname: 'site.fixture.example', pathname: '/', search: '' },
  scrollTo() {},
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
};
// In a browser the global object IS the window, so a listener added on `globalThis` is one on the window.
Object.assign(globalThis as Record<string, unknown>, {
  window: fakeWindow,
  addEventListener: fakeWindow.addEventListener,
  removeEventListener: fakeWindow.removeEventListener,
  localStorage: fakeWindow.localStorage,
  document: { ...target('document'), body: {}, querySelector: () => null },
  MutationObserver: class {
    observe() {}
    disconnect() {}
  },
});

// The cookie jar, kept per name, domain and path; an expired write removes only the entry it names (as in
// `analytics-notice-surface.test.ts`).
const HOST = 'site.fixture.example';
interface JarCookie { name: string; value: string; domain: string; hostOnly: boolean; path: string }
const jar: JarCookie[] = [];
const domainMatches = (domain: string) => HOST === domain || HOST.endsWith(`.${domain}`);
function writeCookie(line: string): void {
  const [pair, ...attrs] = line.split(';');
  const eq = pair.indexOf('=');
  if (eq < 1) return;
  let domain: string | null = null;
  let cookiePath = '/';
  let expired = false;
  for (const attr of attrs) {
    const [k, ...rest] = attr.split('=');
    const key = k.trim().toLowerCase();
    const v = rest.join('=').trim();
    if (key === 'domain') domain = v.replace(/^\./, '').toLowerCase();
    else if (key === 'path') cookiePath = v || '/';
    else if (key === 'max-age') expired ||= Number(v) <= 0;
    else if (key === 'expires') expired ||= Date.parse(v) <= Date.now();
  }
  if (domain !== null && (!domain.includes('.') || !domainMatches(domain))) return;
  const entry: JarCookie = { name: pair.slice(0, eq).trim(), value: pair.slice(eq + 1).trim(), domain: domain ?? HOST, hostOnly: domain === null, path: cookiePath };
  const at = jar.findIndex((c) => c.name === entry.name && c.domain === entry.domain && c.hostOnly === entry.hostOnly && c.path === entry.path);
  if (at >= 0) jar.splice(at, 1);
  if (!expired) jar.push(entry);
}
Object.defineProperty((globalThis as Record<string, unknown>).document, 'cookie', {
  configurable: true,
  get: () => jar.filter((c) => (c.hostOnly ? c.domain === HOST : domainMatches(c.domain))).map((c) => `${c.name}=${c.value}`).join('; '),
  set: (line: string) => writeCookie(String(line)),
});
const googleCookies = () => jar.filter((c) => /^_ga(_.+)?$/.test(c.name)).map((c) => `${c.name}@${c.domain}`).sort();
const otherCookies = () => jar.filter((c) => !/^_ga(_.+)?$/.test(c.name)).map((c) => `${c.name}@${c.domain}`).sort();
/** What Google's tag leaves (the parent domain and the host), and one cookie that is not its. */
function plantCookies(): void {
  for (const line of [
    '_ga=GA1.1.fixture; Domain=fixture.example; Path=/; Max-Age=34560000',
    '_ga_FIXTURE=GS2.1.fixture; Domain=fixture.example; Path=/; Max-Age=34560000',
    '_ga=GA1.1.fixture-host; Path=/',
    'fixture_pref=kept; Path=/',
  ]) (globalThis as unknown as { document: { cookie: string } }).document.cookie = line;
  assert.equal(googleCookies().length, 3, 'premise: the plant landed');
}

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const { AnalyticsSiteProvider } = await load('components/analytics-notice/AnalyticsSiteProvider.tsx');
const AnalyticsGate = (await load('components/analytics-notice/AnalyticsGate.tsx')).default as ComponentType;
const AnalyticsNotice = (await load('components/analytics-notice/AnalyticsNotice.tsx')).default as ComponentType;
const SettingsOverlay = (await load('components/settings/SettingsOverlay.tsx')).default as ComponentType<Record<string, unknown>>;
const { analyticsSiteFor } = await load('lib/analytics-notice-site.ts');
const { nextAnalyticsMemory, readAnalyticsMemory } = await load('lib/analytics-notice.ts');

const PLAUSIBLE = analyticsSiteFor({ service: 'plausible', id: 'pa-fixture' });
const GA = analyticsSiteFor({ service: 'google-analytics', id: 'G-FIXTURE' });

installFetch('https://site.fixture.example', { '/api': () => new Response(JSON.stringify({ error: 'fixture' }), { status: 503 }) });

// --- The ruled words read here ----------------------------------------------------------------------------------------

const S145 = 'Site analytics';
const S58 = 'You can change this in Data source settings.';
const S53 = 'Hide this message';
const S150 = (service: string) => `You chose Don't allow analytics. Nothing is sent to ${service}.`;
const S151_3 = (service: string) => `Analytics is now not allowed. Nothing is sent to ${service} from the next page you open.`;
const G20 = "Google Analytics' cookies in this browser for this site were removed.";
const S54 = 'Allow analytics';
const S55 = "Don't allow analytics";
const TAGS: Record<string, string[]> = {
  plausible: ['https://plausible.io/js/pa-fixture.js', 'plausible-init'],
  'google-analytics': ['https://www.googletagmanager.com/gtag/js?id=G-FIXTURE', 'ga4-init'],
};
const PLAUSIBLE_ENDPOINT = 'https://plausible.io/api/event';

// --- Driving ------------------------------------------------------------------------------------------------------------

const mounted: Surface[] = [];
afterEach(() => {
  for (const s of mounted.splice(0)) s.unmount();
  store.clear();
  plausibleCalls.length = 0;
  jar.length = 0;
  delete fakeWindow['ga-disable-G-FIXTURE'];
  delete fakeWindow.fetch;
  delete fakeWindow.plausible;
});

/** Tab A: one page of the site, with the notice, the tag gate and Settings' Analytics tab. */
async function tabA(site: Mod): Promise<Surface> {
  const s = await mount(h(AnalyticsSiteProvider, { value: site }, h(AnalyticsGate), h(AnalyticsNotice), h(SettingsOverlay, { mount: 'page', initialTab: 'analytics' })));
  mounted.push(s);
  await s.settle();
  return s;
}

/** Tab B answers: the shared storage takes the value the site's rules write, and tab A's window is told. */
async function tabBAnswers(s: Surface, site: Mod, answer: 'allow' | 'deny'): Promise<void> {
  const now = Date.now();
  const prev = readAnalyticsMemory(store.get(KEY) ?? null, site.service, now, site.form);
  const next = nextAnalyticsMemory(prev, site.service, now, { answer }, site.form);
  const oldValue = store.get(KEY) ?? null;
  store.set(KEY, JSON.stringify(next));
  const told = listeners.filter((l) => l.on === 'window' && l.type === 'storage');
  assert.ok(told.length > 0, 'premise: tab A listens for another tab\'s storage writes');
  for (const l of told) l.fn?.({ key: KEY, oldValue, newValue: store.get(KEY), storageArea: fakeWindow.localStorage });
  await s.settle();
}

/** The vendor's loaded script in tab A, and tab A's own `fetch`. */
function loadedPlausible(): { reached: string[]; pageFetch: unknown } {
  const reached: string[] = [];
  const pageFetch = async (input: unknown, init?: { method?: string }) => {
    reached.push(`${init?.method ?? 'GET'} ${String(input)}`);
    return new Response(null, { status: 200 });
  };
  fakeWindow.fetch = pageFetch;
  fakeWindow.plausible = (...args: unknown[]) => {
    plausibleCalls.push(args);
    const f = fakeWindow.fetch as (input: string, init?: { method?: string; body?: string }) => Promise<Response>;
    void f(PLAUSIBLE_ENDPOINT, { method: 'POST', body: '{"n":"engagement"}' });
  };
  return { reached, pageFetch };
}

const scripts = (s: Surface): string[] => s.elements().filter((el) => el.type === 'script').map((el) => String(el.props['data-src'] || el.props['data-id']));
const notice = (s: Surface) => s.elements().find((el) => el.props['data-analytics-notice'] !== undefined);
const noticeText = (s: Surface): string => { const n = notice(s); return n ? textOf(n) : ''; };
const statusOf = (s: Surface): string | undefined => {
  const el = s.elements().find((e) => e.props['data-part'] === 'analytics-status');
  return el ? textOf(el) : undefined;
};
const tabButton = (s: Surface, word: string) => {
  const found = s.buttons(word).filter((b) => b.props.className === 'source-toggle');
  assert.equal(found.length, 1, `premise: one "${word}" in the Analytics tab`);
  return found[0];
};
const memory = () => JSON.parse(store.get(KEY) ?? 'null');
const gaDisabled = () => fakeWindow['ga-disable-G-FIXTURE'];

// --- Red: another tab's "Don't allow" holds in this tab ---------------------------------------------------------------

for (const site of [PLAUSIBLE, GA]) {
  for (const allowIn of ['the notice', 'the Analytics tab'] as const) {
    test(`a "Don't allow" holds in every open tab (${site.name}, allowed in ${allowIn}): another tab's answer stops this tab's tag, and this tab says only what is true`, async () => {
      const vendor = site.service === 'plausible' ? loadedPlausible() : null;
      const s = await tabA(site);
      if (allowIn === 'the notice') await s.click(s.button(S54));
      else await s.click(tabButton(s, 'Allow'));
      await s.settle();
      assert.equal(memory()?.answer, 'allow', 'premise: tab A stored Allow');
      assert.deepEqual(scripts(s), TAGS[site.service], 'premise: tab A\'s tag rendered after Allow');
      assert.notEqual(gaDisabled(), true, 'premise: Google\'s switch is not disabled after Allow');
      if (site.service === 'google-analytics') plantCookies();
      plausibleCalls.length = 0;

      await tabBAnswers(s, site, 'deny');
      assert.equal(memory()?.answer, 'deny', 'premise: tab B stored Don\'t allow');

      assert.deepEqual(scripts(s), [], 'tab A still renders its tag after another tab\'s Don\'t allow');
      if (site.service === 'plausible') {
        assert.equal((fakeWindow.__civicaitoolsAnalyticsOff as () => boolean)(), true, 'tab A\'s loaded script still lets events through');
        assert.deepEqual(plausibleCalls, [['pageview']], 'tab A did not stop its loaded script after another tab\'s Don\'t allow');
        assert.deepEqual(vendor!.reached, [], 'the loaded script\'s event POST reached tab A\'s own fetch');
        assert.equal(fakeWindow.fetch, vendor!.pageFetch, 'tab A\'s own fetch is not back after the stop');
      } else {
        assert.equal(gaDisabled(), true, 'Google\'s switch does not read disabled in tab A after another tab\'s Don\'t allow');
        assert.deepEqual(plausibleCalls, [], 'a Plausible stop ran on a Google Analytics site');
        assert.deepEqual(googleCookies(), [], 'Google Analytics\' cookies are still in the jar after another tab\'s Don\'t allow');
        assert.deepEqual(otherCookies(), ['fixture_pref@site.fixture.example'], 'a cookie that is not Google\'s was removed');
      }
      if (allowIn === 'the notice') {
        assert.equal(noticeText(s), `${S145} ${S150(site.name)} ${S58} ${S53}`, 'tab A\'s notice does not say what is true there');
      } else {
        assert.equal(notice(s), undefined, 'premise: the Allow in the tab removed the unanswered notice');
        const expected = site.service === 'google-analytics' ? `${S151_3(site.name)} ${G20}` : S151_3(site.name);
        assert.equal(statusOf(s), expected, 'tab A\'s Analytics tab does not say what is true there');
      }
    });
  }
}

// --- Kept: an Allow in another tab, and a "Don't allow" in this tab, behave as before --------------------------------

for (const site of [PLAUSIBLE, GA]) {
  test(`kept (${site.name}): an Allow in another tab renders this tab's tag, stops nothing, and leaves Google's switch not disabled`, async () => {
    if (site.service === 'plausible') loadedPlausible();
    const s = await tabA(site);
    assert.ok(notice(s), 'premise: tab A asks');
    assert.deepEqual(scripts(s), [], 'premise: no tag before an answer');
    await tabBAnswers(s, site, 'allow');
    assert.equal(memory()?.answer, 'allow', 'premise: tab B stored Allow');
    assert.equal(notice(s), undefined, 'tab A still asks after another tab\'s Allow');
    assert.deepEqual(scripts(s), TAGS[site.service], 'tab A\'s tag did not render after another tab\'s Allow');
    assert.deepEqual(plausibleCalls, [], 'tab A stopped its script after another tab\'s Allow');
    assert.notEqual(gaDisabled(), true, 'Google\'s switch reads disabled in tab A after another tab\'s Allow');
    assert.equal(statusOf(s), undefined, 'tab A\'s Analytics tab shows a status line for an answer it did not give');
  });

  test(`kept (${site.name}): a "Don't allow" in this tab after an Allow stops the tag once and says what it said before`, async () => {
    const vendor = site.service === 'plausible' ? loadedPlausible() : null;
    const s = await tabA(site);
    await s.click(tabButton(s, 'Allow'));
    if (site.service === 'google-analytics') plantCookies();
    plausibleCalls.length = 0;
    await s.click(tabButton(s, "Don't allow"));
    await s.settle();
    assert.equal(memory()?.answer, 'deny', 'premise: Don\'t allow was stored');
    assert.deepEqual(scripts(s), []);
    if (site.service === 'plausible') {
      assert.deepEqual(plausibleCalls, [['pageview']], 'the stop did not run exactly once');
      assert.deepEqual(vendor!.reached, []);
      assert.equal(statusOf(s), S151_3(site.name));
    } else {
      assert.equal(gaDisabled(), true);
      assert.deepEqual(plausibleCalls, []);
      assert.deepEqual(googleCookies(), []);
      assert.equal(statusOf(s), `${S151_3(site.name)} ${G20}`);
    }
  });

  test(`kept (${site.name}): a first "Don't allow" in this tab's notice stops the tag and confirms S150`, async () => {
    if (site.service === 'plausible') loadedPlausible();
    const s = await tabA(site);
    await s.click(s.button(S55));
    await s.settle();
    assert.equal(memory()?.answer, 'deny');
    assert.equal(noticeText(s), `${S145} ${S150(site.name)} ${S58} ${S53}`);
    if (site.service === 'plausible') assert.deepEqual(plausibleCalls, [['pageview']], 'the stop did not run exactly once');
    else assert.equal(gaDisabled(), true);
    assert.equal(statusOf(s), undefined);
  });
}
