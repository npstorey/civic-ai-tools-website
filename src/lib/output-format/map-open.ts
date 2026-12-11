/**
 * What a click on "Open this map on …" does in the page (OF4, Sprint OF-1, website #810; criterion 3; shape (i), the
 * seat's 7607899116, ruling 1).
 *
 *   1. At the click, inside the reader's gesture, a blank tab opens and its opener is cut, so the provider's page can
 *      never reach back into this one. A tab opened later, after the server answers, is one a popup blocker refuses
 *      once the wait passes the browser's activation window (Part 1, measured in Chromium).
 *   2. The page posts what the map is (a live run's kept hash, or a record's slug) to the site's own route, never the
 *      map: the server sends the map it holds (`src/app/api/map-send/route.ts`).
 *   3. Opened: the blank tab goes to the provider's link. Anything else: the tab closes, and the outcome comes back for
 *      the line beside the button: `busy` (the provider's limit), `swept` (a run's map the site no longer keeps) or
 *      `failed` (everything else, a wait past the bound included).
 * One click, one post: nothing is sent again without another click.
 *
 * Client-safe: no `node:` module; the window and `fetch` are passed in, so a test drives it without a browser.
 */

import type { MapSendTarget } from './map-part.ts';

/** The route the page posts to. */
export const MAP_SEND_ROUTE = '/api/map-send';
/** The page's own bound on the wait, past the server's bound on the provider (`MAP_SEND_TIMEOUT_MS`, 20 s). */
export const MAP_OPEN_CLIENT_BOUND_MS = 25_000;

export type { MapSendTarget };

/** How a click ended, for the line beside the button. */
export type MapOpenOutcome = 'opened' | 'busy' | 'swept' | 'failed';

/** The part of a browser tab this uses. */
export interface TabLike {
  opener: unknown;
  location: { href: string };
  close(): void;
}

export interface MapOpenDeps {
  open: (url: string, target: string) => TabLike | null;
  fetch: (url: string, init: RequestInit) => Promise<{ status: number; json(): Promise<unknown> }>;
  /** The bound on the wait; the page's default is `MAP_OPEN_CLIENT_BOUND_MS`. */
  boundMs?: number;
}

/** One click: see the header. */
export async function openMapOnProvider(target: MapSendTarget, deps: MapOpenDeps): Promise<MapOpenOutcome> {
  const tab = deps.open('about:blank', '_blank');
  if (tab) {
    try { tab.opener = null; } catch { /* a tab that refuses the write keeps none to cut */ }
  }
  let outcome: MapOpenOutcome = 'failed';
  try {
    const res = await deps.fetch(MAP_SEND_ROUTE, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(target),
      credentials: 'same-origin',
      signal: AbortSignal.timeout(deps.boundMs ?? MAP_OPEN_CLIENT_BOUND_MS),
    });
    const body = (await res.json().catch(() => null)) as { outcome?: unknown; url?: unknown } | null;
    if (res.status === 200 && body?.outcome === 'opened' && typeof body.url === 'string' && body.url.startsWith('https://')) {
      // No tab could be opened at the click (a blocker refused it): a later one would be refused too, so the map the
      // provider made is not opened, and the reader reads the failure line.
      if (!tab) return 'failed';
      tab.location.href = body.url;
      return 'opened';
    }
    outcome = res.status === 429 && body?.outcome === 'busy' ? 'busy' : body?.outcome === 'not-kept' ? 'swept' : 'failed';
  } catch {
    outcome = 'failed';
  }
  try { tab?.close(); } catch { /* already closed */ }
  return outcome;
}
