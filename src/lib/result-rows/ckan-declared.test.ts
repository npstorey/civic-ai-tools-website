// CV-S S2 (website #857): the CKAN server's two declared datastore tools, driven through the one loop (`runToolLoop`)
// with the site's own offer of them (`mcpTools`) and the steps' composers. Acceptance S2-2, S2-3 and S2-4, the loop's
// half of S2-6, and S1-4's row line on a declared CKAN result (seat ruling 7828379112). CV-S S2F adds S2F-3 (a citation
// of a call that returned no rows) and S2F-4 (every cell of the server-cut result cited at the default bound).
//
// WHAT IS DRIVEN. The loop, the citing step (`createCiteStep`, `withCiteTool`), the map step (`createPresentStep`,
// `withPresentTool`), the trace builder and the record's cited-values check (`citedValuesOfTrace`). The source is
// `executeToolCall`, which answers as the pinned CKAN server does (`scripts/fixtures/cv-sources/ckan/f40d0f55/`, README
// there): a datastore call carrying `response_format: "json"` gets the capture's JSON text, any other gets the server's
// markdown, its default. Two results are derived from a capture and say so where they are built: the `limit: 0` answer
// (the capture's envelope with no records, which the router's own guidance states the server returns) and a result
// with a column named `row`.
//
// SHAPED TO FAIL. At the base no tool is declared: the site sends what the model passed, the server answers markdown,
// and every reader finds no rows. Each case names the capture whose shape can fail it: the server's cut (154 records of
// a total of 3,000, `_original_count` 3,000), the SQL result (`total: 0`, `resource_id: null`, five records), and the
// 152-record result whose numbered copy passes the bound.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import OpenAI from 'openai';
import type { ChatCompletionTool } from 'openai/resources/chat/completions';
import { runToolLoop, type ToolCallRecord, type ToolLoopOptions } from '../model-loop/run-tool-loop.ts';
import { startScriptedModelServer, type ScriptedReply, type ScriptedToolCall } from '../model-loop/test-harness.ts';
import { createCiteStep, withCiteTool, type RunCiteStep } from '../cited-values/step.ts';
import { CITED_VALUES_ATTRIBUTE, citedValuesOfTrace } from '../cited-values/record.ts';
import { createPresentStep, withPresentTool } from '../output-format/present-step.ts';
import { PLAIN_MAP_FORMAT } from '../output-format/registry.ts';
import { TraceBuilder, CIVICAITOOLS_TRACE_CONFIG } from '../evidence/trace.ts';
import { mcpTools } from '../mcp/tools.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const CAPTURES = path.join(ROOT, 'scripts/fixtures/cv-sources/ckan/f40d0f55');
const captureText = (file: string): string =>
  (JSON.parse(fs.readFileSync(path.join(CAPTURES, file), 'utf8')) as { result: { content: Array<{ type: string; text: string }> } }).result.content
    .filter((item) => item.type === 'text').map((item) => item.text).join('\n');

const SEARCH = 'ckan__ckan_datastore_search';
const SQL = 'ckan__ckan_datastore_search_sql';
const PORTAL = 'https://ckan.portal-s2.example.test';
const RESOURCE = '5a1c0f3e-0000-4c05-8000-000000000311';
const SEARCH_ARGS = { server_url: PORTAL, resource_id: RESOURCE, limit: 5 };
const SQL_ARGS = { server_url: PORTAL, sql: `SELECT * FROM "${RESOURCE}" LIMIT 5` };
const MARKDOWN: Record<string, string> = { [SEARCH]: captureText('search-markdown.json'), [SQL]: captureText('sql-markdown.json') };

/** The site's own offer of the CKAN server's seven tools, as a run is given them. */
const CKAN_TOOLS: ChatCompletionTool[] = mcpTools.filter((t) => t.type === 'function' && t.function.name.startsWith('ckan__'));

type Mode = 'plain' | 'cite' | 'present';
type Attr = { key: string; value?: { stringValue?: string; intValue?: number | string } };
type Spans = { resourceSpans: Array<{ scopeSpans: Array<{ spans: Array<{ name: string; attributes?: Attr[] }> }> }> };
interface Driven {
  calls: ToolCallRecord[];
  content: string;
  /** What `executeToolCall` received, by call. */
  sent: Array<{ name: string; args: Record<string, unknown> }>;
  /** Every tool message of the last request, in order. */
  told: string[];
  requests: Record<string, unknown>[];
  spans: Array<Record<string, unknown>>;
  cite?: RunCiteStep;
}

/** One run: the model's first turn makes `first`, then the turns in `after`. `json` is the text a json call is answered
 *  with, or chooses it by the call's arguments. */
async function drive(mode: Mode, first: ScriptedToolCall[], after: ScriptedReply[], json: string | ((args: Record<string, unknown>) => string), bound?: number): Promise<Driven> {
  const scripted = await startScriptedModelServer([{ toolCalls: first }, ...after]);
  try {
    const builder = new TraceBuilder(CIVICAITOOLS_TRACE_CONFIG);
    builder.startRoot('analysis', {});
    const citeStep = mode === 'cite' ? createCiteStep() : undefined;
    const presentStep = mode === 'present' ? createPresentStep() : undefined;
    const tools = mode === 'cite' ? withCiteTool(CKAN_TOOLS, citeStep) : mode === 'present' ? withPresentTool(CKAN_TOOLS, PLAIN_MAP_FORMAT) : CKAN_TOOLS;
    const sent: Driven['sent'] = [];
    const options: ToolLoopOptions = {
      client: new OpenAI({ baseURL: scripted.url, apiKey: 'fixture' }),
      endpointModel: 'fake/model',
      requestSettings: undefined,
      prompt: 'A question.',
      systemPrompt: 'A system prompt.',
      tools,
      executeToolCall: async (name, args) => {
        sent.push({ name, args: structuredClone(args) });
        return args.response_format !== 'json' ? MARKDOWN[name] : typeof json === 'string' ? json : json(args);
      },
      finalTurn: 'blocking',
      trace: { builder, parentSpanId: builder.rootSpanId, resolveToolSource: () => 'ckan-server' },
      ...(citeStep ? { citeStep } : {}),
      ...(presentStep ? { presentStep } : {}),
      ...(bound === undefined ? {} : { maxToolResultChars: bound }),
    };
    const result = await runToolLoop(options);
    builder.endRoot();
    const last = scripted.requests.at(-1) as { messages: Array<{ role: string; content: string }> };
    const spans = (builder.finalize() as unknown as Spans).resourceSpans[0].scopeSpans[0].spans
      .filter((span) => span.name === 'mcp_tool_call')
      .map((span) => Object.fromEntries((span.attributes ?? []).map((a) => [a.key, a.value?.stringValue ?? a.value?.intValue])));
    return {
      calls: result.toolCalls,
      content: result.content,
      sent,
      told: last.messages.filter((m) => m.role === 'tool').map((m) => m.content),
      requests: scripted.requests,
      spans,
      ...(citeStep ? { cite: citeStep } : {}),
    };
  } finally {
    await new Promise((resolve) => scripted.server.close(resolve));
  }
}

const call = (id: string, name: string, args: Record<string, unknown>): ScriptedToolCall => ({ id, name, args: structuredClone(args) });
const cite = (id: string, ...citations: Array<{ call: number; row: number; column: string }>): ScriptedReply => ({ toolCalls: [call(id, 'cite_values', { citations })] });
const ANSWER: ScriptedReply = { content: 'An answer.' };

// --- S1-4's row line, alone (seat ruling 7828379112) ----------------------------------------------------------------------

test('S1-4 (red): on a declared CKAN result whose numbered copy passes the bound, the model is sent whole rows and the loop\'s row line', async () => {
  const run = await drive('cite', [call('a', SEARCH, { ...SEARCH_ARGS, limit: 152 })], [ANSWER], captureText('near-bound.json'));
  assert.match(run.told[0], /\n\[Truncated: showing \d+ of 152 rows\]$/);
});

// --- S2-2: the argument, set by the site ---------------------------------------------------------------------------------

test('S2-2 (red), G1-7: with the citing step, a datastore call is sent and recorded with response_format json, and the model\'s markdown is replaced', async () => {
  const run = await drive('cite', [call('a', SEARCH, { ...SEARCH_ARGS, response_format: 'markdown' }), call('b', SQL, SQL_ARGS)], [ANSWER], captureText('search-json.json'));
  const expected = [{ ...SEARCH_ARGS, response_format: 'json' }, { ...SQL_ARGS, response_format: 'json' }];
  assert.deepEqual(run.sent.map((s) => s.args), expected, 'sent');
  assert.deepEqual(run.calls.map((c) => c.args), expected, 'recorded');
  assert.deepEqual(run.spans.map((s) => JSON.parse(String(s['tool.arguments']))), expected, 'spanned');
  assert.deepEqual(Object.keys(run.sent[0].args), ['server_url', 'resource_id', 'limit', 'response_format'], 'the model\'s member is replaced in place');
});

test('S2-2 (red): with the map step, a datastore call is sent and recorded with response_format json', async () => {
  const run = await drive('present', [call('a', SEARCH, SEARCH_ARGS)], [ANSWER], captureText('search-json.json'));
  assert.deepEqual(run.sent[0].args, { ...SEARCH_ARGS, response_format: 'json' });
  assert.deepEqual(run.calls[0].args, { ...SEARCH_ARGS, response_format: 'json' });
});

/** Object keys sorted, so the hash does not depend on the order a producer wrote them in. */
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().filter((key) => object[key] !== undefined).map((key) => `${JSON.stringify(key)}:${canonical(object[key])}`).join(',')}}`;
}

test('S2-2 (pin): with neither step, the offer, the arguments sent and every request\'s bytes are the base\'s', async () => {
  const run = await drive('plain', [call('a', SEARCH, SEARCH_ARGS), call('b', SQL, { ...SQL_ARGS, response_format: 'markdown' })], [ANSWER], captureText('search-json.json'));
  assert.deepEqual(run.sent.map((s) => s.args), [SEARCH_ARGS, { ...SQL_ARGS, response_format: 'markdown' }]);
  const sha = createHash('sha256').update(canonical({ requests: run.requests, sent: run.sent }), 'utf8').digest('hex');
  console.log(`# measured: plain CKAN run: ${sha}`);
  // Measured at the base (`ec2f4ff3`) by this file.
  assert.equal(sha, 'a033ca54565f2355ed8d6e3b38be1c22c20d625f4838cdd873f6ee013f40d5bc');
});

test('S2-2 (listed change, red): with neither step, a datastore call whose model passed json is read as rows: its record states rows and columns', async () => {
  const run = await drive('plain', [call('a', SEARCH, { ...SEARCH_ARGS, response_format: 'json' })], [ANSWER], captureText('search-json.json'));
  assert.deepEqual(run.sent[0].args, { ...SEARCH_ARGS, response_format: 'json' }, 'premise: sent as the model passed it');
  assert.deepEqual(run.calls[0].resultSummary, { rows: 5, columns: 13 });
});

// --- S2-3: the rows delivered, and the record's check -----------------------------------------------------------------------

const SERVER_CUT = captureText('server-cut.json');

test('S2-3 (red): a CKAN call the server cut states the rows delivered (154), never total or _original_count (3,000), and its columns', async () => {
  const parsed = JSON.parse(SERVER_CUT) as { records: unknown[]; total: number; _truncated: boolean; _original_count: number };
  assert.deepEqual([parsed.records.length, parsed.total, parsed._truncated, parsed._original_count], [154, 3000, true, 3000], 'premise: the server\'s cut');
  const run = await drive('cite', [call('a', SEARCH, { ...SEARCH_ARGS, limit: 3000 })], [ANSWER], SERVER_CUT);
  assert.deepEqual(run.calls[0].resultSummary, { rows: 154, columns: 13 });
  assert.equal(Number(run.spans[0]['tool.response_rows']), 154);
});

test('S2-3 (red): the record\'s check binds on a CKAN call: a cited row past the rows delivered is refused', async () => {
  const run = await drive('cite', [call('a', SEARCH, { ...SEARCH_ARGS, limit: 3000 })], [ANSWER], SERVER_CUT);
  const traceCiting = (row: number) => ({
    resourceSpans: [{ scopeSpans: [{ spans: [{ spanId: 'r', attributes: [{ key: CITED_VALUES_ATTRIBUTE, value: { stringValue: JSON.stringify([{ n: 1, value: 1, shown: '1', call: 1, row, column: 'days_open', places: [[0, 1]] }]) } }] }] }] }],
  });
  assert.doesNotThrow(() => citedValuesOfTrace(traceCiting(154), '1', run.calls));
  assert.throws(() => citedValuesOfTrace(traceCiting(155), '1', run.calls), /row is past the call's rows/);
});

// --- S2-4: the edges ------------------------------------------------------------------------------------------------------

test('S2-4 (red), the site\'s cut: the rows past the bound are refused as not shown, and the rows shown are cited', async () => {
  const run = await drive('cite', [call('a', SEARCH, { ...SEARCH_ARGS, limit: 152 })], [cite('b', { call: 1, row: 1, column: 'days_open' }, { call: 1, row: 152, column: 'days_open' }), ANSWER], captureText('near-bound.json'));
  const reply = run.told[1];
  assert.match(reply, /^\[call 2\]\nCitation 1 is 782, read from call 1, row 1, column days_open\./, reply.slice(0, 200));
  assert.match(reply, /did not show you row 152/);
});

test('S2-4 (red), both cuts on one result: the envelope\'s _truncated and _original_count stand beside the site\'s row line, and the record states the rows delivered', async () => {
  const run = await drive('cite', [call('a', SEARCH, { ...SEARCH_ARGS, limit: 3000 })], [ANSWER], SERVER_CUT, 20_000);
  const told = run.told[0];
  const line = /\n\[Truncated: showing (\d+) of 154 rows\]$/.exec(told);
  assert.ok(line, told.slice(-120));
  assert.ok(Number(line[1]) > 0 && Number(line[1]) < 154);
  const body = JSON.parse(told.slice(told.indexOf('\n') + 1, line.index)) as Record<string, unknown>;
  assert.deepEqual(Object.keys(body), ['resource_id', 'fields', 'records', 'total', '_truncated', '_original_count']);
  assert.deepEqual([body.total, body._truncated, body._original_count], [3000, true, 3000]);
  assert.equal((body.records as unknown[]).length, Number(line[1]));
  assert.deepEqual(run.calls[0].resultSummary, { rows: 154, columns: 13 });
});

test('S2-4 (red), a column named row: the site numbers the rows in _row, says so, and a cell of the column row is cited', async () => {
  // Derived from the capture: each record gains a column named `row`, holding text.
  const source = JSON.parse(captureText('search-json.json')) as { records: Array<Record<string, unknown>> };
  source.records = source.records.map((r, k) => ({ row: `r-${k + 1}`, ...r }));
  const run = await drive('cite', [call('a', SEARCH, SEARCH_ARGS)], [cite('b', { call: 1, row: 2, column: 'row' }), { content: 'The second is [cite:1].' }], JSON.stringify(source));
  assert.match(run.told[0], /^\[call 1\]\nThis site numbered the rows of this result in a field named _row, which is not a column of the data\.\n/);
  assert.ok(run.told[0].includes('{"_row":1,"row":"r-1","case_enquiry_id":101005800000'), run.told[0].slice(0, 300));
  assert.equal(run.content, 'The second is r-2.');
});

test('S2-4 (red), a number as text: a CKAN text cell is recorded as returned; D7 writes precinct with a separator (the stated limit, G1-12) and the ZIP code as returned', async () => {
  const run = await drive('cite', [call('a', SEARCH, SEARCH_ARGS)], [
    cite('b', { call: 1, row: 1, column: 'precinct' }, { call: 1, row: 1, column: 'location_zipcode' }, { call: 1, row: 1, column: 'case_enquiry_id' }),
    { content: 'Precinct [cite:1], ZIP [cite:2], case [cite:3].' },
  ], captureText('search-json.json'));
  assert.equal(run.content, 'Precinct 1,811, ZIP 02119, case 101005800000.');
  assert.deepEqual(run.cite!.citedValues().map((v) => [v.column, v.value, v.shown]), [
    ['precinct', '1811', '1,811'],
    ['location_zipcode', '02119', '02119'],
    ['case_enquiry_id', 101005800000, '101005800000'],
  ]);
});

test('S2-4 (red), limit 0: the server\'s envelope with no records states zero rows; the total is never read as a count', async () => {
  // Derived from the capture: `limit: 0` answers the envelope with no records (the router's CKAN guidance: "use 0 to get
  // only column names without data").
  const source = JSON.parse(captureText('search-json.json')) as Record<string, unknown>;
  const empty = JSON.stringify({ ...source, records: [] });
  const run = await drive('cite', [call('a', SEARCH, { ...SEARCH_ARGS, limit: 0 })], [cite('b', { call: 9, row: 1, column: 'days_open' }), ANSWER], empty);
  assert.deepEqual(run.calls[0].resultSummary, { rows: 0, columns: 0 });
  assert.match(run.told[1], /call 1 \(ckan__ckan_datastore_search, [^)]*, 0 rows\)/);
  assert.doesNotMatch(run.told[1], /3,?000/);
});

test('S2-4 (red), the SQL result: total 0 and resource_id null are never read; five rows are counted, and the call is named by its tool in a refusal', async () => {
  const sqlJson = captureText('sql-json.json');
  const parsed = JSON.parse(sqlJson) as { resource_id: unknown; total: number; records: unknown[] };
  assert.deepEqual([parsed.resource_id, parsed.total, parsed.records.length], [null, 0, 5], 'premise: the SQL result\'s envelope');
  const run = await drive('cite', [call('a', SQL, SQL_ARGS)], [cite('b', { call: 9, row: 1, column: 'days_open' }), ANSWER], sqlJson);
  assert.deepEqual(run.calls[0].resultSummary, { rows: 5, columns: 13 });
  assert.match(run.told[1], /Your calls that returned rows: call 1 \(ckan__ckan_datastore_search_sql, the data the AI chose, 5 rows\)\./);
  assert.doesNotMatch(run.told[1], /null|0 rows/);
});

// --- S2F-3 (CV-S S2F, the cold read's F3): a citation of a call that returned no rows ------------------------------------

/** Derived from the capture: `limit: 0` answers the envelope with no records (S2-4's limit-0 case above). */
const NO_RECORDS = JSON.stringify({ ...(JSON.parse(captureText('search-json.json')) as Record<string, unknown>), records: [] });
const NO_ROWS_SENTENCE = (n: number) => `Nothing was cited for call ${n}: it returned no rows, so nothing in it can be cited.`;

test('S2F-3 (red): a citation of the limit-0 call, beside a call that returned rows, gets the no-rows sentence and the calls that returned rows', async () => {
  const run = await drive(
    'cite',
    [call('a', SEARCH, SEARCH_ARGS), call('b', SEARCH, { ...SEARCH_ARGS, limit: 0 })],
    [cite('c', { call: 2, row: 1, column: 'days_open' }), ANSWER],
    (args) => (args.limit === 0 ? NO_RECORDS : captureText('search-json.json')),
  );
  assert.deepEqual(run.calls.slice(0, 2).map((c) => c.resultSummary), [{ rows: 5, columns: 13 }, { rows: 0, columns: 0 }], 'premise: one call returned rows, one none');
  const lines = run.told[2].split('\n');
  assert.equal(lines[0], '[call 3]');
  assert.equal(lines.length, 2, run.told[2]);
  assert.match(lines[1], new RegExp(`^${NO_ROWS_SENTENCE(2).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} Your calls that returned rows: call 1 \\(ckan__ckan_datastore_search, [^;]*, 5 rows\\)\\.$`), lines[1]);
  assert.doesNotMatch(lines[1], /Its columns are|0 rows|call 2 \(/);
});

test('S2F-3 (red): a citation of the limit-0 call in a run where no call returned rows gets the no-rows sentence alone', async () => {
  const run = await drive('cite', [call('a', SEARCH, { ...SEARCH_ARGS, limit: 0 })], [cite('b', { call: 1, row: 1, column: 'days_open' }), ANSWER], NO_RECORDS);
  assert.deepEqual(run.calls[0].resultSummary, { rows: 0, columns: 0 }, 'premise: the call returned no rows');
  assert.equal(run.told[1], `[call 2]\n${NO_ROWS_SENTENCE(1)}`);
});

// --- S2F-4 (CV-S S2F, the cold read's F5): a citation across the server's cut, at the default bound ---------------------

test('S2F-4 (pin): every cell of the server-cut result cited at the default bound: rows 1-149 accepted, 150-154 not shown, 155 no such row; the record states 154 x 13', async () => {
  // The cold read's measure (website #857, F5) is the expected value. The site cuts the result again, because numbering
  // the rows adds characters, so the rows the server kept and the rows the model was shown differ.
  const records = (JSON.parse(SERVER_CUT) as { records: Array<Record<string, unknown>> }).records;
  const columns = Object.keys(records[0]);
  assert.deepEqual([records.length, columns.length], [154, 13], 'premise: the capture\'s rows and columns');
  const citations: Array<{ call: number; row: number; column: string }> = [];
  for (let row = 1; row <= records.length + 1; row++) for (const column of columns) citations.push({ call: 1, row, column });
  const run = await drive('cite', [call('a', SEARCH, { ...SEARCH_ARGS, limit: 3000 })], [cite('b', ...citations), ANSWER], SERVER_CUT);
  assert.ok(run.told[0].endsWith('\n[Truncated: showing 149 of 154 rows]'), run.told[0].slice(-120));
  const lines = run.told[1].split('\n');
  assert.equal(lines[0], '[call 2]');
  assert.equal(lines.length - 1, citations.length, 'one line per citation');
  const kinds: Record<string, number> = {};
  citations.forEach((c, i) => {
    const line = lines[i + 1];
    let kind: string;
    const accepted = /^Citation \d+ is (.*), read from call (\d+), row (\d+), column (.*)\. Write \[cite:\d+\]/.exec(line);
    if (accepted) {
      kind = 'accepted';
      assert.deepEqual([Number(accepted[2]), Number(accepted[3]), accepted[4]], [1, c.row, c.column], `line ${i + 1} names another cell: ${line}`);
      assert.deepEqual(JSON.parse(accepted[1]), records[c.row - 1][c.column], `line ${i + 1} is not the source's cell: ${line}`);
    } else if (line === `Nothing was cited for call 1: this site did not show you row ${c.row} of that result, so it cannot be cited. Use the number shown in the row field of a row you were shown, or write that figure without a citation.`) {
      kind = 'row-not-shown';
    } else if (line === `Nothing was cited for call 1: it has no row ${c.row}. Use the number shown in the row field of the row that holds the figure.`) {
      kind = 'no-such-row';
    } else {
      kind = `other: ${line}`;
    }
    const expected = c.row <= 149 ? 'accepted' : c.row <= 154 ? 'row-not-shown' : 'no-such-row';
    assert.equal(kind, expected, `row ${c.row}, column ${c.column}`);
    kinds[kind] = (kinds[kind] ?? 0) + 1;
  });
  assert.deepEqual(kinds, { accepted: 1937, 'row-not-shown': 65, 'no-such-row': 13 });
  assert.deepEqual(run.calls[0].resultSummary, { rows: 154, columns: 13 });
});
