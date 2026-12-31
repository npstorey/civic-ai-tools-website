'use client';

/**
 * The publish control of a run, one for both session types (npstorey/civic-ai-tools#399): the button that opens the
 * surface's publish dialog, or this instance's way to sign in, and under it one line: what is published, or what a
 * signed-out reader does first.
 */

import type { CSSProperties } from 'react';
import { useSession, signIn } from 'next-auth/react';
import { useHostLinks } from '@/components/HostLinksProvider';
import { useSignInOptions } from '@/components/SignInOptionsProvider';
import { usePublishingOffered } from '@/components/PublishingOfferedProvider';
import { resolveSignInAffordance } from '@/lib/auth-provider-options';
import { carrySourceOnClick } from '@/lib/sign-in-intent';

/** One look for the button and for the links that take its place, so none is a copied style object. */
const BUTTON: CSSProperties = {
  background: 'none',
  border: '1px solid var(--accent)',
  borderRadius: '4px',
  padding: '4px 10px',
  fontSize: '12px',
  color: 'var(--accent)',
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  gap: '4px',
  fontWeight: 500,
  transition: 'background-color 0.15s',
};
const HOVER = {
  onMouseOver: (e: React.MouseEvent<HTMLElement>) => { e.currentTarget.style.backgroundColor = 'rgba(var(--accent-rgb), 0.06)'; },
  onMouseOut: (e: React.MouseEvent<HTMLElement>) => { e.currentTarget.style.backgroundColor = 'transparent'; },
};

function PlusIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      <path d="M8 2a.75.75 0 0 1 .75.75v4.5h4.5a.75.75 0 0 1 0 1.5h-4.5v4.5a.75.75 0 0 1-1.5 0v-4.5h-4.5a.75.75 0 0 1 0-1.5h4.5v-4.5A.75.75 0 0 1 8 2Z" />
    </svg>
  );
}

interface PublishControlProps {
  /** What this session type publishes, shown to a reader who can publish. */
  note: string;
  /** Opens the surface's publish dialog. */
  onPublish: () => void;
}

export default function PublishControl({ note, onPublish }: PublishControlProps) {
  const { data: session } = useSession();
  // P4c: null when no host topology is configured; the signed-out control then signs in on this host.
  const { signInHref } = useHostLinks();
  // #229 P1: the signed-out, in-place branch starts the provider this instance configured, not a hardcoded one (Q63).
  const affordance = resolveSignInAffordance(useSignInOptions());
  const signedIn = Boolean(session?.user);
  // #550: where the page does not offer publishing (`/ask` with no signing key), signing in is not offered for it either.
  const publishingOffered = usePublishingOffered();

  // Split topology (P4c): publishing needs a session, and a session cannot be started from this host: the OAuth state
  // cookie would be written here while the session belongs to the app host. So the control is a link to the app surface's
  // sign-in panel. With no topology and more than one provider, a single button cannot offer a choice, so it links to the
  // panel that can.
  const signInLink = signInHref !== null ? signInHref : affordance.kind === 'panel' ? affordance.href : null;
  // Nothing configured: no way in, so no control (#193), and no line telling a reader to use one.
  if (!signedIn && signInLink === null && affordance.kind === 'none') return null;
  if (!signedIn && !publishingOffered) return null;

  return (
    // `contents`: the control and its line lay out in the row the surface draws.
    <div data-control="publish" style={{ display: 'contents' }}>
      {!signedIn && signInLink !== null ? (
        <a href={signInLink} onClick={carrySourceOnClick} style={{ ...BUTTON, textDecoration: 'none' }} {...HOVER}>
          <PlusIcon />
          Sign in to publish
        </a>
      ) : (
        <button
          onClick={() => {
            // NextAuth v4 has no redirect:false for OAuth providers, so this is a full redirect: the reader signs in, then
            // asks again, as the line below says.
            if (!signedIn && affordance.kind === 'provider') signIn(affordance.option.id);
            else onPublish();
          }}
          style={BUTTON}
          {...HOVER}
        >
          <PlusIcon />
          {signedIn ? 'Publish' : 'Sign in to publish'}
        </button>
      )}
      <span style={{ flexBasis: '100%', fontSize: '12px', color: 'var(--text-muted)' }}>
        {signedIn ? note : 'Sign in first, then re-run your query.'}
      </span>
    </div>
  );
}
