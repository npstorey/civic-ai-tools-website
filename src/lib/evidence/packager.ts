// Evidence-package builder — app-side adapter over
// @typedstandards/civic-typed-harness + @typedstandards/produce-core
// (S3a P2, #166; the verify-core shim pattern of #116-WS3 applied to the
// assembly layer).
//
// The operating rule (ADR-0021 §B): THE HARNESS DERIVES, THE CORE ASSEMBLES.
//   - produce-core owns envelope ASSEMBLY (`buildEnvelope`) with the byte-
//     compat discipline: conditional spreads, the v0.1 `type` discriminator,
//     contentHash computed from the base object and spread last, the shared
//     §8.2 envelope-hash detection chain.
//   - the civic harness owns the DERIVATIONS: the datHere policy
//     (producerProfile auto-derive, canonicalization-rule selection,
//     summary-emission gate, the `org.civicaitools.environment` extension),
//     skill extraction from the trace's `skill_fetch` span, the BlobRef-safe
//     trace-inspection fallback, and the PROV-O graph build.
//   - THIS FILE supplies what stays app-side: the determinism inputs
//     (`randomUUID` / clock / active kid — ADR-0021 §D: the core takes them
//     as arguments), the `deriveOperationType` fallback (the MCP registry is
//     app knowledge), the data-source population via the app's resolver
//     (./data-sources.ts), the instance-identity config (ADR-0020:
//     publication host + PROV platform agent from `src/lib/site-config.ts`),
//     and the MCP server addresses a record names (`serverAddressPolicy`
//     below: this instance's configured servers, for a run it made).
//   - WHAT THE RUN RECORDED ABOUT ITSELF (#599 W4, ADR-0033). The query
//     routes write five facts onto the trace's root span at run time — the
//     date the prompt asserted, the servers the run's configuration had, the
//     tools it offered, each source's offered-reason and the prompt's
//     components — and this module reads them back with the harness's
//     `extractRunAttributes`, in preference to anything it could read at
//     publish (#495, #475). A trace without them is packaged as before.

import crypto from 'crypto';
// The inventory loader, for its effect (S6 B3, the seat's ruling I): it serves the loaded router to the map this
// module's readers use (`dataSourceRegistry`, `appToolSourceResolver`), so a package states the same `dataSources`
// whichever route loaded first, a publish route loaded on its own included. As `client.ts` does for a call.
import '../mcp/inventory.ts';
import { buildProvenanceGraph, type ProvGraph } from './provenance.ts';
import { appToolSourceResolver, buildDataSources, dataSourceRegistry, type DataSourceEntry } from './data-sources.ts';
import { getActiveKeyId, type SignerIdentity } from './signing.ts';
import { isBlobRef, parseBlobRef, type BlobRef } from './blob-ref.ts';
import { deriveOperationType } from '../mcp/operation-types.ts';
import {
  buildEnvelope,
  sha256Hex,
  DEFAULT_CONTENT_TYPE,
  type EnvelopeQuery,
} from '@typedstandards/produce-core';
import {
  deriveDatHereEnvelopeFields,
  extractRunAttributes,
  extractSkillMetadata,
  traceForInspection,
  withRunServerAddresses,
  CIVICAITOOLS_PROVENANCE_CONFIG,
  type CivicSourceRegistry,
  type DatHereMcpServer,
  type ProvenanceConfig,
} from '@typedstandards/civic-typed-harness';
import {
  configuredAddressForSource,
  MCP_SOURCE_ADDRESS_FIELD,
  configuredMcpServers,
  readMcpEnvFromProcess,
} from '../mcp/registry.ts';
import {
  requirePublicationHost,
  getPlatformAgentOverrides,
  InstanceIdentityError,
} from '../site-config.ts';
import { canonicalEnvName } from '../publisher-env.ts';
import { withOutputFormatExtension } from '../output-format/record.ts';
import { withCitedValuesExtension } from '../cited-values/record.ts';
import { getModelApiKind } from '../model-client.ts';
import { modelAgentDescription } from '../model-catalog.ts';

// Two-family node type taxonomy (spec §8.1.1, §8.12, ADR-0009): every node
// carries `type` of the form `content/<noun>/v<N>` or `attestation/<verb>/v<N>`.
// AI-Assisted Analysis output defaults to `content/analysis/v1`; pre-v0.1
// packages omit the field and are interpreted as this value. Re-exported from
// produce-core (same value).
export { DEFAULT_CONTENT_TYPE };

/**
 * Capture method for the package contents (ADR-0003).
 *
 * Describes *how* the content was captured — the integrity-of-pipeline
 * property. Orthogonal to `ContentProfile` (ADR-0004), which describes
 * *what shape* the content is in.
 *
 * - `chat-flow-stream` — website server captured bytes as the model
 *   streamed to the browser. Verbatim by construction at the wire layer.
 * - `claude-code-jsonl-readback` — Claude Code publish skill read each
 *   turn's `content` and per-invocation `usage` directly from the session
 *   JSONL, filtering to `text`-typed content blocks. Verbatim by
 *   construction at the JSONL layer.
 * - `claude-code-self-report` — legacy: the publishing model paraphrased
 *   from in-context memory. Deprecated 2026-04-28; retained so packages
 *   predating that date can be labeled with their actual capture method.
 */
export type CaptureMethod =
  | 'chat-flow-stream'
  | 'claude-code-jsonl-readback'
  | 'claude-code-self-report';

/**
 * Content profile for the package contents (ADR-0004).
 *
 * Describes *what shape* the content is in — orthogonal to `CaptureMethod`.
 *
 * - `default` — legacy content shape. Pre-ADR-0004 packages omit the
 *   `contentProfile` field entirely; verifiers treat absence as `default`.
 *   No additional normative requirements beyond §8.1 of the specification.
 * - `datHere` — A-G envelope content profile (spec §8.7) with a
 *   deterministic Jupyter notebook in section E reproducing the rendered
 *   answer (F) against the documented runtime + stable upstream data.
 *   Packages with this profile MUST satisfy §8.7.1 requirements
 *   (full-text prompt, system prompt present, environment metadata
 *   present, notebook present, rendered answer present, summary present).
 *
 * `contentProfile` and `captureMethod` are independent. A chat-flow-stream
 * capture can have either content profile; the same is true for any other
 * captureMethod value. Future content profiles add ADRs and extend this
 * union.
 */
export type ContentProfile = 'default' | 'datHere';

export interface ToolCallInput {
  name: string;
  args: Record<string, unknown>;
  resultSummary?: { rows: number; columns: number };
  duration_ms?: number;
  operationType?: string;
  /**
   * Set when the loop recorded the call as rejected (`ToolCallRecord.failed`,
   * run-tool-loop.ts): the source did not answer it, or answered it with a
   * failure — a JSON-RPC `error`, or a result carrying `isError: true` (#429).
   * Carried into the envelope's `queries[]` as `failed`/`failureKind`, so a
   * reader of the package can tell a rejected call from one that returned
   * nothing (#384, family F5). Absent means the call was not recorded as
   * failed — never `false` — and the packager writes neither key when neither
   * was recorded.
   *
   * It also decides whether the call asserts an ACCESS: the harness reads it
   * (`ToolCallSummary.failed`, 0.4.0) and a call recorded as failed mints no
   * `dataSources` entry on either branch — no dataset-keyed entry, and no
   * aggregate source marked accessed (#192).
   */
  failed?: boolean;
  /**
   * Why, when `failed` is true: the loop's closed set (`timeout`,
   * `unavailable`, `not_configured`, `not_offered`, `unknown`, `base_changed`,
   * `refused_before_send`). A string here, not that union, because the
   * publish body is an API any producer can post to.
   */
  failureKind?: string;
}

export interface PackageInput {
  /** OTel trace object OR a BlobRef pointing at the same content stored
   *  out of band. When a BlobRef is supplied, the packager cannot walk
   *  trace spans to auto-extract skill metadata or build a rich PROV-O
   *  graph; publishers shipping trace-as-BlobRef should also provide
   *  `skillMetadataOverride` so those fields aren't blanked. */
  trace: Record<string, unknown> | BlobRef;
  prompt: string;
  /** Assistant output text OR a BlobRef pointing at it. The detail-page
   *  renderer resolves BlobRef outputs server-side; verify follows the
   *  reference and confirms the hash matches. */
  output: string | BlobRef;
  toolCalls: ToolCallInput[];
  /**
   * The operator-DECLARED model identity, and the only model string this
   * module has a name for (website#30 P3).
   *
   * It reaches three places, all inside canonical JSON and therefore all under
   * the signature: `cost.model`, the PROV-O model agent's `dcterms:title`, and
   * — via the harness's `deriveDatHereEnvelopeFields` —
   * `extensions["org.civicaitools.environment"].modelVersion`.
   *
   * What must NEVER arrive here is a `CatalogEntry.endpointModel`: under the
   * `azure-openai` dialect that is a deployment name, an operator's private
   * label for a resource, and a record that asserted it would be claiming an
   * alias is a model. Callers hold both strings as a `ModelIdentity` and pass
   * `declared`; the packager is deliberately blind to the other half, which is
   * what makes "no deployment alias in the package" a property of this
   * module's interface rather than of every call site's discipline.
   */
  model: string;
  /**
   * The portal the RUN selected.
   *
   * @deprecated 2026-09-11 (#421, ruled D5 in #434) — optional, and read by
   * nothing. It is removed at the next major version of the publish contract
   * (`docs/api/records-publish.md`), not before, because external publishers
   * send it on the wire and the publish route accepts it. Put a portal on the
   * call that addressed it (`ToolCallInput.args.portal`) instead.
   *
   * ACCEPTED AND NOT CONSULTED, as of #192's website half. Nothing in this
   * module reads it any more: `dataSources` states the portal each CALL
   * carried (the harness's `fallbackPortal` has been inert since 0.3.1 and is
   * no longer passed), the PROV-O graph states the portal each SPAN carried
   * (`ProvenanceInput.portal`, likewise), and `queries[]` reads
   * `tc.args.portal` per call. A run-level portal is not a claim any of those
   * three surfaces can honestly make: a call that addressed a different portal,
   * or none, would be attributed to this one.
   *
   * Optional rather than deleted: an unknown property in an object literal is
   * a compile error, so deleting it would break every caller that still passes
   * it. The publish route no longer passes it, and a package built with either
   * of two values here or with none has one hash —
   * `run-level-portal-reaches-no-byte.test.ts` drives that on a fixture whose
   * calls name a different portal, and none, on datasets that reach
   * `dataSources`.
   */
  portal?: string;
  tokenUsage: { promptTokens?: number; completionTokens?: number };
  duration_ms?: number;
  promptVisibility: 'full_text' | 'hash_only';
  title: string;
  summary: string;
  /**
   * Capture method label per ADR-0003. Optional at the packager layer so
   * existing tests and any internal call sites that don't supply it still
   * produce canonical JSON identical to pre-ADR shape. Required at the
   * route layer (`POST /api/evidence` rejects requests that omit it) so
   * every published package has an explicit, signed label.
   */
  captureMethod?: CaptureMethod;
  /**
   * Content profile label per ADR-0004. Optional; absence is treated as
   * `default`. Set to `'datHere'` to produce an A-G envelope package
   * (spec §8.7), which triggers two additional packager behaviors:
   * `summary` is emitted into canonical JSON (covered by the package
   * hash) and `extensions["org.civicaitools.environment"]` is auto-
   * emitted. Both behaviors are no-ops when contentProfile is `default`
   * or absent, preserving byte-identical pre-ADR-0004 canonical JSON
   * for legacy packages.
   */
  contentProfile?: ContentProfile;
  /**
   * Producer Profile label per ADR-0006 (spec §8.1.1, §8.6). Compound
   * `<profile-type>/<profile-subtype>` string. Optional at the packager
   * layer (conditional-spread keeps existing-shape inputs byte-identical);
   * when omitted but `contentProfile === 'datHere'`, the packager
   * auto-derives `'ai-assisted-analysis/datHere'`. The route default-fills
   * and validates the consistency invariant.
   */
  producerProfile?: string;
  /**
   * Node type per the two-family taxonomy (ADR-0009, spec §8.1.1, §8.12).
   * Optional at the packager layer so existing-shape inputs stay
   * byte-identical; the route default-fills `'content/analysis/v1'` for the
   * standard publish path. Absence is interpreted as `content/analysis/v1`.
   */
  type?: string;
  /**
   * Envelope-side identity claim per ADR-0009 (spec §8.1.1, §8.5).
   * "Recommended": the route default-fills it from the active signing key.
   * Optional at the packager layer (conditional-spread); pre-v0.1 packages
   * have no signer and verifiers derive it from the trust registry instead.
   */
  signer?: SignerIdentity;
  /**
   * Override the skill metadata that the packager would otherwise extract
   * from the trace. Required when `trace` is a BlobRef (the packager can't
   * inspect trace spans in that case). Also accepts a BlobRef for
   * `skillText` so publishers can dedupe very large composed skills
   * across packages.
   */
  skillMetadataOverride?: {
    systemPromptHash?: string;
    mcpServerUrl?: string;
    skillText?: string | BlobRef;
  };
  /**
   * Optional implementation-specific artifacts.
   * Keys MUST follow reverse-DNS conventions (e.g., "org.civicaitools.notebook")
   * to prevent collisions across adopters of the evidence package spec.
   */
  extensions?: Record<string, unknown>;
}

export interface EvidencePackage {
  metadata: {
    schemaVersion: string;
    packageId: string;
    createdAt: string;
    /** Key identifier that signed this package. Captured in the canonical
     *  hash so a kid swap produces a different hash (defense against
     *  post-hoc trust-registry relabeling). Verifiers cross-check this
     *  against the `kid` embedded in the signature blob. */
    signingKeyId: string;
    /** Capture-method label (ADR-0003). Present on packages built after
     *  the ADR's enforcement landed; absent on legacy packages, which the
     *  detail page surfaces as "Unknown (pre-ADR-0003)". When set, the
     *  field is part of canonical JSON and therefore covered by the
     *  package hash and signature. */
    captureMethod?: CaptureMethod;
    /** Content-profile label (ADR-0004). Present on packages built after
     *  ADR-0004's enforcement landed *and* whose publisher selected a
     *  non-default profile. Absence is treated as `default`. When set,
     *  the field is part of canonical JSON and therefore covered by the
     *  package hash and signature. */
    contentProfile?: ContentProfile;
  };
  /** Producer Profile label (ADR-0006, spec §8.1.1). Top-level envelope
   *  field (parallel axis to `metadata.contentProfile`, which stays nested
   *  as the grandfathered legacy alias). Present when supplied or
   *  auto-derived for the datHere content profile; covered by the package
   *  hash and signature when present. */
  producerProfile?: string;
  /** Node type per the two-family taxonomy (ADR-0009, spec §8.1.1, §8.12).
   *  Top-level. Present on packages built via the publish route (default
   *  `content/analysis/v1`); absence is interpreted as `content/analysis/v1`. */
  type?: string;
  /** Envelope-side identity claim (ADR-0009, spec §8.1.1, §8.5). Top-level.
   *  Distinct from the signature envelope (`kid`/publicKey); verifiers
   *  cross-check the two via the trust registry (check #14). Absent on
   *  pre-v0.1 packages. */
  signer?: SignerIdentity;
  /** Content-canonicalization rule URI (spec §8.1.1, §8.2). Names how the
   *  off-log content reduces to the bytes `contentHash` fingerprints. Emitted
   *  on v0.1 packages: `…/legacy-json/v1` by default, `…/dathere-ag-jupyter/v1`
   *  for the datHere content profile. Absent on pre-v0.1 packages (verifiers
   *  infer the rule from contentProfile). Covered by the envelope hash. */
  contentCanonicalization?: string;
  /** Multihash content-hash digest set (spec §8.1.1, §8.2). Object keyed by
   *  lowercase algorithm name (`sha256` required default) with hex digest
   *  values, fingerprinting the off-log content canonicalized per
   *  `contentCanonicalization`. Its presence as a multihash object is the
   *  §8.2 detection signal routing a package to the JCS chain; pre-v0.1
   *  packages omit it and stay on the legacy `JSON.stringify` chain. Covered
   *  by the envelope hash. */
  contentHash?: Record<string, string>;
  prompt: {
    hash: string;
    visibility: 'full_text' | 'hash_only';
    text?: string;
  };
  /** One entry per tool call: produce-core's `EnvelopeQuery`, imported rather
   *  than mirrored. The hand-copied type this replaced could type-check while
   *  the mapping below dropped a key the core re-emits — which is how a
   *  rejected call reached the package looking like one that returned nothing
   *  (#384, F5). */
  queries: EnvelopeQuery[];
  dataSources: DataSourceEntry[];
  cost: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
    model: string;
    durationMs?: number;
  };
  skillMetadata: {
    systemPromptHash?: string;
    mcpServerUrl?: string;
    /** Inline skill text, or a BlobRef for very large composed skills.
     *  The detail page fetches the blob lazily when the section expands. */
    skillText?: string | BlobRef;
  };
  /** Assistant output. Inline text on historic packages; a BlobRef on
   *  packages that uploaded large outputs via the upload-token flow. */
  output: string | BlobRef;
  /** OTel trace, either inline or referenced by hash. */
  trace: Record<string, unknown> | BlobRef;
  /** Short, indexable, citation-ready summary (spec §8.1.1, ADR-0004).
   *  Required when `metadata.captureMethod === 'datHere'`; optional and
   *  typically absent for other capture methods (where summary lives on
   *  the DB row only). When present in the canonical JSON, it is covered
   *  by the package hash and the platform signature. */
  summary?: string;
  provenance?: ProvGraph;
  /**
   * Optional implementation-specific artifacts, keyed by reverse-DNS identifier
   * (e.g., "org.civicaitools.notebook"). Core consumers of the evidence package
   * spec MUST NOT require any particular extension. Extensions are included in
   * the canonical JSON and therefore covered by the package hash.
   */
  extensions?: Record<string, unknown>;
}

/**
 * WHICH ADDRESSES A RECORD MAY STATE FOR THE MCP SERVERS OF ITS RUN — the one
 * decision point (Wave N12 W5, ruling A of the ORCH's G13 on #470).
 *
 * The packager reads THIS process's MCP configuration, but it also packages
 * runs this process did not make: `POST /api/evidence` accepts every
 * `captureMethod`, and only `chat-flow-stream` is defined as a capture this
 * instance made ("website server captured bytes as the model streamed to the
 * browser" — `CaptureMethod` above; `docs/api/records-publish.md`,
 * `captureMethod`). A `claude-code-*` capture ran in someone's Claude Code
 * session against servers that session was configured with, so this
 * instance's configuration says nothing about it.
 *
 *   - `'configured'` — a run this instance made: every source's address is the
 *     one this instance is configured with, and the environment extension
 *     lists every server in the routing registry.
 *   - `'unknown'` — any other capture, or none: no registry entry carries an
 *     address, so no source agent gets one from here (the trace's skill-fetch
 *     URL still names the skill source, which is the capture's own record),
 *     and the environment extension keeps the skill-fetch URL alone.
 *   - `'reference'` — the harness's reference constants and the skill-fetch
 *     URL alone: the registry and server list every capture got before W5. No
 *     capture reaches it today. It is ruling A's named
 *     alternative (C): switching the non-`chat-flow-stream` branch below from
 *     `'unknown'` to `'reference'` is the whole of that change.
 *
 * The label is the caller's: the publish route validates it against the
 * profile's vocabulary and signs it, and does not otherwise establish where
 * the run happened.
 */
export type ServerAddressPolicy = 'configured' | 'unknown' | 'reference';

export function serverAddressPolicy(captureMethod: CaptureMethod | undefined): ServerAddressPolicy {
  return captureMethod === 'chat-flow-stream' ? 'configured' : 'unknown';
}

/**
 * The provenance source registry under a policy, KEYED BY SOURCE ID (anchor
 * #470 rider C1). Each entry keeps the harness vocabulary — `displayName`,
 * `agentTitle`, `catalogType`, `aggregatePortalUrl` stay
 * `CIVIC_SOURCE_REGISTRY`'s — and its `serverUrl` is either this instance's
 * configured address, as configured, or absent. The key is omitted, never set
 * to `''`, because this is a typed value other code reads; the harness would
 * omit `civic:serverUrl` for `''` as well, so the signed bytes cannot tell the
 * two apart.
 */
export function sourceRegistryForPolicy(policy: ServerAddressPolicy): CivicSourceRegistry {
  const reference = CIVICAITOOLS_PROVENANCE_CONFIG.sourceRegistry;
  if (policy === 'reference') return reference;
  const configured = policy === 'configured' ? readMcpEnvFromProcess() : undefined;
  const registry: CivicSourceRegistry = {};
  // An addressed source the harness's reference registry does not name (router 0.11.0, CKAN-1 P3: the hosted CKAN
  // server), after the reference's, with this instance's vocabulary (`dataSourceRegistry`), so its agent carries the
  // address the instance routes it to, as the reference's addressed sources' do.
  const instance = dataSourceRegistry();
  const addressed = Object.keys(MCP_SOURCE_ADDRESS_FIELD).filter((id) => !Object.hasOwn(reference, id) && Object.hasOwn(instance, id));
  for (const [sourceId, info] of [...Object.entries(reference), ...addressed.map((id) => [id, instance[id]] as const)]) {
    const { serverUrl: _referenceAddress, ...vocabulary } = info;
    void _referenceAddress;
    const address = configured ? configuredAddressForSource(configured, sourceId) : undefined;
    registry[sourceId] = address ? { ...vocabulary, serverUrl: address } : vocabulary;
  }
  return registry;
}

/**
 * The servers the environment extension lists under a policy, or `undefined`
 * to leave the harness on the skill-fetch URL it has always used. Under
 * `'configured'`: every server in `buildMcpRegistry(readMcpEnvFromProcess())`,
 * in that insertion order, `{ url: <address as configured>, name: <source id> }`.
 */
export function mcpServersForPolicy(policy: ServerAddressPolicy): DatHereMcpServer[] | undefined {
  return policy === 'configured' ? configuredMcpServers(readMcpEnvFromProcess()) : undefined;
}

/**
 * The provenance source registry for a package: the policy's registry, with
 * each source's address replaced by the one the RUN had when the trace
 * records the run's servers (#495, ADR-0033 §D) — a source the run's list
 * does not name then carries no address. Without that record, the policy's
 * registry as before.
 *
 * The trace's record wins under every policy. It is the capture's own
 * statement, written when the run happened, as the skill-fetch URL already
 * is; the policy decides only what THIS instance's configuration may add when
 * the capture states nothing.
 */
export function sourceRegistryForRun(
  policy: ServerAddressPolicy,
  runMcpServers: readonly DatHereMcpServer[] | undefined,
): CivicSourceRegistry {
  return runMcpServers
    ? withRunServerAddresses(sourceRegistryForPolicy('unknown'), runMcpServers)
    : sourceRegistryForPolicy(policy);
}

/**
 * PROV-O graph config for this instance: the harness's config with the
 * platform agent resolved from instance identity (ADR-0020 — the agent names
 * WHO published inside the signed graph). As of #258 the agent NEVER falls
 * back to the harness's reference-deployment values: title and url are
 * required identity (`PUBLISHER_PLATFORM_AGENT_TITLE`, with url following
 * `PUBLISHER_SITE_ORIGIN` unless overridden), and a missing agent id derives
 * from the publication host — operator-grounded, never another deployment's
 * URN. Callers reach this only behind `evaluateSealCommitGate`; the throw is
 * the last-resort guard for any path that forgets the gate. The harness's
 * `CIVICAITOOLS_PLATFORM_AGENT` remains the anti-drift pin for the reference
 * deployment's own configured values (instance-config.test.ts), not a
 * runtime fallback.
 */
function instanceProvenanceConfig(
  policy: ServerAddressPolicy,
  runMcpServers: readonly DatHereMcpServer[] | undefined,
): ProvenanceConfig {
  const overrides = getPlatformAgentOverrides();
  const missing: string[] = [];
  // Report the CANONICAL names (civic-ai-tools#160 P5). The presence LOGIC is
  // two-name and unchanged — `getPlatformAgentOverrides` resolves
  // `PUBLISHER_*`-then-`EVIDENCE_*` — but an operator told to set a retiring
  // variable is told the wrong thing, and this string is the one they act on.
  // Names come from `canonicalEnvName` rather than literals so the report and
  // the resolver cannot drift apart.
  if (!overrides.title) missing.push(canonicalEnvName('PLATFORM_AGENT_TITLE'));
  if (!overrides.url) missing.push(canonicalEnvName('SITE_ORIGIN'));
  if (missing.length > 0) {
    throw new InstanceIdentityError(
      missing,
      "the signed provenance graph's platform agent",
    );
  }
  return {
    ...CIVICAITOOLS_PROVENANCE_CONFIG,
    // TWO FIELDS OF THE REFERENCE CONFIG ARE ENDPOINT FACTS, NOT VOCABULARY,
    // and each is replaced by what this instance is configured with — the same
    // spread-a-reference-constant shape #258 and #294 removed from the platform
    // agent below. At harness 0.5.0, and again at 0.7.0 (read for #599 W4),
    // the reference config carries exactly these three fields
    // (`platformAgent`, `sourceRegistry`, `modelAgentDescription`), so every
    // one is replaced here; the spread only keeps a field a later harness
    // adds, which a pin move has to read before it is admitted.
    //
    // E4 (website#30 P3): "Large language model via OpenRouter" was true of
    // civicaitools.org and false of any instance pointed somewhere else. It is
    // derived from this instance's `MODEL_API_KIND`, which is the only thing
    // about the endpoint a record may safely say: not the resource host, not
    // the deployment name.
    modelAgentDescription: modelAgentDescription(getModelApiKind()),
    // W5 (website #449, civic-ai-tools#205): each source's `serverUrl` — the
    // source agent's `civic:serverUrl` in the signed graph — was the reference
    // deployment's address whatever this instance routed to. The entries keep
    // the harness vocabulary and carry the address this instance is
    // configured with, for a run this instance made, or no address at all
    // (`serverAddressPolicy` above decides which).
    //
    // #599 W4: when the trace records the servers the run had, those
    // addresses, and no others (`sourceRegistryForRun` above).
    sourceRegistry: sourceRegistryForRun(policy, runMcpServers),
    // The app's tool-name map resolves a span that carries no `mcp.source`,
    // as `dataSources[]` already did; the harness's own default (0.7.0) knows
    // the bare names only. Every span this app writes carries the tag, so
    // this reaches only a trace that does not.
    resolver: appToolSourceResolver,
    platformAgent: {
      id: overrides.id ?? requirePublicationHost(),
      title: overrides.title as string,
      url: overrides.url as string,
    },
  };
}

/**
 * Build a structured evidence package from analysis data.
 * Returns the package object and its SHA-256 hash.
 *
 * BlobRef fields (`trace`, `output`, `skillMetadataOverride.skillText`) are
 * passed through unchanged. The packager does not download them, so the
 * resulting package commits to the reference object while leaving the
 * content in Vercel Blob. Detail-page rendering and verification each
 * follow the reference when they need the bytes.
 *
 * Known constraint (civic-ai-tools#116 P1 rider): a v0.1 datHere input
 * without an `org.civicaitools.notebook` extension THROWS —
 * `computeContentHashSha256` refuses to fingerprint `dathere-ag-jupyter/v1`
 * content with no notebook. The real publish flow always supplies one; the
 * adapter keeps the invariant (pinned in packager-instance-config.test.ts).
 */
export function buildEvidencePackage(input: PackageInput): { pkg: EvidencePackage; hash: string } {
  const now = new Date().toISOString();
  const packageId = crypto.randomUUID();
  const promptHash = sha256Hex(input.prompt);

  // Extract queries (only tool calls with operation type). The
  // `deriveOperationType` fallback is app-side knowledge — the MCP tool
  // registry lives in `../mcp/`, and produce-core carries no derivation table.
  const queries: EnvelopeQuery[] = input.toolCalls.map(tc => ({
    tool: tc.name,
    operationType: tc.operationType || deriveOperationType(tc.name, tc.args) || 'unknown',
    arguments: tc.args,
    datasetId: (tc.args.dataset_id as string) || undefined,
    portal: (tc.args.portal as string) || undefined,
    duration_ms: tc.duration_ms,
    resultRows: tc.resultSummary?.rows,
    resultColumns: tc.resultSummary?.columns,
    // #384 F5: a rejected call is a rejected call in the package. Both keys
    // are written only when the record carried them — absent stays absent —
    // which is also what keeps a package that recorded no failure
    // byte-identical to one built before these keys existed (both
    // canonicalization chains omit an undefined key; the pinned hashes in
    // packager.failed-call.test.ts hold that line).
    ...(tc.failed !== undefined ? { failed: tc.failed } : {}),
    ...(tc.failureKind !== undefined ? { failureKind: tc.failureKind } : {}),
  }));

  // When trace is a BlobRef the packager can't inspect spans for data-source
  // detection, skill extraction, or PROV-O graph construction; the harness's
  // `traceForInspection` falls back to an empty trace so downstream builders
  // degrade gracefully.
  const inspectableTrace = traceForInspection(input.trace);

  // What the run recorded about itself on the trace's root span (#599 W4,
  // ADR-0033 §D-§E): absent fields for a trace that recorded none (every
  // trace made before W4, a BlobRef trace, a capture made elsewhere). An
  // attribute that is present but malformed THROWS (`RunAttributeError`)
  // rather than reading as absent: falling back to publish-time state there
  // would repeat #495.
  const run = extractRunAttributes(inspectableTrace);

  // A call the loop recorded as rejected touched no data, so it earns no
  // `dataSources` entry on EITHER branch — not the dataset-keyed one and not
  // the aggregate one (#192, both halves). The record is handed to the harness
  // whole: `ToolCallSummary` carries `failed` as of harness 0.4.0, and
  // `buildDataSources` skips a failed call before it resolves a source, so
  // both branches see the rejection.
  //
  // Until 0.4.0 this call site substituted a positional STAND-IN for a
  // rejected call — the same name and position, its arguments stripped of
  // `dataset_id` and `portal` — because the harness's input type was
  // `{ name; args }` and could not be told. That patch was shaped like the
  // dataset-keyed branch, which is the only one that reads those two keys; the
  // aggregate branch fires on the resolved SOURCE whatever the arguments say,
  // so a rejected call to an aggregate source still marked it accessed, in
  // signed bytes (the residual Wave N9 filed as #192). Passing the record
  // through is also strictly more honest than the stand-in was: the harness
  // now reads the failure rather than inferring it from an absence this
  // module manufactured.
  //
  // Neither list is filtered here. `buildDataSources` pairs a call to
  // `toolSpans[i]` by index, so dropping an entry would shift every later call
  // onto the wrong span — the harness keeps the index and skips the body.
  // `queries[]` above keeps the full attempt either way, with `failed` and
  // `failureKind`. A package that recorded no failure is passed through
  // unchanged, byte for byte (the pinned envelope hashes in
  // packager.failed-call.test.ts hold that line).
  //
  // `fallbackPortal` is not passed: it has been inert since harness 0.3.1 (an
  // entry states the portal the CALL carried, never the run's), and the
  // wrapper in `./data-sources.ts` no longer takes one.
  //
  // `run.runMcpServers` is passed through (R7 WF): a hosted source's entry
  // states the address the run recorded for it, by the same rule the graph's
  // registry follows (`sourceRegistryForRun`: the trace's record wins). It
  // reaches only the registry `dataSources[]` is built against; the graph's
  // registry below is untouched.
  const dataSources = buildDataSources(input.toolCalls, inspectableTrace, now, run.runMcpServers);

  const totalTokens = (input.tokenUsage.promptTokens || 0) + (input.tokenUsage.completionTokens || 0);

  // Skill metadata: prefer the explicit override when provided (required if
  // trace is a BlobRef; optional otherwise), otherwise extract from spans
  // via the harness.
  const skillMeta = input.skillMetadataOverride
    ? {
        systemPromptHash: input.skillMetadataOverride.systemPromptHash,
        mcpServerUrl: input.skillMetadataOverride.mcpServerUrl,
        skillText: input.skillMetadataOverride.skillText,
      }
    : extractSkillMetadata(inspectableTrace);

  // PROV-O provenance graph. When output is a BlobRef we pass the ref hash
  // through `outputHash` rather than rehashing a string — the ref IS the
  // content hash by construction, so this preserves the identity chain
  // between the evidence record and the referenced blob.
  const outputIsBlob = isBlobRef(input.output);
  // One decision for both surfaces below that name MCP servers: the graph's
  // source agents and the datHere environment extension.
  const addressPolicy = serverAddressPolicy(input.captureMethod);
  const provenance = buildProvenanceGraph(
    inspectableTrace,
    {
      packageId,
      promptHash,
      promptText: input.promptVisibility === 'full_text' ? input.prompt : undefined,
      outputText: outputIsBlob ? undefined : (input.output as string),
      outputHash: outputIsBlob ? parseBlobRef((input.output as BlobRef).ref).hash : undefined,
      model: input.model,
      // `ProvenanceInput.portal` is NOT passed. The harness stopped consulting
      // it at 0.3.1 — the graph states the portal a tool span carried
      // (`tool.portal_domain`) and states absence as absence — and 0.4.0 made
      // the field optional so a caller that has stopped consulting it can stop
      // passing it (#192). Passing a value nothing reads makes the call site
      // look like the run's portal reaches the graph, which is exactly the
      // claim 0.3.1 removed.
    },
    instanceProvenanceConfig(addressPolicy, run.runMcpServers),
  );

  // datHere policy (ADR-0004/0006, spec §8.7.1): producerProfile auto-derive,
  // canonicalization-rule selection, the summary-emission gate, and the
  // `org.civicaitools.environment` extension layered onto caller-supplied
  // extensions — all derived by the harness; the environment's `host` is this
  // instance's publication host (ADR-0020 config; REQUIRED identity as of
  // #258 — the strict resolver throws rather than emit another deployment's
  // host into canonical JSON). Non-datHere inputs pass through untouched,
  // keeping their canonical JSON byte-identical.
  const datHere = deriveDatHereEnvelopeFields(
    {
      model: input.model,
      contentProfile: input.contentProfile,
      producerProfile: input.producerProfile,
      summary: input.summary,
      skillMcpServerUrl: skillMeta.mcpServerUrl,
      // The servers the RUN had, when the trace records them (#495): the
      // harness prefers them over both inputs below. Without them, under the
      // 'configured' policy the publish-time list replaces the skill-fetch
      // URL (harness 0.5.0); otherwise it is undefined and the harness falls
      // back to `skillMcpServerUrl`, as before. The publish-time list is not
      // read at all when the run's is there.
      runMcpServers: run.runMcpServers,
      mcpServers: run.runMcpServers ? undefined : mcpServersForPolicy(addressPolicy),
      // The tools the run offered, verbatim, into the environment block
      // (ADR-0033 §C). No `temperature`: no request this app makes sends one
      // (#548), and the harness states it only when passed.
      toolDefinitions: run.toolDefinitions,
      // The composition block (ADR-0033 §E), under every content profile.
      assertedDate: run.assertedDate,
      sourcesOffered: run.sourcesOffered,
      components: run.components,
      // The flows statement in force for the run (R6 W2, D2 = A): its url,
      // hash and date, read from the root span; absent, the key is absent.
      flowsStatement: run.flowsStatement,
      // How an in-loop run's sources were chosen, and its harness definition's
      // hash (#644 W1, harness 0.10.0), read from the root span; each absent,
      // and its key absent, for a run that recorded none (every all-sources run).
      routing: run.routing,
      definitionHash: run.definitionHash,
      considered: run.considered,
      // The routing configuration the run was routed under (S3-B W2, harness
      // 0.14.0, ADR-0033 amendment 5), read from the root span's
      // `analysis.routing_configuration`; absent, the key is absent.
      routingConfiguration: run.routingConfiguration,
      // The format the run was asked for (OF2, website #810; the seat's S4, criterion 7): written from the root span's
      // `analysis.output_format` into `org.civicaitools.output-format`, replacing a key of that name the request
      // carried, and removed when the root span states none (an "Auto" run; absence states nothing, never "Auto"). A
      // request with no such key from a run that states no format is passed through untouched.
      // The cited values (CV2a, website #837; D1, the output format's precedent): written from the root span's
      // `analysis.cited_values` into `org.civicaitools.cited-values`, replacing a key of that name the request carried
      // and removed when the root span states none, after the check against the request's output and calls
      // (`CitedValuesError`). A request with no such key from a run that states none is passed through untouched.
      extensions: withCitedValuesExtension(withOutputFormatExtension(input.extensions, inspectableTrace), inspectableTrace, input.output, input.toolCalls),
    },
    { host: requirePublicationHost() },
  );

  // Envelope assembly + hashing (spec §8.1.1, §8.2) — produce-core, with the
  // determinism inputs supplied here (ADR-0021 §D) and every derived value
  // passed as explicit envelope-field input.
  const { pkg, envelopeHash } = buildEnvelope({
    packageId,
    createdAt: now,
    signingKeyId: getActiveKeyId(),
    prompt: input.prompt,
    promptVisibility: input.promptVisibility,
    queries,
    dataSources,
    cost: {
      // Zero is not a measurement (website#30 P3, §2.5). A streamed answer
      // whose endpoint reported no usage used to record `promptTokens: 0` —
      // a claim that zero tokens were consumed, which is false, and which the
      // detail page then renders as a cost of $0.00. Absent usage is now
      // absent, extending the `totalTokens || undefined` idiom below to the
      // two counts that fed it. Design principle 3: no false precision.
      promptTokens: input.tokenUsage.promptTokens || undefined,
      completionTokens: input.tokenUsage.completionTokens || undefined,
      totalTokens: totalTokens || undefined,
      model: input.model,
      durationMs: input.duration_ms,
    },
    skillMetadata: skillMeta,
    output: input.output,
    trace: input.trace,
    summary: datHere.summary,
    captureMethod: input.captureMethod,
    contentProfile: input.contentProfile,
    producerProfile: datHere.producerProfile,
    type: input.type,
    signer: input.signer,
    contentCanonicalization: datHere.contentCanonicalization,
    provenance,
    extensions: datHere.extensions,
  });

  return { pkg: pkg as EvidencePackage, hash: envelopeHash };
}
