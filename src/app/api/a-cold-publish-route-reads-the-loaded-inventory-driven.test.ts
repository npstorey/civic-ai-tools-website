// S6 B3, the seat's ruling I on leg 3a (npstorey/civic-ai-tools#346): the publish route, loaded cold as the server
// loads it, builds a record over the loaded inventory.
//
// WHAT WAS FOUND. `dispatchRouter()` and `sourceMap()` (`served-sources.ts`) read the loaded router only once the
// inventory module (`inventory.ts`) has been evaluated; before that they read the static router's eight. In a fresh
// process, `buildMcpRegistry(readMcpEnvFromProcess())` routed 13 names with nothing else imported and 195 with the
// inventory module imported first. The routes that run a question import the loader. The publish route
// (`/api/records`, `/api/evidence`) does not, by any chain of imports, and the packager reads the map: the
// `dataSources` registry (`dataSourceRegistry`) and the resolver of a call whose span states no `mcp.source`
// (`appToolSourceResolver`). So the signed `dataSources` of a record depended on which modules the process had
// loaded before the publish: on a function that serves only the publish route, always the eight's.
//
// WHAT IS DRIVEN. This file is its own process (`node --test` runs each file in one), and it imports nothing of the
// app before the publish route. The real `POST` of `src/app/api/evidence/route.ts` and the real packager publish a
// record whose one data call is HealthData.gov's `get_data` (a pack outside the eight) and whose span states no
// `mcp.source`. The seams replaced are `hash-only-record-census-driven.test.ts`'s: `next/headers`, `next-auth`,
// `@/lib/auth`, `@/lib/api-auth`, `@/lib/evidence/unsigned-tier`, `@/lib/evidence/signing` (a sentinel, not a
// signature: no key is made or handled), `@/lib/storage`, `@/lib/db`, `@/lib/evidence/publication`. `fetch` refuses
// every address.
//
// WHAT MAKES IT ABLE TO FAIL. The call is on a pack no other call touches, on a dataset no other call names, and its
// span states no source, so only the map in force can name it. The control publishes the same body after the test
// imports the inventory module itself, which is how the record read before this fix whenever another route had loaded
// first: the two can differ only by what the process had loaded.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as nodeModule from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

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

const STUB_PREFIX = 'file:///s6-b3-cold-publish-stub/';
const STUB_SOURCE: Record<string, string> = {
  'next/headers': `export async function headers() { return new Headers({ 'x-forwarded-for': '203.0.113.72' }); }
    export async function cookies() { return { get() { return undefined; }, getAll() { return []; }, has() { return false; } }; }`,
  'next-auth': `export async function getServerSession() { return null; } export default function NextAuth() { return () => new Response(null, { status: 404 }); }`,
  '@/lib/auth': `export const authOptions = {};`,
  '@/lib/api-auth': `
    export async function resolveRequestUser() { return { userId: 'fixture-account', scopes: ['records:publish'], method: 'bearer' }; }
    export function hasPublishScope() { return true; }`,
  '@/lib/evidence/unsigned-tier': `
    export function evaluateSealCommitGate() { return null; }
    export function evaluateUnsignedRecordPublishGate() { return null; }`,
  '@/lib/evidence/signing': `
    export function getConfiguredKeyId() { return 'fixture-kid'; }
    export function getActiveKeyId() { return 'fixture-kid'; }
    export function getActiveSigner() { return { bindingTier: 'self-asserted', identifier: 'fixture.invalid', displayName: 'Fixture' }; }
    export function signPackage() { return { signature: 'fixture-sentinel-not-a-signature', publicKey: 'fixture-sentinel-not-a-key', algorithm: 'Ed25519ph', kid: 'fixture-kid' }; }
    export async function getRfc3161Timestamp() { return null; }
    export async function publishToRekor() { return null; }
    export function transparencyLogEntryUrl(id) { return 'https://log.invalid/' + id; }`,
  '@/lib/storage': `
    export async function putPackage(hash, pkg) { globalThis.__s6b3cold.stored.push(JSON.stringify(pkg)); return 'https://storage.invalid/evidence-packages/' + hash + '.json'; }
    export async function putCommittedPackage(pkg) { globalThis.__s6b3cold.stored.push(JSON.stringify(pkg)); return 'https://storage.invalid/sealed.json'; }
    export async function findBlob() { return null; }
    export async function putBlob() { return 'https://storage.invalid/blob'; }
    export async function getBlobText() { return null; }`,
  '@/lib/db': `
    const selectChain = { from: () => selectChain, where: () => selectChain, limit: async () => [] };
    export const db = { select() { return selectChain; }, insert() { return { values: async () => {} }; } };`,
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
      throw new Error(`cold publish test hook: cannot resolve ${specifier}`);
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
    return nextLoad(loadUrl, context);
  },
});

const CAPTURED: { stored: string[] } = { stored: [] };
(globalThis as unknown as { __s6b3cold: typeof CAPTURED }).__s6b3cold = CAPTURED;

for (const name of ['SITE_OUTPUT_FORMAT', 'SITE_SEAL_ONLY', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL', 'SOURCE_ROUTING', 'PUBLISHER_SIGNING_KEY', 'EVIDENCE_SIGNING_KEY', 'KV_REST_API_URL', 'KV_REST_API_TOKEN']) {
  delete process.env[name];
}
process.env.SOCRATA_MCP_URL = 'http://127.0.0.1:9/socrata/mcp';
process.env.MODEL_CATALOG = JSON.stringify([
  { id: 'fixture-fast', name: 'Fixture Model', provider: 'Example Provider', supports_tools: true, endpointModel: 'example-fixture-deployment', model: 'vendor/model-fixture-1', default: true, evaluator: 1 },
]);
const { REFERENCE_IDENTITY_ENV } = await import('../../lib/evidence/reference-identity-fixture.ts');
for (const [name, value] of Object.entries(REFERENCE_IDENTITY_ENV)) process.env[name] ??= value;
process.env.PUBLISHER_KEY_ID = 'fixture-kid';
globalThis.fetch = (async () => { throw new TypeError('cold publish test: no network'); }) as typeof fetch;

// --- The route, loaded cold: nothing of the app is imported before it -------------------------------------------------

type Json = Record<string, unknown>;
const evidenceRoute = (await import('./evidence/route.ts')) as unknown as { POST: (request: Request) => Promise<Response> };
const served = await import('../../lib/mcp/served-sources.ts');
const SERVED_AFTER_COLD_LOAD = served.loadedRouterServed();

const PORTAL = 'healthdata.gov';
const DATASET = 'cold-0001';
const ARGS = { type: 'query', dataset_id: DATASET, query: 'SELECT count(*)', portal: PORTAL };
const TRACE_ID = 'c01dc01dc01dc01dc01dc01dc01dc01d';
const ROOT_ID = 'c01dc01dc01d0000';
const START = 1_764_000_000;
const attrs = (entries: Record<string, string>) => Object.entries(entries).map(([key, v]) => ({ key, value: { stringValue: v } }));

const BODY: Json = {
  trace: {
    resourceSpans: [{
      resource: { attributes: [] },
      scopeSpans: [{
        scope: { name: 's6b3-cold', version: '1' },
        spans: [
          { traceId: TRACE_ID, spanId: ROOT_ID, name: 'analysis', kind: 1, startTimeUnixNano: `${START}000000000`, endTimeUnixNano: `${START + 60}000000000`, attributes: [], events: [], status: { code: 1 } },
          {
            traceId: TRACE_ID, spanId: 'c01dc01dc01d0001', parentSpanId: ROOT_ID, name: 'mcp_tool_call', kind: 1,
            startTimeUnixNano: `${START + 1}000000000`, endTimeUnixNano: `${START + 2}000000000`,
            // No `mcp.source`: the call is resolved by its name, through the map in force.
            attributes: attrs({ 'tool.name': 'healthdata_gov__get_data', 'tool.operation_type': 'query', 'tool.arguments': JSON.stringify(ARGS), 'tool.portal_domain': PORTAL, 'tool.dataset_id': DATASET, 'tool.response_hash': 'c'.repeat(64) }),
            events: [], status: { code: 1 },
          },
        ],
      }],
    }],
  },
  prompt: 'How many hospitals reported?',
  output: 'One figure was retrieved.',
  toolCalls: [{ name: 'healthdata_gov__get_data', args: ARGS, resultSummary: { rows: 1, columns: 1 }, duration_ms: 5, operationType: 'query' }],
  model: 'fixture-fast',
  tokenUsage: { promptTokens: 10, completionTokens: 5 },
  promptVisibility: 'full_text',
  captureMethod: 'chat-flow-stream',
  title: 'Cold publish fixture record',
  summary: 'A fixture.',
  visibility: 'public',
};

async function publishedDataSources(): Promise<Array<Json & { sourceId?: string }>> {
  CAPTURED.stored = [];
  const res = await evidenceRoute.POST(new Request('http://localhost/api/records', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(BODY),
  }));
  const json = (await res.json()) as Json;
  assert.equal(res.status, 200, `the publish answered ${res.status} ${JSON.stringify(json).slice(0, 300)}`);
  assert.equal(CAPTURED.stored.length, 1, 'one package stored');
  return (JSON.parse(CAPTURED.stored[0]) as { dataSources?: Array<Json & { sourceId?: string }> }).dataSources ?? [];
}

test('ruling I: the publish route, loaded cold, has the loaded router before its first request', () => {
  assert.equal(SERVED_AFTER_COLD_LOAD, true, 'importing the publish route alone left the static router in force');
});

test('ruling I: a record published by the cold route names a pack outside the eight that its span does not state', async () => {
  const sources = await publishedDataSources();
  const entry = sources.find((source) => source.sourceId === 'healthdata-gov');
  assert.ok(entry, `dataSources names no healthdata-gov entry: ${JSON.stringify(sources)}`);
  assert.equal(entry.datasetId, DATASET, `the entry's dataset: ${JSON.stringify(entry)}`);
});

test('ruling I control: the same publish after the inventory module is loaded names the pack', async () => {
  await import('../../lib/mcp/inventory.ts');
  assert.equal(served.loadedRouterServed(), true, 'premise: the inventory module serves its router');
  const sources = await publishedDataSources();
  assert.ok(sources.some((source) => source.sourceId === 'healthdata-gov'), `dataSources: ${JSON.stringify(sources)}`);
});
