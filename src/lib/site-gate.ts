/**
 * The optional site-wide username and password (#550), for an instance shown
 * before it is open to everyone.
 *
 * Pure decision logic. `src/proxy.ts` applies it to every request before the
 * host-topology routing, and nothing here imports Next.js, so the module runs
 * under `node --test`. `scripts/preflight-env.mjs` cannot import TypeScript and
 * repeats the two setting rules; `scripts/preflight-env-site-gate.test.mjs`
 * holds the two readings equal over the whole table.
 *
 * THE SETTINGS FAIL CLOSED. If either name is present at all, even empty, the
 * gate was asked for, and then both values must be good:
 *
 *   | SITE_GATE_USERNAME        | SITE_GATE_PASSWORD        | the site            |
 *   | not set                   | not set                   | gate off            |
 *   | good                      | good                      | gate on             |
 *   | anything else                                         | misconfigured (503) |
 *
 * A username is good when it is not blank, has no space or line break at either
 * end and holds no `:` (Basic authentication ends the username at the first
 * one). A password is good when it is not blank and has none at either end.
 *
 * WHAT A REQUEST MEETS, in order:
 *
 *   1. Gate off: it passes, as if this module were not there.
 *   2. An open path (`isOpen`): it passes, whatever the settings say, so a
 *      health probe still answers on a site whose settings are incomplete.
 *   3. Misconfigured: refused with 503. No password could work, so none is asked.
 *   4. The right username and password: it passes.
 *   5. One of `OWN_CHECK_ROUTES` with a well-formed Bearer header: it passes to
 *      the route, which checks the token itself.
 *   6. Anything else: refused with 401.
 *
 * Paths are matched exactly and case-sensitively, as received. An open path is
 * also required to be written plainly: a percent escape, a backslash, a doubled
 * slash or a dot segment makes it a checked path.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { PUBLISH_TOKEN_PREFIX, parseBearerHeader } from './bearer-header.ts';

export const GATE_USERNAME_SETTING = 'SITE_GATE_USERNAME';
export const GATE_PASSWORD_SETTING = 'SITE_GATE_PASSWORD';
export const ASK_SIGNED_OUT_SETTING = 'SITE_ASK_SIGNED_OUT';
export const HIDE_COMPARISON_SETTING = 'SITE_HIDE_COMPARISON';

export type GateSettingName = typeof GATE_USERNAME_SETTING | typeof GATE_PASSWORD_SETTING;

export type SiteGate =
  | { state: 'off' }
  | { state: 'on'; username: string; password: string }
  | { state: 'misconfigured'; names: GateSettingName[] };

export type GateDecision =
  | { kind: 'pass'; by: 'off' | 'open' | 'own-check' | 'password' }
  | { kind: 'refuse'; status: 401 | 503 };

export interface GateRequest {
  method: string;
  /** The path as the proxy receives it, not decoded. */
  pathname: string;
  /** The raw `Authorization` header, or null. */
  authorization: string | null;
}

type Env = Record<string, string | undefined>;

/** Not blank, and nothing at either end that trimming would take off. */
function isWhole(raw: string | undefined): raw is string {
  return typeof raw === 'string' && raw !== '' && raw.trim() === raw;
}

/** Read the two gate settings. Takes the env record, so a test passes its own. */
export function readSiteGate(env: Env): SiteGate {
  const username = env[GATE_USERNAME_SETTING];
  const password = env[GATE_PASSWORD_SETTING];
  if (username === undefined && password === undefined) return { state: 'off' };
  const goodUsername = isWhole(username) && !username.includes(':');
  const goodPassword = isWhole(password);
  if (goodUsername && goodPassword) return { state: 'on', username, password };
  const names: GateSettingName[] = [];
  if (!goodUsername) names.push(GATE_USERNAME_SETTING);
  if (!goodPassword) names.push(GATE_PASSWORD_SETTING);
  return { state: 'misconfigured', names };
}

/** Open by their exact path, in every method. */
const OPEN_PATHS: ReadonlySet<string> = new Set(['/health', '/api/health', '/favicon.ico', '/robots.txt']);

/** Open under a prefix: the built code and styles, and the public keys and layouts a record is verified with. */
const OPEN_PREFIXES = ['/_next/static/', '/.well-known/'] as const;

/**
 * Open by method and path: the two device sign-in routes a publisher calls
 * before it holds a token. A token is issued only after a signed-in person
 * approves the code, on a page and a route that are checked.
 */
const OPEN_ROUTES: ReadonlySet<string> = new Set(['POST /api/auth/device/code', 'POST /api/auth/device/token']);

/** A path written plainly: no percent escape, no backslash, no doubled slash, no dot segment. */
function isPlainPath(pathname: string): boolean {
  return !/[%\\]|\/\/|\/\.{1,2}(?:\/|$)/.test(pathname);
}

function isOpen(method: string, pathname: string): boolean {
  if (OPEN_PATHS.has(pathname) || OPEN_ROUTES.has(`${method} ${pathname}`)) return true;
  return OPEN_PREFIXES.some((prefix) => pathname.startsWith(prefix)) && isPlainPath(pathname);
}

/**
 * The routes a program calls with a Bearer header and no password. Each checks
 * the token itself; the gate reads only the header's shape. `[slug]` stands for
 * one plainly written path segment. `src/lib/site-gate-routes.test.ts` walks
 * the route tree, and fails when a listed route is gone or stops checking.
 */
export const OWN_CHECK_ROUTES: readonly { method: string; route: string; token: 'publish' | 'any' }[] = [
  { method: 'POST', route: '/api/records', token: 'publish' },
  { method: 'POST', route: '/api/evidence', token: 'publish' },
  { method: 'POST', route: '/api/records/[slug]/publish', token: 'publish' },
  { method: 'POST', route: '/api/evidence/[slug]/publish', token: 'publish' },
  { method: 'POST', route: '/api/blob/upload-token', token: 'publish' },
  { method: 'GET', route: '/api/cron/blob-gc', token: 'any' },
];

const OWN_CHECKS = OWN_CHECK_ROUTES.map(({ method, route, token }) => ({
  method,
  token,
  path: new RegExp(`^${route.replace('[slug]', '[A-Za-z0-9._~-]+')}$`),
}));

function reachesOwnCheck({ method, pathname, authorization }: GateRequest): boolean {
  const own = OWN_CHECKS.find((entry) => entry.method === method && entry.path.test(pathname));
  if (!own) return false;
  const token = parseBearerHeader(authorization);
  return token !== null && (own.token === 'any' || token.startsWith(PUBLISH_TOKEN_PREFIX));
}

const digest = (value: string | Buffer): Buffer => createHash('sha256').update(value).digest();

/**
 * Whether the header is `Basic` with this username and password. Both values
 * are always compared, as digests, so neither the length nor the first wrong
 * character shows in the time taken.
 */
function hasPassword(authorization: string | null, username: string, password: string): boolean {
  const encoded = authorization?.match(/^Basic +((?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?)$/i)?.[1];
  if (!encoded) return false;
  const pair = Buffer.from(encoded, 'base64');
  const colon = pair.indexOf(':');
  if (colon === -1) return false;
  const sameUsername = timingSafeEqual(digest(pair.subarray(0, colon)), digest(username));
  const samePassword = timingSafeEqual(digest(pair.subarray(colon + 1)), digest(password));
  return sameUsername && samePassword;
}

/** THE decision for one request. See the module comment for the order. */
export function decideSiteGate(request: GateRequest, gate: SiteGate): GateDecision {
  if (gate.state === 'off') return { kind: 'pass', by: 'off' };
  if (isOpen(request.method, request.pathname)) return { kind: 'pass', by: 'open' };
  if (gate.state === 'misconfigured') return { kind: 'refuse', status: 503 };
  if (hasPassword(request.authorization, gate.username, gate.password)) return { kind: 'pass', by: 'password' };
  if (reachesOwnCheck(request)) return { kind: 'pass', by: 'own-check' };
  return { kind: 'refuse', status: 401 };
}

/** What a refused reader sees, by status. */
export const GATE_MESSAGES: Record<401 | 503, string> = {
  401: 'This site asks for a username and password.',
  503: 'This site is not available. Its access settings are incomplete.',
};

/** The browser's prompt. Sent with a 401 only. */
export const GATE_CHALLENGE = 'Basic realm="This site", charset="UTF-8"';

/**
 * One on/off switch: `on`, in any case and trimmed, is on; `off`, unset or
 * blank is off. Anything else is off too, and the preflight names the setting.
 */
export function readSwitch(raw: string | undefined): 'on' | 'off' | 'unrecognized' {
  const value = (raw ?? '').trim().toLowerCase();
  if (value === 'on') return 'on';
  return value === '' || value === 'off' ? 'off' : 'unrecognized';
}

/** `SITE_HIDE_COMPARISON`: `/ask` never offers or shows the comparison. Works with the gate on or off. */
export function hidesComparison(env: Env): boolean {
  return readSwitch(env[HIDE_COMPARISON_SETTING]) === 'on';
}

/**
 * Whether a signed-out reader is offered the question form: the switch
 * `SITE_ASK_SIGNED_OUT` is on AND the gate is on. Without a working gate the
 * switch does nothing, and the preflight says so.
 */
export function askSignedOutInForce(env: Env): boolean {
  return readSwitch(env[ASK_SIGNED_OUT_SETTING]) === 'on' && readSiteGate(env).state === 'on';
}
