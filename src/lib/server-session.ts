// The one place this application reads a reader's session on the server.
//
// In production next-auth refuses to run with no secret: `getServerSession`
// throws, so every page and route that asked who is signed in failed, on an
// instance whose operator has not set sign-in up yet. With no secret no session
// can exist, so the answer is "signed out", and the caller refuses or serves
// the reader exactly as it does any other signed-out one. Nothing else is
// caught: with a secret set, next-auth's answer and next-auth's errors pass
// through unchanged. Outside production next-auth runs without a secret, and it
// is asked there too.
//
// `server-session.test.ts` holds every caller to this module.

import { getServerSession as readNextAuthSession } from 'next-auth';
import { authOptions } from '@/lib/auth';

/**
 * next-auth's own lookup, operator for operator (`next-auth/next/index.js`), then its own emptiness check
 * (`core/lib/assert.js`). `??` passes over an unset place only: an empty `NEXTAUTH_SECRET` is taken as the secret, hides
 * `AUTH_SECRET`, and is then refused. Reading it any other way would answer null where next-auth works, or throw where
 * this is meant to answer null.
 */
function hasSignInSecret(): boolean {
  return Boolean(authOptions?.secret ?? process.env.NEXTAUTH_SECRET ?? process.env.AUTH_SECRET);
}

/** On `globalThis`, because the server bundles this module more than once and the line is once per process. */
const LOGGED = Symbol.for('civic-ai-tools.server-session.no-secret-logged');

function logNoSecretOnce(): void {
  const store = globalThis as unknown as Record<symbol, boolean | undefined>;
  if (store[LOGGED]) return;
  store[LOGGED] = true;
  console.warn(
    '[server-session] NEXTAUTH_SECRET is not set, so sign-in is unavailable and every reader is answered as signed out. Set it and restart the server to turn sign-in on.',
  );
}

/** The signed-in reader's session, or null when nobody is signed in or no sign-in secret is set. */
export async function getServerSession() {
  if (process.env.NODE_ENV === 'production' && !hasSignInSecret()) {
    logNoSecretOnce();
    return null;
  }
  return readNextAuthSession(authOptions);
}
