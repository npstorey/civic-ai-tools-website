// CV3b (Sprint CV-1, website #837; contract §6.2 items 1, 3, 4 and 5, §5 items 1, 4, 5, 7 and 10; CV3a's flags 3 to
// 6; W16 = B): the move from a cited value to its call in the steps, the Sandbox answer's two branches, the citing
// step's label and line, the author line, the run's mismatch line, a figure inside a link, and the published page's
// words, as a reader meets them on each surface.
//
// WHAT IS DRIVEN. The real adapters (`adaptComparison`, `adaptNotebook`, `adaptRecord`), the real `AnswerView` and the
// real step lists (`ProgressLog`, `StepsPartView`, `ToolCallCard`), mounted on R6's surface harness
// (`src/components/sources/surface-test-harness.ts`): every component under `src/` keeps its state, and a click is the
// element's own `onClick`. A list entry opens its detail, the detail's "Show …" button is clicked, and the step lists
// are read after the render the click caused. `/explore`'s panel (`LiveResponsePanel`) is mounted as its page mounts it.
// Every expected line is read from the words table (`src/lib/cited-values/words.ts`), never from the code under test.
// The browser half (focus, scroll, a closed disclosure opened, both layouts at 390 and 1,280) is `scripts/layout-
// measure`'s check 11.
//
// SHAPED TO FAIL. A step holds three calls and the cited one is not the first; on the Sandbox surface the cited call is a
// repeat of the call before it (D10 = (a): each position its own row), so a move that found the call by its arguments
// would land one row early; the citing step's request names one cell twice, so a count of locations that did not count
// a cell once reads one more; the record page's citing call states each outcome in turn. At the base no detail has a
// "Show …" button, no row is ever marked, the citing step reads "Calling cite_values"/"Gathering data" with no line, the
// author line is the model's alone, a run draws no S9, a notebook's outputs draw no S11, a figure inside a link has no
// mark, and `/explore` draws no mark.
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
const LiveResponsePanel = (await load('components/explore/LiveResponsePanel.tsx')).default as ComponentType<Record<string, unknown>>;
const { HostLinksProvider } = await load('components/HostLinksProvider.tsx');
const { adaptComparison } = await load('components/answer-view/adapt-comparison.ts');
const { adaptNotebook } = await load('components/answer-view/adapt-notebook.ts');
const { adaptRecord } = await load('components/answer-view/adapt-record.ts');
const { formatModelName } = await load('lib/models.ts');
const { formatToolProgress } = await load('lib/streaming.ts');
const { generateGroupLabel, openStepLabel } = await load('lib/answer-view/steps.ts');
// By a variable: the words table is the instrument's own reference.
const WORDS: string = 'lib/cited-values/words.ts';
const { citedWord } = (await load(WORDS)) as { citedWord: (id: string, values?: Record<string, string | number>, surface?: 'run' | 'published') => string };

const mounted: Surface[] = [];
afterEach(() => { for (const s of mounted.splice(0)) s.unmount(); });
async function show(element: ReturnType<typeof h>): Promise<Surface> {
  const s = await mount(element);
  mounted.push(s);
  await s.settle();
  return s;
}

const INSTANCE = 'instance.example.test';
const MODEL = 'vendor/model-fixture-1';
const MODEL_NAME = formatModelName(MODEL) as string;

/** The first `[start, end]` of `shown` in `text`, in UTF-8 bytes. */
function place(text: string, shown: string): [number, number] {
  const at = text.indexOf(shown);
  assert.ok(at >= 0, `premise: the fixture text holds ${shown}`);
  const start = Buffer.byteLength(text.slice(0, at), 'utf8');
  return [start, start + Buffer.byteLength(shown, 'utf8')];
}
const part = (el: HostElement) => (el.props as Record<string, unknown>)['data-part'];
const byPart = (s: Surface, name: string) => s.elements().filter((el) => part(el) === name);
const marked = (s: Surface) => s.elements().filter((el) => (el.props as Record<string, unknown>)['data-cited-target'] !== undefined);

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

const start = (iteration: number, toolName: string, operationType: string, message = 'm', extra: Record<string, unknown> = {}) =>
  ({ message, timestamp: 0, phase: 'tool_start', iteration, toolName, operationType, isComplete: true, ...extra });

// --- The live answer: a round of three calls, the cited one second ------------------------------------------------------

const LIVE_ANSWER = 'Brooklyn had 1,234 rows.';
const LIVE_LIST = [{ n: 1, value: 1234, shown: '1,234', call: 2, row: 1, column: 'n', places: [place(LIVE_ANSWER, '1,234')] }];
const LIVE_CALLS = [
  { name: 'socrata__get_data', operationType: 'query', args: { type: 'query', dataset_id: 'aaaa-0001' }, resultSummary: { rows: 3, columns: 2 } },
  { name: 'socrata__get_data', operationType: 'query', args: { type: 'query', dataset_id: 'bbbb-0001' }, resultSummary: { rows: 5, columns: 2 } },
  { name: 'socrata__get_data', operationType: 'query', args: { type: 'query', dataset_id: 'cccc-0001' }, resultSummary: { rows: 2, columns: 2 } },
  { name: 'cite_values', operationType: 'cite_values', args: { citations: [{ call: 2, row: 1, column: 'n' }] }, citeOutcome: 'accepted' },
];
const LIVE_GROUPS = [
  { iteration: 1, label: 'Querying multiple datasets', isComplete: true, entries: [start(1, 'socrata__get_data', 'query', 'Querying aaaa'), start(1, 'socrata__get_data', 'query', 'Querying bbbb'), start(1, 'socrata__get_data', 'query', 'Querying cccc')] },
  { iteration: 2, label: citedWord('S1.b'), isComplete: true, entries: [start(2, 'cite_values', 'cite_values', 'Naming')] },
];
const live = (isComplete: boolean, answer = LIVE_ANSWER, list: unknown = LIVE_LIST) => adaptComparison({
  content: answer, isComplete, isActive: false, queryText: 'How many?', toolsCalled: LIVE_CALLS, progressGroups: LIVE_GROUPS,
  progressLog: LIVE_GROUPS.flatMap((g) => g.entries), model: MODEL, evidenceTrace: null, instance: INSTANCE, citedValues: list,
});

test('CV3b B1 move, B2 (red), the finished live answer: "Show request 2 of step 1" shows the steps by round and marks that call\'s card', async () => {
  const s = await show(h(AnswerView, { model: live(true) }));
  assert.equal(marked(s).length, 0, 'nothing is marked before the move');
  assert.equal(byPart(s, 'step-round-heading').length, 0, 'premise: the finished steps show their chips, not the steps');
  const label = await moveFromList(s, 1);
  assert.equal(label, citedWord('D7.round.b', { place: 2, round: 1 }));
  const target = marked(s);
  assert.equal(target.length, 1, 'one call is marked');
  assert.match(textOf(target[0]), /\b5 rows\b/, `the second call of the round, the one cited, is marked: "${textOf(target[0])}"`);
  assert.ok(textOf(target[0]).includes('2'), 'its card is numbered by its place in the round');
  const headings = byPart(s, 'step-round-heading').map((el) => textOf(el));
  assert.ok(headings[0]?.startsWith(citedWord('N2.step', { round: 1 })), `the round the reader sees is headed as the running steps head it: ${JSON.stringify(headings)}`);
  assert.equal(headings.length, 2, 'each round headed once');
});

test('CV3b W17 = B (red), the finished live answer: the citing call\'s card states its step line by its outcome', async () => {
  const s = await show(h(AnswerView, { model: live(true) }));
  await moveFromList(s, 1);
  // The chips come first and name the call too; the card's own header, holding its badge, is the last such button.
  const header = s.elements().filter((el) => el.type === 'button' && textOf(el).includes('cite_values')).at(-1);
  assert.ok(header, 'premise: the citing call\'s card is shown with the steps');
  await s.click(header!);
  await s.settle();
  assert.ok(s.text().includes(citedWord('X1.a.all.one')), 'X1.a.all.one: the request named one location, and it was read');
});

test('CV3b B1 move, B2 (red), the live answer while its steps are open cards: the move opens the closed step and marks the call', async () => {
  const s = await show(h(AnswerView, { model: live(false) }));
  assert.ok(!s.text().includes('Querying bbbb'), 'premise: the finished first step is closed');
  await moveFromList(s, 1);
  const target = marked(s);
  assert.equal(target.length, 1);
  assert.ok(textOf(target[0]).includes('Querying bbbb'), `the step opened and its second call is marked: "${textOf(target[0])}"`);
});

test('CV3b flag 6 (red): a figure inside a link keeps the link\'s text and gets its mark directly after the link, never inside it', async () => {
  const answer = 'See [Brooklyn: 1,234 rows](https://data.example.test/x) today.';
  const s = await show(h(AnswerView, { model: live(true, answer, [{ ...LIVE_LIST[0], places: [place(answer, '1,234')] }]) }));
  const html = s.markup().replace(/<!-- -->/g, '');
  const anchor = /<a [^>]*href="https:\/\/data\.example\.test\/x"[^>]*>([\s\S]*?)<\/a>/.exec(html);
  assert.ok(anchor, 'the link');
  assert.ok(!anchor![1].includes('<button') && anchor![1].includes('1,234'), 'no button inside the link; the figure is its text');
  assert.match(html, /<\/a><button type="button" data-part="cited-mark" data-cited-n="1" data-cited-after-link="true"[^>]*aria-label="[^"]+"[^>]*><sup[^>]*>1<\/sup><\/button>/, 'the mark, a button holding its number, right after the link');
  assert.ok(html.includes(`aria-label="${citedWord('M1.a', { n: 1, shown: '1,234' })}"`), 'named by M1.a as every mark is');
});

test('CV3b flag 3 (red), /explore: the panel hands the completion\'s cited values to the view, which marks the figure', async () => {
  const s = await show(h(HostLinksProvider, { value: { marketingOrigin: '', signInHref: null } }, h(LiveResponsePanel, {
    content: LIVE_ANSWER, elapsedMs: 0, iterationCount: 2, isComplete: true, isRunning: false,
    progressLog: LIVE_GROUPS.flatMap((g) => g.entries), progressGroups: LIVE_GROUPS, toolsCalled: LIVE_CALLS, citedValues: LIVE_LIST, queryText: 'q',
  })));
  assert.match(s.markup(), /data-part="cited-mark" data-cited-n="1"/);
});

// --- The Sandbox session ------------------------------------------------------------------------------------------------

const SANDBOX_ANSWER = 'Brooklyn had 1,234 rows and Queens 99.';
const notebookWith = (outputs: unknown[]) => ({
  nbformat: 4, nbformat_minor: 5,
  metadata: { extensions: { 'org.civicaitools.notebook': { provenance: 'executed' } } },
  cells: [{ cell_type: 'code', metadata: { role: 'synthesis' }, execution_count: 1, source: ['x'], outputs }],
});
const markdownCell = (text: string) => notebookWith([{ output_type: 'display_data', metadata: {}, data: { 'text/markdown': text } }]);
const GET_B = { name: 'socrata__get_data', operationType: 'query', args: { type: 'query', dataset_id: 'bbbb-0001' }, resultSummary: { rows: 5, columns: 2 } };
const SANDBOX_CALLS = [
  { name: 'socrata__get_data', operationType: 'query', args: { type: 'query', dataset_id: 'aaaa-0001' }, resultSummary: { rows: 3, columns: 2 } },
  GET_B,
  // D10 = (a): the same call again, sent at its own position.
  { ...GET_B },
  // One cell named twice, and a call that is not there: a partly-accepted request naming two distinct locations.
  { name: 'cite_values', operationType: 'cite_values', args: { citations: [{ call: 3, row: 1, column: 'n' }, { call: 3, row: 1, column: 'n' }, { call: 9, row: 1, column: 'n' }] }, citeOutcome: 'partly-accepted' },
];
const SANDBOX_GROUPS = [
  { iteration: 1, label: 'Querying', isComplete: true, entries: [start(1, 'socrata__get_data', 'query'), start(1, 'socrata__get_data', 'query'), start(1, 'socrata__get_data', 'query')] },
  { iteration: 2, label: 'Naming', isComplete: true, entries: [start(2, 'cite_values', 'cite_values')] },
];
// Value 1 is the repeat's (position 3); value 2's place holds "99", not its shown, so it cannot be marked.
const SANDBOX_LIST = [
  { n: 1, value: 1234, shown: '1,234', call: 3, row: 1, column: 'n', places: [place(SANDBOX_ANSWER, '1,234')] },
  { n: 2, value: 77, shown: '77', call: 2, row: 2, column: 'n', places: [place(SANDBOX_ANSWER, '99')] },
];
const sandbox = (overrides: Record<string, unknown> = {}) => adaptNotebook({
  notebook: markdownCell(SANDBOX_ANSWER), prompt: 'q', model: MODEL, portal: '', toolCalls: SANDBOX_CALLS, stepGroups: SANDBOX_GROUPS,
  instance: INSTANCE, socrataMcpUrl: null, citedValues: SANDBOX_LIST, ...overrides,
});

test('CV3b B1 move, B2, §5 item 10 (red), a Sandbox step view: "Show request 3 of step 1" marks the repeated call\'s own row', async () => {
  const s = await show(h(AnswerView, { model: sandbox() }));
  const ref = citedWord('N1.round.b', { place: 3, round: 1 });
  assert.ok(byPart(s, 'cited-entry-button').some((el) => textOf(el).includes(ref)), `the list names the repeat as ${ref}`);
  assert.equal(await moveFromList(s, 1), citedWord('D7.round.b', { place: 3, round: 1 }));
  const rows = byPart(s, 'step-call');
  const target = marked(s);
  assert.equal(target.length, 1);
  assert.equal(rows.indexOf(target[0]), 2, 'the third row of the first step: the repeat at its own position, not the call it repeats');
});

test('CV3b §6.2 item 4, §5 items 1 and 7 (red), a Sandbox step view: the citing step reads S1.b, and its partly-accepted line counts the request', async () => {
  const s = await show(h(AnswerView, { model: sandbox() }));
  const labels = byPart(s, 'step-label').map((el) => textOf(el));
  assert.equal(labels[1], citedWord('S1.b'), `the citing step's label: ${JSON.stringify(labels)}`);
  const outcomes = byPart(s, 'step-outcome').map((el) => textOf(el));
  // Three locations, one cell named twice: two values named (W4_same_cell = A); some read, not all (D8 = A).
  assert.equal(outcomes[3], citedWord('X1.a.part.many.round', { m: 2 }), `the citing call's line: ${JSON.stringify(outcomes)}`);
});

test('CV3b S7.b, flag 5 (red), a Sandbox answer: the author line names the values written, and an entry it cannot mark gets S9', async () => {
  const s = await show(h(AnswerView, { model: sandbox() }));
  const author = s.elements().find((el) => (el.props as Record<string, unknown>)['data-author'] === 'answer');
  assert.equal(author ? textOf(author) : null, citedWord('S7.b.many', { modelName: MODEL_NAME, count: 2, instance: INSTANCE }));
  assert.ok(s.text().includes(citedWord('S9.one')), 'S9.one on a run');
  assert.equal(byPart(s, 'cited-mark').length + byPart(s, 'cited-entry-button').length > 0, true, 'premise: the part is drawn');
});

test('CV3b B9 (red), a Sandbox answer shown as a cell\'s outputs: S11 and the list, no mark', async () => {
  const notebook = notebookWith([{ output_type: 'display_data', metadata: {}, data: { 'text/html': '<table><tr><td>1,234</td></tr></table>' } }]);
  const s = await show(h(AnswerView, { model: sandbox({ notebook, citedValues: [SANDBOX_LIST[0]] }) }));
  assert.equal(byPart(s, 'cited-mark').length, 0, 'no mark on the outputs branch');
  assert.ok(s.text().includes(citedWord('S11.one')), 'S11.one');
  assert.equal(byPart(s, 'cited-entry-button').length, 1, 'the list');
  assert.ok(!s.text().includes(citedWord('S9.one')), 'not S9: nothing was checked against text');
});

test('CV3b B1 move (red), a call listed after the steps: "Show this request (listed after the steps)" marks it there', async () => {
  // The run's one line was recorded as rejected and its one call was not, so the call's step cannot be told.
  const groups = [{ iteration: 1, label: 'Querying', isComplete: true, entries: [start(1, 'socrata__get_data', 'query', 'm', { failed: true })] }];
  const s = await show(h(AnswerView, { model: sandbox({ stepGroups: groups, toolCalls: [SANDBOX_CALLS[0]], citedValues: [{ ...SANDBOX_LIST[0], call: 1 }] }) }));
  assert.equal(await moveFromList(s, 1), citedWord('D7.unplaced'));
  const target = marked(s);
  assert.equal(target.length, 1);
  assert.ok(byPart(s, 'steps-unplaced')[0] !== undefined && textOf(byPart(s, 'steps-unplaced')[0]).includes(textOf(target[0])), 'the row after the steps');
});

// --- The record page --------------------------------------------------------------------------------------------------

const RECORD_TEXT = 'Ñandú: the Bronx had 1,694,251 complaints and Queens 2,000.';
const RECORD_LIST = [
  { n: 1, value: 1694251, shown: '1,694,251', call: 1, row: 2, column: 'count', places: [place(RECORD_TEXT, '1,694,251')] },
  { n: 2, value: 2000, shown: '2,000', call: 2, row: 1, column: 'total', places: [place(RECORD_TEXT, '2,000')] },
];
const span = (tool: string, extra: Array<[string, string]> = []) => ({
  name: 'mcp_tool_call',
  attributes: [['tool.name', tool] as [string, string], ...extra].map(([key, stringValue]) => ({ key, value: { stringValue } })),
});
function recordPkg(outcome: string): Record<string, unknown> {
  return {
    metadata: { schemaVersion: '0.1.0', packageId: 'cv3b', createdAt: '2026-12-10T12:00:00.000Z', signingKeyId: 'platform:fixture', captureMethod: 'chat-flow-stream' },
    prompt: { hash: 'd'.repeat(64), visibility: 'full_text', text: 'How many?' },
    queries: [
      { tool: 'socrata__get_data', operationType: 'query', arguments: { dataset_id: 'cnt1-0001' }, resultRows: 2, resultColumns: 2 },
      { tool: 'socrata__get_data', operationType: 'query', arguments: { dataset_id: 'tot1-0001' }, resultRows: 1, resultColumns: 1 },
      { tool: 'cite_values', operationType: 'cite_values', arguments: { citations: [{ call: 1, row: 2, column: 'count' }, { call: 1, row: 2, column: 'count' }, { call: 2, row: 1, column: 'total' }] } },
    ],
    trace: { resourceSpans: [{ scopeSpans: [{ spans: [span('socrata__get_data'), span('socrata__get_data'), span('cite_values', [['tool.cite_outcome', outcome]])] }] }] },
    cost: { model: MODEL, promptTokens: 10, completionTokens: 5, totalTokens: 15, durationMs: 1000 },
    skillMetadata: { systemPromptHash: 'e'.repeat(64) },
    output: RECORD_TEXT,
    summary: 'A fixture.',
    dataSources: [],
    extensions: { 'org.civicaitools.cited-values': { values: RECORD_LIST } },
  };
}
const recordModel = (outcome = 'accepted') => {
  const pkg = recordPkg(outcome);
  return adaptRecord({
    stored: pkg,
    resolution: { pkg, outputIsBlob: false, outputBlobRef: null, skillTextIsBlob: false, skillTextBlobRef: null },
    row: { slug: 'cv3b-record', summary: 'A fixture.', contentProfile: null, captureMethod: 'chat-flow-stream' },
    instance: INSTANCE,
  });
};

test('CV3b B1 move, B2 (red), the record page: "Show step 2" leads to the one step that is the call', async () => {
  const s = await show(h(AnswerView, { model: recordModel(), sectionHeading: 'h2' }));
  assert.equal(await moveFromList(s, 2), citedWord('D7.call', { call: 2 }));
  const target = marked(s);
  assert.equal(target.length, 1);
  assert.equal(byPart(s, 'step-call').indexOf(target[0]), 1, 'the second step\'s row');
});

test('CV3b §6.2 item 4, §5 items 1, 5 and 7, W16 = B (red), the record page: the citing step\'s label and line by outcome, in the published words', async () => {
  const lines: Record<string, string> = {
    // Three locations, one cell named twice: two values named, and both read.
    accepted: citedWord('X1.a.all.many', { k: 2 }, 'published'),
    'partly-accepted': citedWord('X1.a.part.many', { m: 2 }, 'published'),
    refused: citedWord('X1.a.none.b', {}, 'published'),
  };
  for (const [outcome, line] of Object.entries(lines)) {
    assert.ok(line.startsWith('No value is cited: the site that ran this question') || line.startsWith('The site that ran this question'), `premise: W16's form (${line})`);
    const s = await show(h(AnswerView, { model: recordModel(outcome), sectionHeading: 'h2' }));
    assert.equal(byPart(s, 'step-label').map((el) => textOf(el))[2], citedWord('S1.b'), `${outcome}: S1.b`);
    assert.equal(byPart(s, 'step-outcome').map((el) => textOf(el))[2], line, `${outcome}: the step's line`);
    assert.equal(s.text().split(line).length - 1, 2, `${outcome}: the same line in the step and in section D`);
  }
});

test('CV3b S7.b, W16 = B (red), the record page: the author line names the values written; the count line reads its published form', async () => {
  const s = await show(h(AnswerView, { model: recordModel(), sectionHeading: 'h2' }));
  const authors = s.elements().filter((el) => (el.props as Record<string, unknown>)['data-author'] === 'answer').map((el) => textOf(el));
  assert.equal(authors[0], citedWord('S7.b.many', { modelName: MODEL_NAME, count: 2, instance: INSTANCE }));
  assert.ok(s.text().includes(citedWord('C1.a.many', { count: 2 }, 'published')), 'C1.a.many, published');
  assert.ok(!s.text().includes(citedWord('C1.a.many', { count: 2 })), 'not the run\'s "this site"');
});

// --- The citing call's own words on a run -------------------------------------------------------------------------------

test('CV3b §6.2 item 4 (red): the citing call\'s progress line is the drafted line, and its step reads S1.b open and closed', () => {
  assert.equal(formatToolProgress('cite_values', { citations: [] }), citedWord('S1.progress'));
  const entry = start(1, 'cite_values', 'cite_values');
  assert.equal(openStepLabel([entry]), citedWord('S1.b'), 'while it runs');
  assert.equal(generateGroupLabel([entry]), citedWord('S1.b'), 'once it closes');
});
