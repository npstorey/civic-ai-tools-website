/**
 * The one parser of an `Authorization: Bearer <token>` request header.
 *
 * Two readers share it: `resolveRequestUser` (`src/lib/api-auth.ts`), which
 * looks the token up, and the site gate (`src/lib/site-gate.ts`), which lets a
 * request through to that check on the header's shape alone. They must agree
 * on the shape, because a header this parser refuses is not a Bearer header to
 * `resolveRequestUser` either: it goes on to the session cookie.
 *
 * No imports, so the module runs under `node --test` and in the proxy alike.
 */

/** What every publishing token starts with. */
export const PUBLISH_TOKEN_PREFIX = 'evpub_';

/**
 * The token of a well-formed Bearer header, else null. One run of non-space
 * characters after the scheme; the scheme in any letter case.
 */
export function parseBearerHeader(header: string | null | undefined): string | null {
  if (!header) return null;
  return header.match(/^Bearer\s+(\S+)$/i)?.[1] ?? null;
}
