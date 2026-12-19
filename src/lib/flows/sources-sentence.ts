/**
 * UX-2 P6 + P10 (#729; contract p6p10.md item 14, P10-11 under C1 = A): the one sources sentence.
 *
 * "This site answers from <N> data sources: <names>." N and the names are read from the instance's statement
 * (`buildFlowsStatement()`), in its order, each by its reader name (`readerSourceName`), never typed. N = 1 takes the
 * ruled singular. There is no N = 0 form (D-15): the statement always lists one source or more (the router defaults
 * the Data Commons address), which `marketing-pages.test.ts` holds as a guard.
 *
 * S6 B3, F12 (R2 = B; npstorey/civic-ai-tools#346): above twelve sources the sentence is B3-L33, ruled at the hundred:
 * "This site can answer from 99 data sources. Of these, 93 are reached through Socrata. The others are Data Commons;
 * Boston OpenContext; NYC Charter, Laws and Rules; NYC Checkbook; NYS Open Legislation; and CKAN. Data source settings
 * lists all 99." The counts, the group's phrase (`reachedThrough`, S1's) and the names are read from the statement as
 * `readerBlocks` groups it, the names joined by semicolons. The ruled line has one group and two or more others. With
 * exactly one other the others' sentence reads "The other is {name}." (the seat's 7871234922, on B3's cold read item 3a).
 * A second group repeats the group's sentence per group, which no ruling has read (none occurs: only the Socrata class
 * has more than one member).
 */
import type { FlowsSource } from './statement.ts';
import { readerSourceName } from '../sources/source-name.ts';
import { readerBlocks } from '../sources/reader-groups.ts';

/** At this many sources or fewer the sentence names every source; above it, B3-L33 (R2 = B). */
export const SOURCES_SENTENCE_NAMES_UP_TO = 12;

/** "A", "A and B", "A, B and C": the ruled sentences' list form (no comma before "and"). */
function listed(names: readonly string[]): string {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** "A", "A; and B", "A; B; and C": B3-L33's list form (names that carry commas, joined by semicolons). */
function semicolonListed(names: readonly string[]): string {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join('; ')}; and ${names[names.length - 1]}`;
}

/** B3-L33: the count, each group's count and phrase, the others by name, and the count again. */
function manySourcesSentence(sources: readonly FlowsSource[]): string {
  const blocks = readerBlocks(sources);
  const n = sources.length;
  const parts = [`This site can answer from ${n} data sources.`];
  for (const block of blocks) {
    if (block.kind === 'group') parts.push(`Of these, ${block.members.length} are ${block.reached}.`);
  }
  const others = blocks.flatMap((block) => (block.kind === 'alone' ? [readerSourceName(block.source)] : []));
  // One other reads "The other is {name}." (the seat's 7871234922); two or more, "The others are …" as ruled.
  if (others.length === 1) parts.push(`The other is ${others[0]}.`);
  else if (others.length > 1) parts.push(`The others are ${semicolonListed(others)}.`);
  parts.push(`Data source settings lists all ${n}.`);
  return parts.join(' ');
}

export function sourcesSentence(sources: readonly FlowsSource[]): string {
  if (sources.length > SOURCES_SENTENCE_NAMES_UP_TO) return manySourcesSentence(sources);
  const names = sources.map((source) => readerSourceName(source));
  if (names.length === 1) return `This site answers from 1 data source: ${names[0]}.`;
  return `This site answers from ${names.length} data sources: ${listed(names)}.`;
}
