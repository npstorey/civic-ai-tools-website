/**
 * The shared tool-calling loop — one implementation, several callers (#345).
 *
 * WHY THIS MODULE EXISTS. Three copies of this loop existed independently
 * (`openrouter-streaming.ts`, `evidence/[slug]/replay/route.ts`,
 * `openrouter.ts`), and every defect found in one survived in the other two:
 * the exit condition that published an announcement as an answer (#319 /
 * #338 / #344), raw error text fed to the model instead of
 * `describeToolFailureForLlm`, tool-call records with no failure fields
 * (#321), a truncation that hands the model malformed JSON (#331), an
 * unguarded argument parse (#349). A blast zone scoped by file cannot see a
 * defect scoped to a class, so the class gets one implementation.
 *
 * WHAT IS CORE BEHAVIOUR AND WHAT IS A PARAMETER. Anything a caller could
 * opt out of that would reintroduce one of those defects is core behaviour
 * and has no switch: the three-way exit condition, the failure vocabulary on
 * tool records, the error-to-model path, transcript well-formedness, the
 * truncation, the single statement of the output contract. What a caller is
 * given (client, model, tools, budgets, the tool transport) and what it does
 * with the result (progress rendering, streaming, error surfacing) are
 * parameters.
 *
 * THE ONE HARD CONSTRAINT: this loop never clones or freezes a tool call's
 * `args`. The object recorded on the tool-call entry is the SAME object the
 * `portal` option is injected into and the SAME object handed to
 * `executeToolCall`, and the recorded arguments — which reach a signed
 * package and the replay identity key — must show what was actually sent.
 * Cloning or freezing here changes those recorded arguments with nothing in
 * the diff pointing at the cause. `run-tool-loop.test.ts` holds a probe on
 * the identity, and a caller may still inject a field of its own inside its
 * `executeToolCall` closure on the same terms.
 *
 * WHAT MOVED IN, AND WHY (#359, #352). Portal injection and the per-tool-call
 * timeout used to live in every caller's `executeToolCall` closure — four
 * copies in `src/`, three different timeout shapes, one of which did not
 * exist. Injection there runs AFTER this loop has already built the record,
 * emitted `tool_start` and opened the `mcp_tool_call` span, so the span
 * serialised arguments the caller was about to change: `tool.portal_domain`
 * was absent on exactly the calls the portal was injected into, while the
 * signed record carried it. Both are now options — injection happens above
 * the record, the timer is cleared in one `finally` — because neither is a
 * caller concern: what differs between callers is the value, not the rule.
 *
 * SSE is not a concept here. The loop reports through `onEvent`/`onDelta`;
 * panels, event encoding and reader-facing progress copy belong to whichever
 * caller has a reader.
 */

import type OpenAI from 'openai';
import type { ChatCompletionMessageParam, ChatCompletionTool } from 'openai/resources/chat/completions';
import { getGenAiSystem, includeStreamUsage } from '../model-client.ts';
import { modelRequestParameters, type ModelRequestSettings } from '../model-catalog.ts';
import { classifyStreamError, describeToolFailureForLlm, generateToolReason, type ConsentPausePayload } from '../streaming.ts';
import type { TraceBuilder } from '../evidence/trace.ts';
import { hash as traceHash } from '../evidence/trace.ts';
import { deriveOperationType, isTool, toolSpanNames, upstreamToolName } from '../mcp/operation-types.ts';
import type { ToolFailureKind } from '../notebook-author/tool-to-cell.ts';
import { PortalLockedCallError, portalOutsideLock } from '../portal-lock.ts';
import { injectPackFilter, packCallRefusal, PackFilterRefusedError, packFilterOf, serverCallRefusal, SqlStatementRefusedError } from '../mcp/pack-filter.ts';
import { ambiguousToolNameOf } from '../mcp/tool-name-refusal.ts';
import { stripWithheldArguments } from '../mcp/withheld-arguments.ts';
import { BaseChangedError, createBaseCheck, type BaseCheck, type BaseReader } from '../mcp/base-check.ts';
import { SourceStoppedError } from '../mcp/tool-call-failure.ts';
import { findRows, serverCutOf, withRowsAt, type RowsDeclaration } from '../result-rows/rows.ts';
import { rowsDeclarationForTool } from '../result-rows/declarations.ts';

/** The base check's read: the client's `tools/list` read, loaded when a pack call first needs it. */
const readBase: BaseReader = async (baseSourceId) => (await import('../mcp/client.ts')).readServerTools(baseSourceId);
import type { CiteOutcome, LoadOutcome, PresentOutcome, SearchOutcome } from '@typedstandards/civic-typed-harness';

export interface TraceContext {
  builder: TraceBuilder;
  parentSpanId: string;
  systemPromptHash?: string;
  /**
   * Optional hook that maps a tool name to its MCP source id (e.g. "socrata",
   * "data-commons"). When provided, the source is recorded on each
   * `mcp_tool_call` span so the PROV-O builder can distinguish servers.
   */
  resolveToolSource?: (toolName: string) => string | undefined;
}

/**
 * One attempted tool call, as every caller records it. `failed`/`failureKind`
 * are set at the catch site where the rejection is already known: nothing
 * downstream can recover the fact, because a failed call is not
 * distinguishable from a successful zero-row one by its `resultSummary`
 * (#321).
 */
export interface ToolCallRecord {
  name: string;
  args: Record<string, unknown>;
  resultSummary?: { rows: number; columns: number };
  /**
   * The source's own cut of this call's result (CV-S S2F, F2): the rows it kept and the count it was sent, read from the
   * members the call's declaration names (`serverCutOf`, `result-rows/rows.ts`) and set only when the result carries
   * them. The notebook's step text reads it (`notebook-author/tool-to-cell.ts`). Never written to the span; the
   * packager maps a call's fields one by one and does not read it, so no record key carries it.
   */
  serverCut?: { kept: number; of: number };
  /**
   * How long the attempt took, in milliseconds — the elapsed from the one
   * clock this loop starts before the `try` (#384 P8), so a rejection's
   * elapsed is measured the same way as a result's and BOTH are recorded
   * (#413). Absent only on a record built before #413, or by a producer that
   * measured nothing; absence stays absence and is never a zero.
   */
  duration_ms?: number;
  operationType?: string;
  reason?: string;
  failed?: boolean;
  failureKind?: ToolFailureKind;
  /**
   * How a `load_source` call ended (#644 W1; harness 0.10.0's `LOAD_OUTCOMES`),
   * set by the loop on a load call only. A load is never `failed`: the
   * instance's own step answered it, whatever the outcome.
   */
  loadOutcome?: LoadOutcome;
  /**
   * Whether a question was put to the reader about a load's source (S4 W2b fix round 2): the load answer's `asked`, the
   * value the span records as `tool.load_asked`, set on a load call only and absent when the answer has none. The
   * live "Where this question went" reads it; the packager maps its fields one by one and does not.
   */
  loadAsked?: boolean;
  /**
   * A `declined` load refused by the reader's answer about another source in its group ("Don't enable any of the {n}";
   * GR1-B part 2, DECLINED-BY-GROUP = A): the load answer's `byGroup`, set on a load call only. The step's line, the
   * run's sentence and the live "Where this question went" read it. Never written to the span, and the packager maps
   * its fields one by one and does not read it.
   */
  loadByGroup?: true;
  /**
   * Beside `loadByGroup` only: the run sent a call to this load's source before the answer (GR1-B flag 2, the owner's
   * ruling A). The step's line and the run's sentence read draft A's "again" forms on it. A load is not a call. Never
   * written to the span, and the packager does not read it.
   */
  loadCalledBefore?: true;
  /**
   * How a `find_source` call ended (S3-B W2; harness 0.14.0's `SEARCH_OUTCOMES`), set by the loop on a search call
   * only. A search is never `failed`: the instance's own step answered it.
   */
  searchOutcome?: SearchOutcome;
  /** A search's hits, by source id, in rank order: on outcome `searched` only, `[]` included. */
  searchHits?: string[];
  /**
   * How a `present_result` call ended (OF3a, website #810; harness 0.16.0's `PRESENT_OUTCOMES`), set by the loop on a
   * present call only. A present call is never `failed`: the instance's own step answered it.
   */
  presentOutcome?: PresentOutcome;
  /**
   * How a `cite_values` call ended (CV2a, website #837; harness 0.17.0's `CITE_OUTCOMES`), set by the loop on a citing
   * call only. A citing call is never `failed`: the instance's own step answered it.
   */
  citeOutcome?: CiteOutcome;
}

/** What a search answers (S3-B W2). */
export interface SearchStepResult {
  /** `searched`, or `limit-reached` when the run's searches are spent and none ran. */
  outcome: SearchOutcome;
  /** The tool message the model receives: one line of plain text, no JSON (the router's `FIND_SOURCE_RESULT_TEXT`). */
  text: string;
  /** The hits, by source id, in rank order: on outcome `searched` only. */
  hits?: string[];
  /** The next request's system prompt, when the hits grew the directory. */
  systemPrompt?: string;
  /** The next request's tools, when the hits grew the directory. */
  tools?: ChatCompletionTool[];
}

/**
 * The in-loop search step (S3-B W2, anchor B2). A call named `toolName` (`find_source`) is the instance's own step,
 * as a load is: the loop hands its `query` to `search`, outside the per-call bound and never to `executeToolCall`,
 * records it as a tool call and a span at the same position, and applies what `search` answers to the next request.
 * Expected not to throw; a throw is not caught (the router's search is pure, so a throw is a defect).
 */
export interface SearchStep {
  /** The tool name the loop intercepts: `find_source`. */
  toolName: string;
  /** Answer a search. `query` is the call's `query` argument when it is a string, and `''` otherwise (an argument
   *  set that did not parse included): the words the span records and the search runs on. */
  search(query: string, context: { iteration: number }): Promise<SearchStepResult>;
}

/** The operation type a search call is recorded with: the value harness 0.14.0 reads a search span by. */
export const FIND_SOURCE_OPERATION_TYPE = 'find_source';

/** The operation type a present call is recorded with, and its tool name: the value harness 0.16.0 reads a present
 *  span by (ADR-0033 amendment 6). */
export const PRESENT_RESULT_OPERATION_TYPE = 'present_result';

/** What the present step answers (OF3a). */
export interface PresentStepResult {
  /** `accepted`, the step took the result and the label the call named; `refused`, a value it named was not one the
   *  step could check against the run's results. */
  outcome: PresentOutcome;
  /** The tool message the model receives: one line of plain text, no JSON. */
  text: string;
}

/** What the loop tells the present step about the run so far: the calls before this one, in order, and each one's
 *  whole result where a source answered it (`undefined` for a site step, a failed call, or a call not yet answered). */
export interface PresentStepContext {
  calls: readonly ToolCallRecord[];
  results: readonly (string | undefined)[];
  /** Where each result holds its rows, by the same position (`rowsDeclarationForTool`); absent or `undefined` for
   *  today's rule. */
  rowsDeclarations?: readonly (RowsDeclaration | undefined)[];
}

/**
 * The in-loop present step (OF3a, website #810; S6 = A, S7). A call named `toolName` (`present_result`) is the
 * instance's own step, as a load and a search are: the loop hands its arguments and the run's results to `present`,
 * outside the per-call bound and never to `executeToolCall`, records it as a tool call and a span at the same
 * position, and sends the model what it answers. Expected not to throw; a throw is not caught (the step is pure).
 */
export interface PresentStep {
  /** The tool name the loop intercepts: `present_result`. */
  toolName: string;
  /** Answer a present call. `args` is the call's argument set, or `undefined` when it did not parse. */
  present(args: Record<string, unknown> | undefined, context: PresentStepContext): PresentStepResult;
}

/**
 * The line that begins every answer the model receives in a run with a present step (OF3-FX1, website #810): the
 * call's number, its position in the run's calls counting from 1 with the site's own steps included, which is the
 * number the present step's `result` names. Model-facing only; no reader sees it, and no record carries it. A run
 * with no present step ("Auto", and any format that is not a map) sends every answer as it did before.
 */
export function callNumberLine(position: number): string {
  return `[call ${position}]\n`;
}

/** The operation type a citing call is recorded with, and its tool name: the value harness 0.17.0 reads a citing span
 *  by (ADR-0033 amendment 7; 7464358204). */
export const CITE_VALUES_OPERATION_TYPE = 'cite_values';

/** What the loop tells the citing step about the run so far: the calls before this one, each one's whole result where
 *  a source answered it, and how many of its rows the model was shown (`undefined` where the result is not rows). */
export interface CiteStepContext extends PresentStepContext {
  shownRows: readonly (number | undefined)[];
}

/** What the citing step answers (CV2a). */
export interface CiteStepResult {
  /** `accepted`, every location read; `partly-accepted`, some; `refused`, none (or none could be read). */
  outcome: CiteOutcome;
  /** The tool message the model receives: plain text, one line per location, no JSON. */
  text: string;
}

/**
 * The citing step (CV2a, Sprint CV-1, website #837; harness 0.17.0, ADR-0033 amendment 7), in a run with the
 * cited-values setting on. A call named `toolName` (`cite_values`) is the instance's own step, as a load, a search and a
 * present call are: the loop hands its arguments, the run's whole results and the rows the model was shown to `cite`,
 * outside the per-call bound and never to `executeToolCall`, records it as a tool call and a span at the same position,
 * and sends the model what it answers. Under the step, a source's result reaches the model as `forModel` writes it (its
 * rows numbered), and on the ordinary path the delivered answer is what `write` makes of the text as written. Expected
 * not to throw; a throw is not caught (the step is pure).
 */
export interface CiteStep {
  /** The tool name the loop intercepts: `cite_values`. */
  toolName: string;
  /** The text the model receives for a source's whole result, before the bound, and a line for after its call number
   *  (`''` for none). Never what the record hashes: `tool.response_hash` stays the source's result's. */
  forModel(result: string, declaration?: RowsDeclaration): { text: string; note: string };
  /** Answer a citing call. `args` is the call's argument set, or `undefined` when it did not parse. */
  cite(args: Record<string, unknown> | undefined, context: CiteStepContext): CiteStepResult;
  /** The delivered answer, from the answer as the model wrote it (the ordinary path). */
  write(written: string): string;
}

/** The rows of a bounded answer the model was shown: all of them when nothing was cut, the kept ones when rows were
 *  dropped (the loop's own `[Truncated: showing N of M rows]`), none when the text was cut by characters; `undefined`
 *  when the result is not rows. */
export function rowsShown(bounded: string, declaration?: RowsDeclaration): number | undefined {
  const cutByRows = /\n\[Truncated: showing (\d+) of \d+ rows\]$/.exec(bounded);
  if (cutByRows) return Number(cutByRows[1]);
  if (/\n\[Truncated: result was \d+ characters\]$/.test(bounded)) return 0;
  return summarizeToolResult(bounded, declaration)?.rows;
}

/** Whether a tool's name, in either spelling, is the citing step's. */
function namesCiteValues(tool: ChatCompletionTool): boolean {
  if (tool.type !== 'function') return false;
  const name = tool.function.name;
  return name === CITE_VALUES_OPERATION_TYPE || name.endsWith(`__${CITE_VALUES_OPERATION_TYPE}`);
}

/**
 * The loop's guard (CV2a): a tools array that offers a tool named `cite_values`, in either spelling, with no citing step
 * to answer it, would send the model's call to `executeToolCall` and record it as a source's call; one that offers it
 * with a step must offer exactly the step's own tool. Refused before any request, and again for a replacement tools
 * array.
 */
function assertCiteAnswered(tools: readonly ChatCompletionTool[], citeStep: CiteStep | undefined): void {
  const named = tools.filter(namesCiteValues);
  if (!citeStep) {
    if (named.length > 0) throw new Error('runToolLoop: the tools array offers a tool named cite_values and no citing step answers it');
    return;
  }
  if (named.length !== 1 || named[0].type !== 'function' || named[0].function.name !== citeStep.toolName) {
    throw new Error('runToolLoop: a citing step needs exactly one tool named cite_values, its own');
  }
}

/** Whether a tool's name, in either spelling, is the present step's. */
function namesPresentResult(tool: ChatCompletionTool): boolean {
  if (tool.type !== 'function') return false;
  const name = tool.function.name;
  return name === PRESENT_RESULT_OPERATION_TYPE || name.endsWith(`__${PRESENT_RESULT_OPERATION_TYPE}`);
}

/**
 * The loop's guard (OF3a, criterion 5): a tools array that offers a tool named `present_result`, in either spelling,
 * with no present step to answer it, would send the model's call to `executeToolCall` and record it as a source's
 * call; one that offers it with a step must offer exactly the step's own tool. Refused before any request, and again
 * for a replacement tools array.
 */
function assertPresentAnswered(tools: readonly ChatCompletionTool[], presentStep: PresentStep | undefined): void {
  const named = tools.filter(namesPresentResult);
  if (!presentStep) {
    if (named.length > 0) {
      throw new Error('runToolLoop: the tools array offers a tool named present_result and no present step answers it');
    }
    return;
  }
  if (named.length !== 1 || named[0].type !== 'function' || named[0].function.name !== presentStep.toolName) {
    throw new Error('runToolLoop: a present step needs exactly one tool named present_result, its own');
  }
}

/**
 * The loop's guard (S3-B W2, A1): a tools array that offers `find_source` with no search step to answer it would
 * send the model's search to `executeToolCall`, and record it as a source's call. Refused before any request, and
 * again for a replacement tools array.
 */
function assertSearchAnswered(tools: readonly ChatCompletionTool[], searchStep: SearchStep | undefined): void {
  if (searchStep) return;
  if (tools.some((tool) => tool.type === 'function' && tool.function.name === FIND_SOURCE_OPERATION_TYPE)) {
    throw new Error('runToolLoop: the tools array offers find_source and no search step answers it; pass the routing\'s searchStep');
  }
}

/** What a load answers (#644 W1). */
export interface LoadStepResult {
  outcome: LoadOutcome;
  /** The tool message the model receives: one line of plain text, no JSON. */
  text: string;
  /** The next request's system prompt, when `outcome` is `loaded`. */
  systemPrompt?: string;
  /** The next request's tools, when `outcome` is `loaded`. */
  tools?: ChatCompletionTool[];
  /**
   * Whether a question was put to the reader about this load's source, on
   * this load or on the earlier load whose decision it reuses (S2-B, G0-B1 A;
   * the bundle's `trace.loadSpan.loadAsked`). Written as `tool.load_asked`
   * when defined; absent when the step cannot tell, and on a load that threw.
   */
  asked?: boolean;
  /**
   * The load was declined on the reader's answer about another source in its group (GR1-B part 2): recorded on the
   * tool call as `loadByGroup`, never on the span. Absent on every other load.
   */
  byGroup?: true;
  /**
   * Beside `byGroup` only: the run sent a call to this source before the answer (GR1-B flag 2). Recorded on the tool
   * call as `loadCalledBefore`, never on the span.
   */
  calledBefore?: true;
}

/** What the loop tells a load about where it was made. */
export interface LoadStepContext {
  /** The tool-calling round the load was made in, from 1. */
  iteration: number;
  /**
   * Report a just-in-time pause (#644 W2): the loop emits it as a
   * `consent_pause` event, carrying no iteration and nothing of the call. The
   * pause's key travels on that event only, never onto a span.
   */
  reportPause?: (pause: ConsentPausePayload) => void;
}

/**
 * The in-loop load step (#644 W1, ADR-0037). A call named `toolName` is the
 * instance's own step, not a source's tool: the loop hands its `alias` to
 * `load` instead of to `executeToolCall`, outside the per-call bound, and
 * applies what `load` answers to the next request.
 */
export interface LoadStep {
  /** The tool name the loop intercepts: `load_source`. */
  toolName: string;
  /** Answer a load. `alias` is the call's `alias` argument when it is a
   *  string, and `undefined` otherwise (an argument set that did not parse
   *  included). Expected not to throw; a throw is recorded `unavailable`. */
  load(alias: string | undefined, context: LoadStepContext): Promise<LoadStepResult>;
}

/** The hash of the system message `messages` opens with, as the
 *  `gen_ai.system_prompt_hash` attribute, or nothing when it opens with none. */
function systemPromptHashAttribute(messages: ChatCompletionMessageParam[]): Record<string, string> {
  const first = messages[0];
  return first?.role === 'system' && typeof first.content === 'string'
    ? { 'gen_ai.system_prompt_hash': traceHash(first.content) }
    : {};
}

/** The operation type a load call is recorded with: the value the harness
 *  reads a load span by (`tool.operation_type`). */
export const LOAD_SOURCE_OPERATION_TYPE = 'load_source';

/**
 * What the model is told when a load step threw (`LoadStep.load` is expected
 * not to). One line, no JSON, the same shape as a decline: the source cannot
 * be used for this question.
 */
const LOAD_FAILED_TEXT =
  'That source could not be loaded for this question, so nothing was loaded. Do not call load_source for it again. ' +
  'In your answer, say what could not be checked without it.';

/**
 * What the loop reports while it runs. Deliberately structural rather than
 * pre-rendered: reader-facing copy is a caller's concern, and two of the
 * three callers have no reader at all. `priorCalls` is the tool-call list as
 * it stood BEFORE the call being reported, which is what the progress
 * formatters take as context — carrying it means a caller can render
 * `tool_start` and `tool_complete` to the same string without keeping its own
 * shadow copy of the list.
 */
export type LoopEvent =
  | { type: 'tool_start'; iteration: number; call: ToolCallRecord; priorCalls: ToolCallRecord[] }
  | { type: 'tool_complete'; iteration: number; call: ToolCallRecord; priorCalls: ToolCallRecord[]; durationMs: number }
  /**
   * The source rejected the call (#384 P8, F2). `call` already carries
   * `failed`/`failureKind` — set at the catch site before this is emitted —
   * and `durationMs` is the time until the rejection. A distinct variant, not
   * `tool_complete` with a flag: "complete" is a claim, and a renderer's
   * exhaustive switch cannot compile until it says what a rejection looks
   * like. Until this existed the catch site recorded the failure and emitted
   * nothing, so no reader of these events could know the call had ended.
   */
  | { type: 'tool_failed'; iteration: number; call: ToolCallRecord; priorCalls: ToolCallRecord[]; durationMs: number; failureKind: ToolFailureKind }
  | { type: 'tool_result'; iteration: number; call: ToolCallRecord }
  | { type: 'thinking'; iteration: number }
  | { type: 'token_budget_exhausted'; cumulativeTokens: number }
  | { type: 'answering_turn'; tokenLimitExceeded: boolean }
  | { type: 'pass_through' }
  /**
   * A load of an Ask-first source paused to ask the reader (#644 W2), or
   * could not (`pause.holds` false). Emitted from inside the load, after the
   * pause's store entry is written and before it is polled; it names no
   * iteration, so every surface shows it as a step of its own.
   */
  | { type: 'consent_pause'; pause: ConsentPausePayload };

export interface ToolLoopOptions {
  /** Resolved by the caller, inside the caller's own error handling. */
  client: OpenAI;
  /** The string sent to the endpoint. */
  endpointModel: string;
  /** The identity this instance declares; trace attributes only. Defaults to `endpointModel`. */
  declaredModel?: string;
  /**
   * The model's catalog settings (#548) — `ModelIdentity.requestSettings`,
   * applied to EVERY request this loop makes, and the reasoning setting
   * recorded on each span that stands for one. Required, and `undefined` is a
   * value: a caller states that it has none rather than forgetting to pass
   * them, so a new caller cannot silently send a reasoning model the request
   * it refuses.
   */
  requestSettings: ModelRequestSettings | undefined;
  prompt: string;
  systemPrompt?: string;
  tools: ChatCompletionTool[];
  /**
   * The tool transport: source routing, and whatever else a caller still owns
   * about reaching a server. Portal injection and the per-call timeout are NOT
   * among them any more — they are the two options below. Receives the SAME
   * args object the record holds — see the constraint in this file's header.
   */
  executeToolCall: (name: string, args: Record<string, unknown>) => Promise<string>;
  /**
   * The target the transport's dispatch sends a called name to (S2-B F1,
   * npstorey/civic-ai-tools#309): the exposed name it resolves the name to,
   * over the selection the transport sends with, or `undefined` when it
   * refuses the name. A pack's call is decided once, from that target: the
   * pack's injection, its refusal, `mcp.pack_id` and the base check all read
   * the one answer, so a bare upstream name the dispatch resolves to a pack is
   * decided as the pack's aliased name is. A name it refuses is not a pack
   * call: neither refused by the pack's filter nor checked, while the record
   * still names the pack, and carries the arguments, the called name states.
   * Each caller supplies it beside its transport, from the same selection
   * (`dispatchTargetOf`,
   * `../mcp/registry.ts`; an in-loop routing's `dispatchTarget`). Omitted, the
   * called name decides, which agrees with the dispatch only for a transport
   * that sends with no selection; `pack-decision-entry-points.test.ts` lists
   * every caller and requires it.
   */
  dispatchTarget?: (toolName: string) => string | undefined;
  /**
   * Default portal for a Socrata `get_data` call whose arguments omit one.
   * Injected into the SAME args object the record holds, BEFORE the record,
   * the `tool_start` event and the `mcp_tool_call` span are built (#359), so
   * every consumer of the call sees what was actually sent.
   * Omitted = no injection; the loop passes arguments through untouched.
   */
  portal?: string;
  /**
   * The one Socrata portal a locked instance serves (#436, ruling D7), or omitted when
   * the instance is not locked. When set, a `get_data` call naming another
   * portal (through `portal` or its alias `domain`) and a `fetch` whose
   * identifier names another portal are refused here as rejected calls: the
   * call is recorded and spanned as the model made it, marked failed, never
   * handed to `executeToolCall`, and the model is sent
   * `describeToolFailureForLlm`'s copy for a lock refusal. `portalOutsideLock`
   * (`../portal-lock.ts`) decides which calls. Only the three query routes set
   * it; replay never does, since a replay's portal comes from its record.
   * Omitted = no lock; every call runs as before.
   */
  lockedPortal?: string;
  /**
   * Per-tool-call timeout in milliseconds. The call is raced against it and
   * the timer is cleared in a `finally`, once, here (#352).
   * Omitted = unbounded, the same idiom `maxCumulativeTokens` above uses.
   */
  toolTimeoutMs?: number;
  /** Tool-calling rounds before the loop gives up and asks for an answer. */
  maxIterations?: number;
  /**
   * The token limit on every request this loop makes — sent as `max_tokens`,
   * or under the name `requestSettings` derives (`modelRequestParameters`).
   */
  maxTokens?: number;
  /** Cumulative token budget. Omitted = unbounded. */
  maxCumulativeTokens?: number;
  /** Bound on a single tool result fed back as context: on its body, which the `[Truncated: ...]` line follows. */
  maxToolResultChars?: number;
  /** Whether the final answering turn streams. Only that turn is affected. */
  finalTurn?: 'blocking' | 'stream';
  /**
   * Optional pacing for the pass-through path — the run that ended with a
   * genuine answer and needs no extra model call. A caller with a reader
   * delivers that answer in chunks so it arrives like the streamed one;
   * omitted, the content is simply returned.
   */
  passThroughDelivery?: { chunkChars: number; delayMs: number };
  onDelta?: (delta: string) => void;
  onEvent?: (event: LoopEvent) => void;
  trace?: TraceContext;
  /**
   * The in-loop load step (#644 W1). Omitted, every call goes to
   * `executeToolCall` and every request carries `systemPrompt` and `tools`,
   * as before in-loop routing existed. Given, a call named
   * `loadStep.toolName` is answered by `loadStep.load`, recorded as a tool
   * call with operation type `load_source` and its outcome, spanned with
   * `tool.load_outcome` and never `error`, and a `loaded` answer replaces the
   * system message and the tools array from the next request on. Each
   * `llm_inference` span then states its own request's system prompt hash.
   */
  loadStep?: LoadStep;
  /**
   * The in-loop search step (S3-B W2). Omitted, no call is a search, and a tools array that offers `find_source` is
   * refused before any request. Given, a call named `searchStep.toolName` is answered by `searchStep.search`,
   * recorded as a tool call with operation type `find_source`, `searchOutcome` and `searchHits`, spanned with
   * exactly `tool.search_query`, `tool.search_outcome`, `tool.search_hits` (on `searched`) and `tool.duration_ms`
   * beside the call's name, type and arguments, and never `error` or a source's attribute; what it answers replaces
   * the system message and the tools array from the next request on.
   */
  searchStep?: SearchStep;
  /**
   * The present step (OF3a, website #810), in a run asked in a map format. Omitted, no call is a present call, no
   * result is kept, and a tools array that offers `present_result` is refused before any request: every request is
   * what it was before formats existed. Given, the loop keeps each source call's whole result for the run, a call
   * named `presentStep.toolName` is answered by `presentStep.present`, recorded with operation type `present_result`
   * and `presentOutcome`, and spanned with exactly `tool.present_outcome` and `tool.duration_ms` beside the call's
   * name, type and arguments, and never `error` or a source's attribute.
   */
  presentStep?: PresentStep;
  /**
   * The citing step (CV2a, website #837), in a run with the cited-values setting on. Omitted, no call is a citing
   * call, no row is numbered, the answer is delivered as written, and a tools array that offers `cite_values` is refused
   * before any request: every request is the base's. Given, the loop keeps each source call's whole result for the run,
   * begins every answer with its call's number, hands the model each source result as `citeStep.forModel` writes it,
   * answers a call named `citeStep.toolName` with `citeStep.cite`, recorded with operation type `cite_values` and
   * `citeOutcome` and spanned with exactly `tool.cite_outcome` and `tool.duration_ms` beside the call's name, type and
   * arguments, and on the ordinary path delivers `citeStep.write` of the text as written.
   */
  citeStep?: CiteStep;
  /**
   * The base check this run applies before each pack call (S2-B P3R,
   * `../mcp/base-check.ts`). Omitted, the core makes its own for the run, so
   * every caller's pack calls are checked; a test passes one to inject the
   * read or the clock. Never passed to skip the check.
   */
  checkBase?: BaseCheck;
  /** Label for this loop's operator log lines. */
  logContext?: string;
}

export interface ToolLoopResult {
  content: string;
  toolCalls: ToolCallRecord[];
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
  durationMs: number;
  iterations: number;
  tokenLimitExceeded: boolean;
  /** Content was delivered through `onDelta` as it was produced. */
  streamed: boolean;
  /** The #334 answering turn was needed — an extra model call was made. */
  answeringTurnTaken: boolean;
}

const DEFAULT_MAX_ITERATIONS = 20;
const DEFAULT_MAX_TOKENS = 4000;
const DEFAULT_MAX_TOOL_RESULT_CHARS = 50_000;

/**
 * A final turn that ANNOUNCES a query instead of answering it (#319).
 *
 * The tool-call loop treats any assistant message carrying no `tool_calls` as
 * the final answer. When the model narrates its next step in prose instead of
 * emitting the call, that narration becomes the published answer. The measured
 * case: eight tool calls completed, then 235 characters ending "...I'll query
 * the fraction of records that close within 14 and 30 days per type". The
 * notebook validated. The record was publishable. It is a statement of intent
 * to run a query that was never run, published under the same signature and
 * the same visual treatment as a real finding, and a reader cannot tell the
 * two apart.
 *
 * THE RULE. A final message fails the output contract when BOTH hold:
 *
 *   1. it COMMITS, in the first person, to a data step it has not taken
 *      ("I'll query...", "Let me check...", "Next I'll compute..."), and
 *   2. the whole message is shorter than `ANNOUNCEMENT_MAX_CHARS`.
 *
 * Commitment rather than offer is the first half's whole point. "I can pull
 * the 30-day rates too" and "would you like me to..." offer further work
 * AFTER answering; they are not matched, and must not be. Only forms that
 * assert the model is about to act are.
 *
 * The length bound is the conservatism. A long answer that closes with an
 * aside has already answered, and re-asking it would cost a model call and a
 * rewrite for nothing. The measured narration was 235 characters; 600 leaves
 * room for a wordier one while sitting below any message that has actually
 * summarized findings and cited a source.
 *
 * WHAT THIS DELIBERATELY DOES NOT DO is inspect the answer's substance — no
 * citation check, no "must reference a computed value" (#333). The output
 * contract's only concrete requirement is citation, and a citation gate has no
 * measured definition yet; a wrong one re-asks correct answers, which is a
 * failure that looks like rigour. The distinction drawn here is the narrower
 * one #319 is actually about: answering rather than announcing.
 *
 * COST WHEN WRONG, in each direction. A false positive costs one extra model
 * call and a re-worded answer — a real cost, which is why both conjuncts are
 * required rather than either alone. A false negative publishes a statement of
 * intent as a signed finding. The second is much worse, but not so much worse
 * that the rule should be loose.
 *
 * Not to be confused with `detectIncompleteResponse` in
 * components/shared/McpResponseDisplay.tsx, which is display-only and matches
 * the opposite admission — a model saying it could NOT finish. None of its
 * patterns fire on a confident announcement, which is why #319 reached the
 * reader with no banner at all. If a second caller ever needs this predicate,
 * export it toward that one rather than growing a parallel matcher.
 */
const ANNOUNCEMENT_MAX_CHARS = 600;

/**
 * First-person commitment, then a data-acquisition or computation verb within
 * two words. `let me` carries a negative lookahead for "know", because "let me
 * know if you want the monthly breakdown" is a courtesy at the end of a real
 * answer, not a plan. No `g` flag: this is shared module state and `test()`
 * would otherwise carry `lastIndex` between calls.
 */
const DATA_STEP_COMMITMENT =
  /(?:\bi['’]?ll\b|\bi\s+will\b|\bi['’]?m\s+going\s+to\b|\bi\s+am\s+going\s+to\b|\bi\s+need\s+to\b|\bi\s+plan\s+to\b|\bi\s+intend\s+to\b|\bi['’]?m\s+about\s+to\b|\bi\s+am\s+about\s+to\b|\blet\s+me\b(?!\s+know)|\blet['’]?s\b|\bnext,?\s+i\b|\bnow\s+i\b|\bthen\s+i\b)(?:\s+\w+){0,2}\s+(?:quer(?:y|ies|ying)|fetch(?:ing)?|retriev\w*|re-?run(?:ning)?|run(?:ning)?|pull(?:ing)?|request(?:ing)?|check(?:ing)?|search(?:ing)?|count(?:ing)?|calculat\w*|comput\w*|analyz\w*|analys\w*|examin\w*|inspect(?:ing)?|compar\w*|aggregat\w*|cross-?\s?referenc\w*|look(?:ing)?\s+(?:at|up|into))\b/i;

/**
 * True when `content` announces work the model has not done rather than
 * answering. An absent or blank message is NOT this: "no answer at all" is a
 * separate condition at the call site, handled by the same path but for its
 * own reason.
 */
export function announcesUnrunWork(content: string | null | undefined): boolean {
  const text = content?.trim();
  if (!text) return false;
  if (text.length >= ANNOUNCEMENT_MAX_CHARS) return false;
  return DATA_STEP_COMMITMENT.test(text);
}

/**
 * The output contract, stated ONCE (#343).
 *
 * The previous wording ("Based on all the data you have collected from the
 * tool calls above, please provide a comprehensive answer to my original
 * question. Summarize the key findings.") asked for an answer but never said
 * that announcing one does not count — which is the exact failure being
 * corrected, so it is now said outright, along with the fact that this turn is
 * the published one.
 *
 * It is the only place this loop tells the model what an answer must be. The
 * abort message below deliberately reports a FACT (a tool call was not run)
 * and says nothing about what to write: two paraphrases of one contract meant
 * editing either gave no reason to look at the other, and the older paraphrase
 * was the wording this one was written to replace.
 *
 * Source identifiers are named by KIND, not by source: this string is the
 * app's own copy and stays free of any particular server's vocabulary.
 */
const FINAL_ANSWER_REQUEST =
  'This is the final turn: no further tool calls will be made, and what you write now is the ' +
  'published answer. Answer my original question using only the data already collected above. ' +
  'Do not describe a query you plan to run or a step you intend to take next — a statement of ' +
  'intent is not an answer. State the findings themselves, and cite the source of each figure ' +
  '(dataset ID, variable DCID plus source dataset, or resource UUID plus dataset title). If the ' +
  'data collected is not enough to answer, say so plainly and state what it does show.';

/**
 * What a `tool_call_id` the loop never ran gets answered with. A statement of
 * fact only — see `FINAL_ANSWER_REQUEST` above for why it says nothing about
 * how to answer.
 *
 * #343 measured the arm this replaces: a `'Token budget exceeded'` variant
 * could never be selected, because the token-limit break can only happen after
 * the assistant turn is already in the transcript with its tool calls already
 * answered by real results, which is exactly the condition under which no
 * abort message is written at all. One live arm, one reachable state.
 */
const UNRUN_TOOL_CALL_NOTE =
  'This tool call was not run: the tool-call limit for this query was reached.';

/**
 * Map a thrown tool-call error onto the notebook's failure vocabulary (#321).
 *
 * `classifyStreamError` is the app's classifier for the same error shapes, so
 * failure is classified ONCE, in one place, rather than re-derived downstream
 * from prose. The mapping is narrowing and deliberately lossy:
 * `ToolFailureKind` describes what a notebook reader needs to know about ONE
 * request, so the six kinds that describe a whole query rather than a single
 * tool call — this app's own rate limit, the two model-credential kinds,
 * notebook execution — collapse into `unknown` rather than being asserted as
 * something more specific than was measured (design-principles.md Principle 3).
 *
 * `connection` joins `mcp_unavailable`: to a reader deciding whether to re-run
 * the notebook, "the source could not be reached" is the same fact either way.
 *
 * WHAT THIS SITE DID NOT SEND is read from the error's type, before the
 * classifier and never from a message: a source's own error can carry any
 * words. The five refusals made before a request are `refused_before_send`
 * (website #756): arguments that do not parse, a portal outside the lock, a
 * pack's fixed values, the CKAN server's one-statement rule, and a bare name
 * two sources share. So is a call to a hosted source that had already stopped
 * sending, which this site's bridge answered itself (website #927); the call the
 * source's data service refused was sent, and is `unavailable`. A tool name no
 * source has is a further refusal made before a request
 * (`../mcp/registry.ts`), and it stays `unavailable`, the kind the
 * published guidance documents for it. `unknown` is what is left: a call a
 * source answered with an error, or a failure this app cannot place.
 */
function toolFailureKindOf(error: unknown): ToolFailureKind {
  // S2-B P3R: a pack call whose base did not match its pins, recognised by
  // type before any classification: nothing was sent (bundle revision 4).
  if (error instanceof BaseChangedError) return 'base_changed';
  if (
    error instanceof MalformedToolArgumentsError ||
    error instanceof PortalLockedCallError ||
    error instanceof PackFilterRefusedError ||
    error instanceof SqlStatementRefusedError ||
    (error instanceof SourceStoppedError && !error.sent) ||
    ambiguousToolNameOf(error) !== null
  ) return 'refused_before_send';
  switch (classifyStreamError(error)) {
    case 'mcp_timeout':
      return 'timeout';
    case 'mcp_unavailable':
    case 'connection':
      return 'unavailable';
    case 'mcp_not_configured':
      return 'not_configured';
    // R6 W1: the dispatch refused a call to a source the run was not offered.
    case 'not_offered':
      return 'not_offered';
    default:
      return 'unknown';
  }
}

/**
 * Race one tool call against its bound, and clear the timer in a `finally` —
 * once, here (#352).
 *
 * Three shapes of this existed on the caller side and only one of them was
 * right: `replay-loop.ts` cleared in a `finally`, `compare-stream/route.ts`
 * and `query-notebook/route.ts` armed a 45-second timer per tool call and
 * never cleared it (a call that answered in 200 ms left a timer holding the
 * event loop for the rest of the bound), and `/api/compare` had no bound at
 * all. The timer is a property of making a bounded call, not of being a
 * particular caller, so it lives with the call.
 *
 * No bound is `undefined`, not a number: a default here would hand every
 * caller a ceiling it never chose and make "unbounded" inexpressible.
 *
 * The message keeps the wording every caller-side copy used, because
 * `classifyStreamError` reads it — "timed out" is what makes the recorded
 * failure `timeout` rather than `unknown`. It never reaches a reader or the
 * model: `describeToolFailureForLlm` restates it (#154).
 */
async function boundToolCall(
  call: Promise<string>,
  name: string,
  timeoutMs: number | undefined,
): Promise<string> {
  if (timeoutMs === undefined) return call;

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      call,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`MCP tool "${name}" timed out after ${timeoutMs / 1000}s`)),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * The failure raised for a tool call whose arguments the endpoint sent as
 * something other than valid JSON (#349).
 *
 * The text is this app's own, not the parser's. A `SyntaxError` message quotes
 * the malformed bytes back, and those bytes are endpoint-supplied: routing
 * them through `classifyStreamError` would let them steer the classification,
 * and any of them reaching a `tool` message would put raw text in front of the
 * model. Neither happens: this Error classifies to `generic`, and the call is
 * recorded `refused_before_send` by this type (`toolFailureKindOf`, #756),
 * since nothing was sent for it.
 */
class MalformedToolArgumentsError extends Error {
  constructor() {
    super('The tool call arguments could not be parsed.');
    this.name = 'MalformedToolArgumentsError';
  }
}

/**
 * The span attributes recording what the endpoint said it used, next to what
 * this instance declared (website#30 P3, E5 — G0 D3: record both, warn, never
 * gate).
 *
 * `gen_ai.request.model` carries the DECLARED identity, not the wire string.
 * The trace is inside the signed package, so the rule that governs
 * `cost.model` governs it too: a deployment alias is the operator's private
 * label and does not go into a public record. `gen_ai.response.model` is the
 * endpoint's own report, which is the only half of the pair this app does not
 * choose — and having both under one signature is what lets a reader check the
 * declaration against the report without trusting either of us.
 *
 * A mismatch is a disclosure, not a failure. It is normal and benign (an
 * endpoint answering `gpt-4o-2024-11-20` for a request that said `gpt-4o`),
 * and where it is not benign the record now carries the evidence either way.
 * Gating on it would turn a routing detail into a lost answer.
 */
export function responseModelAttributes(
  declared: string,
  reported: string | undefined,
  context: string,
): Record<string, string> {
  if (!reported) return {};
  if (reported !== declared) {
    console.warn(
      `[stream:${context}] endpoint reported a different model than this instance declares`,
      { declared, reported },
    );
  }
  return { 'gen_ai.response.model': reported };
}

/**
 * The span attribute recording the reasoning setting a request carried
 * (#548, ruling D3).
 *
 * THE PROJECT'S OWN NAME, NOT OPENTELEMETRY'S. The GenAI conventions every
 * span here declares (`otel.semconv.version` 1.30.0, from
 * `CIVICAITOOLS_TRACE_CONFIG`) define no reasoning attribute; the v1.30.0
 * span, OpenAI and registry texts were read for one on 2026-10-02 and do not
 * mention reasoning at all. Later GenAI conventions, now kept in their own
 * repository, define `gen_ai.request.reasoning.level` at "development"
 * status. That is where this moves when the declared version does: a
 * `gen_ai.*` name the declared version does not define would be a claim about
 * that version, and its eventual definition could differ from this one.
 */
export const REASONING_EFFORT_ATTRIBUTE = 'civic.request.reasoning_effort';

/**
 * The reasoning setting as a span attribute: the value exactly as sent as
 * `reasoning_effort` — `none` recorded as `none` — and NO KEY AT ALL when the
 * entry sets none. The trace is inside the signed package, so a default here
 * would state, under a signature, a setting no request carried; and an
 * attribute built with an `undefined` value survives as a valueless pair (see
 * `responseTokenAttributes` below), hence the conditional spread.
 */
export function reasoningEffortAttributes(
  settings: ModelRequestSettings | undefined,
): Record<string, string> {
  return settings?.reasoningEffort !== undefined
    ? { [REASONING_EFFORT_ATTRIBUTE]: settings.reasoningEffort }
    : {};
}

/**
 * The token counts an endpoint actually reported, as span attributes — and
 * NOTHING when it reported none (#312).
 *
 * The trace goes INSIDE the signed record package, so `prompt_tokens: 0` on a
 * call the endpoint said nothing about is a false statement under a signature:
 * it asserts that zero tokens were consumed — a measurement — when the truth
 * is that no measurement was taken. Wave N4 P3 fixed exactly this one layer up
 * for `cost.promptTokens` (`packager.ts`: "Zero is not a measurement… Absent
 * usage is now absent"), which left a package able to carry `cost` with the
 * counts correctly absent while the span beside it claimed zero. This is that
 * same rule, on the span.
 *
 * OMISSION MEANS THE KEY IS NEVER BUILT — not that its value is `undefined`.
 * `TraceBuilder` turns an attribute record into an ARRAY of `{key, value}`
 * pairs via `Object.entries`, so a key whose value is `undefined` does not
 * disappear the way an object property would: it survives as
 * `{"key":"gen_ai.response.prompt_tokens","value":{}}`, measured, and the JCS
 * canonicalizer keeps it, because the only thing it drops is the `undefined`
 * INSIDE the value object. A valueless attribute under the signature is worse
 * than the zero it replaced. Hence the conditional spread: the key exists only
 * when there is a number to put in it.
 *
 * A GENUINE ZERO IS STILL A MEASUREMENT, so the test is presence, not truth.
 * A falsy check here would erase an endpoint that really did report
 * `prompt_tokens: 0` — the same defect pointing the other way.
 * `Number.isFinite` is the outer bound: a count arriving as a string, a `NaN`
 * or an `Infinity` is not a measurement either, and `"NaN"` asserted in a
 * signed trace is the failure this function exists to prevent.
 *
 * The two counts are independent. An endpoint reporting one and not the other
 * gets one attribute — not two, and not none.
 *
 * Deliberately not exported. The loop is the only thing that builds these
 * spans, and the acceptance suite asserts the property over the trace the real
 * loop finalizes rather than over this function's return value: a helper that
 * is right in isolation and called at two of three sites is exactly the shape
 * #312 was in.
 */
function responseTokenAttributes(
  usage: { prompt_tokens?: number; completion_tokens?: number } | null | undefined,
): Record<string, number> {
  const promptTokens = reportedCount(usage?.prompt_tokens);
  const completionTokens = reportedCount(usage?.completion_tokens);
  return {
    ...(promptTokens !== undefined ? { 'gen_ai.response.prompt_tokens': promptTokens } : {}),
    ...(completionTokens !== undefined ? { 'gen_ai.response.completion_tokens': completionTokens } : {}),
  };
}

/**
 * One token count as the endpoint reported it, or `undefined` if it reported
 * none. The single place this module decides what counts as "reported" — see
 * `responseTokenAttributes` above for why the bound is `Number.isFinite` and
 * not truthiness.
 */
function reportedCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * Bound one tool result before it is fed back as context, keeping what is fed
 * back READABLE (#331) and keeping it INSIDE THE BUDGET (#355).
 *
 * A bare JSON array was the only shape this recognised. A paginated envelope —
 * `{"data": [...], "total_rows": N}` — is not an array, so an oversized one
 * fell through to raw character truncation and was cut mid-record: the model
 * received a fragment ending inside a string, with no marker telling it that
 * anything had been dropped, and built its answer on whatever it made of that.
 * Measured on the issue's own 296,028-character envelope: 50,042 characters
 * out, not parseable, no marker.
 *
 * Both structured branches drop whole rows and say so. The envelope branch
 * re-emits the envelope with its other fields intact, so `total_rows` still
 * tells the model how large the matching set upstream was while `data` shows
 * how much of it is actually here.
 *
 * The output contract, for every branch: a body the model can read, followed
 * by one `[Truncated: ...]` line saying what was dropped. The character bound
 * is on the body, not on the marker — and the marker appears only when rows
 * were actually dropped.
 *
 * WHY THE BOUND IS MEASURED ON THE ASSEMBLED STRING. The first version of the
 * row-dropping branch sized the kept-row count from `rows[0]` alone. Socrata's
 * SODA JSON omits the columns a record has no value for, so a sparse record at
 * the head of a page of full ones is an ordinary response — and it made every
 * row look that small. Measured at `45aa6c0` with a 50,000-character budget on
 * a 3,000-row page with one 62-character first row and 569-character rows
 * after it: 444,691 characters fed back, 8.9 times the budget. Sizing against
 * a sample can only ever be right for the one shape the sample matches.
 */
export function truncateToolResult(result: string, maxChars: number, declaration?: RowsDeclaration): string {
  if (result.length <= maxChars) return result;

  try {
    const parsed: unknown = JSON.parse(result);
    const found = findRows(parsed, declaration);
    if (found !== undefined && found.rows.length > 0) {
      const bounded = boundedRows(found.rows, maxChars, (kept) => JSON.stringify(withRowsAt(parsed, found.path, kept)));
      if (bounded !== undefined) return bounded;
    }
  } catch {
    // Not JSON — fall through to raw truncation
  }

  return result.slice(0, maxChars) +
    `\n[Truncated: result was ${result.length} characters]`;
}

/**
 * One bounded body plus, if and only if rows were dropped, the marker saying
 * so — or `undefined` when even zero rows will not fit, which sends the caller
 * to raw truncation rather than letting the bound break.
 *
 * THE MARKER IS CONDITIONAL BECAUSE IT IS A CLAIM. A result can exceed the
 * budget as it arrives and fit once re-serialised — a pretty-printed page is
 * the ordinary case — and the earlier version announced `showing 300 of 300
 * rows` on exactly that input. A model told rows were dropped may caveat a
 * complete answer, or spend another call re-querying data it already has.
 */
function boundedRows(
  rows: unknown[],
  maxChars: number,
  render: (kept: unknown[]) => string,
): string | undefined {
  const kept = keepRowsWithinBudget(rows, maxChars, render);
  const body = render(kept);
  if (body.length > maxChars) return undefined;
  if (kept.length === rows.length) return body;
  return `${body}\n[Truncated: showing ${kept.length} of ${rows.length} rows]`;
}

/**
 * The longest leading run of `rows` whose RENDERED body fits `maxChars`.
 *
 * `render` assembles the body the model will actually receive — the bare array
 * or the whole envelope — so the framing and the envelope's other fields are
 * counted, not estimated. Its length grows monotonically with the number of
 * rows, which is what makes the search below valid.
 *
 * The search doubles and then bisects, so its cost tracks the number of rows
 * KEPT rather than the number received: a 200,000-row page that yields 90 rows
 * renders a few hundred rows, not 200,000.
 *
 * ZERO ROWS IS A REAL ANSWER, not a failure. When one row does not fit the
 * budget the model is handed the envelope with an empty `data`, its
 * `total_rows` intact and `showing 0 of N rows`, which is a signal it can act
 * on — narrow the query, ask for fewer columns. The version this replaces kept
 * a floor of five rows that could exceed the budget by any factor, and a floor
 * that breaks the bound is not a floor, it is the defect.
 */
function keepRowsWithinBudget(
  rows: unknown[],
  maxChars: number,
  render: (kept: unknown[]) => string,
): unknown[] {
  const fits = (count: number) => render(rows.slice(0, count)).length <= maxChars;

  if (fits(rows.length)) return rows;

  // Double until a count does not fit; `low` is the largest count known to fit.
  let low = 0;
  let high = 1;
  while (high < rows.length && fits(high)) {
    low = high;
    high *= 2;
  }
  if (high > rows.length) high = rows.length;

  // Bisect (low, high): low fits, high does not.
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (fits(mid)) low = mid;
    else high = mid;
  }
  return rows.slice(0, low);
}

/**
 * Extract `{rows, columns}` from a tool result, its rows found by the one rule
 * (`findRows`, `result-rows/rows.ts`; the declared path when the call's tool
 * has one). Socrata (and any MCP server that paginates) answers with an
 * envelope — `{ data: [...], total_rows: N }` — not a bare array, so a
 * bare-array-only check silently reported nothing for every such call (#322).
 *
 * `rows` is what THIS CALL actually delivered — the list's length — never
 * `total_rows`. `total_rows` is the size of the matching set upstream; a capped
 * page can return far fewer rows than that, and every downstream reader of
 * `resultSummary.rows` means "how much data flowed through this call," not
 * "how large is the source dataset." Reporting `total_rows` there would claim
 * the model analyzed rows it never saw.
 */
export function summarizeToolResult(result: string, declaration?: RowsDeclaration): { rows: number; columns: number } | undefined {
  try {
    const found = findRows(JSON.parse(result) as unknown, declaration);
    if (!found) {
      // Not rows by the one rule (`result-rows/rows.ts`): a metadata or
      // metrics payload, an envelope with no rows where they are looked for,
      // or a list whose elements are not all objects that are not lists
      // (G1-5) — skip, `resultSummary` stays unset.
      return undefined;
    }
    const { rows } = found;
    if (rows.length === 0) {
      // A valid, empty result set is a real answer ("no matching records"),
      // not a parse failure — worth distinguishing from the silent-skip cases
      // so a zero-row response is diagnosable rather than indistinguishable
      // from "did not parse."
      return { rows: 0, columns: 0 };
    }
    return { rows: rows.length, columns: Object.keys(rows[0]).length };
  } catch {
    return undefined;
  }
}

/** The source's own cut of a tool result, by its declaration (`serverCutOf`); `undefined` for a result that is not
 *  JSON, as `summarizeToolResult` reads none. */
function serverCutOfResult(result: string, declaration?: RowsDeclaration): { kept: number; of: number } | undefined {
  if (!declaration?.cut) return undefined;
  try {
    return serverCutOf(JSON.parse(result) as unknown, declaration);
  } catch {
    return undefined;
  }
}

export async function runToolLoop(options: ToolLoopOptions): Promise<ToolLoopResult> {
  const {
    client,
    endpointModel,
    declaredModel = options.endpointModel,
    requestSettings,
    prompt,
    systemPrompt,
    tools,
    executeToolCall,
    dispatchTarget,
    portal,
    lockedPortal,
    toolTimeoutMs,
    maxIterations = DEFAULT_MAX_ITERATIONS,
    maxTokens = DEFAULT_MAX_TOKENS,
    maxCumulativeTokens,
    maxToolResultChars = DEFAULT_MAX_TOOL_RESULT_CHARS,
    finalTurn = 'blocking',
    passThroughDelivery,
    onDelta,
    onEvent,
    trace,
    loadStep,
    searchStep,
    presentStep,
    citeStep,
    checkBase = createBaseCheck({ read: readBase }),
    logContext = 'model-loop',
  } = options;

  const startTime = Date.now();
  const toolCalls: ToolCallRecord[] = [];
  // Each call's whole result, by its position in `toolCalls`, kept only for a present step (OF3a): the model sees a
  // truncated result, and the step reads the rows the source returned.
  const results: (string | undefined)[] = [];
  // Where each kept result holds its rows (`rowsDeclarationForTool`, `result-rows/declarations.ts`), by the same
  // position, for the steps that read them; `undefined` for today's rule.
  const rowsDeclarations: (RowsDeclaration | undefined)[] = [];
  // OF3-FX1 (website #810): under a present step every answer the model receives begins with its call's number, the
  // position `toolCalls.push` returns, so the AI names a call by the number it was shown instead of counting. With no
  // present step every answer is sent as before. A source's result is cut to the bound less the number's line, so the
  // number is never cut. The bound is on the body: when rows are dropped, the `[Truncated: showing N of M rows]` line
  // follows the body, outside the bound, so an answer can pass `maxToolResultChars` by that line's length (measured on
  // a CKAN result at the 50,000-character default: 50,006 characters sent; `result-rows/rows.test.ts`, S1-4).
  // CV2a (website #837): the citing step numbers calls the same way, one `[call N]` line for both steps.
  const numberedCalls = Boolean(presentStep || citeStep);
  const numbered = (position: number, text: string): string => (numberedCalls ? `${callNumberLine(position)}${text}` : text);
  // Under the citing step the model receives each source result with its rows numbered (`citeStep.forModel`), cut to
  // the bound less the number's line and the field's note, and the loop keeps how many rows it was shown, by position,
  // so the step refuses a row number the model was not shown (CV1a-14 = A).
  const shownRows: (number | undefined)[] = [];
  const boundedAnswer = (position: number, result: string, declaration: RowsDeclaration | undefined): string => {
    if (citeStep) {
      const { text, note } = citeStep.forModel(result, declaration);
      const head = `${callNumberLine(position)}${note}`;
      const bounded = truncateToolResult(text, maxToolResultChars - head.length, declaration);
      shownRows[position - 1] = rowsShown(bounded, declaration);
      return `${head}${bounded}`;
    }
    return presentStep
      ? numbered(position, truncateToolResult(result, maxToolResultChars - callNumberLine(position).length, declaration))
      : truncateToolResult(result, maxToolResultChars, declaration);
  };
  const emit = (event: LoopEvent) => onEvent?.(event);

  const messages: ChatCompletionMessageParam[] = [];
  if (systemPrompt) {
    messages.push({ role: 'system', content: systemPrompt });
  }
  messages.push({ role: 'user', content: prompt });

  // What the next request carries. Under a load step a `loaded` answer
  // replaces both (#644 W1); otherwise they are `systemPrompt` and `tools` on
  // every request, as they always were.
  let requestTools = tools;
  assertSearchAnswered(tools, searchStep);
  assertPresentAnswered(tools, presentStep);
  assertCiteAnswered(tools, citeStep);
  const replaceSystemPrompt = (text: string) => {
    if (messages[0]?.role === 'system') messages[0] = { role: 'system', content: text };
    else messages.unshift({ role: 'system', content: text });
  };

  // First call — check if tools are needed (non-streaming, to see tool_calls)
  let llmSpanId = trace?.builder.startSpan('llm_inference', trace.parentSpanId, {
    'gen_ai.system': getGenAiSystem(),
    'gen_ai.request.model': declaredModel,
    ...(trace.systemPromptHash ? { 'gen_ai.system_prompt_hash': trace.systemPromptHash } : {}),
    'gen_ai.inference_index': 0,
    ...reasoningEffortAttributes(requestSettings),
  });
  let response = await client.chat.completions.create({
    model: endpointModel,
    messages,
    tools,
    tool_choice: 'auto',
    ...modelRequestParameters(requestSettings, maxTokens),
  });
  if (llmSpanId) {
    trace!.builder.endSpan(llmSpanId, {
      ...responseTokenAttributes(response.usage),
      ...responseModelAttributes(declaredModel, response.model, logContext),
    });
  }

  let iterations = 0;
  let cumulativeTokens = response.usage?.total_tokens || 0;
  let cumulativePromptTokens = response.usage?.prompt_tokens || 0;
  let cumulativeCompletionTokens = response.usage?.completion_tokens || 0;
  let tokenLimitExceeded = false;
  /**
   * True when `response`'s message is ALREADY in `messages`. The loop pushes
   * each assistant turn before executing its tools, so the token-limit break
   * below leaves the loop with the final message already in the transcript,
   * its tool calls already answered with real results. The terminal block
   * must not push it a second time: that would duplicate the assistant turn
   * and answer the same `tool_call_id` twice, which is a malformed request.
   */
  let lastMessageAlreadyInTranscript = false;

  // Handle tool calls iteratively
  while (response.choices[0]?.message?.tool_calls && iterations < maxIterations) {
    const assistantMessage = response.choices[0].message;
    const pendingCalls = assistantMessage.tool_calls;
    messages.push(assistantMessage);
    lastMessageAlreadyInTranscript = true;

    if (!pendingCalls) break;

    const currentIteration = iterations + 1;

    for (const toolCall of pendingCalls) {
      if (toolCall.type !== 'function') continue;

      const name = toolCall.function.name;
      /**
       * #349: the parse sits INSIDE the failure path rather than upstream of
       * it. The endpoint chooses these bytes, and an unparseable set used to
       * throw straight out of the loop — past the failure record, past
       * `describeToolFailureForLlm`, ending a query that may already have
       * completed several successful calls. A malformed argument set is now
       * one failed tool call, handled exactly as an unreachable data source
       * is: recorded, described to the model, run continues.
       */
      let argumentsMalformed = false;
      let args: Record<string, unknown> = {};
      try {
        const parsed: unknown = JSON.parse(toolCall.function.arguments);
        if (parsed !== null && typeof parsed === 'object') {
          args = parsed as Record<string, unknown>;
        } else {
          // `null`, a number, a bare string: valid JSON that is not an
          // argument set. It parses and then breaks the first reader that
          // touches a property, which is the same failure one step later.
          argumentsMalformed = true;
        }
      } catch {
        argumentsMalformed = true;
      }

      /**
       * THE LOAD STEP (#644 W1). A `load_source` call is the instance's own
       * step: it is answered here, never by `executeToolCall` and never under
       * the per-call bound, and no source sees it. It is still a tool call
       * like any other in the record, at its position in `toolCalls` (a call
       * is paired to its span by index downstream), with a span the harness
       * reads by its operation type: `tool.load_outcome`, never `error`, and
       * no source attribute, since none answered it.
       *
       * A load of an Ask-first source may pause to ask the reader (#644 W2):
       * it holds here, outside the per-call bound, for up to a minute, and
       * the span's duration includes the hold. The pause reaches the reader
       * as a `consent_pause` event and reaches the span only as the outcome.
       */
      if (loadStep && name === loadStep.toolName) {
        const alias = !argumentsMalformed && typeof args.alias === 'string' ? args.alias : undefined;
        const loadEntry: ToolCallRecord = {
          name,
          args,
          operationType: LOAD_SOURCE_OPERATION_TYPE,
          reason: generateToolReason(args, name),
        };
        const loadPosition = toolCalls.push(loadEntry);
        results.push(undefined);
        const loadPriorCalls = toolCalls.slice(0, -1);
        emit({ type: 'tool_start', iteration: currentIteration, call: loadEntry, priorCalls: loadPriorCalls });
        const loadSpanId = trace?.builder.startSpan('mcp_tool_call', trace.parentSpanId, {
          'tool.name': name,
          'tool.operation_type': LOAD_SOURCE_OPERATION_TYPE,
          'tool.arguments': JSON.stringify(args),
        });
        const loadStartTime = Date.now();
        let answer: LoadStepResult;
        try {
          answer = await loadStep.load(alias, {
            iteration: currentIteration,
            reportPause: (pause) => emit({ type: 'consent_pause', pause }),
          });
        } catch {
          answer = { outcome: 'unavailable', text: LOAD_FAILED_TEXT };
        }
        const loadDuration = Date.now() - loadStartTime;
        loadEntry.duration_ms = loadDuration;
        loadEntry.loadOutcome = answer.outcome;
        if (answer.asked !== undefined) loadEntry.loadAsked = answer.asked;
        if (answer.byGroup === true) loadEntry.loadByGroup = true;
        if (answer.byGroup === true && answer.calledBefore === true) loadEntry.loadCalledBefore = true;
        if (loadSpanId) {
          trace!.builder.endSpan(loadSpanId, {
            'tool.load_outcome': answer.outcome,
            'tool.duration_ms': loadDuration,
            ...(answer.asked !== undefined ? { 'tool.load_asked': answer.asked } : {}),
          });
        }
        emit({ type: 'tool_complete', iteration: currentIteration, call: loadEntry, priorCalls: loadPriorCalls, durationMs: loadDuration });
        emit({ type: 'tool_result', iteration: currentIteration, call: loadEntry });
        messages.push({ role: 'tool', tool_call_id: toolCall.id, content: numbered(loadPosition, answer.text) });
        if (answer.outcome === 'loaded') {
          if (answer.systemPrompt !== undefined) replaceSystemPrompt(answer.systemPrompt);
          if (answer.tools !== undefined) {
            assertSearchAnswered(answer.tools, searchStep);
            assertPresentAnswered(answer.tools, presentStep);
            assertCiteAnswered(answer.tools, citeStep);
            requestTools = answer.tools;
          }
        }
        continue;
      }

      /**
       * THE SEARCH STEP (S3-B W2; anchor B2, O2, O3). A `find_source` call is the instance's own step, as a load is:
       * answered here by `searchStep.search`, never by `executeToolCall`, never under the per-call bound, and no
       * source sees it. It is a tool call at its position in `toolCalls` and a span at the same position, the span
       * carrying exactly what harness 0.14.0 reads (`tool.search_query`, `tool.search_outcome`, and on `searched`
       * `tool.search_hits`), and none of `error`, `mcp.source`, `mcp.server.id`, `mcp.alias`, `mcp.pack_id` or
       * `tool.upstream_name`: it ends here, before the line that tags a source's call. A query that is not a string,
       * or arguments that did not parse, are searched and recorded as `''`. `tool.arguments` keeps a query that is
       * not a string as sent, and records `{}` for arguments that did not parse.
       */
      if (searchStep && name === searchStep.toolName) {
        const query = !argumentsMalformed && typeof args.query === 'string' ? args.query : '';
        const searchEntry: ToolCallRecord = {
          name,
          args,
          operationType: FIND_SOURCE_OPERATION_TYPE,
          reason: generateToolReason(args, name),
        };
        const searchPosition = toolCalls.push(searchEntry);
        results.push(undefined);
        const searchPriorCalls = toolCalls.slice(0, -1);
        emit({ type: 'tool_start', iteration: currentIteration, call: searchEntry, priorCalls: searchPriorCalls });
        const searchSpanId = trace?.builder.startSpan('mcp_tool_call', trace.parentSpanId, {
          'tool.name': name,
          'tool.operation_type': FIND_SOURCE_OPERATION_TYPE,
          'tool.arguments': JSON.stringify(args),
          'tool.search_query': query,
        });
        const searchStartTime = Date.now();
        const found = await searchStep.search(query, { iteration: currentIteration });
        const searchDuration = Date.now() - searchStartTime;
        searchEntry.duration_ms = searchDuration;
        searchEntry.searchOutcome = found.outcome;
        if (found.outcome === 'searched') searchEntry.searchHits = [...(found.hits ?? [])];
        if (searchSpanId) {
          trace!.builder.endSpan(searchSpanId, {
            'tool.search_outcome': found.outcome,
            ...(found.outcome === 'searched' ? { 'tool.search_hits': JSON.stringify(found.hits ?? []) } : {}),
            'tool.duration_ms': searchDuration,
          });
        }
        emit({ type: 'tool_complete', iteration: currentIteration, call: searchEntry, priorCalls: searchPriorCalls, durationMs: searchDuration });
        emit({ type: 'tool_result', iteration: currentIteration, call: searchEntry });
        messages.push({ role: 'tool', tool_call_id: toolCall.id, content: numbered(searchPosition, found.text) });
        if (found.systemPrompt !== undefined) replaceSystemPrompt(found.systemPrompt);
        if (found.tools !== undefined) {
          assertPresentAnswered(found.tools, presentStep);
          assertCiteAnswered(found.tools, citeStep);
          requestTools = found.tools;
        }
        continue;
      }

      /**
       * THE PRESENT STEP (OF3a, website #810; S6 = A, S7; harness 0.16.0, ADR-0033 amendment 6). A `present_result`
       * call is the instance's own step, as a load and a search are: answered here by `presentStep.present` over the
       * calls before it and their whole results, never by `executeToolCall`, never under the per-call bound, and no
       * source sees it. It is a tool call at its position in `toolCalls` and a span at the same position, the span
       * carrying exactly `tool.present_outcome` and `tool.duration_ms` beside the call's name, type and arguments, and
       * none of `error`, `mcp.source`, `mcp.server.id`, `mcp.alias`, `mcp.pack_id` or `tool.upstream_name`: harness
       * 0.16.0 refuses a present span that carries one. Arguments that did not parse reach the step as `undefined`,
       * which refuses them; `tool.arguments` records `{}` for them, as for any call.
       */
      if (presentStep && name === presentStep.toolName) {
        const presentEntry: ToolCallRecord = {
          name,
          args,
          operationType: PRESENT_RESULT_OPERATION_TYPE,
          reason: generateToolReason(args, name),
        };
        const presentPriorCalls = toolCalls.slice();
        const priorResults = results.slice();
        const presentPosition = toolCalls.push(presentEntry);
        results.push(undefined);
        emit({ type: 'tool_start', iteration: currentIteration, call: presentEntry, priorCalls: presentPriorCalls });
        const presentSpanId = trace?.builder.startSpan('mcp_tool_call', trace.parentSpanId, {
          'tool.name': name,
          'tool.operation_type': PRESENT_RESULT_OPERATION_TYPE,
          'tool.arguments': JSON.stringify(args),
        });
        const presentStartTime = Date.now();
        const answer = presentStep.present(argumentsMalformed ? undefined : args, { calls: presentPriorCalls, results: priorResults, rowsDeclarations: rowsDeclarations.slice() });
        const presentDuration = Date.now() - presentStartTime;
        presentEntry.duration_ms = presentDuration;
        presentEntry.presentOutcome = answer.outcome;
        if (presentSpanId) {
          trace!.builder.endSpan(presentSpanId, {
            'tool.present_outcome': answer.outcome,
            'tool.duration_ms': presentDuration,
          });
        }
        emit({ type: 'tool_complete', iteration: currentIteration, call: presentEntry, priorCalls: presentPriorCalls, durationMs: presentDuration });
        emit({ type: 'tool_result', iteration: currentIteration, call: presentEntry });
        messages.push({ role: 'tool', tool_call_id: toolCall.id, content: numbered(presentPosition, answer.text) });
        continue;
      }

      /**
       * THE CITING STEP (CV2a, website #837; harness 0.17.0, ADR-0033 amendment 7). A `cite_values` call is the
       * instance's own step, as a load, a search and a present call are: answered here by `citeStep.cite` over the calls
       * before it, their whole results and the rows the model was shown, never by `executeToolCall`, never under the
       * per-call bound, and no source sees it. It is a tool call at its position in `toolCalls` and a span at the same
       * position, the span carrying exactly `tool.cite_outcome` and `tool.duration_ms` beside the call's name, type and
       * arguments, and none of `error`, `mcp.source`, `mcp.server.id`, `mcp.alias`, `mcp.pack_id` or
       * `tool.upstream_name`: harness 0.17.0 refuses a citing span that carries one (`CitingSpanError`). Arguments that
       * did not parse reach the step as `undefined`, which refuses them; `tool.arguments` records `{}` for them.
       */
      if (citeStep && name === citeStep.toolName) {
        const citeEntry: ToolCallRecord = {
          name,
          args,
          operationType: CITE_VALUES_OPERATION_TYPE,
          reason: generateToolReason(args, name),
        };
        const citePriorCalls = toolCalls.slice();
        const citeContext: CiteStepContext = { calls: citePriorCalls, results: results.slice(), rowsDeclarations: rowsDeclarations.slice(), shownRows: shownRows.slice() };
        const citePosition = toolCalls.push(citeEntry);
        results.push(undefined);
        emit({ type: 'tool_start', iteration: currentIteration, call: citeEntry, priorCalls: citePriorCalls });
        const citeSpanId = trace?.builder.startSpan('mcp_tool_call', trace.parentSpanId, {
          'tool.name': name,
          'tool.operation_type': CITE_VALUES_OPERATION_TYPE,
          'tool.arguments': JSON.stringify(args),
        });
        const citeStartTime = Date.now();
        const cited = citeStep.cite(argumentsMalformed ? undefined : args, citeContext);
        const citeDuration = Date.now() - citeStartTime;
        citeEntry.duration_ms = citeDuration;
        citeEntry.citeOutcome = cited.outcome;
        if (citeSpanId) {
          trace!.builder.endSpan(citeSpanId, {
            'tool.cite_outcome': cited.outcome,
            'tool.duration_ms': citeDuration,
          });
        }
        emit({ type: 'tool_complete', iteration: currentIteration, call: citeEntry, priorCalls: citePriorCalls, durationMs: citeDuration });
        emit({ type: 'tool_result', iteration: currentIteration, call: citeEntry });
        messages.push({ role: 'tool', tool_call_id: toolCall.id, content: numbered(citePosition, cited.text) });
        continue;
      }

      /**
       * Portal injection, ABOVE everything that reads or serialises `args`
       * (#359). Four callers used to do this inside their `executeToolCall`
       * closure, which the loop invokes below — after the record, after
       * `tool_start`, and thirteen lines after the span stringified `args`.
       * The span therefore reported no `tool.portal_domain` on precisely the
       * calls a portal had been injected into, while the signed package
       * (`packager.ts`) and the replay identity key read the mutated object
       * and did carry it. One site above the record makes the two agree by
       * construction, for every caller, instead of four sites agreeing by
       * luck.
       *
       * `!argumentsMalformed` is load-bearing and is NEW here. A caller's
       * closure never ran on a malformed argument set, because the throw
       * below precedes `executeToolCall`. Injection at this height does run,
       * on the `{}` the failed parse left behind — so without this clause a
       * call whose arguments never parsed would be recorded, spanned and
       * SIGNED carrying a portal it never had. The move creates the exposure;
       * the clause closes it.
       *
       * The test is literal on the UPSTREAM name — `get_data`, in either
       * spelling (`socrata__get_data` since #599 W3, `get_data` in every record
       * before it and from a model that calls the bare name) — and must not
       * widen to a source lookup. The data-source server does implement `search` and `fetch`,
       * but their input schemas are `additionalProperties: false` with no
       * portal property, so an injected portal would be stripped upstream and
       * would still corrupt the recorded arguments that feed the signed
       * package and the replay identity key.
       *
       * KNOWN LATENT DIVERGENCE, named here because the trigger is
       * foreseeable. The data-source server treats `portal` as an alias for
       * `domain` and resolves them as `domain || portal` — `domain` WINS.
       * This guard looks only at `portal`. So a `get_data` call that supplied
       * `domain` and omitted `portal` would receive an injected portal the
       * server then ignores, and that ignored value would still reach
       * `tool.arguments`, `tool.portal_domain`, the signed package and the
       * replay identity key: a signed record asserting a portal that was not
       * queried. It cannot fire today — this instance's `get_data` schema
       * advertises no `domain` property, so a model cannot supply one — and
       * the guard is deliberately left byte-identical rather than widened to
       * a condition no test could exercise. It becomes live the moment
       * `src/lib/mcp/tools.ts` gains a `domain` property on `get_data`;
       * whoever adds one owes this guard a second look.
       *
       * Under the one-portal switch (#436) the divergence cannot reach a
       * record as a successful call: the lock check below reads `domain` as
       * well as `portal`, so a `domain` naming another portal is refused, and
       * a `domain` naming the locked portal agrees with what is injected.
       */
      /**
       * A pack's call (S2-B W3, F1 and phase 2, npstorey/civic-ai-tools#309),
       * decided once, from the target the dispatch sends to (`dispatchTarget`),
       * or from the called name when the caller supplied no target. A name the
       * dispatch refuses has no target, so it is not a pack call: the pack
       * filter's refusal and the base check read `pack` alone, and nothing is
       * read from the base for a call the send then refuses.
       *
       * `namedPack` is what the record names: the target's pack, or for a
       * refused name the pack the called name names. It feeds `mcp.pack_id`
       * and the injection, so a refused call is recorded with the pack and the
       * arguments its name states. The pack's fixed portal and dataset are
       * injected where the call omits them, BEFORE the run portal on the next
       * line would be, so a pack call never carries a portal its pack does not
       * read. Like the run portal, never into a malformed set.
       */
      const target = dispatchTarget ? dispatchTarget(name) : name;
      const pack = target === undefined ? undefined : packFilterOf(target);
      const namedPack = pack ?? (target === undefined ? packFilterOf(name) : undefined);
      if (namedPack && !argumentsMalformed) injectPackFilter(upstreamToolName(name), args, namedPack);
      // An argument this site withholds (CKAN-2-WEB P1, criterion 7: `check_source_portal`) is stripped here, above
      // the record and the span, so the record states the arguments the source receives.
      if (!argumentsMalformed) stripWithheldArguments(name, args);
      if (portal && !argumentsMalformed && isTool(name, 'get_data') && !args.portal) args.portal = portal;
      // Where this call's result holds its rows (`result-rows/declarations.ts`), asked once, by either spelling, and
      // handed to every reader of the result below. CV-S S2 (G0-3, G1-2, G1-7): in a run with a step that reads rows, a
      // declared tool's argument that asks for rows is set here, above the record and the span, replacing whatever
      // the model passed, so the record, the span and the source state the same arguments. With neither step the
      // arguments are the model's.
      const declared = rowsDeclarationForTool(name);
      if (numberedCalls && !argumentsMalformed && declared?.json) args[declared.json.argument] = declared.json.value;

      /**
       * The one-portal switch (#436, ruling D7): decided AFTER injection, so
       * the check reads the arguments exactly as they will be recorded and
       * sent, and BEFORE the record, so the refusal is recorded like any other
       * rejected call. The arguments are not changed — the record states the
       * portal the model asked for, beside `failed`, and the packager mints no
       * access entry for a failed call. A malformed argument set is already a
       * failed call and is left to that path.
       */
      const lockRefusal =
        // `portalOutsideLock` reads the upstream name, so either spelling is
        // refused alike (#599 W3).
        lockedPortal && !argumentsMalformed && portalOutsideLock(upstreamToolName(name), args, lockedPortal) !== null
          ? new PortalLockedCallError(lockedPortal)
          : null;
      // The pack's twin of the lock (S2-B W3): a pack call naming a portal,
      // dataset or identifier outside its pack's fixed values is refused
      // before anything is sent, and recorded like any other rejected call.
      // CKAN-1 P3: a CKAN pack's call is refused for its portal (the lowercase hostname) and, for its SQL tool, for
      // anything but one statement beginning with SELECT or WITH (D3 = A), each with its own type (`packCallRefusal`).
      const packRefusal = pack && !argumentsMalformed ? packCallRefusal(upstreamToolName(name), args, pack) : null;
      // A server's own tool (CKAN-2-WEB P1, W3): since router 0.12.0 the hosted CKAN server's
      // `ckan_datastore_search_sql` is offered with no pack, and a call whose `sql` is not one statement beginning with
      // SELECT or WITH is refused before anything is sent (`serverCallRefusal`), recorded like any other rejected call.
      // Read only for a call the dispatch sends somewhere (`target`), so a name it refuses keeps that refusal.
      const statementRefusal = target !== undefined && !argumentsMalformed ? serverCallRefusal(upstreamToolName(name), args) : null;

      const operationType = deriveOperationType(name, args);
      const reason = generateToolReason(args, name);
      // `args` goes onto the record BY REFERENCE and is handed to
      // `executeToolCall` unchanged — see this file's header.
      const toolEntry: ToolCallRecord = { name, args, operationType, reason };
      const toolPosition = toolCalls.push(toolEntry);
      const resultPosition = results.push(undefined) - 1;
      const priorCalls = toolCalls.slice(0, -1);
      emit({ type: 'tool_start', iteration: currentIteration, call: toolEntry, priorCalls });

      // Trace: start MCP tool call span.
      // `mcp.source` distinguishes which MCP server handled the call so the
      // PROV-O builder can emit a distinct prov:Agent per source (see
      // provenance.ts). Unknown tools fall back to "unknown".
      //
      // #599 W3 (ADR-0033 §B): the span states both of the call's names and
      // who answered it. `tool.name` stays the name the model called (since
      // W3, `<alias>__<upstream>`); `tool.upstream_name` is the name sent on
      // the wire; `mcp.alias` and `mcp.server.id` are the routed source's, so
      // they cannot disagree with `mcp.source` (`unknown` for a call no server
      // took). Until the harness reads the aliased names itself (W4), a record
      // attributes each call by the `mcp.source` tag written here: the
      // harness's own resolver knows the bare names only.
      const toolSource = trace?.resolveToolSource?.(name) ?? 'unknown';
      const spanNames = toolSpanNames(name, toolSource);
      const toolTraceSpanId = trace?.builder.startSpan('mcp_tool_call', trace.parentSpanId, {
        'tool.name': name,
        'tool.operation_type': operationType || 'unknown',
        'tool.arguments': JSON.stringify(args),
        'mcp.source': toolSource,
        ...(args.dataset_id ? { 'tool.dataset_id': String(args.dataset_id) } : {}),
        ...(args.portal ? { 'tool.portal_domain': String(args.portal) } : {}),
        'tool.upstream_name': spanNames.upstreamName,
        'mcp.alias': spanNames.alias,
        'mcp.server.id': spanNames.serverId,
        // A pack's call goes to its base's server and is attributed to the
        // base above; the pack is named here (G0-B5 A; harness 0.12.0 reads it
        // as `civic:packId`). Written on a refused pack call too, the dispatch's
        // refusal included (`namedPack`).
        ...(namedPack ? { 'mcp.pack_id': namedPack.packId } : {}),
      });

      // Started outside the `try`, so the time until a rejection is measured
      // the same way as the time until a result (#384 P8).
      const toolStartTime = Date.now();
      try {
        if (argumentsMalformed) throw new MalformedToolArgumentsError();
        if (lockRefusal) throw lockRefusal;
        if (packRefusal) throw packRefusal;
        if (statementRefusal) throw statementRefusal;
        // The base check (S2-B P3R): a pack's call is sent only after its base
        // matched a pin, read at most once per five minutes in this run. Inside
        // the timed region, so a refused call's span is timed to its refusal.
        if (pack && !argumentsMalformed) await checkBase(pack);

        const result = await boundToolCall(executeToolCall(name, args), name, toolTimeoutMs);
        const toolDuration = Date.now() - toolStartTime;
        toolEntry.duration_ms = toolDuration;
        toolEntry.resultSummary = summarizeToolResult(result, declared);
        const serverCut = serverCutOfResult(result, declared);
        if (serverCut) toolEntry.serverCut = serverCut;
        // Kept whole for the present and citing steps only (OF3a, CV2a); with neither, nothing of the result outlives
        // this call.
        if (presentStep || citeStep) {
          results[resultPosition] = result;
          rowsDeclarations[resultPosition] = declared;
        }

        // Trace: end tool call span with response metadata
        if (toolTraceSpanId) {
          trace!.builder.endSpan(toolTraceSpanId, {
            'tool.response_hash': traceHash(result),
            'tool.response_size_bytes': result.length,
            'tool.duration_ms': toolDuration,
            ...(toolEntry.resultSummary ? { 'tool.response_rows': toolEntry.resultSummary.rows } : {}),
          });
        }

        emit({ type: 'tool_complete', iteration: currentIteration, call: toolEntry, priorCalls, durationMs: toolDuration });
        emit({ type: 'tool_result', iteration: currentIteration, call: toolEntry });

        messages.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          content: boundedAnswer(toolPosition, result, declared),
        });
      } catch (error) {
        // #321: record the rejection ON the tool-call entry, here, where it is
        // already known. `toolEntry` was pushed into `toolCalls` before the
        // await, so this mutation reaches every consumer of the record —
        // including the notebook synthesizer, which was rendering this call as
        // an executable fetch cell that then threw on execution. Nothing
        // downstream can recover this fact.
        // #413: the elapsed is READ ONCE, here, off the same clock the
        // success path reads — `toolStartTime`, started outside the `try`
        // precisely so "the time until a rejection is measured the same way
        // as the time until a result" (#384 P8). Before this it was read
        // only to fill the progress event below and then discarded: the
        // record kept nothing, the span kept nothing, and the signed package
        // could say a call was rejected but not how long the source took to
        // reject it. There is no second clock and no second reading — one
        // `const`, used by the record, the span and the event, so the three
        // can never state different numbers for one attempt.
        const toolDuration = Date.now() - toolStartTime;
        const failureKind = toolFailureKindOf(error);
        toolEntry.failed = true;
        toolEntry.failureKind = failureKind;
        toolEntry.duration_ms = toolDuration;
        // #404: the span states the CLASSIFIED kind, never the cause. A
        // rejection's raw text is authored by the source, not by this app —
        // it can name a host, a port, a query fragment or a stack frame — and
        // the trace goes INLINE into the package (`packager.ts` assigns
        // `trace: input.trace`), so anything written here is inside the bytes
        // this instance signs, forever, in a record whose whole purpose is
        // that a reader can trust what it asserts. This is CLAUDE.md's rule
        // ("never render a raw `err.message` in a streaming path") one layer
        // down: reader-facing text goes through `friendlyStreamError`,
        // model-facing text through `describeToolFailureForLlm`, and the
        // record — the only one of the three that is permanent — carries
        // `failureKind`, the same value written onto `toolEntry` two lines
        // above. `error.kind` is the attribute name agreed across this
        // repository and the harness (Wave N10 D5): the PROV-O builder reads
        // `error` and `error.kind` to mark the activity for a rejected call.
        // Do not add a second name, and do not reintroduce the raw text —
        // if a consumer needs more than the `ToolFailureKind` values
        // (`TOOL_FAILURE_KINDS`: `timeout`, `unavailable`, `not_configured`,
        // `not_offered`, `unknown`, `base_changed`, `refused_before_send`), the
        // vocabulary widens rather than the span carrying prose.
        // `tool.duration_ms` is the SAME attribute name the success path
        // ends with at `:857` — one name for one measurement, so the PROV-O
        // builder needs no second reader (it emits `civic:durationMs` from
        // that attribute alone, and now does so beside `civic:failed`). It
        // states how long the attempt took and nothing about the cause; the
        // paragraph above still holds for everything else on this span.
        if (toolTraceSpanId) {
          trace!.builder.endSpan(toolTraceSpanId, {
            'error': true,
            'error.kind': failureKind,
            'tool.duration_ms': toolDuration,
          });
        }
        // #384 P8 (F2): the rejection is REPORTED, not only recorded. The two
        // fields above reach every reader of the record; this event reaches
        // every reader of the stream — the progress wire, the trace capture,
        // the replay, the cards — which until now saw the call start and
        // never end.
        emit({
          type: 'tool_failed',
          iteration: currentIteration,
          call: toolEntry,
          priorCalls,
          durationMs: toolDuration,
          failureKind,
        });
        // Feed the model neutral guidance instead of the raw error string:
        // keep it honest (no invented data) without letting raw infra text
        // (timeouts, status codes, server names) reach the final answer.
        messages.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          content: numbered(toolPosition, describeToolFailureForLlm(name, error)),
        });
      }
    }

    // Check the token budget before making the next model call
    if (maxCumulativeTokens !== undefined && cumulativeTokens >= maxCumulativeTokens) {
      tokenLimitExceeded = true;
      emit({ type: 'token_budget_exhausted', cumulativeTokens });
      break;
    }

    emit({ type: 'thinking', iteration: currentIteration });

    // Under a load step a request's system prompt can differ from the one
    // before it, so each span states its own request's (#644 W1). Without
    // one, only the first span states it, as before.
    llmSpanId = trace?.builder.startSpan('llm_inference', trace.parentSpanId, {
      'gen_ai.system': getGenAiSystem(),
      'gen_ai.request.model': declaredModel,
      ...(loadStep ? systemPromptHashAttribute(messages) : {}),
      'gen_ai.inference_index': currentIteration,
      ...reasoningEffortAttributes(requestSettings),
    });
    response = await client.chat.completions.create({
      model: endpointModel,
      messages,
      tools: requestTools,
      tool_choice: 'auto',
      ...modelRequestParameters(requestSettings, maxTokens),
    });
    lastMessageAlreadyInTranscript = false;
    if (llmSpanId) {
      trace!.builder.endSpan(llmSpanId, {
        ...responseTokenAttributes(response.usage),
        ...responseModelAttributes(declaredModel, response.model, logContext),
      });
    }

    cumulativeTokens += response.usage?.total_tokens || 0;
    cumulativePromptTokens += response.usage?.prompt_tokens || 0;
    cumulativeCompletionTokens += response.usage?.completion_tokens || 0;

    iterations++;
  }

  // Trace: start synthesis span (covers final output generation, including a
  // caller's paced delivery of a pass-through answer — which is why the span
  // is opened and closed here rather than around the call to this function).
  const synthesisSpanId = trace?.builder.startSpan('synthesis', trace.parentSpanId);

  const lastMessage = response.choices[0]?.message;
  const pendingToolCalls = lastMessage?.tool_calls;

  // Why this run cannot end on `lastMessage` as it stands. Three reasons, one
  // answering turn — the machinery below already existed, gated on the wrong
  // condition, so this extends that path rather than adding a second.
  //
  // `abortedMidPlan` is the pre-existing reason: a budget stopped the loop
  // instead of the model finishing. It no longer also requires the message to
  // be EMPTY. The old condition led with `!lastMessage?.content`, so a
  // token-limit-exceeded run that happened to carry prose shipped that prose
  // as the answer — mid-run working notes published as a finding, and without
  // even the `token_limit_exceeded` flag that would have banner-ed them,
  // because the content branch never set it (#319).
  //
  // `answeredNothing` is the old else-branch, folded in: an empty final
  // message now gets the same restated contract as every other re-ask instead
  // of a bare re-stream of the same transcript.
  //
  // `announcesUnrunWork` is the one #334 added, and it is why this condition
  // is core behaviour rather than a parameter: a caller able to opt out of it
  // is a caller able to publish an announcement as an answer.
  const abortedMidPlan =
    iterations >= maxIterations || tokenLimitExceeded || Boolean(pendingToolCalls);
  const answeredNothing = !lastMessage?.content?.trim();

  if (abortedMidPlan || answeredNothing || announcesUnrunWork(lastMessage?.content)) {
    // Keep the transcript faithful. The model really did produce this turn,
    // and the re-ask corrects it explicitly; re-asking into a history that no
    // longer contains the turn being corrected would be a silent rewrite, and
    // it would read oddly in the signed trace. Skipped when the loop already
    // pushed this message (see `lastMessageAlreadyInTranscript`) and when
    // there is nothing to push.
    if (!lastMessageAlreadyInTranscript && lastMessage && (lastMessage.content || pendingToolCalls)) {
      messages.push(lastMessage);
    }
    // Only for tool calls the loop did NOT already answer with real results.
    if (pendingToolCalls && !lastMessageAlreadyInTranscript) {
      for (const toolCall of pendingToolCalls) {
        messages.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          content: UNRUN_TOOL_CALL_NOTE,
        });
      }
    }

    emit({ type: 'answering_turn', tokenLimitExceeded });

    const answeringMessages: ChatCompletionMessageParam[] = [
      ...messages,
      { role: 'user', content: FINAL_ANSWER_REQUEST },
    ];

    let content = '';
    let finalCallTokens = 0;
    /**
     * `undefined` until an endpoint says otherwise — the whole of #312's
     * second mechanism (this phase's C1). These were `0`-initialised numbers,
     * and `0` arriving from "never set" is indistinguishable from `0` arriving
     * from "the endpoint reported zero". The synthesis span is the answering
     * turn — the one that produces the PUBLISHED answer — so that is the span
     * where the difference matters most, and a grep for the `|| 0` shape at
     * the other two sites could not see it.
     *
     * `finalCallTokens` stays a `0`-initialised number on purpose: it is
     * summed into `cumulativeTokens`, and "absent contributes nothing to a
     * sum" is the correct semantic for a total. Only the two counts that
     * become span ATTRIBUTES need to distinguish absent from zero.
     */
    let finalPromptTokens: number | undefined;
    let finalCompletionTokens: number | undefined;
    let finalReportedModel: string | undefined;

    if (finalTurn === 'stream') {
      const finalStream = await client.chat.completions.create({
        model: endpointModel,
        messages: answeringMessages,
        ...modelRequestParameters(requestSettings, maxTokens),
        stream: true,
        ...(includeStreamUsage() ? { stream_options: { include_usage: true } } : {}),
      });

      for await (const chunk of finalStream) {
        const delta = chunk.choices[0]?.delta?.content;
        if (delta) {
          content += delta;
          // D6 = A (CV2a): under a citing step the answer is held whole and delivered after the writer, below.
          if (!citeStep) onDelta?.(delta);
        }
        // Every chunk repeats the model the endpoint answered with; the last
        // one wins, so the recorded report is the one that finished the answer.
        if (chunk.model) finalReportedModel = chunk.model;
        // Last REPORTED value wins, on each count independently — the same
        // rule as `chunk.model` above. The truthy guards this replaces made a
        // genuine `prompt_tokens: 0` indistinguishable from a chunk that
        // carried no count at all, which is #312 in the direction that erases
        // a real measurement rather than inventing one. `reportedCount` keeps
        // the old guard's one useful effect — a `NaN` never lands — while
        // admitting the zero.
        if (chunk.usage) {
          finalCallTokens = reportedCount(chunk.usage.total_tokens) ?? finalCallTokens;
          finalPromptTokens = reportedCount(chunk.usage.prompt_tokens) ?? finalPromptTokens;
          finalCompletionTokens = reportedCount(chunk.usage.completion_tokens) ?? finalCompletionTokens;
        }
      }
    } else {
      const finalResponse = await client.chat.completions.create({
        model: endpointModel,
        messages: answeringMessages,
        ...modelRequestParameters(requestSettings, maxTokens),
      });
      content = finalResponse.choices[0]?.message?.content || '';
      finalReportedModel = finalResponse.model;
      finalCallTokens = reportedCount(finalResponse.usage?.total_tokens) ?? 0;
      finalPromptTokens = reportedCount(finalResponse.usage?.prompt_tokens);
      finalCompletionTokens = reportedCount(finalResponse.usage?.completion_tokens);
    }

    cumulativeTokens += finalCallTokens;
    cumulativePromptTokens += finalPromptTokens ?? 0;
    cumulativeCompletionTokens += finalCompletionTokens ?? 0;

    // D6 = A (CV2a, website #837; the owner's ruling, seat 7596891490). Under a citing step the answering turn's text
    // was held whole (the delta loop above sends nothing), is rewritten here by the ordinary path's writer, and is then
    // delivered at the ordinary path's pace (`passThroughDelivery`), so a reference the model wrote never reaches the
    // reader. A blocking answering turn is rewritten the same way. With no step nothing here runs: the text streamed
    // as it came and is returned as written.
    const writtenAnswer = content;
    if (citeStep) {
      content = citeStep.write(writtenAnswer);
      if (finalTurn === 'stream' && onDelta) {
        if (passThroughDelivery) {
          const { chunkChars, delayMs } = passThroughDelivery;
          for (let i = 0; i < content.length; i += chunkChars) {
            onDelta(content.slice(i, i + chunkChars));
            await new Promise(resolve => setTimeout(resolve, delayMs));
          }
        } else if (content.length > 0) {
          onDelta(content);
        }
      }
    }

    if (synthesisSpanId) {
      trace!.builder.endSpan(synthesisSpanId, {
        'output.hash': traceHash(content),
        'output.length': content.length,
        // Row 31: where the writer changed the text, the hash of the text as written (CV2a).
        ...(content !== writtenAnswer ? { 'output.written_hash': traceHash(writtenAnswer) } : {}),
        ...responseTokenAttributes({
          prompt_tokens: finalPromptTokens,
          completion_tokens: finalCompletionTokens,
        }),
        ...responseModelAttributes(declaredModel, finalReportedModel, logContext),
        // The answering turn is a request like the others, and carried the
        // same setting. The pass-through path below made no request and
        // records none.
        ...reasoningEffortAttributes(requestSettings),
      });
    }

    return {
      content,
      toolCalls,
      usage: {
        promptTokens: cumulativePromptTokens,
        completionTokens: cumulativeCompletionTokens,
        totalTokens: cumulativeTokens,
      },
      durationMs: Date.now() - startTime,
      iterations,
      tokenLimitExceeded,
      streamed: finalTurn === 'stream',
      answeringTurnTaken: true,
    };
  }

  // Everything above returned. What is left is a genuine answer: content the
  // model produced on its own account, that no budget cut short and that does
  // not announce work it has not done. It is published exactly as written,
  // with NO extra model call — the fix for #319 must cost nothing on the
  // common path, which is the great majority of queries.
  const writtenContent = lastMessage?.content;
  if (!writtenContent) {
    // Unreachable: `answeredNothing` routes a blank final message into the
    // answering turn above, which returns. Kept as a typed refusal rather than
    // a silent fall-through, because a path that reaches the end without
    // producing a result would hang a reader's stream instead of failing
    // visibly. The message never reaches a reader: every caller classifies and
    // sanitizes what it puts on the wire.
    throw new Error('final assistant message had no content after the answering turn');
  }
  // CV2a (website #837; row 31): under a citing step the delivered answer is the writer's, from the text as written:
  // each resolved reference's shown text written in, a copy typed directly before it and each unresolved reference
  // taken out. The whole answer is in hand before any of it is delivered, so the reader never sees a reference. With
  // no step it is the text as written, unchanged.
  const finalContent = citeStep ? citeStep.write(writtenContent) : writtenContent;

  emit({ type: 'pass_through' });

  if (passThroughDelivery && onDelta) {
    const { chunkChars, delayMs } = passThroughDelivery;
    for (let i = 0; i < finalContent.length; i += chunkChars) {
      onDelta(finalContent.slice(i, i + chunkChars));
      // Small delay so a reader sees it arrive rather than appear.
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }

  if (synthesisSpanId) {
    trace!.builder.endSpan(synthesisSpanId, {
      'output.hash': traceHash(finalContent),
      'output.length': finalContent.length,
      // Row 31 (CV2a): where the site changed the text, the hash of the text as the model wrote it; the text itself is
      // in no record byte (neverCarried[7]). Absent where nothing changed, so every other span is the base's.
      ...(finalContent !== writtenContent ? { 'output.written_hash': traceHash(writtenContent) } : {}),
    });
  }

  return {
    content: finalContent,
    toolCalls,
    // cumulativeTokens already includes this response's tokens from the loop
    usage: {
      promptTokens: cumulativePromptTokens,
      completionTokens: cumulativeCompletionTokens,
      totalTokens: cumulativeTokens,
    },
    durationMs: Date.now() - startTime,
    iterations,
    tokenLimitExceeded,
    streamed: Boolean(passThroughDelivery && onDelta),
    answeringTurnTaken: false,
  };
}
