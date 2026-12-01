/**
 * CV0's notebook count (CV0's written rule, section 5): for each computed figure (class 3) in a run with no map
 * format, whether a notebook cell could reproduce it.
 *
 * WHICH CALLS GET A TABLE is the site's own decision, never a copy of it: the notebook builder's dispatcher,
 * `renderFetchToolCell(call, { dataFrameIndex, defaultPortal })` (`src/lib/notebook-author/tool-to-cell.ts`), is
 * imported from this branch's tree, whose `src/` is the base's, and called once per call as the builder calls it. A
 * call gets a table when the dispatcher returns a result whose `producedDataFrame` is true. `defaultPortal` is the
 * question's portal. Nothing is executed.
 *
 * THE COUNT (`notebookCount`, `classify.mjs`): a figure is reproducible when every operand of its FIRST derivation,
 * the one that set its class and basis, is in a call that gets a table; beside it, whether any kept derivation is.
 */
import { renderFetchToolCell } from '../../src/lib/notebook-author/tool-to-cell.ts';
import { notebookCount } from './classify.mjs';

/** The positions (from 1) of the calls the notebook builder turns into a table. */
export function tableCallsOf(calls, defaultPortal) {
  const tables = new Set();
  let dataFrameIndex = 1;
  calls.forEach((call, i) => {
    const out = renderFetchToolCell({ name: call.name, args: call.args ?? {}, failed: call.failed === true }, { dataFrameIndex, defaultPortal });
    if (out !== null && out.producedDataFrame) {
      tables.add(i + 1);
      dataFrameIndex += 1;
    }
  });
  return tables;
}

/**
 * The notebook count of one classified run: each class 3 numeral with its count, and the run's totals. `classified`
 * is `classify(run)`'s answer; `calls` the run's calls; `portal` the question's.
 */
export function runNotebookCount(classified, calls, portal) {
  const tables = tableCallsOf(calls, portal);
  const figures = [];
  for (const numeral of classified.numerals) {
    const count = notebookCount(numeral, tables);
    if (count === null) continue;
    figures.push({ text: numeral.text.trim(), basis: numeral.basis, notShown: Boolean(numeral.notShown), ...count });
  }
  return { tableCalls: [...tables].sort((a, b) => a - b), figures };
}
