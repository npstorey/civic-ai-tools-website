/**
 * What the picker reads of the loaded inventory (S6 B1, npstorey/civic-ai-tools#346; Q1 = A as R2 rules it): the
 * seam's output, served to the browser by `/api/sources/picker`, so no client module reaches the inventory file.
 *
 * THE ENTRIES. The router's search index, entry for entry: the loaded router's manifest (the seam's output) without a
 * held entry, in its order, each with the fields the search's document reads (`alias`, `displayName`, `description`)
 * and the fields card 2 = B's words read (`place`, and `base`, the base's source id). The browser builds the same index
 * over them with the router's own `createSearchIndex`, so every score is the router's. Each also carries its `categories`
 * (S7 W1, npstorey/civic-ai-tools#371), for the topic filter in Settings and the picker. The router's manifest does not
 * hold them, so they are read from the loaded document's entry of the same source id. The flows statement does not
 * carry them: its hash covers every field it serves, and records are matched by that hash.
 *
 * WHAT IS SEARCHABLE. The ids the router's own search may return with no space under this site's configuration as the
 * reader's search is given it (`readerSearchConfiguration`: the portal lock, and nothing else). Read from the router's
 * `searchSources` itself, not re-derived: one search whose words are every entry's own document, with no cut, returns
 * every entry its filter keeps, since each entry holds its own words and every word it holds scores above zero.
 *
 * SERVER ONLY: it imports the loader (`inventory-server-only.test.ts`).
 */

import type { McpRegistryEnv } from '@typedstandards/civic-typed-router';
import { loadedInventory, type LoadedInventory } from './inventory.ts';
import { readerSearchConfiguration, type PickerEntries, type PickerEntry } from '../../components/composer/picks/search.ts';
import { getDefaultPortal, isPortalLocked } from '../site-config.ts';

/** The configuration the reader's search is given on this site: the lock, as the root layout renders it. */
export function siteReaderSearchConfiguration(): McpRegistryEnv {
  return readerSearchConfiguration(isPortalLocked(), getDefaultPortal());
}

/** The picker's entries, and which of them the search may return, under `configured`. */
export function pickerEntries(loaded: LoadedInventory = loadedInventory(), configured: McpRegistryEnv = siteReaderSearchConfiguration()): PickerEntries {
  const indexed = loaded.router.manifest.filter((entry) => entry.held === undefined);
  // The router types a domain's own members as unknown; the file states an array of codes, and its hash is checked at load.
  const categories = new Map(loaded.document.entries.map((entry) => [entry.sourceId, entry.categories as readonly string[] | undefined]));
  const entries: PickerEntry[] = indexed.map((entry) => ({
    sourceId: entry.sourceId,
    alias: entry.alias,
    displayName: entry.displayName,
    description: entry.description,
    ...(entry.place ? { place: entry.place } : {}),
    ...(entry.base !== undefined ? { base: entry.base } : {}),
    categories: categories.get(entry.sourceId) ?? [],
  }));
  const everyWord = indexed.map((entry) => `${entry.alias.split('_').join(' ')} ${entry.displayName} ${entry.description}`).join(' ');
  const returned = new Set(loaded.router.searchSources({ configured, query: everyWord, top: indexed.length }).map((hit) => hit.sourceId));
  return { entries, searchable: entries.map((entry) => entry.sourceId).filter((id) => returned.has(id)) };
}
