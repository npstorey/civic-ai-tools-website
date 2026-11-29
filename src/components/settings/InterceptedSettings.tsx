'use client';

import { Suspense } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import SettingsOverlay from './SettingsOverlay';
import { tabFromQuery } from './settings-tab';
import { SETTINGS_HREF } from '@/lib/sources/copy';

/**
 * The overlay as the root `@modal` slot's `(.)settings` renders it (UX-2 P4b).
 * A slot keeps the page it last rendered across a client-side navigation that
 * matches nothing in it, so a link followed from inside the overlay (the
 * privacy page, say) would leave it standing over the next page. It renders
 * only while the address is `/settings`. (A catch-all slot route would clear
 * it too, but it makes every address a page to the linter's
 * `no-html-link-for-pages`, which then refuses every plain `<a>` in the site.)
 *
 * `?tab=analytics` opens it on the Analytics tab (S4 W2d). The query is read
 * from the router's state (`useSearchParams`), which carries the target address
 * at this render, where `window.location` may still hold the page's (#790);
 * inside its own `Suspense`, so no page that renders the slot stops prerendering.
 */
function Intercepted() {
  const pathname = usePathname();
  const params = useSearchParams();
  if (pathname !== SETTINGS_HREF) return null;
  const initialTab = tabFromQuery(params?.get('tab'));
  return <SettingsOverlay mount="intercepted" {...(initialTab ? { initialTab } : {})} />;
}

export default function InterceptedSettings() {
  return (
    <Suspense fallback={null}>
      <Intercepted />
    </Suspense>
  );
}
