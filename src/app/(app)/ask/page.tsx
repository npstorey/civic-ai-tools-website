import type { Metadata } from 'next';
import { getServerSession } from '@/lib/server-session';
import { buildProviders } from '@/lib/auth-providers';
import { toSignInOptions } from '@/lib/auth-provider-options';
import {
  SIGN_IN_INTENT_PARAM,
  askCallbackUrl,
  asksForSignInPanel,
  readSignInIntent,
  shouldAutoSignIn,
} from '@/lib/sign-in-intent';
import QuerySurface from '@/components/shared/QuerySurface';
import SourceLanding from '@/components/SourceLanding';
import { PublishingOfferedProvider } from '@/components/PublishingOfferedProvider';
import { isSigningConfigured } from '@/lib/evidence/unsigned-tier';
import AskSignInPanel from './AskSignInPanel';
import { askSignedOutInForce, hidesComparison } from '@/lib/site-gate';
import { pageTitle } from '@/lib/brand-config';
import { hasPublishedEvidence } from '@/lib/db/creator-evidence';

/**
 * `/ask` — the query surface in signed-in configuration (app front-door
 * v0.1.0, P4). The app surface's front door: `APP_HOST`'s `/` redirects
 * here, and `src/lib/host-routing.ts` classifies the path as app-private,
 * so it serves on the app host, 404s on the marketing host, and — with no
 * host topology configured — serves anywhere, like every other route.
 *
 * THE SAME SURFACE, NOT A SECOND ONE. The form, both streaming modes, and
 * everything they produce come from `QuerySurface`, the component P1
 * extracted from the apex demo. This page contributes framing and
 * configuration only. What differs from the apex mount is what
 * configuration means here:
 *
 *   - APP-TIER LIMITS, with nothing wired for them. `selectLimit()` (P2)
 *     already applies the app tier to an authenticated request on a gated
 *     instance, server-side, from the session — no host or surface hint
 *     travels from this page, and none should. The quota the form's
 *     rate-limit line shows after the first query is whatever the server
 *     selected, so on a gated instance it reads the app tier here already.
 *   - PUBLISH AFFORDANCES, likewise already present: publishing is offered
 *     by `McpResponseDisplay` on a completed, tool-grounded result to a
 *     visitor with a session. Every visitor who reaches the surface below
 *     has one.
 *   - NO MARKETING FRAMING. No positioning band and no "go set it up locally"
 *     call to action (the shared component's footnote is gone, UX-2 P3b-1).
 *   - ANSWER-FIRST, ONE MODEL CALL (s6 P2, #229; Q62 G0).
 *     `presentation="answer-first"` makes the with-data answer primary and
 *     demotes the side-by-side comparison to an expand option; demoted
 *     standard runs pass `mcpOnly` so only the with-data arm executes. The
 *     visitor restores the comparison per session — via the demoted element
 *     or the harness menu's Compare item — and restored runs execute both arms
 *     exactly as the apex always has. An instance can leave the comparison
 *     out (`SITE_HIDE_COMPARISON`, #550): then neither is offered here.
 *   - NOTEBOOK BY DEFAULT (same decision set). `defaultMode="notebook"`
 *     starts the form in executed-sandbox mode; an explicit mode choice is
 *     session-sticky and wins over the default. The apex default mode is
 *     untouched.
 *
 * SIGNED OUT RENDERS A PROMPT, NOT A REDIRECT — see AskSignInPanel for why
 * a redirect here would close a loop. This is not the access gate either:
 * the gate is at sign-in (`SIGN_IN_ALLOWLIST`), and an off-list account
 * never gets a session to arrive with.
 *
 * SIGNED OUT WITH THE FORM (#550). An instance shown before it is open to
 * everyone can ask for one username and password in front of the whole site,
 * and offer this form to a reader who has passed it
 * (`askSignedOutInForce`: `SITE_ASK_SIGNED_OUT=on` while that password
 * works). Such a reader gets the surface below in the shape the home page
 * gives a signed-out one (`advancedOptions="hidden-signed-out"`): standard
 * runs, and sign-in offered beside the choices that need it. An address that
 * asks for sign-in still renders the prompt: `?signin=1` from a link, or
 * `?signin=panel` from the server's own redirects (`signInPageHref`).
 *
 * WITH NO SIGNING KEY, NOTHING HERE SAYS AN ANSWER CAN BE PUBLISHED (#550).
 * `isSigningConfigured()` is read at each request, for the description, the
 * prompt, the framing and the "Getting started" note below, and handed to
 * the surface's publish control and first-time line by
 * `PublishingOfferedProvider`. This page only: the home page mounts the same
 * surface without it. With a key every word is as it was.
 *
 * THE PROMPT'S BUTTONS ARE DERIVED HERE, ON THE SERVER (P4b). This page
 * asks `buildProviders()` what the instance actually configured and narrows
 * the configs — which carry client secrets and callbacks, and can never
 * cross to the client — to serializable `{id, name}` options. Two reasons
 * it is a server derivation and not a client fetch of
 * `/api/auth/providers`: there is no loading flash and no failure path in
 * which the visitor is left with no way to sign in. And two reasons the
 * options carry the provider ID at all: `signIn(id)` goes straight to that
 * provider's authorize flow, where `signIn()` unnamed would land on
 * `authOptions.pages.signIn` (`/`) and be redirected back here by the proxy
 * — a silent sign-in loop, which is exactly what Gate C found; and naming
 * no provider in this file keeps an OIDC-only instance rendering its own
 * provider's label rather than a hardcoded one (#193).
 *
 * SIGN-IN INTENT IS READ HERE, NOT IN THE CLIENT (P4d). A visitor who
 * clicked "sign in" on another host arrives with `?signin=1`; when the
 * instance offers exactly one provider, the panel starts that provider's
 * flow rather than asking for a second, identical click. The parameter is
 * read from `searchParams` in this server component and handed down as a
 * decided boolean — `useSearchParams()` in the panel would need a Suspense
 * boundary and would put a routing concern inside a presentational
 * component. The gate itself (`shouldAutoSignIn`) is pure and tested; every
 * case it refuses falls back to rendering the ordinary panel.
 */

export const dynamic = 'force-dynamic';

/**
 * Read per request, as the page is: with no signing key the answer cannot be
 * published as a signed analysis, so the page does not say it can (#550).
 */
export function generateMetadata(): Metadata {
  return {
    title: pageTitle('Ask'),
    description: isSigningConfigured()
      ? 'Ask a question about public data and publish the answer as a signed analysis, as a package anyone can verify.'
      : 'Ask a question about public data and get an answer built from live sources.',
  };
}

interface AskPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AskPage({ searchParams }: AskPageProps) {
  const session = await getServerSession();
  const signedOut = !session?.user;
  const params = await searchParams;
  const signInParam = params[SIGN_IN_INTENT_PARAM];
  const publishingOffered = isSigningConfigured();

  if (signedOut && (asksForSignInPanel(signInParam) || !askSignedOutInForce(process.env))) {
    const options = toSignInOptions(buildProviders());
    const autoSignIn = shouldAutoSignIn({
      hasIntent: readSignInIntent(signInParam),
      signedOut,
      optionCount: options.length,
    });

    return (
      <div style={{ maxWidth: '520px', margin: '0 auto', padding: '48px 24px 64px' }}>
        <h1 style={{ fontSize: '24px', fontWeight: 700, marginBottom: '8px' }}>
          Ask a question
        </h1>
        <p
          style={{
            fontSize: '14px',
            color: 'var(--text-muted)',
            marginBottom: '24px',
            lineHeight: 1.5,
          }}
        >
          {publishingOffered
            ? 'This is the signed-in workspace: ask a question in plain language, get an answer built from live public data, and publish it as a signed analysis anyone can verify independently.'
            : 'This is the signed-in workspace: ask a question in plain language and get an answer built from live public data.'}
        </p>
        {/* #790 item 2: a sign-in started at `?source=<id>` returns to it, so the signed-in page lands at that source. */}
        <AskSignInPanel options={options} autoSignIn={autoSignIn} callbackUrl={askCallbackUrl(params.source)} publishingOffered={publishingOffered} />
      </div>
    );
  }

  // FIRST-RUN ORIENTATION (#239 — Q63's first-run half, decided at the #229
  // G0). Keyed on the dashboard's evidence-records-by-creator data path
  // (src/lib/db/creator-evidence.ts), narrowed to an existence probe: the
  // block renders until the user's FIRST publish and then never again. The
  // record itself is the state — no cookie, no dismissal flag, no client
  // fetch; it is a server derivation like everything else on this page.
  // Failure closes to today's render: a session missing its account key or a
  // database error renders the surface exactly as it rendered before this
  // block existed, because a read-only orientation aid is never worth
  // failing — or slowing the recovery of — the page over. The block is about
  // publishing, so with no signing key it is not shown and not looked up.
  let showFirstRunOrientation = false;
  if (publishingOffered && session?.user?.id) {
    try {
      showFirstRunOrientation = !(await hasPublishedEvidence(session.user.id));
    } catch {
      // Degrade to no block (today's bytes), deliberately silently.
    }
  }

  return (
    <PublishingOfferedProvider value={publishingOffered}>
    {/* "Ask with this source" lands here, with `?source=` (UX-2 P6 + P10, item 7). */}
    <SourceLanding />
    {/* The h1 handed to the surface apart from the lede and the note, which give way at the first send (UX-2 P3b-1
        leg H, A1 = A); the note returns on the next visit, until the first publish. */}
    <QuerySurface
      presentation="answer-first"
      comparisonHidden={hidesComparison(process.env)}
      defaultMode="notebook"
      advancedOptions={signedOut ? 'hidden-signed-out' : 'always'}
      heading={<h1 style={{ fontSize: '28px', fontWeight: 700, marginBottom: '8px' }}>Ask a question</h1>}
      framingStyle={{ marginBottom: '24px' }}
    >
      <p
        style={{
          fontSize: '15px',
          lineHeight: '160%',
          color: 'var(--text-secondary)',
          maxWidth: '650px',
        }}
      >
        {publishingOffered
          ? 'Ask in plain language. The answer is built from live public data, and you can publish it as a signed analysis anyone can verify independently.'
          : 'Ask in plain language. The answer is built from live public data.'}
      </p>
      {showFirstRunOrientation && (
        <div
          style={{
            marginTop: '16px',
            padding: '12px 16px',
            border: '1px solid var(--border-color)',
            borderRadius: '6px',
            backgroundColor: 'var(--card-background)',
            fontSize: '14px',
            lineHeight: 1.6,
            color: 'var(--text-secondary)',
            maxWidth: '650px',
          }}
        >
          <strong style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
            Getting started.
          </strong>{' '}
          Ask a question below and the answer is assembled from live public
          data, with every query it ran shown alongside the result. When an
          answer is worth keeping, publish it. Publishing creates a signed
          analysis: a permanent record of the answer and how it was produced,
          which anyone can verify independently. It is listed on your
          dashboard.
        </div>
      )}
    </QuerySurface>
    </PublishingOfferedProvider>
  );
}
