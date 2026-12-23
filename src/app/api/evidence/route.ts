import { NextRequest, NextResponse } from 'next/server';
import { errorLogFacts, replacingFormsIn, withoutCredentialsIn } from '@/lib/streaming';
import { WITHHELD_QUESTION_TEXT } from '@/lib/notebook';
import { NOTEBOOK_EXTENSION_KEY } from '@/lib/notebook-author/notebook-provenance-reading';
import { db } from '@/lib/db';
import { evidenceRecords } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { putPackage, putCommittedPackage } from '@/lib/storage';
import { buildEvidencePackage, type PackageInput, type CaptureMethod, type ContentProfile, type ToolCallInput, DEFAULT_CONTENT_TYPE } from '@/lib/evidence/packager';
import { modelIdentityForValue } from '@/lib/model-resolver';
import { hash, producerProfileOfRun } from '@/lib/evidence/trace';
import { signPackage, getRfc3161Timestamp, publishToRekor, getActiveSigner, type SignerIdentity } from '@/lib/evidence/signing';
import { captureVocabForProfile, isContentProfileConsistent } from '@/lib/evidence/profiles';
import { type BlobRef } from '@/lib/evidence/blob-ref';
import { resolveRequestUser, hasPublishScope } from '@/lib/api-auth';
import { MISSING_PUBLISH_SCOPE_ERROR } from '@/lib/publish-scope';
import { emitPublicationPair } from '@/lib/evidence/publication';
import { runPromptMetadata } from '@/lib/evidence/prompt-blob';
import { evaluateSealCommitGate } from '@/lib/evidence/unsigned-tier';
import {
  evaluateSealOnlyRecordsGate,
  resolveRequestedVisibility,
} from '@/lib/evidence/seal-only';
import { isSealOnly } from '@/lib/site-config';
import { offeredOutputFormats, outputFormatRefusalPayload } from '@/lib/output-format/registry';
import { CITED_VALUES_INVALID_CODE, CitedValuesError } from '@/lib/cited-values/record';
import {
  outputFormatOfTrace,
  OutputFormatAttributeError,
  OutputFormatMapError,
  OUTPUT_FORMAT_MAP_INVALID_CODE,
  OUTPUT_FORMAT_RESULT_INVALID_CODE,
} from '@/lib/output-format/record';
import {
  toDbValue,
  ACCEPTED_VISIBILITY_INPUTS,
  type Visibility,
  type VisibilityDbValue,
} from '@/lib/evidence/visibility';

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

/**
 * The forms of the question a record must not carry under hash-only
 * visibility: as typed and trimmed, each raw, URL-encoded and JSON-escaped,
 * and the slug's own form. Longest first, each paired with the text that
 * stands in its place.
 */
function questionForms(question: string): Array<[string, string]> {
  const forms = new Set<string>();
  for (const text of new Set([question, question.trim()])) {
    if (text === '') continue;
    forms.add(text);
    forms.add(encodeURIComponent(text));
    forms.add(JSON.stringify(text).slice(1, -1));
  }
  const slug = slugify(question);
  if (slug !== '') forms.add(slug);
  return [...forms]
    .sort((a, b) => b.length - a.length)
    .map((form): [string, string] => [form, WITHHELD_QUESTION_TEXT]);
}

/**
 * UNDER HASH-ONLY VISIBILITY, A RECORD CARRIES NO VERBATIM COPY OF THE
 * QUESTION IN THE TEXT THE APP WRITES (#516 P10). In a submitted notebook
 * that text is the generator's markdown cells: every markdown cell is
 * generator-authored, while the model's answer is a code cell and code
 * output is never a cell source (`notebook-author/validate.ts`,
 * `validateBodyClaims`). So every form `questionForms` names is replaced by
 * `WITHHELD_QUESTION_TEXT` in the source of each markdown cell, by the walk
 * the credential removal makes (`replacingFormsIn`), and nothing else is
 * touched: code-cell sources, every cell's outputs, cell metadata and
 * notebook metadata are model text or the run's own record, and stay as
 * submitted. Under any other visibility the notebook is returned as it came.
 */
function withoutQuestionUnderHashOnly<T>(promptVisibility: unknown, question: unknown, notebook: T): T {
  if (promptVisibility !== 'hash_only' || typeof question !== 'string') return notebook;
  if (notebook === null || typeof notebook !== 'object' || Array.isArray(notebook)) return notebook;
  const cells = (notebook as { cells?: unknown }).cells;
  if (!Array.isArray(cells)) return notebook;
  const forms = questionForms(question);
  return {
    ...notebook,
    cells: cells.map((cell) => {
      if (cell === null || typeof cell !== 'object' || Array.isArray(cell)) return cell;
      const { cell_type: cellType, source } = cell as { cell_type?: unknown; source?: unknown };
      if (cellType !== 'markdown' || source === undefined) return cell;
      return { ...cell, source: replacingFormsIn(source, forms) };
    }),
  } as T;
}

/**
 * Build a content-addressable slug: {title-slug}-{shortHash}
 * Uses the first 6 hex chars of the package SHA-256 hash for a compact
 * integrity signal. ~16.7M values per title make collisions negligible.
 */
function buildSlug(title: string, packageHash: string, chars: number = 6): string {
  return `${slugify(title)}-${packageHash.slice(0, chars)}`;
}

/**
 * Resolve a slug that doesn't collide with an existing record.
 * Starts with a 6-char hash suffix; falls back to 8 chars (and then 16)
 * on the extraordinarily unlikely chance of a collision for the same title.
 */
async function resolveSlug(title: string, packageHash: string): Promise<string> {
  for (const chars of [6, 8, 16]) {
    const slug = buildSlug(title, packageHash, chars);
    const existing = await db
      .select({ id: evidenceRecords.id })
      .from(evidenceRecords)
      .where(eq(evidenceRecords.slug, slug))
      .limit(1);
    if (existing.length === 0) return slug;
  }
  // Fall through: use full hash (true collision would be cryptographically unbroken)
  return buildSlug(title, packageHash, 64);
}

// ADR-0004: contentProfile values. Orthogonal to captureMethod. Optional
// at the route layer; absence is equivalent to `'default'`.
/**
 * The 400 for a producerProfile / contentProfile pair the §8.1.1 invariant
 * refuses: the rule `isContentProfileConsistent` applies (verify-core 0.15.0,
 * `dist/profiles.js`: a row admits what its `admits` lists; a subtype with no
 * row admits "datHere" when it begins with "ai-assisted-analysis/datHere" and
 * "default" when it does not), worded as `docs/api/records-publish.md` states
 * it. The two values received follow it.
 */
const INCONSISTENT_PROFILES_ERROR =
  'producerProfile and contentProfile are inconsistent (spec §8.1.1). contentProfile (absent is "default") must be one the producerProfile subtype admits: "ai-assisted-analysis/datHere" admits "datHere"; "ai-assisted-analysis/civicaitools-v1" and "ai-assisted-analysis/civicaitools-v2" each admit "datHere" and "default"; any other subtype admits "datHere" if it begins with "ai-assisted-analysis/datHere", and "default" if it does not.';

/** The longest received value an error quotes, after control characters are removed. */
const RECEIVED_VALUE_MAX = 120;

/**
 * A value the client sent, quoted back in an error: control characters (C0,
 * DEL and C1) removed, then bounded to 120 characters. `absent` when it was
 * not sent. The values are the client's own input.
 */
function receivedValue(value: unknown): string {
  if (value === undefined || value === null) return 'absent';
  return `"${String(value).replace(/[\u0000-\u001f\u007f-\u009f]/g, '').slice(0, RECEIVED_VALUE_MAX)}"`;
}

/** The reader text of the `output_format_map_invalid` refusal. */
const OUTPUT_FORMAT_MAP_INVALID_ERROR = 'The map in this analysis does not match the map format\'s schema, so it was not published.';
/** The reader text of the `cited_values_invalid` refusal (CV2a). */
const CITED_VALUES_INVALID_ERROR = 'The cited values in this analysis do not match its answer text or its calls, so it was not published.';
/** The reader text of the `output_format_result_invalid` refusal. */
const OUTPUT_FORMAT_RESULT_INVALID_ERROR = 'The output format in this analysis, or its result, is not well formed, so it was not published.';

/** The code and the reader text of the refusal for a list of sources no release of this site writes (`producerProfileOfRun`). */
const SOURCES_OFFERED_INVALID_CODE = 'sources_offered_invalid';
const SOURCES_OFFERED_INVALID_ERROR = 'The list of sources in this analysis is not well formed, so it was not published.';

/**
 * The 400 for a record whose output-format attributes the record's reader
 * refuses (website #810, OF3-FX5): `output_format_map_invalid` when the
 * presented map fails the packager's map check (`plainMapProblem`), and
 * `output_format_result_invalid` for any other attribute the reader refuses.
 * Fixed reader text, never the thrown message. Null for any other error.
 */
function outputFormatRefusal(error: unknown): NextResponse | null {
  // CV2a (website #837; D1): a cited-values list the packager's check refuses, before anything is stored or signed.
  if (error instanceof CitedValuesError) {
    return NextResponse.json({ error: CITED_VALUES_INVALID_ERROR, code: CITED_VALUES_INVALID_CODE }, { status: 400 });
  }
  if (error instanceof OutputFormatMapError) {
    return NextResponse.json({ error: OUTPUT_FORMAT_MAP_INVALID_ERROR, code: OUTPUT_FORMAT_MAP_INVALID_CODE }, { status: 400 });
  }
  if (error instanceof OutputFormatAttributeError) {
    return NextResponse.json({ error: OUTPUT_FORMAT_RESULT_INVALID_ERROR, code: OUTPUT_FORMAT_RESULT_INVALID_CODE }, { status: 400 });
  }
  return null;
}

const VALID_CONTENT_PROFILES: readonly ContentProfile[] = [
  'default',
  'datHere',
] as const;

interface PublishRequest {
  /** OTel trace OR a BlobRef. See `docs/api/records-publish.md` for the
   *  blob-reference contract. */
  trace: Record<string, unknown> | BlobRef;
  prompt: string;
  /** Assistant output text OR a BlobRef to the same. */
  output: string | BlobRef;
  /** One entry per tool call — the packager's own input shape, including
   *  `failed`/`failureKind` for a call the source rejected (#384, F5), so a
   *  rejected call posted here is a rejected call in `queries[]`. Handed to
   *  the packager as posted. See `docs/api/records-publish.md`. */
  toolCalls: ToolCallInput[];
  model: string;
  /**
   * @deprecated 2026-09-11 (#421, ruled D5 in #434) — accepted and ignored.
   * A run-level portal reaches no byte of the package (every portal claim a
   * record makes is read from the call that made it, `toolCalls[].args.portal`),
   * so this route does not pass it to the packager. Optional, so a body
   * without it is well-formed; still declared, because external publishers
   * send it. Removed at the next major version of the publish contract
   * (`docs/api/records-publish.md`).
   */
  portal?: string;
  tokenUsage: { promptTokens?: number; completionTokens?: number };
  duration_ms?: number;
  promptVisibility: 'full_text' | 'hash_only';
  title: string;
  summary: string;
  /** Capture-method label per ADR-0003. Required for all publishes; the
   *  route rejects requests that omit or misvalue this field. */
  captureMethod: CaptureMethod;
  /** Content-profile label per ADR-0004. Optional; absence is equivalent
   *  to `'default'`. When set to `'datHere'`, the route enforces additional
   *  constraints (full_text prompt visibility, non-empty summary) and the
   *  packager promotes `summary` into canonical JSON + auto-emits the
   *  `org.civicaitools.environment` extension. */
  contentProfile?: ContentProfile;
  /** Producer Profile label per ADR-0006 (spec §8.1.1). Optional; when
   *  omitted on a `chat-flow-stream` publish the route sets
   *  `ai-assisted-analysis/civicaitools-v2` or `-v1` by the run's own trace
   *  (hub ADR-0041; `producerProfileOfRun`), and otherwise the
   *  packager auto-derives it for the datHere content profile. Must stay
   *  consistent with contentProfile (validated below). */
  producerProfile?: string;
  /** Node type per ADR-0009 (spec §8.1.1, §8.12). Optional; defaults to
   *  `content/analysis/v1`. This endpoint accepts only that value — other
   *  sub-types are emitted by their own routes / reserved. */
  type?: string;
  /** Envelope-side identity claim per ADR-0009 (spec §8.1.1, §8.5).
   *  Optional; the route default-fills it from the active signing key. */
  signer?: SignerIdentity;
  /** Optional override for the skill metadata that would otherwise be
   *  extracted from the trace. Required when `trace` is a BlobRef. */
  skillMetadataOverride?: {
    systemPromptHash?: string;
    mcpServerUrl?: string;
    skillText?: string | BlobRef;
  };
  extensions?: Record<string, unknown>;
  /** REQUEST-LEVEL visibility instruction (civic-ai-tools#71; spec §8.10,
   *  ADR-0010 §5/§6) — an instruction to the registry, NOT an envelope field
   *  (the package JSON is byte-identical either way; visibility is the
   *  structural consequence of which attestations reference the node).
   *  `"public"` (default, back-compat): store content-addressably, list
   *  publicly, emit the publication pair. `"sealed"`: register the
   *  commitment (sign + timestamp + Rekor) but emit no publishes/locatedAt
   *  attestations, keep the record unlisted, and store the content under a
   *  random non-hash-derivable key.
   *
   *  Both vocabularies are accepted, indefinitely: `"committed"` is an alias of
   *  `"sealed"` and `"published"` of `"public"` (ADR-0016 §A back-compat
   *  SHOULD — already-shipped clients and the published skill send the legacy
   *  pair). See `@/lib/evidence/visibility`. */
  visibility?: VisibilityDbValue;
}

export async function POST(request: NextRequest) {
  try {
    const auth = await resolveRequestUser(request);
    if (!auth) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    // Either accepted spelling of the publish scope authorizes here — live
    // tokens minted before the 2026-08-19 vocabulary settlement carry the
    // prior-era one (civic-ai-tools#160 P3).
    if (!hasPublishScope(auth)) {
      return NextResponse.json(
        { error: MISSING_PUBLISH_SCOPE_ERROR },
        { status: 403 },
      );
    }
    const userId = auth.userId;

    // Unsigned-tier gate-off (S3a P3, #166; ADR-0020 Decisions B/C, G0-3).
    // Both request-level visibilities are persist actions this route signs:
    // "sealed" registers a commitment and "public" is the disclosed
    // state — an unsigned package may reach NEITHER, so with no
    // signing key configured the whole persist path is refused up front
    // rather than storing a record with a null signature.
    const gate = evaluateSealCommitGate();
    if (gate) {
      return NextResponse.json(gate.body, { status: gate.status });
    }

    const body: PublishRequest = await request.json();

    // Validate contentProfile (ADR-0004). Optional; absence is equivalent
    // to `'default'`. When set, must be a recognized value.
    if (body.contentProfile && !VALID_CONTENT_PROFILES.includes(body.contentProfile)) {
      return NextResponse.json(
        {
          error:
            'contentProfile, when provided, must be one of: default, datHere',
        },
        { status: 400 },
      );
    }

    // R10 P5 (hub ADR-0038 §1): every record this site's own runs publish
    // (`chat-flow-stream`, which this site's publish dialog sends on both its
    // paths) declares a Producer Profile subtype of this site's, full-text
    // (`datHere`) and hash-only (`default`) alike:
    // `ai-assisted-analysis/civicaitools-v2` for a run made from S6 B2-5 on
    // and `ai-assisted-analysis/civicaitools-v1` for one made before it,
    // whenever it is published (hub ADR-0041; `producerProfileOfRun`). Set
    // here, server-side, in the one place P1b's system prompt is, so the
    // dialog sends none. A posted producerProfile (the documented
    // programmatic path) passes through unchanged, whatever the run's trace
    // states, and is checked below, and another capture method gets what it
    // got before: the packager's auto-derivation for datHere, none otherwise.
    // Records already published keep their bytes.
    const ofRun = body.captureMethod === 'chat-flow-stream' ? producerProfileOfRun(body.trace) : undefined;
    const producerProfile = body.producerProfile ?? ofRun;
    // A list of sources no release writes is labelled neither way and refused, before anything is stored or signed.
    if (producerProfile === null) {
      return NextResponse.json({ error: SOURCES_OFFERED_INVALID_ERROR, code: SOURCES_OFFERED_INVALID_CODE }, { status: 400 });
    }

    // Validate producerProfile consistency (ADR-0006 §2 as amended by hub
    // ADR-0038 §3, spec §8.1.1). When a producerProfile is supplied, the
    // content profile (absent is 'default') MUST be one its subtype's row in
    // verify-core's table admits: `ai-assisted-analysis/datHere` admits
    // 'datHere', and `ai-assisted-analysis/civicaitools-v1` and `-v2` admit both. A
    // subtype with no row reads as before: 'datHere' iff it begins with
    // 'ai-assisted-analysis/datHere'. The same predicate is verify check #16,
    // so the route refuses exactly what a verifier would report inconsistent.
    // When omitted, the packager auto-derives a consistent value for datHere.
    if (producerProfile) {
      if (!isContentProfileConsistent(producerProfile, body.contentProfile ?? 'default')) {
        return NextResponse.json(
          {
            error:
              `${INCONSISTENT_PROFILES_ERROR} Received: producerProfile ${receivedValue(producerProfile)}, contentProfile ${receivedValue(body.contentProfile)}.`,
          },
          { status: 400 },
        );
      }
    }

    // Validate type (ADR-0009). The standard publish path produces
    // content/analysis/v1; attestation/* sub-types are emitted by their own
    // routes and typed-content sub-types are reserved (out of scope here).
    if (body.type && body.type !== DEFAULT_CONTENT_TYPE) {
      return NextResponse.json(
        { error: `type, when provided to this endpoint, must be "${DEFAULT_CONTENT_TYPE}".` },
        { status: 400 },
      );
    }

    // Validate visibility (civic-ai-tools#71). Request-level instruction;
    // absence is equivalent to "public" (backwards compatibility — every
    // pre-Phase-2 publish was public). Both the ADR-0016 §A vocabulary and the
    // legacy one are accepted; everything downstream branches on the canonical
    // value, and the single write goes through `toDbValue`. Resolved by the
    // same function the seal-only gate below is driven with (#552), so the two
    // cannot disagree about what an absent value means.
    const requestedVisibility = resolveRequestedVisibility(body.visibility);
    if (requestedVisibility === null) {
      return NextResponse.json(
        {
          error: `visibility, when provided, must be one of: ${ACCEPTED_VISIBILITY_INPUTS.map((v) => `"${v}"`).join(', ')}.`,
        },
        { status: 400 },
      );
    }
    const visibility: Visibility = requestedVisibility;

    // SITE_SEAL_ONLY (#552): an instance that seals records only refuses a
    // request for the public state, an absent `visibility` included (ruling
    // G0-3 of #555: absent means public), with a reason naming "sealed" as the
    // value it accepts. Here, before the package is built, stored or signed
    // and before any database write. A record already public is untouched.
    const sealOnlyRefusal = evaluateSealOnlyRecordsGate(isSealOnly(), visibility);
    if (sealOnlyRefusal) {
      return NextResponse.json(sealOnlyRefusal.body, { status: sealOnlyRefusal.status });
    }
    // The label actually persisted. Since the P2 flip `toDbValue` is the
    // identity, so this equals the canonical value — but the write still goes
    // through the boundary, because that function is the one place that decides
    // what lands in the column.
    const visibilityDbValue = toDbValue(visibility);

    // Validate captureMethod (ADR-0003/0011). Required for all publishes;
    // must be in the captureMethod vocabulary declared by the package's
    // Producer Profile (spec §8.6), resolved via the shared hardcoded
    // PROFILE_CAPTURE_VOCAB table. Resolve once here, never re-derive
    // downstream.
    const captureVocab = captureVocabForProfile(producerProfile, body.contentProfile);
    if (!body.captureMethod || !captureVocab || !captureVocab.includes(body.captureMethod)) {
      return NextResponse.json(
        {
          error:
            'captureMethod is required and must be one of the values declared by the producerProfile vocabulary (ai-assisted-analysis: chat-flow-stream, claude-code-jsonl-readback, claude-code-self-report).',
        },
        { status: 400 },
      );
    }

    // ADR-0004 / spec §8.7.1: contentProfile=datHere requires full_text prompt
    // visibility (the A-G envelope needs section A readable) and a
    // non-empty summary (section G). Other content profiles don't require
    // either. captureMethod is orthogonal — chat-flow-stream, claude-code-
    // jsonl-readback, and claude-code-self-report can each have either
    // content profile.
    if (body.contentProfile === 'datHere') {
      if (body.promptVisibility !== 'full_text') {
        return NextResponse.json(
          {
            error:
              'contentProfile "datHere" requires promptVisibility "full_text" (Typed Standards §8.7.1 requirement 1).',
          },
          { status: 400 },
        );
      }
      if (!body.summary || body.summary.trim().length === 0) {
        return NextResponse.json(
          {
            error:
              'contentProfile "datHere" requires a non-empty summary (Typed Standards §8.7.1 requirement 6).',
          },
          { status: 400 },
        );
      }
    }

    // A RECORD CARRIES AN OUTPUT FORMAT ONLY IF THIS INSTANCE OFFERS IT
    // (website #810, OF3-FX5), by the rule the query routes apply
    // (`outputFormatFromBody`): `SITE_OUTPUT_FORMAT` on, and the format one
    // it offers. The format is the one the trace's root span states, which is
    // the one the packager writes into the record (`withOutputFormatExtension`).
    // A request that states none ("Auto") is not affected. Refused with the
    // query routes' own code and reader text, before the package is built,
    // stored or signed. A format attribute the reader refuses is refused as
    // `output_format_result_invalid` (`outputFormatRefusal`).
    let statedFormat: ReturnType<typeof outputFormatOfTrace>;
    try {
      statedFormat = outputFormatOfTrace(body.trace);
    } catch (error) {
      const refusal = outputFormatRefusal(error);
      if (refusal) return refusal;
      throw error;
    }
    if (statedFormat && !(offeredOutputFormats() ?? []).some((f) => f.id === statedFormat.id && f.version === statedFormat.version)) {
      return NextResponse.json(outputFormatRefusalPayload(), { status: 400 });
    }

    // website#30 P3: `body.model` is a catalog id when this app's own client
    // publishes, and an external publisher's own model string otherwise. An id
    // the catalog describes becomes the identity the operator DECLARED for it —
    // which under the azure dialect is the difference between a record naming a
    // model and a record naming a deployment alias. Anything else is carried
    // through: this field predates the catalog and has never been validated
    // against it, and refusing an id it does not describe would break
    // publishing from outside the app to close a hole that does not exist.
    const declaredModel = modelIdentityForValue(body.model).declared;

    // A NOTEBOOK OUTPUT NEVER CARRIES THE VALUE OF A NOTEBOOK CREDENTIAL
    // (#516). The notebook comes back from the client, so the stream's removal
    // is not relied on here: both values this instance holds are removed by
    // value from every string of the submitted notebook extension before the
    // package is built, signed or stored.
    //
    // UNDER HASH-ONLY VISIBILITY, A RECORD CARRIES NO VERBATIM COPY OF THE
    // QUESTION IN THE TEXT THE APP WRITES (#516 P10). The generator's markdown
    // cells of the same notebook are then walked for the question
    // (`withoutQuestionUnderHashOnly`), whoever built it; model text is left
    // as submitted. An executed
    // notebook's cover is written at query time, before the reader chooses a
    // visibility, so this is where its `**Query:**` line becomes the withheld
    // line. Its provenance stamp and its validator's verdict still describe
    // it: the stamp is derived from outputs and the run, and the validator
    // never reads that line.
    //
    // Every other field of the request, and every other extension, is passed
    // through as it came.
    const submittedNotebook = body.extensions?.[NOTEBOOK_EXTENSION_KEY];
    const extensions = submittedNotebook === undefined
      ? body.extensions
      : {
          ...body.extensions,
          [NOTEBOOK_EXTENSION_KEY]: withoutQuestionUnderHashOnly(
            body.promptVisibility,
            body.prompt,
            withoutCredentialsIn(submittedNotebook, process.env),
          ),
        };

    // R10 P1b (#694): the run's system prompt. A publish from this site's own
    // runs (`chat-flow-stream`) that posts no override gets the final
    // request's prompt hash from its trace and, when the store holds bytes
    // that hash to it, a BlobRef built here from the store; nothing the
    // client posts is trusted for it. A posted override (the documented
    // programmatic path) passes through unchanged.
    const skillMetadataOverride = body.skillMetadataOverride
      ?? (body.captureMethod === 'chat-flow-stream' ? await runPromptMetadata(body.trace) : undefined);

    // Build evidence package
    const packageInput: PackageInput = {
      trace: body.trace,
      prompt: body.prompt,
      output: body.output,
      toolCalls: body.toolCalls,
      model: declaredModel,
      // `body.portal` is deliberately not passed: deprecated (#421), accepted
      // on the wire and ignored — it reached no byte of the package either way.
      tokenUsage: body.tokenUsage,
      duration_ms: body.duration_ms,
      promptVisibility: body.promptVisibility,
      title: body.title,
      summary: body.summary,
      captureMethod: body.captureMethod,
      contentProfile: body.contentProfile,
      // ADR-0006: as posted, or this site's subtype for its own runs (above);
      // the packager auto-derives for datHere when it is still omitted.
      producerProfile,
      // ADR-0009: default-fill the standard content type + the envelope-side
      // signer identity (the active platform signing key) for every publish.
      type: body.type ?? DEFAULT_CONTENT_TYPE,
      signer: body.signer ?? getActiveSigner(),
      skillMetadataOverride,
      extensions,
    };

    // The packager checks the record's output-format attributes, its map
    // against the map spec's schema included (`withOutputFormatExtension`),
    // before anything below stores or signs the package; a refusal there is a
    // 400 with a reason (`outputFormatRefusal`).
    let built: ReturnType<typeof buildEvidencePackage>;
    try {
      built = buildEvidencePackage(packageInput);
    } catch (error) {
      const refusal = outputFormatRefusal(error);
      if (refusal) return refusal;
      throw error;
    }
    const { pkg, hash: packageHash } = built;

    // Store package in Vercel Blob. Sealed packages use a random,
    // non-hash-derivable key (Phase 2 hard requirement: the hash is public in
    // Rekor, so a hash-derived pathname would leak sealed content); the
    // canonical hash-addressed key is claimed at publication time.
    const blobUrl = visibility === 'sealed'
      ? await putCommittedPackage(pkg as unknown as Record<string, unknown>)
      : await putPackage(packageHash, pkg as unknown as Record<string, unknown>);

    // Sign the package hash (non-blocking — failures don't prevent publishing)
    const signResult = signPackage(packageHash);

    // RFC 3161 timestamp and Rekor transparency log (run in parallel, non-blocking)
    const [rfc3161Token, rekorResult] = await Promise.all([
      getRfc3161Timestamp(packageHash).catch(() => null),
      signResult
        ? publishToRekor(packageHash, signResult.signature, signResult.publicKey).catch(() => null)
        : Promise.resolve(null),
    ]);

    // Generate content-addressable slug: {title-slug}-{shortHash}
    const slug = await resolveSlug(body.title, packageHash);

    // Create evidence record in database
    const promptHash = hash(body.prompt);
    const systemPromptHash = pkg.skillMetadata.systemPromptHash || null;
    const mcpServer = pkg.skillMetadata.mcpServerUrl || null;

    await db.insert(evidenceRecords).values({
      slug,
      creatorId: userId,
      title: body.title,
      summary: body.summary,
      model: declaredModel,
      promptHash,
      promptVisibility: body.promptVisibility,
      promptText: body.promptVisibility === 'full_text' ? body.prompt : null,
      systemPromptHash,
      mcpServer,
      basePackageHash: packageHash,
      basePackageStorageKey: blobUrl,
      basePackageSignature: signResult
        ? JSON.stringify({
            signature: signResult.signature,
            publicKey: signResult.publicKey,
            algorithm: signResult.algorithm,
            kid: signResult.kid,
          })
        : null,
      basePackageRfc3161Timestamp: rfc3161Token,
      basePackageRekorEntryId: rekorResult?.entryId || null,
      basePackageRekorInclusionProof: rekorResult?.inclusionProof || null,
      basePackageRekorEntryBody: rekorResult?.entryBody || null,
      captureMethod: body.captureMethod,
      contentProfile: body.contentProfile ?? null,
      visibility: visibilityDbValue,
    });

    // Published-mode packages get the publication pair at publish time
    // (spec §8.10, ADR-0010 §6): attestation/publishes/v1 + the platform's own
    // attestation/locatedAt/v1, each independently signed + timestamped +
    // Rekor-included. Best-effort, matching the signing posture above — a pair
    // failure doesn't fail the publish (the content is public and listed; the
    // pair can be re-emitted by a future repair pass).
    let publicationPair: { publishesNodeId: string; locatedAtNodeId: string } | null = null;
    if (visibility === 'public') {
      try {
        publicationPair = await emitPublicationPair({
          targetNodeId: packageHash,
          uri: blobUrl,
          targetContentHash: pkg.contentHash,
          contentLength: Buffer.byteLength(JSON.stringify(pkg)),
          creatorId: userId,
        });
      } catch (err) {
        console.warn('[api/evidence] publication-pair emission failed (non-fatal):', errorLogFacts(err));
      }
    }

    // Sealed records return NO public url (the record is unlisted and the
    // content URL is undisclosed); the slug + packageHash are the creator's
    // handles for the later publish step.
    //
    // The echoed `visibility` is the CANONICAL value (ADR-0016 §A, P2) — the
    // same vocabulary every other serving surface emits — not the raw persisted
    // label. It happens to equal `visibilityDbValue` now that `toDbValue` is
    // the identity, but it is written as the canonical value on purpose: what a
    // client reads must not be coupled to what the column happens to store.
    // A legacy request body (`"committed"` / `"published"`) is still accepted
    // and still means the same thing; the echo tells the caller the state in
    // one vocabulary.
    const response = NextResponse.json(
      visibility === 'sealed'
        ? { slug, packageHash, visibility }
        : {
            slug,
            // Settlement-era segment (civic-ai-tools#160 P5, spec Appendix J).
            // `/evidence/${slug}` remains a permanent alias, so links a client
            // already stored keep resolving; new responses point at the
            // canonical address.
            url: `/records/${slug}`,
            packageHash,
            visibility,
            ...(publicationPair ?? {}),
          },
    );
    if (auth.method === 'cookie') {
      // Nudge toward programmatic device-flow tokens for non-browser
      // clients. See docs/api/records-publish.md#authentication.
      response.headers.set('X-Auth-Deprecated', 'cookie');
      // #503: the header above already tells this caller which path it took.
      // The account id was the only thing this line added, and it is the one
      // thing it must not write to the platform's log store.
      console.log('[api/evidence] cookie-auth publish (deprecated path)');
    }
    return response;
  } catch (error) {
    // #503 WF: a database failure here is the ORM's error, whose message
    // lists every bound parameter — the record's title, prompt and output.
    console.error('Evidence publish error:', errorLogFacts(error));
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to publish the analysis' },
      { status: 500 },
    );
  }
}
