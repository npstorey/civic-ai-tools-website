/**
 * Test only. The flows statement as it read before npstorey/civic-ai-tools#379 corrected one line of a keyed hosted
 * source's basis: NYS Open Legislation's said its error output is inherited ('inherit'), and the bridge pipes it. A pin
 * read before the correction is compared through this, so the pin still holds the rest of the statement to the byte.
 */
import assert from 'node:assert/strict';

export const PIPED_LINE = "not measured: what the source's own server writes to its error output, which the bridge reads and passes to the sandbox's command log (bridge-source.ts, stderr: 'pipe', for a source with a key)";
export const INHERITED_LINE = "not measured: what the source's own server writes to its error output, which reaches the sandbox's command log (bridge-source.ts, stderr: 'inherit')";

/** `statement` with the piped line read back to the inherited one, found exactly `times`. */
export function beforeTheErrorOutputLine<T>(statement: T, times = 1): T {
  const json = JSON.stringify(statement);
  assert.equal(json.split(PIPED_LINE).length - 1, times, 'premise: how many sources with a key the statement has');
  return JSON.parse(json.replaceAll(PIPED_LINE, INHERITED_LINE)) as T;
}
