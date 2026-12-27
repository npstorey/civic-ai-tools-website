/**
 * What chose a run's sources (R10 P1, #682; the anchor's D7 = A, read
 * literally): one fact, read from what a run or a record states, for the
 * chooser line that opens "Where this question went" and the card "Sources
 * chosen by" in "Model + environment".
 *
 * Pure: no store, no request, no environment read. It reads nothing a client
 * cannot hold, so the run adapters (client components' inputs) and the record
 * page read the same functions; `where-it-went.ts` reads the flows statement,
 * which is server-only, and imports this module, never the reverse.
 *
 * WHAT DECIDES THE METHOD. The record's `routing` and nothing else: on a
 * record, `extensions["org.civicaitools.composition"].routing`; on a run, the
 * trace's root-span `analysis.routing` (written after the loop, so it reaches
 * the client with the trace, after the answer). `in-loop` reads as the model
 * choosing; `all-sources` as every configured source offered from the first
 * request; no key as "not recorded" (every all-sources run writes none); any
 * other value is shown as recorded and read as neither (a gate question).
 * Nothing here supplies a default for an absent key.
 *
 * THE THREE GROUPS (in-loop only), from the load contacts and the offered set
 * the run recorded (`sourcesOffered`, after the routes' `recordReasons`):
 *   - loaded: the source's last load ended `loaded`;
 *   - requested and not loaded: its last load ended `declined`, `no-answer`
 *     or `unavailable`, each with its reason in `CHOOSER_REASONS`' words, the
 *     chooser line's own (fix round 1). They claim no question put to the
 *     reader: `declined` is also the outcome when no pause could be held
 *     (`routing-mode.ts:301`), and `no-answer` when the reader could not be
 *     asked (`decision.ts`, `notHeld`), so the no-answer reason states both.
 *     `WHERE_IT_WENT_REASONS` (owner-approved) is not read for these: only a
 *     v2 record's second group reads it (below), for a source with no load;
 *   - not requested: a source of the directory set with no load. The
 *     directory set is the configured sources On or Ask first, which the
 *     recorded reasons mark `configured` (dormant gate), `selected` (On) or
 *     `not-consented` (Ask first, or no stored state). `reader-off` and
 *     `not-configured` are outside every group.
 * A load that named no source of the set (`not-offered`), or recorded no
 * outcome, places nothing. Without readable load spans (a record with no
 * trace) the groups are absent rather than guessed.
 *
 * THE ROUTER'S NAME (the card, in-loop). The id of the record's own router
 * component (`components[]`, or a run's `analysis.components`): the entry
 * whose id is the router package's name, the package this module reads the
 * manifest from. With no such entry the card says "router version <version>";
 * no name is supplied that the record does not state.
 *
 * A LOADED PACK (S2-B D3 = A and R5, npstorey/civic-ai-tools#309). A loaded
 * source is a pack when the record says so: a call span whose `tool.name`
 * begins with that source's offered alias and `__`, and which states
 * `mcp.pack_id` (written on every pack call, a refused one too), counting only
 * calls that were sent: a span whose `error.kind` is one `NOT_RECEIVED` holds
 * (below; "Where this question went" reads the same set) was refused before
 * any request and credits nothing,
 * while a sent call that then failed still counts (S2-B phase 2). It reads
 * "{name} (a pack recorded as {packId}, using {base})", bundle revision 3's
 * fallback (`:331`), the id whole as the span states it, carried as one code
 * part of the line; the base is this site's name for that span's
 * `mcp.source`. Nothing installed decides it, so it holds for any record. A
 * pack that loaded and made no call states no pack id and reads as any loaded
 * source; when one source's calls state two different pack ids or bases, the
 * record does not say which it was, and the name stands alone. R5's
 * definition follows the groups, once, only when a clause shows.
 *
 * WHAT THE RUN CONSIDERED (S2-B F9, case 1; bundle `:70`, `:88`). When the
 * record carries `composition.considered` (a run: the root span's
 * `analysis.considered`), its two sentences follow the in-loop sentence on the
 * first line. A value that is not well formed reads as absent: no count.
 *
 * TWO PROFILES, TWO SETS OF WORDS (S6 B2-5, hub ADR-0041). Everything above is
 * `civicaitools-v1`'s, and a record that declares v1, or no profile, reads as
 * it did before v2 (`source-chooser-v1-at-main.test.ts`). A record that
 * declares `civicaitools-v2` carries only the sources the AI was shown or
 * loaded, each with what listed it (`listedBy`), and gets the v2 bundle's
 * words (`SOURCE_CHOOSER_V2`): "Loaded"; "Shown to the AI, not loaded", each
 * with a reason and what listed it; "Not shown to the AI", a count read from
 * `considered`. A reason there is the last load's, in `CHOOSER_REASONS`'
 * words, or with no load the stated one: `SHOWN_NOT_ENABLED_AT_START` for
 * `not-consented`, `SHOWN_ENABLED_AT_START` for `configured` and `selected`,
 * else `WHERE_IT_WENT_REASONS`' words. A source enabled at the start and never
 * loaded can still have been the base a pack's calls went through
 * (website #894): `SHOWN_ENABLED_AT_START_AS_BASE` then says so, read from
 * those calls' own spans (`enabledAtStartWords`). The record's own
 * `producerProfile` decides which words. A run has none yet, so its list
 * decides, by the rule its record will be declared by (`producerProfileOfRun`,
 * `../evidence/trace.ts`): `listedBy` on every entry.
 */
import { CIVIC_MANIFEST, RETIRED_PACKS, retiredPack } from '@typedstandards/civic-typed-router';
import routerPackage from '@typedstandards/civic-typed-router/package.json' with { type: 'json' };
import { sourceMap } from '../mcp/served-sources.ts';
import { readerSourceName } from '../sources/source-name.ts';
import { CHOOSER_REASONS, ECHO_LIMIT, SHOWN_ENABLED_AT_START, SHOWN_ENABLED_AT_START_AS_BASE, SHOWN_NOT_ENABLED_AT_START, SOURCE_CHOOSER_CARD, SOURCE_CHOOSER_CONSIDERED, SOURCE_CHOOSER_PACK, SOURCE_CHOOSER_TEXT, SOURCE_CHOOSER_V2, WHERE_IT_WENT_REASONS } from '../sources/copy.ts';
import { formatModelName } from '../models.ts';
import { offeredASearch, searchesOfSpans, searchRecordSentences, type SearchReading } from './search-words.ts';

// --- The model ---------------------------------------------------------------------------

/** A source asked for and not loaded, with why, in `WHERE_IT_WENT_REASONS`' words. */
export interface ChooserAsked {
  name: string;
  whyNotSent: string;
}

/** A loaded source the record names as a pack: the id its calls state, and this site's name for their base. */
export interface ChooserPack {
  packId: string;
  base: string;
}

export interface ChooserGroups {
  loaded: string[];
  askedNotLoaded: ChooserAsked[];
  neverAsked: string[];
  /** The loaded sources the record names as packs, by their name in `loaded`; absent when none. */
  packs?: Record<string, ChooserPack>;
}

/** A source the AI was shown and did not load, on a v2 record: why, and the recorded `listedBy`; each absent where the record gives none. */
export interface ChooserShown {
  name: string;
  why?: string;
  listedBy?: string;
}

/** A first step, as its span states it: the model it names, or that no span names one. */
export type ChooserSelector = { model: string | null };

/** What a v2 record states beyond v1's facts. */
export interface ChooserV2 {
  /** Absent where the load spans cannot be read, as v1's `groups`. */
  groups?: { loaded: string[]; packs?: Record<string, ChooserPack>; shownNotLoaded: ChooserShown[] };
  /** The cap the routing configuration states, when it is a number (`'25'`). */
  cap?: string;
  /** Whether the routing configuration states that the run offered a search. */
  offeredSearch: boolean;
  /** Where a first step narrowed the list: the model that made it. Absent where no narrowing step's words are given. */
  selector?: ChooserSelector;
  /** Where a first step ran and did not narrow the list (S7 W0): the model it was asked of. Absent otherwise. */
  notNarrowed?: ChooserSelector;
}

/** What an in-loop run says it considered (`composition.considered`), as the chooser line states it. */
export interface ChooserConsidered {
  inventory: string;
  version: string;
  total: number;
  listed: number;
  rule: string;
  ruleVersion: string;
}

export type SourceChooser =
  | {
      method: 'in-loop';
      router: string | null;
      version: string | null;
      definitionHash: string | null;
      groups?: ChooserGroups;
      considered?: ChooserConsidered;
      /** The run's `find_source` calls, in call order, as the trace states them (S3-B W2); absent when it has none. */
      searches?: SearchReading[];
      /** S6 B2-5: on a v2 record, or a run that will be one, its own facts, and the v2 bundle's words; v1's `groups` is then absent. */
      v2?: ChooserV2;
    }
  | { method: 'all-sources' }
  | { method: 'not-recorded' }
  | { method: 'unrecognized'; value: string };

/** A source as a run or a record states it was offered (`sourcesOffered`); `listedBy` on a v2 one. */
export interface ChooserOffered {
  sourceId: string;
  alias: string;
  reason: string;
  listedBy?: string;
}

/** One `load_source` contact: the alias it named and how it ended (`''` when none was recorded). */
export interface ChooserLoad {
  alias: string | undefined;
  outcome: string;
}

/**
 * A call span that states a pack id: the name the model called, the pack id, the source and alias it went to, and
 * whether it returned data (its span states no failure).
 */
export interface ChooserPackCall {
  toolName: string;
  packId: string;
  source: string | undefined;
  alias: string | undefined;
  returnedData: boolean;
}

// --- Shared readers ----------------------------------------------------------------------

/** Why a source the model requested was not loaded, by its last load's outcome, in the chooser line's own words. */
const LOAD_END_REASON: Readonly<Record<string, string>> = {
  declined: CHOOSER_REASONS.declined,
  'no-answer': CHOOSER_REASONS.noAnswer,
  unavailable: CHOOSER_REASONS.unavailable,
};

/**
 * The site's sentence for a source's stated reason, with no load to read (`WHERE_IT_WENT_REASONS`, §2), or `null` for a
 * reason with no words. "Where this question went" (`./where-it-went.ts`) reads it for the sources not reached, and a v2
 * record's second group for the sources shown and not loaded, except those enabled or not enabled when the run began
 * (`configured`, `selected`, `not-consented`), which have that group's own words (`shownReasonWords`, below).
 * `picked`: the run's sources were the reader's picks, the one case where `not-selected` has words (S3-B W1, S11). The
 * reason is compared, never passed on: it is the offered-reason, not a call's phrase (`reason-phrase-readers.test.ts`).
 */
export function statedReasonWords(source: { readonly reason: string }, picked: boolean): string | null {
  const R = WHERE_IT_WENT_REASONS;
  if (source.reason === 'selected' || source.reason === 'configured') return R.onNotUsed;
  if (source.reason === 'reader-off') return R.off;
  if (source.reason === 'not-consented') return R.notAsked;
  if (source.reason === 'not-configured') return R.notSetUp;
  if (source.reason === 'not-selected' && picked) return R.notPicked;
  return null;
}

/**
 * A source's reader name, by id; for an id the manifest lacks, a retired pack's name (router 0.12.0's `retiredPack`;
 * CKAN-2-WEB P1, G9: a record made under router 0.11.0 names Analyze Boston, `boston-ckan`), else the alias the record
 * names, else the id. An id the manifest lacks that the map in force holds reads as the file names it (S6 B3, F1).
 */
export function sourceReaderName(sourceId: string, alias: string | undefined): string {
  const entry = CIVIC_MANIFEST.find((e) => e.sourceId === sourceId) ?? sourceMap().source(sourceId);
  if (entry) return readerSourceName({ sourceId, displayName: entry.displayName });
  return retiredPack(sourceId)?.displayName ?? alias ?? sourceId;
}

/**
 * The reader name of the source a load's alias names (`readerSourceName`, by
 * the manifest entry with that alias), or nothing for an alias no source has,
 * which is text the model chose and is never repeated. The load step's label
 * reads it (R10 P1 fix round 1, H).
 *
 * An alias no manifest entry holds that a retired pack had (router 0.12.0's
 * `RETIRED_PACKS`; CKAN-2-WEB P1, W12) reads as that pack: under D7 = A no
 * source holds `boston` since 0.12.0, and a record that loaded it between
 * 0.11.0 and 0.12.0 loaded Analyze Boston. A record made before 0.11.0 that
 * loaded `boston` loaded Boston OpenContext, and its one record caller
 * (`adaptRecord`) gives it OpenContext's current alias first, from the
 * record's own rows (`withCurrentLoadAliases`).
 *
 * An alias the manifest lacks that the map in force holds reads as the file names its source (S6 B3, F1).
 */
export function loadAliasReaderName(alias: unknown): string | undefined {
  if (typeof alias !== 'string') return undefined;
  const entry = CIVIC_MANIFEST.find((e) => e.alias === alias) ?? sourceMap().sourceOfAlias(alias);
  if (entry) return readerSourceName({ sourceId: entry.sourceId, displayName: entry.displayName });
  return RETIRED_PACKS.find((pack) => pack.alias === alias)?.displayName;
}

/** A recorded value echoed to a reader, cut to `ECHO_LIMIT` characters, the last of them "…". */
export function echoCapped(value: string): string {
  return value.length > ECHO_LIMIT ? `${value.slice(0, ECHO_LIMIT - 1)}…` : value;
}

/** The id of the router component a record or a run states, or null when it states none. */
function routerOf(components: unknown): string | null {
  if (!Array.isArray(components)) return null;
  const entry = components.map(asRecord).find((c) => c?.id === routerPackage.name);
  return text(entry?.id) ?? null;
}

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;

const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/**
 * The selection call's span name (S6 B2, the seat's S4), kept here with the trace readers so a pure reader of a record
 * needs no model client to name it; `src/lib/mcp/source-selection.ts` writes it. Not `llm_inference`: a span of that
 * name is the record page's model row and an inference activity of the signed graph, tied to the run's model, prompt
 * and skill. The name is the published profile's (`civicaitools-v2`, `trace.selectionSpan`).
 */
export const SELECTION_SPAN_NAME = 'source_selection';

/**
 * The selection's rule id (S6 B2), kept here beside the span's name for the same reason; `source-selection.ts` writes it
 * into the record's `considered` and routing configuration. The published profile (`civicaitools-v2`) gives the rule its
 * words, at version `1`.
 */
export const SELECTION_RULE_ID = 'fast-model-selection';

/** The profile whose words this module gives beside v1's (hub ADR-0041). */
const V2_PROFILE = 'ai-assisted-analysis/civicaitools-v2';

/**
 * The step that narrowed a run's list, from its selection span: the model the span names (`gen_ai.request.model`) where
 * it says it selected (`selection.outcome: 'selected'`), or `null` for a span that names none and for no span at all.
 * `undefined` where the only spans say something else: that step narrowed nothing, and the bundle's sentences for a list
 * a model narrowed are not given for it.
 */
export function selectorOfSpans(spans: readonly unknown[]): ChooserSelector | undefined {
  const steps = spans.filter((span) => asRecord(span)?.name === SELECTION_SPAN_NAME).map(attributesOf);
  const selected = steps.find((attrs) => attrs.get('selection.outcome') === 'selected');
  if (selected === undefined && steps.length > 0) return undefined;
  return stepModel(selected);
}

/**
 * The step that ran and did not narrow the list, from a selection span that says so (`selection.outcome: 'failed'`);
 * `undefined` with no such span, or with one beside it that selected. A span that states no outcome, or another value,
 * is not read as either: the bundle gives no sentence for it (S7 W0).
 */
export function failedStepOfSpans(spans: readonly unknown[]): ChooserSelector | undefined {
  const steps = spans.filter((span) => asRecord(span)?.name === SELECTION_SPAN_NAME).map(attributesOf);
  if (steps.some((attrs) => attrs.get('selection.outcome') === 'selected')) return undefined;
  const failed = steps.find((attrs) => attrs.get('selection.outcome') === 'failed');
  return failed && stepModel(failed);
}

/** The model a selection span names, or `null`. */
function stepModel(attrs: Map<string, unknown> | undefined): ChooserSelector {
  const model = attrs?.get('gen_ai.request.model');
  return { model: typeof model === 'string' && model.length > 0 ? model : null };
}

/** The spans of an OTLP trace (`resourceSpans[].scopeSpans[].spans[]`), or null when it is not one. */
export function spansOfTrace(trace: unknown): unknown[] | null {
  const resourceSpans = asRecord(trace)?.resourceSpans;
  if (!Array.isArray(resourceSpans)) return null;
  const spans: unknown[] = [];
  for (const rs of resourceSpans) {
    const scopeSpans = asRecord(rs)?.scopeSpans;
    if (!Array.isArray(scopeSpans)) continue;
    for (const ss of scopeSpans) {
      const list = asRecord(ss)?.spans;
      if (Array.isArray(list)) spans.push(...list);
    }
  }
  return spans;
}

/** A span's attributes as plain values; anything not in the OTLP shape reads as nothing. */
export function attributesOf(span: unknown): Map<string, unknown> {
  const out = new Map<string, unknown>();
  const attributes = asRecord(span)?.attributes;
  if (!Array.isArray(attributes)) return out;
  for (const attr of attributes as unknown[]) {
    const a = asRecord(attr);
    const value = asRecord(a?.value);
    if (typeof a?.key !== 'string' || value === undefined) continue;
    out.set(a.key, value.stringValue ?? value.boolValue ?? value.intValue ?? value.doubleValue);
  }
  return out;
}

/**
 * A call that failed with one of these was never received (`base_changed`: a
 * pack's call the base check did not send, S2-B P3R; `refused_before_send`: a
 * request this site checked and did not send, website #756). The one set: "Where this
 * question went" (`./where-it-went.ts`) reads it for the sources a run
 * reached, and the pack credit below for the calls that were sent. It lives
 * here because this module reaches the browser and that one does not.
 */
export const NOT_RECEIVED: ReadonlySet<string> = new Set(['not_configured', 'not_offered', 'base_changed', 'refused_before_send']);

/** The alias a load's `tool.arguments` JSON names, or nothing. */
export function aliasOf(argumentsJson: string | undefined): string | undefined {
  if (argumentsJson === undefined) return undefined;
  try {
    return text(asRecord(JSON.parse(argumentsJson))?.alias);
  } catch {
    return undefined;
  }
}

/** The load contacts among a trace's spans, in order. */
function loadsOfSpans(spans: readonly unknown[]): ChooserLoad[] {
  const loads: ChooserLoad[] = [];
  for (const span of spans) {
    if (asRecord(span)?.name !== 'mcp_tool_call') continue;
    const attrs = attributesOf(span);
    if (attrs.get('tool.operation_type') !== 'load_source') continue;
    loads.push({ alias: aliasOf(text(attrs.get('tool.arguments'))), outcome: text(attrs.get('tool.load_outcome')) ?? '' });
  }
  return loads;
}

/**
 * Whether a call span's attributes state a pack id (`mcp.pack_id`) and the call was sent: the pack credit's one rule.
 * A load is not a call; a call refused before any request (`NOT_RECEIVED`) was not sent, so it credits no pack. A
 * record's "Data sources used" line reads the same rule (`../evidence/data-sources-line.ts`, CKAN-2-WEB P2).
 */
export function isSentPackCall(attrs: ReadonlyMap<string, unknown>): boolean {
  if (text(attrs.get('tool.name')) === undefined || text(attrs.get('mcp.pack_id')) === undefined || attrs.get('tool.operation_type') === 'load_source') return false;
  const failureKind = text(attrs.get('error.kind'));
  return !(failureKind !== undefined && NOT_RECEIVED.has(failureKind));
}

/** The call spans that state a pack id (`mcp.pack_id`) and were sent, in order. */
function packCallsOfSpans(spans: readonly unknown[]): ChooserPackCall[] {
  const calls: ChooserPackCall[] = [];
  for (const span of spans) {
    if (asRecord(span)?.name !== 'mcp_tool_call') continue;
    const attrs = attributesOf(span);
    if (!isSentPackCall(attrs)) continue;
    calls.push({
      toolName: attrs.get('tool.name') as string, packId: attrs.get('mcp.pack_id') as string, source: text(attrs.get('mcp.source')), alias: text(attrs.get('mcp.alias')),
      returnedData: attrs.get('error') !== true && attrs.get('error.kind') === undefined,
    });
  }
  return calls;
}

/** `composition.considered` (or `analysis.considered`) as the chooser reads it; anything not well formed is absent. */
function consideredOf(value: unknown): ChooserConsidered | undefined {
  const c = asRecord(value);
  const inventory = asRecord(c?.inventory);
  const id = text(inventory?.id);
  const version = text(inventory?.version);
  const rule = text(c?.rule);
  const ruleVersion = text(c?.ruleVersion);
  const count = (n: unknown) => (typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : undefined);
  const total = count(c?.total);
  const listed = count(c?.listed);
  if (id === undefined || version === undefined || rule === undefined || ruleVersion === undefined || total === undefined || listed === undefined) return undefined;
  return { inventory: id, version, total, listed, rule, ruleVersion };
}

function offeredList(value: unknown): ChooserOffered[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): ChooserOffered[] => {
    const e = asRecord(entry);
    return typeof e?.sourceId === 'string' && typeof e.alias === 'string' && typeof e.reason === 'string'
      ? [{ sourceId: e.sourceId, alias: e.alias, reason: e.reason, ...(typeof e.listedBy === 'string' ? { listedBy: e.listedBy } : {}) }]
      : [];
  });
}

/** Whether a run's list is one a v2 record is made from: `listedBy` on every entry (`producerProfileOfRun`'s rule). */
const isMarkedList = (offered: readonly ChooserOffered[]): boolean => offered.length > 0 && offered.every((source) => source.listedBy !== undefined);

function parseJson(value: string | undefined): unknown {
  if (value === undefined) return undefined;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

// --- The core ------------------------------------------------------------------------------

/** How each offered source's last load ended, by source id; a load that named no source of the set places nothing. */
function lastLoads(loads: readonly ChooserLoad[], offered: readonly ChooserOffered[]): Map<string, string> {
  const lastLoad = new Map<string, string>();
  for (const load of loads) {
    if (load.outcome === 'not-offered') continue;
    const source = offered.find((o) => o.alias === load.alias);
    if (source) lastLoad.set(source.sourceId, load.outcome);
  }
  return lastLoad;
}

/**
 * The pack calls that credit one offered source. S6 B1-4 (website #755): a call credits the source its pack id names
 * (`packSourceOfId`), so a pack's tool called by its bare upstream name, which the dispatch accepts, credits the pack as
 * an aliased call does. A call by the source's alias still credits it. A call that was not sent is not among `packCalls`.
 */
const creditedCalls = (source: ChooserOffered, packCalls: readonly ChooserPackCall[]): ChooserPackCall[] =>
  packCalls.filter((call) => call.toolName.startsWith(`${source.alias}__`) || packSourceOfId(call.packId) === source.sourceId);

/** The three groups, from the loads and the offered set; with the pack calls, the loaded sources the record names as packs. */
export function chooserGroups(loads: readonly ChooserLoad[], offered: readonly ChooserOffered[], packCalls: readonly ChooserPackCall[] = []): ChooserGroups {
  const lastLoad = lastLoads(loads, offered);
  const groups: ChooserGroups = { loaded: [], askedNotLoaded: [], neverAsked: [] };
  for (const source of offered) {
    const name = sourceReaderName(source.sourceId, source.alias);
    const outcome = lastLoad.get(source.sourceId);
    if (outcome === 'loaded') {
      groups.loaded.push(name);
      const pack = packOf(creditedCalls(source, packCalls));
      if (pack) groups.packs = { ...groups.packs, [name]: pack };
    }
    else if (outcome !== undefined && Object.hasOwn(LOAD_END_REASON, outcome)) groups.askedNotLoaded.push({ name, whyNotSent: LOAD_END_REASON[outcome] });
    // The directory set (`directorySet`, `routing-mode.ts`): On or Ask first, configured. Compared, never
    // passed on: `reason` here is the offered-reason, not a call's phrase (`reason-phrase-readers.test.ts`).
    else if (outcome === undefined && (source.reason === 'configured' || source.reason === 'selected' || source.reason === 'not-consented')) {
      groups.neverAsked.push(name);
    }
    // A load that recorded no outcome places nothing: whether it loaded is not stated.
  }
  return groups;
}

/**
 * A v2 record's words for a source shown and never loaded, by its stated reason. The reason is the source's state when
 * the run began: an answer about another source can have enabled, refused or asked about this one since, with no load
 * for the record to show it by. So the words say the start only, never "not asked" (S6 B2-5, fix round 1), and for a
 * source that was enabled, never that it still is (S6 B3, W4). `through`: the pack calls that went through it.
 */
const shownReasonWords = (source: ChooserOffered, picked: boolean, through: readonly ChooserPackCall[], loaded: readonly ChooserOffered[]): string | null => {
  if (source.reason === 'not-consented') return SHOWN_NOT_ENABLED_AT_START;
  if (source.reason === 'configured' || source.reason === 'selected') return enabledAtStartWords(through, loaded);
  return statedReasonWords(source, picked);
};

/**
 * The words for a source enabled at the start and never loaded, by the pack calls that went through its server (website
 * #894) and the sources whose last load is `loaded`. The words that say it was used name loaded sources, so they count
 * the loaded sources a call that returned data credits. Any other call claims neither contact nor its absence:
 *   - One that failed may or may not have been sent, `timeout` included: the client can shake hands again inside a pack's
 *     call, and a stall there ends as a timeout with no request made (`a-stalled-handshake-in-a-pack-call.test.ts`).
 *   - One of a pack that is not loaded at the end (loaded, then declined with its group when asked for again), or that
 *     credits no source of the list, was made by no loaded source, whether it answered or not.
 * A call this site did not send is not among `through`.
 */
function enabledAtStartWords(through: readonly ChooserPackCall[], loaded: readonly ChooserOffered[]): string {
  if (through.length === 0) return SHOWN_ENABLED_AT_START;
  const W = SHOWN_ENABLED_AT_START_AS_BASE;
  const answered = loaded.filter((source) => creditedCalls(source, through).some((call) => call.returnedData)).length;
  if (answered === 0) return W.notLoaded;
  return answered === 1 ? W.usedByOne : W.usedBySeveral;
}

/**
 * A v2 record's named groups (S6 B2-5): the loaded sources, as v1's, and every other source of its list, which holds
 * only what the AI was shown or loaded, each with its last load's reason or, with no load, its stated one.
 */
function v2Groups(loads: readonly ChooserLoad[], offered: readonly ChooserOffered[], packCalls: readonly ChooserPackCall[], picked: boolean): NonNullable<ChooserV2['groups']> {
  const { loaded, packs } = chooserGroups(loads, offered, packCalls);
  const lastLoad = lastLoads(loads, offered);
  const loadedSources = offered.filter((source) => lastLoad.get(source.sourceId) === 'loaded');
  const shownNotLoaded = offered.flatMap((source): ChooserShown[] => {
    const outcome = lastLoad.get(source.sourceId);
    // Loaded, or a load that recorded no known outcome: whether it loaded is not stated.
    if (outcome !== undefined && !Object.hasOwn(LOAD_END_REASON, outcome)) return [];
    const why = outcome !== undefined ? LOAD_END_REASON[outcome] : shownReasonWords(source, picked, packCalls.filter((call) => call.source === source.sourceId), loadedSources);
    return [{
      name: sourceReaderName(source.sourceId, source.alias),
      ...(why !== null ? { why } : {}),
      ...(source.listedBy !== undefined ? { listedBy: source.listedBy } : {}),
    }];
  });
  return { loaded, ...(packs ? { packs } : {}), shownNotLoaded };
}

/**
 * The pack a manifest id names (`mcp.pack_id`), by `sourceId`, or `undefined` for an id no pack has. A pack a router
 * release retired is read from the router's `retiredPack` (CKAN-2-WEB P1, W7): a record made while Analyze Boston was
 * offered names it by that pack's inventory id (`boston-ckan@` and its portal), which no manifest holds since router
 * 0.12.0. A pack the code list does not name is read from the map in force (S6 B3, F1): the loaded router's on the
 * server, the one the picker's answer serves in the browser.
 */
export function packSourceOfId(packId: string | undefined): string | undefined {
  if (packId === undefined) return undefined;
  return CIVIC_MANIFEST.find((entry) => entry.base !== undefined && entry.id === packId)?.sourceId
    ?? sourceMap().sources.find((source) => source.base !== undefined && source.id === packId)?.sourceId
    ?? retiredPack(packId)?.sourceId;
}

/** The pack one loaded source's calls name: exactly one pack id and base among them, else none. */
function packOf(calls: readonly ChooserPackCall[]): ChooserPack | undefined {
  const distinct = new Set(calls.map((call) => `${call.packId}\n${call.source ?? ''}`));
  const [call] = calls;
  if (distinct.size !== 1 || call.source === undefined) return undefined;
  return { packId: call.packId, base: sourceReaderName(call.source, call.alias) };
}

/** What the spans and the offered set state, read by both entry points; null where the spans cannot be read. */
interface ChooserContacts {
  loads: readonly ChooserLoad[];
  offered: readonly ChooserOffered[];
  packCalls?: readonly ChooserPackCall[];
  searches?: readonly SearchReading[];
  selector?: ChooserSelector;
  notNarrowed?: ChooserSelector;
}

/**
 * What a v2 record states beyond v1's facts. The narrowing step is read only where the rule is the selection's; the list
 * of a run whose step failed was chosen by another rule, so the step's own span is what says it.
 */
function v2Facts(contacts: ChooserContacts | null, stated: ChooserConsidered | undefined, routingConfiguration: unknown): ChooserV2 {
  const cap = text(asRecord(routingConfiguration)?.cap);
  const selector = stated?.rule === SELECTION_RULE_ID ? contacts?.selector : undefined;
  return {
    ...(contacts ? { groups: v2Groups(contacts.loads, contacts.offered, contacts.packCalls ?? [], stated?.rule === 'reader-picked') } : {}),
    ...(cap !== undefined && /^[1-9]\d*$/.test(cap) ? { cap } : {}),
    offeredSearch: offeredASearch(routingConfiguration),
    ...(selector !== undefined ? { selector } : {}),
    ...(contacts?.notNarrowed !== undefined ? { notNarrowed: contacts.notNarrowed } : {}),
  };
}

/**
 * The fact, from the record's `routing` value (absent: `undefined`), its
 * definition hash, and, when the loads are readable, the loads and the
 * offered set (with the pack calls, S2-B D3), and what the run considered.
 * `isV2`: the record declares `civicaitools-v2`, or the run's record will.
 */
export function sourceChooser(
  routing: unknown,
  definitionHash: unknown,
  contacts: ChooserContacts | null,
  components?: unknown,
  considered?: unknown,
  routingConfiguration?: unknown,
  isV2 = false,
): SourceChooser {
  if (routing === undefined) return { method: 'not-recorded' };
  const method = text(asRecord(routing)?.method);
  if (method === 'in-loop') {
    const stated = consideredOf(considered);
    return {
      method: 'in-loop',
      router: routerOf(components),
      version: text(asRecord(routing)?.version) ?? null,
      definitionHash: text(definitionHash) ?? null,
      ...(contacts && !isV2 ? { groups: chooserGroups(contacts.loads, contacts.offered, contacts.packCalls) } : {}),
      ...(stated ? { considered: stated } : {}),
      ...(contacts?.searches && contacts.searches.length > 0 ? { searches: [...contacts.searches] } : {}),
      ...(isV2 ? { v2: v2Facts(contacts, stated, routingConfiguration) } : {}),
    };
  }
  if (method === 'all-sources') return { method: 'all-sources' };
  return { method: 'unrecognized', value: method ?? JSON.stringify(routing) ?? String(routing) };
}

// --- Entry points --------------------------------------------------------------------------

/**
 * A run, from its trace (the comparison's `trace` event, the executed run's
 * `publish_inputs`): the root span's `analysis.routing`,
 * `analysis.definition_hash` and `analysis.sources_offered`
 * (`RUN_RECORD_ATTRIBUTE` and `IN_LOOP_RUN_RECORD_ATTRIBUTE` in
 * `src/lib/evidence/trace.ts`, named here as text: that module reads the
 * harness, which a client does not load), and the load spans. Null for
 * anything that is not a trace: the run's surfaces then show no chooser line
 * and no card, which is the state before the trace arrives (P-f).
 */
export function chooserFromTrace(trace: unknown): SourceChooser | null {
  const spans = spansOfTrace(trace);
  if (spans === null) return null;
  const root = spans.find((s) => asRecord(s) !== undefined && !asRecord(s)?.parentSpanId);
  const attrs = root ? attributesOf(root) : new Map<string, unknown>();
  const routing = parseJson(text(attrs.get('analysis.routing')));
  const offered = offeredList(parseJson(text(attrs.get('analysis.sources_offered'))));
  const components = parseJson(text(attrs.get('analysis.components')));
  const considered = parseJson(text(attrs.get('analysis.considered')));
  const routingConfiguration = parseJson(text(attrs.get('analysis.routing_configuration')));
  return sourceChooser(routing, attrs.get('analysis.definition_hash'), contactsOf(spans, offered), components, considered, routingConfiguration, isMarkedList(offered));
}

/** The facts both entry points read from a run's spans, with its offered set. */
const contactsOf = (spans: readonly unknown[], offered: readonly ChooserOffered[]): ChooserContacts => ({
  loads: loadsOfSpans(spans), offered, packCalls: packCallsOfSpans(spans), searches: searchesOfSpans(spans),
  selector: selectorOfSpans(spans), notNarrowed: failedStepOfSpans(spans),
});

/**
 * A record, from its composition (`routing`, `definitionHash`,
 * `sourcesOffered`) and its trace's load spans. The root span's
 * `analysis.routing` is not read: the record's own field decides.
 */
export function chooserFromPackage(pkg: unknown): SourceChooser {
  const record = asRecord(pkg);
  const composition = asRecord(asRecord(record?.extensions)?.['org.civicaitools.composition']);
  const spans = spansOfTrace(record?.trace);
  const routing = composition && Object.hasOwn(composition, 'routing') ? composition.routing : undefined;
  return sourceChooser(
    routing,
    composition?.definitionHash,
    spans === null ? null : contactsOf(spans, offeredList(composition?.sourcesOffered)),
    composition?.components,
    composition?.considered,
    composition?.routingConfiguration,
    record?.producerProfile === V2_PROFILE,
  );
}

// --- The words -------------------------------------------------------------------------------

const names = (list: readonly string[]) => (list.length > 0 ? list.join(SOURCE_CHOOSER_TEXT.separator) : SOURCE_CHOOSER_TEXT.none);

/** A run of a line's text; `code` marks the one part set in code style, a pack's id (the seat's 6779017419). */
export interface ChooserPart {
  text: string;
  code?: true;
}

/**
 * One line of the chooser, and the lines under it (the sources requested and not loaded, one each). `parts`, when
 * present, is `text` in runs, one of them in code style (a pack's id, whole); `kind: 'definition'` is R5's sentence,
 * which follows the groups as a paragraph of its own, not as a group.
 */
export interface ChooserLine {
  text: string;
  items?: string[];
  parts?: ChooserPart[];
  kind?: 'definition';
}

/**
 * The considered sentences: the count and the inventory, then the rule's words, or the rule named as recorded. "Was
 * first shown" when a search returned a source (bundle revision 5, `:106`; S3-B W2): such a search may have added
 * sources after the first list, and `listed` does not count them.
 */
function consideredSentences(c: ChooserConsidered, searches: readonly SearchReading[] = []): string {
  const W = SOURCE_CHOOSER_CONSIDERED;
  const rule = Object.hasOwn(W.rules, c.rule) && Object.hasOwn(W.rules[c.rule], c.ruleVersion)
    ? W.rules[c.rule][c.ruleVersion]
    : W.unknownRule(echoCapped(c.rule), echoCapped(c.ruleVersion));
  return `${(returnedASource(searches) ? W.firstShown : W.shown)(c.listed, c.total, c.inventory, c.version)} ${rule}`;
}

/** Whether a search returned a source: it may have added sources after the first list, which `listed` does not count. */
const returnedASource = (searches: readonly SearchReading[]): boolean => searches.some((s) => s.outcome === 'searched' && (s.hits ?? []).length > 0);

/**
 * The same sentences on a v2 record: the v2 bundle's words for the rule `fast-model-selection`, whose second sentence is
 * given only where the run offered a search, and for a rule this site has no words for ("cannot describe").
 */
function consideredSentencesV2(c: ChooserConsidered, v2: ChooserV2, searches: readonly SearchReading[] = []): string {
  const W = SOURCE_CHOOSER_CONSIDERED;
  const V = SOURCE_CHOOSER_V2;
  const count = (returnedASource(searches) ? W.firstShown : W.shown)(c.listed, c.total, c.inventory, c.version);
  if (c.rule === SELECTION_RULE_ID && c.ruleVersion === '1') return `${count} ${V.narrowed}${v2.offeredSearch ? ` ${V.narrowedSearch}` : ''}`;
  if (Object.hasOwn(W.rules, c.rule) && Object.hasOwn(W.rules[c.rule], c.ruleVersion)) return `${count} ${W.rules[c.rule][c.ruleVersion]}`;
  return `${count} ${V.unknownRule(echoCapped(c.rule), echoCapped(c.ruleVersion))}`;
}

/** One line of a v2 record's second group: the source, its reason, and what listed it, each where the record states it. */
function shownItem(source: ChooserShown): string {
  const V = SOURCE_CHOOSER_V2;
  const words = source.why === undefined ? [] : [source.why];
  if (source.listedBy !== undefined) {
    words.push(V.listedBy(Object.hasOwn(V.listedByPhrases, source.listedBy) ? V.listedByPhrases[source.listedBy] : V.unknownListedBy(echoCapped(source.listedBy))));
  }
  return words.length === 0 ? source.name : `${source.name}${SOURCE_CHOOSER_TEXT.reasonSeparator}${words.join(' ')}`;
}

/**
 * A v2 record's third group: how many of the inventory's sources the first list did not hold, then what chose that list.
 * Counts that do not subtract (more listed than the inventory holds) read as not recorded.
 */
function notShownText(c: ChooserConsidered | undefined, v2: ChooserV2, searches: readonly SearchReading[] = []): string {
  const V = SOURCE_CHOOSER_V2;
  if (c === undefined || c.listed > c.total) return V.notShownUnrecorded;
  const phrase = Object.hasOwn(V.rulePhrases, c.rule) && Object.hasOwn(V.rulePhrases[c.rule], c.ruleVersion)
    ? V.rulePhrases[c.rule][c.ruleVersion](v2.cap ?? null)
    : V.unknownRulePhrase(echoCapped(c.rule), echoCapped(c.ruleVersion));
  const count = c.total - c.listed;
  const head = count === 0 ? V.notShownNone : (returnedASource(searches) ? V.notShownAtFirst : V.notShown)(count, c.total, c.inventory, c.version);
  return `${head} ${V.firstListBy(phrase)}`;
}

/** The Loaded line: each name, a pack's with the clause and its id as a code part. */
function loadedLine(g: Pick<ChooserGroups, 'loaded' | 'packs'>): ChooserLine {
  const T = SOURCE_CHOOSER_TEXT;
  if (g.packs === undefined) return { text: `${T.loaded}${names(g.loaded)}.` };
  const P = SOURCE_CHOOSER_PACK;
  const parts: ChooserPart[] = [];
  let plain: string = T.loaded;
  g.loaded.forEach((name, i) => {
    if (i > 0) plain += T.separator;
    const pack = Object.hasOwn(g.packs!, name) ? g.packs![name] : undefined;
    if (!pack) {
      plain += name;
      return;
    }
    parts.push({ text: `${plain}${name}${P.open}` }, { text: pack.packId, code: true });
    plain = `${P.using}${pack.base}${P.close}`;
  });
  parts.push({ text: `${plain}.` });
  return { text: parts.map((p) => p.text).join(''), parts };
}

/** The chooser line: its first sentence, then, in-loop, one line per group. */
export function chooserLines(chooser: SourceChooser): ChooserLine[] {
  const T = SOURCE_CHOOSER_TEXT;
  switch (chooser.method) {
    case 'not-recorded':
      return [{ text: T.notRecorded }];
    case 'all-sources':
      return [{ text: T.allSources }];
    case 'unrecognized':
      return [{ text: T.unrecognized(echoCapped(chooser.value)) }];
    case 'in-loop': {
      const { v2 } = chooser;
      const considered = chooser.considered && (v2 ? consideredSentencesV2(chooser.considered, v2, chooser.searches) : consideredSentences(chooser.considered, chooser.searches));
      const first: ChooserLine = { text: considered ? `${T.inLoop} ${considered}` : T.inLoop };
      // Each `find_source` call's words, after the considered sentences and before the groups (bundle :88; S3-B W2).
      const searchLines: ChooserLine[] = (chooser.searches ?? []).map((reading) => ({ text: searchRecordSentences(reading) }));
      if (v2) {
        // A count from `considered`, which the loads do not change: given where the spans cannot be read too.
        const notShown: ChooserLine = { text: notShownText(chooser.considered, v2, chooser.searches) };
        if (!v2.groups) return [first, ...searchLines, notShown];
        const { loaded, packs, shownNotLoaded } = v2.groups;
        const head = SOURCE_CHOOSER_V2.shownNotLoaded;
        const shown: ChooserLine = shownNotLoaded.length > 0
          ? { text: head.trimEnd(), items: shownNotLoaded.map(shownItem) }
          : { text: `${head}${T.none}.` };
        const lines: ChooserLine[] = [first, ...searchLines, loadedLine({ loaded, packs }), shown, notShown];
        return packs === undefined ? lines : [...lines, { text: SOURCE_CHOOSER_PACK.definition, kind: 'definition' }];
      }
      const g = chooser.groups;
      if (!g) return [first, ...searchLines];
      // One line per source requested and not loaded, so two reasons never run together.
      const asked: ChooserLine = g.askedNotLoaded.length > 0
        ? { text: T.askedNotLoaded.trimEnd(), items: g.askedNotLoaded.map((a) => `${a.name}${T.reasonSeparator}${a.whyNotSent}`) }
        : { text: `${T.askedNotLoaded}${T.none}.` };
      const lines: ChooserLine[] = [first, ...searchLines, loadedLine(g), asked, { text: `${T.neverAsked}${names(g.neverAsked)}.` }];
      // R5: once, after the groups, only when a pack clause shows.
      return g.packs === undefined ? lines : [...lines, { text: SOURCE_CHOOSER_PACK.definition, kind: 'definition' }];
    }
  }
}

/** The card, and in-loop the hash's small print, as "Model + environment" items. */
export function chooserCardItems(chooser: SourceChooser): Array<{ label: string; value: string; mono?: boolean }> {
  const C = SOURCE_CHOOSER_CARD;
  switch (chooser.method) {
    case 'not-recorded':
      return [{ label: C.label, value: C.notRecorded }];
    case 'all-sources':
      return [{ label: C.label, value: C.allSources }];
    case 'unrecognized':
      return [{ label: C.label, value: C.unrecognized(echoCapped(chooser.value)) }];
    case 'in-loop':
      return [
        {
          label: C.label,
          // S6 B2-5: a v2 record whose list a first step narrowed names that step's model, or says it is not named.
          value: chooser.v2?.selector
            ? C.narrowed(chooser.v2.selector.model === null ? null : formatModelName(chooser.v2.selector.model), chooser.router, chooser.version)
            : C.inLoop(chooser.router, chooser.version),
        },
        ...(chooser.definitionHash ? [{ label: C.definitionLabel, value: chooser.definitionHash.slice(0, 12), mono: true }] : []),
      ];
  }
}

/** Whether a run holds a portal: a value, and not the retired `__all__` (the form's "All portals" sends `''`). */
export function runHoldsPortal(portal: string | null | undefined): portal is string {
  return typeof portal === 'string' && portal.length > 0 && portal !== '__all__';
}
