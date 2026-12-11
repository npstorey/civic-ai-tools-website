/**
 * The cited values, from a run's trace into its record (CV2a, website #837; D1 = accepted, the output format's
 * precedent; CV1a-1 = A, CV1a-5 = A, CV1a-13 = A; bundle revision 6 rows 14 to 21).
 *
 * THE ATTRIBUTE. A run whose delivered answer carries at least one cited value states the list on its root span as
 * `analysis.cited_values` (`CITED_VALUES_ATTRIBUTE`), JSON text of the entries `{ n, value, shown, call, row, column,
 * places }`, written by the route when the run completes. A run with no cited value states none. The attribute stays in
 * the signed trace, a second copy of the list beside the record's, as `analysis.output_format_result` does (S5).
 *
 * THE RECORD. At publish the packager writes `extensions["org.civicaitools.cited-values"] = { values }` from the root
 * span and from nothing else: a key of that name in the request is replaced, and removed when the root span states no
 * list. A request with no such key from a run that states none is handed back untouched, the same object, so a record
 * whose answer cites nothing is byte for byte what it was before this existed.
 *
 * THE CHECK, before anything is stored or signed (`CitedValuesError`, refused by the publish route as
 * `cited_values_invalid`): the attribute is JSON of a non-empty list; each entry carries exactly the seven keys in that
 * order; `n` runs 1, 2, 3 in the order of each entry's first place; `value` is text, a number or a boolean; `shown` is
 * text of at least one character; `call` names an entry of the request's calls that a source answered and that is not
 * marked failed, never one of the site's own steps; `row` is a position not past that call's row count where the call
 * states one; `column` is text of at least one character; `places` is a non-empty list of `[start, end]` UTF-8 byte
 * offsets into the request's `output`, in order, no two overlapping across the list, and the bytes of `output` at each
 * are exactly `shown`. Where `output` is a BlobRef the bytes are not here to read, and the places are not checked
 * against them.
 */
// The leaf module, not `step.ts`: the publish path must not reach the model-calling loop (`entry.ts`).
import { CITE_VALUES_TOOL_NAME, type CitedValueEntry } from './entry.ts';

/** The root-span attribute (D1). */
export const CITED_VALUES_ATTRIBUTE = 'analysis.cited_values';
/** The record's key (CV1a-1 = A): `extensions["org.civicaitools.cited-values"] = { values }`. */
export const CITED_VALUES_EXTENSION_KEY = 'org.civicaitools.cited-values';
/** The publish route's code for a list the check refuses (its reader text is the route's). */
export const CITED_VALUES_INVALID_CODE = 'cited_values_invalid';

/** A root-span `analysis.cited_values` the check refuses. */
export class CitedValuesError extends Error {
  constructor(message: string) {
    super(`${CITED_VALUES_ATTRIBUTE}: ${message}`);
    this.name = 'CitedValuesError';
  }
}

/** The root-span attribute for a run's list; none for an empty list. */
export function citedValuesAttributes(values: readonly CitedValueEntry[]): Record<string, string> {
  if (values.length === 0) return {};
  return {
    [CITED_VALUES_ATTRIBUTE]: JSON.stringify(
      values.map((v) => ({ n: v.n, value: v.value, shown: v.shown, call: v.call, row: v.row, column: v.column, places: v.places })),
    ),
  };
}

type SpanLike = { parentSpanId?: unknown; attributes?: Array<{ key?: unknown; value?: { stringValue?: unknown } }> };

function rootSpan(trace: unknown): SpanLike | undefined {
  const spans = (trace as { resourceSpans?: Array<{ scopeSpans?: Array<{ spans?: unknown }> }> } | null | undefined)
    ?.resourceSpans?.[0]?.scopeSpans?.[0]?.spans;
  if (!Array.isArray(spans)) return undefined;
  return (spans as SpanLike[]).find((s) => s && !s.parentSpanId);
}

const ENTRY_KEYS = ['n', 'value', 'shown', 'call', 'row', 'column', 'places'] as const;
const SITE_STEPS = new Set(['load_source', 'find_source', 'present_result', CITE_VALUES_TOOL_NAME]);
const isPosition = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1;
const isOffset = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

/** A call of the request, as the check reads it. */
export interface CallForCheck {
  name: string;
  operationType?: string;
  failed?: boolean;
  resultSummary?: { rows: number };
}

/** The list the run's root span states, checked; undefined when it states none. `output` is the request's answer. */
export function citedValuesOfTrace(trace: unknown, output: unknown, calls: readonly CallForCheck[]): CitedValueEntry[] | undefined {
  const attribute = rootSpan(trace)?.attributes?.find((a) => a?.key === CITED_VALUES_ATTRIBUTE);
  if (!attribute) return undefined;
  const fail = (problem: string): never => {
    throw new CitedValuesError(problem);
  };
  const text = attribute.value?.stringValue;
  if (typeof text !== 'string') return fail('is not text');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return fail('is not JSON');
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return fail('is not a list of at least one entry');
  const bytes = typeof output === 'string' ? Buffer.from(output, 'utf8') : undefined;
  let lastEnd = -1;
  const firstStarts: number[] = [];
  const all: Array<[number, number]> = [];
  parsed.forEach((entry: unknown, i) => {
    const at = `entry ${i + 1}`;
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return fail(`${at} is not an object`);
    const e = entry as Record<string, unknown>;
    if (Object.keys(e).join(',') !== ENTRY_KEYS.join(',')) return fail(`${at} does not carry exactly n, value, shown, call, row, column, places in that order`);
    if (e.n !== i + 1) return fail(`${at} is not numbered ${i + 1}`);
    if (!['string', 'number', 'boolean'].includes(typeof e.value) || (typeof e.value === 'number' && !Number.isFinite(e.value))) {
      return fail(`${at} value is not text, a number or a boolean`);
    }
    if (typeof e.shown !== 'string' || e.shown.length === 0) return fail(`${at} shown is not text of at least one character`);
    if (!isPosition(e.call) || !isPosition(e.row)) return fail(`${at} call or row is not a position`);
    const call = calls[e.call - 1];
    if (!call) return fail(`${at} names no call of the request`);
    if (call.failed || SITE_STEPS.has(call.operationType ?? '') || SITE_STEPS.has(call.name)) return fail(`${at} names a call no source answered`);
    if (call.resultSummary && e.row > call.resultSummary.rows) return fail(`${at} row is past the call's rows`);
    if (typeof e.column !== 'string' || e.column.length === 0) return fail(`${at} column is not text`);
    if (!Array.isArray(e.places) || e.places.length === 0) return fail(`${at} has no place`);
    const shownBytes = Buffer.from(e.shown, 'utf8');
    for (const place of e.places as unknown[]) {
      if (!Array.isArray(place) || place.length !== 2 || !isOffset(place[0]) || !isOffset(place[1]) || place[1] - place[0] !== shownBytes.length) {
        return fail(`${at} has a place that is not [start, end] around shown`);
      }
      if (bytes && !bytes.subarray(place[0], place[1]).equals(shownBytes)) return fail(`${at} has a place whose bytes in output are not shown`);
      if (bytes && place[1] > bytes.length) return fail(`${at} has a place past the end of output`);
      all.push([place[0], place[1]]);
    }
    const starts = (e.places as Array<[number, number]>).map((p) => p[0]);
    if (starts.some((s, k) => k > 0 && s <= starts[k - 1])) return fail(`${at} places are not in order`);
    firstStarts.push(starts[0]);
  });
  if (firstStarts.some((s, k) => k > 0 && s <= firstStarts[k - 1])) return fail('the entries are not numbered in the order of their first places');
  all.sort((a, b) => a[0] - b[0]);
  for (const [start, end] of all) {
    if (start < lastEnd) return fail('two places overlap');
    lastEnd = end;
  }
  return parsed as CitedValueEntry[];
}

/**
 * The extensions a record carries, given the request's, the run's trace, its answer and its calls: the request's, with
 * `org.civicaitools.cited-values` written from the root span (replacing one the request carried) or, when the root span
 * states no list, removed. Untouched, the same object, when neither names one.
 */
export function withCitedValuesExtension(
  extensions: Record<string, unknown> | undefined,
  trace: unknown,
  output: unknown,
  calls: readonly CallForCheck[],
): Record<string, unknown> | undefined {
  const values = citedValuesOfTrace(trace, output, calls);
  const requested = extensions !== undefined && Object.hasOwn(extensions, CITED_VALUES_EXTENSION_KEY);
  if (!values && !requested) return extensions;
  const rest = Object.fromEntries(Object.entries(extensions ?? {}).filter(([key]) => key !== CITED_VALUES_EXTENSION_KEY));
  if (!values) return Object.keys(rest).length > 0 ? rest : undefined;
  return { ...rest, [CITED_VALUES_EXTENSION_KEY]: { values } };
}
