/**
 * How a question's data sources reach the model (#644 W1, D9): the instance
 * variable `SOURCE_ROUTING`, and what an in-loop run is given.
 *
 *   - `all-sources`, the default, also when unset: the first request carries
 *     the guidance and the tools of every source the run is offered. This is
 *     what every run sent before the variable existed, byte for byte.
 *   - `in-loop`: the first request carries the directory and the tool
 *     `load_source`, with `find_source` beside it where the directory lists
 *     fewer sources than the run can search; a source's guidance and tools
 *     arrive on the request after the model loads it.
 *
 * A THIRD VALUE RUNS AS `all-sources`. The preflight refuses one, naming the
 * variable and both values (`scripts/preflight-env.mjs`, `allowedValues`),
 * but nothing runs the preflight on a hosted build, so the running app
 * cannot rely on it. It does what `NYC_CHARTER_HOSTING` outside its set and
 * the analytics service outside its set already do: the setting is treated as
 * absent, and the server logs one line naming the variable and its two values.
 * The value itself is never printed: an operator's typo can be anything,
 * including a secret pasted into the wrong field.
 *
 * Read by name (`process.env.SOURCE_ROUTING`) so `env-reads-declared` sees it,
 * at call time, so a test can set it per run.
 *
 * THE DIRECTORY SET (G0 correction 1, the seat's ruling). The sources an
 * in-loop run lists and may load are read from the consent gate's decision.
 * A question's picks can narrow them and never widen them: a picked run lists
 * the surviving picks only (each route filters this set by `pickedRunOf`'s
 * `survivors`; S3-B W1, G0-2 = A). While the gate is dormant (`enforced: false`, its
 * `states` empty) every configured source is listed and loads as On: that is
 * what an all-sources run is offered today, where the selection is
 * `undefined`. Read as "a source with no stored state is Ask first" over the
 * dormant gate's empty states, every load would be declined and every in-loop
 * run would answer with no data. Once the gate is enforced, the set is
 * configured ∩ (On ∪ Ask first) from the stored states: a source with no
 * stored state is Ask first (D6), and an Off source is not listed.
 *
 * AN EMPTY DIRECTORY SET IS NEVER RUN IN-LOOP (the router's flag: the tool's
 * enum would be `[]`). `entersInLoop` checks it, and a run with an empty set
 * takes the all-sources path; its record states no `routing`, as an
 * all-sources run's does not. Under the enforced gate a run the gate lets
 * through does not arrive here with one: every configured source Off is
 * refused `no_sources_on` before this module is reached (R6's W3), and since
 * R9 P1a (#681) the gate answers `ok` with an empty selection only to a run
 * that can ask (in-loop, the decision store set) with a configured source not
 * Off, which this set lists as Ask first (`consentInForce`,
 * `src/lib/sources/consent-gate.ts`).
 */

import type { ChatCompletionTool } from 'openai/resources/chat/completions';
import {
  FIND_SOURCE_LIMIT,
  FIND_SOURCE_RESULT_TEXT,
  FIND_SOURCE_TOOL_NAME,
  isOfferedReason,
  LOAD_SOURCE_TOOL_NAME,
  routingConfiguration,
  SEARCH_METHOD,
  type OfferedReason,
  type SourceOffered,
  type SourceSelection,
} from '@typedstandards/civic-typed-router';
import type { SourceListedBy } from '@typedstandards/civic-typed-harness';
import { SELECTION_RULE_ID } from '../flows/source-chooser.ts';
import type { McpRegistryEnv } from './registry.ts';
import { loadedInventory } from './inventory.ts';
import { dispatchTargetOf, routedSourceId, SourceNotOfferedError } from './registry.ts';
import { composeDirectoryPrompt, composeInLoopSystemPrompt, routerComponent, withPortalLockGuidance, type CompositionComponent } from './socrata-skill.ts';
import { findSourceTool, loadSourceTool, mcpToolsFor, offeredMcpTools } from './tools.ts';
import { sourceIdForToolName } from './operation-types.ts';
import { SourceStoppedError } from './tool-call-failure.ts';
import { classifyStreamError, type ConsentPausePayload } from '../streaming.ts';
import { callMcpTool, type McpToolCallOptions } from './client.ts';
import type { CiteStep, LoadStep, PresentStep, SearchStep } from '../model-loop/run-tool-loop.ts';
import { withCitedValuesGuidance, withCiteTool } from '../cited-values/step.ts';
import { IN_LOOP_RUN_RECORD_ATTRIBUTE, RUN_RECORD_ATTRIBUTE } from '../evidence/trace.ts';
import type { SourceRoutingMode } from './source-routing-mode.ts';
import { withOutputFormatGuidance, withPresentTool } from '../output-format/present-step.ts';
import type { OutputFormatRef } from '../output-format/registry.ts';

// The mode's reader lives in a leaf module, so a reader of the mode imports
// nothing else (#644 W2, the seat's ruling): the privacy page reads it there.
// Re-exported here, so every import of this module stands.
export { SOURCE_ROUTING_MODES, SOURCE_ROUTING_UNKNOWN_VALUE_LINE, parseSourceRouting, sourceRoutingMode } from './source-routing-mode.ts';
export type { SourceRoutingMode } from './source-routing-mode.ts';

// --- The directory set ------------------------------------------------------------

/** One source an in-loop run lists, and how a load of it is answered. */
export interface DirectoryEntry {
  sourceId: string;
  /** The alias the directory lists it by, and `load_source` names it by. */
  alias: string;
  /** `on` loads; `ask-first` asks the reader when the run holds a pause
   *  (`InLoopRoutingInput.pause`), and is declined when it does not. */
  state: 'on' | 'ask-first';
  /**
   * The source is set on its own (premise 7; S4 W2b): a class answer at a pause leaves it as it is, in the run as in
   * the store. Absent otherwise.
   */
  own?: true;
}

/** What the directory set reads from the consent gate's decision. */
export interface DirectoryConsent {
  /** False while the gate is dormant (`CONSENT_GATE_ENFORCED`). */
  enforced: boolean;
  /** The stored states, by source id; empty while the gate is dormant. */
  states: Readonly<Record<string, string>>;
  /** The sources set on their own (the gate's `own`, S4 W2b); absent reads as none. */
  own?: readonly string[];
}

/**
 * The directory set: the configured sources in manifest order, each with how
 * a load of it is answered. Dormant gate: every configured source, On.
 * Enforced: the configured sources whose stored state is On or Ask first, a
 * source with no stored state being Ask first; Off is left out.
 */
export function directorySet(configured: McpRegistryEnv, consent: DirectoryConsent): DirectoryEntry[] {
  // S6 B1: over the loaded inventory's router, the seam's output (`inventory.ts`).
  const router = loadedInventory().router;
  const offered = new Set(router.offeredSkillSources(configured));
  const entries: DirectoryEntry[] = [];
  for (const entry of router.manifest) {
    if (!offered.has(entry.sourceId)) continue;
    if (!consent.enforced) {
      entries.push({ sourceId: entry.sourceId, alias: entry.alias, state: 'on' });
      continue;
    }
    const stored = Object.hasOwn(consent.states, entry.sourceId) ? consent.states[entry.sourceId] : undefined;
    if (stored === 'off') continue;
    const own = consent.own?.includes(entry.sourceId) ? { own: true as const } : {};
    entries.push({ sourceId: entry.sourceId, alias: entry.alias, state: stored === 'on' ? 'on' : 'ask-first', ...own });
  }
  return entries;
}

/** Whether a run is routed in-loop: the mode says so and the directory set
 *  is not empty. */
export function entersInLoop(mode: SourceRoutingMode, directory: readonly DirectoryEntry[]): boolean {
  return mode === 'in-loop' && directory.length > 0;
}

// --- An in-loop run -----------------------------------------------------------------

/**
 * What the model is told a load did (#644 W1, D1 = A): one line of plain text
 * with no `{` in it, since a JSON object in a tool message reached two models
 * as that object alone (R5; the quote test of 2026-10-19, S1). A loaded
 * source's guidance never travels here: it arrives in the next request's
 * system prompt. The alias is named only when it is one the directory lists;
 * an alias that names no source is text the model chose, and is not repeated.
 */
export const LOAD_RESULT_TEXT = {
  loaded: (alias: string) =>
    `Loaded ${alias}. Its tools are added for your next turn, and its guidance now appears in the system prompt.`,
  alreadyLoaded: (alias: string) =>
    `${alias} is already loaded. Its tools and its guidance are unchanged.`,
  // Design §1.6, "On decline": the source is unavailable for this run, the
  // model does not ask again, and the answer says what could not be checked.
  declined: (alias: string) =>
    `${alias} is unavailable for this question, so nothing was loaded. Do not call load_source for it again. ` +
    'In your answer, say what could not be checked without it.',
  // #644 W2: a pause that ended with no decision, whether the reader was
  // asked and did not answer in time, or could not be asked (no store, or the
  // run's holds spent). One sentence, true of both.
  noAnswer: (alias: string) =>
    `${alias} is unavailable for this question, because no answer about it arrived in time or the reader could not be asked. ` +
    'Do not call load_source for it again. In your answer, say what could not be checked without it.',
  notOffered:
    'No source in the directory has that alias, so nothing was loaded. Call load_source with an alias the directory lists.',
} as const;

/**
 * A call to a tool of a source the run lists in its directory but has not
 * loaded. The dispatch refused it before any request (`SourceNotOfferedError`,
 * R6 W1), so it keeps that refusal's kind: `code` is `not_offered`, the record
 * says `failureKind: 'not_offered'`, and the reader sees R6's copy. Only the
 * model's text differs: `sourceNotLoaded` sends `describeToolFailureForLlm` to
 * R8's variant, which says the source is not loaded and names `load_source`,
 * since R6's ("do not call its tools again") is wrong for a source the model
 * can still load.
 */
export class SourceNotLoadedError extends Error {
  readonly code = 'not_offered' as const;
  readonly sourceNotLoaded = true as const;
  /** The name the model called. */
  readonly calledName: string;

  constructor(calledName: string) {
    super(`Tool "${calledName}" belongs to a data source this run has not loaded, so the call was not sent.`);
    this.name = 'SourceNotLoadedError';
    this.calledName = calledName;
  }
}

/** The transport an in-loop run calls a source's tool through: the MCP
 *  client's, told the loaded set as it stands at each call. */
export type InLoopToolTransport = (name: string, args: Record<string, unknown>, options: McpToolCallOptions) => Promise<string>;

/**
 * How a pause ended (#644 W2): the reader's decision, or none. UX-2 P4b (L10)
 * adds `off` ("Don't allow" at the pause: declined, and the source is Off for
 * later questions) and `allow-all` ("Allow all data sources": this source
 * loads, and no later load in the run pauses). `not-now` is a page's from
 * before P4b, declined as before. S4 W2b (criterion B3; G0-4 = A, C3 = A):
 * `allow-class` and `off-class`, the class answers, load or decline this
 * source as `allow` and `off` do, and the run answers a later load of another
 * member of the class (`PauseResult.members`) the same way, with no pause.
 */
export type PauseDecision = 'allow' | 'off' | 'allow-all' | 'not-now' | 'no-answer' | 'allow-class' | 'off-class' | 'allow-these' | 'off-these';

/**
 * One card for several sources (S6 B2, B2-3; the seat's S3): under a selection, the first load of an Ask-first source
 * asks about every listed Ask-first source not yet answered, `members`, on one card, in one hold. `listed` is how many
 * sources the run lists. `allow-these` and `off-these` answer for every member.
 */
export interface PauseTogether {
  members: readonly string[];
  listed: number;
}

/**
 * How a pause ended, and whether it held (S2-B, G0-B1 A): `held` is true when
 * the reader was asked (the pause held, whatever its decision), false when no
 * question could be put (`notHeld`: no store, no facts, the run's holds spent,
 * the reader gone). `no-answer` is the decision both ways; `held` tells them
 * apart, and the load records it as `tool.load_asked`.
 */
export interface PauseResult {
  decision: PauseDecision;
  held: boolean;
  /** For a class answer: the configured members of the asking source's class, the ones the answer is for (S4 W2b). */
  members?: readonly string[];
}

/**
 * The just-in-time pause (#644 W2, D4): what a load of an Ask-first source
 * asks. `ask` holds until the reader decides or the bound passes, and reports
 * the pause through `report` (the loop's `consent_pause` event). It is
 * expected not to throw. Built by `src/lib/sources/decision.ts` and handed in
 * by the two streaming routes only; the JSON compare route and replay pass
 * none, so their Ask-first loads are declined with no hold.
 */
export interface ConsentPause {
  ask(sourceId: string, report: (payload: ConsentPausePayload) => void, together?: PauseTogether): Promise<PauseResult>;
}

/** The rule that chose the sources a run lists first, and its version
 *  (`considered.rule` and the routing configuration's `rule`). */
export interface RoutingRule {
  id: string;
  version: string;
}

/** The rule every route lists by: the directory set, whole. */
export const DIRECTORY_SET_RULE: Readonly<RoutingRule> = Object.freeze({ id: 'directory-set', version: '1' });

/** The rule a run whose sources the reader picked lists by (S3-B W1; G0-4 = A, anchor B9): the surviving picks,
 *  whole, listed and searchable alike, so no search is offered (`../sources/picks.ts`). Bundle revision 5 `:106`. */
export const READER_PICKED_RULE: Readonly<RoutingRule> = Object.freeze({ id: 'reader-picked', version: '1' });

/** One hit of the router's search: the source, by id and alias. */
export interface RoutingSearchHit {
  sourceId: string;
  alias: string;
}

/** The router's search as the routing calls it (`civicRouter.searchSources`). */
export type RoutingSearch = (input: { configured: McpRegistryEnv; query: string; space?: readonly string[]; top?: number }) => RoutingSearchHit[];

/**
 * Refused at creation (S3-B W2, B3): sets the routing cannot state truly. A listed source the searchable set does
 * not hold, or rule `directory-set` over a listed set smaller than the searchable set, which would let a record say
 * the model was shown every usable source when it was not.
 */
export class RoutingSetsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RoutingSetsError';
  }
}

export interface InLoopRoutingInput {
  /**
   * The searchable set (S3-B W2): the sources a search may return, with how a load of each is answered. It holds
   * every listed source. Every route passes the directory set for both, under `DIRECTORY_SET_RULE`, so it lists
   * every source it can search and offers no search.
   */
  searchable: readonly DirectoryEntry[];
  /** The rule that chose `directory`, the listed set (S3-B W2): `considered.rule` and the routing configuration's. */
  rule: RoutingRule;
  /**
   * The cap the routing configuration states (S6 B2): `'25'` under a selection (`./source-selection.ts`); absent,
   * `'none'`, where no rule shortens the list. A listed set larger than a numeric cap is refused at creation.
   */
  cap?: string;
  /** For tests: the router's search. Defaults to the loaded inventory's router's `searchSources` (S6 B1). */
  search?: RoutingSearch;
  /** The run's Socrata portal, if any. */
  portal?: string;
  /** The one Socrata portal a locked instance serves, or absent. */
  lockedPortal?: string;
  /** The instance's configuration, read once per run. */
  configured: McpRegistryEnv;
  /** The directory set (`directorySet`); not empty (`entersInLoop`). */
  directory: readonly DirectoryEntry[];
  /** The run's selection as the consent gate gave it (configured ∩ On), for
   *  what a record states as offered (C4). */
  selection: SourceSelection;
  /** The run's clock; the directory and every composition state its date. */
  now?: Date;
  /** For tests: the transport. Defaults to the MCP client. */
  callTool?: InLoopToolTransport;
  /** The pause (#644 W2); absent, an Ask-first source is declined with no hold. */
  pause?: ConsentPause;
  /**
   * The format the question asked for (OF3a, website #810). A map format's guidance follows the lock section on every
   * system prompt the run composes, and `present_result` follows every other tool on every request; "Auto" (absent)
   * and any other format compose what they did.
   */
  outputFormat?: OutputFormatRef;
  /** The run's present step (OF3a), in a map format: held for the loop (`InLoopRouting.presentStep`). */
  presentStep?: PresentStep;
  /**
   * The run's citing step (CV2a, website #837), with the cited-values setting on: its guidance follows every other
   * section of every system prompt the run composes, and `cite_values` follows every other tool on every request; held
   * for the loop (`InLoopRouting.citeStep`). Absent, the run composes what it did.
   */
  citeStep?: CiteStep;
}

/** What an in-loop run is given, and what it has loaded so far. */
export interface InLoopRouting {
  /** The directory the run lists, as it stands: the listed set, grown by a search's hits (S3-B W2). */
  readonly directory: readonly DirectoryEntry[];
  /** The first request's system prompt: the directory, then the lock
   *  section on a locked instance. */
  readonly firstSystemPrompt: string;
  /** The first request's tools: `load_source`, then `find_source` only where the searchable set is larger than the
   *  listed set (S3-B W2, B1); no route passes such sets in S3 (G0-4 = A). */
  readonly firstTools: ChatCompletionTool[];
  /** The loop's load step (`ToolLoopOptions.loadStep`). */
  readonly loadStep: LoadStep;
  /** The loop's search step (`ToolLoopOptions.searchStep`; S3-B W2): present only when the searchable set holds a
   *  source the directory does not list, as is `find_source` in the tools. */
  readonly searchStep: SearchStep | undefined;
  /** The loop's present step (`ToolLoopOptions.presentStep`; OF3a), as the input gave it: a map format's run only. */
  readonly presentStep?: PresentStep;
  /** The loop's citing step (`ToolLoopOptions.citeStep`; CV2a), as the input gave it: the setting on only. */
  readonly citeStep?: CiteStep;
  /** The tool transport: a source's tool is sent only once that source is
   *  loaded; a tool of a listed source that is not loaded is refused
   *  `not_offered` as `SourceNotLoadedError`. */
  executeToolCall(name: string, args: Record<string, unknown>): Promise<string>;
  /** The source a span names for a call, by the loaded set as it stands. */
  resolveToolSource(name: string): string | undefined;
  /** The target the transport's dispatch sends a call to, by the loaded set as
   *  it stands (`dispatchTargetOf`; S2-B F1): the loop core decides a pack's
   *  call from it (`ToolLoopOptions.dispatchTarget`). None for a call the
   *  group refusal disabled (GR1-B part 2, flag 1), so the loop core decides no
   *  pack and reads no base for a call the transport then refuses. A record's
   *  reader that wants the pack a call named reads `dispatchTargetOf` over
   *  `loaded()`. */
  dispatchTarget(name: string): string | undefined;
  /** The source ids loaded so far, in manifest order. */
  loaded(): string[];
  /** The system prompt the next request carries. */
  systemPrompt(): string;
  /** The tools the next request carries. */
  tools(): ChatCompletionTool[];
  /** The date the run's prompts state, `YYYY-MM-DD`. */
  readonly assertedDate: string;
  /** Every manifest source's offered-reason over the run's selection, as an
   *  all-sources composition states it: computed once, at composition, and
   *  not recomputed after a load (C4). The usage count reads it whole; a
   *  record states only the ones shown (`sourcesShown`). */
  readonly sourcesOffered: SourceOffered[];
  /** What put a source in the list the run showed the model, by the directory as it stands (hub ADR-0041; S6 B2-5):
   *  `builder` for the first list where a first step narrowed it, `shortlist` for the first list under any other rule,
   *  `search` for a source a search added; `undefined` for a source the run did not show. */
  listedBy(sourceId: string): SourceListedBy | undefined;
  /** The components of the prompt as it stands: the loaded sources', then
   *  the router's. */
  components(): CompositionComponent[];
  /** What the run's record states after the loop (C5): the final request's
   *  tools, the final prompt's components, the routing statement, and the
   *  harness definition's hash over the loaded set. */
  record(): InLoopRecord;
}

/**
 * What an in-loop run states it was routed against (ADR-0033 amendment 3;
 * S2-B W4, G0-B7 A): the source inventory by reference, `version` in the
 * record's form `<version>+<hash12>`, the number of its entries
 * (`inventoryEntryCount`; S6 B3 leg D), the number
 * the model was shown (the directory set), and the rule that chose them.
 */
export interface InLoopConsidered {
  inventory: { id: string; version: string; hash: string };
  total: number;
  listed: number;
  rule: string;
  ruleVersion: string;
}

/**
 * The inventory file the app loaded, in the record's reference form (`<version>+<hash12>`; S6 B1, rider 2): the file,
 * not the seam's eight.
 */
export function civicInventoryReference(): InLoopConsidered['inventory'] {
  const { id, version, hash } = loadedInventory().reference;
  return { id, version, hash };
}

/**
 * The record's `considered.total`: the inventory file's entry count (`LoadedInventory.total`), in every configuration,
 * held entries included. That is its published definition, "`total`, the inventory's entry count" (ADR-0033 amendment 3;
 * the harness README), and S6 B3 leg D restored it (the seat's ruling 7870298121, items 1 and 3): 100 with
 * `CKAN_MCP_URL` unset, 100 configured, 100 with a source stored Off, 100 under a narrowed admitted set. It takes no
 * argument, so no list a run was given can reach it. The count the first step's row prints (W507) is a different number
 * from a different source, the length of the list the selection was given (`candidateListLength`, `source-selection.ts`).
 */
export function inventoryEntryCount(): number {
  return loadedInventory().total;
}

/** The root-span facts an in-loop run computes after its loop (C5), and what it was routed against (W4). */
export interface InLoopRecord {
  toolDefinitions: ChatCompletionTool[];
  components: CompositionComponent[];
  routing: { method: 'in-loop'; version: string };
  definitionHash: string;
  considered: InLoopConsidered;
  /** The routing configuration the run was routed under, and its hash (ADR-0033 amendment 5; S3-B W2): fixed at
   *  the run's start, as `considered` is. */
  routingConfiguration: InLoopRoutingConfiguration;
}

/** `analysis.routing_configuration`'s value: the router's routing configuration, key for key, then its hash. */
export interface InLoopRoutingConfiguration {
  rule: { id: string; version: string };
  cap: string;
  search: 'none' | { method: string; version: string };
  inventory: { id: string; version: string; hash: string };
  hash: string;
}

/**
 * The options an in-loop run is given (#644 W1): the directory as its first
 * system prompt, `load_source` as its tool, with `find_source` beside it where
 * the directory lists fewer sources than the run can search, the load step,
 * and a transport bound to what the model has loaded.
 *
 * A LOAD (`loadStep.load`):
 *   - an alias naming no source of the directory set (unknown, Off, or not
 *     configured) is `not-offered`: nothing is loaded and the reader is not
 *     asked;
 *   - an Ask-first source asks the reader when the run holds a pause
 *     (#644 W2): `loaded` on Allow, as an On source loads; `declined` on Don't
 *     allow (`off`, UX-2 P4b) or a page's older `not-now`; `no-answer` when no
 *     decision arrived, or the reader could not be asked. A second load of the
 *     same source asks nothing and repeats the first outcome. With no pause it
 *     is `declined`, as before W2;
 *   - after Allow all (`allow-all`, UX-2 P4b, S4) at any pause, every later
 *     load of an Ask-first source in the run loads as an On source does, with
 *     no pause and no entry: the run is marked (`allowedAll`), since the
 *     directory it lists is fixed at its start and the stored consent is not
 *     read again mid-run. Another run of the same reader holds its own mark;
 *   - an On source is `loaded`: the next request's system prompt is the
 *     in-loop prompt over the loaded set, then the lock section, and its
 *     tools are the first request's and the loaded sources' tools; a second load
 *     recomposes over the union; a repeated load of a loaded source
 *     recomposes nothing and is `loaded`.
 * Nothing in a load contacts a source but the composition itself: loading
 * Data Commons or Boston asks that server for its instructions, as composing
 * it does under all-sources. A hosted source is never woken by a load.
 */
export async function createInLoopRouting(input: InLoopRoutingInput): Promise<InLoopRouting> {
  const { portal, lockedPortal, configured, searchable, rule, selection, pause, outputFormat, now = new Date() } = input;
  const callTool = input.callTool ?? callMcpTool;
  const loaded = loadedInventory();
  const search: RoutingSearch = input.search ?? ((query) => loaded.router.searchSources(query));
  const firstIds = input.directory.map((entry) => entry.sourceId);
  const searchableIds = searchable.map((entry) => entry.sourceId);
  // The sets, checked before anything is composed (S3-B W2, B3).
  const unsearchable = firstIds.filter((id) => !searchableIds.includes(id));
  if (unsearchable.length > 0) {
    throw new RoutingSetsError(`createInLoopRouting: a listed source is not in the searchable set: ${unsearchable.join(', ')}`);
  }
  const searchOffered = searchableIds.some((id) => !firstIds.includes(id));
  if (searchOffered && rule.id === DIRECTORY_SET_RULE.id) {
    throw new RoutingSetsError(
      'createInLoopRouting: rule directory-set lists every source the run can search, and the listed set is smaller than the searchable set',
    );
  }
  // The cap (S6 B2): `none` where no rule shortens the list, else a count the listed set does not exceed.
  const cap = input.cap ?? 'none';
  if (cap !== 'none' && !(/^[1-9][0-9]*$/.test(cap) && firstIds.length <= Number(cap))) {
    throw new RoutingSetsError(`createInLoopRouting: the listed set (${firstIds.length}) does not keep to the cap ${JSON.stringify(cap)}`);
  }
  // A rule shortened the list (a numeric cap): its Ask-first sources are asked about on one card (B2-3).
  const shortened = cap !== 'none';
  // The directory the run lists: the listed set, then grown by a search's hits, in manifest order (S3-B W2, O8).
  // Everything below reads it as it stands: the lock section, `load_source`, a load, the loaded set, the
  // composition, the dispatch's refusal.
  let directory: readonly DirectoryEntry[] = input.directory;
  let directoryIds = firstIds;
  // The lock section stays the consumer's and follows the router's text, on
  // every request, over the directory set (the router's flag).
  // A map format's guidance follows it (OF3a); "Auto" adds nothing.
  // The citing step's guidance follows that (CV2a); with the setting off, nothing.
  // S6 B2 (the S2 move): the lock section, `load_source` and the tools a load adds are the loaded inventory's
  // router's, as the directory and the in-loop prompts are, so a listed source reaches the model whole. The dispatch
  // (`calledSourceId`, `dispatchTargetOf`) reads the map in force, `served-sources.ts` (S6 B3), which is that router's.
  const withLock = (prompt: string, ids: readonly string[] = directoryIds) =>
    withCitedValuesGuidance(withOutputFormatGuidance(withPortalLockGuidance(prompt, lockedPortal, configured, ids, loaded.router), outputFormat), input.citeStep);
  // A map format's step follows every other tool (OF3a), and the citing step follows it (CV2a); "Auto" with the setting
  // off returns the same array.
  const withStep = (tools: ChatCompletionTool[]) => withCiteTool(withPresentTool(tools, outputFormat), input.citeStep);
  const loadedSourceTools = (ids: readonly string[]) => offeredMcpTools(mcpToolsFor(lockedPortal, loaded.router), configured, [...ids], loaded.router);
  let loadTool = loadSourceTool(configured, directoryIds, loaded.router);
  // `find_source` beside `load_source`, only where the searchable set is larger (S3-B W2, B1).
  const findTool = searchOffered ? findSourceTool() : undefined;
  const stepTools = (load: ChatCompletionTool = loadTool): ChatCompletionTool[] => (findTool ? [load, findTool] : [load]);
  const loadedIds: string[] = [];
  // How each Ask-first source's pause ended, so a second load asks nothing,
  // and whether a question was put (G0-B1 A): `undefined` when `ask` threw,
  // which records "unknown", never `false`.
  const asked = new Map<string, { decision: PauseDecision; asked: boolean | undefined }>();
  // Allow all at a pause of this run (UX-2 P4b, S4): no later load pauses.
  let allowedAll = false;
  // A class answer at a pause of this run (S4 W2b, criterion B3; C3 = A), by member: a later load of another member
  // the run has not asked about is loaded (`allow`) or declined (`off`) with no pause, unless the member is set on its
  // own, which the class answer leaves as it is. "Enable all data sources" later in the run outranks it, as its words
  // say ("including any you disabled").
  const classAnswers = new Map<string, 'allow' | 'off'>();
  const loadedNow = (): string[] => directoryIds.filter((id) => loadedIds.includes(id));
  // The class answer this run gives a member, as it stands: only for a source this run has not asked about, not set on
  // its own, and not after "Enable all data sources". One rule for a later load and, since GR1-B part 2, for a call.
  const classAnswerFor = (entry: DirectoryEntry): 'allow' | 'off' | undefined =>
    asked.get(entry.sourceId) === undefined && !allowedAll && entry.own !== true ? classAnswers.get(entry.sourceId) : undefined;
  // The source a call dispatches to, by the loaded set as it stands: the one the group refusal reads.
  const calledSourceId = (name: string): string | undefined => {
    const target = dispatchTargetOf(name, configured, loadedNow());
    return target === undefined ? undefined : loaded.router.dispatchMap.get(target)?.sourceId;
  };
  /**
   * GR1-B part 2 (GROUP-REFUSAL = A, npstorey/civic-ai-tools#335): the source a call dispatches to, when the group
   * refusal ("Don't enable any of the {n}") disabled it in this run, one loaded before the answer included. From the
   * answer on the question sends it nothing more. The tools stay offered and the source stays in the loaded set, so a
   * call made before the answer is still stated as made.
   */
  const refusedByGroup = (name: string): boolean => {
    const sourceId = calledSourceId(name);
    const entry = sourceId === undefined ? undefined : directory.find((candidate) => candidate.sourceId === sourceId);
    return entry !== undefined && classAnswerFor(entry) === 'off';
  };
  // GR1-B flag 2 (the owner's ruling A, 7495749439): the sources this run sent a call to. A load is not a call, and a
  // call refused before the transport (`not_offered`) was not sent, nor was one the source's bridge answered with nothing
  // sent (`SourceStoppedError`, `sent: false`). A load refused with its group reads "again" only for a source held here;
  // every such call precedes the answer, since from the answer on nothing more is sent to it.
  const calledIds = new Set<string>();

  let current: { systemPrompt: string; tools: ChatCompletionTool[]; components: CompositionComponent[] } = {
    systemPrompt: withLock(composeDirectoryPrompt({ configured, directory: directoryIds, now })),
    tools: withStep(stepTools()),
    components: [routerComponent()],
  };
  const first = current;

  const loadStep: LoadStep = {
    toolName: LOAD_SOURCE_TOOL_NAME,
    async load(alias, context) {
      // `tool.load_asked` per path (G0-B2 A): whether a question was put about
      // this source, on this load or on the earlier load whose decision this
      // one reuses; `undefined` writes no attribute.
      const entry = alias === undefined ? undefined : directory.find((candidate) => candidate.alias === alias);
      if (!entry) return { outcome: 'not-offered', text: LOAD_RESULT_TEXT.notOffered, asked: false };
      let questioned: boolean | undefined = false;
      const prior = asked.get(entry.sourceId);
      // Another member's class answer (S4 W2b): only for a source this run has not asked about, and not set on its own.
      const byClass = classAnswerFor(entry);
      // "Don't enable any of the {n}": declined with no question, whether the member was On or Ask first at the start.
      // `byGroup` (GR1-B part 2, DECLINED-BY-GROUP = A): the answer was about another source in its group.
      // `calledBefore` (GR1-B flag 2): the run sent a call to this source before the answer.
      if (byClass === 'off') {
        const calledPart = calledIds.has(entry.sourceId) ? { calledBefore: true as const } : {};
        return { outcome: 'declined', text: LOAD_RESULT_TEXT.declined(entry.alias), asked: false, byGroup: true, ...calledPart };
      }
      // "Enable all {n} {group phrase}": an Ask-first member loads as an On source does, with no question.
      if (entry.state !== 'on' && byClass !== 'allow') {
        if (allowedAll) {
          // Under Allow all the load proceeds. It reuses this source's own
          // decision only when that allowed it (its own pause, Allow or Allow
          // all); otherwise it loads on Allow all, a question about another
          // source, and puts none about this one.
          questioned = prior && (prior.decision === 'allow' || prior.decision === 'allow-all' || prior.decision === 'allow-class') ? prior.asked : false;
        } else {
          if (!pause) return { outcome: 'declined', text: LOAD_RESULT_TEXT.declined(entry.alias), asked: false };
          let answer = prior;
          if (answer === undefined) {
            let members: readonly string[] = [];
            // B2-3 (S6 B2; the seat's S3): under a list a rule shortened, one card asks about every listed Ask-first
            // source not yet answered, this one first, in one hold; each member's answer is the card's.
            const together = shortened
              ? [entry, ...directory.filter((candidate) => candidate !== entry && candidate.state !== 'on' && !loadedIds.includes(candidate.sourceId) && asked.get(candidate.sourceId) === undefined && classAnswerFor(candidate) === undefined)]
              : [];
            try {
              const result = await pause.ask(
                entry.sourceId,
                (payload) => context.reportPause?.(payload),
                ...(together.length > 0 ? [{ members: together.map((member) => member.sourceId), listed: directory.length }] : []),
              );
              answer = { decision: result.decision, asked: result.held };
              members = result.members ?? [];
            } catch {
              // Not expected (ruling A): a pause that could not finish heard no
              // answer, and whether it asked is not known.
              answer = { decision: 'no-answer', asked: undefined };
            }
            if (together.length > 0) {
              // "Enable these" and "Don't enable these" answer as Enable and Don't enable do, for each member; any other
              // outcome of the card (no answer in its minute, a hold that could not be put) is each member's too.
              const each: PauseDecision = answer.decision === 'allow-these' ? 'allow' : answer.decision === 'off-these' ? 'off' : answer.decision;
              for (const member of together) asked.set(member.sourceId, { decision: each, asked: answer.asked });
              answer = asked.get(entry.sourceId)!;
            } else {
              asked.set(entry.sourceId, answer);
            }
            if (answer.decision === 'allow-class' || answer.decision === 'off-class') {
              const by = answer.decision === 'allow-class' ? 'allow' : 'off';
              for (const id of members) if (id !== entry.sourceId && !classAnswers.has(id)) classAnswers.set(id, by);
            }
          }
          const { decision } = answer;
          questioned = answer.asked;
          const pausedPart = questioned === undefined ? {} : { asked: questioned };
          if (decision === 'off' || decision === 'not-now' || decision === 'off-class') return { outcome: 'declined', text: LOAD_RESULT_TEXT.declined(entry.alias), ...pausedPart };
          if (decision === 'no-answer') return { outcome: 'no-answer', text: LOAD_RESULT_TEXT.noAnswer(entry.alias), ...pausedPart };
          if (decision === 'allow-all') allowedAll = true;
          // Allow, or Allow all: the source loads as an On source does.
        }
      }
      const askedPart = questioned === undefined ? {} : { asked: questioned };
      if (loadedIds.includes(entry.sourceId)) {
        return { outcome: 'loaded', text: LOAD_RESULT_TEXT.alreadyLoaded(entry.alias), systemPrompt: current.systemPrompt, tools: current.tools, ...askedPart };
      }
      // Composed over the candidate set first, committed only once composed.
      const candidate = directoryIds.filter((id) => loadedIds.includes(id) || id === entry.sourceId);
      const composed = await composeInLoopSystemPrompt({ portal, configured, directory: directoryIds, loaded: candidate, now });
      loadedIds.push(entry.sourceId);
      current = {
        systemPrompt: withLock(composed.prompt),
        tools: withStep([...stepTools(), ...loadedSourceTools(loadedNow())]),
        components: composed.components,
      };
      return { outcome: 'loaded', text: LOAD_RESULT_TEXT.loaded(entry.alias), systemPrompt: current.systemPrompt, tools: current.tools, ...askedPart };
    },
  };

  /**
   * THE SEARCH STEP (S3-B W2; anchor B2, B3, O1, O8, O9). Answered by the instance: the router's search over the
   * searchable set as its space, at the router's default cut (10), at most `FIND_SOURCE_LIMIT` (2) times a run; a
   * later call is `limit-reached` and runs no search. A hit the directory does not list joins it at its manifest
   * position, with its stored state (an Ask-first hit loads through the pause), and the next request's directory,
   * `load_source` enum, system prompt, tools and components are rebuilt through the router's calls over the grown
   * set. The directory grows only once that rebuild has succeeded (S6 B3, W3). Hits that add nothing change nothing, so
   * the next request is the one before it. No source is contacted:
   * the search reads the router's manifest, and a composition over a loaded source is the load's, as before.
   */
  let searches = 0;
  const searchStep: SearchStep | undefined = searchOffered
    ? {
        toolName: FIND_SOURCE_TOOL_NAME,
        async search(query) {
          if (searches >= FIND_SOURCE_LIMIT) return { outcome: 'limit-reached', text: FIND_SOURCE_RESULT_TEXT.limit };
          searches += 1;
          const hits = search({ configured, query, space: searchableIds });
          const text = hits.length > 0 ? FIND_SOURCE_RESULT_TEXT.found(hits.map((hit) => hit.alias)) : FIND_SOURCE_RESULT_TEXT.none;
          const hitIds = hits.map((hit) => hit.sourceId);
          const added = hitIds.filter((id) => !directoryIds.includes(id));
          if (added.length === 0) return { outcome: 'searched', text, hits: hitIds };
          // Rebuilt over the grown set first, committed only once rebuilt (S6 B3, W3), as a load is: when the rebuild
          // throws the run ends, and its trace lists the directory as it stands (`listedBy`), so a set grown before the
          // rebuild would list sources the model was never shown.
          const grown = new Set([...directoryIds, ...added]);
          const grownDirectory = searchable.filter((entry) => grown.has(entry.sourceId));
          const grownIds = grownDirectory.map((entry) => entry.sourceId);
          const grownLoadTool = loadSourceTool(configured, grownIds, loaded.router);
          const loadedIdsNow = grownIds.filter((id) => loadedIds.includes(id));
          let rebuilt: typeof current;
          if (loadedIdsNow.length === 0) {
            rebuilt = {
              systemPrompt: withLock(composeDirectoryPrompt({ configured, directory: grownIds, now }), grownIds),
              tools: withStep(stepTools(grownLoadTool)),
              components: [routerComponent()],
            };
          } else {
            const composed = await composeInLoopSystemPrompt({ portal, configured, directory: grownIds, loaded: loadedIdsNow, now });
            rebuilt = {
              systemPrompt: withLock(composed.prompt, grownIds),
              tools: withStep([...stepTools(grownLoadTool), ...loadedSourceTools(loadedIdsNow)]),
              components: composed.components,
            };
          }
          directory = grownDirectory;
          directoryIds = grownIds;
          loadTool = grownLoadTool;
          current = rebuilt;
          return { outcome: 'searched', text, hits: hitIds, systemPrompt: current.systemPrompt, tools: current.tools };
        },
      }
    : undefined;

  // What the run was routed against (W4): fixed at its start, as the first directory is. `listed` counts the first
  // list; a search's hits are not counted (bundle revision 5, `composition.considered`).
  // S6 B1 (rider 2): the reference and the total are the file's; what the run could be offered is `sourcesOffered`,
  // built over the seam's output below. S6 B3 leg D (the seat's 7870298121): the total is the file's entry count
  // (`inventoryEntryCount`), never the length of the list the run was given, which W507 prints.
  const considered: InLoopConsidered = {
    inventory: civicInventoryReference(),
    total: inventoryEntryCount(),
    listed: firstIds.length,
    rule: rule.id,
    ruleVersion: rule.version,
  };
  // The routing configuration (ADR-0033 amendment 5; S3-B W2, O4): the router's object, key for key, then its hash.
  // `cap` is the input's (S6 B2): `'25'` under a selection, `none` where no rule shortens the list; `search` names the
  // router's method only where a search is offered.
  // The inventory is named as `considered` names it, `<version>+<hash12>`, as the hub's search golden writes it.
  const configuration = routingConfiguration({
    rule: { id: rule.id, version: rule.version },
    cap,
    search: searchOffered ? { method: SEARCH_METHOD.method, version: SEARCH_METHOD.version } : 'none',
    inventory: civicInventoryReference(),
  });
  const routingConfigurationValue: InLoopRoutingConfiguration = {
    ...configuration.routingConfiguration,
    rule: { ...configuration.routingConfiguration.rule },
    inventory: { ...configuration.routingConfiguration.inventory },
    hash: configuration.routingConfigurationHash,
  };
  return {
    get directory() {
      return directory;
    },
    firstSystemPrompt: first.systemPrompt,
    firstTools: first.tools,
    loadStep,
    searchStep,
    ...(input.presentStep ? { presentStep: input.presentStep } : {}),
    ...(input.citeStep ? { citeStep: input.citeStep } : {}),
    async executeToolCall(name, args) {
      // Refused before the transport (GR1-B part 2): R6's `not_offered`, so the record states the call as not sent and
      // the model is told through `describeToolFailureForLlm` not to call the source's tools again.
      if (refusedByGroup(name)) throw new SourceNotOfferedError(name);
      // The source the send goes to, read before it, by the same loaded set (GR1-B flag 2).
      const sentTo = calledSourceId(name);
      try {
        const text = await callTool(name, args, { selection: loadedNow() });
        if (sentTo !== undefined) calledIds.add(sentTo);
        return text;
      } catch (error) {
        // A listed source the model has not loaded: R6's refusal, with R8's
        // model text. A source the run does not list keeps R6's text.
        const sourceId = sourceIdForToolName(name);
        const notOffered = classifyStreamError(error) === 'not_offered';
        // Nothing was sent for a call to a source that had already stopped sending (website #927); the call its data
        // service refused was sent. Any other failure is counted as a call made (GR1-B flag 2).
        const answeredUnsent = error instanceof SourceStoppedError && !error.sent;
        if (!notOffered && !answeredUnsent && sentTo !== undefined) calledIds.add(sentTo);
        if (notOffered && sourceId !== undefined && directoryIds.includes(sourceId)) {
          throw new SourceNotLoadedError(name);
        }
        throw error;
      }
    },
    resolveToolSource: (name) => routedSourceId(name, configured, loadedNow()),
    // The decision beside the send, from the same loaded set (S2-B F1).
    // Nothing for a call the group refusal disabled (flag 1): no pack decided, so no base read is sent before the refusal.
    dispatchTarget: (name) => (refusedByGroup(name) ? undefined : dispatchTargetOf(name, configured, loadedNow())),
    loaded: loadedNow,
    systemPrompt: () => current.systemPrompt,
    tools: () => current.tools,
    assertedDate: now.toISOString().split('T')[0],
    sourcesOffered: loaded.router
      .sourcesOffered(configured, selection)
      .map(({ sourceId, alias, reason }) => ({ sourceId, alias, reason })),
    listedBy: (sourceId) => {
      if (firstIds.includes(sourceId)) return rule.id === SELECTION_RULE_ID ? 'builder' : 'shortlist';
      return directoryIds.includes(sourceId) ? 'search' : undefined;
    },
    components: () => current.components,
    record: () => ({
      toolDefinitions: current.tools,
      components: current.components,
      routing: { method: 'in-loop', version: routerComponent().version as string },
      // The loaded set, intersected with the directory set first and passed as
      // the selection, so the definition's `sources` match its components (the
      // router's flags); the model chose them. The definition's components
      // also name the inventory the run was routed against (S2-B W4), which
      // the record's `components` do not: the record states it as `considered`.
      definitionHash: loaded.router.harnessDefinition({
        configured,
        selection: loadedNow(),
        chosenBy: 'model',
        components: [...current.components, { id: considered.inventory.id, version: considered.inventory.version }],
      }).hash,
      considered,
      routingConfiguration: routingConfigurationValue,
    }),
  };
}

/** A source a run showed the model, as its record states it: its offered-reason, and what listed it (hub ADR-0041). */
export interface SourceShown {
  sourceId: string;
  alias: string;
  reason: string;
  listedBy: SourceListedBy;
}

/**
 * What a run states of the sources it showed the model (S6 B2-5, W4; the published profile `civicaitools-v2`,
 * `composition.sourcesOffered`): of `offered`, every manifest source with the reason the record gives it, the ones
 * shown, in the same order, each with what listed it. In loop, the directory as it stands, so this is read after the
 * loop. An all-sources run (no `inLoop`) showed the sources whose guidance and tools it was given, each `shortlist`.
 */
export function sourcesShown(
  offered: ReadonlyArray<{ sourceId: string; alias: string; reason: string }>,
  inLoop?: Pick<InLoopRouting, 'listedBy'>,
): SourceShown[] {
  return offered.flatMap(({ sourceId, alias, reason }) => {
    const listedBy = inLoop ? inLoop.listedBy(sourceId) : isOfferedReason(reason as OfferedReason) ? 'shortlist' : undefined;
    return listedBy === undefined ? [] : [{ sourceId, alias, reason, listedBy }];
  });
}

/** The root-span attributes an in-loop run writes after its loop, by name: a search grows the sources shown. */
export const AFTER_LOOP_RUN_ATTRIBUTES: readonly string[] = [
  RUN_RECORD_ATTRIBUTE.sourcesOffered,
  RUN_RECORD_ATTRIBUTE.toolDefinitions,
  RUN_RECORD_ATTRIBUTE.components,
  IN_LOOP_RUN_RECORD_ATTRIBUTE.routing,
  IN_LOOP_RUN_RECORD_ATTRIBUTE.definitionHash,
];

/** `attributes` with only (`keep: true`) or without (`keep: false`) the
 *  after-loop attributes, in their order. */
export function afterLoopAttributes(attributes: Record<string, string>, keep: boolean): Record<string, string> {
  return Object.fromEntries(Object.entries(attributes).filter(([key]) => AFTER_LOOP_RUN_ATTRIBUTES.includes(key) === keep));
}
