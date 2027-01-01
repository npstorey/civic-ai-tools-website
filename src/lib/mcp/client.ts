import {
  buildMcpRegistry,
  isHostedServer,
  McpConfigurationError,
  npmPackageVariantInForce,
  readMcpEnvFromProcess,
  routeToolCall,
  withSelection,
  type HostedMcpServer,
  type McpRegistry,
  type McpRegistryEnv,
  type McpServerConfig,
} from './registry.ts';
// The loader serves the loaded router to the dispatch (`served-sources.ts`, S6 B3) when it is evaluated, so it is
// evaluated before this module's registry is built below: every call this client sends is dispatched over it.
import './inventory.ts';
import { civicRouter, type SourceSelection } from '@typedstandards/civic-typed-router';
import { AsyncLocalStorage } from 'node:async_hooks';
import { McpErrorEnvelope, throwIfErrorResult } from './tool-call-failure.ts';
import { BASE_READ_KEPT_MS } from './base-check.ts';
import { errorLogFacts } from '../streaming.ts';
import { readerSourceName } from '../sources/source-name.ts';

const MCP_TIMEOUT_MS = 45_000; // 45-second timeout for MCP server requests

// M9.1: multi-MCP routing.
//
// The website talks to more than one MCP server (Socrata + Google Data
// Commons). Tool calls route to the correct server based on tool name via
// the registry in `./registry.ts`.
//
// Session handling is intentionally flexible because the two servers use
// different dialects of the MCP spec. The spec says the `mcp-session-id`
// header is OPTIONAL: servers MAY issue one on `initialize`, and clients
// MUST echo it back on subsequent requests only when it exists.
//
// - Socrata is stateful: `initialize` returns `mcp-session-id`, every
//   `tools/call` must carry it back, and a server restart invalidates the
//   session (which we detect and re-initialize on).
// - Data Commons' hosted HTTPS endpoint at api.datacommons.org/mcp is
//   stateless: `initialize` succeeds with no session header, and tool calls
//   carry only Content-Type + Accept + the `X-API-Key` registry header.
//
// Each server's state therefore tracks both whether we've initialized and
// whether that initialization produced a session id. Tool-call header
// construction is factored into `buildMcpRequestHeaders` so it can be unit
// tested against a stateless server config without network I/O.
//
// Sprint 238 (website #537, #467; rulings D3 to D7): the client speaks both
// protocol eras. The specification's terms (`basic/versioning`, Terminology):
// a MODERN server (revision 2026-07-28 and later) takes its version, the
// client's identity and capabilities in every request's `_meta`, with no
// handshake and no session; a LEGACY server (2025-11-25 and earlier) expects
// the `initialize` handshake the client has always sent.
//
// - Era detection (D4). The first contact with an origin is `server/discover`.
//   A `DiscoverResult` (an array `supportedVersions` and an object
//   `capabilities`) means modern, and its `instructions` stand in for the ones
//   `initialize` gives. A 400 carrying `UnsupportedProtocolVersionError`
//   (-32022) means modern too: the probe is sent once more with a version from
//   its `supported` list that this client implements. Anything else means
//   legacy — another 4xx, a 5xx, a 200 that is not a `DiscoverResult` (a legacy
//   server may answer an unknown request under legacy semantics, so a 200 alone
//   says nothing), a body that does not parse. The era is cached per origin for
//   the life of the process and probed again, once, when a cached assumption
//   fails.
// - A 401 is never an era signal (D7): nothing is cached and nothing falls
//   back, and the error names authentication. It still classifies as the
//   source being unavailable (`classifyStreamError`), which is the kind a
//   record carries.
// - The legacy branch (D5) is today's exchange, plus one
//   `notifications/initialized` after `initialize` and an
//   `MCP-Protocol-Version` header with the agreed version on every later
//   request. It starts a new session once when a request that carried a
//   session id is answered 400 or 404 (#467), read from the HTTP status and
//   the JSON-RPC code, never from an error's words.
// - Nothing new reaches a record (D6). The era is an operator fact and goes to
//   the log alone.
//
// Callers see none of this: `callMcpTool` and `callMcpPrompt` resolve to a
// string or throw, and `getServerInstructions` returns text or null, whichever
// era answers (D3). Nothing outside this file reads the era.
//
// S2-B P3R (npstorey/civic-ai-tools#309; router 0.9.0, ADR-0033 amendment 4):
// what each server reports about itself, `serverInfo`'s `name` and `version`,
// is kept on its state: from `initialize`'s result in the older era, from the
// `DiscoverResult`'s `_meta['io.modelcontextprotocol/serverInfo']` in the
// newer. `readServerTools` sends `tools/list`, following `nextCursor` to the
// last page, for the base check (`./base-check.ts`). A run's reads of
// `serverInfo` are kept for that run alone (`startRunServerReads`).
//
// S2-B phase 2: an addressed server's report is kept no longer than the base
// check's bound (`BASE_READ_KEPT_MS`, five minutes). Past it, the next request
// first reads the report again: a new handshake, the session it replaces
// closed with `DELETE` once no call holds it (older era), or a new
// `DiscoverResult` (newer era). Within it, no request is added. A record
// states a server's report only from a handshake no older than the bound,
// which may be another run's: a handshake the run made or joined, or, on a
// session-keeping server, an answer in the run on the session such a handshake
// opened. One handshake is in flight per server at a time, so concurrent
// calls share one session and none is left open that the client does not
// hold.

// The process-wide registry, built once from the configuration as read at
// module load. A run's selection (R6 W1) narrows its offered set per call
// (`callMcpTool`'s options) and never replaces it.
const configured = readMcpEnvFromProcess();
const registry: McpRegistry = buildMcpRegistry(configured);

/** The modern protocol versions this client implements, most preferred first. */
const MODERN_PROTOCOL_VERSIONS: readonly string[] = ['2026-07-28'];
/**
 * The latest legacy revision (`basic/versioning`, Terminology: "`2025-11-25`
 * and earlier"). A version at or before it is spoken through `initialize`.
 */
const LAST_LEGACY_PROTOCOL_VERSION = '2025-11-25';
/** The version the legacy `initialize` asks for, unchanged (ruling D5). */
const LEGACY_INITIALIZE_VERSION = '2024-11-05';
const CLIENT_INFO = { name: 'civic-ai-tools-website', version: '1.0.0' };
const PROTOCOL_VERSION_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The JSON-RPC codes the specification reserves for itself and defines
 * (`basic/index`, Error Codes): `HeaderMismatch`, `MissingRequiredClientCapability`,
 * `UnsupportedProtocolVersion`. A 400 carrying one of them comes from a modern
 * server (`basic/transports/streamable-http`, Backward Compatibility).
 */
const MODERN_ERROR_CODES: ReadonlySet<number> = new Set([-32020, -32021, -32022]);
const UNSUPPORTED_PROTOCOL_VERSION = -32022;
const METHOD_NOT_FOUND = -32601;

type Era = { kind: 'modern'; version: string } | { kind: 'legacy' };

const eraByOrigin = new Map<string, Era>();
const probesInFlight = new Map<string, Promise<Era>>();

interface McpToolResult {
  content?: Array<{
    type: string;
    text?: string;
  }>;
  error?: string;
}

/** What a server reported about itself (`serverInfo`), each member only when it stated a string. */
export interface ReportedServerInfo {
  name?: string;
  version?: string;
}

interface ServerState {
  initialized: boolean;
  /** Session id issued by the server on `initialize`, or null if stateless. */
  sessionId: string | null;
  /**
   * Per-server `instructions` text captured from the `initialize` response's
   * `result.instructions` field (MCP spec, optional). Data Commons' hosted
   * endpoint returns a "Research Assistant" primer here that seeds the LLM
   * system prompt; Socrata returns nothing useful. Null until initialized or
   * when the server does not advertise any instructions. For a modern server
   * it is the `DiscoverResult`'s `instructions`.
   */
  instructions: string | null;
  /** Legacy: the version the server agreed in `initialize`, sent as `MCP-Protocol-Version`. */
  protocolVersion: string | null;
  /** Modern: whether this server's own `DiscoverResult` has been read. */
  discovered: boolean;
  /** What the server reported about itself on the handshake this state holds:
   *  `initialize`'s `serverInfo` (legacy) or the `DiscoverResult`'s (modern).
   *  Null until read, or when the server stated none. */
  serverInfo: ReportedServerInfo | null;
  /** When that report was read (`Date.now()`), by the handshake or the
   *  `DiscoverResult`; null until read. */
  readAt: number | null;
}

const serverState: Record<string, ServerState> = {};

function freshServerState(): ServerState {
  return { initialized: false, sessionId: null, instructions: null, protocolVersion: null, discovered: false, serverInfo: null, readAt: null };
}

function getServerState(server: McpServerConfig): ServerState {
  let state = serverState[server.sourceId];
  if (!state) {
    state = freshServerState();
    serverState[server.sourceId] = state;
  }
  return state;
}

function resetServerState(server: McpServerConfig): void {
  serverState[server.sourceId] = freshServerState();
}

// --- What a run read of each server's report ------------------------------------

/** One run's reads of `serverInfo`, by source id. */
export type RunServerReads = Map<string, ReportedServerInfo>;

const runServerReads = new AsyncLocalStorage<RunServerReads>();

/**
 * Open this run's record of `serverInfo` reads, for the rest of the calling
 * request's async context, and return it. A route calls it once, before it
 * composes, and reads it back when it builds `runRecord()`.
 */
export function startRunServerReads(): RunServerReads {
  const reads: RunServerReads = new Map();
  runServerReads.enterWith(reads);
  return reads;
}

/** Note `state`'s report as read by the current run, if a run is open, the
 *  server stated one, and, for an addressed server, it was read within the
 *  bound. */
function noteServerRead(server: McpServerConfig, state: ServerState): void {
  const reads = runServerReads.getStore();
  if (isBounded(server) && !withinBound(state)) return;
  if (reads && state.serverInfo) reads.set(server.sourceId, { ...state.serverInfo });
}

// --- How long a server's report is kept (S2-B phase 2) ---------------------------

/**
 * An addressed server of this registry, whose report a record states and the
 * base check reads: kept no longer than `BASE_READ_KEPT_MS`. A hosted source's
 * per-call copy (`callHostedSource`) is not one, and is never replaced here.
 */
function isBounded(server: McpServerConfig): boolean {
  return Object.hasOwn(registry.servers, server.sourceId) && registry.servers[server.sourceId] === server;
}

/** Whether `state`'s report was read no more than the bound ago. */
function withinBound(state: ServerState): boolean {
  return state.readAt !== null && Date.now() - state.readAt <= BASE_READ_KEPT_MS;
}

/** The calls in flight on each state, and the replaced states to close when their last call ends. */
const callsHolding = new WeakMap<ServerState, number>();
const closeWhenFree = new WeakSet<ServerState>();

function hold(state: ServerState): void {
  callsHolding.set(state, (callsHolding.get(state) ?? 0) + 1);
}

function release(server: McpServerConfig, state: ServerState): void {
  const left = (callsHolding.get(state) ?? 1) - 1;
  if (left > 0) {
    callsHolding.set(state, left);
    return;
  }
  callsHolding.delete(state);
  if (closeWhenFree.delete(state)) void closeSession(server, state);
}

/** Replace a server's state with a fresh one; the session it held is closed once no call holds it. */
function replaceState(server: McpServerConfig, replaced: ServerState): void {
  serverState[server.sourceId] = freshServerState();
  if (replaced.sessionId === null) return;
  if ((callsHolding.get(replaced) ?? 0) > 0) closeWhenFree.add(replaced);
  else void closeSession(server, replaced);
}

/**
 * Send one request to a server's address. Every request this client sends goes
 * through here (`client-does-not-follow-redirects.test.ts` holds the file to
 * it). The MCP client does not follow redirects: `fetch` rejects a redirect as
 * it rejects a server it cannot reach, and the caller fails the same way.
 */
function requestServer(server: McpServerConfig, init: Omit<RequestInit, 'redirect'>): Promise<Response> {
  return fetch(server.endpointUrl, { ...init, redirect: 'error' });
}

/**
 * Close a replaced session (2025-11-25 `basic/transports`, Session Management:
 * a client that no longer needs a session sends `DELETE` with its id). Not
 * awaited by any call; a failure is logged and fails nothing.
 */
async function closeSession(server: McpServerConfig, state: ServerState): Promise<void> {
  const { signal, clear } = createTimeoutSignal(MCP_TIMEOUT_MS);
  try {
    const response = await requestServer(server, { method: 'DELETE', headers: legacyHeaders(server, state), signal });
    await response.body?.cancel().catch(() => {});
    if (!response.ok) console.warn(`[MCP:${server.sourceId}] A replaced session was not closed:`, response.status);
  } catch (error) {
    console.warn(`[MCP:${server.sourceId}] Could not close a replaced session:`, errorLogFacts(error));
  } finally {
    clear();
  }
}

/** `serverInfo` as a result states it: each member only when it is a string. */
function reportedServerInfoOf(value: unknown): ReportedServerInfo | null {
  if (value === null || typeof value !== 'object') return null;
  const { name, version } = value as { name?: unknown; version?: unknown };
  const info: ReportedServerInfo = {
    ...(typeof name === 'string' ? { name } : {}),
    ...(typeof version === 'string' ? { version } : {}),
  };
  return info.name === undefined && info.version === undefined ? null : info;
}

/** A `DiscoverResult`'s `serverInfo`, carried in its `_meta`. */
function discoveredServerInfoOf(result: { _meta?: unknown }): ReportedServerInfo | null {
  const meta = result._meta;
  return meta !== null && typeof meta === 'object'
    ? reportedServerInfoOf((meta as Record<string, unknown>)['io.modelcontextprotocol/serverInfo'])
    : null;
}

/**
 * `components` with what each remote server the run read reported of itself
 * (S2-B P3R; route-identity C3 = B, C4 = A; ADR-0033 amendment 4; the seat's
 * rulings 4 to 6 on P3R's stage 1): `reportedName` and `reportedVersion`,
 * beside `id` and never in `version`, so `definitionHash` does not move with a
 * server's release (router 0.9.0's definition reads `id`, `version` and
 * `guidanceHash` only). Only on the component of an addressed (remote)
 * server, a pack's base stated as its bare `{ id }` included; never on a
 * hosted entry, a pack's own component or the router's. Only from this run's
 * `reads`: a handshake no older than `BASE_READ_KEPT_MS`, which may be another
 * run's (`noteServerRead`); a member the server stated as the
 * empty string is omitted, since the harness refuses one.
 */
export function withReportedKeys<C extends { id: string }>(
  components: readonly C[],
  reads: RunServerReads,
  configured: McpRegistryEnv,
): Array<C & { reportedName?: string; reportedVersion?: string }> {
  const remote = new Map(
    civicRouter.manifest
      .filter((entry) => entry.base === undefined && npmPackageVariantInForce(entry, configured) === undefined)
      .map((entry) => [entry.id, entry.sourceId] as const),
  );
  return components.map((component) => {
    const sourceId = remote.get(component.id);
    const read = sourceId === undefined ? undefined : reads.get(sourceId);
    if (!read) return component;
    return {
      ...component,
      ...(read.name ? { reportedName: read.name } : {}),
      ...(read.version ? { reportedVersion: read.version } : {}),
    };
  });
}

function originOf(server: McpServerConfig): string {
  return new URL(server.endpointUrl).origin;
}

/** Drop an origin's cached era, and the state of every server that lives there. */
function forgetEra(server: McpServerConfig): void {
  const origin = originOf(server);
  eraByOrigin.delete(origin);
  for (const other of Object.values(registry.servers)) {
    if (originOf(other) === origin) resetServerState(other);
  }
  resetServerState(server);
}

/**
 * The deadline of one HTTP exchange (#590). It stays live through the body
 * read, not only until the headers arrive: a source that sends its headers and
 * then stalls is cancelled at the limit, and the request closed. Each caller
 * clears it once the body is read, or once it has decided not to read one.
 */
function createTimeoutSignal(ms: number): { signal: AbortSignal; clear: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

/**
 * Build the merged header set for any request to an MCP server. Combines the
 * standard JSON/SSE headers, any registry-supplied per-server headers (Data
 * Commons' `X-API-Key`, and `X-Trusted-Client-Key` to the Socrata server when
 * `SOCRATA_TRUSTED_CLIENT_KEY` is set and to the CKAN server when
 * `CKAN_TRUSTED_CLIENT_KEY` is, each with its own value), and a conditional
 * `mcp-session-id` when a session id is present. Exported for unit tests — no
 * network I/O.
 */
export function buildMcpRequestHeaders(
  server: McpServerConfig,
  sessionId: string | null,
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Accept': 'application/json, text/event-stream',
    ...(server.headers || {}),
  };
  if (sessionId) {
    headers['mcp-session-id'] = sessionId;
  }
  return headers;
}

/**
 * A header value as the Streamable HTTP binding requires it (`Value Encoding`):
 * as-is when it is plain visible ASCII with no leading or trailing whitespace,
 * and otherwise — or when it already looks like the sentinel — the Base64 of its
 * UTF-8 bytes inside `=?base64?…?=`.
 */
function headerSafe(value: string): string {
  const plain = /^[\x21-\x7E](?:[\x20-\x7E\t]*[\x21-\x7E])?$/.test(value);
  const looksEncoded = value.startsWith('=?base64?') && value.endsWith('?=');
  if (plain && !looksEncoded) return value;
  return `=?base64?${Buffer.from(value, 'utf8').toString('base64')}?=`;
}

/**
 * One modern request, headers and body built from ONE version value: `_meta`
 * carries it and `MCP-Protocol-Version` repeats it, `Mcp-Method` repeats the
 * method and `Mcp-Name` the name (`basic/index`, `_meta`; `basic/transports/
 * streamable-http`, Request Metadata). No session header: this revision has no
 * sessions.
 */
function modernRequest(
  server: McpServerConfig,
  version: string,
  method: string,
  params: Record<string, unknown>,
  name?: string,
): { headers: Record<string, string>; body: string } {
  const headers: Record<string, string> = {
    ...buildMcpRequestHeaders(server, null),
    'MCP-Protocol-Version': version,
    'Mcp-Method': method,
  };
  if (name !== undefined) headers['Mcp-Name'] = headerSafe(name);
  const body = JSON.stringify({
    jsonrpc: '2.0',
    id: Date.now(),
    method,
    params: {
      ...params,
      _meta: {
        'io.modelcontextprotocol/protocolVersion': version,
        'io.modelcontextprotocol/clientInfo': CLIENT_INFO,
        'io.modelcontextprotocol/clientCapabilities': {},
      },
    },
  });
  return { headers, body };
}

/** A legacy request after `initialize`: today's headers, plus the agreed version. */
function legacyHeaders(server: McpServerConfig, state: ServerState): Record<string, string> {
  return {
    ...buildMcpRequestHeaders(server, state.sessionId),
    'MCP-Protocol-Version': state.protocolVersion ?? LEGACY_INITIALIZE_VERSION,
  };
}

interface InitializeResult {
  sessionId: string | null;
  instructions: string | null;
  protocolVersion: string;
  serverInfo: ReportedServerInfo | null;
}

/**
 * Extract the first JSON payload from an MCP response body. MCP servers may
 * return either SSE-wrapped format ("event: message\ndata: {...}\n\n") or
 * raw JSON. Returns null when no payload is recognizable.
 */
function extractMcpJsonPayload(text: string): string | null {
  const lines = text.split('\n');
  for (const line of lines) {
    if (line.startsWith('data:')) {
      return line.slice(5).trim();
    }
  }
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return trimmed;
  }
  return null;
}

/** The parsed JSON-RPC message in a body, or null when there is none that parses. */
function parsedMessageOf(text: string): Record<string, unknown> | null {
  const json = extractMcpJsonPayload(text);
  if (!json) return null;
  try {
    const parsed: unknown = JSON.parse(json);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The JSON-RPC `error` member of a body, or null. */
function jsonRpcErrorOf(text: string): { code: number | null; data: unknown } | null {
  const error = parsedMessageOf(text)?.error;
  if (error === null || typeof error !== 'object') return null;
  const { code, data } = error as { code?: unknown; data?: unknown };
  return { code: typeof code === 'number' ? code : null, data };
}

/**
 * A body read for what it says about a failure: a body that cannot be read —
 * including one the exchange's deadline cut short — reads as empty, and so as
 * carrying no JSON-RPC code.
 */
async function bodyTextOf(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch {
    return '';
  }
}

/**
 * A body read that is the answer itself, under the exchange's live deadline
 * (#590). When the deadline cut the read short it throws `timedOut()` — the
 * error the same exchange throws when the headers do not arrive in time — so a
 * stalled body is never read as an empty or unparseable answer, and nothing is
 * cached from it. Any other failure to read is passed to `otherwise`.
 */
async function answerTextWithin(
  response: Response,
  signal: AbortSignal,
  timedOut: () => Error,
  otherwise: (error: unknown) => string,
): Promise<string> {
  try {
    return await response.text();
  } catch (error) {
    if (signal.aborted) throw timedOut();
    return otherwise(error);
  }
}

function serverTimedOut(server: McpServerConfig): Error {
  return new Error(`MCP server "${server.sourceId}" did not respond within ${MCP_TIMEOUT_MS / 1000}s — the upstream server may be starting up or unresponsive. Please try again.`);
}

// --- What an HTTP failure was, read by status and code ------------------------
//
// The errors thrown on an HTTP failure keep today's classes and messages (D6).
// What the retry decisions read — the status, the JSON-RPC code, whether the
// request carried a session id — is kept beside the error rather than on it,
// so nothing a caller or a log can see about the error changes.

interface HttpFailure {
  phase: 'initialize' | 'request';
  status: number;
  code: number | null;
  sessionCarried: boolean;
}

const httpFailures = new WeakMap<object, HttpFailure>();

function withHttpFailure<E extends Error>(error: E, failure: HttpFailure): E {
  httpFailures.set(error, failure);
  return error;
}

function httpFailureOf(error: unknown): HttpFailure | undefined {
  return error !== null && typeof error === 'object' ? httpFailures.get(error) : undefined;
}

/** A body a modern server answers with: one of its own error codes on a 400, or "method not found" on a 404. */
function isRecognizedModernError(failure: HttpFailure): boolean {
  if (failure.status === 400) return failure.code !== null && MODERN_ERROR_CODES.has(failure.code);
  if (failure.status === 404) return failure.code === METHOD_NOT_FOUND;
  return false;
}

/** The status codes whose body the client reads before it decides anything. */
function statusWorthReading(status: number): boolean {
  return status === 400 || status === 404 || status === 405;
}

function authenticationError(server: McpServerConfig): Error {
  return new Error(`MCP server "${server.sourceId}" requires authentication (401); no protocol era was assumed for it.`);
}

// --- Era detection -------------------------------------------------------------

function isLegacyVersion(version: unknown): boolean {
  return typeof version === 'string' && PROTOCOL_VERSION_SHAPE.test(version) && version <= LAST_LEGACY_PROTOCOL_VERSION;
}

/**
 * The era a list of versions the server supports leads to: the first modern
 * version this client implements, else legacy when the list names a legacy
 * revision (the client speaks those through `initialize`), else nothing.
 */
function eraFromSupported(supported: unknown): Era | null {
  if (!Array.isArray(supported)) return null;
  const modern = MODERN_PROTOCOL_VERSIONS.find((v) => supported.includes(v));
  if (modern) return { kind: 'modern', version: modern };
  if (supported.some(isLegacyVersion)) return { kind: 'legacy' };
  return null;
}

function isDiscoverResult(result: unknown): result is { supportedVersions: unknown[]; capabilities: object; instructions?: unknown; _meta?: unknown } {
  if (result === null || typeof result !== 'object') return false;
  const { supportedVersions, capabilities } = result as { supportedVersions?: unknown; capabilities?: unknown };
  return Array.isArray(supportedVersions) && capabilities !== null && typeof capabilities === 'object' && !Array.isArray(capabilities);
}

function instructionsOf(result: { instructions?: unknown }): string | null {
  return typeof result.instructions === 'string' && result.instructions.length > 0 ? result.instructions : null;
}

/** POST `server/discover` at one version. A timeout reads as `initialize`'s always has. */
async function postDiscover(server: McpServerConfig, version: string): Promise<{ status: number; ok: boolean; text: string }> {
  const { headers, body } = modernRequest(server, version, 'server/discover', {});
  const { signal, clear } = createTimeoutSignal(MCP_TIMEOUT_MS);
  try {
    let response: Response;
    try {
      response = await requestServer(server, { method: 'POST', headers, signal, body });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw serverTimedOut(server);
      throw error;
    }
    // A 401 is answered before the body matters, and its body is not read.
    // Any other body is the probe's answer: one cut short by the deadline is a
    // timeout, never a legacy server's answer (#590); one unreadable for
    // another reason reads as empty, as it always has.
    const text = response.status === 401
      ? ''
      : await answerTextWithin(response, signal, () => serverTimedOut(server), () => '');
    return { status: response.status, ok: response.ok, text };
  } finally {
    clear();
  }
}

/**
 * Probe one server with `server/discover` and read its era (ruling D4). Throws
 * on a 401 (D7), on a network failure or a timeout (as `initialize` did before
 * the probe existed), and when a modern server supports no version this client
 * implements; in each of those cases nothing is cached.
 */
async function probeEra(server: McpServerConfig): Promise<{ era: Era; instructions: string | null; serverInfo: ReportedServerInfo | null }> {
  const legacy = { era: { kind: 'legacy' } as Era, instructions: null, serverInfo: null };
  let version = MODERN_PROTOCOL_VERSIONS[0];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const answer = await postDiscover(server, version);
    if (answer.status === 401) throw authenticationError(server);
    if (answer.ok) {
      const result = parsedMessageOf(answer.text)?.result;
      if (!isDiscoverResult(result)) return legacy;
      const era = eraFromSupported(result.supportedVersions);
      if (!era) throw new Error(`MCP server "${server.sourceId}" supports no protocol version this client implements.`);
      return era.kind === 'modern'
        ? { era, instructions: instructionsOf(result), serverInfo: discoveredServerInfoOf(result) }
        : { era, instructions: null, serverInfo: null };
    }
    const error = answer.status === 400 ? jsonRpcErrorOf(answer.text) : null;
    if (error?.code !== UNSUPPORTED_PROTOCOL_VERSION) return legacy;
    // A modern server, refusing this version: retry once with one it names.
    const era = attempt === 0 ? eraFromSupported((error.data as { supported?: unknown } | null)?.supported) : null;
    if (era?.kind === 'legacy') return legacy;
    if (!era) break;
    version = era.version;
  }
  throw new Error(`MCP server "${server.sourceId}" supports no protocol version this client implements.`);
}

/**
 * The era of a server's origin: cached, or probed once (concurrent first
 * contacts share one probe). A modern probe's `instructions` belong to the
 * server it was sent to.
 */
async function eraFor(server: McpServerConfig): Promise<Era> {
  const origin = originOf(server);
  const cached = eraByOrigin.get(origin);
  if (cached) return cached;
  let probe = probesInFlight.get(origin);
  if (!probe) {
    probe = (async () => {
      const { era, instructions, serverInfo } = await probeEra(server);
      eraByOrigin.set(origin, era);
      if (era.kind === 'modern') {
        const state = getServerState(server);
        state.instructions = instructions;
        state.serverInfo = serverInfo;
        state.readAt = Date.now();
        state.discovered = true;
        noteServerRead(server, state);
      }
      console.log(`[MCP:${server.sourceId}] Protocol era: ${era.kind === 'modern' ? `modern (${era.version})` : 'legacy (initialize)'}`);
      return era;
    })().finally(() => probesInFlight.delete(origin));
    probesInFlight.set(origin, probe);
  }
  return probe;
}

/**
 * Modern: read this server's own `DiscoverResult` for its `instructions`, when
 * the era was learned from another server on the same origin.
 */
async function ensureDiscovered(server: McpServerConfig, version: string): Promise<void> {
  const state = getServerState(server);
  if (state.discovered) return;
  const answer = await postDiscover(server, version);
  if (answer.status === 401) throw authenticationError(server);
  const result = answer.ok ? parsedMessageOf(answer.text)?.result : undefined;
  if (!isDiscoverResult(result)) {
    throw new Error(`MCP server "${server.sourceId}" error: ${answer.status}`);
  }
  state.instructions = instructionsOf(result);
  state.serverInfo = discoveredServerInfoOf(result);
  state.readAt = Date.now();
  state.discovered = true;
  noteServerRead(server, state);
}

/**
 * Modern: read an addressed server's `DiscoverResult` again when the one its
 * state holds is past the bound (S2-B phase 2). One read in flight per server.
 * A read that fails leaves the old one past the bound, so the next request
 * tries again and nothing is sent on the old report.
 */
async function rediscoverPastBound(server: McpServerConfig, version: string): Promise<void> {
  const state = getServerState(server);
  if (!isBounded(server) || state.readAt === null || withinBound(state)) return;
  let pending = handshakesInFlight.get(server.sourceId);
  if (!pending) {
    state.discovered = false;
    pending = ensureDiscovered(server, version).finally(() => handshakesInFlight.delete(server.sourceId));
    handshakesInFlight.set(server.sourceId, pending);
  }
  await pending;
  noteServerRead(server, getServerState(server));
}

// --- The legacy handshake ------------------------------------------------------

/**
 * POST `initialize` to a server and return both the session id it issued
 * (may be null for stateless servers) and any `result.instructions` text the
 * server advertised (MCP spec, optional). Either outcome is a successful
 * initialization; the caller flips `state.initialized = true` on return.
 */
async function initializeSession(server: McpServerConfig): Promise<InitializeResult> {
  const { signal, clear } = createTimeoutSignal(MCP_TIMEOUT_MS);
  let sessionId: string | null;
  let text: string;
  try {
    let response: Response;
    try {
      response = await requestServer(server, {
        method: 'POST',
        headers: buildMcpRequestHeaders(server, null),
        signal,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: Date.now(),
          method: 'initialize',
          params: {
            protocolVersion: LEGACY_INITIALIZE_VERSION,
            capabilities: {},
            clientInfo: {
              name: 'civic-ai-tools-website',
              version: '1.0.0',
            },
          },
        }),
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw serverTimedOut(server);
      throw error;
    }

    if (!response.ok) {
      const code = statusWorthReading(response.status) ? jsonRpcErrorOf(await bodyTextOf(response))?.code ?? null : null;
      throw withHttpFailure(
        new Error(`MCP initialization failed for "${server.sourceId}": ${response.status}`),
        { phase: 'initialize', status: response.status, code, sessionCarried: false },
      );
    }

    // Session id header is optional per the MCP spec — stateless servers omit it.
    sessionId = response.headers.get('mcp-session-id');

    // The body, read under the same deadline (#590). One the deadline cut short
    // fails initialization: the server is not marked initialized, so its
    // instructions are read again on the next attempt rather than lost. One
    // unreadable for another reason is tolerated as it always has been.
    text = await answerTextWithin(response, signal, () => serverTimedOut(server), (error) => {
      warnInitializeBodyUnread(server, error);
      return '';
    });
  } finally {
    clear();
  }

  // Parse the body for a `result.instructions` field. MCP servers that ship
  // a pre-canned LLM primer advertise it here; others omit it. Parse failures
  // are tolerated silently — initialization itself is still successful.
  // The same body names the version the server agreed (`result.protocolVersion`);
  // when it cannot be read, the version asked for stands in for it.
  let instructions: string | null = null;
  let protocolVersion = LEGACY_INITIALIZE_VERSION;
  let serverInfo: ReportedServerInfo | null = null;
  try {
    const jsonData = extractMcpJsonPayload(text);
    if (jsonData) {
      const parsed = JSON.parse(jsonData);
      const agreed = parsed?.result?.protocolVersion;
      if (typeof agreed === 'string' && PROTOCOL_VERSION_SHAPE.test(agreed)) {
        protocolVersion = agreed;
      }
      serverInfo = reportedServerInfoOf(parsed?.result?.serverInfo);
      const rawInstructions = parsed?.result?.instructions;
      if (typeof rawInstructions === 'string' && rawInstructions.length > 0) {
        instructions = rawInstructions;
        console.log(
          `[MCP:${server.sourceId}] Captured server instructions (${rawInstructions.length} chars) from initialize response`,
        );
      }
    }
  } catch (error) {
    warnInitializeBodyUnread(server, error);
  }

  await sendInitializedNotification(server, sessionId, protocolVersion);
  return { sessionId, instructions, protocolVersion, serverInfo };
}

function warnInitializeBodyUnread(server: McpServerConfig, error: unknown): void {
  console.warn(
    `[MCP:${server.sourceId}] Could not parse initialize response body for instructions:`,
    errorLogFacts(error),
  );
}

/**
 * The legacy lifecycle's `notifications/initialized` (2025-11-25
 * `basic/lifecycle`, Initialization: "the client MUST send an `initialized`
 * notification"). A notification has no `id`, and a server that accepts it
 * answers 202 with no body. One the server does not accept is logged by its
 * status and does not fail the handshake: the next request says whether the
 * session works.
 */
async function sendInitializedNotification(
  server: McpServerConfig,
  sessionId: string | null,
  protocolVersion: string,
): Promise<void> {
  const { signal, clear } = createTimeoutSignal(MCP_TIMEOUT_MS);
  try {
    const response = await requestServer(server, {
      method: 'POST',
      headers: { ...buildMcpRequestHeaders(server, sessionId), 'MCP-Protocol-Version': protocolVersion },
      signal,
      body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    });
    await response.body?.cancel().catch(() => {});
    if (!response.ok) {
      console.warn(`[MCP:${server.sourceId}] The initialized notification was not accepted:`, response.status);
    }
  } catch (error) {
    console.warn(`[MCP:${server.sourceId}] Could not send the initialized notification:`, errorLogFacts(error));
  } finally {
    clear();
  }
}

/** The handshake (or, modern, the `DiscoverResult` read) in flight for each server, by source id. */
const handshakesInFlight = new Map<string, Promise<void>>();

/**
 * Ensure a server has been initialized, and return the state its requests are
 * sent on. Only triggers a real `initialize` call the first time (or after
 * `resetServerState` on a session-expired retry), or, for an addressed server,
 * once the handshake is older than `BASE_READ_KEPT_MS`: its state is then
 * replaced and the session it held closed once no call holds it. One
 * handshake is in flight per server; a concurrent caller waits for it and
 * notes its report too. Also caches any `instructions` text the server
 * advertised so the skill-composition layer can read it without a second call.
 */
async function ensureInitialized(server: McpServerConfig): Promise<ServerState> {
  for (;;) {
    const state = getServerState(server);
    if (state.initialized) {
      if (!isBounded(server) || withinBound(state)) return state;
      replaceState(server, state);
      continue;
    }
    let pending = handshakesInFlight.get(server.sourceId);
    if (!pending) {
      pending = (async () => {
        const { sessionId, instructions, protocolVersion, serverInfo } = await initializeSession(server);
        state.sessionId = sessionId;
        state.instructions = instructions;
        state.protocolVersion = protocolVersion;
        state.serverInfo = serverInfo;
        state.readAt = Date.now();
        state.initialized = true;
        // A state replaced while its handshake was in flight is not the one
        // later requests are sent on: its session is closed, not left open.
        if (getServerState(server) !== state && sessionId !== null) void closeSession(server, state);
      })().finally(() => handshakesInFlight.delete(server.sourceId));
      handshakesInFlight.set(server.sourceId, pending);
    }
    await pending;
    const current = getServerState(server);
    if (current === state && state.initialized) {
      noteServerRead(server, state);
      return state;
    }
  }
}

/**
 * Fetch the per-server `instructions` text captured during initialize, if
 * the server advertised any. Initializes the server lazily if it hasn't been
 * touched yet. Returns null when the server did not advertise instructions
 * or initialization failed — callers should treat an empty result as a
 * soft failure and compose the skill prompt without the server's text. For a
 * modern server the text is its `DiscoverResult`'s `instructions`.
 */
export async function getServerInstructions(sourceId: string): Promise<string | null> {
  const server = registry.servers[sourceId];
  if (!server) return null;
  try {
    const era = await eraFor(server);
    if (era.kind === 'legacy') {
      await ensureInitialized(server);
    } else {
      await ensureDiscovered(server, era.version);
    }
  } catch (error) {
    console.warn(
      `[MCP:${sourceId}] Could not initialize for instructions fetch:`,
      errorLogFacts(error),
    );
    return null;
  }
  return getServerState(server).instructions;
}

/**
 * Look up the server hosting this tool, named in either spelling
 * (`socrata__get_data` or `get_data`, #599 W3), and return it, throwing a
 * clear error if no server claims the tool. A tool whose server is known but
 * unconfigured (#258 C4: `SOCRATA_MCP_URL` unset — no coded fallback host)
 * throws a typed `McpConfigurationError` naming the variable, as a backstop
 * behind the routes' own up-front guards; a bare name two offered sources
 * share throws `AmbiguousToolNameError` naming both aliased forms (D6). Both
 * are thrown before any request. Exported for tests.
 */
export function routeTool(toolName: string): McpServerConfig | HostedMcpServer {
  return routeToolCall(registry, toolName).server;
}

/**
 * Run one exchange in the server's era, with the two recoveries the rulings
 * allow and nothing else:
 *
 * - Legacy (#467): a request that carried a session id and was answered 404,
 *   or 400 with no modern error code in its body, means the session is gone
 *   (2025-11-25 `basic/transports`, Session Management: a client that gets a
 *   404 for a request carrying a session id MUST start a new session). The
 *   client starts a new one and sends the request once more. A JSON-RPC error
 *   in a 200 body is the source answering, and is never retried.
 * - Either era: when the cached era stops holding — a modern request answered
 *   400, 404 or 405 without a modern error body, or with
 *   `UnsupportedProtocolVersionError`; a legacy `initialize` or request
 *   answered 400 with a code only a modern server emits — the origin is probed
 *   again, once, and the request sent in whatever era that finds.
 */
async function inEra<T>(server: McpServerConfig, send: (era: Era, state: ServerState) => Promise<T>): Promise<T> {
  let sessionRestarted = false;
  let reprobed = false;
  for (;;) {
    const era = await eraFor(server);
    let state: ServerState | undefined;
    try {
      if (era.kind === 'legacy') {
        state = await ensureInitialized(server);
      } else {
        await rediscoverPastBound(server, era.version);
        state = getServerState(server);
      }
      // The state is held while its request is in flight, so a replaced
      // session is closed only after the calls sent on it are answered.
      hold(state);
      let answer: T;
      try {
        answer = await send(era, state);
      } finally {
        release(server, state);
      }
      // An answer on a session is an answer from the server that opened it,
      // so its report is read again in this run (a session-keeping server);
      // a server that keeps no session is read only by its handshake.
      if (era.kind === 'legacy' && state.sessionId !== null) noteServerRead(server, state);
      return answer;
    } catch (error) {
      const failure = httpFailureOf(error);
      if (!failure) throw error;
      if (
        era.kind === 'legacy' &&
        !sessionRestarted &&
        failure.phase === 'request' &&
        failure.sessionCarried &&
        (failure.status === 404 || (failure.status === 400 && !isRecognizedModernError(failure)))
      ) {
        sessionRestarted = true;
        console.log(`[MCP:${server.sourceId}] Session rejected, reinitializing...`);
        // Only the state the refused request was sent on: one another call
        // has since replaced is not discarded with it.
        if (state === undefined || getServerState(server) === state) resetServerState(server);
        continue;
      }
      const assumptionFailed = era.kind === 'modern'
        ? failure.phase === 'request' &&
          statusWorthReading(failure.status) &&
          (!isRecognizedModernError(failure) || failure.code === UNSUPPORTED_PROTOCOL_VERSION)
        : failure.status === 400 && isRecognizedModernError(failure);
      if (assumptionFailed && !reprobed) {
        reprobed = true;
        console.log(`[MCP:${server.sourceId}] The cached protocol era did not hold; probing again`);
        forgetEra(server);
        continue;
      }
      throw error;
    }
  }
}

/** Per-call options for `callMcpTool`. */
export interface McpToolCallOptions {
  /**
   * The source ids the run selects (#599 D3). A call to a tool of a configured
   * source the selection leaves out is refused before any request,
   * `SourceNotOfferedError` (R6 W1). Absent, every source the configuration
   * offers, as before the selection reached the dispatch.
   */
  selection?: SourceSelection;
}

/**
 * Call a tool by the name the model called, in either spelling. The server is
 * always called by its OWN name, the upstream one: `socrata__get_data` and
 * `get_data` send the same bytes (#599 W3; the exchange tests and
 * `fixtures/legacy-exchange-at-base.json` hold the wire).
 */
export async function callMcpTool(
  name: string,
  args: Record<string, unknown>,
  options: McpToolCallOptions = {},
): Promise<string> {
  const { server: routed, upstreamName } = routeToolCall(withSelection(registry, configured, options.selection), name);
  // A hosted source (#617 P3, seam c1) is replaced, for this call only, by a
  // config whose address is its sandbox's address now and whose headers carry
  // its bridge token; everything below runs on that copy unchanged. The modules
  // are loaded only here, so an instance with no hosted source never loads the
  // sandbox SDK. A resumed sandbox may answer at a new address, which is a new
  // origin to the era cache below: it is probed once, so `eraByOrigin` gains
  // at most one entry per resume per process, and holds only an era each.
  // The exchange is handed to the hosting module rather than run after it
  // (R7 WF): what the call meets there decides whether the idle window
  // restarts, and a dead bridge is restarted once and the exchange retried
  // once (`callHostedSource`).
  if (isHostedServer(routed)) {
    const { callHostedSource } = await import('./hosting/address.ts');
    const { hostedSourceStop } = await import('./hosting/bridge-source.ts');
    // Only a source whose bridge marks a stopped source's results has its marks read (website #927).
    const stoppedSource = hostedSourceStop(routed.sourceId) ? readerSourceName(routed) : undefined;
    return callHostedSource(routed, (server) => inEra(server, (era, state) => makeToolCall(server, upstreamName, args, era, state, stoppedSource)));
  }
  return inEra(routed, (era, state) => makeToolCall(routed, upstreamName, args, era, state));
}

async function makeToolCall(
  server: McpServerConfig,
  name: string,
  args: Record<string, unknown>,
  era: Era,
  state: ServerState,
  stoppedSource?: string,
): Promise<string> {
  // #503: the source and the tool name are operator facts; the ARGUMENTS are
  // the reader's question in other words — for a search tool they ARE the
  // question — so they are not written to the log. This line pairs with the
  // response line below, which reports the status, the byte count and how
  // long the call took. Between them an operator has which source, which
  // tool, whether it answered, how much it returned and how slow it was, and
  // none of what was asked or what came back.
  console.log(`[MCP:${server.sourceId}] Calling tool: ${name}`);
  const startedAt = Date.now();

  const request = era.kind === 'modern'
    ? modernRequest(server, era.version, 'tools/call', { name, arguments: args }, name)
    : {
        headers: legacyHeaders(server, state),
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: Date.now(),
          method: 'tools/call',
          params: { name, arguments: args },
        }),
      };
  const sessionCarried = era.kind === 'legacy' && state.sessionId !== null;

  const timedOut = () => new Error(`MCP tool call "${name}" timed out after ${MCP_TIMEOUT_MS / 1000}s — the data source may be slow or unresponsive. Try a simpler query.`);
  const { signal, clear } = createTimeoutSignal(MCP_TIMEOUT_MS);
  let response: Response;
  let text: string;
  try {
    try {
      response = await requestServer(server, {
        method: 'POST',
        headers: request.headers,
        signal,
        body: request.body,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw timedOut();
      throw error;
    }

    if (!response.ok) {
      // The status, not the reason phrase: `statusText` is text the source
      // chose (#503 WF).
      console.error(`[MCP:${server.sourceId}] Server error:`, response.status);
      if (era.kind === 'modern' && response.status === 401) throw authenticationError(server);
      const code = statusWorthReading(response.status) ? jsonRpcErrorOf(await bodyTextOf(response))?.code ?? null : null;
      throw withHttpFailure(
        new Error(`MCP server "${server.sourceId}" error: ${response.status} ${response.statusText}`),
        { phase: 'request', status: response.status, code, sessionCarried },
      );
    }

    // The answer, read under the same deadline (#590). Any other read failure
    // passes through as it always has.
    text = await answerTextWithin(response, signal, timedOut, (error) => { throw error; });
  } finally {
    clear();
  }
  console.log(
    `[MCP:${server.sourceId}] Tool ${name}: ${response.status}, ${text.length} bytes in ${Date.now() - startedAt}ms`,
  );

  // Parse SSE response format: "event: message\ndata: {...}\n\n"
  const lines = text.split('\n');
  let jsonData = '';

  for (const line of lines) {
    if (line.startsWith('data:')) {
      jsonData = line.slice(5).trim();
      break;
    }
  }

  if (!jsonData) {
    // Try parsing the whole response as JSON (in case it's not SSE format)
    try {
      const parsed = JSON.parse(text);
      if (parsed.result) {
        if (era.kind === 'modern') throwIfNotComplete(parsed.result);
        // #429: a result carrying `isError: true` is the source refusing the
        // call, not an answer. Thrown here and recorded by the loop's catch
        // site as a rejected call, by its structure (`tool-call-failure.ts`).
        throwIfErrorResult(parsed.result, stoppedSource);
        return formatMcpResult(parsed.result);
      }
      if (parsed.error) {
        throw new McpErrorEnvelope(parsed.error.message || 'MCP tool error');
      }
      throw new Error('Unexpected MCP response format');
    } catch (e) {
      if (e instanceof Error && e.message !== 'Unexpected MCP response format') {
        throw e;
      }
      throw new Error('Failed to parse MCP response');
    }
  }

  const parsed = parseSsePayload(jsonData);
  if (parsed.result) {
    if (era.kind === 'modern') throwIfNotComplete(parsed.result);
    throwIfErrorResult(parsed.result, stoppedSource);
    return formatMcpResult(parsed.result);
  }
  if (parsed.error) {
    throw new McpErrorEnvelope(parsed.error.message || 'MCP tool error');
  }
  return JSON.stringify(parsed);
}

/**
 * A modern result is final only when its `resultType` is absent or
 * `"complete"` (`basic/index`, ResultType: an absent `resultType` is
 * `"complete"`, and any value the client does not recognize is invalid). This
 * client implements no multi-round-trip request, so `"input_required"` is one
 * it cannot finish. The message names no value the source chose.
 */
function throwIfNotComplete(result: unknown): void {
  if (result === null || typeof result !== 'object' || !('resultType' in result)) return;
  if ((result as { resultType?: unknown }).resultType === 'complete') return;
  throw new Error('Unexpected MCP result type');
}

/**
 * The payload of an SSE `data:` line — or the parse failure, and only for a
 * body that does not parse (Wave N11 ruling R2).
 *
 * The SSE branch used to hold the parse AND the reading of the payload in one
 * `try`, with a `catch` that replaced every error whose message contained
 * "parse" by the parse failure. So a source that refused a call in words
 * containing "parse" was recorded as a response this client could not read,
 * and the refusal it had thrown one line earlier was lost. It never did the one
 * thing it was for, either: V8's `JSON.parse` messages ("Unexpected token …",
 * "Unexpected end of JSON input") do not contain the word, so a body that
 * really did not parse came through as the raw `SyntaxError`. The errors the
 * branch throws — the source's refusal, in either shape — are now outside the
 * `try`, and pass through as they were thrown.
 */
function parseSsePayload(jsonData: string) {
  try {
    return JSON.parse(jsonData);
  } catch {
    throw new Error('Failed to parse MCP response JSON');
  }
}

// --- A server's tools, as it lists them (S2-B P3R) -----------------------------

/** The most pages `readServerTools` follows before it reads the list as failed. */
const MAX_TOOL_LIST_PAGES = 20;

/** What one read of a server's list holds: its report, and every page's tools in order. */
export interface ServerToolsRead {
  /** `serverInfo` as the handshake that opened the session this read was
   *  answered on stated it (the newer era: the `DiscoverResult` it was read
   *  after), no older than `BASE_READ_KEPT_MS` when the read was sent; null
   *  when it stated none. */
  serverInfo: ReportedServerInfo | null;
  /** Every listed tool, as listed; null when a page carried no `tools` array. */
  tools: unknown[] | null;
}

/**
 * Read a configured server's `tools/list`, following `nextCursor` to the last
 * page, in whichever era the server speaks. Throws `McpConfigurationError` when
 * the server is not configured, and any other error when the list could not be
 * read: a network failure, an error status, a timeout, a JSON-RPC error, a
 * body that does not parse, a cursor that repeats, or more pages than
 * `MAX_TOOL_LIST_PAGES`. A page without a `tools` array is returned as
 * `tools: null`, for the caller to judge. Not narrowed by a run's selection:
 * the base check reads the server a pack's call goes to.
 */
export async function readServerTools(sourceId: string): Promise<ServerToolsRead> {
  const server = registry.servers[sourceId];
  if (!server) {
    throw new McpConfigurationError(`The MCP server "${sourceId}" is not configured, so its tools cannot be listed.`);
  }
  let answeredOn: ServerState | undefined;
  const tools = await inEra(server, (era, state) => {
    answeredOn = state;
    return listAllPages(server, era, state);
  });
  return { serverInfo: answeredOn?.serverInfo ?? null, tools };
}

async function listAllPages(server: McpServerConfig, era: Era, state: ServerState): Promise<unknown[] | null> {
  const tools: unknown[] = [];
  const cursors = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; ; page += 1) {
    if (page >= MAX_TOOL_LIST_PAGES) {
      throw new Error(`The tool list of "${server.sourceId}" ran past ${MAX_TOOL_LIST_PAGES} pages.`);
    }
    const result = await listPage(server, era, cursor === undefined ? {} : { cursor }, state);
    if (!Array.isArray(result.tools)) return null;
    tools.push(...result.tools);
    const next = result.nextCursor;
    if (next === undefined || next === null) return tools;
    if (typeof next !== 'string' || cursors.has(next)) {
      throw new Error(`The tool list of "${server.sourceId}" repeated or malformed its cursor.`);
    }
    cursors.add(next);
    cursor = next;
  }
}

/** One `tools/list` page's result, or a throw. */
async function listPage(
  server: McpServerConfig,
  era: Era,
  params: Record<string, unknown>,
  state: ServerState,
): Promise<{ tools?: unknown; nextCursor?: unknown }> {
  const request = era.kind === 'modern'
    ? modernRequest(server, era.version, 'tools/list', params)
    : {
        headers: legacyHeaders(server, state),
        body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method: 'tools/list', params }),
      };
  const sessionCarried = era.kind === 'legacy' && state.sessionId !== null;
  const { signal, clear } = createTimeoutSignal(MCP_TIMEOUT_MS);
  let text: string;
  try {
    let response: Response;
    try {
      response = await requestServer(server, { method: 'POST', headers: request.headers, signal, body: request.body });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw serverTimedOut(server);
      throw error;
    }
    if (!response.ok) {
      if (era.kind === 'modern' && response.status === 401) throw authenticationError(server);
      const code = statusWorthReading(response.status) ? jsonRpcErrorOf(await bodyTextOf(response))?.code ?? null : null;
      throw withHttpFailure(
        new Error(`MCP server "${server.sourceId}" error: ${response.status}`),
        { phase: 'request', status: response.status, code, sessionCarried },
      );
    }
    text = await answerTextWithin(response, signal, () => serverTimedOut(server), (error) => { throw error; });
  } finally {
    clear();
  }
  const message = parsedMessageOf(text);
  if (!message) throw new Error('Failed to parse MCP response');
  if (message.error !== undefined) throw new McpErrorEnvelope('The tool list request was answered with an error.');
  const result = message.result;
  if (result === null || typeof result !== 'object' || Array.isArray(result)) throw new Error('Unexpected MCP response format');
  if (era.kind === 'modern') throwIfNotComplete(result);
  return result as { tools?: unknown; nextCursor?: unknown };
}

interface McpPromptResult {
  messages?: Array<{
    role: string;
    content: { type: string; text?: string } | Array<{ type: string; text?: string }>;
  }>;
}

/**
 * Prompt fetches are still Socrata-only today: skill guidance is served from
 * the Socrata MCP server's `prompts/get` endpoint. Route explicitly so the
 * intent is obvious when a second prompt source shows up later.
 */
export async function callMcpPrompt(name: string, args: Record<string, string>): Promise<string> {
  const server = registry.servers['socrata'];
  if (!server) {
    // #258 C4: no coded fallback host. The skill layer treats this as a soft
    // failure (composes from the local fallback text); the message still
    // names the variable for the operator's logs.
    throw new McpConfigurationError(
      'The Socrata MCP server is not configured: SOCRATA_MCP_URL is missing or empty in the server environment; cannot fetch skill prompt.',
    );
  }
  return inEra(server, (era, state) => makePromptCall(server, name, args, era, state));
}

async function makePromptCall(
  server: McpServerConfig,
  name: string,
  args: Record<string, string>,
  era: Era,
  state: ServerState,
): Promise<string> {
  // #503, as for a tool call above: the prompt name is an operator fact, its
  // arguments are not logged.
  console.log(`[MCP:${server.sourceId}] Getting prompt: ${name}`);
  const startedAt = Date.now();

  const request = era.kind === 'modern'
    ? modernRequest(server, era.version, 'prompts/get', { name, arguments: args }, name)
    : {
        headers: legacyHeaders(server, state),
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: Date.now(),
          method: 'prompts/get',
          params: { name, arguments: args },
        }),
      };
  const sessionCarried = era.kind === 'legacy' && state.sessionId !== null;

  const response = await requestServer(server, {
    method: 'POST',
    headers: request.headers,
    body: request.body,
    signal: AbortSignal.timeout(10_000), // 10s timeout for cold starts
  });

  if (!response.ok) {
    if (era.kind === 'modern' && response.status === 401) throw authenticationError(server);
    const code = statusWorthReading(response.status) ? jsonRpcErrorOf(await bodyTextOf(response))?.code ?? null : null;
    throw withHttpFailure(
      new Error(`MCP prompt error: ${response.status} ${response.statusText}`),
      { phase: 'request', status: response.status, code, sessionCarried },
    );
  }

  const text = await response.text();
  console.log(
    `[MCP:${server.sourceId}] Prompt ${name}: ${response.status}, ${text.length} bytes in ${Date.now() - startedAt}ms`,
  );

  // Parse SSE response format
  const lines = text.split('\n');
  let jsonData = '';

  for (const line of lines) {
    if (line.startsWith('data:')) {
      jsonData = line.slice(5).trim();
      break;
    }
  }

  if (!jsonData) {
    try {
      const parsed = JSON.parse(text);
      if (parsed.result) {
        if (era.kind === 'modern') throwIfNotComplete(parsed.result);
        return formatPromptResult(parsed.result);
      }
      if (parsed.error) {
        throw new Error(parsed.error.message || 'MCP prompt error');
      }
    } catch (e) {
      if (e instanceof Error && !e.message.includes('parse') && !e.message.includes('Unexpected')) {
        throw e;
      }
    }
    throw new Error('Failed to parse MCP prompt response');
  }

  const parsed = JSON.parse(jsonData);
  if (parsed.result) {
    if (era.kind === 'modern') throwIfNotComplete(parsed.result);
    return formatPromptResult(parsed.result);
  }
  if (parsed.error) {
    throw new Error(parsed.error.message || 'MCP prompt error');
  }
  throw new Error('Unexpected MCP prompt response format');
}

function formatPromptResult(result: McpPromptResult): string {
  if (!result.messages || !Array.isArray(result.messages)) {
    throw new Error('MCP prompt returned no messages');
  }

  return result.messages
    .map(msg => {
      const content = msg.content;
      if (Array.isArray(content)) {
        return content
          .filter(item => item.type === 'text' && item.text)
          .map(item => item.text)
          .join('\n');
      }
      if (typeof content === 'object' && content.type === 'text' && content.text) {
        return content.text;
      }
      return '';
    })
    .filter(Boolean)
    .join('\n');
}

function formatMcpResult(result: McpToolResult): string {
  // #503: the result IS the reader's data. Its size is the operator fact.
  console.log(`[MCP] Formatting result: ${JSON.stringify(result).length} bytes`);
  if (result.content && Array.isArray(result.content)) {
    const textContent = result.content
      .filter(item => item.type === 'text' && item.text)
      .map(item => item.text)
      .join('\n');
    const formatted = textContent || JSON.stringify(result);
    console.log(`[MCP] Formatted output: ${formatted.length} bytes`);
    return formatted;
  }
  return JSON.stringify(result);
}
