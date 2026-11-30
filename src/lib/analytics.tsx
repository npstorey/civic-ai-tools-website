/**
 * Page analytics: which service's tag the root layout renders, if any (#516 P2).
 *
 * TWO VARIABLES, BOTH READ AT BUILD. `NEXT_PUBLIC_ANALYTICS_SERVICE` names the
 * service and `NEXT_PUBLIC_ANALYTICS_ID` the instance's id with it. Neither
 * set: no tag, so no reader's browser is asked to contact any analytics
 * service. The caller (`src/app/layout.tsx`) reads each name literally, so
 * `next build` inlines the values; nothing here reads the environment.
 *
 * THE RULE (#516 G0-2, ruled (A)):
 *   - If either new name is non-empty, the new pair alone decides.
 *   - Otherwise a non-empty `NEXT_PUBLIC_GA_MEASUREMENT_ID`, the prior-era
 *     variable, means `google-analytics` with that id, so an instance that set
 *     it keeps its tag across this change with nothing to edit.
 *   - Empty counts as absent for all three names: a build argument that is not
 *     passed can arrive as an empty string. Whitespace alone is empty, as in
 *     the preflight's presence test.
 *   - An unknown service, or one of the pair without the other, renders
 *     nothing. The preflight names the problem (`allowedValues` on the service
 *     row, and the pair as an all-or-nothing group); this module does not log,
 *     because it runs at build and on every render.
 *
 * WHY NOT `priorEraName`. That preflight field is a one-to-one rename whose
 * resolver lets a defined-but-empty canonical name win
 * (`resolveEnvName`, scripts/preflight-env.mjs). Here an empty new name must
 * fall through to the old id, and the old id maps to a PAIR, not to one name.
 *
 * WHAT EACH ID HOLDS.
 *   - `google-analytics`: the GA4 measurement id (`G-…`), the value the
 *     prior-era variable held.
 *   - `plausible`: the per-site script key the vendor's site settings show
 *     (`pa-` followed by a 21-character id), which names the script file. Not
 *     the site's domain: only the vendor's older script took that.
 *
 * WHO RENDERS IT (S4 W2d, npstorey/civic-ai-tools#335). Not the root layout's server tree any more: the tag gate
 * (`src/components/analytics-notice/AnalyticsGate.tsx`) renders `AnalyticsTags` after hydration, once it has read the
 * reader's answer in this browser. Plausible's tag renders unless the reader turned analytics off; Google Analytics'
 * only after the reader allowed it (NA-2 B; criterion N6).
 *
 * WHAT EACH SERVICE RENDERS.
 *   - `google-analytics`: the two scripts the root layout carried before this
 *     module existed, byte for byte, whitespace included.
 *   - `plausible`: the vendor's own snippet, read 2026-10-17 from the
 *     installation instructions in the vendor's open-source repository
 *     (plausible/analytics, `lib/plausible_web/live/installation/instructions.ex`
 *     at 2e385f14): an `async` script from `https://plausible.io/js/<id>.js`
 *     and a two-line initializer. Rendered through `next/script`, as the
 *     library the vendor's Next.js page points to renders it.
 *
 * A NEW SERVICE is a value in ANALYTICS_SERVICES, a branch in AnalyticsTags,
 * the same value in the preflight row's `allowedValues`, and a paragraph in
 * docs/deploy.md's Analytics section; `src/lib/analytics.test.ts` fails on a
 * missing one of the last three. A value with no branch renders nothing,
 * never another service's tag.
 */
import Script from 'next/script';
// The decision moved to a module of its own, unchanged, so next.config.ts can
// load it (the site's security headers read it). Re-exported here as before.
import type { AnalyticsConfig } from './analytics-config.ts';
export { ANALYTICS_SERVICES, resolveAnalytics } from './analytics-config.ts';
export type { AnalyticsService, AnalyticsEnv, AnalyticsConfig } from './analytics-config.ts';

/**
 * The vendor's two-line initializer, with one option (S4 W2d, NA-2 B): `transformRequest`, which the vendor's script
 * calls before every event and drops the event when it returns `null`. It returns `null` while the reader has turned
 * analytics off in this browser (`__civicaitoolsAnalyticsOff`, set by the notice's memory store), so from that moment
 * the script sends nothing more; the tag gate then renders no tag on later pages.
 */
const PLAUSIBLE_INIT =
  'window.plausible=window.plausible||function(){(plausible.q=plausible.q||[]).push(arguments)},plausible.init=plausible.init||function(i){plausible.o=i||{}};\n' +
  'plausible.init({transformRequest:function(p){return window.__civicaitoolsAnalyticsOff&&window.__civicaitoolsAnalyticsOff()?null:p}})';

export function AnalyticsTags({ config }: { config: AnalyticsConfig | null }) {
  if (config === null) return null;
  if (config.service === 'plausible') {
    return (
      <>
        <Script async src={`https://plausible.io/js/${config.id}.js`} strategy="afterInteractive" />
        <Script id="plausible-init" strategy="afterInteractive">
          {PLAUSIBLE_INIT}
        </Script>
      </>
    );
  }
  if (config.service === 'google-analytics') {
    const GA_MEASUREMENT_ID = config.id;
    return (
      <>
        <Script
          src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
          strategy="afterInteractive"
        />
        <Script id="ga4-init" strategy="afterInteractive">
          {`
              window.dataLayer = window.dataLayer || [];
              function gtag(){dataLayer.push(arguments);}
              gtag('js', new Date());
              gtag('config', '${GA_MEASUREMENT_ID}');
            `}
        </Script>
      </>
    );
  }
  return null;
}
