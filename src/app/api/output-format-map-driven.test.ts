// OF3a (Sprint OF-1, website #810; criteria 1 to 6): a question asked in a map format, run by the REAL
// `/api/compare-stream` handler and published through the REAL `/api/records` handler and packager.
//
// WHAT IS DRIVEN. The route, the consent gate, the limiter, the prompt composer, the MCP client, the loop core, the
// trace builder, the publish handler and the packager are the real ones. The seams replaced, as OF2's
// `output-format-driven.test.ts` replaces them: `next/headers`, `next-auth`, `@/lib/auth`, `@/lib/api-auth`,
// `@/lib/sandbox`, `@/lib/evidence/unsigned-tier`, `@/lib/evidence/signing`, `@/lib/storage`, `@/lib/db`,
// `@/lib/evidence/publication`. The model and the MCP source are loopback servers: the model follows a script of tool
// calls per drive, and the source answers each `get_data` call with the rows its `dataset_id` names.
//
// THE CLOCK AND THE RANDOMNESS ARE FIXED (criterion 6's pin): `Date` is mocked to one instant, and
// `crypto.getRandomValues` / `crypto.randomUUID` are a counter, so two runs of one drive make the same bytes, and the
// "Auto" pins below compare digests measured at the base (`bd1f978`, harness 0.15.0) by this file.
//
// THE FORMAT. This file registers its own map format (`registerOutputFormatForTests`, `kind: 'map'`), offered: the
// site's own `plain-map` is registered but not yet offered (OF3b offers it with its menu).
//
// WHAT MAKES IT ABLE TO FAIL. At the base the loop has no present step: a `present_result` call goes to the source as
// any call does, the route offers no such tool and writes no outcome, and the record carries `preset` alone. Every
// red below fails at an assertion there.
//
// Run with: npm test

import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import nodeCrypto, { createHash } from 'node:crypto';
import * as nodeModule from 'node:module';
import type { AddressInfo } from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

// --- A fixed clock and fixed randomness, before any app module loads -----------------------------------------------

mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-20T12:00:00.000Z') });
let randomCounter = 0;
/**
 * OF3b: the sequence above repeats every 256 bytes, so a long run can mint a span id equal to the root's, and the trace
 * then loses its root span. OF3a's drives keep it (their "Auto" pins were measured with it); OF3b's drives, which run
 * after them, switch to a sequence that does not repeat within a run.
 */
let wideRandom = false;
const fixedRandomValues = <T extends ArrayBufferView | null>(array: T): T => {
  if (array) {
    const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = wideRandom ? (Math.imul(randomCounter++ + 1, 2654435761) >>> 24) & 0xff : (randomCounter++ * 131 + 7) & 0xff;
    }
  }
  return array;
};
const fixedUuid = () => {
  const hex = Array.from({ length: 16 }, () => ((randomCounter++ * 37 + 11) & 0xff).toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}` as `${string}-${string}-${string}-${string}-${string}`;
};
Object.defineProperty(globalThis.crypto, 'getRandomValues', { value: fixedRandomValues, configurable: true, writable: true });
Object.defineProperty(globalThis.crypto, 'randomUUID', { value: fixedUuid, configurable: true, writable: true });
(nodeCrypto as unknown as { randomUUID: () => string }).randomUUID = fixedUuid;
nodeModule.syncBuiltinESMExports();

interface ResolveResult { url: string; format?: string | null; shortCircuit?: boolean }
interface LoadResult { format: string; source?: string; shortCircuit?: boolean }
type NextResolve = (specifier: string, context?: unknown) => ResolveResult;
type NextLoad = (url: string, context?: unknown) => LoadResult;
const { registerHooks } = nodeModule as unknown as {
  registerHooks(hooks: {
    resolve?: (specifier: string, context: unknown, nextResolve: NextResolve) => ResolveResult;
    load?: (url: string, context: unknown, nextLoad: NextLoad) => LoadResult;
  }): void;
};

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, '..', '..');

const PORTAL = 'data.example.org';
const KEY = 'org.civicaitools.output-format';
/** A word that is in the question and the AI's answer, and in no row. */
const TOKEN = 'ZQXTOKEN';
const QUESTION = `Where were the ${TOKEN} complaints filed?`;
/** A coordinate pair that appears only in the AI's answer. */
const TEXT_LAT = 40.999111;
const TEXT_LON = -73.111999;
const ANSWER = `The ${TOKEN} complaints cluster near ${TEXT_LAT}, ${TEXT_LON}.`;

// --- Module hooks (OF2's, unchanged) -----------------------------------------------------------------------------

const STUB_PREFIX = 'file:///civic-of3a-stub/';
const DRIVER_URL = pathToFileURL(path.join(SRC, 'lib/sandbox/driver.ts')).href;
const STUB_SOURCE: Record<string, string> = {
  // One requester per drive, so the anonymous limit never refuses one.
  'next/headers': `export async function headers() { return new Headers({ 'x-forwarded-for': '203.0.113.' + globalThis.__of3a.requester }); }`,
  'next-auth': `export async function getServerSession() { return globalThis.__of3a.session ?? null; }`,
  '@/lib/auth': `export const authOptions = {};`,
  '@/lib/api-auth': `
    export async function resolveRequestUser() { return { userId: 'fixture-account', scopes: ['records:publish'], method: 'bearer' }; }
    export function hasPublishScope() { return true; }`,
  '@/lib/sandbox': `
    import { NotebookExecutionError } from ${JSON.stringify(DRIVER_URL)};
    export { NotebookExecutionError };
    export async function executeNotebook(notebook) {
      return { notebook, sandboxId: 'fixture-sandbox', executionDuration_ms: 1, pythonVersion: '3.13.0', libraries: {} };
    }`,
  '@/lib/evidence/unsigned-tier': `
    export function evaluateSealCommitGate() { return null; }
    export function evaluateUnsignedRecordPublishGate() { return null; }`,
  '@/lib/evidence/signing': `
    export function getConfiguredKeyId() { return 'fixture-kid'; }
    export function getActiveSigner() { return { bindingTier: 'self-asserted', identifier: 'fixture.invalid', displayName: 'Fixture' }; }
    export function signPackage() { return null; }
    export async function getRfc3161Timestamp() { return null; }
    export async function publishToRekor() { return null; }`,
  '@/lib/storage': `
    export async function putPackage(hash, pkg) { globalThis.__of3a.stored.push(JSON.stringify(pkg)); return 'https://storage.invalid/pkg.json'; }
    export async function putCommittedPackage(pkg) { globalThis.__of3a.stored.push(JSON.stringify(pkg)); return 'https://storage.invalid/sealed.json'; }
    export async function findBlob() { return null; }
    export async function putBlob() { return 'https://storage.invalid/blob'; }
    export async function getBlobText() { return null; }
    export async function listBlobs() { return { items: [], hasMore: false }; }
    export async function deleteBlob() {}`,
  '@/lib/db': `
    const selectChain = { from: () => selectChain, where: () => selectChain, limit: async () => [] };
    export const db = {
      select() { return selectChain; },
      insert() { return { values: async () => {} }; },
    };`,
  '@/lib/evidence/publication': `
    export async function emitPublicationPair() { return { publishesNodeId: 'p', locatedAtNodeId: 'l' }; }`,
};
// OF4 hygiene (item 8): a module that imports the store by its relative path (`prompt-blob.ts`, `map-send.ts`) reaches
// the stub above too, so no drive here reaches a real storage driver.
const STORAGE_INDEX = path.join(SRC, 'lib/storage/index.ts');

// OF3-FX3 criterion 8: FOR ProgressLog.tsx ONLY, `react` is the real module with one change. While
// `globalThis.__fx3ShowAll` is set, a state that starts `false` starts `true`, so a completed run's steps render as a
// reader who clicked "Show all steps" sees them: its one such state is `showAll`. The real hook is still called, so the
// hook order is the component's own (`record-page-layout.test.ts` does the same for SkillSection.tsx).
const PROGRESS_LOG_URL = pathToFileURL(path.join(SRC, 'components', 'ProgressLog.tsx')).href;
const SHOW_ALL_REACT_URL = 'file:///of3fx3-show-all/react.mjs';
const SHOW_ALL_REACT_SOURCE = `
  import React from ${JSON.stringify(pathToFileURL(nodeModule.createRequire(import.meta.url).resolve('react')).href)};
  export function useState(initial) {
    const real = React.useState(initial);
    return globalThis.__fx3ShowAll === true && initial === false ? [true, real[1]] : real;
  }
  export default React;`;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'react' && (context as { parentURL?: string }).parentURL === PROGRESS_LOG_URL) {
      return { url: SHOW_ALL_REACT_URL, format: 'module', shortCircuit: true };
    }
    if (Object.prototype.hasOwnProperty.call(STUB_SOURCE, specifier)) {
      return { url: `${STUB_PREFIX}${encodeURIComponent(specifier)}.mjs`, format: 'module', shortCircuit: true };
    }
    const storageParent = (context as { parentURL?: string }).parentURL;
    if (specifier.startsWith('.') && storageParent?.startsWith('file:') && path.resolve(path.dirname(fileURLToPath(storageParent)), specifier) === STORAGE_INDEX) {
      return { url: `${STUB_PREFIX}${encodeURIComponent('@/lib/storage')}.mjs`, format: 'module', shortCircuit: true };
    }
    if (specifier === 'next/server') return nextResolve('next/server.js', context);
    // OF3-FX1 criterion 6: the answer view's components import Next's client modules by their bare names.
    if (/^next\/[a-z-]+$/.test(specifier)) return nextResolve(`${specifier}.js`, context);
    if (specifier.startsWith('@/')) {
      const base = path.join(SRC, specifier.slice(2));
      for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        try {
          if (fs.statSync(candidate).isFile()) return { url: pathToFileURL(candidate).href, shortCircuit: true };
        } catch { /* next candidate */ }
      }
      throw new Error(`OF3a test hook: cannot resolve ${specifier}`);
    }
    const parent = (context as { parentURL?: string }).parentURL;
    if (specifier.startsWith('.') && !path.extname(specifier) && parent?.startsWith('file:')) {
      const base = path.resolve(path.dirname(fileURLToPath(parent)), specifier);
      for (const candidate of [`${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        if (fs.existsSync(candidate)) return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
  load(loadUrl, context, nextLoad) {
    if (loadUrl === SHOW_ALL_REACT_URL) return { format: 'module', source: SHOW_ALL_REACT_SOURCE, shortCircuit: true };
    if (loadUrl.startsWith(STUB_PREFIX)) {
      const key = decodeURIComponent(loadUrl.slice(STUB_PREFIX.length).replace(/\.mjs$/, ''));
      return { format: 'module', source: STUB_SOURCE[key], shortCircuit: true };
    }
    if (loadUrl.startsWith('file:') && loadUrl.endsWith('.json') && !loadUrl.includes('/node_modules/')) {
      const json = fs.readFileSync(fileURLToPath(loadUrl), 'utf8');
      return { format: 'module', source: `export default ${json};`, shortCircuit: true };
    }
    // OF3-FX1 criterion 6: the answer view is rendered here, so a component file is transpiled as the render tests do.
    if (loadUrl.startsWith('file:') && loadUrl.endsWith('.tsx') && fileURLToPath(loadUrl).startsWith(SRC)) {
      const file = fileURLToPath(loadUrl);
      const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        fileName: file,
        compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      });
      return { format: 'module', source: out.outputText, shortCircuit: true };
    }
    return nextLoad(loadUrl, context);
  },
});

interface Of3aGlobals { stored: string[]; requester: number; session: unknown }
const OF3A: Of3aGlobals = { stored: [], requester: 0, session: null };
(globalThis as unknown as { __of3a: Of3aGlobals }).__of3a = OF3A;

// E8 (S6 B3): the subject is the output-format map in the request, pinned at the eight; not the count.
(await import('../../lib/mcp/inventory-test-helpers.ts')).admitTheEight();
const { consentCookieForTests } = (await import('../../lib/sources/consent-cookie-for-tests.ts')) as typeof import('../../lib/sources/consent-cookie-for-tests.ts');

// --- The rows each dataset answers with -----------------------------------------------------------------------------

type Row = Record<string, unknown>;
/** Five rows: two located by a latitude and longitude pair, one by a point column, two with no location. */
const POINT_ROWS: Row[] = [
  { unique_key: 'k1', complaint_type: 'Noise', latitude: '40.712801', longitude: '-73.990001' },
  { unique_key: 'k2', complaint_type: 'Heat', latitude: '40.720002', longitude: '-73.980003' },
  { unique_key: 'k3', complaint_type: 'Noise' },
  { unique_key: 'k4', complaint_type: 'Rodent', location: { type: 'Point', coordinates: [-73.950004, 40.750005] } },
  { unique_key: 'k5', complaint_type: 'Heat', latitude: 'not a number', longitude: '-73.9' },
];
/** 1,203 rows; every 23rd has no location. */
const CAP_ROWS: Row[] = Array.from({ length: 1203 }, (_unused, i) =>
  i % 23 === 0
    ? { unique_key: `c${i}`, complaint_type: `Type ${i % 7}` }
    : { unique_key: `c${i}`, complaint_type: `Type ${i % 7}`, latitude: (40.5 + i / 10000).toFixed(6), longitude: (-74 + i / 10000).toFixed(6) });
const DATASETS: Record<string, Row[] | 'fail'> = {
  'cnt0-0001': [{ count: '12' }],
  'pts1-0001': POINT_ROWS,
  'cap1-0001': CAP_ROWS,
  'nolc-0001': [{ complaint_type: 'Noise', borough: 'Bronx' }, { complaint_type: 'Heat', borough: 'Queens' }],
  'null-0002': [{ complaint_type: 'Noise', latitude: null, longitude: null }, { complaint_type: 'Heat', latitude: 'n/a', longitude: 'n/a' }],
  'null-0001': [{ complaint_type: 'Noise', latitude: null, longitude: null }],
  'none-0000': [],
  'fail-0001': 'fail',
  // OF3-FX1 criterion 6: one row, with a location.
  'one1-0001': [{ complaint_type: 'Noise', latitude: '40.701001', longitude: '-73.901001' }],
};

// OF3-FX1 (website #810): one dataset answering three queries differently, as the staging run's did: a one-row sample,
// the query the answer reports (287 rows, 284 with a location), and an aggregate. Keyed by dataset and query text.
const STAGING_DATASET = 'erm2-nwe9';
const SAMPLE_QUERY = 'SELECT * LIMIT 1';
const REPORTED_QUERY = "SELECT * WHERE complaint_type LIKE 'Noise%' AND incident_zip IN ('11201', '11215')";
const AGGREGATE_QUERY = 'SELECT incident_zip, count(*) GROUP BY incident_zip';
/** The sample's one row: located, and named by a complaint type no row of the reported query carries. */
const SAMPLE_ROWS: Row[] = [{ unique_key: 's1', complaint_type: 'Blocked Driveway', latitude: '40.650001', longitude: '-73.950001' }];
/** 287 rows; the 1st, 101st and 201st have no location. */
const REPORTED_ROWS: Row[] = Array.from({ length: 287 }, (_unused, i) =>
  i % 100 === 0
    ? { unique_key: `n${i}`, complaint_type: i % 2 === 0 ? 'Noise - Residential' : 'Noise - Street/Sidewalk', incident_zip: '11201' }
    : { unique_key: `n${i}`, complaint_type: i % 2 === 0 ? 'Noise - Residential' : 'Noise - Street/Sidewalk', incident_zip: i % 3 === 0 ? '11215' : '11201', latitude: (40.68 + i / 100000).toFixed(6), longitude: (-73.99 + i / 100000).toFixed(6) });
const QUERY_ROWS: Record<string, Row[]> = {
  [`${STAGING_DATASET}|${SAMPLE_QUERY}`]: SAMPLE_ROWS,
  [`${STAGING_DATASET}|${REPORTED_QUERY}`]: REPORTED_ROWS,
  [`${STAGING_DATASET}|${AGGREGATE_QUERY}`]: [{ incident_zip: '11201', count: '150' }, { incident_zip: '11215', count: '137' }],
};

let MCP_REQUESTS: Array<{ method?: string; name?: string }> = [];
const mcp = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const msg = body ? (JSON.parse(body) as { id?: unknown; method?: string; params?: { name?: string; arguments?: Record<string, unknown> } }) : {};
  MCP_REQUESTS.push({ method: msg.method, name: msg.params?.name });
  if (msg.id === undefined) { res.writeHead(202); res.end(); return; }
  const reply = (payload: Record<string, unknown>) => JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...payload });
  if (msg.method === 'initialize') {
    res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'civic-of3a' });
    res.end(reply({ result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'civic-of3a-fixture', version: '0' } } }));
    return;
  }
  if (msg.method === 'prompts/get') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(reply({ error: { code: -32603, message: 'fixture: no skill guidance here' } }));
    return;
  }
  const rows: Row[] | 'fail' = (QUERY_ROWS[`${String(msg.params?.arguments?.dataset_id)}|${String(msg.params?.arguments?.query)}`] as Row[] | undefined)
    ?? DATASETS[String(msg.params?.arguments?.dataset_id ?? 'cnt0-0001')] ?? DATASETS['cnt0-0001'];
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  if (rows === 'fail') {
    res.end(`event: message\ndata: ${reply({ result: { isError: true, content: [{ type: 'text', text: 'fixture: the source failed' }] } })}\n\n`);
    return;
  }
  res.end(`event: message\ndata: ${reply({ result: { content: [{ type: 'text', text: JSON.stringify({ data: rows, total_rows: (rows as Row[]).length }) }] } })}\n\n`);
});
// Fixed ports: the flows statement's hash, and so the record's content hash, covers the sources' addresses, so a port
// the OS assigns would move every record pin below on every run. Both sit below 32768, outside the ephemeral ranges
// (Linux 32768-60999, macOS 49152-65535), where a port the OS hands another process cannot take them (OF3-FX4, 2C), and
// no other tracked file binds either.
await new Promise<void>((resolve) => mcp.listen(24831, '127.0.0.1', () => resolve()));
mcp.unref();
const MCP_ORIGIN = `http://127.0.0.1:${(mcp.address() as AddressInfo).port}`;

// --- The model, following one script of tool calls per drive ----------------------------------------------------------

/** A message of a request the model receives, as this file reads it. */
interface SentMessage { role?: string; content?: unknown; tool_call_id?: string; tool_calls?: Array<{ id?: string; function?: { name?: string } }> }
/** A scripted turn's arguments, or (OF3-FX1) a function of the messages the model received on that turn. */
interface ScriptedCall { name: string; args: Record<string, unknown> | ((messages: SentMessage[]) => Record<string, unknown>) }
let SCRIPT: ScriptedCall[] = [];
let MODEL_REQUESTS: Array<Record<string, unknown>> = [];
const model = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf8');
    const body = JSON.parse(raw) as Record<string, unknown>;
    MODEL_REQUESTS.push(body);
    const messages = (body.messages ?? []) as SentMessage[];
    const turn = messages.filter((m) => m.role === 'assistant' && m.tool_calls).length;
    const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
    if (body.stream === true) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const frame = (payload: Record<string, unknown>) =>
        `data: ${JSON.stringify({ id: 'chatcmpl-of3a', object: 'chat.completion.chunk', created: 1, model: 'fake/model', ...payload })}\n\n`;
      res.write(frame({ choices: [{ index: 0, delta: { content: ANSWER }, finish_reason: null }] }));
      res.write(frame({ choices: [], usage }));
      res.end('data: [DONE]\n\n');
      return;
    }
    const next = Array.isArray(body.tools) && body.tools.length > 0 ? SCRIPT[turn] : undefined;
    // OF3b: a scripted turn the model endpoint fails, so the run does not complete.
    if (next?.name === '__fail__') {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'fixture: the model endpoint failed' } }));
      return;
    }
    const args = next ? (typeof next.args === 'function' ? next.args(messages) : next.args) : undefined;
    const toolCalls = next ? [{ id: `call-of3a-${turn}`, type: 'function', function: { name: next.name, arguments: JSON.stringify(args) } }] : undefined;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      id: 'chatcmpl-of3a',
      object: 'chat.completion',
      created: 1,
      model: 'fake/model',
      choices: [{ index: 0, message: { role: 'assistant', content: next ? null : ANSWER, ...(toolCalls ? { tool_calls: toolCalls } : {}) }, finish_reason: next ? 'tool_calls' : 'stop' }],
      usage,
    }));
  });
});
await new Promise<void>((resolve) => model.listen(24832, '127.0.0.1', () => resolve()));
model.unref();
const MODEL_ORIGIN = `http://127.0.0.1:${(model.address() as AddressInfo).port}`;

// --- Environment, before any app module loads --------------------------------------------------------------------

for (const name of [
  'DATA_COMMONS_API_KEY', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL', 'SITE_SEAL_ONLY', 'SITE_OUTPUT_FORMAT', 'MODEL_API_KEY',
  'OPENAI_API_KEY', 'MODEL_API_KIND', 'MODEL_API_AUTH', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'EXECUTOR_DRIVER',
  'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'SOURCE_ROUTING', 'SOCRATA_APP_TOKEN', 'DC_API_KEY',
  'CKAN_MCP_URL', 'BOSTON_MCP_URL',
]) {
  delete process.env[name];
}
process.env.RATE_LIMIT_SECRET = 'fixture';
process.env.SOCRATA_MCP_URL = `${MCP_ORIGIN}/socrata/mcp`;
process.env.DATA_COMMONS_MCP_URL = `${MCP_ORIGIN}/dc/mcp`;
process.env.OPENROUTER_API_KEY = 'placeholder-model-key-of3a';
process.env.MODEL_API_BASE_URL = `${MODEL_ORIGIN}/v1`;
process.env.MODEL_CATALOG = JSON.stringify([
  {
    id: 'fixture-fast', name: 'Fixture Model', provider: 'Example Provider', supports_tools: true,
    endpointModel: 'example-fixture-deployment', model: 'vendor/model-fixture-1', default: true, evaluator: 1,
  },
]);
const { REFERENCE_IDENTITY_ENV } = await import('../../lib/evidence/reference-identity-fixture.ts');
for (const [name, value] of Object.entries(REFERENCE_IDENTITY_ENV)) process.env[name] ??= value;
process.env.PUBLISHER_KEY_ID = 'fixture-kid';

const { _resetDefaultModelClientForTests } = await import('../../lib/model-client.ts');
_resetDefaultModelClientForTests();

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const importOrNull = (relative: string): Promise<Mod | null> =>
  import(pathToFileURL(path.join(SRC, relative)).href).catch(() => null);
const registry = (await importOrNull('lib/output-format/registry.ts'))!;
/** The present step's module and the map builder, once they exist (absent at the base). */
const presentModule = await importOrNull('lib/output-format/present-step.ts');

/** The map format this file registers for itself, offered. */
const MAP_FORMAT = { id: 'fixture-map', version: '1' } as const;
registry.registerOutputFormatForTests({ ...MAP_FORMAT, label: 'Fixture map', description: 'A map format a test registers.', offered: true, kind: 'map' });

const { buildEvidencePackage } = await import('../../lib/evidence/packager.ts');
const verifyCore = await import('@typedstandards/verify-core');
const verifyCoreVersion = (await import('@typedstandards/verify-core/package.json', { with: { type: 'json' } })).default.version;
const { ed25519ph, ed25519 } = await import('@noble/curves/ed25519.js');
const { default: Ajv2020 } = (await import('ajv/dist/2020.js')) as unknown as { default: new (options: Record<string, unknown>) => { compile(schema: unknown): ((data: unknown) => boolean) & { errors?: unknown } } };
const SCHEMA = JSON.parse(fs.readFileSync(path.join(SRC, 'lib/output-format/schema/squidmaps-map.d7cdb725.schema.json'), 'utf8')) as Record<string, unknown>;
const validateMap = new Ajv2020({ strict: false, validateFormats: false }).compile(SCHEMA);

// --- The drives ----------------------------------------------------------------------------------------------------

type Json = Record<string, unknown>;
interface Drive {
  name: string;
  status: number;
  text: string;
  modelRequests: Array<Record<string, unknown>>;
  mcpRequests: Array<{ method?: string; name?: string }>;
}

const COOKIE = consentCookieForTests();
const compareStreamRoute = await import('./compare-stream/route.ts');
const recordsRoute = (await import('./records/route.ts')) as unknown as { POST: (request: Request) => Promise<Response> };

const getData = (dataset: string): ScriptedCall => ({ name: 'socrata__get_data', args: { type: 'query', dataset_id: dataset, query: 'SELECT *' } });
const present = (result: unknown, label: unknown): ScriptedCall => ({ name: 'present_result', args: { result, label } });

async function drive(name: string, script: ScriptedCall[], options: { format?: boolean | { id: string; version: string }; routing?: 'in-loop'; bothPanels?: boolean; requester?: number } = {}): Promise<Drive> {
  process.env.SITE_OUTPUT_FORMAT = 'on';
  if (options.routing) process.env.SOURCE_ROUTING = options.routing;
  SCRIPT = script;
  MODEL_REQUESTS = [];
  MCP_REQUESTS = [];
  randomCounter = 0;
  if (options.requester !== undefined) OF3A.requester = options.requester;
  else OF3A.requester += 1;
  const format = options.format === true ? { ...MAP_FORMAT } : options.format || undefined;
  try {
    const response = await compareStreamRoute.POST(new Request('http://localhost/api/compare-stream', {
      method: 'POST',
      headers: { cookie: COOKIE },
      body: JSON.stringify({ query: QUESTION, model: 'fixture-fast', portal: PORTAL, mcpOnly: options.bothPanels !== true, ...(format ? { outputFormat: format } : {}) }),
    }) as never);
    const text = await response.text();
    return { name, status: response.status, text, modelRequests: MODEL_REQUESTS, mcpRequests: MCP_REQUESTS };
  } finally {
    delete process.env.SITE_OUTPUT_FORMAT;
    delete process.env.SOURCE_ROUTING;
  }
}

const AUTO_ALL = await drive('Auto, all sources', [getData('cnt0-0001')]);
const AUTO_IN_LOOP = await drive('Auto, in loop', [{ name: 'load_source', args: { alias: 'socrata' } }, getData('cnt0-0001')], { routing: 'in-loop' });
const MAP_POINTS = await drive('map: points', [getData('cnt0-0001'), getData('pts1-0001'), present(2, 'complaint_type')], { format: true });
const MAP_CAP = await drive('map: over the cap', [getData('cap1-0001'), present(1, 'complaint_type')], { format: true });
const MAP_IN_LOOP = await drive('map: in loop', [{ name: 'load_source', args: { alias: 'socrata' } }, getData('pts1-0001'), present(2, 'complaint_type')], { format: true, routing: 'in-loop' });
const MAP_NO_SUCH_RESULT = await drive('map: a result that names no call', [getData('pts1-0001'), present(7, 'complaint_type')], { format: true });
const MAP_NO_SUCH_LABEL = await drive('map: a label the result lacks', [getData('pts1-0001'), present(1, 'not_a_column')], { format: true });
const MAP_NOT_CALLED = await drive('map: the step never called', [getData('pts1-0001')], { format: true });
const MAP_NO_LOCATION_COLUMNS = await drive('map: no location column', [getData('nolc-0001'), present(1, 'complaint_type')], { format: true });
const MAP_NONE_LOCATED_2 = await drive('map: none of 2 rows located', [getData('null-0002'), present(1, 'complaint_type')], { format: true });
const MAP_NONE_LOCATED_1 = await drive('map: the one row not located', [getData('null-0001'), present(1, 'complaint_type')], { format: true });
const MAP_NO_ROWS = await drive('map: no rows', [getData('none-0000'), present(1, 'complaint_type')], { format: true });
const MAP_RESULT_FAILED = await drive('map: the named call failed', [getData('fail-0001'), present(1, 'complaint_type')], { format: true });
/** A Sandbox question in a map format (K3 = A: maps are Standard-session only), as OF2 drives the notebook route. */
const notebookRoute = await import('./query-notebook/route.ts');
async function sandboxMapDrive(): Promise<{ status: number; body: string; modelRequests: number }> {
  process.env.SITE_OUTPUT_FORMAT = 'on';
  MODEL_REQUESTS = [];
  OF3A.requester += 1;
  OF3A.session = { user: { id: 'fixture-account' } };
  try {
    const response = await notebookRoute.POST(new Request('http://localhost/api/query-notebook', {
      method: 'POST',
      headers: { cookie: COOKIE },
      body: JSON.stringify({ query: QUESTION, portal: PORTAL, outputFormat: { ...MAP_FORMAT } }),
    }) as never);
    const body = await response.text();
    return { status: response.status, body, modelRequests: MODEL_REQUESTS.length };
  } finally {
    OF3A.session = null;
    delete process.env.SITE_OUTPUT_FORMAT;
  }
}
const SANDBOX_MAP = await sandboxMapDrive();
const MAP_RUNS = [MAP_POINTS, MAP_CAP, MAP_IN_LOOP, MAP_NO_SUCH_RESULT, MAP_NO_SUCH_LABEL, MAP_NOT_CALLED, MAP_NO_LOCATION_COLUMNS, MAP_NONE_LOCATED_2, MAP_NONE_LOCATED_1, MAP_NO_ROWS, MAP_RESULT_FAILED];

// OF3b's drives (website #810), here with OF3a's: node:test starts each test as it is declared, so a drive made after the
// first test() runs beside tests that reset the shared random sequence (`publish`).
const PLAIN_MAP = { id: 'plain-map', version: '1' } as const;
wideRandom = true;
const MAP_PLAIN = await drive('map: the site\'s own plain map', [getData('cnt0-0001'), getData('pts1-0001'), present(2, 'complaint_type')], { format: PLAIN_MAP });
const MAP_BOTH_PANELS = await drive('map: with the comparison\'s second panel', [getData('pts1-0001'), present(1, 'complaint_type')], { format: true, bothPanels: true });
/** A requester of its own, as the anonymous limit counts one: eleven refusals, then an "Auto" question. */
const LIMIT_REQUESTER = 9000;
const LIMIT_REFUSALS: Drive[] = [];
for (let i = 0; i < 11; i++) LIMIT_REFUSALS.push(await drive(`map: refusal ${i + 1} for one requester`, [], { format: PLAIN_MAP, bothPanels: true, requester: LIMIT_REQUESTER }));
const LIMIT_AFTER = await drive('Auto, after eleven refusals', [getData('cnt0-0001')], { requester: LIMIT_REQUESTER });
const MAP_ACCEPTED_THEN_REFUSED = await drive('map: accepted, then refused', [getData('pts1-0001'), present(1, 'complaint_type'), present(1, 'not_a_column')], { format: true });
const MAP_REFUSED_TWICE = await drive('map: refused twice, the last for a failed call', [getData('pts1-0001'), present(7, 'complaint_type'), getData('fail-0001'), present(3, 'complaint_type')], { format: true });
const MAP_NOT_COMPLETED = await drive('map: the run does not complete', [getData('pts1-0001'), present(1, 'complaint_type'), { name: '__fail__', args: {} }], { format: true });
/** Fold 5 (the seat's 7224717454, flag 5): a failed request beside the map step, with a second request and alone. */
const MAP_ONE_OF_TWO_FAILED = await drive('map: one of two requests failed, then the step', [getData('fail-0001'), getData('pts1-0001'), present(2, 'complaint_type')], { format: true });
const MAP_ONLY_REQUEST_FAILED = await drive('map: the only request failed, then the step', [getData('fail-0001'), present(1, 'complaint_type')], { format: true });

// OF3-FX1's drives (website #810): the map names the call it draws.
//
// THE STAGING SHAPE. In loop, as the staging run was: `load_source` (call 1), a one-row sample of a dataset (call 2), the
// query the answer reports on that dataset (call 3: 287 rows, 284 with a location), an aggregate of it (call 4), then
// the scripted AI's map choice. The script chooses the way the guidance asks: it takes the number shown at the start of
// call 3's result. WHERE NO NUMBER IS SHOWN, ITS FALLBACK COUNTS ITS OWN DATA CALLS ONLY, leaving the site's steps out.
// That fallback encodes the premises' hypothesis (planning `of3-fx1-premises.md`, "The hypothesis"), the one sequence
// every measured fact of the staging run fits; it is not a measurement of a real model. The staging re-read after the
// fix is this test with a real model. At `04c99df` no number is shown, so the script names call 2 and the map draws
// the sample's one row: criterion 4 fails at its assertion there.
const loadSocrata: ScriptedCall = { name: 'load_source', args: { alias: 'socrata' } };
const stagingQuery = (query: string): ScriptedCall => ({ name: 'socrata__get_data', args: { type: 'query', dataset_id: STAGING_DATASET, query } });
/** The model turn, counting from 0, that made the reported query: its call id is `call-of3a-2`. */
const REPORTED_TURN = 2;
const SITE_STEP_NAMES = ['load_source', 'find_source', 'present_result'];
/** The scripted AI's reading of the reported query's number: shown on its result, else its own count of data calls. */
function numberOfReportedQuery(messages: SentMessage[]): number {
  const answer = messages.find((m) => m.role === 'tool' && m.tool_call_id === `call-of3a-${REPORTED_TURN}`);
  const shown = /^\[call (\d+)\]/.exec(typeof answer?.content === 'string' ? answer.content : '');
  if (shown) return Number(shown[1]);
  let dataCalls = 0;
  for (const m of messages) {
    for (const c of m.tool_calls ?? []) {
      if (!SITE_STEP_NAMES.includes(c.function?.name ?? '')) dataCalls += 1;
      if (c.id === `call-of3a-${REPORTED_TURN}`) return dataCalls;
    }
  }
  return dataCalls;
}
const presentReported: ScriptedCall = { name: 'present_result', args: (messages) => ({ result: numberOfReportedQuery(messages), label: 'complaint_type' }) };
const STAGING_CALLS: ScriptedCall[] = [loadSocrata, stagingQuery(SAMPLE_QUERY), stagingQuery(REPORTED_QUERY), stagingQuery(AGGREGATE_QUERY)];
const MAP_STAGING_SHAPE = await drive('map: the staging run\'s shape', [...STAGING_CALLS, presentReported], { format: PLAIN_MAP, routing: 'in-loop' });
/** The staging run's two map steps: a first choice naming the site's load (refused), then the script's choice. */
const MAP_STAGING_REFUSED_FIRST = await drive('map: the staging shape, the load named first', [...STAGING_CALLS, present(1, 'complaint_type'), presentReported], { format: PLAIN_MAP, routing: 'in-loop' });
/** A wrong choice accepted, then corrected: the sample (call 2), then the reported query (call 3). */
const MAP_CORRECTED = await drive('map: the sample chosen, then corrected', [...STAGING_CALLS, present(2, 'complaint_type'), present(3, 'complaint_type')], { format: PLAIN_MAP, routing: 'in-loop' });
// Criterion 6 (the seat's 7227472311): two accepted choices, one naming a call with no location column (call 2), one
// naming a call whose one row has a location (call 3), in both orders.
const TWO_CHOICE_CALLS: ScriptedCall[] = [loadSocrata, getData('nolc-0001'), getData('one1-0001')];
const MAP_NO_COLUMN_THEN_DRAWN = await drive('map: no location column, then one located row', [...TWO_CHOICE_CALLS, present(2, 'complaint_type'), present(3, 'complaint_type')], { format: PLAIN_MAP, routing: 'in-loop' });
const MAP_DRAWN_THEN_NO_COLUMN = await drive('map: one located row, then no location column', [...TWO_CHOICE_CALLS, present(3, 'complaint_type'), present(2, 'complaint_type')], { format: PLAIN_MAP, routing: 'in-loop' });
// OF3-FX2's drive (website #810): the one refusal no drive above makes, a `label` that is not text.
const MAP_LABEL_NOT_TEXT = await drive('map: a label that is not text', [getData('pts1-0001'), present(1, 42)], { format: true });


// --- Readers --------------------------------------------------------------------------------------------------------

interface Span { name: string; parentSpanId?: string; attributes: Array<{ key: string; value: { stringValue?: string; intValue?: string; boolValue?: boolean } }> }
function events(d: Drive): Json[] {
  return d.text.split('\n').filter((l) => l.startsWith('data: ')).flatMap((l) => {
    try { return [JSON.parse(l.slice('data: '.length)) as Json]; } catch { return []; }
  });
}
function traceOf(d: Drive): Json {
  const trace = events(d).find((e) => e.type === 'trace')?.data as Json | undefined;
  assert.ok(trace, `${d.name}: premise: the route emitted no trace (status ${d.status}):\n${d.text.slice(0, 600)}`);
  return trace!;
}
function spansOf(d: Drive): Span[] {
  return (traceOf(d) as { resourceSpans: Array<{ scopeSpans: Array<{ spans: Span[] }> }> }).resourceSpans[0].scopeSpans[0].spans;
}
const attrs = (span: Span) => Object.fromEntries(span.attributes.map((a) => [a.key, a.value.stringValue ?? a.value.intValue ?? a.value.boolValue]));
function toolCallsOf(d: Drive): Json[] {
  const complete = events(d).find((e) => e.type === 'complete' && e.panel === 'withMcp')?.data as { tools_called?: Json[] } | undefined;
  assert.ok(complete, `${d.name}: premise: the run did not complete:\n${d.text.slice(0, 600)}`);
  return complete!.tools_called ?? [];
}
function systemPromptOf(request: Record<string, unknown>): string {
  const system = ((request.messages ?? []) as Array<{ role?: string; content?: unknown }>).find((m) => m.role === 'system');
  return typeof system?.content === 'string' ? system.content : '';
}
const toolNamesOf = (request: Record<string, unknown>): string[] =>
  ((request.tools ?? []) as Array<{ function?: { name?: string } }>).map((t) => t.function?.name ?? '');

/**
 * Publish a run through the real handler, with its own calls; the package as stored. The setting is on while it
 * publishes, as for the drive: the publish route accepts a record that states a format only from an instance that
 * offers it (OF3-FX5; `output-format-publish-driven.test.ts` drives the publish under each setting).
 */
async function publish(d: Drive, extensions?: Json): Promise<Json> {
  OF3A.stored = [];
  randomCounter = 0;
  process.env.SITE_OUTPUT_FORMAT = 'on';
  const res = await recordsRoute.POST(new Request('http://localhost/api/records', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      trace: traceOf(d),
      prompt: QUESTION,
      output: ANSWER,
      toolCalls: toolCallsOf(d),
      model: 'fixture-fast',
      tokenUsage: { promptTokens: 10, completionTokens: 5 },
      promptVisibility: 'full_text',
      captureMethod: 'chat-flow-stream',
      title: 'Fixture record',
      summary: 'A fixture.',
      visibility: 'sealed',
      ...(extensions ? { extensions } : {}),
    }),
  })).finally(() => { delete process.env.SITE_OUTPUT_FORMAT; });
  assert.equal(res.status, 200, `${d.name}: the publish was refused: ${await res.clone().text()}`);
  assert.equal(OF3A.stored.length, 1, 'premise: the handler stored one package');
  return JSON.parse(OF3A.stored[0]) as Json;
}
const RECORDS = new Map<Drive, Json>();
async function recordOf(d: Drive): Promise<Json> {
  if (!RECORDS.has(d)) RECORDS.set(d, await publish(d));
  return RECORDS.get(d)!;
}
async function formatOf(d: Drive): Promise<Json> {
  const ext = ((await recordOf(d)).extensions ?? {}) as Json;
  assert.ok(KEY in ext, `${d.name}: the record has no ${KEY} key: ${JSON.stringify(Object.keys(ext))}`);
  return ext[KEY] as Json;
}

/** The rows a fixture located, by position from 1, as the test reads them (independently of the builder). */
function expectedLocated(rows: Row[]): Array<{ id: string; lon: number; lat: number; name: unknown }> {
  const out: Array<{ id: string; lon: number; lat: number; name: unknown }> = [];
  rows.forEach((row, i) => {
    const lat = Number(row.latitude);
    const lon = Number(row.longitude);
    const loc = row.location as { coordinates?: number[] } | undefined;
    if (typeof row.latitude === 'string' && Number.isFinite(lat) && Number.isFinite(lon)) out.push({ id: String(i + 1), lon, lat, name: row.complaint_type });
    else if (loc?.coordinates) out.push({ id: String(i + 1), lon: loc.coordinates[0], lat: loc.coordinates[1], name: row.complaint_type });
  });
  return out;
}

// --- Premises ---------------------------------------------------------------------------------------------------------

test('premise: every drive ran to completion and emitted its trace', () => {
  for (const d of [AUTO_ALL, AUTO_IN_LOOP, ...MAP_RUNS]) {
    assert.equal(d.status, 200, d.name);
    toolCallsOf(d);
    traceOf(d);
  }
});

// --- Criterion 1: the map is the named result's located rows, one for one -------------------------------------------

test('criterion 1 (red): the map\'s features are the named result\'s located rows, one for one, each carrying its row\'s id', async () => {
  for (const d of [MAP_POINTS, MAP_IN_LOOP]) {
    const format = await formatOf(d);
    const map = format.map as { features: Array<{ id: string; geometry: { coordinates: number[] }; properties: Json }> } | undefined;
    assert.ok(map, `${d.name}: the record has no map: ${JSON.stringify(format).slice(0, 400)}`);
    const expected = expectedLocated(POINT_ROWS);
    assert.deepEqual(map!.features.map((f) => f.id), expected.map((e) => e.id), d.name);
    assert.deepEqual(map!.features.map((f) => f.geometry.coordinates), expected.map((e) => [e.lon, e.lat]), d.name);
    assert.deepEqual(map!.features.map((f) => f.properties.name), expected.map((e) => e.name), d.name);
    assert.deepEqual(format.outcome, { drawn: true }, d.name);
    assert.deepEqual(format.counts, { returned: 5, drawn: 3, withoutLocation: 2, beyondCap: 0 }, d.name);
  }
});

test('criterion 1 (red): over 1,000 located rows the map keeps the first 1,000 in the source\'s order, and the counts say so', async () => {
  const format = await formatOf(MAP_CAP);
  const located = expectedLocated(CAP_ROWS);
  assert.ok(located.length > 1000, 'premise: the fixture holds more than 1,000 located rows');
  const counts = format.counts as Record<string, number>;
  assert.deepEqual(counts, { returned: 1203, drawn: 1000, withoutLocation: 1203 - located.length, beyondCap: located.length - 1000 });
  assert.equal(counts.drawn + counts.withoutLocation + counts.beyondCap, counts.returned);
  const features = (format.map as { features: Array<{ id: string }> }).features;
  assert.deepEqual(features.map((f) => f.id), located.slice(0, 1000).map((e) => e.id));
});

test('criterion 1 (red): every record that carries counts states drawn + withoutLocation + beyondCap = returned', async () => {
  let carried = 0;
  for (const d of MAP_RUNS) {
    const counts = (await formatOf(d)).counts as Record<string, number> | undefined;
    if (!counts) continue;
    carried += 1;
    assert.equal(counts.drawn + counts.withoutLocation + counts.beyondCap, counts.returned, d.name);
  }
  assert.ok(carried >= 7, `premise: ${carried} records carried counts`);
});

// --- Criterion 2: the builder reads rows only -----------------------------------------------------------------------

test('criterion 2 (red): a coordinate in the AI\'s text only never reaches the map; no free-text field carries the question or the answer', async () => {
  for (const d of [MAP_POINTS, MAP_CAP, MAP_IN_LOOP]) {
    const answer = (events(d).find((e) => e.type === 'complete' && e.panel === 'withMcp')?.data as { content?: string } | undefined)?.content ?? '';
    assert.ok(answer.includes(String(TEXT_LAT)) && answer.includes(TOKEN), `${d.name}: premise: the answer carries the text-only coordinate and the question's word`);
    const map = (await formatOf(d)).map as { name: string; description: string; legend: unknown; features: Array<{ geometry: { coordinates: number[] } }> };
    assert.ok(map, `${d.name}: no map`);
    const coordinates = map.features.flatMap((f) => f.geometry.coordinates);
    assert.ok(!coordinates.includes(TEXT_LAT) && !coordinates.includes(TEXT_LON), `${d.name}: the answer's coordinate reached the map`);
    const freeText = JSON.stringify({ name: map.name, description: map.description, legend: map.legend });
    assert.ok(!freeText.includes(TOKEN), `${d.name}: a free-text field carries the question's word: ${freeText}`);
    assert.ok(!JSON.stringify(map).includes(TOKEN), `${d.name}: the map carries the question's word`);
  }
});

// --- Criterion 3: the step's arguments are identifiers; each no-map reason is driven --------------------------------

/** The present span of a run (the last one), with its attributes. */
function presentSpan(d: Drive): Record<string, unknown> | undefined {
  const found = spansOf(d).filter((s) => s.name === 'mcp_tool_call' && attrs(s)['tool.operation_type'] === 'present_result');
  return found.length > 0 ? attrs(found[found.length - 1]) : undefined;
}

const NO_MAP: Array<[Drive, string, 'accepted' | 'refused' | 'none', Record<string, number> | undefined]> = [
  [MAP_NO_SUCH_RESULT, 'no-result-named', 'refused', undefined],
  [MAP_NO_SUCH_LABEL, 'no-result-named', 'refused', undefined],
  [MAP_NOT_CALLED, 'no-result-named', 'none', undefined],
  [MAP_NO_LOCATION_COLUMNS, 'no-location-columns', 'accepted', { returned: 2, drawn: 0, withoutLocation: 2, beyondCap: 0 }],
  [MAP_NONE_LOCATED_2, 'no-located-rows', 'accepted', { returned: 2, drawn: 0, withoutLocation: 2, beyondCap: 0 }],
  [MAP_NONE_LOCATED_1, 'no-located-rows', 'accepted', { returned: 1, drawn: 0, withoutLocation: 1, beyondCap: 0 }],
  [MAP_NO_ROWS, 'no-located-rows', 'accepted', { returned: 0, drawn: 0, withoutLocation: 0, beyondCap: 0 }],
  [MAP_RESULT_FAILED, 'result-failed', 'refused', undefined],
];
for (const [d, reason, step, counts] of NO_MAP) {
  test(`criterion 3 (red) (${d.name}): the record states no map, reason ${reason}, ${counts ? 'with' : 'without'} counts; the step is ${step}`, async () => {
    const format = await formatOf(d);
    assert.deepEqual(format.outcome, { drawn: false, reason }, JSON.stringify(format).slice(0, 300));
    assert.ok(!('map' in format), `${d.name}: a record with no map carries one`);
    if (counts) assert.deepEqual(format.counts, counts);
    else assert.ok(!('counts' in format), `${d.name}: counts on ${reason}: ${JSON.stringify(format.counts)}`);
    const span = presentSpan(d);
    if (step === 'none') {
      assert.equal(span, undefined);
    } else {
      assert.ok(span, `${d.name}: no present span`);
      assert.equal(span!['tool.present_outcome'], step);
      for (const refused of ['error', 'mcp.source', 'mcp.server.id', 'mcp.alias', 'mcp.pack_id', 'tool.upstream_name']) {
        assert.ok(!(refused in span!), `${d.name}: the present span carries ${refused}`);
      }
    }
  });
}

test('criterion 3 (red): a present_result call is answered by the site: no source receives it, and the record\'s call states its outcome', () => {
  for (const d of MAP_RUNS) {
    assert.ok(!d.mcpRequests.some((r) => r.name === 'present_result' || String(r.name).endsWith('present_result')), `${d.name}: the source received a present_result call`);
    for (const call of toolCallsOf(d).filter((c) => c.name === 'present_result')) {
      assert.equal(call.operationType, 'present_result', d.name);
      assert.ok(call.presentOutcome === 'accepted' || call.presentOutcome === 'refused', `${d.name}: ${JSON.stringify(call)}`);
      assert.ok(!call.failed, `${d.name}: a present call recorded as failed`);
    }
  }
});

test('criterion 3 (red): the step\'s arguments are identifiers: the recorded arguments are the call\'s, and a refusal tells the AI why', () => {
  const refusedTexts = [MAP_NO_SUCH_RESULT, MAP_NO_SUCH_LABEL].map((d) => {
    const last = d.modelRequests[d.modelRequests.length - 1];
    const toolMessages = ((last.messages ?? []) as Array<{ role?: string; content?: unknown }>).filter((m) => m.role === 'tool');
    return String(toolMessages[toolMessages.length - 1]?.content ?? '');
  });
  assert.ok(/result/.test(refusedTexts[0]) && /Nothing was mapped/.test(refusedTexts[0]), refusedTexts[0]);
  assert.ok(/label/.test(refusedTexts[1]) && refusedTexts[1].includes('complaint_type'), refusedTexts[1]);
});

// --- Criterion 4: the record's map validates; ids are checked; the record verifies; no source for the step -----------

test('criterion 4 (red): every map a record carries validates against the schema copy (squidmaps-map-spec@d7cdb725)', async () => {
  const schemaHash = createHash('sha256').update(fs.readFileSync(path.join(SRC, 'lib/output-format/schema/squidmaps-map.d7cdb725.schema.json'))).digest('hex');
  assert.equal(schemaHash, 'ac0aad31f9e695ac34ab0d1a8653ee86e85ebc5c73141eccd4c8e45e853f089a', 'the schema copy is not the bytes at d7cdb725');
  let maps = 0;
  for (const d of MAP_RUNS) {
    const map = (await formatOf(d)).map;
    if (map === undefined) continue;
    maps += 1;
    assert.equal(validateMap(map), true, `${d.name}: ${JSON.stringify(validateMap.errors)}`);
    assert.deepEqual(Object.keys(map as Json).sort(), ['basemap', 'description', 'extent', 'features', 'legend', 'name', 'view']);
  }
  assert.equal(maps, 3, 'premise: three runs drew a map');
});

test('criterion 4 (red): a record whose map repeats a feature id is refused at packaging by the producer\'s own check', async () => {
  const trace = structuredClone(traceOf(MAP_POINTS)) as { resourceSpans: Array<{ scopeSpans: Array<{ spans: Span[] }> }> };
  const root = trace.resourceSpans[0].scopeSpans[0].spans.find((s) => !s.parentSpanId)!;
  const entry = root.attributes.find((a) => a.key === 'analysis.output_format_result');
  assert.ok(entry, 'the root span states no outcome');
  const planted = JSON.parse(entry!.value.stringValue!) as { map: { features: Array<{ id: string }> } };
  planted.map.features[1].id = planted.map.features[0].id;
  assert.equal(validateMap(planted.map), true, 'premise: the schema admits the duplicate (OF0 item 4)');
  entry!.value.stringValue = JSON.stringify(planted);
  assert.throws(() => buildEvidencePackage({
    trace, prompt: QUESTION, output: ANSWER, toolCalls: toolCallsOf(MAP_POINTS) as never, model: 'vendor/model-fixture-1',
    tokenUsage: { promptTokens: 10, completionTokens: 5 }, promptVisibility: 'full_text', title: 'Map', summary: 'Map.',
    type: 'content/analysis/v1', captureMethod: 'chat-flow-stream', contentProfile: 'datHere',
  } as never), /appears more than once/);
});

function packaged(d: Drive): { pkg: Json; hash: string } {
  const built = buildEvidencePackage({
    trace: traceOf(d), prompt: QUESTION, output: ANSWER, toolCalls: toolCallsOf(d) as never, model: 'vendor/model-fixture-1',
    tokenUsage: { promptTokens: 10, completionTokens: 5 }, promptVisibility: 'full_text', title: 'Map', summary: 'Map.',
    type: 'content/analysis/v1', captureMethod: 'chat-flow-stream', contentProfile: 'datHere',
    // The datHere content rule hashes the notebook (verify-core 0.15.4 and on), as W1-7's record carries one.
    extensions: { 'org.civicaitools.notebook': { nbformat: 4, nbformat_minor: 5, cells: [], metadata: {} } },
    // A platform signer, as the publish route names one, under the key id the record states, so host-core can serve it under a registry.
    signer: { bindingTier: 'platform', identifier: 'fixture-kid', displayName: 'Fixture host' },
  } as never);
  return { pkg: built.pkg as unknown as Json, hash: built.hash };
}

test('criterion 4 (red): a map record carries its map, and verifies at verify-core 0.19.0', async () => {
  assert.equal(verifyCoreVersion, '0.19.0');
  for (const d of [MAP_POINTS, MAP_CAP]) {
    const { pkg, hash: packageHash } = packaged(d);
    assert.ok(((pkg.extensions as Json)[KEY] as Json | undefined)?.map, `${d.name}: premise: the record carries its map`);
    const seed = Uint8Array.from(Array.from({ length: 32 }, (_unused, i) => (i * 17 + 3) & 0xff));
    const raw = ed25519.getPublicKey(seed);
    const spki = Buffer.concat([Buffer.from([0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00]), Buffer.from(raw)]).toString('base64');
    const kid = String((pkg.metadata as Json).signingKeyId);
    const signature = { signature: Buffer.from(ed25519ph.sign(new TextEncoder().encode(packageHash), seed)).toString('base64'), publicKey: spki, algorithm: 'Ed25519ph', kid };
    const keyRegistry = { keys: [{ kid, publicKey: spki, status: 'active', activatedAt: '2026-01-01T00:00:00.000Z', deprecatedAt: null, revokedAt: null, signerIdentity: pkg.signer }] };
    const failFetch = (() => { throw new Error('verify-core touched the network'); }) as never;
    const result = await verifyCore.verifyEvidence(
      { package: pkg as never, packageHash, signature: signature as never, rekorEntryId: null, lifecycle: null },
      { registry: keyRegistry as never, fetch: failFetch },
    );
    assert.equal(result.hashMatch, true, d.name);
    assert.equal(result.signatureValid, true, d.name);
    assert.equal(result.contentHash?.status, 'ok', d.name);
    // host-core's check (S5) runs outside this repository, which does not depend on host-core: with
    // OF3A_HOST_DRIVE_DIR set (CI sets nothing), the signed record is written there as the CLI's `sign` prints one.
    const out = process.env.OF3A_HOST_DRIVE_DIR;
    if (out) {
      const signer = pkg.signer as Json;
      fs.writeFileSync(path.join(out, `${d.name.replace(/\W+/g, '-')}.signed.json`), JSON.stringify({ package: pkg, envelopeHash: packageHash, signature: { ...signature, kid: signer.identifier } }));
    }
  }
});

test('criterion 4 (red): the provenance graph states no source agent and no data-source entry for the step', async () => {
  for (const d of [MAP_POINTS, MAP_IN_LOOP, MAP_NO_SUCH_RESULT, MAP_RESULT_FAILED]) {
    const pkg = await recordOf(d);
    const graph = JSON.stringify(pkg.provenance);
    assert.ok(!graph.includes('mcp-server:unknown'), `${d.name}: the graph names an unknown source`);
    const dataSources = (pkg.dataSources ?? []) as Array<{ sourceId?: string }>;
    assert.ok(!dataSources.some((e) => e.sourceId === 'unknown'), `${d.name}: ${JSON.stringify(dataSources)}`);
    const nodes = ((pkg.provenance as { '@graph'?: Json[] })['@graph'] ?? []) as Json[];
    const presentActivities = nodes.filter((n) => JSON.stringify(n).includes('present_result') && JSON.stringify(n).includes('civic:presentOutcome'));
    assert.ok(presentActivities.length > 0, `${d.name}: the graph states no present_result activity with its outcome`);
    for (const node of presentActivities) assert.ok(!('civic:sourceId' in node), `${d.name}: the step's activity names a source`);
  }
});

// --- Criterion 5: a source's tool named present_result is refused when the run's tools are composed ------------------

test('criterion 5 (red): composing a map run\'s tools refuses a source tool named present_result, in either spelling', () => {
  assert.ok(presentModule, 'the present step module does not exist');
  const source = (name: string) => ({ type: 'function', function: { name, description: 'a source tool', parameters: { type: 'object', properties: {} } } });
  const format = { ...MAP_FORMAT };
  assert.throws(() => presentModule!.withPresentTool([source('socrata__get_data'), source('present_result')], format), /present_result/);
  assert.throws(() => presentModule!.withPresentTool([source('example__present_result')], format), /present_result/);
  const composed = presentModule!.withPresentTool([source('socrata__get_data')], format) as Array<{ function: { name: string } }>;
  assert.deepEqual(composed.map((t) => t.function.name), ['socrata__get_data', 'present_result']);
});

// --- Criterion 6: "Auto" is the base's; "Map" asks for located rows; a replay of a map record runs as "Auto" ----------

/** Ports and the loopback hosts vary per process; everything else is fixed. */
const normalize = (text: string) => text.split(MODEL_ORIGIN).join('http://model.fixture').split(MCP_ORIGIN).join('http://mcp.fixture');
const digest = (text: string) => createHash('sha256').update(normalize(text)).digest('hex');

/**
 * Measured at the base (`bd1f978`, harness 0.15.0) by this file's drives. OF3-FX4 (website #810, 2C) moved the two
 * `record` digests, and nothing else: the fixture servers' new ports change the flows statement's hash, which the
 * record carries (the composition extension's `flowsStatement.hash`, the root's `analysis.flows_statement`) and which
 * its `contentHash` covers. Re-measured at the fix by this file; `send` and `prompt` are unchanged. S6 B1 (router 0.12.0
 * to 0.13.1) moved both records, and the in-loop send and prompt by the directory's two freshness lines; 0.13.1 with
 * the router's moved facts set back reproduces every value pinned before. The build (S6 B1, rider 2) moved the in-loop
 * record again: `considered.total` is the inventory file's 100 entries; with it set back to 8 the value before returns.
 * The build moved both records once more: the flows statement's hash moves by the file's `place` on every row and City
 * Record's `base`; with those two fields left out of the rows both values before return. DC-FIX P3 (router 0.13.1 to
 * 0.13.2, hub #255), each moved fact measured alone: the all-sources send moves by Data Commons' three tools, the
 * preamble's Data Commons line and the Data Commons guidance, its prompt by the last two, and its record by all of them
 * and the router's version; the in-loop record by the version and the tools with the inventory that states them, its
 * send and prompt not at all. 0.13.2 with those facts set back reproduces every value before. S6 B2-5 (hub ADR-0041) moved
 * both records by their `sourcesOffered` rows, now the sources shown, each with `listedBy`, and by the profile declared.
 * S6 B3 moves none of them. S7 W1 (the inventory file `2026-12-27.1`, npstorey/civic-ai-tools#371) moved the in-loop
 * record alone, by the inventory reference it states; with the reference set back the value before returns. Router
 * 0.15.0 and the inventory file `2026-12-28.1` (npstorey/civic-ai-tools#379), each measured alone: the router alone
 * moves the all-sources send and prompt (the preamble's Data Commons line and the Data Commons, CKAN and Boston
 * guidance) and its record (those and the router's version), and the inventory then moves none of the three. The in-loop
 * send and prompt move by the inventory alone (its Data Commons description, in the directory), and its record by the
 * router's version (`0f1e39b8…`), then by the inventory reference, the file's 101 entries and the directory. Router
 * 0.17.0 and the inventory file `2026-12-31.1` (#927), each measured alone; the router alone is 0.17.0 with the old
 * file's NYC Checkbook pin moved, since 0.17.0 refuses the old pin. The router alone moves the all-sources send and
 * prompt (the preamble's Socrata and Data Commons lines and the Data Commons guidance) and its record (those and the
 * router's version), and the inventory then moves none of the three. The in-loop prompt moves by the inventory alone (its
 * Socrata and Data Commons descriptions, in the directory); its send by the router (the Socrata line, in the turns after
 * Socrata is loaded: `c71a2c2c…`), then the same descriptions; its record by those, the router's version (`df77e75f…`),
 * the inventory reference and the file's 104 entries.
 */
const BASE_DIGESTS = {
  'Auto, all sources': {
    send: 'f52a0a84d2f92acb5552eddfb5a18d558338d2caf2ea4d7dbddab5d945c2e01a',
    prompt: 'a9cddfe6fa1fee70fe5be21bf1cb17df161bf01b4d46d4f617a6b2283ab9695b',
    record: '345bb7711b03af19b0e9a383524bb1c7fa2f401cb229ac6d019a8d6a95a78caa',
  },
  'Auto, in loop': {
    send: '7612be218efd58b21f88e7c5318734ba4fc04bdb20a8d5df1273d0ab010af2a8',
    prompt: 'eaed7d2315896fec74bfb420ccc6f103f15f8928d04b87471e84fa0cf902b099',
    record: 'eafaaf56f3ddba487611cb0da533e98312023c5aaf829c099a4507e455b3da97',
  },
} as const;

for (const d of [AUTO_ALL, AUTO_IN_LOOP]) {
  test(`criterion 6 (pin) (${d.name}): the send body, the composed prompt and the record's bytes are the base's`, async () => {
    const measured = {
      send: digest(JSON.stringify(d.modelRequests)),
      prompt: digest(systemPromptOf(d.modelRequests[0])),
      record: digest(JSON.stringify(await recordOf(d))),
    };
    console.log(`# OF3a pin ${d.name}: ${JSON.stringify(measured)}`);
    assert.deepEqual(measured, BASE_DIGESTS[d.name as keyof typeof BASE_DIGESTS]);
    assert.ok(!d.modelRequests.some((r) => toolNamesOf(r).includes('present_result')), 'an "Auto" run offered present_result');
  });
}

test('criterion 6 (red): under "Map", every request\'s composed prompt asks for the rows with their location columns and offers present_result', () => {
  assert.ok(presentModule, 'the present step module does not exist');
  const guidance = String(presentModule!.MAP_FORMAT_GUIDANCE);
  for (const d of [MAP_POINTS, MAP_IN_LOOP]) {
    for (const request of d.modelRequests.filter((r) => Array.isArray(r.tools))) {
      const prompt = systemPromptOf(request);
      assert.ok(prompt.endsWith(guidance), `${d.name}: a request's prompt does not end with the map guidance`);
      assert.ok(/each with its location columns/.test(guidance), 'premise: the guidance asks for the rows with their location columns');
      assert.equal(toolNamesOf(request).filter((n) => n === 'present_result').length, 1, `${d.name}: ${toolNamesOf(request).join(', ')}`);
    }
  }
  // The decoy: the same prompt with the guidance removed is the "Auto" run's.
  assert.equal(systemPromptOf(MAP_POINTS.modelRequests[0]).slice(0, -guidance.length), systemPromptOf(AUTO_ALL.modelRequests[0]));
});

test('criterion 6 (pin): a replay of a map record runs as "Auto": no present_result tool, no present step, no map guidance', async () => {
  const replayLoop = await import('../../lib/model-loop/replay-loop.ts');
  const { createModelClient } = await import('../../lib/model-client.ts');
  const pkg = await recordOf(MAP_POINTS);
  const options = await replayLoop.replayLoopOptionsForPackage({
    pkg: pkg as never,
    client: createModelClient({ apiKey: 'placeholder-model-key-of3a' }),
    endpointModel: 'example-fixture-deployment',
    requestSettings: undefined,
    prompt: QUESTION,
  }) as unknown as Json;
  const names = ((options.tools ?? []) as Array<{ function?: { name?: string } }>).map((t) => t.function?.name);
  assert.ok(names.length > 0, 'premise: the replay offers tools');
  assert.ok(!names.includes('present_result'), names.join(', '));
  assert.ok(!('presentStep' in options) || options.presentStep === undefined);
  assert.ok(!String(options.systemPrompt).includes('present_result'));
});

// --- K3 = A: a map format is off in a Sandbox session ------------------------------------------------------------------

test('K3 = A (red): a Sandbox question in a map format is refused as a format this site does not offer there, before the model', () => {
  assert.equal(SANDBOX_MAP.status, 403, SANDBOX_MAP.body.slice(0, 300));
  assert.equal((JSON.parse(SANDBOX_MAP.body) as Json).code, 'output_format_not_offered');
  assert.equal(SANDBOX_MAP.modelRequests, 0);
});

// --- OF3b (website #810): the site's own "Map", the compare route's refusal, the run's lines, the five readings ------
//
// WHAT MAKES THESE ABLE TO FAIL. At OF3a's head the plain map is not offered (its drive is refused), the compare route
// runs a map format with both panels, and there is no map-part module, so each red fails at its first assertion. The
// refusal's "before the limiter" is driven, not read: one requester sends more refusals than the anonymous limit
// allows, then an "Auto" question, which a limiter that had counted the refusals would answer 429.

const mapPartModule = await importOrNull('lib/output-format/map-part.ts');
const { buildNarrativeSummary } = await import('../../lib/streaming.ts');

test('OF3b criterion 7 (red): the site\'s own "Map" is offered with the setting on: its run completes and its record states the plain map', async () => {
  assert.equal(MAP_PLAIN.status, 200);
  toolCallsOf(MAP_PLAIN);
  const ext = await formatOf(MAP_PLAIN);
  assert.deepEqual(ext.preset, PLAIN_MAP);
  assert.deepEqual(ext.outcome, { drawn: true });
});

test('OF3b (red; the seat\'s 7175166118 item 3): a map format with the comparison\'s second panel is refused before the limiter, the model and any source', () => {
  const errors = events(MAP_BOTH_PANELS).filter((e) => e.type === 'error');
  assert.deepEqual(errors.map((e) => [e.panel, e.code]).sort(), [['withMcp', 'map_format_compare_not_offered'], ['withoutMcp', 'map_format_compare_not_offered']], MAP_BOTH_PANELS.text.slice(0, 400));
  for (const e of errors) assert.equal(e.message, 'Not offered while a map format is chosen. Switch Output format to Auto to compare.');
  assert.equal(MAP_BOTH_PANELS.modelRequests.length, 0, 'the model was called');
  assert.equal(MAP_BOTH_PANELS.mcpRequests.length, 0, 'a source was called');
  assert.ok(!events(MAP_BOTH_PANELS).some((e) => e.type === 'trace'), 'a run was traced');
  for (const d of LIMIT_REFUSALS) assert.ok(events(d).some((e) => e.code === 'map_format_compare_not_offered'), `${d.name}: ${d.text.slice(0, 200)}`);
  assert.equal(LIMIT_AFTER.status, 200, `the refusals were counted by the limiter: ${LIMIT_AFTER.text.slice(0, 200)}`);
  toolCallsOf(LIMIT_AFTER);
});

test('OF3b criterion 11 (red): the run\'s real calls read W10\'s lines in the summary and the map part, and name no source for the step', () => {
  assert.ok(mapPartModule, 'there is no map-part module');
  const calls = toolCallsOf(MAP_PLAIN);
  const summary = buildNarrativeSummary(calls as never);
  assert.ok(summary.endsWith(', then chose rows from dataset pts1-0001 for this site to map.'), summary);
  const part = mapPartModule!.mapPartFromTrace(traceOf(MAP_PLAIN), calls);
  assert.equal(part.stepLine, 'This site mapped 3 of 5 rows from dataset pts1-0001');
  assert.equal(part.outcome.countLine, '3 of 5 rows mapped; 2 had no location.');
  assert.equal(part.outcome.alt, 'Map of 3 points from dataset pts1-0001. 2 rows had no location.');
  const complete = events(MAP_PLAIN).find((e) => e.type === 'complete' && e.panel === 'withMcp')?.data as { flows?: { reached?: Array<{ kind: string; sourceId?: string; calls?: number }> } } | undefined;
  const sources = (complete?.flows?.reached ?? []).filter((r) => r.kind === 'source');
  assert.deepEqual(sources.map((r) => [r.sourceId, r.calls]), [['socrata', 2]], `"Where this question went" counts the step: ${JSON.stringify(sources)}`);
});

test('OF3b criterion 10 (red): the published record\'s bytes give the record page\'s lines: "Output format: Map", the count line, the rows', async () => {
  assert.ok(mapPartModule, 'there is no map-part module');
  const part = mapPartModule!.mapPartFromRecord(await recordOf(MAP_PLAIN));
  assert.equal(part.formatLine, 'Output format: Map');
  // OF3-FX3 (7245134216): the record page draws the map, so it no longer says that it does not.
  assert.ok(!('notShownLine' in part), 'the record\'s part carries the not-shown line');
  assert.equal(part.outcome.countLine, '3 of 5 rows mapped; 2 had no location.');
  assert.equal(part.outcome.caption, 'The 3 mapped rows from dataset pts1-0001');
  assert.deepEqual(part.outcome.points.map((p: { id: string }) => p.id), ['1', '2', '4']);
  assert.equal(part.stepLine, 'This site mapped 3 of 5 rows from dataset pts1-0001');
  const over = mapPartModule!.mapPartFromRecord(await recordOf(MAP_CAP));
  const located = expectedLocated(CAP_ROWS).length;
  assert.equal(over.outcome.countLine,
    `1,000 of 1,203 rows mapped. Of the rows with a location, the map shows the first 1,000 the data source returned. ${located - 1000} more rows with a location are not shown. The rows not shown may come from other places or dates. ${1203 - located} had no location.`);
  // OF3-FX3 criterion 8 (O1, OA-1337): an accepted choice's "No map" also names its step, the call it named (call 1).
  for (const [d, sentence, sourceLine] of [
    [MAP_NO_SUCH_RESULT, 'No map: the AI did not make a choice this site could use.', undefined],
    [MAP_NOT_CALLED, 'No map: the AI did not make a choice this site could use.', undefined],
    [MAP_NO_LOCATION_COLUMNS, 'No map: the data chosen for the map has no location column.', 'The data chosen for the map comes from step 1, which returned 2 rows.'],
    [MAP_NONE_LOCATED_2, 'No map: none of the 2 rows had a location.', 'The data chosen for the map comes from step 1, which returned 2 rows.'],
    [MAP_NONE_LOCATED_1, 'No map: the one row returned had no location.', 'The data chosen for the map comes from step 1, which returned 1 row.'],
    [MAP_NO_ROWS, 'No map: the data chosen for the map returned no rows.', 'The data chosen for the map comes from step 1, which returned 0 rows.'],
    [MAP_RESULT_FAILED, 'No map: the data for the map did not arrive or could not be read.', undefined],
  ] as const) {
    assert.deepEqual(mapPartModule!.mapPartFromRecord(await recordOf(d)).outcome, { kind: 'none', sentence, ...(sourceLine ? { sourceLine } : {}) }, d.name);
  }
});

// Fold 5, flag 5 (the seat's 7224717454): "N of M requests did not complete" counts data requests only; the map step
// is neither N nor M, on the run's view and on the record page. Driven on real runs whose step follows a failed request,
// so a count that includes the step reads "1 of 3" and "1 of 2" instead.
test('fold 5, flag 5 (red): the refused-request line leaves the map step out of N and M, on the run\'s view and the record page', async () => {
  const { adaptComparison } = await import('../../components/answer-view/adapt-comparison.ts');
  const { adaptRecord } = await import('../../components/answer-view/adapt-record.ts');
  for (const [d, line] of [
    [MAP_ONE_OF_TWO_FAILED, '1 of 2 requests did not complete.'],
    [MAP_ONLY_REQUEST_FAILED, 'The only request did not complete.'],
  ] as const) {
    const calls = toolCallsOf(d);
    assert.equal(calls.filter((c) => c.name === 'present_result').length, 1, `${d.name}: premise: one map step`);
    assert.equal(calls.filter((c) => c.failed === true).length, 1, `${d.name}: premise: one failed request`);
    const run = adaptComparison({
      content: ANSWER, isComplete: true, isActive: false, queryText: QUESTION, toolsCalled: calls as never, progressGroups: [], progressLog: [],
      model: 'vendor/model-fixture-1', evidenceTrace: traceOf(d), instance: null,
    });
    assert.equal(run.status?.refused, line, `${d.name}: the run's view`);
    const record = adaptRecord({ stored: (await recordOf(d)) as never, resolution: null, row: { slug: 'of3b', summary: 'S', contentProfile: 'default', captureMethod: 'chat-flow-stream' }, instance: null, servedStatement: null });
    assert.equal(record.status?.refused, line, `${d.name}: the record page`);
    // Section D keeps the step under its raw signed name (ruling D6).
    assert.ok(record.disclosure.recordTrace!.some((e) => e.label.startsWith('present_result')), `${d.name}: section D lost the step`);
  }
});

test('OF3b criterion 11 (red): the record page\'s steps and section D state the map step by W10\'s line, and its sources line names no source for it', async () => {
  const { adaptRecord } = await import('../../components/answer-view/adapt-record.ts');
  const pkg = await recordOf(MAP_PLAIN);
  const model = adaptRecord({ stored: pkg as never, resolution: null, row: { slug: 'of3b', summary: 'S', contentProfile: 'default', captureMethod: 'chat-flow-stream' }, instance: null, servedStatement: null });
  const steps = (model.steps as { view: { steps: Array<{ label: string; calls: Array<{ outcome: string }> }> } }).view.steps;
  const mapStep = steps[steps.length - 1];
  assert.equal(mapStep.label, 'Choosing what to map');
  assert.equal(mapStep.calls[0].outcome, 'This site mapped 3 of 5 rows from dataset pts1-0001.');
  const d = model.disclosure.recordTrace!;
  assert.equal(d[d.length - 1].outcome, 'This site mapped 3 of 5 rows from dataset pts1-0001.');
  assert.equal((model as { map?: { formatLine?: string } }).map?.formatLine, 'Output format: Map');
  const used = model.disclosure.environment!.find((e) => e.label.startsWith('Data sources'));
  assert.ok(used && !used.value.includes('present_result') && !/unknown/i.test(used.value), JSON.stringify(used));
});

// The five readings OF3a asked to confirm, accepted as readings by the seat (7175166118): each pinned on a real run.

test('OF3b reading 1 (pin): `result` counts every tool call from 1, the site\'s own steps included', async () => {
  // In loop the load is call 1 and the query call 2: `result: 2` names the query and maps its rows.
  const ext = await formatOf(MAP_IN_LOOP);
  assert.deepEqual(ext.outcome, { drawn: true });
  assert.equal((ext.counts as Json).returned, POINT_ROWS.length);
  assert.equal(toolCallsOf(MAP_IN_LOOP)[0].name, 'load_source', 'premise: the load is the first call');
});

test('OF3b reading 2 (pin): a label the named result lacks is no-result-named', async () => {
  assert.deepEqual((await formatOf(MAP_NO_SUCH_LABEL)).outcome, { drawn: false, reason: 'no-result-named' });
});

test('OF3b reading 3 (pin): the record takes the last accepted call, else the last refused one, else no-result-named', async () => {
  assert.deepEqual((await formatOf(MAP_ACCEPTED_THEN_REFUSED)).outcome, { drawn: true }, 'a refusal after an accepted call undid it');
  assert.deepEqual(toolCallsOf(MAP_ACCEPTED_THEN_REFUSED).filter((c) => c.name === 'present_result').map((c) => c.presentOutcome), ['accepted', 'refused'], 'premise');
  assert.deepEqual((await formatOf(MAP_REFUSED_TWICE)).outcome, { drawn: false, reason: 'result-failed' }, 'not the last refused call');
  assert.deepEqual((await formatOf(MAP_NOT_CALLED)).outcome, { drawn: false, reason: 'no-result-named' });
});

test('OF3b reading 4 (pin): a format run that does not complete writes no outcome; its record carries preset alone', async () => {
  assert.ok(!events(MAP_NOT_COMPLETED).some((e) => e.type === 'complete' && e.panel === 'withMcp'), 'premise: the run did not complete');
  const root = (traceOf(MAP_NOT_COMPLETED) as { resourceSpans: Array<{ scopeSpans: Array<{ spans: Span[] }> }> }).resourceSpans[0].scopeSpans[0].spans.find((s) => !s.parentSpanId)!;
  const keys = root.attributes.map((a) => a.key);
  assert.ok(keys.includes('analysis.output_format'), 'premise: the run states its format');
  assert.ok(!keys.includes('analysis.output_format_result'), 'a run that did not complete states an outcome');
  const { withOutputFormatExtension } = await import('../../lib/output-format/record.ts');
  assert.deepEqual(withOutputFormatExtension(undefined, traceOf(MAP_NOT_COMPLETED)), { [KEY]: { preset: { ...MAP_FORMAT } } });
});

test('OF3b reading 5 (pin): a feature\'s properties carry only name; the map\'s description is empty, its basemap and legend null', async () => {
  const map = (await formatOf(MAP_PLAIN)).map as { description: unknown; basemap: unknown; legend: unknown; features: Array<{ properties: Json }> };
  assert.equal(map.description, '');
  assert.equal(map.basemap, null);
  assert.equal(map.legend, null);
  for (const f of map.features) assert.deepEqual(Object.keys(f.properties), ['name']);
});

// The seat's 7175166118 item 2: the map is in the signed package twice. Measured here at the cap; nothing changes.
test('OF3b (measure): the package at the cap, with and without the root attribute\'s copy of the map', async (t) => {
  const pkg = await recordOf(MAP_CAP);
  const bytes = (v: unknown) => Buffer.byteLength(JSON.stringify(v), 'utf8');
  const ext = (pkg.extensions as Json)[KEY] as Json;
  type TraceShape = { resourceSpans: Array<{ scopeSpans: Array<{ spans: Span[] }> }> };
  const rootOf = (trace: unknown) => (trace as TraceShape).resourceSpans[0].scopeSpans[0].spans.find((s) => !s.parentSpanId)!;
  const attribute = rootOf(pkg.trace).attributes.find((a) => a.key === 'analysis.output_format_result')!;
  const withoutAttribute = structuredClone(pkg);
  const r2 = rootOf(withoutAttribute.trace);
  r2.attributes = r2.attributes.filter((a) => a.key !== 'analysis.output_format_result');
  const measured = {
    features: (ext.map as { features: unknown[] }).features.length,
    packageBytes: bytes(pkg),
    packageBytesWithoutRootAttribute: bytes(withoutAttribute),
    rootAttributeValueBytes: Buffer.byteLength(attribute.value.stringValue!, 'utf8'),
    extensionMapBytes: bytes(ext.map),
  };
  t.diagnostic(`OF3b size at the cap: ${JSON.stringify(measured)}`);
  assert.equal(measured.features, 1000);
  assert.ok(measured.packageBytesWithoutRootAttribute < measured.packageBytes);
  const out = process.env.OF3B_DUMP_DIR;
  if (out) fs.writeFileSync(path.join(out, 'size-at-cap.json'), JSON.stringify(measured, null, 2));
});

// With OF3B_DUMP_DIR set (CI sets nothing), the plain map's stream and record are written there, for the browser
// reads in `scripts/layout-measure` (check 7) and the record page's read.
test('OF3b (dump): the plain map run\'s stream and its record, when asked', async () => {
  const out = process.env.OF3B_DUMP_DIR;
  if (!out) return;
  fs.writeFileSync(path.join(out, 'map-plain.events.json'), JSON.stringify(events(MAP_PLAIN), null, 2));
  fs.writeFileSync(path.join(out, 'map-plain.record.json'), JSON.stringify(await recordOf(MAP_PLAIN), null, 2));
  fs.writeFileSync(path.join(out, 'auto.events.json'), JSON.stringify(events(AUTO_ALL), null, 2));
});

// --- OF3-FX1 (website #810): the map names the call it draws ---------------------------------------------------------
//
// WHAT MAKES THESE ABLE TO FAIL. At `04c99df` no answer the AI receives carries its call number, the guidance tells the
// AI to count its calls, and the step's replies name calls by bare number. The staging-shaped drive's script then falls
// back to counting its own data calls (see its comment above) and names the one-row sample, so the map draws one row.
// Each red below fails at an assertion there. Criterion 5 and criterion 6 are pins: their values were measured at
// `04c99df` by this file.

/** The tool messages of a run's last request: every answer the AI received, in the order of its calls. */
function toolMessagesOf(d: Drive): string[] {
  const last = d.modelRequests[d.modelRequests.length - 1];
  return ((last?.messages ?? []) as SentMessage[]).filter((m) => m.role === 'tool').map((m) => String(m.content ?? ''));
}
/** The call number at the start of an answer, as the AI reads it; `undefined` where none is shown. */
const numberShown = (text: string): number | undefined => {
  const shown = /^\[call (\d+)\]\n/.exec(text);
  return shown ? Number(shown[1]) : undefined;
};
/** The answer the AI received for a run's call at a position (from 1). */
const answerTo = (d: Drive, position: number): string => toolMessagesOf(d)[position - 1] ?? '';

const FX_MAP_RUNS = [
  ...MAP_RUNS, MAP_PLAIN, MAP_ACCEPTED_THEN_REFUSED, MAP_REFUSED_TWICE, MAP_ONE_OF_TWO_FAILED, MAP_ONLY_REQUEST_FAILED,
  MAP_STAGING_SHAPE, MAP_STAGING_REFUSED_FIRST, MAP_CORRECTED, MAP_NO_COLUMN_THEN_DRAWN, MAP_DRAWN_THEN_NO_COLUMN,
];

// OF3-FX5 requirement 1 (website #810, section 3's oracle, the builder's half): the packager's map check accepts every
// map a driven record carries, and so does the schema copy. `src/lib/output-format/map-check-oracle.test.ts` holds the
// rule-by-rule half.
test('OF3-FX5 requirement 1 (red): every map a driven record carries passes the packager\'s map check and the schema copy', async () => {
  const check = (await importOrNull('lib/output-format/record.ts'))?.plainMapProblem as ((map: unknown) => string | null) | undefined;
  assert.equal(typeof check, 'function', 'record.ts exports no plainMapProblem');
  const drew: string[] = [];
  for (const d of [...FX_MAP_RUNS, MAP_LABEL_NOT_TEXT]) {
    const map = (await formatOf(d)).map;
    if (map === undefined) continue;
    drew.push(d.name);
    assert.equal(check!(map), null, `${d.name}: the check refuses the builder's map`);
    assert.equal(validateMap(map), true, `${d.name}: ${JSON.stringify(validateMap.errors)}`);
  }
  console.log(`# OF3-FX5 drives whose record carries a map: ${JSON.stringify(drew)}`);
  assert.equal(drew.length, 10, `premise: ${drew.length} drives drew a map`);
});

test('OF3-FX1 premise: every OF3-FX1 drive ran to completion and emitted its trace', () => {
  for (const d of [MAP_STAGING_SHAPE, MAP_STAGING_REFUSED_FIRST, MAP_CORRECTED, MAP_NO_COLUMN_THEN_DRAWN, MAP_DRAWN_THEN_NO_COLUMN]) {
    assert.equal(d.status, 200, d.name);
    toolCallsOf(d);
    traceOf(d);
  }
  assert.deepEqual(toolCallsOf(MAP_STAGING_SHAPE).map((c) => c.name), ['load_source', 'socrata__get_data', 'socrata__get_data', 'socrata__get_data', 'present_result']);
  assert.deepEqual(toolCallsOf(MAP_STAGING_SHAPE).slice(1, 4).map((c) => (c.resultSummary as { rows?: number } | undefined)?.rows), [1, 287, 2], 'premise: the sample, the reported query and the aggregate');
});

test('OF3-FX1 criterion 1 (red): every answer the AI receives under a map format begins with its call number, counting every call from 1', () => {
  const kinds = new Set<string>();
  for (const d of FX_MAP_RUNS) {
    const answers = toolMessagesOf(d);
    const calls = toolCallsOf(d);
    assert.equal(answers.length, calls.length, `${d.name}: premise: one answer per recorded call`);
    answers.forEach((text, i) => {
      assert.equal(numberShown(text), i + 1, `${d.name}: the answer to call ${i + 1} (${String(calls[i].name)}) does not begin with its number: ${JSON.stringify(text.slice(0, 120))}`);
      const call = calls[i];
      kinds.add(call.operationType === 'load_source' ? 'load' : call.name === 'present_result' ? `present ${String(call.presentOutcome)}` : call.failed ? 'failed' : 'data');
    });
  }
  assert.deepEqual([...kinds].sort(), ['data', 'failed', 'load', 'present accepted', 'present refused'], 'premise: every kind of answer is numbered');
});

test('OF3-FX1 criterion 1 (red): the number comes before any truncation, which cannot drop it, and the bound still holds', () => {
  const answer = answerTo(MAP_CAP, 1);
  assert.ok(/\[Truncated: showing \d+ of 1203 rows\]$/.test(answer), `premise: the over-the-cap result was truncated: ${JSON.stringify(answer.slice(-80))}`);
  assert.equal(numberShown(answer), 1, JSON.stringify(answer.slice(0, 40)));
  assert.ok(answer.length <= 50_000, `the numbered answer is ${answer.length} characters, over the bound`);
});

test('OF3-FX1 criterion 1 (pin): under "Auto" no answer carries a number (the send bodies are pinned by OF3a\'s digests above)', () => {
  for (const d of [AUTO_ALL, AUTO_IN_LOOP]) {
    const answers = toolMessagesOf(d);
    assert.ok(answers.length > 0, `${d.name}: premise`);
    for (const text of answers) assert.equal(numberShown(text), undefined, `${d.name}: ${text.slice(0, 40)}`);
  }
});

test('OF3-FX1 criterion 2 (red): the composed prompt and the tool the model receives say to use the number shown, not to count', () => {
  for (const d of [MAP_POINTS, MAP_IN_LOOP, MAP_STAGING_SHAPE]) {
    const offered = d.modelRequests.filter((r) => Array.isArray(r.tools));
    assert.ok(offered.length > 0, `${d.name}: premise`);
    for (const request of offered) {
      const prompt = systemPromptOf(request);
      // OF3-FX4 criterion 5 (the cold read's finding 4): narrowed to the results of calls this site ran.
      assert.ok(prompt.includes('Every result of a tool call this site ran begins with its call number in this run, for example [call 3].'), `${d.name}: the prompt does not say the number is shown`);
      assert.ok(prompt.includes('Use the number shown; do not count your tool calls'), `${d.name}: the prompt does not say to use the number shown`);
      assert.ok(!/counting every tool call/.test(prompt), `${d.name}: the prompt still asks the AI to count`);
      const tool = ((request.tools ?? []) as Array<{ function?: { name?: string; parameters?: { properties?: { result?: { description?: string } } } } }>)
        .find((t) => t.function?.name === 'present_result');
      const description = tool?.function?.parameters?.properties?.result?.description ?? '';
      assert.ok(description.includes('The call number shown at the start of the tool result whose rows to map'), `${d.name}: ${description}`);
      assert.ok(!/counting every tool call|1 for your first/.test(description), `${d.name}: the tool still asks the AI to count: ${description}`);
    }
  }
});

/** How the step's replies identify a call: number, tool, dataset (`getDatasetName`) and row count. */
const STAGING_NAME = '311 Service Requests (erm2-nwe9)';
const identity = (n: number, rows: number, dataset = STAGING_NAME) => `call ${n} (socrata__get_data, ${dataset}, ${rows} ${rows === 1 ? 'row' : 'rows'})`;

test('OF3-FX1 criterion 3 (red): a refusal lists each call that returned rows by number, tool, dataset and row count', () => {
  // The fifth call names the site's load (call 1) and is refused.
  const refusal = answerTo(MAP_STAGING_REFUSED_FIRST, 5);
  assert.equal(toolCallsOf(MAP_STAGING_REFUSED_FIRST)[4].presentOutcome, 'refused', 'premise: the first choice was refused');
  for (const listed of [identity(2, 1), identity(3, 287), identity(4, 2)]) assert.ok(refusal.includes(listed), `the refusal does not name ${listed}: ${refusal}`);
  assert.ok(!/call 1 \(/.test(refusal), `the refusal lists the load: ${refusal}`);
  assert.ok(/Nothing was mapped\./.test(refusal), refusal);
  // A refusal with one call that returned rows, outside the staging dataset.
  assert.ok(answerTo(MAP_NO_SUCH_RESULT, 2).includes(identity(1, 5, 'dataset pts1-0001')), answerTo(MAP_NO_SUCH_RESULT, 2));
});

test('OF3-FX1 criterion 3 (red): an acceptance names the mapped call the same way, with its rows mapped, and says to call again if it is the wrong one', () => {
  const accepted = answerTo(MAP_STAGING_SHAPE, 5);
  assert.ok(accepted.includes(`Mapped 284 of 287 rows from ${identity(3, 287)}.`), accepted);
  assert.ok(accepted.includes('If that is not the query your answer reports, call present_result again with the number shown on that query\'s result.'), accepted);
  // The wrong choice's acceptance names the sample: the AI can see it mapped one row from a one-row call.
  const wrong = answerTo(MAP_CORRECTED, 5);
  assert.ok(wrong.includes(`Mapped 1 of 1 row from ${identity(2, 1)}.`), wrong);
  assert.ok(wrong.includes('call present_result again'), wrong);
  // An acceptance that drew nothing names its call too.
  const nothing = answerTo(MAP_NO_LOCATION_COLUMNS, 2);
  assert.ok(nothing.includes(identity(1, 2, 'dataset nolc-0001')) && nothing.includes('no location column'), nothing);
});

test('OF3-FX1 criterion 3 (pin): a corrected second choice replaces the first', async () => {
  assert.deepEqual(toolCallsOf(MAP_CORRECTED).filter((c) => c.name === 'present_result').map((c) => c.presentOutcome), ['accepted', 'accepted'], 'premise');
  const format = await formatOf(MAP_CORRECTED);
  assert.deepEqual(format.outcome, { drawn: true });
  assert.deepEqual(format.counts, { returned: 287, drawn: 284, withoutLocation: 3, beyondCap: 0 });
});

test('OF3-FX1 criterion 4 (red): on the staging run\'s shape the map draws the reported query\'s located rows, never the one-row sample\'s', async () => {
  const chosen = toolCallsOf(MAP_STAGING_SHAPE)[4];
  const format = await formatOf(MAP_STAGING_SHAPE);
  assert.deepEqual(format.outcome, { drawn: true });
  assert.deepEqual(format.counts, { returned: 287, drawn: 284, withoutLocation: 3, beyondCap: 0 }, `the map drew call ${JSON.stringify((chosen.args as Json).result)}'s rows: ${JSON.stringify(format.counts)}`);
  const names = ((format.map as { features: Array<{ properties: Json }> }).features).map((f) => f.properties.name);
  assert.ok(!names.includes('Blocked Driveway'), 'the sample\'s row was drawn');
  assert.deepEqual(chosen.args, { result: 3, label: 'complaint_type' });
  // The same, on the staging run's two map steps: a first choice refused, then the script's.
  assert.deepEqual((await formatOf(MAP_STAGING_REFUSED_FIRST)).counts, { returned: 287, drawn: 284, withoutLocation: 3, beyondCap: 0 });
});

// Criterion 5 (pin): what a reader and a record reader see, for every map drive whose choices name fixed numbers,
// digested as measured at `04c99df` by this file. The staging-shaped drives are left out: their script reads the
// number shown, so their outcome changes by design (criterion 4).
const { adaptComparison: adaptRun } = await import('../../components/answer-view/adapt-comparison.ts');
const { adaptRecord: adaptStored } = await import('../../components/answer-view/adapt-record.ts');
const recordView = async (d: Drive) => adaptStored({ stored: (await recordOf(d)) as never, resolution: null, row: { slug: 'of3fx', summary: 'S', contentProfile: 'default', captureMethod: 'chat-flow-stream' }, instance: null, servedStatement: null });
async function readerFacing(d: Drive): Promise<string> {
  const calls = toolCallsOf(d);
  const record = await recordView(d);
  return JSON.stringify({
    extension: await formatOf(d),
    runPart: mapPartModule!.mapPartFromTrace(traceOf(d), calls),
    recordPart: mapPartModule!.mapPartFromRecord(await recordOf(d)),
    summary: buildNarrativeSummary(calls as never),
    recordSteps: record.steps,
    recordMap: (record as { map?: unknown }).map,
  });
}
const PIN_RUNS = [
  ...MAP_RUNS, MAP_PLAIN, MAP_ACCEPTED_THEN_REFUSED, MAP_REFUSED_TWICE, MAP_ONE_OF_TWO_FAILED, MAP_ONLY_REQUEST_FAILED,
  MAP_NO_COLUMN_THEN_DRAWN, MAP_DRAWN_THEN_NO_COLUMN,
];
/**
 * Measured at `04c99df` by this file (the first run of this test, before any fix). OF3-FX3 (website #810) moved the seven
 * entries whose record has a drawn outcome: "points", "over the cap", "in loop", "the site's own plain map", "accepted,
 * then refused", "one of two requests failed, then the step" and "no location column, then one located row". Their
 * record part no longer carries `notShownLine`, because the record page draws the map (7245134216). OF3-FX3 criterion 8
 * (O1, OA-1337) then moved every entry whose last choice was accepted, the seven above and "no location column", "none
 * of 2 rows located", "the one row not located", "no rows" and "one located row, then no location column": both map
 * parts' outcome carries `sourceLine`, the step its rows came from. The six with no accepted choice are unchanged.
 * Every moved entry is measured at the fix by this file. S4 W4-B (K10-47 to K10-52, "the AI chose") moved the three
 * in-loop drives, and only those: their record steps carry a load step's label ("in loop", "no location column, then
 * one located row", "one located row, then no location column"). OF4 finding 1 (website #810, criterion 6) moved the
 * four drives with more than one map choice, and only those: each map step states its own choice's outcome, so their
 * map parts carry `stepLines` and their record steps read a refused or replaced step's own line ("accepted, then
 * refused", "refused twice, the last for a failed call", "no location column, then one located row", "one located
 * row, then no location column"). Measured at the fix by this file. OF4 G0b (the owner's OA-1703) moved the two drives
 * with a refused map step, and only those ("accepted, then refused", "refused twice, the last for a failed call"): a
 * refused step reads S12 as ruled. Measured at the swap by this file, and equal to the earlier values with the draft
 * sentence put back alone.
 */
const READER_FACING_AT_BASE: Record<string, string> = {
  'map: points': '2c36f7550f522d868bd63536a8db726db396f619ac761451031183b72e77bb01',
  'map: over the cap': '47386b830f665aba01c02fd4f187da95f3615a668cd04e6b268c4f69ab8d0e0a',
  'map: in loop': '43d0ae0e2d626c2864bcd96e34f0f2b7defaecca456cfc555a6d94f9b85d44fd',
  'map: a result that names no call': 'fc1f4a4a47e011be373684efe32f59d23d46a001e35aa63e7fd7d48528ea424e',
  'map: a label the result lacks': '11de5d9be8ab72be64af06115fdbebf0f49fc2d1f6b1a3d5c900593b6ce337f2',
  'map: the step never called': '953135711488b43b9b2a67b3ab971b044e32460522898992fd4e89bfed164594',
  'map: no location column': '32c715f467b7789dff4360462c76b6b288dbc530474714a462a321240015df7f',
  'map: none of 2 rows located': 'be4b7122cbed4b6b0b52df8611a408d6a1c939f8621502df239a60e120095789',
  'map: the one row not located': '9aae61df88f5e7205c1aeb51dc103a4a2dd6f7a0faee9fd518db197443a7b4fc',
  'map: no rows': '71f008d80a35c3cab4d1169873b9caa6f4cc1570f73798817f0e8f231f509132',
  'map: the named call failed': '2cf8d30e92b6e305a73770486bb5376b1729f3d094cb2cea6a4f9273d91e03eb',
  "map: the site's own plain map": '7c70b863514890434e9b7f96eed5b0933809b8341b5a8ffb43e7d938405fc392',
  'map: accepted, then refused': '277a74724f13be885b2d637249b938801feb03478c39c9b76e025149a5837386',
  'map: refused twice, the last for a failed call': '0f61675a851e035aca4eeea8bc71c4ab0c1bb9ca9172cf9dcd53bc4ebf86c3da',
  'map: one of two requests failed, then the step': '42975b648e9a0249b7e8132f6217853833e0a0a66229a6892364c1e379068015',
  'map: the only request failed, then the step': '2cf8d30e92b6e305a73770486bb5376b1729f3d094cb2cea6a4f9273d91e03eb',
  'map: no location column, then one located row': 'e33c848d9fb8a064852c05ad3e18c879a161b98cdf17f2c897f7b8242208be64',
  'map: one located row, then no location column': '2a5942d452a909cb6fd7f020de85f231ecef0c24b201ba2514fbd57445b32a6c',
};

test('OF3-FX1 criterion 5 (pin): the map\'s record part, the run\'s map part, the record page\'s steps and map, and the summary are the base\'s', async () => {
  const measured: Record<string, string> = {};
  for (const d of PIN_RUNS) measured[d.name] = digest(await readerFacing(d));
  console.log(`# OF3-FX1 reader-facing digests: ${JSON.stringify(measured)}`);
  assert.deepEqual(measured, READER_FACING_AT_BASE);
});

// With OF3FX_DUMP_DIR set (CI sets nothing), every map drive's record is written there, for the byte comparison of a
// record at the base and on the fix (criterion 5: which hash covers what the model receives).
test('OF3-FX1 (dump): every map drive\'s record, when asked', async () => {
  const out = process.env.OF3FX_DUMP_DIR;
  if (!out) return;
  for (const d of FX_MAP_RUNS) fs.writeFileSync(path.join(out, `${d.name.replace(/\W+/g, '-')}.record.json`), JSON.stringify(await recordOf(d), null, 2));
});

// --- Criterion 6 (the seat's 7227472311): one outcome per run, on the run's view, its steps and the record page ------

const { handleComparisonEvent } = (await import('../../hooks/useStreamingComparison.ts')) as typeof import('../../hooks/useStreamingComparison.ts');
type AnyComponent = import('react').ComponentType<Record<string, unknown>>;
const { createElement } = await import('react');
const { renderToStaticMarkup } = await import('react-dom/server');
const { default: AnswerView } = (await import('../../components/answer-view/AnswerView.tsx')) as unknown as { default: AnyComponent };
const { AnswerLayoutsProvider } = (await import('../../components/answer-view/AnswerLayoutsProvider.tsx')) as unknown as { AnswerLayoutsProvider: import('react').ComponentType<{ value: unknown; children?: import('react').ReactNode }> };
const { SessionProvider } = (await import('next-auth/react')) as unknown as { SessionProvider: import('react').ComponentType<{ session: unknown; children?: import('react').ReactNode }> };
const { ANSWER_FIRST } = (await import('../../lib/answer-layout/index.ts')) as unknown as { ANSWER_FIRST: unknown };

type HookDispatch = Parameters<typeof handleComparisonEvent>[1];
type HookState = Exclude<Parameters<HookDispatch>[0], (...args: never[]) => unknown>;
type HookEvent = Parameters<typeof handleComparisonEvent>[0];

/** The run's state as the page's hook holds it once the stream ends: every event of the drive folded in, in order. */
function liveState(d: Drive): HookState {
  const panel = { content: '', progress: null, progressLog: [], progressGroups: [], isComplete: false };
  let state: HookState = { withoutMcp: { ...panel }, withMcp: { ...panel }, isLoading: true, error: null, evidenceTrace: null, mcpOnly: true } as HookState;
  const setState: HookDispatch = (update) => { state = typeof update === 'function' ? update(state) : update; };
  for (const event of events(d)) {
    if (typeof event.type !== 'string' || (event.panel !== undefined && event.panel !== 'withMcp')) continue;
    handleComparisonEvent({ ...event, panel: 'withMcp' } as HookEvent, setState);
  }
  return state;
}
const renderView = (model: unknown): string =>
  renderToStaticMarkup(createElement(SessionProvider, { session: null }, createElement(AnswerLayoutsProvider, { value: { default: ANSWER_FIRST, offered: [ANSWER_FIRST] } }, createElement(AnswerView, { model }))));
const occurrences = (html: string, needle: string) => html.split(needle).length - 1;

const NO_COLUMN = 'No map: the data chosen for the map has no location column.';
const ONE_ROW_LINE = 'This site mapped 1 of 1 row from dataset one1-0001';
const { MAP_STEP_REPLACED } = await import('../../lib/output-format/map-words.ts');
for (const [d, last] of [[MAP_NO_COLUMN_THEN_DRAWN, 'drawn'], [MAP_DRAWN_THEN_NO_COLUMN, 'none']] as const) {
  test(`OF3-FX1 criterion 6 (pin) (${d.name}): the run's view, its steps and the record page state one outcome, the last accepted`, async () => {
    assert.deepEqual(toolCallsOf(d).filter((c) => c.name === 'present_result').map((c) => c.presentOutcome), ['accepted', 'accepted'], 'premise: two accepted choices');
    const state = liveState(d);
    const panel = state.withMcp as HookState['withMcp'] & { tools_called?: unknown[]; duration_ms?: number; flows?: unknown };
    assert.ok(panel.isComplete, `premise: the live panel completed: ${JSON.stringify(panel).slice(0, 300)}`);
    const run = adaptRun({
      content: panel.content, isComplete: true, isActive: false, queryText: QUESTION, toolsCalled: (panel.tools_called ?? []) as never,
      progressGroups: panel.progressGroups, progressLog: panel.progressLog, duration_ms: panel.duration_ms, model: 'fixture-fast', portal: PORTAL,
      evidenceTrace: state.evidenceTrace, instance: null, flows: panel.flows as never,
    });
    const live = renderView(run);
    const page = renderView(await recordView(d));
    const runSteps = (run.steps as { groups: Array<{ label: string }> }).groups.map((g) => g.label);
    const pageSteps = ((await recordView(d)).steps as { view: { steps: Array<{ label: string; calls: Array<{ outcome: string }> }> } }).view.steps;
    const pageMapLines = pageSteps.filter((s) => s.label === 'Choosing what to map').flatMap((s) => s.calls.map((c) => c.outcome));
    assert.equal(occurrences(live, 'data-part="map"'), 1, 'the run\'s view renders the map part more than once');
    assert.equal(occurrences(page, 'data-part="map"'), 1, 'the record page renders the map part more than once');
    assert.equal(pageMapLines.length, 2, `premise: the record page lists both map steps: ${JSON.stringify(pageSteps.map((s) => s.label))}`);
    if (last === 'drawn') {
      assert.equal(occurrences(live, 'data-part="map-plot"'), 1, 'no plot');
      assert.equal(occurrences(live, '<circle'), 1, 'the plot does not draw the one point');
      assert.ok(!live.includes('No map'), 'the run\'s view states "No map" beside a drawn map');
      assert.ok(!page.includes('No map'), 'the record page states "No map" beside a drawn map');
      assert.ok(page.includes('data-part="map-table"'), 'the record page lists no mapped row');
      // OF4 finding 1 (criterion 6): the replaced first choice reads its own line, and only the last reads the map's.
      assert.deepEqual(runSteps.filter((l) => !['Querying data'].includes(l) && (/map/i.test(l) || l === MAP_STEP_REPLACED)), [MAP_STEP_REPLACED, ONE_ROW_LINE], `the run's steps: ${JSON.stringify(runSteps)}`);
      assert.deepEqual(pageMapLines, [MAP_STEP_REPLACED, `${ONE_ROW_LINE}.`]);
    } else {
      assert.ok(live.includes(`>${NO_COLUMN}<`), 'the run\'s view does not state "No map"');
      assert.ok(page.includes(`>${NO_COLUMN}<`), 'the record page does not state "No map"');
      for (const html of [live, page]) {
        for (const part of ['map-plot', 'map-table', 'map-download']) assert.ok(!html.includes(`data-part="${part}"`), `"No map" with ${part}`);
        assert.ok(!html.includes('<circle'), '"No map" with a point');
        assert.ok(!html.includes('mapped 1 of 1'), '"No map" beside a count of mapped rows');
      }
      // OF4 finding 1 (criterion 6): the replaced first choice reads its own line, and only the last reads the map's.
      assert.deepEqual(runSteps.filter((l) => l.startsWith('No map') || /mapped/.test(l) || l === MAP_STEP_REPLACED), [MAP_STEP_REPLACED, NO_COLUMN], `the run's steps: ${JSON.stringify(runSteps)}`);
      assert.deepEqual(pageMapLines, [MAP_STEP_REPLACED, NO_COLUMN]);
    }
  });
}

// --- OF3-FX2 (website #810): the map guidance says when a map exists ---------------------------------------------------
//
// Model-facing words. A scripted model cannot show what the AI does with them: these criteria measure what the model is
// told, on the prompts and the replies it receives (`modelRequests`), never what it does. The staging re-read with a
// real model is the test of the behaviour.

/** The guidance's new sentences, verbatim (contract revision 2, section 2). */
const FX2_NEW = {
  N1: 'This site draws a map only when you call present_result and its reply, after its call number, begins "Mapped"; otherwise there is no map.',
  N2: 'A later reply that begins "Nothing was mapped" after its call number replaces an earlier map.',
  N3: 'The map is drawn from the rows of the call you name; nothing you write is drawn.',
  N4: 'If the query your answer reports already returns its rows with their location columns, name that query. Do not filter out rows that have no location: this site says how many had none.',
  N5: 'Write your answer as you would without a map. Do not list coordinates in it, and do not describe the map: this site states what it drew beside your answer.',
} as const;
/** D2's clause, and C1's word. */
const FX2_DROPPED = ['the map shows them', 'the located rows'] as const;

/** The map guidance's section of a composed prompt, from its heading; empty where there is none. */
function guidanceSectionOf(prompt: string): string {
  const at = prompt.lastIndexOf('## Output format: Map');
  return at < 0 ? '' : prompt.slice(at);
}

test('OF3-FX2 criterion 1 (red): under "Map", every request\'s composed prompt carries the new words, not the dropped ones, and opens with the condition', () => {
  for (const d of [MAP_POINTS, MAP_IN_LOOP, MAP_STAGING_SHAPE]) {
    const offered = d.modelRequests.filter((r) => Array.isArray(r.tools));
    assert.ok(offered.length > 0, `${d.name}: premise`);
    for (const request of offered) {
      const prompt = systemPromptOf(request);
      for (const [n, sentence] of Object.entries(FX2_NEW)) assert.ok(prompt.includes(sentence), `${d.name}: the prompt does not carry ${n}`);
      for (const dropped of FX2_DROPPED) assert.ok(!prompt.includes(dropped), `${d.name}: the prompt still says "${dropped}"`);
      const section = guidanceSectionOf(prompt);
      const condition = section.indexOf(FX2_NEW.N1);
      const firstBullet = section.indexOf('\n- ');
      assert.ok(condition >= 0 && firstBullet > condition, `${d.name}: N1 is not before the guidance's first bullet (${condition}, ${firstBullet})`);
    }
  }
});

/**
 * Each present call's expected reply, by its position in the run (from 1), from the drives' scripts: `drawn` (accepted,
 * a map drawn), `nothing` (accepted, nothing drawn) or `refused`. The test checks this table against each run's recorded
 * outcomes, so it cannot silently describe a run it does not match.
 */
const FX2_REPLIES: Array<[Drive, Array<[number, 'drawn' | 'nothing' | 'refused']>]> = [
  [MAP_POINTS, [[3, 'drawn']]],
  [MAP_CAP, [[2, 'drawn']]],
  [MAP_IN_LOOP, [[3, 'drawn']]],
  [MAP_PLAIN, [[3, 'drawn']]],
  [MAP_ONE_OF_TWO_FAILED, [[3, 'drawn']]],
  [MAP_STAGING_SHAPE, [[5, 'drawn']]],
  [MAP_CORRECTED, [[5, 'drawn'], [6, 'drawn']]],
  [MAP_NO_LOCATION_COLUMNS, [[2, 'nothing']]],
  [MAP_NO_ROWS, [[2, 'nothing']]],
  [MAP_NONE_LOCATED_2, [[2, 'nothing']]],
  [MAP_NONE_LOCATED_1, [[2, 'nothing']]],
  [MAP_NO_COLUMN_THEN_DRAWN, [[4, 'nothing'], [5, 'drawn']]],
  [MAP_DRAWN_THEN_NO_COLUMN, [[4, 'drawn'], [5, 'nothing']]],
  [MAP_NO_SUCH_RESULT, [[2, 'refused']]],
  [MAP_NO_SUCH_LABEL, [[2, 'refused']]],
  [MAP_RESULT_FAILED, [[2, 'refused']]],
  [MAP_ONLY_REQUEST_FAILED, [[2, 'refused']]],
  [MAP_ACCEPTED_THEN_REFUSED, [[2, 'drawn'], [3, 'refused']]],
  [MAP_REFUSED_TWICE, [[2, 'refused'], [4, 'refused']]],
  [MAP_STAGING_REFUSED_FIRST, [[5, 'refused'], [6, 'drawn']]],
  [MAP_LABEL_NOT_TEXT, [[2, 'refused']]],
];

test('OF3-FX2 criterion 2 (red): the reply words the guidance quotes are the words the step\'s replies begin with, after the call number', () => {
  const seen = { drawn: 0, nothing: 0, refusalOpenings: new Set<string>() };
  for (const [d, expected] of FX2_REPLIES) {
    // The quoted words, read out of the prompt the model received with these replies.
    const offered = d.modelRequests.filter((r) => Array.isArray(r.tools));
    assert.ok(offered.length > 0, `${d.name}: premise`);
    const section = guidanceSectionOf(systemPromptOf(offered[offered.length - 1]));
    const mappedWord = /draws a map only when[^"\n]*? begins "([^"]+)"/.exec(section)?.[1];
    const nothingWord = /A later reply that begins "([^"]+)"/.exec(section)?.[1];
    assert.ok(mappedWord, `${d.name}: the guidance quotes no reply word for a drawn map`);
    assert.ok(nothingWord, `${d.name}: the guidance quotes no reply word for a map replaced by nothing`);

    // The table describes this run: every present call, and only those, with its recorded outcome.
    const calls = toolCallsOf(d);
    const presents = calls.flatMap((c, i) => (c.name === 'present_result' ? [[i + 1, c.presentOutcome] as const] : []));
    assert.deepEqual(presents, expected.map(([n, kind]) => [n, kind === 'refused' ? 'refused' : 'accepted']), `${d.name}: premise: the table matches the run`);

    const answers = toolMessagesOf(d);
    for (const [n, kind] of expected) {
      const reply = answers[n - 1] ?? '';
      assert.equal(numberShown(reply), n, `${d.name}: the reply to call ${n} does not begin with its number: ${JSON.stringify(reply.slice(0, 60))}`);
      const after = reply.replace(/^\[call \d+\]\n/, '');
      if (kind === 'drawn') {
        seen.drawn += 1;
        assert.ok(after.startsWith(mappedWord!), `${d.name}: the drawn reply to call ${n} does not begin "${mappedWord}": ${JSON.stringify(after.slice(0, 80))}`);
      } else if (kind === 'nothing') {
        seen.nothing += 1;
        assert.ok(after.startsWith(nothingWord!), `${d.name}: the nothing-drawn reply to call ${n} does not begin "${nothingWord}": ${JSON.stringify(after.slice(0, 80))}`);
      } else {
        seen.refusalOpenings.add(after.split(' ')[0]);
        assert.ok(!after.startsWith(nothingWord!), `${d.name}: the refusal to call ${n} begins "${nothingWord}", which the guidance says replaces a map: ${JSON.stringify(after.slice(0, 80))}`);
      }
    }
  }
  // Premise: every reply shape was driven: the accepted shapes with nothing drawn (no location column, no rows, none of
  // 2 rows located, the one row not located), and every refusal's first word in present-step.ts ("result must be",
  // "label must be" for a label that is not text and for one the result lacks, "Call {n} … did not return rows").
  assert.ok(seen.drawn >= 1, 'premise: no drawn reply was driven');
  assert.ok(seen.nothing >= 4, `premise: ${seen.nothing} nothing-drawn replies were driven`);
  assert.deepEqual([...seen.refusalOpenings].sort(), ['Call', 'label', 'result'], 'premise: the refusal openings driven');
});

// --- OF3-FX3 (website #810, phase B): the record page draws the live view's plot ---------------------------------------
//
// The owner's ruling (7245134216) and the seat's 7245529951: a map record's page draws the same plot as the live view,
// from the record's own bytes, and no longer says that it does not show the map. "Download map data" stays off on the
// record page (K4 = A). The signed record and the package do not change. The live view is the run's state as the page's
// hook folds it (criterion 6 above); the record page's view is `adaptRecord` over the stored package's bytes.
//
// WHAT MAKES IT ABLE TO FAIL. At the base the record page draws no plot and carries the not-shown line, so criteria 1,
// 2 and 3 fail at their assertions there; criterion 4's record part carries `notShownLine` there.

/** The live view's model once the stream ends, built as criterion 6 above builds it. */
function liveModelOf(d: Drive) {
  const state = liveState(d);
  const panel = state.withMcp as HookState['withMcp'] & { tools_called?: unknown[]; duration_ms?: number; flows?: unknown };
  assert.ok(panel.isComplete, `${d.name}: premise: the live panel completed`);
  return adaptRun({
    content: panel.content, isComplete: true, isActive: false, queryText: QUESTION, toolsCalled: (panel.tools_called ?? []) as never,
    progressGroups: panel.progressGroups, progressLog: panel.progressLog, duration_ms: panel.duration_ms, model: 'fixture-fast', portal: PORTAL,
    evidenceTrace: state.evidenceTrace, instance: null, flows: panel.flows as never,
  });
}
/** The element of `tag` that opens at the first `marker`, nesting counted; empty when there is none. */
function elementAt(html: string, marker: string, tag: string): string {
  const start = html.indexOf(marker);
  if (start < 0) return '';
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'g');
  re.lastIndex = start;
  let depth = 0;
  for (let m = re.exec(html); m !== null; m = re.exec(html)) {
    depth += m[1] === '/' ? -1 : 1;
    if (depth === 0) return html.slice(start, m.index + m[0].length);
  }
  throw new Error(`no closing </${tag}> for ${marker}`);
}
const PLOT_OPEN = '<svg data-part="map-plot"';
const plotOf = (html: string): string => elementAt(html, PLOT_OPEN, 'svg');
/** Where two strings first differ, for a failure message that does not print a 1,000-row table. */
function firstDifference(a: string, b: string): string {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return `lengths ${a.length} and ${b.length}; first difference at ${i}: ${JSON.stringify(a.slice(Math.max(0, i - 40), i + 80))} against ${JSON.stringify(b.slice(Math.max(0, i - 40), i + 80))}`;
}
/** The line the base's record page carried (C2a = A), which this phase removes. */
const NOT_SHOWN_LINE = 'This page lists the mapped rows. It does not show the map.';
const FX3_DRAWN: Array<[Drive, number]> = [[MAP_POINTS, 3], [MAP_CAP, 1000]];

test('OF3-FX3 criterion 1 (red): the record page draws the live view\'s plot, byte for byte, one circle per drawn row', async () => {
  for (const [d, drawn] of FX3_DRAWN) {
    assert.equal(((await formatOf(d)).counts as Json).drawn, drawn, `${d.name}: premise: counts.drawn`);
    const live = renderView(liveModelOf(d));
    const page = renderView(await recordView(d));
    assert.equal(occurrences(live, PLOT_OPEN), 1, `${d.name}: the live view does not draw one plot`);
    assert.equal(occurrences(page, PLOT_OPEN), 1, `${d.name}: the record page does not draw one plot`);
    assert.ok(plotOf(page) === plotOf(live), `${d.name}: the two plots differ: ${firstDifference(plotOf(page), plotOf(live))}`);
    assert.equal(occurrences(plotOf(live), '<circle'), drawn, `${d.name}: the live plot's circles`);
    assert.equal(occurrences(plotOf(page), '<circle'), drawn, `${d.name}: the record plot's circles`);
  }
});

const FORMAT_LINE_ELEMENT = /<p data-part="map-format-line"[^>]*>[^<]*<\/p>/g;
const DOWNLOAD_ELEMENT = /<button[^>]*data-part="map-download"[^>]*>[^<]*<\/button>/g;

test('OF3-FX3 criterion 2 (red): apart from the format line and the download, the record page\'s map part is the live view\'s', async () => {
  for (const [d] of FX3_DRAWN) {
    const live = elementAt(renderView(liveModelOf(d)), '<div data-part="map"', 'div');
    const page = elementAt(renderView(await recordView(d)), '<div data-part="map"', 'div');
    assert.equal(page.match(FORMAT_LINE_ELEMENT)?.length, 1, `${d.name}: premise: the record page's part has one format line`);
    assert.equal(live.match(DOWNLOAD_ELEMENT)?.length, 1, `${d.name}: premise: the live part has one download`);
    // R1's pin (7245529951) in rendered bytes: the count line, the row line and the points are among what is compared.
    for (const part of ['map-count-line', 'map-row-line', 'map-table']) assert.ok(live.includes(`data-part="${part}"`), `${d.name}: premise: the live part has ${part}`);
    const pageLess = page.replace(FORMAT_LINE_ELEMENT, '');
    const liveLess = live.replace(DOWNLOAD_ELEMENT, '');
    assert.ok(pageLess === liveLess, `${d.name}: the parts differ: ${firstDifference(pageLess, liveLess)}`);
  }
});

test('OF3-FX3 criterion 3 (red): no record page, record map part or exported word carries the not-shown line', async () => {
  const words = await importOrNull('lib/output-format/map-words.ts');
  assert.ok(words, 'premise: the words module loads');
  assert.ok(!('RECORD_MAP_NOT_SHOWN' in words!), 'map-words.ts still exports RECORD_MAP_NOT_SHOWN');
  for (const [name, value] of Object.entries(words!)) {
    assert.ok(!(typeof value === 'string' && value.includes('does not show the map')), `map-words.ts exports the not-shown line as ${name}`);
  }
  for (const d of FX_MAP_RUNS) {
    const part = mapPartModule!.mapPartFromRecord(await recordOf(d));
    assert.ok(part !== null && !('notShownLine' in part), `${d.name}: the record's map part carries notShownLine`);
    assert.ok(!renderView(await recordView(d)).includes(NOT_SHOWN_LINE), `${d.name}: the record page carries the not-shown line`);
  }
  // Every tracked source file that is not a test: none states the line.
  const { execFileSync } = await import('node:child_process');
  const repo = path.resolve(SRC, '..');
  const tracked = execFileSync('git', ['ls-files', '-z', 'src'], { cwd: repo, encoding: 'utf8' }).split('\0')
    .filter((f) => f !== '' && !/\.test\.[a-z]+$/.test(f));
  assert.ok(tracked.some((f) => f.endsWith('map-words.ts')), 'premise: the scan reads map-words.ts');
  const carrying = tracked.filter((f) => fs.readFileSync(path.join(repo, f), 'utf8').includes('does not show the map'));
  assert.deepEqual(carrying, [], 'a tracked source file still carries the not-shown line');
});

test('OF3-FX3 criterion 3 (pin): a record with "No map", or with no outcome, draws no plot, lists no row and shows no point', async () => {
  for (const [d] of NO_MAP) {
    const page = renderView(await recordView(d));
    assert.ok(page.includes('>No map: '), `${d.name}: premise: the record page states "No map"`);
    for (const part of ['map-plot', 'map-table', 'map-download', 'map-count-line']) assert.ok(!page.includes(`data-part="${part}"`), `${d.name}: "No map" with ${part}`);
    assert.ok(!page.includes('<circle'), `${d.name}: "No map" with a point`);
  }
  // A key with `preset` alone (a run that recorded no outcome): the format line, and nothing else of the map.
  const pkg = structuredClone(await recordOf(MAP_PLAIN)) as Json & { extensions: Record<string, Json> };
  pkg.extensions[KEY] = { preset: pkg.extensions[KEY].preset };
  const page = renderView(adaptStored({ stored: pkg as never, resolution: null, row: { slug: 'of3fx', summary: 'S', contentProfile: 'default', captureMethod: 'chat-flow-stream' }, instance: null, servedStatement: null }));
  assert.ok(page.includes('>Output format: Map<'), 'premise: the preset-only record states its format');
  for (const part of ['map-plot', 'map-table', 'map-download', 'map-count-line', 'map-none']) assert.ok(!page.includes(`data-part="${part}"`), `preset alone with ${part}`);
  assert.ok(!page.includes('<circle'), 'preset alone with a point');
});

/**
 * A record's map part with `notShownLine` taken out, the one member this phase removes, and with O1's line (criterion 8,
 * `outcome.sourceLine`, the one member it adds) set aside: what is left is compared with the base's part.
 */
function lessNotShown(part: unknown): unknown {
  if (part === null || typeof part !== 'object') return part;
  const { notShownLine: _removed, ...rest } = part as Record<string, unknown>; // eslint-disable-line @typescript-eslint/no-unused-vars
  const outcome = rest.outcome as Record<string, unknown> | undefined;
  if (outcome === undefined || !('sourceLine' in outcome)) return rest;
  const { sourceLine: _added, ...outcomeRest } = outcome; // eslint-disable-line @typescript-eslint/no-unused-vars
  return { ...rest, outcome: outcomeRest };
}
/**
 * Each map drive's stored record, digested. First measured at `5a9fe0d` by this test's first run; re-measured at `32a541a`
 * (phase A's merge, #832), where every entry moved because phase A's guidance changed the prompt hashes every map
 * record carries. Measured there with this phase's three source files at their `32a541a` versions, and equal on all
 * 21 drives to the measure with this phase's source: this phase moves no record byte. OF3-FX4 (website #810, 1A and
 * 2C) moved every entry again, for two reasons, each measured alone on all 21 drives against `fc301c5`: the narrowed
 * call-number sentence in the guidance moves only the prompt-hash family (`skillMetadata.systemPromptHash`, the skill
 * ids derived from it, the llm spans' `gen_ai.system_prompt_hash`, `contentHash`), and the new ports move only the
 * flows-statement family (`flowsStatement.hash`, the root's `analysis.flows_statement`, `contentHash`). Its reply words
 * move no record byte. Re-measured at the fix by this file. S6 B1 (router 0.12.0 to 0.13.1) moved every entry again:
 * the router's version and City Record's pack 1.2 in the components, the flows statement's two freshness lines in its
 * hash, and the in-loop prompt's directory; 0.13.1 with those facts set back reproduces every value pinned before. The
 * build (S6 B1, rider 2) moved the six in-loop drives again: `considered.total` is the inventory file's 100 entries;
 * with it set back to 8 every value before returns. The build moved every entry once more: the flows statement's hash,
 * which every record carries, moves by the inventory file's `place` on every row and City Record's `base`; with those
 * two fields left out of the rows every value before returns (all 21 drives). DC-FIX P3 (router 0.13.1 to 0.13.2, hub
 * #255) moved every entry again, each moved fact measured alone: the six in-loop drives by the router's version and
 * Data Commons' tools with the inventory that states them, the other fifteen by those, the preamble's Data Commons line
 * and the Data Commons guidance; 0.13.2 with those facts set back reproduces every value before. S6 B2-5 (hub ADR-0041)
 * moved every entry by its `sourcesOffered` rows, now the sources shown, each with `listedBy`, and by the profile it
 * declares, `civicaitools-v2`. S6 B3 moves none of them. S7 W1 (the inventory file `2026-12-27.1`,
 * npstorey/civic-ai-tools#371) moved the six in-loop drives, by the inventory reference each states; with the reference
 * set back every value before returns. Router 0.15.0 and the inventory file `2026-12-28.1`
 * (npstorey/civic-ai-tools#379), each measured alone: the router alone moves every entry (its version, and in the
 * fifteen all-sources drives the preamble's Data Commons line and the Data Commons, CKAN and Boston guidance); the
 * inventory then moves the six in-loop drives alone, by its reference, the file's 101 entries and the directory's Data
 * Commons description. Router 0.17.0 and the inventory file `2026-12-31.1` (#927), each measured alone; the router alone
 * is 0.17.0 with the old file's NYC Checkbook pin moved, since 0.17.0 refuses the old pin: the router alone moves every
 * entry (its version, the preamble's Socrata line, and in the fifteen all-sources drives the preamble's Data Commons line
 * and the Data Commons guidance); the inventory then moves the six in-loop drives alone, by its reference, the file's 104
 * entries and the directory's Socrata and Data Commons descriptions.
 */
const FX3_RECORD_AT_BASE: Record<string, string> = {
  'map: points': 'bcf31cf8d5b0fd2e433443b13d32e9bd4c9b155c90a1039681262ca34348e09b',
  'map: over the cap': '593415493e13bb8269737a43040f77dc978bd2f3768e89bc763988ae4896bef2',
  'map: in loop': 'fa67c6684c59a897b5b635797b4fd5f7da920bce3a7f28a3e9f5997e0443c09c',
  'map: a result that names no call': '771b4d293ab373a9574e3330ed324e4bba81e7b16a8155a019b12aabc8df452f',
  'map: a label the result lacks': '7bd54fa92a89de88928f262e86708d457247f55c85544c5c60fe6d7aec7f167a',
  'map: the step never called': '2bbcc7fc9775dffb4376343b7018e1c37eb835be6a1a4139770deb5a6d710b7f',
  'map: no location column': '75d52a4f5309da2b6f8b831d468d891a3aa320860c6c28a0f771cc31bf3ad755',
  'map: none of 2 rows located': '2c84a290d757e315b8aecc1a2fed84f2af69841e5295e93c1722e2ea3cb63ea3',
  'map: the one row not located': '5345898794321acafb22d75027d49f0ebaf13ec17172b5fc13179ae3f3354f32',
  'map: no rows': '33b8d1eb371d03a599ec5ae1b75cfca8d6bf5aa767d6a479735738896027c80a',
  'map: the named call failed': 'dc6a0398cf5ba54cd527d3240b19b1a1ffff0186354e1d78eed7de6edb1dc0af',
  "map: the site's own plain map": 'a1a498511e32c9d3fd124293ff8169569910205ae46f0bc00af10c11e1c7fb51',
  'map: accepted, then refused': 'f9adf4a476382891aaeb4092adce1b90f1bab67e7df76bf144e39af73d92b85f',
  'map: refused twice, the last for a failed call': '47c8946be651fb47f67f19f8ec98a009970120a4ef62dda58ee297bd189d721a',
  'map: one of two requests failed, then the step': 'a527d7122dc52a7f8362059a12aad44c89dc5f1ec6ea984ae724436ae60ec89e',
  'map: the only request failed, then the step': '5cbaf51544300b18d1cc79fdf05b19edfaa62dc2acdfb15e21506f18005dfb7e',
  "map: the staging run's shape": '6c47e86719f99d86d1dc15161b6b885cbc7d46c67c09dd691e631fd81dec6f43',
  'map: the staging shape, the load named first': '8483f0f20ad665c5991e35825cfc14baadf2343990e3f6c0319b9a9989c9309b',
  'map: the sample chosen, then corrected': 'ad5a045657b62b9facde5695e50f92d0e2ea1423264aec59576c86fba5d43ab7',
  'map: no location column, then one located row': '48894ffbc3ebb56c86a5324727e40e51102ce672fd9908c16b40a7e8d98ae5a2',
  'map: one located row, then no location column': 'bad1ac9e2d49efcb2d71dd9caf96a2d68e9761b8e1effcf7cfa72a3dee112d27',
};
/**
 * Measured at `5a9fe0d` by this test's first run: each map drive's record map part, less `notShownLine`, digested. OF4
 * finding 1 (criterion 6) moved the six drives with more than one map choice, and only those: their parts carry
 * `stepLines`, each map step's own line. Measured at the fix by this file. OF4 G0b (the owner's OA-1703) moved the
 * three drives with a refused map step, and only those ("accepted, then refused", "refused twice, the last for a failed
 * call", "the staging shape, the load named first"): a refused step's line is S12 as ruled. Measured at the swap by this
 * file, and equal to the earlier values with the draft sentence put back alone.
 */
const FX3_RECORD_PART_AT_BASE_LESS_NOT_SHOWN: Record<string, string> = {
  'map: points': '3b35ef6cfb072c59d8306dacf9d0b709073e0e16004ddc8e35c06eac6e6da732',
  'map: over the cap': '90772f75da22368cf92ed4617adaf72785564f78cc4014ac1445b16fb69e7d9c',
  'map: in loop': '3b35ef6cfb072c59d8306dacf9d0b709073e0e16004ddc8e35c06eac6e6da732',
  'map: a result that names no call': '6f4252481da6bf38b9a2e717b7712c747d51e1233317ebeb54d7ea7558f19c36',
  'map: a label the result lacks': '6f4252481da6bf38b9a2e717b7712c747d51e1233317ebeb54d7ea7558f19c36',
  'map: the step never called': '6f4252481da6bf38b9a2e717b7712c747d51e1233317ebeb54d7ea7558f19c36',
  'map: no location column': '54c673f0dca8a58dece71dbd1d4b276ba1dddde2a21ee4ee1aacc356a8c82090',
  'map: none of 2 rows located': 'f9b72e45d670825adb5f2b821b0c0e556479bf56a701c6e0b772e8337e8b7a77',
  'map: the one row not located': 'a7526d8dde89571a329dd6232a57781c5a3b4ea32435ffef2b870dbbad7ecf4a',
  'map: no rows': '7319cafd47f3a334140f91c30a1c07bffa4f4b30a6ac8bd2f195426d8a33fc5a',
  'map: the named call failed': '336f0bb489c9af7eb753d38304442b6100726777afa313c10587ffcf5627c804',
  "map: the site's own plain map": 'cf34b48e77c5092575498a3d268a59ea33b15a68e0d3f1b6f5e1a01e8237b3c5',
  'map: accepted, then refused': '8d46f4d1e509a4bba724ac5ae20e1403c81bb494d46415db865fbc83c6101918',
  'map: refused twice, the last for a failed call': '8584d9de24124c33d975dccb28944955bdbe77f13b389eeb28929d1b50b1ff71',
  'map: one of two requests failed, then the step': '3b35ef6cfb072c59d8306dacf9d0b709073e0e16004ddc8e35c06eac6e6da732',
  'map: the only request failed, then the step': '336f0bb489c9af7eb753d38304442b6100726777afa313c10587ffcf5627c804',
  "map: the staging run's shape": 'db4bdb28b575e63848ac3273e9628f37022e5a184faa62adebbd5bccb42e22e7',
  'map: the staging shape, the load named first': '020013ea76b86ab4165f9329258453d2260f1b1a90ecdfa0dfdff3812ecb29ea',
  'map: the sample chosen, then corrected': '7efb69a305d49aab7878ab7c99f8dbd2044363d7b5959f16d02b84b541dfe028',
  'map: no location column, then one located row': '0b2cca5ab0aba2065c13e292f04591f9d4ccc4450fa2687cae71efa7175c3af9',
  'map: one located row, then no location column': 'cee849949cd3795d75a381f7d53ca8e14b320801274da426bcdee70fbc0f6b1d',
};

test('OF3-FX3 criterion 4 (pin): no record byte changes, for every map drive', async () => {
  const measured: Record<string, string> = {};
  for (const d of FX_MAP_RUNS) measured[d.name] = digest(JSON.stringify(await recordOf(d)));
  console.log(`# OF3-FX3 record digests: ${JSON.stringify(measured)}`);
  assert.deepEqual(measured, FX3_RECORD_AT_BASE);
});

test('OF3-FX3 criterion 4 (red): the record\'s map part, which the client receives, is the base\'s less the not-shown line', async () => {
  const measured: Record<string, string> = {};
  const carrying: string[] = [];
  for (const d of FX_MAP_RUNS) {
    const part = mapPartModule!.mapPartFromRecord(await recordOf(d));
    measured[d.name] = digest(JSON.stringify(lessNotShown(part)));
    if (part === null || 'notShownLine' in part) carrying.push(d.name);
  }
  console.log(`# OF3-FX3 record map part digests, less notShownLine: ${JSON.stringify(measured)}`);
  assert.deepEqual(carrying, [], 'these records\' map parts are absent or carry notShownLine');
  assert.deepEqual(measured, FX3_RECORD_PART_AT_BASE_LESS_NOT_SHOWN);
});

// --- OF3-FX3 criterion 8 (O1; the owner's OA-1337, D1 = A; addendum 2): the map part names the step its rows came from -
//
// Both surfaces' map parts name the step that holds the last accepted choice's call, as each surface's own steps list
// numbers it: the record page's "Step {n}", and the live answer's card {n} after "Show all steps" (no "Step" label on
// the live cards in this phase, D2 = A; no link, D3 = A). {n} and the row count are read from each surface's rendered
// HTML, never from the builder; the sentence comes from its one export in map-words.ts.
//
// WHAT MAKES IT ABLE TO FAIL. The mapped call is found on each surface by its dataset and its row count, which the
// fixtures fix independently of the map: in the staging shape the sample (1 row), the reported query (287) and the
// aggregate (2) share one heading on each surface, so a step number off by one names a call with another count; in the
// failed-call drive the failed call is a step of its own before the mapped one. At the base no part carries the line.

const mapWords = (await importOrNull('lib/output-format/map-words.ts'))!;
/** The live view as a reader sees it after "Show all steps" (ProgressLog's `showAll` starts true; the hook above). */
function renderShowAll(model: unknown): string {
  const g = globalThis as unknown as { __fx3ShowAll?: boolean };
  g.__fx3ShowAll = true;
  try {
    return renderView(model);
  } finally {
    g.__fx3ShowAll = false;
  }
}
/** Markup to the text a reader reads: tags out, React's text separators out, whitespace folded. */
const readerText = (html: string): string => html.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\'').replace(/\s+/g, ' ').trim();
/** The live view's cards after "Show all steps": each card's number (its 20-px circle, ToolCallCard.tsx) and its header's text. */
function liveCards(html: string): Array<{ n: number; text: string }> {
  return [...html.matchAll(/<button[^>]*><span style="width:20px;height:20px;border-radius:50%[^"]*">(\d+)<\/span>/g)]
    .map((m) => ({ n: Number(m[1]), text: readerText(html.slice(m.index, html.indexOf('</button>', m.index))) }));
}
/** The record page's steps: each one's "Step {n}" and its text. */
function recordSteps(html: string): Array<{ n: number; text: string }> {
  const out: Array<{ n: number; text: string }> = [];
  for (let at = html.indexOf('<div data-part="step"'); at >= 0; at = html.indexOf('<div data-part="step"', at + 1)) {
    const element = elementAt(html.slice(at), '<div data-part="step"', 'div');
    const n = /Step (\d+)<\/span>/.exec(element)?.[1];
    if (n !== undefined) out.push({ n: Number(n), text: readerText(element) });
  }
  return out;
}
const rowsOf = (dataset: string): number => {
  const rows = DATASETS[dataset];
  assert.ok(Array.isArray(rows), `premise: the fixture ${dataset} has rows`);
  return rows.length;
};
/**
 * The five drives (addendum 2): the mapped call by its dataset (as each surface's step text names it) and the rows the
 * fixture returns for it, and what the last accepted choice drew.
 */
const O1_DRIVES: Array<[Drive, { dataset: string; rows: number; kind: 'drawn' | 'none' }]> = [
  [MAP_STAGING_SHAPE, { dataset: '311 Service Requests', rows: REPORTED_ROWS.length, kind: 'drawn' }],
  [MAP_CORRECTED, { dataset: '311 Service Requests', rows: REPORTED_ROWS.length, kind: 'drawn' }],
  [MAP_DRAWN_THEN_NO_COLUMN, { dataset: 'nolc-0001', rows: rowsOf('nolc-0001'), kind: 'none' }],
  [MAP_NO_COLUMN_THEN_DRAWN, { dataset: 'one1-0001', rows: rowsOf('one1-0001'), kind: 'drawn' }],
  [MAP_ONE_OF_TWO_FAILED, { dataset: 'pts1-0001', rows: POINT_ROWS.length, kind: 'drawn' }],
];
/** "{rows} rows", with nothing but a non-digit before it, as both surfaces print a step's count. */
const countIn = (text: string, rows: string): boolean => new RegExp(`(^|[^0-9,])${rows}(?![0-9a-z])`).test(text);

test('OF3-FX3 criterion 8 (red): both map parts name the step that holds the mapped call, as each surface numbers it, with its row count', async () => {
  const numbers: Record<string, unknown> = {};
  for (const [d, { dataset, rows, kind }] of O1_DRIVES) {
    const live = liveModelOf(d);
    const record = await recordView(d);
    // 2. The step a reader finds: the one card, and the one record step, that names the mapped call's dataset and count.
    const rowsText = mapWords.counted(rows, 'row', 'rows') as string;
    const cards = liveCards(renderShowAll(live)).filter((c) => c.text.includes(dataset) && countIn(c.text, rowsText));
    // A data step prints "Returned {rows}"; the map step's own line ("This site mapped … of {rows} …") is not a data step.
    const steps = recordSteps(renderView(record)).filter((s) => s.text.includes(dataset) && countIn(s.text, `Returned ${rowsText}`));
    assert.equal(cards.length, 1, `${d.name}: premise: one live card names ${dataset} with ${rowsText}: ${JSON.stringify(liveCards(renderShowAll(live)))}`);
    assert.equal(steps.length, 1, `${d.name}: premise: one record step names ${dataset} with ${rowsText}: ${JSON.stringify(recordSteps(renderView(record)))}`);
    const n = cards[0].n;
    numbers[d.name] = { live: n, record: steps[0].n };
    assert.equal(steps[0].n, n, `${d.name}: STOP: the surfaces number the mapped call's step differently (live card ${n}, record Step ${steps[0].n})`);
    // 3. The count that step prints, in the sentence's format: "{rows} rows" on the card, "Returned {rows} rows" on the step.
    assert.ok(countIn(cards[0].text, rowsText), `${d.name}: the live card does not print ${rowsText}: ${cards[0].text}`);
    assert.ok(steps[0].text.includes(`Returned ${rowsText}`), `${d.name}: the record step does not print "Returned ${rowsText}": ${steps[0].text}`);
    console.log(`# OF3-FX3 criterion 8 step (live card, record step), ${d.name}: ${n}, ${steps[0].n}`);
    // 1. Both map parts carry the sentence for the last accepted choice, from its export, where it belongs.
    assert.equal(typeof mapWords.mapSourceStepLine, 'function', 'map-words.ts has no export for O1\'s sentence');
    const drawn = Number(((await formatOf(d)).counts as Json).drawn);
    const sentence = mapWords.mapSourceStepLine(kind, n, rows, drawn) as string;
    for (const [surface, html] of [['live', renderView(live)], ['record', renderView(record)]] as const) {
      const part = elementAt(html, '<div data-part="map"', 'div');
      assert.equal(occurrences(part, `>${sentence}<`), 1, `${d.name}: the ${surface} map part does not carry "${sentence}"`);
      const after = kind === 'drawn' ? part.indexOf('data-part="map-count-line"') : part.indexOf('data-part="map-none"');
      const before = kind === 'drawn' ? part.indexOf('data-part="map-table"') : part.length;
      const at = part.indexOf(`>${sentence}<`);
      assert.ok(after >= 0 && after < at && at < before, `${d.name}: the ${surface} sentence is not under the ${kind === 'drawn' ? 'count line' : '"No map" sentence'}`);
    }
    // 4. One drawn row takes the singular form.
    if (kind === 'drawn' && drawn === 1) assert.ok(sentence.startsWith(`The mapped row comes from step ${n}, `), `${d.name}: ${sentence}`);
  }
  console.log(`# OF3-FX3 criterion 8 step numbers (live card, record step): ${JSON.stringify(numbers)}`);
});

test('OF3-FX3 criterion 8 (red): criterion 2\'s equality holds with the sentence included, on the five drives and the two of criterion 2', async () => {
  for (const d of [...O1_DRIVES.map(([drive]) => drive), ...FX3_DRAWN.map(([drive]) => drive)]) {
    const live = elementAt(renderView(liveModelOf(d)), '<div data-part="map"', 'div');
    const page = elementAt(renderView(await recordView(d)), '<div data-part="map"', 'div');
    assert.equal(occurrences(live, 'data-part="map-source-line"'), 1, `${d.name}: the live part names no step`);
    const pageLess = page.replace(FORMAT_LINE_ELEMENT, '');
    const liveLess = live.replace(DOWNLOAD_ELEMENT, '');
    assert.ok(pageLess === liveLess, `${d.name}: the parts differ: ${firstDifference(pageLess, liveLess)}`);
  }
});

test('OF3-FX3 criterion 8 (pin): no part names a step for "No map" with no accepted choice (no-result-named, result-failed)', async () => {
  const unnamed = NO_MAP.filter(([, reason]) => reason === 'no-result-named' || reason === 'result-failed');
  assert.equal(unnamed.length, 4, 'premise: the four drives with no accepted choice (three no-result-named, one result-failed)');
  for (const [d] of unnamed) {
    for (const [surface, html] of [['live', renderView(liveModelOf(d))], ['record', renderView(await recordView(d))]] as const) {
      const part = elementAt(html, '<div data-part="map"', 'div');
      assert.ok(part.includes('>No map: '), `${d.name}: premise: the ${surface} part states "No map"`);
      assert.ok(!part.includes('data-part="map-source-line"') && !/ from step \d/.test(part), `${d.name}: the ${surface} part names a step`);
    }
  }
});

// --- OF3-FX4 (website #810): the site's own reply stops inviting a description of the map ----------------------------
//
// Model-facing words, as OF3-FX2's are: these criteria measure what the model is told, on the replies and the prompts it
// receives (`modelRequests`), never what it writes. The staging re-run with real models measures the behaviour.
//
// WHAT MAKES THESE ABLE TO FAIL. At `fc301c5` the drawn reply ends "…, so do not list the coordinates in it.", no
// accepted not-drawn reply carries the no-map sentence, and the guidance says "Every tool result you receive begins
// with its call number", so criteria 1, 2 and 5 fail at their first positive assertion there.

/** The drawn reply's last sentence, and the one it replaces (contract section 2). */
const FX4_DRAWN_END = 'This site draws the map beside your answer and states what it shows, so do not describe the map or list its coordinates in your answer.';
const FX4_OLD_DRAWN_END = 'This site draws the map beside your answer, so do not list the coordinates in it.';
/** The last sentence of every accepted reply that drew nothing (contract section 2), "after its call number" included. */
const FX4_NO_MAP = 'Unless a later reply begins "Mapped" after its call number, there is no map, so do not describe one in your answer.';
/** The guidance's call-number sentence, narrowed (cold read finding 4), and the one it replaces. */
const FX4_CALL_SENTENCE = 'Every result of a tool call this site ran begins with its call number in this run, for example [call 3].';
const FX4_OLD_CALL_SENTENCE = 'Every tool result you receive begins with its call number in this run, for example [call 3].';

/** The reply to call `n` as the model received it, its `[call n]` line checked and taken off. */
function replyAfterNumber(d: Drive, n: number): string {
  const reply = answerTo(d, n);
  assert.equal(numberShown(reply), n, `${d.name}: the reply to call ${n} does not begin with its number: ${JSON.stringify(reply.slice(0, 60))}`);
  return reply.replace(/^\[call \d+\]\n/, '');
}

test('OF3-FX4 criterion 1 (red): the drawn reply the model receives ends with the new sentence, and the old one is in no reply', () => {
  for (const [d, n] of [[MAP_POINTS, 3], [MAP_CAP, 2], [MAP_IN_LOOP, 3], [MAP_STAGING_SHAPE, 5]] as const) {
    assert.equal(toolCallsOf(d)[n - 1]?.presentOutcome, 'accepted', `${d.name}: premise: call ${n} is an accepted choice`);
    const after = replyAfterNumber(d, n);
    assert.ok(after.startsWith('Mapped '), `${d.name}: premise: call ${n}'s reply is a drawn one: ${JSON.stringify(after.slice(0, 60))}`);
    assert.ok(after.endsWith(` ${FX4_DRAWN_END}`), `${d.name}: the drawn reply to call ${n} does not end with the new sentence: ${JSON.stringify(after.slice(-160))}`);
  }
  // The over-the-cap reply carries its cap sentence too, before the new last sentence.
  const cap = replyAfterNumber(MAP_CAP, 2);
  const capAt = cap.indexOf(`The map shows at most ${(1000).toLocaleString('en-US')} points, so `);
  assert.ok(capAt > 0 && capAt < cap.indexOf(FX4_DRAWN_END), `the over-the-cap reply lost its cap sentence: ${cap}`);
  // The old sentence is in no reply of any map drive.
  for (const d of [...FX_MAP_RUNS, MAP_LABEL_NOT_TEXT]) {
    for (const text of toolMessagesOf(d)) assert.ok(!text.includes(FX4_OLD_DRAWN_END), `${d.name}: a reply still carries the old sentence: ${JSON.stringify(text.slice(-160))}`);
  }
});

test('OF3-FX4 criterion 2 (red): every accepted not-drawn reply ends with the no-map sentence; no refusal and no drawn reply carries it', () => {
  for (const [d, n] of [[MAP_NO_LOCATION_COLUMNS, 2], [MAP_NONE_LOCATED_2, 2], [MAP_NONE_LOCATED_1, 2], [MAP_NO_ROWS, 2], [MAP_DRAWN_THEN_NO_COLUMN, 5]] as const) {
    assert.equal(toolCallsOf(d)[n - 1]?.presentOutcome, 'accepted', `${d.name}: premise: call ${n} is an accepted choice`);
    const after = replyAfterNumber(d, n);
    assert.ok(after.startsWith('Nothing was mapped from '), `${d.name}: premise: call ${n}'s reply drew nothing: ${JSON.stringify(after.slice(0, 60))}`);
    assert.ok(after.endsWith(` ${FX4_NO_MAP}`), `${d.name}: the not-drawn reply to call ${n} does not end with the no-map sentence: ${JSON.stringify(after.slice(-160))}`);
    assert.equal(after.split(FX4_NO_MAP).length - 1, 1, `${d.name}: the no-map sentence is not carried once`);
  }
  // Every present reply OF3-FX2's table describes (checked there against each run's recorded outcomes): the sentence is
  // on each not-drawn reply, and on no drawn reply and no refusal.
  const seen = { drawn: 0, nothing: 0, refused: 0 };
  for (const [d, expected] of FX2_REPLIES) {
    for (const [n, kind] of expected) {
      const after = replyAfterNumber(d, n);
      seen[kind] += 1;
      if (kind === 'nothing') assert.ok(after.endsWith(` ${FX4_NO_MAP}`), `${d.name}: the not-drawn reply to call ${n} does not end with the no-map sentence`);
      else assert.ok(!after.includes(FX4_NO_MAP), `${d.name}: the ${kind} reply to call ${n} carries the no-map sentence: ${JSON.stringify(after.slice(-160))}`);
    }
  }
  assert.ok(seen.drawn >= 1 && seen.nothing >= 5 && seen.refused >= 1, `premise: every reply kind was driven: ${JSON.stringify(seen)}`);
});

test('OF3-FX4 criterion 5 (red): the composed prompt carries the narrowed call-number sentence and not the old one; "Auto" carries neither', () => {
  for (const d of [MAP_POINTS, MAP_IN_LOOP, MAP_STAGING_SHAPE]) {
    const offered = d.modelRequests.filter((r) => Array.isArray(r.tools));
    assert.ok(offered.length > 0, `${d.name}: premise`);
    for (const request of offered) {
      const prompt = systemPromptOf(request);
      assert.ok(prompt.includes(FX4_CALL_SENTENCE), `${d.name}: the prompt does not carry the narrowed sentence`);
      assert.ok(!prompt.includes(FX4_OLD_CALL_SENTENCE), `${d.name}: the prompt still carries the old sentence`);
    }
  }
  for (const d of [AUTO_ALL, AUTO_IN_LOOP]) {
    for (const request of d.modelRequests) {
      const prompt = systemPromptOf(request);
      assert.ok(!prompt.includes(FX4_CALL_SENTENCE) && !prompt.includes(FX4_OLD_CALL_SENTENCE), `${d.name}: an "Auto" prompt carries a call-number sentence`);
    }
  }
});
