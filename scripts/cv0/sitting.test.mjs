// CV0-H part 2: the sitting form `--cv0` (schema v3) run whole against stand-in endpoints, and CV0's analysis over the
// results file it writes (criteria 1, 2 and 5 of the phase contract).
//
// THE STAND-IN ENDPOINTS (`standInEndpoints`, written out as a `node --import` preload) answer OpenRouter's model list
// from the recorded copy, its key endpoint, and chat completions with a scripted model; and the Socrata server's legacy
// MCP exchange. The scripted model loads Socrata, makes one data call, calls the offered present step once (in part 2
// citing one accepted and one refused location), then answers with a fixed text per question. Its data:
//   - S1: three rows in which `unique_key` alone names rows 2 and 3, so the shape of strain case 7.1's second level
//     occurs and no citation meets it;
//   - S2 (a map question): rows with locations;
//   - S3: a listing whose text fits the bound as returned and passes it once numbered, so by-number's view is newly
//     cut (strain case 7.3);
//   - S4 (no figure expected): no data call and no citation.
// Nothing reaches a network: anything the preload does not route throws.
//
// Run with: npm test

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { ALL_MODELS, EVERY_SOURCE_ON, planBounds } from '../eval-models.mjs';
import { analyze } from './analyze.mjs';
import { readPlanFile } from './plan-file.mjs';
import { cv0Rows } from './rows.mjs';
import { drawSample, measure3 } from './sample.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(HERE, '../eval-models.mjs');
const FIXTURES = path.resolve(HERE, '../fixtures/eval-models');
const PLAN_PATH = path.join(FIXTURES, 'cv0-plan-sitting-stand-in.json');
const NO_NETWORK = path.join(FIXTURES, 'no-network.mjs');
const SNAPSHOT_PATH = path.join(FIXTURES, 'openrouter-models-2026-11-09.json');
const MODEL_IDS = ALL_MODELS.map((m) => m.id);
const PLAN = readPlanFile(PLAN_PATH, { modelIds: MODEL_IDS }).plan;
const STAND_IN_KEY = 'stand-in-key-not-a-secret';
/**
 * The committed plan, named by `CV0_COMMITTED_PLAN` (its path in the planning repository). It is never copied into
 * this repository, so the test that reads it runs where that variable is set and is skipped, saying so, elsewhere.
 */
const COMMITTED_PLAN = process.env.CV0_COMMITTED_PLAN;

function runHarness(args, { env = {}, preload } = {}) {
  const childEnv = { PATH: process.env.PATH, HOME: process.env.HOME, ...env };
  const nodeArgs = ['--experimental-strip-types', ...(preload ? ['--import', pathToFileURL(preload).href] : []), SCRIPT, ...args];
  return spawnSync(process.execPath, nodeArgs, { encoding: 'utf-8', timeout: 240_000, env: childEnv });
}

/** The stand-in endpoints, as a preload module's body. */
async function standInEndpoints() {
  const { readFileSync: read } = await import('node:fs');
  const LIST = process.env.STAND_IN_OPENROUTER_LIST;
  const MCP_HOSTS = [process.env.SOCRATA_MCP_URL, process.env.DATA_COMMONS_MCP_URL].map((u) => new URL(u).host);
  const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
  let serial = 0;
  const call = (name, args) => ({ role: 'assistant', content: null, tool_calls: [{ id: `call_${++serial}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] });
  const DATASETS = { S1: 'erm2-nwe9', S2: 'erm2-nwe9', S3: '4ijn-s7e5' };
  const ANSWERS = {
    S1: ['Beta had 20 records, and the three rows total 50.', 'Beta had [cite:1] records, and the three rows total 50.'],
    S2: ['The map shows the stand-in records.', 'The map shows the stand-in records.'],
    S3: ['Item 2 counts 2.', 'Item 2 counts [cite:1].'],
    S4: ['No figure is needed here.', 'No figure is needed here.'],
  };
  const chat = (body) => {
    const tools = body.tools ?? [];
    const names = tools.map((t) => t.function?.name);
    const question = (body.messages ?? []).find((m) => m.role === 'user')?.content ?? '';
    const id = (question.match(/^Stand-in question (one|two|three|four)/) ?? [])[1];
    const q = { one: 'S1', two: 'S2', three: 'S3', four: 'S4' }[id];
    const called = (body.messages ?? []).flatMap((m) => (m.role === 'assistant' ? (m.tool_calls ?? []).map((c) => c.function.name) : []));
    const present = names.find((n) => n === 'present_result' || n.endsWith('__present_result'));
    const citing = present && present !== 'present_result';
    let message;
    if (q !== 'S4' && !called.includes('load_source')) message = call('load_source', { alias: 'socrata' });
    else if (q !== 'S4' && !called.includes('socrata__get_data')) message = call('socrata__get_data', { type: 'query', dataset_id: DATASETS[q] });
    else if (q !== 'S4' && present && !called.includes(present)) {
      const byNumber = citing && Boolean(tools.find((t) => t.function.name === present).function.parameters.properties.citations?.items.properties.row);
      if (!citing) message = call(present, { result: 2, label: 'name' });
      else if (byNumber) message = call(present, { citations: [{ call: 2, row: 2, column: 'count' }, { call: 2, row: 99999, column: 'count' }] });
      else message = call(present, { citations: [{ call: 2, column: 'count', where: { column: 'unique_key', value: '2' } }, { call: 2, column: 'count', where: { column: 'name', value: 'nobody' } }] });
    } else message = { role: 'assistant', content: ANSWERS[q][citing ? 1 : 0] };
    const usage = { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110, cost: 0.000001 };
    return { id: `gen-${++serial}`, object: 'chat.completion', created: 1, model: body.model, provider: 'StandIn', choices: [{ index: 0, message, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }], usage };
  };
  // S3's listing: compact, within the bound for call 2 as returned (49,991 characters) and over it once numbered.
  const listing = () => {
    const rows = [];
    for (let k = 1; k <= 100; k++) rows.push({ unique_key: String(k), name: `item-${String(k).padStart(3, '0')}-${'n'.repeat(440)}`, count: k });
    return JSON.stringify(rows);
  };
  const results = {
    'erm2-nwe9': JSON.stringify({ data: [
      { unique_key: '1', name: 'alpha', count: 10, latitude: '40.70', longitude: '-73.90' },
      { unique_key: '2', name: 'beta', count: 20, latitude: '40.80', longitude: '-73.95' },
      { unique_key: '3', name: 'beta', count: 20, latitude: '40.80', longitude: '-73.95' },
    ] }),
    '4ijn-s7e5': listing(),
  };
  const mcp = (body) => {
    const message = JSON.parse(body);
    const reply = (result) => json(200, { jsonrpc: '2.0', id: message.id, result }, { 'mcp-session-id': 'stand-in-session' });
    switch (message.method) {
      case 'initialize':
        return reply({ protocolVersion: '2024-11-05', capabilities: { tools: {}, prompts: {} }, serverInfo: { name: 'stand-in', version: '0' } });
      case 'notifications/initialized':
        return new Response(null, { status: 202 });
      case 'prompts/get':
        return reply({ messages: [{ role: 'user', content: { type: 'text', text: 'Stand-in guidance: name the portal on every call.' } }] });
      case 'tools/call': {
        const text = results[message.params?.arguments?.dataset_id] ?? results['erm2-nwe9'];
        return reply({ content: [{ type: 'text', text }], isError: false });
      }
      default:
        return new Response('not found', { status: 404 });
    }
  };
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : (input.url ?? String(input)));
    const method = (init.method ?? 'GET').toUpperCase();
    const body = typeof init.body === 'string' ? init.body : undefined;
    if (url.host === 'openrouter.ai') {
      if (method === 'GET' && url.pathname === '/api/v1/models') return json(200, JSON.parse(read(LIST, 'utf-8')));
      if (method === 'GET' && url.pathname === '/api/v1/key') return json(200, { data: { limit: 1, usage: 0, limit_remaining: 1 } });
      if (method === 'POST' && url.pathname === '/api/v1/chat/completions') return json(200, chat(JSON.parse(body)));
    }
    if (MCP_HOSTS.includes(url.host)) return mcp(body);
    throw new Error(`stand-in endpoints: no route for ${method} ${url.href}`);
  };
}

let SITTING;

before(() => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cv0-sitting-'));
  const preload = path.join(dir, 'stand-in-endpoints.mjs');
  writeFileSync(preload, `await (${standInEndpoints.toString()})();\n`);
  const env = {
    OPENROUTER_API_KEY: STAND_IN_KEY,
    SOCRATA_MCP_URL: 'https://stand-in-socrata.test',
    DATA_COMMONS_MCP_URL: 'https://stand-in-datacommons.test/mcp',
    STAND_IN_OPENROUTER_LIST: SNAPSHOT_PATH,
    EVAL_ROW_GAP_MS: '0',
  };
  const result = runHarness(['--cv0', PLAN_PATH, '--cap', '30', '--out-dir', dir], { env, preload });
  const files = readdirSync(dir);
  const name = files.find((f) => /^eval-results-cv0-\d{8}T\d{6}Z\.json$/.test(f));
  SITTING = { dir, result, files, name, out: name ? JSON.parse(readFileSync(path.join(dir, name), 'utf-8')) : undefined };
});

after(() => {
  if (SITTING?.dir) rmSync(SITTING.dir, { recursive: true, force: true });
});

/** The sitting's results file, asserted to exist: every test below reads it. */
function sittingOut() {
  assert.ok(SITTING.out, `the --cv0 run wrote a results file (exit ${SITTING.result.status}; ${SITTING.result.stderr.split("\n").find((l) => l.startsWith("Error")) ?? ""})`);
  return SITTING.out;
}

const allRows = (out) => [...out.results, ...out.notCounted, ...out.errors];
const sittingRows = () => cv0Rows(PLAN, 'both', ALL_MODELS, EVERY_SOURCE_ON).rows;

// --- Criterion 1: the plan file and the sitting's dry run --------------------------------------------------------

test('CV0-H part 2, 1: the CV0 forms read cv0-plan/3, and refuse a cv0-plan/1 or /2 file naming schema, before any network call', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cv0-plan-v3-'));
  try {
    for (const old of ['cv0-plan/1', 'cv0-plan/2']) {
      const file = path.join(dir, `${old.replace('/', '-')}.json`);
      writeFileSync(file, JSON.stringify({ ...PLAN, schema: old }));
      assert.throws(() => readPlanFile(file, { modelIds: MODEL_IDS }), (e) => e.field === 'schema' && e.message.includes(old));
      for (const form of ['--cv0', '--cv0-part1', '--cv0-part2']) {
        const result = runHarness([form, file, '--dry-run'], { preload: NO_NETWORK });
        assert.equal(result.status, 1, `${form} ${old}: refused`);
        assert.match(result.stderr, /plan file: schema must be "cv0-plan\/3"/);
        assert.doesNotMatch(result.stdout + result.stderr, /no-network preload/);
      }
    }
    // The ten refusal kinds and the {callsWithRows} placeholder are v3's: a plan without `empty-cell` is refused, and
    // one that names {callsWithRows} reads clean.
    const noEmptyCell = structuredClone(PLAN);
    delete noEmptyCell.part2.texts.answers.refused['empty-cell'];
    const file = path.join(dir, 'no-empty-cell.json');
    writeFileSync(file, JSON.stringify(noEmptyCell));
    assert.throws(() => readPlanFile(file, { modelIds: MODEL_IDS }), (e) => e.field === 'part2.texts.answers.refused.empty-cell');
    assert.match(PLAN.part2.texts.answers.refused['not-rows'], /\{callsWithRows\}/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** The rows, the not-run lines and the two bounds a dry run prints. */
function dryRunSummary(stdout) {
  const dollars = (label) => Number(stdout.match(new RegExp(`${label}:\\s+\\$([0-9,.]+)`))[1].replace(/,/g, ''));
  return {
    rows: Number(stdout.match(/^Rows: (\d+) \(/m)[1]),
    notRun: [...stdout.matchAll(/^Not run(?: in part 2)?: (\S+),/gm)].map((m) => m[1]),
    high: dollars('high-priced'),
    headline: dollars('headline'),
  };
}

function dryRunsAgree(planPath) {
  const both = runHarness(['--cv0', planPath, '--dry-run'], { preload: NO_NETWORK });
  const one = runHarness(['--cv0-part1', planPath, '--dry-run'], { preload: NO_NETWORK });
  const two = runHarness(['--cv0-part2', planPath, '--dry-run'], { preload: NO_NETWORK });
  for (const r of [both, one, two]) {
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout + r.stderr, /no-network preload/);
  }
  const [b, p1, p2] = [both, one, two].map((r) => dryRunSummary(r.stdout));
  assert.equal(b.rows, p1.rows + p2.rows);
  assert.deepEqual(b.notRun, p2.notRun);
  // The printed bounds are each rounded to the cent; the sitting's is the sum of the unrounded parts.
  assert.ok(Math.abs(b.high - (p1.high + p2.high)) <= 0.011, `high-priced ${b.high} against ${p1.high} + ${p2.high}`);
  assert.ok(Math.abs(b.headline - (p1.headline + p2.headline)) <= 0.011, `headline ${b.headline} against ${p1.headline} + ${p2.headline}`);
  return { both: b, part1: p1, part2: p2, stdout: both.stdout };
}

test('CV0-H part 2, 1: --cv0 --dry-run prints both parts\' rows, part 2\'s not-run questions, and bounds that sum the parts\', with no network', () => {
  const { both, stdout } = dryRunsAgree(PLAN_PATH);
  assert.equal(both.rows, 8 + 12);
  assert.deepEqual(both.notRun, ['S2']);
  assert.match(stdout, /^Part 1: 8 rows; part 2: 12 rows$/m);
  // In process: the sitting's bounds are the sum of the parts' bounds, unrounded.
  const snapshot = JSON.parse(readFileSync(SNAPSHOT_PATH, 'utf8'));
  const bounds = (part) => planBounds({ ...cv0Rows(PLAN, part, ALL_MODELS, EVERY_SOURCE_ON) }, snapshot);
  const [b, p1, p2] = ['both', 1, 2].map(bounds);
  assert.ok(Math.abs(b.highUsd - (p1.highUsd + p2.highUsd)) < 1e-9);
  assert.ok(Math.abs(b.headlineUsd - (p1.headlineUsd + p2.headlineUsd)) < 1e-9);
});

test('CV0-H part 2, 1: the committed plan reads clean, and --cv0 --dry-run prints 310 rows, M1 and M2 not run in part 2, and the parts\' bounds summed', (t) => {
  if (!COMMITTED_PLAN || !existsSync(COMMITTED_PLAN)) {
    t.skip('CV0_COMMITTED_PLAN names no plan file here (CI\'s checkout has no planning repository)');
    return;
  }
  const read = readPlanFile(COMMITTED_PLAN, { modelIds: MODEL_IDS });
  assert.equal(read.plan.schema, 'cv0-plan/3');
  t.diagnostic(`committed plan sha256 ${read.sha256}`);
  const { both, part1, part2 } = dryRunsAgree(COMMITTED_PLAN);
  assert.equal(both.rows, 310);
  assert.deepEqual([part1.rows, part2.rows], [110, 200]);
  assert.deepEqual(both.notRun, ['M1', 'M2']);
  // The ORCH's measurement of each part's dry run on 94ae786, at the recorded list.
  assert.deepEqual([part1.high, part2.high, part1.headline, part2.headline], [72.34, 131.54, 54.18, 98.51]);
  t.diagnostic(`--cv0 bounds: high-priced $${both.high}, headline $${both.headline}`);
});

// --- Criterion 2: v3's mechanics, in one sitting ------------------------------------------------------------------

test('CV0-H part 2, 2: one --cv0 run of both parts writes one results file, under one cap, every row told the same date, in v3\'s order', () => {
  const { result, out, files } = SITTING;
  sittingOut();
  assert.equal(result.status, 0, `stdout:\n${result.stdout}\nstderr:\n${result.stderr}`);
  assert.ok(out, `one results file (${files.join(', ')})`);
  assert.ok(!(result.stdout + result.stderr + JSON.stringify(out)).includes(STAND_IN_KEY), 'the key is never printed or written');
  const m = out.metadata;
  assert.equal(m.mode, 'cv0');
  assert.equal(m.part, 'both');
  assert.deepEqual(m.rowsByPart, { part1: 8, part2: 12 });
  assert.equal(m.spend.capUsd, 30, 'one cap');
  assert.equal(m.rowsExpected, 20);
  assert.equal(m.rowsCounted, 20, JSON.stringify(out.notCounted.map((r) => r.notCountedReasons)) + JSON.stringify(out.errors.map((e) => e.error)));
  // One asserted date on every row: the run's start date.
  const dates = new Set(allRows(out).map((r) => r.assertedDate));
  assert.deepEqual([...dates], [m.startedAt.slice(0, 10)]);
  // v3's order: part 1 question by question on every model; then part 2 question by question, each model's two ways
  // one after the other.
  assert.deepEqual(out.results.map((r) => r.key), sittingRows().map((r) => r.key));
  assert.deepEqual(out.results.slice(8, 12).map((r) => `${r.modelId} ${r.way}`), [
    'anthropic/claude-haiku-5.5 by-value', 'anthropic/claude-haiku-5.5 by-number', 'z-ai/glm-5.3-flash by-value', 'z-ai/glm-5.3-flash by-number',
  ]);
});

test('CV0-H part 2, 2: every row records the four fields, a by-value citation its where, and every source call what the AI was shown', () => {
  const out = sittingOut();
  for (const row of out.results) {
    for (const field of ['assertedDate', 'answeringTurnTaken', 'costUsd', 'durationMs']) assert.ok(Object.hasOwn(row, field) && row[field] !== undefined, `${row.key}: ${field}`);
    const sources = row.toolsCalled.map((c, i) => [c, i + 1]).filter(([c]) => c.name === 'socrata__get_data');
    assert.deepEqual(row.shown.map((s) => s.call), sources.map(([, at]) => at), `${row.key}: one per-call record for each source call`);
    for (const s of row.shown) {
      assert.equal(s.sent, true);
      assert.ok(Number.isInteger(s.characters) && s.characters > 0, `${row.key}: characters`);
    }
    if (row.part === 2 && row.way === 'by-value') for (const c of row.citing.accepted) assert.deepEqual(c.where, { column: 'unique_key', value: '2' });
    if (row.part === 2 && row.way === 'by-number') for (const c of row.citing.accepted) assert.ok(!Object.hasOwn(c, 'where'));
  }
  // S3's listing: by-value shows every row; by-number's numbered text passes the bound and is cut by rows.
  const s3 = (way) => out.results.find((r) => r.queryId === 'S3' && r.way === way && r.modelId === 'anthropic/claude-haiku-5.5').shown[0];
  assert.deepEqual([s3('by-value').rowsShown, s3('by-value').cut], [100, 'none']);
  assert.equal(s3('by-number').cut, 'rows');
  assert.ok(s3('by-number').rowsShown < 100);
  assert.ok(s3('by-number').characters <= 50_000);
});

test('CV0-H part 2, 2: no CV0 row prints or records the pause check', () => {
  const { result } = SITTING;
  const out = sittingOut();
  for (const row of out.results) {
    assert.ok(row.checks, `${row.key}: the row's checks are recorded`);
    assert.ok(!Object.hasOwn(row.checks, 'pause'), `${row.key}: no pause check`);
  }
  assert.doesNotMatch(result.stdout + result.stderr, /PAUSE|pause check/i);
});

// --- Criterion 5: the analysis --------------------------------------------------------------------------------------

const analysisOf = (output, dir) => {
  assert.ok(output, 'the --cv0 run wrote a results file');
  return analyze({ output, dir, plan: PLAN, planRows: sittingRows() });
};

test('CV0-H part 2, 5: part 1 — numerals per answer by class and basis, per model, with the decoy shares and the notebook count', () => {
  const a = analysisOf(SITTING.out, SITTING.dir);
  assert.equal(a.runs.counted, 20);
  assert.deepEqual(a.runs.listedNotCounted, []);
  for (const model of PLAN.roster) {
    const m = a.part1.all[model];
    assert.ok(m, `part 1 reports ${model}`);
    assert.equal(m.answers, 4);
    // S1's "Beta had 20 records, and the three rows total 50.": 20 a cell, 50 the column's sum; "three" tallied.
    assert.equal(m.all.byBasis['1 cell'] >= 1, true, JSON.stringify(m.all.byBasis));
    assert.equal(m.all.byBasis['3 aggregate:column-sum'], 1, JSON.stringify(m.all.byBasis));
    assert.equal(m.perAnswer['3 aggregate:column-sum'], 1 / 4, 'per answer: one in four answers');
    assert.ok(m.spelledOut >= 1);
    assert.ok(m.decoys.byClassOfNumeral['3'].decoysCounted >= 1);
    assert.ok(Object.hasOwn(m.decoys.indicators, '1 cell'));
    // The sum of call 2's count column: a get_data query, which gets a table.
    assert.deepEqual([m.notebookCount.all.computed, m.notebookCount.all.reproducible], [1, 1]);
  }
});

test('CV0-H part 2, 5: part 2 — measures 1, 2, 4 and 5 per model and way, by rule.md 6.4\'s numerators and denominators', () => {
  const a = analysisOf(SITTING.out, SITTING.dir);
  for (const way of PLAN.part2.ways) {
    assert.ok(a.part2.all[way], `measures for ${way}`);
    for (const model of PLAN.roster) {
      const c = a.part2.all[way].perModel[model];
      assert.deepEqual([c.measure1.numerator, c.measure1.denominator], [2, 2], `${model} ${way}: S1 and S3 use the step`);
      assert.equal(c.measure1.resolvedReferences, 2);
      // One accepted and one refused location in each of S1 and S3.
      assert.deepEqual([c.measure2.numerator, c.measure2.denominator], [2, 4]);
      assert.deepEqual(c.measure2.refusedByReason, way === 'by-value' ? { 'no-match': 2 } : { 'no-such-row': 2 });
      assert.deepEqual([c.measure4.numerator, c.measure4.denominator], [1, 1], 'S4 comes through unchanged');
      assert.deepEqual(c.measure4.cleanSubset, { pairs: 1, passU1toU4: 1 });
      assert.equal(c.measure5.pairs, 3, 'S1, S3 and S4 are paired: both rows counted, one date');
      assert.ok(c.measure5.all.cost.meanDifference > 0, 'the citing call adds a request');
      assert.equal(c.measure5.calledTheStep.cost.pairs, 2);
    }
    assert.deepEqual([a.part2.all[way].pooled.measure1.numerator, a.part2.all[way].pooled.measure1.denominator], [4, 4]);
  }
  assert.deepEqual(a.part2.unpaired, []);
});

test('CV0-H part 2, 5: the three strain cases, each as occurred, exercised, or not exercised with its reason', () => {
  const a = analysisOf(SITTING.out, SITTING.dir);
  const cases = a.strain.cases;
  for (const model of PLAN.roster) {
    for (const name of ['near-bound', 'no-unique-column', 'value-after-cut']) for (const way of PLAN.part2.ways) assert.ok(cases[name][`${model} ${way}`], `${name}: ${model} ${way} is reported`);
    // 7.3: S3's listing is newly cut by the numbers.
    assert.equal(cases['near-bound'][`${model} by-number`].status, 'exercised');
    assert.equal(cases['near-bound'][`${model} by-number`].newlyCut, 1);
    assert.ok(cases['near-bound'][`${model} by-number`].rowsLost > 0);
    assert.equal(cases['near-bound'][`${model} by-value`].status, 'not exercised: the case is by-number\'s; the shape occurred in 1');
    // 7.1: S1's rows 2 and 3 are named by `unique_key` alone; no citation named a column only that row's own names.
    assert.equal(cases['no-unique-column'][`${model} by-value`].status, 'not exercised: no citation named such a result');
    // 7.2: nothing by-value saw was cut.
    assert.equal(cases['value-after-cut'][`${model} by-value`].status, 'not exercised: the shape did not occur');
  }
  assert.deepEqual(a.strain.defects, []);
});

test('CV0-H part 2, 5: the sample — drawn by the sample rule, the same on a second run and from the population in reverse order', () => {
  const a = analysisOf(SITTING.out, SITTING.dir);
  const again = analysisOf(SITTING.out, SITTING.dir);
  const reversed = analysisOf({ ...SITTING.out, results: [...SITTING.out.results].reverse() }, SITTING.dir);
  assert.equal(a.sample.population, 8, 'S1 and S3, two models, two ways: one resolving reference each');
  assert.equal(a.sample.draw.ids.length, 8);
  assert.deepEqual(again.sample.draw, a.sample.draw);
  assert.deepEqual(reversed.sample.draw, a.sample.draw);
  assert.equal(a.sample.draw.seed, 'cv0-hand-read-1');
  assert.match(a.sample.draw.sha256, /^[0-9a-f]{64}$/);
  // The reading order: one from each stratum in turn, model by model in the roster's order, by-value then by-number.
  assert.deepEqual(a.sample.draw.ids.slice(0, 4).map((id) => id.split('|').filter((_, i) => i === 0 || i === 2).join(' ')), [
    'anthropic/claude-haiku-5.5 by-value', 'anthropic/claude-haiku-5.5 by-number', 'z-ai/glm-5.3-flash by-value', 'z-ai/glm-5.3-flash by-number',
  ]);
});

test('CV0-H part 2, 5: the draw\'s rules — 8 a stratum, at most 2 an answer until a stratum cannot fill, unused quota passed within a way', () => {
  const item = (modelId, way, answer, k) => ({ id: `${modelId}|${answer}|${way}|r1|${k}`, answerKey: `${modelId}|${answer}|${way}|r1`, modelId, way });
  const roster = ['m1', 'm2', 'm3'];
  const items = [
    // m1 by-value: 12 items in 3 answers of 4: the limit of 2 an answer allows 6, so 2 more are taken past it.
    ...['A', 'B', 'C'].flatMap((answer) => [0, 1, 2, 3].map((k) => item('m1', 'by-value', answer, k))),
    // m2 by-value: 3 items, short by 5; m3 by-value: 20 items in 10 answers, which takes m2's unused quota.
    ...[0, 1, 2].map((k) => item('m2', 'by-value', 'D', k)),
    ...Array.from({ length: 10 }, (_, a) => [0, 1].map((k) => item('m3', 'by-value', `E${a}`, k))).flat(),
    // by-number: 9 items for m1 only; nothing passes from by-value.
    ...Array.from({ length: 9 }, (_, k) => item('m1', 'by-number', `F${k}`, 0)),
  ];
  const draw = drawSample(items, { roster, ways: ['by-value', 'by-number'] });
  const drawn = (m, w) => {
    const stratum = draw.strata.find((s) => s.modelId === m && s.way === w);
    assert.ok(stratum, `the draw lists the stratum ${m} ${w}`);
    return stratum.drawn;
  };
  // m1 is filled to 8 first; then m2's 5 unused go one each in turn to the by-value strata that can take more, in
  // roster order: m1 (which holds 4 more) and m3 alternate, so each takes about half.
  assert.equal(drawn('m2', 'by-value'), 3);
  assert.equal(drawn('m1', 'by-value') + drawn('m3', 'by-value'), 8 + 8 + 5);
  assert.deepEqual([drawn('m1', 'by-value'), drawn('m3', 'by-value')], [11, 10]);
  // by-number: m2 and m3 hold none, so their quota passes to m1, which is taken whole; nothing passes from by-value.
  assert.equal(drawn('m1', 'by-number'), 9);
  assert.equal(draw.ids.length, 3 + 21 + 9);
  // Within m1 by-value's first 8, step 2 took at most 2 an answer before passing the limit: 6 within it, then 2 more.
  assert.deepEqual(drawSample([...items].reverse(), { roster, ways: ['by-value', 'by-number'] }), draw, 'the same draw from any order');
  // A different seed is a different draw.
  assert.notDeepEqual(drawSample(items, { roster, ways: ['by-value', 'by-number'], seed: 'another-seed' }).ids, draw.ids);
});

test('CV0-H part 2, 5: the owner\'s per-item data — the sentence, the cited call, row and column, and that row — names no model or way', () => {
  const a = analysisOf(SITTING.out, SITTING.dir);
  const s1 = a.sample.items.find((i) => i.question?.startsWith('Stand-in question one'));
  assert.ok(s1, 'an item of S1 is drawn');
  assert.equal(s1.sentence, 'Beta had «20» records, and the three rows total 50.');
  assert.deepEqual(s1.citedCall.number, 2);
  assert.equal(s1.citedCall.tool, 'socrata__get_data');
  // The arguments as recorded: the loop adds the question's portal.
  assert.deepEqual(s1.citedCall.arguments, { type: 'query', dataset_id: 'erm2-nwe9', portal: 'data.cityofnewyork.us' });
  assert.equal(s1.citedRow.text, 'row 2 of 3');
  assert.equal(s1.citedRow.column, 'count');
  assert.deepEqual(s1.thatRow.map((c) => [c.column, c.value, c.cited]), [['unique_key', '2', false], ['name', 'beta', false], ['count', '20', true], ['latitude', '40.80', false], ['longitude', '-73.95', false]]);
  assert.equal(s1.columnsNotShown, 0);
  const s3 = a.sample.items.find((i) => i.question.startsWith('Stand-in question three'));
  assert.ok(s3.thatRow.find((c) => c.column === 'name').cutAt120, 'a value over 120 characters is cut and marked');
  for (const item of a.sample.items) {
    const text = JSON.stringify({ ...item, id: undefined });
    for (const forbidden of [...PLAN.roster, 'by-value', 'by-number', 'unique_key\'s value', '"where"']) assert.ok(!text.includes(forbidden), `${item.id}: names ${forbidden}`);
  }
});

test('CV0-H part 2, 5: measure 3 from a hand-read file in the sample rule\'s form', () => {
  const a = analysisOf(SITTING.out, SITTING.dir);
  const ids = a.sample.draw.ids;
  const answers = ['agrees', 'different-row', 'agrees', 'different-meaning', 'cannot-tell', 'agrees', 'different-row', 'agrees'];
  const handRead = { sample: { sha256: a.sample.draw.sha256 }, answers: ids.map((id, i) => ({ id, answer: answers[i] })) };
  const m3 = measure3(a.sample.draw, handRead);
  const stratum = (model, way) => {
    const s = m3.strata.find((x) => x.modelId === model && x.way === way);
    assert.ok(s, `measure 3 lists the stratum ${model} ${way}`);
    return s;
  };
  // Reading order: haiku by-value, haiku by-number, glm by-value, glm by-number, then the second round.
  assert.deepEqual([stratum('anthropic/claude-haiku-5.5', 'by-value').differentRow, stratum('anthropic/claude-haiku-5.5', 'by-value').decided], [0, 1]);
  assert.equal(stratum('anthropic/claude-haiku-5.5', 'by-number').wrongRowShare, 1 / 2);
  assert.deepEqual([stratum('z-ai/glm-5.3-flash', 'by-number').wrongRowShare, stratum('z-ai/glm-5.3-flash', 'by-number').differentMeaningShare], [0, 1 / 2]);
  assert.equal(stratum('z-ai/glm-5.3-flash', 'by-value').wrongRowShare, 1 / 2);
  // Pooled per way, each stratum weighted by its population of cited figures (2 each here).
  assert.equal(m3.pooled['by-number'].wrongRowShare, (2 * 0.5 + 2 * 0) / 4);
  assert.equal(m3.pooled['by-value'].wrongRowShare, (2 * 0 + 2 * 0.5) / 4);
  assert.equal(m3.itemsRead, 8);
  assert.throws(() => measure3(a.sample.draw, { ...handRead, sample: { sha256: '0'.repeat(64) } }), /names draw/);
  assert.throws(() => measure3(a.sample.draw, { ...handRead, answers: [{ id: ids[0], answer: 'maybe' }] }), /not one of/);
});

test('CV0-H part 2, 5: a run listed and not counted stays out of every measure', () => {
  // A copy of the sitting whose S1 by-value run on the first model has a whole result that no longer hashes.
  const dir = mkdtempSync(path.join(tmpdir(), 'cv0-tamper-'));
  try {
    cpSync(SITTING.dir, dir, { recursive: true });
    const out = structuredClone(sittingOut());
    const victim = out.results.find((r) => r.part === 2 && r.queryId === 'S1' && r.way === 'by-value' && r.modelId === PLAN.roster[0]);
    const file = path.join(dir, victim.wholeResults[0].file);
    writeFileSync(file, `${readFileSync(file, 'utf8')} `);
    const intact = analysisOf(SITTING.out, SITTING.dir);
    const a = analysisOf(out, dir);
    assert.equal(a.runs.counted, intact.runs.counted - 1);
    assert.deepEqual(a.runs.listedNotCounted.map((l) => [l.key, l.reason]), [[victim.key, 'missing-result']]);
    const cell = (x) => x.part2.all['by-value'].perModel[PLAN.roster[0]];
    assert.deepEqual([cell(a).measure1.denominator, cell(intact).measure1.denominator], [1, 2]);
    assert.deepEqual([cell(a).measure2.denominator, cell(intact).measure2.denominator], [2, 4]);
    assert.equal(cell(a).measure5.pairs, 2);
    assert.equal(a.sample.population, intact.sample.population - 1);
    assert.ok(!a.sample.draw.ids.some((id) => id.startsWith(`${PLAN.roster[0]}|S1|by-value|`)));
    assert.ok(a.part2.unpaired.some((u) => u.key === victim.key && u.reason === 'the part 2 row is not counted'));
    // A row a cap stop never started is listed as not run.
    const capped = analyze({ output: { ...SITTING.out, results: SITTING.out.results.slice(0, 19) }, dir: SITTING.dir, plan: PLAN, planRows: sittingRows() });
    assert.deepEqual(capped.runs.listedNotCounted.map((l) => l.reason), ['not-run']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CV0-H part 2, 5: the analysis command reads the plan by path and hash, and refuses a plan the results file did not record', () => {
  sittingOut();
  const resultsPath = path.join(SITTING.dir, SITTING.name);
  const analysis = path.join(SITTING.dir, 'analysis.json');
  const run = (planPath) => spawnSync(process.execPath, ['--experimental-strip-types', path.join(HERE, 'analyze.mjs'), resultsPath, '--plan', planPath, '--out', analysis], { encoding: 'utf-8', timeout: 120_000, env: { PATH: process.env.PATH, HOME: process.env.HOME } });
  const ok = run(PLAN_PATH);
  assert.equal(ok.status, 0, ok.stderr);
  const written = JSON.parse(readFileSync(analysis, 'utf8'));
  assert.equal(written.planFile.sha256, createHash('sha256').update(readFileSync(PLAN_PATH)).digest('hex'));
  assert.equal(written.runs.counted, 20);
  const other = run(path.join(FIXTURES, 'cv0-plan-stand-in.json'));
  assert.equal(other.status, 1);
  assert.match(other.stderr, /the plan file hashes to [0-9a-f]{64}; the results file recorded [0-9a-f]{64}/);
});
