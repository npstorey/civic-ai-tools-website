// npstorey/civic-ai-tools#379: a U.S. Census call in both notebooks, as a step each can honestly describe.
//
// `census_query_data` and `census_compare_geographies` return the figures an answer rests on, and neither notebook has a
// helper that calls a hosted source: each is a step NOT REPRODUCED, stated with no code cell and no citation. The six
// others find or list what the server holds (datasets, variables, levels, codes, places): discovery.
//
// THE SHAPE THAT CAN FAIL. Read by both generators through the map in force, since the code list does not name the
// source; and NYC Charter's sentence, which names a section of law, must not be borrowed for it.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../mcp/inventory.ts';
import { sourceMap } from '../mcp/served-sources.ts';
import { generateNotebook } from '../notebook.ts';
import { generateToolReason } from '../streaming.ts';
import { countAnalysisSteps, isAnalysisStep, renderDiscoverySummaryCell, renderFetchToolCell, type PhaseAToolCall } from './tool-to-cell.ts';

const call = (name: string, args: Record<string, unknown>): PhaseAToolCall => ({ name, args, reason: generateToolReason(args, name) });
const text = (cells: Array<{ source: string[] | string }>) => cells.map((cell) => (Array.isArray(cell.source) ? cell.source.join('') : cell.source)).join('\n');

const FIGURES = call('census__census_query_data', { dataset: 'acs/acs5', year: 2023, variables: ['B01003_001E'], for: 'state:36' });
const RANKING = call('census__census_compare_geographies', { dataset: 'acs/acs5', year: 2023, variables: ['B01003_001E'], limit: 5 });
const FIND = call('census__census_list_datasets', { filter: 'american community survey' });
const STEPS = ['census_query_data', 'census_compare_geographies'];

test('the two tools that return figures are steps; the six others are discovery', () => {
  const tools = [...sourceMap().dispatchMap.values()].filter((target) => target.sourceId === 'us-census').map((target) => target.upstreamName);
  assert.equal(tools.length, 8, 'premise: the map in force holds the source\'s eight tools');
  assert.deepEqual(tools.filter((tool) => isAnalysisStep(call(`census__${tool}`, {}))).sort(), [...STEPS].sort());
  assert.equal(countAnalysisSteps([FIND, FIGURES, RANKING]), 2);
});

test('executed notebook: each is stated as not reproduced, naming the source and its pinned package, with no code cell and no citation', () => {
  for (const step of [FIGURES, RANKING]) {
    const out = renderFetchToolCell(step, { dataFrameIndex: 1, defaultPortal: '' });
    assert.ok(out, `${step.name} renders no step`);
    assert.ok(out!.cells.every((cell) => cell.cell_type === 'markdown'));
    assert.deepEqual([out!.producedDataFrame, out!.citation], [false, null]);
    const md = text(out!.cells);
    assert.match(md, /U\.S\. Census MCP Server/, md);
    assert.ok(md.includes('`@cyanheads/census-mcp-server@0.9.2`'), md);
    assert.doesNotMatch(md, /section of law|aggregated data|fetch_opencontext|Socrata/i, `the step borrows another source's sentence:\n${md}`);
  }
  const summary = text([renderDiscoverySummaryCell([FIND, FIGURES], '')!]);
  assert.match(summary, /- `census_list_datasets`/);
  assert.doesNotMatch(summary, /census_query_data/, 'the step is also listed as discovery');
});

test('NYC Charter\'s section read keeps its own sentence', () => {
  const md = text(renderFetchToolCell(call('nyc_charter__get_section', { citation: '1', corpus: 'charter' }), { dataFrameIndex: 1, defaultPortal: '' })!.cells);
  assert.match(md, /The original analysis read a section of law through `get_section`, a tool of the NYC Charter, Laws and Rules MCP Server, which the instance runs from the pinned package `@betanyc\/nyc-charter-laws-rules@0\.3\.1`\./);
});

test('skeleton notebook: the figures are a step with no URL', () => {
  const nb = generateNotebook('How many people live in New York?', null, [FIND, FIGURES] as never, 'An answer.', { origin: null, host: null, platformTitle: null } as never);
  const all = text(nb.cells as never);
  assert.equal((all.match(/^## Step \d+:/gm) ?? []).length, 1, all);
  assert.match(all, /This step called `census_query_data`/, all);
  assert.doesNotMatch(all, /url = "/);
});
