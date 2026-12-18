/**
 * The selection step (S6 B2, npstorey/civic-ai-tools#346): above `SELECTION_CAP` listed sources, an Auto run on a
 * model the rule is on for takes a fast model's selection as its list, capped at 25, with `find_source` behind it.
 *
 * WHICH MODEL SELECTS (B0a = C, as GA3 rules): the answering model, for its own questions. Haiku 5.5 selects for
 * Haiku 5.5, MiMo-V2.6-Flash for MiMo-V2.6-Flash. WHERE THE RULE IS OFF (GA3 D5 = B): Sonnet 5.5 and Opus 5.5, whose
 * Auto list is the directory set whole, as before; and any model this map does not name.
 *
 * At 25 or fewer listed sources nothing changes: rule `directory-set`, no selection, no search (B2-2).
 */

import type { ModelIdentity } from '../model-catalog.ts';
import type { TraceBuilder } from '../evidence/trace.ts';
import { DIRECTORY_SET_RULE, type DirectoryEntry, type RoutingRule } from './routing-mode.ts';

/** The most sources a selection lists (`cap: '25'` in the routing configuration). */
export const SELECTION_CAP = 25;

/**
 * The rule a selection lists by. INTERIM: its id is this site's until A4-1 names it in the hub's bundle; the pinned
 * router and harness accept a rule other than `directory-set` (B2-0).
 */
export const SELECTION_RULE: Readonly<RoutingRule> = Object.freeze({ id: 'fast-model-selection', version: '1' });

/**
 * The selection call's span name (the seat's S4). Not `llm_inference`: a span of that name is the record page's model
 * row and an inference activity of the signed graph, tied to the run's model, prompt and skill. INTERIM until A4-1
 * names the span's kind.
 */
export const SELECTION_SPAN_NAME = 'source_selection';

/**
 * The per-model switch (B0a = C; GA3 D5 = B): a model the rule is on for, by its declared id, to the model that selects
 * for it; `null` where the rule is off. A model not named here is off.
 */
export const SELECTOR_BY_MODEL: Readonly<Record<string, string | null>> = Object.freeze({
  'anthropic/claude-haiku-5.5': 'anthropic/claude-haiku-5.5',
  'xiaomi/mimo-v2.6-flash': 'xiaomi/mimo-v2.6-flash',
  'anthropic/claude-sonnet-5.5': null,
  'anthropic/claude-opus-5.5': null,
});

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

/** The list a run starts from, the rule that chose it, and the cap the routing configuration states. */
export interface ListedSet {
  listed: readonly DirectoryEntry[];
  rule: Readonly<RoutingRule>;
  cap: string;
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
}

/** The list an Auto in-loop run starts from. */
export async function listedSetFor(input: ListedSetInput): Promise<ListedSet> {
  return { listed: input.directory, rule: DIRECTORY_SET_RULE, cap: 'none' };
}
