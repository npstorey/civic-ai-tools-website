// CV-S S1 (website #857): the one row reader (`rows.ts`), driven through each of the eight sites that read a result
// as rows.
//
//   - S1-1: every site reads the same inputs the same way, the record's count (site 1) included.
//   - G1-5 (pin): a list whose elements are not all objects that are not lists gets no row count, where
//     `summarizeToolResult` gave one at the base; and, the same rule at site 2, such a list over the bound is cut by
//     characters, where `truncateToolResult` dropped whole elements at the base.
//   - S1-4: a declared envelope over the bound loses whole rows, keeps its other members, and ends with the loop's
//     "showing N of M rows" line; the rows shown are N. The bound is on the body, and the line follows it.
//   - S1-5: numbered rows are written back at the declared path; every other member is as the source wrote it.
//
// What each site's reading is, in S1-1 (a count of rows, or "not rows"):
//   1. `summarizeToolResult(text)`: its `rows`, or "not rows" when it returns nothing.
//   2. `truncateToolResult(text, text.length - 1)`: M from its "showing N of M rows" line, or "not rows" when it cuts
//      by characters. With a bound one character short, any result with at least one row loses a whole row; a result
//      with no row has nothing to drop and is cut by characters under every reading, so the empty list's reading at
//      this site is "not rows" (today and after), and every other site reads it as 0 rows.
//   3. `rowsShown(text)`: the count, or "not rows" for `undefined`.
//   4. `rawRowsOf(text)`: the rows' count.
//   5. `numberRowsForModel(text)`: the count of rows numbered 1, 2, ... in the field `row`, at the input's path.
//   6. The citing step: `callsWithRows` (read from a `no-such-call` refusal's list) gives the count; `readLocation`
//      refusing `not-rows` or not gives rows or "not rows".
//   7. `rowsOfResult(text)`: the rows' count.
//   8. The map step: `callsWithRows` (read from a refusal's list) gives the count, and `present` on the call itself
//      (`present-step.ts:222`) gives the count from its reply.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import OpenAI from 'openai';
import { rowsShown, runToolLoop, summarizeToolResult, truncateToolResult, type CiteStepContext, type ToolCallRecord } from '../model-loop/run-tool-loop.ts';
import { startScriptedModelServer } from '../model-loop/test-harness.ts';
import { numberRowsForModel, readLocation } from '../cited-values/step.ts';
import { parseRaw, rawRowsOf, RawNumber, stringifyRaw, type RawJson } from '../cited-values/raw-json.ts';
import { rowsOfResult } from '../output-format/plain-map.ts';
import { createPresentStep } from '../output-format/present-step.ts';
import { TraceBuilder, CIVICAITOOLS_TRACE_CONFIG } from '../evidence/trace.ts';
import { serverCutOf, type RowsDeclaration } from './rows.ts';
import { rowsDeclarationFor } from './declarations.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const CAPTURES = path.join(ROOT, 'scripts/fixtures/cv-sources');

/** A capture's result text (`scripts/fixtures/cv-sources/`, README there). */
function captured(relative: string): string {
  const c = JSON.parse(fs.readFileSync(path.join(CAPTURES, relative), 'utf8')) as { result: { content: Array<{ type: string; text: string }> } };
  return c.result.content.filter((item) => item.type === 'text').map((item) => item.text).join('\n');
}

const RECORDS: RowsDeclaration = { rows: ['records'] };
const NOT_ROWS = 'not rows';
type Reading = number | typeof NOT_ROWS;

interface Input {
  name: string;
  text: string;
  declaration?: RowsDeclaration;
  /** Where the rows would be, for reading site 5's output. */
  at: readonly string[];
  /** What every site reads. */
  expected: Reading;
}

const INPUTS: Input[] = [
  { name: 'a bare array', text: '[{"a":1,"b":"x"},{"a":2,"b":"y"},{"a":3}]', at: [], expected: 3 },
  { name: 'a data object', text: '{"data":[{"a":1},{"a":2,"b":"y"}],"total_rows":9}', at: ['data'], expected: 2 },
  { name: 'a records object, declared', text: '{"fields":[{"id":"a"}],"records":[{"a":1},{"a":2},{"a":3},{"a":4}],"total":9}', declaration: RECORDS, at: ['records'], expected: 4 },
  { name: 'a records object, not declared', text: '{"fields":[{"id":"a"}],"records":[{"a":1},{"a":2}],"total":9}', at: ['records'], expected: NOT_ROWS },
  { name: 'a data object, declared records', text: '{"data":[{"a":1},{"a":2}],"total_rows":9}', declaration: RECORDS, at: ['records'], expected: NOT_ROWS },
  { name: 'an object with no rows', text: '{"total":9,"fields":[{"id":"a"}],"notice":"x"}', at: ['data'], expected: NOT_ROWS },
  { name: 'markdown text', text: '| a | b |\n|---|---|\n| 1 | x |\n| 2 | y |', at: [], expected: NOT_ROWS },
  { name: 'a list of non-objects', text: '["a","b",3,null]', at: [], expected: NOT_ROWS },
  { name: 'a list of arrays', text: '[[1,"x"],[2,"y"]]', at: [], expected: NOT_ROWS },
  { name: 'a data object holding arrays', text: '{"data":[[1,"x"],[2,"y"]],"total_rows":2}', at: ['data'], expected: NOT_ROWS },
  { name: 'an empty list', text: '[]', at: [], expected: 0 },
];

const CALL: ToolCallRecord = { name: 'source__get_rows', args: { dataset_id: 'abcd-1234' } };
const countIn = (line: string | undefined): Reading => {
  const n = line === undefined ? undefined : /, (\d+) rows?\)/.exec(line);
  return n ? Number(n[1]) : NOT_ROWS;
};
const citeContext = (input: Input): CiteStepContext => ({
  calls: [CALL],
  results: [input.text],
  shownRows: [typeof input.expected === 'number' ? input.expected : undefined],
  rowsDeclarations: [input.declaration],
});

/** Every site's reading of one input, by name. */
function readings(input: Input): Record<string, Reading> {
  const { text, declaration } = input;
  const cut = truncateToolResult(text, text.length - 1, declaration);
  const byRows = /\n\[Truncated: showing \d+ of (\d+) rows\]$/.exec(cut);
  const numbered = numberRowsForModel(text, declaration).text;
  let site5: Reading = NOT_ROWS;
  try {
    let list: unknown = JSON.parse(numbered);
    for (const name of input.at) list = list !== null && typeof list === 'object' && Object.hasOwn(list, name) ? (list as Record<string, unknown>)[name] : undefined;
    if (Array.isArray(list) && list.every((row, k) => row !== null && typeof row === 'object' && (row as Record<string, unknown>).row === k + 1)) site5 = list.length;
  } catch {
    site5 = NOT_ROWS;
  }
  const cite = citeContext(input);
  const listed = readLocation({ call: 2, row: 1, column: 'a' }, cite);
  const direct = readLocation({ call: 1, row: 1, column: 'no-such-column' }, cite);
  const present = createPresentStep();
  const mapContext = { calls: [CALL], results: [text], rowsDeclarations: [declaration] };
  const mapListed = present.present({ result: 2, label: 'a' }, mapContext).text;
  const mapDirect = present.present({ result: 1, label: 'no-such-column' }, mapContext).text;
  return {
    '1 summarizeToolResult': summarizeToolResult(text, declaration)?.rows ?? NOT_ROWS,
    '2 truncateToolResult': byRows ? Number(byRows[1]) : NOT_ROWS,
    '3 rowsShown': rowsShown(text, declaration) ?? NOT_ROWS,
    '4 rawRowsOf': rawRowsOf(text, declaration)?.rows.length ?? NOT_ROWS,
    '5 numberRowsForModel': site5,
    '6 callsWithRows (citing)': 'refusal' in listed ? countIn(String(listed.fill.callsWithRows)) : NaN,
    '6 readLocation': 'refusal' in direct && direct.refusal === 'not-rows' ? NOT_ROWS : input.expected,
    '7 rowsOfResult': rowsOfResult(text, declaration)?.length ?? NOT_ROWS,
    '8 callsWithRows (map)': countIn(/Calls that returned rows: (.*)\.$/.exec(mapListed)?.[1]),
    '8 present': /did not return rows this site could read/.test(mapDirect) ? NOT_ROWS : /returned no rows/.test(mapDirect) ? 0 : countIn(/columns (call 1 \([^)]*\))/.exec(mapDirect)?.[1]),
  };
}

test('S1-1: every site reads each input as the one rule does, the record\'s count included', () => {
  const disagreements: string[] = [];
  for (const input of INPUTS) {
    const read = readings(input);
    for (const [site, reading] of Object.entries(read)) {
      // Site 2 can show a count only by dropping a row; a result with none is cut by characters (this file's header).
      const expected = site.startsWith('2 ') && input.expected === 0 ? NOT_ROWS : input.expected;
      if (reading !== expected) disagreements.push(`${input.name}: site ${site} reads ${reading}, the rule ${expected}`);
    }
  }
  assert.deepEqual(disagreements, []);
});

test('S1-1: the record\'s count is the rule\'s, driven through the loop (site 1 at the record and the span)', async () => {
  for (const input of INPUTS.filter((i) => i.declaration === undefined)) {
    const scripted = await startScriptedModelServer([{ toolCalls: [{ id: 'a', name: CALL.name, args: CALL.args }] }, { content: 'An answer.' }]);
    try {
      const builder = new TraceBuilder(CIVICAITOOLS_TRACE_CONFIG);
      builder.startRoot('analysis', {});
      const result = await runToolLoop({
        client: new OpenAI({ baseURL: scripted.url, apiKey: 'fixture' }),
        endpointModel: 'fake/model',
        requestSettings: undefined,
        prompt: 'A question.',
        tools: [{ type: 'function', function: { name: CALL.name, description: 'x', parameters: { type: 'object', properties: {} } } }],
        executeToolCall: async () => input.text,
        finalTurn: 'blocking',
        trace: { builder, parentSpanId: builder.rootSpanId, resolveToolSource: () => 'source' },
      });
      builder.endRoot();
      type Attr = { key: string; value?: { intValue?: number | string } };
      const spans = (builder.finalize() as unknown as { resourceSpans: Array<{ scopeSpans: Array<{ spans: Array<{ name: string; attributes?: Attr[] }> }> }> })
        .resourceSpans[0].scopeSpans[0].spans.filter((s) => s.name === 'mcp_tool_call');
      const spanRows = spans[0].attributes?.find((a) => a.key === 'tool.response_rows')?.value?.intValue;
      assert.equal(result.toolCalls[0].resultSummary?.rows ?? NOT_ROWS, input.expected, `${input.name}: the record's count`);
      assert.equal(spanRows === undefined ? NOT_ROWS : Number(spanRows), input.expected, `${input.name}: the span's tool.response_rows`);
    } finally {
      await new Promise((resolve) => scripted.server.close(resolve));
    }
  }
});

test('G1-5 (pin): a list whose elements are not all objects that are not lists gets no row count', () => {
  // At the base `summarizeToolResult` tested the first element only, and a list passed its object test: each of these
  // got a row count there. The rule's one byte difference in the record and the span.
  for (const text of ['[[1,2],[3,4]]', '{"data":[[1],[2]],"total_rows":2}', '[{"a":1},"x"]', '[{"a":1},[2]]', '{"data":[{"a":1},null]}']) {
    assert.equal(summarizeToolResult(text), undefined, text);
  }
  // Unchanged: a list of objects, and an empty list.
  assert.deepEqual(summarizeToolResult('[{"a":1,"b":2},{"a":3}]'), { rows: 2, columns: 2 });
  assert.deepEqual(summarizeToolResult('{"data":[],"total_rows":0}'), { rows: 0, columns: 0 });
});

test('G1-5 (pin): the same rule at the bound: such a list over the bound is cut by characters, not by whole elements', () => {
  // At the base `truncateToolResult` tested no element and dropped whole elements of any list. The rule's difference
  // in the text the model is sent; the record does not carry it.
  for (const text of ['["aaaaaaaaaa","bbbbbbbbbb","cccccccccc","dddddddddd"]', '{"data":[[1,2],[3,4],[5,6],[7,8]],"total_rows":4}']) {
    assert.equal(truncateToolResult(text, 30), `${text.slice(0, 30)}\n[Truncated: result was ${text.length} characters]`, text);
  }
  // Unchanged: a list of objects loses whole rows.
  assert.equal(truncateToolResult('[{"a":"xxxxxxxx"},{"a":"yyyyyyyy"},{"a":"zzzzzzzz"}]', 40), '[{"a":"xxxxxxxx"},{"a":"yyyyyyyy"}]\n[Truncated: showing 2 of 3 rows]');
});

const LINE = /\n\[Truncated: showing (\d+) of (\d+) rows\]$/;

test('S1-4: a declared envelope over the bound loses whole rows, keeps its other members, and ends with the row line; the bound is on the body', () => {
  // The citing step's path, as the loop runs it (`boundedAnswer`): the rows numbered, then cut to the bound less the
  // call's number line, then counted for the step. Captured CKAN result, 152 records, uncut by the server.
  const text = captured('ckan/f40d0f55/near-bound.json');
  const head = '[call 1]\n';
  const bound = 50_000 - head.length;
  const forModel = numberRowsForModel(text, RECORDS).text;
  assert.ok(text.length <= bound && forModel.length > bound, `premise: the numbered copy passes the bound (${text.length} -> ${forModel.length})`);

  const out = truncateToolResult(forModel, bound, RECORDS);
  const line = LINE.exec(out);
  assert.ok(line, `the copy ends with the loop's row line: ${out.slice(-80)}`);
  const [shown, returned] = [Number(line[1]), Number(line[2])];
  assert.equal(returned, 152);
  assert.ok(shown > 0 && shown < returned, `${shown} of ${returned}`);

  // The bound is on the body; the line follows it and is not counted (G1-3). Measured on this capture: the answer the
  // model is sent passes 50,000 by less than the line's length.
  const body = out.slice(0, line.index);
  assert.ok(body.length <= bound, `the body is within the bound (${body.length} > ${bound})`);
  assert.equal(out, `${body}${line[0]}`);
  assert.ok(head.length + out.length > 50_000 && head.length + body.length <= 50_000, `measured: ${head.length + out.length} characters sent, ${head.length + body.length} of them the body`);
  console.log(`# measured: near-bound: ${forModel.length} characters numbered; ${head.length + out.length} sent, ${head.length + body.length} of them the body; ${shown} of ${returned} rows`);

  // Whole rows, numbered 1..N, at the declared path; every other member as it was, in its order.
  const whole = JSON.parse(forModel) as Record<string, unknown>;
  const kept = JSON.parse(body) as Record<string, unknown>;
  assert.deepEqual(Object.keys(kept), Object.keys(whole));
  for (const name of Object.keys(whole)) if (name !== 'records') assert.deepEqual(kept[name], whole[name], name);
  assert.deepEqual(kept.records, (whole.records as unknown[]).slice(0, shown));

  // The rows shown are N, and the citing step reads them so: row N is cited, row N + 1 is refused as not shown.
  assert.equal(rowsShown(out, RECORDS), shown);
  const context: CiteStepContext = { calls: [CALL], results: [text], shownRows: [shown], rowsDeclarations: [RECORDS] };
  assert.ok('cell' in readLocation({ call: 1, row: shown, column: 'neighborhood' }, context));
  const past = readLocation({ call: 1, row: shown + 1, column: 'neighborhood' }, context);
  assert.equal('refusal' in past ? past.refusal : 'read', 'row-not-shown');
});

test('S1-4: a declared path two members deep is cut the same way, outside the citing step too', () => {
  const rows = Array.from({ length: 40 }, (_, k) => ({ id: k + 1, name: `row ${k + 1}` }));
  const text = JSON.stringify({ success: true, result: { fields: [{ id: 'id' }], records: rows, total: 4000 }, help: 'x' });
  const declaration: RowsDeclaration = { rows: ['result', 'records'] };
  const out = truncateToolResult(text, 600, declaration);
  const line = LINE.exec(out);
  assert.ok(line, out.slice(-80));
  const body = JSON.parse(out.slice(0, line.index)) as { success: boolean; result: { fields: unknown; records: unknown[]; total: number }; help: string };
  assert.ok(out.slice(0, line.index).length <= 600);
  assert.deepEqual(Object.keys(body), ['success', 'result', 'help']);
  assert.deepEqual(Object.keys(body.result), ['fields', 'records', 'total']);
  assert.deepEqual([body.success, body.result.fields, body.result.total, body.help], [true, [{ id: 'id' }], 4000, 'x']);
  assert.deepEqual(body.result.records, rows.slice(0, Number(line[1])));
  assert.equal(Number(line[2]), 40);
  assert.equal(rowsShown(out, declaration), Number(line[1]));
});

test('S1-5: numbered rows are written back at the declared path; every other member is as the source wrote it', () => {
  const text = captured('ckan/f40d0f55/search-json.json');
  const out = numberRowsForModel(text, RECORDS);
  assert.equal(out.note, '');
  const source = parseRaw(text) as { [key: string]: RawJson };
  const written = parseRaw(out.text) as { [key: string]: RawJson };
  assert.deepEqual(Object.keys(written), Object.keys(source));
  for (const name of Object.keys(source)) {
    if (name !== 'records') assert.equal(stringifyRaw(written[name]), stringifyRaw(source[name]), name);
  }
  const sourceRows = source.records as { [key: string]: RawJson }[];
  const writtenRows = written.records as { [key: string]: RawJson }[];
  assert.equal(writtenRows.length, 5);
  writtenRows.forEach((row, k) => {
    assert.deepEqual(Object.keys(row), ['row', ...Object.keys(sourceRows[k])], `row ${k + 1}`);
    assert.ok(row.row instanceof RawNumber && row.row.raw === String(k + 1), `row ${k + 1}'s number`);
    for (const column of Object.keys(sourceRows[k])) assert.equal(stringifyRaw(row[column]), stringifyRaw(sourceRows[k][column]), `row ${k + 1}, ${column}`);
  });
  // A number as the source wrote it (precision kept), one level down.
  assert.equal(stringifyRaw(writtenRows[0].case_enquiry_id), '101005800000');

  // Two members deep, and a source column named `row` (the field moves to `_row`, as for `data`).
  const deep = numberRowsForModel('{"result":{"records":[{"row":"a","v":2.50}],"total":1},"ok":true}', { rows: ['result', 'records'] });
  assert.equal(deep.text, '{"result":{"records":[{"_row":1,"row":"a","v":2.50}],"total":1},"ok":true}');
  assert.match(deep.note, /_row/);
});

// --- CV-S S2F (F2): the server's own cut, read by its declaration --------------------------------------------------------

test('S2F-2 (pin): serverCutOf reads the cut from the members the declaration names, and only there', () => {
  const declared = rowsDeclarationFor('ckan-server', 'ckan_datastore_search');
  const cut = JSON.parse(captured('ckan/f40d0f55/server-cut.json')) as Record<string, unknown>;
  assert.deepEqual(serverCutOf(cut, declared), { kept: 154, of: 3000 }, 'server-cut.json');
  // The wide table: 58 records kept, `_original_count` 100, `total` 120. The count sent is `_original_count`, never `total`.
  const wide = JSON.parse(captured('ckan/f40d0f55/wide-json.json')) as { records: unknown[]; total: number; _original_count: number };
  assert.deepEqual([wide.records.length, wide._original_count, wide.total], [58, 100, 120], 'premise: the wide capture');
  assert.deepEqual(serverCutOf(wide, declared), { kept: 58, of: 100 }, 'wide-json.json');
  assert.equal(serverCutOf(JSON.parse(captured('ckan/f40d0f55/search-json.json')), declared), undefined, 'uncut');
  assert.equal(serverCutOf(cut, RECORDS), undefined, 'a declaration with no cut members');
  assert.equal(serverCutOf(cut, undefined), undefined, 'no declaration');
  assert.equal(serverCutOf({ ...cut, _truncated: 'true' }, declared), undefined, 'a flag that is not true');
  assert.equal(serverCutOf({ ...cut, _original_count: 154 }, declared), undefined, 'a count not above the rows kept');
  assert.equal(serverCutOf({ ...cut, _original_count: 3000.5 }, declared), undefined, 'a count that is not whole');
});
