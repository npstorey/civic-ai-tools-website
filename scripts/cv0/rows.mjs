/**
 * CV0's rows from its plan file, and what one row adds to the harness's `runRow` (`scripts/eval-models.mjs`).
 *
 * RED STUB: the exports, answering wrong. The rows are the next commit's.
 */
import { createWholeResultKeeper } from './whole-results.mjs';

export const MAP_QUESTION_NOT_RUN = '';

export function cv0Rows() {
  return { models: [], queries: [], rows: [], notRun: [] };
}

export function cv0RowOptions() {
  return { keeper: createWholeResultKeeper(), recordOf: () => ({}) };
}
