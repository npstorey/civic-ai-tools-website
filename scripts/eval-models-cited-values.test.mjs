// CV2b (Sprint CV-1, website #837; contract §6.2 criterion 3, A13): the evaluation harness's direct call offers the citing
// step only when its plan asks for it, and a run that does not ask is the base's.
//
// WHAT IS DRIVEN. A row as `runRow` in `eval-models.mjs` runs it: `routingFor` (the app's `createInLoopRouting`),
// `recordedLoadStep`, `loopOptions`, and the real loop core against the scripted model endpoint and a loopback source on
// a fixed port, with a fixed clock.
//
//   - (pin) A row whose plan does not ask: every request body the model endpoint received is byte for byte the base's,
//     measured at `d040fb7` by this file (a worktree of that commit, this file copied in, the not-asking half only).
//   - (red) A plan asks with `EVAL_CITED_VALUES=on`: its rows say so, the row's routing offers `cite_values` after every
//     other tool on every request, its prompt carries the guidance, and the citing call is answered by the site.
//
// SHOWN ABLE TO FAIL. The asking row's bodies differ from the pin (the last test), so the pin compares bytes that a
// change to the offer would move.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';

const received = [];
const base = http.createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = raw ? JSON.parse(raw) : {};
  received.push({ method: String(body.method), tool: body.params?.name });
  const answer = (payload, headers = {}) => {
    res.writeHead(200, { 'content-type': 'application/json', ...headers });
    res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id ?? null, ...payload }));
  };
  if (body.id === undefined) { res.writeHead(202); res.end(); return; }
  if (body.method === 'initialize') {
    answer({ result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'cv2b-eval-fixture', version: '0' } } }, { 'mcp-session-id': 's-1' });
    return;
  }
  if (body.method !== 'tools/call') {
    answer({ error: { code: -32601, message: 'Method not found' } });
    return;
  }
  answer({ result: { content: [{ type: 'text', text: '{"data":[{"borough":"Staten Island","count":"581937"}],"total_rows":1}' }] } });
});
await new Promise((resolve) => base.listen(24871, '127.0.0.1', resolve));
base.unref();

for (const name of ['SITE_DEFAULT_PORTAL', 'SITE_PORTAL_LOCKED', 'SOURCE_ROUTING', 'BOSTON_OPENCONTEXT_MCP_URL', 'DATA_COMMONS_API_KEY', 'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'SITE_CITED_VALUES', 'EVAL_CITED_VALUES', 'CKAN_MCP_URL']) delete process.env[name];
process.env.SOCRATA_MCP_URL = 'http://127.0.0.1:24871/mcp';
process.env.DATA_COMMONS_MCP_URL = 'http://127.0.0.1:24871/dc/mcp';
process.env.OPENROUTER_API_KEY = 'not-a-credential-cv2b-eval';

// E8 (S6 B3): the subject is a harness row's request bodies, pinned in bytes at the eight; not the count.
(await import('../src/lib/mcp/inventory-test-helpers.ts')).admitTheEight();

const evalModels = await import('./eval-models.mjs');
const { routingFor, recordedLoadStep, loopOptions, planFor } = evalModels;
const { runToolLoop } = await import('../src/lib/model-loop/run-tool-loop.ts');
const { startScriptedModelServer } = await import('../src/lib/model-loop/test-harness.ts');
const { _resetDefaultModelClientForTests, getModelClient } = await import('../src/lib/model-client.ts');
const { readMcpEnvFromProcess } = await import('../src/lib/mcp/registry.ts');

const sha = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
const configured = readMcpEnvFromProcess();
const spec = { consent: { mode: 'every-source-on' } };
const query = { id: 'CV2B', query: 'How many complaints were filed in Staten Island?', portal: 'data.example.org' };
const model = { id: 'fake/model', requestSettings: undefined };
const NOW = new Date('2026-12-10T12:00:00Z');
const GET_DATA = { type: 'query', dataset_id: 'cnt1-0001', query: 'SELECT *' };

/** One row, as `runRow` runs it; `citeStep` is what a plan that asks hands the row (absent, the base's row). */
async function driveRow(replies, citeStep) {
  const askedSources = new Set();
  const loads = [];
  const routing = citeStep === undefined
    ? await routingFor(spec, query, configured, NOW, askedSources)
    : await routingFor(spec, query, configured, NOW, askedSources, undefined, citeStep);
  const scripted = await startScriptedModelServer(replies);
  process.env.MODEL_API_BASE_URL = scripted.url;
  _resetDefaultModelClientForTests();
  try {
    const result = await runToolLoop({
      client: getModelClient(),
      ...loopOptions({
        model,
        query,
        routing,
        loadStep: recordedLoadStep(routing, askedSources, loads),
        executeToolCall: (name, args) => routing.executeToolCall(name, args),
        ...(citeStep === undefined ? {} : { citeStep }),
      }),
    });
    return { result, bodies: scripted.requests.map((b) => JSON.stringify(b)) };
  } finally {
    await new Promise((resolve) => scripted.server.close(resolve));
    _resetDefaultModelClientForTests();
  }
}

const BASE_ROW = await driveRow([
  { toolCalls: [{ id: 'l1', name: 'load_source', args: { alias: 'socrata' } }] },
  { toolCalls: [{ id: 'g1', name: 'socrata__get_data', args: GET_DATA }] },
  { content: 'Staten Island had 581,937 complaints.' },
]);

/** Measured at the base (`d040fb7`) by this file, the not-asking half. Re-pinned at S6 B1 (router 0.12.0 to 0.13.1):
 *  the bodies move by the router's moved facts alone (Socrata's and City Record's freshness lines, City Record's pack
 *  1.2), shown by 0.13.1 with those facts set back to 0.12.0's reproducing `85f9b96c…`. Re-pinned at the inventory file
 *  `2026-12-28.1` (npstorey/civic-ai-tools#379), by its Data Commons description in the directory; router 0.15.0 alone
 *  does not move them. Re-pinned at router 0.17.0 and the inventory file `2026-12-31.1` (#927), each measured alone: by
 *  the router's Socrata line in the turns after Socrata is loaded (`5794cb43…`, the old file's NYC Checkbook pin moved,
 *  since 0.17.0 refuses the old pin), then by the file's Socrata and Data Commons descriptions in the directory. */
const BASE_PIN = { requests: 3, bodies: '495c3db79956e5e7a7c3b41b56de46f78271377189f2fc3b9cfd735f805c69d3' };

test('A13 (pin): a row whose plan does not ask runs the base\'s request bodies byte for byte', (t) => {
  const measured = { requests: BASE_ROW.bodies.length, bodies: sha(JSON.stringify(BASE_ROW.bodies)) };
  t.diagnostic(JSON.stringify(measured));
  assert.deepEqual(measured, BASE_PIN);
  for (const body of BASE_ROW.bodies) assert.ok(!body.includes('cite_values'));
});

test('A13 (red): a plan asks with EVAL_CITED_VALUES=on, and only then do its rows ask', () => {
  const asked = planFor('run', { EVAL_CITED_VALUES: 'on', EVAL_REPEATS: '1' });
  assert.ok(asked.rows.length > 0 && asked.rows.every((r) => r.citedValues === true), 'every row of a plan that asks');
  for (const env of [{}, { EVAL_CITED_VALUES: 'off' }]) {
    const plain = planFor('run', { ...env, EVAL_REPEATS: '1' });
    assert.ok(plain.rows.every((r) => !('citedValues' in r)), `${JSON.stringify(env)}: no row asks`);
    assert.ok(!('citedValues' in plain), 'the plan states nothing it does not ask');
  }
  assert.equal(typeof evalModels.rowCiteStep, 'function', 'the row\'s citing step is chosen in one place');
  assert.equal(evalModels.rowCiteStep({ citedValues: true })?.toolName, 'cite_values');
  assert.equal(evalModels.rowCiteStep({}), undefined);
});

test('A13 (red): a row that asks offers cite_values after every other tool on every request, with the guidance, and the site answers the citing call', async () => {
  assert.equal(typeof evalModels.rowCiteStep, 'function', 'premise: the harness chooses a row\'s citing step');
  const citeStep = evalModels.rowCiteStep({ citedValues: true });
  const sentBefore = received.filter((r) => r.method === 'tools/call').length;
  const row = await driveRow([
    { toolCalls: [{ id: 'l1', name: 'load_source', args: { alias: 'socrata' } }] },
    { toolCalls: [{ id: 'g1', name: 'socrata__get_data', args: GET_DATA }] },
    { toolCalls: [{ id: 'c1', name: 'cite_values', args: { citations: [{ call: 2, row: 1, column: 'count' }] } }] },
    { content: 'Staten Island had [cite:1] complaints.' },
  ], citeStep);
  for (const body of row.bodies.map((b) => JSON.parse(b))) {
    const names = (body.tools ?? []).map((tool) => tool.function.name);
    assert.equal(names.at(-1), 'cite_values', names.join(', '));
    const system = body.messages.find((m) => m.role === 'system')?.content ?? '';
    assert.ok(system.includes('## Citing figures'), 'the guidance is in the system prompt');
  }
  assert.equal(row.result.content, 'Staten Island had 581,937 complaints.');
  assert.equal(row.result.toolCalls.at(-1).operationType, 'cite_values');
  const sent = received.filter((r) => r.method === 'tools/call').slice(sentBefore).map((r) => r.tool);
  assert.ok(!sent.includes('cite_values'), sent.join(', '));
  assert.notEqual(sha(JSON.stringify(row.bodies)), BASE_PIN.bodies, 'the pin compares bytes the offer moves');
});
