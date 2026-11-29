import type { Metadata } from 'next';
import SettingsOverlay from '@/components/settings/SettingsOverlay';
import { tabFromQuery } from '@/components/settings/settings-tab';

/**
 * `/settings` on a direct load or a reload (UX-2 P4b): the Settings overlay
 * over the site's frame, with no other page beneath it. A client-side
 * navigation to `/settings` from any page is intercepted instead
 * (`src/app/@modal/(.)settings/page.tsx`) and opens the same overlay over that
 * page. Dual-served (`host-routing.ts`, S1).
 *
 * `?tab=analytics` opens it on the Analytics tab (S4 W2d; NE-2's link target, as
 * drawn), rendered on that tab from the server. Reading the query makes this
 * page dynamic. `tabFromQuery` comes from a module with no `'use client'`:
 * this page runs on the server, where a client module's function cannot be
 * called (`src/app/server-calls-client-export.test.ts`).
 */
export const metadata: Metadata = { title: 'Settings' };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const initialTab = tabFromQuery((await searchParams).tab);
  return <SettingsOverlay mount="page" {...(initialTab ? { initialTab } : {})} />;
}
