/**
 * The first step's switch (S6 B2, npstorey/civic-ai-tools#346): the cap and the per-model map, with nothing heavier than
 * the catalog behind them, so the privacy page and the Learn page can state the step without loading the run's routing
 * (`source-selection.ts` re-exports all three and is the module a run reads them through).
 */

import { declaredModelIdentity, type CatalogEntry } from '../model-catalog.ts';
import type { SelectionRuleModel } from '../sources/copy.ts';

/** The most sources a selection lists (`cap: '25'` in the routing configuration). */
export const SELECTION_CAP = 25;

/**
 * The per-model switch: a model the rule is on for, by its declared id, to the model that selects for it; `null` where
 * the rule is off. A model not named here is off. Haiku 5.5 and MiMo-V2.6-Flash select for themselves (B0a = C); Sonnet
 * 5.5 and Opus 5.5 are selected by Haiku 5.5 (GR2-2, S6 B3; it replaced GA3 D5 = B, under which the rule was off for
 * both).
 */
export const SELECTOR_BY_MODEL: Readonly<Record<string, string | null>> = Object.freeze({
  'anthropic/claude-haiku-5.5': 'anthropic/claude-haiku-5.5',
  'xiaomi/mimo-v2.6-flash': 'xiaomi/mimo-v2.6-flash',
  'anthropic/claude-sonnet-5.5': 'anthropic/claude-haiku-5.5',
  'anthropic/claude-opus-5.5': 'anthropic/claude-haiku-5.5',
});

/**
 * The models the rule is on for, in the catalog's order, each with the name of the model that selects for it and whether
 * it is a Claude model: what the privacy and Learn pages' sentences on the first step are built from (W509, W510).
 */
export function selectionRuleModels(
  catalog: readonly CatalogEntry[],
  map: Readonly<Record<string, string | null>> = SELECTOR_BY_MODEL,
): SelectionRuleModel[] {
  const nameOf = (id: string) => catalog.find((entry) => declaredModelIdentity(entry) === id)?.name ?? id;
  return catalog.flatMap((entry) => {
    const declared = declaredModelIdentity(entry);
    const selector = Object.hasOwn(map, declared) ? map[declared] : null;
    return selector ? [{ name: entry.name, selector: nameOf(selector), claude: entry.provider === 'Anthropic' }] : [];
  });
}
