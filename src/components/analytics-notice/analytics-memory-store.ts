'use client';

/**
 * The analytics notice's memory in this browser (S4 W2d, npstorey/civic-ai-tools#335): one value under
 * `ANALYTICS_NOTICE_KEY` in `localStorage`, read and written here only, by the notice, the Analytics tab and the tag
 * gate, so an answer given in one is the others' too. A write here notifies every reader on the page; another tab's
 * write arrives as a `storage` event. The rules (what is kept, six months, which form) are `src/lib/analytics-notice.ts`.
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

/** The memory as `service` reads it now. */
export function currentAnalyticsMemory(service: AnalyticsService): AnalyticsMemory | null {
  return readAnalyticsMemory(readAnalyticsRaw(), service, Date.now());
}

/** Store a change (hidden, or an answer), keeping what was there, stamped now. */
export function writeAnalyticsMemory(service: AnalyticsService, change: { hidden?: true; answer?: AnalyticsAnswer }): void {
  const next = nextAnalyticsMemory(currentAnalyticsMemory(service), service, Date.now(), change);
  try {
    storage()?.setItem(ANALYTICS_NOTICE_KEY, JSON.stringify(next));
  } catch {
    /* refused: nothing kept */
  }
  notify();
}

const UNKNOWN = '\u0000unknown';
const serverSnapshot = () => UNKNOWN;
const clientSnapshot = () => readAnalyticsRaw() ?? '';

/**
 * The memory for `service`, read after hydration: `undefined` while it cannot be known (the server's render and the
 * hydrating one, so neither the notice nor a tag renders before the browser's storage is read), else the memory or
 * `null` for none.
 */
export function useAnalyticsMemory(service: AnalyticsService | null): AnalyticsMemory | null | undefined {
  const raw = useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot);
  if (raw === UNKNOWN || service === null) return undefined;
  return memoryNow(raw === '' ? null : raw, service);
}

/** The stored text read as `service` reads it at this moment (six months counted to now). */
function memoryNow(raw: string | null, service: AnalyticsService): AnalyticsMemory | null {
  return readAnalyticsMemory(raw, service, Date.now());
}

// --- What the vendors' own scripts read (NA-2 B) ---------------------------------------------------------------------

interface AnalyticsWindow {
  __civicaitoolsAnalyticsOff?: () => boolean;
  plausible?: ((...args: unknown[]) => void) & { q?: unknown[] };
  [gaDisable: `ga-disable-${string}`]: boolean | undefined;
}

/**
 * Plausible's `transformRequest` (the snippet in `src/lib/analytics.tsx`) asks this before every event: while the
 * reader's answer is "off", the vendor's script sends nothing (`!(L=o.transformRequest(L))` drops the event). Set as
 * this module loads, before any tag's init runs.
 */
if (typeof window !== 'undefined') {
  (window as unknown as AnalyticsWindow).__civicaitoolsAnalyticsOff = () => currentAnalyticsMemory('plausible')?.answer === 'off';
}

/**
 * After an off on a page whose Plausible script already loaded: one pageview asked of the vendor's script, which the
 * transform drops. The script then marks the page ignored and sends no later `engagement` event, so nothing reaches
 * plausible.io from the next page (measured at W2d's G0: without it, the first client-side navigation sent one). The
 * one `engagement` the script sends at this call describes the page the reader is on.
 */
export function flushPlausibleAfterOff(): void {
  const w = typeof window === 'undefined' ? null : (window as unknown as AnalyticsWindow);
  try {
    w?.plausible?.('pageview');
  } catch {
    /* the vendor's script is not there: nothing to flush */
  }
}

/** Google's documented switch: while set, its tag on this page sends nothing for that measurement id. */
export function setGoogleAnalyticsDisabled(id: string, disabled: boolean): void {
  if (typeof window === 'undefined') return;
  (window as unknown as AnalyticsWindow)[`ga-disable-${id}`] = disabled;
}
