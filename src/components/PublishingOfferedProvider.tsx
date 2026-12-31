'use client';

import { createContext, useContext, type ReactNode } from 'react';

/**
 * Whether the page tells a reader that an answer can be published (#550).
 *
 * An instance with no signing key cannot sign a published answer. `/ask` reads
 * that on the server, at each request (`isSigningConfigured`), and hands it
 * down here to the two places props do not reach: the publish control of a
 * finished answer, which then offers a signed-out reader no sign-in, and the
 * line under the box after a first answer, which then does not say to publish.
 * A signed-in reader's publish control does not read it.
 *
 * A context for `HostLinksProvider`'s reason: the control is six components
 * below the page, and shared with surfaces that say what they said. The default
 * is true, so every surface that does not mount this is unchanged.
 */
const PublishingOfferedContext = createContext(true);

export function PublishingOfferedProvider({ value, children }: { value: boolean; children: ReactNode }) {
  return <PublishingOfferedContext.Provider value={value}>{children}</PublishingOfferedContext.Provider>;
}

export function usePublishingOffered(): boolean {
  return useContext(PublishingOfferedContext);
}
