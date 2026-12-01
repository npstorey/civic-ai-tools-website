// CV0-H criterion 5: the two new forms, `--cv0-part1 <plan file>` and `--cv0-part2 <plan file>`, run as an operator
// runs them, as child processes of `scripts/eval-models.mjs`.
//
//   - each reads its plan file by path and refuses one that fails the schema, naming the field, before anything else;
//   - each dry run prints its rows, each row's first request and both bounds, under a preload that throws on any
//     network attempt (`scripts/fixtures/eval-models/no-network.mjs`);
//   - `--cap` is required for the form that calls a model, refused before any network call;
//   - a whole run of each part against stand-in endpoints (`standInEndpoints` below, loaded with `node --import`)
//     writes a results file that records the plan file's sha256, and each counted row's whole results beside it,
//     whose bytes hash to what the row records.
//
// The stand-in endpoints live in this test file: they answer `tools/call`, and as a tracked module of their own they
// would be read as a sender by `src/lib/mcp/tool-call-senders.test.ts`.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(HERE, '../eval-models.mjs');
const FIXTURES = path.resolve(HERE, '../fixtures/eval-models');
const PLAN_PATH = path.join(FIXTURES, 'cv0-plan-stand-in.json');
const PLAN_SHA256 = createHash('sha256').update(readFileSync(PLAN_PATH)).digest('hex');
const NO_NETWORK = path.join(FIXTURES, 'no-network.mjs');
const SNAPSHOT_PATH = path.join(FIXTURES, 'openrouter-models-2026-11-09.json');
const STAND_IN_KEY = 'sk-or-stand-in-MUST-NOT-APPEAR-8370';

function runHarness(args, { env = {}, preload } = {}) {
  const childEnv = { PATH: process.env.PATH, HOME: process.env.HOME, ...env };
  const nodeArgs = ['--experimental-strip-types', ...(preload ? ['--import', pathToFileURL(preload).href] : []), SCRIPT, ...args];
  return spawnSync(process.execPath, nodeArgs, { encoding: 'utf-8', timeout: 120_000, env: childEnv });
}

const scratch = () => mkdtempSync(path.join(tmpdir(), 'cv0-cli-'));

/** The stand-in plan with one change. */
function planWith(dir, mutate) {
  const plan = JSON.parse(readFileSync(PLAN_PATH, 'utf-8'));
  mutate(plan);
  const file = path.join(dir, 'plan.json');
  writeFileSync(file, JSON.stringify(plan));
  return file;
}

test('CV0-H 5: each part\'s dry run prints the plan file\'s sha256, its rows, each first request and both bounds, with no network', () => {
  for (const part of ['part1', 'part2']) {
    const result = runHarness([`--cv0-${part}`, PLAN_PATH, '--dry-run'], { preload: NO_NETWORK });
    const out = result.stdout;
    assert.equal(result.status, 0, `${part}\nstdout:\n${out}\nstderr:\n${result.stderr}`);
    assert.doesNotMatch(result.stdout + result.stderr, /no-network preload/);
    assert.match(out, new RegExp(`=== Dry run \\(cv0-${part}\\): no network call is made ===`));
    assert.match(out, new RegExp(`Plan file sha256: ${PLAN_SHA256}`));
    assert.match(out, /Ceiling, every row at the app's limits, high-priced: \$\d+\.\d\d/);
    assert.match(out, /Ceiling, every row at the app's limits, headline: {4}\$\d+\.\d\d/);
    const firstRequests = out.split('\n').filter((line) => /^ {2}\[\d+\] /.test(line));
    if (part === 'part1') {
      assert.match(out, /\nRows: 6\n/);
      assert.equal(firstRequests.length, 6);
      assert.ok(firstRequests.filter((l) => / S2 /.test(l)).every((l) => l.includes('tools [load_source, present_result]')), 'the map question offers the map tool');
      assert.ok(firstRequests.filter((l) => !/ S2 /.test(l)).every((l) => l.includes('tools [load_source];')), 'the others offer the load alone');
    } else {
      assert.match(out, /\nRows: 8\n/);
      assert.match(out, /Not run: S2, a question with a map format runs in part 1 only/);
      assert.equal(firstRequests.length, 8);
      assert.ok(firstRequests.every((l) => l.includes('tools [load_source, cite__present_result]')), 'every part-2 row offers the citing tool');
      assert.ok(firstRequests.some((l) => / by-value: /.test(l)) && firstRequests.some((l) => / by-number: /.test(l)));
    }
  }
});

test('CV0-H 5: a plan file that fails the schema is refused, naming the field, before any network call', () => {
  const dir = scratch();
  try {
    const bad = planWith(dir, (plan) => { plan.questions[2].strainCase = 'some-case'; });
    for (const args of [['--cv0-part1', bad, '--dry-run'], ['--cv0-part2', bad, '--cap', '5']]) {
      const result = runHarness(args, { preload: NO_NETWORK, env: { OPENROUTER_API_KEY: STAND_IN_KEY, SOCRATA_MCP_URL: 'https://stand-in-socrata.test' } });
      assert.equal(result.status, 1, `${args.join(' ')}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`);
      assert.match(result.stderr, /Error: plan file: questions\[2\]\.strainCase must be null or one of no-unique-column, value-after-cut, near-bound/);
      assert.doesNotMatch(result.stdout + result.stderr, /no-network preload/);
    }
    const missing = runHarness(['--cv0-part1'], { preload: NO_NETWORK });
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /--cv0-part1 takes the plan file/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CV0-H 5: --cap stays required for a form that calls a model, refused before any network call', () => {
  for (const part of ['part1', 'part2']) {
    const result = runHarness([`--cv0-${part}`, PLAN_PATH], { preload: NO_NETWORK, env: { OPENROUTER_API_KEY: STAND_IN_KEY, SOCRATA_MCP_URL: 'https://stand-in-socrata.test' } });
    assert.equal(result.status, 1, `stdout:\n${result.stdout}\nstderr:\n${result.stderr}`);
    assert.match(result.stderr, /Error: --cap <usd> is required for a run that calls a model/);
    assert.doesNotMatch(result.stdout + result.stderr, /no-network preload/);
  }
});

/**
 * Stand-in endpoints for a whole run, written out as a preload module: OpenRouter's model list (the recorded copy),
 * its key endpoint, and chat completions; and the Socrata server's legacy MCP exchange (the modern discovery probe is
 * answered 404) with guidance and a two-row `get_data`. Anything else throws. The stand-in model loads Socrata, makes
 * one data call, then calls the offered present step (the map's, or the citing one, in its way's shape) once, then
 * answers. Never a header is read or written, so never the key.
 */
async function standInEndpoints() {
  const { readFileSync: read } = await import('node:fs');
  const LIST = process.env.STAND_IN_OPENROUTER_LIST;
  const MCP_HOSTS = [process.env.SOCRATA_MCP_URL, process.env.DATA_COMMONS_MCP_URL].map((u) => new URL(u).host);
  const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
  let serial = 0;
  const call = (name, args) => ({ role: 'assistant', content: null, tool_calls: [{ id: `call_${++serial}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] });
  const chat = (body) => {
    const tools = body.tools ?? [];
    const names = tools.map((t) => t.function?.name);
    const called = (body.messages ?? []).flatMap((m) => (m.role === 'assistant' ? (m.tool_calls ?? []).map((c) => c.function.name) : []));
    const present = names.find((n) => n === 'present_result' || n.endsWith('__present_result'));
    let message;
    if (!called.includes('load_source')) message = call('load_source', { alias: 'socrata' });
    else if (!called.includes('socrata__get_data')) message = call('socrata__get_data', { type: 'query', dataset_id: 'erm2-nwe9', limit: 2 });
    else if (present && !called.includes(present)) {
      const byNumber = Boolean(tools.find((t) => t.function.name === present).function.parameters.properties.citations?.items.properties.row);
      message = present === 'present_result'
        ? call(present, { result: 2, label: 'name' })
        : call(present, { citations: [byNumber ? { call: 2, row: 2, column: 'name' } : { call: 2, column: 'name', where: { column: 'unique_key', value: '2' } }] });
    } else message = { role: 'assistant', content: 'A stand-in answer [1].' };
    const usage = { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110, cost: 0.000001 };
    return { id: `gen-${++serial}`, object: 'chat.completion', created: 1, model: body.model, provider: 'StandIn', choices: [{ index: 0, message, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }], usage };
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
        const text = JSON.stringify({ data: [{ unique_key: '1', name: 'alpha', latitude: '40.70', longitude: '-73.90' }, { unique_key: '2', name: 'beta', latitude: '40.80', longitude: '-73.95' }], returned_rows: 2 });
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

function wholeRun(part) {
  const dir = scratch();
  const preload = path.join(dir, 'stand-in-endpoints.mjs');
  writeFileSync(preload, `await (${standInEndpoints.toString()})();\n`);
  const env = {
    OPENROUTER_API_KEY: STAND_IN_KEY,
    SOCRATA_MCP_URL: 'https://stand-in-socrata.test',
    DATA_COMMONS_MCP_URL: 'https://stand-in-datacommons.test/mcp',
    STAND_IN_OPENROUTER_LIST: SNAPSHOT_PATH,
    EVAL_ROW_GAP_MS: '0',
  };
  const result = runHarness([`--cv0-${part}`, PLAN_PATH, '--cap', '30', '--out-dir', dir], { env, preload });
  const files = readdirSync(dir);
  const resultsName = files.find((f) => f.startsWith(`eval-results-cv0-${part}-`) && f.endsWith('.json'));
  return { dir, result, files, resultsName, out: resultsName ? JSON.parse(readFileSync(path.join(dir, resultsName), 'utf-8')) : undefined };
}

test('CV0-H 2 and 5: a whole run of each part records the plan file\'s sha256 and keeps every whole result on disk, hashing to the record', () => {
  for (const part of ['part1', 'part2']) {
    const { dir, result, files, resultsName, out } = wholeRun(part);
    try {
      assert.equal(result.status, 0, `${part}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`);
      assert.ok(out, `${part}: a results file was written (${files.join(', ')})`);
      assert.ok(!(result.stdout + result.stderr + JSON.stringify(out)).includes(STAND_IN_KEY), 'the key is never printed or written');
      const m = out.metadata;
      assert.deepEqual(m.planFile, { path: PLAN_PATH, sha256: PLAN_SHA256 }, 'the results file records the plan file\'s sha256');
      assert.equal(m.mode, `cv0-${part}`);
      assert.equal(m.rowsExpected, part === 'part1' ? 6 : 8);
      assert.equal(m.rowsCounted, m.rowsExpected, `${part}: every row counted\n${JSON.stringify(out.notCounted.map((r) => r.notCountedReasons))}\n${JSON.stringify(out.errors.map((e) => e.error))}`);
      assert.equal(m.complete, true);
      assert.equal(m.wholeResultsDir, resultsName.replace(/\.json$/, '.whole'));
      for (const row of out.results) {
        assert.equal(row.wholeResults.length, 1, `${row.key}: one source call, one whole result`);
        const [entry] = row.wholeResults;
        assert.equal(entry.call, 2);
        const bytes = readFileSync(path.join(dir, entry.file));
        assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256, `${row.key}: the bytes on disk hash to the recorded sha256`);
        assert.equal(bytes.toString('utf8').length, entry.chars);
        assert.ok(!bytes.toString('utf8').includes('row_number'), `${row.key}: the kept copy is unnumbered`);
      }
      if (part === 'part1') {
        const map = out.results.filter((r) => r.queryId === 'S2');
        assert.equal(map.length, 2);
        for (const row of map) assert.deepEqual(row.presentation.outcome, { drawn: true });
        assert.ok(out.results.filter((r) => r.queryId !== 'S2').every((r) => !Object.hasOwn(r, 'presentation')));
      } else {
        assert.deepEqual(m.notRun, [{ queryId: 'S2', reason: 'a question with a map format runs in part 1 only' }]);
        for (const row of out.results) {
          // Schema v3: a by-value citation records its `where` as the call sent it.
          const where = row.way === 'by-value' ? { where: { column: 'unique_key', value: '2' } } : {};
          assert.deepEqual(row.citing.accepted, [{ n: 1, call: 2, row: 2, column: 'name', valueAsReturned: 'beta', ...where }], `${row.key}`);
          assert.deepEqual(row.citing.refused, []);
        }
        assert.deepEqual([...new Set(out.results.map((r) => r.way))].sort(), ['by-number', 'by-value']);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});
