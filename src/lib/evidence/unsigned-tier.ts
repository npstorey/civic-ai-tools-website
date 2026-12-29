// Unsigned-tier gate + indicator logic (S3a P3, #166; ADR-0020 Decisions B/C).
//
// ADR-0020 models "unsigned" as a SIGNING STATUS orthogonal to visibility:
// an unsigned package carries no signature, and because Rekor logging is
// signature-gated it has no transparency-log entry and no attributable
// commitment. It is therefore not `sealed` (ADR-0016 §A: sealed = signed +
// RFC-3161-timestamped + Rekor-logged) and may reach NEITHER `sealed` NOR
// `public` (Decision C) — the unsigned dev tier is confined to local
// produce-and-inspect. Three guards bound the tier (ADR-0020 §Consequences):
//
//   1. the seal/commit action is unreachable unsigned  → `evaluateSealCommitGate`
//      (server-side, wired into POST /api/records and POST
//      /api/records/[slug]/publish) + `evaluateUnsignedRecordPublishGate`
//      (the per-record form: a historical row persisted without a signature
//      cannot be promoted to public even on a signed instance);
//   2. mandatory labeling                              → trust-signal.ts
//      (`NO_SIGNING_KEY_SIGNAL` / `OVERALL_INTEGRITY_SIGNALS.unsigned`);
//   3. the verifier won't bless it                     → structural (an
//      unsigned artifact cannot produce "commitment verified").
//
// Plus: a running-unsigned indicator shows outside a dev environment
// (`shouldShowRunningUnsignedIndicator`, rendered by
// components/RunningUnsignedBanner.tsx). Dev stays calm.
//
// Everything here is PURE over an env-shaped record (default `process.env`,
// read at call time) so the decisions are unit-testable without touching the
// process environment. No values are read beyond presence, except that the two
// signer variables are compared with the compose file's local default.
//
// SIGNING IS A PAIR. Custody is `PUBLISHER_SIGNING_KEY`; identity is
// `PUBLISHER_KEY_ID` — the kid a verifier uses to look this instance's public
// key up in its trust registry. Each also answers to its prior-era `EVIDENCE_`
// spelling (the 2026-08-19 vocabulary settlement, Appendix J; the precedence
// rule and the deprecation warning live in `src/lib/publisher-env.ts`), which
// is why every presence test below goes through `lookupPublisherEnv` rather
// than indexing the env record by a literal name. Both halves are required,
// with no coded
// default for either. A hardcoded default kid used to stand in for the second
// half, which meant an operator who set a key but no kid left this tier
// silently and signed every package under the REFERENCE deployment's kid: the
// signature is theirs, the label points at someone else's registry entry, so
// the record fails verification while appearing to claim another party's
// identity. That is a misattribution and verifiability defect (the private
// key is never involved — a clone always supplies its own). There is now no
// case in which an instance emits a kid it did not configure.
//
// IDENTITY IS THE THIRD LEG (#258). The same doctrine now covers the
// instance-identity set (INSTANCE_IDENTITY_REQUIRED_SUFFIXES in
// site-config.ts):
// signed output names the publisher's origin, signer, trust registry, and
// platform agent, and those used to default to the reference deployment's
// values. A signing pair with no declared identity is refused
// (`instance_identity_missing`, naming the exact missing variables) rather
// than signed under someone else's name. A signer variable still at the
// compose file's local default (`LOCAL_DEFAULT_SIGNER`) is not declared either:
// the signing identity must be set by the operator.

// Identity is the THIRD leg of go-to-production (#258, portability-audit
// findings A1/A2): custody (key) + declared kid + declared instance
// identity. The required-variable list lives beside the getters it governs
// (site-config.ts) so the two cannot drift.
import { INSTANCE_IDENTITY_REQUIRED_SUFFIXES, LOCAL_DEFAULT_SIGNER } from '../site-config.ts';
import {
  canonicalEnvName,
  lookupPublisherEnv,
  priorEraEnvName,
} from '../publisher-env.ts';

type EnvLike = Record<string, string | undefined>;

/** THE presence test — non-empty after trim. Presence only; no value is ever
 *  inspected further. Whitespace-only is absent, matching the preflight. */
function isPresent(raw: string | undefined): boolean {
  return typeof raw === 'string' && raw.trim().length > 0;
}

/** Whether this instance holds signing-key custody (`PUBLISHER_SIGNING_KEY`,
 *  or its prior-era spelling). */
export function isSigningKeyConfigured(env: EnvLike = process.env): boolean {
  return isPresent(lookupPublisherEnv('SIGNING_KEY', env).value);
}

/**
 * Whether this instance has declared its signing identity
 * (`PUBLISHER_KEY_ID`, or its prior-era spelling). No default: the kid names a
 * specific entry in a specific trust registry, so guessing one is asserting an
 * identity.
 */
export function isSigningKeyIdConfigured(env: EnvLike = process.env): boolean {
  return isPresent(lookupPublisherEnv('KEY_ID', env).value);
}

/**
 * The signer variables that still hold the compose file's local default, by
 * canonical name. Compared trimmed, under whichever spelling answered.
 */
export function localDefaultSignerVars(env: EnvLike = process.env): string[] {
  return INSTANCE_IDENTITY_REQUIRED_SUFFIXES.filter((suffix) => {
    const local = LOCAL_DEFAULT_SIGNER[suffix];
    return local !== undefined && lookupPublisherEnv(suffix, env).value?.trim() === local;
  }).map(canonicalEnvName);
}

/** Both halves of the signing pair: key custody and a declared kid. */
function isSigningPairConfigured(env: EnvLike): boolean {
  return isSigningKeyConfigured(env) && isSigningKeyIdConfigured(env);
}

/**
 * Whether this instance can sign — the producer-tier discriminator (ADR-0020
 * §B: unsigned dev → per-instance signed). Requires BOTH halves: key custody
 * AND a configured kid. A half-configured instance is `false` here, i.e. it
 * is treated as not configured rather than as a partial success — it must not
 * pass any gate that a fully-signed instance passes. Nor does an instance
 * whose signer is still the compose file's local default: it signs nothing.
 */
export function isSigningConfigured(env: EnvLike = process.env): boolean {
  return isSigningPairConfigured(env) && localDefaultSignerVars(env).length === 0;
}

/**
 * The instance-identity variables (site-config.ts) NOT declared in `env` —
 * empty when the identity is fully declared. A variable is undeclared when it
 * is absent or still holds the compose file's local default. Two-name aware:
 * a variable set under EITHER accepted spelling counts as present, while a
 * MISSING one is reported under its canonical name (naming
 * the prior-era spelling in a refusal would tell an operator to set the name
 * this settlement is retiring).
 * A signing instance without these would emit another deployment's identity
 * into signed output (#258 A1), so the seal/commit gate refuses on any
 * non-empty result, naming exactly these variables.
 */
export function missingInstanceIdentityVars(env: EnvLike = process.env): string[] {
  const atLocalDefault = localDefaultSignerVars(env);
  return INSTANCE_IDENTITY_REQUIRED_SUFFIXES.filter(
    (suffix) =>
      !isPresent(lookupPublisherEnv(suffix, env).value) ||
      atLocalDefault.includes(canonicalEnvName(suffix)),
  ).map(canonicalEnvName);
}

/** Whether this instance has declared its identity (all required vars set). */
export function isInstanceIdentityConfigured(env: EnvLike = process.env): boolean {
  return missingInstanceIdentityVars(env).length === 0;
}

/** The refusal a seal/commit attempt receives in the unsigned tier. */
export interface SealCommitGateRefusal {
  status: number;
  body: { error: string; code: string };
}

/**
 * Guard 1 (instance form): the seal/commit action is unreachable unless BOTH
 * halves of the signing pair are configured. Returns `null` when they are
 * (the action may proceed) and a refusal otherwise. Wired server-side in
 * front of every route that reaches the signing path, so a run that cannot
 * sign honestly cannot persist a `sealed`- or `public`-labeled record — per
 * Decision C an unsigned package may reach neither state, so the whole
 * persist action is gated, not just one visibility value.
 *
 * Three distinct refusals, because they are three distinct operator
 * situations:
 *
 *   - `unsigned_tier` (403) — no signing key at all. A legitimate tier;
 *     signing is the go-to-production step the operator has not taken yet.
 *   - `signing_key_id_missing` (500) — a key but no `PUBLISHER_KEY_ID` (nor
 *     its prior-era spelling). NOT a
 *     legitimate state: the operator intends to sign and the instance is
 *     misconfigured, so this is a server fault, named specifically rather
 *     than folded into the tier message an operator has already moved past.
 *   - `instance_identity_missing` (500) — the signing pair is configured but
 *     the instance-identity set (#258) is not. Also not a legitimate state:
 *     signed output would have to name an origin, signer, and registry this
 *     instance never declared, and there is no coded default to fill them
 *     with — the reference deployment's values were removed from the runtime
 *     path precisely so they cannot be substituted here. The refusal names
 *     EXACTLY the missing variables, and says so when one is missing because
 *     it still holds the compose file's local default.
 */
export function evaluateSealCommitGate(
  env: EnvLike = process.env,
): SealCommitGateRefusal | null {
  if (isSigningPairConfigured(env)) {
    const missing = missingInstanceIdentityVars(env);
    if (missing.length === 0) return null;
    const atLocalDefault = localDefaultSignerVars(env);
    return {
      status: 500,
      body: {
        error:
          'This instance can sign but has not declared its identity: ' +
          `${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} not ` +
          'set in this environment. ' +
          (atLocalDefault.length === 0
            ? ''
            : `(${atLocalDefault.join(', ')} still ${atLocalDefault.length === 1 ? 'holds' : 'hold'} ` +
              'the local default docker-compose.yml supplies, which counts as not set.) ') +
          'Sealing and publishing are refused ' +
          'rather than emitted under an identity this instance never ' +
          'configured — signed output naming an origin, signer, or trust ' +
          'registry that is not yours misattributes the publisher and ' +
          "cannot verify against this instance's registry. (The signing key " +
          'itself is unaffected: this is a misattribution and verifiability ' +
          'failure, not a key disclosure.) Set the missing variable(s) — ' +
          'see docs/instance-setup.md.',
        code: 'instance_identity_missing',
      },
    };
  }

  if (isSigningKeyConfigured(env)) {
    return {
      status: 500,
      body: {
        error:
          'This instance has a signing key but has not declared its signing ' +
          `key id: ${canonicalEnvName('KEY_ID')} is not set in this ` +
          `environment (nor its prior-era name ${priorEraEnvName('KEY_ID')}, ` +
          'which is still accepted). Sealing ' +
          'and publishing are refused rather than signed under a key id this ' +
          'instance never configured — a package labeled with a kid that ' +
          "resolves to some other deployment's public key cannot verify, and " +
          'claims an identity that is not this instance\'s. (The signing key ' +
          'itself is unaffected: this is a misattribution and verifiability ' +
          `failure, not a key disclosure.) Set ${canonicalEnvName('KEY_ID')} ` +
          "to the kid of the active entry in this instance's trust registry — see " +
          'docs/instance-setup.md.',
        code: 'signing_key_id_missing',
      },
    };
  }

  return {
    status: 403,
    body: {
      error:
        'This instance is running unsigned — no signing key is configured. ' +
        'Sealing or publishing an analysis requires a signature: an unsigned ' +
        'package can reach neither the sealed nor the public state (ADR-0020). ' +
        'Analyses still run and can be inspected locally; an operator enables ' +
        `signing (${canonicalEnvName('SIGNING_KEY')} and ` +
        `${canonicalEnvName('KEY_ID')}, both required; each also answers to ` +
        'its prior-era EVIDENCE_* spelling) ' +
        'via docs/instance-setup.md.',
      code: 'unsigned_tier',
    },
  };
}

/**
 * Guard 1 (per-record form): a record persisted WITHOUT a signature (a
 * historical unsigned-sealed row, predating this gate) cannot be promoted
 * to `public` — even on an instance that has since configured signing. The
 * base package has no signature to back a public state; per Decision C it can
 * reach neither `sealed` nor `public`. The row itself is NOT migrated or
 * relabeled — the gate is on the action going forward, and the record keeps
 * rendering (with prominent unsigned labeling per guard 2).
 */
export function evaluateUnsignedRecordPublishGate(
  basePackageSignature: string | null,
): SealCommitGateRefusal | null {
  if (basePackageSignature) return null;
  return {
    status: 409,
    body: {
      error:
        'This analysis was persisted without a signature; an unsigned package ' +
        'cannot be published — it can reach neither the sealed nor the public ' +
        'state (ADR-0020).',
      code: 'unsigned_package',
    },
  };
}

/**
 * Why this instance cannot sign, for the site-wide indicator — or `null` when
 * nothing should be shown.
 *
 *   - `no_signing_key` — the unsigned tier (ADR-0020 §Consequences: "a
 *     running-unsigned indicator/banner shows outside a dev environment").
 *     Dev (and test) stay calm: the unsigned tier is the intended first-run
 *     state there. Anywhere else, running unsigned must never be silent, so
 *     an unknown NODE_ENV shows the indicator too.
 *   - `no_key_id` — a signing key with no `PUBLISHER_KEY_ID` (nor its
 *     prior-era spelling). Shown in EVERY
 *     environment, dev included: it is not an intended state anywhere, and
 *     dev is precisely where an operator wiring signing up should see it
 *     before the same half-configuration reaches a deploy.
 *   - `identity_missing` — the signing pair is configured but the instance-
 *     identity set (#258) is not. Same treatment as `no_key_id`, for the same
 *     reason: a can-sign-but-cannot-emit-honestly instance is a
 *     misconfiguration everywhere, and every seal/publish attempt will be
 *     refused with `instance_identity_missing`.
 */
export type UnsignedIndicatorReason =
  | 'no_signing_key'
  | 'no_key_id'
  | 'identity_missing';

export function resolveUnsignedIndicator(
  env: EnvLike = process.env,
): UnsignedIndicatorReason | null {
  if (isSigningPairConfigured(env)) {
    return isInstanceIdentityConfigured(env) ? null : 'identity_missing';
  }
  if (isSigningKeyConfigured(env)) return 'no_key_id';
  if (env.NODE_ENV === 'development' || env.NODE_ENV === 'test') return null;
  return 'no_signing_key';
}

/** Whether the indicator/banner renders at all. */
export function shouldShowRunningUnsignedIndicator(
  env: EnvLike = process.env,
): boolean {
  return resolveUnsignedIndicator(env) !== null;
}
