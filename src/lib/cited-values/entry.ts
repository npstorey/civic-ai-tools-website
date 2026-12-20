/**
 * The citing step's name and the list's entry, in a module that imports nothing (CV2a, website #837).
 *
 * The publish path reads these (`record.ts`, through the packager) and must not reach the model-calling loop:
 * `src/lib/sources/consent-route-class.test.ts` holds every entry that reaches a file calling the model to the consent
 * in force, and the publish routes send nothing to a model. The step (`step.ts`) imports the loop; this module does not.
 */
import type { CitedValue } from './value.ts';

/** The step's tool name and operation type (7464358204). */
export const CITE_VALUES_TOOL_NAME = 'cite_values';

/** One entry of the list, as the record states it (CV1a-13 = A: these keys, in this order). */
export interface CitedValueEntry {
  n: number;
  value: CitedValue;
  shown: string;
  call: number;
  row: number;
  column: string;
  places: Array<[number, number]>;
}
