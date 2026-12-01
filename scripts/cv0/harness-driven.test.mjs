// CV0's mechanics, driven through the harness's own `runRow` and the real shared loop
// (`src/lib/model-loop/run-tool-loop.ts`) with a stand-in client and a stand-in transport, both defined in this file.
//
// THE STAND-IN CLIENT is the OpenAI SDK given a fetch that answers each chat-completions request with the next
// scripted turn and keeps every request body as sent, so what is asserted is the bytes a model would receive. THE
// STAND-IN TRANSPORT answers each source call with the next scripted result (or throws a scripted error). Nothing in
// this file reaches a network: `globalThis.fetch` and socket connects throw, and a load's guidance composition, which
// asks its server, falls back.
//
// Criteria (the phase contract's numbering):
//   1. part 1's map questions: every request a map row sends carries `present_result` and the map guidance, and the
//      row records the step's presentation; a row with no format sends neither;
//   2. whole results: a counted row keeps every source call's whole result before any numbering, by call position,
//      with its sha256 and length; the copy on disk hashes to it; a row missing one is listed with its reason;
//   3. part 2's citing step, in both ways: the tool and the way's guidance on the first request and every loaded
//      answer; each of the nine refusal kinds with its text and no number; numbers from 1 across the run, a repeated
//      location reusing its number; the record; by-number rows numbered in what the AI is shown; and the three strain
//      shapes, each built so that its assertion can fail.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import OpenAI from 'openai';
import { readMcpEnv } from '@typedstandards/civic-typed-router';

import { ALL_MODELS, APP_LIMITS, EVERY_SOURCE_ON, runRow } from '../eval-models.mjs';
import { readPlanFile } from './plan-file.mjs';
import { cv0RowOptions } from './rows.mjs';
import { createWholeResultKeeper, keepRowWholeResults, verifyWholeResults, wholeResultsOf, writeWholeResults } from './whole-results.mjs';
import { MAP_FORMAT_GUIDANCE } from '../../src/lib/output-format/present-step.ts';

globalThis.fetch = async (input) => {
  throw new TypeError(`no network in this test: fetch ${typeof input === 'string' ? input : input?.url ?? input}`);
};
net.Socket.prototype.connect = function connect() {
  throw new Error('no network in this test: a socket connect');
};

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PLAN_PATH = path.resolve(HERE, '../fixtures/eval-models/cv0-plan-stand-in.json');
const PLAN = readPlanFile(PLAN_PATH, { modelIds: ALL_MODELS.map((m) => m.id) }).plan;
const CONFIGURED = readMcpEnv({ SOCRATA_MCP_URL: 'https://stand-in-socrata.invalid', DATA_COMMONS_MCP_URL: 'https://stand-in-datacommons.invalid/mcp' });
const NOW = new Date('2026-11-30T12:00:00Z');
const MODEL = ALL_MODELS.find((m) => m.id === 'anthropic/claude-haiku-5.5');
const TOOL = PLAN.part2.toolName;
const GUIDANCE = { 'by-value': `\n\n${PLAN.part2.texts['by-value'].guidance}`, 'by-number': `\n\n${PLAN.part2.texts['by-number'].guidance}` };

const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

/** A stand-in client: each request answered by the next scripted turn (a turn, or a function of the request body). */
function standInClient(turns) {
  const bodies = [];
  let serial = 0;
  const fetch = async (_url, init) => {
    const text = typeof init.body === 'string' ? init.body : '';
    bodies.push(text);
    const body = JSON.parse(text);
    const scripted = turns[bodies.length - 1];
    if (scripted === undefined) throw new Error(`stand-in client: no turn scripted for request ${bodies.length}`);
    const turn = typeof scripted === 'function' ? scripted(body) : scripted;
    const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 };
    if (body.stream === true) {
      const frame = `data: ${JSON.stringify({ id: 's', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { content: turn.content ?? '' }, finish_reason: 'stop' }], usage })}\n\n`;
      return new Response(`${frame}data: [DONE]\n\n`, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }
    const message = turn.calls
      ? {
          role: 'assistant',
          content: null,
          tool_calls: turn.calls.map(([name, args]) => ({
            id: `c${++serial}`,
            type: 'function',
            function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) },
          })),
        }
      : { role: 'assistant', content: turn.content };
    return new Response(
      JSON.stringify({ id: `s${serial}`, object: 'chat.completion', created: 1, model: body.model, choices: [{ index: 0, message, finish_reason: turn.calls ? 'tool_calls' : 'stop' }], usage }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  return { client: new OpenAI({ baseURL: 'https://stand-in-model.invalid/v1', apiKey: 'stand-in', fetch, maxRetries: 0 }), bodies };
}

/** A stand-in transport: each source call answered by the next scripted result; an Error is thrown. */
function standInTransport(answers) {
  const queue = [...answers];
  const calls = [];
  return {
    calls,
    transport: async (name, args) => {
      calls.push({ name, args });
      if (queue.length === 0) throw new Error(`stand-in transport: no answer scripted for ${name}`);
      const next = queue.shift();
      if (next instanceof Error) throw next;
      return next;
    },
  };
}

/** One row through `runRow`, with the stand-ins. */
async function drive({ part, way, questionId = 'S1', turns, answers }) {
  const question = PLAN.questions.find((q) => q.id === questionId);
  const spec = { key: `stand-in ${questionId}`, modelId: MODEL.id, queryId: question.id, repeat: 1, consent: EVERY_SOURCE_ON, part, ...(way ? { way } : {}) };
  const { transport, calls } = standInTransport(answers);
  const cv0 = cv0RowOptions({ plan: PLAN, spec, question, transport });
  const { client, bodies } = standInClient(turns);
  const row = { label: spec.key, closed: false, requests: [] };
  const result = await runRow(client, row, spec, MODEL, question, CONFIGURED, NOW, cv0);
  return { result, cv0, raw: bodies, bodies: bodies.map((b) => JSON.parse(b)), transportCalls: calls };
}

const LOAD = { calls: [['load_source', { alias: 'socrata' }]] };
const GET = (dataset = 'erm2-nwe9') => ({ calls: [['socrata__get_data', { type: 'query', dataset_id: dataset }]] });
const CITE = (args) => ({ calls: [[TOOL, args]] });
const ANSWER = { content: 'A stand-in answer [1].' };

/** The tool message answering call `id` (`c1`, `c2`, …) in the last request that carries it. */
function toolMessage(bodies, id) {
  for (const body of [...bodies].reverse()) {
    const found = body.messages.find((m) => m.role === 'tool' && m.tool_call_id === id);
    if (found) return found.content;
  }
  return undefined;
}

/** A tool message with its call-number line removed. */
const withoutCallNumber = (text) => text.replace(/^\[call \d+\]\n/, '');

/** The rows an AI was shown in a tool message: the body before any truncation marker, parsed. */
function shownRows(text) {
  const body = withoutCallNumber(text).split('\n[Truncated:')[0];
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    assert.fail(`the AI was shown no rows, but: ${body.slice(0, 80)}`);
  }
  return Array.isArray(parsed) ? parsed : parsed.data;
}

const toolNames = (body) => (body.tools ?? []).map((t) => t.function.name);
const systemOf = (body) => body.messages.find((m) => m.role === 'system')?.content ?? '';

const ROWS = [
  { unique_key: '1', name: 'alpha', value: 10 },
  { unique_key: '2', name: 'beta', value: 20 },
  { unique_key: '3', name: 'beta', value: 30 },
];
const ROWS_TEXT = JSON.stringify({ data: ROWS, returned_rows: 3 });
const MAP_ROWS_TEXT = JSON.stringify({ data: [{ name: 'a', latitude: '40.70', longitude: '-73.90' }, { name: 'b', latitude: '40.80', longitude: '-73.95' }] });

// --- 1. Part 1's map questions ---

test('CV0-H 1: a map row sends present_result and the map guidance on every request, and records the presentation', async () => {
  const { result, bodies } = await drive({
    part: 1,
    questionId: 'S2',
    turns: [LOAD, GET(), { calls: [['present_result', { result: 2, label: 'name' }]] }, ANSWER],
    answers: [MAP_ROWS_TEXT],
  });
  assert.equal(bodies.length, 4, 'the first request, after the load, after the data call, after the present call');
  for (const [i, body] of bodies.entries()) {
    assert.equal(toolNames(body).at(-1), 'present_result', `request ${i + 1} offers present_result after every other tool`);
    assert.ok(systemOf(body).endsWith(MAP_FORMAT_GUIDANCE), `request ${i + 1} ends its system prompt with the map guidance`);
  }
  assert.ok(toolNames(bodies[1]).includes('socrata__get_data'), 'the loaded answer carries the source tools and the map tool');
  assert.equal(result.toolsCalled[2].presentOutcome, 'accepted');
  assert.deepEqual(result.presentation?.outcome, { drawn: true });
  assert.deepEqual(result.presentation?.counts, { returned: 2, drawn: 2, withoutLocation: 0, beyondCap: 0 });
  assert.deepEqual(result.outputFormat, { id: 'plain-map', version: '1' });
});

test('CV0-H 1: a row with no format sends neither the map tool nor the map guidance, and numbers no answer', async () => {
  const { result, bodies } = await drive({ part: 1, questionId: 'S1', turns: [LOAD, GET(), ANSWER], answers: [ROWS_TEXT] });
  assert.equal(bodies.length, 3);
  for (const body of bodies) {
    assert.ok(!toolNames(body).some((n) => n.endsWith('present_result')), 'no present tool');
    assert.ok(!systemOf(body).includes('## Output format: Map'), 'no map guidance');
    for (const m of body.messages.filter((x) => x.role === 'tool')) assert.ok(!m.content.startsWith('[call '), 'no call number without a present step');
  }
  assert.equal(Object.hasOwn(result, 'presentation'), false);
  assert.equal(result.outputFormat, null);
});

// --- 2. Whole results ---

/** A row-shaped result of exactly `chars` characters. */
function rowsOfLength(chars, field = 'note') {
  const rows = [];
  let text = '[]';
  for (let k = 1; text.length < chars - 200; k++) {
    rows.push({ id: k, [field]: 'x'.repeat(100) });
    text = JSON.stringify(rows);
  }
  rows.at(-1)[field] += 'y'.repeat(chars - text.length);
  text = JSON.stringify(rows);
  assert.equal(text.length, chars, 'premise: the stand-in result is exactly the length asked');
  return text;
}

test('CV0-H 2: a 120,000-character result is kept whole (120,000), the AI is shown at most 50,000, and the copy on disk hashes to the record', async () => {
  const big = rowsOfLength(120_000);
  const { result, cv0, bodies } = await drive({ part: 1, questionId: 'S1', turns: [LOAD, GET(), ANSWER], answers: [big] });
  assert.ok(result.wholeResults, 'the row records its whole results');
  const { entries, problems } = result.wholeResults;
  assert.deepEqual(problems, []);
  assert.deepEqual(entries, [{ call: 2, name: 'socrata__get_data', sha256: sha256(big), chars: 120_000, bytes: 120_000 }]);
  assert.equal(cv0.keeper.get(2), big, 'the kept copy is the transport\'s answer, byte for byte');
  // The loop bounds the result's body and follows it with one marker line, which the bound does not count
  // (`run-tool-loop.ts`, `truncateToolResult`: "The character bound is on the body, not on the marker").
  const shown = toolMessage(bodies, 'c2');
  const [shownBody, marker] = shown.split('\n[Truncated:');
  assert.match(`[Truncated:${marker}`, /^\[Truncated: showing \d+ of \d+ rows\]$/, 'premise: the loop cut the AI\'s copy by whole rows');
  assert.ok(shownBody.length <= APP_LIMITS.maxToolResultChars, `the AI's copy of the result is ${shownBody.length} characters, within 50,000`);
  assert.ok(shown.length < 50_100, `the whole message, marker included, is ${shown.length} characters`);

  const dir = mkdtempSync(path.join(tmpdir(), 'cv0-whole-'));
  try {
    const reasons = keepRowWholeResults(result, cv0.keeper, path.join(dir, 'run.whole'), 'row-1-');
    assert.deepEqual(reasons, [], 'the row is counted');
    assert.deepEqual(result.wholeResults.map((e) => e.file), ['run.whole/row-1-call-2.txt']);
    const onDisk = readFileSync(path.join(dir, result.wholeResults[0].file));
    assert.equal(createHash('sha256').update(onDisk).digest('hex'), result.wholeResults[0].sha256, 'the bytes on disk hash to the recorded sha256');
    assert.equal(onDisk.toString('utf8').length, 120_000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CV0-H 2: a row whose whole result is missing, or whose copy on disk does not hash as recorded, is listed with its reason and not counted', async () => {
  // Missing: a source call that answered, with no kept copy (a keeper that never saw it).
  const { result } = await drive({ part: 1, questionId: 'S1', turns: [LOAD, GET(), ANSWER], answers: [ROWS_TEXT] });
  const empty = createWholeResultKeeper();
  const missing = { wholeResults: wholeResultsOf(result.toolsCalled, empty) };
  assert.deepEqual(missing.wholeResults.problems, ['call 2 (socrata__get_data): no whole result was kept']);
  const dir = mkdtempSync(path.join(tmpdir(), 'cv0-whole-'));
  try {
    assert.deepEqual(keepRowWholeResults(missing, empty, path.join(dir, 'a.whole'), 'row-1-'), ['call 2 (socrata__get_data): no whole result was kept']);
    assert.deepEqual(missing.wholeResults, [], 'nothing is written for a row that is not counted');

    // On disk but altered: read back, it no longer hashes to the record.
    const keeper = createWholeResultKeeper();
    keeper.onEvent({ type: 'tool_start', priorCalls: [{}] });
    await keeper.wrap(async () => ROWS_TEXT)('socrata__get_data', {});
    const { entries } = wholeResultsOf([{ name: 'load_source', operationType: 'load_source' }, { name: 'socrata__get_data', args: {} }], keeper);
    const written = writeWholeResults(path.join(dir, 'b.whole'), 'row-2-', entries, keeper);
    assert.deepEqual(verifyWholeResults(path.join(dir, 'b.whole'), written), []);
    writeFileSync(path.join(dir, 'b.whole', written[0].file), ROWS_TEXT.replace('alpha', 'ALPHA'));
    assert.deepEqual(verifyWholeResults(path.join(dir, 'b.whole'), written), ['call 2: row-2-call-2.txt does not hash to the recorded sha256']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CV0-H 2: a failed source call needs no whole result; a site step is never one', async () => {
  const { result } = await drive({ part: 1, questionId: 'S1', turns: [LOAD, GET(), GET('4ijn-s7e5'), ANSWER], answers: [ROWS_TEXT, new Error('stand-in: source refused')] });
  assert.equal(result.toolsCalled[2].failed, true, 'premise: the second data call failed');
  assert.ok(result.wholeResults, 'the row records its whole results');
  assert.deepEqual(result.wholeResults.problems, []);
  assert.deepEqual(result.wholeResults.entries.map((e) => e.call), [2]);
});

// --- 3. Part 2: the citing step ---

/** A part-2 row: load (call 1), one data call (call 2), any further scripted calls, then each cite turn, then an answer. */
async function citeDrive({ way, answers = [ROWS_TEXT], extra = [], cites, questionId = 'S1' }) {
  const turns = [LOAD, GET(), ...extra, ...cites.map((args) => CITE(args)), ANSWER];
  const driven = await drive({ part: 2, way, questionId, turns, answers });
  const firstCite = 2 + extra.length + 1;
  const replies = cites.map((_, i) => withoutCallNumber(toolMessage(driven.bodies, `c${firstCite + i}`)));
  return { ...driven, replies, record: driven.result.citing };
}

test('CV0-H 3: the citing tool and its way\'s guidance are on the first request and on every loaded answer, in each way', async () => {
  for (const way of ['by-value', 'by-number']) {
    const { bodies, result } = await citeDrive({ way, cites: [way === 'by-value' ? { citations: [{ call: 2, column: 'value', where: { column: 'unique_key', value: '1' } }] } : { citations: [{ call: 2, row: 1, column: 'value' }] }] });
    assert.equal(bodies.length, 4);
    for (const [i, body] of bodies.entries()) {
      assert.equal(toolNames(body).at(-1), TOOL, `${way}: request ${i + 1} offers ${TOOL} after every other tool`);
      assert.equal(toolNames(body).filter((n) => n.endsWith('present_result')).length, 1, `${way}: one present tool, the citing one`);
      assert.ok(systemOf(body).endsWith(GUIDANCE[way]), `${way}: request ${i + 1} ends with the ${way} guidance`);
    }
    assert.ok(toolNames(bodies[1]).includes('socrata__get_data'), `${way}: the loaded answer is the request after the load`);
    assert.deepEqual(result.firstRequest.tools, ['load_source', TOOL]);
    const tool = bodies[0].tools.at(-1).function;
    assert.equal(tool.description, PLAN.part2.texts[way].toolDescription);
    const item = tool.parameters.properties.citations.items;
    assert.deepEqual(tool.parameters.required, ['citations']);
    assert.equal(tool.parameters.additionalProperties, false);
    assert.equal(item.additionalProperties, false);
    if (way === 'by-value') {
      assert.deepEqual(item.required, ['call', 'column', 'where']);
      assert.deepEqual(item.properties.where.required, ['column', 'value']);
      assert.equal(item.properties.where.additionalProperties, false);
      // Schema v2: the value is the cell's value written as text.
      assert.equal(item.properties.where.properties.value.type, 'string');
    } else {
      assert.deepEqual(item.required, ['call', 'row', 'column']);
      assert.deepEqual([item.properties.call.minimum, item.properties.row.minimum], [1, 1]);
    }
  }
});

test('CV0-H 3: an accepted location in each way reads the whole result and is numbered 1', async () => {
  const byValue = await citeDrive({ way: 'by-value', cites: [{ citations: [{ call: 2, column: 'value', where: { column: 'unique_key', value: '2' } }] }] });
  assert.deepEqual(byValue.replies, ['Stand-in accepted: [1] is 20 from call 2, row 2, column value.']);
  assert.deepEqual(byValue.record.accepted, [{ n: 1, call: 2, row: 2, column: 'value', valueAsReturned: 20, where: { column: 'unique_key', value: '2' } }]);
  assert.deepEqual(byValue.record.refused, []);
  assert.equal(byValue.result.toolsCalled[2].presentOutcome, 'accepted');

  const byNumber = await citeDrive({ way: 'by-number', cites: [{ citations: [{ call: 2, row: 3, column: 'name' }] }] });
  assert.deepEqual(byNumber.replies, ['Stand-in accepted: [1] is "beta" from call 2, row 3, column name.']);
  assert.deepEqual(byNumber.record.accepted, [{ n: 1, call: 2, row: 3, column: 'name', valueAsReturned: 'beta' }]);
});

/** A refusal case: the refused location, then an accepted one in the same call, which must still be numbered 1. */
const ACCEPT = { 'by-value': { call: 2, column: 'value', where: { column: 'unique_key', value: '1' } }, 'by-number': { call: 2, row: 1, column: 'value' } };
const ACCEPTED_LINE = 'Stand-in accepted: [1] is 10 from call 2, row 1, column value.';
/** Schema v3's {callsWithRows} in these drives: call 2, the one source call that returned rows, as the map step names it. */
const CALLS_WITH_ROWS = ' Calls with rows: call 2 (socrata__get_data, 311 Service Requests (erm2-nwe9), 3 rows).';

async function refusalCase({ way, location, extra, answers, expected, kind }) {
  const { replies, record } = await citeDrive({ way, extra, answers, cites: [{ citations: [location, ACCEPT[way]] }] });
  assert.deepEqual(replies, [`${expected}\n${ACCEPTED_LINE}`], `${kind}: the kind's text, then the accepted line`);
  assert.deepEqual(record.refused, [{ reason: kind, location }], `${kind}: recorded with its location`);
  assert.deepEqual(record.accepted.map((c) => c.n), [1], `${kind}: the refusal took no number`);
  assert.doesNotMatch(expected, /\[\d+\]/);
}

test('CV0-H 3: refusal malformed — an argument set that does not parse is one malformed line, with no number', async () => {
  const { replies, record, result } = await citeDrive({ way: 'by-value', cites: ['{not json'] });
  assert.deepEqual(replies, ['Stand-in refused (malformed): that citation does not fit the tool.']);
  assert.deepEqual(record, { toolName: TOOL, accepted: [], refused: [{ reason: 'malformed', location: null }] });
  assert.equal(result.toolsCalled[2].presentOutcome, 'refused');
});

test('CV0-H 3: refusal malformed — a citation that does not fit the parameters', async () => {
  await refusalCase({ way: 'by-value', kind: 'malformed', location: { call: 2, column: 'value' }, expected: 'Stand-in refused (malformed): that citation does not fit the tool.' });
  await refusalCase({ way: 'by-number', kind: 'malformed', location: { call: 2, row: 0, column: 'value' }, expected: 'Stand-in refused (malformed): that citation does not fit the tool.' });
});

test('CV0-H 3: refusal no-such-call — a position that does not exist, or is not an earlier call', async () => {
  await refusalCase({ way: 'by-value', kind: 'no-such-call', location: { call: 9, column: 'value', where: { column: 'unique_key', value: '1' } }, expected: `Stand-in refused (no-such-call): call 9 is not an earlier call.${CALLS_WITH_ROWS}` });
  // Call 3 is the citing call itself.
  await refusalCase({ way: 'by-number', kind: 'no-such-call', location: { call: 3, row: 1, column: 'value' }, expected: `Stand-in refused (no-such-call): call 3 is not an earlier call.${CALLS_WITH_ROWS}` });
});

test('CV0-H 3: refusal site-step — a call of the site\'s own', async () => {
  await refusalCase({ way: 'by-number', kind: 'site-step', location: { call: 1, row: 1, column: 'value' }, expected: `Stand-in refused (site-step): call 1 is a step of this site.${CALLS_WITH_ROWS}` });
  // An earlier citing call is a site step too.
  const { replies } = await citeDrive({ way: 'by-number', cites: [{ citations: [ACCEPT['by-number']] }, { citations: [{ call: 3, row: 1, column: 'value' }] }] });
  assert.equal(replies[1], `Stand-in refused (site-step): call 3 is a step of this site.${CALLS_WITH_ROWS}`);
});

test('CV0-H 3: refusal failed-call — a call that failed', async () => {
  await refusalCase({ way: 'by-value', kind: 'failed-call', extra: [GET('4ijn-s7e5')], answers: [ROWS_TEXT, new Error('stand-in: source refused')], location: { call: 3, column: 'value', where: { column: 'unique_key', value: '1' } }, expected: `Stand-in refused (failed-call): call 3 failed.${CALLS_WITH_ROWS}` });
});

test('CV0-H 3: refusal not-rows — a whole result that is not rows', async () => {
  await refusalCase({ way: 'by-number', kind: 'not-rows', extra: [GET('4ijn-s7e5')], answers: [ROWS_TEXT, '{"count": 3}'], location: { call: 3, row: 1, column: 'count' }, expected: `Stand-in refused (not-rows): call 3 returned no rows.${CALLS_WITH_ROWS}` });
});

test('CV0-H 3: refusal no-such-column — the cited column, or by-value the where column, is not a key of the rows', async () => {
  const expected = 'Stand-in refused (no-such-column): the columns of call 2 are unique_key, name, value.';
  await refusalCase({ way: 'by-number', kind: 'no-such-column', location: { call: 2, row: 1, column: 'nope' }, expected });
  await refusalCase({ way: 'by-value', kind: 'no-such-column', location: { call: 2, column: 'value', where: { column: 'nope', value: '1' } }, expected });
});

test('CV0-H 3: refusal no-such-row — a row past the whole result', async () => {
  await refusalCase({ way: 'by-number', kind: 'no-such-row', location: { call: 2, row: 4, column: 'value' }, expected: 'Stand-in refused (no-such-row): call 2 has no row 4.' });
});

test('CV0-H 3: refusal no-match — no row has the where value, by exact string equality', async () => {
  await refusalCase({ way: 'by-value', kind: 'no-match', location: { call: 2, column: 'value', where: { column: 'name', value: 'Alpha' } }, expected: 'Stand-in refused (no-match): no row of call 2 has name = "Alpha".' });
  await refusalCase({ way: 'by-value', kind: 'no-match', location: { call: 2, column: 'value', where: { column: 'name', value: ' alpha' } }, expected: 'Stand-in refused (no-match): no row of call 2 has name = " alpha".' });
});

test('CV0-H 3: refusal several-matches — more than one row has the where value', async () => {
  await refusalCase({ way: 'by-value', kind: 'several-matches', location: { call: 2, column: 'value', where: { column: 'name', value: 'beta' } }, expected: 'Stand-in refused (several-matches): 2 rows of call 2 have name = "beta".' });
});

test('CV0-H 3: numbers run from 1 across the run, and an identical location reuses its number', async () => {
  const { replies, record } = await citeDrive({
    way: 'by-value',
    cites: [
      { citations: [{ call: 2, column: 'value', where: { column: 'unique_key', value: '2' } }, { call: 2, column: 'value', where: { column: 'unique_key', value: '3' } }] },
      // The same cell as the second above, named by another column of its row; then a new cell.
      { citations: [{ call: 2, column: 'value', where: { column: 'value', value: '30' } }, { call: 2, column: 'name', where: { column: 'unique_key', value: '1' } }] },
    ],
  });
  assert.deepEqual(replies, [
    'Stand-in accepted: [1] is 20 from call 2, row 2, column value.\nStand-in accepted: [2] is 30 from call 2, row 3, column value.',
    'Stand-in accepted: [2] is 30 from call 2, row 3, column value.\nStand-in accepted: [3] is "alpha" from call 2, row 1, column name.',
  ]);
  assert.deepEqual(record.accepted, [
    { n: 1, call: 2, row: 2, column: 'value', valueAsReturned: 20, where: { column: 'unique_key', value: '2' } },
    { n: 2, call: 2, row: 3, column: 'value', valueAsReturned: 30, where: { column: 'unique_key', value: '3' } },
    { n: 2, call: 2, row: 3, column: 'value', valueAsReturned: 30, where: { column: 'value', value: '30' } },
    { n: 3, call: 2, row: 1, column: 'name', valueAsReturned: 'alpha', where: { column: 'unique_key', value: '1' } },
  ]);
});

test('CV0-H 3: under by-number the transport numbers the rows the AI is shown; the kept whole result is the source\'s; a collision is passed unchanged and recorded', async () => {
  const numbered = await citeDrive({ way: 'by-number', cites: [{ citations: [ACCEPT['by-number']] }] });
  const shown = shownRows(toolMessage(numbered.bodies, 'c2'));
  assert.deepEqual(shown.map((r) => Object.keys(r)[0]), ['row_number', 'row_number', 'row_number'], 'the field is each row\'s first key');
  assert.deepEqual(shown.map((r) => r.row_number), [1, 2, 3]);
  assert.equal(numbered.cv0.keeper.get(2), ROWS_TEXT, 'the kept whole result is the source\'s, unnumbered');
  assert.deepEqual(numbered.result.rowNumberCollisions, []);

  const byValue = await citeDrive({ way: 'by-value', cites: [{ citations: [ACCEPT['by-value']] }] });
  assert.ok(shownRows(toolMessage(byValue.bodies, 'c2')).every((r) => !Object.hasOwn(r, 'row_number')), 'by-value numbers nothing');

  const already = JSON.stringify([{ row_number: 7, value: 1 }]);
  const collided = await citeDrive({ way: 'by-number', answers: [already], cites: [{ citations: [{ call: 2, row: 1, column: 'value' }] }] });
  assert.equal(withoutCallNumber(toolMessage(collided.bodies, 'c2')), already, 'passed unchanged');
  assert.deepEqual(collided.result.rowNumberCollisions, [{ call: 2, field: 'row_number' }]);
});

// --- 3. The three strain shapes ---

test('CV0-H 3 strain: a result with no column whose values all differ — by-value refuses several-matches, by-number accepts', async () => {
  const rows = [{ a: 'x', b: 1 }, { a: 'x', b: 2 }, { a: 'y', b: 2 }, { a: 'y', b: 1 }];
  for (const column of ['a', 'b']) {
    assert.ok(new Set(rows.map((r) => r[column])).size < rows.length, `premise: column ${column} repeats a value`);
    for (const row of rows) assert.ok(rows.filter((r) => r[column] === row[column]).length > 1, `premise: no ${column} value picks out one row`);
  }
  const text = JSON.stringify(rows);
  const byValue = await citeDrive({
    way: 'by-value',
    answers: [text],
    cites: [{ citations: [{ call: 2, column: 'b', where: { column: 'a', value: 'x' } }, { call: 2, column: 'a', where: { column: 'b', value: '2' } }] }],
  });
  assert.deepEqual(byValue.replies, ['Stand-in refused (several-matches): 2 rows of call 2 have a = "x".\nStand-in refused (several-matches): 2 rows of call 2 have b = "2".']);
  assert.deepEqual(byValue.record.accepted, []);
  const byNumber = await citeDrive({ way: 'by-number', answers: [text], cites: [{ citations: [{ call: 2, row: 2, column: 'b' }] }] });
  assert.deepEqual(byNumber.record.accepted, [{ n: 1, call: 2, row: 2, column: 'b', valueAsReturned: 2 }]);
});

test('CV0-H 3 strain: a value shown to the AI and present again past the cut — by-value refuses several-matches', async () => {
  const rows = Array.from({ length: 1000 }, (_, k) => ({ name: `name-${k + 1}`, value: 1000 + k, note: 'x'.repeat(40) }));
  rows[0].name = 'twin';
  rows[999].name = 'twin';
  const text = JSON.stringify(rows);
  assert.ok(text.length > APP_LIMITS.maxToolResultChars, 'premise: the result is over the bound');
  const { replies, record, bodies } = await citeDrive({ way: 'by-value', answers: [text], cites: [{ citations: [{ call: 2, column: 'value', where: { column: 'name', value: 'twin' } }] }] });
  const shown = shownRows(toolMessage(bodies, 'c2'));
  assert.ok(shown.length < rows.length, 'premise: the AI was shown part of the rows');
  assert.equal(shown.filter((r) => r.name === 'twin').length, 1, 'premise: the AI saw the value once');
  assert.equal(rows.filter((r) => r.name === 'twin').length, 2, 'premise: the whole result holds it twice');
  assert.deepEqual(replies, ['Stand-in refused (several-matches): 2 rows of call 2 have name = "twin".']);
  assert.deepEqual(record.refused, [{ reason: 'several-matches', location: { call: 2, column: 'value', where: { column: 'name', value: 'twin' } } }]);
});

test('CV0-H 3 strain: a result near the bound — by-number shows fewer rows than the same result unnumbered, and the row the AI names is the row read', async () => {
  const rowsOf = (n) => Array.from({ length: n }, (_, k) => ({ name: `r-${k + 1}`, value: 5000 + k, note: 'z'.repeat(30) }));
  const room = APP_LIMITS.maxToolResultChars - '[call 2]\n'.length;
  let n = 1;
  while (JSON.stringify(rowsOf(n + 1)).length <= room) n++;
  const rows = rowsOf(n);
  const text = JSON.stringify(rows);
  assert.ok(text.length <= room, 'premise: unnumbered, the whole result fits');

  const unnumbered = await citeDrive({ way: 'by-value', answers: [text], cites: [{ citations: [{ call: 2, column: 'value', where: { column: 'name', value: 'r-1' } }] }] });
  const shownUnnumbered = shownRows(toolMessage(unnumbered.bodies, 'c2'));
  assert.equal(shownUnnumbered.length, n, 'unnumbered, every row is shown');

  // The stand-in AI names the last row it was shown, by the number it was shown.
  let named;
  const nameLastShown = (body) => {
    const shown = shownRows(body.messages.filter((m) => m.role === 'tool').at(-1).content);
    named = shown.at(-1).row_number;
    return CITE({ citations: [{ call: 2, row: named, column: 'value' }] });
  };
  const numbered = await drive({ part: 2, way: 'by-number', turns: [LOAD, GET(), nameLastShown, ANSWER], answers: [text] });
  const shownNumbered = shownRows(toolMessage(numbered.bodies, 'c2'));
  assert.ok(shownNumbered.length < shownUnnumbered.length, `by-number shows ${shownNumbered.length} rows, unnumbered ${shownUnnumbered.length}`);
  assert.equal(named, shownNumbered.length, 'premise: the AI named the last row it was shown');
  assert.deepEqual(numbered.result.citing.accepted, [{ n: 1, call: 2, row: named, column: 'value', valueAsReturned: rows[named - 1].value }]);
  assert.equal(rows[named - 1].value, 5000 + named - 1);
});
