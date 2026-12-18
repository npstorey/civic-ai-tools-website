/**
 * Where a source's result holds its rows: the one rule every reader of the row shape calls (CV-S S1, website `#857`;
 * the rulings G1-3, G1-4 and G1-5).
 *
 * THE READERS. Eight sites read a result as rows, and each finds them through `findRows`:
 *   1. `summarizeToolResult` (`model-loop/run-tool-loop.ts`): the record's `resultSummary` and the span's
 *      `tool.response_rows`;
 *   2. `truncateToolResult` with `boundedRows` (the same file): the per-call bound drops whole rows, and writes the
 *      kept ones back where they were read (`withRowsAt`);
 *   3. `rowsShown` (the same file): how many rows the model was shown, for the citing step;
 *   4. `rawRowsOf` (`cited-values/raw-json.ts`): the rows with every number as the source wrote it;
 *   5. `numberRowsForModel` (`cited-values/step.ts`): the rows numbered for the model, written back where they were
 *      read (`withRowsAt`);
 *   6. the citing step's `callsWithRows` and `readLocation` (the same file, through `rawRowsOf`);
 *   7. `rowsOfResult` (`output-format/plain-map.ts`);
 *   8. the map step's `callsWithRows` and `present` (`output-format/present-step.ts`, through `rowsOfResult`).
 * `rows.test.ts` beside this file feeds all eight the same inputs; `one-copy.test.ts` fails on a second copy of the
 * rule anywhere in the tracked code.
 *
 * THE RULE. With no declaration, today's rule: a result that is a list is the rows, and otherwise an object's own
 * member `data` is, when it is a list. With a declaration, the rows are the list at the declared path and nowhere
 * else: each name in the path is an own member of an object, and `[]` names the result itself. Either way a list is
 * rows only when every element is an object that is not a list (G1-5): a list of text, of numbers or of lists is not
 * rows, and neither is a list that mixes objects with anything else. An empty list is rows, none of them.
 *
 * "An object" is a JSON object as either parser builds it (`JSON.parse`, or `parseRaw` in `cited-values/raw-json.ts`):
 * its prototype is `Object.prototype` (or null). A `RawNumber`, which `parseRaw` builds for a number, is not one.
 *
 * THE DECLARATION. `{ rows: [...] }`, a path, in the form an inventory member takes, and, where the source answers
 * rows only when asked, `json`: the argument the site sets to ask. The table and its lookup are in `declarations.ts`
 * beside this file (CV-S S2), keyed by source and upstream tool name. The loop asks it once for each source call
 * (`rowsDeclarationForTool`) and hands the answer to every reader of that call's result.
 */

/** Where a tool's result holds its rows: the path of member names to the list (`[]`, the result itself). */
export interface RowsDeclaration {
  readonly rows: readonly string[];
  /** The argument, and its value, the site sets on the call in a run with a step that reads rows (G0-3, G1-7). */
  readonly json?: { readonly argument: string; readonly value: string };
  /**
   * The members the source writes beside its rows when it kept fewer rows than it was sent (CV-S S2F, F2): `truncated`,
   * `true` on such a result, and `originalCount`, the count it was sent. Read by `serverCutOf` only.
   */
  readonly cut?: { readonly truncated: string; readonly originalCount: string };
}

/** Today's rule, for a result that is not a list: the member `data`. */
const TODAYS_MEMBER: readonly string[] = Object.freeze(['data']);
const THE_RESULT_ITSELF: readonly string[] = Object.freeze([]);

/** Whether a parsed value is a JSON object: not null, not a list, not a `RawNumber` (G1-5's element test). */
export function isRowObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** The value at `path` under `root`, each step an own member of an object; `undefined` where a step is missing. */
function valueAt(root: unknown, path: readonly string[]): unknown {
  let at = root;
  for (const name of path) {
    if (!isRowObject(at) || !Object.hasOwn(at, name)) return undefined;
    at = at[name];
  }
  return at;
}

/**
 * The rows of a parsed result, and the path they were read at, by the rule in this file's header; `undefined` when the
 * result is not rows. `parsed` is the result as `JSON.parse` or `parseRaw` built it.
 */
export function findRows(parsed: unknown, declaration?: RowsDeclaration): { rows: Record<string, unknown>[]; path: readonly string[] } | undefined {
  const path = declaration ? declaration.rows : Array.isArray(parsed) ? THE_RESULT_ITSELF : TODAYS_MEMBER;
  const list = valueAt(parsed, path);
  if (!Array.isArray(list) || !list.every(isRowObject)) return undefined;
  return { rows: list, path };
}

/**
 * The source's own cut of a parsed result (CV-S S2F, F2; the seat's ruling F2 = A): where the declaration names the
 * members a source writes beside its rows when it cut them (`cut`), and the object that holds the rows carries both, the
 * first `true` and the second a whole number larger than the rows kept, the rows kept and the count the source was
 * sent. `undefined` otherwise, a result with no declaration or not rows included. The record's `resultSummary` stays the
 * rows kept; this is a separate fact, read for the notebook's step text (`ToolCallRecord.serverCut`).
 */
export function serverCutOf(parsed: unknown, declaration?: RowsDeclaration): { kept: number; of: number } | undefined {
  const cut = declaration?.cut;
  if (!cut) return undefined;
  const found = findRows(parsed, declaration);
  if (!found || found.path.length === 0) return undefined;
  const holder = valueAt(parsed, found.path.slice(0, -1));
  if (!isRowObject(holder)) return undefined;
  const truncated = Object.hasOwn(holder, cut.truncated) ? holder[cut.truncated] : undefined;
  const of = Object.hasOwn(holder, cut.originalCount) ? holder[cut.originalCount] : undefined;
  const kept = found.rows.length;
  if (truncated !== true || typeof of !== 'number' || !Number.isInteger(of) || of <= kept) return undefined;
  return { kept, of };
}

/**
 * `root` with the list at `path` replaced by `rows`: every other member as it was, in its order (a `__proto__` member
 * included, as data). `path` is one `findRows` returned for `root`; `[]` answers `rows` itself.
 */
export function withRowsAt(root: unknown, path: readonly string[], rows: unknown[]): unknown {
  if (path.length === 0) return rows;
  const [name, ...rest] = path;
  const object = root as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const member of Object.keys(object)) {
    const value = member === name ? withRowsAt(object[member], rest, rows) : object[member];
    Object.defineProperty(out, member, { value, enumerable: true, writable: true, configurable: true });
  }
  return out;
}
