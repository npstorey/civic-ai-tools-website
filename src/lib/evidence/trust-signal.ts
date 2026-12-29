// Trust-signal vocabulary — the severity taxonomy that turns each verify-library
// status into a calm, plain-language signal (civic-ai-tools-website#110, Wave 0).
//
// One idea threads the evidence trust-communication surfaces: every verification
// status renders as `{ tier, icon, plain-language one-liner }`, defined once here
// and reused. The load-bearing requirement is that each check of a pre-v0.1
// (legacy) package — which produces many "not ok but expected" statuses — reads
// CALM, never as a string of failures. The one-line summary is a separate rule:
// "Verified" needs a signing key the registry lists as active
// (`summarizeIntegrity`). See docs/trust-signal-vocabulary.md for the full
// taxonomy and the resolved judgment calls.
//
// Scope discipline (#110): this is presentational vocabulary only. It changes NO
// verification behavior and holds no rule of its own for what rejects a record.
//
// Total coverage holds *by construction*: each status space is keyed with
// `Record<Status, ...>`, so a status added upstream grows the union type and the
// compiler then demands a tier here. The status TYPES are the verify-library's
// source-of-truth const-arrays' element types (e.g. `KEY_TRUST_STATUSES`), and
// the coverage test iterates those same arrays at runtime — the array and this
// map cannot drift. Two values are read from the library at runtime:
// `rejectingChecks`, the one table of what rejects a record (specification
// v0.1.21 section 9.1.1), and `RFC3161_REASON_STATUS`. They come through
// `./verify-core/index.ts`, which is browser-safe, never through `./verify.ts`,
// which is not: this module stays safe to import from a client component (see
// `<TrustSignal>`).
//
// Design-principles cited by number (docs/design-principles.md): P1 disclosure ≠
// validation, P3 no false precision, P5 narrative bridge, P9 user language.

import { rejectingChecks, RFC3161_REASON_STATUS } from './verify-core/index.ts';
import type {
  ContentProfileStatus,
  LifecycleResolution,
  RekorCheckStatus,
  SigningKeyIdConsistencyStatus,
  SystemPromptStatus,
  VerifyResult,
} from './verify-core/index.ts';
import type {
  ContentCanonicalizationStatus,
  ContentHashStatus,
  KeyTrustStatus,
  TypeResolutionStatus,
  SignerIdentityCheckStatus,
  CaptureMethodVocabStatus,
  LifecycleStatus,
  LifecycleSource,
} from './verify.ts';
import type { LifecycleHistoryState } from './lifecycle.ts';
import type { BlobRefVerifyReason } from './blob-ref.ts';
import type { CaptureMethod } from './packager.ts';

// --- Tiers ---------------------------------------------------------------

/**
 * The four severity tiers. "Not `ok`" does not mean "broken":
 *   - `verified`  — green; an affirmative check passed.
 *   - `normal`    — neutral/calm/informational. "Not ok" but EXPECTED (every
 *                   pre-v0.1 legacy status lands here). NOT a warning.
 *   - `attention` — amber; something UNCONFIRMED / unrecognized, not proven-bad.
 *   - `alarm`     — red; a genuine integrity failure.
 */
export type TrustTier = 'verified' | 'normal' | 'attention' | 'alarm';

/** The four in-house glyphs, one per tier. Names only — the SVGs live in the
 *  presentational `<TrustSignal>` component (client-side). */
export type TrustIconName = 'check' | 'info' | 'warning' | 'error';

export interface TrustSignalDescriptor {
  tier: TrustTier;
  /** The glanceable plain-language one-liner (P5 glance layer, P9 user
   *  language). Disclosure, never validation (P1). */
  label: string;
  /** Optional expand-on-demand sentence (P5 narrative bridge / P8). */
  detail?: string;
}

export interface TierMeta {
  /** The tier's default glyph (overridable per-instance in the component). */
  icon: TrustIconName;
  /** CSS custom-property reference for the tier color (globals.css). */
  colorVar: string;
  /** aria-label applied to the tier glyph. */
  ariaLabel: string;
}

/**
 * Canonical tier → { icon, color, aria } mapping. The single source of truth for
 * tier visuals: the `<TrustSignal>` component consumes this directly (it is a
 * client-safe value because this module is pure data). `--warning` is aliased
 * to the existing `--caution` amber (added in globals.css for #110); the
 * other three tokens predate this change.
 */
export const TIER_META: Record<TrustTier, TierMeta> = {
  // UX-2 P5 (X11, RULED): "Verified" is reserved for the act of verifying.
  verified: { icon: 'check', colorVar: 'var(--success)', ariaLabel: 'Passed' },
  normal: { icon: 'info', colorVar: 'var(--text-muted)', ariaLabel: 'Informational' },
  attention: { icon: 'warning', colorVar: 'var(--warning)', ariaLabel: 'Attention' },
  alarm: { icon: 'error', colorVar: 'var(--error)', ariaLabel: 'Alarm' },
};

/** A descriptor plus the icon its tier resolves to — the full `status →
 *  { tier, icon, copy }` shape. */
export interface ResolvedTrustSignal extends TrustSignalDescriptor {
  icon: TrustIconName;
}

/** Attach the tier's default icon to a descriptor. */
export function toResolvedSignal(d: TrustSignalDescriptor): ResolvedTrustSignal {
  return { ...d, icon: TIER_META[d.tier].icon };
}

// --- Boolean-state normalizers -------------------------------------------
//
// Several verify checks are tri-state booleans (true / false / null) or
// bi-state (true / false). We key their signal maps on string forms so the
// maps stay plain data and the coverage test can enumerate them.

export type BiStateKey = 'true' | 'false';
export type TriStateKey = 'true' | 'false' | 'null';

export const BI_STATE_KEYS: readonly BiStateKey[] = ['true', 'false'];
export const TRI_STATE_KEYS: readonly TriStateKey[] = ['true', 'false', 'null'];

export function biKey(v: boolean): BiStateKey {
  return v ? 'true' : 'false';
}
export function triKey(v: boolean | null | undefined): TriStateKey {
  return v === null || v === undefined ? 'null' : v ? 'true' : 'false';
}

// =========================================================================
// Per-check status → descriptor maps, ordered by spec §9.2 check number.
// =========================================================================

// --- #1 Envelope integrity (envelopeIntegrity: status, and why unavailable) --
//
// `altered` is the one status that rejects. Bytes that were not there to hash
// are not altered bytes: a location that could not be fetched is Attention, and
// content that is private by design is Normal.

export const ENVELOPE_INTEGRITY_KEYS = ['verified', 'altered', 'unfetchable', 'private'] as const;
export type EnvelopeIntegrityKey = (typeof ENVELOPE_INTEGRITY_KEYS)[number];

export const ENVELOPE_INTEGRITY_SIGNALS: Record<EnvelopeIntegrityKey, TrustSignalDescriptor> = {
  verified: {
    tier: 'verified',
    label: 'Contents unchanged since signing',
    detail: 'The bytes of this package match the hash that was signed.',
  },
  altered: {
    tier: 'alarm',
    label: 'Contents changed since signing',
    detail:
      'The recomputed hash does not match the signed package — it may have been altered.',
  },
  unfetchable: {
    tier: 'attention',
    label: 'Content could not be retrieved',
    detail:
      'This package names a content location, but its bytes could not be fetched, so the envelope hash was not recomputed. This is an availability problem, not proof of alteration.',
  },
  private: {
    tier: 'normal',
    label: 'Content is private — integrity can’t be recomputed here',
    detail:
      'This package’s content is private, so its bytes can’t be fetched and the envelope hash can’t be recomputed here. The public commitment — signature, signing key, timestamp, and transparency-log entry — is still fully verifiable.',
  },
};
export const resolveEnvelopeIntegrity = (
  integrity: VerifyResult['envelopeIntegrity'],
): TrustSignalDescriptor =>
  ENVELOPE_INTEGRITY_SIGNALS[
    integrity.status !== 'unavailable'
      ? integrity.status
      : integrity.reason === 'private'
        ? 'private'
        : 'unfetchable'
  ];

// --- #2 Signature mathematics (signatureValid: boolean | null) -----------
//
// No signature supplied rejects the record (section 9.1.1, row #2).

export const SIGNATURE_SIGNALS: Record<TriStateKey, TrustSignalDescriptor> = {
  true: {
    tier: 'verified',
    label: 'Valid cryptographic signature',
    detail: 'The signature verifies against the signing key.',
  },
  false: {
    tier: 'alarm',
    label: 'Signature does not verify',
    detail: 'The signature could not be validated against the signing key.',
  },
  null: {
    tier: 'alarm',
    label: 'Not signed',
    detail: 'No signature was supplied, so the record is rejected.',
  },
};
export const resolveSignature = (v: boolean | null): TrustSignalDescriptor =>
  SIGNATURE_SIGNALS[triKey(v)];

// --- #3 Content canonicalization rule resolution -------------------------

export const CONTENT_CANONICALIZATION_SIGNALS: Record<
  ContentCanonicalizationStatus,
  TrustSignalDescriptor
> = {
  ok: { tier: 'verified', label: 'Canonicalization rule recognized' },
  implicit: {
    tier: 'normal',
    label: 'Canonicalization inferred (earlier-format package)',
    detail:
      'This package predates explicit canonicalization labeling; the rule was inferred from its content profile.',
  },
  unknown_canonicalization_rule: {
    tier: 'attention',
    label: 'Unrecognized canonicalization rule',
    detail:
      'This package names a canonicalization rule this verifier does not recognize, so its content hash cannot be recomputed.',
  },
};

// --- #4 Content hash verification (THE load-bearing split) ---------------

export const CONTENT_HASH_SIGNALS: Record<ContentHashStatus, TrustSignalDescriptor> = {
  ok: {
    tier: 'verified',
    label: 'Content matches its fingerprint',
    detail: 'The off-log content hashes to the value the signature covers.',
  },
  // Load-bearing: applies to EVERY pre-v0.1 package. Must read calm.
  legacy_relabeled: {
    tier: 'normal',
    label: 'Earlier-format content fingerprint',
    detail:
      'This package predates multi-hash content fingerprints; its original single hash is shown as-is, and its integrity is established by the envelope check.',
  },
  // Load-bearing: the same check as legacy_relabeled, opposite tier — off-log
  // content was altered after signing.
  content_hash_mismatch: {
    tier: 'alarm',
    label: 'Content does not match its fingerprint',
    detail:
      'The off-log content does not hash to the signed value — it may have been altered.',
  },
  unresolved_rule: {
    tier: 'attention',
    label: 'Content hash not recomputed (unknown rule)',
    detail:
      'The canonicalization rule could not be resolved, so the content hash was not recomputed.',
  },
  contentHash_no_supported_algorithm: {
    tier: 'attention',
    label: 'Content hash uses an unsupported algorithm',
    detail:
      'The content fingerprint lists only hash algorithms this verifier cannot compute, so it could not be confirmed.',
  },
  // verify-core 0.10.0: raw-bytes/v1 over a BlobRef output whose file could
  // not be obtained, so its bytes were not hashed. Unconfirmed, not altered.
  // This instance publishes no raw-bytes/v1 package; the status is mapped
  // because the union carries it (the wording follows typedstandards.org's).
  content_bytes_unavailable: {
    tier: 'attention',
    label: 'Content file not checked',
    detail:
      'The file this package fingerprints could not be obtained, so its bytes were not hashed and the content fingerprint was not checked.',
  },
};

// --- #5 Trust-registry verdict (keyTrust) --------------------------------

export const KEY_TRUST_SIGNALS: Record<KeyTrustStatus, TrustSignalDescriptor> = {
  active: {
    tier: 'verified',
    label: 'Signed with an active registered key',
    detail: 'The signing key is listed and active in our published trust registry.',
  },
  deprecated_valid: {
    tier: 'normal',
    label: 'Signed before the key was rotated out',
    detail:
      'The signing key has since been rotated out, but this package was signed while it was still valid.',
  },
  deprecated_invalid: {
    tier: 'alarm',
    label: 'Not shown to be signed before the key was rotated out',
    detail:
      'The signing key was deprecated, and no verified timestamp or log time shows that this package was signed before that — it is not trusted.',
  },
  revoked: {
    tier: 'alarm',
    label: 'Signed with a revoked key',
    detail: 'The signing key has been revoked — this package is not trusted.',
  },
  // verify-core 0.18.0 (spec §8.3.3): the entry that decides has a status the
  // specification does not define.
  unknown_status: {
    tier: 'alarm',
    label: 'Signing key listed with an undefined status',
    detail:
      'The trust registry lists the signing key with a status other than active, deprecated or revoked — this package is not trusted.',
  },
  unknown_key: {
    tier: 'alarm',
    label: 'Signing key not in the trust registry',
    detail:
      'The trust registry does not list the signing key — this package is not trusted.',
  },
  registry_unavailable: {
    tier: 'attention',
    label: 'Trust registry could not be reached',
    detail: 'The trust registry could not be loaded, so the key status was not checked.',
  },
  // Load-bearing: any package signed with an embedded key that carries no
  // registry kid — genuinely-old packages AND recent ones signed before kid
  // storage. This line must read calm; the summary still names it as not
  // affirmed (`summarizeIntegrity`). Speaks ONLY to key trust (P7): the signature
  // itself is check #2 and is never asserted here (older copy claimed "its
  // signature verified against its embedded key", which contradicted a #2
  // failure on any no-kid package whose signature did not verify).
  legacy_embedded: {
    tier: 'normal',
    label: 'Signed with an embedded key (not in the trust registry)',
    detail:
      'The signature uses an embedded public key that is not listed in our published trust registry, so the registry cannot vouch for it.',
  },
  // verify-core 0.10.0 (hub ADR-0030): a pseudonymous signer whose identifier
  // is derived from its signing key. Calm, never `verified`: the identifier
  // proves the same key signed, not who holds it.
  self_certified: {
    tier: 'normal',
    label: 'Signed with a self-certifying key',
    detail:
      "The signer's identifier is derived from the signing key, so it proves that the same key signed everything under this identifier, not who holds the key. No registry vouches for it.",
  },
};

/**
 * Prominent reading for a package with NO signing key at all. The verify route
 * emits `keyTrust: null` only for an unsigned package (it co-occurs with
 * `signatureValid: null`). Deliberately elevated from calm Normal to Attention
 * in S3a P3 (ADR-0020 §Consequences guard 2, "mandatory labeling"). It speaks
 * to key trust alone: with no key there is nothing to look up, which is
 * unconfirmed. That no signature was supplied rejects the record, and check #2
 * says so (`SIGNATURE_SIGNALS.null`, Alarm). Defined here, not hand-rolled in
 * the component, so the tier decision keeps a single source of truth.
 */
export const NO_SIGNING_KEY_SIGNAL: TrustSignalDescriptor = {
  tier: 'attention',
  label: 'No signing key',
  detail:
    'This package carries no signing key — it was produced by an instance running in the unsigned dev tier, so its origin is not cryptographically attributable and there is nothing to check against the trust registry.',
};

/** Resolve the trust-registry verdict, folding the unsigned (`null`) case into
 *  `NO_SIGNING_KEY_SIGNAL` so consumers never branch on a missing key. */
export function resolveKeyTrust(
  keyTrust: { status: KeyTrustStatus } | null | undefined,
): TrustSignalDescriptor {
  return keyTrust ? KEY_TRUST_SIGNALS[keyTrust.status] : NO_SIGNING_KEY_SIGNAL;
}

// --- #6 Envelope key id against the signed package -----------------------
//
// The envelope is not covered by the signature and `metadata.signingKeyId` is,
// so a difference rejects the record (section 8.3.1). An id the package does not
// state is unconfirmed; no envelope id leaves nothing to compare.

export const SIGNING_KEY_ID_SIGNALS: Record<SigningKeyIdConsistencyStatus, TrustSignalDescriptor> = {
  ok: {
    tier: 'verified',
    label: 'Envelope key id matches the signed package',
    detail: 'The signature envelope’s kid equals the metadata.signingKeyId inside the signed package.',
  },
  signingKeyId_mismatch: {
    tier: 'alarm',
    label: 'Envelope key id does not match the signed package',
    detail:
      'The signature envelope’s kid differs from the metadata.signingKeyId the package signs. The envelope is not covered by the signature, so it may have been changed after signing — do not trust.',
  },
  signingKeyId_absent: {
    tier: 'attention',
    label: 'Envelope key id not bound by the package',
    detail:
      'The signature envelope carries a kid, but the signed package states no metadata.signingKeyId, so nothing signed confirms it. The standard requires the field; its absence is unconfirmed, not evidence of a change.',
  },
  kid_absent: {
    tier: 'normal',
    label: 'No envelope key id to compare',
    detail:
      'The signature envelope carries no kid, so there is nothing to compare. Earlier-format packages carry none, and it is optional for a signer whose identifier is derived from its key.',
  },
};

// --- #7 Timestamp validity (hasTimestamp, rfc3161) -----------------------
//
// Read from the token's own verdict, not its presence. Which reasons reject and
// which are a limit of this verifier is the library's `RFC3161_REASON_STATUS`; a
// token that did not verify for no reason it holds is `unconfirmed`, as the
// library reads it.

export const TIMESTAMP_KEYS = ['verified', 'failed', 'unconfirmed', 'absent'] as const;
export type TimestampKey = (typeof TIMESTAMP_KEYS)[number];

export const TIMESTAMP_SIGNALS: Record<TimestampKey, TrustSignalDescriptor> = {
  verified: {
    tier: 'verified',
    label: 'Timestamped',
    detail:
      'Carries an RFC 3161 timestamp token, cryptographically chain-verified to the pinned FreeTSA root — fixing when these bytes existed.',
  },
  failed: {
    tier: 'alarm',
    label: 'Timestamp did not verify',
    detail:
      'A timestamp token is present, but its TSA signature or certificate chain did not verify against the pinned root.',
  },
  unconfirmed: {
    tier: 'attention',
    label: 'Timestamp not confirmed against a pinned authority',
    detail:
      'A timestamp token is present, but this verifier could not confirm it against an authority it pins: the authority, its chain, or an algorithm is outside what this verifier pins or checks. That is a limit of this verifier, not a fault found in the token.',
  },
  absent: {
    tier: 'normal',
    label: 'No timestamp',
    detail: 'This package carries no timestamp token (common for earlier-format packages).',
  },
};
export function resolveTimestamp(
  r: Pick<VerifyResult, 'hasTimestamp' | 'rfc3161'>,
): TrustSignalDescriptor {
  if (!r.hasTimestamp) return TIMESTAMP_SIGNALS.absent;
  if (r.rfc3161?.verified) return TIMESTAMP_SIGNALS.verified;
  const reason = r.rfc3161?.reason;
  return TIMESTAMP_SIGNALS[
    reason !== undefined && Object.hasOwn(RFC3161_REASON_STATUS, reason)
      ? RFC3161_REASON_STATUS[reason]
      : 'unconfirmed'
  ];
}

// --- #8 Transparency-log inclusion (rekorCheck: one status) --------------
//
// A log that cannot be reached, a proof that is incomplete and a log this
// verifier does not pin are unconfirmed. A proof supplied that does not hold for
// this package rejects it. The library decides which it is.

export const REKOR_SIGNALS: Record<RekorCheckStatus, TrustSignalDescriptor> = {
  included: {
    tier: 'verified',
    label: 'Recorded in a public transparency log',
    detail:
      'Merkle inclusion verified offline against the log’s signed checkpoint — this entry is in a log the Sigstore key vouches for.',
  },
  matched: {
    tier: 'verified',
    label: 'Recorded in a public transparency log',
    detail:
      'A matching entry was confirmed in the Sigstore Rekor transparency log (entry-hash parity; no inclusion proof was carried for offline recomputation).',
  },
  failed: {
    tier: 'alarm',
    label: 'Transparency-log proof did not verify',
    detail:
      'A transparency-log proof is supplied and does not hold for this package: the entry is another package’s, its path does not lead to the stated root, or the log’s signed checkpoint does not match it.',
  },
  unconfirmed: {
    tier: 'attention',
    label: 'Transparency-log entry not confirmed',
    detail:
      'This package references a transparency-log entry that could not be confirmed: the log may be unreachable, the proof incomplete, or the log one this verifier does not pin.',
  },
  absent: {
    tier: 'normal',
    label: 'Not in a transparency log',
    detail: 'This package was not recorded in a public transparency log.',
  },
};
export const resolveRekor = (check: { status: RekorCheckStatus }): TrustSignalDescriptor =>
  REKOR_SIGNALS[check.status];

// --- #9 BlobRef integrity (blobRefsVerified: boolean | null) -------------

export const BLOB_REFS_SIGNALS: Record<TriStateKey, TrustSignalDescriptor> = {
  true: {
    tier: 'verified',
    label: 'Referenced content verified',
    detail: 'Every externally-stored field matched its embedded fingerprint.',
  },
  false: {
    tier: 'alarm',
    label: 'Referenced content failed verification',
    detail: 'At least one externally-stored field did not match its fingerprint.',
  },
  null: {
    tier: 'normal',
    label: 'No referenced content',
    detail: 'This package stores all fields inline; there is nothing to fetch.',
  },
};

/** #9 when every reference that failed could not be fetched: an availability
 *  problem, at the tier #1 and #4 give the same fact. */
export const BLOB_REFS_UNAVAILABLE_SIGNAL: TrustSignalDescriptor = {
  tier: 'attention',
  label: 'Referenced content could not be retrieved',
  detail:
    'At least one externally-stored field could not be fetched, so its bytes were not checked against its fingerprint. This is an availability problem, not proof of alteration.',
};

export function resolveBlobRefs(
  r: Pick<VerifyResult, 'blobRefsVerified' | 'blobRefs'>,
): TrustSignalDescriptor {
  const failed = r.blobRefs.filter((ref) => !ref.ok);
  return failed.length > 0 && failed.every((ref) => ref.reason === 'fetch_failed')
    ? BLOB_REFS_UNAVAILABLE_SIGNAL
    : BLOB_REFS_SIGNALS[triKey(r.blobRefsVerified)];
}

/**
 * #9 BlobRef per-reference failure reasons: each explains a reference that did
 * not check. A malformed reference, or one whose file was fetched and has the
 * wrong size or hash, rejects the record. `fetch_failed` does not: nothing was
 * read, so nothing was found altered.
 */
export const BLOB_REF_REASON_SIGNALS: Record<BlobRefVerifyReason, TrustSignalDescriptor> = {
  invalid_ref: {
    tier: 'alarm',
    label: 'Malformed content reference',
    detail: 'A referenced field does not carry a valid blob reference.',
  },
  fetch_failed: {
    tier: 'attention',
    label: 'Referenced content could not be retrieved',
    detail:
      'A referenced blob could not be fetched, so its integrity was not checked. This is an availability problem, not proof of alteration.',
  },
  size_mismatch: {
    tier: 'alarm',
    label: 'Referenced content is the wrong size',
    detail: 'A referenced blob does not match the size the package commits to.',
  },
  hash_mismatch: {
    tier: 'alarm',
    label: 'Referenced content does not match its fingerprint',
    detail: 'A referenced blob does not hash to the value the package commits to.',
  },
};

// --- #10 Lifecycle state -------------------------------------------------
//
// Lifecycle is a separate axis from cryptographic integrity (P7). Neither state
// is an integrity verdict, so both are calm. Whether lifecycle renders in the
// verify panel at all is left to #111 (the note explains the reasoning).

export const LIFECYCLE_STATE_SIGNALS: Record<LifecycleStatus, TrustSignalDescriptor> = {
  active: {
    tier: 'normal',
    label: 'Active',
    detail: 'This package has not been withdrawn.',
  },
  // NOT alarm — a withdrawal is a legitimate signed action. Prominence (a banner)
  // is the detail page's job, not the tier's.
  withdrawn: {
    tier: 'normal',
    label: 'Withdrawn by the publisher',
    detail:
      'The publisher has withdrawn this package — a legitimate signed action. The reason is shown with the package.',
  },
  // verify-core 0.13.0: the same tier as `withdrawn` — a supersession is a
  // legitimate signed action. This instance emits no supersession today.
  superseded: {
    tier: 'normal',
    label: 'Superseded by the publisher',
    detail:
      'The publisher has replaced this package with a newer one and signed that replacement. This package’s own signature still verifies.',
  },
};

export const LIFECYCLE_SOURCE_SIGNALS: Record<LifecycleSource, TrustSignalDescriptor> = {
  'attestation-chain': {
    tier: 'verified',
    label: 'Lifecycle confirmed from signed transitions',
    detail: 'Status was derived from independently-verified, signed lifecycle events.',
  },
  'legacy-columns': {
    tier: 'normal',
    label: 'Lifecycle from earlier-format records',
    detail: 'Status was derived from pre-attestation lifecycle records.',
  },
  none: {
    tier: 'normal',
    label: 'No lifecycle changes',
    detail: 'No withdrawal or reinstatement has been recorded.',
  },
};

// #10 per-attestation signals. Integrity of a lifecycle event (signature,
// node-id) alarms when false — a forged or altered transition. The signer-match,
// timestamp, and Rekor checks are NOT failures when false: a non-signer-matched
// attestation is a legitimately-surfaced third-party event (§8.10.3 retention
// asymmetry — it is shown but does not move the publisher's status), and the
// timestamp / Rekor checks are supplementary. (See the note's deviation log: the
// brief grouped signer-match with the integrity checks; the retention-asymmetry
// semantics and the existing verify.ts test place it at Normal.)
export const LIFECYCLE_ATTESTATION_SIGNATURE_SIGNALS: Record<
  TriStateKey,
  TrustSignalDescriptor
> = {
  true: { tier: 'verified', label: 'Lifecycle event signature verifies' },
  false: {
    tier: 'alarm',
    label: 'Lifecycle event signature does not verify',
    detail:
      'A withdrawal or reinstatement claims a signature that does not validate — a forged transition.',
  },
  null: {
    tier: 'alarm',
    label: 'Lifecycle event unsigned',
    detail:
      'A lifecycle event names this record and carries no signature, so nothing shows that its signer made it.',
  },
};
export const LIFECYCLE_ATTESTATION_NODE_ID_SIGNALS: Record<BiStateKey, TrustSignalDescriptor> = {
  true: { tier: 'verified', label: 'Lifecycle event intact' },
  false: {
    tier: 'alarm',
    label: 'Lifecycle event has been altered',
    detail: 'A lifecycle event does not hash to its recorded id — it may have been tampered with.',
  },
};
export const LIFECYCLE_ATTESTATION_SIGNER_MATCH_SIGNALS: Record<
  BiStateKey,
  TrustSignalDescriptor
> = {
  true: { tier: 'verified', label: 'Lifecycle event from the publisher' },
  false: {
    tier: 'normal',
    label: 'Lifecycle event from a different signer',
    detail:
      'A third party attested this transition; per the standard it is shown but does not change the status the publisher sets.',
  },
};
export const LIFECYCLE_ATTESTATION_TIMESTAMP_SIGNALS: Record<BiStateKey, TrustSignalDescriptor> = {
  true: { tier: 'verified', label: 'Lifecycle event timestamped' },
  false: {
    tier: 'normal',
    label: 'Lifecycle event not timestamped',
    detail: 'A supplementary check; its absence does not affect the transition.',
  },
};
export const LIFECYCLE_ATTESTATION_REKOR_SIGNALS: Record<BiStateKey, TrustSignalDescriptor> = {
  true: { tier: 'verified', label: 'Lifecycle event in a transparency log' },
  false: {
    tier: 'normal',
    label: 'Lifecycle event not in a transparency log',
    detail: 'A supplementary check; its absence does not affect the transition.',
  },
};

/** #10: a carried event, or an entry, that was not affirmed and changes no
 *  status. Each is Attention; none rejects the record (sections 8.8.1, 8.10.1
 *  and 8.12.3). */
export const LIFECYCLE_NOT_AFFIRMED_SIGNALS = {
  otherRecord: {
    tier: 'attention',
    label: 'Lifecycle event names another record',
    detail:
      'A lifecycle event carried with this record names a different record, so it was set aside and does not change the status.',
  },
  entryWithoutEvent: {
    tier: 'attention',
    label: 'Lifecycle entry carries no event',
    detail:
      'An entry in the lifecycle events carried with this record holds no event, so it was set aside and does not change the status.',
  },
  reinstatementUnmatched: {
    tier: 'attention',
    label: 'Reinstatement does not lift the withdrawal',
    detail:
      'A reinstatement from the publisher does not name the latest withdrawal before it, or one of the two has a creation time that cannot be read, so it does not change the status.',
  },
  publisherKeyUnbound: {
    tier: 'attention',
    label: 'Lifecycle event key not bound to the publisher',
    detail:
      'The event names the publisher, but its signing key is not bound to the publisher, so it does not change the status. A key the publisher rotated to reads the same way when it cannot be bound here.',
  },
  missingField: {
    tier: 'attention',
    label: 'Lifecycle event lacks a required field',
    detail:
      'The event names the publisher but lacks a field the standard requires of its sub-type, so it does not change the status.',
  },
  // This site's own: a statement its index lists whose signed bytes it could
  // not read, or an index it could not query (`lifecycleHistoryState`).
  historyUnreadable: {
    tier: 'attention',
    label: 'Status history could not be read in full',
    detail:
      'This record’s status history could not be read in full, so the status shown may be out of date.',
  },
} as const satisfies Record<string, TrustSignalDescriptor>;

/**
 * The #10 lines a result adds to the glance. The status itself is a separate
 * axis (P7) with its own page surface, so a withdrawal adds none; a third
 * party's event adds none either (section 8.10.3). What is read here is whether
 * the events hold and were all affirmed.
 */
export function lifecycleSignals(
  lifecycle: LifecycleResolution,
  historyState?: LifecycleHistoryState,
): TrustSignalDescriptor[] {
  const out: TrustSignalDescriptor[] = [];
  const failed = lifecycle.failedAttestations ?? [];
  if (failed.some((f) => !f.nodeIdMatches)) out.push(LIFECYCLE_ATTESTATION_NODE_ID_SIGNALS.false);
  if (failed.some((f) => f.signatureValid === false)) out.push(LIFECYCLE_ATTESTATION_SIGNATURE_SIGNALS.false);
  if (failed.some((f) => f.signatureValid === null)) out.push(LIFECYCLE_ATTESTATION_SIGNATURE_SIGNALS.null);
  const own = lifecycle.chain.filter((v) => v.namesTarget === true);
  if (own.some((v) => v.keyBound === false)) out.push(LIFECYCLE_NOT_AFFIRMED_SIGNALS.publisherKeyUnbound);
  if (own.some((v) => (v.missingFields?.length ?? 0) > 0)) out.push(LIFECYCLE_NOT_AFFIRMED_SIGNALS.missingField);
  if (lifecycle.unmatchedReinstatements?.length) out.push(LIFECYCLE_NOT_AFFIRMED_SIGNALS.reinstatementUnmatched);
  if (lifecycle.otherRecordAttestations) out.push(LIFECYCLE_NOT_AFFIRMED_SIGNALS.otherRecord);
  // A statement that could not be fetched is handed on as an entry with no
  // event, so the two readings are one fact here and are said once.
  if (historyState === 'unreadable') out.push(LIFECYCLE_NOT_AFFIRMED_SIGNALS.historyUnreadable);
  else if (lifecycle.entriesWithoutNode) out.push(LIFECYCLE_NOT_AFFIRMED_SIGNALS.entryWithoutEvent);
  return out;
}

// --- #11 captureMethod LABEL (informational — NO tier) -------------------
//
// Check #11 is not a pass/fail signal: `metadata.captureMethod` is a
// signature-covered LABEL describing HOW the bytes were captured (spec §8.6 /
// §9.2 #11 — "signed ≠ verbatim"). It is rendered as a neutral informational
// label adjacent to the signature verdict (#111's job), never assigned a tier.
// These strings give each captureMethod value a plain-language reading (P9).
export const CAPTURE_METHOD_LABELS: Record<CaptureMethod, string> = {
  'chat-flow-stream': 'Captured from the live chat as the analysis was generated.',
  'claude-code-jsonl-readback': 'Reconstructed from the Claude Code session transcript.',
  'claude-code-self-report':
    'Summarized by the AI from its own session memory (deprecated capture method).',
};

/**
 * Resolve the plain-language capture-method reading rendered as a neutral label
 * beside the signature verdict (#111). Returns `null` when there is nothing to
 * show — a pre-ADR-0003 package with no captureMethod, or an unrecognized value
 * — so the consumer simply omits the line (no noise on legacy packages).
 *
 * `datHere` is a preserved special case (ADR-0004): the 2026-05-19 reframe moved
 * datHere out of captureMethod into a separate contentProfile column, but legacy
 * pre-reframe records may still carry it here. It is surfaced as a legacy value
 * with an ADR-0004 annotation, never treated as a real capture method.
 */
export function resolveCaptureMethodLabel(method: string | null | undefined): string | null {
  if (!method) return null;
  const known = (CAPTURE_METHOD_LABELS as Record<string, string | undefined>)[method];
  if (known) return known;
  if (method === 'datHere') {
    return 'Recorded with a legacy datHere capture method (pre-ADR-0004 reframe); the content profile now carries this distinction.';
  }
  return null;
}

// --- #12 type resolution -------------------------------------------------

export const TYPE_RESOLUTION_SIGNALS: Record<TypeResolutionStatus, TrustSignalDescriptor> = {
  ok: { tier: 'verified', label: 'Node type recognized' },
  implicit: {
    tier: 'normal',
    label: 'Node type inferred (earlier-format package)',
    detail: 'This package predates explicit type labeling; it is read as a standard analysis.',
  },
  unknown_type: {
    tier: 'attention',
    label: 'Unrecognized node type',
    detail: 'This package declares a type this verifier does not recognize. It is shown, not rejected.',
  },
};

// --- #14 signer identity ↔ registry cross-check --------------------------

export const SIGNER_IDENTITY_SIGNALS: Record<SignerIdentityCheckStatus, TrustSignalDescriptor> = {
  ok: {
    tier: 'verified',
    label: 'Signer identity matches the registry',
    detail:
      'The stated signer matches the identity our registry records for the signing key.',
  },
  signer_identity_mismatch: {
    tier: 'alarm',
    label: 'Signer identity does not match the registry',
    detail:
      'The stated signer does not match the identity bound to the signing key — do not trust.',
  },
  no_signer: {
    tier: 'normal',
    label: 'No stated signer (earlier-format package)',
    detail:
      'This package predates identity binding; the signer is derived from the registry and the cross-check is skipped.',
  },
  no_registry_identity: {
    tier: 'normal',
    label: 'Registry has no identity for this key',
    detail: 'The registry entry for this key predates identity binding, so the cross-check is skipped.',
  },
  // verify-core 0.10.0 (hub ADR-0030): under a key-derived identifier `ok`
  // ("matches the registry") is never reported; a derived match has its own
  // row, and a mismatch is fatal.
  key_derived_match: {
    tier: 'normal',
    label: 'Signer identifier matches the signing key',
    detail:
      'The identifier is derived from the key that signed this package. This shows the same key signed anything else under this identifier, and nothing about who holds it.',
  },
  key_derived_mismatch: {
    tier: 'alarm',
    label: 'Signer identifier does not match the signing key',
    detail:
      'The stated signer’s identifier is not the one derived from the key that signed this package — do not trust.',
  },
};

// --- #15 captureMethod per-profile vocabulary conformance ----------------

export const CAPTURE_METHOD_VOCAB_SIGNALS: Record<
  CaptureMethodVocabStatus,
  TrustSignalDescriptor
> = {
  ok: { tier: 'verified', label: 'Capture method recognized for this profile' },
  // Rejects the record (section 9.1.1, row #15), so it is Alarm.
  captureMethod_unknown: {
    tier: 'alarm',
    label: 'Capture method not recognized for this profile',
    detail:
      'The capture-method label is not in the vocabulary that this profile declares, and the standard rejects a record whose label is not.',
  },
  producerProfile_bundle_unresolved: {
    tier: 'normal',
    label: 'Producer profile not resolved',
    detail:
      'The producer profile could not be resolved, so its capture-method vocabulary was not checked. The label is preserved.',
  },
  no_capture_method: {
    tier: 'normal',
    label: 'No capture method (earlier-format package)',
    detail: 'This package predates capture-method labeling.',
  },
};

// --- #16 content profile -------------------------------------------------

export const CONTENT_PROFILE_SIGNALS: Record<ContentProfileStatus, TrustSignalDescriptor> = {
  ok: {
    tier: 'verified',
    label: 'Content profile recognized',
    detail: 'The content profile is a known value and agrees with the producer profile.',
  },
  contentProfile_absent: {
    tier: 'normal',
    label: 'No content profile stated (read as default)',
    detail: 'This package carries no content-profile label, which the standard reads as “default”.',
  },
  contentProfile_unknown: {
    tier: 'attention',
    label: 'Unrecognized content profile',
    detail:
      'This package names a content profile this verifier does not recognize. The label is signature-covered, so this is an unrecognized value, not an alteration. It is shown, not rejected.',
  },
  contentProfile_inconsistent: {
    tier: 'attention',
    label: 'Content profile contradicts the producer profile',
    detail:
      'The content-profile label and the producer profile disagree, so this package is malformed. Both labels are signature-covered, so this is a producer error, not evidence of alteration; the envelope and signature checks are unaffected.',
  },
};

// --- #17 system prompt carried -------------------------------------------

export const SYSTEM_PROMPT_SIGNALS: Record<SystemPromptStatus, TrustSignalDescriptor> = {
  ok: {
    tier: 'verified',
    label: 'System prompt carried',
    detail:
      'This package declares the datHere content profile and carries the system prompt’s text, inline or as a referenced file (#9 checks a referenced file). This check does not establish that the text is the prompt the AI ran under.',
  },
  skillText_absent: {
    tier: 'attention',
    label: 'System prompt not carried',
    detail:
      'This package declares the datHere content profile, which requires the system prompt’s text, and does not carry it. This is a producer omission, not evidence of alteration; the envelope, signature and notebook checks are unaffected.',
  },
  not_applicable: {
    tier: 'normal',
    label: 'No system prompt required',
    detail:
      'This package does not declare the datHere content profile, so the standard does not require it to carry the system prompt’s text.',
  },
};

// --- Overall integrity glance — #113 -------------------------------------
//
// ADR-0013 / Q46 splits verification rendering by disclosure depth: the
// publishing host renders only a GLANCE (this summary); the full §9.2
// per-check "show the math" is delegated to the neutral verifier at
// typedstandards.org/verify. The glance answers the specification's one
// question first (v0.1.21 section 9.1.1): does a check reject the record? The
// verify library's `rejectingChecks` answers it, so no list of what rejects is
// kept here. The tiers above, and whether the signing key is confirmed, decide
// only whether a record that is not rejected reads "Verified" or "Verified,
// with caveats", and which checks are named.
//
// Why Normal → Verified (not its own glance state): a pre-v0.1 legacy package
// has many Normal checks (legacy_relabeled, no timestamp, …) that are expected,
// and none of them puts a caveat on the line (§3 of the design note). The
// Normal-tier back-compat nuance lives in the delegated per-check verifier, not
// in the one-line in-page glance (P5: glance here, detail there).
//
// Check #5 is the exception. "Verified" says whose key signed, so it needs a
// key the registry lists as active, as the independent verifier's headline
// does. A key that was rotated out, is embedded and not listed, or certifies
// itself keeps its own calm tier, and the line reads "Verified, with caveats"
// and names it.

/** The overall-integrity summary states: labels RULED, read after `CHECKS`.
 *  Disclosure, never validation (P1): "Verified" speaks to the
 *  cryptographic/structural checks, never to whether the analysis is correct.
 *  `caveats` and `failed` carry no sentence of their own: `summarizeIntegrity`
 *  names the checks. */
export const OVERALL_INTEGRITY_SIGNALS = {
  verified: {
    tier: 'verified',
    label: 'Verified',
    detail: 'The integrity checks ran cleanly. You can re-run them yourself in the independent verifier.',
  },
  caveats: { tier: 'attention', label: 'Verified, with caveats' },
  failed: { tier: 'alarm', label: 'Verification failed' },
  unsigned: {
    tier: 'alarm',
    label: 'Not signed',
    detail: 'No signature was supplied with this record, so it is rejected.',
  },
  unretrieved: {
    tier: 'attention',
    label: 'Content could not be retrieved',
    detail:
      'The package’s bytes could not be fetched, so the envelope hash was not recomputed. This is an availability problem, not proof of alteration.',
  },
} as const satisfies Record<string, TrustSignalDescriptor>;

/** The verify-result members the glance reads: the ones `rejectingChecks`
 *  reads, and whether the record's status history was read in full. A subset of
 *  the verify route's reply, so the fetched reply passes straight in. */
export type IntegrityGlanceInput = Pick<
  VerifyResult,
  | 'envelopeIntegrity'
  | 'signatureValid'
  | 'signatureFailReason'
  | 'contentCanonicalization'
  | 'contentHash'
  | 'keyTrust'
  | 'signingKeyIdConsistency'
  | 'hasTimestamp'
  | 'rfc3161'
  | 'rekorCheck'
  | 'blobRefsVerified'
  | 'blobRefs'
  | 'lifecycle'
  | 'typeResolution'
  | 'signerIdentity'
  | 'captureMethodVocab'
  | 'contentProfile'
  | 'systemPrompt'
> & { lifecycleHistoryState?: LifecycleHistoryState };

/**
 * Collect the per-check descriptors the glance names, in the order of their
 * §9.2 numbers. A withdrawal is not among them: the status is a separate axis
 * from cryptographic integrity (P7) with its own page surface (the withdrawal
 * banner and the Status History); see `lifecycleSignals` for what #10 adds.
 */
export function collectIntegrityDescriptors(r: IntegrityGlanceInput): TrustSignalDescriptor[] {
  const d: TrustSignalDescriptor[] = [
    resolveEnvelopeIntegrity(r.envelopeIntegrity),
    resolveSignature(r.signatureValid),
  ];
  if (r.contentCanonicalization)
    d.push(CONTENT_CANONICALIZATION_SIGNALS[r.contentCanonicalization.status]);
  if (r.contentHash) d.push(CONTENT_HASH_SIGNALS[r.contentHash.status]);
  d.push(resolveKeyTrust(r.keyTrust));
  if (r.signingKeyIdConsistency) d.push(SIGNING_KEY_ID_SIGNALS[r.signingKeyIdConsistency.status]);
  d.push(resolveTimestamp(r), resolveRekor(r.rekorCheck), resolveBlobRefs(r));
  d.push(...lifecycleSignals(r.lifecycle, r.lifecycleHistoryState));
  if (r.typeResolution) d.push(TYPE_RESOLUTION_SIGNALS[r.typeResolution.status]);
  if (r.signerIdentity) d.push(SIGNER_IDENTITY_SIGNALS[r.signerIdentity.status]);
  if (r.captureMethodVocab) d.push(CAPTURE_METHOD_VOCAB_SIGNALS[r.captureMethodVocab.status]);
  if (r.contentProfile) d.push(CONTENT_PROFILE_SIGNALS[r.contentProfile.status]);
  if (r.systemPrompt) d.push(SYSTEM_PROMPT_SIGNALS[r.systemPrompt.status]);
  return d;
}

/**
 * Roll the checks into ONE overall glance (#113), in this order: a check that
 * rejects the record, other than a missing signature; no signature supplied;
 * bytes that could not be fetched; a check that was not affirmed; none of
 * these. A check was not affirmed when its tier is Attention, and check #5 also
 * whenever its status is not `active`, whatever its tier. The checks behind
 * "failed" and "with caveats" are named by their labels.
 */
export function summarizeIntegrity(r: IntegrityGlanceInput): TrustSignalDescriptor {
  const checks = collectIntegrityDescriptors(r);
  const labelsOf = (which: (c: TrustSignalDescriptor) => boolean) => [
    ...new Set(checks.filter(which).map((c) => c.label)),
  ];
  // `rejectingChecks` is typed over the whole result; it reads the members of
  // `IntegrityGlanceInput` and no other.
  const rejecting = rejectingChecks(r as VerifyResult);

  if (rejecting.some((c) => c.status !== 'no_signature')) {
    // A rejecting result with no label of its own is still named, by number.
    const labels = labelsOf((c) => c.tier === 'alarm');
    const names = labels.length > 0 ? labels : [...new Set(rejecting.map((c) => `check ${c.check}`))];
    return { ...OVERALL_INTEGRITY_SIGNALS.failed, detail: `Did not pass: ${names.join(', ')}.` };
  }
  if (rejecting.length > 0) return OVERALL_INTEGRITY_SIGNALS.unsigned;

  const keyNotConfirmed = r.keyTrust?.status === 'active' ? null : resolveKeyTrust(r.keyTrust);
  const unconfirmed = labelsOf(
    (c) => (c.tier === 'attention' || c === keyNotConfirmed) && c !== ENVELOPE_INTEGRITY_SIGNALS.unfetchable,
  );
  const notAffirmed = `Not affirmed: ${unconfirmed.join(', ')}.`;
  if (checks.includes(ENVELOPE_INTEGRITY_SIGNALS.unfetchable)) {
    const { detail, ...summary } = OVERALL_INTEGRITY_SIGNALS.unretrieved;
    return { ...summary, detail: unconfirmed.length > 0 ? `${detail} ${notAffirmed}` : detail };
  }
  if (unconfirmed.length > 0) return { ...OVERALL_INTEGRITY_SIGNALS.caveats, detail: notAffirmed };
  return OVERALL_INTEGRITY_SIGNALS.verified;
}

// --- notebookProvenance (honest execution label) -------------------------
//
// Not a verify-library status: `metadata.extensions["org.civicaitools.notebook"]
// .provenance` distinguishes a notebook executed in a signed sandbox from a
// skeleton that reproduces the steps without running them (per open-questions
// Q31). Both readings are honest and calm — neither is a failure. Canonical list
// kept here because the value is a notebook-author concept, not a verify.ts type.
//
// BOTH VALUES ARE NOW WRITTEN (#401). `'executed'` is stamped by the executed
// pipeline (`notebook-author/synthesize.ts`); `'skeleton'` was reserved with no
// writer for two waves, which is what made a skeleton in a signed package
// indistinguishable from a package that predates the field — the skeleton
// generator (`src/lib/notebook.ts`) stamps it now. The two are named constants
// rather than bare members of the array so a producer writes the vocabulary's
// own value instead of a literal that can drift away from it.
//
// THIS ARRAY IS THE PRODUCER'S ASSERTIONS AND NOTHING ELSE. A package carrying
// neither key asserts nothing, and "nothing" is a reading, not a third producer
// value — it therefore does NOT appear here, and the `Record<NotebookProvenance,
// …>` coverage below stays total by construction. The reading lives in
// `notebook-author/notebook-provenance-reading.ts`.
export const NOTEBOOK_PROVENANCE_EXECUTED = 'executed';
export const NOTEBOOK_PROVENANCE_SKELETON = 'skeleton';
export const NOTEBOOK_PROVENANCE_VALUES = [
  NOTEBOOK_PROVENANCE_EXECUTED,
  NOTEBOOK_PROVENANCE_SKELETON,
] as const;
export type NotebookProvenance = (typeof NOTEBOOK_PROVENANCE_VALUES)[number];

export const NOTEBOOK_PROVENANCE_SIGNALS: Record<NotebookProvenance, TrustSignalDescriptor> = {
  executed: {
    tier: 'normal',
    label: 'Executed in a signed sandbox',
    detail:
      'The notebook was run end-to-end in a signed sandbox; its outputs are the executed results.',
  },
  // The label is in the reader's words, not the code path's (#416; #434, D7 = B).
  // "Skeleton" names the generator that writes this notebook without running
  // it, and a reader has no reason to know that word (design-principles
  // Principle 9). "Executed" stays: it is the word the other reading and the
  // rest of the page use for running. The VALUE `skeleton` is what a package
  // carries and is unchanged; the label reaches no signed byte.
  // `notebook-provenance-copy.test.ts` pins the words.
  skeleton: {
    tier: 'normal',
    label: 'Analysis notebook (not executed)',
    detail:
      'The notebook reproduces the steps but was not executed; its outputs were not regenerated.',
  },
};

// --- Checks not emitted as discrete status fields today ------------------
//
// Spec check #13 (nodeId cross-check) is NOT surfaced by the verify route as a
// discrete status code — it returns `nodeId` only as a recomputed hash string —
// and it rejects nothing. It has no runtime map here, and the coverage test
// asserts only the codes the route actually emits.

// --- Review signature status (attestation_packages) ----------------------
//
// Per-review signing disclosure for the rows in `attestation_packages` — the
// reviews and machine attestations attached to a record. Migration 0016 added
// the `signature` / `signing_key_id` / `rfc3161_timestamp` / `signed_at` /
// `unsigned_reason` columns; before it, the route computed a signature and
// discarded it, so every row written until then was genuinely unsigned. P2's
// backfill signed those rows, stamping `signed_at` with when it actually ran
// rather than backdating it to the review.
//
// FIVE states, because a missing signature means three DIFFERENT things and
// collapsing them would be exactly the false precision Principle 3 forbids:
// a row that predates signing is a historical artifact the backfill has not
// reached; a row from a keyless instance is the intended unsigned tier
// (ADR-0020 §B) working as designed; and a row the backfill REACHED and could
// not sign is a third fact again — the attempt was made and it failed. A
// reader deciding how much weight to put on a review needs to be able to tell
// those apart.
//
// The discriminator is `unsigned_reason`, NOT the absence of a signature:
// see `resolveReviewSignature` below for why a NULL signature alone cannot
// separate them.
//
// Tiers follow the established posture: unsigned is `attention` (prominent,
// never alarm — the unsigned tier is legitimate), signed is `normal` or
// `verified`. Copy is user language (P9): "review", "signed", "independent
// timestamp" — never "envelope", "kid", or "RFC 3161".
export const REVIEW_SIGNATURE_STATUSES = [
  'signed_timestamped',
  'signed_untimestamped',
  'unsigned_no_signing_key',
  'unsigned_pre_backfill',
  'unsigned_backfill_failed',
] as const;
export type ReviewSignatureStatus = (typeof REVIEW_SIGNATURE_STATUSES)[number];

export const REVIEW_SIGNATURE_SIGNALS: Record<
  ReviewSignatureStatus,
  TrustSignalDescriptor
> = {
  signed_timestamped: {
    tier: 'verified',
    label: 'Signed and timestamped',
    detail:
      "Signed with this instance's key, and stamped by an independent time authority — so both who recorded this review and when it was recorded can be checked against the published key.",
  },
  signed_untimestamped: {
    tier: 'normal',
    label: 'Signed, not timestamped',
    detail:
      "Signed with this instance's key. The independent timestamp was not available when the review was submitted, so the signature stands on its own — what it commits to is unaffected.",
  },
  unsigned_no_signing_key: {
    // The seat-specified wording. Kept verbatim, and deliberately distinct
    // from any signing-FAILURE copy: a keyless instance is a configuration
    // choice, not a fault, and must not read as one.
    tier: 'attention',
    label: 'Unsigned — this instance has no signing key',
    detail:
      'This instance is running without a signing key, so reviews are recorded but not signed. The review text and its author are stored exactly as submitted; what is missing is the cryptographic commitment tying them to this instance.',
  },
  unsigned_pre_backfill: {
    tier: 'attention',
    label: 'Unsigned — recorded before reviews were signed',
    detail:
      'This review was submitted before this instance began signing reviews, so no signature was kept for it. The review text, its author, and its content hash are unchanged; only the signature is absent.',
  },
  // Still `attention`, not `alarm`, and that is a deliberate reading of the
  // established posture rather than an oversight. What failed is this
  // instance's later attempt to add a signature; the review itself — its text,
  // its author, its content hash, its binding to the base package — is exactly
  // as it always was. Alarming a reader about the review would point the
  // signal at the wrong object (Principle 1: this discloses process, it does
  // not judge the review). The copy says an attempt was made and did not
  // succeed, because the alternative — leaving the row silently identical to
  // one the backfill never reached — is the information loss this whole
  // column exists to prevent.
  unsigned_backfill_failed: {
    tier: 'attention',
    label: 'Unsigned — signing this review did not succeed',
    detail:
      'This review was recorded before this instance began signing reviews, and a later attempt to add a signature to it did not succeed. The review text, its author, and its content hash are unchanged; what is missing is the signature. This is recorded rather than left blank so the review is not mistaken for one the signing pass never reached.',
  },
};

/** The row shape `resolveReviewSignature` reads. Mirrors the five columns
 *  migration 0016 added, so a caller can pass a DB row straight in.
 *
 *  `unsignedReason` is typed `string | null` and NOT as the closed vocabulary
 *  below, deliberately: this is the READ side, and the database can hold a
 *  value this build has never heard of (a row written by a newer deploy, or by
 *  hand). Narrowing happens at the guard, not at the type. */
export interface ReviewSignatureRow {
  signature: string | null;
  rfc3161Timestamp: string | null;
  unsignedReason: string | null;
}

// --- The closed `unsigned_reason` vocabulary -----------------------------
//
// The permitted values of `attestation_packages.unsigned_reason`. CLOSED and
// named, not free-form text, and declared ONCE here: this array is the single
// source of truth that the writer (`evidence/attestation-signing.ts`), the
// reader (`resolveReviewSignatureStatus` below), and the schema comment on the
// column (`db/schema.ts`) all refer back to.
//
// Follows the same idiom as every other closed vocabulary on this path
// (`REVIEW_SIGNATURE_STATUSES`, `NOTEBOOK_PROVENANCE_VALUES`): a const array
// whose element type IS the union, plus a `Record<>` keyed by that union — so
// total coverage holds BY CONSTRUCTION rather than by anyone remembering.
//
// ADDING A VALUE IS A TWO-PLACE CHANGE, AND THE COMPILER ENFORCES BOTH. Append
// to this array and `REVIEW_UNSIGNED_REASON_STATUS` below stops type-checking
// until the new value is mapped to a status; that status in turn must exist in
// `REVIEW_SIGNATURE_STATUSES` and carry copy in `REVIEW_SIGNATURE_SIGNALS`,
// which are `Record`-keyed for the same reason. There is no way to add a
// reason that renders as nothing, and no second source of truth to update.
//
// P2 EXTENDED IT, exactly as that path describes. `backfill_signing_failed`
// is what the backfill writes for a row it reached and could not sign. It
// must never leave such a row at NULL — a NULL there would be
// indistinguishable from a pre-0016 row and would reintroduce exactly the
// ambiguity this column exists to remove, silently converting "the signing
// pass never got here" into a claim no one made. Extending the vocabulary was
// an append here plus a status; it needed no migration, because the column is
// free-text at the database level and closed at this boundary.
export const REVIEW_UNSIGNED_REASONS = ['no_signing_key', 'backfill_signing_failed'] as const;
export type ReviewUnsignedReason = (typeof REVIEW_UNSIGNED_REASONS)[number];

/**
 * The only `unsigned_reason` any code path writes today: the instance held no
 * signing key when the review was recorded (ADR-0020 §B, the intended unsigned
 * tier). Named so the writer refers to the vocabulary rather than repeating a
 * bare string literal.
 */
export const REVIEW_UNSIGNED_REASON_NO_KEY: ReviewUnsignedReason = 'no_signing_key';

/**
 * The reason the P2 backfill writes for a row it REACHED and could not sign
 * (civic-ai-tools-website#294 P2).
 *
 * Written at decision time, with `signature` / `signing_key_id` /
 * `rfc3161_timestamp` / `signed_at` all left NULL — the row is unsigned and
 * says so. The backfill never writes this because it lacked a key: a keyless
 * run REFUSES outright rather than stamping every historical row with a
 * reason, which would assert something false about this instance across the
 * whole table. So this value means, narrowly and only: a key was present, this
 * row was tried, and signing it failed.
 */
export const REVIEW_UNSIGNED_REASON_BACKFILL_FAILED: ReviewUnsignedReason =
  'backfill_signing_failed';

/**
 * The mirror the rider requires: every permitted reason mapped to the status
 * that renders it. `Record<ReviewUnsignedReason, …>` is what makes the mapping
 * and the vocabulary unable to drift — a reason with no status is a build
 * error, not a row that quietly renders as something else.
 */
export const REVIEW_UNSIGNED_REASON_STATUS: Record<
  ReviewUnsignedReason,
  ReviewSignatureStatus
> = {
  no_signing_key: 'unsigned_no_signing_key',
  backfill_signing_failed: 'unsigned_backfill_failed',
};

/**
 * Whether a stored value is one this build actually knows.
 *
 * Matched EXACTLY against the vocabulary, never by truthiness. A reason this
 * build has never heard of must NOT be relabeled as a cause the row does not
 * claim — in particular it must never be read as "no signing key", which would
 * assert a specific instance configuration on no evidence.
 */
export function isReviewUnsignedReason(
  value: string | null,
): value is ReviewUnsignedReason {
  return value !== null && (REVIEW_UNSIGNED_REASONS as readonly string[]).includes(value);
}

/**
 * Which of the five states a stored review is in.
 *
 * WHY `unsigned_reason` EXISTS. A NULL signature cannot, on its own,
 * distinguish "recorded before signing was implemented" from "recorded on an
 * instance that has no key": both are NULL in every other column, and no
 * date comparison can separate them honestly (an instance may adopt a key at
 * any time, and rows carry no record of the instance's state when they were
 * written). So the writing path records WHY it did not sign, at the moment it
 * made that decision — the only point at which the answer is actually known.
 * Rows written before 0016 have `unsigned_reason` NULL because nothing wrote
 * it, which is precisely what marks them as not yet reached by the signing
 * pass. The backfill never leaves a row it touched in that state: a row it
 * signs gets a signature, and a row it fails to sign gets
 * `backfill_signing_failed`. NULL therefore keeps meaning exactly one thing.
 *
 * An UNRECOGNIZED reason falls back to the pre-backfill reading. That is the
 * conservative end of the vocabulary rather than a neutral one — see the note
 * on `unsigned_pre_backfill`'s copy — but the load-bearing property holds: an
 * unknown value is never reported as "no signing key".
 */
export function resolveReviewSignature(
  row: ReviewSignatureRow,
): TrustSignalDescriptor & { status: ReviewSignatureStatus } {
  const status = resolveReviewSignatureStatus(row);
  return { status, ...REVIEW_SIGNATURE_SIGNALS[status] };
}

export function resolveReviewSignatureStatus(
  row: ReviewSignatureRow,
): ReviewSignatureStatus {
  if (row.signature) {
    return row.rfc3161Timestamp ? 'signed_timestamped' : 'signed_untimestamped';
  }
  return isReviewUnsignedReason(row.unsignedReason)
    ? REVIEW_UNSIGNED_REASON_STATUS[row.unsignedReason]
    : 'unsigned_pre_backfill';
}
