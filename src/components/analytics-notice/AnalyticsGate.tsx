'use client';

/**
 * The analytics tag, held to the reader's answer (S4 W2d, npstorey/civic-ai-tools#335; NA-2 B, criterion N6).
 *
 * Rendered by the root layout on every page in place of the tag it rendered before. It renders `AnalyticsTags` only
 * after hydration, once this browser's memory is read (`useAnalyticsMemory`), and only when `tagRendersFor` says so:
 *   - asking (every service since S4 W4, K1 = B): only once the reader has allowed it, so a page loaded before that
 *     contacts none of the service's hosts; after a Don't allow, no tag on a page that loads, and Plausible's
 *     already-loaded script sends nothing (its `transformRequest`);
 *   - telling (kept, taken by no service): on every page until the reader turns analytics off.
 * The site's Content-Security-Policy sets no `script-src` or `connect-src`, so a tag added after hydration runs under it
 * as built (measured at W2d's G0, `security-headers.ts`).
 *
 * It also holds the page's one subscriber to a change of answer (`watchAnalyticsAnswer`, S4): a "Don't allow" holds in
 * every open tab, so the stop and Google's switch run wherever the stored answer changes, another tab's write included.
 */
import { useEffect } from 'react';
import { AnalyticsTags } from '@/lib/analytics';
import { tagRendersFor } from '@/lib/analytics-notice';
import { useAnalyticsMemory, watchAnalyticsAnswer } from './analytics-memory-store';
import { useAnalyticsSite } from './AnalyticsSiteProvider';

export default function AnalyticsGate() {
  const site = useAnalyticsSite();
  const memory = useAnalyticsMemory(site);
  useEffect(() => (site === null ? undefined : watchAnalyticsAnswer(site)), [site]);
  if (site === null || memory === undefined) return null;
  if (!tagRendersFor(site.form, memory)) return null;
  return <AnalyticsTags config={{ service: site.service, id: site.id }} />;
}
