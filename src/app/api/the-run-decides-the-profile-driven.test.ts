// S6 B2-5, W5 (npstorey/civic-ai-tools#346; hub ADR-0041): which Producer Profile a published run declares.
//
// THE RULE. A record this site's own runs publish declares `ai-assisted-analysis/civicaitools-v2` when its run was made
// from this release on. The run decides, not the publish date. The run's mark is `listedBy` on the entries of its trace's
// `analysis.sources_offered`: on every entry, v2; on none, v1. The trace carries no other mark of the release that made
// it: its `service.version` and scope version are the harness's constant, the same in every release.
//
// THE TWO LISTS NO RELEASE WRITES. A list with `listedBy` on some entries and not on others, and an empty list (measured
// below), are refused with a 400 before anything is stored or signed, and are labelled neither way. A trace with no such
// attribute is not a run of this release, every one of which writes it: v1, as before.
//
// WHAT IS DRIVEN. The real `/api/compare-stream` handler, in loop, over a loopback model and a loopback MCP server; the
// body the publish dialog posts, through the real `/api/records` handler with the real packager; the stored package read
// back through verify-core's `verifyEvidence`, the real record page and the replay's own reading. The older trace is the
// same run's, its list replaced by the one main wrote before this rule: one entry for every source of the manifest, with
// the reader's state and no `listedBy`.
//
// WHAT MAKES EACH ABLE TO FAIL. The older trace differs from the new one in that one attribute, so a route that decides
// by date, or declares one profile for all, fails one of the two. The mixed list is the new run's with one entry's mark
// taken off, so a route that reads only the first or only the last entry labels it.
//
// No live endpoint, no credential: every key is a placeholder and every address is loopback.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import * as nodeModule from 'node:module';
import type { AddressInfo } from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { ed25519, ed25519ph } from '@noble/curves/ed25519.js';
import { createElement, type ComponentType, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SessionProvider } from 'next-auth/react';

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

/** The two subtypes, spelled out: the assertions must not lean on the constants they test. */
const V1 = 'ai-assisted-analysis/civicaitools-v1';
const V2 = 'ai-assisted-analysis/civicaitools-v2';
const QUESTION = 'How many potholes were reported in 2025?';
const ANSWER = 'One figure was retrieved.';

// --- Module hooks ------------------------------------------------------------------------

interface Globals { stored: string[]; rows: Array<Record<string, unknown>>; reads: unknown[][]; pkg: unknown }
const G: Globals = { stored: [], rows: [], reads: [], pkg: null };
(globalThis as unknown as { __b25w5: Globals }).__b25w5 = G;

const STUB_PREFIX = 'file:///s6-b2-5-profile-stub/';
const STUB_SOURCE: Record<string, string> = {
  'next/headers': `export async function headers() { return new Headers({ host: 'records.example.test', 'x-forwarded-proto': 'https', 'x-forwarded-for': '203.0.113.66' }); }`,
  'next-auth': `export async function getServerSession() { return null; }`,
  '@/lib/auth': `export const authOptions = {};`,
  '@/lib/api-auth': `
    export async function resolveRequestUser() { return { userId: 'fixture-account', scopes: ['records:publish'], method: 'bearer' }; }
    export function hasPublishScope() { return true; }`,
  '@/lib/evidence/unsigned-tier': `
    export function evaluateSealCommitGate() { return null; }
    export function evaluateUnsignedRecordPublishGate() { return null; }`,
  '@/lib/evidence/signing': `
    export function getConfiguredKeyId() { return 'fixture-kid'; }
    export function getActiveSigner() { return { bindingTier: 'self-asserted', identifier: 'fixture.invalid', displayName: 'Fixture' }; }
    export function signPackage() { return null; }
    export async function getRfc3161Timestamp() { return null; }
    export async function publishToRekor() { return null; }`,
  '@/lib/evidence/publication': `export async function emitPublicationPair() { return { publishesNodeId: 'p', locatedAtNodeId: 'l' }; }`,
  '@/lib/evidence/lifecycle': `export async function resolveRecordAttestations() { return { lifecycle: { status: 'active', source: 'legacy-columns', chain: [] }, publishedLayoutNodeId: null }; }`,
  '@/lib/evidence/adversarial-eval': `export async function loadEvaluationViews() { return []; }`,
  '@/lib/evidence/sealed-access': `export async function sessionUserIsCreator() { return true; }`,
  '@/lib/storage': `
    export async function putPackage(hash, pkg) { globalThis.__b25w5.stored.push(JSON.stringify(pkg)); return 'https://storage.invalid/pkg.json'; }
    export async function putCommittedPackage(pkg) { globalThis.__b25w5.stored.push(JSON.stringify(pkg)); return 'https://storage.invalid/sealed.json'; }
    export async function getPackage() { return globalThis.__b25w5.pkg; }`,
  '@/lib/db': `
    const read = { from: () => read, where: () => read, limit: async () => globalThis.__b25w5.reads.shift() ?? [] };
    const write = (row) => {
      globalThis.__b25w5.rows.push(row);
      const chain = { onConflictDoUpdate: () => chain, then: (ok, no) => Promise.resolve([]).then(ok, no), catch: (no) => Promise.resolve([]).catch(no) };
      return chain;
    };
    export const db = { select: () => read, insert: () => ({ values: write }) };`,
};

function firstFile(base: string): string | null {
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch { /* next candidate */ }
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.prototype.hasOwnProperty.call(STUB_SOURCE, specifier)) {
      return { url: `${STUB_PREFIX}${encodeURIComponent(specifier)}.mjs`, format: 'module', shortCircuit: true };
    }
    if (['next/server', 'next/navigation', 'next/link'].includes(specifier)) return nextResolve(`${specifier}.js`, context);
    if (specifier.startsWith('@/')) {
      const found = firstFile(path.join(SRC, specifier.slice(2)));
      if (found === null) throw new Error(`S6 B2-5 W5 test hook: cannot resolve ${specifier}`);
      return { url: pathToFileURL(found).href, shortCircuit: true };
    }
    const parent = (context as { parentURL?: string }).parentURL;
    if (specifier.startsWith('.') && parent?.startsWith('file:') && fileURLToPath(parent).startsWith(SRC)) {
      const found = firstFile(path.resolve(path.dirname(fileURLToPath(parent)), specifier));
      if (found !== null) return { url: pathToFileURL(found).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(loadUrl, context, nextLoad) {
    if (loadUrl.startsWith(STUB_PREFIX)) {
      const key = decodeURIComponent(loadUrl.slice(STUB_PREFIX.length).replace(/\.mjs$/, ''));
      return { format: 'module', source: STUB_SOURCE[key], shortCircuit: true };
    }
    if (loadUrl.startsWith('file:')) {
      const file = fileURLToPath(loadUrl);
      if (file.startsWith(SRC) && /\.tsx?$/.test(file)) {
        const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
          fileName: file,
          compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
        });
        return { format: 'module', source: out.outputText, shortCircuit: true };
      }
      if (file.startsWith(SRC) && file.endsWith('.json')) {
        return { format: 'module', source: `export default ${fs.readFileSync(file, 'utf8')};`, shortCircuit: true };
      }
    }
    return nextLoad(loadUrl, context);
  },
});

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  if (url.hostname !== '127.0.0.1') throw new TypeError('fetch failed');
  return realFetch(input, init);
}) as typeof fetch;

// --- The loopback MCP server and model -------------------------------------------------------

type Json = Record<string, unknown>;

/** Every `tools/call` the loopback server received. */
const MCP_CALLS: Json[] = [];
// The Socrata server's own name and tools at its pinned release, so a pack's base check can match.
const GR = JSON.parse(fs.readFileSync(path.join(SRC, 'lib/mcp/fixtures/socrata-tools-at-gr.json'), 'utf8')) as { serverInfo: Json; tools: unknown[] };

const mcp = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const msg = body ? (JSON.parse(body) as { id?: unknown; method?: string; params?: { arguments?: Json } }) : {};
  if (msg.method === 'tools/call') MCP_CALLS.push({ path: String(req.url), ...msg.params?.arguments });
  if (msg.id === undefined) { res.writeHead(202); res.end(); return; }
  const answer = msg.method === 'initialize'
    ? { result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: GR.serverInfo } }
    : msg.method === 'tools/list'
      ? { result: { tools: GR.tools } }
      : msg.method === 'tools/call'
        ? { result: { content: [{ type: 'text', text: JSON.stringify({ data: [{ count: '512' }], total_rows: 1 }) }] } }
        : { error: { code: -32603, message: 'fixture: no guidance here' } };
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...answer }));
});
await new Promise<void>((resolve) => mcp.listen(0, '127.0.0.1', () => resolve()));
mcp.unref();
const MCP_ORIGIN = `http://127.0.0.1:${(mcp.address() as AddressInfo).port}`;

/**
 * S6 B3 (npstorey/civic-ai-tools#346): the narrowed run at the hundred. The first step names two packs outside the eight
 * and then the directory from its end; the model loads both and searches, calls HealthData.gov, and calls Chicago's pack
 * on a portal outside its own, on a dataset no other call names, which the pack's filter rejects.
 */
const NARROWED_QUESTION = 'How many hospitals reported in 2025?';
const HEALTH_DATASET = 'abcd-1234';
const REJECTED_DATASET = 'wxyz-9876';
/** What the narrowed run's search asks for; set once the directory is known. */
let SEARCH_FOR = '';
const MODEL_REQUESTS: Array<Json & { selection: boolean }> = [];
const callOf = (id: string, name: string, args: Json) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
function narrowedMessage(body: Json): Json | null {
  const messages = (body.messages ?? []) as Array<{ role?: string; content?: unknown }>;
  const system = String(messages.find((m) => m.role === 'system')?.content ?? '');
  const selecting = system.startsWith(SELECTION.SELECTION_INSTRUCTIONS);
  if (!messages.some((m) => m.role === 'user' && String(m.content).includes(NARROWED_QUESTION))) return null;
  MODEL_REQUESTS.push({ ...body, selection: selecting });
  if (selecting) {
    const aliases = [...system.matchAll(/^- ([a-z0-9_]+):/gm)].map((match) => match[1]).reverse();
    return { role: 'assistant', content: ['healthdata_gov', 'data_cityofchicago_org', ...aliases].join('\n') };
  }
  const turns = messages.filter((m) => m.role === 'assistant').length;
  const calls = turns === 0
    ? [callOf('n-1', 'load_source', { alias: 'healthdata_gov' }), callOf('n-2', 'load_source', { alias: 'data_cityofchicago_org' }), callOf('n-3', 'find_source', { query: SEARCH_FOR })]
    : turns === 1
      ? [callOf('n-4', 'healthdata_gov__get_data', { type: 'query', dataset_id: HEALTH_DATASET, limit: 1 }), callOf('n-5', 'data_cityofchicago_org__get_data', { type: 'query', dataset_id: REJECTED_DATASET, portal: 'data.example.org', limit: 1 })]
      : null;
  return calls ? { role: 'assistant', content: null, tool_calls: calls } : { role: 'assistant', content: ANSWER };
}

/** Loads Socrata, calls it once, then answers. The narrowed run's question is answered by `narrowedMessage`. */
const model = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Json;
    const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
    const narrowed = body.stream === true ? null : narrowedMessage(body);
    if (narrowed) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        id: 'chatcmpl-b3', object: 'chat.completion', created: 1, model: 'fake/model',
        choices: [{ index: 0, message: narrowed, finish_reason: narrowed.tool_calls ? 'tool_calls' : 'stop' }], usage,
      }));
      return;
    }
    if (body.stream === true) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const frame = (payload: Json) =>
        `data: ${JSON.stringify({ id: 'chatcmpl-b2-5', object: 'chat.completion.chunk', created: 1, model: 'fake/model', ...payload })}\n\n`;
      res.write(frame({ choices: [{ index: 0, delta: { content: ANSWER }, finish_reason: null }] }));
      res.write(frame({ choices: [], usage }));
      res.end('data: [DONE]\n\n');
      return;
    }
    const turns = ((body.messages ?? []) as Array<{ role?: string }>).filter((m) => m.role === 'assistant').length;
    const call = turns === 0
      ? { id: 'call-load', type: 'function', function: { name: 'load_source', arguments: JSON.stringify({ alias: 'socrata' }) } }
      : turns === 1
        ? { id: 'call-socrata', type: 'function', function: { name: 'socrata__get_data', arguments: JSON.stringify({ type: 'query', dataset_id: 'aaaa-1111', portal: 'data.example.org', limit: 1 }) } }
        : null;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      id: 'chatcmpl-b2-5', object: 'chat.completion', created: 1, model: 'fake/model',
      choices: [{ index: 0, message: { role: 'assistant', content: call ? null : ANSWER, ...(call ? { tool_calls: [call] } : {}) }, finish_reason: call ? 'tool_calls' : 'stop' }],
      usage,
    }));
  });
});
await new Promise<void>((resolve) => model.listen(0, '127.0.0.1', () => resolve()));
model.unref();

// --- Environment, before any app module loads ----------------------------------------------------

for (const name of [
  'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL', 'SITE_SEAL_ONLY', 'MODEL_API_KEY', 'OPENAI_API_KEY', 'MODEL_API_KIND', 'MODEL_API_AUTH',
  'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'EXECUTOR_DRIVER', 'SITE_CITED_VALUES', 'SITE_OUTPUT_FORMAT', 'BOSTON_OPENCONTEXT_MCP_URL',
]) {
  delete process.env[name];
}
process.env.SOURCE_ROUTING = 'in-loop';
process.env.RATE_LIMIT_SECRET = 'fixture';
process.env.SOCRATA_MCP_URL = `${MCP_ORIGIN}/socrata/mcp`;
process.env.DATA_COMMONS_MCP_URL = `${MCP_ORIGIN}/dc/mcp`;
process.env.DATA_COMMONS_API_KEY = 'placeholder';
process.env.CKAN_MCP_URL = `${MCP_ORIGIN}/ckan/mcp`;
process.env.NYC_CHARTER_HOSTING = 'sandbox';
process.env.NYC_CHECKBOOK_HOSTING = 'sandbox';
process.env.NYS_LEGISLATION_HOSTING = 'sandbox';
process.env.NYS_LEGISLATION_API_KEY = 'placeholder';
process.env.OPENROUTER_API_KEY = 'placeholder-model-key-b2-5';
process.env.MODEL_API_BASE_URL = `http://127.0.0.1:${(model.address() as AddressInfo).port}/v1`;
const HAIKU = 'anthropic/claude-haiku-5.5';
const SONNET = 'anthropic/claude-sonnet-5.5';
process.env.MODEL_CATALOG = JSON.stringify([
  { id: HAIKU, name: 'Fixture Haiku', provider: 'Example Provider', supports_tools: true, endpointModel: 'fixture-endpoint-haiku', model: HAIKU, default: true, evaluator: 1 },
  { id: SONNET, name: 'Fixture Sonnet', provider: 'Example Provider', supports_tools: true, endpointModel: 'fixture-endpoint-sonnet', model: SONNET },
]);
const { REFERENCE_IDENTITY_ENV } = await import('../../lib/evidence/reference-identity-fixture.ts');
for (const [name, value] of Object.entries(REFERENCE_IDENTITY_ENV)) process.env[name] ??= value;
process.env.PUBLISHER_KEY_ID = 'fixture-kid';

const { _resetDefaultModelClientForTests } = await import('../../lib/model-client.ts');
_resetDefaultModelClientForTests();
// After the environment: this module reaches the MCP client, which reads the addresses when it loads.
const SELECTION = await import('../../lib/mcp/source-selection.ts');
const { consentCookieForTests } = await import('../../lib/sources/consent-cookie-for-tests.ts');
const { recordSourcesOffered } = await import('../../lib/sources/consent.ts');
const { loadedInventory } = await import('../../lib/mcp/inventory.ts');
const { admitTheEight, admitTheFile } = await import('../../lib/mcp/inventory-test-helpers.ts');
const { readMcpEnvFromProcess } = await import('../../lib/mcp/registry.ts');
const { replayOfferedSet } = await import('../../lib/model-loop/replay-loop.ts');
const { extractRunAttributes } = await import('@typedstandards/civic-typed-harness');
const verifyCore = await import('@typedstandards/verify-core');

// --- The run, once ----------------------------------------------------------------------------------

type Listed = { sourceId: string; alias: string; reason: string; listedBy?: string };
const STATES = { 'data-commons': 'off', 'nyc-record': 'ask-first' } as const;

const compareStreamRoute = await import('./compare-stream/route.ts');
const recordsRoute = (await import('./records/route.ts')) as unknown as { POST: (request: Request) => Promise<Response> };

const response = await compareStreamRoute.POST(new Request('http://localhost/api/compare-stream', {
  method: 'POST', headers: { cookie: consentCookieForTests(STATES) }, body: JSON.stringify({ query: QUESTION, model: HAIKU, mcpOnly: true }),
}) as never);
const streamed = await response.text();
const EVENTS = streamed.split('\n').filter((l) => l.startsWith('data: ')).flatMap((l) => {
  try { return [JSON.parse(l.slice('data: '.length)) as Json]; } catch { return []; }
});
const NEW_TRACE = EVENTS.find((e) => e.type === 'trace')?.data as Json;
const COMPLETE = EVENTS.find((e) => e.type === 'complete' && e.panel === 'withMcp')?.data as Json;
assert.ok(NEW_TRACE && COMPLETE, `premise: the run completed and sent its trace:\n${streamed.slice(0, 800)}`);

const listOf = (trace: unknown) => (extractRunAttributes(trace as never) as { sourcesOffered?: Listed[] }).sourcesOffered;
const NEW_LIST = listOf(NEW_TRACE)!;

/** The run's trace with its list of sources replaced; `undefined` takes the attribute off. */
function traceWith(list: unknown): Json {
  const trace = structuredClone(NEW_TRACE) as { resourceSpans: Array<{ scopeSpans: Array<{ spans: Array<{ parentSpanId?: string; attributes: Array<{ key: string; value: { stringValue?: string } }> }> }> }> };
  const root = trace.resourceSpans[0].scopeSpans[0].spans.find((s) => !s.parentSpanId)!;
  root.attributes = root.attributes.flatMap((a) =>
    a.key !== 'analysis.sources_offered' ? [a] : list === undefined ? [] : [{ key: a.key, value: { stringValue: JSON.stringify(list) } }]);
  return trace as unknown as Json;
}

/** As main wrote it before this rule: every source of the manifest, with the reader's state for it, and no `listedBy`. */
const OLDER_LIST: Listed[] = [
  { sourceId: 'socrata', alias: 'socrata', reason: 'selected' },
  { sourceId: 'data-commons', alias: 'data_commons', reason: 'reader-off' },
  { sourceId: 'boston-opencontext', alias: 'boston_opencontext', reason: 'not-configured' },
  { sourceId: 'nyc-charter', alias: 'nyc_charter', reason: 'selected' },
  { sourceId: 'nyc-checkbook', alias: 'nyc_checkbook', reason: 'selected' },
  { sourceId: 'nyc-record', alias: 'nyc_record', reason: 'not-consented' },
  { sourceId: 'nys-legislation', alias: 'nys_legislation', reason: 'selected' },
  { sourceId: 'ckan-server', alias: 'ckan', reason: 'selected' },
];
const OLDER_TRACE = traceWith(OLDER_LIST);

// --- The publish, as the dialog posts it --------------------------------------------------------------

/** What an executed notebook looks like to the record: one cell of the run's own text. */
const NOTEBOOK = { nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ cell_type: 'markdown', metadata: {}, source: ['# Potholes reported in 2025'] }] };

interface Published { status: number; body: Json; pkg: Json | null; hash: string | null }
async function publish(trace: unknown, contentProfile: 'datHere' | 'default', fields: Json = {}): Promise<Published> {
  G.stored = [];
  G.rows = [];
  const answer = await recordsRoute.POST(new Request('http://localhost/api/records', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      trace, prompt: QUESTION, output: COMPLETE.content, toolCalls: COMPLETE.tools_called ?? [], model: HAIKU,
      tokenUsage: { promptTokens: 10, completionTokens: 5 }, promptVisibility: contentProfile === 'datHere' ? 'full_text' : 'hash_only',
      title: 'Potholes', summary: 'Potholes.', captureMethod: 'chat-flow-stream', contentProfile, visibility: 'public',
      extensions: { 'org.civicaitools.notebook': NOTEBOOK },
      ...fields,
    }),
  }));
  return {
    status: answer.status, body: (await answer.json()) as Json,
    pkg: G.stored[0] ? (JSON.parse(G.stored[0]) as Json) : null,
    hash: (G.rows[0]?.basePackageHash as string | undefined) ?? null,
  };
}

/** verify-core's own reading of the stored package, signed here with a fixture key. */
async function verified({ pkg, hash }: Published) {
  const seed = Uint8Array.from(Array.from({ length: 32 }, (_unused, i) => (i * 23 + 7) & 0xff));
  const spki = Buffer.concat([Buffer.from([0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00]), Buffer.from(ed25519.getPublicKey(seed))]).toString('base64');
  const kid = String((pkg!.metadata as Json).signingKeyId);
  const signature = { signature: Buffer.from(ed25519ph.sign(new TextEncoder().encode(hash!), seed)).toString('base64'), publicKey: spki, algorithm: 'Ed25519ph', kid };
  const registry = { keys: [{ kid, publicKey: spki, status: 'active', activatedAt: '2026-01-01T00:00:00.000Z', deprecatedAt: null, revokedAt: null, signerIdentity: pkg!.signer }] };
  const result = await verifyCore.verifyEvidence(
    { package: pkg as never, packageHash: hash!, signature: signature as never, rekorEntryId: null, lifecycle: null },
    { registry: registry as never, fetch: (() => { throw new Error('verify-core touched the network'); }) as never },
  );
  return [result.hashMatch, result.signatureValid, result.contentHash?.status, result.contentProfile?.status, result.captureMethodVocab?.status];
}
const VERIFIES = [true, true, 'ok', 'ok', 'ok'];

// --- The record page ------------------------------------------------------------------------------------

const { default: EvidencePage } = (await import('../(app)/evidence/[slug]/page.tsx')) as unknown as {
  default: (props: { params: Promise<{ slug: string }> }) => Promise<ReactElement>;
};

async function pageOf(pkg: Json, contentProfile: 'datHere' | 'default'): Promise<string> {
  const slug = 'potholes';
  G.pkg = structuredClone(pkg);
  G.reads = [[{
    id: 'id-1', slug, title: 'Potholes', summary: 'Potholes.', creatorId: 'creator-1', model: HAIKU, promptHash: 'x',
    promptVisibility: contentProfile === 'datHere' ? 'full_text' : 'hash_only', jurisdiction: null, civicContext: null, contentProfile,
    captureMethod: 'chat-flow-stream', verificationStatus: 'unverified', consistencyClassification: null, visibility: 'public', isPublic: true,
    basePackageSignature: 'sig', basePackageHash: 'a'.repeat(64), basePackageStorageKey: 'k', withdrawnAt: null, withdrawnReason: null,
    reinstatedAt: null, reinstatedReason: null, createdAt: new Date('2026-12-23T12:00:00.000Z'),
  }], [{ id: 'creator-1', displayName: 'CREATOR', githubProfileUrl: null, githubId: null }]];
  const element = await EvidencePage({ params: Promise.resolve({ slug }) });
  const Session = SessionProvider as unknown as ComponentType<{ session: null; children?: ReactNode }>;
  return renderToStaticMarkup(createElement(Session, { session: null }, element));
}

/** The page's profile label: the link's text and address. */
function profileLink(html: string): { text: string; href: string } | null {
  const section = html.slice(html.indexOf('>About this package</summary>'));
  const found = /<a\b[^>]*\shref="([^"]*bundle\.json)"[^>]*>([\s\S]*?)<\/a>/.exec(section);
  return found ? { href: found[1], text: found[2].replace(/<[^>]*>|<!-- -->/g, '') } : null;
}
/** What the page's "Where this question went" says of what chose the sources: its first sentence, then each line under it. */
function chooserOf(html: string): string[] {
  const from = html.indexOf('data-part="where-it-went-chooser"');
  assert.ok(from >= 0, 'premise: the page says what chose the sources');
  const part = html.slice(html.indexOf('>', from) + 1, html.indexOf('</div>', from));
  return part.replace(/<!-- -->/g, '').split(/<[^>]*>/).map((s) => s.trim()).filter(Boolean);
}
const bundleOf = (profile: string) => (verifyCore.PRODUCER_PROFILE_SUBTYPES as Record<string, { bundle?: { url: string } }>)[profile]?.bundle?.url;

// --- The premises ------------------------------------------------------------------------------------------

test('premise: the run states the sources it showed, each with listedBy, and the older list is what main wrote for the same reader', () => {
  assert.ok(NEW_LIST.length > 1 && NEW_LIST.every((row) => row.listedBy !== undefined));
  assert.equal(NEW_LIST.find((row) => row.sourceId === 'data-commons'), undefined, 'a turned-off source is not shown');
  const env = readMcpEnvFromProcess();
  const selection = Object.keys(Object.fromEntries(OLDER_LIST.filter((row) => row.reason === 'selected').map((row) => [row.sourceId, 1])));
  // E8 (S6 B3), this check only: the older list is what an earlier release wrote, and that release admitted the eight.
  admitTheEight();
  try {
    const router = loadedInventory().router;
    assert.deepEqual(OLDER_LIST, recordSourcesOffered(router.sourcesOffered(env, selection), STATES));
    assert.deepEqual(OLDER_LIST.map((row) => row.sourceId), router.manifest.map((entry) => entry.sourceId), 'one entry for every source of the manifest');
  } finally {
    admitTheFile();
  }
});

// --- A new run ------------------------------------------------------------------------------------------------

for (const contentProfile of ['datHere', 'default'] as const) {
  test(`a new run (${contentProfile}): its record declares v2 and verifies, and its page names v2 and links v2's bundle`, async () => {
    const published = await publish(NEW_TRACE, contentProfile);
    assert.equal(published.status, 200, JSON.stringify(published.body));
    assert.equal(published.pkg?.producerProfile, V2);
    assert.deepEqual(await verified(published), VERIFIES);
    assert.deepEqual(profileLink(await pageOf(published.pkg!, contentProfile)), { text: 'Civic AI Tools profile, v2', href: bundleOf(V2) });
  });
}

// --- An older trace, published now ----------------------------------------------------------------------------

/**
 * v1's three groups over the older list: the loaded source; none requested and not loaded; and the rest of the sources
 * that were On or Ask first. The Off and the unconfigured ones are in none. Read as v2 the same record has "Shown to the
 * AI, not loaded", with a line for every source but the loaded one, and no "Not requested".
 */
const V1_GROUPS = [
  'Loaded: Socrata.',
  'Requested, not loaded: none.',
  'Not requested: NYC Charter, Laws and Rules; NYC Checkbook; NYC City Record; NYS Open Legislation; CKAN.',
];

// The notebook is not in the name: nothing that writes or shows one reads the record's list of sources or its profile
// (`src/lib/notebook-author`, `src/lib/notebook.ts`, `src/components/notebook`), so it has no v1 reading to assert. The
// test holds only that the record keeps the notebook its run made, as a v2 record does.
for (const contentProfile of ['datHere', 'default'] as const) {
  test(`an older trace (${contentProfile}): its record declares v1 and verifies; page and replay read it as v1's`, async () => {
    const published = await publish(OLDER_TRACE, contentProfile);
    assert.equal(published.status, 200, JSON.stringify(published.body));
    const pkg = published.pkg!;
    assert.equal(pkg.producerProfile, V1);
    assert.deepEqual(await verified(published), VERIFIES);
    const html = await pageOf(pkg, contentProfile);
    assert.deepEqual(profileLink(html), { text: 'Civic AI Tools profile, v1', href: bundleOf(V1) });
    assert.deepEqual(chooserOf(html).slice(1), V1_GROUPS, 'the page\'s words for the sources are v1\'s');
    const extensions = pkg.extensions as Record<string, Json>;
    assert.deepEqual(extensions['org.civicaitools.composition'].sourcesOffered, OLDER_LIST, 'the record keeps the list as its run wrote it');
    assert.deepEqual(extensions['org.civicaitools.notebook'], NOTEBOOK, 'its notebook is the one the run made');
    assert.deepEqual(
      replayOfferedSet(pkg as never, readMcpEnvFromProcess()).sources,
      OLDER_LIST.filter((row) => row.reason === 'selected').map((row) => row.sourceId),
      'a replay is offered the sources that were On',
    );
  });
}

// --- The two lists no release writes ------------------------------------------------------------------------------

const REFUSED = 'The list of sources in this analysis is not well formed, so it was not published.';
const MIXED = NEW_LIST.map((row, i) => (i === 1 ? { sourceId: row.sourceId, alias: row.alias, reason: row.reason } : row));
for (const [label, list] of [['a mixed list', MIXED], ['a mixed list, the mark on its last entry only', OLDER_LIST.map((row, i) => (i === OLDER_LIST.length - 1 ? { ...row, listedBy: 'shortlist' } : row))], ['an empty list', []]] as const) {
  for (const contentProfile of ['datHere', 'default'] as const) {
    test(`${label} (${contentProfile}): refused with a 400, nothing stored, labelled neither way`, async () => {
      const published = await publish(traceWith(list), contentProfile);
      assert.equal(published.status, 400, `the route answered ${published.status}, declaring ${String(published.pkg?.producerProfile)}`);
      assert.deepEqual(published.body, { error: REFUSED, code: 'sources_offered_invalid' });
      assert.equal(published.pkg, null, 'a package was stored');
      assert.equal(G.rows.length, 0, 'a row was written');
    });
  }
}

// --- S6 B3: a narrowed run at the hundred, published ---------------------------------------------------------------
//
// The same routes, at the inventory the app loads (100 admitted). The first list is 25 of the 98 this reader's run can
// choose from, and a search adds to it, so a record that stated the directory, or that marked a found source as the first
// list's, fails. The rejected call is on a pack and a dataset nothing else in the run names, so its entry cannot
// de-duplicate into another's. On Sonnet 5.5 the first step is Haiku 5.5's.

const { renderDiscoverySummaryCell } = await import('../../lib/notebook-author/tool-to-cell.ts');
const NARROWED_STATES = { 'data-commons': 'off' } as const;
const CANDIDATES = loadedInventory().router.manifest.filter((e) => loadedInventory().router.offeredSkillSources(readMcpEnvFromProcess()).includes(e.sourceId) && e.sourceId !== 'data-commons');
const FIRST = (() => {
  const named = ['healthdata_gov', 'data_cityofchicago_org', ...CANDIDATES.map((e) => e.alias).reverse()];
  return new Set([...new Set(named)].slice(0, SELECTION.SELECTION_CAP));
})();
const NOT_FIRST = CANDIDATES.filter((e) => !FIRST.has(e.alias));
/** A search that finds a source the first list does not hold, and leaves at least one out. */
const FOUND = NOT_FIRST.map((e) => {
  const query = e.alias.replace(/_/g, ' ');
  const hits = loadedInventory().router.searchSources({ configured: readMcpEnvFromProcess(), query, space: CANDIDATES.map((c) => c.sourceId) }).map((hit) => hit.sourceId);
  return { query, added: NOT_FIRST.filter((n) => hits.includes(n.sourceId)).map((n) => n.alias) };
}).find(({ added }) => added.length > 0 && added.length < NOT_FIRST.length)!;
SEARCH_FOR = FOUND.query;

const NARROWED_SPAN = 'gen_ai.request.model';
interface Span { name?: string; attributes?: Array<{ key: string; value: { stringValue?: string; boolValue?: boolean } }> }
const spansIn = (trace: Json) => (trace as { resourceSpans: Array<{ scopeSpans: Array<{ spans: Span[] }> }> }).resourceSpans.flatMap((r) => r.scopeSpans.flatMap((s) => s.spans));
const attributeOf = (span: Span | undefined, key: string) => span?.attributes?.find((a) => a.key === key)?.value;

for (const [answering, endpoint] of [[HAIKU, 'fixture-endpoint-haiku'], [SONNET, 'fixture-endpoint-sonnet']] as const) {
  const requestsFrom = MODEL_REQUESTS.length;
  const callsFrom = MCP_CALLS.length;
  const answer = await compareStreamRoute.POST(new Request('http://localhost/api/compare-stream', {
    method: 'POST', headers: { cookie: consentCookieForTests(NARROWED_STATES) }, body: JSON.stringify({ query: NARROWED_QUESTION, model: answering, mcpOnly: true }),
  }) as never);
  const text = await answer.text();
  const events = text.split('\n').filter((l) => l.startsWith('data: ')).flatMap((l) => {
    try { return [JSON.parse(l.slice('data: '.length)) as Json]; } catch { return []; }
  });
  const trace = events.find((e) => e.type === 'trace')?.data as Json;
  const complete = events.find((e) => e.type === 'complete' && e.panel === 'withMcp')?.data as Json;
  assert.ok(trace && complete, `premise: the narrowed run on ${answering} completed:\n${text.slice(0, 800)}`);
  const requests = MODEL_REQUESTS.slice(requestsFrom);
  const calls = MCP_CALLS.slice(callsFrom);
  const toolCalls = complete.tools_called as Array<Json & { name: string }>;

  test(`S6 B3, narrowed at the hundred, ${answering}: the first list is chosen by Haiku 5.5, and the answer is ${answering}'s`, () => {
    assert.deepEqual(requests.filter((r) => r.selection).map((r) => r.model), ['fixture-endpoint-haiku']);
    assert.deepEqual([...new Set(requests.filter((r) => !r.selection).map((r) => r.model))], [endpoint]);
    const step = spansIn(trace).find((s) => attributeOf(s, 'selection.outcome') !== undefined || /selection/.test(s.name ?? ''));
    assert.equal(attributeOf(step, NARROWED_SPAN)?.stringValue, HAIKU, `the selection's span: ${JSON.stringify(step)}`);
  });

  test(`S6 B3, narrowed at the hundred, ${answering}: HealthData.gov's call reached its base with its own portal; Chicago's was rejected before any send`, () => {
    assert.deepEqual(calls.map((c) => [c.path, c.dataset_id, c.portal]), [['/socrata/mcp', HEALTH_DATASET, 'healthdata.gov']], JSON.stringify(toolCalls));
    const rejected = toolCalls.find((c) => c.name === 'data_cityofchicago_org__get_data');
    assert.equal(rejected?.failed, true, JSON.stringify(rejected));
  });

  for (const contentProfile of ['datHere', 'default'] as const) {
    test(`S6 B3, criterion 5, ${answering} (${contentProfile}): the narrowed run's record declares v2, verifies, and marks each source with what listed it`, async () => {
      const published = await publish(trace, contentProfile, { prompt: NARROWED_QUESTION, output: complete.content, toolCalls, model: answering });
      assert.equal(published.status, 200, JSON.stringify(published.body));
      const pkg = published.pkg!;
      assert.equal(pkg.producerProfile, V2);
      assert.deepEqual(await verified(published), VERIFIES);
      const stated = (pkg.extensions as Record<string, { sourcesOffered: Listed[] }>)['org.civicaitools.composition'].sourcesOffered;
      assert.deepEqual(
        stated.map((row) => [row.alias, row.reason, row.listedBy]),
        CANDIDATES.filter((e) => FIRST.has(e.alias) || FOUND.added.includes(e.alias)).map((e) => [e.alias, 'selected', FIRST.has(e.alias) ? 'builder' : 'search']),
      );
      // The rejected call's dataset is named nowhere as a source of the record.
      const sources = JSON.stringify(pkg.dataSources);
      assert.ok(sources.includes(HEALTH_DATASET), sources);
      assert.ok(!sources.includes(REJECTED_DATASET), `the record states the rejected call's dataset as a source: ${sources}`);
      const html = await pageOf(pkg, contentProfile);
      assert.deepEqual(profileLink(html), { text: 'Civic AI Tools profile, v2', href: bundleOf(V2) });
      const said = chooserOf(html);
      assert.ok(said.includes('Loaded: HealthData.gov (U.S. Department of Health and Human Services) (a pack recorded as'), JSON.stringify(said.slice(0, 6)));
      const { id, version } = loadedInventory().reference;
      assert.ok(said.includes(`Not shown to the AI at first: 79 of 104 sources in the source inventory ${id} (version ${version}). The first list of sources was chosen by a first step that narrowed the list to 25 sources at most, before the AI began.`), JSON.stringify(said.slice(-2)));
      const shown = (ending: string) => said.filter((line) => line.endsWith(`Enabled when this question was sent, but not used. ${ending}`)).length;
      const bySearch = 'Listed by a search for sources that the AI asked for.';
      assert.ok(FOUND.added.includes('socrata'), 'premise: the search is what listed Socrata');
      assert.deepEqual(
        [shown('Listed by a first step that narrowed the list.'), shown(bySearch)],
        [SELECTION.SELECTION_CAP - 2, FOUND.added.length - 1], 'a line for each source shown and not loaded, by what listed it, Socrata aside',
      );
      // Website #894: HealthData.gov's answered call went through Socrata's server. Chicago's call was never sent, so it is one source, not two.
      assert.deepEqual(said.filter((line) => line.startsWith('Socrata — ')), [`Socrata — Enabled when this question was sent. Not loaded, but requests to a loaded source went through its server. ${bySearch}`]);
    });
  }

  test(`S6 B3, narrowed at the hundred, ${answering}: the notebook's load note states both packs as loaded`, () => {
    const cell = renderDiscoverySummaryCell(toolCalls as never) as { source?: string | string[] } | null;
    const note = ([] as string[]).concat(cell?.source ?? []).join('');
    assert.match(note, /- `healthdata_gov`: loaded/, note);
    assert.match(note, /- `data_cityofchicago_org`: loaded/, note);
  });
}

// --- What does not change (pins, green at the base) ------------------------------------------------------------------

test('the pin: a trace with no list of sources, and a trace sent as a BlobRef, declare v1, as before', async () => {
  const absent = await publish(traceWith(undefined), 'default');
  assert.deepEqual([absent.status, absent.pkg?.producerProfile], [200, V1]);
  const blob = await publish({ type: 'BlobRef', url: 'https://storage.invalid/trace.json', sha256: 'b'.repeat(64), size: 10, contentType: 'application/json' }, 'default');
  assert.deepEqual([blob.status, blob.pkg?.producerProfile], [200, V1], JSON.stringify(blob.body));
});

test('the pin: a posted producerProfile passes through, whatever the run\'s mark; another capture method declares none', async () => {
  assert.equal((await publish(NEW_TRACE, 'default', { producerProfile: V1 })).pkg?.producerProfile, V1);
  assert.equal((await publish(OLDER_TRACE, 'default', { producerProfile: V2 })).pkg?.producerProfile, V2);
  assert.equal((await publish(NEW_TRACE, 'default', { captureMethod: 'claude-code-jsonl-readback' })).pkg?.producerProfile, undefined);
});
