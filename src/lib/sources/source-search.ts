/**
 * The Settings overlay's search over the configured data sources (UX-2 P4b,
 * item 17): a source matches when its reader name, its "what" line or one of
 * its place names (S6 B3-1, card 1 = A) holds the query, case-insensitive, the
 * query's surrounding spaces ignored. An empty query matches every source. The
 * order is the sources' own.
 *
 * The place choice (S6 B3-1, card 1 = A): one of five, shown above twelve
 * sources only. "All places" keeps every source; each other choice keeps the
 * sources whose level is that one. A source whose level is none of the four
 * (unstated, international) is kept under "All places" only.
 */

export interface SearchableSource {
  sourceId: string;
  /** The reader name (`readerSourceName`). */
  name: string;
  /** The row's "what" line (`sourceRowLines(source).what`), or null. */
  what: string | null;
  /** The source's place names, as the inventory states them (`place.names`). */
  placeNames?: readonly string[];
}

export function matchingSources<T extends SearchableSource>(sources: readonly T[], query: string): T[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return [...sources];
  return sources.filter(
    (s) =>
      s.name.toLowerCase().includes(needle) ||
      (s.what ?? '').toLowerCase().includes(needle) ||
      (s.placeNames ?? []).some((place) => place.toLowerCase().includes(needle)),
  );
}

/** The five place choices, in the order the row shows them (W102 to W106). */
export const PLACE_CHOICES = ['all', 'local', 'state', 'federal', 'multiple'] as const;
export type PlaceChoice = (typeof PLACE_CHOICES)[number];

/** The row of place choices is shown above this many sources only (card 1 = A). */
export const PLACE_FILTER_ABOVE = 12;

/** Whether the place choices are shown for a list of `count` sources. */
export function placeFilterShown(count: number): boolean {
  return count > PLACE_FILTER_ABOVE;
}

/** Whether a source at `level` (its `place.level`) is kept under `choice`. */
export function atPlace(level: string | undefined, choice: PlaceChoice): boolean {
  return choice === 'all' || level === choice;
}
