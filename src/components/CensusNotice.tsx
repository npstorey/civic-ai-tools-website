// The loader serves the inventory's router, which names the Census source; the code list does not, and `isSourceOffered`
// reads a source no list names as offered. So a failed inventory is read first, below.
import { inventoryUnavailableError } from '@/lib/mcp/inventory';
import { isSourceOffered, readMcpEnvFromProcess } from '@/lib/mcp/registry';
import { CENSUS_NOTICE } from '@/lib/sources/copy';

/**
 * The Census Bureau's notice in the footer of every page (npstorey/civic-ai-tools#379, D5 = A), where this site has the
 * U.S. Census source set up: its switch and its key, read as every other reader of the source reads them. Elsewhere it
 * renders nothing, as it does when the inventory failed its check: no source is served then, and the pages that read the
 * inventory say so themselves.
 *
 * WHEN IT IS READ. A server component, as `RunningUnsignedBanner` is: a page rendered per request reads the setting
 * then, and a prerendered page keeps what `next build` saw. The source runs in a Vercel Sandbox, so it is set up on the
 * managed platform, where a changed variable takes effect with a new deployment and each deployment builds: the two
 * agree. A build that lacks the variables its server is then started with prints no notice on its prerendered pages
 * (`docs/deploy.md`, "Hosted sources").
 */
export default function CensusNotice() {
  if (inventoryUnavailableError() !== null || !isSourceOffered(readMcpEnvFromProcess(), 'us-census')) return null;
  return <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '8px 0 0 0' }}>{CENSUS_NOTICE}</p>;
}
