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
 *
 * A model is listed only where `selectorModelFor` (`source-selection.ts`) would return a selector with `catalog` as the
 * instance's: the map names one, and it is the model itself or an entry of `catalog`. A mapped selector the catalog does
 * not serve turns the rule off for that model's runs (no selection call is sent), so the pages do not state a step for
 * it (B3's cold read F3, the seat's 7871234922). The selector is named by its catalog entry, never its raw id.
 */
export function selectionRuleModels(
  catalog: readonly CatalogEntry[],
  map: Readonly<Record<string, string | null>> = SELECTOR_BY_MODEL,
): SelectionRuleModel[] {
  return catalog.flatMap((entry) => {
    const declared = declaredModelIdentity(entry);
    const selector = Object.hasOwn(map, declared) ? map[declared] : null;
    if (!selector) return [];
    const selectorEntry = selector === declared ? entry : catalog.find((candidate) => declaredModelIdentity(candidate) === selector);
    return selectorEntry ? [{ name: entry.name, selector: selectorEntry.name, claude: entry.provider === 'Anthropic' }] : [];
  });
}
