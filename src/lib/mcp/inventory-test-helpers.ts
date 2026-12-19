/**
 * ROLE: a test-only fixture. The seat's ruling G on leg 3a (S6 B3): the scan's exemption covers `*test-helpers.*` files
 * only, and this file is the tests' fixture under it.
 *
 * Tests only (a `*test-helpers.*` file, so `inventory-test-seam.test.ts` exempts it, and no app module imports it): the
 * app as it stood before S6 B3 opened the seam, admitting the eight `CIVIC_MANIFEST` names from the inventory file.
 *
 * A test whose subject is not how many sources the app admits, and whose expectations were written over the eight (a
 * test-local list of names, a byte pin, a count in a sentence, a scripted reply), calls `admitTheEight()` before it
 * reads anything and `admitTheFile()` when it is done (the seat's ruling 1 on leg 2, "E8"). A test whose subject IS the
 * count restates its expectation at the hundred instead, and does not call this.
 */
import { CIVIC_MANIFEST, type InventoryDocument } from '@typedstandards/civic-typed-router';
import inventoryFile from './inventory/civic-inventory.2026-12-10.2.json' with { type: 'json' };
import { setInventoryForTests } from './inventory.ts';

/** The eight ids the app admitted until S6 B3. */
export const THE_EIGHT: readonly string[] = Object.freeze(CIVIC_MANIFEST.map((entry) => entry.sourceId));

/** Admit only the eight, from the inventory file itself (its own hash, so the check passes as the app's does). */
export function admitTheEight(): void {
  setInventoryForTests({ document: inventoryFile as unknown as InventoryDocument, admit: THE_EIGHT });
}

/** Return to the file as the app loads it: every entry the loader did not hold. */
export function admitTheFile(): void {
  setInventoryForTests(null);
}
