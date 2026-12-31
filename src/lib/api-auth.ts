import { createHash, randomBytes } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { getServerSession } from '@/lib/server-session';
import { db } from '@/lib/db';
import { apiTokens, users } from '@/lib/db/schema';
import { isTrustedRequestOrigin } from '@/lib/allowed-origins';
import { PUBLISH_TOKEN_PREFIX, parseBearerHeader } from '@/lib/bearer-header';
import { scopesAuthorizePublish } from '@/lib/publish-scope';

/**
 * Auth resolution for write endpoints (POST /api/evidence,
 * POST /api/blob/upload-token, etc.).
 *
 * Supports two paths:
 *  - `Authorization: Bearer evpub_...` — device-flow-minted token
 *    (website#73 / RFC 8628). Preferred for programmatic clients.
 *  - NextAuth session cookie — original path, kept working indefinitely
 *    for browser flows and one-off curls. Responses from cookie-authed
 *    writes carry `X-Auth-Deprecated: cookie` as a gentle nudge.
 */

const TOKEN_PREFIX = PUBLISH_TOKEN_PREFIX;
const TOKEN_RANDOM_BYTES = 24; // 24 bytes → 32 base64url chars → ~192 bits
const TOKEN_PREFIX_LENGTH = 12; // "evpub_" + 6 random chars, stored for UI

const LAST_USED_UPDATE_THROTTLE_MS = 60_000;

export type AuthMethod = 'cookie' | 'bearer';

export interface AuthResult {
  /** Internal DB user ID (not GitHub ID). */
  userId: string;
  method: AuthMethod;
  /** Scopes the caller holds. Cookie auth returns `['*']` (unscoped). */
  scopes: string[];
  /** `api_tokens.id` — only set for bearer auth. */
  tokenId?: string;
}

export function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

/**
 * RFC 4648 §5 base64url, no padding. Used for opaque random tokens.
 */
function base64UrlRandom(bytes: number): string {
  return randomBytes(bytes)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function mintRawToken(): { raw: string; hash: string; prefix: string } {
  const raw = TOKEN_PREFIX + base64UrlRandom(TOKEN_RANDOM_BYTES);
  return {
    raw,
    hash: sha256Hex(raw),
    prefix: raw.slice(0, TOKEN_PREFIX_LENGTH),
  };
}

/**
 * Checks a required scope against an auth result. Cookie auth holds `*`
 * (browser flows are already gated by NextAuth + user session, not by
 * scope). Bearer tokens carry an explicit scope assigned at mint time.
 *
 * EXACT-MATCH, deliberately. For the publish scope — the only scope this
 * deployment mints — use `hasPublishScope` below instead: since the
 * 2026-08-19 vocabulary settlement that scope has two accepted spellings, and
 * an exact-match check against either one alone would refuse half the live
 * tokens.
 */
export function hasScope(auth: AuthResult, required: string): boolean {
  return auth.scopes.includes('*') || auth.scopes.includes(required);
}

/**
 * Does this caller hold publish authorization?
 *
 * THE ONE PREDICATE every publish-gated route asks, and the reason it exists
 * rather than three `hasScope(auth, …) || hasScope(auth, …)` pairs: the
 * settlement (Appendix J; civic-ai-tools#160) gave the scope a second name,
 * live 90-day tokens carry the first, and three hand-rolled disjunctions is
 * three chances for one route to end up refusing a token the other two
 * accept. The vocabulary itself lives in `src/lib/publish-scope.ts`, which is
 * free of Next.js imports so the rule is unit-testable on its own.
 */
export function hasPublishScope(auth: AuthResult): boolean {
  return scopesAuthorizePublish(auth.scopes);
}

/**
 * Same-origin check for state-changing user actions (device approve,
 * token revoke). A thin adapter over the topology-aware predicate in
 * `allowed-origins.ts` (#213): the request's Origin must name one of the
 * INSTANCE'S OWN origins — `NEXTAUTH_URL` plus, on a split topology, the
 * app and marketing origins. Before #213 only `NEXTAUTH_URL` matched, so
 * with `NEXTAUTH_URL` on the marketing host every device-approve and
 * token-revoke POST from the app host 403'd. With topology unset the set
 * is exactly `{NEXTAUTH_URL}` — the pre-#213 behavior.
 *
 * Matching is www-insensitive, scheme- and port-sensitive, and always
 * exact — see the predicate module for the full rules.
 *
 * WHY www-insensitive — direction corrected, rationale re-founded
 * (#259 P2). This note used to justify the rule with a production
 * "307 apex → www for GET" redirect. Measured with curl against the
 * PRODUCTION deployment on 2026-08-18, the redirect ran the other way and
 * was not ours at all: a platform-level 308 www → apex. The stated
 * direction was wrong; the behavior it justified is right, and the real
 * reason is stronger than the one it replaces. Since #263 this app
 * canonicalizes PAGES to the spelling the operator configured (a 307
 * www → apex for the reference deployment), while `/api/*` and
 * `/.well-known/*` are EXEMPT and serve directly on whichever spelling was
 * addressed — a cross-origin fetch cannot follow a redirect that carries
 * no CORS header, so redirecting them would break the fetch outright.
 * A browser on the `www.` spelling therefore reaches this check ON the
 * www host and sends a `www.` Origin by design, not as the residue of a
 * bounce. www-insensitive matching is exactly what lets that request pass
 * instead of 403.
 *
 * Returns false for cross-origin POSTs and for requests with no Origin
 * header (e.g. plain curl without `-H Origin`) — callers who want to
 * support those paths should use bearer tokens, which skip this check.
 */
export function isSameOrigin(request: NextRequest): boolean {
  return isTrustedRequestOrigin(
    request.headers.get('origin'),
    request.headers.get('host'),
    process.env,
  );
}

async function resolveBearer(raw: string): Promise<AuthResult | null> {
  if (!raw.startsWith(TOKEN_PREFIX)) return null;
  const hash = sha256Hex(raw);
  const rows = await db
    .select()
    .from(apiTokens)
    .where(eq(apiTokens.tokenHash, hash))
    .limit(1);
  if (rows.length === 0) return null;
  const token = rows[0];
  if (token.revokedAt) return null;
  if (token.expiresAt.getTime() <= Date.now()) return null;

  // Fire-and-forget last_used_at update, throttled so we don't write on
  // every request. Errors are swallowed — auth succeeds either way.
  const lastUsed = token.lastUsedAt?.getTime() ?? 0;
  if (Date.now() - lastUsed > LAST_USED_UPDATE_THROTTLE_MS) {
    void db
      .update(apiTokens)
      .set({ lastUsedAt: new Date() })
      .where(eq(apiTokens.id, token.id))
      .catch(() => {});
  }

  return {
    userId: token.userId,
    method: 'bearer',
    scopes: [token.scope],
    tokenId: token.id,
  };
}

async function resolveCookie(): Promise<AuthResult | null> {
  const session = await getServerSession();
  if (!session?.user?.id) return null;
  const githubId = session.user.id;
  const dbUser = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.githubId, githubId))
    .limit(1);
  if (dbUser.length === 0) return null;
  return { userId: dbUser[0].id, method: 'cookie', scopes: ['*'] };
}

/**
 * Resolves the caller's user ID and auth method. Returns `null` if
 * neither a valid bearer token nor a valid session is present.
 */
export async function resolveRequestUser(
  request: NextRequest,
): Promise<AuthResult | null> {
  // The parser is shared with the site gate, which lets a request through to
  // this check on the header's shape: see src/lib/bearer-header.ts.
  const token = parseBearerHeader(request.headers.get('authorization'));
  if (token !== null) {
    const bearer = await resolveBearer(token);
    if (bearer) return bearer;
    // A bearer header was present but invalid — don't silently fall
    // through to cookie auth, since the caller clearly intended bearer.
    return null;
  }
  return resolveCookie();
}
