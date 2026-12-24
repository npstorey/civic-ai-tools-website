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
//   - The third run, in loop, refuses a call to one pack and answers a call to another, and the refused call names the
//     answered pack's own portal and dataset: the one shape in which counting the refused call changes the record's
//     "Data sources used" line, which prints a pack only where every sent pack call on its dataset names that one pack.
//   - A record made before this change holds the same call as `unknown`. The third run's record with that one word put back
//     is read by the page and the step list against the lines they print today, written out here.
//   - The last section is website #894's: what the page and the run's own view say of Socrata, enabled and never loaded,
//     whose server a pack's calls go through. Data Commons, enabled too and used by nothing, stands beside it.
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
import ts from 'typescript';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as verifyCore from '@typedstandards/verify-core';
import { ed25519, ed25519ph } from '@noble/curves/ed25519.js';
import type { ScriptedToolCall } from '../../lib/model-loop/test-harness.ts';
import type { ToolCallRecord } from '../../lib/model-loop/run-tool-loop.ts';
import type { ConsentPause, InLoopRouting } from '../../lib/mcp/routing-mode.ts';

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
    if (/^next\/[a-z-]+$/.test(specifier)) return nextResolve(`${specifier}.js`, context);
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
  load(loadUrl, context, nextLoad) {
    if (loadUrl.startsWith('file:') && fileURLToPath(loadUrl).startsWith(SRC) && loadUrl.endsWith('.tsx')) {
      const file = fileURLToPath(loadUrl);
      const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
      return { format: 'module', source: out.outputText, shortCircuit: true };
    }
    return nextLoad(loadUrl, context);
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
const { TraceBuilder, CIVICAITOOLS_TRACE_CONFIG, producerProfileOfRun, runRecordAttributes } = await import('../../lib/evidence/trace.ts');
const { buildEvidencePackage } = await import('../../lib/evidence/packager.ts');
const { createInLoopRouting, directorySet, sourcesShown, DIRECTORY_SET_RULE } = await import('../../lib/mcp/routing-mode.ts');
const { loadedInventory } = await import('../../lib/mcp/inventory.ts');
const { readerSourceName } = await import('../../lib/sources/source-name.ts');
const { whereItWentFromPackage } = await import('../../lib/flows/where-it-went.ts');
const { chooserFromTrace } = await import('../../lib/flows/source-chooser.ts');
const { adaptRecord } = (await import('./adapt-record.ts')) as unknown as { adaptRecord: (input: Json) => Loose };
const { default: WhereItWent } = (await import('@/components/answer-view/WhereItWent')) as unknown as { default: ComponentType<{ model: unknown }> };

const configured = readMcpEnvFromProcess();
const NYC = 'data.cityofnewyork.us';
const QUESTION = 'What did the City Record publish this week?';
const call = (id: string, name: string, args: Record<string, unknown>, rawArguments?: string): ScriptedToolCall => ({ id, name, args, ...(rawArguments ? { rawArguments } : {}) });

// --- One run ----------------------------------------------------------------------------------------------------------------

type Json = Record<string, unknown>;
type Loose = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Attr = { key: string; value?: { stringValue?: string; boolValue?: boolean; intValue?: number | string } };
type Span = { name: string; attributes?: Attr[] };
interface Run { calls: ToolCallRecord[]; spans: Span[]; trace: Json; seen: Seen[] }

/**
 * One run of `/api/compare`'s loop: each element of `turns` is one model turn's calls. Every configured source is offered,
 * or, with `inLoop`, the listed ones, which the model loads.
 */
async function run(turns: ScriptedToolCall[][], { lockedPortal, inLoop }: { lockedPortal?: string; inLoop?: InLoopRouting } = {}): Promise<Run> {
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
        systemPrompt: inLoop ? inLoop.firstSystemPrompt : 'A fixture system prompt.', configured,
        ...(lockedPortal ? { lockedPortal } : {}), ...(inLoop ? { inLoop } : {}),
      }),
      trace: { builder, parentSpanId: builder.rootSpanId, resolveToolSource: inLoop ? inLoop.resolveToolSource : (name: string) => routedSourceId(name, configured) },
    })).toolCalls;
    builder.endRoot(inLoop ? runRecordAttributes({
      assertedDate: inLoop.assertedDate, mcpServers: [{ url: `${ORIGIN}/mcp`, name: 'socrata' }],
      sourcesOffered: sourcesShown(inLoop.sourcesOffered, inLoop), ...inLoop.record(),
    }) : {});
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

const ALONE = await run([REFUSED], { lockedPortal: NYC });
const MIXED = await run([[...REFUSED, ...ANSWERED]], { lockedPortal: NYC });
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

// --- A refused call to one pack beside an answered call to another ----------------------------------------------------------

const CITY_RECORD_ID = 'nyc-record@https://data.cityofnewyork.us/d/dg92-zbpx';
const HEALTH = loadedInventory().admitted.find((entry) => entry.sourceId === 'healthdata-gov')!;
const HEALTH_NAME = readerSourceName({ sourceId: HEALTH.sourceId, displayName: HEALTH.displayName });
const SENTENCE = 'The site that ran this question checked this request and did not send it.';

const states = { 'nyc-record': 'on', 'healthdata-gov': 'on' } as const;
const directory = directorySet(configured, { enforced: true, states });
const TWO_PACKS = await run([
  [call('load-1', 'load_source', { alias: 'nyc_record' }), call('load-2', 'load_source', { alias: 'healthdata_gov' })],
  [
    call('answered', 'nyc_record__get_data', { type: 'query', query: 'SELECT 1' }),
    // Refused: this pack's calls go to its own portal only. It names the other pack's portal and dataset.
    call('refused', 'healthdata_gov__get_data', { type: 'query', portal: NYC, dataset_id: 'dg92-zbpx', query: 'SELECT 2' }),
  ],
], { inLoop: await createInLoopRouting({ configured, directory, searchable: directory, rule: DIRECTORY_SET_RULE, selection: Object.keys(states) }) });
const TWO_PACKS_PROFILE = producerProfileOfRun(TWO_PACKS.trace)!;
const TWO_PACKS_RECORD = JSON.parse(JSON.stringify(packaged(TWO_PACKS, TWO_PACKS_PROFILE).pkg)) as Json;
/** The same record as one made before this change states it: the refused call's kind, everywhere it stands, is `unknown`. */
const STORED_BEFORE = JSON.parse(JSON.stringify(TWO_PACKS_RECORD).replaceAll('refused_before_send', 'unknown')) as Json;

const unescaped = (s: string) => s.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
/** "Where this question went" on the record's page, one line per element. */
const pageOf = (record: Json): string[] =>
  unescaped(renderToStaticMarkup(createElement(WhereItWent, { model: whereItWentFromPackage(record, null) })).replace(/<!-- -->/g, '').replace(/<[^>]*>/g, '\n')).split('\n').map((s) => s.trim()).filter(Boolean);
const viewOf = (record: Json): Loose => adaptRecord({ stored: record, resolution: null, row: { slug: 's6-bc-refused', summary: 'City Record.', contentProfile: 'datHere', captureMethod: 'chat-flow-stream' }, instance: null, servedStatement: null });
const usedOf = (record: Json): string | undefined => (viewOf(record).disclosure.environment as Array<{ label: string; value: string }>).find((item) => item.label === 'Data sources used')?.value;

test('premise: both packs loaded, the server received the answered call alone, and the refused call names its dataset', () => {
  assert.equal(TWO_PACKS_PROFILE, 'ai-assisted-analysis/civicaitools-v2');
  assert.deepEqual(TWO_PACKS.calls.map((c) => [c.name, c.loadOutcome ?? null, c.failed === true]), [
    ['load_source', 'loaded', false], ['load_source', 'loaded', false], ['nyc_record__get_data', null, false], ['healthdata_gov__get_data', null, true],
  ]);
  assert.deepEqual(TWO_PACKS.seen.filter((s) => s.method === 'tools/call').map((s) => s.args?.dataset_id), ['dg92-zbpx']);
  assert.deepEqual([TWO_PACKS.calls[3].args.portal, TWO_PACKS.calls[3].args.dataset_id], [NYC, 'dg92-zbpx']);
  assert.equal(attr(TWO_PACKS.spans[3], 'mcp.pack_id'), HEALTH.id, 'the refused call\'s span names its pack');
});

/** The page without its list of the sources shown and not loaded, which no call here touches. */
const callLinesOf = (record: Json): string[] => pageOf(record).filter((l) => !l.includes(' — Listed by ')).map((l) => l.replace(/127\.0\.0\.1:\d+/, 'SERVER'));
const LISTED_LINE = 'The model chose which sources to load, from those this question could use.';
const TAIL = (l: string) => l.startsWith('Not shown to the AI: ') || l.startsWith('A pack is a source with no server of its own.') || l.startsWith(LISTED_LINE) || l === 'Shown to the AI, not loaded:';
/** The outcome of each data call on the record's step list, in order, and whether it is marked failed. */
const dataSteps = (record: Json) =>
  (viewOf(record).steps.view.steps as Array<{ label: string; calls: Array<{ outcome: string; failed: boolean }> }>)
    .filter((step) => step.label.startsWith('Querying')).flatMap((step) => step.calls.map((c) => ({ outcome: c.outcome.replace(/ The attempt took .*$/, ''), failed: c.failed })));
/** The same calls' outcomes in the record's raw trace card. */
const cardOutcomes = (record: Json) => JSON.stringify(viewOf(record).disclosure);

test('a refused pack call beside an answered call to another pack: the page shows no tool call and no pack clause for it', () => {
  assert.deepEqual(callLinesOf(TWO_PACKS_RECORD).filter((l) => !TAIL(l)), [
    "Where this question went: the AI provider; the AI's searches went to 1 data source.",
    'Loaded: NYC City Record (a pack recorded as', CITY_RECORD_ID, `, using Socrata); ${HEALTH_NAME}.`,
    'The AI provider (openai-compatible, host not recorded)', 'The model: fake/model',
    'NYC City Record: 1 tool call', 'NYC City Record (SERVER)',
    'This site cannot show what each one keeps for this analysis.',
  ]);
});

test('a refused pack call that names another pack\'s dataset does not change "Data sources used": the answered pack, named', () => {
  assert.equal(usedOf(TWO_PACKS_RECORD), `NYC City Record (${NYC})`);
});

test('the record\'s step list states the refusal\'s sentence alone, and so does its trace card', () => {
  assert.deepEqual(dataSteps(TWO_PACKS_RECORD), [{ outcome: dataSteps(STORED_BEFORE)[0].outcome, failed: false }, { outcome: SENTENCE, failed: true }]);
  assert.ok(cardOutcomes(TWO_PACKS_RECORD).includes(`"${SENTENCE}`));
});

// --- A record made before this change ------------------------------------------------------------------------------------------

test('a stored record whose refusal is recorded unknown reads as it did: the page, "Data sources used" and the step list', () => {
  assert.ok(!JSON.stringify(STORED_BEFORE).includes('refused_before_send') && JSON.stringify(STORED_BEFORE).includes('"failureKind":"unknown"'), 'premise');
  assert.deepEqual(callLinesOf(STORED_BEFORE).filter((l) => !TAIL(l)), [
    "Where this question went: the AI provider; the AI's searches went to 2 data sources.",
    'Loaded: NYC City Record (a pack recorded as', CITY_RECORD_ID, `, using Socrata); ${HEALTH_NAME} (a pack recorded as`, HEALTH.id, ', using Socrata).',
    'The AI provider (openai-compatible, host not recorded)', 'The model: fake/model',
    'NYC City Record: 1 tool call', 'NYC City Record (SERVER)',
    `${HEALTH_NAME}: 1 tool call`, `${HEALTH_NAME} (SERVER)`,
    'This site cannot show what each one keeps for this analysis.',
  ]);
  assert.equal(usedOf(STORED_BEFORE), 'Socrata');
  assert.deepEqual(dataSteps(STORED_BEFORE)[1], { outcome: 'This request did not complete. The request could not be completed, so it returned no data.', failed: true });
});

// --- What the page says of the base, enabled and never loaded (website #894) -----------------------------------------------------

const BASE_STATES = { socrata: 'on', 'nyc-record': 'on', 'data-commons': 'on', 'healthdata-gov': 'ask-first' } as const;
/** One in-loop run over those sources, City Record and Data Commons and Socrata On, HealthData.gov Ask first. */
async function baseRun(turns: ScriptedToolCall[][], pause?: ConsentPause): Promise<{ r: Run; record: Json }> {
  const listed = directorySet(configured, { enforced: true, states: BASE_STATES });
  const inLoop = await createInLoopRouting({ configured, directory: listed, searchable: listed, rule: DIRECTORY_SET_RULE, selection: ['socrata', 'nyc-record', 'data-commons'], ...(pause ? { pause } : {}) });
  const r = await run(turns, { inLoop });
  return { r, record: JSON.parse(JSON.stringify(packaged(r, producerProfileOfRun(r.trace)!).pkg)) as Json };
}
const PACK_IS = 'A pack is a source with no server of its own. Its requests go through the server of the source named after “using”, limited to what the pack fixes in advance, such as one dataset.';
const LISTED_FIRST = 'Listed by what chose the first list, with no first step narrowing it.';
const ENABLED = { notUsed: 'Enabled when this question was sent, but not used.', notLoaded: 'Enabled when this question was sent, but not loaded.' };
/** Socrata's and Data Commons' lines, on the record's page and in the run's own view. */
const baseLinesOf = ({ r, record }: { r: Run; record: Json }): string[][] => {
  const model = whereItWentFromPackage(record, null)!;
  const runView = unescaped(renderToStaticMarkup(createElement(WhereItWent, { model: { ...model, chooser: chooserFromTrace(r.trace) } })).replace(/<!-- -->/g, '').replace(/<[^>]*>/g, '\n')).split('\n').map((s) => s.trim());
  return [pageOf(record), runView].map((all) => all.filter((l) => /^(Socrata|Data Commons) — /.test(l)));
};
const inBothViews = (socrata: string): string[][] => {
  const rows = [`Socrata — ${socrata} ${LISTED_FIRST}`, `Data Commons — ${ENABLED.notUsed} ${LISTED_FIRST}`];
  return [rows, rows];
};
const loadCity = (id: string) => call(id, 'load_source', { alias: 'nyc_record' });
const askCity = (id: string, args: Record<string, unknown> = {}) => call(id, 'nyc_record__get_data', { type: 'query', query: 'SELECT 1', ...args });
const toolCallsSent = (r: Run) => r.seen.filter((s) => s.method === 'tools/call').length;

// City Record answers. The reader then turns its whole group off at another member's pause, and the model asks to load City
// Record again: its last load is declined, though its call went through Socrata's server.
const asks: string[] = [];
const TURNED_OFF = await baseRun(
  [[loadCity('load')], [askCity('answered')], [call('load-other', 'load_source', { alias: 'healthdata_gov' })], [loadCity('load-again')]],
  { async ask(sourceId) { asks.push(sourceId); return { decision: 'off-class', held: true, members: ['socrata', 'nyc-record', 'healthdata-gov'] }; } },
);

test('premise: the pack loaded and answered, its group was turned off at one pause, and its second load is declined with the group', () => {
  assert.deepEqual(asks, ['healthdata-gov']);
  assert.deepEqual(TURNED_OFF.r.calls.map((c) => [c.name, c.loadOutcome ?? null, c.failed === true]), [
    ['load_source', 'loaded', false], ['nyc_record__get_data', null, false], ['load_source', 'declined', false], ['load_source', 'declined', false],
  ]);
  assert.equal(toolCallsSent(TURNED_OFF.r), 1);
  const page = pageOf(TURNED_OFF.record);
  assert.ok(page.includes('Loaded: none.') && page.includes('NYC City Record: 1 tool call'), JSON.stringify(page));
});

test('a pack answered, then its group was turned off and its second load declined: the base was enabled, but not loaded, never "not used"', () => {
  assert.deepEqual(baseLinesOf(TURNED_OFF), inBothViews(ENABLED.notLoaded));
});

test('a pack called before it loaded: not offered, nothing sent, and the base keeps "but not used"', async () => {
  const early = await baseRun([[askCity('early')], [loadCity('load')]]);
  assert.deepEqual(early.r.calls.map((c) => [c.name, c.loadOutcome ?? null, c.failureKind ?? null]), [['nyc_record__get_data', null, 'not_offered'], ['load_source', 'loaded', null]]);
  assert.equal(toolCallsSent(early.r), 0);
  assert.deepEqual(baseLinesOf(early), inBothViews(ENABLED.notUsed));
});

// An older v2 record whose base was On and whose only pack call was a refusal, stored `unknown`. THE ONE LINE AN OLDER
// RECORD CHANGES HERE is Socrata's: it read "but not used" until #894. `unknown` was then also the kind of a call the
// source answered with an error, so that record does not say whether its call was sent, and the line now claims neither.
// Every other line, "Data sources used" and the step list read as they did.
const REFUSED_ONLY = await baseRun([[loadCity('load')], [askCity('refused', { dataset_id: 'erm2-nwe9' })]]);
const REFUSED_ONLY_BEFORE = JSON.parse(JSON.stringify(REFUSED_ONLY.record).replaceAll('refused_before_send', 'unknown')) as Json;

test('an older record whose only pack call is a refusal stored unknown: its base\'s line changes, and no other', () => {
  assert.ok(JSON.stringify(REFUSED_ONLY.record).includes('"failureKind":"refused_before_send"') && JSON.stringify(REFUSED_ONLY_BEFORE).includes('"failureKind":"unknown"'), 'premise');
  assert.equal(toolCallsSent(REFUSED_ONLY.r), 0);
  assert.deepEqual(callLinesOf(REFUSED_ONLY_BEFORE).filter((l) => !TAIL(l) && !l.startsWith('Socrata — ')), [
    "Where this question went: the AI provider; the AI's searches went to 1 data source.",
    'Loaded: NYC City Record (a pack recorded as', CITY_RECORD_ID, ', using Socrata).',
    `Data Commons — ${ENABLED.notUsed} ${LISTED_FIRST}`,
    'The AI provider (openai-compatible, host not recorded)', 'The model: fake/model',
    'NYC City Record: 1 tool call', 'NYC City Record (SERVER)',
    'This site cannot show what each one keeps for this analysis.',
  ]);
  // The other sources of the list have no reason to state here: their lines, and the sentences around the list, are those
  // of the record made today. A pack is named by its sent calls, so the sentence that says what a pack is stands here only.
  const rest = (record: Json) => pageOf(record).filter((l) => /^(?!Socrata).* — Listed by /.test(l) || TAIL(l));
  assert.ok(rest(REFUSED_ONLY_BEFORE).filter((l) => l.endsWith(` — ${LISTED_FIRST}`)).length > 90);
  assert.deepEqual(rest(REFUSED_ONLY_BEFORE), [...rest(REFUSED_ONLY.record).filter((l) => l !== PACK_IS), PACK_IS]);
  assert.equal(usedOf(REFUSED_ONLY_BEFORE), '—', 'no call returned data');
  assert.deepEqual(dataSteps(REFUSED_ONLY_BEFORE), [{ outcome: 'This request did not complete. The request could not be completed, so it returned no data.', failed: true }]);
  // Last, so that every line above is read whatever this one says.
  assert.deepEqual(baseLinesOf({ r: REFUSED_ONLY.r, record: REFUSED_ONLY_BEFORE })[0], inBothViews(ENABLED.notLoaded)[0]);
});

test('the same run recorded today: the refusal is stated as not sent, and the base keeps "but not used"', () => {
  assert.deepEqual(baseLinesOf(REFUSED_ONLY), inBothViews(ENABLED.notUsed));
});
