// CV-S S0a (website #857), G0-8's scratch instrument (B). NOT FOR MERGING: S1 and S2 build the reader fresh under
// their own contracts. This file drives the real loop core and the real citing step over results the pinned CKAN
// server (npstorey/ckan-mcp-server at f40d0f55, the hosted `pin`) and the Socrata server (1761bce) returned to a local
// stand-in (`scripts/fixtures/cv-sources/`, README there).
//
//   - (red) A citation of a cell of a captured CKAN JSON result, under `ckan-server`'s two datastore tools, is accepted
//     and written into the answer. At the base it is refused `not-rows`: the reader knows a bare list and `data` only.
//   - (red) A captured CKAN result that the site's numbered rows push past the 50,000-character bound loses whole rows,
//     ends with the loop's "showing N of M rows" line, and a row past N is refused `row-not-shown`.
//   - (pin) A Socrata result reads the same as at the base: the text the model is shown, the citing step's reply and
//     the delivered answer, measured at the base (776cb7a4) by this file.
//   - (pin) The same `records` text under any other tool (another CKAN source's, ckan-server's package tool) and every
//     markdown capture stay `not-rows`: the instrument reads `records` for the two datastore tools only.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import OpenAI from 'openai';
import { runToolLoop, type ToolLoopResult } from '../model-loop/run-tool-loop.ts';
import { startScriptedModelServer } from '../model-loop/test-harness.ts';
import { createCiteStep, withCiteTool, type CitedValueEntry } from './step.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const CAPTURES = path.join(ROOT, 'scripts/fixtures/cv-sources');

interface Capture {
  _meta: { arguments: Record<string, unknown> };
  result: { content: Array<{ type: string; text: string }> };
}
const capture = (relative: string): Capture => JSON.parse(fs.readFileSync(path.join(CAPTURES, relative), 'utf8')) as Capture;
const textOf = (c: Capture): string => c.result.content.filter((item) => item.type === 'text').map((item) => item.text).join('\n');
const sha = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

const CKAN_SEARCH = 'ckan__ckan_datastore_search';
const CKAN_SQL = 'ckan__ckan_datastore_search_sql';
const NOT_ROWS = 'Nothing was cited for call 1: its result is not a table of rows';

interface Driven {
  result: ToolLoopResult;
  /** The tool message the model was shown for the source call. */
  shown: string;
  /** The citing step's reply, after its call-number line. */
  citeReply: string;
  citedValues: CitedValueEntry[];
}

/** One run: the source call (answered with `resultText`), one citing call, then the answer as written. */
async function drive(toolName: string, args: Record<string, unknown>, resultText: string, citations: unknown[], written: string): Promise<Driven> {
  const scripted = await startScriptedModelServer([
    { toolCalls: [{ id: 'a', name: toolName, args }] },
    { toolCalls: [{ id: 'b', name: 'cite_values', args: { citations } }] },
    { content: written },
  ]);
  try {
    const step = createCiteStep();
    const result = await runToolLoop({
      client: new OpenAI({ baseURL: scripted.url, apiKey: 'fixture' }),
      endpointModel: 'fake/model',
      prompt: 'A question.',
      systemPrompt: 'A system prompt.',
      tools: withCiteTool([{ type: 'function', function: { name: toolName, description: 'x', parameters: { type: 'object', properties: {} } } }], step),
      executeToolCall: async () => resultText,
      citeStep: step,
      finalTurn: 'blocking',
    } as never);
    const last = scripted.requests.at(-1) as { messages: Array<{ role: string; content: string }> };
    const [shown, citeReply] = last.messages.filter((m) => m.role === 'tool').map((m) => m.content);
    return { result, shown, citeReply: citeReply.replace(/^\[call \d+\]\n/, ''), citedValues: step.citedValues() };
  } finally {
    await new Promise((resolve) => scripted.server.close(resolve));
  }
}

test('instrument B (red): a cell of a captured CKAN JSON result is cited, under either datastore tool', async () => {
  const search = capture('ckan/f40d0f55/search-json.json');
  const records = (JSON.parse(textOf(search)) as { records: Array<Record<string, unknown>> }).records;
  assert.equal(records[3].days_open, 1389, 'premise: the capture\'s fourth record');
  const searched = await drive(CKAN_SEARCH, search._meta.arguments, textOf(search), [{ call: 1, row: 4, column: 'days_open' }], 'It stayed open [cite:1] days.');
  t_ok(searched.citeReply.startsWith('Citation 1 is 1389, read from call 1, row 4, column days_open.'), searched.citeReply);
  assert.equal(searched.result.content, 'It stayed open 1,389 days.');
  assert.deepEqual(searched.citedValues.map((e) => [e.value, e.row, e.column]), [[1389, 4, 'days_open']]);

  const sql = capture('ckan/f40d0f55/sql-json.json');
  const queried = await drive(CKAN_SQL, sql._meta.arguments, textOf(sql), [{ call: 1, row: 2, column: 'neighborhood' }], 'The second case was in [cite:1].');
  t_ok(queried.citeReply.startsWith('Citation 1 is "Harbor View"'), queried.citeReply);
  assert.equal(queried.result.content, 'The second case was in Harbor View.');
});

test('instrument B (red): numbered rows past the bound lose whole rows, and a row past the cut is not cited', async () => {
  for (const [file, returned] of [['ckan/f40d0f55/near-bound.json', 152], ['ckan/f40d0f55/server-cut.json', 154]] as const) {
    const c = capture(file);
    const text = textOf(c);
    assert.ok(text.length <= 50_000, `premise: ${file} is within the server's own cut (${text.length})`);
    const driven = await drive(CKAN_SEARCH, c._meta.arguments, text, [{ call: 1, row: 1, column: 'neighborhood' }, { call: 1, row: returned, column: 'neighborhood' }], 'A [cite:1].');
    const cut = new RegExp(`\\n\\[Truncated: showing (\\d+) of ${returned} rows\\]$`).exec(driven.shown);
    assert.ok(cut, `${file}: the model's copy ends with the loop's row line: ${driven.shown.slice(-80)}`);
    const shownRows = Number(cut![1]);
    assert.ok(shownRows > 0 && shownRows < returned, `${file}: ${shownRows} of ${returned}`);
    // The base loop bounds the body and then appends its row line (boundedRows, run-tool-loop.ts), so the copy can pass
    // 50,000 by that line's length: measured, not asserted away.
    assert.ok(driven.shown.length - cut![0].length <= 50_000, `${file}: the model's copy, less the row line, is within the bound (${driven.shown.length})`);
    const lines = driven.citeReply.split('\n');
    t_ok(lines[0].startsWith('Citation 1 is '), lines[0]);
    t_ok(lines[1].startsWith(`Nothing was cited for call 1: this site did not show you row ${returned} of that result`), lines[1]);
    console.log(`# measured: ${file}: ${text.length} characters from the server, ${returned} rows; ${driven.shown.length} characters shown, ${shownRows} rows shown`);
  }
  const cutByServer = JSON.parse(textOf(capture('ckan/f40d0f55/server-cut.json'))) as Record<string, unknown>;
  assert.deepEqual([cutByServer._truncated, cutByServer._original_count], [true, 3000], 'premise: the server cut its own result');
});

/** Measured at the base (776cb7a4) by this file: the shown text, the citing reply and the answer, each by sha256. */
const SOCRATA_PIN = {
  shown: 'f8af1a972c4283cfe5c1a65a15bb9d08201806c508d99f7d0f435129a336a52b',
  citeReply: '3d4df35695ca38dc0d45503890a2bdb5d80e633435d7a1f68019d2241cb2ab80',
  content: 'b6741e4dc70d4c3b08b33d669407fe837fdf8a9ab015ac4e8908cc31ac5b5af7',
};

test('instrument B (pin): a Socrata result reads as it did at the base', async () => {
  const c = capture('socrata/1761bcef/get-data-soql.json');
  const driven = await drive('socrata__get_data', c._meta.arguments, textOf(c), [{ call: 1, row: 4, column: 'days_open' }, { call: 1, row: 4, column: 'location_zipcode' }], 'Open [cite:1] days in ZIP [cite:2].');
  const measured = { shown: sha(driven.shown), citeReply: sha(driven.citeReply), content: sha(driven.result.content) };
  console.log(`# measured: ${JSON.stringify(measured)}; ${JSON.stringify(driven.result.content)}`);
  assert.equal(driven.result.content, 'Open 1,389 days in ZIP 02102.');
  assert.deepEqual(measured, SOCRATA_PIN);
});

test('instrument B (pin): the same records under any other tool, and every markdown capture, stay not-rows', async () => {
  const json = capture('ckan/f40d0f55/search-json.json');
  for (const name of ['boston_opencontext__ckan__query_data', 'ckan__ckan_package_show']) {
    const driven = await drive(name, json._meta.arguments, textOf(json), [{ call: 1, row: 1, column: 'neighborhood' }], 'A [cite:1].');
    t_ok(driven.citeReply.startsWith(NOT_ROWS), `${name}: ${driven.citeReply}`);
  }
  for (const [file, name] of [['ckan/f40d0f55/search-markdown.json', CKAN_SEARCH], ['ckan/f40d0f55/sql-markdown.json', CKAN_SQL], ['ckan/f40d0f55/wide-markdown.json', CKAN_SEARCH]] as const) {
    const c = capture(file);
    const driven = await drive(name, c._meta.arguments, textOf(c), [{ call: 1, row: 1, column: 'neighborhood' }], 'A [cite:1].');
    t_ok(driven.citeReply.startsWith(NOT_ROWS), `${file}: ${driven.citeReply}`);
  }
});

function t_ok(condition: boolean, message: string): void {
  assert.ok(condition, message);
}
