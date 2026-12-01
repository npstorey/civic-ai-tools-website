/**
 * What a first Allow enables (S4 W2c, npstorey/civic-ai-tools#335; the second sitting's C7 C, hub #335 comment
 * 7226362407), EMPTY since S4 W4-K3 (K3 option A, which reverses C7 C and returns to DR-2 A).
 *
 * THE LIST IS THE SITE'S. On a site that can ask at the pause, the first-consent card's Allow also enables the sources
 * named here, and every other configured source starts not answered yet. With the list empty, every configured source
 * starts not answered yet, and each asks at its first use. It is keyed by SOURCE ID, not by class. A source named here
 * that this site does not configure is left out. The consent route's `defaultStates` reads it; the card reads what the
 * route serves (`defaults`), never this list, so the card names what Allow writes, and names nothing for an empty
 * list (S138, S139); the privacy page's G14 C sentence renders nothing for it either. A site that cannot ask keeps the
 * manifest's `consentDefault` for each source, as before.
 *
 * A reader with stored states is not asked again by a change here: the flows statement does not carry the defaults.
 */
export const FIRST_ALLOW_ENABLES: readonly string[] = [];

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
