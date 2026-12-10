/**
 * The cited-values setting (CV2a, website #837; D3 = accepted): `SITE_CITED_VALUES`, `on` or `off` as
 * `SITE_OUTPUT_FORMAT` reads (trimmed, any case), unset meaning off and any other value off. Read at run time only, by
 * the routes that run the loop, once per request: no page reads it and no build step bakes it in.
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
