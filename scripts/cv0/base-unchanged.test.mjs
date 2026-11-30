// CV0-H criterion 4 (pin): a part-1 row with no map format sends the request bodies the base's `runRow` sends.
//
// HOW THE BASE IS DRIVEN. The base is `scripts/eval-models.mjs` at 1237fc8, read with `git show` and written to a
// scratch directory with two changes and no other: each import specifier made absolute (so the copy resolves this
// worktree's `src/` and `node_modules`, the modules the branch's copy uses), and `export { runRow };` appended. Its
// `runRow` takes no transport, so the stand-in transport is put at the one seam both copies share: the site's MCP
// client. A module hook answers `src/lib/mcp/client.ts` with a module that re-exports the real one and replaces
// `callMcpTool`, the transport `createInLoopRouting` falls back to, with the stand-in. Both rows are driven with the
// same question, model, clock, configuration, stand-in client and stand-in transport, and their bodies compared as
// strings.
//
// WHERE THE BASE IS NOT REACHABLE (a shallow checkout, as CI's), the bodies are compared with the copy recorded from
// the base's drive (`scripts/fixtures/eval-models/cv0-base-request-bodies.json`), which the drive below checks against
// the base wherever the base is reachable.
//
// THE COMPARISON CAN FAIL: the same question with a map format, and the same question as a part-2 row, are driven
// through the same instrument and differ from the base's bodies.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import * as nodeModule from 'node:module';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const BASE = '1237fc8078363e9e154044b33601382e9071b8b7';
const GOLDEN = path.resolve(HERE, '../fixtures/eval-models/cv0-base-request-bodies.json');
const CLIENT_URL = pathToFileURL(path.join(ROOT, 'src/lib/mcp/client.ts')).href;
const STAND_IN_CLIENT_URL = 'file:///cv0-base-unchanged/stand-in-mcp-client.mjs';

// The stand-in transport, at the site client's seam: registered before anything imports the client.
nodeModule.registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === STAND_IN_CLIENT_URL) return { url: STAND_IN_CLIENT_URL, format: 'module', shortCircuit: true };
    const resolved = nextResolve(specifier, context);
    return resolved.url === CLIENT_URL ? { url: STAND_IN_CLIENT_URL, format: 'module', shortCircuit: true } : resolved;
  },
  load(url, context, nextLoad) {
    if (url !== STAND_IN_CLIENT_URL) return nextLoad(url, context);
    const source =
      `export * from ${JSON.stringify(`${CLIENT_URL}?real`)};\n` +
      'export async function callMcpTool(name, args, options) { return globalThis.__cv0StandInTransport(name, args, options); }\n';
    return { format: 'module', source, shortCircuit: true };
  },
});

globalThis.fetch = async (input) => {
  throw new TypeError(`no network in this test: fetch ${typeof input === 'string' ? input : input?.url ?? input}`);
};
net.Socket.prototype.connect = function connect() {
  throw new Error('no network in this test: a socket connect');
};

const { default: OpenAI } = await import('openai');
const { readMcpEnv } = await import('@typedstandards/civic-typed-router');
const { ALL_MODELS, EVERY_SOURCE_ON, runRow } = await import('../eval-models.mjs');
const { readPlanFile } = await import('./plan-file.mjs');
const { cv0RowOptions } = await import('./rows.mjs');

const PLAN_PATH = path.resolve(HERE, '../fixtures/eval-models/cv0-plan-stand-in.json');
const PLAN = readPlanFile(PLAN_PATH, { modelIds: ALL_MODELS.map((m) => m.id) }).plan;
const CONFIGURED = readMcpEnv({ SOCRATA_MCP_URL: 'https://stand-in-socrata.invalid', DATA_COMMONS_MCP_URL: 'https://stand-in-datacommons.invalid/mcp' });
const NOW = new Date('2026-11-30T12:00:00Z');
const MODEL = ALL_MODELS.find((m) => m.id === 'z-ai/glm-5.3-flash');
const ROWS_TEXT = JSON.stringify({ data: [{ unique_key: '1', name: 'alpha' }, { unique_key: '2', name: 'beta' }], returned_rows: 2 });

/** A stand-in client: scripted turns, every request body kept as sent. The last turn is answered as a stream if asked. */
function standInClient(turns) {
  const bodies = [];
  let serial = 0;
  const fetch = async (_url, init) => {
    bodies.push(init.body);
    const body = JSON.parse(init.body);
    const turn = turns[bodies.length - 1];
    const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 };
    const message = turn.calls
      ? { role: 'assistant', content: null, tool_calls: turn.calls.map(([name, args]) => ({ id: `c${++serial}`, type: 'function', function: { name, arguments: JSON.stringify(args) } })) }
      : { role: 'assistant', content: turn.content };
    return new Response(
      JSON.stringify({ id: `s${serial}`, object: 'chat.completion', created: 1, model: body.model, choices: [{ index: 0, message, finish_reason: turn.calls ? 'tool_calls' : 'stop' }], usage }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  return { client: new OpenAI({ baseURL: 'https://stand-in-model.invalid/v1', apiKey: 'stand-in', fetch, maxRetries: 0 }), bodies };
}

const TURNS = [
  { calls: [['load_source', { alias: 'socrata' }]] },
  { calls: [['socrata__get_data', { type: 'query', dataset_id: 'erm2-nwe9', limit: 2 }]] },
  { calls: [['socrata__get_data', { type: 'query', dataset_id: 'erm2-nwe9', limit: 3 }]] },
  { content: 'A stand-in answer.' },
];

/** The bodies one row sends through `runRowOf`, at the stand-ins. `cv0` builds the row's CV0 options, or is absent. */
async function bodiesOf(runRowOf, { plan = PLAN, questionId = 'S1', part = 1, way, cv0 = true } = {}) {
  const transportCalls = [];
  globalThis.__cv0StandInTransport = async (name) => {
    transportCalls.push(name);
    return ROWS_TEXT;
  };
  const question = plan.questions.find((q) => q.id === questionId);
  const spec = { key: 'stand-in', modelId: MODEL.id, queryId: question.id, repeat: 1, consent: EVERY_SOURCE_ON, part, ...(way ? { way } : {}) };
  const { client, bodies } = standInClient(TURNS);
  const row = { label: spec.key, closed: false, requests: [] };
  await runRowOf(client, row, spec, MODEL, question, CONFIGURED, NOW, cv0 ? cv0RowOptions({ plan, spec, question }) : undefined);
  assert.equal(transportCalls.length, 2, 'premise: both data calls reached the stand-in transport');
  return bodies;
}

/** The base's `runRow`, from `git show`, or undefined where the base commit is not in this checkout. */
async function baseRunRow(dir) {
  let source;
  try {
    source = execFileSync('git', ['show', `${BASE}:scripts/eval-models.mjs`], { cwd: ROOT, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return undefined;
  }
  const scripts = `${pathToFileURL(path.join(ROOT, 'scripts')).href}/`;
  const absolute = source.replace(/\bfrom '([^']+)';/g, (_whole, specifier) => {
    if (specifier.startsWith('node:')) return `from '${specifier}';`;
    const url = specifier.startsWith('.') ? new URL(specifier, scripts).href : import.meta.resolve(specifier);
    return `from ${JSON.stringify(url)};`;
  });
  const file = path.join(dir, 'eval-models-at-base.mjs');
  writeFileSync(file, `${absolute}\nexport { runRow };\n`);
  return (await import(pathToFileURL(file).href)).runRow;
}

test('CV0-H 4: a part-1 row with no map format sends request bodies byte-equal to the base runRow\'s', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cv0-base-'));
  try {
    const branch = await bodiesOf(runRow);
    const branchWithoutCv0 = await bodiesOf(runRow, { cv0: false });
    assert.equal(branch.length, 4, 'the first request, after the load, and after each data call');
    const base = await baseRunRow(dir);
    t.diagnostic(base ? `driven against runRow at ${BASE}` : `${BASE} is not in this checkout: compared with the bodies recorded from it`);
    if (base) {
      const atBase = await bodiesOf(base);
      assert.equal(atBase.length, branch.length);
      atBase.forEach((body, i) => assert.equal(branch[i], body, `request ${i + 1}: the branch's body is the base's, byte for byte`));
      if (!existsSync(GOLDEN)) writeFileSync(GOLDEN, `${JSON.stringify({ base: BASE, question: 'S1', model: MODEL.id, bodies: atBase }, null, 2)}\n`);
    }
    const golden = JSON.parse(readFileSync(GOLDEN, 'utf-8'));
    assert.equal(golden.base, BASE);
    assert.deepEqual(branch, golden.bodies, 'the branch\'s bodies are the ones recorded from the base');
    assert.deepEqual(branchWithoutCv0, golden.bodies, 'a row of the existing forms sends them too');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CV0-H 4: the comparison can fail — the same question with a map format, or as a part-2 row, sends other bodies', async () => {
  const golden = JSON.parse(readFileSync(GOLDEN, 'utf-8')).bodies;
  const mapped = structuredClone(PLAN);
  mapped.questions.find((q) => q.id === 'S1').outputFormat = { id: 'plain-map', version: '1' };
  const asMap = await bodiesOf(runRow, { plan: mapped });
  assert.equal(asMap.length, golden.length);
  asMap.forEach((body, i) => assert.notEqual(body, golden[i], `map format, request ${i + 1} differs`));
  const asCiting = await bodiesOf(runRow, { part: 2, way: 'by-value' });
  asCiting.forEach((body, i) => assert.notEqual(body, golden[i], `part 2, request ${i + 1} differs`));
});
