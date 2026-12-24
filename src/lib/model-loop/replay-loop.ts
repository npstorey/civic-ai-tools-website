/**
 * Replay's loop configuration, in one place (#345 P3).
 *
 * WHY THIS IS A MODULE AND NOT A LITERAL IN THE ROUTE. `replay/route.ts` is a
 * Next route handler: `node --test` cannot invoke one, and 0 of the 74 test
 * files in this tree resolve the `@/` alias the route imports through. A test
 * that hand-rolled replay's options in its own body would therefore be
 * measuring a copy — configuration written twice diverges, and the divergence
 * would be invisible in exactly the direction that matters (a cap the route
 * raised, a portal the route stopped injecting). So the configuration lives
 * here, under relative imports only, and both the route and its tests obtain
 * it from the same call.
 *
 * WHAT THE ROUTE STILL OWNS. Everything about being a route: the session
 * check, the caller-supplied key, the MCP routing refusal, the record and
 * package reads, the hash-only-visibility refusal, the declared→endpoint model
 * mapping, and the whole error-classification tail. This module owns only what
 * the LOOP is given — which since #384 includes the portal derivation
 * (`replayPortalForPackage`), because what the loop is given is exactly what a
 * test must be able to read.
 *
 * AND SINCE #432, THE ROUTE'S PORTAL DECISION ITSELF. Deriving the portal was
 * moved here in #384; USING it stayed in the route, three lines that read
 * `replayPortalForPackage(pkg)`, composed a system prompt for whatever came
 * back, and handed both to `replayLoopOptions`. Those three lines were covered
 * by two assertions over the route's TEXT — that one named hostname does not
 * appear in it, and that the string `replayPortalForPackage(` does — and a
 * route that called the derivation and then coalesced a fallback around the
 * result satisfied both. Demonstrated on a runner rather than argued: with
 * `const portal = replayPortalForPackage(pkg) ?? pkg.dataSources[0]?.portalUrl…`
 * live in the route — the N10 defect exactly, an aggregate endpoint handed to a
 * replay as a Socrata portal and folded into a SIGNED consistency attestation —
 * CI was green over 1554 tests.
 *
 * So the decision is `replayLoopOptionsForPackage` below: one call, taking the
 * stored package and returning the options `runToolLoop` runs. The route holds
 * no portal, composes no system prompt and names neither, so there is no route
 * expression left for a fallback to sit in; and the value production actually
 * uses is now a value the suite can read, which is what
 * `derived-replay-portal-reaches-the-record.test.ts` reads.
 *
 * THE ARGS-IDENTITY CONSTRAINT, restated because this is the caller it bites.
 * The core injects `portal` into the very `args` object it records — the same
 * object, by reference (see the header of `run-tool-loop.ts`).
 * `canonicalizeToolCall` (`src/lib/evidence/tool-call-identity.ts`) keys a
 * replay run on the tool name plus a canonical JSON serialisation of the
 * WHOLE argument object — every field, not a hand-picked few — and those keys
 * are an input to a signed consistency attestation. Clone or freeze that
 * object anywhere on this path and the injected portal stops reaching the
 * record: the serialisation changes, so the key changes, and nothing in the
 * diff points at the cause.
 */

import type OpenAI from 'openai';
import { CIVIC_MANIFEST, isOfferedReason, type OfferedReason, type SourceSelection } from '@typedstandards/civic-typed-router';
import type { ModelRequestSettings } from '../model-catalog.ts';
import { mcpTools, offeredMcpTools, toolSourcesSelection } from '../mcp/tools.ts';
import { callMcpTool } from '../mcp/client.ts';
import { buildMcpRegistry, dispatchTargetOf, readMcpEnvFromProcess, type McpRegistryEnv } from '../mcp/registry.ts';
import type { ReplayOfferedSet } from '../evidence/consistency-metrics.ts';
import { buildSystemPrompt } from '../mcp/socrata-skill.ts';
import { sourceIdForToolName } from '../mcp/operation-types.ts';
import { CIVIC_SOURCE_REGISTRY } from '../evidence/data-sources.ts';
import type { CiteStep, ToolLoopOptions } from './run-tool-loop.ts';
import { withCitedValuesGuidance, withCiteTool } from '../cited-values/step.ts';
import { recordedAliasResolver } from '../flows/recorded-alias.ts';
import { dispatchRouter } from '../mcp/served-sources.ts';
import { createInLoopRouting, directorySet, DIRECTORY_SET_RULE, type InLoopRouting } from '../mcp/routing-mode.ts';

/** Tool-calling rounds before the loop stops and asks for an answer. */
export const REPLAY_MAX_ITERATIONS = 20;
/** The token limit on every request a replay makes. */
export const REPLAY_MAX_TOKENS = 4000;
/** Cumulative token budget for one replay run. */
export const REPLAY_MAX_CUMULATIVE_TOKENS = 200_000;
/** Bound on one tool result fed back to the model as context. */
export const REPLAY_MAX_TOOL_RESULT_CHARS = 50_000;
/**
 * Per-tool-call timeout. A replay is one leg of an N-run consistency test, so
 * one unresponsive source must fail its own call rather than hold the whole
 * run — and the caller of the route is a browser waiting on a response.
 */
export const REPLAY_MCP_TOOL_TIMEOUT_MS = 45_000;

/** The tool transport. Substitutable so a test can drive the real loop. */
export type ReplayToolTransport = (
  name: string,
  args: Record<string, unknown>,
) => Promise<string>;

export interface ReplayLoopInputs {
  /** Built by the route from the caller-supplied key, in the route's own error handling. */
  client: OpenAI;
  /** The wire string this instance reaches the record's model with. */
  endpointModel: string;
  /** That model's catalog settings (#548); `undefined` when it has none. */
  requestSettings: ModelRequestSettings | undefined;
  /** The record's prompt text, verbatim. */
  prompt: string;
  /** Regenerated fresh for the record's portal by the route. */
  systemPrompt: string;
  /**
   * The portal the record's own answered calls named
   * (`replayPortalForPackage`; a failed call names none), injected into
   * Socrata calls that omit one. Absent when the record named none: nothing
   * is injected, and the replay runs on whatever the source defaults to —
   * exactly as the recorded run did (#384, F2).
   */
  portal?: string;
  /**
   * The tool transport, for tests. Defaults to the live MCP client, bound to
   * `selection` when there is one — deliberately one level below the loop:
   * substituting it restates no loop configuration at all.
   */
  callTool?: ReplayToolTransport;
  /**
   * The source ids the replay is offered (#632 D8 i): the tools array and the
   * default transport are narrowed to them. Absent, the full vocabulary,
   * `mcpTools`, and the client unbound — a replay of a record that states no
   * set. Supplied by `replayLoopOptionsForPackage` from `replayOfferedSet`.
   */
  selection?: SourceSelection;
  /** The configuration `selection` is read against; absent, read here. */
  configured?: McpRegistryEnv;
  /**
   * What an in-loop replay is given (#644 W1, C2): its first tools
   * (`load_source` alone), its transport and its load step replace the
   * narrowed ones, and `systemPrompt` is its directory. Supplied by
   * `replayLoopOptionsForPackage` for a record whose `routing.method` is
   * `in-loop`; absent, every option is what it was before in-loop routing.
   */
  inLoop?: InLoopRouting;
  /**
   * The per-tool-call timeout, in milliseconds. Overridable for ONE reason
   * (#357): a case that drives a transport which genuinely never settles
   * cannot wait 45 real seconds, and a case that fakes the timeout by throwing
   * its wording measures `classifyStreamError`'s text mapping instead of the
   * race — which is why the test named for this behaviour stayed green with
   * the whole race deleted.
   *
   * Production passes nothing and gets `REPLAY_MCP_TOOL_TIMEOUT_MS`. The
   * source-drift guard in this file's tests asserts the route supplies neither
   * this nor `callTool`: both seams exist for tests, not for production.
   */
  toolTimeoutMs?: number;
  /**
   * The replay's citing step (CV2, website #837), with the cited-values setting on where the replay runs: the guidance
   * follows the replay's system prompt, `cite_values` follows every other tool, and the loop answers it; in loop the
   * routing composes both. Absent, every option is the base's. A replay makes no record, so the step's list reaches none.
   */
  citeStep?: CiteStep;
}

/**
 * The catalogue types whose `dataSources[].portalUrl` is a portal a `get_data`
 * call could address — DERIVED, not listed (#409 P8, cold-read F1).
 *
 * WHY THIS IS NOT A LITERAL. The rule the replay portal has to satisfy is not
 * "is not one of the two endpoints we have seen go wrong"; it is "is a portal
 * `get_data` can be pointed at". Those differ in exactly one direction, and it
 * is the direction that matters: a fourth catalogue type added next year is
 * not addressable by `get_data` until something says it is, and a blocklist
 * admits it by silence on the day it appears. So the set is computed from the
 * two registries that already answer the question:
 *
 *   - `sourceIdForToolName('get_data')` — the app's MCP layer, which knows
 *     which SOURCE hosts `get_data` (`socrata`);
 *   - `CIVIC_SOURCE_REGISTRY[sourceId].catalogType` — the harness's source
 *     registry, which knows what `catalogType` that source's `dataSources`
 *     entries carry.
 *
 * Every other catalogue type is reached by a tool that takes no Socrata
 * portal: `data-commons` by `get_observations`, `ckan` by `ckan__execute_sql`.
 * An entry from one of those states the endpoint its own source was called at,
 * which is not a value any `get_data` argument may be set to.
 *
 * FAIL-CLOSED, AND GUARDED. If either registry stops answering, this set is
 * empty and a replay simply injects no portal — a degradation, never a false
 * claim. `replay-portal-is-addressable.test.ts` asserts the derived set is
 * exactly `socrata` today, so an empty set is a red suite rather than a
 * production path that has quietly gone quiet.
 */
const GET_DATA_ADDRESSABLE_CATALOG_TYPES: ReadonlySet<string> = (() => {
  const sourceId = sourceIdForToolName('get_data');
  const catalogType = sourceId ? CIVIC_SOURCE_REGISTRY[sourceId]?.catalogType : undefined;
  return new Set(catalogType ? [catalogType] : []);
})();

/**
 * Is this `dataSources[]` entry's `portalUrl` a portal a `get_data` call could
 * be addressed to?
 *
 * `catalogType` is the discriminator a published package actually carries on
 * every entry (required by `DataSourceEntry`; measured present on all 39
 * entries across the 34 records published at the reference deployment on
 * 2026-09-06, with values `socrata`, `data-commons` and `ckan`). An entry that
 * states no catalogue type states nothing about addressability, and is read the
 * same way as one that states an unrecognised type: not known to be
 * addressable, so it supplies no portal.
 */
export function isGetDataAddressableSource(entry: { catalogType?: string }): boolean {
  return (
    typeof entry.catalogType === 'string'
    && GET_DATA_ADDRESSABLE_CATALOG_TYPES.has(entry.catalogType)
  );
}

/** The derived set, for the guard that keeps the derivation honest. */
export function getDataAddressableCatalogTypes(): ReadonlySet<string> {
  return GET_DATA_ADDRESSABLE_CATALOG_TYPES;
}

/**
 * The portal a replay runs on, read off the record and nothing else (#384,
 * F2). The route used to take the first data source's portal and, for a
 * record with no data-source entry — a `search`/`fetch`-only run has none —
 * fall back to a literal domain the record never mentioned, which then
 * reached every `get_data` call the replay injected into and, through
 * `canonicalizeToolCall`, a signed consistency attestation.
 *
 * Order: the first `queries[]` entry that named a portal and is not recorded
 * as failed (the loop's own record, app-side), else the first `dataSources[]`
 * entry that is BOTH addressable by `get_data` and carries a portal host, else
 * `undefined` — a record that named no portal a `get_data` could use replays
 * with none.
 *
 * THE SECOND CLAUSE'S FILTER (#409 P8, cold-read F1). Until this phase the
 * fallback took the first entry with any `portalUrl` and inspected nothing
 * else, so a record whose only source was aggregate or CKAN replayed with that
 * server's own endpoint standing in for a Socrata portal — measured live on 5
 * of the 34 published records (4 Data Commons, 1 CKAN). The value was not
 * inert: the route hands it to `buildSystemPrompt`, which writes it into the
 * model's instructions as "Default portal: …", and to this module as `portal`,
 * which the core injects into any `get_data` that omits one — reaching the
 * recorded arguments, the span's `tool.portal_domain`, and through
 * `canonicalizeToolCall` a SIGNED consistency attestation. A host no Socrata
 * call could ever have addressed was being named as the one the replay ran on.
 *
 * A mixed run keeps its Socrata portal: the filter selects the first entry
 * that IS addressable rather than rejecting the whole list when entry zero is
 * not, so an analysis that queried both an aggregate source and a portal still
 * replays on the portal it queried.
 *
 * THE FIRST CLAUSE SKIPS A FAILED CALL (Wave N16 P5, the cold read's F1 on
 * #518). The packager writes `portal` onto a `queries[]` entry whether or not
 * the call was answered, and this clause used to take the first entry naming a
 * portal without reading `failed`. A run whose first call was refused for
 * naming portal B, and which then answered on portal A, therefore replayed on
 * B: the replay's prompt named B, B was injected into every replayed `get_data`
 * naming none, and a signed consistency attestation compared a run on A with a
 * replay on B. Under `SITE_PORTAL_LOCKED` that is a replay reaching the portal
 * the lock refused; unlocked, the same shape arises whenever the first
 * portal-bearing call failed on a portal the run never reached. A call recorded
 * as failed reached no portal, so it names none a replay may run on.
 *
 * WHEN EVERY PORTAL-BEARING CALL FAILED, the derivation falls through to the
 * second clause, unchanged, and then to `undefined`. Chosen over the failed
 * call's portal because `dataSources[]` never lists a failed call (the harness
 * skips one before it resolves a source), so the fall-through can only name a
 * portal the run reached, and `undefined` is what a record that reached no
 * portal already gets: no portal injected, a prompt naming no default portal,
 * and replayed calls that carry the portal the model chose or none, which is
 * what the identity keys then record. The failed call's portal would re-run
 * against a portal the record shows no data from, and under the lock it is the
 * portal the lock refused. For a package this repository's packager builds,
 * the fall-through finds nothing in that case and the answer is `undefined`: a
 * Socrata `dataSources[]` entry exists only for an answered call that carried
 * a portal, and that call's `queries[]` entry carries the same portal.
 *
 * Only `failed === true` disqualifies an entry. A package with no failed entry
 * derives exactly what it derived before this clause read `failed`; measured
 * over the earlier suites' fixture shapes
 * (`replay-portal-skips-failed-calls.test.ts`) and over the 44 records
 * published at the reference deployment on 2026-09-24, none of which carries
 * a `failed` key.
 */
export function replayPortalForPackage(pkg: {
  queries: ReadonlyArray<{ portal?: string; failed?: boolean }>;
  dataSources: ReadonlyArray<{ catalogType?: string; portalUrl?: string }>;
}): string | undefined {
  const named = pkg.queries.find(
    (q) => q.failed !== true && typeof q.portal === 'string' && q.portal.length > 0,
  )?.portal;
  if (named) return named;
  const sourceUrl = pkg.dataSources.find(
    (d) =>
      isGetDataAddressableSource(d)
      && typeof d.portalUrl === 'string'
      && d.portalUrl.length > 0,
  )?.portalUrl;
  if (!sourceUrl) return undefined;
  return sourceUrl.replace(/^https?:\/\//, '');
}

/**
 * Everything `runToolLoop` needs to run one replay. The caps, the tool set,
 * the portal and the per-call timeout are all fixed here; the route supplies
 * only what it read off the record.
 *
 * The portal and the timeout are now VALUES this factory hands the core
 * rather than behaviour it performs (#359, #352). This module held the
 * reference implementation of both — the `get_data` guard three other callers
 * copied, and the only timer of the four that was cleared — and what it kept
 * is the two numbers and the one portal that are genuinely replay's. The
 * injection had to move because it ran inside `executeToolCall`, which the
 * core invokes after it has already recorded the call and stringified the
 * arguments onto the `mcp_tool_call` span: the span disagreed with the record,
 * and on a replay the record is what a signed consistency attestation is
 * computed over.
 */
export function replayLoopOptions(inputs: ReplayLoopInputs): ToolLoopOptions {
  const {
    client,
    endpointModel,
    requestSettings,
    prompt,
    systemPrompt,
    portal,
    selection,
    toolTimeoutMs = REPLAY_MCP_TOOL_TIMEOUT_MS,
    citeStep,
  } = inputs;
  const { inLoop } = inputs;
  // CV2: with the setting on, `cite_values` after every other tool and the guidance after the prompt (in loop, the
  // routing composed both); off, the same array and the same text.
  const tools = inLoop
    ? inLoop.firstTools
    : withCiteTool(selection === undefined
      ? mcpTools
      : offeredMcpTools(mcpTools, inputs.configured ?? readMcpEnvFromProcess(), selection), citeStep);
  // The dispatch follows the same set as the tools array: a call the replaying model makes to a tool outside it is
  // refused `not_offered` before any request (R6 W1). F-T1 (S6 B3): a run dispatches only to the sources its tools
  // offer, so the client is told the sources of the tools above, narrowed or not, never the loaded inventory's whole
  // offer, which holds sources outside the eight the tools carry. In loop the routing's transport is bound to its
  // loaded set.
  const dispatchSelection = toolSourcesSelection(tools);
  const callTool = inputs.callTool
    ?? inLoop?.executeToolCall
    ?? ((name: string, args: Record<string, unknown>) => callMcpTool(name, args, { selection: dispatchSelection }));
  // The target the dispatch sends each call to, from the same set the client
  // is told (or the loaded set, in loop): the loop core decides a pack's call
  // from it (S2-B F1).
  const dispatchTarget = inLoop?.dispatchTarget
    ?? ((name: string) => dispatchTargetOf(name, inputs.configured ?? readMcpEnvFromProcess(), dispatchSelection));

  return {
    client,
    endpointModel,
    requestSettings,
    prompt,
    systemPrompt: inLoop ? systemPrompt : withCitedValuesGuidance(systemPrompt, citeStep),
    tools,
    maxIterations: REPLAY_MAX_ITERATIONS,
    maxTokens: REPLAY_MAX_TOKENS,
    maxCumulativeTokens: REPLAY_MAX_CUMULATIVE_TOKENS,
    maxToolResultChars: REPLAY_MAX_TOOL_RESULT_CHARS,
    // A replay has no reader attached to the model call: the client that
    // started it is waiting on one JSON body, and the answering turn is the
    // published output of this run.
    finalTurn: 'blocking',
    logContext: 'replay',
    // Injected by the core into a Socrata `get_data` call that omits a portal,
    // above the record and the span; Data Commons tools are untouched.
    portal,
    // Raced and cleared by the core, so one unresponsive source fails its own
    // call rather than holding the replay open.
    toolTimeoutMs,
    executeToolCall: callTool,
    dispatchTarget,
    // In loop (#644 W1): the load step. A replay holds no stream. Its listed
    // and searchable sets are equal (B6), so it has no search step; passed as
    // the routing gives it, so the loop's guard holds for a replay too.
    ...(inLoop ? { loadStep: inLoop.loadStep, ...(inLoop.searchStep ? { searchStep: inLoop.searchStep } : {}) } : {}),
    // CV2: the citing step, answered by the loop and sent to no source; on this blocking turn the answer is written
    // whole before the route returns it. Absent with the setting off.
    ...(citeStep ? { citeStep } : {}),
  };
}

/** The two fields of a stored package the replay portal is derived from. */
export type ReplayPortalSource = Parameters<typeof replayPortalForPackage>[0];

/** The extension keys a package states its offered set under: the harness's
 *  `COMPOSITION_EXTENSION_KEY` and `ENVIRONMENT_EXTENSION_KEY`, which it does
 *  not export at 0.7.0; the record page reads them by the same literals. */
const COMPOSITION_EXTENSION = 'org.civicaitools.composition';
const ENVIRONMENT_EXTENSION = 'org.civicaitools.environment';

/** The field of a stored package its offered set is read from. */
export interface ReplayOfferedSetSource {
  extensions?: Record<string, unknown>;
  /** The package's trace, inline or a reference (#644 W2): its load spans say what the run loaded. */
  trace?: unknown;
}

/**
 * The offered set, and one field more (#644 W2 [B]): `loadedUnstated`, the
 * sources the record's trace shows loaded that its stated set leaves out, in
 * manifest order. After the pause, a source set to Ask first and allowed when
 * asked is loaded and stated `not-consented` (C4), so a replay runs without
 * it; `lacking`'s sentence ("This site does not offer it") would be false for
 * it. Unsigned, as the offered set is (#632 D8): the replay route returns it
 * inside `offeredSet`, and no signed run carries it. It changes nothing a
 * replay offers. Absent when there is no such source, so every offered set
 * that names none reads as it did before.
 *
 * And `statesNoSource` (S6 B3): the set `statedOfferedSet` took from the
 * record's `sourcesOffered` is empty. With `from` it carries that reader's
 * answer to the dialog, which holds no package, so the dialog's sentence on
 * listed sources (`FIND_SOURCE_WORDS.replayOnlyListed`) and the replay read
 * one decision. `sources` and `lacking` cannot say it: both are also empty for
 * a replayer with none of the listed sources On. Unsigned and changing
 * nothing a replay offers, as above; absent for every other set.
 */
export type ReplayOfferedSetWithLoads = ReplayOfferedSet & { loadedUnstated?: string[]; statesNoSource?: true };

/**
 * The sources the record's inline trace shows loaded (a load span whose outcome is `loaded`), in manifest order.
 * Each alias is read as the record meant it (CKAN-1 P3, A-C6: `recordedAliasResolver`), not by the live manifest.
 * The manifest is the served one (`dispatchRouter`): only an in-loop run loads, and it can load any source the site
 * serves, at the hundred one outside the eight the static router names (F-B4, S6 B3).
 */
function loadedInTrace(pkg: ReplayOfferedSetSource): string[] {
  const trace = pkg.trace;
  const resourceSpans = trace && typeof trace === 'object' ? (trace as { resourceSpans?: unknown }).resourceSpans : undefined;
  if (!Array.isArray(resourceSpans)) return [];
  const aliases = new Set<string>();
  for (const resource of resourceSpans as Array<{ scopeSpans?: Array<{ spans?: Array<{ attributes?: Array<{ key?: string; value?: { stringValue?: string } }> }> }> }>) {
    for (const scope of resource?.scopeSpans ?? []) {
      for (const span of scope?.spans ?? []) {
        const attrs = Object.fromEntries((span?.attributes ?? []).map((a) => [a?.key, a?.value?.stringValue]));
        if (attrs['tool.operation_type'] !== 'load_source' || attrs['tool.load_outcome'] !== 'loaded') continue;
        try {
          const alias = (JSON.parse(String(attrs['tool.arguments'])) as { alias?: unknown }).alias;
          if (typeof alias === 'string') aliases.add(alias);
        } catch {
          /* a span whose arguments do not parse names no source */
        }
      }
    }
  }
  const resolve = recordedAliasResolver(pkg);
  const loaded = new Set([...aliases].map((alias) => resolve(alias)).filter((id): id is string => id !== undefined));
  return dispatchRouter().manifest.filter((entry) => loaded.has(entry.sourceId)).map((entry) => entry.sourceId);
}

/** The method a record's composition block states its sources were chosen
 *  by (`routing.method`, harness 0.10.0), or `undefined` for a record that
 *  states none: every record made before in-loop routing, and every
 *  all-sources record. */
export function recordRoutingMethod(pkg: ReplayOfferedSetSource): string | undefined {
  const composition = pkg.extensions?.[COMPOSITION_EXTENSION] as { routing?: unknown } | undefined;
  const routing = composition && typeof composition === 'object' ? composition.routing : undefined;
  const method = routing && typeof routing === 'object' ? (routing as { method?: unknown }).method : undefined;
  return typeof method === 'string' ? method : undefined;
}

/**
 * The routing configuration a record's composition block states
 * (`routingConfiguration`, harness 0.14.0; ADR-0033 amendment 5), or
 * `undefined` for a record that states none. Read for showing only (B6, S3-B
 * W2): a replay lists its whole narrowed set and offers no search, so the
 * configuration the original run was routed under is shown to the reader of
 * the replay and never applied again. Unsigned, as the offered set is.
 */
export function recordRoutingConfiguration(pkg: ReplayOfferedSetSource): RecordedRoutingConfiguration | undefined {
  const composition = pkg.extensions?.[COMPOSITION_EXTENSION] as { routingConfiguration?: unknown } | undefined;
  const value = composition && typeof composition === 'object' ? composition.routingConfiguration : undefined;
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as RecordedRoutingConfiguration) : undefined;
}

/** A recorded routing configuration, as the composition block states it. */
export interface RecordedRoutingConfiguration {
  rule: { id: string; version: string };
  cap: string;
  search: 'none' | { method: string; version: string };
  inventory: { id: string; version: string; hash: string };
  hash: string;
}

/** The set the record states, or `null` when it states none. */
function statedOfferedSet(pkg: ReplayOfferedSetSource): { from: 'sourcesOffered' | 'mcpServers'; ids: string[] } | null {
  const composition = pkg.extensions?.[COMPOSITION_EXTENSION] as { sourcesOffered?: unknown } | undefined;
  if (composition && typeof composition === 'object' && Array.isArray(composition.sourcesOffered)) {
    const ids = (composition.sourcesOffered as Array<{ sourceId?: unknown; reason?: unknown } | null>)
      .filter((entry) => entry !== null && typeof entry === 'object' && typeof entry.sourceId === 'string'
        && typeof entry.reason === 'string' && isOfferedReason(entry.reason as OfferedReason))
      .map((entry) => entry!.sourceId as string);
    return { from: 'sourcesOffered', ids: [...new Set(ids)] };
  }
  const environment = pkg.extensions?.[ENVIRONMENT_EXTENSION] as { mcpServers?: unknown } | undefined;
  if (environment && typeof environment === 'object' && Array.isArray(environment.mcpServers)) {
    const ids = (environment.mcpServers as Array<{ name?: unknown } | null>)
      .filter((entry) => entry !== null && typeof entry === 'object' && typeof entry.name === 'string' && entry.name.length > 0)
      .map((entry) => entry!.name as string);
    if (ids.length > 0) return { from: 'mcpServers', ids: [...new Set(ids)] };
  }
  return null;
}

/**
 * The sources a replay of `pkg` is offered on this instance (#632 D8 = A,
 * part i). Pure; `replayLoopOptionsForPackage` reads it to narrow the tools,
 * the prompt and the transport, and the replay route reads it to state the
 * set in its response — two readers of one decision, as `resolveToolCall` is
 * read by both `routeToolCall` and `resolveServerForTool`.
 *
 * The record's set: its composition block's `sourcesOffered` entries whose
 * reason is `configured` or `selected` (`from: 'sourcesOffered'`, every record
 * packaged since R2's W4); else the NAMED entries of its environment block's
 * `mcpServers` (`from: 'mcpServers'`: a datHere record packaged before W4,
 * whose names are the servers configured when it was published, not
 * necessarily the run's). A nameless entry counts for nothing: it yields no
 * source id without a mapping from another instance's URL, which this
 * instance's configuration cannot supply. A record with neither states no set
 * (`from: 'none'`).
 *
 * `sources` is one rule for every `from`: the source ids whose tools the
 * replay's tools array carries, in manifest order. With no set stated that is
 * the full vocabulary, every manifest source, as replay offered before W1;
 * otherwise the stated set intersected with the sources routable here and with
 * `replayerSelection`. An empty stated set replays with no source tool, never
 * the full vocabulary. `lacking` names a stated source this instance cannot
 * route, served sources first, then any id the served manifest does not hold.
 * The vocabulary is the served manifest for a record of an in-loop run and
 * the eight the all-sources tools carry for any other (F-B4, S6 B3).
 *
 * `replayerSelection` is the replayer's own On states (#632 C6): a replayer
 * consents for themselves (design §1.6). W1 adds the input and nothing feeds
 * it: absent, the replayer narrows nothing. W2 supplies it from the consent
 * store, to this function and to `replayLoopOptionsForPackage` alike.
 */
export function replayOfferedSet(
  pkg: ReplayOfferedSetSource,
  configured: McpRegistryEnv = readMcpEnvFromProcess(),
  replayerSelection?: SourceSelection,
): ReplayOfferedSetWithLoads {
  // F-B4 (S6 B3): the vocabulary is the sources whose tools the replay can carry. A record of an in-loop run replays
  // in loop, whose directory lists any source the site serves (`dispatchRouter`), at the hundred one outside the eight
  // the static router names; any other replay runs on the all-sources tools, which carry the eight's (B2-4), so its
  // vocabulary stays the eight and the response's `sources` stays the set the tools array carries.
  const router = dispatchRouter();
  const vocabulary = recordRoutingMethod(pkg) === 'in-loop' ? router.manifest : CIVIC_MANIFEST;
  const manifestIds = vocabulary.map((entry) => entry.sourceId);
  const servedIds = router.manifest.map((entry) => entry.sourceId);
  const registry = buildMcpRegistry(configured);
  // A pack is routable when its base is and the configuration offers it: on an instance locked to a portal other
  // than a Socrata pack's own, the router leaves the pack unconfigured (S3-B W2, F1 and A4; G0-6 = A), so a replay
  // of a record that offered City Record does not offer it there, and names it among the sources this site lacks.
  const packsOffered = new Set(router.offeredSkillSources(configured));
  const routable = (id: string): boolean => Object.hasOwn(registry.servers, id) || Object.hasOwn(registry.hosted, id) || router.manifest.some((entry) => entry.sourceId === id && entry.base !== undefined && routable(entry.base) && packsOffered.has(id));
  const replayerOn = (id: string) => replayerSelection === undefined || replayerSelection.includes(id);
  const stated = statedOfferedSet(pkg);
  if (stated === null) {
    return {
      from: 'none',
      sources: replayerSelection === undefined ? manifestIds : manifestIds.filter((id) => routable(id) && replayerOn(id)),
      lacking: [],
      // No stated set: the replay is offered every source, so it leaves none out.
    };
  }
  const named = new Set(stated.ids);
  const loadedUnstated = loadedInTrace(pkg).filter((id) => !named.has(id));
  return {
    from: stated.from,
    sources: manifestIds.filter((id) => named.has(id) && routable(id) && replayerOn(id)),
    // What this site lacks is read over every source it serves, not the vocabulary: a served source an all-sources
    // replay's tools do not carry was not carried by the recorded run's tools either, and the site does offer it.
    lacking: [
      ...servedIds.filter((id) => named.has(id) && !routable(id)),
      ...stated.ids.filter((id) => !servedIds.includes(id)),
    ],
    ...(loadedUnstated.length > 0 ? { loadedUnstated } : {}),
    ...(stated.ids.length === 0 ? { statesNoSource: true as const } : {}),
  };
}

/** Whether a replay narrows at all: a stated set, or a replayer's selection. */
function isNarrowed(offered: ReplayOfferedSet, replayerSelection: SourceSelection): boolean {
  return offered.from !== 'none' || replayerSelection !== undefined;
}

/**
 * Composes the system prompt a replay runs under. Defaults to
 * `buildSystemPrompt`; substitutable for the same reason `callTool` is, and
 * for one more: `buildSystemPrompt` reaches three MCP servers for their skill
 * text, so a case that drove it would be measuring the network as well as the
 * decision. A test injects a recorder and reads back the portal the composer
 * was given, which is the half of the journey the loop options cannot show.
 */
export type ReplaySystemPromptComposer = (
  portal?: string,
  configured?: McpRegistryEnv,
  selection?: SourceSelection,
) => Promise<string>;

export interface ReplayForPackageInputs {
  /** The stored package, read from storage by the route. */
  pkg: ReplayPortalSource & ReplayOfferedSetSource;
  /** The replayer's On states (#632 C6); see `replayOfferedSet`. The replay
   *  route passes the consent store's selection (R6 W2). */
  replayerSelection?: SourceSelection;
  /** Built by the route from the caller-supplied key, in the route's own error handling. */
  client: OpenAI;
  /** The wire string this instance reaches the record's model with. */
  endpointModel: string;
  /** That model's catalog settings (#548); `undefined` when it has none. */
  requestSettings: ModelRequestSettings | undefined;
  /** The record's prompt text, verbatim. */
  prompt: string;
  /** For tests only; production passes nothing. See the type's own note. */
  composeSystemPrompt?: ReplaySystemPromptComposer;
  /** For tests only; production passes nothing. */
  callTool?: ReplayToolTransport;
  /** For tests only; production passes nothing. */
  toolTimeoutMs?: number;
  /** The replay's citing step (CV2), with the setting on where the replay runs; see `ReplayLoopInputs.citeStep`. */
  citeStep?: CiteStep;
}

/**
 * The replay route's portal decision, end to end and in one place (#432).
 *
 * Everything between "here is the record's package" and "here are the options
 * the loop runs": the portal derived off the package and nothing else, the
 * system prompt composed for that portal, and both placed into the loop
 * options. The route supplies the three things only a route can know — the
 * client built from the caller's key, the endpoint model with its settings,
 * the prompt text — and takes the result.
 *
 * WHY THIS IS A FUNCTION AND NOT THREE LINES IN THE ROUTE. Same reason the
 * configuration is, one paragraph up in this file's header, and now with a
 * measured cost attached: a Next route handler cannot be invoked by
 * `node --test`, so any assertion about lines living there can only read them
 * as characters. A character-level assertion enumerates; it caught one
 * hostname and passed on every other way of writing the same defect, including
 * the one that had just been fixed. Moved here, the decision is a value a
 * driven case reads — the same value production hands to `runToolLoop`, not a
 * copy of it composed in a test body.
 *
 * The portal is deliberately not a parameter. A caller cannot pass one in, so
 * a replay cannot run on a portal that was not derived from the record it is
 * replaying — which is the property, stated in the type rather than asserted
 * about the text of one caller.
 */
export async function replayLoopOptionsForPackage(
  inputs: ReplayForPackageInputs,
): Promise<ToolLoopOptions> {
  const {
    pkg,
    composeSystemPrompt = buildSystemPrompt,
    replayerSelection,
    ...loopInputs
  } = inputs;

  // The portal the record's own answered calls named, or none (#384 F2; a
  // failed call names none, N16 P5). A record that
  // named no portal — a search/fetch-only run has no data-source entry, and an
  // aggregate or CKAN source states an endpoint no `get_data` could address —
  // replays with nothing injected and a system prompt that names no default
  // portal, rather than on a domain the record never mentioned. Absence is
  // recorded as absence in the replayed calls' arguments, and so in the
  // identity keys the consistency attestation is computed over.
  const portal = replayPortalForPackage(pkg);

  // The record's offered set (#632 D8 i), read once against this instance's
  // configuration. A record that states none, replayed by a replayer who
  // narrows nothing, replays exactly as before W1: the full vocabulary, the
  // prompt composed for the instance, the client unbound.
  const configured = readMcpEnvFromProcess();
  const offered = replayOfferedSet(pkg, configured, replayerSelection);
  if (!isNarrowed(offered, replayerSelection)) {
    // Regenerated fresh — the guidance may have moved since the record was
    // published — but for THIS portal, or for none.
    const systemPrompt = await composeSystemPrompt(portal);
    return replayLoopOptions({ ...loopInputs, systemPrompt, portal });
  }

  // A record of an in-loop run (#644 W1, C2) replays in loop over the same
  // narrowed set: the directory over it, `load_source`, and the load step, so
  // the replaying model chooses what to load as the recorded one did. The
  // replayer's consent has already narrowed the set to its On sources (C6),
  // so every source listed loads. An empty set is not run in loop: it replays
  // as below, with no source tool.
  if (recordRoutingMethod(pkg) === 'in-loop' && offered.sources.length > 0) {
    const directory = directorySet(configured, { enforced: false, states: {} })
      .filter((entry) => offered.sources.includes(entry.sourceId));
    if (directory.length > 0) {
      const transport = loopInputs.callTool;
      // B6 (S3-B W2): the whole narrowed set is listed and is the searchable
      // set, under `directory-set`, so a replay offers no search even of a
      // record whose run searched; the record's routing configuration is
      // shown to the reader (`recordRoutingConfiguration`), never applied.
      const inLoop = await createInLoopRouting({
        portal,
        configured,
        directory,
        searchable: directory,
        rule: DIRECTORY_SET_RULE,
        selection: offered.sources,
        ...(transport ? { callTool: (name: string, args: Record<string, unknown>) => transport(name, args) } : {}),
        // CV2: the citing step's guidance and tool on every request the session composes; absent with the setting off.
        ...(loopInputs.citeStep ? { citeStep: loopInputs.citeStep } : {}),
      });
      return replayLoopOptions({ ...loopInputs, systemPrompt: inLoop.firstSystemPrompt, portal, configured, selection: offered.sources, inLoop });
    }
  }

  // Narrowed: the prompt, the tools array and the transport all read the same
  // set, so the prompt names no tool the array lacks and the dispatch refuses
  // what neither offers.
  const systemPrompt = await composeSystemPrompt(portal, configured, offered.sources);
  return replayLoopOptions({ ...loopInputs, systemPrompt, portal, configured, selection: offered.sources });
}
