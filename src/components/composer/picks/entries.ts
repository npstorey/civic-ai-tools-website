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
 */

import { useSyncExternalStore } from 'react';
import { serveSourceMap, type ServedSourceMap } from '@/lib/mcp/served-sources';
import type { PickerEntries } from './search';

export const PICKER_ENTRIES_PATH = '/api/sources/picker';

let entries: PickerEntries | null = null;
let reading = false;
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
 * Read the entries: a read that answered, or one in flight, is not made again. The answer's sources map is served to
 * the page's modules (`serveSourceMap`; S6 B3, F1), so they name a source of the file as the server does.
 */
export async function loadPickerEntries(): Promise<void> {
  if (entries !== null || reading) return;
  reading = true;
  try {
    const response = await fetch(PICKER_ENTRIES_PATH);
    if (!response.ok) return;
    const body: unknown = await response.json();
    const map = servedMapOf(body);
    if (map !== undefined) serveSourceMap(map);
    if (wellFormed(body)) set(body);
  } catch {
    // No entries: the picker lists the set-up sources (see above).
  } finally {
    reading = false;
  }
}

/** For tests: back to a fresh page. */
export function resetPickerEntriesForTests(): void {
  reading = false;
  set(null);
}
