/**
 * `/api/compare`'s loop configuration, in one place (#345 P4).
 *
 * WHY THIS IS A MODULE AND NOT A LITERAL IN THE ROUTE — the same reason
 * `replay-loop.ts` gives, and it applies unchanged here. `compare/route.ts` is
 * a Next route handler: `node --test` cannot invoke one, and no test file in
 * this tree resolves the `@/` alias the route imports through. A test that
 * hand-rolled compare's options in its own body would be measuring a copy, and
 * configuration written twice diverges in exactly the direction that matters —
 * a cap the route raised, a portal the route stopped injecting. So the
 * configuration lives here, under relative imports only, and both the route and
 * its tests obtain it from the same call.
 *
 * WHAT THE ROUTE STILL OWNS. Everything about being a route: the request body,
 * the credential and MCP-routing refusals, the strict model resolution and its
 * 400/503 pair, this app's own per-day rate limit, both system prompts, the
 * no-tools A-side of the comparison, and the whole error-classification tail.
 * This module owns only what the LOOP is given.
 *
 * WHY THE CAPS ARE LOWER THAN THE CORE'S DEFAULTS. `/api/compare` is a
 * rate-limited public endpoint and the documented operator smoke test
 * (`docs/deploy.md`, `docs/instance-setup.md`): a new instance's first real
 * query is an anonymous POST to it. Ten rounds at `max_tokens` 2000 is what it
 * has always cost; adopting the core's 20 and 4000 would double the worst-case
 * cost of a call anyone can make. The caps are this caller's, not the core's,
 * which is precisely why they are parameters.
 *
 * PORTAL INJECTION AND THE TOOL BOUND ARE THE CORE'S NOW (#359, #352). This
 * factory used to inject `portal` inside its own `executeToolCall` closure —
 * which the core invokes after it has recorded the call, emitted `tool_start`
 * and stringified the arguments onto the `mcp_tool_call` span, so the span
 * disagreed with the record on every injected call. Both are options the core
 * reads before it builds any of that; this module supplies the two values and
 * nothing else. The args-identity constraint they rest on is unchanged and
 * still stated in `run-tool-loop.ts`'s header: the recorded object IS the
 * injected one, and `tools_called[].args` is what an API client reads.
 */

import type OpenAI from 'openai';
import type { ModelRequestSettings } from '../model-catalog.ts';
import type { SourceSelection } from '@typedstandards/civic-typed-router';
import { dispatchTargetOf, readMcpEnvFromProcess, type McpRegistryEnv } from '../mcp/registry.ts';
import { mcpToolsFor, offeredMcpTools, toolSourcesSelection } from '../mcp/tools.ts';
import { callMcpTool } from '../mcp/client.ts';
import type { InLoopRouting } from '../mcp/routing-mode.ts';
import type { CiteStep, ToolCallRecord, ToolLoopOptions, ToolLoopResult } from './run-tool-loop.ts';
import { withCiteTool } from '../cited-values/step.ts';

/**
 * Tool-calling rounds before the loop stops and asks for an answer. Ten, as
 * this caller has always used — half the core's default, deliberately.
 */
export const COMPARE_MAX_ITERATIONS = 10;
/** The token limit on every request this comparison makes. Half the core's default. */
export const COMPARE_MAX_TOKENS = 2000;
/**
 * Bound on one tool result fed back to the model as context.
 *
 * NEW FOR THIS CALLER. Its own loop had no bound at all (#344), so an oversized
 * result was handed to the next turn whole. The core's shared bound applies
 * here now, and an oversized paginated envelope reaches the model as parseable
 * JSON with a row marker rather than as a fragment cut mid-record (#331).
 */
export const COMPARE_MAX_TOOL_RESULT_CHARS = 50_000;
/**
 * Per-tool-call timeout. NEW FOR THIS CALLER (#352): `/api/compare` has never
 * had one, so a source that accepted the connection and then stopped
 * responding held the request open until the platform killed the invocation —
 * and the caller, who is waiting on one JSON body with nothing streamed, got a
 * platform error page naming no tool. With the bound, the hung call fails on
 * its own account, is recorded `failed`/`timeout` like any other tool failure,
 * and the comparison still answers from what did come back.
 *
 * 45 seconds, the same bound the three other callers use. The counterweight,
 * stated because it is real: this is the blocking caller, so the bound is a
 * hard ceiling with no partial output already delivered — a legitimately slow
 * query that today would eventually succeed now fails instead.
 */
export const COMPARE_MCP_TOOL_TIMEOUT_MS = 45_000;

/** The tool transport. Substitutable so a test can drive the real loop. */
export type CompareToolTransport = (
  name: string,
  args: Record<string, unknown>,
) => Promise<string>;

export interface CompareLoopInputs {
  /** Resolved by the route, inside the route's own error handling. */
  client: OpenAI;
  /** The wire string this instance reaches the requested model with. */
  endpointModel: string;
  /** The requested model's catalog settings (#548); `undefined` when it has none. */
  requestSettings: ModelRequestSettings | undefined;
  /** The caller's question, verbatim. */
  prompt: string;
  /** Built by the route for the requested portal. */
  systemPrompt: string;
  /**
   * The requested portal, injected into Socrata calls that omit one — absent
   * when the caller named none and this instance configured no default (#407).
   * `runToolLoop` injects only when it has a value, so an absent portal leaves
   * each call naming its own and the span recording exactly that.
   */
  portal?: string;
  /**
   * The one Socrata portal a locked instance serves (#436), or omitted when the
   * instance is not locked. Selects the locked tool text and is handed to the
   * core, which refuses a call naming another portal as a rejected call.
   */
  lockedPortal?: string;
  /**
   * The instance's configuration as the route read it for this run, so the
   * prompt and the tools describe one configuration. Absent, it is read here.
   */
  configured?: McpRegistryEnv;
  /**
   * The source ids the run selects (#599 D3); absent, every source the
   * configuration offers. The route passes `DEFAULT_SOURCE_SELECTION` until
   * a request can carry one.
   */
  selection?: SourceSelection;
  /**
   * The tool transport, for tests. Defaults to the live MCP client bound to
   * the sources the run's tools offer, which `selection` narrows (R6 W1; F-T1,
   * S6 B3), so a call to a source the tools leave out is
   * refused before any request — the ONLY seam this factory exposes, and
   * deliberately one level below the loop: substituting it restates no loop
   * configuration at all.
   */
  callTool?: CompareToolTransport;
  /**
   * What an in-loop run is given (#644 W1), when the route runs in loop: its
   * first tools (`load_source` alone) and its transport replace the
   * all-sources ones, and the route passes its first system prompt as
   * `systemPrompt`. Absent, every option below is what it was before the
   * setting existed.
   */
  inLoop?: InLoopRouting;
  /**
   * The run's citing step (CV2, website #837), with the cited-values setting on: `cite_values` follows every other tool
   * and the loop answers it. In loop the routing composes the tool and the guidance (`createInLoopRouting`'s
   * `citeStep`); under all sources the route composes the guidance and this factory the tool. Absent, every option is
   * the base's.
   */
  citeStep?: CiteStep;
}

/**
 * Everything `runToolLoop` needs to run the MCP half of one comparison. The
 * caps, the tool set, the portal and the tool bound are all fixed here; the
 * route supplies only what it read off the request.
 */
export function compareLoopOptions(inputs: CompareLoopInputs): ToolLoopOptions {
  const { client, endpointModel, requestSettings, prompt, systemPrompt, portal, lockedPortal, configured, selection, inLoop, citeStep } = inputs;
  // The same schemas either way; under the lock their text stops inviting
  // other portals (#436). Only the sources this instance configures
  // (sprint 238, D2), narrowed by the selection (#599 D3).
  // CV2: with the setting on, `cite_values` after every other tool (in loop, the routing adds it); off, the same array.
  const tools = inLoop ? inLoop.firstTools : withCiteTool(offeredMcpTools(mcpToolsFor(lockedPortal), configured, selection), citeStep);
  // F-T1 (S6 B3): a run dispatches only to the sources its tools offer. The client is told the sources of the tools
  // above, not the reader's whole selection, which may name a source outside the eight the tools carry; at the eight
  // the two were one. In loop the routing's transport is bound to its loaded set.
  const dispatchSelection = toolSourcesSelection(tools);
  const callTool = inputs.callTool
    ?? inLoop?.executeToolCall
    ?? ((name: string, args: Record<string, unknown>) => callMcpTool(name, args, { selection: dispatchSelection }));
  // The target the dispatch sends each call to, from the same selection the
  // client is told (or the loaded set, in loop): the loop core decides a pack's
  // call from it (S2-B F1).
  const dispatchTarget = inLoop?.dispatchTarget
    ?? ((name: string) => dispatchTargetOf(name, configured ?? readMcpEnvFromProcess(), dispatchSelection));

  return {
    client,
    endpointModel,
    requestSettings,
    prompt,
    systemPrompt,
    tools,
    maxIterations: COMPARE_MAX_ITERATIONS,
    maxTokens: COMPARE_MAX_TOKENS,
    // No cumulative token budget: this caller has never had one, and the cap
    // above already bounds a run. Omitted rather than set to some number
    // nothing measured — `undefined` is unbounded in the core.
    maxToolResultChars: COMPARE_MAX_TOOL_RESULT_CHARS,
    // The route answers with one JSON body; there is no reader attached to the
    // model call to stream an answer to.
    finalTurn: 'blocking',
    logContext: 'compare',
    // The core injects this into a Socrata `get_data` call that omits a
    // portal, above the record and the span; Data Commons tools are untouched.
    portal,
    lockedPortal,
    toolTimeoutMs: COMPARE_MCP_TOOL_TIMEOUT_MS,
    executeToolCall: callTool,
    dispatchTarget,
    // In loop (#644 W1): the load step; this route holds no stream, so an
    // Ask-first source is declined with no hold.
    // The search step beside it (S3-B W2), when the routing offers one; the loop refuses `find_source` without it.
    ...(inLoop ? { loadStep: inLoop.loadStep, ...(inLoop.searchStep ? { searchStep: inLoop.searchStep } : {}) } : {}),
    // CV2: the citing step, answered by the loop and never sent to a source; on this blocking turn the answer is
    // written whole before the route returns it. Absent with the setting off.
    ...(citeStep ? { citeStep } : {}),
  };
}

/**
 * The `withMcp` half of the `POST /api/compare` response body.
 *
 * Same four fields, same names, same order as before the migration. What
 * changed is inside `tools_called[]`, which now carries the shared record
 * (`operationType`, `reason`, `resultSummary`, `duration_ms` and, for a call
 * that failed, `failed`/`failureKind`) instead of `{name, args}` alone — the
 * shape #321 gave every other caller, because a failed call is otherwise
 * indistinguishable from a zero-row one. `docs/project-plan.md` documents the
 * body and was updated with this change.
 */
export interface CompareCompletionResult {
  content: string;
  duration_ms: number;
  // #374: optional so this declaration agrees with its siblings
  // (openrouter-streaming.ts's CompletionResult, streaming.ts's CompleteEvent).
  // The value below is unaffected: `result.usage.totalTokens` is a SUM over
  // the loop's turns and stays a definite `number` (absence contributes
  // nothing to a sum) per Wave N8 P4b's ruling in absent-usage.test.ts — this
  // caller never actually produces `undefined` here, this is a type-shape
  // consistency change only.
  tokens_used?: number;
  tools_called?: ToolCallRecord[];
}

/**
 * Adapt one `ToolLoopResult` into that body.
 *
 * `tokens_used` is the run's CUMULATIVE total. The deleted loop reported the
 * last call's `usage.total_tokens` only, which under-reported a multi-round
 * query by every round but the last — the same field on `/api/compare-stream`
 * and on a replay has always been cumulative.
 *
 * `tools_called` is omitted rather than empty when no tool ran, exactly as
 * before: an API client distinguishing "no tools" from "an empty list" sees
 * what it saw.
 */
export function compareCompletionResult(result: ToolLoopResult): CompareCompletionResult {
  return {
    content: result.content,
    duration_ms: result.durationMs,
    tokens_used: result.usage.totalTokens,
    tools_called: result.toolCalls.length > 0 ? result.toolCalls : undefined,
  };
}
