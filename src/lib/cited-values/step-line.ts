/**
 * The citing step's line (CV3b, Sprint CV-1, website #837; W10 = A, F_W10 = B, W17 = B, D8 = A, W16 = B): what a
 * reader reads as the outcome of a `cite_values` call, on the record page's steps and section D, in a Sandbox session's
 * step view, and on a finished live answer's card. Pure and browser-safe.
 *
 * WHAT IS COUNTED (D8 = A). The record states the step's outcome (`tool.cite_outcome` on the call's span; on a run, the
 * call's `citeOutcome`) and no counts, so every count here is read from the request the record keeps: the call's
 * arguments, `queries[].arguments` on the record page and the call's `args` on a run.
 *   - {m}, the values the AI named: the request's distinct locations, a location being a `{ call, row, column }`
 *     triple. A cell the AI names twice in one request is one location (W4_same_cell = A: one cell, one entry, counted
 *     once). A location that does not fit the parameters is counted once for each time it stands in the request. Each
 *     citing call is its own step and its own line: a step called more than once counts each call's request alone.
 *   - {k}, the values read: equal to {m} for an `accepted` call (every location read) and stated only then.
 *   - {j}, the values not read: never stated. For a `partly-accepted` call the record does not say how many were read,
 *     so the line states {m} and says that some, not all, were read (X1.a.part.*, drafted from X1.a.some.*).
 *   - `refused`: X1.a.none.b, no count.
 * A call whose outcome is not stated, or a request this cannot read, has no line here; its reader keeps its own.
 */
import { citedWord, type CitedWordSurface } from './words.ts';
import { CITE_VALUES_TOOL_NAME } from './entry.ts';
import { attributeValue, toolSpansOf } from '../evidence/query-step.ts';

/** The outcomes the step records (harness 0.17.0's `CITE_OUTCOMES`). */
export type CiteStepOutcome = 'accepted' | 'partly-accepted' | 'refused';

const isPosition = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1;
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Whether a location fits the step's parameters: exactly `{ call, row, column }` (as `step.ts` reads it). */
function fits(location: unknown): location is { call: number; row: number; column: string } {
  return isObject(location) && Object.keys(location).length === 3 && isPosition(location.call) && isPosition(location.row) && typeof location.column === 'string';
}

/** {m}: the request's distinct locations (this file's header); null for a request with no list of citations. */
export function locationsNamed(args: unknown): number | null {
  const citations = isObject(args) ? args.citations : undefined;
  if (!Array.isArray(citations)) return null;
  const distinct = new Set<string>();
  let unfit = 0;
  for (const location of citations) {
    if (fits(location)) distinct.add(JSON.stringify([location.call, location.row, location.column]));
    else unfit += 1;
  }
  return distinct.size + unfit;
}

export const isCiteOutcome = (v: unknown): v is CiteStepOutcome => v === 'accepted' || v === 'partly-accepted' || v === 'refused';

/** Whether a call is the citing step: its operation type, or its name, is `cite_values`. */
export function isCitingCall(call: { name?: string; tool?: string; operationType?: string }): boolean {
  return call.operationType === CITE_VALUES_TOOL_NAME || call.name === CITE_VALUES_TOOL_NAME || call.tool === CITE_VALUES_TOOL_NAME;
}

/**
 * The line for one citing call, or null when its outcome is not stated or its request cannot be counted. `rounds`: the
 * surface's steps are rounds, so what the AI named is a request (X1.a.part.many.round).
 */
export function citeStepLine(args: unknown, outcome: unknown, surface: CitedWordSurface, rounds: boolean): string | null {
  if (!isCiteOutcome(outcome)) return null;
  if (outcome === 'refused') return citedWord('X1.a.none.b', {}, surface);
  const m = locationsNamed(args);
  if (m === null || m === 0) return null;
  if (outcome === 'accepted') return m === 1 ? citedWord('X1.a.all.one', {}, surface) : citedWord('X1.a.all.many', { k: m }, surface);
  return rounds ? citedWord('X1.a.part.many.round', { m }, surface) : citedWord('X1.a.part.many', { m }, surface);
}

// --- The record's outcomes, from its trace -------------------------------------------------------------------------

/**
 * Each citing call's outcome as the record's trace states it, by the call's position in `queries[]` (from 0). The loop
 * opens one `mcp_tool_call` span per call, in call order (`readRefusalsFromTrace`'s pairing); a trace whose tool spans
 * do not pair one to one with the calls, or whose span at a citing call's position names another tool, states nothing
 * here, so no line is drawn from it.
 */
export function citeOutcomesOfTrace(queries: ReadonlyArray<{ tool?: string; operationType?: string }>, trace: unknown): ReadonlyMap<number, CiteStepOutcome> {
  const out = new Map<number, CiteStepOutcome>();
  if (!queries.some(isCitingCall)) return out;
  const spans = toolSpansOf(trace);
  if (spans === null || spans.length !== queries.length) return out;
  for (let i = 0; i < queries.length; i++) {
    if (!isCitingCall(queries[i])) continue;
    if (attributeValue(spans[i], 'tool.name')?.stringValue !== CITE_VALUES_TOOL_NAME) return new Map();
    const outcome = attributeValue(spans[i], 'tool.cite_outcome')?.stringValue;
    if (isCiteOutcome(outcome)) out.set(i, outcome);
  }
  return out;
}
