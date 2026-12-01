// S4 W2d (npstorey/civic-ai-tools#335): the analytics notice, the tag gate and Settings' Analytics tab, driven on the
// surface harness. Criteria N1 to N4, N6 and N7's step-aside (NB-2 C), with the second sitting's NA-2 B, NE-2 A,
// ND-X-2 A, ND-M-2 B and NC-W B, and the routes that open the Analytics tab (NE-2's link target, as drawn).
//
// WHAT IS DRIVEN. The real components (`AnalyticsSiteProvider`, `AnalyticsGate`, `AnalyticsNotice`,
// `SettingsOverlay`, `InterceptedSettings`, the settings page), on the site the root layout builds from the statement
// in force (`analyticsSiteFor`, so the names are the statement's), over a browser storage held in this file. Stubbed:
// `next/link` (a plain anchor), `next/navigation` (the address's query from this file), `next/script` (a `<script>`
// carrying the props it is given, so "no tag" means no element was handed to Next).
//
// WHAT MAKES EACH ABLE TO FAIL.
//   - N6: Google Analytics' case asserts no `<script>` before Allow and the Google tag after it, on the same tree; a
//     gate that never renders, or one that always does, fails one half.
//   - N3: each service's words are pinned to its own form; a fixed "Plausible" fails the Google Analytics case.
//   - N4: the remount is a later page (the memory is in storage, nothing in memory); Escape, a click elsewhere and
//     ten minutes of timers are each read on a notice that must still show; the listeners registered on the window
//     and the document are read, so a dismiss-on-outside-click or on-Escape handler fails.
//   - NB-2 C: the card's coming and going is told by the page (a mutation); a notice that returns "always" fails the
//     hidden-then-card case.
//   - R6: Google's cookies are planted on the host and on its parent domain, beside two that are not Google's; a
//     removal that names no domain leaves the parent's, and one that clears every cookie fails the survivors.
// BLIND SPOTS: no layout, focus or real events here. Placement, focus and the browser's own Escape and clicks are
// measured in headless Chrome (W2d's evidence), not here.
//
// Run with: npm test

import { afterEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import type { ComponentType } from 'react';
import { CONSENT_SURFACE_STUBS, SRC, h, installFetch, mount, registerSurfaceHooks, textOf, type HostElement, type Surface } from '../sources/surface-test-harness.ts';

const REACT_URL = pathToFileURL(createRequire(import.meta.url).resolve('react')).href;
registerSurfaceHooks({
  ...CONSENT_SURFACE_STUBS,
  'next/navigation': `
    const S = globalThis.__w3Sessions;
    export function useRouter() { return { push(url) { S.pushed.push(url); }, replace(url) { S.pushed.push(url); }, refresh() {}, back() {}, prefetch() {} }; }
    export function usePathname() { return globalThis.__w2dPath ?? '/'; }
    export function useSearchParams() { return new URLSearchParams(globalThis.__w2dQuery ?? ''); }
    export function redirect(url) { throw new Error('redirect ' + url); }
    export function notFound() { throw new Error('not found'); }`,
  'next/script': `
    import { createElement } from ${JSON.stringify(REACT_URL)};
    export default function Script(props) {
      return createElement('script', { 'data-src': props.src ?? '', 'data-id': props.id ?? '', 'data-inline': typeof props.children === 'string' ? props.children : '' });
    }`,
});

// --- The browser this file stands in for --------------------------------------------------------------------------------

const KEY = 'civicaitools.analyticsNotice';
const store = new Map<string, string>();
const listeners: { on: string; type: string }[] = [];
const plausibleCalls: unknown[][] = [];
let aside = false;
/** An asking pause prompt in the page (`[data-part="consent-pause-prompt"]`, ND-2 A condition 4; D2 = B). */
let prompt = false;
const mutationCallbacks = new Set<() => void>();
const target = (on: string) => ({
  addEventListener: (type: string) => { listeners.push({ on, type }); },
  removeEventListener() {},
});
const fakeWindow: Record<string, unknown> = {
  ...target('window'),
  localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, String(v)); }, removeItem: (k: string) => { store.delete(k); } },
  sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  location: { href: 'https://site.fixture.example/', origin: 'https://site.fixture.example', hostname: 'site.fixture.example', pathname: '/', search: '' },
  scrollTo() {},
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
  plausible: (...args: unknown[]) => { plausibleCalls.push(args); },
};
Object.assign(globalThis as Record<string, unknown>, {
  window: fakeWindow,
  localStorage: fakeWindow.localStorage,
  document: {
    ...target('document'),
    body: {},
    querySelector: (selector: string) => ((aside && selector.includes('data-consent-card'))
      || (prompt && selector.includes('[data-part="consent-pause-prompt"]')) ? {} : null),
  },
  MutationObserver: class {
    cb: () => void;
    constructor(cb: () => void) { this.cb = cb; }
    observe() { mutationCallbacks.add(this.cb); }
    disconnect() { mutationCallbacks.delete(this.cb); }
  },
});
/** The page changed: every observer is told, as the browser tells a MutationObserver. */
const pageChanged = () => { for (const cb of [...mutationCallbacks]) cb(); };

// The page's cookie jar, kept as RFC 6265 keeps it (W2d R6). A cookie is one entry per name, domain, host-only flag and
// path: a write with no `Domain` names the host-only cookie, a write with `Domain=d` the domain cookie on `d`, and an
// expired write removes only the entry it names. A `Domain` that is not this host or a parent of it, or is a public
// suffix (here any one-label name, as `example`), is ignored, as a browser ignores it. `document.cookie` reads every
// entry this host can see. So a removal that names no domain leaves a parent-domain `_ga` in place, which is the shape
// Google's tag writes (measured at R6: `_ga` and `_ga_<id without G->` on the registrable domain, path `/`).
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
/** Every entry in the jar, as `name@domain` (a domain cookie's domain with its leading dot). */
const jarNames = () => jar.map((c) => `${c.name}@${c.hostOnly ? c.domain : `.${c.domain}`}`).sort();

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const { AnalyticsSiteProvider } = await load('components/analytics-notice/AnalyticsSiteProvider.tsx');
const AnalyticsGate = (await load('components/analytics-notice/AnalyticsGate.tsx')).default as ComponentType;
const AnalyticsNotice = (await load('components/analytics-notice/AnalyticsNotice.tsx')).default as ComponentType;
const SettingsOverlay = (await load('components/settings/SettingsOverlay.tsx')).default as ComponentType<Record<string, unknown>>;
const InterceptedSettings = (await load('components/settings/InterceptedSettings.tsx')).default as ComponentType;
const SettingsPage = (await load('app/(app)/settings/page.tsx')).default as (props: Record<string, unknown>) => unknown;
const { analyticsSiteFor } = await load('lib/analytics-notice-site.ts');

const PLAUSIBLE = analyticsSiteFor?.({ service: 'plausible', id: 'pa-fixture' }) ?? null;
const GA = analyticsSiteFor?.({ service: 'google-analytics', id: 'G-FIXTURE' }) ?? null;

installFetch('https://site.fixture.example', { '/api': () => new Response(JSON.stringify({ error: 'fixture' }), { status: 503 }) });

// --- The taken words ------------------------------------------------------------------------------------------------

const S145 = 'Site analytics';
const S49 = 'Your browser sends the address of each page you visit on this site to Plausible, an analytics service.';
// S50, S56, S68 and S140's Google forms moved by S4 W2 final words round (OA-1379, G18 B): each names the service,
// "Google Analytics", not the holder "Google".
const S50_GOOGLE = 'May your browser send the address of each page you visit on this site to Google Analytics, an analytics service that counts visits?';
const S81 = 'You can change your answer about analytics in Data source settings.';
const S54 = 'Allow analytics';
const S55 = "Don't allow analytics";
const S53 = 'Hide this message';
const S132 = 'If you hide this message, nothing is sent to Google Analytics.';
const S59 = 'Turn analytics off';
const S51 = 'Data source settings';
const S52 = 'Full privacy page';
// Moved by S4 W2 final words round (OA-1379, G23 B): "at this address".
const S60 = 'Analytics is off at this address in this browser. Nothing is sent to Plausible from the next page you open.';
const S56_GOOGLE = 'You chose Allow analytics. Your browser will send the address of each page you visit on this site to Google Analytics.';
const S150 = "You chose Don't allow analytics. Nothing is sent to Google Analytics.";
const S58 = 'You can change this in Data source settings.';
const S75 = 'Analytics';
const S66 = 'Site analytics';
const S133 = {
  plausible: 'Plausible says it sets no cookies and stores no raw network address.',
  google: 'Google says it receives the page address and your network address. It also says it sets a cookie in your browser to tell visitors apart.',
};
const S140 = {
  plausible: "A published record's address includes its title, so while analytics is on, the title of any record you open reaches Plausible too.",
  google: "A published record's address includes its title, so if you allow analytics, the title of any record you open reaches Google Analytics too.",
};
const S68_GOOGLE = 'If you allow analytics, your browser sends the address of each page you visit on this site to Google Analytics, an analytics service.';
const S153 = 'Site analytics: On or Off';
const S69 = "Site analytics: Allow or Don't allow";
const S73 = 'Analytics is now off. Nothing is sent to Plausible from the next page you open.';
const S74 = 'Analytics is now on.';
const S152 = 'You have not answered, so nothing is sent to Google Analytics.';
const S70 = 'Analytics is now allowed.';
const S151_3 = 'Analytics is now not allowed. Nothing is sent to Google Analytics from the next page you open.';
const S151_4 = 'Analytics is now not allowed. Nothing is sent to Google Analytics.';
// Moved by S4 W2 final words round (OA-1379, G22 B): the service named for "it".
const S67 = 'The privacy page gives what Plausible says it keeps, and how to object.';
// S4 W2 final words round (OA-1379, G20 A, with G19 A's possessive): after "Don't allow" following an earlier "Allow".
const G20 = "Google Analytics' cookies in this browser for this site were removed.";
const S144 = 'The privacy page names Google Analytics and reports what it says.';
const SETTINGS_ANALYTICS = '/settings?tab=analytics';

// --- Driving ----------------------------------------------------------------------------------------------------------

const mounted: Surface[] = [];
afterEach(() => {
  for (const s of mounted.splice(0)) s.unmount();
  store.clear();
  plausibleCalls.length = 0;
  listeners.length = 0;
  aside = false;
  prompt = false;
  jar.length = 0;
  delete (fakeWindow as Record<string, unknown>)['ga-disable-G-FIXTURE'];
  (globalThis as Record<string, unknown>).__w2dQuery = '';
  (globalThis as Record<string, unknown>).__w2dPath = '/';
});
async function page(site: Mod | null, ...children: unknown[]): Promise<Surface> {
  const s = await mount(h(AnalyticsSiteProvider, { value: site }, h(AnalyticsGate), h(AnalyticsNotice), ...(children as [])));
  mounted.push(s);
  await s.settle();
  return s;
}
/** A later page: this tree gone, a new one from what the browser kept. */
async function nextPage(s: Surface, site: Mod | null): Promise<Surface> {
  mounted.splice(mounted.indexOf(s), 1);
  s.unmount();
  return page(site);
}
const notice = (s: Surface): HostElement | undefined => s.elements().find((el) => el.props['data-analytics-notice'] !== undefined);
const noticeText = (s: Surface): string => { const n = notice(s); return n ? textOf(n) : ''; };
const scripts = (s: Surface): string[] => s.elements().filter((el) => el.type === 'script').map((el) => String(el.props['data-src'] || el.props['data-id']));
const link = (s: Surface, text: string): HostElement[] => s.elements().filter((el) => el.type === 'a' && textOf(el) === text);
const memory = () => JSON.parse(store.get(KEY) ?? 'null');
/** The premise of every click below: the notice, or the tab's control, is on the page. */
const shown = (s: Surface) => assert.ok(notice(s), `no notice on a first visit: ${s.text().slice(0, 200)}`);
const tabShown = (s: Surface) => assert.ok(control(s), `no Analytics tab control: ${s.text().slice(0, 200)}`);

// --- N1, N2, N3, N6: what the notice says, and the tag it holds --------------------------------------------------------

test('N1, N3, NA-2 B (telling), Plausible on a first visit: the notice tells, with S53 and S59 equal, the links S51 and S52; the tag renders', async () => {
  const s = await page(PLAUSIBLE);
  assert.ok(notice(s), `no notice on a first visit: ${s.text().slice(0, 200)}`);
  assert.equal(noticeText(s), `${S145} ${S49} ${S53} ${S59} ${S51} ${S52}`);
  assert.equal(notice(s)!.props['aria-labelledby'] !== undefined, true, 'the notice has no accessible name');
  const [hide, off] = [s.button(S53), s.button(S59)];
  assert.equal(hide.props.className, off.props.className, 'S53 and S59 are not one style');
  assert.deepEqual(link(s, S51).map((a) => a.props.href), [SETTINGS_ANALYTICS], 'N2: S51 does not open the Analytics tab');
  assert.deepEqual(link(s, S52).map((a) => a.props.href), ['/privacy'], 'N2: S52 does not open the privacy page');
  assert.deepEqual(scripts(s), ['https://plausible.io/js/pa-fixture.js', 'plausible-init']);
});

test('N1, N3, N6, NA-2 B (asking), Google Analytics on a first visit: the notice asks, naming the statement\'s holder; no tag before Allow', async () => {
  const s = await page(GA);
  assert.equal(noticeText(s), `${S145} ${S50_GOOGLE} ${S81} ${S54} ${S55} ${S53} ${S132} ${S52}`);
  assert.equal(s.button(S54).props.className, s.button(S55).props.className, 'S54 and S55 are not one style');
  assert.notEqual(s.button(S53).props.className, s.button(S54).props.className, 'S53 is not drawn lighter than the pair');
  assert.deepEqual(link(s, S51).map((a) => a.props.href), [SETTINGS_ANALYTICS], 'N2: S81\'s "Data source settings" does not open the Analytics tab');
  assert.deepEqual(scripts(s), [], 'N6: a Google tag before Allow');
});

test('N6: one click allows; the Google tag renders at once and on the next page; the notice confirms in words (S56, S58, S53, no S132)', async () => {
  const s = await page(GA);
  shown(s);
  await s.click(s.button(S54));
  assert.equal(memory()?.answer, 'allow');
  assert.deepEqual(scripts(s), ['https://www.googletagmanager.com/gtag/js?id=G-FIXTURE', 'ga4-init'], 'no tag after Allow');
  assert.equal(noticeText(s), `${S145} ${S56_GOOGLE} ${S58} ${S53}`);
  assert.deepEqual(link(s, S51).map((a) => a.props.href), [SETTINGS_ANALYTICS], 'S58\'s link');
  const later = await nextPage(s, GA);
  assert.equal(notice(later), undefined, 'N4: an answered notice shows again on the next page');
  assert.deepEqual(scripts(later), ['https://www.googletagmanager.com/gtag/js?id=G-FIXTURE', 'ga4-init'], 'no tag on the next page after Allow');
});

test('N6: one click refuses; no tag on this page or the next, and the switch Google documents is set', async () => {
  const s = await page(GA);
  shown(s);
  await s.click(s.button(S55));
  assert.equal(memory()?.answer, 'deny');
  assert.equal(noticeText(s), `${S145} ${S150} ${S58} ${S53}`);
  assert.deepEqual(scripts(s), []);
  assert.equal(fakeWindow['ga-disable-G-FIXTURE'], true);
  const later = await nextPage(s, GA);
  assert.equal(notice(later), undefined);
  assert.deepEqual(scripts(later), [], 'a Google tag on the next page after Don\'t allow');
});

test('NA-2 B (telling): the off confirms (S60, S58, S53), asks the loaded script for one pageview its transform drops, and the next page loads no tag', async () => {
  const s = await page(PLAUSIBLE);
  shown(s);
  await s.click(s.button(S59));
  assert.equal(memory()?.answer, 'off');
  assert.equal(noticeText(s), `${S145} ${S60} ${S58} ${S53}`);
  assert.deepEqual(plausibleCalls, [['pageview']], 'P4: the flush that keeps the next page silent');
  const later = await nextPage(s, PLAUSIBLE);
  assert.equal(notice(later), undefined);
  assert.deepEqual(scripts(later), [], 'a Plausible tag on the page after the off');
});

// S4 W4 A1 (G24 A): the off sends nothing at the click. The vendor's script (v37, the one this site loads from
// `https://plausible.io/js/<id>.js`) sends the page's `engagement` event when asked for the pageview the transform drops,
// within that same call, through the global `fetch`, to its event endpoint, without passing it through
// `transformRequest` (measured in headless Chrome on W4-A's base: one POST at each off). The stand-in below does what that
// script does at the call: a POST to the endpoint, and an unrelated request beside it.
// WHAT MAKES IT ABLE TO FAIL: the page's own `fetch` records every call it is handed, so an off that lets the endpoint
// POST through it fails; the unrelated request must still reach it, so a stop that answers everything fails; the
// `fetch` after the click must be the page's own, so a wrapper left in place fails; and a stand-in that throws must
// still leave the page's own `fetch` and a stored off, so a throw that skips the restore, or escapes the click, fails.
const PLAUSIBLE_ENDPOINT = 'https://plausible.io/api/event';
for (const { where, throws } of [
  { where: 'the notice', throws: false },
  { where: "Settings' tab", throws: false },
  { where: 'the notice', throws: true },
]) {
  test(`A1, G24 A (${where}${throws ? ', the vendor throws' : ''}): the off answers the vendor's event POST in the page; nothing reaches the page's own fetch but other requests, and the page's fetch is back after`, async () => {
    const reached: string[] = [];
    const answered: number[] = [];
    const pageFetch = async (input: unknown, init?: { method?: string }) => {
      reached.push(`${init?.method ?? 'GET'} ${String(input)}`);
      return new Response(null, { status: 200 });
    };
    const vendorPlausible = (...args: unknown[]) => {
      plausibleCalls.push(args);
      const f = fakeWindow.fetch as (input: string, init?: { method?: string; body?: string }) => Promise<Response>;
      void f(PLAUSIBLE_ENDPOINT, { method: 'POST', body: '{"n":"engagement"}' }).then((r) => answered.push(r.status));
      void f('https://site.fixture.example/fixture-other', { method: 'GET' });
      if (throws) throw new Error('fixture: the vendor threw');
    };
    const priorPlausible = fakeWindow.plausible;
    fakeWindow.fetch = pageFetch;
    fakeWindow.plausible = vendorPlausible;
    try {
      const s = where === 'the notice' ? await page(PLAUSIBLE) : await page(PLAUSIBLE, h(SettingsOverlay, { mount: 'page', initialTab: 'analytics' }));
      if (where === 'the notice') {
        shown(s);
        await s.click(s.button(S59));
      } else {
        assert.ok(s.elements().some((el) => el.props['data-part'] === 'analytics-control'), `no Analytics tab control: ${s.text().slice(0, 200)}`);
        await s.click(s.buttons('Off').find((b) => b.props.className === 'source-toggle')!);
      }
      await s.settle();
      assert.equal(memory()?.answer, 'off', 'premise: the off was stored');
      assert.deepEqual(plausibleCalls, [['pageview']], 'premise: the vendor was asked for one pageview');
      assert.deepEqual(reached, ['GET https://site.fixture.example/fixture-other'], "the vendor's event POST reached the page's own fetch, or another request did not");
      assert.deepEqual(answered, [202], "the vendor's event POST was not answered 202 in the page");
      assert.equal(fakeWindow.fetch, pageFetch, "the page's own fetch is not back after the call");
    } finally {
      fakeWindow.plausible = priorPlausible;
      delete fakeWindow.fetch;
    }
  });
}

// S4 W4 A3: on a Google Analytics site (the asking form), the reader answers in the notice, then gives the other answer
// in Settings' Analytics tab, with the notice's confirmation still on the page. The confirmation follows the stored
// answer, in the ruled words only: S56 after Allow, S150 after Don't allow. Where the notice sits, when it hides and when
// it returns do not change (D1 = B, D2 = B): it is still the one notice, still showing, with S58 and S53.
// WHAT MAKES IT ABLE TO FAIL: both directions are read, each on a notice that showed the first answer's line before the
// change (the premise), so a notice that keeps its own first answer fails, and one fixed to either line fails the other
// direction.
for (const { first, firstLine, then, thenLine } of [
  { first: S54, firstLine: S56_GOOGLE, then: "Don't allow", thenLine: S150 },
  { first: S55, firstLine: S150, then: 'Allow', thenLine: S56_GOOGLE },
]) {
  test(`A3: answered "${first}" in the notice, then "${then}" in Settings' tab, the notice's confirmation follows the stored answer`, async () => {
    const s = await page(GA, h(SettingsOverlay, { mount: 'page', initialTab: 'analytics' }));
    shown(s);
    await s.click(s.button(first));
    assert.equal(noticeText(s), `${S145} ${firstLine} ${S58} ${S53}`, 'premise: the first confirmation shows');
    await s.click(s.buttons(then).find((b) => b.props.className === 'source-toggle')!);
    await s.settle();
    assert.equal(memory()?.answer, then === 'Allow' ? 'allow' : 'deny', 'premise: Settings stored the other answer');
    assert.equal(noticeText(s), `${S145} ${thenLine} ${S58} ${S53}`, 'the notice still confirms the first answer');
  });
}

test('N3: with no analytics configured there is no notice and no tag', async () => {
  const s = await page(null);
  assert.equal(notice(s), undefined);
  assert.deepEqual(scripts(s), []);
  assert.equal(s.text(), '');
});

// --- N4, ND-X-2 A, ND-M-2 B: what removes it, and what is kept ------------------------------------------------------------

test('N4, ND-X-2 A: S53 hides it; the browser keeps the hide under civicaitools.analyticsNotice, so the next page shows none; hiding the telling form leaves analytics on', async () => {
  const s = await page(PLAUSIBLE);
  shown(s);
  await s.click(s.button(S53));
  assert.equal(notice(s), undefined, 'still shown after S53');
  assert.equal(memory()?.hidden, true);
  assert.equal(memory()?.service, 'plausible');
  const later = await nextPage(s, PLAUSIBLE);
  assert.equal(notice(later), undefined, 'shown again on the next page');
  assert.deepEqual(scripts(later), ['https://plausible.io/js/pa-fixture.js', 'plausible-init'], 'hiding turned analytics off');
});

test('N4, ND-X-2 A: hiding the asking form leaves the question unanswered: no tag, and the Analytics tab says so (S152)', async () => {
  const s = await page(GA, h(SettingsOverlay, { mount: 'page', initialTab: 'analytics' }));
  shown(s);
  await s.click(s.button(S53));
  assert.equal(notice(s), undefined);
  assert.deepEqual(scripts(s), []);
  assert.ok(s.text().includes(S152), `S152 missing: ${s.text().slice(-400)}`);
});

test('N4, ND-X-2 A: nothing but S53 or an answer removes it: no Escape, outside-click or blur handler, and ten minutes of timers', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  try {
    const s = await page(GA);
    shown(s);
    const n = notice(s)!;
    for (const handler of ['onKeyDown', 'onKeyUp', 'onBlur', 'onMouseLeave', 'onClick', 'onPointerDown']) assert.equal(n.props[handler], undefined, `the notice handles ${handler}`);
    const dismissing = listeners.filter((l) => ['keydown', 'keyup', 'click', 'mousedown', 'pointerdown', 'focusout', 'blur'].includes(l.type));
    assert.deepEqual(dismissing, [], 'a listener that could dismiss it');
    mock.timers.tick(10 * 60 * 1000);
    await s.settle();
    assert.equal(noticeText(s).startsWith(`${S145} ${S50_GOOGLE}`), true, 'gone after ten minutes');
  } finally {
    mock.timers.reset();
  }
});

// --- NB-2 C and ND-2 A condition 4: it steps aside, and returns only if unanswered -----------------------------------

test('NB-2 C: hidden from the moment the first-consent card shows; back when the card is answered, still unanswered', async () => {
  const s = await page(PLAUSIBLE);
  aside = true;
  pageChanged();
  await s.settle();
  assert.equal(notice(s)?.props.hidden, true, 'shown beside the first-consent card');
  aside = false;
  pageChanged();
  await s.settle();
  assert.equal(notice(s)?.props.hidden, false, 'not back after the card');
});

test('NB-2 C: a notice hidden before the card stays gone after it', async () => {
  const s = await page(PLAUSIBLE);
  shown(s);
  await s.click(s.button(S53));
  aside = true;
  pageChanged();
  await s.settle();
  aside = false;
  pageChanged();
  await s.settle();
  assert.equal(notice(s), undefined, 'a hidden notice came back with the card');
});

// Fix round 1: measured in headless Chrome at 1,280 by 800, both forms, a notice answered on the page came back after
// the card with its confirmation. The answer is stored, so the notice is no longer unanswered (NB-2 C: it returns "if
// the notice is still unanswered").
for (const { form, site, answerWith, confirmation } of [
  { form: 'telling', site: () => PLAUSIBLE, answerWith: S59, confirmation: S60 },
  { form: 'asking', site: () => GA, answerWith: S54, confirmation: S56_GOOGLE },
]) {
  test(`NB-2 C (${form}): a notice answered on the page, showing its confirmation, stays gone after the card`, async () => {
    const s = await page(site());
    shown(s);
    await s.click(s.button(answerWith));
    assert.ok(noticeText(s).includes(confirmation), `premise: the confirmation shows: ${noticeText(s)}`);
    aside = true;
    pageChanged();
    await s.settle();
    assert.ok(notice(s) === undefined || notice(s)!.props.hidden === true, 'shown beside the first-consent card');
    aside = false;
    pageChanged();
    await s.settle();
    assert.equal(notice(s), undefined, `an answered notice came back after the card: ${noticeText(s)}`);
  });
}

// D2 = B (the owner's ruling on the notice placement memo, OA-1363): a confirmation showing when a pause prompt appears
// does not come back after the prompt is answered, as after the first-consent card. Measured coming back in headless
// Chrome on W2's head (both forms, 1,280 by 800 and 390 by 844). An unanswered notice still returns (condition 4).
// WHAT MAKES IT ABLE TO FAIL: the prompt here is its own element (`[data-part="consent-pause-prompt"]`, matched only by
// STEP_ASIDE_SELECTOR, never by the card's selector), so a reset tied to the card alone leaves the answered notice
// coming back; and a reset that ends every notice at a prompt fails the unanswered case.
for (const { form, site, answerWith, confirmation } of [
  { form: 'telling', site: () => PLAUSIBLE, answerWith: S59, confirmation: S60 },
  { form: 'asking', site: () => GA, answerWith: S55, confirmation: S150 },
]) {
  test(`D2 = B (${form}): a notice answered on the page, showing its confirmation, stays gone after a pause prompt`, async () => {
    const s = await page(site());
    shown(s);
    await s.click(s.button(answerWith));
    assert.ok(noticeText(s).includes(confirmation), `premise: the confirmation shows: ${noticeText(s)}`);
    prompt = true;
    pageChanged();
    await s.settle();
    assert.ok(notice(s) === undefined || notice(s)!.props.hidden === true, 'shown beside the pause prompt');
    prompt = false;
    pageChanged();
    await s.settle();
    assert.equal(notice(s), undefined, `an answered notice came back after the pause prompt: ${noticeText(s)}`);
  });
}

test('ND-2 A condition 4, D2 = B: an unanswered notice steps aside for the pause prompt and returns after it', async () => {
  const s = await page(PLAUSIBLE);
  shown(s);
  prompt = true;
  pageChanged();
  await s.settle();
  assert.equal(notice(s)?.props.hidden, true, 'shown beside the pause prompt');
  prompt = false;
  pageChanged();
  await s.settle();
  assert.equal(notice(s)?.props.hidden, false, 'an unanswered notice did not return after the pause prompt');
  assert.equal(noticeText(s), `${S145} ${S49} ${S53} ${S59} ${S51} ${S52}`, 'what returned is not the unanswered notice');
});

// --- NC-W B: Settings' Analytics tab ---------------------------------------------------------------------------------------

const tabs = (s: Surface) => s.elements().filter((el) => el.props.role === 'tab').map((el) => ({ label: textOf(el), selected: el.props['aria-selected'] === true }));
const control = (s: Surface): HostElement | undefined => s.elements().find((el) => el.props['data-part'] === 'analytics-control');
const pressedOf = (s: Surface) => s.elements().filter((el) => el.type === 'button' && el.props.className === 'source-toggle' && control(s) && textOf(control(s)!).includes(textOf(el))).map((el) => [textOf(el), el.props['aria-pressed']]);

test('NC-W B, P1: the tabs read Data sources, Analytics, About these settings; a direct open on the tab selects it', async () => {
  const s = await page(PLAUSIBLE, h(SettingsOverlay, { mount: 'page', initialTab: 'analytics' }));
  assert.deepEqual(tabs(s), [{ label: 'Data sources', selected: false }, { label: S75, selected: true }, { label: 'About these settings', selected: false }]);
});

test('NC-W B (telling): S66, S49, S133[1], S140[2], the control S143[2] named S153 with On pressed, then S67; Off gives S73, On gives S74', async () => {
  const s = await page(PLAUSIBLE, h(SettingsOverlay, { mount: 'page', initialTab: 'analytics' }));
  const tab = s.elements().find((el) => el.props['data-part'] === 'analytics-tab');
  assert.ok(tab, 'no Analytics tab content');
  assert.equal(textOf(tab!), `${S66} ${S49} ${S133.plausible} ${S140.plausible} On Off ${S67}`);
  assert.equal(control(s)!.props['aria-label'], S153);
  assert.deepEqual(pressedOf(s), [['On', true], ['Off', false]]);
  await s.click(s.buttons('Off').find((b) => b.props.className === 'source-toggle')!);
  assert.ok(s.text().includes(S73), 'S73 after Off');
  assert.equal(memory()?.answer, 'off');
  assert.equal(notice(s), undefined, 'N4: the notice still shows after an answer given in Settings');
  await s.click(s.buttons('On').find((b) => b.props.className === 'source-toggle')!);
  assert.ok(s.text().includes(S74), 'S74 after On');
});

test('NC-W B (asking), N6: S66, S68, S133[2], S140, the control S143[1] named S69, S152 unanswered; Allow gives S70, then Don\'t allow S151[3]', async () => {
  const s = await page(GA, h(SettingsOverlay, { mount: 'page', initialTab: 'analytics' }));
  const tab = s.elements().find((el) => el.props['data-part'] === 'analytics-tab');
  assert.equal(textOf(tab!), `${S66} ${S68_GOOGLE} ${S133.google} ${S140.google} Allow Don't allow ${S152} ${S144}`);
  assert.equal(control(s)!.props['aria-label'], S69);
  assert.deepEqual(pressedOf(s), [['Allow', false], ["Don't allow", false]]);
  await s.click(s.buttons('Allow').find((b) => b.props.className === 'source-toggle')!);
  assert.ok(s.text().includes(S70));
  assert.deepEqual(scripts(s), ['https://www.googletagmanager.com/gtag/js?id=G-FIXTURE', 'ga4-init'], 'N6: Settings\' Allow does not render the tag');
  await s.click(s.buttons("Don't allow").find((b) => b.props.className === 'source-toggle')!);
  assert.ok(s.text().includes(S151_3), 'S151[3] after an Allow');
  assert.deepEqual(scripts(s), []);
});

test('NC-W B (asking): Don\'t allow from a reader who never allowed gives S151[4]', async () => {
  const s = await page(GA, h(SettingsOverlay, { mount: 'page', initialTab: 'analytics' }));
  tabShown(s);
  await s.click(s.buttons("Don't allow").find((b) => b.props.className === 'source-toggle')!);
  assert.ok(s.text().includes(S151_4), `S151[4]: ${s.text().slice(-300)}`);
});

// S4 W2 final words round (OA-1379, G20 A): after "Don't allow" following an earlier "Allow" (S151[3], where R6 expires
// the `_ga` cookies), the tab says Google Analytics' cookies were removed. WHAT MAKES IT ABLE TO FAIL: the status line is
// read whole, so a sentence missing, misplaced or shown after a first "Don't allow" (S151[4]) or on Plausible's "Off"
// (S73) fails; and the cookies are read from the jar, so the sentence is shown only where they were removed.
const statusOf = (s: Surface): string | undefined => {
  const el = s.elements().find((e) => e.props['data-part'] === 'analytics-status');
  return el ? textOf(el) : undefined;
};
test('G20 A: Don\'t allow after an earlier Allow reads S151[3], then Google Analytics\' cookies were removed', async () => {
  const s = await page(GA, h(SettingsOverlay, { mount: 'page', initialTab: 'analytics' }));
  tabShown(s);
  await s.click(s.buttons('Allow').find((b) => b.props.className === 'source-toggle')!);
  assert.equal(statusOf(s), S70, 'premise: Allow first');
  plantCookies();
  await s.click(s.buttons("Don't allow").find((b) => b.props.className === 'source-toggle')!);
  googleCookiesGone('premise: after Don\'t allow');
  assert.equal(statusOf(s), `${S151_3} ${G20}`);
});

test('G20 A: no cookie sentence after a first Don\'t allow, nor after Plausible\'s Off', async () => {
  const ga = await page(GA, h(SettingsOverlay, { mount: 'page', initialTab: 'analytics' }));
  tabShown(ga);
  await ga.click(ga.buttons("Don't allow").find((b) => b.props.className === 'source-toggle')!);
  assert.equal(statusOf(ga), S151_4, 'a first Don\'t allow');
  assert.ok(!ga.text().includes('were removed'), `a cookie sentence after a first Don't allow: ${ga.text().slice(-300)}`);
  mounted.splice(mounted.indexOf(ga), 1);
  ga.unmount();
  store.clear();
  const pl = await page(PLAUSIBLE, h(SettingsOverlay, { mount: 'page', initialTab: 'analytics' }));
  tabShown(pl);
  await pl.click(pl.buttons('Off').find((b) => b.props.className === 'source-toggle')!);
  assert.equal(statusOf(pl), S73, 'Plausible\'s Off');
  assert.ok(!pl.text().includes('were removed'), `a cookie sentence on Plausible: ${pl.text().slice(-300)}`);
});

// S4 W2 final words round (OA-1379, G18 B): the four sentences take the statement's service, not its holder. On a
// Plausible site the two are one name, so its rendered words do not change; on a Google Analytics site they differ, so
// the Google forms above (S50, S56, S68, S140) fail if a sentence still takes the holder.
test('G18 B: on a Plausible site holder and service are both "Plausible", so its tab reads as before; Google\'s two names differ', async () => {
  assert.equal(PLAUSIBLE?.name, 'Plausible');
  assert.equal(PLAUSIBLE?.holder, 'Plausible');
  assert.equal(GA?.name, 'Google Analytics');
  assert.equal(GA?.holder, 'Google', 'premise: the Google case can tell the service from the holder');
  const s = await page(PLAUSIBLE, h(SettingsOverlay, { mount: 'page', initialTab: 'analytics' }));
  const tab = s.elements().find((el) => el.props['data-part'] === 'analytics-tab');
  assert.ok(tab, 'no Analytics tab content');
  assert.ok(textOf(tab!).includes(S140.plausible), `S140 (Plausible) moved: ${textOf(tab!)}`);
  assert.ok(textOf(tab!).startsWith(`${S66} ${S49} `), `S49 (Plausible) moved: ${textOf(tab!)}`);
});

// --- R6: Don't allow also expires Google Analytics' own cookies --------------------------------------------------------

const GOOGLE_COOKIE = /^_ga(_.+)?@/;
/** What Google's tag leaves (on the parent domain, as measured, and on the host), and two cookies that are not its. */
function plantCookies(): void {
  for (const line of [
    '_ga=GA1.1.fixture; Domain=fixture.example; Path=/; Max-Age=34560000',
    '_ga_FIXTURE=GS2.1.fixture; Domain=fixture.example; Path=/; Max-Age=34560000',
    '_ga=GA1.1.fixture-host; Path=/',
    '_ga_FIXTURE=GS2.1.fixture-host; Domain=site.fixture.example; Path=/',
    'fixture_pref=kept; Path=/',
    'fixture_site=kept; Domain=fixture.example; Path=/',
  ]) (globalThis as unknown as { document: { cookie: string } }).document.cookie = line;
  assert.deepEqual(jarNames(), ['_ga@.fixture.example', '_ga@site.fixture.example', '_ga_FIXTURE@.fixture.example', '_ga_FIXTURE@.site.fixture.example', 'fixture_pref@site.fixture.example', 'fixture_site@.fixture.example'], 'the plant did not land');
}
const cookieNow = () => (globalThis as unknown as { document: { cookie: string } }).document.cookie;
function googleCookiesGone(when: string): void {
  assert.deepEqual(jarNames().filter((n) => GOOGLE_COOKIE.test(n)), [], `${when}: Google Analytics' cookies are still in the jar`);
  assert.doesNotMatch(cookieNow(), /(^|; )_ga(_[^=]*)?=/, `${when}: document.cookie still holds _ga or _ga_<container>`);
  assert.deepEqual(jarNames().filter((n) => !GOOGLE_COOKIE.test(n)), ['fixture_pref@site.fixture.example', 'fixture_site@.fixture.example'], `${when}: a cookie that is not Google's was removed`);
}

test('R6: after Allow in the notice, then Don\'t allow in Settings, document.cookie holds no _ga and no _ga_<container>, on this host or its parent; the others stay', async () => {
  const s = await page(GA, h(SettingsOverlay, { mount: 'page', initialTab: 'analytics' }));
  shown(s);
  await s.click(s.button(S54));
  assert.equal(memory()?.answer, 'allow');
  plantCookies();
  await s.click(s.buttons("Don't allow").find((b) => b.props.className === 'source-toggle')!);
  assert.equal(memory()?.answer, 'deny');
  googleCookiesGone("Settings' Don't allow");
  assert.equal(fakeWindow['ga-disable-G-FIXTURE'], true, 'ga-disable is no longer set');
});

test('R6: Don\'t allow from the notice expires them too, including those another host of the site left on the shared parent domain', async () => {
  const s = await page(GA);
  shown(s);
  plantCookies();
  await s.click(s.button(S55));
  assert.equal(memory()?.answer, 'deny');
  googleCookiesGone("the notice's Don't allow");
});

test('R6: Allow, and Plausible\'s off, leave every cookie as it was', async () => {
  const g = await page(GA);
  shown(g);
  plantCookies();
  await g.click(g.button(S54));
  assert.equal(memory()?.answer, 'allow');
  assert.equal(jarNames().length, 6, `Allow removed a cookie: ${jarNames().join(', ')}`);
  jar.length = 0;
  store.clear();
  const q = await nextPage(g, PLAUSIBLE);
  shown(q);
  plantCookies();
  await q.click(q.button(S59));
  assert.equal(memory()?.answer, 'off');
  assert.equal(jarNames().length, 6, `Plausible's off removed a cookie: ${jarNames().join(', ')}`);
});

test('NC-W B: on a site with no analytics there is no Analytics tab, and ?tab=analytics opens Data sources', async () => {
  const s = await page(null, h(SettingsOverlay, { mount: 'page', initialTab: 'analytics' }));
  assert.deepEqual(tabs(s), [{ label: 'Data sources', selected: true }, { label: 'About these settings', selected: false }]);
});

// --- N2: the routes that open the tab ----------------------------------------------------------------------------------

test('N2, a direct load: /settings?tab=analytics hands the overlay the Analytics tab', async () => {
  const element = (await SettingsPage({ searchParams: Promise.resolve({ tab: 'analytics' }) })) as { props: Record<string, unknown> };
  assert.equal(element.props.initialTab, 'analytics');
  const plain = (await SettingsPage({ searchParams: Promise.resolve({}) })) as { props: Record<string, unknown> };
  assert.equal(plain.props.initialTab, undefined, '/settings alone opens a tab other than the default');
});

test('N2, a client-side navigation: the intercepted overlay opens on the Analytics tab from the router\'s query', async () => {
  (globalThis as Record<string, unknown>).__w2dPath = '/settings';
  (globalThis as Record<string, unknown>).__w2dQuery = 'tab=analytics';
  const s = await page(PLAUSIBLE, h(InterceptedSettings));
  assert.deepEqual(tabs(s).find((t) => t.selected)?.label, S75);
});

// --- N1, in the layout -----------------------------------------------------------------------------------------------------

test('N1, NA-2 B: the root layout renders the gate and the notice on every page, the notice directly above <main>, and no tag of its own', () => {
  const layout = fs.readFileSync(path.join(SRC, 'app', 'layout.tsx'), 'utf8');
  assert.match(layout, /<AnalyticsNotice \/>\s*<main>\{children\}<\/main>/, 'the notice is not directly above <main>');
  assert.match(layout, /<AnalyticsGate \/>/, 'no tag gate');
  assert.doesNotMatch(layout, /<AnalyticsTags /, 'the layout still renders the tag itself, before any answer');
  assert.match(layout, /<AnalyticsSiteProvider value=\{ANALYTICS_SITE\}>/, 'the site is not handed to the client');
});
