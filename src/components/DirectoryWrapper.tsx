'use client';

import { useSearchParams, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import DirectoryClient, { type SourceActionHref } from './DirectoryClient';
import PortalDirectoryClient from './PortalDirectoryClient';
import { useHostLinks } from './HostLinksProvider';
import { useCrossHostSession } from '@/hooks/useCrossHostSession';
import type { SessionAffordanceTarget } from '@/lib/allowed-origins';
import type { McpServerEntry } from '@/lib/mcp/directory-data';
import type { PortalEntry, PortalCounts } from '@/lib/mcp/portal-data';
import type { DirectorySourceNote } from '@/lib/content-source';
import { prose } from '@/styles/page-styles';
import { Tabs } from '@/components/ui/Tabs';

const NO_PORTAL_SOURCES: Readonly<Record<string, string>> = {};
const NO_SOURCES: readonly string[] = [];

export default function DirectoryWrapper({
  servers,
  portals,
  portalCounts,
  sourceNote = null,
  offeredSourceIds = NO_SOURCES,
  portalSources = NO_PORTAL_SOURCES,
  sessionProbe = null,
  askHref = '/ask',
}: {
  servers: McpServerEntry[];
  portals: PortalEntry[];
  portalCounts: PortalCounts;
  /** The sources this instance's statement offers, read by the directory page at its render. */
  offeredSourceIds?: readonly string[];
  /** Portal row id → the offered source fixed to that portal (`offeredPortalSources`), read by the page. */
  portalSources?: Readonly<Record<string, string>>;
  /** The app host's session probe on a full split topology (`resolveSessionAffordance`), else null. */
  sessionProbe?: SessionAffordanceTarget | null;
  /** Where Ask lives (`resolveAskHref`): `/ask`, or the app origin's `/ask` on a split topology. */
  askHref?: string;
  /** Attribution for entries that are not this instance's own (#241);
   *  `null` — the default, and the case for a configured instance — renders
   *  no note at all. Resolved server-side by the page. */
  sourceNote?: DirectorySourceNote | null;
}) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const activeTab = searchParams.get('tab') === 'portals' ? 'portals' : 'servers';

  // "Ask with this source", on both tabs (C5 = (b), G0-8, X27; PQ4 = (a), 0d item 1). Signed in (a local session, or
  // the Header's probe of the app host reporting one) it opens /ask with the source; otherwise the home page with it.
  // While the probe is pending, or after it fails, the row links the home page.
  const { data: session } = useSession();
  const { marketingOrigin } = useHostLinks();
  const probedIn = useCrossHostSession(sessionProbe?.statusUrl ?? null, !session);
  const signedIn = Boolean(session) || probedIn;
  const actionHref: SourceActionHref = (sourceId) =>
    signedIn ? `${askHref}?source=${encodeURIComponent(sourceId)}` : `${marketingOrigin ?? ''}/?source=${encodeURIComponent(sourceId)}`;

  const switchTab = (tab: 'servers' | 'portals') => {
    router.replace(tab === 'portals' ? '/directory?tab=portals' : '/directory', { scroll: false });
  };

  return (
    <div style={{ maxWidth: '1200px', margin: '0 auto', padding: '48px 24px' }}>
      {/* Page title */}
      <div style={{ marginBottom: '32px' }}>
        <h1 style={{ marginBottom: '12px' }}>Directory</h1>
        <p style={{ ...prose, marginBottom: 0 }}>
          {/* D-12 (DIR = A): the list's own count; the tab beside it states the same number. */}
          Browse {servers.length} MCP servers and {portalCounts.total.toLocaleString()} open data
          portals for civic data.
        </p>
        {sourceNote && (
          <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: '12px 0 0 0' }}>
            {sourceNote.kind === 'community' ? (
              <>
                The MCP server entries come from{' '}
                <a href={sourceNote.source.href} target="_blank" rel="noopener noreferrer">
                  {sourceNote.source.label}
                </a>
                , a shared community index maintained by that project rather than by this site.
              </>
            ) : (
              <>
                The MCP server entries are the community snapshot bundled with this codebase — the
                live directory source could not be loaded.
              </>
            )}
          </p>
        )}
      </div>

      {/* The two tabs on the site's Tabs (P8; UX-2 P6 item 1); the selection stays the address's \`?tab=\`. */}
      <div style={{ marginBottom: '32px' }}>
        <Tabs
          label="Directory"
          tabs={[
            { id: 'servers', label: `MCP Servers (${servers.length})` },
            { id: 'portals', label: `Data Portals (${portalCounts.total.toLocaleString()})` },
          ]}
          selectedId={activeTab}
          onSelect={(id) => switchTab(id === 'portals' ? 'portals' : 'servers')}
        />
      </div>

      {/* Tab content */}
      {activeTab === 'portals' ? (
        <PortalDirectoryClient portals={portals} portalSources={portalSources} actionHref={actionHref} />
      ) : (
        <DirectoryClient
          servers={servers}
          portalCounts={portalCounts}
          offeredSourceIds={offeredSourceIds}
          actionHref={actionHref}
        />
      )}
    </div>
  );
}
