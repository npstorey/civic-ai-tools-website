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
 *
 * The topic choice (S7 W1, npstorey/civic-ai-tools#371): the inventory's own category codes, shown above twelve
 * sources only, under the place choice. The menu offers "All topics", then the topics at least one listed source
 * names. A topic keeps the sources that name it and every source that names `general`, the ones that name it first;
 * within each part the order is the list's own.
 */

import { TOPIC_FILTER_TEXT } from './copy.ts';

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

/** The menu's first choice: every source. No category of the inventory has this code. */
export const ALL_TOPICS = 'all';

/** The category of a source that covers many topics. It is kept under every topic, and is no topic itself. */
export const GENERAL_CATEGORY = 'general';

export interface TopicChoice {
  /** The category code, as the inventory states it. */
  topic: string;
  /** The name the menu shows. */
  name: string;
}

/**
 * The topics the menu offers for the listed sources' categories, A to Z by name. A code with no name in
 * `TOPIC_FILTER_TEXT.names` is not offered: a reader is never shown a code.
 */
export function topicsOffered(listed: readonly (readonly string[] | undefined)[]): TopicChoice[] {
  const named = new Set(listed.flatMap((categories) => categories ?? []));
  return Object.entries(TOPIC_FILTER_TEXT.names)
    .filter(([topic]) => named.has(topic))
    .map(([topic, name]) => ({ topic, name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

/** Whether a source covers many topics (it names `general`). */
export function coversManyTopics(categories: readonly string[] | undefined): boolean {
  return categories?.includes(GENERAL_CATEGORY) === true;
}

/** Whether a source with these categories is kept under `topic`. */
export function onTopic(categories: readonly string[] | undefined, topic: string): boolean {
  return topic === ALL_TOPICS || categories?.includes(topic) === true || coversManyTopics(categories);
}

/** `items` with the ones that name `topic` first, each part in the order given. Under "All topics", as given. */
export function namedFirst<T>(items: readonly T[], topic: string, categoriesOf: (item: T) => readonly string[] | undefined): T[] {
  if (topic === ALL_TOPICS) return [...items];
  const names = (item: T) => categoriesOf(item)?.includes(topic) === true;
  return [...items.filter(names), ...items.filter((item) => !names(item))];
}
