'use client';

/**
 * The site's analytics, as the root layout read it on the server (`analyticsSiteFor`, from the statement in force),
 * for the client surfaces that need it: the notice, the tag gate and Settings' Analytics tab (S4 W2d). `null`: no
 * analytics configured, so no notice, no tab and no tag.
 */
import { createContext, useContext, type ReactNode } from 'react';
import type { AnalyticsSite } from '@/lib/analytics-notice';

const AnalyticsSiteContext = createContext<AnalyticsSite | null>(null);

export function AnalyticsSiteProvider({ value, children }: { value: AnalyticsSite | null; children: ReactNode }) {
  return <AnalyticsSiteContext.Provider value={value}>{children}</AnalyticsSiteContext.Provider>;
}

export function useAnalyticsSite(): AnalyticsSite | null {
  return useContext(AnalyticsSiteContext);
}
