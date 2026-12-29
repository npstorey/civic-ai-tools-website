// Coverage + tier-correctness tests for the trust-signal vocabulary
// (civic-ai-tools-website#110). Two things are proven here:
//   1. TOTAL coverage — every status the verify route actually emits maps to a
//      valid tier, by enumerating the source-of-truth const-arrays. (Spec check
//      #13 is NOT emitted as a discrete status field, so it has no map.) Which
//      results reject the record is the library's table, driven in
//      checks-line.test.ts.
//   2. The load-bearing splits and resolved judgment calls hold — including the
//      calm requirement: each check of a synthetic pre-v0.1 legacy package tiers
//      Verified or Normal. The headline is a separate rule: "Verified" needs a
//      key the registry lists as active.
//
// Run with: npm test (Node 22+).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  CONTENT_CANONICALIZATION_STATUSES,
  CONTENT_HASH_STATUSES,
  KEY_TRUST_STATUSES,
  TYPE_RESOLUTION_STATUSES,
  SIGNER_IDENTITY_CHECK_STATUSES,
  CAPTURE_METHOD_VOCAB_STATUSES,
  LIFECYCLE_STATUSES,
  LIFECYCLE_SOURCES,
  CONTENT_PROFILE_STATUSES,
  SYSTEM_PROMPT_STATUSES,
  SIGNING_KEY_ID_CONSISTENCY_STATUSES,
  REJECTING_RESULTS,
  type RekorCheckStatus,
} from './verify.ts';
import { BLOB_REF_VERIFY_REASONS } from './blob-ref.ts';
import {
  TIER_META,
  toResolvedSignal,
  triKey,
  BI_STATE_KEYS,
  TRI_STATE_KEYS,
  ENVELOPE_INTEGRITY_KEYS,
  ENVELOPE_INTEGRITY_SIGNALS,
  SIGNATURE_SIGNALS,
  CONTENT_CANONICALIZATION_SIGNALS,
  CONTENT_HASH_SIGNALS,
  KEY_TRUST_SIGNALS,
  SIGNING_KEY_ID_SIGNALS,
  CONTENT_PROFILE_SIGNALS,
  SYSTEM_PROMPT_SIGNALS,
  TIMESTAMP_KEYS,
  TIMESTAMP_SIGNALS,
  REKOR_SIGNALS,
  BLOB_REFS_SIGNALS,
  BLOB_REF_REASON_SIGNALS,
  LIFECYCLE_STATE_SIGNALS,
  LIFECYCLE_SOURCE_SIGNALS,
  LIFECYCLE_ATTESTATION_SIGNATURE_SIGNALS,
  LIFECYCLE_ATTESTATION_NODE_ID_SIGNALS,
  LIFECYCLE_ATTESTATION_SIGNER_MATCH_SIGNALS,
  LIFECYCLE_ATTESTATION_TIMESTAMP_SIGNALS,
  LIFECYCLE_ATTESTATION_REKOR_SIGNALS,
  TYPE_RESOLUTION_SIGNALS,
  SIGNER_IDENTITY_SIGNALS,
  CAPTURE_METHOD_VOCAB_SIGNALS,
  CAPTURE_METHOD_LABELS,
  NOTEBOOK_PROVENANCE_VALUES,
  NOTEBOOK_PROVENANCE_SIGNALS,
  NO_SIGNING_KEY_SIGNAL,
  OVERALL_INTEGRITY_SIGNALS,
  collectIntegrityDescriptors,
  summarizeIntegrity,
  resolveKeyTrust,
  resolveCaptureMethodLabel,
  type TrustSignalDescriptor,
  type IntegrityGlanceInput,
} from './trust-signal.ts';

// The valid tiers, derived from the source so the test cannot drift from it.
const VALID_TIERS = new Set(Object.keys(TIER_META));

/**
 * Assert that a status→descriptor map EXACTLY covers a status space: every
 * status has a descriptor with a valid tier + non-empty label, and the map has
 * no extra keys. Driven by the const-array, so a status added upstream that
 * isn't tiered here fails the test (and `Record<Status, …>` fails the compile).
 */
function assertExactCoverage<K extends string>(
  name: string,
  statuses: readonly K[],
  map: Record<K, TrustSignalDescriptor>,
) {
  for (const status of statuses) {
    const d = map[status];
    assert.ok(d, `${name}: status "${String(status)}" has no descriptor`);
    assert.ok(VALID_TIERS.has(d.tier), `${name}: status "${status}" → invalid tier "${d.tier}"`);
    assert.ok(d.label.length > 0, `${name}: status "${status}" has an empty label`);
  }
  assert.deepEqual(
    Object.keys(map).sort(),
    [...statuses].sort(),
    `${name}: map keys do not exactly match the emitted status space`,
  );
}

// --- Total coverage of the string-union status spaces --------------------

test('total coverage: every emitted string-union status maps to a valid tier', () => {
  assertExactCoverage('contentCanonicalization', CONTENT_CANONICALIZATION_STATUSES, CONTENT_CANONICALIZATION_SIGNALS);
  assertExactCoverage('contentHash', CONTENT_HASH_STATUSES, CONTENT_HASH_SIGNALS);
  assertExactCoverage('keyTrust', KEY_TRUST_STATUSES, KEY_TRUST_SIGNALS);
  assertExactCoverage('typeResolution', TYPE_RESOLUTION_STATUSES, TYPE_RESOLUTION_SIGNALS);
  assertExactCoverage('signerIdentity', SIGNER_IDENTITY_CHECK_STATUSES, SIGNER_IDENTITY_SIGNALS);
  assertExactCoverage('captureMethodVocab', CAPTURE_METHOD_VOCAB_STATUSES, CAPTURE_METHOD_VOCAB_SIGNALS);
  assertExactCoverage('lifecycleState', LIFECYCLE_STATUSES, LIFECYCLE_STATE_SIGNALS);
  assertExactCoverage('lifecycleSource', LIFECYCLE_SOURCES, LIFECYCLE_SOURCE_SIGNALS);
  assertExactCoverage('blobRefReason', BLOB_REF_VERIFY_REASONS, BLOB_REF_REASON_SIGNALS);
  assertExactCoverage('signingKeyId', SIGNING_KEY_ID_CONSISTENCY_STATUSES, SIGNING_KEY_ID_SIGNALS);
  assertExactCoverage('contentProfile', CONTENT_PROFILE_STATUSES, CONTENT_PROFILE_SIGNALS);
  assertExactCoverage('systemPrompt', SYSTEM_PROMPT_STATUSES, SYSTEM_PROMPT_SIGNALS);
  // #7 and #8 have no const-array; the library's table of results lists them.
  assertExactCoverage('timestamp', TIMESTAMP_KEYS, TIMESTAMP_SIGNALS);
  assert.deepEqual([...TIMESTAMP_KEYS].sort(), Object.keys(REJECTING_RESULTS['#7']).sort());
  assertExactCoverage('rekor', Object.keys(REJECTING_RESULTS['#8']) as RekorCheckStatus[], REKOR_SIGNALS);
  assertExactCoverage('envelopeIntegrity', ENVELOPE_INTEGRITY_KEYS, ENVELOPE_INTEGRITY_SIGNALS);
});

// --- Total coverage of the boolean-state checks --------------------------

test('total coverage: every boolean-state check covers its states with valid tiers', () => {
  assertExactCoverage('signature', TRI_STATE_KEYS, SIGNATURE_SIGNALS);
  assertExactCoverage('blobRefs', TRI_STATE_KEYS, BLOB_REFS_SIGNALS);
  // Lifecycle per-attestation signals.
  assertExactCoverage('lifecycle.signature', TRI_STATE_KEYS, LIFECYCLE_ATTESTATION_SIGNATURE_SIGNALS);
  assertExactCoverage('lifecycle.nodeId', BI_STATE_KEYS, LIFECYCLE_ATTESTATION_NODE_ID_SIGNALS);
  assertExactCoverage('lifecycle.signerMatch', BI_STATE_KEYS, LIFECYCLE_ATTESTATION_SIGNER_MATCH_SIGNALS);
  assertExactCoverage('lifecycle.timestamp', BI_STATE_KEYS, LIFECYCLE_ATTESTATION_TIMESTAMP_SIGNALS);
  assertExactCoverage('lifecycle.rekor', BI_STATE_KEYS, LIFECYCLE_ATTESTATION_REKOR_SIGNALS);
});

test('notebookProvenance: both readings covered and calm', () => {
  assertExactCoverage('notebookProvenance', NOTEBOOK_PROVENANCE_VALUES, NOTEBOOK_PROVENANCE_SIGNALS);
  for (const v of NOTEBOOK_PROVENANCE_VALUES) {
    assert.equal(NOTEBOOK_PROVENANCE_SIGNALS[v].tier, 'normal');
  }
});

// --- The load-bearing splits ---------------------------------------------

test('load-bearing split #4: legacy_relabeled=Normal vs content_hash_mismatch=Alarm (same check, opposite tiers)', () => {
  assert.equal(CONTENT_HASH_SIGNALS.legacy_relabeled.tier, 'normal');
  assert.equal(CONTENT_HASH_SIGNALS.content_hash_mismatch.tier, 'alarm');
});

test('load-bearing split #5: legacy_embedded=Normal vs revoked/deprecated_invalid=Alarm', () => {
  assert.equal(KEY_TRUST_SIGNALS.legacy_embedded.tier, 'normal');
  assert.equal(KEY_TRUST_SIGNALS.revoked.tier, 'alarm');
  assert.equal(KEY_TRUST_SIGNALS.deprecated_invalid.tier, 'alarm');
});

// --- The calm requirement: a synthetic legacy package shows zero red/amber

test('a synthetic pre-v0.1 legacy package tiers all-calm (zero attention/alarm)', () => {
  // The status set a signed pre-v0.1 (legacy-embedded) package produces across
  // every check. Each MUST resolve to verified or normal — never attention/alarm.
  const legacySignals: TrustSignalDescriptor[] = [
    ENVELOPE_INTEGRITY_SIGNALS.verified, //      #1 envelope intact
    SIGNATURE_SIGNALS[triKey(true)], //          #2 legacy embedded key verifies
    CONTENT_CANONICALIZATION_SIGNALS.implicit, //#3 rule inferred
    CONTENT_HASH_SIGNALS.legacy_relabeled, //    #4 slug hash relabeled
    KEY_TRUST_SIGNALS.legacy_embedded, //        #5 pre-registry signature
    SIGNING_KEY_ID_SIGNALS.kid_absent, //        #6 no envelope key id
    TIMESTAMP_SIGNALS.absent, //                 #7 no timestamp
    REKOR_SIGNALS.absent, //                     #8 not logged
    BLOB_REFS_SIGNALS[triKey(null)], //          #9 all fields inline
    LIFECYCLE_STATE_SIGNALS.active, //          #10 not withdrawn
    LIFECYCLE_SOURCE_SIGNALS.none, //           #10 no lifecycle events
    TYPE_RESOLUTION_SIGNALS.implicit, //        #12 type inferred
    SIGNER_IDENTITY_SIGNALS.no_signer, //       #14 no envelope signer
    CAPTURE_METHOD_VOCAB_SIGNALS.no_capture_method, // #15 pre-ADR-0003
    CONTENT_PROFILE_SIGNALS.contentProfile_absent, // #16 read as default
    SYSTEM_PROMPT_SIGNALS.not_applicable, //     #17 not a datHere package
    NOTEBOOK_PROVENANCE_SIGNALS.skeleton, //     skeleton notebook
  ];
  for (const s of legacySignals) {
    assert.ok(
      s.tier === 'verified' || s.tier === 'normal',
      `legacy signal "${s.label}" tiered "${s.tier}" — a legacy package must read calm`,
    );
  }
  // The calm covers SIGNED packages only: none supplied rejects the record
  // (specification v0.1.21 section 9.1.1, row #2).
  assert.equal(SIGNATURE_SIGNALS[triKey(null)].tier, 'alarm');
});

// --- Resolved judgment calls (see docs/trust-signal-vocabulary.md §5) ----

test('judgment calls resolve as documented', () => {
  // captureMethod_unknown rejects the record (section 9.1.1, row #15) → Alarm.
  assert.equal(CAPTURE_METHOD_VOCAB_SIGNALS.captureMethod_unknown.tier, 'alarm');
  // signer_identity_mismatch is the genuine fatal identity failure → Alarm.
  assert.equal(SIGNER_IDENTITY_SIGNALS.signer_identity_mismatch.tier, 'alarm');
  // The "unrecognized identifier" family, which rejects nothing, sits at Attention.
  assert.equal(TYPE_RESOLUTION_SIGNALS.unknown_type.tier, 'attention');
  assert.equal(CONTENT_CANONICALIZATION_SIGNALS.unknown_canonicalization_rule.tier, 'attention');
  assert.equal(CONTENT_HASH_SIGNALS.unresolved_rule.tier, 'attention');
  assert.equal(CONTENT_HASH_SIGNALS.contentHash_no_supported_algorithm.tier, 'attention');
  // A registry that was read and does not list the key rejects (row #5); one
  // that could not be read does not.
  assert.equal(KEY_TRUST_SIGNALS.unknown_key.tier, 'alarm');
  assert.equal(KEY_TRUST_SIGNALS.registry_unavailable.tier, 'attention');
  // A log entry that could not be confirmed is Attention (often transient); a
  // proof that does not hold for the package rejects it (row #8).
  assert.equal(REKOR_SIGNALS.unconfirmed.tier, 'attention');
  assert.equal(REKOR_SIGNALS.failed.tier, 'alarm');
  // Backwards-compat degradations stay calm (Normal).
  assert.equal(KEY_TRUST_SIGNALS.deprecated_valid.tier, 'normal');
  assert.equal(SIGNER_IDENTITY_SIGNALS.no_registry_identity.tier, 'normal');
  assert.equal(CAPTURE_METHOD_VOCAB_SIGNALS.producerProfile_bundle_unresolved.tier, 'normal');
});

test('a BlobRef failure reason is Alarm when it rejects the record, and Attention when nothing was fetched', () => {
  for (const reason of BLOB_REF_VERIFY_REASONS) {
    const tier = REJECTING_RESULTS['#9'][reason] === 'rejects' ? 'alarm' : 'attention';
    assert.equal(BLOB_REF_REASON_SIGNALS[reason].tier, tier, `blobRef reason "${reason}"`);
  }
  assert.equal(BLOB_REF_REASON_SIGNALS.fetch_failed.tier, 'attention');
});

test('lifecycle per-attestation: integrity falses are Alarm; signer-mismatch + supplementary are Normal', () => {
  // Forged / altered / unsigned transition that names the record → Alarm.
  assert.equal(LIFECYCLE_ATTESTATION_SIGNATURE_SIGNALS.false.tier, 'alarm');
  assert.equal(LIFECYCLE_ATTESTATION_SIGNATURE_SIGNALS.null.tier, 'alarm');
  assert.equal(LIFECYCLE_ATTESTATION_NODE_ID_SIGNALS.false.tier, 'alarm');
  // Deviation from the brief's grouping: a third-party (non-signer-matched)
  // attestation is a legitimately-surfaced event per §8.10.3 retention
  // asymmetry — it does not move the publisher's status → Normal, not Alarm.
  assert.equal(LIFECYCLE_ATTESTATION_SIGNER_MATCH_SIGNALS.false.tier, 'normal');
  // Supplementary checks → Normal when absent.
  assert.equal(LIFECYCLE_ATTESTATION_TIMESTAMP_SIGNALS.false.tier, 'normal');
  assert.equal(LIFECYCLE_ATTESTATION_REKOR_SIGNALS.false.tier, 'normal');
});

// --- Tier metadata + resolver plumbing -----------------------------------

test('TIER_META covers all four tiers with valid icons, colors, and aria labels', () => {
  assert.deepEqual(Object.keys(TIER_META).sort(), ['alarm', 'attention', 'normal', 'verified']);
  const validIcons = new Set(['check', 'info', 'warning', 'error']);
  for (const tier of Object.keys(TIER_META) as (keyof typeof TIER_META)[]) {
    const meta = TIER_META[tier];
    assert.ok(validIcons.has(meta.icon), `tier "${tier}" has invalid icon "${meta.icon}"`);
    assert.ok(meta.colorVar.startsWith('var('), `tier "${tier}" color is not a CSS var`);
    assert.ok(meta.ariaLabel.length > 0);
  }
});

test('toResolvedSignal attaches the tier default icon', () => {
  assert.equal(toResolvedSignal({ tier: 'verified', label: 'x' }).icon, 'check');
  assert.equal(toResolvedSignal({ tier: 'normal', label: 'x' }).icon, 'info');
  assert.equal(toResolvedSignal({ tier: 'attention', label: 'x' }).icon, 'warning');
  assert.equal(toResolvedSignal({ tier: 'alarm', label: 'x' }).icon, 'error');
});

test('captureMethod labels are informational (no tier) and cover the known methods', () => {
  // Mirrors the packager `CaptureMethod` union (not runtime-enumerable). Each is
  // a signature-covered LABEL rendered adjacent to the signature verdict, not a
  // tiered pass/fail signal (spec §9.2 #11).
  for (const method of ['chat-flow-stream', 'claude-code-jsonl-readback', 'claude-code-self-report'] as const) {
    assert.ok(CAPTURE_METHOD_LABELS[method].length > 0, `captureMethod label "${method}"`);
  }
});

// --- #111 consumer resolvers (verify-panel re-skin) ----------------------

test('resolveKeyTrust: unsigned (null/undefined) is prominently labeled; statuses pass through', () => {
  // DELIBERATE UPDATE (S3a P3, #166 — ADR-0020 §Consequences guard 2): this
  // test previously pinned NO_SIGNING_KEY_SIGNAL at calm Normal. G0-3 chose
  // gate-off for the unsigned tier, and ADR-0020 requires the unsigned
  // rendering to be surfaced PROMINENTLY wherever an unsigned package
  // appears — so the signal is elevated to Attention. It speaks to key trust
  // alone (nothing to look up); the missing signature is check #2's, and that
  // is Alarm. It still resolves through the single NO_SIGNING_KEY_SIGNAL
  // source of truth, not a hand-rolled component tier.
  assert.equal(resolveKeyTrust(null), NO_SIGNING_KEY_SIGNAL);
  assert.equal(resolveKeyTrust(undefined), NO_SIGNING_KEY_SIGNAL);
  assert.equal(NO_SIGNING_KEY_SIGNAL.tier, 'attention');
  // A real status passes straight through to its KEY_TRUST_SIGNALS descriptor.
  assert.equal(resolveKeyTrust({ status: 'legacy_embedded' }), KEY_TRUST_SIGNALS.legacy_embedded);
  assert.equal(resolveKeyTrust({ status: 'active' }), KEY_TRUST_SIGNALS.active);
  assert.equal(resolveKeyTrust({ status: 'revoked' }).tier, 'alarm');
});

test('resolveCaptureMethodLabel: known methods, datHere ADR-0004 special case, omit-on-absent', () => {
  // Known methods resolve to the canonical CAPTURE_METHOD_LABELS reading.
  assert.equal(resolveCaptureMethodLabel('chat-flow-stream'), CAPTURE_METHOD_LABELS['chat-flow-stream']);
  assert.equal(
    resolveCaptureMethodLabel('claude-code-jsonl-readback'),
    CAPTURE_METHOD_LABELS['claude-code-jsonl-readback'],
  );
  // Absent / pre-ADR-0003 → null so the consumer omits the line (calm legacy view).
  assert.equal(resolveCaptureMethodLabel(null), null);
  assert.equal(resolveCaptureMethodLabel(undefined), null);
  assert.equal(resolveCaptureMethodLabel(''), null);
  // datHere special case (ADR-0004) preserved: a non-null legacy annotation,
  // distinct from a real capture method (must NOT regress to a plain reading).
  const datHere = resolveCaptureMethodLabel('datHere');
  assert.ok(datHere && /ADR-0004/.test(datHere), 'datHere preserves the ADR-0004 annotation');
  // An unrecognized value omits rather than echoing a raw code.
  assert.equal(resolveCaptureMethodLabel('something-else'), null);
});

// --- #113 overall-integrity glance ---------------------------------------

/** A result with `over`'s members changed; the glance reads statuses, so the other members of each check are left out. */
const glance = (base: object, over: object = {}) => ({ ...base, ...over }) as unknown as IntegrityGlanceInput;

// A fully-affirmative current-format result: every emitted check is Verified.
const CLEAN_RESULT = glance({
  envelopeIntegrity: { status: 'verified' },
  signatureValid: true,
  keyTrust: { status: 'active' },
  signingKeyIdConsistency: { status: 'ok' },
  hasTimestamp: true,
  rfc3161: { verified: true },
  rekorCheck: { status: 'included' },
  blobRefsVerified: null,
  blobRefs: [],
  contentCanonicalization: { status: 'ok' },
  contentHash: { status: 'ok' },
  lifecycle: { status: 'active', source: 'none', chain: [] },
  typeResolution: { status: 'ok' },
  signerIdentity: { status: 'ok' },
  captureMethodVocab: { status: 'ok' },
  contentProfile: { status: 'ok' },
  systemPrompt: { status: 'ok' },
});

// A synthetic pre-v0.1 legacy result: a fistful of "not ok but expected"
// statuses, each check's own tier Verified or Normal.
const LEGACY_RESULT = glance(CLEAN_RESULT, {
  keyTrust: { status: 'legacy_embedded' },
  signingKeyIdConsistency: { status: 'kid_absent' },
  hasTimestamp: false,
  rfc3161: null,
  rekorCheck: { status: 'absent' },
  contentCanonicalization: { status: 'implicit' },
  contentHash: { status: 'legacy_relabeled' },
  typeResolution: { status: 'implicit' },
  signerIdentity: { status: 'no_signer' },
  captureMethodVocab: { status: 'no_capture_method' },
  contentProfile: { status: 'contentProfile_absent' },
  systemPrompt: { status: 'not_applicable' },
});

test('summarizeIntegrity: a clean current-format package reads Verified', () => {
  assert.equal(summarizeIntegrity(CLEAN_RESULT), OVERALL_INTEGRITY_SIGNALS.verified);
});

test('summarizeIntegrity: a legacy package\'s back-compat checks are calm, and only its unlisted key is a caveat', () => {
  // With a key the registry lists as active, the Normal-tier back-compat checks
  // collapse into "Verified".
  assert.equal(summarizeIntegrity(glance(LEGACY_RESULT, { keyTrust: { status: 'active' } })), OVERALL_INTEGRITY_SIGNALS.verified);
  // An embedded key the registry does not list is not confirmed: never red, and
  // it is the one check named.
  assert.deepEqual(summarizeIntegrity(LEGACY_RESULT), {
    ...OVERALL_INTEGRITY_SIGNALS.caveats,
    detail: `Not affirmed: ${KEY_TRUST_SIGNALS.legacy_embedded.label}.`,
  });
  // And every per-check descriptor that fed it is itself calm (verified/normal).
  for (const d of collectIntegrityDescriptors(LEGACY_RESULT)) {
    assert.ok(d.tier === 'verified' || d.tier === 'normal', `legacy check tier ${d.tier}`);
  }
});

test('summarizeIntegrity: a content-hash mismatch escalates to Alarm', () => {
  // Same check as legacy_relabeled, opposite tier — off-log content altered.
  const summary = summarizeIntegrity(glance(LEGACY_RESULT, { contentHash: { status: 'content_hash_mismatch' } }));
  assert.equal(summary.label, OVERALL_INTEGRITY_SIGNALS.failed.label);
  assert.equal(summary.tier, 'alarm');
});

test('summarizeIntegrity: an invalid signature escalates to Alarm', () => {
  assert.equal(summarizeIntegrity(glance(CLEAN_RESULT, { signatureValid: false })).tier, 'alarm');
});

test('summarizeIntegrity: an unconfirmed check (no alarm) reads Attention', () => {
  // A registry that could not be read is unconfirmed, not a rejection.
  assert.equal(
    summarizeIntegrity(glance(CLEAN_RESULT, { keyTrust: { status: 'registry_unavailable' } })).label,
    OVERALL_INTEGRITY_SIGNALS.caveats.label,
  );
  // Alarm out-ranks Attention when both are present.
  assert.equal(
    summarizeIntegrity(glance(CLEAN_RESULT, {
      keyTrust: { status: 'registry_unavailable' },
      envelopeIntegrity: { status: 'altered' },
    })).tier,
    'alarm',
  );
});

test('summarizeIntegrity: bytes that were not fetched are not altered bytes, and private content is calm', () => {
  const unfetched = summarizeIntegrity(glance(CLEAN_RESULT, { envelopeIntegrity: { status: 'unavailable', reason: 'unfetchable' } }));
  assert.equal(unfetched.label, OVERALL_INTEGRITY_SIGNALS.unretrieved.label);
  assert.ok(!unfetched.detail?.includes('Not affirmed'), 'nothing else to name');
  // Another unconfirmed check is still named beside it.
  const both = summarizeIntegrity(glance(CLEAN_RESULT, {
    envelopeIntegrity: { status: 'unavailable', reason: 'unfetchable' },
    keyTrust: { status: 'registry_unavailable' },
  }));
  assert.ok(both.detail?.endsWith('Not affirmed: Trust registry could not be reached.'), both.detail);
  assert.equal(
    summarizeIntegrity(glance(CLEAN_RESULT, { envelopeIntegrity: { status: 'unavailable', reason: 'private' } })),
    OVERALL_INTEGRITY_SIGNALS.verified,
  );
});

// --- S3a P3 (#166): unsigned-package prominence (ADR-0020 guard 2) --------
//
// An unsigned package (no signature envelope at all — the verify path emits
// signatureValid:null AND keyTrust:null together) must be labeled prominently
// wherever it appears, never fold into the calm "Verified" glance. It is
// rejected (specification v0.1.21 section 9.1.1, row #2), under a label of its
// own. Signed packages — including legacy embedded-key ones — never read it.

// The verify-result shape an unsigned package produces (mirrors the verify
// route: no signature → #2 null, #5 null, no #6, no timestamp, no Rekor).
const UNSIGNED_RESULT = glance(CLEAN_RESULT, {
  signatureValid: null,
  keyTrust: null,
  signingKeyIdConsistency: null,
  hasTimestamp: false,
  rfc3161: null,
  rekorCheck: { status: 'absent' },
  signerIdentity: { status: 'no_signer' },
});

test('summarizeIntegrity: an unsigned package reads the dedicated prominent unsigned glance', () => {
  const summary = summarizeIntegrity(UNSIGNED_RESULT);
  assert.equal(summary, OVERALL_INTEGRITY_SIGNALS.unsigned);
  assert.equal(summary.tier, 'alarm');
  assert.equal(summary.label, 'Not signed');
});

test('summarizeIntegrity: another failure out-ranks the unsigned glance, and both are named', () => {
  for (const [over, label] of [
    [{ envelopeIntegrity: { status: 'altered' } }, 'Contents changed since signing, Not signed'],
    [{ contentHash: { status: 'content_hash_mismatch' } }, 'Not signed, Content does not match its fingerprint'],
  ] as const) {
    assert.deepEqual(summarizeIntegrity(glance(UNSIGNED_RESULT, over)), {
      ...OVERALL_INTEGRITY_SIGNALS.failed,
      detail: `Did not pass: ${label}.`,
    });
  }
});

test('signed packages never read the unsigned glance', () => {
  for (const result of [CLEAN_RESULT, LEGACY_RESULT]) {
    assert.notEqual(summarizeIntegrity(result).label, OVERALL_INTEGRITY_SIGNALS.unsigned.label);
  }
});

// UX-2 P5 (X11, RULED; §11 item 7): "Verified" is reserved for the act of
// verifying, so the green tier's glyph is labelled "Passed". The other three
// tiers' labels are unchanged (#69 holds the tier words).
test('UX-2 P5 X11: the verified tier\'s glyph reads "Passed"; the other three are unchanged', () => {
  assert.deepEqual(
    Object.fromEntries(Object.entries(TIER_META).map(([tier, meta]) => [tier, meta.ariaLabel])),
    { verified: 'Passed', normal: 'Informational', attention: 'Attention', alarm: 'Alarm' },
  );
});
