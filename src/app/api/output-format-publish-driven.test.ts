// OF3-FX5 (Sprint OF-1, website #810): what the publish route accepts for a record that states an output format.
//
//   Requirement 2: a record carries an output format only if the instance offers it, by the rule the query routes
//   apply (`outputFormatSettingOn`, `offeredOutputFormats`). Otherwise the publish is refused, `400` with
//   `code: "output_format_not_offered"` and the query routes' reader text for that code, before anything is stored or
//   signed. An "Auto" request, which states no format, publishes with the setting off and on.
//   Requirement 1: the packager checks a record's map against the map spec's schema, plus the builder's point
//   condition, before signing, and refuses with a reason otherwise: `400`, `output_format_map_invalid` for a map that
//   fails the check, `output_format_result_invalid` for any other result or format attribute the record's reader
//   refuses. Section 3's oracle (`src/lib/output-format/map-check-oracle.test.ts`) proves the check against the schema.
//   Requirement 3: the map part draws a point only from finite coordinates in range, on the record page and on the
//   run's view, and never throws on a record's map.
//
// WHAT IS DRIVEN. The real `POST` of `src/app/api/evidence/route.ts`, the real packager and the real record reader.
// The seams replaced, as `hash-only-record-census-driven.test.ts` replaces them: `next/headers`, `next-auth`,
// `@/lib/auth`, `@/lib/api-auth`, `@/lib/evidence/unsigned-tier` (as on an instance with a signing key),
// `@/lib/evidence/signing`, `@/lib/storage`, `@/lib/db`, `@/lib/evidence/publication`. The signing stub records the
// hash the route asks it to sign and returns a sentinel that is not a signature: no signing key is made or handled.
// `fetch` refuses every address, and no port is bound. The clock and the package id are fixed, so one request makes
// the same bytes on every run.
//
// WHAT MAKES IT ABLE TO FAIL. Each refused request has an accepted twin that differs from it in one respect (the
// setting, or the format the trace states), so a route that refuses every format request, or none, fails here. The
// accepted twins' stored bytes are pinned by digest.
//
// Run with: npm test

import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import nodeCrypto, { createHash } from 'node:crypto';
import * as nodeModule from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

// --- A fixed clock and package id, before any app module loads -----------------------------------------------------

mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-29T12:00:00.000Z') });
const FIXED_UUID = '0f5f5f5f-0000-4000-8000-00000000f5f5';
(nodeCrypto as unknown as { randomUUID: () => string }).randomUUID = () => FIXED_UUID;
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

const STUB_PREFIX = 'file:///civic-of3fx5-stub/';
const STUB_SOURCE: Record<string, string> = {
  'next/headers': `export async function headers() { return new Headers({ 'x-forwarded-for': '203.0.113.55' }); }
    export async function cookies() { return { get() { return undefined; }, getAll() { return []; }, has() { return false; } }; }`,
  'next-auth': `export async function getServerSession() { return null; } export default function NextAuth() { return () => new Response(null, { status: 404 }); }`,
  '@/lib/auth': `export const authOptions = {};`,
  '@/lib/api-auth': `
    export async function resolveRequestUser() { return { userId: 'fixture-account', scopes: ['records:publish'], method: 'bearer' }; }
    export function hasPublishScope() { return true; }`,
  // As on an instance with a signing key: the gate lets the publish through.
  '@/lib/evidence/unsigned-tier': `
    export function evaluateSealCommitGate() { return null; }
    export function evaluateUnsignedRecordPublishGate() { return null; }`,
  // signPackage records the hash it is asked to sign and returns a sentinel, not a signature.
  '@/lib/evidence/signing': `
    export function getConfiguredKeyId() { return 'fixture-kid'; }
    export function getActiveKeyId() { return 'fixture-kid'; }
    export function getActiveSigner() { return { bindingTier: 'self-asserted', identifier: 'fixture.invalid', displayName: 'Fixture' }; }
    export function signPackage(hash) { globalThis.__of3fx5.signed.push(hash); return { signature: 'fixture-sentinel-not-a-signature', publicKey: 'fixture-sentinel-not-a-key', algorithm: 'Ed25519ph', kid: 'fixture-kid' }; }
    export async function getRfc3161Timestamp() { return null; }
    export async function publishToRekor() { return null; }
    export function transparencyLogEntryUrl(id) { return 'https://log.invalid/' + id; }`,
  // Keeps the package as the real putPackage serializes it.
  '@/lib/storage': `
    export async function putPackage(hash, pkg) { globalThis.__of3fx5.stored.push(JSON.stringify(pkg)); return 'https://storage.invalid/evidence-packages/' + hash + '.json'; }
    export async function putCommittedPackage(pkg) { globalThis.__of3fx5.stored.push(JSON.stringify(pkg)); return 'https://storage.invalid/sealed.json'; }
    export async function findBlob() { return null; }
    export async function putBlob() { return 'https://storage.invalid/blob'; }
    export async function getBlobText() { return null; }`,
  '@/lib/db': `
    const selectChain = { from: () => selectChain, where: () => selectChain, limit: async () => [] };
    export const db = {
      select() { return selectChain; },
      insert() { return { values: async (row) => { globalThis.__of3fx5.rows.push(JSON.parse(JSON.stringify(row))); } }; },
    };`,
  '@/lib/evidence/publication': `
    export async function emitPublicationPair() { return { publishesNodeId: 'p', locatedAtNodeId: 'l' }; }`,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.prototype.hasOwnProperty.call(STUB_SOURCE, specifier)) {
      return { url: `${STUB_PREFIX}${encodeURIComponent(specifier)}.mjs`, format: 'module', shortCircuit: true };
    }
    if (specifier === 'next/server') return nextResolve('next/server.js', context);
    if (/^next\/[a-z-]+$/.test(specifier)) return nextResolve(`${specifier}.js`, context);
    if (specifier.startsWith('@/')) {
      const base = path.join(SRC, specifier.slice(2));
      for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
        try {
          if (fs.statSync(candidate).isFile()) return { url: pathToFileURL(candidate).href, shortCircuit: true };
        } catch { /* next candidate */ }
      }
      throw new Error(`OF3-FX5 test hook: cannot resolve ${specifier}`);
    }
    const parent = (context as { parentURL?: string }).parentURL;
    if (specifier.startsWith('.') && !path.extname(specifier) && parent?.startsWith('file:')) {
      const base = path.resolve(path.dirname(fileURLToPath(parent)), specifier);
      for (const candidate of [`${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
        if (fs.existsSync(candidate)) return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
  load(loadUrl, context, nextLoad) {
    if (loadUrl.startsWith(STUB_PREFIX)) {
      const key = decodeURIComponent(loadUrl.slice(STUB_PREFIX.length).replace(/\.mjs$/, ''));
      return { format: 'module', source: STUB_SOURCE[key], shortCircuit: true };
    }
    if (loadUrl.startsWith('file:') && loadUrl.endsWith('.json') && !loadUrl.includes('/node_modules/')) {
      const json = fs.readFileSync(fileURLToPath(loadUrl), 'utf8');
      return { format: 'module', source: `export default ${json};`, shortCircuit: true };
    }
    // The render tests' transpile of the components.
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

interface Captured { stored: string[]; rows: Array<Record<string, unknown>>; signed: string[] }
const CAPTURED: Captured = { stored: [], rows: [], signed: [] };
(globalThis as unknown as { __of3fx5: Captured }).__of3fx5 = CAPTURED;

// --- Environment, before any app module loads ------------------------------------------------------------------------

for (const name of [
  'SITE_OUTPUT_FORMAT', 'SITE_SEAL_ONLY', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL', 'SOURCE_ROUTING',
  'PUBLISHER_SIGNING_KEY', 'EVIDENCE_SIGNING_KEY', 'KV_REST_API_URL', 'KV_REST_API_TOKEN',
]) {
  delete process.env[name];
}
process.env.MODEL_CATALOG = JSON.stringify([
  { id: 'fixture-fast', name: 'Fixture Model', provider: 'Example Provider', supports_tools: true, endpointModel: 'example-fixture-deployment', model: 'vendor/model-fixture-1', default: true, evaluator: 1 },
]);
const { REFERENCE_IDENTITY_ENV } = await import('../../lib/evidence/reference-identity-fixture.ts');
for (const [name, value] of Object.entries(REFERENCE_IDENTITY_ENV)) process.env[name] ??= value;
process.env.PUBLISHER_KEY_ID = 'fixture-kid';

const FETCHES: string[] = [];
globalThis.fetch = (async (input: unknown) => {
  FETCHES.push(String(input));
  throw new TypeError('OF3-FX5: no network');
}) as typeof fetch;

// --- The modules driven ------------------------------------------------------------------------------------------------

type Json = Record<string, unknown>;
const evidenceRoute = (await import('./evidence/route.ts')) as unknown as { POST: (request: Request) => Promise<Response> };
const { buildPlainMap, datasetOfCall } = await import('../../lib/output-format/plain-map.ts');
const registry = await import('../../lib/output-format/registry.ts');

const KEY = 'org.civicaitools.output-format';
const PORTAL = 'data.example.org';
const DATASET = 'f5ab-0001';
const PLAIN_MAP = { id: 'plain-map', version: '1' } as const;
const NOT_OFFERED_CODE = 'output_format_not_offered';

// A format this instance knows and does not offer, as the query routes' own tests register one.
registry.registerOutputFormatForTests({ id: 'fixture-retired', version: '1', label: 'Retired', offered: false });

// --- The requests ----------------------------------------------------------------------------------------------------

const START_SEC = 1_764_000_000;
const NANOS = '000000000';
const attrs = (entries: Record<string, string>) => Object.entries(entries).map(([key, v]) => ({ key, value: { stringValue: v } }));
const GET_DATA_ARGS = { type: 'query', dataset_id: DATASET, query: 'SELECT *', portal: PORTAL };
const PRESENT_ARGS = { result: 1, label: 'complaint_type' };
const TRACE_ID = 'f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5f5';
const ROOT_ID = 'f5f5f5f5f5f50000';

function getDataSpan(): Json {
  return {
    traceId: TRACE_ID, spanId: 'f5f5f5f5f5f50001', parentSpanId: ROOT_ID, name: 'mcp_tool_call', kind: 1,
    startTimeUnixNano: `${START_SEC + 1}${NANOS}`, endTimeUnixNano: `${START_SEC + 2}${NANOS}`,
    attributes: attrs({
      'tool.name': 'socrata__get_data', 'tool.operation_type': 'query', 'tool.arguments': JSON.stringify(GET_DATA_ARGS),
      'mcp.source': 'socrata', 'tool.portal_domain': PORTAL, 'tool.dataset_id': DATASET, 'tool.response_hash': 'a'.repeat(64),
    }),
    events: [], status: { code: 1 },
  };
}

/** A trace whose root span carries `rootAttributes`; with `present`, an accepted map step after the data call. */
function traceWith(rootAttributes: Record<string, string>, present: boolean): Json {
  const root = {
    traceId: TRACE_ID, spanId: ROOT_ID, name: 'analysis', kind: 1,
    startTimeUnixNano: `${START_SEC}${NANOS}`, endTimeUnixNano: `${START_SEC + 60}${NANOS}`,
    attributes: attrs(rootAttributes), events: [], status: { code: 1 },
  };
  const presentSpan = {
    traceId: TRACE_ID, spanId: 'f5f5f5f5f5f50002', parentSpanId: ROOT_ID, name: 'mcp_tool_call', kind: 1,
    startTimeUnixNano: `${START_SEC + 3}${NANOS}`, endTimeUnixNano: `${START_SEC + 4}${NANOS}`,
    attributes: attrs({
      'tool.name': 'present_result', 'tool.operation_type': 'present_result', 'tool.arguments': JSON.stringify(PRESENT_ARGS),
      'tool.present_outcome': 'accepted',
    }),
    events: [], status: { code: 1 },
  };
  const spans = present ? [root, getDataSpan(), presentSpan] : [root, getDataSpan()];
  return { resourceSpans: [{ resource: { attributes: [] }, scopeSpans: [{ scope: { name: 'of3fx5', version: '1' }, spans }] }] };
}

const GET_DATA_CALL = { name: 'socrata__get_data', args: GET_DATA_ARGS, resultSummary: { rows: 2, columns: 4 }, duration_ms: 5, operationType: 'query' };
const PRESENT_CALL = { name: 'present_result', args: PRESENT_ARGS, duration_ms: 1, operationType: 'present_result' };

function bodyWith(trace: Json, toolCalls: Json[]): Json {
  return {
    trace,
    prompt: 'Where were the complaints filed?',
    output: 'The complaints were filed at two places.',
    toolCalls,
    model: 'fixture-fast',
    tokenUsage: { promptTokens: 10, completionTokens: 5 },
    promptVisibility: 'full_text',
    captureMethod: 'chat-flow-stream',
    title: 'OF3-FX5 fixture record',
    summary: 'A fixture.',
    visibility: 'public',
  };
}

/** A map-format request: the root span states `format` and what was presented (`result`, as JSON text). */
function formatBody(format: { id: string; version: string }, result: unknown): Json {
  return bodyWith(
    traceWith({ 'analysis.output_format': JSON.stringify(format), 'analysis.output_format_result': JSON.stringify(result) }, true),
    [GET_DATA_CALL, PRESENT_CALL],
  );
}

/** An "Auto" request: the root span states no format. */
const AUTO_BODY = bodyWith(traceWith({}, false), [GET_DATA_CALL]);

/** A map the site's builder made, from two located rows. */
const BUILDER_RESULT = buildPlainMap({
  rows: [
    { unique_key: 'k1', complaint_type: 'Noise', latitude: '40.712801', longitude: '-73.990001' },
    { unique_key: 'k2', complaint_type: 'Heat', latitude: '40.720002', longitude: '-73.980003' },
  ],
  label: 'complaint_type',
  dataset: datasetOfCall({ args: { dataset_id: DATASET } }),
}) as unknown as Json;

// --- Publishing ------------------------------------------------------------------------------------------------------

interface Published { status: number; json: Json; stored: string[]; rows: Json[]; signed: string[] }

async function publish(body: Json, setting: 'unset' | 'on' | 'off'): Promise<Published> {
  if (setting === 'unset') delete process.env.SITE_OUTPUT_FORMAT;
  else process.env.SITE_OUTPUT_FORMAT = setting;
  CAPTURED.stored = [];
  CAPTURED.rows = [];
  CAPTURED.signed = [];
  try {
    const res = await evidenceRoute.POST(new Request('http://localhost/api/records', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }));
    return { status: res.status, json: (await res.json()) as Json, stored: [...CAPTURED.stored], rows: [...CAPTURED.rows], signed: [...CAPTURED.signed] };
  } finally {
    delete process.env.SITE_OUTPUT_FORMAT;
  }
}

const digest = (text: string) => createHash('sha256').update(text).digest('hex');

/** A publish the route refused with `status` and `code`, having stored, inserted and signed nothing. */
function assertRefused(p: Published, status: number, code: string, error: string, what: string): void {
  assert.deepEqual({ status: p.status, code: p.json.code, error: p.json.error }, { status, code, error }, `${what}: answered ${p.status} ${JSON.stringify(p.json).slice(0, 300)}`);
  assert.deepEqual(p.stored, [], `${what}: a package was stored`);
  assert.deepEqual(p.rows, [], `${what}: a row was inserted`);
  assert.deepEqual(p.signed, [], `${what}: signPackage was called`);
}

/** A publish the route accepted, storing one package, inserting one row and signing the response's hash once. */
function assertPublished(p: Published, what: string): string {
  assert.equal(p.status, 200, `${what}: answered ${p.status} ${JSON.stringify(p.json).slice(0, 300)}`);
  assert.equal(p.stored.length, 1, `${what}: stored ${p.stored.length} packages`);
  assert.equal(p.rows.length, 1, `${what}: inserted ${p.rows.length} rows`);
  assert.deepEqual(p.signed, [p.json.packageHash], `${what}: signPackage was not called once with the response's hash`);
  return p.stored[0];
}

/** The stored package bytes of the accepted requests, digested. Measured at `fc301c5` by this file. */
const STORED_DIGESTS = {
  builderMap: '222cfe9f9775297bb997a6d4cd1caefbbacfc9770b4dd709ce6a2162ee48c5cb',
  auto: 'a607e6284737d1685d7b8b516f7ec56b0669361f04c48e45f55ba62263cbf0e5',
};

const NOT_OFFERED_ERROR: string = registry.outputFormatRefusalPayload().error;

// --- Requirement 2 ---------------------------------------------------------------------------------------------------

test('requirement 2 (red): with SITE_OUTPUT_FORMAT unset, a request whose trace states plain-map with a builder-made map is refused before anything is stored or signed', async () => {
  const p = await publish(formatBody(PLAIN_MAP, BUILDER_RESULT), 'unset');
  assertRefused(p, 400, NOT_OFFERED_CODE, NOT_OFFERED_ERROR, 'setting unset');
});

test('requirement 2 (red): with SITE_OUTPUT_FORMAT=off, the same request is refused the same way', async () => {
  const p = await publish(formatBody(PLAIN_MAP, BUILDER_RESULT), 'off');
  assertRefused(p, 400, NOT_OFFERED_CODE, NOT_OFFERED_ERROR, 'setting off');
});

test('requirement 2 (red): with the setting on, a format the instance does not offer is refused: one it does not know, a version it does not know, one it knows and does not offer', async () => {
  for (const format of [{ id: 'not-a-format', version: '1' }, { id: 'plain-map', version: '2' }, { id: 'fixture-retired', version: '1' }]) {
    const p = await publish(formatBody(format, BUILDER_RESULT), 'on');
    assertRefused(p, 400, NOT_OFFERED_CODE, NOT_OFFERED_ERROR, `setting on, ${JSON.stringify(format)}`);
  }
});

test('requirement 2: the refusal\'s error is the query routes\' reader text for that code, never a raw message', () => {
  assert.equal(registry.outputFormatRefusalPayload().code, NOT_OFFERED_CODE);
  assert.ok(NOT_OFFERED_ERROR.length > 0 && !NOT_OFFERED_ERROR.includes('analysis.output_format'), NOT_OFFERED_ERROR);
});

test('requirement 2 (pin): with the setting on, the same request publishes, its stored bytes pinned', async () => {
  const stored = assertPublished(await publish(formatBody(PLAIN_MAP, BUILDER_RESULT), 'on'), 'setting on');
  const ext = (JSON.parse(stored) as { extensions?: Json }).extensions?.[KEY] as Json | undefined;
  assert.deepEqual(ext?.preset, PLAIN_MAP, 'the record does not state the format');
  assert.deepEqual(ext?.map, BUILDER_RESULT.map, 'the record does not carry the builder\'s map');
  console.log(`# OF3-FX5 stored digest, builder map, setting on: ${digest(stored)}`);
  assert.equal(digest(stored), STORED_DIGESTS.builderMap);
});

test('requirement 2 (pin): an "Auto" request publishes with the setting unset, off and on, the same bytes each time', async () => {
  const stored: string[] = [];
  for (const setting of ['unset', 'off', 'on'] as const) {
    const bytes = assertPublished(await publish(AUTO_BODY, setting), `Auto, setting ${setting}`);
    assert.ok(!(KEY in ((JSON.parse(bytes) as { extensions?: Json }).extensions ?? {})), `Auto, setting ${setting}: the record carries ${KEY}`);
    stored.push(bytes);
  }
  console.log(`# OF3-FX5 stored digest, Auto: ${digest(stored[0])}`);
  assert.equal(stored[1], stored[0], 'Auto, off: different bytes from unset');
  assert.equal(stored[2], stored[0], 'Auto, on: different bytes from unset');
  assert.equal(digest(stored[0]), STORED_DIGESTS.auto);
});

// --- Requirement 1 ---------------------------------------------------------------------------------------------------
//
// The packager checks a record's map against the map spec's schema, plus the builder's point condition, before
// signing. With the setting on, each request below differs from the builder-made one that publishes (pinned above) in
// its map or its result only.

const MAP_INVALID = { code: 'output_format_map_invalid', error: 'The map in this analysis does not match the map format\'s schema, so it was not published.' } as const;
const RESULT_INVALID = { code: 'output_format_result_invalid', error: 'The output format in this analysis, or its result, is not well formed, so it was not published.' } as const;

const BUILDER_MAP = BUILDER_RESULT.map as Json;
const withMap = (map: Json): Json => ({ ...BUILDER_RESULT, map });
/** The builder's map with its first feature's coordinates replaced. */
function withCoordinates(coordinates: unknown): Json {
  const map = structuredClone(BUILDER_MAP) as { features: Array<{ geometry: { coordinates: unknown } }> };
  map.features[0].geometry.coordinates = coordinates;
  return withMap(map as unknown as Json);
}
const without = (value: Json, key: string): Json => Object.fromEntries(Object.entries(value).filter(([k]) => k !== key));

const MAP_CASES: Array<[string, Json]> = [
  ['a member outside the schema', withMap({ ...BUILDER_MAP, anything: 'a member outside the schema' })],
  ['a required member missing (legend)', withMap(without(BUILDER_MAP, 'legend'))],
  ['coordinates that are not two numbers: an object and a string', withCoordinates([{}, 'x'])],
  ['coordinates that are not two numbers: numeric strings', withCoordinates(['1', '2'])],
  ['coordinates out of range', withCoordinates([1e9, -1e9])],
  ['a feature id repeated', (() => {
    const map = structuredClone(BUILDER_MAP) as { features: Array<{ id: string }> };
    map.features[1].id = map.features[0].id;
    return withMap(map as unknown as Json);
  })()],
];

for (const [name, result] of MAP_CASES) {
  test(`requirement 1 (red): with the setting on, a map with ${name} is refused with output_format_map_invalid before anything is stored or signed`, async () => {
    assertRefused(await publish(formatBody(PLAIN_MAP, result), 'on'), 400, MAP_INVALID.code, MAP_INVALID.error, name);
  });
}

/** A request whose root span carries the two attributes as the texts given (undefined leaves one out). */
function rawFormatBody(formatText: string | undefined, resultText: string | undefined): Json {
  const root: Record<string, string> = {};
  if (formatText !== undefined) root['analysis.output_format'] = formatText;
  if (resultText !== undefined) root['analysis.output_format_result'] = resultText;
  return bodyWith(traceWith(root, true), [GET_DATA_CALL, PRESENT_CALL]);
}

const RESULT_CASES: Array<[string, Json]> = [
  ['counts that do not add up', formatBody(PLAIN_MAP, { ...BUILDER_RESULT, counts: { ...(BUILDER_RESULT.counts as Json), returned: 99 } })],
  ['an outcome that is not drawn or not', formatBody(PLAIN_MAP, { ...BUILDER_RESULT, outcome: { drawn: 'yes' } })],
  ['a result that is not JSON', rawFormatBody(JSON.stringify(PLAIN_MAP), '{')],
  ['a result stated on a run that states no format', rawFormatBody(undefined, JSON.stringify(BUILDER_RESULT))],
  ['a format attribute that is not { id, version }', rawFormatBody(JSON.stringify({ id: 'plain-map' }), JSON.stringify(BUILDER_RESULT))],
];

for (const [name, body] of RESULT_CASES) {
  test(`requirement 1 (red): with the setting on, ${name} is refused with output_format_result_invalid before anything is stored or signed`, async () => {
    assertRefused(await publish(body, 'on'), 400, RESULT_INVALID.code, RESULT_INVALID.error, name);
  });
}

// --- Requirement 3: the map part draws a point only from finite coordinates in range -------------------------------
//
// A record already stored, and a run's trace, may carry a map the check above refuses. The map part draws a point
// only from two finite numbers in range, on both surfaces, and never throws on a record's map. Each surface is
// rendered as `map-part-view.test.ts` renders it (SessionProvider > AnswerLayoutsProvider > AnswerView).

const { adaptRecord } = (await import('../../components/answer-view/adapt-record.ts')) as unknown as { adaptRecord: (input: Json) => Json };
const { adaptComparison } = (await import('../../components/answer-view/adapt-comparison.ts')) as unknown as { adaptComparison: (input: Json) => Json };
const mapPart = (await import('../../lib/output-format/map-part.ts')) as unknown as {
  pointsOfMap: (map: unknown) => Array<{ id: string; longitude: unknown; latitude: unknown }>;
  mapPartFromRecord: (pkg: unknown) => Json | null;
  mapPartFromTrace: (trace: unknown, calls: unknown[]) => Json | null;
};
const { createElement } = await import('react');
const { renderToStaticMarkup } = (await import('react-dom/server')) as unknown as { renderToStaticMarkup: (element: unknown) => string };
type AnyComponent = import('react').ComponentType<Record<string, unknown>>;
const { default: AnswerView } = (await import('../../components/answer-view/AnswerView.tsx')) as unknown as { default: AnyComponent };
const { AnswerLayoutsProvider } = (await import('../../components/answer-view/AnswerLayoutsProvider.tsx')) as unknown as { AnswerLayoutsProvider: AnyComponent };
const { SessionProvider } = (await import('next-auth/react')) as unknown as { SessionProvider: AnyComponent };
const { ANSWER_FIRST } = (await import('../../lib/answer-layout/index.ts')) as unknown as { ANSWER_FIRST: unknown };
const { ANSWER_FIRST_V2 } = await import('../../lib/answer-layout/version-2-layouts-fixture.ts');

const render = (model: unknown, layout: unknown = ANSWER_FIRST): string =>
  renderToStaticMarkup(createElement(SessionProvider, { session: null }, createElement(AnswerLayoutsProvider, { value: { default: layout, offered: [layout] } }, createElement(AnswerView, { model }))));

/** Three located rows, so one bad point sits between two good ones. */
const THREE_RESULT = buildPlainMap({
  rows: [
    { unique_key: 'k1', complaint_type: 'Noise', latitude: '40.712801', longitude: '-73.990001' },
    { unique_key: 'k2', complaint_type: 'Heat', latitude: '40.720002', longitude: '-73.980003' },
    { unique_key: 'k3', complaint_type: 'Rodent', latitude: '40.750005', longitude: '-73.950004' },
  ],
  label: 'complaint_type',
  dataset: datasetOfCall({ args: { dataset_id: DATASET } }),
}) as unknown as Json;

/** The three bad shapes, each set on the second point. */
const BAD_POINTS: Array<[string, unknown]> = [
  ['an object and a string', [{}, 'x']],
  ['numeric strings', ['1', '2']],
  ['out-of-range numbers', [1e9, -1e9]],
];
function withSecondPoint(result: Json, coordinates: unknown): Json {
  const planted = structuredClone(result) as { map: { features: Array<{ geometry: { coordinates: unknown } }> } };
  planted.map.features[1].geometry.coordinates = coordinates;
  return planted as unknown as Json;
}

/**
 * The stored package of the builder's three-point map, published with the setting on. Published inside the first test
 * that reads it: node:test runs the tests in turn, so no other publish shares the capture meanwhile.
 */
let threeStored: string | undefined;
async function threeStoredText(): Promise<string> {
  threeStored ??= assertPublished(await publish(formatBody(PLAIN_MAP, THREE_RESULT), 'on'), 'three points, setting on');
  return threeStored;
}
/** That stored package with its map replaced, as a record stored with that map reads. */
async function storedWithResult(result: Json): Promise<Json> {
  const pkg = JSON.parse(await threeStoredText()) as { extensions: Record<string, Json> };
  pkg.extensions[KEY] = { ...pkg.extensions[KEY], map: result.map };
  return pkg as unknown as Json;
}
const recordView = (pkg: Json): Json =>
  adaptRecord({ stored: pkg, resolution: null, row: { slug: 'of3fx5', summary: 'S', contentProfile: 'default', captureMethod: 'chat-flow-stream' }, instance: null, servedStatement: null });

/** A run's calls, as the run's view holds them. */
const RUN_CALLS = [
  { name: 'socrata__get_data', operationType: 'query', args: GET_DATA_ARGS, resultSummary: { rows: 3, columns: 4 } },
  { name: 'present_result', operationType: 'present_result', args: PRESENT_ARGS, presentOutcome: 'accepted' },
];
const runTrace = (result: Json): Json =>
  traceWith({ 'analysis.output_format': JSON.stringify(PLAIN_MAP), 'analysis.output_format_result': JSON.stringify(result) }, true);
const runView = (result: Json): Json => adaptComparison({
  content: 'The complaints were filed at three places.', isComplete: true, isActive: false, queryText: 'Where?', toolsCalled: RUN_CALLS,
  progressGroups: [], progressLog: [], model: 'vendor/model-fixture-1', evidenceTrace: runTrace(result), instance: null,
});

/** The plot's circles and the table's row ids, as rendered. */
function drawn(html: string): { circles: number; rows: string[]; nan: boolean } {
  const tbody = /<tbody>([\s\S]*?)<\/tbody>/.exec(html)?.[1] ?? '';
  return {
    circles: html.split('<circle').length - 1,
    rows: [...tbody.matchAll(/<tr><td[^>]*>([^<]*)<\/td>/g)].map((m) => m[1]),
    nan: html.includes('NaN'),
  };
}

test('requirement 3 (red): pointsOfMap keeps only points with two finite numbers in range', () => {
  for (const [name, coordinates] of BAD_POINTS) {
    const points = mapPart.pointsOfMap(withSecondPoint(THREE_RESULT, coordinates).map);
    assert.deepEqual(points.map((p) => p.id), ['1', '3'], `${name}: ${JSON.stringify(points)}`);
  }
  assert.deepEqual(mapPart.pointsOfMap(THREE_RESULT.map).map((p) => p.id), ['1', '2', '3'], 'premise: the builder\'s three points are kept');
});

for (const [name, coordinates] of BAD_POINTS) {
  test(`requirement 3 (red): the record view of a stored map with one point at ${name} among good ones renders, drawing only the good points`, async () => {
    const model = recordView(await storedWithResult(withSecondPoint(THREE_RESULT, coordinates)));
    let html = '';
    assert.doesNotThrow(() => { html = render(model); }, `${name}: the record view threw`);
    assert.ok(html.includes('>Output format: Map<'), `${name}: no format line`);
    assert.deepEqual(drawn(html), { circles: 2, rows: ['1', '3'], nan: false }, name);
  });

  test(`requirement 3 (red): the run's view of a trace whose map has one point at ${name} among good ones renders, drawing only the good points`, () => {
    const model = runView(withSecondPoint(THREE_RESULT, coordinates));
    assert.ok(model.map, `${name}: premise: the run's view has a map part`);
    let html = '';
    assert.doesNotThrow(() => { html = render(model); }, `${name}: the run's view threw`);
    assert.deepEqual(drawn(html), { circles: 2, rows: ['1', '3'], nan: false }, name);
  });
}

/**
 * The builder's three-point map as each surface renders it, digested. Measured at `bc043e0` by this file. OF-W
 * (website #810) moved the record view's digest from `726ed0b0…` and nothing else: its "Where this question went" row
 * reads "The AI provider (…)" for "The model service (…)" (measured by reverting `WhereItWent.tsx` alone). The
 * owner's ruled texts (OA-1414) then moved both: the answer's author line reads "Answer, written by the AI ({name})"
 * (both surfaces; `run` was `307fd544…`) and the record's summary "Where this question went: the AI provider…"
 * (`record` was `eddcc9ff…`), measured by reverting `view-model.ts`, then `WhereItWent.tsx` too. S4 W4-B (K9 = B, the
 * record's summary in the question box's form) moved `record` alone (it was `b819116c…`); `run` is unchanged. #771's
 * label, "Estimated cost at the listed price", moved `record` alone (it was `59cc567d…`), measured by CI on the head
 * that changed the label and on its base; `run` has no cost row. PINNED TO VERSION 2 (npstorey/civic-ai-tools#399):
 * they were measured under `answer-first` v2, the default then, and are rendered under it.
 */
const BUILDER_RENDER_DIGESTS = {
  record: 'e59bcbec263124d504523583259c5b835cc095bbe237f83f7537bfd987c5f11a',
  run: 'd8fc6ab6b5c9996a2adf6278f59071895e50b7d6b006861157e4bd5ed4c080e5',
};

test('requirement 3 (pin): a record the builder made reads and renders as before on both surfaces', async () => {
  const recordHtml = render(recordView(JSON.parse(await threeStoredText()) as Json), ANSWER_FIRST_V2);
  const runHtml = render(runView(THREE_RESULT), ANSWER_FIRST_V2);
  assert.deepEqual(drawn(recordHtml), { circles: 3, rows: ['1', '2', '3'], nan: false });
  assert.deepEqual(drawn(runHtml), { circles: 3, rows: ['1', '2', '3'], nan: false });
  console.log(`# OF3-FX5 builder render digests: ${JSON.stringify({ record: digest(recordHtml), run: digest(runHtml) })}`);
  assert.deepEqual({ record: digest(recordHtml), run: digest(runHtml) }, BUILDER_RENDER_DIGESTS);
});

// --- Criterion 6: where the check runs, and what a map that fails it renders ----------------------------------------
//
// The check runs where the packager writes the record (`withOutputFormatExtension`, called by `buildEvidencePackage`,
// which the publish route calls), and nowhere a surface reads one: the record page reads the stored extension
// (`mapPartFromRecord`), and the run's view reads its trace through `outputFormatResultOfTrace`, which does not run it.
// So a stored record, or a run's trace, whose map fails the check is read by the same code as a builder map's, and the
// map part draws each point that meets the point condition.

/** Maps the check refuses whose every point meets the point condition. */
const FAILING_MAPS: Array<[string, Json]> = [
  ['a member outside the schema', { ...THREE_RESULT, map: { ...(THREE_RESULT.map as Json), anything: 'a member outside the schema' } }],
  ['a basemap', { ...THREE_RESULT, map: { ...(THREE_RESULT.map as Json), basemap: { type: 'SQUIDMAPS', style: 'light' } } }],
];

test('criterion 6 (pin): the check refuses each failing map, and the publish route refuses it', async () => {
  const { plainMapProblem } = await import('../../lib/output-format/record.ts');
  for (const [name, result] of FAILING_MAPS) {
    assert.notEqual(plainMapProblem(result.map), null, `${name}: premise: the check accepts it`);
    assertRefused(await publish(formatBody(PLAIN_MAP, result), 'on'), 400, MAP_INVALID.code, MAP_INVALID.error, name);
  }
});

for (const [name, result] of FAILING_MAPS) {
  test(`criterion 6 (pin): the record page of a stored record whose map has ${name} shows "Output format: Map" and its outcome, every point drawn`, async () => {
    const pkg = await storedWithResult(result);
    const part = mapPart.mapPartFromRecord(pkg) as { formatLine?: string; outcome?: { kind?: string } } | null;
    assert.equal(part?.formatLine, 'Output format: Map', name);
    assert.equal(part?.outcome?.kind, 'drawn', name);
    const html = render(recordView(pkg));
    assert.ok(html.includes('>Output format: Map<') && html.includes('>3 of 3 rows mapped.<'), `${name}: the format line or the count line is missing`);
    assert.deepEqual(drawn(html), { circles: 3, rows: ['1', '2', '3'], nan: false }, name);
    assert.ok(!html.includes('a member outside the schema'), `${name}: a member the part does not read reached the page`);
  });

  test(`criterion 6 (pin): the run's view of a trace whose map has ${name} reads as a builder map's, every point drawn`, () => {
    const model = runView(result);
    assert.equal((model.map as { outcome?: { kind?: string } } | undefined)?.outcome?.kind, 'drawn', name);
    assert.deepEqual(drawn(render(model)), { circles: 3, rows: ['1', '2', '3'], nan: false }, name);
  });
}

test('instrument: no network address was requested', () => {
  assert.deepEqual(FETCHES, []);
});
