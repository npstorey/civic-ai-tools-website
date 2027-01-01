/**
 * How a `tools/call` response says the data source refused the call (#429).
 *
 * MCP has two ways to say it, and a client that reads only one of them records
 * the other as an answer:
 *
 *   - The JSON-RPC `error` member: the request failed. `McpErrorEnvelope`
 *     carries the server's message exactly as the client always has. The
 *     classifier reads that message (a source that says it "timed out" is
 *     recorded `timeout`), which is not changed here (Wave N11 P3's
 *     non-goals). The client's session retry does not read it: since sprint
 *     238 (ruling D5) the retry is decided by the HTTP status and the JSON-RPC
 *     code alone, and a JSON-RPC error in a 200 body is never retried.
 *   - A `result` carrying `isError: true`: the MCP specification's tool-level
 *     failure — the tool ran, and reports that it could not do what was asked.
 *     Until Wave N11 P3 nothing in this repository read the flag, so both
 *     senders handed the refusal's text to the model as data, and every reader
 *     of the record — the signed package's `queries[]` and `dataSources[]`
 *     included — recorded the call as answered.
 *
 * `McpErrorResult` records the flag by its STRUCTURE, never by its words (Wave
 * N11 ruling R1). MCP gives the flag no kind, and reading the source's prose
 * through the classifier's matchers would sign a refusal worded "unavailable"
 * as `unavailable`. So it carries `code: 'generic'`, which `classifyStreamError`
 * returns before it reads any message, and the loop records
 * `failureKind: 'unknown'`. Its message is fixed and holds none of the source's
 * text, which keeps two things true by construction rather than by each
 * reader's care: the SSE branch's parse failure cannot take its place; and no
 * word the source chose can reach the model, the trace or the signed package
 * through the error. The client's session retry cannot fire on a refusal
 * either, for a reason that does not depend on this message: it reads no
 * message at all, only the HTTP status and the JSON-RPC code (sprint 238,
 * ruling D5), and a refusal arrives in a 200. The source's text is kept
 * nowhere: `client.ts` logs an answer's size and never its words (#503).
 *
 * `SourceStoppedError` is a third shape, and it is read by structure too
 * (website #927): an `isError: true` result carrying the mark the site's own
 * bridge writes (`SOURCE_STOPPED_META_KEY`, `./hosting/bridge-source.ts`) when a
 * hosted source has stopped sending. Only the bridge reads the source's words.
 * The client passes `stoppedSource` for the sources whose bridge writes the
 * mark (`hostedSourceStop`) and for no other, so a mark any other server sends
 * is not read. It is not an `isSourceRefusal`: the model gets words of its own.
 *
 * `isSourceRefusal` is how `describeToolFailureForLlm` tells a failure the source
 * ANSWERED with from one that happened on this side (Wave N11 ruling R6). It
 * reads a marker both classes carry rather than `instanceof`, so it does not
 * depend on there being one instance of this module.
 *
 * Every `tools/call` sender in this repository routes a result through
 * `throwIfErrorResult`; `tool-call-senders.test.ts` derives the senders from
 * `git ls-files` and holds each one to it.
 *
 * Pure and dependency-free, in erasable TypeScript only: `streaming.ts` imports
 * it and reaches client bundles, and `scripts/eval-models.mjs` imports it under
 * Node's type stripping.
 */

/** The two shapes a source's refusal takes on the wire. */
export type SourceRefusalShape = 'error-envelope' | 'error-result';

/**
 * The message every `McpErrorResult` carries. Fixed, and free of every word the
 * parse rewrite and the classifier's matchers read (`tool-call-failure.test.ts`
 * holds it to that). The client's session retry reads no message, only the
 * HTTP status and the JSON-RPC code (sprint 238, ruling D5).
 */
export const ERROR_RESULT_MESSAGE = 'The data source answered this tool call with a result marked isError: true.';

/** A JSON-RPC `error` member in answer to `tools/call`. Its message is the source's, unchanged. */
export class McpErrorEnvelope extends Error {
  readonly sourceRefusal: SourceRefusalShape = 'error-envelope';

  constructor(message: string | undefined) {
    super(message);
    this.name = 'McpErrorEnvelope';
  }
}

/** A `tools/call` result carrying `isError: true`, recorded by its structure. */
export class McpErrorResult extends Error {
  readonly sourceRefusal: SourceRefusalShape = 'error-result';
  /** Read by `classifyStreamError` before any message: `generic`, so the loop records `unknown`. */
  readonly code = 'generic';

  constructor() {
    super(ERROR_RESULT_MESSAGE);
    this.name = 'McpErrorResult';
  }
}

/** The `_meta` key of the bridge's mark on a result: `{ sent: boolean, until: <ISO time> }`. */
export const SOURCE_STOPPED_META_KEY = 'org.civicaitools/source-stopped';

/**
 * A hosted source that has stopped sending, until `until` (website #927). Either this call is the one its data service
 * refused (`sent: true`, recorded `unavailable`), or the bridge answered it and sent nothing (`sent: false`, recorded
 * `refused_before_send`). Its message is fixed.
 */
export class SourceStoppedError extends Error {
  readonly code = 'mcp_unavailable' as const;
  readonly sent: boolean;
  readonly until: string;
  /** The source's name as a reader reads it. */
  readonly source: string;

  constructor(source: string, mark: { sent: boolean; until: string }) {
    super('The hosted source is unavailable: no request is sent to it for now.');
    this.name = 'SourceStoppedError';
    this.source = source;
    this.sent = mark.sent;
    this.until = mark.until;
  }
}

/** The bridge's mark on a result, or null for a result with none or with one that is not of the mark's shape. */
function stoppedMark(result: object): { sent: boolean; until: string } | null {
  const mark = (result as { _meta?: Record<string, unknown> | null })._meta?.[SOURCE_STOPPED_META_KEY];
  if (mark === null || typeof mark !== 'object') return null;
  const { sent, until } = mark as { sent?: unknown; until?: unknown };
  if (typeof sent !== 'boolean' || typeof until !== 'string') return null;
  const time = Date.parse(until);
  return Number.isNaN(time) || new Date(time).toISOString() !== until ? null : { sent, until };
}

/**
 * Throw when a `tools/call` result carries `isError: true`; return otherwise. The error is `McpErrorResult`, or, for a
 * source whose bridge marks its results (`stoppedSource`, its reader name) and a result that holds the mark,
 * `SourceStoppedError`.
 */
export function throwIfErrorResult(result: unknown, stoppedSource?: string): void {
  if (result !== null && typeof result === 'object' && (result as { isError?: unknown }).isError === true) {
    const mark = stoppedSource === undefined ? null : stoppedMark(result);
    if (mark !== null) throw new SourceStoppedError(stoppedSource as string, mark);
    throw new McpErrorResult();
  }
}

/** Whether an error is a refusal the source answered with, in either shape. */
export function isSourceRefusal(error: unknown): boolean {
  if (error === null || typeof error !== 'object') return false;
  const shape = (error as { sourceRefusal?: unknown }).sourceRefusal;
  return shape === 'error-envelope' || shape === 'error-result';
}
