import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { evidenceRecords } from '@/lib/db/schema';
import { getPackageText } from '@/lib/storage';
import { canReadRecord } from '@/lib/evidence/sealed-access';
import { resolveRecordAttestations } from '@/lib/evidence/lifecycle';
import { errorLogFacts } from '@/lib/streaming';
import { getEvidenceSiteOrigin } from '@/lib/site-config';
import { originFromHostValue } from '@/lib/host-routing';
import { OUTPUT_FORMAT_EXTENSION_KEY, isMapFormat } from '@/lib/output-format/registry';
import {
  mapSendBody,
  mapSendOffered,
  outboundUserAgent,
  readKeptMap,
  sendMapToProvider,
  sendableMapBytes,
  storedMapBytes,
} from '@/lib/output-format/map-send';

/**
 * Open a map on the map provider's site (OF4, Sprint OF-1, website #810; criteria 2 and 3). The page's button posts
 * `{ run: <hash> }` (a live run's kept map) or `{ record: <slug> }` (a record's map); the server sends the map it
 * holds, once, and answers with what the reader sees:
 *   200 `{ outcome: 'opened', url }`  the provider made the map; the page sends its new tab there;
 *   429 `{ outcome: 'busy' }`         the provider refused for its limit; the page shows the busy line;
 *   404 `{ outcome: 'not-kept' }`     a run's map this site no longer keeps; the page shows the swept line;
 *   502 `{ outcome: 'failed' }`       anything else that came back or did not; the page shows the failure line;
 *   4xx `{ outcome: 'refused' }`      nothing was sent (see below); the page shows the failure line.
 *
 * NOTHING IS SENT for: the setting off; an instance with no site origin (`outboundUserAgent` has nothing to name the
 * site by); a request that is not from the site's own pages; a body that names anything but one kept run map or one
 * record; a hash the store does not hold, or stored bytes that do not hash to it or fail the packager's map check; a
 * record the reader may not read (`canReadRecord`), or with no drawn map, or whose map fails that check; a record its
 * author withdrew (the seat's R2), read by `resolveRecordAttestations`, the lifecycle the record page and the publish
 * route read; a record whose status history could not be read (502 `failed`).
 *
 * THE SITE'S OWN PAGES. A browser states where a request came from in `Origin` and `Sec-Fetch-Site`. A request is
 * refused when its `Origin` is not one of the site's origins, when its `Sec-Fetch-Site` is not `same-origin`, and when
 * it carries neither. The site's origins: the request's own (the page and the route share a host), the instance's
 * public origin, and, in the split-host topology, the app and marketing hosts.
 */

const RUN_HASH = /^[0-9a-f]{64}$/;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;

const answer = (status: number, outcome: string, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ outcome, ...extra }, { status, headers: { 'Cache-Control': 'no-store' } });

function siteOrigins(request: NextRequest): Set<string> {
  const origins = new Set<string>();
  try { origins.add(new URL(request.url).origin); } catch { /* no own origin */ }
  for (const o of [getEvidenceSiteOrigin(), originFromHostValue(process.env.APP_HOST), originFromHostValue(process.env.MARKETING_HOST)]) {
    if (o === null) continue;
    try { origins.add(new URL(o).origin); } catch { /* not an origin */ }
  }
  return origins;
}

/** Whether the request comes from one of the site's own pages (see the header). */
function fromOwnPage(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  const fetchSite = request.headers.get('sec-fetch-site');
  if (origin === null && fetchSite === null) return false;
  if (fetchSite !== null && fetchSite !== 'same-origin') return false;
  if (origin !== null && !siteOrigins(request).has(origin)) return false;
  return true;
}

/** What the click names: one kept run map, or one record. */
function namedMap(body: unknown): { run: string } | { record: string } | null {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return null;
  const keys = Object.keys(body);
  const { run, record } = body as Record<string, unknown>;
  if (keys.length === 1 && typeof run === 'string' && RUN_HASH.test(run)) return { run };
  if (keys.length === 1 && typeof record === 'string' && SLUG.test(record)) return { record };
  return null;
}

/**
 * A record's drawn map, as its stored package carries it; null when the reader may not read it, it has none, or its
 * author withdrew it. Throws when the package or the record's status history could not be read.
 */
async function recordMapBytes(request: NextRequest, slug: string): Promise<string | null> {
  const rows = await db
    .select({
      basePackageStorageKey: evidenceRecords.basePackageStorageKey,
      visibility: evidenceRecords.visibility,
      creatorId: evidenceRecords.creatorId,
      basePackageHash: evidenceRecords.basePackageHash,
      basePackageSignature: evidenceRecords.basePackageSignature,
      withdrawnAt: evidenceRecords.withdrawnAt,
      withdrawnReason: evidenceRecords.withdrawnReason,
      reinstatedAt: evidenceRecords.reinstatedAt,
      reinstatedReason: evidenceRecords.reinstatedReason,
    })
    .from(evidenceRecords)
    .where(eq(evidenceRecords.slug, slug))
    .limit(1);
  if (rows.length === 0 || !rows[0].basePackageStorageKey) return null;
  if (!(await canReadRecord(request, rows[0]))) return null;
  const text = await getPackageText(rows[0].basePackageStorageKey);
  if (text === null) throw new Error('the record\'s package could not be read');
  const pkg = JSON.parse(text) as { extensions?: Record<string, unknown> };
  // R2: the page's read, so the route and the page agree.
  const { state, lifecycle } = await resolveRecordAttestations(rows[0], async () => pkg);
  if (state === 'unreadable') throw new Error('the record\'s status history could not be read');
  if (lifecycle.status === 'withdrawn') return null;
  const ext = pkg.extensions?.[OUTPUT_FORMAT_EXTENSION_KEY] as { preset?: { id?: unknown; version?: unknown }; outcome?: { drawn?: unknown }; map?: unknown } | undefined;
  const preset = ext?.preset;
  if (!preset || typeof preset.id !== 'string' || typeof preset.version !== 'string') return null;
  if (!isMapFormat({ id: preset.id, version: preset.version }) || ext?.outcome?.drawn !== true || ext.map === undefined) return null;
  return sendableMapBytes(storedMapBytes(ext.map));
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!mapSendOffered()) return answer(404, 'refused');
  const userAgent = outboundUserAgent();
  if (userAgent === null) return answer(404, 'refused');
  if (!fromOwnPage(request)) return answer(403, 'refused');

  let named: ReturnType<typeof namedMap>;
  try {
    named = namedMap(await request.json());
  } catch {
    named = null;
  }
  if (named === null) return answer(400, 'refused');

  let bytes: string | null;
  try {
    if ('run' in named) {
      const kept = await readKeptMap(named.run);
      if (kept.kind === 'absent') return answer(404, 'not-kept');
      if (kept.kind === 'unusable') return answer(422, 'refused');
      bytes = kept.bytes;
    } else {
      bytes = await recordMapBytes(request, named.record);
      if (bytes === null) return answer(404, 'refused');
    }
  } catch (err) {
    console.warn('[map-send] the map could not be read', errorLogFacts(err));
    return answer(502, 'failed');
  }

  const outcome = await sendMapToProvider(mapSendBody(bytes), userAgent);
  if (outcome.kind === 'opened') return answer(200, 'opened', { url: outcome.url });
  if (outcome.kind === 'busy') return answer(429, 'busy');
  return answer(502, 'failed');
}
