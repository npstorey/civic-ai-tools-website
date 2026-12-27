'use client';

/**
 * The picker's entries in the page (S6 B1, npstorey/civic-ai-tools#346; Q1 = A as R2 rules it): what
 * `/api/sources/picker` serves, read by the question box (`QueryForm`) once the routing read offers picking, before the
 * reader can choose it, so choosing it, opening the picker, typing, picking and unpicking send nothing (W1-5, B11).
 * Held in the page's memory only.
 *
 * Until the read answers, and when it fails, there are no entries: the picker lists the site's set-up sources as it
 * does before any words (`pickerRows`). A read that answered is not made again; after a failed one, the next mount of
 * the question box that offers picking reads again.
 *
 * S6 B3, F2 (B3's cold read; the seat's 7871234922): every run path awaits this read before it opens its stream
 * (`useLiveTrace` for `/explore`, `useStreamingComparison` and `useNotebookStream` for `/ask` and `/`), so the
 * browser's readers hold the served map before a run's events render on every page that runs one, and a read that
 * failed is made again at the next run. A read in flight is awaited, not made twice.
 *
 * S7 W1 (npstorey/civic-ai-tools#371): Settings' Data sources tab makes this read when it opens. The answer carries
 * each source's `categories`, which the topic filter in Settings and in the picker reads. Without the answer neither
 * shows that filter, and the rest of each list works the same.
 */

import { useSyncExternalStore } from 'react';
// Relative, with its extension, as the run hooks import: they load under `node --test` without the `@/` alias.
import { serveSourceMap, type ServedSourceMap } from '../../../lib/mcp/served-sources.ts';
import type { PickerEntries } from './search';

export const PICKER_ENTRIES_PATH = '/api/sources/picker';

let entries: PickerEntries | null = null;
let reading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function set(next: PickerEntries | null): void {
  entries = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getPickerEntries(): PickerEntries | null {
  return entries;
}

export function usePickerEntries(): PickerEntries | null {
  return useSyncExternalStore(subscribe, getPickerEntries, () => null);
}

function wellFormed(body: unknown): body is PickerEntries {
  const value = body as { entries?: unknown; searchable?: unknown } | null;
  return value !== null && typeof value === 'object' && Array.isArray(value.entries) && Array.isArray(value.searchable);
}

/** The sources map the answer carries (S6 B3, F1), when it is well formed. */
function servedMapOf(body: unknown): ServedSourceMap | undefined {
  const map = (body as { sourceMap?: { sources?: unknown; targets?: unknown } } | null)?.sourceMap;
  return map !== undefined && map !== null && Array.isArray(map.sources) && Array.isArray(map.targets) ? (map as ServedSourceMap) : undefined;
}

/**
 * Read the entries: a read that answered is not made again, and one in flight is awaited rather than made again. The
 * answer's sources map is served to the page's modules (`serveSourceMap`; S6 B3, F1), so they name a source of the
 * file as the server does. Never rejects: a failed read leaves no entries, and the next call reads again.
 */
export function loadPickerEntries(): Promise<void> {
  if (entries !== null) return Promise.resolve();
  if (reading !== null) return reading;
  const read = readPickerEntries();
  reading = read;
  void read.finally(() => {
    if (reading === read) reading = null;
  });
  return read;
}

async function readPickerEntries(): Promise<void> {
  try {
    const response = await fetch(PICKER_ENTRIES_PATH);
    if (!response.ok) return;
    const body: unknown = await response.json();
    const map = servedMapOf(body);
    if (map !== undefined) serveSourceMap(map);
    if (wellFormed(body)) set(body);
  } catch {
    // No entries: the picker lists the set-up sources (see above).
  }
}

/** For tests: back to a fresh page. */
export function resetPickerEntriesForTests(): void {
  reading = null;
  set(null);
}
