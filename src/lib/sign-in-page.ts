// Where the server sends a reader who has to sign in first (#550).
//
// Two redirects use it: next-auth's sign-in page (`authOptions.pages.signIn`), which is also where a sign-in that
// failed at the provider returns, and `/dashboard` with no session. Both go to `/`, which the app host sends to
// `/ask`, whose signed-out render is the sign-in panel.
//
// Where the signed-out render is the question form instead (`askSignedOutInForce`), both name the panel. They name it
// with `panel` and not `1`: `1` starts the only provider without a click, and after a failed sign-in that provider
// would be started again, and fail again, with nothing on the page to stop it.
//
// Server only: `site-gate.ts` reads `node:crypto`, so nothing a client component imports may import this file.
import { SIGN_IN_INTENT_PARAM, SIGN_IN_PANEL_VALUE } from './sign-in-intent.ts';
import { resolveAskHref } from './host-routing.ts';
import { askSignedOutInForce } from './site-gate.ts';

export function signInPageHref(env: Record<string, string | undefined>): string {
  if (!askSignedOutInForce(env)) return '/';
  return `${resolveAskHref(env)}?${SIGN_IN_INTENT_PARAM}=${SIGN_IN_PANEL_VALUE}`;
}
