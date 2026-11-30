/**
 * The Settings overlay's tabs, and the tab an address's `?tab=` asks for (S4 W2d; NE-2's link target, as drawn).
 *
 * A module with no `'use client'` directive, so the server page (`src/app/(app)/settings/page.tsx`) can call
 * `tabFromQuery` as well as the client mount (`InterceptedSettings.tsx`). Exported from the client module
 * `SettingsOverlay.tsx`, it was a client reference on the server, and calling it there threw: `/settings` answered 500
 * on a direct load (fix round 1; `src/app/server-calls-client-export.test.ts` guards the class).
 */

export type SettingsTab = 'data-sources' | 'analytics' | 'about';

/** The tab an address's `tab` asks for: `analytics`, or nothing. */
export function tabFromQuery(value: string | string[] | null | undefined): SettingsTab | undefined {
  return value === 'analytics' ? 'analytics' : undefined;
}
