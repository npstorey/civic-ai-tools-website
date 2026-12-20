import type { ReactNode } from 'react';
import { offeredOutputFormats } from '@/lib/output-format/registry';
import { getEvidenceSiteOrigin } from '@/lib/site-config';
import { OutputFormatProvider } from '@/components/OutputFormatProvider';

/**
 * The instance's output-format setting (OF2, Sprint OF-1, website #810; `SITE_OUTPUT_FORMAT`, the seat's S8), resolved
 * on the server for the root layout. A server component, so it adds nothing to what the page is sent: with the setting
 * off it renders its children alone, and the tree is the one the layout had before formats existed; with it on it
 * mounts `OutputFormatProvider` with the formats this instance offers.
 *
 * OF4 (criterion 1): with a site origin set, a map format carries `mapSend`, and a drawn map shows the button that
 * opens it on the map provider's site. With none, there is nothing to name the site by in the send's User-Agent, so the
 * button is not offered (the seat's 7607899116, ruling 3) and the route sends nothing.
 */
export function OutputFormatSetting({ children }: { children: ReactNode }) {
  const offered = offeredOutputFormats();
  if (!offered) return <>{children}</>;
  const sendable = getEvidenceSiteOrigin() !== null;
  const value = sendable ? offered.map((f) => (f.kind === 'map' ? { ...f, mapSend: true as const } : f)) : offered;
  return <OutputFormatProvider value={value}>{children}</OutputFormatProvider>;
}
