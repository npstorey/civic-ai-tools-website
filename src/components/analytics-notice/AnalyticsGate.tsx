'use client';

/**
 * The analytics tag, held to the reader's answer (S4 W2d, npstorey/civic-ai-tools#335; NA-2 B, criterion N6).
 *
 * Rendered by the root layout on every page in place of the tag it rendered before. It renders `AnalyticsTags` only
 * after hydration, once this browser's memory is read (`useAnalyticsMemory`), and only when `tagRendersFor` says so:
 *   - telling (Plausible, which sets no cookie): on every page, as before, until the reader turns analytics off; from
 *     then no tag on a page that loads, and the already-loaded script sends nothing (its `transformRequest`);
 *   - asking (Google Analytics, which sets a cookie): only once the reader has allowed it, so a page loaded before that
 *     contacts none of Google's hosts.
 * The site's Content-Security-Policy sets no `script-src` or `connect-src`, so a tag added after hydration runs under it
 * as built (measured at W2d's G0, `security-headers.ts`).
 */
import { AnalyticsTags } from '@/lib/analytics';
import { tagRendersFor } from '@/lib/analytics-notice';
import { useAnalyticsMemory } from './analytics-memory-store';
import { useAnalyticsSite } from './AnalyticsSiteProvider';

export default function AnalyticsGate() {
  const site = useAnalyticsSite();
  const memory = useAnalyticsMemory(site?.service ?? null);
  if (site === null || memory === undefined) return null;
  if (!tagRendersFor(site.form, memory)) return null;
  return <AnalyticsTags config={{ service: site.service, id: site.id }} />;
}
