// Types for streaming events
import { RETIRED_PACKS } from '@typedstandards/civic-typed-router';
import { sourceMap } from './mcp/served-sources.ts';
import { deriveOperationType, isTool, upstreamToolName } from './mcp/operation-types.ts';
import { isSourceRefusal, SourceStoppedError } from './mcp/tool-call-failure.ts';
import { ambiguousToolNameOf } from './mcp/tool-name-refusal.ts';
import { PortalLockedCallError } from './portal-lock.ts';
import { PackFilterRefusedError, SqlStatementRefusedError, type PackFilter } from './mcp/pack-filter.ts';
import { BaseChangedError, BaseReadFailedError } from './mcp/base-check.ts';
import type { ToolFailureKind } from './notebook-author/tool-to-cell.ts';
import type { FlowsLinks, FlowsSource } from './flows/statement.ts';
import { readerSourceName } from './sources/source-name.ts';
import { FIND_SOURCE_WORDS, SELECTION_NOT_NARROWED_LINE, SELECTION_STEP_ROW } from './sources/copy.ts';
import { formatModelName } from './models.ts';
import { MAP_COMPARE_REASON, MAP_STEP_RUNNING, mapSummaryClause } from './output-format/map-words.ts';
import { searchProgressLine, searchResultLine } from './flows/search-words.ts';
import type { WhereItWentModel } from './flows/where-it-went.ts';
import type { CitedValueEntry } from './cited-values/entry.ts';
import { citedWord } from './cited-values/words.ts';
export type StreamEventType = 'progress' | 'token' | 'complete' | 'error' | 'trace';
export type PanelType = 'withMcp' | 'withoutMcp';

export interface StreamEvent {
  type: StreamEventType;
  panel: PanelType;
  data?: unknown;
  /**
   * OF4 (website #810): on a map-format run's `trace` event, the hash the site kept the run's map under
   * (`storeRunMap`), beside the trace and never in it; absent when no map was kept.
   */
  keptMap?: string;
}

export type ProgressPhase = 'analyze' | 'tool_start' | 'tool_complete' | 'tool_result' | 'thinking' | 'synthesize' | 'consent_pause' | 'source_selection';

/**
 * The first step's phase (S6 B2): a run that made a first step sends one progress event of this phase, closed, before the
 * loop's first, whether the step narrowed the list or not (S7 W0), carrying the step's facts and its closed row as the
 * message (`formatSelectionStep`).
 */
export const SELECTION_STEP_PHASE = 'source_selection' as const;

/**
 * The first step's facts, as its progress event carries them: the model that made it, by id, and the run's counts, or
 * that it did not narrow the list.
 */
export type SelectionStepFacts =
  | { selector?: string; listed: number; total: number }
  | { selector: string; narrowed: false };

/**
 * The first step's closed row, the model by its catalog name: W507, or W406 where the facts name no model; for a step
 * that did not narrow the list, the published guidance's sentence (`SELECTION_NOT_NARROWED_LINE`).
 */
export function formatSelectionStep(facts: SelectionStepFacts): string {
  if ('narrowed' in facts) return SELECTION_NOT_NARROWED_LINE(formatModelName(facts.selector));
  return facts.selector === undefined
    ? SELECTION_STEP_ROW.closed(facts.listed, facts.total)
    : SELECTION_STEP_ROW.closedBy(formatModelName(facts.selector), facts.listed, facts.total);
}

/**
 * The first step's progress event, closed, as the streaming routes write it once their stream opens: the selection is
 * made before it does, so no open event is ever sent.
 */
export function selectionProgressEvent(facts: SelectionStepFacts & { durationMs?: number }): ProgressEvent {
  const { durationMs, ...rest } = facts;
  return {
    type: 'progress', panel: 'withMcp', phase: SELECTION_STEP_PHASE, message: formatSelectionStep(rest), selection: rest,
    ...(durationMs !== undefined ? { duration_ms: durationMs } : {}),
  };
}

/**
 * A just-in-time pause (#644 W2): a load of a source the reader set to Ask
 * first, stopped to ask. Carried on a `consent_pause` progress event, which
 * names no iteration, and nowhere else: no span and no record holds any of it.
 *
 *   - `key`: the decision key the reader's answer is posted with (128 random
 *     bits); present only when the pause holds, since only then was an entry
 *     written that an answer could reach.
 *   - `source`: the source's entry in the flows statement in force, as the
 *     Sources panel's row renders it.
 *   - `outbound`: the hosts its hosting variant may reach (a hosted source's
 *     manifest `outbound`); empty for a source reached at an address.
 *   - `links`: the statement's links: the privacy page, and the deployment
 *     guide's address or the sentence that says this site names none.
 *   - `expiresAt`: when the hold ends, ISO 8601.
 *   - `entryExpiresAt`: when the entry ends, ISO 8601, on a pause that holds
 *     only (R9 P1, #669 D2): the hold's start plus the entry's life
 *     (`DECISION_ENTRY_TTL_SECONDS`), from the clock `expiresAt` is read
 *     from. Until then an answer is still saved, for the reader's next
 *     question, so the card keeps its buttons after the hold. A stream event,
 *     not a record field: no span and no package carries it.
 *   - `holds`: false when the run could not stop to ask (no store, a store
 *     that failed, or the run's holds spent); the load is then `no-answer`.
 */
export interface ConsentPausePayload {
  key?: string;
  source: FlowsSource;
  outbound: string[];
  links: FlowsLinks;
  expiresAt: string;
  entryExpiresAt?: string;
  holds: boolean;
  /**
   * One card for several sources (S6 B2, B2-3): the listed Ask-first sources not yet answered, `source` first, each
   * by its reader name, and how many sources the run lists. Absent on a card about one source.
   */
  together?: { members: Array<{ sourceId: string; name: string }>; listed: number };
}

/**
 * The progress line a pause is shown with: the source by its reader name, and whether the question waits. S4 W2b:
 * C3-O = B's forms, S122[3] and S122[4] (OA-1158).
 */
export function formatConsentPause(pause: Pick<ConsentPausePayload, 'source' | 'holds'>): string {
  const name = readerSourceName(pause.source);
  return pause.holds
    ? `Waiting for your answer about ${name}`
    : `${name} is not answered yet, and this question cannot stop to ask you`;
}

export interface ProgressEvent extends StreamEvent {
  type: 'progress';
  message: string;
  duration_ms?: number;
  phase?: ProgressPhase;
  iteration?: number;
  args?: Record<string, unknown>;
  /**
   * The tool the loop recorded for a `tool_start` / `tool_complete` /
   * `tool_result` event (`ToolCallRecord.name`), and the operation type it
   * derived once (`ToolCallRecord.operationType`; absent when the loop derived
   * none — `fetch`, by design). Before #384 the stream carried neither, so
   * every reader downstream inferred the tool from `args.type`, which only
   * `get_data` carries, and the replay wrote `get_data` for every call. No
   * reader derives these a second time; a reader that has neither says so
   * rather than guessing.
   */
  toolName?: string;
  operationType?: string;
  /**
   * The loop recorded the call as rejected (#384 P8, F2). Carried on the
   * call's end event (phase `tool_complete`, the one every consumer pairs to
   * its `tool_start`) and on the outcome event that follows it (phase
   * `tool_result`, whose message is the outcome formatter's sentence). Absent
   * on every event of a call that was answered — absent is absent.
   */
  failed?: boolean;
  failureKind?: ToolFailureKind;
  /** The pause, on a `consent_pause` event only (#644 W2). */
  pause?: ConsentPausePayload;
  /** The first step's facts, on a `source_selection` event only (S6 B2). A stream field; no record carries it. */
  selection?: SelectionStepFacts;
  /**
   * CV3c (W25 = B, Q-A = A2): on the held line's event only (the cited-values setting on): whether the run's citing step
   * read at least one value before the answering turn. A stream field; no record carries it.
   */
  citedValuesRead?: boolean;
}

export interface TokenEvent extends StreamEvent {
  type: 'token';
  content: string;
}

export interface CompleteEvent extends StreamEvent {
  type: 'complete';
  data: {
    content: string;
    duration_ms: number;
    // #374: absent, not `0`, when the endpoint reported no usage total.
    tokens_used?: number;
    prompt_tokens?: number;
    completion_tokens?: number;
    token_limit_exceeded?: boolean;
    /**
     * The loop's tool-call records, verbatim (`ToolCallRecord`): a call the
     * source rejected carries `failed`/`failureKind` here exactly as the loop
     * recorded them (#384, F5). This list is what the publish dialog posts,
     * so what this type names is what a consumer can read and the package
     * can carry; absent means the call was not recorded as failed.
     */
    tools_called?: {
      name: string;
      args: Record<string, unknown>;
      resultSummary?: { rows: number; columns: number };
      duration_ms?: number;
      operationType?: string;
      reason?: string;
      failed?: boolean;
      failureKind?: ToolFailureKind;
      /** CV2a (website #837): how a citing call ended, on a `cite_values` call only; read by its step line (CV3b). */
      citeOutcome?: string;
    }[];
    /**
     * R6 W4 (C3): where the question went, built by the route from the run's
     * tool-call records and the statement in force. Shown by the answer view;
     * no publish body and no package carries it. Absent on the without-data panel.
     */
    flows?: WhereItWentModel;
    /**
     * CV3a (website #837; Q7): the values the site wrote into `content`, the list the run's root span states as
     * `analysis.cited_values`, on the with-data panel only. Absent when the answer cites nothing, and always with the
     * cited-values setting off (`docs/api/answers.md`).
     */
    cited_values?: CitedValueEntry[];
  };
}

/**
 * Machine-readable code for model-credential failures (issue #178). Set by the
 * server on `error` events so the client can render distinct,
 * operator-actionable copy without parsing message strings:
 * - `model_not_configured` — no credential in the environment; detected before
 *   any upstream call.
 * - `model_auth_rejected` — a credential exists but the model endpoint refused
 *   it (401/403).
 * - `model_rate_limited` — the model endpoint is rate-limiting this instance
 *   (429). Distinct from `rate_limit`, which is this app's OWN per-day request
 *   limiter (website#30 G0 D6). Both are "429" somewhere, and conflating them
 *   tells a reader they personally hit a daily cap they did not hit.
 */
export type ModelErrorCode =
  | 'model_not_configured'
  | 'model_auth_rejected'
  | 'model_rate_limited';

/**
 * The value set the `code` field of an `error` event may carry.
 *
 * It began as the three typed pre-flight configuration refusals
 * (`model_not_configured`, `model_auth_rejected` from #178,
 * `mcp_not_configured` from #258 C4). Since #154 it is the full
 * `StreamErrorKind` set: the server classifies every streaming failure once
 * and puts the resulting kind on the wire, which is what lets the `message`
 * field carry reader-facing copy instead of raw error text. This is the app's
 * own streaming wire and carries no protocol vocabulary, so widening the
 * accepted value set renames nothing; every consumer already treats `code` as
 * optional and unrecognized values fall through to message-shape matching.
 */
export type StreamErrorCode = StreamErrorKind;

export interface ErrorEvent extends StreamEvent {
  type: 'error';
  message: string;
  code?: StreamErrorCode;
}

// --- Friendly error copy -----------------------------------------------------
//
// Streaming failures (an unavailable or slow MCP data source, a dropped
// connection, a rate-limit response) must never surface raw error strings,
// status codes, or server names to the reader. These helpers classify any
// error shape into a small set of kinds and map each kind to calm, plain
// user-language copy (design-principles.md P9: "data source", "AI"; no
// implementation jargon; no new trust/status vocabulary). They are the single
// place error-to-copy mapping lives, consumed by every SSE-consuming hook.

/**
 * The sixteen kinds every streaming failure classifies into. Single-sourced as
 * an array rather than a bare union so the round-trip test can enumerate them
 * (#154): a new kind is covered by that test the moment it is added here.
 *
 * `session_ended` (FIX-1 FX-S2): a reader whose session ended is asked to sign
 * in again. It is a run route's own 401 (`/api/query-notebook` refuses a
 * request with no session before the body, the model, the sandbox and the
 * limiter), as the page's stream client reads it (`SSEError`, `./sse-client.ts`,
 * read by its name). Only that client's 401 selects it: a 401 from anything the
 * server itself calls (the model service, a data source) is not the reader's
 * session.
 *
 * `consent_required` (R6 W2, #632) is set explicitly by the consent gate
 * (`./sources/consent-gate.ts`), never derived from text: a question this site
 * refused before sending it anywhere, because no consent was in force. The
 * surface turns it into the consent card (W3).
 *
 * `no_sources_on` (R6 W3) is set explicitly by the consent gate too: a
 * consent is in force, but the reader has no source On (every configured
 * source is Off or Ask first), so the question was refused before the model
 * or any source was called. Its copy points to the panel that satisfies it.
 *
 * `no_picks_usable` (S3-B W1, npstorey/civic-ai-tools#318; S10) is set
 * explicitly by the routes from the reader's picks (`./sources/picks.ts`): the
 * question was sent with "Only the ones I pick", and none of its picks could
 * be used (none is configured and not Off, or none is On where the run cannot
 * ask), so it was refused before the model or any source was called.
 *
 * `output_format_not_offered` (OF2, Sprint OF-1, website #810) is set
 * explicitly by the routes from the question's format
 * (`./output-format/registry.ts`): the question named an output format this
 * site does not offer (or offers none, with `SITE_OUTPUT_FORMAT` off), so it
 * was refused before the limiter, the model or any source.
 *
 * `map_format_compare_not_offered` (OF3b, website #810; C3 = A) is set
 * explicitly by the compare route: the question named a map format and asked
 * for the comparison's second panel too, so it was refused before the limiter,
 * the model or any source. Its copy is Compare's reason line in the menu.
 *
 * `not_offered` (R6 W1) is set explicitly by the dispatch, never derived from
 * message text: `SourceNotOfferedError` (`./mcp/registry.ts`) carries it as
 * its `code`, which the first branch of `classifyStreamError` reads. It is a
 * call to a configured data source the run was not offered, refused before
 * anything was sent.
 *
 * `notebook_execution` (#271) is set explicitly by the server — never derived
 * from message-shape matching below — because its reader-facing copy carries
 * a per-failure correlation id and exit code that no static string can hold.
 *
 * `rate_limit` and `model_rate_limited` are two different limiters and are
 * deliberately two kinds (website#30 G0 D6). `rate_limit` is THIS APP's per-day
 * request budget (`src/lib/rate-limit.ts`), which the query routes answer with
 * their own HTTP 429; `model_rate_limited` is the model endpoint refusing this
 * server. Their copy differs because the reader's next move differs: one is
 * "sign in, or come back tomorrow", the other is "this is not about you, try
 * again shortly".
 */
export const STREAM_ERROR_KINDS = [
  'rate_limit',
  'model_rate_limited',
  'model_not_configured',
  'model_auth_rejected',
  'mcp_not_configured',
  'mcp_timeout',
  'mcp_unavailable',
  'connection',
  'notebook_execution',
  'not_offered',
  'consent_required',
  'no_sources_on',
  'no_picks_usable',
  'output_format_not_offered',
  'map_format_compare_not_offered',
  'session_ended',
  'generic',
] as const;

export type StreamErrorKind = (typeof STREAM_ERROR_KINDS)[number];

/** True for a value that is one of the sixteen kinds (an unknown code is not). */
export function isStreamErrorKind(value: unknown): value is StreamErrorKind {
  return typeof value === 'string' && (STREAM_ERROR_KINDS as readonly string[]).includes(value);
}

/** Pull a lowercased message string out of any error-ish input. */
function errorMessageOf(input: unknown): string {
  if (input instanceof Error) return input.message;
  if (typeof input === 'string') return input;
  if (input !== null && typeof input === 'object' && 'message' in input) {
    const m = (input as { message?: unknown }).message;
    if (typeof m === 'string') return m;
  }
  return '';
}

/**
 * Classify an error (an `Error`, an SSEError-like object with `status`, a raw
 * message string, or an SSE `error`-event object) into a `StreamErrorKind`.
 * Order matters: an explicit typed `code` first (server-declared, never
 * guessed from text), then rate-limit (status or text), then the more specific
 * MCP timeout before the broader MCP-unavailable, then generic connection.
 */
export function classifyStreamError(input: unknown): StreamErrorKind {
  if (input !== null && typeof input === 'object' && 'code' in input) {
    const code = (input as { code?: unknown }).code;
    // Any kind, not just the three configuration-refusal codes this branch
    // started with (#154). The server classifies once and carries the kind, so
    // a payload that has one is never re-derived from its own prose — which
    // would silently downgrade the kinds whose reader-facing copy was written
    // for readers rather than for the matchers below.
    if (isStreamErrorKind(code)) return code;
  }
  // S2-B P3R: a pack call not sent because its base's list could not be read
  // is `mcp_unavailable` by its type, whatever the words of the error it wraps
  // (a timed-out read included), so it is never read as a timeout of a call.
  if (input instanceof BaseReadFailedError) return 'mcp_unavailable';
  // An `SSEError` (`./sse-client.ts`) carries a route's JSON refusal body in
  // its `data`: a typed refusal answered as JSON (a 403 `consent_required`, a
  // 503 configuration refusal) is classified by that body's code, exactly as
  // the same refusal sent as a stream event is (R6 W3). Without this branch
  // every typed JSON refusal read `generic` on the client.
  if (input !== null && typeof input === 'object' && 'data' in input) {
    const data = (input as { data?: unknown }).data;
    if (data !== null && typeof data === 'object' && isStreamErrorKind((data as { code?: unknown }).code)) {
      return (data as { code: StreamErrorKind }).code;
    }
  }

  const status =
    input !== null && typeof input === 'object' && 'status' in input
      ? (input as { status?: unknown }).status
      : undefined;
  // website#30 P4 (G0 D6): `rate_limit` here, NOT `model_rate_limited`, and the
  // split is structural rather than a guess. An upstream 429 is an SDK
  // `APIError` thrown server-side, and `classifyModelError` (model-client.ts)
  // classifies it before this function is ever reached — see
  // `reportStreamFailure`. What still arrives here carrying a 429 is this app's
  // OWN limiter answering a request: the query routes reply
  // `{ error: 'Rate limit exceeded', rateLimit }` with HTTP 429, `sse-client.ts`
  // turns that into an `SSEError` with `status: 429`, and the client classifies
  // it here. Two limiters, two paths, two kinds — a reader is told which one
  // stopped them.
  if (status === 429) return 'rate_limit';
  // FIX-1 FX-S2: a run route's own 401, as the page's stream client reads it.
  // Only the client's `SSEError` (`./sse-client.ts`, which names itself so) is
  // read here, by its name: that module is browser-only and this one is not,
  // so it is not imported. A 401 the server met calling anything else is not
  // the reader's session, and keeps the classification below.
  if (input instanceof Error && input.name === 'SSEError' && status === 401) return 'session_ended';

  // --- Fallback: matching the shape of the message text --------------------
  // Secondary by design since #154, never the primary path for a payload that
  // carries a kind — but still load-bearing, not vestigial. It runs for every
  // input with no `code`: an `Error` thrown client-side, an `SSEError` built
  // from a non-2xx JSON body, a raw error handed to `describeToolFailureForLlm`
  // server-side, and — during a rollout — a browser still running the previous
  // bundle, whose narrower code branch recognizes only the three configuration
  // refusals and reads the message for the rest. That client renders calm copy
  // in every case (it is now matching against reader-facing copy, not raw
  // text); two of the eight kinds land on the generic message until it
  // reloads.
  // -------------------------------------------------------------------------
  const m = errorMessageOf(input).toLowerCase();
  if (!m) return 'generic';

  // Also `rate_limit` rather than `model_rate_limited`, for the same reason as
  // the status branch above plus one more: message text cannot tell the two
  // limiters apart. "Rate limit exceeded" is this app's own wording; an
  // upstream 429's wording varies by endpoint and never reaches here anyway,
  // having been classified structurally upstream of this fallback. Guessing
  // `model_rate_limited` from prose would misattribute the app's own limit to
  // the model service in exactly the cases where the reader has no other signal.
  if (m.includes('rate limit') || m.includes('429')) return 'rate_limit';
  // Message-shape fallback for the typed configuration failures, for paths
  // that carry only a message (e.g. a JSON error body rethrown as an Error).
  if (m.includes('no model api key') || m.includes('missing credentials')) return 'model_not_configured';
  if (m.includes('invalid api key') || m.includes('incorrect api key')) return 'model_auth_rejected';
  if (m.includes('socrata_mcp_url')) return 'mcp_not_configured';
  if (m.includes('timed out') || m.includes('timeout') || m.includes('did not respond within')) return 'mcp_timeout';
  if (
    m.includes('unavailable') ||
    m.includes('initialization failed') ||
    m.includes('mcp server') ||
    m.includes('mcp tool') ||
    m.includes('econnrefused') ||
    m.includes('enotfound') ||
    m.includes('fetch failed') ||
    m.includes('502') ||
    m.includes('503') ||
    m.includes('504')
  ) {
    return 'mcp_unavailable';
  }
  if (
    m.includes('failed to connect') ||
    m.includes('no response body') ||
    m.includes('network') ||
    m.includes('connection')
  ) {
    return 'connection';
  }
  return 'generic';
}

const FRIENDLY_STREAM_COPY: Record<StreamErrorKind, string> = {
  // THIS APP's own per-day budget — the reader's own allowance, and the only
  // one of the two limits they can do anything about. RL-1 (C1 = A; UX-2 P6 + P10):
  // one text for every reader, so it asks no sign-in; the reset is its one step.
  rate_limit: 'You have no questions left today, so this question went no further than this site. Ask again after the count resets at midnight UTC.',
  // The MODEL SERVICE's limit, which has nothing to do with the reader's
  // allowance (website#30 G0 D6). Saying so explicitly is the point: without
  // this kind, every upstream limit told a reader they had hit a daily cap they
  // had not hit. No retry time is promised — nothing here knows one, and
  // inventing a number would be false precision (design-principles P3).
  model_rate_limited:
    'The AI provider is limiting how many requests this server can make right now, so this query couldn’t run. This is not your own daily limit — please try again shortly.',
  // The two credential kinds are deliberately operator-actionable (they name
  // the env var): they only appear on self-hosted instances with a broken
  // configuration, where the reader is the person who can fix it (#178).
  // They name `MODEL_API_KEY`, the canonical variable since website#30 P1.
  // `OPENROUTER_API_KEY` still works and is named only where a key demonstrably
  // already exists — telling an operator whose key lives under the prior-era
  // name to check a variable they never set would send them the wrong way.
  model_not_configured:
    'This server has no API key configured for the AI provider, so queries can’t run. If you operate this instance, set MODEL_API_KEY in the server environment and restart.',
  model_auth_rejected:
    'The AI provider rejected this server’s API key, so the query couldn’t run. If you operate this instance, check that the key in MODEL_API_KEY — or in its still-accepted prior-era name OPENROUTER_API_KEY — is valid for the endpoint this instance is configured to call.',
  // Same operator-actionable register as the two credential kinds: this only
  // appears on an instance with no data-source endpoint configured, where the
  // reader is the person who can fix it. There is deliberately no fallback
  // host to route through instead (#258 C4).
  mcp_not_configured:
    'This server has no live data source configured, so queries can’t run. If you operate this instance, set SOCRATA_MCP_URL in the server environment and restart.',
  mcp_timeout:
    'The live data source took too long to respond, so this query couldn’t finish. Try again in a moment, or narrow the question (for example, add a date range).',
  mcp_unavailable:
    'The live data source is temporarily unavailable, so this query couldn’t be completed. Please try again shortly.',
  connection: 'The connection was interrupted before the response finished. Please try again.',
  // True of every failure the kind covers, a sandbox that was never set up included. An event that carries the
  // notebook's own error output gets `NOTEBOOK_STOPPED` below instead (npstorey/civic-ai-tools#399). The reference and
  // any output stand under the sentence as items of their own (`RunError`), from the event's own fields; the exit code
  // is in the server's log line only.
  notebook_execution: 'The notebook could not finish running. Please try again.',
  // R6 W1: a call to a data source the run was not offered. It arises on a
  // replay whose record was not offered that source, and on a run given a
  // selection; on neither did the reader turn anything off, so the copy says
  // only what is true of both. It reports no empty result: nothing was asked.
  not_offered: 'This question did not use that data source, so nothing was sent to it.',
  // R6 W2: the consent gate refused the question before anything was sent,
  // the model service included (design §4.4). The surface shows the consent
  // card in its place (W3); this copy is what a surface without one says.
  consent_required: 'This site asks for your consent before it sends your question anywhere, so nothing has been sent yet.',
  // R6 W3: a consent is in force, and every source is Off or Ask first, so
  // nothing was sent. Data source settings (the Settings overlay) is what
  // turns one On (UX-2 P4b, items 42/50; a link where the surface can carry one).
  // S4 W2b: S90 ("Seen and not carded", item 6, the words W2 uses).
  no_sources_on: 'No data source is enabled, so nothing was sent. Enable a source in Data source settings, then ask again.',
  // S3-B W1 (S10, D9 = A): the reader picked sources for this question and none could be used, so nothing was sent.
  no_picks_usable: 'None of the data sources you picked could be used, so nothing was sent. Pick again, or choose Auto.',
  // OF2 (website #810): the question named an output format this site does not offer, so nothing was sent. Ruled at G0b,
  // W2 = A, styled (seat 7168515476): a stale page is the reader's usual way here, so the copy names the way back, and
  // the two controls it names are set off in typographic quotation marks, as this site's reader prose names a control
  // (`EvidenceIndex.tsx`'s click “Publish”). Every block that shows it renders it as text.
  output_format_not_offered: 'This site does not offer the output format you chose, so nothing was sent. Choose “Auto” under “Output format”, then ask again.',
  // OF3b (website #810; C3 = A, the seat's 7175166118 item 3): a map format asked with the comparison's second panel.
  // The menu's own reason line for Compare, so the menu states what the route enforces.
  map_format_compare_not_offered: MAP_COMPARE_REASON,
  // FIX-1 FX-S2 (Seat ruling 7072824077, S1): a reader whose session ended is asked to sign in again. The run route
  // refused before the body, the model, the sandbox and the limiter, so nothing was sent.
  session_ended: 'You are no longer signed in, so nothing was sent. Sign in again, then ask your question again.',
  generic: 'Something went wrong while running this query. Please try again in a moment.',
};

/**
 * The reader's sentence for a notebook that ran and failed (npstorey/civic-ai-tools#399). Only an error event that
 * carries the notebook's error output shows that it ran (`notebookTracebackForReader`); any other `notebook_execution`
 * failure reads the table's sentence.
 */
export const NOTEBOOK_STOPPED = 'The notebook stopped with an error, so there is no answer.';

/** Map any streaming error into calm, reader-facing copy. Never leaks raw text. */
export function friendlyStreamError(input: unknown): string {
  return FRIENDLY_STREAM_COPY[classifyStreamError(input)];
}

/**
 * Reader-facing copy for a `/api/models` load failure (#283) — covers both a
 * failed fetch/JSON parse and a 200 response whose body doesn't carry a
 * usable `models` array. Both are the same class of failure to the reader
 * (the model list didn't load), so both route through this one message
 * rather than a raw error or a silent render crash.
 *
 * The send/run control is withdrawn rather than the model picker (where one
 * exists) being marked invalid, per docs/design-principles.md Principle 3
 * and its corollary (a list that failed to load is not a bad selection).
 *
 * Cross-cutting per this file's own rule (CLAUDE.md): shared by every surface
 * that needs an offered model id to submit a query and has nothing to
 * substitute when the catalog can't be read — `QueryForm` (#283, website#30
 * P4) and `/explore`'s live-query form (website#30 P7, which found the
 * identical defect: a cached failed fetch poisoning every later click).
 */
export const MODELS_LOAD_ERROR =
  "Couldn't load the list of AI models this site offers, so a query can't be sent right now. Refresh the page to try again.";

/**
 * Server-side: the sanitized `error`-event payload for an already-classified
 * failure. The message is the reader-facing copy and the code is the kind, so
 * the raw error text never leaves the server (#154) while the render side
 * receives the kind as data instead of re-deriving it from prose. The server
 * log gets the classified kind and `errorLogFacts` below — never the raw
 * error, whose message can carry the reader's own question (#503).
 */
export function streamErrorPayload(kind: StreamErrorKind): { message: string; code: StreamErrorCode } {
  return { message: FRIENDLY_STREAM_COPY[kind], code: kind };
}

/**
 * The error event's `message` for a notebook execution failure (#271): the
 * exit code (plain, non-sensitive) and a correlation id that ties a report
 * back to the server log line. This site's own page does not show it: a
 * reader gets one of the two sentences above, with the reference and any
 * traceback under it (npstorey/civic-ai-tools#399). It is for a client that
 * reads the stream itself.
 *
 * Deliberately takes only these two typed, non-sensitive values as
 * parameters — never a free-text message or the stderr itself — so the copy
 * can never carry raw infrastructure text by construction, not just by
 * convention.
 *
 * WHERE THE TRACEBACK GOES (#516, the 2026-09-21 ruling, which replaces #271's
 * "the stderr tail is not for the reader"): a notebook's own traceback belongs
 * to the reader. It travels in a field of its own, `traceback`, built by
 * `notebookTracebackForReader` below, never in this message; and it is not
 * logged (#503) and not in the signed record. Setup failures, and every
 * failure under `EXECUTOR_DRIVER=lambda` (G0-9), get this message alone.
 */
export function notebookExecutionErrorMessage(
  exitCode: number | undefined,
  correlationId: string,
): string {
  const exit = typeof exitCode === 'number' ? exitCode : 'n/a';
  return `Notebook execution failed (exit ${exit}). Reference: ${correlationId}. Try again, or include this reference if you report the problem.`;
}

// --- WHAT A SERVER LOG LINE MAY SAY ABOUT A FAILURE (#503) --------------------

/**
 * The class of a thrown value: stable in the shipped artifact, and not
 * widenable by whatever threw (#503).
 *
 * ONE IMPLEMENTATION. This bound was written twice during #503 P1 — as
 * `errorClassOf` in `src/app/api/query-notebook/route.ts` and inside
 * `failureFacts` in `src/lib/openrouter-streaming.ts` — and phase WF moved it
 * here, per this file's rule for cross-cutting formatters, so every server log
 * line that reports a failure uses the same bound. `errorLogFacts` below is
 * the record built from it; `src/lib/errors-out-of-logs.test.ts` holds every
 * server-side `console` call to it.
 *
 * MEASURED, not assumed. This read `err.constructor.name` until the server
 * build was inspected. Turbopack emits this app's error classes as ANONYMOUS
 * class expressions in a position where no name is inferred — the built server
 * bundle carries `["NotebookExecutionError",0,class extends Error{…}]`, and
 * dozens of `class a extends Error` beside it — so `constructor.name` is the
 * EMPTY STRING in production, and `?? 'Error'` never fires because `''` is not
 * nullish. `constructor.name` is unforgeable and, here, unusable.
 *
 * `err.name` is the exact inverse. It is a string LITERAL assigned in the
 * constructor, so it survives bundling untouched; and it is an ordinary
 * writable property, so a throw site can put a reader's question in it. Only
 * one of the two is stable, and only the other is safe, so the name is read
 * and then ADMITTED BY SHAPE: one alphanumeric token, at most 63 characters,
 * that names the concept it reports. Anything else collapses to `Error`.
 *
 * That is a pattern, not a list of the classes this codebase happens to
 * declare — a hand-picked list is the defect shape, not the fix (#363). All
 * nine error classes declared in `src/` assign such a literal, so all nine
 * survive the bundler and reach the log; a third-party error that assigns none
 * reports `Error`, which is what `Error.prototype.name` says and is true.
 *
 * WHAT IS STILL ADMITTED, stated rather than implied: a throw site that
 * deliberately encodes content as a single alphanumeric token containing
 * `Error` can put up to 63 such characters here. A question cannot take that
 * shape — it has spaces — and nothing in this codebase writes `name` from
 * data. That residual is the price of reading the only field the bundler
 * preserves. THE COST, likewise: the model SDK and the ORM set no `name` on
 * their error classes, so a refused model call and a failed query both report
 * `Error` here, not `BadRequestError` or `DrizzleQueryError`.
 */
const CLASS_NAME_SHAPE = /^[A-Za-z][A-Za-z0-9]{0,62}$/;

export function errorClassOf(err: unknown): string {
  // Not an Error at all: `typeof` is the class-shaped fact, and its vocabulary
  // is closed by the language.
  if (!(err instanceof Error)) return err === null ? 'null' : typeof err;
  const name: unknown = err.name;
  return typeof name === 'string' && CLASS_NAME_SHAPE.test(name) && name.includes('Error')
    ? name
    : 'Error';
}

/** What a server log line may carry about a failure: bounded facts, no text a remote party or a reader wrote. */
export interface ErrorLogFacts {
  /** `errorClassOf` — a bounded class token, or the `typeof` of a non-Error throw. */
  errorClass: string;
  /** An HTTP status the error carries as a NUMBER (the model SDK's `APIError` does). */
  status?: number;
  /**
   * A database failure's SQLSTATE (`23505` for a unique violation), read from
   * the error or from its `cause`, and only when it has a SQLSTATE's shape.
   */
  code?: string;
}

/**
 * A SQLSTATE's shape: five characters, digits and capital letters. Postgres
 * reports every error with one, and both drivers put it in `code`.
 */
const SQLSTATE_SHAPE = /^[0-9A-Z]{5}$/;

function sqlstateOf(err: unknown): string | undefined {
  if (err === null || typeof err !== 'object') return undefined;
  // The error itself first (a driver's own error), then its `cause` (the
  // ORM's `DrizzleQueryError` keeps the driver's error there). One level: the
  // ORM wraps once, and a chain below that is not a database's report.
  const cause: unknown = (err as { cause?: unknown }).cause;
  for (const carrier of [err, cause]) {
    if (carrier === null || typeof carrier !== 'object') continue;
    const code: unknown = (carrier as { code?: unknown }).code;
    if (typeof code === 'string' && SQLSTATE_SHAPE.test(code)) return code;
  }
  return undefined;
}

/**
 * The operator facts of a failure, and nothing else (#503).
 *
 * NO SERVER LOG LINE CARRIES AN ERROR'S MESSAGE OR A WHOLE ERROR OBJECT. Both
 * carry text the app did not write. Measured against the installed libraries:
 *
 *   - the model SDK puts an endpoint's refusal body in the error's `message`,
 *     and a refusal routinely echoes the prompt back;
 *   - the ORM (`drizzle-orm`, both drivers, through `queryWithCache`) wraps
 *     ANY query failure as `Failed query: <sql>\nparams: <every bound param>`,
 *     so a failed insert logs the whole row — a reader's question, a record's
 *     title, a device authorization's codes;
 *   - `JSON.parse` quotes the text it could not parse, so a malformed request
 *     body or a source's malformed answer is quoted back in the `message`.
 *
 * A whole error object is worse than its `message`: `console` renders the
 * message, the stack (which opens with the message) and every `cause` below
 * it. So a site logs this record instead — the error's bounded class; when
 * the error carries one as a number, its HTTP status; and when a database
 * failure carries one, its SQLSTATE code. A number, a bounded class token and
 * a five-character code cannot carry a sentence.
 *
 * `status` is read only as a `number`; a string there is dropped rather than
 * shaped, so no text a remote party chose can arrive through it.
 *
 * `code` is the one string this record carries, and it is ADMITTED BY SHAPE:
 * a SQLSTATE, five characters of digits and capital letters (#516 P4). It is
 * read from the error or from its `cause`, because the ORM's wrapper — whose
 * message is the one quoted above — keeps the driver's error as its `cause`,
 * and the driver's error is where both drivers put the code. Only `code` is
 * read off that cause: its `message`, `detail` (a unique violation's detail
 * quotes the duplicate value) and every other field stay off the line. Any
 * `code` without that shape — `ENOENT`, a sentence, a number — is dropped
 * rather than trimmed. WHAT IS STILL ADMITTED, stated: five characters a
 * remote party chose, if it chose ones of that shape; and a runtime code that
 * happens to have it (`EPIPE`), which is a closed code, not a database's.
 * Five capitals and digits cannot carry a sentence.
 */
export function errorLogFacts(err: unknown): ErrorLogFacts {
  const status = err !== null && typeof err === 'object'
    ? (err as { status?: unknown }).status
    : undefined;
  const code = sqlstateOf(err);
  return {
    errorClass: errorClassOf(err),
    ...(typeof status === 'number' ? { status } : {}),
    ...(code !== undefined ? { code } : {}),
  };
}

// --- A NOTEBOOK'S OWN FAILURE: THE READER'S DETAIL, THE LOG'S STRUCTURE (#516) ---

/**
 * What the two functions below read off a `NotebookExecutionError`
 * (`src/lib/sandbox/driver.ts`), stated structurally so this module, which the
 * client also loads, imports nothing from the sandbox. `notebookFailure` is
 * the marker `nbconvertFailed` alone sets: present, the stderr is the
 * notebook's own traceback; absent, it is a setup failure's.
 */
export interface NotebookFailureLike {
  stderr?: string;
  notebookFailure?: { path: 'session' | 'one-shot' };
}

const NOTEBOOK_SOCRATA_TOKEN = 'SOCRATA_APP_TOKEN';
const NOTEBOOK_DC_API_KEY = 'DC_API_KEY';
/**
 * The two credentials the app puts into a notebook's environment
 * (`buildNotebookEnv`, `src/lib/sandbox/execute.ts`). Their values are removed
 * from the traceback before the reader is shown it, and from every notebook
 * output this instance streams or packages. Held equal to the lambda
 * driver's `FUNCTION_HELD_VARIABLES` by a test, which `lambda.test.ts` holds
 * equal to the names `buildNotebookEnv` supplies.
 */
export const NOTEBOOK_CREDENTIAL_VARIABLES = [NOTEBOOK_SOCRATA_TOKEN, NOTEBOOK_DC_API_KEY] as const;

/** The most of a traceback the reader is sent, in characters; the tail is kept, where the exception is. */
export const NOTEBOOK_TRACEBACK_MAX_CHARS = 8000;

/** The line nbconvert's own exception starts on: everything above it is nbconvert's frames, not the notebook's. */
const NBCLIENT_EXCEPTION_LINE = /^nbclient\.exceptions\./m;

/**
 * Terminal colour codes, carriage returns and other control characters, which
 * IPython writes into every traceback and a `<pre>` would show as noise.
 */
function withoutTerminalCodes(text: string): string {
  return text
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
}

/**
 * The forms `withoutCredentials` removes, each with the variable it belongs
 * to: for each credential set in `env`, its raw value, its URL-encoded form
 * and its JSON-escaped form, longest first. The function's twin,
 * `credential_forms` in `docker/executor/lambda/handler.py`, is held to the
 * same list by shared vectors (`docker/executor/lambda/credential_forms.json`).
 */
export function notebookCredentialForms(env: Record<string, string | undefined>): Array<[string, string]> {
  const forms: Array<[string, string]> = [];
  for (const [name, value] of [
    [NOTEBOOK_SOCRATA_TOKEN, env[NOTEBOOK_SOCRATA_TOKEN]],
    [NOTEBOOK_DC_API_KEY, env[NOTEBOOK_DC_API_KEY]],
  ] as const) {
    if (!value) continue;
    for (const form of new Set([value, encodeURIComponent(value), JSON.stringify(value).slice(1, -1)])) {
      forms.push([form, name]);
    }
  }
  forms.sort((a, b) => b[0].length - a[0].length);
  return forms;
}

/** Each form, in the order given, replaced by the text paired with it. */
function replaceForms(text: string, replacements: ReadonlyArray<readonly [string, string]>): string {
  let out = text;
  for (const [form, replacement] of replacements) out = out.split(form).join(replacement);
  return out;
}

/** The credential forms, each paired with the marker that names its variable. */
function credentialMarkers(forms: ReadonlyArray<[string, string]>): Array<[string, string]> {
  return forms.map(([form, name]) => [form, `[${name} removed]`]);
}

function removeForms(text: string, forms: ReadonlyArray<[string, string]>): string {
  return replaceForms(text, credentialMarkers(forms));
}

/**
 * Every value of the two notebook credentials, removed BY VALUE: the raw
 * value, its URL-encoded form and its JSON-escaped form, longest first, each
 * replaced by a marker that names the variable and never the value. Read from
 * the app's own environment, which is where `buildNotebookEnv` took them from
 * on the session path. The one removal: the traceback, the `notebook` event
 * and the publish route all reach it.
 */
export function withoutCredentials(text: string, env: Record<string, string | undefined>): string {
  return removeForms(text, notebookCredentialForms(env));
}

/**
 * A NOTEBOOK OUTPUT NEVER CARRIES THE VALUE OF A NOTEBOOK CREDENTIAL (#516).
 * `withoutCredentials` over every key and every string of a JSON value — a
 * notebook — at any depth, so it reaches every output kind (stream text,
 * `execute_result` and `display_data` payloads, an error's `evalue` and
 * `traceback`) and anything else the notebook carries. Arrays, objects, key
 * order and every other value are kept as they are. With neither credential
 * set in `env` the value itself is returned.
 *
 * Called where a notebook enters this instance's output: by the notebook
 * route on the executed notebook, before the provenance stamp reads its
 * outputs and before the validator sees it, and by the publish route on the
 * submitted notebook extension, before the package is built. Under
 * `EXECUTOR_DRIVER=lambda` the function holds the values and its handler
 * removes them the same way.
 */
export function withoutCredentialsIn<T>(value: T, env: Record<string, string | undefined>): T {
  return replacingFormsIn(value, credentialMarkers(notebookCredentialForms(env)));
}

/**
 * The walk `withoutCredentialsIn` makes, for any list of forms: every key and
 * every string of a JSON value, at any depth, with each form replaced, in the
 * order given, by the text paired with it. Arrays, objects, key order and
 * every other value are kept as they are; a parsed `__proto__` key stays a
 * key. With no forms the value itself is returned. The publish route also
 * walks the sources of a submitted notebook's markdown cells with it under
 * hash-only visibility, where the forms are the question's (#516 P10); the
 * caller decides what is walked.
 */
export function replacingFormsIn<T>(value: T, replacements: ReadonlyArray<readonly [string, string]>): T {
  if (replacements.length === 0) return value;
  const walk = (node: unknown): unknown => {
    if (typeof node === 'string') return replaceForms(node, replacements);
    if (Array.isArray(node)) return node.map(walk);
    if (node !== null && typeof node === 'object') {
      const out: Record<string, unknown> = {};
      for (const [key, item] of Object.entries(node)) {
        // defineProperty, not assignment: a parsed `__proto__` key stays a key.
        Object.defineProperty(out, replaceForms(key, replacements), {
          value: walk(item), enumerable: true, writable: true, configurable: true,
        });
      }
      return out;
    }
    return node;
  };
  return walk(value) as T;
}

/**
 * The traceback the reader is shown, or undefined when there is none to show
 * (#516, the 2026-09-21 ruling).
 *
 *   - THE MARKER. Only a notebook's own failure (`notebookFailure`, set by
 *     `nbconvertFailed` alone) has a traceback for the reader. A setup failure
 *     — pip install, the container run, write or kill — also carries stderr,
 *     and gets the message alone, as before.
 *   - THE ONE-SHOT PATH (G0-9). Under `EXECUTOR_DRIVER=lambda` the function
 *     adds the two credentials from its own environment, so the app does not
 *     hold the values it would have to remove. No traceback is sent there
 *     until the function removes them itself (#624).
 *   - THE CREDENTIALS, removed by value (`withoutCredentials`) before anything
 *     else is done to the text.
 *   - THE BOUND. nbconvert's own frames above its exception line are dropped,
 *     and the rest is cut to its last `NOTEBOOK_TRACEBACK_MAX_CHARS`
 *     characters, after the credentials are removed, so a cut can never leave
 *     part of a value behind.
 *
 * The result goes on the wire only. No log line carries it (#503), and a
 * failed run emits no `publish_inputs`, so no signed record does.
 */
export function notebookTracebackForReader(
  err: NotebookFailureLike,
  env: Record<string, string | undefined>,
): string | undefined {
  if (err.notebookFailure === undefined) return undefined;
  if (err.notebookFailure.path === 'one-shot') return undefined;
  if (typeof err.stderr !== 'string') return undefined;
  let text = withoutCredentials(withoutTerminalCodes(err.stderr), env);
  const start = text.search(NBCLIENT_EXCEPTION_LINE);
  if (start > 0) text = text.slice(start);
  text = text.trim();
  if (text === '') return undefined;
  if (text.length > NOTEBOOK_TRACEBACK_MAX_CHARS) {
    const dropped = text.length - NOTEBOOK_TRACEBACK_MAX_CHARS;
    text = `[${dropped} earlier characters not shown]\n${text.slice(-NOTEBOOK_TRACEBACK_MAX_CHARS)}`;
  }
  return text;
}

/** What the notebook route's failure line may add about the run's structure (#516). */
export interface NotebookFailureFacts {
  /** The Python exception's class: an identifier of at most 63 characters, or absent. */
  pythonErrorClass?: string;
  /** The failing cell's execution count, `In[n]`, when the traceback names one. */
  cellExecutionCount?: number;
  /** The stderr's size in UTF-8 bytes. */
  stderrBytes?: number;
}

/**
 * A Python class name as this line admits one: an identifier, at most 63
 * characters. Not `errorClassOf`'s shape, which also requires `Error` in the
 * name: that would report `Exception`, `StopIteration`, `KeyboardInterrupt`
 * and `SystemExit` as nothing. A dotted name fails the shape and is left out.
 */
const PYTHON_CLASS_SHAPE = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
/** IPython's traceback header, `ValueError   Traceback (most recent call last)`, under its rule of dashes. */
const IPYTHON_HEADER = /^(\S+?)\s*Traceback \(most recent call last\)$/;
const IPYTHON_RULE = /^-{20,}$/;
const IPYTHON_CELL = /^Cell In\[(\d{1,9})\]/;
const NBCLIENT_CLASS = /^nbclient\.exceptions\.([A-Za-z_][A-Za-z0-9_]*):/;

/**
 * The structure of a notebook failure, for its log line, and nothing a cell or
 * a reader wrote (#516; the bound `src/lib/errors-out-of-logs.test.ts` holds
 * every log line to, beside `errorLogFacts`).
 *
 * MEASURED against nbconvert in the executor image: its stderr ends with
 * nbclient's exception line, the failing cell's source, the cell's own stderr,
 * then IPython's traceback, whose header names the exception class and whose
 * next line names the cell (`Cell In[2], line 4`). The class is read from the
 * LAST such header (a chained exception prints its cause first), and only
 * from a header under IPython's rule of dashes. When there is no header — a
 * cell timeout, a dead kernel — the class is nbclient's own exception
 * (`CellTimeoutError`). The candidate is admitted by `PYTHON_CLASS_SHAPE` or
 * dropped, and the text is read after the credentials are removed.
 *
 * WHAT IS STILL ADMITTED, stated rather than implied: a cell can define an
 * exception class of any identifier name, and an exception's message can be
 * written to look like a header under a rule. Either way what reaches the
 * line is one identifier of at most 63 characters, the residual
 * `errorClassOf` states for `err.name`. A count is a number and the size is a
 * number. Under `lambda` the app does not hold the credentials, so there the
 * text is read without them removed; a credential reaches the line only if it
 * is shaped like an identifier and sits in a header's place.
 */
export function notebookFailureFacts(
  err: NotebookFailureLike,
  env: Record<string, string | undefined>,
): NotebookFailureFacts {
  if (typeof err.stderr !== 'string') return {};
  const stderrBytes = new TextEncoder().encode(err.stderr).length;
  if (err.notebookFailure === undefined) return { stderrBytes };
  const text = withoutCredentials(withoutTerminalCodes(err.stderr), env);
  const start = text.search(NBCLIENT_EXCEPTION_LINE);
  if (start === -1) return { stderrBytes };
  const lines = text.slice(start).split('\n');
  let candidate = NBCLIENT_CLASS.exec(lines[0])?.[1];
  let cellExecutionCount: number | undefined;
  for (let i = 1; i < lines.length; i++) {
    const header = IPYTHON_HEADER.exec(lines[i]);
    if (!header || !IPYTHON_RULE.test(lines[i - 1])) continue;
    candidate = header[1];
    const cell = IPYTHON_CELL.exec(lines[i + 1] ?? '');
    cellExecutionCount = cell ? Number(cell[1]) : undefined;
  }
  return {
    ...(candidate !== undefined && PYTHON_CLASS_SHAPE.test(candidate) ? { pythonErrorClass: candidate } : {}),
    ...(cellExecutionCount !== undefined ? { cellExecutionCount } : {}),
    stderrBytes,
  };
}

/**
 * The anti-fabrication guard every model-facing tool-failure string opens with
 * (#154): the model must not invent values to fill the gap.
 */
const TOOL_FAILURE_PREAMBLE =
  'This data request returned no data. Do not estimate, guess, or fabricate any values to fill the gap.';

/**
 * What the model is told when a data source REFUSED a call (Wave N11 ruling
 * R6, the owner's, 2026-09-11): the source answered with the failure — a
 * JSON-RPC `error`, or a result carrying `isError: true` — and it classifies
 * as nothing more specific. One fixed string, joined from constants once at
 * load: no word of the source's message, no tool name, nothing from the call.
 *
 * It replaces "The request could not be completed. Suggest trying again." for
 * exactly the case where that was false: a request the source refused as made
 * is refused again. Forwarding the source's own words instead was ruled out —
 * the model echoes into an answer that gets signed, and a refusal that names
 * missing configuration would set it naming portals itself.
 * `src/lib/mcp/refused-call-copy.test.ts` drives both shapes through the real
 * client and loop and holds this string to the ruling's riders.
 */
export const SOURCE_REFUSAL_FOR_LLM =
  TOOL_FAILURE_PREAMBLE +
  ' The data source received this request and refused it as it was made. Do not send the same request again unchanged.' +
  ' If a differently formed request could answer the question, make that request instead; if none could, tell the user' +
  ' in plain language that the live data could not be retrieved, and do not include any raw error text, status codes,' +
  ' server names, or system details.';

/**
 * What the model is told when the dispatch refused a call to a data source
 * the run was not offered (R6 W1). Fixed: it names no tool and no source, and
 * holds no word of any error.
 */
export const NOT_OFFERED_FOR_LLM =
  'That data source was not used for this question, so this request was not sent to it. Do not call its tools again,' +
  ' and do not estimate, guess, or fabricate any values in place of what it would have returned.' +
  ' Answer from the data sources whose tools you were given. If they cannot answer the question, tell the user in plain' +
  ' language that this question did not use this data source, and do not include any raw error text, status codes,' +
  ' server names, or system details.';

/**
 * What the model is told when the dispatch refused a call to a tool of a
 * source the in-loop run lists in its directory but has not loaded (#644 W1).
 * The refusal is R6's `not_offered` and the reader's copy is R6's; only this
 * text differs, because R6's ("do not call its tools again") is wrong for a
 * source the model can still load. Fixed: it names `load_source` and no tool,
 * no source and no word of any error.
 */
export const NOT_LOADED_FOR_LLM =
  'That data source is not loaded, so this request was not sent to it. To use its tools, first call load_source with its' +
  ' alias from the directory; its tools are added for the turn after that. Do not estimate, guess, or fabricate any values' +
  ' in place of what it would have returned, and do not include any raw error text, status codes, server names, or system' +
  ' details in your answer.';

/** Whether a `not_offered` refusal is for a listed source that is not loaded:
 *  the marker `SourceNotLoadedError` (`./mcp/routing-mode.ts`) carries, read
 *  by structure, never by words. */
function isSourceNotLoaded(input: unknown): boolean {
  return input !== null && typeof input === 'object' && (input as { sourceNotLoaded?: unknown }).sourceNotLoaded === true;
}

/**
 * What the model is told when the loop core refused a call because it named a
 * portal other than the one Socrata portal a locked instance serves (#436, ruling D7). The
 * call was never sent. The locked portal is this instance's own configuration,
 * already named in the system prompt, so naming it here tells the model where
 * a request CAN go; the portal the call asked for is not repeated. No retry
 * wording: the same request would be refused the same way.
 */
export function portalLockRefusalForLlm(lockedPortal: string): string {
  return (
    `${TOOL_FAILURE_PREAMBLE} This instance queries one Socrata portal only, ${lockedPortal}, and this request named a different portal, so it was not sent.` +
    ` Do not request any other Socrata portal. If the question can be answered from ${lockedPortal}, or from another data source you have tools for, make that request instead;` +
    ` if it cannot, tell the user in plain language that this instance's Socrata data covers ${lockedPortal} only, and do not include any raw error text, status codes, server names, or system details.`
  );
}

/**
 * What the model is told when the loop core refused a pack's call because it
 * did not match the pack's fixed portal and dataset (S2-B, R9a as the owner
 * ruled it; npstorey/civic-ai-tools#309): the twin of
 * `portalLockRefusalForLlm`. The call was never sent. {source} is the site's
 * reader name for the pack, and the portal and dataset are the values its tool
 * schemas fix (`./mcp/pack-filter.ts`); the values the call asked for are not
 * repeated. "Did not match" holds for every refusal the check makes, a `fetch`
 * identifier included. A pack that fixes a portal only gets the portal-only
 * words. No retry wording.
 */
export function packFilterRefusalForLlm(filter: Pick<PackFilter, 'source' | 'portal' | 'datasetId'>): string {
  const { source, portal, datasetId } = filter;
  if (datasetId !== undefined) {
    return (
      `${TOOL_FAILURE_PREAMBLE} This tool belongs to ${source}, which reads one dataset only, ${datasetId} on ${portal}. This request did not match that portal and dataset, so it was not sent.` +
      ` Do not ask ${source}'s tools for any other portal or dataset. If the question can be answered from that dataset, or from another data source you have tools for, make that request instead;` +
      ` if it cannot, tell the user in plain language that ${source} covers that one dataset only, and do not include any raw error text, status codes, server names, or system details.`
    );
  }
  return (
    `${TOOL_FAILURE_PREAMBLE} This tool belongs to ${source}, which reads one portal only, ${portal}. This request did not match that portal, so it was not sent.` +
    ` Do not ask ${source}'s tools for any other portal. If the question can be answered from that portal, or from another data source you have tools for, make that request instead;` +
    ` if it cannot, tell the user in plain language that ${source} covers that one portal only, and do not include any raw error text, status codes, server names, or system details.`
  );
}

/**
 * What the model is told when the loop core did not send a CKAN pack's
 * `ckan_datastore_search_sql` call because its `sql` is not one statement
 * beginning with SELECT or WITH
 * statement (CKAN-1 P3, D3 = A): the statement's twin of
 * `packFilterRefusalForLlm`, recognised by its own type so the model is not told
 * a portal was wrong when a statement was. The rule is the tool's own `sql`
 * description's, word for word, and `isOneSelectOrWithStatement` (`./mcp/pack-filter.ts`)
 * enforces it. The call was never sent.
 */
export function sqlStatementRefusalForLlm(filter: Pick<PackFilter, 'source'>): string {
  const { source } = filter;
  return (
    `${TOOL_FAILURE_PREAMBLE} This tool belongs to ${source}, which sends one statement only: it begins, after any whitespace and SQL comments, with SELECT or WITH, and no second statement follows a semicolon outside a quoted literal. This request's sql was not one such statement, so it was not sent.` +
    ` If the question can be answered by one SELECT or WITH statement, make the request again with that statement;` +
    ` if it cannot, tell the user in plain language that the query could not be run, and do not include any raw error text, status codes, server names, or system details.`
  );
}

/**
 * What the model is told when a call's source is not configured on this
 * instance (website #539; CKAN-1 P3, A18): the dispatch refused it before any
 * request because the variable that configures the source is not set
 * (`routeToolCall`, `./mcp/registry.ts`, which carries the variable on the
 * error). It names the variable, so the model is not told that no data can be
 * retrieved at all: other sources may answer. Socrata's variable keeps the
 * no-primary-source text (`describeToolFailureForLlm`), since a run with no
 * Socrata is refused up front and this is only its backstop.
 */
export function sourceNotConfiguredForLlm(variable: string): string {
  return (
    `${TOOL_FAILURE_PREAMBLE} This source is not configured on this instance: the setting that configures it, ${variable}, is not set, so this request was not sent.` +
    ` Do not call this source's tools again for this question. If the question can be answered from another data source you have tools for, make that request instead;` +
    ` if it cannot, tell the user in plain language that this data source is not set up on the site that ran this question, and do not include any raw error text, setting names, status codes, server names, or system details.`
  );
}

/** The variable a not-configured refusal names, read by its field (`McpConfigurationError.variable`), never its words. */
function unconfiguredVariableOf(input: unknown): string | undefined {
  const variable = input !== null && typeof input === 'object' ? (input as { variable?: unknown }).variable : undefined;
  return typeof variable === 'string' && variable !== '' ? variable : undefined;
}

/** The required source's variable: its absence keeps the no-primary-source text. */
const PRIMARY_SOURCE_VARIABLE = 'SOCRATA_MCP_URL';

/**
 * What the model is told when the loop core did not send a pack's call because
 * the server its requests go through did not match what the pack was written
 * for (S2-B P3R, the base check; the owner's D3 in R2, OA-790): the twin of
 * `packFilterRefusalForLlm`. The call was never sent. {source} is the site's
 * reader name for the pack. No retry wording, and no value of the call.
 */
export function baseChangedRefusalForLlm(filter: Pick<PackFilter, 'source'>): string {
  const { source } = filter;
  return (
    `${TOOL_FAILURE_PREAMBLE} This tool belongs to ${source}. The server that ${source}'s requests go through does not match what ${source} was written for, so this request was not sent.` +
    ` Do not call ${source}'s tools again for this question. If the question can be answered from another data source you have tools for, make that request instead;` +
    ` if it cannot, tell the user in plain language that ${source} could not be used for this question, and do not include any raw error text, status codes, server names, or system details.`
  );
}

/**
 * What the model is told when a hosted source has stopped sending (website
 * #927), for the call its data service refused and for every call after it
 * alike. {source} is the site's reader name for the source.
 */
export function sourceStoppedForLlm(source: string): string {
  return (
    `${TOOL_FAILURE_PREAMBLE} ${source} is unavailable right now. Do not call ${source}'s tools again for this question.` +
    ` If another data source you have tools for can answer the question, make that request instead.` +
    ` Either way, tell the user in plain language that ${source} is unavailable right now and that its figures could not be checked, and do not include any raw error text, status codes, server names, or system details.`
  );
}

/**
 * What the model is told when dispatch refused a bare tool name that two or
 * more offered sources have (#599 W3; D6's dispatch rule). The call was never
 * sent. The candidates are names from this app's own dispatch map, every one a
 * tool the model was offered, so naming them tells the model how to make the
 * call it meant; no source's words are in it. No retry wording for the bare
 * name: it would be refused the same way.
 */
export function ambiguousToolNameForLlm(calledName: string, candidates: readonly string[]): string {
  return (
    `${TOOL_FAILURE_PREAMBLE} The tool name "${calledName}" belongs to more than one data source, so this request was not sent.` +
    ` Call the tool again by its full name, which says which source you mean: ${candidates.map((c) => `"${c}"`).join(' or ')}.` +
    ` If none of them can answer the question, tell the user in plain language that the live data could not be retrieved, and do not include any raw error text, status codes, server names, or system details.`
  );
}

/**
 * Server-side: the neutral text fed back to the model when an MCP tool call
 * fails, in place of the raw `Error executing tool: <message>` string. It (1)
 * preserves the anti-hallucination guard (the model must not invent values to
 * fill the gap), and (2) instructs the model to tell the user plainly that the
 * live data couldn't be retrieved, without echoing raw error text, status
 * codes, or server names into the answer.
 *
 * A failure the data source answered with that classifies as nothing more
 * specific gets `SOURCE_REFUSAL_FOR_LLM` (R6); whether the source answered is
 * read off the error's structure (`isSourceRefusal`), never its words. A
 * failure that happened on this side — arguments that never parsed, a body that
 * never parsed, a thrown error — was refused by no one, and keeps the copy it had.
 */
export function describeToolFailureForLlm(_toolName: string, input: unknown): string {
  const tellUser = (detail: string) =>
    `${TOOL_FAILURE_PREAMBLE} ${detail} In your answer, briefly tell the user in plain language that the live data could not be retrieved, and do not include any raw error text, status codes, server names, or system details.`;

  // Recognised by TYPE, before any classification: the loop core refused this
  // call itself (#436, ruling D7) and nothing was sent, so no source answered
  // and "try again" would only repeat it.
  if (input instanceof PortalLockedCallError) return portalLockRefusalForLlm(input.lockedPortal);
  // The pack's twin (S2-B W3): refused by the loop core before anything was
  // sent; recognised by type, as the lock's is.
  if (input instanceof PackFilterRefusedError) return packFilterRefusalForLlm(input.filter);
  // The statement's twin (CKAN-1 P3, D3 = A): refused before anything was sent, recognised by its own type.
  if (input instanceof SqlStatementRefusedError) return sqlStatementRefusalForLlm(input.filter);
  // The base check's refusal (S2-B P3R): not sent, recognised by type.
  if (input instanceof BaseChangedError) return baseChangedRefusalForLlm(input.filter);
  // A hosted source that has stopped sending (website #927), recognised by type.
  if (input instanceof SourceStoppedError) return sourceStoppedForLlm(input.source);
  // Dispatch refused a bare name two offered sources share (#599 W3, D6),
  // before anything was sent. Recognised by its marker, not its words.
  const ambiguous = ambiguousToolNameOf(input);
  if (ambiguous) return ambiguousToolNameForLlm(ambiguous.calledName, ambiguous.candidates);

  switch (classifyStreamError(input)) {
    case 'mcp_timeout':
      return tellUser(
        'The live data source did not respond in time and the request timed out. Suggest trying again or narrowing the query (for example, adding a date range).',
      );
    case 'mcp_unavailable':
      return tellUser('The live data source is temporarily unavailable. Suggest trying again shortly.');
    case 'mcp_not_configured': {
      // One source this instance does not configure, named by its variable
      // (website #539): the model is told that source is not set up here,
      // not that no data can be retrieved at all.
      const variable = unconfiguredVariableOf(input);
      if (variable !== undefined && variable !== PRIMARY_SOURCE_VARIABLE) return sourceNotConfiguredForLlm(variable);
      // Backstop only: the routes refuse up front when no data source is
      // configured (#258 C4), but if a tool call still fires the model must
      // relay honest absence, not raw configuration detail.
      return tellUser(
        'This server has no live data source configured, so no data can be retrieved. Suggest contacting whoever operates this instance.',
      );
    }
    case 'not_offered':
      // R6 W1: the dispatch refused a call to a data source this run was not
      // offered, before anything was sent. Its own copy, not the preamble's
      // "returned no data" and not the branch above's "no data can be
      // retrieved": the other sources the run was given can still answer.
      // R8 W1: a source the in-loop run lists but has not loaded can still be
      // loaded, so its text says so and names `load_source`.
      return isSourceNotLoaded(input) ? NOT_LOADED_FOR_LLM : NOT_OFFERED_FOR_LLM;
    default:
      return isSourceRefusal(input)
        ? SOURCE_REFUSAL_FOR_LLM
        : tellUser('The request could not be completed. Suggest trying again.');
  }
}

/**
 * The operation type a reader-facing formatter switches on: the one the loop
 * recorded when the record carries it, else the loop's own derivation from
 * the recorded name and arguments (`deriveOperationType` — the single
 * derivation, not a second one), else nothing. A call with no name and no
 * `args.type` has no operation type; the formatters say so.
 */
function resolveOperationType(tool: { name?: string; args: Record<string, unknown>; operationType?: string }): string | undefined {
  if (tool.operationType) return tool.operationType;
  if (tool.name) return deriveOperationType(tool.name, tool.args);
  return undefined;
}

/** What a search-typed call searches, in user language (`searchSubject`). */
export interface SearchSubject {
  /** What one hit is: `dataset`. */
  singular: string;
  plural: string;
  /** Where the search runs, for the progress line: `the catalog`. */
  within: string;
  /** The breadcrumb for a search that carried no query. */
  crumb: string;
}

const DATASET_SEARCH: SearchSubject = { singular: 'dataset', plural: 'datasets', within: 'the catalog', crumb: 'Search catalog' };
const INDICATOR_SEARCH: SearchSubject = {
  singular: 'statistical indicator',
  plural: 'statistical indicators',
  within: 'the catalog',
  crumb: 'Search catalog',
};

/**
 * Sources whose search finds something other than datasets, by source id
 * (#617 P4, b2). NYC Charter, Laws and Rules' `search` finds sections of the
 * NYC Charter, the Administrative Code and the Rules of the City of New York.
 */
const SEARCH_SUBJECT_BY_SOURCE: Readonly<Record<string, SearchSubject>> = {
  'nyc-charter': {
    singular: 'section of law',
    plural: 'sections of law',
    within: "the City's Charter, Administrative Code and Rules",
    crumb: 'Search sections of law',
  },
  // NYS Open Legislation's `search` (R8 W3) finds bills, laws and the other
  // records the State Senate's Open Legislation service holds (agendas,
  // calendars, transcripts, hearings), one content type per call.
  'nys-legislation': {
    singular: 'bill, law or other legislative record',
    plural: 'bills, laws and other legislative records',
    within: "the State Senate's Open Legislation service",
    crumb: 'Search legislative records',
  },
};

/**
 * What a search-typed tool searches for, in user language. Five registry
 * tools derive to `search`: Socrata's `search` and CKAN's search look for
 * datasets; Data Commons' `search_indicators` looks for statistical
 * indicators (variables and topics, not datasets); NYC Charter, Laws and
 * Rules' `search` looks for sections of law; NYS Open Legislation's `search`
 * looks for bills, laws and other legislative records (R8 W3).
 *
 * The source is read from the dispatch map (#617 P4, b2): Charter's `search`
 * and Socrata's share an upstream name, so only the exposed name
 * (`nyc_charter__search`) can tell them apart. A bare `search` is Socrata's,
 * as it was in every record made before Charter existed. Otherwise the noun
 * follows the recorded name, in either spelling (#599 W3), so a Data Commons
 * run is not narrated as a dataset search.
 */
export function searchSubject(toolName?: string): SearchSubject {
  const sourceId = toolName === undefined ? undefined : sourceMap().sourceForAliasedName(toolName)?.sourceId;
  if (sourceId !== undefined && Object.hasOwn(SEARCH_SUBJECT_BY_SOURCE, sourceId)) return SEARCH_SUBJECT_BY_SOURCE[sourceId];
  return isTool(toolName, 'search_indicators') ? INDICATOR_SEARCH : DATASET_SEARCH;
}

/** Reader-facing copy for a call whose tool name the record does not carry. */
export const UNNAMED_STEP_LABEL = 'Unnamed step';

/**
 * The source a `load_source` call named, in the reader's words (#644 W1): the
 * manifest entry's display name without "MCP Server", as a record's
 * `dataSources[]` names it. `undefined` for an alias no source has, which is
 * text the model chose and is never repeated to a reader.
 */
function loadedSourceName(args: Record<string, unknown>): string | undefined {
  const alias = args.alias;
  if (typeof alias !== 'string') return undefined;
  // The map in force (S6 B3), so a pack outside the eight reads as its file names it.
  const entry = sourceMap().sourceOfAlias(alias);
  // A retired pack's alias reads as that pack (CKAN-2-WEB P1, W12), as `loadAliasReaderName` reads it.
  return entry ? entry.displayName.replace(/ MCP Server$/, '') : RETIRED_PACKS.find((pack) => pack.alias === alias)?.displayName;
}

// Format tool call arguments into human-readable progress messages
export function formatToolProgress(
  name: string,
  args: Record<string, unknown>,
  previousCalls?: { args: Record<string, unknown> }[],
): string {
  const type = resolveOperationType({ name, args });
  const portal = args.portal as string;
  const datasetId = args.dataset_id as string;
  const query = args.query as string;
  const id = args.id as string | undefined;

  // Get city name from portal
  const cityName = getPortalCity(portal);
  const datasetName = getDatasetName(datasetId);

  switch (type) {
    case 'catalog':
      return `Searching ${cityName} data catalog${query ? `: "${query}"` : ''}`;
    case 'search': {
      const subject = searchSubject(name);
      return query
        ? `Searching ${subject.within} for ${subject.plural} about "${query}"`
        : `Searching ${subject.within} for ${subject.plural}`;
    }
    case 'metadata':
      return `Getting metadata for ${query || datasetName}`;
    case 'query': {
      const intent = generateQueryIntentLabel(args, previousCalls);
      return intent.label;
    }
    case 'metrics':
      return `Fetching metrics for ${datasetName}`;
    case 'load_source': {
      // The instance's own step (#644 W1): no source is asked for data.
      const source = loadedSourceName(args);
      return source ? `Loading the ${source} source` : 'Loading a data source';
    }
    case 'find_source':
      // The instance's own search (S3-B W2): the words as the span records them.
      return searchProgressLine(args);
    case 'present_result':
      // OF3b (website #810; W10): the site's own step in a map format; no source is asked anything.
      return MAP_STEP_RUNNING;
    case 'cite_values':
      // CV3b (website #837): the citing step, the site's own; no source is asked anything (drafted from S4.b and S5.b).
      return citedWord('S1.progress');
    default:
      // `fetch` derives to no operation type by design (see
      // mcp/operation-types.ts): the identifier's shape decides, server-side,
      // whether it returns a dataset's details or one record. The line names
      // what was asked for and asserts nothing about what came back.
      // The tool is read, and named, by its upstream name: the reader sees
      // `get_data`, never the `socrata__` alias the model was offered (#599 W3).
      if (isTool(name, 'fetch')) return id ? `Looking up ${id}` : 'Looking up one item';
      // Data Commons' place lookup has no operation type either (#888).
      if (isTool(name, 'resolve_entities')) return `Looking up ${placesAskedFor(args)}`;
      return `Calling ${upstreamToolName(name)}...`;
  }
}

// Build structured SoQL clauses from tool args
export function buildSoqlClauses(args: Record<string, unknown>): { keyword: string; value: string }[] {
  const clauses: { keyword: string; value: string }[] = [];

  const select = args.select as string | undefined;
  const where = args.where as string | undefined;
  const group = args.group as string | undefined;
  const order = args.order as string | undefined;
  const limit = args.limit as number | undefined;

  if (select) clauses.push({ keyword: 'SELECT', value: select });
  if (where) clauses.push({ keyword: 'WHERE', value: where });
  if (group) clauses.push({ keyword: 'GROUP BY', value: group });
  if (order) clauses.push({ keyword: 'ORDER BY', value: order });
  if (limit) clauses.push({ keyword: 'LIMIT', value: String(limit) });

  return clauses;
}

export function getPortalCity(portal: string | undefined): string {
  if (!portal) return 'data';

  const portalCities: Record<string, string> = {
    'data.cityofnewyork.us': 'NYC',
    'data.cityofchicago.org': 'Chicago',
    // San Francisco under both addresses: its portal moved, and published records name the old one.
    'data.sf.gov': 'San Francisco',
    'data.sfgov.org': 'San Francisco',
    'data.lacity.org': 'Los Angeles',
    'data.seattle.gov': 'Seattle',
  };

  return portalCities[portal] || 'open data';
}

/**
 * The dataset a `present_result` call named (OF3b, website #810): `result` counts every tool call of the run from 1,
 * as the step reads it (`output-format/present-step.ts`), and the named call's `dataset_id` (or CKAN `resource_id`) is
 * named as `getDatasetName` names it, as the map's own name was built (`plain-map.ts`, `datasetOfCall`). Undefined
 * when the call names no earlier call, or the call it names named no dataset or resource.
 */
export function presentedDatasetName(args: Record<string, unknown>, calls: ReadonlyArray<{ args?: Record<string, unknown> }>): string | undefined {
  const n = args.result;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > calls.length) return undefined;
  const named = calls[n - 1]?.args ?? {};
  const id = named.dataset_id ?? named.resource_id;
  return typeof id === 'string' && id.length > 0 ? getDatasetName(id) : undefined;
}

export function getDatasetName(datasetId: string | undefined): string {
  if (!datasetId) return 'dataset';

  // Known dataset IDs from CLAUDE.md
  const datasetNames: Record<string, string> = {
    'erm2-nwe9': '311 Service Requests',
    '43nn-pn8j': 'Restaurant Inspections',
    'wvxf-dwi5': 'Housing Violations',
    'v6vf-nfxy': '311 Service Requests',
    'vw6y-z8j6': '311 Cases',
  };

  return datasetNames[datasetId] || `dataset ${datasetId}`;
}

// --- Query intent label system ---

const KNOWN_COLUMNS: Record<string, string> = {
  boro: 'borough',
  borough: 'borough',
  critical_flag: 'violation severity',
  violation_code: 'violation type',
  violation_description: 'violation type',
  inspection_date: 'inspection date',
  complaint_type: 'complaint type',
  created_date: 'report date',
  sr_type: 'service request type',
  service_name: 'service type',
  opened: 'open date',
  neighborhood: 'neighborhood',
  grade: 'grade',
  grade_date: 'grade date',
  cuisine_description: 'cuisine type',
  score: 'inspection score',
  zipcode: 'ZIP code',
  dba: 'restaurant name',
  currentstatus: 'status',
  violationid: 'violation ID',
};

function humanizeColumn(col: string): string {
  // Strip aggregate/function wrappers: count(*), date_trunc_ym(field), etc.
  const stripped = col.replace(/\w+\(([^)]*)\)/g, '$1').replace(/\*/g, '').trim();
  // Handle aliases: "count(*) as total" → use the base column
  const base = stripped.split(/\s+as\s+/i)[0].trim();
  return KNOWN_COLUMNS[base.toLowerCase()] || base || col;
}

export function humanizeColumns(columnStr: string): string {
  const cols = columnStr.split(',').map(c => humanizeColumn(c.trim())).filter(Boolean);
  if (cols.length === 0) return columnStr;
  if (cols.length === 1) return cols[0];
  if (cols.length === 2) return `${cols[0]} and ${cols[1]}`;
  return `${cols.slice(0, -1).join(', ')}, and ${cols[cols.length - 1]}`;
}

function truncate(str: string, maxLen: number): string {
  if (str.length <= maxLen) return str;
  return str.slice(0, maxLen - 1) + '\u2026';
}

function shortVerb(aggregation: string): string {
  switch (aggregation) {
    case 'Counting': return 'Count';
    case 'Summing': return 'Sum';
    case 'Averaging': return 'Average';
    default: return aggregation;
  }
}

function pastTense(aggregation: string): string {
  switch (aggregation) {
    case 'Counting': return 'counted';
    case 'Summing': return 'summed';
    case 'Averaging': return 'averaged';
    default: return aggregation.toLowerCase();
  }
}

function detectAggregationType(select: string): string | null {
  if (/\bcount\s*\(/i.test(select)) return 'Counting';
  if (/\bsum\s*\(/i.test(select)) return 'Summing';
  if (/\bavg\s*\(/i.test(select)) return 'Averaging';
  return null;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const SHORT_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function extractDateDescription(where: string): string | null {
  // Single-day: column = 'YYYY-MM-DD'
  const singleDayMatch = where.match(/\w+\s*=\s*'(\d{4})-(\d{2})-(\d{2})'/);
  if (singleDayMatch) {
    const [, y, m, d] = singleDayMatch;
    return `on ${MONTH_NAMES[parseInt(m, 10) - 1]} ${parseInt(d, 10)}, ${y}`;
  }

  // Range: >= 'YYYY-MM-DD' AND column < 'YYYY-MM-DD'
  const rangeMatch = where.match(
    />=?\s*'(\d{4})-(\d{2})-(\d{2})'\s+AND\s+\w+\s*<\s*'(\d{4})-(\d{2})-(\d{2})'/i,
  );
  if (rangeMatch) {
    const [, sy, sm, sd, ey, em, ed] = rangeMatch;
    const startDay = parseInt(sd, 10);
    const endDay = parseInt(ed, 10);
    const startMonth = parseInt(sm, 10);
    const endMonth = parseInt(em, 10);
    const startYear = parseInt(sy, 10);
    const endYear = parseInt(ey, 10);

    // Exact calendar month: 1st of month to 1st of next month
    const isOneMonth =
      startDay === 1 &&
      endDay === 1 &&
      (endYear - startYear) * 12 + (endMonth - startMonth) === 1;
    if (isOneMonth) {
      return `for ${MONTH_NAMES[startMonth - 1]} ${sy}`;
    }

    // Sub-month or arbitrary range — show end as exclusive (day before)
    const endDate = new Date(Date.UTC(endYear, endMonth - 1, endDay));
    endDate.setUTCDate(endDate.getUTCDate() - 1);
    const adjEndMonth = endDate.getUTCMonth(); // 0-indexed
    const adjEndDay = endDate.getUTCDate();
    const adjEndYear = endDate.getUTCFullYear();

    if (startYear === adjEndYear) {
      if (startMonth - 1 === adjEndMonth) {
        // Same month: "from Mar 1–7, 2026"
        return `from ${SHORT_MONTHS[startMonth - 1]} ${startDay}–${adjEndDay}, ${sy}`;
      }
      // Different months, same year: "from Feb 15 – Mar 7, 2026"
      return `from ${SHORT_MONTHS[startMonth - 1]} ${startDay} – ${SHORT_MONTHS[adjEndMonth]} ${adjEndDay}, ${sy}`;
    }
    // Different years: "from Dec 15, 2025 – Jan 7, 2026"
    return `from ${SHORT_MONTHS[startMonth - 1]} ${startDay}, ${sy} – ${SHORT_MONTHS[adjEndMonth]} ${adjEndDay}, ${adjEndYear}`;
  }

  // Open-ended start: >= 'YYYY-MM-DD' with no upper bound
  const openStartMatch = where.match(/>=?\s*'(\d{4})-(\d{2})-(\d{2})'/);
  if (openStartMatch) {
    const [, y, m, d] = openStartMatch;
    const day = parseInt(d, 10);
    const month = parseInt(m, 10);
    if (day === 1) {
      return `since ${MONTH_NAMES[month - 1]} ${y}`;
    }
    return `since ${SHORT_MONTHS[month - 1]} ${day}, ${y}`;
  }

  // Bare year fallback: extract_y(...) = 2026 or just a year in quotes
  const yearMatch = where.match(/(?:'|)(20\d{2})(?:'|)/);
  if (yearMatch) return `for ${yearMatch[1]}`;

  return null;
}

function extractFilterDescription(where: string): string | null {
  const parts: string[] = [];

  const datePart = extractDateDescription(where);
  if (datePart) parts.push(datePart);

  const boroMatch = where.match(/(?:borough|boro|neighborhood)\s*(?:=|ILIKE)\s*'([^']+)'/i);
  if (boroMatch) parts.push(`in ${boroMatch[1].replace(/%/g, '')}`);

  const criticalMatch = where.match(/critical_flag\s*(?:=|ILIKE)\s*'([^']+)'/i);
  if (criticalMatch) {
    const val = criticalMatch[1].toLowerCase();
    parts.push(val === 'critical' ? 'critical only' : 'non-critical');
  }

  const gradeMatch = where.match(/grade\s*=\s*'([^']+)'/i);
  if (gradeMatch) parts.push(`grade ${gradeMatch[1]}`);

  if (!boroMatch && !criticalMatch) {
    const ilikeMatch = where.match(/ILIKE\s+'%([^%]+)%'/i);
    if (ilikeMatch) parts.push(`matching "${ilikeMatch[1]}"`);
  }

  return parts.length > 0 ? parts.join(', ') : null;
}

function extractNewFilter(currentWhere: string, previousWhere: string | undefined): string | null {
  if (!previousWhere) return extractFilterDescription(currentWhere);

  // If current WHERE contains previous WHERE, extract the added part
  if (currentWhere.includes(previousWhere)) {
    const newPart = currentWhere.replace(previousWhere, '')
      .replace(/^\s*AND\s*/i, '').replace(/\s*AND\s*$/i, '').trim();
    if (newPart) {
      return extractFilterDescription(newPart) || newPart;
    }
  }

  return extractFilterDescription(currentWhere);
}

export interface QueryIntent {
  label: string;
  refinedFromIndex?: number;
}

export function generateQueryIntentLabel(
  args: Record<string, unknown>,
  previousCalls?: { args: Record<string, unknown> }[],
): QueryIntent {
  const datasetId = args.dataset_id as string | undefined;
  const datasetName = getDatasetName(datasetId);
  const select = args.select as string | undefined;
  const where = args.where as string | undefined;
  const group = args.group as string | undefined;
  const order = args.order as string | undefined;
  const limit = args.limit as number | undefined;

  // Pattern: SELECT * LIMIT small → previewing data
  if ((!select || select === '*') && limit && limit <= 10 && !where && !group) {
    return { label: `Previewing ${datasetName} data` };
  }

  const aggregation = select ? detectAggregationType(select) : null;

  // Check for refinement vs previous queries on same dataset
  let refinedFromIndex: number | undefined;
  if (previousCalls) {
    for (let i = previousCalls.length - 1; i >= 0; i--) {
      const prev = previousCalls[i].args;
      if (prev.type !== 'query' || prev.dataset_id !== datasetId) continue;

      const prevGroup = prev.group as string | undefined;
      const prevWhere = prev.where as string | undefined;

      // Same grouping + added/changed filter → refinement
      if (group && group === prevGroup && where && where !== prevWhere) {
        const newFilter = extractNewFilter(where, prevWhere);
        if (newFilter) {
          return { label: `Refining: adding ${newFilter}`, refinedFromIndex: i };
        }
      }

      // Same filter, different grouping → different breakdown
      if (where === prevWhere && group && prevGroup && group !== prevGroup) {
        refinedFromIndex = i;
      }

      break;
    }
  }

  // Check for "top N" pattern: ORDER BY ... DESC + LIMIT + GROUP BY
  const hasTopPattern = order && /DESC$/i.test(order) && limit && group;

  let label: string;

  if (hasTopPattern) {
    const groupCols = humanizeColumns(group);
    const plural = groupCols.endsWith('s') ? groupCols : groupCols + 's';
    label = `Top ${plural}`;
  } else if (group) {
    const groupCols = humanizeColumns(group);
    label = aggregation ? `${aggregation} by ${groupCols}` : `Counting by ${groupCols}`;
  } else if (aggregation) {
    label = `${aggregation} ${datasetName} rows`;
  } else if (select && select !== '*') {
    const cols = select.split(',').map(c => c.trim());
    if (cols.length <= 3) {
      label = `Getting ${humanizeColumns(select)}`;
    } else {
      label = `Querying ${datasetName} details`;
    }
  } else {
    label = `Querying ${datasetName}`;
  }

  // Append filter context
  if (where) {
    const filterDesc = extractFilterDescription(where);
    if (filterDesc) label += ` ${filterDesc}`;
  }

  return { label, refinedFromIndex };
}

// Format a human-readable message describing tool results. `name` is the
// recorded tool name; without it only `args.type` can say what the call was,
// and only `get_data` carries that (#384).
export function formatToolResult(
  args: Record<string, unknown>,
  resultSummary?: { rows: number; columns: number },
  name?: string,
  /** A load's outcome (#644 W1), on a `load_source` call only. */
  loadOutcome?: string,
  /** A search's outcome and hits (S3-B W2), on a `find_source` call only. */
  search?: { outcome?: string; hits?: readonly string[] },
  /** A `declined` load refused by an answer about another source in its group (the record's `loadByGroup`; GR1-B part 2). */
  loadByGroup?: boolean,
  /** Beside `loadByGroup`: the run sent a call to the source before the answer (the record's `loadCalledBefore`; GR1-B flag 2). */
  loadCalledBefore?: boolean,
): string | null {
  const type = resolveOperationType({ name, args }) ?? (args.type as string | undefined);
  const datasetId = args.dataset_id as string | undefined;
  const datasetName = getDatasetName(datasetId);
  const id = args.id as string | undefined;

  switch (type) {
    case 'catalog':
      return resultSummary
        ? `Found ${resultSummary.rows} dataset${resultSummary.rows !== 1 ? 's' : ''} matching the search`
        : 'Catalog search complete';
    case 'search': {
      const subject = searchSubject(name);
      return resultSummary
        ? `Found ${resultSummary.rows} ${resultSummary.rows !== 1 ? subject.plural : subject.singular} matching the search`
        : 'Search complete';
    }
    case 'query':
      return resultSummary
        ? `Retrieved ${resultSummary.rows} row${resultSummary.rows !== 1 ? 's' : ''} from ${datasetName}`
        : `Query to ${datasetName} complete`;
    case 'metadata':
      return `Loaded metadata for ${datasetName}`;
    case 'metrics':
      return `Loaded metrics for ${datasetName}`;
    case 'find_source':
      // The search's outcome in the bundle's words (S3-B W2); with none
      // recorded, nothing is said about how it ended.
      return searchResultLine(search?.outcome, search?.hits);
    case 'load_source': {
      // A load's outcome, in the reader's words (#644 W1); with none
      // recorded, nothing is said about how it ended.
      const source = loadedSourceName(args);
      switch (loadOutcome) {
        case 'loaded':
          return source ? `Loaded the ${source} source` : 'Loaded a data source';
        // On every record "declined" is a refusal at the pause (the seat's ruling 7136409623). It is one load's outcome,
        // not the question's: a reader can refuse a source and enable it later in the same question, so the words state
        // the last time the AI asked and nothing after it (#896 part 1).
        case 'declined':
          // GR1-B part 2 (DECLINED-BY-GROUP = A, drafted): refused with its group, on the group answer only.
          if (loadByGroup === true) {
            // GR1-B flag 2 (the owner's ruling A, 7495749439): draft A's "again" forms, only for a source the run called
            // before the answer; a source loaded but not called keeps the card's lines.
            if (loadCalledBefore === true) {
              return source
                ? `The ${source} source was not used again for this question, because of your answer about another source in its group`
                : 'A source was not used again for this question, because of your answer about another source in its group';
            }
            return source
              ? `The ${source} source was not used for this question, because of your answer about another source in its group`
              : 'A source was not used for this question, because of your answer about another source in its group';
          }
          return source
            ? `The ${source} source was not allowed when the AI last asked for it`
            : 'A source was not allowed when the AI last asked for it';
        case 'not-offered':
          return 'No source was loaded: the request named none this question can use';
        // #644 W2: true whether the reader did not decide in time or could
        // not be asked; the record cannot tell the two apart, so the line
        // names both.
        // S4 W2b: the unnamed form is S123[6]; the named form has no taken form and keeps its words.
        case 'no-answer':
          return source
            ? `The ${source} source was not used: this site could not ask you, or no answer arrived in time`
            : 'A source not enabled was not used. This site could not ask you, or no answer arrived in time.';
        // The load step threw, which it is not expected to do.
        case 'unavailable':
          return source ? `This site could not load the ${source} source for this question` : 'This site could not load a data source for this question';
        case undefined:
          return null;
        default:
          return source ? `The ${source} source was not loaded` : 'No source was loaded';
      }
    }
    default:
      // `fetch`: a `record:` identifier answers with data rows, which the
      // loop's `summarizeToolResult` counts; a `dataset:` identifier answers
      // with a description and columns, which it does not. So a row count is
      // stated only when one was measured; otherwise the line says only that
      // the lookup completed — never which of the two the server chose.
      if (isTool(name, 'fetch')) {
        const what = id ?? 'one item';
        return resultSummary
          ? `Retrieved ${resultSummary.rows} row${resultSummary.rows !== 1 ? 's' : ''} for ${what}`
          : `Looked up ${what}`;
      }
      // A place lookup answers with candidates, or with a row that says it
      // found none, so the line never says a place was found (#888).
      if (isTool(name, 'resolve_entities')) {
        const what = placesAskedFor(args);
        return resultSummary
          ? `Retrieved ${resultSummary.rows} row${resultSummary.rows !== 1 ? 's' : ''} for ${what}`
          : `Looked up ${what}`;
      }
      return null;
  }
}

/** The most places one line names; the rest are counted. The server takes up to 20 a call. */
const PLACES_NAMED = 3;
/** The longest place name a line prints. */
const PLACE_NAME_CHARS = 80;

/**
 * The place names a Data Commons `resolve_entities` call asked for (#888), each
 * once and in the call's order: `entities` is a list of rows, each with a `name`.
 * The model writes the arguments, so whatever is not that shape names nothing.
 * Every caller prints a name inside double quotes, which is what keeps
 * `reasonWithoutIdentifier` from reading a colon in one as an identifier; so a
 * name's own double quotes become single ones and its line breaks spaces.
 */
function placeNamesAskedFor(args: Record<string, unknown> | undefined): string[] {
  const rows: unknown[] = Array.isArray(args?.entities) ? args.entities : [];
  const names = rows
    .map((row) => (row as { name?: unknown } | null)?.name)
    .filter((name): name is string => typeof name === 'string')
    .map((name) => truncate(name.replace(/\s+/g, ' ').trim().replaceAll('"', "'"), PLACE_NAME_CHARS))
    .filter((name) => name !== '');
  return [...new Set(names)];
}

/** What a place lookup looks up, as the object of a verb: the places by name, or `places` where the call names none. */
export function placesAskedFor(args: Record<string, unknown> | undefined): string {
  const names = placeNamesAskedFor(args);
  if (names.length === 0) return 'places';
  const quoted = names.slice(0, PLACES_NAMED).map((name) => `"${name}"`);
  if (names.length === 1) return `the place ${quoted[0]}`;
  const last = names.length > PLACES_NAMED ? `${names.length - PLACES_NAMED} more` : quoted.pop();
  return `the places ${quoted.join(', ')} and ${last}`;
}

// Generate a brief "why" reason from tool args for display in progress log and
// tool cards. The loop writes it onto `record.reason`, which both notebook
// generators read, so every `get_data` output here is byte-for-byte what it
// was before `name` arrived (#384): `get_data` is not in the name-keyed table,
// so its operation type is still `args.type`.
export function generateToolReason(args: Record<string, unknown>, name?: string): string {
  const type = resolveOperationType({ name, args }) ?? (args.type as string | undefined);
  const datasetId = args.dataset_id as string | undefined;
  const query = args.query as string | undefined;
  const datasetName = getDatasetName(datasetId);
  const group = args.group as string | undefined;
  const where = args.where as string | undefined;
  const select = args.select as string | undefined;
  const id = args.id as string | undefined;

  switch (type) {
    case 'catalog':
      return query ? `to find datasets about "${query}"` : 'to search for relevant datasets';
    case 'search': {
      const subject = searchSubject(name);
      return query ? `to find ${subject.plural} about "${query}"` : `to search for relevant ${subject.plural}`;
    }
    case 'metadata':
      return `to understand ${datasetName} structure`;
    case 'query':
      if (group) return `to aggregate ${datasetName} by ${group}`;
      if (where) return `to filter ${datasetName} rows`;
      if (select) return `to retrieve specific fields from ${datasetName}`;
      return `to query ${datasetName}`;
    case 'metrics':
      return `to check ${datasetName} statistics`;
    case 'load_source': {
      const source = loadedSourceName(args);
      return source ? `to load the ${source} source` : 'to load a data source';
    }
    case 'find_source':
      return FIND_SOURCE_WORDS.purpose;
    case 'present_result':
      // OF3b (website #810): the site's own step in a map format, in W10's words (unchecked as a purpose phrase).
      return 'to choose what to map';
    case 'cite_values':
      // CV3b2 (website #837; N_S4 = B): the citing step, the site's own, by its purpose (S4.b). The loop records it as
      // the call's reason, which the card's reason line and the step views' sentence read.
      return citedWord('S4.b');
    default:
      if (isTool(name, 'fetch')) return id ? `to look up ${id}` : 'to look up one item';
      if (isTool(name, 'resolve_entities')) return `to look up ${placesAskedFor(args)}`;
      // Three tools that say what a source's server is (website #927): NYC Checkbook's has them from 1.9.0. The words
      // name no source, since another source's server can have the same three.
      if (isTool(name, 'whats_changed')) return "to read what changed in this data source's tools";
      if (isTool(name, 'about_betanyc')) return "to read about BetaNYC, which publishes this data source's tools";
      if (isTool(name, 'about_data')) return "to read where this data source's data comes from";
      // A tool whose operation neither its name nor its arguments state: the
      // reason repeats the recorded name. `get_data`'s name in user language
      // is "gather data" — the one string P4 reads off a `get_data` record
      // whose arguments named no operation, unchanged. Both read the upstream
      // name, so either spelling writes the same reason (#599 W3): the loop
      // records this phrase, and a reader never sees the alias.
      if (name && !isTool(name, 'get_data')) return `to call ${upstreamToolName(name)}`;
      return 'to gather data';
  }
}

/**
 * A bare identifier inside a reason phrase — `record:…`, `dataset:…`, a URL —
 * matched as a scheme and a non-space, at a word boundary the phrase itself
 * created.
 *
 * Quoted spans are removed before the test rather than excluded by the pattern.
 * Every reason phrase that carries free text carries it in double quotes
 * (`to find datasets about "…"`), and a reader's search phrase is text the
 * document is entitled to show — it is what was asked, not a source that was
 * reached. `../notebook-author/reproduction-claim.ts`'s `markdownProse` strips
 * the same two channels for the same reason and says so in the same place.
 *
 * The colon must be followed by a non-space, so an English colon inside a
 * dataset name ("Requests: 2010-Present") is not an identifier. `getDatasetName`
 * carries none today; the pattern does not depend on that staying true.
 */
const BARE_IDENTIFIER = /(?:^|\s)[a-z][a-z0-9+.-]*:\S/i;

/**
 * A recorded call's `reason` phrase, or NOTHING when the phrase names an
 * identifier (#406).
 *
 * WHY A PHRASE IS DROPPED WHOLE rather than edited. `generateToolReason` writes
 * `to look up ${id}` for a `fetch`, and the loop stores that string on the
 * record. A `record:` identifier embeds a portal, a dataset id and a row id, so
 * printing it under a heading that has just said a step cannot be accounted for
 * puts a source in front of a reader that the document cannot say was read —
 * and, for a call the source REJECTED, a portal the call never reached.
 * Decomposing the identifier to keep the safe part would mean reimplementing the
 * data source's identifier grammar here, where it would drift;
 * `notebook-author/tool-to-cell.ts` states that ruling for the surface it owns
 * and this is the same ruling, in the one place both surfaces can read it.
 *
 * WHY IT NAMES THE PROPERTY AND NOT `fetch`. `fetch` is the only branch above
 * that interpolates an identifier TODAY. A guard written against that name would
 * be a hand-picked list of exactly the kind CLAUDE.md records failing twice, and
 * it would pass silently on the day a new tool's branch writes one. The test is
 * on the string, so a phrase this repository has never seen is held to it.
 *
 * `undefined` in, `undefined` out: a record that carries no reason is stated as
 * carrying none, never given one.
 */
export function reasonWithoutIdentifier(reason: string | undefined): string | undefined {
  if (!reason) return undefined;
  const unquoted = reason.replace(/"[^"\n]*"/g, ' ');
  return BARE_IDENTIFIER.test(unquoted) ? undefined : reason;
}

// Generate a plain-English translation of a SoQL query from structured args
export function generatePlainEnglishQuery(args: Record<string, unknown>): string | null {
  const type = args.type as string;
  if (type !== 'query') return null;

  const datasetId = args.dataset_id as string | undefined;
  const datasetName = getDatasetName(datasetId);
  const select = args.select as string | undefined;
  const where = args.where as string | undefined;
  const group = args.group as string | undefined;
  const order = args.order as string | undefined;
  const limit = args.limit as number | undefined;

  const parts: string[] = [];
  parts.push(`In the ${datasetName} dataset`);

  if (select && select !== '*') {
    const fields = select.split(',').map(s => s.trim());
    const hasAgg = fields.some(f => /count|sum|avg|min|max/i.test(f));
    if (hasAgg) {
      parts.push('count or aggregate rows');
    } else {
      parts.push(`look at ${fields.join(', ')}`);
    }
  }

  if (where) {
    parts.push(humanizeWhereClause(where));
  }

  if (group) {
    parts.push(`grouped by ${group}`);
  }

  if (order) {
    const descMatch = order.match(/^(.+?)\s+DESC$/i);
    if (descMatch) {
      parts.push(`sorted from most to fewest by ${descMatch[1]}`);
    } else {
      parts.push(`sorted by ${order}`);
    }
  }

  if (limit) {
    parts.push(`showing the top ${limit}`);
  }

  return `This asks: "${parts.join(', ')}."`;
}

function humanizeWhereClause(where: string): string {
  let result = where;

  // Replace operators with words
  result = result.replace(/\s*>=\s*/g, ' on or after ');
  result = result.replace(/\s*<=\s*/g, ' on or before ');
  result = result.replace(/\s*>\s*/g, ' greater than ');
  result = result.replace(/\s*<\s*/g, ' less than ');
  result = result.replace(/\s*=\s*/g, ' equal to ');

  // Handle LIKE / ILIKE patterns
  result = result.replace(/\s+ILIKE\s+'%([^%]+)%'/gi, (_, term) => ` containing "${term}"`);
  result = result.replace(/\s+LIKE\s+'%([^%]+)%'/gi, (_, term) => ` containing "${term}"`);
  result = result.replace(/\s+ILIKE\s+'([^']+)%'/gi, (_, term) => ` starting with "${term}"`);

  // Handle AND/OR
  result = result.replace(/\s+AND\s+/gi, ', and ');
  result = result.replace(/\s+OR\s+/gi, ', or ');

  return `where ${result}`;
}

// Get educational annotation text for a given phase and operation type
export function getEducationalAnnotation(phase: string, operationType?: string, queryStepIndex?: number): string | null {
  if (phase === 'analyze') {
    return 'The AI is reading the question and planning which data to look for.';
  }
  if (phase === 'synthesize') {
    return 'The AI has collected its data and is now writing a summary of what it found.';
  }
  if (phase === 'tool_start' && operationType) {
    switch (operationType) {
      case 'catalog':
        return 'The AI is searching an open data portal — a public catalog where governments publish datasets for anyone to use.';
      case 'search':
        // True of every source's search (#617 P4, b2): Socrata's catalog,
        // Data Commons' indicators, Boston's datasets and the Charter's
        // sections of law. Keyed by the operation type alone, because the
        // callers pass no tool name.
        return 'The AI is searching a source for what it holds on this topic, to decide what to look at next.';
      case 'metadata':
        return 'Reading the data dictionary — the list of columns and what each one contains.';
      case 'query': {
        if (queryStepIndex === undefined || queryStepIndex === 0) {
          return 'Running a structured query against the dataset — filtering and aggregating rows to answer the question.';
        }
        if (queryStepIndex === 1) {
          return 'Each query builds on the last — the AI is narrowing its focus based on what it found.';
        }
        return null;
      }
      case 'metrics':
        return 'Checking dataset statistics — how many rows exist and how often the data is updated.';
      case 'load_source':
        return "The AI is loading a data source it chose from this site's list, so it can use that source's tools next.";
      default:
        return null;
    }
  }
  return null;
}

// Build a short chip/breadcrumb label for a single tool call (~30 chars, action-verb led)
export function buildBreadcrumbLabel(
  tool: { name?: string; args: Record<string, unknown>; operationType?: string },
  allTools?: { name?: string; args: Record<string, unknown>; operationType?: string }[],
  index?: number,
): string {
  const opType = resolveOperationType(tool) ?? (tool.args.type as string | undefined);
  const query = tool.args.query as string | undefined;

  switch (opType) {
    case 'catalog':
      return query ? `Search "${truncate(query, 15)}"` : 'Search catalog';
    case 'search':
      // Named by the call's source when the record carries a name (#617 P4,
      // b2); without one, nothing is said about what was searched.
      return query ? `Search "${truncate(query, 15)}"` : tool.name ? searchSubject(tool.name).crumb : 'Search';
    case 'metadata':
      return 'Check schema';
    case 'query': {
      const select = tool.args.select as string | undefined;
      const where = tool.args.where as string | undefined;
      const group = tool.args.group as string | undefined;
      const order = tool.args.order as string | undefined;
      const limit = tool.args.limit as number | undefined;

      // Preview pattern
      if ((!select || select === '*') && limit && limit <= 10 && !where && !group) {
        return 'Preview data';
      }

      // Refinement
      const previousCalls = allTools && index !== undefined ? allTools.slice(0, index) : undefined;
      if (previousCalls) {
        const intent = generateQueryIntentLabel(tool.args, previousCalls);
        if (intent.refinedFromIndex !== undefined) {
          const prevWhere = allTools![intent.refinedFromIndex].args.where as string | undefined;
          const newFilter = where ? extractNewFilter(where, prevWhere) : null;
          return newFilter ? `Refine: ${truncate(newFilter, 18)}` : 'Refine query';
        }
      }

      const aggregation = select ? detectAggregationType(select) : null;
      const hasTopPattern = order && /DESC$/i.test(order) && limit && group;

      if (hasTopPattern) {
        return `Top ${truncate(humanizeColumns(group!), 22)}`;
      }
      if (group) {
        const verb = aggregation ? shortVerb(aggregation) : 'Count';
        return `${verb} by ${truncate(humanizeColumns(group), 18)}`;
      }
      if (aggregation) {
        return `${shortVerb(aggregation)} rows`;
      }

      const filterDesc = where ? extractFilterDescription(where) : null;
      return filterDesc ? `Query ${truncate(filterDesc, 20)}` : 'Query data';
    }
    case 'metrics':
      return 'Get stats';
    case 'load_source': {
      const source = loadedSourceName(tool.args);
      return source ? `Load ${truncate(source, 22)}` : 'Load a source';
    }
    case 'find_source':
      return FIND_SOURCE_WORDS.breadcrumb;
    case 'present_result':
      // OF3b (website #810): the map format's step, in W10's running words.
      return MAP_STEP_RUNNING;
    case 'cite_values':
      // CV3b2 (website #837; S3): the citing step's chip, in its step label's words (S1.b).
      return citedWord('S1.b');
    default: {
      if (isTool(tool.name, 'fetch')) {
        const id = tool.args.id as string | undefined;
        return id ? `Look up ${truncate(id, 20)}` : 'Look up one item';
      }
      if (isTool(tool.name, 'resolve_entities')) {
        const [first, ...others] = placeNamesAskedFor(tool.args);
        if (first === undefined) return 'Look up places';
        return `Look up "${truncate(first, 15)}"${others.length > 0 ? ` and ${others.length} more` : ''}`;
      }
      // The recorded name (its upstream name, in either spelling — #599 W3),
      // or a stated absence — never a stand-in that reads like a name.
      return upstreamToolName(tool.name) ?? UNNAMED_STEP_LABEL;
    }
  }
}

// Describe a tool call in past-tense narrative form
function describeToolNarrative(
  tool: { name?: string; args: Record<string, unknown>; operationType?: string; loadOutcome?: string; loadByGroup?: boolean; loadCalledBefore?: boolean; searchOutcome?: string },
  index: number,
  allTools: { name?: string; args: Record<string, unknown>; operationType?: string }[],
): string {
  const opType = resolveOperationType(tool) ?? (tool.args.type as string | undefined);
  const query = tool.args.query as string | undefined;

  switch (opType) {
    case 'present_result':
      // OF3b (website #810; W10, the seat's 7175461805): the dataset the call named, or none.
      return mapSummaryClause(presentedDatasetName(tool.args, allTools));
    case 'cite_values':
      // CV3b2 (website #837; N_S5 = B): the citing step's clause, with no count, as the map's clause is the map step's.
      return citedWord('S5.b');
    case 'catalog':
      return query ? `searched for datasets about "${query}"` : 'searched the data catalog';
    case 'search': {
      const subject = searchSubject(tool.name);
      return query ? `searched for ${subject.plural} about "${query}"` : `searched for ${subject.plural}`;
    }
    case 'metadata':
      return 'examined the dataset structure';
    case 'query': {
      const select = tool.args.select as string | undefined;
      const where = tool.args.where as string | undefined;
      const group = tool.args.group as string | undefined;
      const order = tool.args.order as string | undefined;
      const limit = tool.args.limit as number | undefined;

      // Preview pattern
      if ((!select || select === '*') && limit && limit <= 10 && !where && !group) {
        return 'sampled the data';
      }

      // Check refinement
      const previousCalls = allTools.slice(0, index);
      const intent = generateQueryIntentLabel(tool.args, previousCalls);
      if (intent.refinedFromIndex !== undefined) {
        const prevWhere = allTools[intent.refinedFromIndex]?.args?.where as string | undefined;
        const newFilter = where ? extractNewFilter(where, prevWhere) : null;
        return newFilter ? `refined the query (${newFilter})` : 'refined the previous query';
      }

      const aggregation = select ? detectAggregationType(select) : null;
      const hasTopPattern = order && /DESC$/i.test(order) && limit && group;

      if (hasTopPattern) {
        const groupCols = humanizeColumns(group!);
        const filterDesc = where ? extractFilterDescription(where) : null;
        return filterDesc ? `found top ${groupCols} ${filterDesc}` : `found top ${groupCols}`;
      }
      if (group) {
        const groupCols = humanizeColumns(group);
        const filterDesc = where ? extractFilterDescription(where) : null;
        const verb = aggregation ? pastTense(aggregation) : 'compared counts';
        return filterDesc ? `${verb} by ${groupCols} ${filterDesc}` : `${verb} by ${groupCols}`;
      }

      if (aggregation) {
        const filterDesc = where ? extractFilterDescription(where) : null;
        return filterDesc ? `${pastTense(aggregation)} rows ${filterDesc}` : `${pastTense(aggregation)} rows`;
      }

      const filterDesc = where ? extractFilterDescription(where) : null;
      return filterDesc ? `queried rows ${filterDesc}` : 'queried the data';
    }
    case 'metrics':
      return 'checked dataset statistics';
    case 'find_source':
      // How the search ended, when the record says (S3-B W2); never a source's call.
      return tool.searchOutcome === 'searched'
        ? FIND_SOURCE_WORDS.narrativeSearched
        : tool.searchOutcome === 'limit-reached'
          ? FIND_SOURCE_WORDS.narrativeLimited
          : FIND_SOURCE_WORDS.narrativeRequested;
    case 'load_source': {
      // How the load ended, when the record says (#644 W1); a record that does
      // not is narrated as the request it was.
      const source = loadedSourceName(tool.args);
      const named = source ? `the ${source} source` : 'a data source';
      switch (tool.loadOutcome) {
        case 'loaded':
          return `loaded ${named}`;
        // The last time the AI asked, as the step's line (#896 part 1).
        case 'declined':
          // GR1-B part 2 (DECLINED-BY-GROUP = A, drafted): refused with its group, on the group answer only.
          if (tool.loadByGroup === true) {
            // GR1-B flag 2 (A): "again" only for a source the run called before the answer.
            if (tool.loadCalledBefore === true) {
              return source
                ? `did not use ${named} again, because of your answer about another source in its group`
                : 'did not use a source again, because of your answer about another source in its group';
            }
            return source
              ? `did not use ${named}, because of your answer about another source in its group`
              : 'did not use a source, because of your answer about another source in its group';
          }
          return source ? `asked to use ${named}, which was not allowed when the AI last asked for it` : 'asked to use a source, which was not allowed when the AI last asked for it';
        case 'not-offered':
          return 'asked for a source this question cannot use';
        case 'no-answer':
          return `did not use ${named}, because this site could not ask you or no answer arrived in time`;
        case 'unavailable':
          return `asked to load ${named}, which this site could not load`;
        case undefined:
          return `asked to load ${named}`;
        default:
          return `did not load ${named}`;
      }
    }
    default: {
      if (isTool(tool.name, 'fetch')) {
        const id = tool.args.id as string | undefined;
        return id ? `looked up ${id}` : 'looked up one item';
      }
      if (isTool(tool.name, 'resolve_entities')) return `looked up ${placesAskedFor(tool.args)}`;
      return tool.name ? `called ${upstreamToolName(tool.name)}` : 'ran a step the analysis does not name';
    }
  }
}

/**
 * A rejected call, narrated as what it tried and that it did not complete —
 * never in the past tense of an action that happened (#384 P8, F2). `reason`
 * is the loop's own "to …" phrase for the attempt (`generateToolReason`);
 * a record that carries none is stated as a request, not guessed at.
 *
 * The phrase goes through `reasonWithoutIdentifier` HERE rather than at the one
 * call site, so no future caller can narrate a rejection and forget it (#406).
 * A rejected `fetch` read "The AI tried to look up
 * record:<portal>/<dataset>/<row>, but the request did not complete" — a portal
 * the call never reached, named on the page in the same sentence that says the
 * request never completed. A record whose phrase is dropped for that reason
 * lands on the same "made a request that did not complete" a record carrying no
 * phrase gets: less is said, and nothing false.
 */
function describeRejectedAttempt(reason: string | undefined): string {
  const safe = reasonWithoutIdentifier(reason);
  return safe ? `tried ${safe}, but the request did not complete` : 'made a request that did not complete';
}

// Build a narrative summary telling the analytical story of what the AI did
export function buildNarrativeSummary(
  toolsCalled: { name?: string; args: Record<string, unknown>; resultSummary?: { rows: number; columns: number }; duration_ms?: number; operationType?: string; reason?: string; failed?: boolean; loadOutcome?: string; loadByGroup?: boolean; loadCalledBefore?: boolean; searchOutcome?: string }[],
): string {
  if (toolsCalled.length === 0) return '';

  // A rejected call touched no dataset and no portal (#384 P8, F2): the
  // "Using …" clause below is written from the calls that were answered.
  const answered = toolsCalled.filter((tool) => !tool.failed);

  // Collect unique portals
  const portalSet = new Set<string>();
  for (const tool of answered) {
    const p = tool.args.portal as string | undefined;
    if (p) portalSet.add(p);
  }
  const portals = [...portalSet];
  const isMultiPortal = portals.length > 1;

  // A dataset keeps the portal its OWN call named, or none (#384, F2). A call
  // whose arguments carried no portal was answered by whatever portal the
  // source defaulted to — which the record does not say — so borrowing
  // another call's portal here minted a link, and a city, the record never
  // asserted.
  const datasets = new Map<string, { name: string; portal?: string }>();
  for (const tool of answered) {
    const id = tool.args.dataset_id as string | undefined;
    const p = tool.args.portal as string | undefined;
    if (id && !datasets.has(id)) {
      datasets.set(id, { name: getDatasetName(id), portal: p });
    }
  }

  // Build action phrases using intent-aware narrative descriptions
  const actions: string[] = [];
  for (let i = 0; i < toolsCalled.length; i++) {
    const tool = toolsCalled[i];
    actions.push(tool.failed ? describeRejectedAttempt(tool.reason) : describeToolNarrative(tool, i, toolsCalled));
  }

  // Deduplicate consecutive identical actions
  const deduped: { text: string; count: number }[] = [];
  for (const action of actions) {
    const last = deduped[deduped.length - 1];
    if (last && last.text === action) {
      last.count++;
    } else {
      deduped.push({ text: action, count: 1 });
    }
  }
  const parts = deduped.map(a => a.count > 1 ? `${a.text} (${a.count} times)` : a.text);

  // Build prefix with dataset context. A link and a city are written only from
  // the portal the dataset's own call named: a dataset whose call named none
  // is listed by name, unlinked, and counted under no city.
  let prefix = '';
  if (datasets.size === 1) {
    const [id, { name, portal }] = [...datasets.entries()][0];
    const url = datasetUrl(portal, id);
    const datasetRef = url ? `[${name} (${id})](${url})` : `${name} (${id})`;
    prefix = portal
      ? `Using ${getPortalCity(portal)}'s ${datasetRef}, the AI `
      : `Using ${datasetRef}, the AI `;
  } else if (datasets.size > 1) {
    const entries = [...datasets.entries()];
    if (isMultiPortal) {
      const linkedNames = entries.map(([id, { name, portal }]) => {
        const url = datasetUrl(portal, id);
        const ref = url ? `[${name} (${id})](${url})` : `${name} (${id})`;
        return portal ? `${getPortalCity(portal)}'s ${ref}` : ref;
      });
      prefix = `Using ${linkedNames.join(' and ')}, the AI `;
    } else {
      const linkedNames = entries.map(([id, { name, portal }]) => {
        const url = datasetUrl(portal, id);
        return url ? `[${name} (${id})](${url})` : `${name} (${id})`;
      });
      // "N <city> datasets" only when every dataset's own call named that one
      // portal; when any named none, "N datasets", and no city is asserted
      // for any of them.
      const everyDatasetNamedItsPortal = entries.every(([, { portal }]) => Boolean(portal));
      const cityPhrase = everyDatasetNamedItsPortal ? `${getPortalCity(portals[0])} ` : '';
      prefix = `Using ${linkedNames.length} ${cityPhrase}datasets (${linkedNames.join(', ')}), the AI `;
    }
  } else {
    prefix = 'The AI ';
  }

  // Join into natural sentence
  if (parts.length === 1) {
    return `${prefix}${parts[0]}.`;
  }
  if (parts.length === 2) {
    return `${prefix}${parts[0]}, then ${parts[1]}.`;
  }
  const last = parts.pop()!;
  return `${prefix}${parts.join(', ')}, then ${last}.`;
}

/** The minimum shape every rows-counting reader needs off a recorded call. */
type CountableToolCall = {
  args: Record<string, unknown>;
  resultSummary?: { rows: number; columns: number };
  operationType?: string;
  /** Set when the loop recorded the call as rejected (`ToolCallRecord.failed`). */
  failed?: boolean;
};

/**
 * Did this tool call return DATA ROWS, as opposed to catalog hits or metadata?
 *
 * Socrata's unified `get_data` carries the operation in `args.type`; every
 * other server's operation type is derived from the tool name and arrives as
 * `operationType` (see `@/lib/mcp/operation-types`). `operationType` wins when
 * present because it is the resolved value; `args.type` is the fallback for a
 * recorded call that predates the field or that is read back off a published
 * package.
 *
 * This is the ONE predicate for "this call returned records" (#339). The
 * `records analyzed` count, the query count and the provenance line all read
 * it, so the three can never disagree about the same run.
 */
export function isQueryCall(t: CountableToolCall): boolean {
  // A call the source rejected returned no records, whatever it asked for
  // (#384 P8, F2): it is not a query that ran. Routed through this one
  // predicate so its three readers — the rows sum (unchanged in effect: a
  // rejected call has no `resultSummary`), the query count and the
  // provenance line's source list — cannot disagree about the same call.
  if (t.failed) return false;
  return (t.operationType || t.args.type) === 'query';
}

/**
 * Rows this run actually pulled from datasets.
 *
 * Counts QUERY calls only. A catalog search that returned 40 dataset
 * descriptions analyzed no records — reporting it as 40 tells a reader (and,
 * once published, every later reader of a signed record) that forty rows of
 * civic data backed a claim that rested on twelve. Both reader-facing lines
 * sum through here so neither can drift from the other (#339).
 */
function sumQueryRows(tools: CountableToolCall[]): number {
  return tools.reduce(
    (sum, t) => (isQueryCall(t) ? sum + (t.resultSummary?.rows || 0) : sum),
    0,
  );
}

// Build a stats summary line leading with data volume
export function buildStatsSummary(
  toolsCalled: { name?: string; args: Record<string, unknown>; resultSummary?: { rows: number; columns: number }; duration_ms?: number; operationType?: string; failed?: boolean }[],
  totalDuration_ms?: number,
): string {
  const statParts: string[] = [];

  const totalRows = sumQueryRows(toolsCalled);
  if (totalRows > 0) {
    statParts.push(`${totalRows.toLocaleString()} rows analyzed`);
  }

  const queryCount = toolsCalled.filter(isQueryCall).length;
  if (queryCount > 0) {
    statParts.push(`${queryCount} ${queryCount === 1 ? 'query' : 'queries'}`);
  } else {
    statParts.push(`${toolsCalled.length} tool call${toolsCalled.length !== 1 ? 's' : ''}`);
  }

  // A rejected request is counted as what it is (#384 P8, F2): not among the
  // queries above, and not left out of the line either.
  const rejectedCount = toolsCalled.filter((t) => t.failed).length;
  if (rejectedCount > 0) {
    statParts.push(`${rejectedCount} request${rejectedCount === 1 ? '' : 's'} did not complete`);
  }

  if (totalDuration_ms) {
    statParts.push(`${(totalDuration_ms / 1000).toFixed(1)}s`);
  }

  return statParts.join(' \u00b7 ');
}

// Generate a Socrata dataset URL from portal and dataset ID
export function datasetUrl(portal: string | undefined, datasetId: string | undefined): string | null {
  if (!portal || !datasetId) return null;
  return `https://${portal}/d/${datasetId}`;
}

// Build source provenance line with markdown links for dataset references
export function buildProvenanceLine(
  tools: { args: Record<string, unknown>; resultSummary?: { rows: number; columns: number }; operationType?: string; failed?: boolean }[]
): string | null {
  // Same predicate as `buildStatsSummary` (#339). Before this, provenance read
  // `operationType` alone while the stats line read `operationType || args.type`,
  // so a recorded call carrying only `args.type` produced a "records analyzed"
  // count with no "Source:" line under it. The predicate also excludes a
  // rejected call (#384 P8, F2): a request that returned nothing is not a
  // source, and neither is the portal it was made to.
  const queryTools = tools.filter(isQueryCall);
  if (queryTools.length === 0) return null;

  const parts: string[] = [];

  // Collect unique portals from the tool calls that were answered
  const portalSet = new Set<string>();
  for (const tool of tools) {
    if (tool.failed) continue;
    const p = tool.args.portal as string | undefined;
    if (p) portalSet.add(p);
  }
  const portals = [...portalSet];

  if (portals.length === 1) {
    parts.push(`${getPortalCity(portals[0])} Open Data`);
  } else if (portals.length > 1) {
    const cities = portals.map(p => getPortalCity(p)).filter(c => c !== 'open data');
    if (cities.length > 0) {
      parts.push(`${cities.join(' + ')} Open Data`);
    }
  }

  const seen = new Set<string>();
  for (const tool of queryTools) {
    const did = tool.args.dataset_id as string | undefined;
    // The link is minted only from the portal THIS call named (#384, F2); a
    // call that named none is listed by name, unlinked — `datasetUrl` returns
    // null for an absent portal. The run-level "<city> Open Data" line above
    // stays: it names only the portals the calls named.
    const portal = tool.args.portal as string | undefined;
    if (did && !seen.has(did)) {
      seen.add(did);
      const name = getDatasetName(did);
      const url = datasetUrl(portal, did);
      if (url) {
        parts.push(`[${name} (${did})](${url})`);
      } else {
        parts.push(`${name} (${did})`);
      }
    }
  }

  // Through the same helper `buildStatsSummary` uses, so "N records analyzed"
  // and "N rows returned" describe the same N for the same run (#339).
  const totalRows = sumQueryRows(tools);
  if (totalRows > 0) {
    parts.push(`${totalRows.toLocaleString()} rows returned`);
  }

  return parts.length > 0 ? `Source: ${parts.join(' \u00b7 ')}` : null;
}

// Encode a stream event as SSE format
export function encodeSSE(event: StreamEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

/**
 * The keep-alive: an SSE comment line. The event-stream format ignores a line
 * that starts with `:` (HTML standard, "Server-sent events"), and
 * `connectSSE` dispatches only blocks that start with `data: `, so this never
 * reaches a consumer's `onEvent` and cannot reach a record.
 */
export const SSE_KEEPALIVE = ': keepalive\n\n';

/**
 * How often a streaming route writes the keep-alive: the interval the HTML
 * standard suggests for intermediaries that drop idle connections. A load
 * balancer closes a connection that carries no bytes for its idle timeout (an
 * application load balancer's default is 60 s), and the routes can be silent
 * far longer: a model turn that picks a tool is not streamed, and a notebook
 * run under the lambda driver is the session cap plus 15 s.
 */
export const SSE_KEEPALIVE_INTERVAL_MS = 15_000;

/**
 * Writes `SSE_KEEPALIVE` to `writer` every `SSE_KEEPALIVE_INTERVAL_MS` until
 * the returned function is called — call it before closing the writer. A write
 * that fails (the reader has gone) stops the timer too.
 */
export function startSseKeepAlive(writer: WritableStreamDefaultWriter<Uint8Array>): () => void {
  const bytes = new TextEncoder().encode(SSE_KEEPALIVE);
  let timer: ReturnType<typeof setInterval> | undefined;
  const stop = () => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
  };
  timer = setInterval(() => {
    writer.write(bytes).catch(stop);
  }, SSE_KEEPALIVE_INTERVAL_MS);
  return stop;
}

/**
 * The panels (model arms) a comparison run executes. An `mcpOnly` run is
 * the with-data arm alone — one model call; the default is both arms.
 * `/api/compare-stream` uses this both to dispatch work and to address
 * fail-fast error events, so the two can never disagree about which
 * panels a run has.
 */
export function panelsForRun(mcpOnly: boolean): PanelType[] {
  return mcpOnly ? ['withMcp'] : ['withoutMcp', 'withMcp'];
}
