/**
 * The reader's search for data sources (S3-B W1, npstorey/civic-ai-tools#318; B7, B11, O5; the ORCH's A1, A2, A9,
 * A11), in the browser.
 *
 * ONE FUNCTION, ONE INDEX. The search is the router's own method (`createSearchIndex`, method `bm25` version 1), over
 * the router's index, entry for entry: the entries the server serves (`/api/sources/picker`, S6 B1), which are the
 * loaded router's manifest without a held entry, in its order (`src/lib/mcp/picker-entries.ts`). Every score is
 * computed against that whole index, as the router's `searchSources` computes it; the served `searchable` ids are the
 * entries the router's search may return with no space under this site's lock, and the reader's ranking keeps those
 * alone. The reader's search passes no space and no cut: every hit, offered or not, in the ranking's order, with `top`
 * the index's length, never the router's default of ten. So the reader's ranking, limited to the model's search space
 * and cut to ten, is the model's result for the same words (`reader-search.test.ts`).
 *
 * WHAT IT NEEDS TO KNOW. The lock is the server's: the served `searchable` ids are read under the configuration
 * `readerSearchConfiguration` builds from the two values the root layout renders (`isPortalLocked()`,
 * `getDefaultPortal()`), so a Socrata pack fixed to another portal is never a hit (G0-6 = A). No other part of the
 * configuration reaches the browser (it holds a key). Which hits this site has set up is the flows statement's, which
 * the page already reads.
 *
 * NOTHING IS SENT. The entries are read before the picker opens (`./entries.ts` says when); the words stay in the page.
 *
 * S6 B1 (Q1 = A as R2 rules it): before B1 the browser searched the router's code list (`civicRouter`). The app's
 * sources now come from the inventory file, read on the server only, so the browser searches what the server serves.
 */

import { createSearchIndex, type EntryPlace, type McpRegistryEnv } from '@typedstandards/civic-typed-router';

/** One source the picker may list: the search's fields, the fields card 2 = B's words read, and the topic filter's. */
export interface PickerEntry {
  sourceId: string;
  alias: string;
  displayName: string;
  description: string;
  /** The place the inventory states, when it states one. */
  place?: EntryPlace;
  /** A pack's base, by its source id. */
  base?: string;
  /** The category codes the inventory file states (S7 W1): the topic filter reads them, the search does not. */
  categories?: readonly string[];
}

/** What `/api/sources/picker` serves: the index's entries in order, and the ids the search may return. */
export interface PickerEntries {
  entries: readonly PickerEntry[];
  searchable: readonly string[];
}

/** The configuration the reader's search is read under: the lock, and nothing else (A9). */
export function readerSearchConfiguration(locked: boolean, defaultPortal: string | null): McpRegistryEnv {
  return { dataCommonsUrl: '', ...(locked && defaultPortal ? { lockedPortal: defaultPortal } : {}) };
}

/** The reader's cut: none. Every entry of the index may be a hit. */
export function readerSearchTop(served: PickerEntries): number {
  return served.entries.length;
}

/** The reader's full ranking for `query`: source ids, best first, offered or not, with no space and no cut. */
export function readerRanking(query: string, served: PickerEntries): string[] {
  const searchable = new Set(served.searchable);
  return createSearchIndex(served.entries)
    .search(query, { top: readerSearchTop(served), within: (entry) => searchable.has(entry.sourceId) })
    .map((entry) => entry.sourceId);
}

/**
 * Whether `query` holds a word the search can match (A2): the router's own tokenizer, through a one-entry index of
 * the query itself. An empty query, blanks or stopwords only hold none, so the search can return nothing for a reason
 * other than "no source matches", and the panel then lists what it lists before any words (R1).
 */
export function hasSearchableWord(query: string): boolean {
  return createSearchIndex([{ alias: '', displayName: query, description: '' }]).search(query).length > 0;
}
