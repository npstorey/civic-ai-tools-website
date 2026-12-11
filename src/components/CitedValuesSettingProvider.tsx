'use client';

import { createContext, useContext, type ReactNode } from 'react';

/**
 * Carries the cited-values setting (`SITE_CITED_VALUES`, resolved on the server by `citedValuesSettingOn()`) to the
 * client surfaces that word the citation block (CV3b, Sprint CV-1, website #837; contract Q2, W2_heading = A): with the
 * setting on, every answer's citation reads "Analysis citation", cited or not.
 *
 * The way `OutputFormatProvider` carries `SITE_OUTPUT_FORMAT`, and for its reason: the run surfaces render deep in a
 * client tree whose home-page mount has no server ancestor to thread a prop from. The home page is prerendered, so it
 * follows the value `next build` saw; a page rendered per request follows the running server's.
 *
 * MOUNTED ONLY WITH THE SETTING ON (`CitedValuesSetting`, the server component the root layout renders). With the
 * setting off nothing is mounted, so every page's tree, and every byte the server sends, is the base's. Outside the
 * provider it reads `false`.
 */
const CitedValuesSettingContext = createContext<boolean>(false);

export function CitedValuesSettingProvider({ children }: { children: ReactNode }) {
  return <CitedValuesSettingContext.Provider value={true}>{children}</CitedValuesSettingContext.Provider>;
}

/** The cited-values setting is on. `false` outside the provider (the setting off). */
export function useCitedValuesSetting(): boolean {
  return useContext(CitedValuesSettingContext);
}
