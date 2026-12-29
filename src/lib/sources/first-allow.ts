/**
 * What a first Allow enables (S4 W2c, npstorey/civic-ai-tools#335; the second sitting's C7 C, hub #335 comment
 * 7226362407).
 *
 * THE LIST IS THE SITE'S. On a site that can ask at the pause, the first-consent card's Allow also enables the sources
 * named here, and every other configured source starts not answered yet. It is keyed by SOURCE ID, not by class: the
 * ruled words name "Socrata" and "CKAN" (S138[2]), so NYC City Record, a pack in Socrata's class, is not enabled by it.
 * U.S. Census is the third (npstorey/civic-ai-tools#379, D1 = A), where the site sets it up. The words count the
 * sources they name. A source named here that this site does not configure is left out. The consent route's
 * `defaultStates` reads it; the card names the sources from what the route serves (`defaults`), never from this list,
 * so the card names what Allow writes. The card reads this list only through `isFirstAllowSet`, to choose its lead's
 * word. A site that cannot ask keeps the manifest's `consentDefault` for each source, as before.
 *
 * A reader with stored states is not asked again by a change here: the flows statement does not carry the defaults.
 */
export const FIRST_ALLOW_ENABLES: readonly string[] = ['socrata', 'ckan-server', 'us-census'];

/**
 * Whether the card's list is exactly the first-Allow sources this site configures (S4 W4 fix round 1, F-1; hub #335,
 * the seat's ruling on comment 7395020453): `FIRST_ALLOW_ENABLES` filtered to `configured` (the statement's sources),
 * compared with `listed` as a set, not by count. The card's lead says "core" only then. It does not where the list is
 * the stored states of a consent asked again, a change made in Settings first, or a subset of the set; a site that
 * configures only Socrata of the two has Socrata alone as its set. A site that configures none of them has no set.
 */
export function isFirstAllowSet(configured: readonly string[], listed: readonly string[]): boolean {
  const core = new Set(FIRST_ALLOW_ENABLES.filter((id) => configured.includes(id)));
  const list = new Set(listed);
  return core.size > 0 && list.size === core.size && [...list].every((id) => core.has(id));
}

/**
 * The directory page's counts of the portal lists the card's S139 names (C7_FIRST_ALLOWS_SOURCES_S139 (a)): the lengths
 * of `data/portals/socrata.json` and `data/portals/ckan.json`, as `getPortalCounts` (`src/lib/mcp/portal-data.ts`)
 * reads them for the directory. Held here as numbers because the card is a client component and the lists are about a
 * megabyte: importing them would put both in every page's bundle. `consent-card-first-allow.test.ts` fails when these
 * differ from the lists' lengths, so a refresh of the lists names this constant.
 */
export const DIRECTORY_PORTAL_COUNTS = { socrata: 364, ckan: 1947 } as const;

/** The source each portal count belongs to: S139 counts a platform's portals only when Allow enables its source. */
export const PORTAL_PLATFORM_SOURCE = { socrata: 'socrata', ckan: 'ckan-server' } as const;
