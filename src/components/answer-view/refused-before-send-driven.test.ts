// Website #756 (S6 B4, npstorey/civic-ai-tools#346): a request this site checked and did not send is recorded as
// `refused_before_send`, a kind of its own, by the type of the refusal and never by its words.
//
// THE FIVE REFUSALS. Arguments that do not parse; a portal outside the instance's one portal (`PortalLockedCallError`); a
// pack's call outside its fixed values (`PackFilterRefusedError`); a statement the CKAN server's SQL tool may not send
// (`SqlStatementRefusedError`); a bare name two offered sources share (`AmbiguousToolNameError`). Before this change each
// was recorded `unknown`, the kind of a call its source answered with an error, so a record could not tell the two apart.
//
// WHAT IS DRIVEN. The one tool loop through `/api/compare`'s factory (`compareLoopOptions`), the real MCP client, the real
// trace builder and the real packager, against one loopback server that is Socrata's at `/mcp` and the hosted CKAN server's
// at `/ckan/mcp`, and records every request. The Socrata side reports and lists `fixtures/socrata-tools-at-gr.json`, so a
// pack's base check passes. The model is scripted.
//
// SHAPED TO FAIL.
//   - The five refused calls run alone in their run, so any request the server receives in it is one of theirs.
//   - In the second run they stand beside a JSON-RPC error answer, an `isError` result and an answered call. The JSON-RPC
//     error carries the malformed refusal's own sentence, so a reading by message would take the source's answer for the
//     site's refusal.
//
// The signing key in this file is a fixture's, made from a fixed seed here, and signs nothing outside it.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import * as nodeModule from 'node:module';
import type { AddressInfo } from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as verifyCore from '@typedstandards/verify-core';
import { ed25519, ed25519ph } from '@noble/curves/ed25519.js';
import type { ScriptedToolCall } from '../../lib/model-loop/test-harness.ts';
import type { ToolCallRecord } from '../../lib/model-loop/run-tool-loop.ts';

interface ResolveResult { url: string; format?: string | null; shortCircuit?: boolean }
type NextResolve = (specifier: string, context?: unknown) => ResolveResult;
const { registerHooks } = nodeModule as unknown as {
  registerHooks(hooks: { resolve?: (specifier: string, context: unknown, nextResolve: NextResolve) => ResolveResult }): void;
};

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, '..', '..');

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
    const from = (context as { parentURL?: string }).parentURL;
    if (specifier.startsWith('@/')) {
      const found = firstFile(path.join(SRC, specifier.slice(2)));
      if (found === null) throw new Error(`refused-before-send test hook: cannot resolve ${specifier}`);
      return { url: pathToFileURL(found).href, shortCircuit: true };
    }
    if (specifier.startsWith('.') && from?.startsWith('file:') && fileURLToPath(from).startsWith(SRC)) {
      const found = firstFile(path.resolve(path.dirname(fileURLToPath(from)), specifier));
      if (found !== null) return { url: pathToFileURL(found).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

// --- The server ----------------------------------------------------------------------------------------------------------

const GR = JSON.parse(fs.readFileSync(path.join(SRC, 'lib', 'mcp', 'fixtures', 'socrata-tools-at-gr.json'), 'utf8')) as { serverInfo: { name: string; version: string }; tools: unknown[] };
/** The malformed refusal's own sentence, which the source's JSON-RPC error carries here. */
const MALFORMED_WORDS = 'The tool call arguments could not be parsed.';

interface Seen { path: string; method: string; tool?: string; args?: Record<string, unknown> }
const seen: Seen[] = [];
let sessions = 0;
const server = http.createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = (raw ? JSON.parse(raw) : {}) as { id?: unknown; method?: string; params?: { name?: string; arguments?: Record<string, unknown> } };
  const at = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
  seen.push({ path: at, method: String(body.method), ...(body.method === 'tools/call' ? { tool: body.params?.name, args: body.params?.arguments } : {}) });
  const answer = (status: number, payload: Record<string, unknown>, headers: Record<string, string> = {}) => {
    res.writeHead(status, { 'content-type': 'application/json', ...headers });
    res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id ?? null, ...payload }));
  };
  if (body.id === undefined) { res.writeHead(202); res.end(); return; }
  if (body.method === 'server/discover') { answer(400, { error: { code: -32601, message: 'Method not found' } }); return; }
  if (body.method === 'initialize') {
    sessions += 1;
    answer(200, { result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: at === '/mcp' ? GR.serverInfo : { name: 'ckan-mcp-server', version: 'stand-in' } } }, { 'mcp-session-id': `s-${sessions}` });
    return;
  }
  if (body.method === 'tools/list') { answer(200, { result: { tools: at === '/mcp' ? GR.tools : [] } }); return; }
  const dataset = body.params?.arguments?.dataset_id;
  if (dataset === 'eeee-5555') { answer(200, { error: { code: -32602, message: MALFORMED_WORDS } }); return; }
  if (dataset === 'ffff-6666') { answer(200, { result: { content: [{ type: 'text', text: 'fixture: no such column' }], isError: true } }); return; }
  answer(200, { result: { content: [{ type: 'text', text: JSON.stringify({ data: [{ notice: 'fixture row' }], total_rows: 1 }) }] } });
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
server.unref();
const ORIGIN = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

// --- The configuration ----------------------------------------------------------------------------------------------------

for (const name of [
  'SITE_DEFAULT_PORTAL', 'SITE_PORTAL_LOCKED', 'SOURCE_ROUTING', 'BOSTON_OPENCONTEXT_MCP_URL', 'DATA_COMMONS_API_KEY',
  'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING',
]) delete process.env[name];
process.env.SOCRATA_MCP_URL = `${ORIGIN}/mcp`;
process.env.CKAN_MCP_URL = `${ORIGIN}/ckan/mcp`;
process.env.DATA_COMMONS_MCP_URL = 'http://127.0.0.1:9/mcp';
process.env.OPENROUTER_API_KEY = 'not-a-credential-s6-bc';
const { REFERENCE_IDENTITY_ENV, REFERENCE_SIGNER_IDENTITY } = await import('../../lib/evidence/reference-identity-fixture.ts');
for (const [name, value] of Object.entries(REFERENCE_IDENTITY_ENV)) process.env[name] ??= value;
process.env.PUBLISHER_KEY_ID = 'platform:test-suite-kid';

const { startScriptedModelServer } = await import('../../lib/model-loop/test-harness.ts');
const { runToolLoop } = await import('../../lib/model-loop/run-tool-loop.ts');
const { compareLoopOptions } = await import('../../lib/model-loop/compare-loop.ts');
const { _resetDefaultModelClientForTests, getModelClient } = await import('../../lib/model-client.ts');
const { readMcpEnvFromProcess, routedSourceId } = await import('../../lib/mcp/registry.ts');
const { TraceBuilder, CIVICAITOOLS_TRACE_CONFIG } = await import('../../lib/evidence/trace.ts');
const { buildEvidencePackage } = await import('../../lib/evidence/packager.ts');

const configured = readMcpEnvFromProcess();
const NYC = 'data.cityofnewyork.us';
const QUESTION = 'What did the City Record publish this week?';
const call = (id: string, name: string, args: Record<string, unknown>, rawArguments?: string): ScriptedToolCall => ({ id, name, args, ...(rawArguments ? { rawArguments } : {}) });

// --- One run ----------------------------------------------------------------------------------------------------------------

type Json = Record<string, unknown>;
type Attr = { key: string; value?: { stringValue?: string; boolValue?: boolean; intValue?: number | string } };
type Span = { name: string; attributes?: Attr[] };
interface Run { calls: ToolCallRecord[]; spans: Span[]; trace: Json; seen: Seen[] }

/** One run of `/api/compare`'s loop, every configured source offered: each element of `turns` is one model turn's calls. */
async function run(turns: ScriptedToolCall[][], lockedPortal?: string): Promise<Run> {
  const from = seen.length;
  const model = await startScriptedModelServer([...turns.map((toolCalls) => ({ toolCalls })), { content: 'An answer.' }]);
  process.env.MODEL_API_BASE_URL = model.url;
  _resetDefaultModelClientForTests();
  const builder = new TraceBuilder(CIVICAITOOLS_TRACE_CONFIG);
  builder.startRoot('analysis', {});
  try {
    const calls = (await runToolLoop({
      ...compareLoopOptions({
        client: getModelClient(), endpointModel: 'fake/model', requestSettings: undefined, prompt: QUESTION,
        systemPrompt: 'A fixture system prompt.', configured, ...(lockedPortal ? { lockedPortal } : {}),
      }),
      trace: { builder, parentSpanId: builder.rootSpanId, resolveToolSource: (name: string) => routedSourceId(name, configured) },
    })).toolCalls;
    builder.endRoot({});
    const trace = builder.finalize() as unknown as Json;
    const spans = (trace as unknown as { resourceSpans: Array<{ scopeSpans: Array<{ spans: Span[] }> }> }).resourceSpans[0].scopeSpans[0].spans.filter((s) => s.name === 'mcp_tool_call');
    return { calls, spans, trace, seen: seen.slice(from) };
  } finally {
    await new Promise((resolve) => model.server.close(resolve));
    _resetDefaultModelClientForTests();
  }
}

const packaged = (r: Run, profile?: string) => buildEvidencePackage({
  trace: r.trace, prompt: QUESTION, output: 'An answer.', toolCalls: r.calls as never, model: 'vendor/model-fixture-1',
  tokenUsage: { promptTokens: 10, completionTokens: 5 }, promptVisibility: 'full_text', title: 'City Record', summary: 'City Record.',
  type: 'content/analysis/v1', captureMethod: 'chat-flow-stream', contentProfile: 'datHere', signer: REFERENCE_SIGNER_IDENTITY as never,
  ...(profile ? { producerProfile: profile } : {}),
  extensions: { 'org.civicaitools.notebook': { nbformat: 4, nbformat_minor: 5, cells: [], metadata: {} } },
});

const attr = (span: Span, key: string): unknown => {
  const v = span.attributes?.find((a) => a.key === key)?.value;
  return v === undefined ? undefined : v.stringValue ?? v.boolValue ?? v.intValue;
};

// --- The five refusals --------------------------------------------------------------------------------------------------------

/** Each refusal, by the call that takes it: every one names something no other call of either run names. */
const REFUSED: ScriptedToolCall[] = [
  call('malformed', 'socrata__get_data', {}, '{"type": "query",'),
  call('lock', 'socrata__get_data', { type: 'query', dataset_id: 'bbbb-2222', portal: 'data.cityofchicago.org', query: 'SELECT 1' }),
  call('filter', 'nyc_record__get_data', { type: 'query', dataset_id: 'erm2-nwe9', query: 'SELECT 1' }),
  call('statement', 'ckan__ckan_datastore_search_sql', { server_url: 'https://data.boston.gov', sql: 'DELETE FROM "x"' }),
  call('ambiguous', 'get_data', { type: 'query', dataset_id: 'gggg-7777', query: 'SELECT 1' }),
];
const own = (id: string, dataset: string) => call(id, 'socrata__get_data', { type: 'query', dataset_id: dataset, portal: NYC, query: 'SELECT 1' });
const ANSWERED: ScriptedToolCall[] = [own('envelope', 'eeee-5555'), own('iserror', 'ffff-6666'), own('ok', 'aaaa-1111')];

const ALONE = await run([REFUSED], NYC);
const MIXED = await run([[...REFUSED, ...ANSWERED]], NYC);
const MIXED_PACKAGE = packaged(MIXED);
const EXPECTED: Array<[id: string, kind: string | null]> = [...REFUSED.map((c): [string, string] => [c.id, 'refused_before_send']), ['envelope', 'unknown'], ['iserror', 'unknown'], ['ok', null]];

test('premise: every call of both runs is recorded, one span each, in order', () => {
  assert.equal(ALONE.calls.length, REFUSED.length);
  assert.equal(ALONE.spans.length, REFUSED.length);
  assert.equal(MIXED.calls.length, EXPECTED.length);
  assert.equal(MIXED.spans.length, EXPECTED.length);
});

test('the five refusals alone in their run: the server receives no request of any kind', () => {
  assert.deepEqual(ALONE.seen, []);
  assert.ok(ALONE.calls.every((c) => c.failed === true), 'a refused call is not recorded failed');
});

test('beside an answered call: the server receives the three calls it answered and none of the five', () => {
  assert.deepEqual(MIXED.seen.filter((s) => s.method === 'tools/call').map((s) => [s.path, s.tool, s.args?.dataset_id]), [
    ['/mcp', 'get_data', 'eeee-5555'], ['/mcp', 'get_data', 'ffff-6666'], ['/mcp', 'get_data', 'aaaa-1111'],
  ]);
  assert.deepEqual(MIXED.seen.filter((s) => s.path !== '/mcp'), [], 'the CKAN server received a request for a refused statement');
});

test('each refusal is recorded refused_before_send on its call, its span and the record\'s request; a JSON-RPC error answer and an isError result stay unknown', () => {
  const queries = MIXED_PACKAGE.pkg.queries as unknown as Array<{ failed?: boolean; failureKind?: string }>;
  const observed = EXPECTED.map(([id], i) => ({
    id,
    call: MIXED.calls[i].failed === true ? MIXED.calls[i].failureKind : null,
    span: attr(MIXED.spans[i], 'error') === true ? attr(MIXED.spans[i], 'error.kind') : null,
    query: queries[i].failed === true ? queries[i].failureKind : null,
  }));
  assert.deepEqual(observed, EXPECTED.map(([id, kind]) => ({ id, call: kind, span: kind, query: kind })));
});

test('the record\'s graph marks each refused call failed with that kind, and its sources hold the answered call alone', () => {
  const graph = (MIXED_PACKAGE.pkg.provenance as unknown as { '@graph': Json[] })['@graph'];
  const kinds = graph.filter((node) => String(node['@id']).includes(':tool-call:')).map((node) => (node['civic:failed'] === true ? node['civic:failureKind'] : null));
  assert.deepEqual(kinds, EXPECTED.map(([, kind]) => kind));
  assert.deepEqual((MIXED_PACKAGE.pkg.dataSources as Array<{ datasetId?: string }>).map((d) => d.datasetId), ['aaaa-1111']);
});

test('a record of a run with refused calls builds, signs with a fixture key and verifies at the installed verify-core', async () => {
  const { pkg, hash } = MIXED_PACKAGE;
  const seed = Uint8Array.from(Array.from({ length: 32 }, (_unused, i) => (i * 29 + 11) & 0xff));
  const spki = Buffer.concat([Buffer.from([0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00]), Buffer.from(ed25519.getPublicKey(seed))]).toString('base64');
  const kid = 'platform:test-suite-kid';
  const verify = (stored: unknown) => verifyCore.verifyEvidence(
    {
      package: stored as never, packageHash: hash,
      signature: { signature: Buffer.from(ed25519ph.sign(new TextEncoder().encode(hash), seed)).toString('base64'), publicKey: spki, algorithm: 'Ed25519ph', kid } as never,
      rekorEntryId: null, lifecycle: null,
    },
    {
      registry: { keys: [{ kid, publicKey: spki, status: 'active', activatedAt: '2026-01-01T00:00:00.000Z', deprecatedAt: null, revokedAt: null, signerIdentity: pkg.signer }] } as never,
      fetch: (() => { throw new Error('verify-core touched the network'); }) as never,
    },
  );
  const stored = JSON.parse(JSON.stringify(pkg)) as Json;
  assert.ok(JSON.stringify(stored).includes('"failureKind":"refused_before_send"'), 'premise: the package states the new kind');
  const result = await verify(stored);
  assert.deepEqual([result.hashMatch, result.signatureValid, result.contentHash?.status, result.contentProfile?.status, result.captureMethodVocab?.status], [true, true, 'ok', 'ok', 'ok']);
  // The contrast: the same package with one refusal's kind rewritten does not verify, so the kind is in the signed bytes.
  const altered = JSON.parse(JSON.stringify(stored).replace('"failureKind":"refused_before_send"', '"failureKind":"unknown"')) as Json;
  assert.equal((await verify(altered)).hashMatch, false);
});
