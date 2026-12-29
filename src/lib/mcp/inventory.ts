/**
 * The inventory file the app loads (S6 B1, npstorey/civic-ai-tools#346; G0-6 = A): the hub's `civic` inventory at its
 * tag `civic-inventory/2026-12-28.1`, kept in the website byte for byte, checked by its hash, and loaded through the
 * router's own loader (`manifestFromInventory`). The router reads no file; this module is the one reader.
 *
 * THE TOOLS FILE (npstorey/civic-ai-tools#379). `us-census` is the first entry whose tools are data: the entry names
 * `tools/us-census.json`, the same tag's file, kept here byte for byte under the same relative path, and pins its tools
 * by hash. The router's loader takes the parsed file (`civicKinds`) and refuses the whole inventory when the file is
 * absent or its package, version or tools differ from the entry's, so a changed tool fails the check below. The pin does
 * not cover white space, which changes no tool; `inventory.test.ts` holds the file's raw bytes.
 *
 * SERVER ONLY. The file is 338,653 bytes and a bundled JSON import, so a client module that reached this one would ship
 * it to the browser. No `'use client'` module reaches it, by any chain of imports: `inventory-server-only.test.ts`
 * walks every client module's import closure and fails if one does. Client modules keep `CIVIC_MANIFEST` from code;
 * what the browser needs of the loaded manifest it reads from a server route (`/api/sources/picker`).
 *
 * THE CHECK, at module load. The document's canonical hash (the router's `canonicalJson`, then SHA-256) must be the
 * one the tag's `.sha256` states. A bundled import has no raw bytes at run time, so the raw SHA-256 is checked by a
 * test over the file's bytes (`inventory.test.ts`). A document that fails the check, or that the router's loader
 * refuses, is not loaded: the outcome is kept, and every reader of the loaded manifest gets the typed error
 * (`InventoryIntegrityError`), whose words are the reader-facing "sources unavailable" copy and nothing else. The
 * routes that build a run read `inventoryUnavailableError()` beside their configuration refusal, so no run starts.
 *
 * WHAT THE APP ADMITS (rider 1 of the seat's 7621256700; S6 B3). Until B3 one named function, `admittedSources`, kept
 * the app to the eight ids `CIVIC_MANIFEST` names. B3 removed that seam: the app admits every entry the loader did not
 * hold, 100 of the file's 101, and the file did not change. Everything the app offers is built over that output: the
 * router this module builds (`loaded.router`) has exactly those entries.
 *
 * WHAT A RECORD STATES IT CONSIDERED (rider 2; R1 = (i)). The reference names the file (`<version>+<hash12>`), and
 * `total` is the file's entry count, `LoadedInventory.total`, held entries included, in every configuration
 * (`inventoryEntryCount`, `routing-mode.ts`). S6 B3's two fix legs moved it to the admitted count, then to the length
 * of the list a run was given; leg D restored the file's count (the seat's ruling 7870298121), which is the published
 * definition (ADR-0033 amendment 3). The count a running answer's first step row prints (W507) is a separate number,
 * the length of the candidate list the selection was given (`candidateListLength`, `source-selection.ts`). What the run
 * could be offered is stated by `sourcesOffered`, built over the admitted entries, so a held entry has no entry.
 */

import inventoryFile from './inventory/civic-inventory.2026-12-28.1.json' with { type: 'json' };
import usCensusToolsFile from './inventory/tools/us-census.json' with { type: 'json' };
import {
  canonicalJson,
  civicKinds,
  createCivicRouter,
  heldEntries,
  manifestFromInventory,
  sha256Hex,
  type CivicManifestEntry,
  type CivicRouter,
  type CivicToolsFiles,
  type HeldEntry,
  type InventoryDocument,
} from '@typedstandards/civic-typed-router';
import { friendlyStreamError } from '../streaming.ts';
import { serveLoadedRouter } from './served-sources.ts';

/** The file this build carries, as the hub's tag states it. */
export const INVENTORY_FILE = Object.freeze({
  /** Where the file is kept, from the repository's root. */
  path: 'src/lib/mcp/inventory/civic-inventory.2026-12-28.1.json',
  id: 'civic',
  version: '2026-12-28.1',
  /** The SHA-256 of the file's bytes: the tag's blob. Checked by a test over the bytes. */
  rawSha256: '82c9ba490ef9f79c8336962f012f5523a42d8aabe0ca60e629d3402b19bbdc16',
  /** The tag's `.sha256`: the SHA-256 of the router's `canonicalJson` of the document. Checked at module load. */
  canonicalSha256: '612f255eb4071a852058eac30616b243b8b1fc33312e1f93bb9c9a32bd8a89db',
});

/** The tools files the inventory's entries name, parsed, by the path the entry states (`toolsRef.file`). */
export const INVENTORY_TOOLS_FILES: CivicToolsFiles = Object.freeze({ 'tools/us-census.json': usCensusToolsFile });

/**
 * The inventory failed its check, or the router's loader refused it. Its `message` is the reader-facing copy for an
 * unavailable source (`friendlyStreamError`), so a route that sends it shows no hash, path or field; `detail` is for
 * the operator's log.
 */
export class InventoryIntegrityError extends Error {
  readonly code = 'mcp_unavailable' as const;
  readonly detail: string;
  constructor(detail: string) {
    super(friendlyStreamError({ code: 'mcp_unavailable' }));
    this.name = 'InventoryIntegrityError';
    this.detail = detail;
  }
}

/**
 * The entries of the loaded manifest the app offers: every one the loader did not hold, in the file's order (S6 B3:
 * the seam that kept the app to the eight `CIVIC_MANIFEST` names is gone). `admit` narrows it for a test that loads a
 * fixture or a narrower set (B1-1); the app passes nothing. A held entry is never admitted.
 */
export function admittedSources(loaded: readonly CivicManifestEntry[], admit?: readonly string[]): CivicManifestEntry[] {
  return loaded.filter((entry) => entry.held === undefined && (admit === undefined || admit.includes(entry.sourceId)));
}

/** The loaded inventory: the whole manifest, what the loader held, and the admitted entries with their router. */
export interface LoadedInventory {
  /** The document as loaded. */
  readonly document: InventoryDocument;
  /** Every entry of the file, held ones included, in the file's order. */
  readonly manifest: readonly CivicManifestEntry[];
  /** The entries the loader held. */
  readonly held: readonly HeldEntry[];
  /** The admitted entries (`admittedSources`). */
  readonly admitted: readonly CivicManifestEntry[];
  /** The router over the admitted entries: what the app offers, searches and states as offered. */
  readonly router: CivicRouter;
  /** The file, as a record names it: `<version>+<hash12>`. */
  readonly reference: Readonly<{ id: string; version: string; hash: string }>;
  /** The file's entry count. */
  readonly total: number;
}

/**
 * Load `document`: check its canonical hash against `expectedCanonicalSha256`, build its manifest with the router's
 * loader, and build the router over the admitted entries. Throws `InventoryIntegrityError` on a hash that differs or a
 * document the loader refuses, a missing or changed tools file included. `toolsFiles` is another set for a test of that;
 * the app passes nothing.
 */
export function loadInventory(
  document: InventoryDocument,
  expectedCanonicalSha256: string = INVENTORY_FILE.canonicalSha256,
  admit?: readonly string[],
  toolsFiles: CivicToolsFiles = INVENTORY_TOOLS_FILES,
): LoadedInventory {
  let hash: string;
  try {
    hash = sha256Hex(canonicalJson(document));
  } catch (error) {
    throw new InventoryIntegrityError(`the inventory could not be hashed: ${(error as Error).name}`);
  }
  if (hash !== expectedCanonicalSha256) {
    throw new InventoryIntegrityError(`the inventory's canonical hash is ${hash}, not ${expectedCanonicalSha256}`);
  }
  let manifest: CivicManifestEntry[];
  try {
    manifest = manifestFromInventory(document, civicKinds({ toolsFiles }));
  } catch (error) {
    throw new InventoryIntegrityError(`the router's loader refused the inventory: ${(error as Error).message}`);
  }
  const admitted = admittedSources(manifest, admit);
  return Object.freeze({
    document,
    manifest: Object.freeze(manifest),
    held: Object.freeze(heldEntries(manifest)),
    admitted: Object.freeze(admitted),
    router: createCivicRouter(admitted),
    reference: Object.freeze({ id: document.id, version: `${document.version}+${hash.slice(0, 12)}`, hash }),
    total: document.entries.length,
  });
}

type Outcome = { loaded: LoadedInventory; error?: undefined } | { loaded?: undefined; error: InventoryIntegrityError };

function outcomeOf(load: () => LoadedInventory): Outcome {
  try {
    return { loaded: load() };
  } catch (error) {
    if (error instanceof InventoryIntegrityError) return { error };
    return { error: new InventoryIntegrityError(`the inventory did not load: ${(error as Error).name}`) };
  }
}

/** The file's outcome, decided once, at module load. */
const FILE_OUTCOME: Outcome = outcomeOf(() => loadInventory(inventoryFile as unknown as InventoryDocument));
if (FILE_OUTCOME.error) console.error('[inventory] the inventory file failed its check', { errorClass: FILE_OUTCOME.error.name });

/** Serve the outcome's router to the modules that run on both sides (`served-sources.ts`): the dispatch and every
 *  shared reader read it. A failed check serves nothing, and no run starts (`inventoryUnavailableError`). */
function serve(current: Outcome): void {
  serveLoadedRouter(current.loaded?.router ?? null);
}
serve(FILE_OUTCOME);

let outcomeForTests: Outcome | null = null;

/**
 * Tests only: load `document` in place of the file until reset with `null`. With no `canonicalSha256` the file's is
 * expected, so a changed byte fails the check; a fixture inventory passes its own. `admit` narrows the admitted set for a
 * fixture (B1-1). No request, header, cookie or environment variable reaches this; no app module calls it.
 */
export function setInventoryForTests(input: { document: InventoryDocument; canonicalSha256?: string; admit?: readonly string[] } | null): void {
  outcomeForTests = input === null ? null : outcomeOf(() => loadInventory(input.document, input.canonicalSha256, input.admit));
  serve(outcome());
}

function outcome(): Outcome {
  return outcomeForTests ?? FILE_OUTCOME;
}

/** The loaded inventory. Throws `InventoryIntegrityError` when the file failed its check. */
export function loadedInventory(): LoadedInventory {
  const current = outcome();
  if (current.error) throw current.error;
  return current.loaded;
}

/** The typed error when the file failed its check, else null: what the routes that build a run refuse on. */
export function inventoryUnavailableError(): InventoryIntegrityError | null {
  return outcome().error ?? null;
}
