import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { evidenceRecords } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { getPackage } from '@/lib/storage';
// The §9.2 check suite runs through verify-core's `verifyEvidence` orchestrator —
// the SAME implementation the typedstandards.org browser verifier (WS3) will run,
// so a tampered package fails identically in both (parity test in
// verify-core/verify-core.test.ts). The server supplies what only it can: its
// loaded trust registry, its `fetch`, and the lifecycle verify-core resolved
// over the record's signed statements (check #10 at chain depth), read by the
// one resolver the record page and the routes that write also use. The reply
// carries the library's members under their own names; `lifecycleHistoryState`
// and `details` are this route's.
import {
  verifyEvidence,
  parseInclusionProof,
  type VerifySignatureEnvelope,
} from '@/lib/evidence/verify-core';
import { loadTrustRegistry } from '@/lib/evidence/verify';
import { resolveRecordAttestations } from '@/lib/evidence/lifecycle';
import { canReadRecord } from '@/lib/evidence/sealed-access';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;

  const records = await db
    .select()
    .from(evidenceRecords)
    .where(eq(evidenceRecords.slug, slug))
    .limit(1);

  if (records.length === 0) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const record = records[0];

  // Sealed records are creator-only on this surface (civic-ai-tools#71);
  // public verification of a sealed claim goes through the redacted
  // commitment sidecar instead.
  if (!(await canReadRecord(request, record))) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  // Resolve the canonical package JSON from the blob (null mirrors the prior
  // "blob unavailable" path — integrity fails, package-derived checks report
  // null).
  const pkgJson = record.basePackageStorageKey
    ? await getPackage(record.basePackageStorageKey)
    : null;

  // Parse the persisted signature envelope. A present-but-corrupt column is
  // surfaced as a present, invalid signature (the route's long-standing
  // try/catch semantics), conveyed to verify-core via `signatureMalformed`.
  let signature: VerifySignatureEnvelope | null = null;
  let signatureMalformed = false;
  if (record.basePackageSignature) {
    try {
      signature = JSON.parse(record.basePackageSignature) as VerifySignatureEnvelope;
    } catch {
      signatureMalformed = true;
    }
  }

  // Parse the persisted Rekor inclusion proof with verify-core's shared
  // `parseInclusionProof` (#119 P4) — the one guard this route, the browser
  // verify-flow, and the backfill share. Only a REAL proof (audit path + signed
  // checkpoint) is usable for cryptographic Merkle inclusion (#119 P1); the empty
  // `{}` placeholder some early rows stored is treated as absent (those rows are
  // healed by the backfill). With the carried entry body (#119 P1/D2), inclusion
  // verifies OFFLINE — no re-fetch from Rekor.
  const rekorInclusionProof = parseInclusionProof(record.basePackageRekorInclusionProof);

  // Load the trust registry once (cached; falls back to the build-time embedded
  // copy) and resolve lifecycle at the server's chain depth.
  const [registry, { state: lifecycleHistoryState, lifecycle: lifecycleResolution }] = await Promise.all([
    loadTrustRegistry(),
    resolveRecordAttestations(record, async () => pkgJson),
  ]);

  const result = await verifyEvidence(
    {
      package: pkgJson,
      packageHash: record.basePackageHash ?? '',
      signature,
      signatureMalformed,
      rfc3161Timestamp: record.basePackageRfc3161Timestamp,
      rekorEntryId: record.basePackageRekorEntryId,
      rekorInclusionProof,
      rekorEntryBody: record.basePackageRekorEntryBody,
      legacyExternalHash: record.basePackageHash ?? undefined,
    },
    // The registry is this site's own served file (section 8.3.3).
    { registry, registryProvenance: 'declared-url', fetch: globalThis.fetch, lifecycleResolution },
  );

  return NextResponse.json({
    hashMatch: result.hashMatch,
    // Check #1 with its reason: an altered package and one whose bytes could
    // not be fetched are not the same result.
    envelopeIntegrity: result.envelopeIntegrity,
    signatureValid: result.signatureValid,
    signatureFailReason: result.signatureFailReason,
    rekorVerified: result.rekorVerified,
    // Cryptographic Merkle-inclusion verdict (#119 P1), additive to the hash-parity
    // `rekorVerified`. Null when no usable proof was carried (e.g. da9246 has no
    // Rekor). Data only — the #8 UI/depth-label rendering is unchanged (that is P4).
    rekorInclusion: result.rekorInclusion,
    // Check #8's one answer, and the log's time as check #5 may read it.
    rekorCheck: result.rekorCheck,
    rekorTime: result.rekorTime,
    rekorIntegratedTime: result.rekorIntegratedTime,
    hasTimestamp: result.hasTimestamp,
    // Cryptographic RFC 3161 TSA verdict (#119 P2a), additive to the presence-only
    // `hasTimestamp`. verifyEvidence runs it from the already-passed token (offline,
    // ECDSA-P384 vs the pinned FreeTSA anchor). Data only — the #7 UI/depth labels
    // are unchanged (surfacing is P4).
    rfc3161: result.rfc3161,
    keyTrust: result.keyTrust,
    blobRefsVerified: result.blobRefsVerified,
    blobRefs: result.blobRefs,
    // Canonicalization & content-hash checks (spec §9.2 checks #3-#4).
    contentCanonicalization: result.contentCanonicalization,
    contentHash: result.contentHash,
    // Typed-standards envelope checks (spec §9.2 checks #6 and #12-#17).
    signingKeyIdConsistency: result.signingKeyIdConsistency,
    nodeId: result.nodeId,
    typeResolution: result.typeResolution,
    signerIdentity: result.signerIdentity,
    captureMethodVocab: result.captureMethodVocab,
    contentProfile: result.contentProfile,
    systemPrompt: result.systemPrompt,
    // Lifecycle check (spec §9.2 check #10, §8.10) — attestation chain or
    // legacy-column fallback, and whether the statements behind it were all
    // read (`none`, `read`, `unreadable`).
    lifecycle: result.lifecycle,
    lifecycleHistoryState,
    details: {
      storedHash: record.basePackageHash,
      recomputedHash: result.recomputedHash,
      hasSigning: result.hasSigning,
      hasRekor: result.hasRekor,
      rekor: result.rekorDetails,
      kid: result.kid,
    },
  });
}
