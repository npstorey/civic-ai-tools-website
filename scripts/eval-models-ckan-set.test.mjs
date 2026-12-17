// CV-S S0a (website #857), SCRATCH, NOT FOR MERGING: the harness's CKAN question set (instrument B's owner-run check).
//
//   - `EVAL_QUESTION_SET=ckan` plans the CKAN questions, each row saying so; the default plan is the base's, with no
//     question set stated.
//   - A CKAN-set row sends `response_format: "json"` on ckan-server's two DataStore tools and on no other tool; a
//     Socrata-set row sends every call's arguments as the model wrote them.
//   - A CKAN-set run refuses to start without `CKAN_MCP_URL`.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';

const { planFor, ckanJsonArgs, runEnvProblem, CKAN_QUERIES, TEST_QUERIES } = await import('./eval-models.mjs');

test('the CKAN set: EVAL_QUESTION_SET=ckan plans its questions, and the default plan states no set', () => {
  const ckan = planFor('run', { EVAL_QUESTION_SET: 'ckan', EVAL_REPEATS: '1', EVAL_CITED_VALUES: 'on' });
  assert.deepEqual(ckan.queries.map((q) => q.id), CKAN_QUERIES.map((q) => q.id));
  assert.equal(ckan.questionSet, 'ckan');
  assert.ok(ckan.rows.length > 0 && ckan.rows.every((row) => row.questionSet === 'ckan' && row.citedValues === true));
  assert.ok(ckan.rows.every((row) => row.consent.mode === 'every-source-on'), 'no pause rows: the pause set names Socrata questions');

  const base = planFor('run', { EVAL_REPEATS: '1' });
  assert.deepEqual(base.queries.map((q) => q.id), TEST_QUERIES.map((q) => q.id));
  assert.ok(!Object.hasOwn(base, 'questionSet'));
  assert.ok(base.rows.every((row) => !Object.hasOwn(row, 'questionSet')));
  assert.throws(() => planFor('run', { EVAL_QUESTION_SET: 'other' }), /EVAL_QUESTION_SET takes socrata or ckan/);
});

test('the CKAN set: json on ckan-server\'s two DataStore tools only, and only on a CKAN-set row', () => {
  const ckanRow = { questionSet: 'ckan' };
  const asked = { server_url: 'https://portal.example.org', resource_id: 'r1', response_format: 'markdown' };
  assert.deepEqual(ckanJsonArgs(ckanRow, 'ckan__ckan_datastore_search', asked), { ...asked, response_format: 'json' });
  assert.deepEqual(ckanJsonArgs(ckanRow, 'ckan__ckan_datastore_search_sql', { sql: 'SELECT 1' }), { sql: 'SELECT 1', response_format: 'json' });
  for (const name of ['ckan__ckan_package_search', 'boston_opencontext__ckan__query_data', 'socrata__get_data', 'load_source']) {
    assert.equal(ckanJsonArgs(ckanRow, name, asked), asked, name);
  }
  assert.equal(ckanJsonArgs({}, 'ckan__ckan_datastore_search', asked), asked, 'a Socrata-set row');
});

test('the CKAN set: a run refuses to start without CKAN_MCP_URL', () => {
  const env = { OPENROUTER_API_KEY: 'fixture', SOCRATA_MCP_URL: 'http://127.0.0.1:9/mcp', EVAL_QUESTION_SET: 'ckan' };
  assert.match(runEnvProblem(env, { capUsd: 1 }), /CKAN_MCP_URL environment variable is required/);
  assert.equal(runEnvProblem({ ...env, CKAN_MCP_URL: 'http://127.0.0.1:9/ckan' }, { capUsd: 1 }), null);
  assert.equal(runEnvProblem({ ...env, EVAL_QUESTION_SET: undefined }, { capUsd: 1 }), null);
});
