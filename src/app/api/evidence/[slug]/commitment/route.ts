import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { evidenceRecords, users } from '@/lib/db/schema';
import { eq, asc } from 'drizzle-orm';
import { getPackage } from '@/lib/storage';
import type { EvidencePackage } from '@/lib/evidence/packager';
import { buildCommitmentView } from '@/lib/evidence/commitment';
import { loadTrustRegistry } from '@/lib/evidence/verify';
import { loadCarriedLifecycleAttestations } from '@/lib/evidence/lifecycle';
import { HISTORY_UNREADABLE_VIEW_REFUSAL } from '@/lib/evidence/trust-words';
import { classifyIdentifier, commitmentAccessError } from '@/lib/evidence/identifier';
import { fromDbValue } from '@/lib/evidence/visibility';
import { InstanceIdentityError } from '@/lib/site-config';

/**
 * GET /api/evidence/[hash|slug]/commitment
 *
 * Public, unauthenticated proof sidecar (spec §8.8.1) — the WS1 "unlock" of
 * civic-ai-tools-website#116. Returns the §8.8.1 commitment view for a package
 * so a third party can resolve its proofs and verify INDEPENDENTLY (client-side,
 * against public infra) instead of trusting a civicaitools.org-rendered verdict.
 * The view is self-describing (carries `packageUrl` + `trustRegistryUrl`), so a
 * single `hash → commitment` lookup bootstraps the whole verification.
 *
 * The `[slug]` path segment accepts EITHER:
 *   - a 64-hex base-package hash (`/api/evidence/<hash>/commitment`), or
 *   - an evidence slug (`/api/evidence/<slug>/commitment`).
 * The two forms are interchangeable and resolve to the SAME commitment. Hash
 * matching is case-INSENSITIVE (an upper- or mixed-case hash pasted by a user,
 * or embedded in an older link/badge, still resolves). Classification and the
 * public-visibility gate live in `@/lib/evidence/identifier` so the hash and
 * slug paths share one authorization surface (civic-ai-tools-website#116).
 *
 * Hash → row ambiguity: re-publishing the same package under a different title
 * creates a second row with the same `basePackageHash` (identical immutable
 * blob, possibly a separate signing run). Since the signature is over the hash,
 * ANY matching row's proofs verify — the hash form returns the CANONICAL (first /
 * oldest-created) matching row. The slug form is unambiguous (slug is unique).
 *
 * Withdrawn packages ARE served (not 404'd): a withdrawn package's base
 * signature still verifies — withdrawal is a separate, separately-signed action.
 * The view carries the lifecycle/withdrawal state alongside the proofs. When the
 * signed statements on that status cannot all be read, the route answers 503 and
 * serves no view.
 *
 * CORS: open (`Access-Control-Allow-Origin: *`). The proofs are public,
 * read-only, and credential-free, and the verifier is forkable / anyone-can-run
 * (ADR-0013 / Q47) — so the endpoint is open, not restricted to typedstandards
 * .org. The package blob (Vercel Blob) and the `/.well-known/*` trust registry
 * the view points at are already CORS-open, so a cross-origin verifier can fetch
 * all three.
 *
 * Pure DB read + JSON.parse for the proofs (signature, RFC 3161 token, Rekor
 * entry + inclusion proof are all persisted on `evidence_records`); the canonical
 * package blob is additionally fetched best-effort to surface the signed envelope
 * fields (`signer`, `type`, `producerProfile`, `contentHash`,
 * `contentCanonicalization`). No live Rekor / TSA call.
 *
 * Self-contained bundle (`?inline=1`): opt-in, the response additionally INLINES the
 * full package JSON (`package`) and the stamped trust registry (`trustRegistry`) so
 * the commitment verifies with ZERO network — the client-side verifier reaches
 * `fullyOffline` (package inline + registry inline; the RFC 3161 token, Rekor entry
 * body + inclusion proof, and lifecycle chain are already inline). The DEFAULT (no
 * flag) is unchanged — the lightweight URL sidecar — so the online verify path is not
 * bloated. Pass `?inline` / `?inline=1` / `?inline=true`; `?inline=0` / `=false` are
 * off. (#119 Q15a)
 */

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function jsonResponse(
  body: unknown,
  status: number,
  extraHeaders: Record<string, string> = {},
): NextResponse {
  return NextResponse.json(body as Record<string, unknown>, {
    status,
    headers: { ...CORS_HEADERS, ...extraHeaders },
  });
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug: identifier } = await params;

  // Resolve the row by base-package hash or by slug — the two forms are
  // interchangeable (see `classifyIdentifier`). Hash matching is
  // case-insensitive and hits the `base_package_hash` index; a re-published
  // package can share a hash across rows, so the hash form takes the canonical
  // (first-created) row. The slug is unique — at most one row.
  const q = classifyIdentifier(identifier);
  const records = q.isHash
    ? await db
        .select()
        .from(evidenceRecords)
        .where(eq(evidenceRecords.basePackageHash, q.value))
        .orderBy(asc(evidenceRecords.createdAt))
        .limit(1)
    : await db
        .select()
        .from(evidenceRecords)
        .where(eq(evidenceRecords.slug, q.value))
        .limit(1);

  if (records.length === 0) {
    return jsonResponse({ error: 'Record not found' }, 404);
  }
  const record = records[0];

  // Public-visibility gate — applied to the RESOLVED record, so it is identical
  // whether the record was addressed by hash or by slug: addressing by hash
  // grants no more access than addressing by slug (a record with no published
  // base package, or one that is not public, is unreachable by either form).
  const accessError = commitmentAccessError(record);
  if (accessError) {
    return jsonResponse({ error: accessError }, 404);
  }

  const creators = await db
    .select()
    .from(users)
    .where(eq(users.id, record.creatorId))
    .limit(1);
  const creator = creators[0] ?? null;

  // Best-effort fetch of the canonical package blob for the signed envelope
  // fields (signer/type/producerProfile/contentHash/contentCanonicalization).
  // If the blob can't be fetched, the commitment still serves the DB-sourced
  // proofs (hash, signature, timestamp, Rekor) and `packageUrl`; an independent
  // verifier re-derives the envelope fields from the package it fetches itself.
  let pkg: EvidencePackage | null = null;
  if (record.basePackageStorageKey) {
    try {
      pkg = (await getPackage(record.basePackageStorageKey)) as
        | EvidencePackage
        | null;
    } catch {
      pkg = null;
    }
  }

  // Carry the signed lifecycle attestation chain (#119 P3) so an independent
  // verifier resolves #10 offline. Empty for packages with no signed chain.
  const lifecycleAttestations = record.basePackageHash
    ? await loadCarriedLifecycleAttestations(record.basePackageHash)
    : [];
  // A statement on the record's status could not be read: no view is served, in any
  // form, and the refusal is the same for a sealed record. Never cached: the next
  // read may succeed.
  if (lifecycleAttestations === 'unreadable') {
    return jsonResponse({ error: HISTORY_UNREADABLE_VIEW_REFUSAL }, 503, { 'Cache-Control': 'no-store' });
  }

  // Sealed records (civic-ai-tools#71): the commitment IS public, by design.
  // ADR-0010 §4 to §6 (civic-ai-tools, docs/adr/0010-visibility-lifecycle-
  // location-attestations.md) make a signed content node's identity a public
  // record even when no public location is asserted for it. The transparency
  // log does not receive the package hash itself: it receives a SHA-512 of a
  // value derived from it (`@typedstandards/produce-core`,
  // `dist/rekor-proposal.js:27`, `rekorHashForPackage`). This route is where
  // the hash itself is public. The content surface is not: serve the view
  // redacted of the capability URL, title, and summary; never inline the
  // package.
  // Keyed on the canonical state, so redaction holds for a row under EITHER
  // label (legacy `committed` or ADR-0016 `sealed`). As of the P2 flip the
  // `visibility` value the view SERVES is also canonical — `buildCommitmentView`
  // normalizes the column rather than passing it through.
  const isSealed = fromDbValue(record.visibility) === 'sealed';
  let commitment: Record<string, unknown>;
  try {
    commitment = buildCommitmentView(record, creator, pkg, lifecycleAttestations, {
      redactContentSurface: isSealed,
    });
  } catch (err) {
    // #258: the sidecar's `trustRegistryUrl` is required per-publisher
    // configuration with no honest absent form. An instance that has not
    // declared its identity refuses, naming the missing variable, rather
    // than serve a proof object pointing at another deployment's registry.
    if (err instanceof InstanceIdentityError) {
      return jsonResponse(
        { error: err.message, code: 'instance_identity_missing' },
        500,
      );
    }
    throw err;
  }

  // `?inline=1` → self-contained bundle (#119 Q15a): inline the package + the stamped
  // trust registry so the commitment needs zero network to verify. The package is the
  // one `buildCommitmentView` already received; the registry is exactly what the verify
  // route trusts (the build-time-bundled, generatedAt-stamped `/.well-known` file). When
  // the blob couldn't be fetched (`pkg === null`), `package` is simply omitted — the
  // bundle then falls back to `packageUrl` rather than serving a hollow inline field.
  // Sealed records never inline the package (content is creator-distributed only).
  const inlineParam = request.nextUrl.searchParams.get('inline');
  const inline = inlineParam !== null && inlineParam !== '0' && inlineParam !== 'false';
  let body: Record<string, unknown> = commitment;
  if (inline) {
    const registry = await loadTrustRegistry();
    body = {
      ...commitment,
      ...(pkg && !isSealed ? { package: pkg } : {}),
      ...(registry ? { trustRegistry: registry } : {}),
    };
  }

  // Short cache: the proofs are immutable for a given hash, but lifecycle state
  // (withdrawal/reinstatement) can change after publish, so keep it brief. The inline
  // and default forms cache separately (the cache key includes the query string).
  return jsonResponse(body, 200, {
    'Cache-Control': 'public, max-age=60, s-maxage=60',
  });
}
