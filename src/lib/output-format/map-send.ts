/**
 * Opening a map on the map provider's site (OF4, Sprint OF-1, website #810; criteria 1 to 3): what the site's server
 * sends the map provider when a reader clicks the button beside a drawn map, and nothing at any other time.
 *
 * WHAT IS SENT. Only a map this site built: a record's map, read on the server from the stored package, or a live
 * run's map, kept at the run's end by its hash (`storeRunMap`). The click names the run's hash or the record's slug,
 * never a map. One request, `POST {base}/api/ephemeral-maps`, with two headers this module sets, `content-type` and
 * `user-agent` (`outboundUserAgent`); the runtime's `fetch` adds its own. Nothing from the reader's request is read
 * into it. It leaves through the global `fetch`, so the site's outbound dispatcher (`outbound-proxy.ts`) routes it as
 * it routes every other send.
 *
 * THE PROVIDER'S TWO PUBLIC REQUIREMENTS. Every send carries a User-Agent naming the site. The provider limits how
 * many maps one address creates in a time window, and answers a send past that limit with 429, which the reader sees
 * as the busy line (`busy`); the site's own map stays.
 *
 * THE BODY. `mapSendBody` returns the stored map's bytes unchanged, as `JSON.stringify` wrote them from the map the
 * record or the run holds. The owner's test call sent exactly that and the provider accepted it on the first call (the
 * seat's 7620809546); `map-send-driven.test.ts` pins the bytes, and one whole request as a golden.
 *
 * WHAT IS KEPT. A live run's map, under `evidence-refs/<sha256 of its bytes>.map.json` (`mapBlobPathname`), the prefix
 * the 24-hour orphan sweep reads (`blob-gc.ts`), so a kept map is removed with every other unpublished object. The key
 * sits outside what any upload grant can write: the grant admits `evidence-refs/<64 hex>` with at most one extension
 * (`src/app/api/blob/upload-token/route.ts`), and `.map.json` is two. The send still re-hashes the stored bytes
 * against the key and checks them as the packager checks a map (`plainMapProblem`) before anything leaves.
 */
import { createHash } from 'node:crypto';
import { getBrandName } from '../brand-config.ts';
import { getEvidenceSiteOrigin } from '../site-config.ts';
import { errorLogFacts } from '../streaming.ts';
import { findBlob, getBlobText, putBlob } from '../storage/index.ts';
import { BLOB_PREFIX } from '../evidence/blob-gc.ts';
import { outputFormatSettingOn } from './registry.ts';
import { plainMapProblem } from './record.ts';
import type { PlainMapSpec } from './plain-map.ts';

/** The map provider's site: the endpoint below and the host every link it answers with must be on. */
export const MAP_PROVIDER_BASE = 'https://squidmaps.io';
/** The provider's endpoint for a temporary map. */
export const MAP_PROVIDER_PATH = '/api/ephemeral-maps';
/** The longest the server waits for the provider's answer; past it, the reader sees the failure line. */
export const MAP_SEND_TIMEOUT_MS = 20_000;
/** The User-Agent's version, the ruled form's literal (Q6), not the app's version. */
export const OUTBOUND_USER_AGENT_VERSION = '1.0';

let providerBase = MAP_PROVIDER_BASE;
let sendTimeoutMs = MAP_SEND_TIMEOUT_MS;

/**
 * For tests only: send to a stand-in at `base` (and give up after `timeoutMs`) instead of the provider. Returns the
 * call that restores both. Not an environment variable: no instance can point the send anywhere else.
 */
export function setMapProviderForTests(options: { base?: string; timeoutMs?: number }): () => void {
  const before = { providerBase, sendTimeoutMs };
  if (options.base !== undefined) providerBase = options.base.replace(/\/$/, '');
  if (options.timeoutMs !== undefined) sendTimeoutMs = options.timeoutMs;
  return () => { providerBase = before.providerBase; sendTimeoutMs = before.sendTimeoutMs; };
}

/** RFC 9110 token characters, the only ones a product name may carry. */
const NOT_TOKEN = /[^A-Za-z0-9!#$%&'*+.^_`|~-]/g;

/**
 * The User-Agent every send carries (the seat's Q6 and 7607899116, ruling 3): the instance's brand name reduced to
 * token characters, `/1.0`, then ` (+<origin>)`. On production, `CivicAITools/1.0 (+https://civicaitools.org)`. With no
 * brand set, the origin's host names the site (never this repository's own name, #259 P4); with no origin set, null,
 * and nothing is sent.
 */
export function outboundUserAgent(): string | null {
  const origin = getEvidenceSiteOrigin();
  if (origin === null) return null;
  let host: string;
  try {
    host = new URL(origin).hostname;
  } catch {
    return null;
  }
  const brand = (getBrandName() ?? '').replace(NOT_TOKEN, '');
  return `${brand.length > 0 ? brand : host}/${OUTBOUND_USER_AGENT_VERSION} (+${origin})`;
}

/** Whether this instance offers the button: the output-format setting on, and an origin to name the site by. */
export function mapSendOffered(env: Record<string, string | undefined> = process.env): boolean {
  return outputFormatSettingOn(env) && outboundUserAgent() !== null;
}

/** The kept map's key: `evidence-refs/<sha256>.map.json`. See the header for why two extensions. */
export function mapBlobPathname(hash: string): string {
  return `${BLOB_PREFIX}${hash}.map.json`;
}

const HASH_PATTERN = /^[0-9a-f]{64}$/;
const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

/** A map's bytes as the site keeps and reads them: `JSON.stringify` of the map, as the record carries it. */
export function storedMapBytes(map: unknown): string {
  return JSON.stringify(map);
}

/**
 * Keep a live run's map, by the hash of its bytes, unless the key already holds it. Returns the hash, or null when it
 * could not be kept (an instance with no store): the run then states no kept map, and offers no button. Never throws.
 */
export async function storeRunMap(map: PlainMapSpec): Promise<string | null> {
  const bytes = storedMapBytes(map);
  const hash = sha256(bytes);
  const pathname = mapBlobPathname(hash);
  try {
    if (await findBlob(pathname)) return hash;
    await putBlob(pathname, bytes, 'application/json');
    return hash;
  } catch (err) {
    try {
      if (await findBlob(pathname)) return hash;
    } catch {
      // Reported below, by the first failure's facts.
    }
    console.warn('[map-send] the run\'s map was not kept', errorLogFacts(err));
    return null;
  }
}

/** What the store holds under a hash's key. Throws when the store cannot be read. */
export async function readKeptMap(hash: string): Promise<{ kind: 'held'; bytes: string } | { kind: 'absent' } | { kind: 'unusable' }> {
  if (!HASH_PATTERN.test(hash)) return { kind: 'absent' };
  const found = await findBlob(mapBlobPathname(hash));
  if (!found) return { kind: 'absent' };
  const bytes = await getBlobText(found.url);
  if (bytes === null) throw new Error('the kept map could not be read');
  if (sha256(bytes) !== hash) return { kind: 'unusable' };
  return sendableMapBytes(bytes) === null ? { kind: 'unusable' } : { kind: 'held', bytes };
}

/** The bytes, when they parse to a map the packager's check admits; null otherwise. */
export function sendableMapBytes(bytes: string): string | null {
  let map: unknown;
  try {
    map = JSON.parse(bytes);
  } catch {
    return null;
  }
  return plainMapProblem(map) === null ? bytes : null;
}

/**
 * THE BODY (see the header): the stored map's bytes, unchanged. The one place the request's body is produced.
 */
export function mapSendBody(stored: string): string {
  return stored;
}

/** What the provider's answer means for the reader. */
export type MapSendOutcome = { kind: 'opened'; url: string } | { kind: 'busy' } | { kind: 'failed' };

/** The provider's answer, read: an acceptance needs a 200 or 201 carrying an https link on the provider's own host and
 *  a readable expiry, and no error. Anything else is a failure. */
export function readProviderAnswer(status: number, text: string, base: string): MapSendOutcome {
  if (status === 429) return { kind: 'busy' };
  if (status !== 200 && status !== 201) return { kind: 'failed' };
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return { kind: 'failed' };
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return { kind: 'failed' };
  const { url, expiresAt } = body as Record<string, unknown>;
  if (Object.hasOwn(body, 'error') || typeof url !== 'string' || typeof expiresAt !== 'string' || Number.isNaN(Date.parse(expiresAt))) {
    return { kind: 'failed' };
  }
  let link: URL;
  try {
    link = new URL(url);
  } catch {
    return { kind: 'failed' };
  }
  if (link.protocol !== 'https:' || link.hostname !== new URL(base).hostname) return { kind: 'failed' };
  return { kind: 'opened', url: link.href };
}

/** The largest answer read from the provider; a longer one is a failure. */
const MAX_ANSWER_BYTES = 64 * 1024;

/**
 * Send one map to the provider and read its answer. Never throws: a network failure, a wait past the bound, or an
 * answer that is not an acceptance is `failed`; a 429 is `busy`. Logs facts only (`errorLogFacts`, a status code).
 */
export async function sendMapToProvider(body: string, userAgent: string): Promise<MapSendOutcome> {
  const base = providerBase;
  try {
    const res = await fetch(`${base}${MAP_PROVIDER_PATH}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': userAgent },
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(sendTimeoutMs),
    });
    const text = await res.text();
    const outcome = text.length > MAX_ANSWER_BYTES ? { kind: 'failed' as const } : readProviderAnswer(res.status, text, base);
    if (outcome.kind !== 'opened') console.warn('[map-send] the map provider did not open the map', { status: res.status });
    return outcome;
  } catch (err) {
    console.warn('[map-send] the map did not reach the map provider', errorLogFacts(err));
    return { kind: 'failed' };
  }
}
