<!-- v1 — 2026-06-02 — Trust-signal vocabulary + calm-status taxonomy (Evidence trust UX #110, Wave 0). Defines the four severity tiers and assigns one to EVERY verify-library status value plus notebookProvenance, resolves every judgment call, and records three deliberate deviations from the issue brief. Source of truth for src/lib/evidence/trust-signal.ts and src/components/evidence/TrustSignal.tsx. No verification-behavior change; not wired into any live panel (that is #111). -->
<!-- v2 — 2026-06-04 — legacy_embedded copy P7-decoupled to match code (PR #118, commit e032a01, pending merge): label → "Signed with an embedded key (not in the trust registry)"; the detail no longer asserts the signature verified (that is check #2's axis — the registry line speaks only to key trust). Motivated by a live contradiction on the withdrawn da9246 package, whose plain-Ed25519 signature hit a since-fixed Ed25519/Ed25519ph false negative in verify.ts (same PR). Docs-only sync; no tier or verification-behavior change. See §5 #10. -->
<!-- v3 — 2026-12-29 — verify-core 0.19.0, specification v0.1.21. What rejects a record is read from the library's `rejectingChecks` (§9.1.1), so this taxonomy holds no list of its own; §3a gives the five results the Checks line shows. A missing signature, an unlisted key and an unrecognized captureMethod are Alarm. #1, #7, #8 and #9 separate "not confirmed" from "does not hold". #6, #16 and #17 have maps. The Checks line reads "Verified" only for a key the registry lists as `active`; each check's own tier is unchanged by that rule. -->


# Trust-signal vocabulary + calm-status taxonomy

**Scope:** The severity taxonomy that turns each evidence verify-library status into a calm, plain-language signal — `{ tier, icon, one-liner }` — defined once and reused across the trust-communication surfaces (the verify panel and the provenance surfaces). This note assigns a tier to **every** status the verify route emits, plus `notebookProvenance`, and resolves every judgment call.

**Status:** Foundation (Evidence trust UX milestone, Wave 0 / issue #110). This note + `src/lib/evidence/trust-signal.ts` + `src/components/evidence/TrustSignal.tsx` ship together. **No verification behavior changes**, and the component is **not wired into any live panel** — that is #111.

**Constraint docs (cited, not re-derived):** [`evidence-trust-ux-memo.md`](./evidence-trust-ux-memo.md) §3 (the trust-signal spine); [`design-principles.md`](./design-principles.md) P1 (disclosure ≠ validation), P3 (no false precision), P5 (narrative bridge), P7 (orthogonal axes), P9 (user language); the Typed Standards Specification v0.1.21 [§9.1.1 and §9.2](https://github.com/npstorey/civic-ai-tools/blob/main/docs/architecture/typed-standards-specification.md) (which results reject a record, and the verification checks).

---

## 1. What this is, and what it is not

The reference verifier now runs many more checks than the detail-page verify panel surfaces, and several of those checks return statuses that are **"not `ok`" but entirely expected** — every pre-v0.1 (legacy) package produces a fistful of them. Rendered naively, a legacy package would look like a wall of failures. It is not: it is an older-format package that verifies exactly as it should.

The fix is a shared **trust-signal vocabulary**: every verification status maps to one of four **severity tiers**, a controlled icon, and a plain-language one-liner. This note is the taxonomy; `trust-signal.ts` is its machine-readable form; `<TrustSignal>` is the presentational primitive. The keystone requirement (§3) is that **each check of a legacy package reads calm**.

**In scope (#110):** the tier taxonomy, the mapping library, the coverage test, and the component. **Out of scope (→ #111):** wiring `<TrustSignal>` into `EvidenceActions.tsx`, changing any check logic, and removing the existing `✅ / ❌ / ➖` `VerifyCheck`.

---

## 2. The four tiers

| Tier | Reads as | Color token | Icon | Meaning |
|---|---|---|---|---|
| **Verified** | green, affirmative | `--success` `#008A02` | check | An affirmative check passed. |
| **Normal** | neutral, calm, informational | `--text-muted` `#6C6C6C` | info (`i`) | "Not `ok`" but **expected**. The home of every legacy/back-compat status. **Not a warning.** |
| **Attention** | amber | `--warning` (→ `--caution` `#FFB320`) | warning (`!` triangle) | Something **unconfirmed / unrecognized** — not proven-bad. "Look closer." |
| **Alarm** | red | `--error` `#EB131E` | error (`!` octagon) | A result that **rejects the record** (specification §9.1.1) — altered content, a signature that does not verify or was not supplied, a key that is revoked or not listed. |

The line that matters most is **Normal vs Attention vs Alarm**. Normal is calm (an expected state). Attention is amber (we could not confirm something). Alarm is red (the specification rejects the record). Getting a status into the right one of those three is the whole job.

Per **P1 (disclosure ≠ validation)**, none of these tiers say anything about whether the *analysis is correct*. "Verified" means a cryptographic or structural check passed — it never means "the answer is right."

---

## 3. The load-bearing requirement: a legacy package's checks read calm

No single check of a pre-v0.1 (legacy) package may read red or amber for being old. It legitimately produces these statuses, all of which are **Normal** or **Verified**:

| Check | Legacy status | Tier |
|---|---|---|
| #1 envelope integrity | `verified` | Verified |
| #2 signature | `signatureValid: true` (embedded key) | Verified |
| #3 canonicalization | `implicit` | Normal |
| #4 content hash | `legacy_relabeled` | **Normal** |
| #5 key trust | `legacy_embedded` | **Normal** |
| #6 envelope key id | `kid_absent` | Normal |
| #7 timestamp | `absent` | Normal |
| #8 Rekor | `absent` | Normal |
| #9 BlobRefs | `blobRefsVerified: null` | Normal |
| #10 lifecycle | `active` / source `none` | Normal |
| #12 type | `implicit` | Normal |
| #14 signer identity | `no_signer` | Normal |
| #15 captureMethod vocab | `no_capture_method` | Normal |
| #16 content profile | `contentProfile_absent` | Normal |
| #17 system prompt | `not_applicable` | Normal |
| notebookProvenance | `skeleton` | Normal |

The hardest split is **content-hash (#4)**: `legacy_relabeled` (every pre-v0.1 package) is **Normal**, while `content_hash_mismatch` (off-log content altered after signing) is **Alarm** — the same check, opposite tiers. The coverage test (`trust-signal.test.ts`) asserts both this split and that the full synthetic-legacy status set above tiers all-calm.

**The requirement is about each check, not the Checks line.** The line reads "Checks: Verified" only when the registry lists the signing key as `active` (§3a). A legacy package signed with an embedded key that the registry does not list therefore reads "Checks: Verified, with caveats" in amber, and the key is the one check it names: its older formats put no caveat on the line.

**The calm requirement applies to SIGNED legacy packages only.** A fully **unsigned** package (no signature envelope at all — `signatureValid: null` co-occurring with `keyTrust: null`) is a different case. A missing signature rejects the record (specification §9.1.1, row #2), so check #2 is **Alarm**, the Checks line reads "Checks: Not signed" in red, and the record page's "Unsigned package — no cryptographic commitment" banner carries the error tone. `NO_SIGNING_KEY_SIGNAL` stays **Attention**: it speaks to key trust alone (#5), where there is no key to look up. Running unsigned is still a producer state ADR-0020 §B allows; what is rejected is the record as evidence of who made it.

### 3a. The Checks line: five results

`summarizeIntegrity` rolls every check into one line, "Checks: …". It asks one question first: does a check **reject** the record? The verify library's `rejectingChecks` answers it from the specification's table (§9.1.1); this repository keeps no second list. The first row that applies is shown.

| # | When | Line | Tier | Detail |
|---|---|---|---|---|
| 1 | A check rejects the record, other than a missing signature alone | Checks: Verification failed | Alarm | Did not pass: *each check's label* |
| 2 | No signature was supplied | Checks: Not signed | Alarm | No signature was supplied with this record, so it is rejected. |
| 3 | The package's bytes could not be fetched | Checks: Content could not be retrieved | Attention | says the hash was not recomputed, then names any other check that was not affirmed |
| 4 | A check was not affirmed | Checks: Verified, with caveats | Attention | Not affirmed: *each check's label* |
| 5 | None of these | Checks: Verified | Verified | — |

A check was not affirmed when its tier is Attention. A Normal check does not cause row 4, with one exception, **#5**: "Verified" says whose key signed, so it needs `keyTrust.status` to be `active`. `deprecated_valid`, `legacy_embedded` and `self_certified` keep their Normal tier and still cause row 4, as `registry_unavailable` does, and the detail names the key's label. The headline is then the same as the independent verifier's for each of them but `self_certified`, for which the verifier has a headline of its own. A withdrawal does not change the line either: it is a separate axis (**P7**), shown by the withdrawal banner and the Status History. What #10 adds is whether the lifecycle events hold and were all read (§4, #10).

---

## 4. Complete status → tier map

Ordered by spec §9.2 check number. "Copy" is the glanceable one-liner; the library also carries a one-sentence `detail` (omitted here for brevity — see `trust-signal.ts`). User language throughout (P9); disclosure, never validation (P1); no invented precision (P3).

### #1 Envelope integrity — `envelopeIntegrity.status`, and its `reason`
| Status | Tier | Copy |
|---|---|---|
| `verified` | Verified | Contents unchanged since signing |
| `altered` | **Alarm** | Contents changed since signing |
| `unavailable` (`unfetchable`) | Attention | Content could not be retrieved |
| `unavailable` (`private`) | Normal | Content is private — integrity can’t be recomputed here |

### #2 Signature mathematics — `signatureValid: boolean \| null`
| Status | Tier | Copy |
|---|---|---|
| `true` | Verified | Valid cryptographic signature |
| `false` | **Alarm** | Signature does not verify |
| `null` | **Alarm** | Not signed |

### #3 Content canonicalization — `contentCanonicalization.status`
| Status | Tier | Copy |
|---|---|---|
| `ok` | Verified | Canonicalization rule recognized |
| `implicit` | Normal | Canonicalization inferred (earlier-format package) |
| `unknown_canonicalization_rule` | Attention | Unrecognized canonicalization rule |

### #4 Content hash — `contentHash.status` (the load-bearing split)
| Status | Tier | Copy |
|---|---|---|
| `ok` | Verified | Content matches its fingerprint |
| `legacy_relabeled` | **Normal** | Earlier-format content fingerprint |
| `content_hash_mismatch` | **Alarm** | Content does not match its fingerprint |
| `unresolved_rule` | Attention | Content hash not recomputed (unknown rule) |
| `contentHash_no_supported_algorithm` | Attention | Content hash uses an unsupported algorithm |
| `content_bytes_unavailable` | Attention | Content file not checked *(verify-core 0.10.0: raw-bytes/v1 over a BlobRef whose file could not be obtained)* |

### #5 Trust-registry verdict — `keyTrust.status`
| Status | Tier | Copy |
|---|---|---|
| `active` | Verified | Signed with an active registered key |
| `deprecated_valid` | Normal | Signed before the key was rotated out |
| `deprecated_invalid` | **Alarm** | Not shown to be signed before the key was rotated out |
| `revoked` | **Alarm** | Signed with a revoked key |
| `unknown_status` | **Alarm** | Signing key listed with an undefined status *(verify-core 0.18.0)* |
| `unknown_key` | **Alarm** | Signing key not in the trust registry |
| `registry_unavailable` | Attention | Trust registry could not be reached |
| `legacy_embedded` | Normal | Signed with an embedded key (not in the trust registry) |
| `self_certified` | Normal | Signed with a self-certifying key *(verify-core 0.10.0, hub ADR-0030: a key-derived identifier; never Verified)* |
| `null` (unsigned package) | **Attention** | No signing key *(`NO_SIGNING_KEY_SIGNAL`; elevated from Normal in S3a P3 per ADR-0020 guard 2 — see the note in §3)* |

### #6 Envelope key id — `signingKeyIdConsistency.status`
| Status | Tier | Copy |
|---|---|---|
| `ok` | Verified | Envelope key id matches the signed package |
| `signingKeyId_mismatch` | **Alarm** | Envelope key id does not match the signed package |
| `signingKeyId_absent` | Attention | Envelope key id not bound by the package |
| `kid_absent` | Normal | No envelope key id to compare |

### #7 Timestamp — `hasTimestamp`, `rfc3161`
Read from the token's own verdict. The library's `RFC3161_REASON_STATUS` says which reasons are a failure and which are a limit of the verifier.
| Status | Tier | Copy |
|---|---|---|
| `verified` | Verified | Timestamped |
| `failed` | **Alarm** | Timestamp did not verify |
| `unconfirmed` | Attention | Timestamp not confirmed against a pinned authority |
| `absent` | Normal | No timestamp |

### #8 Transparency log (Rekor) — `rekorCheck.status`
| Status | Tier | Copy |
|---|---|---|
| `included`, `matched` | Verified | Recorded in a public transparency log |
| `failed` | **Alarm** | Transparency-log proof did not verify |
| `unconfirmed` | Attention | Transparency-log entry not confirmed |
| `absent` | Normal | Not in a transparency log |

### #9 BlobRef integrity — `blobRefsVerified: boolean \| null`
| Status | Tier | Copy |
|---|---|---|
| `true` | Verified | Referenced content verified |
| `false` | **Alarm** | Referenced content failed verification |
| `false`, every failure `fetch_failed` | Attention | Referenced content could not be retrieved |
| `null` | Normal | No referenced content |

**#9 per-reference failure reasons** (`blobRefs[].reason`, from `BlobRefVerifyReason`):
| Reason | Tier | Copy |
|---|---|---|
| `invalid_ref` | Alarm | Malformed content reference |
| `fetch_failed` | Attention | Referenced content could not be retrieved |
| `size_mismatch` | Alarm | Referenced content is the wrong size |
| `hash_mismatch` | Alarm | Referenced content does not match its fingerprint |

### #10 Lifecycle — `lifecycle.status`, `lifecycle.source`, per-attestation
| Status | Tier | Copy |
|---|---|---|
| `status: active` | Normal | Active |
| `status: withdrawn` | Normal | Withdrawn by the publisher |
| `status: superseded` | Normal | Superseded by the publisher *(verify-core 0.13.0)* |
| `source: attestation-chain` | Verified | Lifecycle confirmed from signed transitions |
| `source: legacy-columns` | Normal | Lifecycle from earlier-format records |
| `source: none` | Normal | No lifecycle changes |
| event that names the record, `signatureValid: false` | **Alarm** | Lifecycle event signature does not verify |
| event that names the record, `signatureValid: null` | **Alarm** | Lifecycle event unsigned |
| event that names the record, `nodeIdMatches: false` | **Alarm** | Lifecycle event has been altered |
| `signerMatchesTarget: false` | Normal | Lifecycle event from a different signer |
| `hasTimestamp / hasRekor: false` | Normal | (supplementary) |
| `unmatchedReinstatements` | Attention | Reinstatement does not lift the withdrawal |
| `keyBound: false` | Attention | Lifecycle event key not bound to the publisher |
| `missingFields` | Attention | Lifecycle event lacks a required field |
| `otherRecordAttestations` | Attention | Lifecycle event names another record |
| `entriesWithoutNode` | Attention | Lifecycle entry carries no event |
| `lifecycleHistoryState: unreadable` *(this site's own member)* | Attention | Status history could not be read in full |

The **status** (withdrawn, superseded) is a separate axis from cryptographic integrity (**P7**) and is not on the Checks line; the record page's withdrawal banner and Status History carry it. Whether the events themselves hold, and were all affirmed, is on the line (`lifecycleSignals`).

The library decides what counts, and the page repeats it. Three sentences on the page say what the reader is not being shown:

| When | The page says |
|---|---|
| The withdrawal that counts states no date that can be read | This analysis was withdrawn by the author. The date of the withdrawal could not be read. |
| A reinstatement from the publisher is in `unmatchedReinstatements`, for any reason (Status History) | This reinstatement does not change the record's status. |
| The status history is `unreadable`: the query failed, or a statement or the record's package was not fetched | This record's status history could not be read in full, so the status shown may be out of date. |

### #11 captureMethod LABEL — `metadata.captureMethod`
**Not a tier.** A signature-covered *label* describing how the bytes were captured (spec §9.2 #11 — "signed ≠ verbatim"). Rendered as a neutral informational label adjacent to the signature verdict (#111). `trust-signal.ts` provides plain-language readings in `CAPTURE_METHOD_LABELS` (`chat-flow-stream`, `claude-code-jsonl-readback`, `claude-code-self-report`).

### #12 Type resolution — `typeResolution.status`
| Status | Tier | Copy |
|---|---|---|
| `ok` | Verified | Node type recognized |
| `implicit` | Normal | Node type inferred (earlier-format package) |
| `unknown_type` | Attention | Unrecognized node type |

### #14 Signer identity — `signerIdentity.status`
| Status | Tier | Copy |
|---|---|---|
| `ok` | Verified | Signer identity matches the registry |
| `signer_identity_mismatch` | **Alarm** | Signer identity does not match the registry |
| `no_signer` | Normal | No stated signer (earlier-format package) |
| `no_registry_identity` | Normal | Registry has no identity for this key |
| `key_derived_match` | Normal | Signer identifier matches the signing key *(verify-core 0.10.0)* |
| `key_derived_mismatch` | **Alarm** | Signer identifier does not match the signing key *(verify-core 0.10.0)* |

### #15 captureMethod vocabulary — `captureMethodVocab.status`
| Status | Tier | Copy |
|---|---|---|
| `ok` | Verified | Capture method recognized for this profile |
| `captureMethod_unknown` | **Alarm** | Capture method not recognized for this profile |
| `producerProfile_bundle_unresolved` | Normal | Producer profile not resolved |
| `no_capture_method` | Normal | No capture method (earlier-format package) |

### #16 Content profile — `contentProfile.status`
| Status | Tier | Copy |
|---|---|---|
| `ok` | Verified | Content profile recognized |
| `contentProfile_absent` | Normal | No content profile stated (read as default) |
| `contentProfile_unknown` | Attention | Unrecognized content profile |
| `contentProfile_inconsistent` | Attention | Content profile contradicts the producer profile |

### #17 System prompt carried — `systemPrompt.status`
| Status | Tier | Copy |
|---|---|---|
| `ok` | Verified | System prompt carried |
| `skillText_absent` | Attention | System prompt not carried |
| `not_applicable` | Normal | No system prompt required |

### notebookProvenance — `metadata.extensions["org.civicaitools.notebook"].provenance`
| Value | Tier | Copy |
|---|---|---|
| `executed` | Normal | Executed in a signed sandbox |
| `skeleton` | Normal | Analysis notebook (not executed) |

Both readings are honest and calm (per [open-questions Q31](https://github.com/npstorey/civic-ai-tools/blob/main/docs/architecture/open-questions.md)). Both values are emitted: the executed pipeline stamps `executed`, and the skeleton generator has stamped `skeleton` since #401. A notebook carrying neither — every package published before the stamp existed — asserts nothing, and the page reads it as not stated: a reading in `notebook-provenance-reading.ts`, not a third value. The skeleton's copy names what the reader holds, an analysis notebook, rather than the code path that wrote it (#416).

---

## 5. Resolved judgment calls

Each `⚖` from the issue brief, resolved with rationale. The guiding distinction: **Alarm** is for a result the specification **rejects** (§9.1.1); **Attention** is for the *absence of a confirmation* (an unrecognized identifier that rejects nothing, an unreachable check); **Normal** is for an *expected back-compat state*.

1. **`captureMethod_unknown` → Alarm.** Specification §9.1.1, row #15: a label outside the declared profile's vocabulary rejects the record. *(Attention until v3, when the tier and the rejection were read as separate questions. A reader sees one line, and it now gives the specification's answer.)* `unknown_canonicalization_rule` (#3) and `unknown_type` (#12) reject nothing and stay Attention.

2. **`rekorCheck: unconfirmed` → Attention, `failed` → Alarm.** A log that cannot be reached is often a passing outage, and Rekor is a *supplementary* log, not the package's content: amber. A proof that is supplied and does not hold for this package rejects it: red.

3. **`keyTrust.deprecated_valid` → Normal.** `verified: true` — the signature is valid under preventive rotation (signed before the key was deprecated). It is not a fresh active-key Verified, but it is not a concern; Normal carries the rotation context calmly (**P7** — don't hide the deprecation behind a green check). For the same reason the Checks line does not read "Verified" over it: the line names the check (§3a).

4. **`keyTrust.unknown_key` → Alarm; `registry_unavailable` → Attention.** A registry that was read and does not list the key rejects the record (§9.1.1, row #5), as `revoked` and `deprecated_invalid` do. A registry that could not be read says nothing about the key: unconfirmed. *(`unknown_key` was Attention until v3.)*

5. **`contentHash_no_supported_algorithm` → Attention.** The fingerprint lists only algorithms this verifier cannot compute, so it cannot be confirmed (paralleling `unresolved_rule`). Unconfirmed, not altered.

6. **`signerIdentity.no_registry_identity` → Normal.** A legacy registry entry predating identity binding; the cross-check is skipped. A back-compat degradation, like `no_signer`.

7. **`captureMethodVocab.no_capture_method` → Normal.** Pre-ADR-0003 packages carry no captureMethod. Neutral, like an absent timestamp.

8. **Lifecycle per-attestation falses — split, not uniform.** `signatureValid: false` and `nodeIdMatches: false` are integrity of the *event itself* → a forged or altered transition → **Alarm**. But `signerMatchesTarget: false` is **Normal** — see deviation (b) below.

9. **Lifecycle on the Checks line?** The status is not; whether the events hold and were all affirmed is (see §4 #10).

10. **`keyTrust.legacy_embedded` is key-trust-only (P7) — it must not assert signature validity.** This line speaks solely to the registry dimension: an embedded signing key that is not listed in the trust registry, so the registry cannot vouch for it. It must **not** claim the signature verified — that is check #2's axis. `legacyEmbeddedKeyTrust()` returns its verdict *without re-verifying*, so the earlier copy ("its signature verified against its embedded key") created a live contradiction on a real package: the withdrawn `da9246`, whose plain-Ed25519 signature read as a #2 failure — a since-fixed Ed25519/Ed25519ph false negative in `verifySignature` (PR #118) — while #5 calmly asserted the signature had verified. Decoupling the copy keeps the two axes orthogonal and prevents the contradiction recurring on any future no-kid package whose signature genuinely fails. Shipped strings (`trust-signal.ts`, e032a01): label *"Signed with an embedded key (not in the trust registry)"*; detail *"The signature uses an embedded public key that is not listed in our published trust registry, so the registry cannot vouch for it."* (The label also drops "Signed before the trust registry existed", which misread as a temporal claim — `legacy_embedded` means "embedded key, no registry kid", which includes recent packages signed before kid storage, not only genuinely-old ones.)

### Deviations from the issue brief (flagged)

Three places where I diverged from the brief's leans, each with rationale:

- **(a) `--nyc-warning` aliased to `--nyc-caution`, not added as a fresh amber.** The brief said *"NO amber token exists — ADD `--nyc-warning`."* In fact `globals.css` already ships `--nyc-caution: #FFB320` in the NYC palette. Rather than introduce a second amber hex, I added `--nyc-warning: var(--nyc-caution);` — a semantically-named token (what the brief wanted) sourced from the existing design-system amber, so the Attention tier stays in lockstep with the palette.

- **(b) `signerMatchesTarget: false` → Normal, not Alarm.** The brief grouped this with the integrity falses (Alarm, marked `⚖`). But a non-signer-matched attestation is a **legitimately-surfaced third-party event**: per spec §8.10.3 (retention asymmetry) it is shown but does **not** move the publisher's status, and the existing `verify.ts` test (`resolveLifecycleFromChain: non-signer-matched withdraws does NOT move status`) confirms this is designed behavior, not tampering. Tiering it Alarm would cry foul over a feature. → Normal.

- **(c) Icons are stroke-outline, not the suggested `fill="currentColor"` filled glyphs.** The brief suggested filled glyphs "per house convention (the download icon)." A *filled* set with the inner `i` / `!` marks that make tiers distinguishable **without relying on color** (an accessibility requirement) needs even-odd knock-out paths. Four **stroked silhouettes** — check / circle / triangle / octagon — are hand-authored, coherent, crisp at 16px, and give four distinct shapes. The accessibility win (shape + color + aria, never color alone) outweighs matching the one existing filled glyph.

### Checks not tiered at runtime

Spec check **#13** (`nodeId` cross-check) is **not** emitted as a discrete status field by the verify route (it returns `nodeId` only as a recomputed hash string). Its tier is **reserved here** — a mismatch → **Alarm** — but it has no runtime entry in `trust-signal.ts`. When #13 gains a discrete status, add its map and tests.

---

## 6. The icon set

Four in-house, `aria-labeled`, inline-SVG glyphs — one per tier. No icon dependency, **no DTPR assets** (the memo's guardrail). Severity is conveyed three independent ways so it never depends on color alone:

| Tier | Glyph (silhouette) | `aria-label` |
|---|---|---|
| Verified | checkmark | "Verified" |
| Normal | circle + `i` (info) | "Informational" |
| Attention | triangle + `!` (warning) | "Attention" |
| Alarm | octagon + `!` (error) | "Alarm" |

The four outer shapes (check / circle / triangle / octagon) are distinct without color, supporting colorblind and screen-reader users. The shapes follow convergent severity-icon prior art (the design principles say *novelty is not a goal* — follow convention). They live in `TrustSignal.tsx`; the tier → glyph/color/aria mapping is `TIER_META` in `trust-signal.ts`.

---

## 7. Implementation map

| Artifact | Path | Role |
|---|---|---|
| This note | `docs/trust-signal-vocabulary.md` | The taxonomy + resolved judgment calls (source of truth). |
| Vocabulary library | `src/lib/evidence/trust-signal.ts` | `TrustTier`, `TIER_META`, the per-check `*_SIGNALS` maps, resolver helpers (`resolveSignature`, `resolveRekor`, …), `CAPTURE_METHOD_LABELS`, `NOTEBOOK_PROVENANCE_SIGNALS`, and the Checks line (`summarizeIntegrity`). Two runtime values come from the verify library, through its browser-safe entry (`verify-core/index.ts`): `rejectingChecks` and `RFC3161_REASON_STATUS`. Client-safe. |
| Coverage test | `src/lib/evidence/trust-signal.test.ts` | Proves total coverage of the emitted status codes, the load-bearing splits, and the synthetic-legacy all-calm guarantee. |
| Checks-line test | `src/lib/evidence/checks-line.test.ts` | Drives every result in the library's rejection table through the Checks line. |
| Component | `src/components/evidence/TrustSignal.tsx` | Presentational `<TrustSignal tier label detail? icon? />`; the four glyphs; consumes `TIER_META`. |
| Amber token | `src/app/globals.css` | `--warning` (→ `--caution`). |

**How total coverage holds by construction.** Each verify-library status union was refactored (behavior-preservingly) into a source-of-truth const-array, e.g. `KEY_TRUST_STATUSES` with `type KeyTrustStatus = typeof KEY_TRUST_STATUSES[number]`. The signal maps are typed `Record<KeyTrustStatus, …>`, so a status added upstream fails the compile until it is tiered here; the coverage test iterates the same arrays at runtime as a belt-and-suspenders and to assert the load-bearing tier *values*. The array and the map cannot drift.

**The consumer.** `EvidenceActions.tsx` reads the verify route's reply as `IntegrityGlanceInput`, a subset of the library's own `VerifyResult`, so a member the library renames or drops fails the compile.
