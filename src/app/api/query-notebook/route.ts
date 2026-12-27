/**
 * POST /api/query-notebook — executed-notebook backend endpoint
 * (project-plan N1, ADR-0005 §1).
 *
 * Composes the four-phase pipeline:
 *   - Phase A: LLM discovery via MCP tools (reuses queryWithMcpStreaming).
 *   - Phase B: deterministic notebook synthesis (lib/notebook-author).
 *   - Phase C: sandbox execution (lib/sandbox).
 *   - Phase D: comparison-cell append + execution-metadata stamp.
 *
 * Response is Server-Sent Events. The intermediate events let Phase 2a's
 * chat UI render progress (per project plan §10 Q4); the final
 * `data: { type: "notebook", … }` event carries the executed notebook for
 * the curl-driven Phase 1 acceptance test (project plan §6).
 *
 * Sign-in is required: a request with no session is refused 401, after the
 * executor-off refusal and before the body is read. Rate limiting mirrors
 * /api/compare-stream; this endpoint draws on the same per-user daily quota.
 */
import { NextRequest } from 'next/server';
import { headers } from 'next/headers';
import { randomUUID } from 'node:crypto';
import { getServerSession } from '@/lib/server-session';
import { consumeRateLimit, getMissingRateLimitSecretError, isRateLimited } from '@/lib/rate-limit';
import { mcpToolsFor, offeredMcpTools, toolSourcesSelection } from '@/lib/mcp/tools';
import { callMcpTool, startRunServerReads, withReportedKeys } from '@/lib/mcp/client';
import { configuredMcpServers, dispatchTargetOf, getMissingMcpRoutingError, readMcpEnvFromProcess, routedSourceId } from '@/lib/mcp/registry';
import { inventoryUnavailableError } from '@/lib/mcp/inventory';
import { getDefaultModel, resolveModel, ModelNotOfferedError } from '@/lib/model-resolver';
import { ModelConfigurationError, getGenAiSystem, getMissingModelCredentialError, getModelApiKind } from '@/lib/model-client';
import { packOfDispatchTarget, whereItWentFromCalls, type WhereItWentModel } from '@/lib/flows/where-it-went';
import { modelAccessPhrase, modelIdentity, type ModelIdentity } from '@/lib/model-catalog';
import { composeSystemPrompt, withPortalLockGuidance } from '@/lib/mcp/socrata-skill';
import type { SourceSelection } from '@typedstandards/civic-typed-router';
import { canAsk, consentInForce, picksRefusalPayload } from '@/lib/sources/consent-gate';
import { pickedRunOf, picksFromBody } from '@/lib/sources/picks';
import { decisionStoreFromEnv, readerGone, streamingRoutePause } from '@/lib/sources/decision';
import { afterLoopAttributes, createInLoopRouting, directorySet, entersInLoop, sourceRoutingMode, sourcesShown, type InLoopRouting } from '@/lib/mcp/routing-mode';
import { inLoopListing } from '@/lib/mcp/source-selection';
import {
  queryWithMcpStreaming,
  type CompletionResult,
  type StreamCallbacks,
} from '@/lib/openrouter-streaming';
import { errorClassOf, isStreamErrorKind, notebookExecutionErrorMessage, notebookFailureFacts, notebookTracebackForReader, selectionProgressEvent, startSseKeepAlive, streamErrorPayload, withoutCredentialsIn, type ConsentPausePayload, type StreamErrorCode } from '@/lib/streaming';
import { TraceBuilder, hash as traceHash, CIVICAITOOLS_TRACE_CONFIG, outputFormatAttributes, RUN_RECORD_ATTRIBUTE, runRecordAttributes } from '@/lib/evidence/trace';
import { outputFormatFromBody, outputFormatRefusalPayload } from '@/lib/output-format/registry';
import { getConfiguredKeyId } from '@/lib/evidence/signing';
import { storeRunPrompt } from '@/lib/evidence/prompt-blob';
import { resolveRunPortal } from '@/lib/site-config';
import { PORTAL_LOCK_NOT_CONFIGURED_MESSAGE } from '@/lib/portal-lock';
import {
  type PhaseAToolCall,
  stampExecutedNotebook,
  synthesizeNotebook,
  validateExecutedNotebook,
} from '@/lib/notebook-author';
import { buildNotebookExtension } from '@/lib/notebook-author/notebook-extension';
import { executeNotebook, NotebookExecutionError } from '@/lib/sandbox';
import { notebookRouteRefusal } from '@/lib/notebook-availability';
import { startUsageCount, type UsageOutcome } from '@/lib/usage/count';
import { citedValuesSettingOn } from '@/lib/cited-values/setting';
import { createCiteStep, withCitedValuesGuidance, withCiteTool, type CitedValueEntry, type RunCiteStep } from '@/lib/cited-values/step';
import { citedValuesAttributes } from '@/lib/cited-values/record';

interface QueryNotebookRequest {
  query: string;
  portal?: string;
  model?: string;
  /** "Only the ones I pick" (S3-B W1): the reader's picks; absent, an Auto question (`picksFromBody`). */
  picks?: unknown;
  /** The output format asked (OF2): `{ id, version }`; absent, "Auto" (`outputFormatFromBody`). */
  outputFormat?: unknown;
}

type NotebookEvent =
  // R6 W4 (§6): the `complete` phase carries where the question went.
  | { type: 'phase'; name: 'A' | 'B' | 'C' | 'D' | 'complete'; message: string; flows?: WhereItWentModel }
  | { type: 'phase_a_progress'; message: string; phase?: string; iteration?: number; toolName?: string; operationType?: string; failed?: boolean; failureKind?: PhaseAToolCall['failureKind']; pause?: ConsentPausePayload }
  | { type: 'phase_a_tool_call'; name: string; operationType?: string; reason?: string; resultSummary?: { rows: number; columns: number }; args?: Record<string, unknown>; duration_ms?: number; failed?: boolean; failureKind?: PhaseAToolCall['failureKind']; citeOutcome?: string }
  // CV3a (website #837; Q7): `cited_values` after `content`, the citing step's list; absent when nothing is cited.
  | { type: 'phase_a_answer'; content: string; cited_values?: CitedValueEntry[] }
  // `signingKeyId` is null when this instance has declared no PUBLISHER_KEY_ID:
  // the Signers section then shows honest absence rather than some other
  // deployment's kid. This is a DISPLAY surface, so it reads the non-throwing
  // probe; nothing here commits to the value.
  | { type: 'metadata'; composedSystemPrompt: string; composedSystemPromptHash: string; signingKeyId: string | null }
  | { type: 'notebook'; notebook: unknown; sandboxId: string; executionDuration_ms: number; validation: { ok: boolean; issues: { path: string; message: string }[] } }
  // Publish-path inputs (civic-ai-tools-website#112): everything the client
  // needs to publish the executed session through POST /api/records without
  // regenerating a skeleton — the finalized OTel trace, token usage, and the
  // Phase A answer text (the package `output`). Emitted once, on success,
  // after the `complete` phase event.
  | {
      type: 'publish_inputs';
      trace: Record<string, unknown>;
      tokenUsage: { promptTokens?: number; completionTokens?: number };
      answer: string;
      duration_ms: number;
    }
  // `correlationId` + `exitCode` are set only for `code: 'notebook_execution'`
  // (#271): they let the reader trace a failure to its server log line. See
  // `notebookExecutionErrorMessage()` in lib/streaming.ts, which builds
  // `message` from exactly these two values and nothing else. `traceback` is
  // the notebook's own traceback, the reader's detail (#516, the 2026-09-21
  // ruling): only on a notebook's own failure on the session path, with its
  // credentials removed and its size bounded (`notebookTracebackForReader`).
  // No log line carries it (#503).
  | { type: 'error'; message: string; code?: StreamErrorCode; correlationId?: string; exitCode?: number; traceback?: string };

function encodeNotebookEvent(event: NotebookEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

export async function POST(request: NextRequest) {
  // An instance that runs no notebooks (`EXECUTOR_DRIVER=none`, #547) refuses
  // here, first: before the body is read, before any model call, and before
  // the rate limiter is charged, because nothing a request carries could make
  // this route run on it. 501 with `code: "notebooks_not_offered"` on the
  // pre-stream JSON channel (docs/deploy.md, executor settings). The form on
  // such an instance never sends notebook mode; this answers a stale page or
  // a direct API call. Every other value of the setting returns null here.
  const notebookRefusal = notebookRouteRefusal();
  if (notebookRefusal) {
    return new Response(
      JSON.stringify(notebookRefusal.body),
      { status: notebookRefusal.status, headers: { 'Content-Type': 'application/json' } },
    );
  }

  // The notebook route requires sign-in, as documented (docs/deploy.md,
  // "Sign-in prerequisite"). A request with no session is refused 401 here:
  // after the executor-off refusal above, and before the body is read, before
  // any model call, before the sandbox and before the rate limiter.
  const session = await getServerSession();
  if (!session?.user?.id) {
    return new Response(
      JSON.stringify({ error: 'Authentication required' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } },
    );
  }

  let body: QueryNotebookRequest;
  try {
    body = (await request.json()) as QueryNotebookRequest;
  } catch {
    return new Response(
      JSON.stringify({ error: 'Body must be JSON' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    );
  }
  if (!body.query || typeof body.query !== 'string') {
    return new Response(
      JSON.stringify({ error: 'Missing required field "query"' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    );
  }
  // The caller's portal, else this instance's configured default, else NONE
  // (#407). It used to fall back to a module literal naming one deployment's
  // city, which then reached `analysis.portal` below — inside a trace this
  // route emits as a publish input — and `defaultPortal` on the synthesized
  // notebook. An empty string on the wire means "no portal", so it collapses
  // to undefined rather than to a city the run never chose.
  // Under SITE_PORTAL_LOCKED the configured portal is the ONLY one (#436).
  const portalResolution = resolveRunPortal(body.portal);

  // The one-portal switch (#436) — the same refusals as the two compare
  // routes, raised here, before the limiter and the skill fetch. A foreign
  // portal is the caller's 400, naming both portals (D1). A lock with no portal
  // configured is the operator's 503 on the pre-stream JSON channel, logged by
  // variable name; the body carries the generic copy and its kind, which the
  // client renders as it renders any other kind.
  if (!portalResolution.ok) {
    const { refusal: portalRefusal } = portalResolution;
    if (portalRefusal.reason === 'foreign_portal') {
      return new Response(
        JSON.stringify({ error: portalRefusal.message }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      );
    }
    console.error('[query-notebook]', PORTAL_LOCK_NOT_CONFIGURED_MESSAGE);
    const { message, code } = streamErrorPayload('generic');
    return new Response(
      JSON.stringify({ error: message, code }),
      { status: 503, headers: { 'Content-Type': 'application/json' } },
    );
  }
  const { portal, lockedPortal } = portalResolution;

  // Fail fast when the environment cannot describe a usable model endpoint
  // (#178, and website#30 P6 F3). This is the guard /api/compare,
  // /api/compare-stream and the publication gate have used since #178, and its
  // absence here was a defect with two halves:
  //
  //   1. THE OPERATOR WAS TOLD THE WRONG VARIABLE. Without it, an endpoint
  //      failure surfaced only when the pipeline reached the model, where the
  //      typed ModelConfigurationError is classified to `model_not_configured`
  //      and rendered as the kind's reader copy — "no AI model API key
  //      configured … set MODEL_API_KEY". Measured with a valid key and
  //      MODEL_API_VERSION absent, that copy is simply false: the key is
  //      there, and the variable at fault is named nowhere the operator looks.
  //      The typed message names the variable and the fix, and it survives
  //      because it is returned from here rather than classified downstream.
  //   2. IT BURNED QUOTA TO FAIL. The limiter below (then `incrementRateLimit`) ran before
  //      anything had established the endpoint was usable, so every attempt
  //      against a misconfigured instance spent a day's allowance of a reader
  //      who could never have got an answer. Guard first, then increment.
  //
  // Ahead of the catalog read for the same reason it is ahead of the limiter:
  // the endpoint is the more fundamental configuration, and a catalog refusal
  // raised first would send an operator after the wrong variable again. 503,
  // not 400 — an operability failure, not a bad request.
  const credentialError = getMissingModelCredentialError();
  if (credentialError) {
    console.error('[query-notebook]', credentialError.message);
    return new Response(
      JSON.stringify({ error: credentialError.message, code: credentialError.code }),
      { status: 503, headers: { 'Content-Type': 'application/json' } },
    );
  }

  // The stored counter key is derived from RATE_LIMIT_SECRET (#516 P1), and
  // there is no default to derive it from. Refused here, beside the model
  // credential and for the same two reasons: the operator is told the
  // variable, and no reader's allowance is spent on a request that cannot be
  // counted. It comes after the executor refusal at the top of the handler,
  // whose 501 under EXECUTOR_DRIVER=none is first whatever else is missing.
  const rateLimitSecretError = getMissingRateLimitSecretError();
  if (rateLimitSecretError) {
    console.error('[query-notebook]', rateLimitSecretError.message);
    return new Response(
      JSON.stringify({ error: rateLimitSecretError.message, code: rateLimitSecretError.code }),
      { status: 503, headers: { 'Content-Type': 'application/json' } },
    );
  }

  // The model comes from this instance's catalog, not from a literal in this
  // file (civic-ai-tools-website#30 P2). Two things changed here:
  //   - the default is the catalog's `default` entry rather than a slug
  //     duplicated between this route and the publication gate;
  //   - a caller-named id is RESOLVED. Before, an unknown id was forwarded and
  //     the endpoint decided; now an id this instance does not offer is a 400
  //     raised before any upstream call, so it is never billed and never
  //     reaches a record's `cost.model`.
  // A catalog the instance cannot read is 503 (operator) rather than 400
  // (caller) — the two failures are not the same and do not share a status.
  // website#30 P3: the resolved entry now yields BOTH strings. `endpointModel`
  // is addressed to the endpoint and `declared` to the reader of the signed
  // record; nothing downstream carries one string doing both jobs.
  let model: ModelIdentity;
  try {
    model = modelIdentity(body.model ? resolveModel(body.model) : getDefaultModel());
  } catch (error) {
    if (error instanceof ModelNotOfferedError) {
      return new Response(
        JSON.stringify({ error: error.message }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (error instanceof ModelConfigurationError) {
      console.error('[query-notebook]', error.message);
      return new Response(
        JSON.stringify({ error: error.message, code: error.code }),
        { status: 503, headers: { 'Content-Type': 'application/json' } },
      );
    }
    throw error;
  }

  // Fail fast when no MCP endpoint is configured for the primary data source
  // (#258 C4): Phase A cannot discover datasets without one, and
  // SOCRATA_MCP_URL has no coded fallback. Checked before rate limiting (a
  // misconfigured instance must not burn quota). The JSON body rides the
  // pre-stream error channel the client already handles (SSEError →
  // friendlyStreamError), carrying the typed code alongside the message. An
  // inventory file that failed its check refuses the same way (S6 B1).
  const mcpRoutingError = getMissingMcpRoutingError() ?? inventoryUnavailableError();
  if (mcpRoutingError) {
    console.error('[query-notebook]', mcpRoutingError.message);
    return new Response(
      JSON.stringify({ error: mcpRoutingError.message, code: mcpRoutingError.code }),
      { status: 503, headers: { 'Content-Type': 'application/json' } },
    );
  }

  // Rate-limit as /api/compare-stream does. The session read above is
  // required here, so the key is the account.
  const headersList = await headers();
  const forwardedFor = headersList.get('x-forwarded-for');
  const ip = forwardedFor?.split(',')[0] || 'unknown';
  const identifier = session?.user?.id || ip;
  const isAuthenticated = !!session?.user?.id;
  // The consent in force (R6 W2, #632 D3, D12; design §4.4): nothing is
  // sent anywhere before it, the model endpoint included. Read after the
  // configuration refusals above and the session (whose `dbId` chooses the
  // row over the cookie), and before the rate limiter reads or spends
  // anything. None in force, or the re-ask rule says re-ask: the typed
  // `consent_required`, 403, carrying the flows version to show.
  // ENFORCED since W3 (`CONSENT_GATE_ENFORCED`, `src/lib/sources/consent-enforced.ts`):
  // a consent in force with no source On is refused here too, with the
  // typed `no_sources_on`, before the model or any source is called —
  // unless this run can ask (R9 P1a, #681): under in-loop routing with the
  // decision store set, a run whose sources are Ask first goes on, and the
  // loop asks the reader before it loads one. So the mode is read here,
  // once per request, before the gate: the gate and the directory below
  // read the same value.
  const routingMode = sourceRoutingMode();
  const ask = { routing: routingMode, store: decisionStoreFromEnv() !== null };
  const consent = await consentInForce(request, session, ask);
  if (!consent.ok) {
    return new Response(JSON.stringify(consent.payload), { status: 403, headers: { 'Content-Type': 'application/json' } });
  }
  // S3-B W1 (G0-2 = A): the reader's picks narrow the run, never widen it (`pickedRunOf`). A question none of whose
  // picks can be used is refused, 403 as the gate's refusals are, before the limiter, the model or any source.
  const requestPicks = picksFromBody(body);
  const picked = requestPicks.kind === 'picked'
    ? pickedRunOf(requestPicks.ids, readMcpEnvFromProcess(), consent, routingMode === 'in-loop' && canAsk(ask), routingMode)
    : null;
  if (picked && !picked.usable) {
    return new Response(JSON.stringify(picksRefusalPayload(consent.statement)), { status: 403, headers: { 'Content-Type': 'application/json' } });
  }
  // OF2 (website #810): a format this instance does not offer (or any format, with SITE_OUTPUT_FORMAT off) is refused
  // here, at the picks' point and on their channel, 403, before the limiter, the model, the sandbox or any source.
  // OF3a (K3 = A): a map format is Standard-session only, so this route refuses one as a format it does not offer.
  const requestFormat = outputFormatFromBody(body, process.env, { mapFormats: false });
  if (requestFormat.kind === 'refused') {
    return new Response(JSON.stringify(outputFormatRefusalPayload()), { status: 403, headers: { 'Content-Type': 'application/json' } });
  }
  const outputFormat = requestFormat.kind === 'asked' ? requestFormat.format : undefined;
  // CV2 (website #837): with `SITE_CITED_VALUES` on, read per request, the run carries the citing step; off, none, and
  // every byte is the base's.
  const citeStep = citedValuesSettingOn() ? createCiteStep() : undefined;
  // The rate limit counts a request before it checks it (`consumeRateLimit`).
  const rateLimitInfo = await consumeRateLimit(identifier, isAuthenticated);
  if (isRateLimited(rateLimitInfo)) {
    return new Response(
      JSON.stringify({ error: 'Rate limit exceeded', rateLimit: rateLimitInfo }),
      { status: 429, headers: { 'Content-Type': 'application/json' } },
    );
  }

  // Build the multi-source system prompt up front so its hash anchors the trace.
  // The configuration is read once, so the prompt, the tools and what the
  // record states about them describe one configuration (#599 W4); the
  // selection is the reader's, configured ∩ On, from the consent store (R6 W2,
  // D3 = A). A question's picks can narrow it and never widen it (`pickedRunOf`;
  // S3-B W1, G0-2 = A).
  // Under the lock one section is appended (#436, D7); unlocked, unchanged.
  // What each server reports of itself, as this run reads it (S2-B P3R):
  // opened before anything here contacts a server, read back by `runRecord`.
  const serverReads = startRunServerReads();
  const configured = readMcpEnvFromProcess();
  const selection = picked ? picked.selection : consent.selection;
  // The record's reasons: an allowed source the reader did not pick stays `not-selected` (S3-B W1, B8).
  const recordReasons = picked ? picked.recordReasons : consent.recordReasons;
  // How the sources reach the model (#644 W1, D9), read once per request,
  // before the gate (above). In loop, the first request carries the directory
  // and `load_source` only; otherwise the composition below, exactly as
  // before the setting existed.
  // A picked run lists the surviving picks, whole, under `reader-picked` (S3-B W1, B9; G0-4 = A: no search).
  const directory = routingMode === 'in-loop'
    ? directorySet(configured, consent).filter((entry) => !picked || picked.survivors.includes(entry.sourceId))
    : [];
  // An Ask-first load pauses to ask the reader (#644 W2): this route holds a
  // stream, so it hands the run a pause.
  // A hold ends when its reader is gone (R9 P1, #668): the request's signal, or a cancelled stream.
  const presence = readerGone(request);
  // The trace is made here so a selection's call (S6 B2, `@/lib/mcp/source-selection`) is a span of it; its root
  // starts below, once the run's record is known. A run that selects states its selection span starting before the
  // root does, by the selection's duration; every other run's trace is as before.
  const trace = new TraceBuilder(CIVICAITOOLS_TRACE_CONFIG);
  // What the selection reports for the answer's first step row, written once phase A opens below.
  const listing = entersInLoop(routingMode, directory)
    ? await inLoopListing({ picked: Boolean(picked), model, question: body.query, directory, trace: { builder: trace, parentSpanId: trace.rootSpanId } })
    : undefined;
  const firstStep = listing?.narrowed ?? listing?.notNarrowed;
  const inLoop = listing
    ? await createInLoopRouting({
      portal, lockedPortal, configured,
      directory: listing.directory, searchable: listing.searchable, rule: listing.rule, cap: listing.cap,
      selection, pause: streamingRoutePause(consent, session, configured, presence.signal), citeStep,
    })
    : undefined;
  const composition = inLoop
    ? { prompt: inLoop.firstSystemPrompt, assertedDate: inLoop.assertedDate, sourcesOffered: inLoop.sourcesOffered, components: inLoop.components() }
    : await composeSystemPrompt({ portal, configured, selection });
  // CV2: the citing step's guidance follows every other section (in loop, the routing adds it).
  const systemPrompt = inLoop ? inLoop.firstSystemPrompt : withCitedValuesGuidance(withPortalLockGuidance(composition.prompt, lockedPortal, configured, selection), citeStep);
  const systemPromptHash = traceHash(systemPrompt);
  // `mcpTools` itself when unlocked; the locked text otherwise (#436, D7).
  // Only the sources this instance configures (sprint 238, D2), narrowed by
  // the selection. In loop, `load_source` alone.
  // CV2: with the setting on, `cite_values` follows every other tool (in loop, the routing adds it).
  const offeredTools = inLoop ? inLoop.firstTools : withCiteTool(offeredMcpTools(mcpToolsFor(lockedPortal), configured, selection), citeStep);
  // F-T1 (S6 B3): a run dispatches only to the sources its tools offer. All-sources, the transport, the dispatch
  // target, the source and the pack are read over the sources of the tools offered, not the reader's whole selection,
  // which may name a source outside the eight the tools carry. In loop the routing binds each to its loaded set, and
  // this stays the reader's selection, as before.
  const dispatchSelection = inLoop ? selection : toolSourcesSelection(offeredTools);
  // Which source a call went to: the resolver the loop tags each span with,
  // and the one "Where this question went" reads the run's calls through (R6 W4).
  const resolveToolSource = inLoop ? inLoop.resolveToolSource : (name: string) => routedSourceId(name, configured, dispatchSelection);

  const encoder = new TextEncoder();
  const stream = new TransformStream();
  const writer = stream.writable.getWriter();
  presence.watch(writer);
  const emit = async (event: NotebookEvent): Promise<void> => {
    await writer.write(encoder.encode(encodeNotebookEvent(event)));
  };
  // Phase A's tool-picking model turns and all of Phase C write nothing; a
  // comment line every interval keeps a load balancer from closing the
  // connection as idle (see SSE_KEEPALIVE_INTERVAL_MS). Stopped before close.
  const stopKeepAlive = startSseKeepAlive(writer);

  // What this run states about itself (#599 W4, ADR-0033), as one function
  // so the root's start and an in-loop run's end state the same facts.
  // The components carry what each remote server the run read reported of
  // itself, folded in here, when the record is built (S2-B P3R).
  const runRecord = () => {
    const run = {
      assertedDate: composition.assertedDate,
      mcpServers: configuredMcpServers(configured),
      toolDefinitions: offeredTools,
      // The router's `not-selected` as the reader's state (D2 = A), except on a
      // picked run, where an allowed source the reader did not pick stays
      // `not-selected` (`picked.recordReasons`; S3-B W1, B8). Only the sources
      // shown to the model, each with what listed it (S6 B2-5, `sourcesShown`).
      sourcesOffered: sourcesShown(recordReasons(composition.sourcesOffered), inLoop),
      components: composition.components,
      // The flows statement in force (D2 = A).
      flowsStatement: consent.reference,
      ...(inLoop ? inLoop.record() : {}),
    };
    return runRecordAttributes({ ...run, components: withReportedKeys(run.components, serverReads, configured) });
  };
  // S2-B P3R (the seat's ruling 5): the components are written at the root's
  // end in both modes, so they can state the reads the run made after it
  // started; every other attribute of an all-sources run stays at the start.
  const atStart = (attributes: Record<string, string>) =>
    Object.fromEntries(Object.entries(attributes).filter(([key]) => key !== RUN_RECORD_ATTRIBUTE.components));
  const componentsOnly = (attributes: Record<string, string>) =>
    ({ [RUN_RECORD_ATTRIBUTE.components]: attributes[RUN_RECORD_ATTRIBUTE.components] });

  trace.startRoot('executed_notebook', {
    'analysis.prompt_hash': traceHash(body.query),
    'analysis.model': model.declared,
    // Only when the run HAS one (#407) — same disposition as the compare
    // route's root span and as `skillRoutingTraceAttributes` (#258 A9). This
    // trace leaves here as a publish input, so an absent portal is recorded
    // as absent rather than as a default the instance never set.
    ...(portal ? { 'analysis.portal': portal } : {}),
    // The format the question asked for (OF2, S8); nothing under "Auto", so its root span is the base's.
    ...outputFormatAttributes(outputFormat),
    // What this run states about itself (#599 W4, ADR-0033): the date its
    // prompt asserted (#475), the servers its configuration had (#495), the
    // tools it offered, each source's offered-reason and the prompt's
    // components. All are known before the root starts, so they are written
    // with it; the packager reads them back from the trace at publish.
    // In loop (#644 W1, G0 correction 2), the tools, the components, the
    // routing statement and the definition hash are known only after the
    // loop: they are left out here and written once, at the success
    // `endRoot` below, since `endSpan` appends and never replaces.
    ...(inLoop ? afterLoopAttributes(runRecord(), false) : atStart(runRecord())),
  });

  // What the usage count reads when the run ends (R6 W5, D9): `complete` once
  // `publish_inputs` is sent, `error` otherwise; and each call Phase A's loop
  // reported ended, with whether it failed. The run starts here, every refusal
  // behind it, so its count is registered with `after()` now, while the request
  // is open, and written once the stream has closed (`src/lib/usage/count.ts`).
  let usageOutcome: UsageOutcome = 'error';
  const usageCalls: Array<{ name: string; failed?: boolean }> = [];
  const usage = startUsageCount();

  const runPipeline = async () => {
    const pipelineStart = Date.now();
    try {
      // Phase 2a2 (item 1 + 4): emit the composed system prompt + active
      // signing key id up front so the chat output's Section B can render
      // the system prompt inline behind a disclosure and the Signers
      // section can show the platform key id honestly. Both fields are
      // server-derived and not secret (the key id is published in the
      // trust registry at /.well-known/evidence-public-keys.json).
      await emit({
        type: 'metadata',
        composedSystemPrompt: systemPrompt,
        composedSystemPromptHash: systemPromptHash,
        signingKeyId: getConfiguredKeyId(),
      });
      await emit({ type: 'phase', name: 'A', message: 'Discovering datasets…' });
      // S6 B2: a run that made a first step says so first, with its outcome (S7 W0), closed: the step ended before the
      // stream opened. It follows phase A's own event, which clears the line the page shows under that phase.
      if (firstStep) {
        const step = selectionProgressEvent(firstStep);
        await emit({ type: 'phase_a_progress', message: step.message, phase: step.phase });
      }
      const phaseAResult = await runPhaseA({
        query: body.query,
        portal,
        lockedPortal,
        configured,
        selection: dispatchSelection,
        model,
        emit,
        trace,
        systemPrompt,
        systemPromptHash,
        tools: offeredTools,
        usageCalls,
        inLoop,
        resolveToolSource,
        citeStep,
      });

      await emit({ type: 'phase', name: 'B', message: 'Synthesizing notebook…' });
      const toolCalls = (phaseAResult.tools_called ?? []) as PhaseAToolCall[];
      const synthesis = synthesizeNotebook({
        query: body.query,
        // '' is `uniquePortals`' "no fallback" (synthesize.ts): with no
        // portal configured and none supplied, the notebook's cover states
        // only the portals its tool calls actually named.
        defaultPortal: portal ?? '',
        modelName: model.declared,
        modelAccess: modelAccessPhrase(getModelApiKind()),
        finalAnswer: phaseAResult.content,
        toolCalls,
      });

      await emit({ type: 'phase', name: 'C', message: 'Executing in sandbox…' });
      const execStart = Date.now();
      const execution = await executeNotebook(synthesis.notebook, { reach: synthesis.reach });
      // A NOTEBOOK OUTPUT NEVER CARRIES THE VALUE OF A NOTEBOOK CREDENTIAL
      // (#516). The notebook ran with the keys its run reads in its environment
      // (`buildNotebookEnv`), and the model wrote its cells, so any output can
      // print one. Both are removed by value from every string of the executed
      // notebook HERE, before anything reads it: the provenance stamp below
      // derives the comparison cell from the outputs, and the validator's
      // verdict is computed over, and travels with, the document that ships.
      // Under `EXECUTOR_DRIVER=lambda` the function holds the values and its
      // handler has already removed them; this finds nothing to remove there
      // unless the app holds the same values too.
      const executed = withoutCredentialsIn(execution.notebook, process.env);

      await emit({ type: 'phase', name: 'D', message: 'Finalizing…' });
      const stamped = stampExecutedNotebook(
        executed,
        {
          executedAt: new Date().toISOString(),
          executionDuration_ms: execution.executionDuration_ms,
          sandboxId: execution.sandboxId,
          pythonVersion: execution.pythonVersion,
          libraries: execution.libraries,
        },
        synthesis.dataFrameVariables,
      );

      // #400: the verdict travels WITH the notebook, attached here, where it is
      // computed. Until this line it was emitted beside the notebook and dropped
      // by the first consumer that did not carry it forward — so a notebook the
      // validator had rejected reached a signed package asserting a reproduction
      // the one component that checked had found it could not make. Attaching it
      // at the source means every hop after this one (stream state, the publish
      // POST, the package, storage, the record page) carries it without knowing
      // it is there. It sits beside the notebook's own provenance stamp; see
      // `notebook-extension.ts` for why not at the notebook's top level.
      //
      // D1 was ruled A: there is NO publish gate here. `publish_inputs` below is
      // still emitted unconditionally and no user is refused. Disclosure, not
      // validation.
      const validation = validateExecutedNotebook(stamped.notebook);
      await emit({
        type: 'notebook',
        notebook: buildNotebookExtension(stamped.notebook, validation),
        sandboxId: execution.sandboxId,
        executionDuration_ms: Date.now() - execStart,
        // Still on the wire beside the notebook: it is the event's declared
        // contract and `useNotebookStream` exposes it as `state.validation`.
        // The notebook is now the SOURCE OF TRUTH — this field is a convenience
        // for a consumer holding the event rather than the document.
        validation,
      });
      // R6 W4 (§6): where the question went, from Phase A's calls (its
      // `onComplete` result) and the statement in force; the notebook ran.
      const flows = whereItWentFromCalls({
        toolCalls: phaseAResult.tools_called ?? [],
        resolveSource: resolveToolSource,
        // F8 (CKAN-1 P3): a call's pack from the same dispatch decision the loop core made for it.
        // In loop, over the loaded set: a call the group refusal later disabled keeps the pack it was made to
        // (GR1-B part 2, flag 1; the routing's `dispatchTarget` names none for it).
        resolvePack: (name: string) => packOfDispatchTarget(dispatchTargetOf(name, configured, inLoop ? inLoop.loaded() : dispatchSelection)),
        sourcesOffered: recordReasons(composition.sourcesOffered),
        statement: consent.statement,
        model: model.declared,
        service: getGenAiSystem(),
        executed: true,
      });
      await emit({ type: 'phase', name: 'complete', message: 'Done.', flows });

      // #112 publish-path parity: end the root span and ship the finalized
      // trace + usage + answer so the publish dialog can build a package from
      // the EXECUTED session (same pattern as /api/compare-stream's final
      // `trace` event). Emitted only on success — a failed pipeline has
      // nothing publishable. In loop, the four after-loop facts, once.
      // R10 P1b (#694): the run's final prompt, kept by its hash for the
      // record to reference (`src/lib/evidence/prompt-blob.ts`). Before
      // `publish_inputs`, so a publish finds it; it never throws.
      await storeRunPrompt(inLoop ? inLoop.systemPrompt() : systemPrompt);
      // CV2 (D1): a completed run's cited values, at the root's end; none when the answer cites nothing.
      trace.endRoot({
        ...(inLoop ? afterLoopAttributes(runRecord(), true) : componentsOnly(runRecord())),
        ...(citeStep ? citedValuesAttributes(citeStep.citedValues()) : {}),
      });
      await emit({
        type: 'publish_inputs',
        trace: trace.finalize() as unknown as Record<string, unknown>,
        tokenUsage: {
          promptTokens: phaseAResult.prompt_tokens,
          completionTokens: phaseAResult.completion_tokens,
        },
        answer: phaseAResult.content,
        duration_ms: Date.now() - pipelineStart,
      });
      usageOutcome = 'complete';
    } catch (err) {
      if (err instanceof NotebookExecutionError) {
        // THE TRACEBACK GOES TO THE READER; THE LOG KEEPS THE STRUCTURE (#516,
        // the 2026-09-21 ruling). A failing cell's stderr is a traceback over
        // the reader's own query and the source's own rows. #503 took it out
        // of the log, where it had been since #271, and this keeps it out: the
        // line carries the correlation id, the exit code, the error class and
        // the failure's structure (`notebookFailureFacts`: the Python class,
        // the cell's execution count, the stderr's size), so a reader who
        // reports a failure is still traceable to this line, which is what
        // #271 was for. The traceback itself is the reader's: it rides in the
        // error event's own `traceback` field, never in `message` (#271's
        // test on the message still holds), with the notebook's two
        // credentials removed by value and its size bounded
        // (`notebookTracebackForReader`). A failed run emits no
        // `publish_inputs`, so it is in no signed record.
        //
        // Not every NotebookExecutionError has one. A setup failure (pip
        // install, the container run, write or kill) carries stderr too and
        // sends the message alone, as before: only `nbconvertFailed` marks a
        // notebook's own failure. Under `EXECUTOR_DRIVER=lambda` no traceback
        // is sent (G0-9): the function holds the two credentials, and the app
        // cannot remove values it does not hold (#624 is the function side).
        // Prefix + shape are stable for grepping:
        // `[query-notebook] NotebookExecutionError` with a `correlationId`.
        const correlationId = `nb-${randomUUID().slice(0, 8)}`;
        console.error('[query-notebook] NotebookExecutionError', {
          correlationId,
          exitCode: err.exitCode,
          errorClass: errorClassOf(err),
          ...notebookFailureFacts(err, process.env),
        });
        const traceback = notebookTracebackForReader(err, process.env);
        await emit({
          type: 'error',
          message: notebookExecutionErrorMessage(err.exitCode, correlationId),
          code: 'notebook_execution',
          correlationId,
          exitCode: err.exitCode,
          ...(traceback !== undefined ? { traceback } : {}),
        }).catch(() => { /* the reader cancelled the stream */ });
      } else {
        const message = err instanceof Error ? err.message : 'Unknown error';
        // Phase A attaches the classified kind to its rejection (#154). Guarded
        // rather than forwarded blind: plenty of unrelated errors carry a `code`
        // of their own (`ENOENT`, `ERR_*`), and only a real kind belongs on the
        // wire — anything else would just fall through to prose matching anyway.
        const rejectionCode = err !== null && typeof err === 'object' && 'code' in err
          ? (err as { code?: unknown }).code
          : undefined;
        const code = isStreamErrorKind(rejectionCode) ? rejectionCode : undefined;
        // #503: BOUND THE SHAPE HERE, do not audit the throw sites. These two
        // lines used to be two — `{ message, stack }` for an Error and the
        // thrown value WHOLESALE for anything else — and the second had no
        // bound at all. A model endpoint's refusal echoes the prompt back; a
        // source's error carries the rows; an arbitrary object carries
        // whatever it was built from. What arrives here cannot be enumerated
        // in advance, and every future throw would widen the line again, so
        // the record below is fixed and nothing derived from the thrown value
        // can extend it. The distinction the two prefixes used to carry — an
        // Error or not — is now the `errorClass` field, which says `object`
        // or `string` for a throw that is not an Error.
        //
        // Read this with the NotebookExecutionError branch above: ONE
        // decision, that this `catch` logs the run's shape and never its
        // content. The fields differ only because that branch HAS two more
        // run facts — the executor supplies an exit code, and the reader is
        // handed a correlation id. Nothing on this path puts a reference in
        // front of the reader, so minting a correlation id here would be a
        // handle that nothing else holds.
        console.error('[query-notebook] error', {
          errorClass: errorClassOf(err),
          ...(code ? { code } : {}),
        });
        // A reader who cancelled the stream is why some runs land here (the
        // next write after the cancel throws, and the run stops there, as it
        // always has); the error event then has no one to reach either.
        await emit({ type: 'error', message, ...(code ? { code } : {}) }).catch(() => { /* the reader cancelled the stream */ });
      }
    } finally {
      try {
        trace.endRoot();
        stopKeepAlive();
        // A stream the reader cancelled rejects its close. Until R6 W5 that
        // rejection left this run, which nothing awaits, unhandled (measured
        // at 641a82f); the count is written either way.
        await writer.close().catch(() => {});
      } finally {
        // The response has ended: only now does the count's write start.
        usage.end({
          surface: 'query-notebook',
          session,
          model,
          outcome: usageOutcome,
          sourcesOffered: composition.sourcesOffered,
          toolCalls: usageCalls,
          resolveSource: (name) => routedSourceId(name, configured, dispatchSelection),
        });
      }
    }
  };

  void runPipeline();

  return new Response(stream.readable, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  });
}

/**
 * Drive Phase A: invoke queryWithMcpStreaming, capture the tool calls and
 * the synthesis text, forward phase-boundary events as SSE. The composed
 * system prompt is built once in the caller so its hash anchors the trace
 * before any LLM call fires.
 */
async function runPhaseA(args: {
  query: string;
  /** The run's default portal, or absent when this instance declared none
   *  and the caller supplied none (#407). `runToolLoop` injects it only when
   *  it has one, so an absent portal leaves each call naming its own. */
  portal?: string;
  /** The one Socrata portal a locked instance serves (#436), or absent when unlocked. */
  lockedPortal?: string;
  /** The run's configuration, as its prompt and tools were composed with, and
   *  the selection its transport and its dispatch target read: all-sources, the
   *  sources its tools offer (F-T1, S6 B3); the span's source reads the same. */
  configured: ReturnType<typeof readMcpEnvFromProcess>;
  selection: SourceSelection;
  model: ModelIdentity;
  emit: (event: NotebookEvent) => Promise<void>;
  trace: TraceBuilder;
  systemPrompt: string;
  systemPromptHash: string;
  /** The tools the run offers the model, as the root span records them. */
  tools: ReturnType<typeof offeredMcpTools>;
  /** Where each call's end is recorded for the usage count (R6 W5): its name and whether it failed. */
  usageCalls: Array<{ name: string; failed?: boolean }>;
  /** What an in-loop run is given (#644 W1); absent under all-sources. */
  inLoop?: InLoopRouting;
  /** Which source a call went to, for each call's span (R6 W4: the same resolver the route reads the calls through). */
  resolveToolSource: (name: string) => string | undefined;
  /** The run's citing step (CV2), with the setting on; in loop the routing carries the same step. */
  citeStep?: RunCiteStep;
}): Promise<CompletionResult> {
  const { query, portal, lockedPortal, model, emit: emitToStream, trace, systemPrompt, systemPromptHash, tools, usageCalls, inLoop, configured, selection, resolveToolSource, citeStep } = args;
  // The callbacks below do not await their writes, so a write that fails
  // after the reader has cancelled the stream must not reject unhandled (R6 W5).
  const emit = (event: NotebookEvent): Promise<void> =>
    emitToStream(event).catch(() => { /* the reader cancelled the stream */ });
  return new Promise<CompletionResult>((resolve, reject) => {
    let completionResult: CompletionResult | null = null;
    const sentToolCalls = new Set<string>();
    // 45s per individual tool call. The route states the value; the race and
    // the timer's disposal live in the loop core (#352).
    const MCP_TOOL_TIMEOUT_MS = 45_000;

    const callbacks: StreamCallbacks = {
      onProgress: (panel, message, opts) => {
        if (panel !== 'withMcp') return;
        if (opts?.phase === 'tool_complete' && opts.toolName) usageCalls.push({ name: opts.toolName, failed: opts.failed });
        // Every tool-phase line the loop reports, not only the start (#384
        // P8, F2): this used to forward `tool_start` alone, so a call's end
        // — and a rejection, which only an end event can carry — never
        // reached the notebook page. Hand-picked fields, so what the loop
        // recorded has to be carried here by name: the tool and its
        // operation type, absent when the loop derived none, and the
        // rejection, absent when the call was answered.
        // A pause (#644 W2): forwarded with its fields, and no iteration.
        if (opts?.phase === 'consent_pause' && opts.pause) {
          void emit({ type: 'phase_a_progress', message, phase: opts.phase, pause: opts.pause });
          return;
        }
        if (opts?.phase === 'tool_start' || opts?.phase === 'tool_complete' || opts?.phase === 'tool_result') {
          void emit({
            type: 'phase_a_progress',
            message,
            phase: opts.phase,
            iteration: opts.iteration,
            ...(opts.toolName !== undefined ? { toolName: opts.toolName } : {}),
            ...(opts.operationType !== undefined ? { operationType: opts.operationType } : {}),
            ...(opts.failed !== undefined ? { failed: opts.failed } : {}),
            ...(opts.failureKind !== undefined ? { failureKind: opts.failureKind } : {}),
          });
        }
      },
      onToken: () => { /* swallowed for v1 — Phase 2a will surface */ },
      onComplete: (panel, result) => {
        if (panel !== 'withMcp') return;
        completionResult = result;
        for (const call of result.tools_called ?? []) {
          // D10 = (a) (CV2, website #837; the seat's 7596389548): with the citing step offered, every call is sent at
          // its position, a repeat included, so the record's `queries[]` is the numbering the model cited by. With the
          // setting off, a repeated `name:args` call is sent once, as before.
          const key = `${call.name}:${JSON.stringify(call.args)}`;
          if (!citeStep && sentToolCalls.has(key)) continue;
          sentToolCalls.add(key);
          void emit({
            type: 'phase_a_tool_call',
            name: call.name,
            operationType: call.operationType,
            reason: call.reason,
            resultSummary: call.resultSummary,
            // #112: carry the verbatim arguments + timing so a publish from
            // this session can populate `toolCalls[].args` (the package's
            // `queries[].arguments`) instead of an empty skeleton.
            args: call.args,
            duration_ms: call.duration_ms,
            // #384 F5: a call the source rejected says so on this event too —
            // the notebook page publishes from what this stream carried, and
            // this emission used to pick every field but these two. Written
            // only when the record carried them; absent stays absent.
            ...(call.failed !== undefined ? { failed: call.failed } : {}),
            ...(call.failureKind !== undefined ? { failureKind: call.failureKind } : {}),
            // CV3b (website #837): a citing call's outcome, for its step line (D8 = A); only a citing call carries it, so
            // with the setting off every event is the base's.
            ...(call.citeOutcome !== undefined ? { citeOutcome: call.citeOutcome } : {}),
          });
        }
        // CV3a: the list the root span will state (`citedValuesAttributes` at the run's end reads the same step).
        const cited = citeStep ? citeStep.citedValues() : [];
        void emit({ type: 'phase_a_answer', content: result.content, ...(cited.length > 0 ? { cited_values: cited } : {}) });
      },
      onError: (panel, message, code) => {
        if (panel !== 'withMcp') return;
        // `message` is already reader-facing copy and `code` the classified
        // kind (#154). Carry the kind on the rejection so the client renders
        // the specific copy for it rather than re-deriving a kind from this
        // prefixed prose, which would flatten several kinds to the generic one.
        reject(Object.assign(new Error(`Phase A failed: ${message}`), { code }));
      },
    };

    queryWithMcpStreaming(
      query,
      model,
      // The tools the record states it offered, as offered.
      tools,
      // The transport. Portal injection and the timeout race are the loop
      // core's now (#359, #352): performed here they ran after the core had
      // recorded the call and stringified its arguments onto the span, and the
      // timer this file armed per tool call was never cleared. Told the run's
      // selection (R6 W1), so a call to a source it leaves out is refused
      // before any request. Beside it, the target its dispatch sends each call
      // to, from the same selection: the loop core decides a pack's call from
      // it (S2-B F1).
      // In loop (#644 W1), the session: its transport, its target and its load step.
      // CV2: the citing step beside them, with the setting on (in loop, the session carries it).
      inLoop ?? {
        executeToolCall: (name, args) => callMcpTool(name, args, { selection }),
        dispatchTarget: (name) => dispatchTargetOf(name, configured, selection),
        ...(citeStep ? { citeStep } : {}),
      },
      systemPrompt,
      callbacks,
      // Non-throwing: a call to a tool no configured server hosts is refused by
      // the transport as one failed call, not thrown out of the loop here. The
      // same configuration and selection as the transport.
      { builder: trace, parentSpanId: trace.rootSpanId, systemPromptHash, resolveToolSource },
      { portal, toolTimeoutMs: MCP_TOOL_TIMEOUT_MS },
      // Refused as a rejected call when it names another portal (#436, D7).
      lockedPortal,
    )
      .then(() => {
        if (completionResult) resolve(completionResult);
        else reject(new Error('Phase A completed without a result'));
      })
      .catch(reject);
  });
}
