'use client';

/**
 * The analytics notice's memory in this browser (S4 W2d, npstorey/civic-ai-tools#335): one value under
 * `ANALYTICS_NOTICE_KEY` in `localStorage`, read and written here only, by the notice, the Analytics tab and the tag
 * gate, so an answer given in one is the others' too. A write here notifies every reader on the page; another tab's
 * write arrives as a `storage` event. What a change of answer does to the tags on the page runs in one subscriber,
 * `watchAnalyticsAnswer`, for either. The rules (what is kept, six months, which form) are `src/lib/analytics-notice.ts`.
 *
 * Storage refused (a private window, a blocked site) reads as nothing stored, and a write is dropped: the notice then
 * shows on every page and the asking form's tag never renders, which is the safe side.
 *
 * NOT THE CONSENT BUS. Nothing here subscribes to `useSourceConsent`: a root-layout subscriber would keep the consent
 * snapshot alive across pages, which that store's lifecycle relies on not happening.
 */
import { useSyncExternalStore } from 'react';
import type { AnalyticsService } from '@/lib/analytics-config';
import {
  ANALYTICS_NOTICE_KEY,
  nextAnalyticsMemory,
  readAnalyticsMemory,
  type AnalyticsAnswer,
  type AnalyticsMemory,
  type AnalyticsNoticeForm,
} from '@/lib/analytics-notice';

const listeners = new Set<() => void>();
let storageListening = false;

function storage(): Storage | null {
  try {
    const s = (globalThis as { localStorage?: Storage }).localStorage;
    return s ?? null;
  } catch {
    return null;
  }
}

/** The stored text, or `null`. */
export function readAnalyticsRaw(): string | null {
  try {
    return storage()?.getItem(ANALYTICS_NOTICE_KEY) ?? null;
  } catch {
    return null;
  }
}

function notify(): void {
  for (const listener of listeners) listener();
}

function onStorage(event: { key?: string | null }): void {
  if (event.key === null || event.key === undefined || event.key === ANALYTICS_NOTICE_KEY) notify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const w = globalThis as { addEventListener?: (type: string, fn: (e: { key?: string | null }) => void) => void };
  if (!storageListening && typeof w.addEventListener === 'function') {
    storageListening = true;
    w.addEventListener('storage', onStorage);
  }
  return () => {
    listeners.delete(listener);
  };
}

/** The memory as `service` reads it now, under the site's `form` (S4 W4-B, M-B); without `form`, whatever form it was written under. */
export function currentAnalyticsMemory(service: AnalyticsService, form?: AnalyticsNoticeForm): AnalyticsMemory | null {
  return readAnalyticsMemory(readAnalyticsRaw(), service, Date.now(), form);
}

/**
 * Store a change (hidden, or an answer), keeping what was there under the site's `form`, stamped now, the form recorded
 * (M-B). A Don't allow for Google Analytics, from the notice or from Settings, also expires that service's own cookies
 * here (R6), so both callers get it once.
 */
export function writeAnalyticsMemory(service: AnalyticsService, form: AnalyticsNoticeForm, change: { hidden?: true; answer?: AnalyticsAnswer }): void {
  const next = nextAnalyticsMemory(currentAnalyticsMemory(service, form), service, Date.now(), change, form);
  try {
    storage()?.setItem(ANALYTICS_NOTICE_KEY, JSON.stringify(next));
  } catch {
    /* refused: nothing kept */
  }
  if (service === 'google-analytics' && change.answer === 'deny') expireGoogleAnalyticsCookies();
  notify();
}

// --- Google Analytics' own cookies (R6) ------------------------------------------------------------------------------

/**
 * The names Google's tag sets: `_ga`, and `_ga_<container>`, the measurement id without its `G-` (measured at W2d R6 on
 * the vendor's own gtag.js: `_ga` and `_ga_FIXTURE` for `G-FIXTURE`, path `/`, not HttpOnly).
 */
const GOOGLE_ANALYTICS_COOKIE = /^_ga(_.+)?$/;

/**
 * The `Domain` values a cookie this page can read may carry: this host and each parent of it, the last label (a
 * top-level name) left out. Google's tag sets its cookies on the highest of these the browser accepts
 * (`cookie_domain: 'auto'`), so on `app.civicaitools.org` they sit on `civicaitools.org`. A parent that is a public
 * suffix (`co.uk`, `vercel.app`) is not left out here: the browser ignores a cookie write naming one (RFC 6265 5.3,
 * step 5), so that write changes nothing. An address with no names (an IP literal) has no parents.
 */
export function cookieDomainsFor(host: string): string[] {
  if (host === '' || host.includes(':') || /^[\d.]+$/.test(host)) return [];
  const labels = host.toLowerCase().split('.');
  const out: string[] = [];
  for (let i = 0; i < labels.length - 1; i += 1) out.push(labels.slice(i).join('.'));
  return out;
}

/**
 * Expire every `_ga` and `_ga_<container>` cookie this page can read: once with no `Domain` (a host-only cookie) and
 * once with each of `cookieDomainsFor`, path `/`. They are the site's own first-party cookies, so the page can. Other
 * cookies are not touched. `ga-disable-<id>` (set by the callers) keeps the tag already on this page from writing
 * them again.
 */
export function expireGoogleAnalyticsCookies(): void {
  const doc = (globalThis as { document?: { cookie?: string } }).document;
  if (doc === undefined) return;
  let names: string[];
  try {
    names = String(doc.cookie ?? '')
      .split(';')
      .map((part) => part.split('=')[0].trim())
      .filter((name) => GOOGLE_ANALYTICS_COOKIE.test(name));
  } catch {
    return;
  }
  if (names.length === 0) return;
  const host = (typeof window === 'undefined' ? undefined : window.location?.hostname) ?? '';
  const domains = [null, ...cookieDomainsFor(host)];
  for (const name of new Set(names)) {
    for (const domain of domains) {
      try {
        doc.cookie = `${name}=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/${domain === null ? '' : `; Domain=${domain}`}`;
      } catch {
        /* refused: nothing to expire */
      }
    }
  }
}

const UNKNOWN = '\u0000unknown';
const serverSnapshot = () => UNKNOWN;
const clientSnapshot = () => readAnalyticsRaw() ?? '';

/**
 * The memory for the site's service, read after hydration under the site's form (M-B): `undefined` while it cannot be
 * known (the server's render and the hydrating one, so neither the notice nor a tag renders before the browser's
 * storage is read), else the memory or `null` for none.
 */
export function useAnalyticsMemory(site: { service: AnalyticsService; form: AnalyticsNoticeForm } | null): AnalyticsMemory | null | undefined {
  const raw = useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot);
  if (raw === UNKNOWN || site === null) return undefined;
  return memoryNow(raw === '' ? null : raw, site.service, site.form);
}

/** The stored text read as `service` reads it under `form` at this moment (six months counted to now). */
function memoryNow(raw: string | null, service: AnalyticsService, form: AnalyticsNoticeForm): AnalyticsMemory | null {
  return readAnalyticsMemory(raw, service, Date.now(), form);
}

// --- What the vendors' own scripts read (NA-2 B) ---------------------------------------------------------------------

interface AnalyticsWindow {
  __civicaitoolsAnalyticsOff?: () => boolean;
  plausible?: ((...args: unknown[]) => void) & { q?: unknown[] };
  fetch?: (input: unknown, init?: { method?: string }) => Promise<Response>;
  [gaDisable: `ga-disable-${string}`]: boolean | undefined;
}

/**
 * The vendor's event endpoint: the script this site loads (`https://plausible.io/js/<id>.js`, `src/lib/analytics.tsx`)
 * POSTs every event here through the global `fetch` (`o.endpoint`, which the initializer there does not set; measured
 * on the v37 script for this site saved at S4 W2d's G0, and the same constant typedstandards' copy of v37 carries).
 */
export const PLAUSIBLE_EVENT_ENDPOINT = 'https://plausible.io/api/event';

/**
 * Plausible's `transformRequest` (the snippet in `src/lib/analytics.tsx`) asks this before every event: while the
 * reader's answer is "off" (the telling form) or "Don't allow" (the asking form; S4 W4-B, the deny fix inside K1 = B),
 * the vendor's script sends nothing (`!(L=o.transformRequest(L))` drops the event). It reads the stored answer under
 * any form: a refusal stored under either drops. Set as this module loads, before any tag's init runs.
 */
if (typeof window !== 'undefined') {
  (window as unknown as AnalyticsWindow).__civicaitoolsAnalyticsOff = () => {
    const answer = currentAnalyticsMemory('plausible')?.answer;
    return answer === 'off' || answer === 'deny';
  };
}

/**
 * Whether an answer stops Plausible's loaded script: an off (telling), or a Don't allow on Plausible (asking; S4 W4-B).
 * Google Analytics' Don't allow keeps its own path (`setGoogleAnalyticsDisabled`, R6), unchanged.
 */
export function stopsPlausible(service: AnalyticsService, answer: AnalyticsAnswer): boolean {
  return answer === 'off' || (answer === 'deny' && service === 'plausible');
}

/**
 * After an off or a Don't allow on a page whose Plausible script already loaded: one pageview asked of the vendor's script, which the
 * transform drops. The script then marks the page ignored and sends no later `engagement` event, so nothing reaches
 * plausible.io from the next page (measured at W2d's G0: without it, the first client-side navigation sent one).
 *
 * THE STOP (S4 W4 A1, G24 A; ported from typedstandards `60b941a`). Asked for that pageview, the script first sends the
 * page's `engagement` so far, within the same call, through the global `fetch`, and not through `transformRequest`, so
 * the transform cannot drop it (measured in headless Chrome: one POST at each off, from the notice and from Settings).
 * While this one call runs, `fetch` answers a POST to `PLAUSIBLE_EVENT_ENDPOINT` with a 202 here, without sending it, and
 * hands every other request to the page's own `fetch`, which is put back when the call returns or throws. No other
 * script runs during the call, so no other request is answered here. Before the vendor's script has loaded,
 * `plausible` is the vendor's queue: the pageview waits there and the transform drops it when the script loads.
 */
export function flushPlausibleAfterOff(): void {
  const w = typeof window === 'undefined' ? null : (window as unknown as AnalyticsWindow);
  const plausible = w?.plausible;
  if (w === null || typeof plausible !== 'function') return;
  const pageFetch = w.fetch;
  if (typeof pageFetch === 'function') {
    w.fetch = function stopVendorEvent(this: unknown, ...args: [unknown, { method?: string }?]) {
      const [input, init] = args;
      if (input === PLAUSIBLE_EVENT_ENDPOINT && init?.method === 'POST') return Promise.resolve(new Response(null, { status: 202 }));
      return pageFetch.apply(this, args);
    };
  }
  try {
    plausible.call(w, 'pageview');
  } catch {
    /* the vendor's script threw: nothing more to flush */
  } finally {
    if (typeof pageFetch === 'function') w.fetch = pageFetch;
  }
}

/** Google's documented switch: while set, its tag on this page sends nothing for that measurement id. */
export function setGoogleAnalyticsDisabled(id: string, disabled: boolean): void {
  if (typeof window === 'undefined') return;
  (window as unknown as AnalyticsWindow)[`ga-disable-${id}`] = disabled;
}

// --- One subscriber: what an answer does to the tags on this page (S4, npstorey/civic-ai-tools#335) -----------------

/**
 * What a stored answer does to the tags already on this page: an off, or a Don't allow on Plausible, stops its loaded
 * script (`flushPlausibleAfterOff`); on Google Analytics the switch follows the answer, and a Don't allow also expires
 * its cookies here, so a page whose tag wrote them after another tab removed them holds none.
 */
export function applyAnalyticsAnswer(site: { service: AnalyticsService; id: string }, answer: AnalyticsAnswer): void {
  if (stopsPlausible(site.service, answer)) flushPlausibleAfterOff();
  if (site.service === 'google-analytics') {
    setGoogleAnalyticsDisabled(site.id, answer !== 'allow');
    if (answer === 'deny') expireGoogleAnalyticsCookies();
  }
}

/**
 * A "Don't allow" holds in every open tab of the site: the one subscriber that runs `applyAnalyticsAnswer` wherever the
 * stored answer changes, from the notice, from Settings' Analytics tab, or from another tab (a `storage` event).
 * Subscribed once per page, by the tag gate the root layout renders; it acts on a change only, never on the answer the
 * page loaded with. Returns the unsubscribe.
 */
export function watchAnalyticsAnswer(site: { service: AnalyticsService; id: string; form: AnalyticsNoticeForm }): () => void {
  let last = currentAnalyticsMemory(site.service, site.form)?.answer;
  return subscribe(() => {
    const now = currentAnalyticsMemory(site.service, site.form)?.answer;
    if (now === last) return;
    last = now;
    if (now !== undefined) applyAnalyticsAnswer(site, now);
  });
}
