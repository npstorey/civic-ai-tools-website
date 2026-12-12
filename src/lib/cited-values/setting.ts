/**
 * The cited-values setting (CV2a, website #837; D3 = accepted): `SITE_CITED_VALUES`, `on` or `off` as
 * `SITE_OUTPUT_FORMAT` reads (trimmed, any case), unset meaning off and any other value off. Read at run time only, by
 * the routes that run the loop, once per request. CV3b (contract Q2): the root layout (`CitedValuesSetting`) and the
 * record page also read it, for the citation block's words alone ("Analysis citation" on, the base's "Citation" off); the
 * prerendered home page follows the value `next build` saw. No page's marks or list read it: a record's cited values are
 * drawn from its bytes whatever it reads.
 *
 * Off, a run offers no citing step, composes no guidance, numbers no row and writes nothing into the answer: every byte
 * it sends and every record it makes is the base's (`cited-values-setting-off-driven.test.ts`).
 */

/** The setting's name. */
export const CITED_VALUES_SETTING = 'SITE_CITED_VALUES';

type Env = Record<string, string | undefined>;

/** `SITE_CITED_VALUES` is `on` (trimmed, any case). Unset, `off` and anything else read off. */
export function citedValuesSettingOn(env: Env = process.env): boolean {
  return (env[CITED_VALUES_SETTING] ?? '').trim().toLowerCase() === 'on';
}
