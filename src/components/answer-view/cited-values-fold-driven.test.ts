// CV3c (Sprint CV-1, website #837; contract §16.2 items 1 to 3, the seat's answers Q-A = A2 and Q-B = B2): where the
// fold of G0b's rulings changes what the reader's view draws, not only its words.
//   - W24 = C, Q-B = B2: the detail draws D3 only where the value's text differs from the text shown where the detail
//     opened: the mark's text from a mark, the list line's text (cut at 120 characters with L5) from the list.
//   - W27 = B: L4 only on an entry that is marked, at two or more places.
//   - W25 = B, Q-A = A2: under the held line, B's annotation where the run's citing step read at least one value; the
//     base's annotation otherwise, and with the setting off (no field on the event) the base's line and annotation.
//
// WHAT IS DRIVEN. The real adapters and the real `AnswerView`, and for the hold the hook's own event handler
// (`handleComparisonEvent`) and the real `ProgressLog`, mounted on R6's surface harness: a click is the element's own
// `onClick`. Expected lines are read from the words table, except the hold's annotation, which is written out below as
// ruled (`words-fold.test.ts` pins the table's entry to the same text), so a table without it fails at an assertion.
//
// SHAPED TO FAIL. Before the fold the detail draws D3 on every entry, from a mark and from the list alike; L4 is drawn on
// every entry with two places, marked or not, the notebook's outputs branch included; and the hook drops the held event's
// field, so every held line carries the base's annotation. The fixtures hold each case on both sides: a number whose shown
// text has separators (1,694,251: drawn) and one whose has none (77: left out); a text value equal to its shown text
// (left out); a decimal shown with a trailing zero (2.50: drawn); a text value over 120 characters equal to its shown
// text (from its mark, left out; from the list, drawn, the full value); an entry marked at two places and an entry not
// marked at two places; and a held run whose citing step read a value beside one whose step read none.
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
const ProgressLog = (await load('components/ProgressLog.tsx')).default as ComponentType<Record<string, unknown>>;
const { adaptComparison } = await load('components/answer-view/adapt-comparison.ts');
const { adaptNotebook } = await load('components/answer-view/adapt-notebook.ts');
const { handleComparisonEvent } = await load('hooks/useStreamingComparison.ts');
const { getEducationalAnnotation } = await load('lib/streaming.ts');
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

const MODEL = 'vendor/model-fixture-1';
const INSTANCE = 'instance.example.test';

function place(text: string, shown: string, k = 0): [number, number] {
  let at = -1;
  for (let i = 0; i <= k; i++) {
    at = text.indexOf(shown, at + 1);
    assert.ok(at >= 0, `premise: the fixture text holds ${shown} (${k})`);
  }
  const start = Buffer.byteLength(text.slice(0, at), 'utf8');
  return [start, start + Buffer.byteLength(shown, 'utf8')];
}
const props = (el: HostElement) => el.props as Record<string, unknown>;
const byPart = (s: Surface, name: string) => s.elements().filter((el) => props(el)['data-part'] === name);
const ofEntry = (els: HostElement[], n: number) => els.filter((el) => Number(props(el)['data-cited-n']) === n);

const start = (iteration: number, toolName: string, operationType: string) =>
  ({ message: 'm', timestamp: 0, phase: 'tool_start', iteration, toolName, operationType, isComplete: true });
const CALLS = [
  { name: 'socrata__get_data', operationType: 'query', args: { type: 'query', dataset_id: 'cnt1-0001' }, resultSummary: { rows: 5, columns: 6 } },
  { name: 'cite_values', operationType: 'cite_values', args: { citations: [] }, citeOutcome: 'accepted' },
];
const GROUPS = [
  { iteration: 1, label: 'Querying', isComplete: true, entries: [start(1, 'socrata__get_data', 'query')] },
  { iteration: 2, label: citedWord('S1.b'), isComplete: true, entries: [start(2, 'cite_values', 'cite_values')] },
];
const live = (content: string, list: unknown) => adaptComparison({
  content, isComplete: true, isActive: false, queryText: 'How many?', toolsCalled: CALLS, progressGroups: GROUPS,
  progressLog: GROUPS.flatMap((g) => g.entries), model: MODEL, evidenceTrace: null, instance: INSTANCE, citedValues: list,
});
const REF = citedWord('N1.round.b', { place: 1, round: 1 });

// --- W24 = C, Q-B = B2: D3's place ---------------------------------------------------------------------------------------

const LONG = 'Department of Housing Preservation and Development, Division of Code Enforcement, Bureau of Emergency Repair and Inspection Services';
const D3_TEXT = `The Bronx had 1,694,251 complaints; Queens had 77; the busiest borough was Manhattan; the rate was 2.50. The office was ${LONG}.`;
const D3_LIST = [
  { n: 1, value: 1694251, shown: '1,694,251', call: 1, row: 1, column: 'count', places: [place(D3_TEXT, '1,694,251')] },
  { n: 2, value: 77, shown: '77', call: 1, row: 2, column: 'count', places: [place(D3_TEXT, '77')] },
  { n: 3, value: 'Manhattan', shown: 'Manhattan', call: 1, row: 3, column: 'borough', places: [place(D3_TEXT, 'Manhattan')] },
  { n: 4, value: 2.5, shown: '2.50', call: 1, row: 4, column: 'rate', places: [place(D3_TEXT, '2.50')] },
  { n: 5, value: LONG, shown: LONG, call: 1, row: 5, column: 'office', places: [place(D3_TEXT, LONG)] },
];

/** The value lines of the open details, after choosing `part` for entry `n`. */
async function valueLinesFrom(part: 'cited-mark' | 'cited-entry-button', n: number): Promise<string[]> {
  const s = await show(h(AnswerView, { model: live(D3_TEXT, D3_LIST) }));
  // The first: the view may draw the answer more than once (the envelope's copy); the list is drawn once.
  const target = ofEntry(byPart(s, part), n);
  assert.ok(target.length >= 1, `premise: a ${part} for entry ${n}`);
  await s.click(target[0]);
  await s.settle();
  const details = byPart(s, 'cited-detail');
  assert.equal(details.length, 1, `premise: entry ${n}'s detail is open (${part})`);
  assert.equal(Number(props(details[0])['data-cited-n']), n);
  return byPart(s, 'cited-detail-value').map((el) => textOf(el));
}

test('CV3c W24 = C (red): from a mark, D3 is drawn only where the value\'s text differs from the mark\'s text', async () => {
  assert.ok(LONG.length > 120, `premise: the long value is over 120 characters (${LONG.length})`);
  const cases: Array<[number, string | null]> = [
    [1, citedWord('D3', { value: '1694251' })],
    [2, null],
    [3, null],
    [4, citedWord('D3', { value: '2.5' })],
    // Q-B = B2: the mark's text is the whole value, so the value line would say it again.
    [5, null],
  ];
  for (const [n, line] of cases) {
    assert.deepEqual(await valueLinesFrom('cited-mark', n), line === null ? [] : [line], `entry ${n}, from its mark`);
  }
});

test('CV3c W24 = C, Q-B = B2 (red): from the list, D3 is drawn where the value differs from the list line\'s text; a value the list cut gets its full value', async () => {
  const cut = citedWord('L2.a', { n: 5, shown: `${Array.from(LONG).slice(0, 120).join('')}${citedWord('L5')}`, callRef: REF, row: 5, resultRows: 5, column: 'office' });
  const s = await show(h(AnswerView, { model: live(D3_TEXT, D3_LIST) }));
  assert.equal(textOf(ofEntry(byPart(s, 'cited-entry-button'), 5)[0]), cut, 'premise: the list line cuts the long value at 120 characters, with L5');
  const cases: Array<[number, string | null]> = [
    [1, citedWord('D3', { value: '1694251' })],
    [2, null],
    [3, null],
    [5, citedWord('D3', { value: LONG })],
  ];
  for (const [n, line] of cases) {
    assert.deepEqual(await valueLinesFrom('cited-entry-button', n), line === null ? [] : [line], `entry ${n}, from the list`);
  }
});

// --- W27 = B: L4's place --------------------------------------------------------------------------------------------------

const L4_TEXT = 'Brooklyn had 1,234 rows, and again 1,234 rows; Queens had 99, then 98.';
const L4_LIST = [
  // Marked at both places.
  { n: 1, value: 1234, shown: '1,234', call: 1, row: 1, column: 'count', places: [place(L4_TEXT, '1,234'), place(L4_TEXT, '1,234', 1)] },
  // Its second place holds "98", not its shown: not marked, at two places.
  { n: 2, value: 99, shown: '99', call: 1, row: 2, column: 'count', places: [place(L4_TEXT, '99'), place(L4_TEXT, '98')] },
];
const line = (e: (typeof L4_LIST)[number], ref: string, rows: number) => citedWord('L2.a', { n: e.n, shown: e.shown, callRef: ref, row: e.row, resultRows: rows, column: e.column });

test('CV3c W27 = B (red): L4 only on a marked entry at two or more places; not on an entry not marked, nor on the outputs branch', async () => {
  const s = await show(h(AnswerView, { model: live(L4_TEXT, L4_LIST) }));
  const lines = byPart(s, 'cited-entry-button').map((el) => textOf(el));
  const answers = byPart(s, 'answer').length;
  assert.ok(answers >= 1, 'premise: the answer is drawn');
  assert.equal(ofEntry(byPart(s, 'cited-mark'), 1).length, 2 * answers, `premise: entry 1 is marked at both places, in each of the ${answers} answers drawn`);
  assert.equal(ofEntry(byPart(s, 'cited-mark'), 2).length, 0, 'premise: entry 2 is not marked');
  assert.deepEqual(lines, [
    `${line(L4_LIST[0], REF, 5)} · ${citedWord('L4', { p: 2 })}`,
    line(L4_LIST[1], REF, 5),
  ], 'the live answer\'s list');

  // The Sandbox answer shown as a cell's outputs: no entry is marked, so none carries L4.
  const notebook = {
    nbformat: 4, nbformat_minor: 5,
    metadata: { extensions: { 'org.civicaitools.notebook': { provenance: 'executed' } } },
    cells: [{ cell_type: 'code', metadata: { role: 'synthesis' }, execution_count: 1, source: ['x'], outputs: [{ output_type: 'display_data', metadata: {}, data: { 'text/html': '<table><tr><td>1,234</td></tr></table>' } }] }],
  };
  const outputs = await show(h(AnswerView, { model: adaptNotebook({
    notebook, prompt: 'q', model: MODEL, portal: '', toolCalls: [CALLS[0]], stepGroups: [GROUPS[0]], instance: INSTANCE, socrataMcpUrl: null,
    citedValues: [L4_LIST[0]],
  }) }));
  assert.equal(byPart(outputs, 'cited-mark').length, 0, 'premise: no mark on the outputs branch');
  assert.deepEqual(byPart(outputs, 'cited-entry-button').map((el) => textOf(el)), [line(L4_LIST[0], REF, 5)], 'the outputs branch\'s list');
});

// --- W25 = B, Q-A = A2: the annotation under the held line ----------------------------------------------------------------

/** B's annotation, as ruled (W25 = B); `words-fold.test.ts` pins `held.annotation` to these bytes. */
const HELD_ANNOTATION = 'The AI is writing its answer. This site then writes in the cited values.';
const HELD_LINE = 'Writing the answer…';
const BASE_ANNOTATION = getEducationalAnnotation('synthesize') as string;

interface PanelState { progressLog: Array<Record<string, unknown>>; progressGroups: unknown[] }
interface State { withMcp: PanelState; withoutMcp: PanelState }

/** The with-data panel's steps after `events`, folded by the hook's own handler, drawn by `ProgressLog` while active. */
async function heldView(last: Record<string, unknown>): Promise<string> {
  const panel = () => ({ content: '', progress: null, progressLog: [], progressGroups: [], isComplete: false });
  let state = { withoutMcp: panel(), withMcp: panel(), isLoading: true, error: null, evidenceTrace: null, mcpOnly: true } as unknown as State;
  const setState = (update: unknown) => { state = typeof update === 'function' ? (update as (s: State) => State)(state) : (update as State); };
  const get = { type: 'query', dataset_id: 'cnt1-0001' };
  const events: Array<Record<string, unknown>> = [
    { type: 'progress', message: 'Reading your question...', phase: 'analyze' },
    { type: 'progress', message: 'Querying cnt1-0001', phase: 'tool_start', iteration: 1, toolName: 'socrata__get_data', operationType: 'query', args: get },
    { type: 'progress', message: 'Querying cnt1-0001', phase: 'tool_complete', iteration: 1, toolName: 'socrata__get_data', operationType: 'query', duration_ms: 300 },
    { type: 'progress', message: 'Analyzing results and deciding next step...', phase: 'thinking', iteration: 1 },
    last,
  ];
  for (const event of events) handleComparisonEvent({ ...event, panel: 'withMcp' }, setState);
  const p = state.withMcp;
  const s = await show(h(ProgressLog, {
    groups: p.progressGroups, standaloneEntries: p.progressLog.filter((e) => !e.iteration), variant: 'with-mcp', isActive: true,
  }));
  return s.text();
}

test('CV3c W25 = B, Q-A = A2 (red): B\'s annotation under the held line where the citing step read a value; the base\'s otherwise, and with the setting off', async () => {
  assert.notEqual(HELD_ANNOTATION, BASE_ANNOTATION, 'premise: the two annotations differ');
  const read = await heldView({ type: 'progress', message: HELD_LINE, phase: 'synthesize', citedValuesRead: true });
  assert.ok(read.includes(HELD_LINE), `premise: the held line is drawn: ${read}`);
  assert.ok(read.includes(HELD_ANNOTATION), `a value was read: B's annotation stands under the held line: ${read}`);
  assert.ok(!read.includes(BASE_ANNOTATION), 'and not the base\'s');

  const none = await heldView({ type: 'progress', message: HELD_LINE, phase: 'synthesize', citedValuesRead: false });
  assert.ok(none.includes(HELD_LINE) && none.includes(BASE_ANNOTATION), `no value was read: the base's annotation: ${none}`);
  assert.ok(!none.includes(HELD_ANNOTATION), 'B\'s annotation would name cited values the answer will not have');

  // The setting off: nothing is held, the event carries no field, and the base's line and annotation are drawn.
  const off = await heldView({ type: 'progress', message: 'Generating final response...', phase: 'synthesize' });
  assert.ok(off.includes('Generating final response...') && off.includes(BASE_ANNOTATION) && !off.includes(HELD_ANNOTATION), off);
});
