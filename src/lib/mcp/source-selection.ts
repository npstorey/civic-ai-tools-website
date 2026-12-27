/**
 * The selection step (S6 B2, npstorey/civic-ai-tools#346): above `SELECTION_CAP` listed sources, an Auto run on a
 * model the rule is on for takes a fast model's selection as its list, capped at 25, with `find_source` behind it.
 *
 * WHICH MODEL SELECTS (`SELECTOR_BY_MODEL`). Haiku 5.5 selects for Haiku 5.5 and MiMo-V2.6-Flash for MiMo-V2.6-Flash
 * (B0a = C, as GA3 rules). Sonnet 5.5 and Opus 5.5 are selected by Haiku 5.5 (GR2-2, S6 B3): the selection call goes
 * out under Haiku 5.5's own identity from this instance's catalog, and its span names Haiku 5.5. WHERE THE RULE IS OFF:
 * any model the map does not name, and any whose selector this instance's catalog does not serve; their Auto list is
 * the directory set whole, as before.
 *
 * At 25 or fewer listed sources nothing changes: rule `directory-set`, no selection, no search (B2-2).
 */

import { declaredModelIdentity, modelIdentity, modelRequestParameters, type ModelIdentity } from '../model-catalog.ts';
import { getModelCatalog } from '../model-resolver.ts';
import { getGenAiSystem, getModelClient } from '../model-client.ts';
import type { TraceBuilder } from '../evidence/trace.ts';
import { loadedInventory } from './inventory.ts';
import { SELECTION_RULE_ID, SELECTION_SPAN_NAME } from '../flows/source-chooser.ts';
import { DIRECTORY_SET_RULE, READER_PICKED_RULE, type DirectoryEntry, type RoutingRule } from './routing-mode.ts';
import { SELECTION_CAP, SELECTOR_BY_MODEL } from './selection-switch.ts';

/** The cap, the per-model switch and the models it is on for: defined in a leaf module the pages read too. */
export { SELECTION_CAP, SELECTOR_BY_MODEL, selectionRuleModels } from './selection-switch.ts';

/**
 * The rule a selection lists by: `fast-model-selection`, version `1`, as the published profile (`civicaitools-v2`) names
 * it. The pinned router and harness accept a rule other than `directory-set` (B2-0).
 */
export const SELECTION_RULE: Readonly<RoutingRule> = Object.freeze({ id: SELECTION_RULE_ID, version: '1' });

/** The selection call's span name (the seat's S4), defined beside the trace readers that read it back. */
export { SELECTION_SPAN_NAME };

/**
 * The selection call's instructions, the first text of its system message; one line per source follows, `- <alias>:
 * <description>`, from the manifest's own text. Nothing else is sent but the question.
 */
export const SELECTION_INSTRUCTIONS =
  'You choose the data sources a question needs. Below is a list of data sources, one per line, each as its alias, a colon and what it holds. ' +
  'Reply with the aliases of the sources most likely to hold data that answers the question, most likely first, one alias per line, ' +
  'exactly as listed, and nothing else.';

/** What a selector is asked: the question, the directory set it chooses from, and the cap. */
export interface SelectorInput {
  model: ModelIdentity;
  question: string;
  directory: readonly DirectoryEntry[];
  cap: number;
}

/** What a selector answers: the aliases it chose, and the tokens its call used where the endpoint reported them. */
export interface SelectorAnswer {
  aliases: readonly string[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

export type SourceSelector = (input: SelectorInput) => Promise<SelectorAnswer>;

/**
 * What a selection that listed reports for a running answer's first step row (S6 B2, W507): the model that made it, by
 * its declared id, the list's length, the length of the candidate list it was given (`candidateListLength`), and how
 * long it took. That `total` is not the record's `considered.total`, which is the inventory file's entry count
 * (`inventoryEntryCount`, `routing-mode.ts`; S6 B3 leg D).
 */
export interface NarrowedReport {
  selector: string;
  listed: number;
  total: number;
  durationMs: number;
}

/**
 * What a selection that listed nothing reports for the same row (S7 W0): the model that was asked, by its declared id,
 * and how long it took. The request failed, or its answer named no source of the directory.
 */
export interface NotNarrowedReport {
  selector: string;
  narrowed: false;
  durationMs: number;
}

/** The list a run starts from, the rule that chose it, and the cap the routing configuration states. */
export interface ListedSet {
  listed: readonly DirectoryEntry[];
  rule: Readonly<RoutingRule>;
  cap: string;
  /** Under the selection's rule only: what the step row reports. */
  narrowed?: NarrowedReport;
}

export interface ListedSetInput {
  /** The answering model. */
  model: ModelIdentity;
  /** The reader's question, as the run sends it. */
  question: string;
  /** The directory set (`directorySet`): the searchable set, and the list when no rule shortens it. */
  directory: readonly DirectoryEntry[];
  /** The run's trace, and the span the selection's span is a child of. */
  trace?: { builder: TraceBuilder; parentSpanId: string };
  /** For tests: the selector. Defaults to the model call (`modelSelector`). */
  selector?: SourceSelector;
  /** For tests: the per-model switch. Defaults to `SELECTOR_BY_MODEL`. */
  selectorMap?: Readonly<Record<string, string | null>>;
}

/**
 * W507's `total`: the length of the candidate list a selection call is given, measured at that call (S6 B3 second fix
 * leg, the seat's 7869439142 item 1; kept by leg D, 7870298121 item 2): 99 with every source configured, 98 with
 * `CKAN_MCP_URL` unset, one fewer per source stored Off under the enforced gate (`directorySet` leaves them out). It is
 * the length `selection.from` states. It is not the record's `considered.total` (`inventoryEntryCount`,
 * `routing-mode.ts`), which counts the inventory file and reads nothing from this list (item 3).
 */
export function candidateListLength(candidates: readonly DirectoryEntry[]): number {
  return candidates.length;
}

/** The directory set whole, under `directory-set`: today's list, and every run's the rule does not shorten. */
const wholeDirectory = (directory: readonly DirectoryEntry[]): ListedSet => ({ listed: directory, rule: DIRECTORY_SET_RULE, cap: 'none' });

/**
 * The model that selects for `model`, or `undefined` where the map does not name it or names no selector. A model that
 * selects for itself (B0a = C) selects by the run's own identity: wire name, request settings and all. A mapped
 * selector (GR2-2: Haiku 5.5 for Sonnet 5.5 and Opus 5.5) selects by its OWN identity, read from this instance's
 * catalog, never the answering model's; where the catalog does not serve it, the rule is off for that run rather than
 * a call sent to a model this instance does not declare.
 */
export function selectorModelFor(
  model: ModelIdentity,
  map: Readonly<Record<string, string | null>> = SELECTOR_BY_MODEL,
): ModelIdentity | undefined {
  const selector = Object.hasOwn(map, model.declared) ? map[model.declared] : null;
  if (!selector) return undefined;
  if (selector === model.declared) return model;
  let catalog;
  try {
    catalog = getModelCatalog();
  } catch {
    return undefined;
  }
  const entry = catalog.find((candidate) => declaredModelIdentity(candidate) === selector);
  return entry ? modelIdentity(entry) : undefined;
}

/**
 * The list an Auto in-loop run starts from (S6 B2, B2-1 and B2-2):
 *   - 25 or fewer sources in the directory set, or a model the rule is off for: the directory set whole, under
 *     `directory-set`, with no selection call and no span, as before;
 *   - otherwise one selection call by the model `selectorModelFor` names (`SELECTION_SPAN_NAME` on the trace, its
 *     `gen_ai.request.model` the selector's declared id), whose answer is kept to
 *     the directory's own aliases, cut to the first 25 it ranked, and listed in manifest order under `SELECTION_RULE`
 *     with cap `'25'`. The directory set stays the run's searchable set, so `find_source` is offered behind it.
 * A selection that fails, or names no source of the directory, lists the directory set whole under `directory-set`:
 * the run is then stated as what it was, and its span says the selection failed.
 */
export async function listedSetFor(input: ListedSetInput): Promise<ListedSet> {
  return (await selectionFor(input)).set;
}

/** `listedSetFor`'s list, and, where a selection ran and listed nothing, what the step row reports of it. */
async function selectionFor(input: ListedSetInput): Promise<{ set: ListedSet; notNarrowed?: NotNarrowedReport }> {
  const { directory } = input;
  const selector = selectorModelFor(input.model, input.selectorMap);
  if (directory.length <= SELECTION_CAP || selector === undefined) return { set: wholeDirectory(directory) };
  const select = input.selector ?? modelSelector;
  const startedAt = Date.now();
  const spanId = input.trace?.builder.startSpan(SELECTION_SPAN_NAME, input.trace.parentSpanId, {
    'gen_ai.system': getGenAiSystem(),
    'gen_ai.request.model': selector.declared,
    'selection.from': directory.length,
    'selection.cap': SELECTION_CAP,
  });
  let answer: SelectorAnswer | undefined;
  try {
    answer = await select({ model: selector, question: input.question, directory, cap: SELECTION_CAP });
  } catch {
    answer = undefined;
  }
  const chosen = answer === undefined ? [] : chosenAliases(answer.aliases, directory, SELECTION_CAP);
  const listed = directory.filter((entry) => chosen.includes(entry.alias));
  if (spanId !== undefined) {
    input.trace!.builder.endSpan(spanId, {
      ...tokenAttributes(answer?.usage),
      'selection.outcome': listed.length > 0 ? 'selected' : 'failed',
      'selection.listed': listed.length,
    });
  }
  const durationMs = Date.now() - startedAt;
  if (listed.length === 0) return { set: wholeDirectory(directory), notNarrowed: { selector: selector.declared, narrowed: false, durationMs } };
  // W507's total is the list this call gave the selector, the length `selection.from` states too; not the record's total.
  const narrowed: NarrowedReport = { selector: selector.declared, listed: listed.length, total: candidateListLength(directory), durationMs };
  return { set: { listed, rule: SELECTION_RULE, cap: String(SELECTION_CAP), narrowed } };
}

/**
 * What `createInLoopRouting` is given, for the three run routes alike: a picked run lists its surviving picks whole
 * under `reader-picked`, as before (S3-B W1, B9); an Auto run lists what `listedSetFor` lists. The directory set stays
 * the searchable set either way. `narrowed` or `notNarrowed` is there where a selection was asked for, by its outcome.
 */
export async function inLoopListing(input: ListedSetInput & { picked: boolean }): Promise<{
  directory: readonly DirectoryEntry[];
  searchable: readonly DirectoryEntry[];
  rule: RoutingRule;
  cap: string;
  narrowed?: NarrowedReport;
  notNarrowed?: NotNarrowedReport;
}> {
  const { set, notNarrowed }: { set: ListedSet; notNarrowed?: NotNarrowedReport } = input.picked
    ? { set: { listed: input.directory, rule: READER_PICKED_RULE, cap: 'none' } }
    : await selectionFor(input);
  return {
    directory: set.listed, searchable: input.directory, rule: set.rule, cap: set.cap,
    ...(set.narrowed ? { narrowed: set.narrowed } : {}),
    ...(notNarrowed ? { notNarrowed } : {}),
  };
}

/** The aliases a selector named that the directory lists, each once, in the order it ranked them, cut to `cap`. */
export function chosenAliases(named: readonly string[], directory: readonly DirectoryEntry[], cap: number): string[] {
  const known = new Set(directory.map((entry) => entry.alias));
  const chosen: string[] = [];
  for (const alias of named) {
    if (chosen.length >= cap) break;
    if (known.has(alias) && !chosen.includes(alias)) chosen.push(alias);
  }
  return chosen;
}

/** The token counts the endpoint reported, as the loop's spans state them; nothing for a count not reported (#312). */
function tokenAttributes(usage: SelectorAnswer['usage']): Record<string, number> {
  const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
  const prompt = count(usage?.prompt_tokens);
  const completion = count(usage?.completion_tokens);
  return {
    ...(prompt !== undefined ? { 'gen_ai.response.prompt_tokens': prompt } : {}),
    ...(completion !== undefined ? { 'gen_ai.response.completion_tokens': completion } : {}),
  };
}

/** The selection call's system message: the instructions, the cap, then one line per source of the directory. */
export function selectionPrompt(directory: readonly DirectoryEntry[], cap: number): string {
  const manifest = loadedInventory().router.manifest;
  const lines = directory.map((entry) => {
    const description = manifest.find((candidate) => candidate.sourceId === entry.sourceId)?.description ?? '';
    return `- ${entry.alias}: ${description.replace(/\s+/g, ' ').trim()}`;
  });
  return `${SELECTION_INSTRUCTIONS} Name at most ${cap}.\n\n${lines.join('\n')}`;
}

/** The token limit of the selection call: room for 25 aliases, and for a reasoning model's reasoning (#548). */
const SELECTION_TOKEN_LIMIT = 2000;

/**
 * The selection call: one completion, no `tools`, no loop, so it is not loop-class; it is on
 * `model-call-registry.test.ts`'s `ALLOWED_MODEL_CALLERS` for that reason. It sends the instructions, the directory's
 * aliases and descriptions, and the question, to the selecting model (`selectorModelFor`), by that model's own identity:
 * its wire name and its request settings.
 */
export const modelSelector: SourceSelector = async ({ model, question, directory, cap }) => {
  const response = await getModelClient().chat.completions.create({
    model: model.endpointModel,
    messages: [
      { role: 'system', content: selectionPrompt(directory, cap) },
      { role: 'user', content: question },
    ],
    ...modelRequestParameters(model.requestSettings, SELECTION_TOKEN_LIMIT),
  });
  const content = response.choices[0]?.message?.content ?? '';
  return {
    aliases: content.match(/[A-Za-z0-9_]+/g) ?? [],
    ...(response.usage ? { usage: { prompt_tokens: response.usage.prompt_tokens, completion_tokens: response.usage.completion_tokens } } : {}),
  };
};
