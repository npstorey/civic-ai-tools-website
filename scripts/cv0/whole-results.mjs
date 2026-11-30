/**
 * Each whole result kept beside its answer (CV0), and the row numbers part 2's by-number way adds.
 *
 * WHAT IS KEPT. For every call a row's transport answers, the result exactly as the transport returned it, before any
 * row numbering and before the loop bounds it for the AI: named by the call's position in the run (from 1, the site's
 * own steps counted, the number the loop shows the AI), with its sha256 and its length. The position is the loop's
 * own: the `tool_start` event that precedes the call (`priorCalls.length + 1`), read when the transport is entered.
 *
 * WHAT COUNTS A ROW. A row is counted only when every source call it made that did not fail has its whole result kept,
 * written to disk, and read back with the recorded sha256 and length (`wholeResultsOf`, `keepRowWholeResults`,
 * `verifyWholeResults`). A row missing any is listed with its reason and not counted.
 *
 * ROW NUMBERS (by-number, `numberRows`). The transport adds `rowNumberField: k`, k the row's position in the whole
 * result from 1, as the first key of each row of a row-shaped result, in what the loop receives and the AI is shown.
 * A result whose rows already carry that key is passed unchanged, and the collision is recorded. The kept whole
 * result is the source's, unnumbered.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { rowsOfResult } from '../../src/lib/output-format/plain-map.ts';

/** The operation types of the site's own steps: no transport answers them. */
const SITE_STEP_TYPES = ['load_source', 'find_source', 'present_result'];

const sha256Of = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

/** The result with each row numbered under `field`, or unchanged when it is not rows or a row already has the key. */
export function numberRows(text, field) {
  const rows = rowsOfResult(text);
  if (!rows) return { text, numbered: false, collision: false };
  if (rows.some((row) => Object.hasOwn(row, field))) return { text, numbered: false, collision: true };
  const numbered = rows.map((row, k) => ({ [field]: k + 1, ...row }));
  const parsed = JSON.parse(text);
  return { text: JSON.stringify(Array.isArray(parsed) ? numbered : { ...parsed, data: numbered }), numbered: true, collision: false };
}

/**
 * A keeper for one row. `onEvent` goes to the loop; `wrap(transport, transform)` is the row's transport, which keeps
 * what `transport` returned at the call's position and hands the loop `transform(result, position)` (the result itself
 * when there is no transform).
 */
export function createWholeResultKeeper() {
  let position;
  const kept = new Map();
  return {
    onEvent(event) {
      if (event.type === 'tool_start') position = event.priorCalls.length + 1;
    },
    wrap(transport, transform) {
      return async (name, args) => {
        const at = position;
        const result = await transport(name, args);
        kept.set(at, result);
        return transform ? transform(result, at) : result;
      };
    },
    get(at) {
      return kept.get(at);
    },
    positions() {
      return [...kept.keys()].sort((a, b) => a - b);
    },
  };
}

/** Whether a call record is a source's call (not one of the site's own steps). */
export function isSourceCall(call) {
  return !SITE_STEP_TYPES.includes(call.operationType ?? '') && !SITE_STEP_TYPES.includes(call.name);
}

/**
 * The whole results a row must keep, and what it lacks: every source call that did not fail, by position, with its
 * sha256 and length. `problems` names each call whose whole result was not kept.
 */
export function wholeResultsOf(toolCalls, keeper) {
  const entries = [];
  const problems = [];
  toolCalls.forEach((call, index) => {
    const at = index + 1;
    if (!isSourceCall(call) || call.failed) return;
    const text = keeper.get(at);
    if (typeof text !== 'string') {
      problems.push(`call ${at} (${call.name}): no whole result was kept`);
      return;
    }
    entries.push({ call: at, name: call.name, sha256: sha256Of(text), chars: text.length, bytes: Buffer.byteLength(text, 'utf8') });
  });
  return { entries, problems };
}

/** Write each kept result under `dir`, as `<prefix>call-<n>.txt`; returns the entries with their file names. */
export function writeWholeResults(dir, prefix, entries, keeper) {
  mkdirSync(dir, { recursive: true });
  return entries.map((entry) => {
    const file = `${prefix}call-${entry.call}.txt`;
    writeFileSync(join(dir, file), keeper.get(entry.call), 'utf8');
    return { ...entry, file };
  });
}

/**
 * One row's whole results kept beside its results file: written under `dir` and read back. `result.wholeResults`
 * (`wholeResultsOf`'s answer) becomes the written entries, each `file` named relative to `dir`'s parent. Returns the
 * reasons the row is not counted: empty when every whole result was kept, written and read back as recorded.
 */
export function keepRowWholeResults(result, keeper, dir, prefix) {
  const { entries, problems } = result.wholeResults;
  const reasons = [...problems];
  let written = [];
  if (reasons.length === 0) {
    try {
      written = writeWholeResults(dir, prefix, entries, keeper);
      reasons.push(...verifyWholeResults(dir, written));
    } catch (error) {
      reasons.push(`the whole results could not be written: ${error.message}`);
    }
  }
  result.wholeResults = written.map((entry) => ({ ...entry, file: `${basename(dir)}/${entry.file}` }));
  return reasons;
}

/** Read each written result back: a problem for each file that is absent or whose bytes do not hash and measure as recorded. */
export function verifyWholeResults(dir, entries) {
  const problems = [];
  for (const entry of entries) {
    let text;
    try {
      text = readFileSync(join(dir, entry.file), 'utf8');
    } catch {
      problems.push(`call ${entry.call}: ${entry.file} could not be read back`);
      continue;
    }
    if (sha256Of(text) !== entry.sha256) problems.push(`call ${entry.call}: ${entry.file} does not hash to the recorded sha256`);
    else if (text.length !== entry.chars) problems.push(`call ${entry.call}: ${entry.file} is not the recorded length`);
  }
  return problems;
}
