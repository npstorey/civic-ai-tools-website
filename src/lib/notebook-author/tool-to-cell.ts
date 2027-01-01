/**
 * Translate Phase A tool calls into (markdown explainer + Python code cell)
 * pairs for the executed-notebook synthesis (Phase B, ADR-0005 §1).
 *
 * Each fetching tool call becomes a code cell that re-invokes the same data
 * fetch through a helper function — so the notebook can be re-executed and
 * reproduce the same DataFrame against live data. Non-fetching discovery
 * calls (catalog search, metadata, schema) collapse into a single discovery
 * markdown cell so the analyst trail is visible without re-running redundant
 * lookups.
 */
import type { NotebookCell } from './cells.ts';
import { codeCell, markdownCell } from './cells.ts';
import { CIVIC_MANIFEST, RETIRED_PACKS } from '@typedstandards/civic-typed-router';
import { upstreamToolName } from '../mcp/operation-types.ts';
import { sourceMap } from '../mcp/served-sources.ts';
import { FIND_SOURCE_WORDS } from '../sources/copy.ts';
import { SEARCH_OPERATION, searchNotebookLine, searchQueryOf } from '../flows/search-words.ts';
import { CITE_VALUES_TOOL_NAME } from '../cited-values/entry.ts';
import { npmPackageVariants } from '../mcp/registry.ts';
import { RETIRED_HOSTED_SERVERS, type RetiredHostedServer } from '../mcp/retired-sources.ts';
import type { NotebookKeyVariable } from '../sandbox/driver.ts';
import type { HelperId } from './helpers/index.ts';

/**
 * `call`, named by its upstream name (#599 W3). Since W3 a record names a tool
 * `socrata__get_data` where every record before it says `get_data`; every
 * exported function below reads the call through this, so a notebook authors
 * the same cell for either spelling, and the name a reader sees in a cell is
 * the one they saw before W3.
 */
function byUpstreamName<T extends { name?: string }>(call: T): T {
  const upstream = upstreamToolName(call.name);
  return upstream === call.name ? call : { ...call, name: upstream };
}

/**
 * Why a tool call returned no data, as a closed set (#321).
 *
 * Deliberately narrower than `StreamErrorKind` (src/lib/streaming.ts), which
 * classifies whole-query failures across eleven kinds — six of them (this app's
 * own rate limit, the model credential kinds, notebook execution) cannot
 * describe a single tool call and would be nonsense in this position. These
 * seven are the ones a caller can actually derive from a failed tool call AND
 * that change what a notebook reader should conclude:
 *
 *   - `timeout`         — the source was reached but did not answer in time.
 *   - `unavailable`     — the source could not be reached at all, or its data
 *                         service refused this call and the source then stopped
 *                         sending (a hosted source, website #927).
 *   - `not_configured`  — this instance has no live source for that request.
 *   - `not_offered`     — the source is configured here, but this run was not
 *                         offered it, so nothing was sent (R6 W1).
 *   - `unknown`         — it failed and we cannot honestly say more.
 *   - `base_changed`    — a pack's call, not sent because the server its
 *                         requests go through did not match the pack's pins
 *                         (S2-B P3R, the base check; bundle revision 4).
 *   - `refused_before_send` — a request this site checked and did not send:
 *                         arguments that do not parse, a portal outside the
 *                         instance's one portal, a pack's call outside its
 *                         fixed values, a statement the CKAN server's SQL tool
 *                         may not send, or a bare name two sources share
 *                         (website #756). Records made before it state these
 *                         as `unknown`. Also a call to a hosted source that
 *                         had already stopped sending: this site's bridge
 *                         answered it, and the source was sent nothing
 *                         (website #927).
 *
 * `unknown` is a real member, not a placeholder: claiming a specific cause we
 * did not measure is exactly the false precision docs/design-principles.md
 * Principle 3 forbids. Note in particular that "the source refused this
 * request" (a 4xx on malformed SoQL) is NOT separable today — the classifier
 * has no branch for it — so such a call lands in `unknown` rather than being
 * asserted as a refusal.
 */
export const TOOL_FAILURE_KINDS = ['timeout', 'unavailable', 'not_configured', 'not_offered', 'unknown', 'base_changed', 'refused_before_send'] as const;

export type ToolFailureKind = (typeof TOOL_FAILURE_KINDS)[number];

export interface PhaseAToolCall {
  name: string;
  args: Record<string, unknown>;
  resultSummary?: { rows: number; columns: number };
  /**
   * The source's own cut of the call's result, as the loop recorded it (`ToolCallRecord.serverCut`, CV-S S2F): on a
   * CKAN `datastore_search` call the server cut, the step says so. Absent on every other call.
   */
  serverCut?: { kept: number; of: number };
  duration_ms?: number;
  operationType?: string;
  reason?: string;
  /**
   * True when the tool call threw during Phase A — set at the catch site in
   * `openrouter-streaming.ts`, where the rejection is already known (#321).
   *
   * This is a distinct signal from `resultSummary`, and must stay distinct:
   * since website#325 P2 a zero-row SUCCESS carries `{rows: 0, columns: 0}`,
   * so "no rows" and "no summary" are both legitimate outcomes of a call that
   * worked. Having a summary is not evidence a call did not fail, and lacking
   * one is not evidence that it did.
   */
  failed?: boolean;
  /** Why it failed, when `failed` is true. Absent is read as `unknown`. */
  failureKind?: ToolFailureKind;
  /**
   * How a `load_source` call ended (#644 W1), on a load call only: the
   * instance's own step, stated as a note and never as a step or a
   * discovery call (`renderDiscoverySummaryCell`).
   */
  loadOutcome?: string;
  /** How a `find_source` call ended (S3-B W2), on a search call only, and its hits by source id. */
  searchOutcome?: string;
  searchHits?: string[];
}

/** Python-literal rendering for the JSON-safe values we get from MCP tool args. */
function pyRepr(value: unknown, indent = ''): string {
  if (value === null || value === undefined) return 'None';
  if (typeof value === 'boolean') return value ? 'True' : 'False';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'float("nan")';
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    const inner = value.map(v => pyRepr(v, indent + '    ')).join(', ');
    return `[${inner}]`;
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return '{}';
    const lines = entries.map(([k, v]) => `${indent}    ${JSON.stringify(k)}: ${pyRepr(v, indent + '    ')},`);
    return `{\n${lines.join('\n')}\n${indent}}`;
  }
  return JSON.stringify(value);
}

/**
 * Render `args` as Python keyword-argument lines: `order` first (in that
 * order), then every remaining arg the caller did not enumerate, so a field
 * this renderer doesn't know about yet is still emitted instead of silently
 * dropped.
 *
 * `handledKeys` lists args the caller has already accounted for elsewhere in
 * the generated cell — rendered by hand as explicit kwargs (e.g.
 * `portal=...`), consumed only as call-routing metadata that never appears in
 * the rendered Python at all (e.g. `type`, which selects which renderer runs
 * and is not itself a `fetch_*` parameter), or explained by a generated
 * comment (the clauses a full SoQL `query` supersedes, #340). Either way,
 * `pyKwargs` must not emit them — the caller, not a hard-coded list here, owns
 * which keys those are.
 *
 * `supportedKeys`, when given, is the target helper's parameter list and
 * bounds the unenumerated append: "emitted instead of silently dropped" holds
 * only for a key the helper can actually receive. Emitting any other key makes
 * the cell raise `TypeError` and tells the reader live data could not be
 * fetched — which is #340, and is a worse outcome than not writing it. The
 * caller discloses those keys instead; see `unsupportedArgKeys`.
 */
function pyKwargs(
  args: Record<string, unknown>,
  order: readonly string[],
  handledKeys: readonly string[] = [],
  supportedKeys?: readonly string[],
): string {
  const lines: string[] = [];
  const seen = new Set<string>(handledKeys);
  const supported = supportedKeys ? new Set<string>(supportedKeys) : null;
  for (const key of order) {
    // A key the caller has already accounted for is never emitted here, even
    // when it is in `order`: since #340 a renderer can hand a clause to
    // `handledKeys` because the generated comment explains its absence.
    if (seen.has(key)) continue;
    if (args[key] === undefined || args[key] === null) continue;
    lines.push(`    ${key}=${pyRepr(args[key], '    ')},`);
    seen.add(key);
  }
  // Append any extra args we did not enumerate so nothing silently drops —
  // unless the helper has no such parameter, in which case emitting it would
  // make the cell raise `TypeError` on execution and the reader would be told
  // live data could not be fetched (#340). Those keys are reported by
  // `unsupportedArgKeys` and disclosed in the cell instead.
  for (const [key, value] of Object.entries(args)) {
    if (seen.has(key)) continue;
    if (value === undefined || value === null) continue;
    if (supported && !supported.has(key)) continue;
    lines.push(`    ${key}=${pyRepr(value, '    ')},`);
  }
  return lines.join('\n');
}

/**
 * Args this call carried that the target helper has no parameter for, and
 * that the caller has not accounted for by hand — the set `pyKwargs` refuses
 * to emit. Named so a renderer can disclose them in the generated cell:
 * nothing is silently ignored, because nothing ignored is written.
 */
function unsupportedArgKeys(
  args: Record<string, unknown>,
  supportedKeys: readonly string[],
  handledKeys: readonly string[],
): string[] {
  const supported = new Set<string>(supportedKeys);
  const handled = new Set<string>(handledKeys);
  return Object.keys(args)
    .filter(key => args[key] !== undefined && args[key] !== null)
    .filter(key => !supported.has(key) && !handled.has(key))
    .sort();
}

const SOCRATA_QUERY_KWARGS = ['select', 'where', 'group', 'order', 'limit', 'offset'] as const;
const DC_OBS_KWARGS = ['date'] as const;

/**
 * What a Data Commons `get_observations` call requested, read from either
 * spelling (#880).
 *
 * The hosted server takes `variable_dcids` and `entity_dcids` (lists) and
 * `child_entity_type_dcid`. Calls recorded before that change carry
 * `variable_dcid`, `place_dcid` and `child_place_type`, and signed records hold
 * them (`src/lib/flows/fixtures/record-397939.package.json`), so both are read;
 * the list names win when a call carries both. Each value keeps the shape the
 * call gave it — a list stays a list, a string a string — so the helper call
 * passes what the call passed, and a recorded single-value call renders the
 * same helper call it always has.
 */
interface DataCommonsObsRequest {
  variables: string[];
  entities: string[];
  childType: string | null;
  variableValue: string | string[];
  entityValue: string | string[];
}

const DC_OBS_REQUEST_KEYS = [
  'variable_dcids', 'variable_dcid',
  'entity_dcids', 'place_dcid',
  'child_entity_type_dcid', 'child_place_type',
] as const;

function dcIdValue(value: unknown): string | string[] | null {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
  return null;
}

function readDataCommonsObsRequest(args: Record<string, unknown>): DataCommonsObsRequest {
  const variableValue = dcIdValue(args.variable_dcids) ?? dcIdValue(args.variable_dcid) ?? [];
  const entityValue = dcIdValue(args.entity_dcids) ?? dcIdValue(args.place_dcid) ?? [];
  const child = typeof args.child_entity_type_dcid === 'string'
    ? args.child_entity_type_dcid
    : typeof args.child_place_type === 'string' ? args.child_place_type : null;
  const list = (v: string | string[]) => (typeof v === 'string' ? [v] : v).filter(Boolean);
  return {
    variables: list(variableValue),
    entities: list(entityValue),
    childType: child || null,
    variableValue,
    entityValue,
  };
}

/** `` `a` ``, `` `a` and `b` ``, `` `a`, `b` and `c` ``. */
function codeList(items: readonly string[]): string {
  const quoted = items.map(item => `\`${item}\``);
  if (quoted.length <= 1) return quoted.join('');
  return `${quoted.slice(0, -1).join(', ')} and ${quoted[quoted.length - 1]}`;
}

/** The entities a request covers, in reader words: the list, or every child of a parent. */
function dcEntityPhrase(request: DataCommonsObsRequest): string {
  if (request.entities.length === 0) return '';
  if (request.childType) return `every \`${request.childType}\` in ${codeList(request.entities)}`;
  return codeList(request.entities);
}

/**
 * "fetch `a` and `b` for `x` from Google Data Commons", naming every variable
 * and entity the call requested. A field the call did not carry is left out of
 * the sentence, never filled with a placeholder (#342). The step cell and
 * `describeAttempt` both use it, so a fetch and a failed attempt read alike.
 */
function dcFetchPhrase(request: DataCommonsObsRequest): string {
  const variables = codeList(request.variables);
  const entities = dcEntityPhrase(request);
  if (variables && entities) return `fetch ${variables} for ${entities} from Google Data Commons`;
  if (variables) return `fetch ${variables} from Google Data Commons`;
  if (entities) return `fetch an indicator for ${entities} from Google Data Commons`;
  return 'fetch an indicator from Google Data Commons';
}

/**
 * Parameters of `helpers/fetch_socrata.py` a generated cell may pass, and the
 * only keys the Socrata renderer will emit. Credential and transport
 * parameters (`app_token`, `timeout_s`) are deliberately absent: a generated
 * cell never writes them.
 *
 * Pinned against the helper's real signature by a test — a parameter added to
 * the .py and not added here would be silently dropped from every cell, and a
 * name here that the .py does not have would put back exactly the `TypeError`
 * #340 is about.
 */
const FETCH_SOCRATA_PARAMS = [
  'portal', 'dataset_id', 'query', 'select', 'where', 'group', 'order', 'limit', 'offset',
] as const;

/** Same contract as `FETCH_SOCRATA_PARAMS`, for `helpers/fetch_data_commons.py`. */
const FETCH_DATA_COMMONS_PARAMS = [
  'variable_dcid', 'place_dcid', 'date', 'child_place_type',
] as const;

/** Test-only view of the helper-parameter constants above. */
export const HELPER_PARAMETERS: Record<string, readonly string[]> = {
  fetch_socrata: FETCH_SOCRATA_PARAMS,
  fetch_data_commons: FETCH_DATA_COMMONS_PARAMS,
};

/**
 * The sniff that decides what a `query` argument on `get_data` means — copied
 * deliberately, because the behaviour it selects belongs to another
 * repository.
 *
 * MIRRORS: `socrata-mcp-server/src/tools/socrata-tools.ts:546`, at commit
 * `116f46ce1e84e3608014599f9b63ea01acfd913a`:
 *
 *     if (queryField && /^\s*select/i.test(queryField)) { … }
 *
 * A `query` that matches becomes the whole SoQL request (`$query`) and the
 * service sets `select`/`where`/`order`/`group`/`having`/`q` aside (`:547-553`);
 * the request it then builds carries `$query` alone — `$limit` and `$offset`
 * are not sent either (`:283-293`). A `query` that does not match becomes a
 * full-text search term (`$q`, `:555-557`) with every other clause preserved.
 *
 * This constant, `helpers/fetch_socrata.py`'s `_is_full_soql_query`, and the
 * service's line above are three copies of one rule. If the service changes
 * its sniff, the fix is an issue on THIS repository so both copies move
 * together — not a silent divergence discovered later in a published notebook.
 * `tool-to-cell.test.ts` carries the service's regex literally and drives a
 * fixture lifted from its own suite.
 */
export const SOQL_QUERY_SNIFF = /^\s*select/i;

/** True when a `query` argument is a full SoQL statement rather than a phrase. */
export function isFullSoqlQuery(query: string): boolean {
  return SOQL_QUERY_SNIFF.test(query);
}

/**
 * Clauses a full SoQL `query` supersedes: the service sets each aside
 * (`socrata-tools.ts:547-553`) and then sends neither `$limit` nor `$offset`
 * with a `$query` (`:283-293`). A cell that wrote any of them beside `query=`
 * would show the reader an argument that had no effect on the numbers below —
 * the false precision docs/design-principles.md Principle 3 forbids.
 */
const SOQL_SUPERSEDED_KWARGS = [
  'select', 'where', 'group', 'order', 'having', 'q', 'limit', 'offset',
] as const;

/**
 * The assignment every fetch cell in this module emits, as a fact about the
 * rendered source: `dfN = fetch_<helper>(`, at any indentation (the fetch sits
 * inside a `try` body). Owned here, beside the renderers that emit it, so a
 * change to the emitted shape is made next to its only detector rather than
 * silently breaking a scan that lives in another file (`validate.ts`).
 */
const REPRODUCED_FETCH_ASSIGNMENT = /^[ \t]*df\d+ = fetch_[a-z_]+\(/m;

/**
 * The heading every not-reproduced step in this module emits. Same contract as
 * `REPRODUCED_FETCH_ASSIGNMENT`: three renderers write it (`renderFailedToolCell`,
 * `renderUnnamedDatasetCell`, `renderNotRerunnableStepCell`) and the detector
 * below is the only thing that reads it, so both move together. `validate.ts`
 * counts the notebook's steps through it and never through a stamped number.
 */
const NOT_REPRODUCED_HEADING = '#### Not reproduced:';

/** True when this cell re-runs a data fetch — see `REPRODUCED_FETCH_ASSIGNMENT`. */
export function isReproducedFetchCell(cell: NotebookCell): boolean {
  if (cell.cell_type !== 'code') return false;
  return REPRODUCED_FETCH_ASSIGNMENT.test(cell.source.join(''));
}

/** True when this cell states a step that the notebook does not re-run. */
export function isNotReproducedStepCell(cell: NotebookCell): boolean {
  if (cell.cell_type !== 'markdown') return false;
  return cell.source.join('').includes(NOT_REPRODUCED_HEADING);
}

/**
 * How many of a notebook's cells re-run a data fetch. Zero means no step in
 * the document rests on data it fetched itself (#341).
 */
export function countReproducedFetchCells(cells: readonly NotebookCell[]): number {
  return cells.filter(isReproducedFetchCell).length;
}

/**
 * How many steps the notebook renders — the denominator of the cover text's
 * claim (#371, ruling D3), read off the cells so it cannot be satisfied by a
 * number the document stamps on itself.
 *
 * A step is a call rendered as its own step in the analysis pipeline: it either
 * re-runs a live request or says it does not. Discovery calls are not steps;
 * `renderDiscoverySummaryCell` collapses all of them into one cell and the
 * notebook never numbers them.
 */
export function countAnalysisStepCells(cells: readonly NotebookCell[]): number {
  return cells.filter(c => isReproducedFetchCell(c) || isNotReproducedStepCell(c)).length;
}

/**
 * How many of this analysis's tool calls will render as a re-runnable fetch —
 * computed from the calls rather than from the cells, so a caller can ask
 * before any cell exists (`synthesize.ts` builds the cover cell first).
 *
 * `defaultPortal` MUST be the one the document will be rendered with (#407).
 * It was hardcoded to '' here, harmlessly, for as long as the portal could not
 * change whether a call produced a data frame. Since a call that names no
 * portal on a run with no default now renders as a not-reproduced step, it
 * can: counted under '' and rendered under a configured portal, the cover
 * would claim fewer re-runnable fetches than the document contains — the
 * claim-versus-document disagreement #341 and #371 exist to prevent, pointing
 * the other way. One value, both derivations.
 */
export function countReproducibleFetches(
  calls: readonly PhaseAToolCall[],
  defaultPortal: string = '',
): number {
  return calls.filter(call => {
    const out = renderFetchToolCell(call, { dataFrameIndex: 1, defaultPortal });
    return out !== null && out.producedDataFrame;
  }).length;
}

/** How many of this analysis's tool calls will render as steps. See above. */
export function countAnalysisSteps(calls: readonly PhaseAToolCall[]): number {
  return calls.filter(isAnalysisStep).length;
}

/**
 * The shape both notebook generators can answer `isAnalysisStep` about. The
 * executed generator passes a `PhaseAToolCall` (whose `name` is required); the
 * skeleton generator passes its own `ToolCall`, whose name is optional since
 * #384 P2 because a replayed record may not carry one.
 */
export interface StepCandidate {
  name?: string;
  args: Record<string, unknown>;
  failed?: boolean;
}

/**
 * Tools whose result this notebook re-fetches with a helper of its own. Each
 * has a renderer below that emits a `dfN = fetch_*(` cell.
 */
const RERUNNABLE_STEP_TOOLS = new Set(['get_observations', 'ckan__query_data', 'ckan__execute_sql', 'ckan_datastore_search', 'ckan_datastore_search_sql']);

/**
 * Tools that are steps this notebook CANNOT re-run — stated as such, one cell
 * each, never folded into the discovery summary (#384 C2).
 *
 * `fetch` is the case the wave was filed on. It is two operations behind one
 * name: `mcp/operation-types.ts:25-41` records that a `dataset:` identifier
 * returns metadata and a `record:` identifier returns one real data row, that
 * the branch is decided by an identifier grammar living in the MCP server, and
 * that this repository therefore derives no operation type for it at all.
 * Summarising it as a discovery call whose result "the data fetches below
 * already encode" asserts exactly what that comment says cannot be known.
 *
 * `ckan__aggregate_data` reaches the same place from the other side: it returns
 * aggregated rows, and there is no helper here that performs the aggregation.
 * "No cell can reproduce it" is the definition of a not-reproduced step, not of
 * a discovery call — and the skeleton generator has always rendered it as a
 * step (its operation type is `query`), so leaving it in the discovery summary
 * is the same disagreement between the two generators, one tool over.
 */
const NOT_RERUNNABLE_STEP_TOOLS = new Set(['fetch', 'ckan__aggregate_data', 'get_section', 'census_query_data', 'census_compare_geographies']);

// `get_section`, NYC Charter, Laws and Rules' section read (#617 P4,
// criterion 4), reaches the same place from a third side. It returns the text
// of a section of law, which is what an answer about the law rests on: a step,
// not a discovery call, and no helper here calls a hosted source. So it is a
// step stated as not reproduced, in both generators, through the one
// predicate; `renderNotRerunnableStepCell` names the hosted source and its pin
// (`hostedSourceFor`). Charter's other tools find or list what the corpus holds
// (`search`, `list_titles`, `get_title`, `get_version`) and stay discovery.
// Keyed, like every name here, by upstream name: no other source declares it.

//
// The U.S. Census server's `census_query_data` and `census_compare_geographies`
// (npstorey/civic-ai-tools#379) return the figures an answer rests on: steps,
// not reproduced, for the same reason. Its six other tools find or list what
// the server holds (datasets, variables, levels, codes, places) and stay
// discovery.

/** The hosted source that declares an upstream tool name, with the package an
 *  instance runs for it, if any: the code list's, then the map's in force. */
function hostedSourceFor(name: string): { displayName: string; pin: { package: string; version: string } } | undefined {
  const entry = CIVIC_MANIFEST.find((candidate) => npmPackageVariants(candidate).length > 0 && candidate.toolNames.includes(name));
  if (entry) return { displayName: entry.displayName, pin: npmPackageVariants(entry)[0] };
  const map = sourceMap();
  for (const target of map.dispatchMap.values()) {
    if (target.upstreamName !== name) continue;
    const source = map.source(target.sourceId);
    if (source?.runs !== undefined) return { displayName: source.displayName, pin: source.runs };
  }
  return undefined;
}

// A tool of a server this site no longer runs (S2-B W11, npstorey/civic-ai-tools#309; card G0-B4 A). Records
// sealed while NYC City Record ran its own server name that server's seven tools, which no manifest declares
// from router 0.8.0 on, so the router no longer reads the alias off the name and `hostedSourceFor` finds no
// entry. Each returned what an answer rests on, as Charter's `get_section` does, and no helper here calls it:
// a step stated as not reproduced, in both generators, through the one predicate. Known by the frozen entry
// in `RETIRED_HOSTED_SERVERS`: the call's name is `<alias>__<tool>`, or the bare tool name, which no live
// source declares.

/** The retired server a recorded tool name belongs to, if any. */
function retiredServerFor(name: string): RetiredHostedServer | undefined {
  return Object.values(RETIRED_HOSTED_SERVERS).find((retired) =>
    retired.toolNames.some((tool) => name === tool || name === `${retired.alias}__${tool}`));
}

/**
 * Whether a tool call is a step in the analysis pipeline — the ONE definition
 * both notebook generators use (`./synthesize.ts` through `renderFetchToolCell`
 * below, `../notebook.ts` through its step filter). Two filters that answered
 * this question separately are how the two documents came to say different
 * things about the same call.
 *
 * A record carrying no tool name is a step: nothing can be re-run for it and
 * nothing can be said about what it did, which is precisely a step stated as
 * not reproduced (`../notebook.ts`'s `notReproducedNote` names that case in
 * words). It can only arise on the skeleton side — a `PhaseAToolCall` always
 * carries a name — so no renderer below has to answer for it.
 */
export function isAnalysisStep(candidate: StepCandidate): boolean {
  const call = byUpstreamName(candidate);
  // Checked first, and before the name dispatch: a discovery call that did not
  // complete is not a discovery call that did, and the summary must not list it
  // as one (#321).
  if (call.failed) return true;
  if (call.name === undefined) return true;
  if (call.name === 'get_data') return call.args.type === 'query';
  return RERUNNABLE_STEP_TOOLS.has(call.name) || NOT_RERUNNABLE_STEP_TOOLS.has(call.name) || retiredServerFor(call.name) !== undefined;
}

export interface ToolCellOutput {
  /** Cells appended to the notebook for this tool call. */
  cells: NotebookCell[];
  /** Whether this tool call produced a DataFrame variable. */
  producedDataFrame: boolean;
  /** The DataFrame variable name (`df1`, `df2`, …) when one was produced. */
  dataFrameVariable: string | null;
  /** Citation entry for the footer cell (dataset_id + portal/url). */
  citation: { id: string; label: string; url: string } | null;
  /**
   * What this step's cell reads (#807). Set by the renderer that writes the
   * cell, so the cell and what it requests come from one place; absent on a
   * step that writes no request (a failed call, a step that cannot re-run).
   * `synthesizeNotebook` turns it into the notebook's reach.
   */
  reach?: StepReach;
}

/** What one data step's cell requests, and the key its helper reads. */
export interface StepReach {
  /**
   * The address the cell requests: the one its call named (a Socrata portal,
   * a CKAN server), or the fixed address the cell's helper requests, read from
   * that helper's own source.
   */
  requests: { address: string } | { helperAddress: HelperId };
  /** The key the cell's helper reads from its environment, when it reads one. */
  credential?: NotebookKeyVariable;
}

export interface ToolCellContext {
  /** Sequential index used to name DataFrames (`df1`, `df2`, …). */
  dataFrameIndex: number;
  /** Default Socrata portal when a tool call omits it. */
  defaultPortal: string;
}

function socrataDatasetUrl(portal: string, datasetId: string): string {
  return `https://${portal}/d/${datasetId}`;
}

/** Indent every non-empty line of a code block by one Python level. */
function indentBlock(code: string): string {
  return code
    .split('\n')
    .map(line => (line.length > 0 ? `    ${line}` : line))
    .join('\n');
}

/**
 * Wrap a fetch statement in `try`/`except` so one upstream failure at
 * re-execution time does not abort the rest of the notebook (#321).
 *
 * This matters independently of the rejected-call bug: civic data is live.
 * A fetch that succeeded when the analysis ran can fail months later for
 * reasons that have nothing to do with this notebook — a dataset reassigned
 * a new id, a portal rate-limiting an anonymous caller, an outage. Unguarded,
 * the first such failure raises and every later cell — including the analysis
 * and the synthesis — never runs, so a reader loses the whole document to one
 * dead endpoint.
 *
 * Three deliberate choices:
 *
 *   - The fallback is an EMPTY DataFrame, not an unset name, so later cells
 *     get a well-typed empty table instead of `NameError`.
 *   - The failure is PRINTED, so it is visible in the executed output rather
 *     than silently becoming a zero. An empty table that looks like a real
 *     zero is the false-precision failure of design-principles.md Principle 3.
 *   - Only the exception's TYPE is printed, never `str(_err)`. This notebook's
 *     outputs are captured into a published record, so its printed text is a
 *     reader-facing surface and gets the same treatment CLAUDE.md requires of
 *     streaming errors: no raw message text, no status codes, no host names.
 *     The type name is enough to tell a timeout from an HTTP error.
 *
 * `except Exception` (not `BaseException`) so KeyboardInterrupt still
 * interrupts. The bare `dfVar` trailing expression stays OUTSIDE the try, so
 * the cell renders its table on both paths.
 */
function guardedFetch(dfVar: string, stepLabel: string, fetchCode: string): string {
  return [
    'try:',
    indentBlock(fetchCode),
    'except Exception as _err:',
    `    ${dfVar} = pd.DataFrame()`,
    `    print(f"${stepLabel}: live data could not be fetched ({type(_err).__name__}); continuing with an empty table.")`,
    dfVar,
  ].join('\n');
}

/**
 * The generated comment that makes a `query` argument's effect legible (#340).
 *
 * Two things a reader cannot see from the arguments alone, and both change how
 * they should read the numbers below:
 *
 *   - which clauses the data source did NOT apply, and why they are therefore
 *     absent from the cell (they would be arguments with no effect);
 *   - what bounds the row count once `limit` is gone — the statement's own
 *     LIMIT, or the portal's default page, never the `limit` the original call
 *     carried.
 *
 * Reader-facing text: "data source", never "MCP server" (design-principles.md
 * Principle 9), and no repository paths — the coupling those cite is recorded
 * beside `SOQL_QUERY_SNIFF`, in source a notebook reader never downloads.
 */
function socrataQueryComment(args: Record<string, unknown>, soql: boolean): string[] {
  const lines: string[] = [];
  if (soql) {
    const superseded = SOQL_SUPERSEDED_KWARGS.filter(k => args[k] !== undefined && args[k] !== null);
    lines.push(
      '# `query` here is a full SoQL statement, so the data source applied it as the',
      '# whole query: select / where / group / order — and limit / offset — are not',
      '# sent alongside it. They are omitted below rather than written as arguments',
      '# that would have no effect on the rows this cell returns.',
    );
    if (superseded.length > 0) {
      lines.push(`# Superseded on this call, for that reason: ${superseded.join(', ')}.`);
    }
    lines.push(
      '# The row count is therefore bounded by the statement\'s own LIMIT, or by the',
      '# portal\'s default page size when the statement carries none.',
    );
  } else {
    lines.push(
      '# `query` here is a search phrase rather than a SoQL statement, so the data',
      '# source ran it as a full-text search across the dataset and applied the',
      '# clauses below alongside it.',
    );
  }
  lines.push(
    '# One deliberate difference from the original run: this helper always requires',
    '# an explicit dataset_id and never derives one from `query`.',
  );
  return lines;
}

/**
 * A `type=query` call that named no dataset (#340, rider c).
 *
 * The data source has a third behaviour here: given a `query` that is not a
 * SoQL statement and no `dataset_id`, it treats the query string itself as the
 * dataset id. This notebook does not reproduce that. A dataset id guessed from
 * a search phrase is a guess, and a step that reads a dataset it cannot name
 * is not a reproduction of anything.
 *
 * So the step becomes a markdown note, for the reason `renderFailedToolCell`
 * already records: a cell that always raises is a broken step in a document
 * whose cover text tells the reader it runs.
 */
function renderUnnamedDatasetCell(
  call: PhaseAToolCall,
  ctx: ToolCellContext,
): ToolCellOutput {
  const portal = (call.args.portal as string) || ctx.defaultPortal;
  const reason = call.reason ? ` ${call.reason}` : '';
  const md = [
    // `on <portal>` only when one is known (#407). With no portal on the call
    // and none configured, this used to render an empty pair of backticks —
    // and before the default became configuration it rendered whichever city
    // was compiled in, naming a host the call may never have addressed.
    portal
      ? `${NOT_REPRODUCED_HEADING} \`get_data\` on \`${portal}\``
      : `${NOT_REPRODUCED_HEADING} \`get_data\``,
    '',
    `The original analysis queried a dataset it did not name${reason}. The data source ` +
      'derived one from the search phrase it was given; this notebook does not derive ' +
      'dataset ids, because a dataset id guessed from a phrase is a guess.',
    '',
    'No code cell is generated for it. To reproduce this step, add the dataset ' +
      'identifier to a `fetch_socrata(...)` call of your own.',
  ].join('\n');
  return {
    cells: [markdownCell(md)],
    producedDataFrame: false,
    dataFrameVariable: null,
    // Nothing may be cited: we cannot say which dataset was read.
    citation: null,
  };
}

/**
 * A `get_data` call that named no portal, on a run with no default (#407).
 *
 * The sibling of `renderUnnamedDatasetCell` one field over: there the dataset
 * was unnamed, here the host is. Both write the step and neither writes a
 * request, for the reason that function records — a step that reads a source it
 * cannot name is not a reproduction of anything, and a cell that always raises
 * is a broken step in a document whose cover says its steps run.
 *
 * The dataset IS named, so it is stated: a reader who knows which portal the
 * original analysis was pointed at has everything needed to finish the call.
 * The citation is null for the same reason `datasetUrl` returns null without a
 * portal — a Socrata dataset URL is `https://<portal>/d/<id>`, and there is no
 * URL to cite without the host half.
 */
function renderUnnamedPortalCell(
  call: PhaseAToolCall,
  datasetId: string,
): ToolCellOutput {
  const reason = call.reason ? ` ${call.reason}` : '';
  const md = [
    `${NOT_REPRODUCED_HEADING} \`get_data\` on \`${datasetId}\``,
    '',
    `The original analysis queried the \`${datasetId}\` dataset${reason}, but the ` +
      'record does not name the portal it was queried on, and this run carried no ' +
      'default portal for it to inherit.',
    '',
    'No code cell is generated for it: a Socrata dataset is addressed by host, ' +
      'and a host written here would name a source this step is not known to ' +
      'have read. To reproduce it, add the portal to a `fetch_socrata(...)` ' +
      'call of your own.',
  ].join('\n');
  return {
    cells: [markdownCell(md)],
    producedDataFrame: false,
    dataFrameVariable: null,
    // No portal, no dataset URL — the same bound `datasetUrl` keeps.
    citation: null,
  };
}

function renderSocrataQueryCell(
  call: PhaseAToolCall,
  ctx: ToolCellContext,
): ToolCellOutput {
  const portal = (call.args.portal as string) || ctx.defaultPortal;
  const datasetId = typeof call.args.dataset_id === 'string' && call.args.dataset_id
    ? call.args.dataset_id
    : null;
  if (!datasetId) return renderUnnamedDatasetCell(call, ctx);
  // A call that named no portal, on a run that carried no default (#407).
  // `fetch_socrata` addresses a dataset BY HOST, so there is no request to
  // write: `portal=""` is a cell that always raises, in a document whose cover
  // tells the reader its steps run — the same objection `renderFailedToolCell`
  // and `renderUnnamedDatasetCell` already answer. Substituting a host would
  // be worse than not writing one: it would name a source this step is not
  // known to have read. This branch became reachable when the compiled-in
  // default became configuration, and the honest step is to say what ran.
  if (!portal) return renderUnnamedPortalCell(call, datasetId);

  const rawQuery = typeof call.args.query === 'string' && call.args.query.length > 0
    ? call.args.query
    : null;
  const soql = rawQuery !== null && isFullSoqlQuery(rawQuery);

  const dfVar = `df${ctx.dataFrameIndex}`;
  const reason = call.reason ? ` ${call.reason}` : '';
  // Under a full SoQL query the superseded clauses are accounted for by the
  // generated comment, so `pyKwargs` must not emit them; they are "handled",
  // exactly as `portal` and `dataset_id` are.
  const handledKeys = soql
    ? ['portal', 'dataset_id', 'type', 'query', ...SOQL_SUPERSEDED_KWARGS]
    : ['portal', 'dataset_id', 'type', 'query'];
  const unsupported = unsupportedArgKeys(call.args, FETCH_SOCRATA_PARAMS, handledKeys);

  const md = [
    `### Step ${ctx.dataFrameIndex}: Query \`${datasetId}\``,
    '',
    `We query the \`${datasetId}\` dataset on \`${portal}\`${reason}.`,
    call.resultSummary
      ? `Original execution returned ${call.resultSummary.rows} rows × ${call.resultSummary.columns} columns.`
      : '',
  ].filter(Boolean).join('\n');

  const commentLines = rawQuery !== null ? socrataQueryComment(call.args, soql) : [];
  if (unsupported.length > 0) {
    commentLines.push(
      `# The original call also passed ${unsupported.join(', ')}, which this helper has`,
      '# no parameter for; disclosed here rather than passed and silently ignored.',
    );
  }

  const code = [
    ...commentLines,
    guardedFetch(dfVar, `Step ${ctx.dataFrameIndex}`, [
      `${dfVar} = fetch_socrata(`,
      `    portal=${JSON.stringify(portal)},`,
      `    dataset_id=${JSON.stringify(datasetId)},`,
      rawQuery !== null ? `    query=${JSON.stringify(rawQuery)},` : '',
      pyKwargs(call.args, SOCRATA_QUERY_KWARGS, handledKeys, FETCH_SOCRATA_PARAMS),
      ')',
    ].filter(Boolean).join('\n')),
  ].join('\n');

  return {
    cells: [markdownCell(md), codeCell(code)],
    producedDataFrame: true,
    dataFrameVariable: dfVar,
    citation: { id: datasetId, label: datasetId, url: socrataDatasetUrl(portal, datasetId) },
    // `fetch_socrata` requests `https://<portal>/resource/…` with the token.
    reach: { requests: { address: `https://${portal}/` }, credential: 'SOCRATA_APP_TOKEN' },
  };
}

function renderDataCommonsObsCell(
  call: PhaseAToolCall,
  ctx: ToolCellContext,
): ToolCellOutput {
  const dfVar = `df${ctx.dataFrameIndex}`;
  const request = readDataCommonsObsRequest(call.args);
  const md = [
    `### Step ${ctx.dataFrameIndex}: Fetch Data Commons observations`,
    '',
    `We ${dcFetchPhrase(request)}.`,
    call.resultSummary
      ? `Original execution returned ${call.resultSummary.rows} observation rows.`
      : '',
  ].filter(Boolean).join('\n');
  // Same bound as the Socrata renderer (#340): a key `fetch_data_commons` has
  // no parameter for is disclosed, never emitted — emitting it would raise
  // `TypeError` and the reader would be told live data could not be fetched.
  // Both spellings of the variables, the entities and the child type are
  // written by hand below, under the helper's names.
  const handledKeys = [...DC_OBS_REQUEST_KEYS];
  const unsupported = unsupportedArgKeys(call.args, FETCH_DATA_COMMONS_PARAMS, handledKeys);
  const commentLines = unsupported.length > 0
    ? [
        `# The original call also passed ${unsupported.join(', ')}, which this helper has`,
        '# no parameter for; disclosed here rather than passed and silently ignored.',
      ]
    : [];
  const code = [
    ...commentLines,
    guardedFetch(dfVar, `Step ${ctx.dataFrameIndex}`, [
      `${dfVar} = fetch_data_commons(`,
      `    variable_dcid=${JSON.stringify(request.variableValue)},`,
      `    place_dcid=${JSON.stringify(request.entityValue)},`,
      pyKwargs(call.args, DC_OBS_KWARGS, handledKeys, FETCH_DATA_COMMONS_PARAMS),
      request.childType ? `    child_place_type=${JSON.stringify(request.childType)},` : '',
      ')',
    ].filter(Boolean).join('\n')),
  ].join('\n');
  const variableLabel = request.variables.join(', ');
  const entityLabel = request.entities.join(', ');
  return {
    cells: [markdownCell(md), codeCell(code)],
    producedDataFrame: true,
    dataFrameVariable: dfVar,
    citation: {
      id: variableLabel,
      label: `${variableLabel} @ ${entityLabel}`,
      // One place has a page; a link to the first of several would cite one
      // place for a fetch that covered all of them.
      url: request.entities.length === 1
        ? `https://datacommons.org/place/${request.entities[0]}`
        : 'https://datacommons.org/',
    },
    reach: { requests: { helperAddress: 'fetch_data_commons' }, credential: 'DC_API_KEY' },
  };
}

function renderOpenContextSqlCell(
  call: PhaseAToolCall,
  ctx: ToolCellContext,
): ToolCellOutput {
  const dfVar = `df${ctx.dataFrameIndex}`;
  const sql = call.args.sql as string;
  const md = [
    `### Step ${ctx.dataFrameIndex}: Execute SQL against Boston CKAN`,
    '',
    'We run the analyst-authored SELECT below against the Boston OpenContext DataStore.',
  ].join('\n');
  // `_sql = …` stays outside the guard: a string literal cannot fail, and
  // keeping it out means the statement is still readable in the notebook when
  // the fetch below did not succeed.
  const code = [
    `_sql = ${JSON.stringify(sql)}`,
    guardedFetch(dfVar, `Step ${ctx.dataFrameIndex}`, `${dfVar} = fetch_opencontext(sql=_sql)`),
  ].join('\n');
  return {
    cells: [markdownCell(md), codeCell(code)],
    producedDataFrame: true,
    dataFrameVariable: dfVar,
    // Boston OpenContext's own id (CKAN-1 P3, A-C6): `boston-ckan` is the Boston pack's `sourceId` since router 0.11.0.
    citation: { id: 'boston-opencontext', label: 'data.boston.gov (CKAN)', url: 'https://data.boston.gov' },
    reach: { requests: { helperAddress: 'fetch_opencontext' } },
  };
}

function renderOpenContextQueryCell(
  call: PhaseAToolCall,
  ctx: ToolCellContext,
): ToolCellOutput {
  const dfVar = `df${ctx.dataFrameIndex}`;
  const resourceId = call.args.resource_id as string;
  const filters = call.args.filters as Record<string, unknown> | undefined;
  const limit = (call.args.limit as number | undefined) ?? 1000;
  const md = [
    `### Step ${ctx.dataFrameIndex}: Query Boston CKAN resource`,
    '',
    `We fetch rows from CKAN resource \`${resourceId}\`.`,
    call.resultSummary
      ? `Original execution returned ${call.resultSummary.rows} rows.`
      : '',
  ].filter(Boolean).join('\n');
  const codeLines = [
    `${dfVar} = fetch_opencontext(`,
    `    resource_id=${JSON.stringify(resourceId)},`,
  ];
  if (filters && Object.keys(filters).length > 0) {
    codeLines.push(`    filters=${pyRepr(filters, '    ')},`);
  }
  codeLines.push(`    limit=${limit},`);
  codeLines.push(')');
  const code = guardedFetch(dfVar, `Step ${ctx.dataFrameIndex}`, codeLines.join('\n'));
  return {
    cells: [markdownCell(md), codeCell(code)],
    producedDataFrame: true,
    dataFrameVariable: dfVar,
    citation: { id: resourceId, label: `data.boston.gov: ${resourceId}`, url: `https://data.boston.gov/dataset/${resourceId}` },
    reach: { requests: { helperAddress: 'fetch_opencontext' } },
  };
}

/**
 * The hosted CKAN server's datastore call (router 0.12.0, `ckan__ckan_datastore_search` and
 * `ckan__ckan_datastore_search_sql`; CKAN-2-WEB P1, W10), re-run against the `server_url` the call carried, never a
 * portal this file fixes: a record states the value as the call named it. `fetch_ckan` (`./helpers/fetch_ckan.py`)
 * reads the portal's own CKAN action API.
 *
 * A `datastore_search` cell re-runs the call with every argument it carried, as the server sends them (the fork's
 * `src/tools/datastore.ts` at `pin`): `resource_id`, `q`, `filters`, `limit`, `offset`, `fields`, `sort` and
 * `distinct`. For `q` the cell mirrors upstream v0.4.146, where `q` is a string or an object such as
 * `{"column": "word"}`: the cell writes an object as a Python dict, and `fetch_ckan` sends it as compact JSON, as the
 * server sends it (`JSON.stringify`), and a string as is. An absent `limit` is the server's default, 100 (the helper's
 * own default is the same), and `limit: 0` stays 0. `response_format` is not passed: it chooses only how the server
 * writes the same records for the model (a markdown table or compact JSON), and the portal's action takes no such
 * parameter.
 */
function renderCkanDatastoreCell(call: PhaseAToolCall, ctx: ToolCellContext): ToolCellOutput {
  const dfVar = `df${ctx.dataFrameIndex}`;
  const serverUrl = String(call.args.server_url ?? '');
  const host = hostLabel(serverUrl);
  const sql = typeof call.args.sql === 'string' ? call.args.sql : undefined;
  if (sql !== undefined) {
    const md = [
      `### Step ${ctx.dataFrameIndex}: Run a SQL statement against ${host}`,
      '',
      'We run the statement below against the CKAN DataStore of the portal the original call named.',
    ].join('\n');
    const code = [
      `_sql = ${JSON.stringify(sql)}`,
      guardedFetch(dfVar, `Step ${ctx.dataFrameIndex}`, `${dfVar} = fetch_ckan(${JSON.stringify(serverUrl)}, sql=_sql)`),
    ].join('\n');
    return {
      cells: [markdownCell(md), codeCell(code)],
      producedDataFrame: true,
      dataFrameVariable: dfVar,
      citation: { id: `${host} (CKAN SQL)`, label: `${host} (CKAN)`, url: serverUrl },
      reach: { requests: { address: serverUrl } },
    };
  }
  const resourceId = String(call.args.resource_id ?? '');
  const carried = (key: string) => call.args[key] !== undefined && call.args[key] !== null;
  const md = [
    `### Step ${ctx.dataFrameIndex}: Query a CKAN resource on ${host}`,
    '',
    `We fetch rows from CKAN resource \`${resourceId}\`.`,
    call.serverCut
      ? ckanServerCutSentence(call.serverCut)
      : call.resultSummary ? `Original execution returned ${call.resultSummary.rows} rows.` : '',
  ].filter(Boolean).join('\n');
  const codeLines = [`${dfVar} = fetch_ckan(`, `    ${JSON.stringify(serverUrl)},`, `    resource_id=${JSON.stringify(resourceId)},`];
  if (carried('q')) codeLines.push(`    q=${pyRepr(call.args.q, '    ')},`);
  if (carried('filters')) codeLines.push(`    filters=${pyRepr(call.args.filters, '    ')},`);
  // The server's default when the call names none (`limit` 100); 0 is a value the call carried, and stays.
  codeLines.push(`    limit=${pyRepr(carried('limit') ? call.args.limit : CKAN_DATASTORE_DEFAULT_LIMIT, '    ')},`);
  for (const key of ['offset', 'fields', 'sort', 'distinct'] as const) {
    if (carried(key)) codeLines.push(`    ${key}=${pyRepr(call.args[key], '    ')},`);
  }
  codeLines.push(')');
  return {
    cells: [markdownCell(md), codeCell(guardedFetch(dfVar, `Step ${ctx.dataFrameIndex}`, codeLines.join('\n')))],
    producedDataFrame: true,
    dataFrameVariable: dfVar,
    citation: { id: resourceId, label: `${host}: ${resourceId}`, url: `${serverUrl.replace(/\/+$/, '')}/api/3/action/datastore_search?resource_id=${encodeURIComponent(resourceId)}` },
    reach: { requests: { address: serverUrl } },
  };
}

/**
 * The step's sentence for a `datastore_search` call the CKAN server cut itself (CV-S S2F, F2; the seat's ruling F2 = A,
 * its words): the original call saw the rows the server kept, and the cell below re-fetches from the portal with the
 * call's own `limit`, so it can return more. Written only where the live result showed the cut (`serverCut`, set by
 * the loop); a call without it keeps the sentence above, so a notebook made from anything that does not carry the
 * field reads as before.
 */
function ckanServerCutSentence(cut: { kept: number; of: number }): string {
  return `Original execution returned ${cut.kept} rows: the CKAN server kept ${cut.kept} of the ${cut.of} rows the portal sent it, to stay under its size limit. ` +
    'The fetch below asks the portal directly, so it can return more rows than the analysis saw.';
}

/**
 * The hosted CKAN server's `limit` when a `ckan_datastore_search` call names none: its schema's default, read from
 * the router's copy of the server's schema (100 at the fork's `pin`), so this file holds no copy of it.
 */
const CKAN_DATASTORE_DEFAULT_LIMIT: number = (() => {
  const tool = CIVIC_MANIFEST.find((entry) => entry.sourceId === 'ckan-server')?.tools
    .find((candidate) => candidate.type === 'function' && candidate.function.name === 'ckan_datastore_search');
  const limit = tool?.type === 'function'
    ? (tool.function.parameters as { properties?: { limit?: { default?: unknown } } } | undefined)?.properties?.limit?.default
    : undefined;
  if (typeof limit !== 'number') throw new Error('the CKAN server\'s ckan_datastore_search schema states no default limit');
  return limit;
})();

/** The host of a portal address, for a heading; the address itself when it has none. */
function hostLabel(address: string): string {
  try {
    return new URL(address).host || address;
  } catch {
    return address;
  }
}

/**
 * Reader-facing copy for each failure kind. Static per kind and parameterless
 * by construction, so no raw error text, status code or host name can reach a
 * reader through this path — the same discipline `friendlyStreamError()` and
 * `notebookExecutionErrorMessage()` enforce in src/lib/streaming.ts, applied
 * to the notebook surface. "Data source", not "MCP server"
 * (design-principles.md Principle 9); "server" in the `base_changed` entry is
 * R5's ruled word for the base's server (the owner's D1, OA-790).
 */
export const FAILURE_REASON: Record<ToolFailureKind, string> = {
  timeout: 'The data source did not respond in time, so the request returned no data.',
  unavailable: 'The data source could not be reached or could not answer, so the request returned no data.',
  not_configured: 'No live data source was configured for this request, so it returned no data.',
  // Not an empty result: nothing was asked. Not "turned off": on a replay the
  // reader turned nothing off (R6 W1).
  not_offered: 'This question was not using this data source at the time, so nothing was sent to it.',
  unknown: 'The request could not be completed, so it returned no data.',
  // Not sent (S2-B P3R): the server a pack's requests go through did not
  // match what the pack was written for.
  base_changed:
    "The site that ran this question did not send this request. This data source's requests go through another source's server, and that server did not match what this data source was written for.",
  // Not sent (website #756): a check this site makes before any request refused it. The owner's words.
  refused_before_send: 'The site that ran this question checked this request and did not send it.',
};

/**
 * The kinds whose sentence stands alone, because it already says nothing was
 * sent: no "This request did not complete." before it on the step list
 * (`../evidence/query-step.ts`), and the "was not sent" closing line in the
 * notebook cell below. `not_configured` is not one: its sentence says the
 * request returned no data, and it keeps the reading it has. So this is not
 * `NOT_RECEIVED` (`../flows/source-chooser.ts`), which holds that kind too.
 */
export const SHOWN_ALONE: ReadonlySet<ToolFailureKind> = new Set<ToolFailureKind>(['not_offered', 'base_changed', 'refused_before_send']);

/**
 * The failure vocabulary above, for the other notebook generator
 * (`../notebook.ts`). Exported rather than copied: two surfaces explaining one
 * behaviour differently is how they drift, and this table is the reason no raw
 * error text can reach a reader through either of them. An absent kind reads as
 * `unknown`, which is a real answer and not a placeholder — see the note on
 * `TOOL_FAILURE_KINDS` above.
 */
export function describeToolFailure(kind: ToolFailureKind | undefined): string {
  return FAILURE_REASON[kind ?? 'unknown'];
}

/**
 * Plain-language description of what the call was trying to fetch, built from
 * the same args the matching renderer would have used. Falls back to the tool
 * name for a call with no dedicated renderer (a discovery call that failed),
 * which is still more than the reader had before.
 *
 * `get_data` dispatches on name AND `args.type` (#342), the way
 * `renderFetchToolCell` does. It used to dispatch on the name alone, so a
 * rejected CATALOG SEARCH was reported to the reader as "tried to query the
 * `unknown` dataset on …" — an operation that never ran, against a dataset
 * that never existed, named by a placeholder. Three false claims in one
 * sentence, in a document a reader downloads to scrutinise.
 *
 * There is no `unknown` here any more, in either direction: a field the call
 * did not carry is left out of the sentence rather than filled with a word
 * that looks like a value (docs/design-principles.md Principle 3). The
 * `metadata` and `metrics` branches read the id from `query` when
 * `dataset_id` is absent because that is what the data source does with it.
 *
 * THE PORTAL IS A FIELD LIKE ANY OTHER, and it took a second incident to make
 * that true. Every branch below used to interpolate `portal` unconditionally,
 * so a call that named none on a run that had none — `defaultPortal: ''`, which
 * `api/query-notebook/route.ts` passes for a run started without one — rendered
 * "tried to query the `efgh-5678` dataset on ``": an empty source-shaped token,
 * in the same position a real portal occupies, under a heading that has just
 * said the step was not reproduced. That is the `unknown` defect one field over
 * and the same principle refuses it. No portal, no clause.
 *
 * EXPORTED because it is the disclosure level BOTH notebook generators are held
 * to (#406, D3 = A). `../notebook.ts` describes the same rejected call with this
 * function rather than a sentence of its own, which is what makes the two
 * documents agree by construction instead of by review.
 */
export function describeAttempt(recorded: PhaseAToolCall, ctx: ToolCellContext): string {
  const call = byUpstreamName(recorded);
  if (call.name === 'get_data') {
    const portal = (call.args.portal as string) || ctx.defaultPortal;
    const onPortal = portal ? ` on \`${portal}\`` : '';
    const datasetId = typeof call.args.dataset_id === 'string' && call.args.dataset_id
      ? call.args.dataset_id
      : null;
    const queryArg = typeof call.args.query === 'string' && call.args.query
      ? call.args.query
      : null;
    const type = typeof call.args.type === 'string' ? call.args.type : undefined;
    const namedDataset = datasetId ?? queryArg;
    if (type === 'catalog') {
      // The catalog belongs to the portal, so the portal is the possessive here
      // rather than a trailing clause; with none, it is "a data catalog".
      const catalog = portal ? `the \`${portal}\` data catalog` : 'a data catalog';
      return queryArg ? `search ${catalog} for \`${queryArg}\`` : `search ${catalog}`;
    }
    if (type === 'metadata') {
      return namedDataset
        ? `look up the description of the \`${namedDataset}\` dataset${onPortal}`
        : `look up a dataset description${onPortal}`;
    }
    if (type === 'metrics') {
      return namedDataset
        ? `check row counts and update times for the \`${namedDataset}\` dataset${onPortal}`
        : `check row counts and update times for a dataset${onPortal}`;
    }
    if (type === 'query') {
      return datasetId
        ? `query the \`${datasetId}\` dataset${onPortal}`
        : `query a dataset${onPortal}`;
    }
    // No `type` at all: say what we know — the portal, when there is one — and
    // nothing else.
    return portal ? `request data from \`${portal}\`` : 'request data';
  }
  if (call.name === 'get_observations') {
    return dcFetchPhrase(readDataCommonsObsRequest(call.args));
  }
  if (call.name === 'ckan__execute_sql') {
    return 'run the analyst-authored SQL statement against the Boston open-data store';
  }
  if (call.name === 'ckan__query_data') {
    const resourceId = typeof call.args.resource_id === 'string' && call.args.resource_id
      ? call.args.resource_id
      : null;
    return resourceId
      ? `fetch rows from Boston open-data resource \`${resourceId}\``
      : 'fetch rows from the Boston open-data store';
  }
  return `run the \`${call.name}\` request`;
}

/**
 * Render a tool call that returned no data as MARKDOWN, never as a code cell
 * (#321).
 *
 * The bug this closes: a call the data source rejected during discovery was
 * still rendered as an executable fetch cell, which then threw on execution —
 * inside a notebook whose own cover text tells the reader it is reproducible.
 * An honest note about what was attempted teaches the reader more than a cell
 * that throws, and it does not put a broken step in a document that claims to
 * run.
 *
 * Returning a non-null `ToolCellOutput` here is load-bearing beyond producing
 * the note. `renderDiscoverySummaryCell` below selects discovery calls by
 * `renderFetchToolCell(...) === null`, so a failed call that returned `null`
 * would be swept into the discovery summary and reported to the reader as a
 * completed discovery step — a worse claim than the bug being fixed, and one
 * that would still pass a test asserting only "no code cell was emitted."
 * That exclusion is pinned by a test in tool-to-cell.test.ts.
 *
 * THE RECORD'S STORED `reason` IS NOT APPENDED (#406, D3 = A). It used to be,
 * and it broke the same rule twice in one sentence. For a `fetch` it is
 * `to look up ${id}` (`generateToolReason`), so the full `record:` identifier —
 * a portal the rejected call never reached, a dataset id and a row id — was
 * rendered under a heading that had just said this step cannot be accounted
 * for; the rule against exactly that was already written thirty lines below, in
 * `renderNotRerunnableStepCell`. For a `get_data` it names the dataset a second
 * time, independently of `describeAttempt`: "tried to query the `efgh-5678`
 * dataset on `<the portal>` to aggregate dataset efgh-5678 by complaint_type."
 *
 * `describeAttempt` IS the disclosure level — tool, portal, dataset id, query
 * text — and it states each of them once. A second phrase built from the same
 * record can only repeat it or exceed it.
 */
function renderFailedToolCell(
  call: PhaseAToolCall,
  ctx: ToolCellContext,
): ToolCellOutput {
  const md = [
    `${NOT_REPRODUCED_HEADING} \`${call.name}\``,
    '',
    `The original analysis tried to ${describeAttempt(call, ctx)}. ` +
      `${describeToolFailure(call.failureKind)}`,
    '',
    // A `not_offered`, `base_changed` or `refused_before_send` call was never
    // sent, so it did not "return no data" (R6 W1, the G5 string review; the
    // owner's D1; website #756); every other kind keeps the sentence it had.
    call.failureKind !== undefined && SHOWN_ALONE.has(call.failureKind)
      ? 'No code cell is generated for it — a request that was not sent cannot be ' +
        'reproduced. The steps below rest only on the requests that did return data.'
      : 'No code cell is generated for it — a request that returned no data cannot be ' +
        'reproduced. The steps below rest only on the requests that did return data.',
  ].join('\n');
  return {
    // Markdown only. No executable cell, by construction rather than by a
    // caller remembering to skip one.
    cells: [markdownCell(md)],
    producedDataFrame: false,
    dataFrameVariable: null,
    // No citation: nothing was retrieved from this source on this call, and
    // listing it in the footer would credit a fetch that never happened.
    citation: null,
  };
}

/**
 * A step this notebook cannot re-run, stated as one (#384 C2).
 *
 * The reason is per tool and says only what this repository can measure. It
 * never asserts what the call returned: for `fetch` that is unknowable here by
 * design (see `NOT_RERUNNABLE_STEP_TOOLS`), and the point of the cell is that a
 * document may not describe an outcome it cannot establish.
 *
 * The call's identifier is deliberately NOT rendered. A `record:` id embeds a
 * portal and a dataset id, and printing it puts a source in front of a reader
 * under a step the notebook has just said it cannot account for; decomposing it
 * would mean reimplementing the MCP server's identifier grammar here, where it
 * would drift.
 *
 * THAT RULE WAS STATED HERE AND BROKEN HERE (#406). The paragraph above has
 * been in this file since #384 C2, and the line under it appended `call.reason`
 * — which for a `fetch` is `to look up ${id}`. So the identifier this docstring
 * says is deliberately not rendered was rendered, in the very cell the docstring
 * describes, on the HEALTHY path: this branch is reached only by a call that
 * SUCCEEDED (`renderFetchToolCell` sends a failed one to `renderFailedToolCell`
 * first), which is the path nothing was watching. It is the shape of #323 —
 * a rule enforced at one site and unguarded at the site where it fires.
 *
 * The sentence that used to close this paragraph — "The skeleton generator
 * writes no argument for the same call for the same reason, which is what lets
 * the two documents agree" — was false in a way worth recording, because it is
 * why nobody looked. The skeleton wrote no URL, which is what "no argument"
 * meant; it also titled the step `## Step N: ${tool.reason}`, so it printed the
 * same identifier in a heading. Both documents leaked, through one field, and a
 * docstring asserting they agreed sat over it. `../notebook.ts` now describes a
 * rejected call with `describeAttempt` — this file's function, not a second
 * sentence — and `rejected-call-is-not-an-answer.test.ts` renders ONE call
 * through both generators and asserts the two outputs against each other, so the
 * claim is measured rather than stated.
 */
function renderNotRerunnableStepCell(call: PhaseAToolCall): ToolCellOutput {
  // R8's words are City Record's; a later retirement brings its own words with its entry.
  const retired = retiredServerFor(call.name);
  const cityRecord = retired !== undefined && retired === RETIRED_HOSTED_SERVERS['nyc-record'] ? retired : undefined;
  // With the entry's npm-package variant, whatever the configuration (#632 D11):
  // the notebook names what the source runs.
  const hosted = hostedSourceFor(call.name);
  // `get_section` alone reads a section of law; any other step of a hosted
  // source is stated by its tool's name.
  const readLaw = call.name === 'get_section';
  const why = cityRecord
    ? [
      // The research check's R8 (the owner's D4 = A), verbatim. The server is named as R8 spells it, never from
      // the manifest's `displayName`, which now names the pack; the pin is the frozen entry's.
      `The original analysis called \`${call.name}\`, a tool of BetaNYC's City Record MCP server. ` +
        `The site that ran the analysis used the pinned package \`${cityRecord.package}@${cityRecord.version}\` for that server. ` +
        'It no longer runs that server: City Record notices now come through the Socrata source. ' +
        'This notebook has no helper that calls that tool, so no cell here repeats the request, and nothing here states what it returned.',
      '',
      'No code cell is generated for it, and nothing is cited for it: this document did not read that source.',
    ]
    : hosted
    ? [
      `The original analysis ${readLaw ? 'read a section of law through' : 'called'} \`${call.name}\`, a tool of the ` +
        `${hosted.displayName}, which the instance runs from the pinned package ` +
        `\`${hosted.pin.package}@${hosted.pin.version}\`. This notebook has no helper that ` +
        'calls that source, so no cell here repeats the request, and nothing here states what it returned.',
      '',
      'No code cell is generated for it, and nothing is cited for it: this document did not read that source.',
    ]
    : call.name === 'fetch'
    ? [
      'The original analysis called `fetch`. This notebook does not re-run it. ' +
        '`fetch` answers either with a dataset\'s description or with a single row, and ' +
        'which of the two it did is decided inside the data source by the shape of the ' +
        'identifier it was given — not by anything this document can read. So no cell here ' +
        'repeats the request, and nothing here states what it returned.',
      '',
      'No code cell is generated for it, and no dataset is cited: naming one would mean ' +
        'reading it out of an identifier this notebook does not interpret.',
    ]
    : [
      `The original analysis aggregated data through \`${call.name}\`. This notebook ` +
        'has no helper that performs that aggregation, so there is no cell that would ' +
        'produce the same numbers.',
      '',
      'No code cell is generated for it. To reproduce this step, aggregate the rows ' +
        'yourself from a `fetch_opencontext(...)` call of your own.',
    ];
  const md = [`${NOT_REPRODUCED_HEADING} \`${call.name}\``, '', ...why].join('\n');
  return {
    // Markdown only, by construction: there is nothing to execute.
    cells: [markdownCell(md)],
    producedDataFrame: false,
    dataFrameVariable: null,
    // No citation. Nothing in this document read the source, so crediting one
    // in the footer would credit a fetch this notebook did not make.
    citation: null,
  };
}

/**
 * Render a Phase A tool call as a notebook cell pair. Returns `null` for
 * discovery-only calls (catalog search, metadata, schema lookups); those are
 * summarized once in a single discovery markdown cell instead of one cell per
 * call.
 *
 * `null` means exactly "not a step", and `isAnalysisStep` is what decides that
 * — one predicate, consulted here and by `../notebook.ts`, rather than a name
 * list in each generator. The two lists having drifted apart is #384's family
 * F3: a `fetch` was a step in neither document's eyes, so one filed it under
 * discovery and the other dropped it.
 *
 * A call that is a step never returns `null`: anything the predicate admits and
 * no renderer below names falls through to `renderNotRerunnableStepCell`, so
 * adding a tool to the predicate cannot silently put it back in the discovery
 * summary.
 */
export function renderFetchToolCell(
  recorded: PhaseAToolCall,
  ctx: ToolCellContext,
): ToolCellOutput | null {
  const call = byUpstreamName(recorded);
  // Checked before the name dispatch, so this covers a failed discovery call
  // too: a discovery step that did not complete is not a discovery step that
  // did, and the summary below must not list it as one.
  if (call.failed) return renderFailedToolCell(call, ctx);
  if (!isAnalysisStep(call)) return null;
  // Socrata: get_data with type=query is the only fetching variant, and
  // `isAnalysisStep` has already established that this is one.
  if (call.name === 'get_data') return renderSocrataQueryCell(call, ctx);
  // Data Commons.
  if (call.name === 'get_observations') return renderDataCommonsObsCell(call, ctx);
  // Boston OpenContext.
  if (call.name === 'ckan__execute_sql') return renderOpenContextSqlCell(call, ctx);
  if (call.name === 'ckan__query_data') return renderOpenContextQueryCell(call, ctx);
  // The hosted CKAN server's two datastore tools (router 0.12.0; CKAN-2-WEB P1, W10).
  if (call.name === 'ckan_datastore_search' || call.name === 'ckan_datastore_search_sql') return renderCkanDatastoreCell(call, ctx);
  // `fetch` and `ckan__aggregate_data`: steps with no cell that could re-run them.
  return renderNotRerunnableStepCell(call);
}

/**
 * Summarize the discovery-only tool calls in a single markdown cell.
 * Returns null when there were no discovery calls to summarize.
 *
 * The filter reads "produced no cells of its own", and `null` is the ONLY
 * value that means that. A failed call is deliberately not excluded by a
 * second `!c.failed` guard here: `renderFetchToolCell` already answers
 * non-null for one, and one mechanism that a test pins beats two that can
 * drift apart. If a future change makes the failed branch return `null`
 * again, every failed call silently reappears in this list — described as
 * something the analysis "ran … before fetching data" — which is why that
 * exact regression is what the test in tool-to-cell.test.ts drives.
 */
export function renderDiscoverySummaryCell(
  calls: readonly PhaseAToolCall[],
  defaultPortal: string = '',
): NotebookCell | null {
  // A load (#644 W1) is not a step (`isAnalysisStep`), so it renders no cell
  // of its own, and it is not a discovery call either: it asked no source for
  // anything. It is stated in a note of its own below; a run with no load
  // renders exactly the cell it rendered before loads existed.
  // A search (S3-B W2) is the instance's own step too: not a discovery call, and stated in a note of its own.
  const loads = calls.filter(isLoadCall);
  const searches = calls.filter(isSearchCall);
  const notes = [...(loads.length > 0 ? [loadNoteLines(loads)] : []), ...(searches.length > 0 ? [searchNoteLines(searches)] : [])];
  // A citing call (CV2, website #837) is the site's own step too: it asked no source for anything and reads only results
  // the run already holds, so it is neither a step cell nor a discovery call, and no note states it (its words are CV3's).
  const discoveryCalls = calls.filter(c => !isLoadCall(c) && !isSearchCall(c) && !isCiteCall(c) && renderFetchToolCell(c, { dataFrameIndex: 0, defaultPortal }) === null);
  if (discoveryCalls.length === 0) return notes.length === 0 ? null : markdownCell(notes.map((lines) => lines.join('\n')).join('\n\n'));
  // The second sentence is a claim about the cells BELOW this one, so it is
  // conditional on there being any. Until #384 P4 it was unconditional, and a
  // notebook whose every fetch was rejected — or one whose only data-reading
  // call was a `fetch` this document cannot re-run — told its reader that
  // fetches encoded the discoveries when no fetch survived to encode anything.
  const reproduced = countReproducibleFetches(calls, defaultPortal);
  const lines = [
    '### Discovery',
    '',
    'The original analysis ran the following discovery calls before fetching data.',
    reproduced > 0
      ? 'They are not re-executed here — the data fetches below already encode the discoveries.'
      : 'They are not re-executed here, and no step below re-runs a request, so nothing in ' +
        'this notebook rests on what they found.',
    '',
  ];
  for (const call of discoveryCalls.map(byUpstreamName)) {
    const opType = call.operationType ? ` (${call.operationType})` : '';
    const reason = call.reason ? ` — ${call.reason}` : '';
    lines.push(`- \`${call.name}\`${opType}${reason}`);
  }
  for (const note of notes) lines.push('', ...note);
  return markdownCell(lines.join('\n'));
}

/** Whether a call is an in-loop load (#644 W1): by its name, in either
 *  spelling, or by the operation type the loop recorded for it. */
function isLoadCall(call: PhaseAToolCall): boolean {
  return call.operationType === 'load_source' || upstreamToolName(call.name) === 'load_source';
}

/** Whether a call is an in-loop search (S3-B W2): by its name, in either spelling, or by its recorded type. */
function isSearchCall(call: PhaseAToolCall): boolean {
  return call.operationType === SEARCH_OPERATION || upstreamToolName(call.name) === SEARCH_OPERATION;
}

/** Whether a call is the citing step (CV2, website #837): by its name, in either spelling, or by its recorded type. */
function isCiteCall(call: PhaseAToolCall): boolean {
  return call.operationType === CITE_VALUES_TOOL_NAME || upstreamToolName(call.name) === CITE_VALUES_TOOL_NAME;
}

/**
 * The note an in-loop run's searches are stated in (S3-B W2, r2's S18 to S21): each search in the record's words,
 * the query as the loop recorded it. A search sends no data request, so nothing is re-run for it.
 */
function searchNoteLines(searches: readonly PhaseAToolCall[]): string[] {
  const lines = [FIND_SOURCE_WORDS.notebookHeading, '', FIND_SOURCE_WORDS.notebookIntro, ''];
  for (const search of searches) {
    const outcome = search.searchOutcome === 'limit-reached' ? 'limit-reached' : 'searched';
    lines.push(searchNotebookLine({ outcome, query: searchQueryOf(search.args), ...(outcome === 'searched' ? { hits: search.searchHits ?? [] } : {}) }));
  }
  return lines;
}

/**
 * The note an in-loop run's loads are stated in: each load by the alias it
 * named and how it ended. An alias no manifest source has is text the model
 * chose, so it is described, never repeated.
 *
 * S6 B3 (F1): an alias the map in force holds (the file's, a pack outside the
 * eight among them) is one of the directory's, so its load reads as a known
 * alias's (B3-L29: "- `healthdata_gov`: loaded"). An alias the site does not
 * list now whose record says it loaded reads B3-L30, still never repeated; one
 * the record does not say loaded keeps the line it had.
 */
function loadNoteLines(loads: readonly PhaseAToolCall[]): string[] {
  const lines = [
    '### Sources loaded',
    '',
    "The analysis loaded data sources from this site's list before calling their tools. " +
      'A load sends no data request, so nothing is re-run for it here.',
    '',
  ];
  for (const load of loads) {
    const alias = typeof load.args.alias === 'string' ? load.args.alias : undefined;
    // A retired pack's alias (CKAN-2-WEB P1, W12) named a source of the directory when the record was made.
    const known = alias !== undefined && (
      CIVIC_MANIFEST.some((entry) => entry.alias === alias) || sourceMap().sourceOfAlias(alias) !== undefined || RETIRED_PACKS.some((pack) => pack.alias === alias)
    );
    if (!known) {
      lines.push(load.loadOutcome === 'loaded' ? '- a source this site does not list now: loaded' : "- a request that named no source on this site's list: nothing loaded");
      continue;
    }
    const outcome =
      load.loadOutcome === 'loaded' ? 'loaded'
        : load.loadOutcome === 'declined' ? 'not used, set to Ask first'
          // #644 W2: no decision arrived, whether asked or not; and a load that threw.
          : load.loadOutcome === 'no-answer' ? 'not used, could not be asked or no answer arrived in time'
            : load.loadOutcome === 'unavailable' ? 'could not be loaded'
              : load.loadOutcome === undefined ? 'requested' : 'not loaded';
    lines.push(`- \`${alias}\`: ${outcome}`);
  }
  return lines;
}
