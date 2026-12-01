// CV0-H part 2, criterion 2: schema v3's mechanics, driven through the harness's own `runRow` and the real shared loop
// with a stand-in client and a stand-in transport, both defined in this file.
//
// THE STAND-IN CLIENT is the OpenAI SDK given the harness's own `recordingFetch` over a fetch that answers each
// chat-completions request with the next scripted turn, so the row keeps its last request's messages exactly as the
// recording fetch keeps a sitting row's. THE STAND-IN TRANSPORT answers each source call with the next scripted result.
// Nothing reaches a network.
//
// Covered here: {callsWithRows} filled as v3 says, "none" included; `empty-cell` for a key absent from the named row and
// for a `null`; `where.value` a string; the row's four fields; the per-call record of what the AI was shown, `null`
// rows for a result the loop cut by characters, checked against what was sent and against the port of the cut; and no
// pause check on a CV0 row. The sitting itself (one cap, one date, the order of rows) is `sitting.test.mjs`'s.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import OpenAI from 'openai';
import { readMcpEnv } from '@typedstandards/civic-typed-router';

import { ALL_MODELS, cv0RowChecks, EVERY_SOURCE_ON, recordingFetch, rowChecks, runRow } from '../eval-models.mjs';
import { shownView } from './classify.mjs';
import { readPlanFile } from './plan-file.mjs';
import { cv0RowOptions } from './rows.mjs';

globalThis.fetch = async (input) => {
  throw new TypeError(`no network in this test: fetch ${typeof input === 'string' ? input : input?.url ?? input}`);
};
net.Socket.prototype.connect = function connect() {
  throw new Error('no network in this test: a socket connect');
};

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PLAN = readPlanFile(path.resolve(HERE, '../fixtures/eval-models/cv0-plan-stand-in.json'), { modelIds: ALL_MODELS.map((m) => m.id) }).plan;
const CONFIGURED = readMcpEnv({ SOCRATA_MCP_URL: 'https://stand-in-socrata.invalid', DATA_COMMONS_MCP_URL: 'https://stand-in-datacommons.invalid/mcp' });
const NOW = new Date('2026-11-30T12:00:00Z');
const MODEL = ALL_MODELS.find((m) => m.id === 'anthropic/claude-haiku-5.5');
const TOOL = PLAN.part2.toolName;
const REFUSED = PLAN.part2.texts.answers.refused;

/** The stand-in chat endpoint: each request answered by the next scripted turn. */
function standInFetch(turns) {
  let serial = 0;
  let asked = 0;
  return async (_url, init) => {
    const body = JSON.parse(init.body);
    const turn = turns[asked++];
    if (turn === undefined) throw new Error(`stand-in client: no turn scripted for request ${asked}`);
    const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 };
    const message = turn.calls
      ? { role: 'assistant', content: null, tool_calls: turn.calls.map(([name, args]) => ({ id: `c${++serial}`, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } })) }
      : { role: 'assistant', content: turn.content };
    return new Response(JSON.stringify({ id: `s${serial}`, object: 'chat.completion', created: 1, model: body.model, choices: [{ index: 0, message, finish_reason: turn.calls ? 'tool_calls' : 'stop' }], usage }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
}

/** One row through `runRow`, its client the harness's recording fetch over the stand-in. */
async function drive({ part = 2, way = 'by-value', questionId = 'S1', turns, answers }) {
  const question = PLAN.questions.find((q) => q.id === questionId);
  const spec = { key: `stand-in ${questionId} ${way}`, modelId: MODEL.id, queryId: question.id, repeat: 1, consent: EVERY_SOURCE_ON, part, ...(part === 2 ? { way } : {}) };
  const queue = [...answers];
  const transport = async () => {
    const next = queue.shift();
    if (next instanceof Error) throw next;
    return next;
  };
  const cv0 = cv0RowOptions({ plan: PLAN, spec, question, transport });
  const row = { label: spec.key, closed: false, requests: [], sentMessages: null };
  const client = new OpenAI({ baseURL: 'https://stand-in-model.invalid/v1', apiKey: 'stand-in', fetch: recordingFetch(row, standInFetch(turns)), maxRetries: 0 });
  const result = await runRow(client, row, spec, MODEL, question, CONFIGURED, NOW, cv0);
  const replies = result.toolsCalled.map((c, i) => [c, i]).filter(([c]) => c.name === TOOL).map(([, i]) => (row.sentMessages ?? []).filter((m) => m.role === 'tool')[i]?.content.replace(/^\[call \d+\]\n/, ''));
  return { result, row, replies, record: result.citing };
}

const LOAD = { calls: [['load_source', { alias: 'socrata' }]] };
const GET = (dataset = 'erm2-nwe9') => ({ calls: [['socrata__get_data', { type: 'query', dataset_id: dataset }]] });
const CITE = (args) => ({ calls: [[TOOL, args]] });
const ANSWER = { content: 'A stand-in answer.' };
const ROWS = JSON.stringify([{ unique_key: '1', name: 'alpha', value: 10 }, { unique_key: '2', name: 'beta' }, { unique_key: '3', name: 'gamma', value: null }]);

test('CV0-H part 2, 2: {callsWithRows} lists each earlier source call that returned rows, as the map step names it, joined with "; "', async () => {
  const { replies } = await drive({
    way: 'by-number',
    turns: [LOAD, GET(), GET('4ijn-s7e5'), GET('xxxx-yyyy'), CITE({ citations: [{ call: 1, row: 1, column: 'value' }] }), ANSWER],
    answers: [ROWS, new Error('stand-in: source refused'), JSON.stringify([{ a: 1 }, { a: 2 }])],
  });
  const filled = REFUSED['site-step'].replace('{call}', '1').replace('{callsWithRows}', 'call 2 (socrata__get_data, 311 Service Requests (erm2-nwe9), 3 rows); call 4 (socrata__get_data, dataset xxxx-yyyy, 2 rows)');
  assert.deepEqual(replies, [filled], 'the failed call 3 and the site step are left out; two rows calls, joined with "; "');
});

test('CV0-H part 2, 2: {callsWithRows} is "none" when no earlier call returned rows', async () => {
  const { replies, record } = await drive({
    way: 'by-number',
    turns: [LOAD, GET(), CITE({ citations: [{ call: 2, row: 1, column: 'count' }] }), ANSWER],
    answers: ['{"count": 3}'],
  });
  assert.deepEqual(replies, [REFUSED['not-rows'].replace('{call}', '2').replace('{callsWithRows}', 'none')]);
  assert.deepEqual(record.refused, [{ reason: 'not-rows', location: { call: 2, row: 1, column: 'count' } }]);
});

test('CV0-H part 2, 2: empty-cell — refused for a key absent from the named row and for a null, in each way, with no number', async () => {
  const byNumber = await drive({
    way: 'by-number',
    turns: [LOAD, GET(), CITE({ citations: [{ call: 2, row: 2, column: 'value' }, { call: 2, row: 3, column: 'value' }, { call: 2, row: 1, column: 'value' }] }), ANSWER],
    answers: [ROWS],
  });
  const empty = (row) => REFUSED['empty-cell'].replace('{call}', '2').replace('{column}', 'value').replace('{row}', String(row));
  assert.deepEqual(byNumber.replies, [[empty(2), empty(3), PLAN.part2.texts.answers.accepted.replace('{n}', '1').replace('{value}', '10').replace('{call}', '2').replace('{row}', '1').replace('{column}', 'value')].join('\n')]);
  assert.deepEqual(byNumber.record.refused.map((r) => r.reason), ['empty-cell', 'empty-cell']);
  assert.deepEqual(byNumber.record.accepted.map((c) => c.n), [1], 'the refusals took no number');

  const byValue = await drive({
    way: 'by-value',
    turns: [LOAD, GET(), CITE({ citations: [{ call: 2, column: 'value', where: { column: 'name', value: 'beta' } }, { call: 2, column: 'value', where: { column: 'name', value: 'gamma' } }] }), ANSWER],
    answers: [ROWS],
  });
  assert.deepEqual(byValue.record.refused.map((r) => r.reason), ['empty-cell', 'empty-cell']);
  assert.deepEqual(byValue.record.accepted, []);
  // A row without the where column's key does not match: `value` is absent from row 2, so "undefined" names nothing.
  const absent = await drive({ way: 'by-value', turns: [LOAD, GET(), CITE({ citations: [{ call: 2, column: 'name', where: { column: 'value', value: 'undefined' } }] }), ANSWER], answers: [ROWS] });
  assert.deepEqual(absent.record.refused.map((r) => r.reason), ['no-match']);
});

test('CV0-H part 2, 2: where.value is a string in the tool\'s parameters, and a number there does not fit', async () => {
  const { result, record } = await drive({
    way: 'by-value',
    turns: [LOAD, GET(), CITE({ citations: [{ call: 2, column: 'name', where: { column: 'value', value: 10 } }, { call: 2, column: 'name', where: { column: 'value', value: '10' } }] }), ANSWER],
    answers: [ROWS],
  });
  assert.deepEqual(record.refused, [{ reason: 'malformed', location: { call: 2, column: 'name', where: { column: 'value', value: 10 } } }]);
  assert.deepEqual(record.accepted, [{ n: 1, call: 2, row: 1, column: 'name', valueAsReturned: 'alpha', where: { column: 'value', value: '10' } }]);
  assert.deepEqual(result.firstRequest.tools, ['load_source', TOOL]);
});

test('CV0-H part 2, 2: a row records the four fields (costUsd is priced by the sitting, sitting.test.mjs)', async () => {
  const { result } = await drive({ way: 'by-value', turns: [LOAD, GET(), ANSWER], answers: [ROWS] });
  assert.equal(result.assertedDate, '2026-11-30');
  assert.equal(result.answeringTurnTaken, false);
  assert.ok(Number.isFinite(result.durationMs));
});

/** A listing of `n` rows, indented as a source returns one. */
const listing = (n, pad = 30) => JSON.stringify(Array.from({ length: n }, (_, k) => ({ id: `r-${k + 1}`, value: 5000 + k, note: 'z'.repeat(pad) })), null, 2);

test('CV0-H part 2, 2: every source call records the characters and rows of the tool message the AI received; a cut by characters records null rows', async () => {
  // Rows whose envelope alone passes the bound: no whole row can be shown, so the loop cuts by characters.
  const envelopeOverBound = JSON.stringify({ data: [{ id: 'only' }], meta: 'm'.repeat(60_000) });
  for (const [part, way] of [[1, undefined], [2, 'by-value'], [2, 'by-number']]) {
    const { result, row } = await drive({
      part,
      way,
      questionId: 'S1',
      turns: [LOAD, GET(), GET('4ijn-s7e5'), GET('xxxx-yyyy'), GET('zzzz-wwww'), ANSWER],
      answers: [listing(40), listing(1500), envelopeOverBound, new Error('stand-in: source refused')],
    });
    const label = `part ${part}${way ? ` ${way}` : ''}`;
    const sentTools = (row.sentMessages ?? []).filter((m) => m.role === 'tool');
    assert.ok(Array.isArray(result.shown), `${label}: the row records what the AI was shown`);
    assert.deepEqual(result.shown.map((s) => s.call), [2, 3, 4, 5], `${label}: one record per source call`);
    // The characters are the tool message as sent.
    assert.deepEqual(result.shown.map((s) => s.characters), [1, 2, 3, 4].map((i) => sentTools[i].content.length), `${label}: characters as sent`);
    const [small, cutByRows, cutByCharacters, failed] = result.shown;
    assert.deepEqual([small.rowsShown, small.cut], [40, 'none'], label);
    assert.equal(cutByRows.cut, 'rows', `${label}: ${JSON.stringify(result.shown)}`);
    assert.ok(cutByRows.rowsShown > 0 && cutByRows.rowsShown < 1500, `${label}: ${cutByRows.rowsShown}`);
    assert.deepEqual([cutByCharacters.rowsShown, cutByCharacters.cut], [null, 'characters'], `${label}: no whole row was shown`);
    assert.deepEqual([failed.rowsShown, failed.cut], [null, 'none'], `${label}: a failed call shows no rows`);
    // The port of the cut (classify.mjs, `shownView`) agrees with the loop on rows and characters, the call-number
    // line counted under a present step (part 2) and absent with none (a part-1 row with no map format).
    const line = part === 2 ? `[call 3]\n`.length : 0;
    const text = way === 'by-number' ? JSON.stringify(JSON.parse(listing(1500)).map((r, k) => ({ row_number: k + 1, ...r }))) : listing(1500);
    const port = shownView(text, 50_000 - line);
    assert.deepEqual([port.rows, port.characters + line], [cutByRows.rowsShown, cutByRows.characters], `${label}: the port and the loop agree`);
  }
});

test('CV0-H part 2, 2: no CV0 row records the pause check; the harness\'s own checks still do', async () => {
  const { result } = await drive({ way: 'by-value', turns: [LOAD, GET(), CITE({ citations: [{ call: 2, column: 'name', where: { column: 'unique_key', value: '1' } }] }), ANSWER], answers: [ROWS] });
  const question = PLAN.questions.find((q) => q.id === 'S1');
  const own = rowChecks(question, result, []);
  assert.ok(Object.hasOwn(own, 'pause') && own.pause !== null, 'premise: the harness\'s own checks carry the pause check on this row');
  assert.equal(own.pause.pass, false, 'premise: and it fails, since the citing step\'s name is no loaded source\'s');
  const cv0 = cv0RowChecks(question, result, []);
  assert.ok(!Object.hasOwn(cv0, 'pause'));
  assert.deepEqual(Object.keys(cv0), Object.keys(own).filter((k) => k !== 'pause'));
});
