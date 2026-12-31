// npstorey/civic-ai-tools#379: the operation type of each U.S. Census tool, in either spelling.
//
// A type is stated only where every reader's words for it are true of what the tool returns (`operation-types.ts`, the
// reading NYC Charter's tools took); the others state none, each with its reason here. The two typed tools are driven
// through the readers' words, so a change to those words that stops being true of them is read here first.
//
// THE SHAPE THAT CAN FAIL. `operation-types.test.ts` reads the code list's tools, and this source is not in it: the
// tools come from the loaded inventory file, so a ninth one fails here until it is typed or listed.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OP_BADGE_TOOLTIPS } from '../../components/tool-badges.ts';
import { generateGroupLabel } from '../answer-view/steps.ts';
import { buildBreadcrumbLabel, formatToolProgress, formatToolResult, generateToolReason, getEducationalAnnotation, isQueryCall } from '../streaming.ts';
import { loadedInventory } from './inventory.ts';
import { deriveOperationType, shownOperationType } from './operation-types.ts';

const TYPED: Readonly<Record<string, string>> = {
  census_list_datasets: 'search',
  census_get_variable: 'metadata',
};

const UNTYPED_BY_MEASUREMENT: Readonly<Record<string, string>> = {
  census_query_data: 'figures for places: "query" reads `group`, here a table\'s code, as "Counting by" it, and a small `limit` as a preview of the data',
  census_compare_geographies: 'places ranked by a figure: "query" reads a small `limit`, here the length of the ranking, as a preview of the data',
  census_search_variables: 'variables matching words: "search" reads "datasets about"',
  census_list_geographies: 'the levels a dataset has figures for: "metadata" reads columns, "catalog" and "search" read datasets',
  census_list_predicate_values: 'the codes a filter takes: "metadata" reads columns, "catalog" and "search" read datasets',
  census_resolve_geography: 'the codes a place name stands for: "search" reads datasets, "metadata" reads columns, "query" would count it in records analyzed',
};

const CENSUS = loadedInventory().admitted.find((entry) => entry.sourceId === 'us-census')!;

test('each of the eight tools states its type, or none with a reason, in either spelling', () => {
  assert.deepEqual([...CENSUS.toolNames].sort(), [...Object.keys(TYPED), ...Object.keys(UNTYPED_BY_MEASUREMENT)].sort(), 'a tool of the source is neither typed nor listed, or a listed one is gone');
  for (const tool of CENSUS.toolNames) {
    for (const name of [tool, `${CENSUS.alias}__${tool}`]) {
      const expected = Object.hasOwn(TYPED, tool) ? TYPED[tool] : undefined;
      assert.equal(deriveOperationType(name, {}), expected, name);
      // Nothing is read off the arguments, and no lookup word is borrowed.
      assert.equal(deriveOperationType(name, { type: 'query' }), expected, name);
      assert.equal(shownOperationType(name, expected), expected, name);
    }
  }
});

test('none of the eight is a query, so none is counted in "records analyzed"', () => {
  for (const tool of CENSUS.toolNames) {
    const name = `${CENSUS.alias}__${tool}`;
    assert.equal(isQueryCall({ name, args: { limit: 5 }, operationType: deriveOperationType(name, {}) } as never), false, name);
  }
});

test('the words each reader gives the two typed tools', () => {
  const list = { filter: 'american community survey' };
  const variable = { dataset: 'acs/acs5', year: 2023, variables: ['B01003_001E'] };
  const words = (name: string, args: Record<string, unknown>, operationType: string) => [
    formatToolProgress(name, args),
    formatToolResult(args, undefined, name),
    generateToolReason(args, name),
    buildBreadcrumbLabel({ name, args, operationType } as never),
    getEducationalAnnotation('tool_start', operationType),
    OP_BADGE_TOOLTIPS[operationType],
    generateGroupLabel([{ phase: 'tool_start', message: '', toolName: name, args }] as never),
  ];
  // It lists the datasets the source holds, narrowed by the words of its `filter`.
  assert.deepEqual(words('census__census_list_datasets', list, 'search'), [
    'Searching the catalog for datasets',
    'Search complete',
    'to search for relevant datasets',
    'Search catalog',
    'The AI is searching a source for what it holds on this topic, to decide what to look at next.',
    'Searching a source for what it holds on this topic',
    'Searching for datasets',
  ]);
  // It states what the named variables, which are a dataset's columns, contain.
  assert.deepEqual(words('census__census_get_variable', variable, 'metadata'), [
    'Getting metadata for dataset',
    'Loaded metadata for dataset',
    'to understand dataset structure',
    'Check schema',
    'Reading the data dictionary — the list of columns and what each one contains.',
    'Reading the data dictionary — the list of columns and what each one contains',
    'Understanding dataset structure',
  ]);
});
