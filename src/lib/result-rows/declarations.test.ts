// CV-S S2 (website #857), acceptance S2-6 and the schema half of S2-2: the row declarations, keyed by `sourceId` and
// upstream name (seat ruling 7841963067, point 1), and the step composers' offer.
//
// WHAT IS READ. The declaration table and the left-out list (`declarations.ts`), against the installed router's
// manifest; the composers `withCiteTool` and `withPresentTool` over the router's own CKAN schemas; Data Commons' check
// record `03` (`scripts/fixtures/cv-sources/data-commons/`), read by the one row rule.
//
// SHAPED TO FAIL. Each declared tool is read in both spellings and must answer the same object; a tool of the same
// upstream name under another source must answer nothing; the composers are given the router's CKAN schemas, which
// offer `response_format`, so a composer that strips nothing fails; every manifest entry must be declared or left out,
// never both, so a source added to the router fails here until it is placed.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ChatCompletionTool } from 'openai/resources/chat/completions';
import { CIVIC_MANIFEST } from '@typedstandards/civic-typed-router';
import { LEFT_OUT, ROWS_DECLARED, rowsDeclarationFor, rowsDeclarationForTool } from './declarations.ts';
import { findRows } from './rows.ts';
import { createCiteStep, withCiteTool } from '../cited-values/step.ts';
import { withPresentTool } from '../output-format/present-step.ts';
import { mcpTools } from '../mcp/tools.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const CKAN = CIVIC_MANIFEST.find((entry) => entry.sourceId === 'ckan-server')!;
const DECLARED_TOOLS = ['ckan_datastore_search', 'ckan_datastore_search_sql'];
const exposed = (upstream: string) => `${CKAN.alias}__${upstream}`;

test('S2-6 (red): ckan-server declares ckan_datastore_search and ckan_datastore_search_sql, one entry each: rows at records, response_format set to json', () => {
  assert.deepEqual(Object.keys(ROWS_DECLARED), ['ckan-server'], 'one source declared');
  assert.deepEqual(Object.keys(ROWS_DECLARED['ckan-server'] ?? {}), DECLARED_TOOLS, 'one entry per declared tool');
  for (const tool of DECLARED_TOOLS) {
    assert.ok(CKAN.toolNames.includes(tool), `premise: the router's ckan-server offers ${tool}`);
    // CV-S S2F (F2) adds `cut`: the members the server writes beside the records when it cut them.
    assert.deepEqual(rowsDeclarationFor('ckan-server', tool), {
      rows: ['records'],
      json: { argument: 'response_format', value: 'json' },
      cut: { truncated: '_truncated', originalCount: '_original_count' },
    }, tool);
  }
});

test('S2-6 (red), seat point 1: both spellings of a declared tool read one declaration; the same upstream name under another source reads none', () => {
  for (const tool of DECLARED_TOOLS) {
    const bare = rowsDeclarationForTool(tool);
    assert.ok(bare, `${tool}: no declaration for the bare name`);
    assert.equal(rowsDeclarationForTool(exposed(tool)), bare, `${exposed(tool)}: not the bare name's declaration`);
    assert.equal(rowsDeclarationFor('socrata', tool), undefined, `${tool} under another source`);
  }
  for (const name of ['socrata__get_data', 'get_data', 'nyc_record__get_data', 'ckan__ckan_package_search', 'data_commons__get_observations', 'boston__ckan_datastore_search', 'cite_values', 'toString', '__proto__']) {
    assert.equal(rowsDeclarationForTool(name), undefined, `${name} is declared`);
  }
});

test('S2-6 (red): every source the router lists is declared or left out with its reason, never both', () => {
  const ids = CIVIC_MANIFEST.map((entry) => entry.sourceId);
  for (const id of ids) {
    const declared = Object.hasOwn(ROWS_DECLARED, id);
    const left = Object.hasOwn(LEFT_OUT, id);
    assert.ok(declared !== left, `${id}: declared ${declared}, left out ${left}`);
    if (left) assert.ok(LEFT_OUT[id].length > 20, `${id}: no reason`);
  }
  for (const id of [...Object.keys(ROWS_DECLARED), ...Object.keys(LEFT_OUT)]) assert.ok(ids.includes(id), `${id} is not a source the router lists`);
  const source = fs.readFileSync(path.join(ROOT, 'src/lib/result-rows/declarations.ts'), 'utf8');
  const header = source.slice(0, source.indexOf('*/'));
  for (const id of ids) assert.ok(header.includes(`\`${id}\``), `the declaration file's header does not name ${id}`);
});

test('S2-6 (pin): Data Commons\' reason holds on its check record 03: its values sit in lists of values, one block per variable, which the one rule does not read as rows', () => {
  const record = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/cv-sources/data-commons/batch-2026-12-18/03-data-commons-get_observations.json'), 'utf8')) as { result: { content: Array<{ text: string }> } };
  const parsed = JSON.parse(record.result.content[0].text) as { observations: Array<{ data: { rows: unknown[] } }> };
  assert.equal(parsed.observations[0].data.rows.length, 9, 'premise: nine observations of one variable');
  assert.deepEqual(parsed.observations[0].data.rows[0], ['country/USA', '2015', 316515021], 'premise: an observation is a list of values');
  assert.equal(findRows(parsed), undefined, 'today\'s rule');
  assert.equal(findRows(parsed.observations[0].data, { rows: ['rows'] }), undefined, 'one block\'s rows, a list of lists (G1-5)');
  assert.equal(findRows(parsed, { rows: ['entity_metadata', 'rows'] }), undefined, 'the entity names, a list of lists');
  // A path to the blocks reads one "row" per variable, whose cells are objects, not values: no figure is in one.
  const blocks = findRows(parsed, { rows: ['observations'] });
  assert.equal(blocks?.rows.length, 1);
  assert.ok(Object.values(blocks!.rows[0]).every((cell) => cell !== null && typeof cell === 'object'), 'a block\'s cells are not values');
});

// --- S2-2, the offer: not offered in a run with a step that reads rows; offered as the base offers it otherwise -------

/** The site's own offer (`mcpTools`): every source's tools, CKAN's seven among them, as a run is given them. */
const ckanTools = (): ChatCompletionTool[] => structuredClone(mcpTools);
const propertiesOf = (tools: ChatCompletionTool[], name: string): Record<string, unknown> => {
  const tool = tools.find((t) => t.type === 'function' && t.function.name === name);
  assert.ok(tool && tool.type === 'function', `premise: ${name} is offered`);
  return ((tool.function.parameters ?? {}) as { properties?: Record<string, unknown> }).properties ?? {};
};
const MAP = { id: 'plain-map', version: '1' } as const;

test('S2-2 (red): with the citing step, or in a map format, a declared tool\'s schema offers no response_format; every other argument and every other tool is as the router states it', () => {
  const base = ckanTools();
  for (const tool of DECLARED_TOOLS) assert.ok(Object.hasOwn(propertiesOf(base, exposed(tool)), 'response_format'), `premise: the router's ${tool} offers response_format`);
  for (const [label, composed] of [['cite', withCiteTool(ckanTools(), createCiteStep())], ['map', withPresentTool(ckanTools(), MAP)]] as const) {
    for (const tool of DECLARED_TOOLS) {
      const offered = propertiesOf(composed, exposed(tool));
      assert.equal(Object.hasOwn(offered, 'response_format'), false, `${label}: ${tool} offers response_format`);
      const expected = { ...propertiesOf(base, exposed(tool)) };
      delete expected.response_format;
      assert.deepEqual(offered, expected, `${label}: ${tool}'s other arguments`);
    }
    for (const t of base) {
      if (t.type !== 'function' || DECLARED_TOOLS.map(exposed).includes(t.function.name)) continue;
      assert.deepEqual(composed.find((c) => c.type === 'function' && c.function.name === t.function.name), t, `${label}: ${t.function.name} moved`);
    }
  }
});

test('S2-2 (pin): with no step, the composers hand back the same array, response_format offered', () => {
  const base = ckanTools();
  assert.equal(withCiteTool(base, undefined), base);
  assert.equal(withPresentTool(base, undefined), base);
  for (const tool of DECLARED_TOOLS) assert.ok(Object.hasOwn(propertiesOf(base, exposed(tool)), 'response_format'));
});
