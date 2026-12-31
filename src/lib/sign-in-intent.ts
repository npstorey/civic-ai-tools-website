// Sign-in intent handoff (app front-door v0.1.0, P4d).
//
// A visitor who clicks "Sign in" on the marketing host is sent to the app
// surface's `/ask` panel (P4c), where — before this module — they had to
// click a second, near-identical button to actually start the flow. The
// second click carries no information; the first one already said what the
// visitor wants. This module carries that INTENT across the host boundary as
// a query parameter, and decides when honoring it is safe.
//
// WHY A PARAMETER AND NOT A REDIRECT STRAIGHT TO THE PROVIDER. The marketing
// host cannot start the flow itself — that is the whole Gate C finding: the
// OAuth state cookie would be written for the wrong host. It also does not
// know which providers this instance configured; only the server rendering
// `/ask` does. So the marketing host says "this visitor wants to sign in"
// and the app surface decides what that means.
//
// WHY THE GATE IS NARROW. Auto-invoking a redirect off-site is only
// defensible when there is exactly one thing it could mean. With two
// providers configured, "sign in" does not name a provider and the visitor
// must choose; with none, there is nothing to invoke; with a session
// already, there is nothing to do. Each of those falls back to rendering the
// panel, which is never wrong — only slower by one click.

/**
 * The query parameter carrying sign-in intent. Declared here rather than at
 * either end so the producer (`host-links.ts`, which builds the href) and
 * the consumer (`/ask`, which reads it) cannot drift apart.
 */
export const SIGN_IN_INTENT_PARAM = 'signin';

/**
 * Read the intent flag out of a Next `searchParams` value, which is
 * `string | string[] | undefined` — a repeated parameter arrives as an
 * array. Only the literal `1` counts: a bare `?signin` or any other value is
 * not the handoff this codebase emits, and guessing at intent is how an
 * auto-redirect becomes a surprise.
 */
export function readSignInIntent(value: string | string[] | undefined): boolean {
  if (Array.isArray(value)) return value.includes('1');
  return value === '1';
}

/** The parameter's other value (#550): show the sign-in panel, and start nothing. `signInPageHref` writes it. */
export const SIGN_IN_PANEL_VALUE = 'panel';

/** Whether the address asks for the sign-in panel: the intent above, or the panel by name. */
export function asksForSignInPanel(value: string | string[] | undefined): boolean {
  if (readSignInIntent(value)) return true;
  return Array.isArray(value) ? value.includes(SIGN_IN_PANEL_VALUE) : value === SIGN_IN_PANEL_VALUE;
}

/**
 * Should the sign-in panel start the flow on its own?
 *
 * All three conditions are required, and each failure mode is a render of
 * the ordinary panel:
 * - `hasIntent` — the visitor clicked a sign-in affordance somewhere. A
 *   direct visit to `/ask` never auto-redirects.
 * - `signedOut` — belt and braces. The page returns the query surface
 *   before the panel for a visitor with a session, so this cannot be false
 *   in practice; encoding it here keeps the gate honest if that ever
 *   changes.
 * - exactly one option — "sign in" is unambiguous only when the instance
 *   offers a single provider.
 */
export function shouldAutoSignIn(opts: {
  hasIntent: boolean;
  signedOut: boolean;
  optionCount: number;
}): boolean {
  return opts.hasIntent && opts.signedOut && opts.optionCount === 1;
}

// A sign-in started on `/ask?source=<id>` returns to `/ask?source=<id>` (UX-2-FIX P2, #790 item 2).
//
// "Ask with this source" lands a signed-out reader on `/ask?source=<id>`, where the page renders the sign-in panel;
// signed in, the same address opens Settings at that source's row (`SourceLanding`). So a sign-in started there keeps
// the source: the panel's `callbackUrl` carries it, and a Header sign-in link clicked there carries it to the panel it
// opens. With no source, or an empty one, nothing changes: the `callbackUrl` is `/ask`, and the link opens the panel as
// before.

/** Where a sign-in on `/ask` returns. Always a same-origin path under `/ask`: the source is URL-encoded into the query. */
export function askCallbackUrl(source: string | string[] | undefined): string {
  const value = Array.isArray(source) ? source[0] : source;
  if (value === undefined || value.trim() === '') return '/ask';
  return `/ask?source=${encodeURIComponent(value)}`;
}

/**
 * A sign-in link's `href` as clicked on `pageHref`: when the page is `/ask` with a non-empty `source` and the link
 * opens `/ask` (the panel, on this host or the app host) without one, the same address with the page's `source` added;
 * otherwise `href` unchanged.
 */
export function carryAskSource(href: string, pageHref: string): string {
  let page: URL;
  let target: URL;
  try {
    page = new URL(pageHref);
    target = new URL(href, page);
  } catch {
    return href;
  }
  const source = page.searchParams.get('source');
  if (page.pathname !== '/ask' || source === null || source.trim() === '') return href;
  if (target.pathname !== '/ask' || target.searchParams.has('source')) return href;
  target.searchParams.set('source', source);
  return target.href;
}

/**
 * A sign-in link clicked on `/ask?source=<id>` carries the source to the panel it opens, so the sign-in that panel
 * starts returns to `/ask?source=<id>` (#790 item 2). The link's `href` is changed as the click is handled, before the
 * browser follows it, so the markup is the same on every page and render; anywhere else it is left as rendered. The
 * header's links use it, and the question form's (#550), which a signed-out reader can have on `/ask`.
 */
export function carrySourceOnClick(event: { currentTarget: { href: string } }): void {
  const anchor = event.currentTarget;
  const next = carryAskSource(anchor.href, window.location.href);
  if (next !== anchor.href) anchor.href = next;
}
