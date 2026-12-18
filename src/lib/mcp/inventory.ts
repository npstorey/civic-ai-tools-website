/**
 * S6 B1, the red commit: this module's interface, with the base's behaviour. No path loads the inventory file: the
 * manifest is the router's code list, `CIVIC_MANIFEST`, and the router is `civicRouter`. No hash is checked, no seam
 * admits anything, and the test hook does nothing. The build replaces this body with the loader; the tests beside it
 * are written against the loader and fail here at their assertions.
 */

import {
  CIVIC_INVENTORY,
  CIVIC_MANIFEST,
  civicRouter,
  type CivicManifestEntry,
  type CivicRouter,
  type HeldEntry,
  type InventoryDocument,
} from '@typedstandards/civic-typed-router';
import { friendlyStreamError } from '../streaming.ts';

/** The file this build carries, as the hub's tag states it. */
export const INVENTORY_FILE = Object.freeze({
  path: 'src/lib/mcp/inventory/civic-inventory.2026-12-10.2.json',
  id: 'civic',
  version: '2026-12-10.2',
  rawSha256: 'd1087346c2223b632c52bbaf12d3e842540740b7d3830ec9c58339e4dc59ffb7',
  canonicalSha256: '46c80c9a71c58559b4f390b5894f20f259155614bcb8d0f3e71345db30017934',
});

export class InventoryIntegrityError extends Error {
  readonly code = 'mcp_unavailable' as const;
  readonly detail: string;
  constructor(detail: string) {
    super(friendlyStreamError({ code: 'mcp_unavailable' }));
    this.name = 'InventoryIntegrityError';
    this.detail = detail;
  }
}

export const ADMITTED_SOURCE_IDS: readonly string[] = Object.freeze(CIVIC_MANIFEST.map((entry) => entry.sourceId));

/** The base admits whatever it is given. */
export function admittedSources(loaded: readonly CivicManifestEntry[], admit: readonly string[] = ADMITTED_SOURCE_IDS): CivicManifestEntry[] {
  void admit;
  return [...loaded];
}

export interface LoadedInventory {
  readonly document: InventoryDocument;
  readonly manifest: readonly CivicManifestEntry[];
  readonly held: readonly HeldEntry[];
  readonly admitted: readonly CivicManifestEntry[];
  readonly router: CivicRouter;
  readonly reference: Readonly<{ id: string; version: string; hash: string }>;
  readonly total: number;
}

/** The base reads no document: the router's code list. */
export function loadInventory(
  document: InventoryDocument,
  expectedCanonicalSha256: string = INVENTORY_FILE.canonicalSha256,
  admit: readonly string[] = ADMITTED_SOURCE_IDS,
): LoadedInventory {
  void expectedCanonicalSha256;
  void admit;
  return Object.freeze({
    document,
    manifest: CIVIC_MANIFEST,
    held: [],
    admitted: CIVIC_MANIFEST,
    router: civicRouter,
    reference: Object.freeze({ id: CIVIC_INVENTORY.id, version: `${CIVIC_INVENTORY.version}+${CIVIC_INVENTORY.hash.slice(0, 12)}`, hash: CIVIC_INVENTORY.hash }),
    total: civicRouter.manifest.length,
  });
}

/** The base has no test hook: nothing is loaded in place of anything. */
export function setInventoryForTests(input: { document: InventoryDocument; canonicalSha256?: string; admit?: readonly string[] } | null): void {
  void input;
}

export function loadedInventory(): LoadedInventory {
  return loadInventory({ schema: 'none', id: CIVIC_INVENTORY.id, version: CIVIC_INVENTORY.version, entries: [] } as unknown as InventoryDocument);
}

export function inventoryUnavailableError(): InventoryIntegrityError | null {
  return null;
}
