// CV3c3 (Sprint CV-1, website #837; the seat's R1 of F1): the map part's source line on a live answer that has cited
// values names the call as the marks and the steps name it, "request {place} of step {round}", and keeps "step {n}" by
// call order where the steps are numbered by call: a live answer without cited values, and the record page.
//
// WHAT IS DRIVEN. The real adapters (`adaptComparison`, `adaptRecord`), the real `AnswerView`, `MapPart` and the real step
// list (`ProgressLog`), mounted on R6's surface harness (`src/components/sources/surface-test-harness.ts`). The line is
// read from the rendered map part (`data-part="map-source-line"`); the step the reader finds is read from the same view,
// after a list entry's "Show …" move, which `ProgressLog` resolves by its own round map. Every expected line is a literal
// or read from the words table (`src/lib/cited-values/words.ts`), never from the code under test.
//
// SHAPED TO FAIL. The live fixture is the pictured run's shape (a load, four queries in one round, the map, the citing
// call): the mapped query is the fifth call and the fourth request of the second round, so call order and round order
// give different numbers, and no step 5 exists among the four rounds. At `408ff1a` the line reads "step 5" there. The
// unplaced fixture's rounds hold fewer calls than the run made, so the mapped call is in no round; at `408ff1a` its line
// reads "step 5" too. The two unchanged surfaces pass at `408ff1a` and fail if the round reading leaks into them.
//
// Run with: npm test

import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ComponentType } from 'react';
import { CONSENT_SURFACE_STUBS, SRC, h, mount, registerSurfaceHooks, sessions, textOf, type HostElement, type Surface } from '../sources/surface-test-harness.ts';

registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS });
sessions.server = null;
sessions.client = { status: 'unauthenticated', data: null };

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const AnswerView = (await load('components/answer-view/AnswerView.tsx')).default as ComponentType<Record<string, unknown>>;
const { adaptComparison } = await load('components/answer-view/adapt-comparison.ts');
const { adaptRecord } = await load('components/answer-view/adapt-record.ts');
// By a variable: the words table is the instrument's own reference.
const WORDS: string = 'lib/cited-values/words.ts';
const { citedWord } = (await load(WORDS)) as { citedWord: (id: string, values?: Record<string, string | number>) => string };

const mounted: Surface[] = [];
afterEach(() => { for (const s of mounted.splice(0)) s.unmount(); });
async function show(element: ReturnType<typeof h>): Promise<Surface> {
  const s = await mount(element);
  mounted.push(s);
  await s.settle();
  return s;
}

const part = (el: HostElement) => (el.props as Record<string, unknown>)['data-part'];
const byPart = (s: Surface, name: string) => s.elements().filter((el) => part(el) === name);
const marked = (s: Surface) => s.elements().filter((el) => (el.props as Record<string, unknown>)['data-cited-target'] !== undefined);
/** The one rendered source line of the map part. */
function sourceLine(s: Surface): string {
  const lines = byPart(s, 'map-source-line').map((el) => textOf(el));
  assert.equal(lines.length, 1, `premise: one map source line (found ${JSON.stringify(lines)})`);
  return lines[0];
}

/** The first `[start, end]` of `shown` in `text`, in UTF-8 bytes. */
function place(text: string, shown: string): [number, number] {
  const at = text.indexOf(shown);
  assert.ok(at >= 0, `premise: the fixture text holds ${shown}`);
  const start = Buffer.byteLength(text.slice(0, at), 'utf8');
  return [start, start + Buffer.byteLength(shown, 'utf8')];
}

/** Open entry `n`'s detail from the list, then choose its "Show …" button; returns the button's words. */
async function moveFromList(s: Surface, n: number): Promise<string> {
  const entry = byPart(s, 'cited-entry-button').find((el) => Number((el.props as Record<string, unknown>)['data-cited-n']) === n);
  assert.ok(entry, `a list entry for value ${n}`);
  await s.click(entry!);
  await s.settle();
  const moves = byPart(s, 'cited-move').filter((el) => Number((el.props as Record<string, unknown>)['data-cited-n']) === n);
  assert.equal(moves.length, 1, `value ${n}'s detail has one "Show …" button (found ${moves.length})`);
  const label = textOf(moves[0]);
  await s.click(moves[0]);
  await s.settle();
  return label;
}

// --- The run: the pictured shape ------------------------------------------------------------------------------------

type Attr = { key: string; value: { stringValue: string } };
const attr = (key: string, value: string): Attr => ({ key, value: { stringValue: value } });
const MAP_REF = JSON.stringify({ id: 'plain-map', version: '1' });
const feature = (id: string, lon: number, lat: number, name: string) => ({ type: 'Feature', id, geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { name } });
const MAP = { name: 'n', description: '', basemap: null, extent: { zoom: { mode: 'range', min: 0, max: 22 } }, view: null, legend: null, features: [feature('1', -73.99, 40.71, 'Noise'), feature('2', -73.98, 40.72, 'Heat'), feature('4', -73.95, 40.75, 'Leak')] };
const DRAWN = { outcome: { drawn: true }, counts: { returned: 5, drawn: 3, withoutLocation: 2, beyondCap: 0 }, map: MAP };
const NO_COLUMN = { outcome: { drawn: false, reason: 'no-location-columns' }, counts: { returned: 5, drawn: 0, withoutLocation: 5, beyondCap: 0 } };
const traceOf = (result: unknown) => ({
  resourceSpans: [{ scopeSpans: [{ spans: [{ spanId: 'r', name: 'analysis', attributes: [attr('analysis.output_format', MAP_REF), attr('analysis.output_format_result', JSON.stringify(result))] }] }] }],
});

const q = (id: string) => ({ type: 'query', dataset_id: id, query: 'SELECT *' });
const PRESENT = { result: 5, label: 'complaint_type' };
const CITE = { citations: [{ call: 2, row: 2, column: 'count' }, { call: 5, row: 1, column: 'n' }] };
const CALLS = [
  { name: 'load_source', operationType: 'load_source', args: { alias: 'socrata' } },
  { name: 'socrata__get_data', operationType: 'query', args: q('cnt1-0001'), resultSummary: { rows: 3, columns: 2 } },
  { name: 'socrata__get_data', operationType: 'query', args: q('one1-0001'), resultSummary: { rows: 1, columns: 2 } },
  { name: 'socrata__get_data', operationType: 'query', args: q('tot1-0001') },
  { name: 'socrata__get_data', operationType: 'query', args: q('pts1-0001'), resultSummary: { rows: 5, columns: 4 } },
  { name: 'present_result', operationType: 'present_result', args: PRESENT, presentOutcome: 'accepted' },
  { name: 'cite_values', operationType: 'cite_values', args: CITE, citeOutcome: 'accepted' },
];
const start = (iteration: number, toolName: string, operationType: string, args: Record<string, unknown>) =>
  ({ message: `${toolName} ${String(args.dataset_id ?? '')}`, timestamp: 0, phase: 'tool_start', iteration, toolName, operationType, args, isComplete: true });
/** Step 1 the load, step 2 the four queries, step 3 the map, step 4 the citing call. */
const GROUPS = [
  { iteration: 1, label: 'Load Socrata', isComplete: true, entries: [start(1, 'load_source', 'load_source', { alias: 'socrata' })] },
  { iteration: 2, label: 'Querying multiple datasets', isComplete: true, entries: ['cnt1-0001', 'one1-0001', 'tot1-0001', 'pts1-0001'].map((id) => start(2, 'socrata__get_data', 'query', q(id))) },
  { iteration: 3, label: 'Choosing what to map', isComplete: true, entries: [start(3, 'present_result', 'present_result', PRESENT)] },
  { iteration: 4, label: citedWord('S1.b'), isComplete: true, entries: [start(4, 'cite_values', 'cite_values', CITE)] },
];
/** The rounds hold the load and three queries only: the fourth query, the map and the citing call are in no round. */
const SHORT_GROUPS = [GROUPS[0], { ...GROUPS[1], entries: GROUPS[1].entries.slice(0, 3) }];

const ANSWER = 'The Bronx had 1,694,251 complaints, and the mapped dataset counts 12,345.';
const LIST = [
  { n: 1, value: 1694251, shown: '1,694,251', call: 2, row: 2, column: 'count', places: [place(ANSWER, '1,694,251')] },
  // The mapped call itself, so the list names it beside the map's line.
  { n: 2, value: 12345, shown: '12,345', call: 5, row: 1, column: 'n', places: [place(ANSWER, '12,345')] },
];

const live = (o: { result?: unknown; groups?: unknown[]; list?: unknown; setting?: boolean } = {}) => {
  const groups = o.groups ?? GROUPS;
  return adaptComparison({
    content: ANSWER, isComplete: true, isActive: false, queryText: 'How many complaints?', toolsCalled: CALLS,
    progressGroups: groups, progressLog: (groups as Array<{ entries: unknown[] }>).flatMap((g) => g.entries),
    model: 'vendor/model-fixture-1', evidenceTrace: traceOf(o.result ?? DRAWN), instance: 'instance.example.test',
    ...('list' in o ? { citedValues: o.list } : { citedValues: LIST }),
    ...(o.setting !== undefined ? { citedValuesSetting: o.setting } : {}),
  });
};

// --- Cited values on: the line names the request and the step the marks and the steps name -----------------------------

test('CV3c3 F1 (red): with cited values, a drawn map\'s line names "request 4 of step 2", as the list and "Show all steps" do', async () => {
  const ref = citedWord('N1.round.b', { place: 4, round: 2 });
  assert.equal(ref, 'request 4 of step 2', 'premise: the words table names the call so');
  const s = await show(h(AnswerView, { model: live() }));
  // The line: the seat's words (7654664437, point 1).
  assert.equal(sourceLine(s), 'The mapped rows come from request 4 of step 2, which returned 5 rows.');
  assert.ok(!/ from step \d/.test(textOf(byPart(s, 'map')[0])), 'the map part names no step by call order');
  // The list names the mapped call by the same words (the adapter's round map).
  const entry = byPart(s, 'cited-entry-button').find((el) => Number((el.props as Record<string, unknown>)['data-cited-n']) === 2);
  assert.ok(entry && textOf(entry).includes(` · ${ref} · `), `the list names the mapped call ${ref}: "${entry ? textOf(entry) : ''}"`);
  // ProgressLog's own round map: the move shows the steps by round and marks the card that is the mapped query.
  assert.equal(await moveFromList(s, 2), citedWord('D7.round.b', { place: 4, round: 2 }));
  const target = marked(s);
  assert.equal(target.length, 1, 'one card is marked');
  // The card prints its number and its row count: the fourth card of its round, and pts1-0001 is the one call that
  // returned 5 rows (cnt1 3, one1 1, tot1 none recorded).
  assert.match(textOf(target[0]), /^4\b/, `the marked card is the round's fourth: "${textOf(target[0])}"`);
  assert.match(textOf(target[0]), /\b5 rows\b/, `the marked card is the mapped query: "${textOf(target[0])}"`);
  const headings = byPart(s, 'step-round-heading').map((el) => textOf(el));
  assert.equal(headings.length, 4, `four rounds, no step 5: ${JSON.stringify(headings)}`);
  assert.ok(headings[1].startsWith(citedWord('N2.step', { round: 2 })), `the second round is headed "Step 2": ${JSON.stringify(headings)}`);
  assert.equal(sourceLine(s), 'The mapped rows come from request 4 of step 2, which returned 5 rows.', 'the line is unchanged by the move');
});

test('CV3c3 F1 (red): with cited values, a "No map" line from an accepted choice names the request and its step too', async () => {
  const s = await show(h(AnswerView, { model: live({ result: NO_COLUMN }) }));
  assert.equal(sourceLine(s), 'The data chosen for the map comes from request 4 of step 2, which returned 5 rows.');
});

test('CV3c3 F1 (red): with cited values, a mapped call no round holds reads "a request with no recorded step", as its list entry does', async () => {
  const unplaced = citedWord('N1.unplaced');
  assert.equal(unplaced, 'a request with no recorded step', 'premise: the words table names an unplaced call so');
  const s = await show(h(AnswerView, { model: live({ groups: SHORT_GROUPS }) }));
  assert.equal(sourceLine(s), 'The mapped rows come from a request with no recorded step, which returned 5 rows.');
  const entry = byPart(s, 'cited-entry-button').find((el) => Number((el.props as Record<string, unknown>)['data-cited-n']) === 2);
  assert.ok(entry && textOf(entry).includes(` · ${unplaced} · `), `premise: the list names the mapped call ${unplaced}: "${entry ? textOf(entry) : ''}"`);
});

// --- Unchanged: no cited values (steps by call), and the record page ---------------------------------------------------

test('CV3c3 F1 (pin): without cited values the live line still reads "step 5", by call order, the setting on or off', async () => {
  for (const [name, o] of [
    ['no list, the setting off', { list: undefined }],
    ['no list, the setting on', { list: undefined, setting: true }],
    ['an empty list, the setting on', { list: [], setting: true }],
  ] as const) {
    const s = await show(h(AnswerView, { model: live(o) }));
    assert.equal(sourceLine(s), 'The mapped rows come from step 5, which returned 5 rows.', name);
    assert.equal(byPart(s, 'cited-entry-button').length, 0, `${name}: premise: no cited values are drawn`);
  }
  const none = await show(h(AnswerView, { model: live({ list: undefined, result: NO_COLUMN }) }));
  assert.equal(sourceLine(none), 'The data chosen for the map comes from step 5, which returned 5 rows.', 'no list, "No map"');
  // A list, but no steps to number by round (the provider is not mounted): the line keeps the call order.
  const noSteps = adaptComparison({
    content: ANSWER, isComplete: true, isActive: false, queryText: 'q', toolsCalled: CALLS, progressGroups: [], progressLog: [],
    evidenceTrace: traceOf(DRAWN), instance: 'instance.example.test', citedValues: LIST,
  });
  assert.equal(noSteps.steps, null, 'premise: no steps');
  assert.equal(noSteps.map.outcome.sourceLine, 'The mapped rows come from step 5, which returned 5 rows.', 'a list and no steps');
});

const span = (attrs: Record<string, string>) => ({ name: 'mcp_tool_call', attributes: Object.entries(attrs).map(([k, v]) => attr(k, v)) });
const RECORD_ANSWER = ANSWER;
const RECORD_LIST = [
  { n: 1, value: 1694251, shown: '1,694,251', call: 1, row: 2, column: 'count', places: [place(RECORD_ANSWER, '1,694,251')] },
  { n: 2, value: 12345, shown: '12,345', call: 4, row: 1, column: 'n', places: [place(RECORD_ANSWER, '12,345')] },
];
function recordPkg(): Record<string, unknown> {
  const query = (id: string, rows?: number) => ({ tool: 'socrata__get_data', operationType: 'query', arguments: q(id), ...(rows !== undefined ? { resultRows: rows, resultColumns: 2 } : {}) });
  return {
    metadata: { schemaVersion: '0.1.0', packageId: 'cv3c3', createdAt: '2026-12-12T12:00:00.000Z', signingKeyId: 'platform:fixture', captureMethod: 'chat-flow-stream' },
    prompt: { hash: 'd'.repeat(64), visibility: 'full_text', text: 'How many complaints?' },
    queries: [
      query('cnt1-0001', 3), query('one1-0001', 1), query('tot1-0001'), query('pts1-0001', 5),
      { tool: 'present_result', operationType: 'present_result', arguments: { result: 4, label: 'complaint_type' } },
      { tool: 'cite_values', operationType: 'cite_values', arguments: { citations: [{ call: 1, row: 2, column: 'count' }, { call: 4, row: 1, column: 'n' }] } },
    ],
    trace: { resourceSpans: [{ scopeSpans: [{ spans: [
      ...[1, 2, 3, 4].map(() => span({ 'tool.name': 'socrata__get_data', 'tool.operation_type': 'query' })),
      span({ 'tool.name': 'present_result', 'tool.operation_type': 'present_result', 'tool.present_outcome': 'accepted' }),
      span({ 'tool.name': 'cite_values', 'tool.operation_type': 'cite_values', 'tool.cite_outcome': 'accepted' }),
    ] }] }] },
    cost: { model: 'vendor/model-fixture-1', promptTokens: 10, completionTokens: 5, totalTokens: 15, durationMs: 1000 },
    skillMetadata: { systemPromptHash: 'e'.repeat(64) },
    output: RECORD_ANSWER,
    summary: 'A fixture.',
    dataSources: [],
    extensions: {
      'org.civicaitools.cited-values': { values: RECORD_LIST },
      'org.civicaitools.output-format': { preset: { id: 'plain-map', version: '1' }, ...DRAWN },
    },
  };
}

test('CV3c3 F1 (pin): the record page\'s line still reads "step 4", its own one-step-per-call numbering, with cited values', async () => {
  const pkg = recordPkg();
  const model = adaptRecord({
    stored: pkg,
    resolution: { pkg, outputIsBlob: false, outputBlobRef: null, skillTextIsBlob: false, skillTextBlobRef: null },
    row: { slug: 'cv3c3-record', summary: 'A fixture.', contentProfile: null, captureMethod: 'chat-flow-stream' },
    instance: 'instance.example.test',
  });
  const s = await show(h(AnswerView, { model, sectionHeading: 'h2' }));
  assert.ok(byPart(s, 'cited-entry-button').length === 2, 'premise: the record page draws its cited values');
  assert.equal(sourceLine(s), 'The mapped rows come from step 4, which returned 5 rows.');
  // The step the reader finds: the record page's fourth step is the mapped query, and the list names it "step 4".
  const entry = byPart(s, 'cited-entry-button').find((el) => Number((el.props as Record<string, unknown>)['data-cited-n']) === 2);
  assert.ok(entry && textOf(entry).includes(` · ${citedWord('N1.call', { call: 4 })} · `), `the list names it step 4: "${entry ? textOf(entry) : ''}"`);
  const steps = byPart(s, 'step-call').map((el) => textOf(el));
  assert.ok(steps[3]?.includes('pts1-0001'), `the fourth step is the mapped query: ${JSON.stringify(steps)}`);
});
