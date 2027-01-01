// A run whose hosted source has stopped sending (website #927): what the model is told, what the record states, what
// "Where this question went" counts, and what the client does not do.
//
// WHAT IS DRIVEN. The one tool loop through `/api/compare`'s factory, the real client, registry, address and lifecycle
// modules, the real trace builder and the real packager. The sandbox is a folder and the bridge's own text runs in it as
// a process (`stopped-source-fixture.ts`), started with the config text the lifecycle wrote, its paths and port put where
// this machine can serve them. The sandbox SDK and the model are scripted, and Socrata's server is a loopback one.
//
// SHAPED TO FAIL.
//   - One refused call and two during the wait are three calls of one source in one run: "Where it went" reads 3 when the
//     wait is not told apart, 1 when it is, and 0 when the refused call is lost too. The run during the wait alone reads
//     1 or 0. An answered Socrata call stands beside them, so an empty section cannot pass for a right one.
//   - Every error of the stand-in child holds one made-up word, searched for in everything that leaves the client.
//   - NYC Charter has no such setting. Its server answers with the refused call's message, and with the mark itself: a client that read
//     either from any source records a call to it as not sent.
//   - Each session has four minutes of its ten left, so a window that is restarted is a counted call.
//   - A bridge that has ended is started again on its own disk, so the exchange made once more meets the wait, or, with
//     the file removed, a refusal: the marked answer comes on the path after a restart and on no other.
//   - Two in-loop runs make the same loads, one call and one answer about a group; only whether the call was sent
//     differs, so a record that counted either call by anything else reads the same in both.
//
// Run with: npm test

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import * as nodeModule from 'node:module';
import type { AddressInfo } from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import type { ScriptedToolCall } from '../../model-loop/test-harness.ts';
import type { ToolCallRecord } from '../../model-loop/run-tool-loop.ts';
import { cleanUp, freePort, newDisk, PHRASE, runBridge, SOURCE_WORD, type Disk, type RunningBridge } from './stopped-source-fixture.ts';

after(cleanUp);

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
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const STUB_URL = 'file:///stopped-source-stub/vercel-sandbox.mjs';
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
    if (specifier === '@vercel/sandbox') return { url: STUB_URL, format: 'module', shortCircuit: true };
    const from = (context as { parentURL?: string }).parentURL;
    if (/^next\/[a-z-]+$/.test(specifier)) return nextResolve(`${specifier}.js`, context);
    if (specifier.startsWith('@/')) {
      const found = firstFile(path.join(SRC, specifier.slice(2)));
      if (found !== null) return { url: pathToFileURL(found).href, shortCircuit: true };
    }
    if (specifier.startsWith('.') && from?.startsWith('file:') && fileURLToPath(from).startsWith(SRC)) {
      const found = firstFile(path.resolve(path.dirname(fileURLToPath(from)), specifier));
      if (found !== null) return { url: pathToFileURL(found).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === STUB_URL) {
      return { format: 'module', shortCircuit: true, source: 'export const Sandbox = { getOrCreate: (p) => globalThis.__stoppedSourceSdk(p) }; export class APIError extends Error {}' };
    }
    if (url.startsWith('file:') && fileURLToPath(url).startsWith(SRC) && url.endsWith('.tsx')) {
      const file = fileURLToPath(url);
      const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
      return { format: 'module', source: out.outputText, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

// --- What this process writes and asks ------------------------------------------------------------------------------------

const logged: string[] = [];
for (const level of ['log', 'warn', 'info', 'error'] as const) console[level] = (...parts: unknown[]) => { logged.push(parts.map(String).join(' ')); };

/** Every request this process makes: the port, and `/health` or the JSON-RPC method. Nothing but loopback is reached. */
const asked: Array<{ port: string; what: string }> = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  if (url.hostname !== '127.0.0.1') throw new TypeError('fetch failed');
  const method = typeof init?.body === 'string' ? (JSON.parse(init.body) as { method?: string }).method : undefined;
  asked.push({ port: url.port, what: url.pathname === '/health' ? 'health' : String(method) });
  return realFetch(input, init);
}) as typeof fetch;

// --- The sandboxes: a folder each, and the bridge the lifecycle wrote ---------------------------------------------------------

interface Box { disk: Disk; config: string; token: string; port: number; starts: number; extends: number; bridge?: RunningBridge }
const boxes = new Map<string, Box>();
/** The one sandbox whose source alias is `alias`. */
const boxOf = (alias: string): Box => [...boxes].find(([name]) => name.includes(`-${alias}__`))![1];
const HOME = '/vercel/civic-source';
(globalThis as unknown as { __stoppedSourceSdk: unknown }).__stoppedSourceSdk = async (params: { name: string; env: Record<string, string>; onCreate?: (h: unknown) => Promise<void> }) => {
  const existing = boxes.get(params.name);
  const box: Box = existing ?? { disk: undefined as unknown as Disk, config: '', token: params.env.SOURCE_BRIDGE_TOKEN, port: await freePort(), starts: 0, extends: 0 };
  boxes.set(params.name, box);
  const handle = {
    domain: () => `http://127.0.0.1:${box.port}`,
    currentSession: () => ({ sessionId: params.name }),
    expiresAt: new Date(Date.now() + 4 * 60_000),
    extendTimeout: async () => { box.extends += 1; },
    writeFiles: async (files: Array<{ path: string; content: string }>) => { box.config = files.find((f) => f.path.endsWith('/bridge-config.json'))?.content ?? box.config; },
    update: async () => {},
    delete: async () => { throw new Error('a sandbox was deleted'); },
    runCommand: async (p: { detached?: boolean }) => {
      if (!p.detached) return { exitCode: 0, stdout: async () => '', stderr: async () => '' };
      box.starts += 1;
      const config = JSON.parse(box.config) as { package: string; version: string };
      // A bridge started again finds the disk it left.
      if (!box.disk) {
        box.disk = newDisk(config.package, config.version);
        box.disk.control(NEXT.control);
      }
      box.bridge = await runBridge(box.disk, JSON.stringify({ ...JSON.parse(box.config.replaceAll(HOME, box.disk.dir)) as object, port: box.port }), box.port, box.token);
      return { logs: async function* () { yield { stream: 'stdout', data: 'BRIDGE_READY {}' }; } };
    },
  };
  if (!existing) await params.onCreate?.(handle);
  return handle;
};
/** What a source's first request meets, when its sandbox is created. */
const NEXT: { control: Parameters<Disk['control']>[0] } = { control: { mode: 'ok' } };

// --- Socrata's server ---------------------------------------------------------------------------------------------------------

const socrata = http.createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = (raw ? JSON.parse(raw) : {}) as { id?: unknown; method?: string };
  const result = body.method === 'server/discover'
    ? { supportedVersions: ['2026-07-28'], capabilities: { tools: {} } }
    : { content: [{ type: 'text', text: JSON.stringify({ data: [{ notice: 'fixture row' }], total_rows: 1 }) }] };
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id ?? null, result }));
});
await new Promise<void>((resolve) => socrata.listen(0, '127.0.0.1', () => resolve()));
socrata.unref();

for (const name of ['BOSTON_OPENCONTEXT_MCP_URL', 'CKAN_MCP_URL', 'DATA_COMMONS_API_KEY', 'SOURCE_ROUTING', 'VERCEL_ENV', 'VERCEL_TARGET_ENV', 'VERCEL_TOKEN', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL', 'MODEL_API_KIND', 'MODEL_API_AUTH', 'NYS_LEGISLATION_HOSTING']) delete process.env[name];
Object.assign(process.env, {
  SOCRATA_MCP_URL: `http://127.0.0.1:${(socrata.address() as AddressInfo).port}/mcp`,
  DATA_COMMONS_MCP_URL: 'http://127.0.0.1:9/mcp',
  NYC_CHECKBOOK_HOSTING: 'sandbox',
  NYC_CHARTER_HOSTING: 'sandbox',
  SOURCE_BRIDGE_SECRET: 'stopped-source-test-secret-not-a-real-one', // gitleaks:allow
  OPENROUTER_API_KEY: 'not-a-credential-stopped-source', // gitleaks:allow
  PUBLISHER_KEY_ID: 'platform:test-suite-kid',
});
const { REFERENCE_IDENTITY_ENV, REFERENCE_SIGNER_IDENTITY } = await import('../../evidence/reference-identity-fixture.ts');
for (const [name, value] of Object.entries(REFERENCE_IDENTITY_ENV)) process.env[name] ??= value;

const { startScriptedModelServer } = await import('../../model-loop/test-harness.ts');
const { runToolLoop } = await import('../../model-loop/run-tool-loop.ts');
const { compareLoopOptions } = await import('../../model-loop/compare-loop.ts');
const { _resetDefaultModelClientForTests, getModelClient } = await import('../../model-client.ts');
const { configuredMcpServers, readMcpEnvFromProcess, routedSourceId } = await import('../registry.ts');
const { TraceBuilder, CIVICAITOOLS_TRACE_CONFIG, runRecordAttributes } = await import('../../evidence/trace.ts');
const { buildEvidencePackage } = await import('../../evidence/packager.ts');
const { describeQueryOutcome } = await import('../../evidence/query-step.ts');
const { whereItWentFromCalls, whereItWentFromPackage } = await import('../../flows/where-it-went.ts');
const { createInLoopRouting, directorySet, DIRECTORY_SET_RULE } = await import('../routing-mode.ts');
const { formatToolResult, SOURCE_REFUSAL_FOR_LLM } = await import('../../streaming.ts');
const { adaptRecord } = (await import('../../../components/answer-view/adapt-record.ts')) as unknown as { adaptRecord: (input: Json) => Loose };

type Json = Record<string, unknown>;
type Loose = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

// --- One run -------------------------------------------------------------------------------------------------------------------

const QUESTION = 'What did the city spend on school construction?';
const configured = readMcpEnvFromProcess();
const OFFERED = ['socrata', 'nyc-charter', 'nyc-checkbook'].map((sourceId) => ({ sourceId, alias: sourceId.replace('-', '_'), reason: 'configured' }));

interface Run { calls: ToolCallRecord[]; told: string[]; messages: string; trace: Json; record: Json; asked: typeof asked; logged: string[] }

/** One run of the loop: each element of `turns` is one model turn's calls. */
async function run(turns: ScriptedToolCall[][]): Promise<Run> {
  const from = { asked: asked.length, logged: logged.length };
  const model = await startScriptedModelServer([...turns.map((toolCalls) => ({ toolCalls })), { content: 'An answer.' }]);
  process.env.MODEL_API_BASE_URL = model.url;
  _resetDefaultModelClientForTests();
  const builder = new TraceBuilder(CIVICAITOOLS_TRACE_CONFIG);
  builder.startRoot('analysis', {});
  try {
    const { toolCalls } = await runToolLoop({
      ...compareLoopOptions({ client: getModelClient(), endpointModel: 'fake/model', requestSettings: undefined, prompt: QUESTION, systemPrompt: 'A fixture system prompt.', configured }),
      trace: { builder, parentSpanId: builder.rootSpanId, resolveToolSource: (name: string) => routedSourceId(name, configured) },
    });
    builder.endRoot(runRecordAttributes({ assertedDate: '2027-01-01', mcpServers: configuredMcpServers(configured), sourcesOffered: OFFERED } as never));
    const trace = builder.finalize() as unknown as Json;
    const { pkg } = buildEvidencePackage({
      trace, prompt: QUESTION, output: 'An answer.', toolCalls: toolCalls as never, model: 'vendor/model-fixture-1', tokenUsage: { promptTokens: 10, completionTokens: 5 },
      promptVisibility: 'full_text', title: 'Spending', summary: 'Spending.', type: 'content/analysis/v1', captureMethod: 'chat-flow-stream', contentProfile: 'datHere', signer: REFERENCE_SIGNER_IDENTITY as never,
      extensions: { 'org.civicaitools.notebook': { nbformat: 4, nbformat_minor: 5, cells: [], metadata: {} } },
    });
    const last = model.requests.at(-1) as { messages: Array<{ role: string; content: string }> };
    return {
      calls: toolCalls, told: last.messages.filter((m) => m.role === 'tool').map((m) => m.content), messages: JSON.stringify(model.requests),
      trace, record: JSON.parse(JSON.stringify(pkg)) as Json, asked: asked.slice(from.asked), logged: logged.slice(from.logged),
    };
  } finally {
    await new Promise((resolve) => model.server.close(resolve));
    _resetDefaultModelClientForTests();
  }
}

/**
 * One in-loop run: NYC Checkbook, On, is loaded and called once; Socrata, Ask first, is then refused with its group by
 * a stand-in pause whose group holds both; NYC Checkbook is loaded again and declined with the group.
 */
async function runInLoop(): Promise<ToolCallRecord[]> {
  const load = (id: string, alias: string) => ({ toolCalls: [{ id, name: 'load_source', args: { alias } }] });
  const model = await startScriptedModelServer([load('first', 'nyc_checkbook'), { toolCalls: [contracts('asked')] }, load('group', 'socrata'), load('again', 'nyc_checkbook'), { content: 'An answer.' }]);
  process.env.MODEL_API_BASE_URL = model.url;
  _resetDefaultModelClientForTests();
  try {
    const directory = directorySet(configured, { enforced: true, states: { 'nyc-checkbook': 'on', socrata: 'ask-first' } });
    const session = await createInLoopRouting({
      configured, directory, searchable: directory, rule: DIRECTORY_SET_RULE, selection: ['nyc-checkbook'],
      pause: { ask: async () => ({ decision: 'off-class', held: true, members: ['socrata', 'nyc-checkbook'] }) },
    });
    const { toolCalls } = await runToolLoop({
      client: getModelClient(), endpointModel: 'fake/model', requestSettings: undefined, prompt: QUESTION,
      systemPrompt: session.firstSystemPrompt, tools: session.firstTools, executeToolCall: session.executeToolCall, loadStep: session.loadStep,
    });
    return toolCalls;
  } finally {
    await new Promise((resolve) => model.server.close(resolve));
    _resetDefaultModelClientForTests();
  }
}

const call = (id: string, name: string, args: Record<string, unknown>): ScriptedToolCall => ({ id, name, args });
const contracts = (id: string) => call(id, 'nyc_checkbook__search_contracts', { fiscal_year: '2025' });
const spending = (id: string) => call(id, 'nyc_checkbook__search_spending', { fiscal_year: '2025' });
const notices = (id: string) => call(id, 'socrata__get_data', { type: 'query', dataset_id: 'dg92-zbpx', portal: 'data.cityofnewyork.us', query: 'SELECT 1' });
const section = (id: string) => call(id, 'nyc_charter__get_section', { citation: '259' });

/** An answer, then an ordinary error and an answer holding the phrase, before the source has refused anything. */
const BEFORE = await run([[contracts('a')]]);
const checkbook = boxOf('nyc_checkbook');
checkbook.disk.control({ mode: 'ok', acts: 'bad_value' });
const BAD_VALUE = await run([[contracts('b')]]);
checkbook.disk.control({ mode: 'ok', acts: 'phrase_in_answer' });
const PHRASE_IN_ANSWER = await run([[contracts('c')]]);
checkbook.disk.control({ mode: 'ok' });
const AFTER_THEM = await run([[contracts('d')]]);
const sentBefore = checkbook.disk.sent();
const counters = () => ({ starts: checkbook.starts, extends: checkbook.extends });
const before = counters();
checkbook.disk.control({ mode: '403' });
/** One refused call, then two during the wait, by two tools, beside an answered Socrata call. */
const REFUSED = await run([[contracts('refused')], [contracts('later-1'), spending('later-2'), notices('answered')]]);
const sentInRefused = checkbook.disk.sent() - sentBefore;
const middle = counters();
/** A question asked while the wait stands. */
const DURING = await run([[contracts('during')], [notices('answered')]]);
const sentInDuring = checkbook.disk.sent() - sentBefore - sentInRefused;
const end = counters();
const stopText = (): string | null => (fs.existsSync(checkbook.disk.stopFile) ? fs.readFileSync(checkbook.disk.stopFile, 'utf8') : null);
const firstStop = stopText();
/** The bridge ends while the wait stands: the exchange made again after its restart is answered with nothing sent. */
await checkbook.bridge!.end();
const RESTARTED = await run([[contracts('restarted')]]);
const afterRestart = { ...counters(), sent: checkbook.disk.sent() - sentBefore - sentInRefused };
/** An in-loop run while the wait stands, and one after it whose bridge had ended too: that one's call is refused. */
const LOOP_UNSENT = await runInLoop();
fs.rmSync(checkbook.disk.stopFile, { force: true });
await checkbook.bridge!.end();
const beforeSent = { ...counters(), sent: checkbook.disk.sent(), logged: logged.length, asked: asked.length };
const LOOP_SENT = await runInLoop();
const afterSent = { ...counters(), sent: checkbook.disk.sent(), logged: logged.length, asked: asked.length };
const secondStop = stopText();
/** NYC Charter, whose server answers with an ordinary error, the refused call's message, and the mark. */
NEXT.control = { mode: 'ok', acts: 'bad_value' };
const CHARTER_BAD_VALUE = await run([[section('e')]]);
boxOf('nyc_charter').disk.control({ mode: 'ok', acts: 'refused_message' });
const CHARTER_MESSAGE = await run([[section('f')]]);
boxOf('nyc_charter').disk.control({ mode: 'ok', acts: 'own_mark' });
const CHARTER_MARK = await run([[section('g')]]);

const NAME = 'NYC Checkbook';
const WORDS = "This data request returned no data. Do not estimate, guess, or fabricate any values to fill the gap. NYC Checkbook is unavailable right now. Do not call NYC Checkbook's tools again for this question. If another data source you have tools for can answer the question, make that request instead. Either way, tell the user in plain language that NYC Checkbook is unavailable right now and that its figures could not be checked, and do not include any raw error text, status codes, server names, or system details.";
const UNAVAILABLE = 'This request did not complete. The data source could not be reached or could not answer, so the request returned no data.';
const NOT_SENT = 'The site that ran this question checked this request and did not send it.';
const kinds = (r: Run) => r.calls.map((c) => (c.failed ? c.failureKind : null));
const queryKinds = (r: Run) => (r.record.queries as Array<{ failed?: boolean; failureKind?: string }>).map((q) => (q.failed ? q.failureKind : null));
const spanKinds = (r: Run) => (r.trace as unknown as { resourceSpans: Array<{ scopeSpans: Array<{ spans: Loose[] }> }> }).resourceSpans[0].scopeSpans[0].spans
  .filter((s) => s.name === 'mcp_tool_call').map((s) => (s.attributes as Loose[]).find((a) => a.key === 'error.kind')?.value.stringValue ?? null);
/** Each numbered answer without the site's own number. */
const words = (told: string) => told.replace(/^\[[^\]]*\]\s*/, '');

test('premise: the source answers until it refuses, and one request reaches it over the four calls of the two runs after that', () => {
  assert.deepEqual([kinds(BEFORE), kinds(AFTER_THEM), sentBefore], [[null], [null], 2]);
  assert.deepEqual([sentInRefused, sentInDuring], [1, 0]);
});

test('the refused call is recorded unavailable and every other refused_before_send: on the calls, the spans and the record', () => {
  for (const read of [kinds, spanKinds, queryKinds]) {
    assert.deepEqual([read(REFUSED), read(DURING)], [['unavailable', 'refused_before_send', 'refused_before_send', null], ['refused_before_send', null]]);
  }
});

test('the model is told the approved words, for the refused call and for a call during the wait', () => {
  assert.deepEqual(REFUSED.told.slice(0, 3).map(words), [WORDS, WORDS, WORDS]);
  assert.equal(words(DURING.told[0]), WORDS);
});

test('the steps show the two sentences, live and on the record', () => {
  const elapsed = / The attempt took .*$/;
  const live = (r: Run) => r.calls.filter((c) => c.failed).map((c) => describeQueryOutcome(c as never).text.replace(elapsed, ''));
  const recorded = (r: Run) => (view(r).steps.view.steps as Array<{ calls: Array<{ outcome: string; failed: boolean }> }>).flatMap((s) => s.calls).filter((c) => c.failed).map((c) => c.outcome.replace(elapsed, ''));
  for (const read of [live, recorded]) {
    assert.deepEqual([read(REFUSED), read(DURING)], [[UNAVAILABLE, NOT_SENT, NOT_SENT], [NOT_SENT]]);
  }
});

const view = (r: Run): Loose => adaptRecord({ stored: r.record, resolution: null, row: { slug: 'stopped-source', summary: 'Spending.', contentProfile: 'datHere', captureMethod: 'chat-flow-stream' }, instance: null, servedStatement: null });

test('"Where it went" counts the one call that was sent, and none when every call came during the wait; "Data sources used" agrees', () => {
  const counted = (model: { reached: Array<{ kind: string; name: string; calls?: number }> } | null) => Object.fromEntries((model?.reached ?? []).filter((row) => row.kind === 'source').map((row) => [row.name, row.calls]));
  const fromCalls = (r: Run) => counted(whereItWentFromCalls({ toolCalls: r.calls as never, resolveSource: (name) => routedSourceId(name, configured), sourcesOffered: OFFERED, model: 'fake/model', service: 'fixture service' }));
  const fromRecord = (r: Run) => counted(whereItWentFromPackage(r.record, null));
  for (const read of [fromCalls, fromRecord]) {
    assert.deepEqual([read(REFUSED), read(DURING), read(BEFORE)], [{ [NAME]: 1, Socrata: 1 }, { Socrata: 1 }, { [NAME]: 1 }]);
  }
  // No call of the source was answered, so the record lists it under neither: an answered call (BEFORE) lists it.
  const used = (r: Run) => (view(r).disclosure.environment as Array<{ label: string; value: string }>).find((item) => item.label === 'Data sources used')?.value;
  assert.deepEqual([used(REFUSED), used(DURING), used(BEFORE)], ['Socrata', 'Socrata', NAME]);
});

test('no word of the source reaches the model, the trace, the record or the log', () => {
  for (const r of [BAD_VALUE, REFUSED, DURING, RESTARTED, CHARTER_BAD_VALUE, CHARTER_MESSAGE, CHARTER_MARK]) {
    for (const [where, text] of Object.entries({ messages: r.messages, trace: JSON.stringify(r.trace), record: JSON.stringify(r.record), log: r.logged.join('\n') })) {
      assert.ok(!text.includes(SOURCE_WORD) && !text.includes(PHRASE) && !text.includes('source-stopped'), `${where} holds the source's words or the mark`);
    }
  }
});

test('an ordinary error of the same source is recorded and worded as today, and an answer holding the phrase is an answer', () => {
  assert.deepEqual([kinds(BAD_VALUE), BAD_VALUE.told.map(words)], [['unknown'], [SOURCE_REFUSAL_FOR_LLM]]);
  assert.equal(kinds(PHRASE_IN_ANSWER)[0], null);
  assert.ok(PHRASE_IN_ANSWER.told[0].includes(PHRASE), 'the answer\'s text was changed');
});

test('another hosted source: its config is the base\'s bytes, and neither the message nor the mark is read from its answers', () => {
  const charter = boxOf('nyc_charter');
  const { package: name, version } = JSON.parse(charter.config) as { package: string; version: string };
  assert.equal(charter.config, `{\n  "package": "${name}",\n  "version": "${version}",\n  "pinDir": "${HOME}/pin",\n  "port": 8080\n}`);
  for (const r of [CHARTER_MESSAGE, CHARTER_MARK]) {
    assert.deepEqual([kinds(r), r.told.map(words)], [['unknown'], [SOURCE_REFUSAL_FOR_LLM]]);
    assert.ok(!r.logged.some((line) => line.startsWith('[hosting:') && / until /.test(line)), 'a wait was logged for a source that has none');
  }
});

test('a marked answer restarts the idle window and nothing else: no retry, no /health, no second bridge', () => {
  const port = String(checkbook.port);
  const to = (r: Run) => r.asked.filter((each) => each.port === port).map((each) => each.what);
  assert.deepEqual([to(REFUSED), to(DURING)], [['tools/call', 'tools/call', 'tools/call'], ['tools/call']]);
  assert.deepEqual([before.starts, middle.starts, end.starts], [1, 1, 1]);
  assert.deepEqual([middle.extends - before.extends, end.extends - middle.extends], [3, 1]);
});

/** The lines that state a wait, with the time `stop` (a file's text) gives it written as TIME. */
function untilLines(lines: string[], stop: string | null): string[] {
  assert.ok(stop !== null, 'no wait was kept, so no line can state one');
  const time = new Date(Date.parse((JSON.parse(stop) as { stoppedAt: string }).stoppedAt) + 24 * 60 * 60_000).toISOString();
  return lines.filter((line) => line.includes(' until ')).map((line) => line.replace(time, 'TIME'));
}
const REFUSED_LINE = '[hosting:nyc-checkbook] the source refused a request; no request is sent to it until TIME';
const UNSENT_LINE = '[hosting:nyc-checkbook] a call was answered without a request to the source; no request is sent to it until TIME';

test('the log says, once per call and in this site\'s words, that the source refused a request or that a call was not sent, and until when', () => {
  assert.deepEqual([untilLines(REFUSED.logged, firstStop), untilLines(DURING.logged, firstStop)], [[REFUSED_LINE, UNSENT_LINE, UNSENT_LINE], [UNSENT_LINE]]);
});

test('a bridge that had ended is started again once, and a marked answer to the exchange made again is logged once, with no third exchange', () => {
  const port = String(checkbook.port);
  const to = (requests: typeof asked) => requests.filter((each) => each.port === port).map((each) => each.what);
  assert.deepEqual([kinds(RESTARTED), afterRestart.sent, to(RESTARTED.asked)], [['refused_before_send'], 0, ['tools/call', 'health', 'tools/call']]);
  assert.deepEqual([kindOf(LOOP_SENT), afterSent.sent - beforeSent.sent, to(asked.slice(beforeSent.asked, afterSent.asked))], ['unavailable', 1, ['tools/call', 'health', 'tools/call']]);
  assert.deepEqual([afterRestart.starts - end.starts, afterSent.starts - beforeSent.starts], [1, 1], 'bridges started');
  assert.deepEqual([untilLines(RESTARTED.logged, firstStop), untilLines(logged.slice(beforeSent.logged, afterSent.logged), secondStop)], [[UNSENT_LINE], [REFUSED_LINE]]);
});

test('that marked answer restarts the idle window once', () => {
  assert.deepEqual([afterRestart.extends - end.extends, afterSent.extends - beforeSent.extends], [1, 1]);
});

const loadsOf = (calls: ToolCallRecord[]) => calls.filter((c) => c.operationType === 'load_source');
const kindOf = (calls: ToolCallRecord[]) => calls.find((c) => c.operationType !== 'load_source')?.failureKind;

test('an in-loop run counts a source as called when its call was sent and refused, and not when the bridge answered it with nothing sent', () => {
  for (const calls of [LOOP_UNSENT, LOOP_SENT]) {
    assert.deepEqual(loadsOf(calls).map((c) => [c.args.alias, c.loadOutcome, c.loadByGroup]), [['nyc_checkbook', 'loaded', undefined], ['socrata', 'declined', undefined], ['nyc_checkbook', 'declined', true]], 'premise: the loads');
  }
  assert.deepEqual([kindOf(LOOP_UNSENT), kindOf(LOOP_SENT)], ['refused_before_send', 'unavailable'], 'premise: the one call of each run');
  const line = (calls: ToolCallRecord[]) => {
    const last = loadsOf(calls)[2];
    return formatToolResult(last.args, undefined, last.name, last.loadOutcome, undefined, last.loadByGroup, last.loadCalledBefore);
  };
  const because = 'for this question, because of your answer about another source in its group';
  assert.deepEqual([line(LOOP_UNSENT), line(LOOP_SENT)], [`The NYC Checkbook source was not used ${because}`, `The NYC Checkbook source was not used again ${because}`]);
});
