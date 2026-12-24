// #888: a run that looks up a place in Data Commons says so in plain words.
//
// Data Commons' `resolve_entities` turns place names into the source's
// identifiers. It has no operation type, on purpose (`mcp/operation-types.test.ts`
// states why), so every surface that words a step fell back to the tool's name:
// "Calling resolve_entities...". `fetch`, the other tool with no type, has its
// own words at each of those surfaces; this file holds the place lookup to words
// at every one of them, in both spellings of the name.
//
// WHAT THE WORDS MAY SAY. That places are looked up, and the names the call
// carried. Nothing about what came back, unless the call recorded a row count.
//
// WHAT CAN FAIL HERE. The expected strings are written out, the malformed
// arguments are each a shape a model can send, and the driven run goes through
// the real loop, so the reason, the span and the notebook line are the ones a
// record would carry.
//
// Run with: npm test
//   (or: node --test --experimental-strip-types src/lib/place-lookup-reads-as-words.test.ts)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBreadcrumbLabel,
  buildNarrativeSummary,
  formatToolProgress,
  formatToolResult,
  generateToolReason,
  reasonWithoutIdentifier,
} from './streaming.ts';
import { buildRecordStepView, buildRunStepView, generateGroupLabel, type ProgressLogEntry } from './answer-view/steps.ts';
import { queryWithMcpStreaming, type CompletionResult, type ProgressOpts } from './openrouter-streaming.ts';
import { startScriptedModelServer } from './model-loop/test-harness.ts';
import { carriedModelIdentity } from './model-catalog.ts';
import { _resetDefaultModelClientForTests } from './model-client.ts';
import { TraceBuilder, hash, CIVICAITOOLS_TRACE_CONFIG } from './evidence/trace.ts';
import { buildEvidencePackage } from './evidence/packager.ts';
import { synthesizeNotebook } from './notebook-author/synthesize.ts';
import { NOTEBOOK_EXTENSION_KEY } from './notebook-author/notebook-provenance-reading.ts';
import { generateNotebook } from './notebook.ts';

// The package builder reads the instance's identity when it runs; a suite run states a fixture one.
process.env.PUBLISHER_SITE_ORIGIN ??= 'https://instance.example';
process.env.PUBLISHER_PLATFORM_AGENT_TITLE ??= 'Test Instance';
process.env.PUBLISHER_KEY_ID ??= 'platform:test-suite-kid';
process.env.PUBLISHER_SIGNER_BINDING_TIER ??= 'self-asserted';
process.env.PUBLISHER_SIGNER_IDENTIFIER ??= 'https://instance.example';
process.env.PUBLISHER_SIGNER_DISPLAY_NAME ??= 'Test Instance';

const SPELLINGS = ['resolve_entities', 'data_commons__resolve_entities'] as const;
const KINGS = 'Kings County, New York, United States';
const QUEENS = 'Queens County, New York, United States';

const asking = (...names: string[]): Record<string, unknown> => ({ entities: names.map((name) => ({ name })) });
const ONE = asking(KINGS);
const TWO = asking(KINGS, QUEENS);
const THREE = asking('Kenya', 'Uganda', 'Rwanda');
const TWENTY = asking(...Array.from({ length: 20 }, (_, i) => `Place ${i + 1}`));

const start = (over: Partial<ProgressLogEntry>): ProgressLogEntry =>
  ({ message: 'm', timestamp: 0, phase: 'tool_start', iteration: 1, ...over });

/** Every surface that words a step, given a call. */
const SURFACES: Record<string, (name: string, args: Record<string, unknown>) => string | null | undefined> = {
  progress: (name, args) => formatToolProgress(name, args),
  result: (name, args) => formatToolResult(args, undefined, name),
  reason: (name, args) => generateToolReason(args, name),
  breadcrumb: (name, args) => buildBreadcrumbLabel({ name, args }),
  narrative: (name, args) => buildNarrativeSummary([{ name, args }]),
  'step label': (toolName, args) => generateGroupLabel([start({ toolName, args })]),
};

const WORDS: Array<{ surface: string; one: string; two: string; none: string }> = [
  {
    surface: 'progress',
    one: `Looking up the place "${KINGS}"`,
    two: `Looking up the places "${KINGS}" and "${QUEENS}"`,
    none: 'Looking up places',
  },
  {
    surface: 'result',
    one: `Looked up the place "${KINGS}"`,
    two: `Looked up the places "${KINGS}" and "${QUEENS}"`,
    none: 'Looked up places',
  },
  {
    surface: 'reason',
    one: `to look up the place "${KINGS}"`,
    two: `to look up the places "${KINGS}" and "${QUEENS}"`,
    none: 'to look up places',
  },
  {
    surface: 'breadcrumb',
    one: 'Look up "Kings County, …"',
    two: 'Look up "Kings County, …" and 1 more',
    none: 'Look up places',
  },
  {
    surface: 'narrative',
    one: `The AI looked up the place "${KINGS}".`,
    two: `The AI looked up the places "${KINGS}" and "${QUEENS}".`,
    none: 'The AI looked up places.',
  },
  {
    surface: 'step label',
    one: `Looking up the place "${KINGS}"`,
    two: `Looking up the places "${KINGS}" and "${QUEENS}"`,
    none: 'Looking up places',
  },
];

for (const { surface, one, two, none } of WORDS) {
  test(`#888 ${surface}: a place lookup reads as words that name the places asked for, in either spelling`, () => {
    for (const name of SPELLINGS) {
      assert.equal(SURFACES[surface](name, ONE), one, name);
      assert.equal(SURFACES[surface](name, TWO), two, name);
      assert.equal(SURFACES[surface](name, {}), none, name);
    }
  });
}

test('#888 every surface is in the table above', () => {
  assert.deepEqual(WORDS.map((w) => w.surface), Object.keys(SURFACES));
});

test('#888 a long list names three places and counts the rest; a place asked for twice is named once', () => {
  assert.equal(formatToolProgress('resolve_entities', THREE), 'Looking up the places "Kenya", "Uganda" and "Rwanda"');
  assert.equal(formatToolProgress('resolve_entities', TWENTY), 'Looking up the places "Place 1", "Place 2", "Place 3" and 17 more');
  assert.equal(buildBreadcrumbLabel({ name: 'resolve_entities', args: TWENTY }), 'Look up "Place 1" and 19 more');
  assert.equal(formatToolProgress('resolve_entities', asking('Kenya', ' Kenya ')), 'Looking up the place "Kenya"');
  const long = formatToolProgress('resolve_entities', asking('x'.repeat(500)));
  assert.equal(long, `Looking up the place "${'x'.repeat(79)}…"`);
});

test('#888 malformed arguments name what they can and never print a stand-in', () => {
  const shapes: Array<[string, Record<string, unknown>, string]> = [
    ['no entities', { query: 'Kenya' }, 'places'],
    ['an empty list', { entities: [] }, 'places'],
    ['null', { entities: null }, 'places'],
    ['text in place of the list', { entities: 'Kenya' }, 'places'],
    ['one row, not in a list', { entities: { name: 'Kenya' } }, 'places'],
    ['bare names, not rows', { entities: ['Kenya'] }, 'places'],
    ['rows with no usable name', { entities: [null, 7, {}, { name: 5 }, { name: '  ' }, { name: null }, []] }, 'places'],
    ['one usable row among them', { entities: [null, { name: 'Kenya' }, { name: 5 }] }, 'the place "Kenya"'],
  ];
  for (const [label, args, places] of shapes) {
    for (const name of SPELLINGS) {
      assert.equal(formatToolProgress(name, args), `Looking up ${places}`, label);
      for (const [surface, words] of Object.entries(SURFACES)) {
        assert.doesNotMatch(String(words(name, args)), /resolve_entities|undefined|null|\[object|NaN/, `${surface}, ${label}`);
      }
    }
  }
});

test('#888 the result line states a row count only when the call recorded one', () => {
  for (const name of SPELLINGS) {
    assert.equal(formatToolResult(ONE, undefined, name), `Looked up the place "${KINGS}"`);
    assert.equal(formatToolResult(ONE, { rows: 3, columns: 4 }, name), `Retrieved 3 rows for the place "${KINGS}"`);
    assert.equal(formatToolResult(ONE, { rows: 1, columns: 4 }, name), `Retrieved 1 row for the place "${KINGS}"`);
  }
});

test('#888 the names survive the identifier check whatever characters they hold, so no step loses its sentence', () => {
  for (const odd of ['record:x/1', 'The "Big" County: one', 'Two\nlines: here', 'a " b:c']) {
    const reason = generateToolReason(asking(odd), 'resolve_entities');
    assert.equal(reasonWithoutIdentifier(reason), reason, odd);
    assert.doesNotMatch(reason, /\n/);
    assert.equal(reason.split('"').length - 1, 2, `${odd}: the quotes around the name are the only ones`);
  }
});

test('#888 a rejected lookup is narrated as tried, never as done', () => {
  for (const name of SPELLINGS) {
    assert.equal(
      buildNarrativeSummary([{ name, args: ONE, failed: true, reason: generateToolReason(ONE, name) }]),
      `The AI tried to look up the place "${KINGS}", but the request did not complete.`,
    );
  }
});

test('#888 the step label holds where the arguments did not arrive, and where the record states "unknown"', () => {
  for (const toolName of SPELLINGS) {
    // The executed run's live lines carry a name and no arguments.
    assert.equal(generateGroupLabel([start({ toolName })]), 'Looking up places');
    assert.equal(generateGroupLabel([start({ toolName, operationType: 'unknown', args: ONE })]), `Looking up the place "${KINGS}"`);
    const record = buildRecordStepView([{ tool: toolName, operationType: 'unknown', arguments: ONE }]);
    assert.equal(record.steps[0].label, `Looking up the place "${KINGS}"`);
    assert.equal(record.steps[0].calls[0].sentence, `to look up the place "${KINGS}"`);
    const entry = start({ toolName });
    const run = buildRunStepView([{ iteration: 1, label: '', entries: [entry], isComplete: true }], [{ name: toolName, args: TWO }]);
    assert.equal(run.steps[0].label, `Looking up the places "${KINGS}" and "${QUEENS}"`);
    assert.equal(run.steps[0].calls[0].sentence, `to look up the places "${KINGS}" and "${QUEENS}"`);
  }
});

// --- Driven: the real loop, its progress lines, its span and the notebooks ------------

const NAME = 'data_commons__resolve_entities';

/** A run of one place lookup, answered with the candidate table the server's description states, or rejected. */
async function drive(answer: () => Promise<string>) {
  const saved = { key: process.env.OPENROUTER_API_KEY, base: process.env.MODEL_API_BASE_URL };
  const { server, url } = await startScriptedModelServer([
    { toolCalls: [{ id: 'call_1', name: NAME, args: ONE }] },
    { content: 'The place was looked up in Data Commons, and this is the whole answer to the question.' },
  ]);
  try {
    process.env.OPENROUTER_API_KEY = 'fixture';
    process.env.MODEL_API_BASE_URL = url;
    _resetDefaultModelClientForTests();
    const lines: Array<{ message: string; opts?: ProgressOpts }> = [];
    let result: CompletionResult | undefined;
    const builder = new TraceBuilder(CIVICAITOOLS_TRACE_CONFIG);
    builder.startRoot('analysis', { 'analysis.prompt_hash': hash('Where is it?'), 'analysis.model': 'fake/model' });
    await queryWithMcpStreaming('Where is it?', carriedModelIdentity('fake/model'), [], answer, undefined, {
      onProgress: (_panel, message, opts) => { lines.push({ message, opts }); },
      onToken: () => {},
      onComplete: (_panel, completion) => { result = completion; },
      onError: (_panel, message) => { assert.fail(message); },
    }, { builder, parentSpanId: builder.rootSpanId });
    const calls = result?.tools_called ?? [];
    assert.equal(calls.length, 1, 'the run made one call');
    builder.endRoot();
    return { lines, call: calls[0], trace: builder.finalize() };
  } finally {
    await new Promise((resolve) => server.close(resolve));
    for (const [k, v] of [['OPENROUTER_API_KEY', saved.key], ['MODEL_API_BASE_URL', saved.base]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    _resetDefaultModelClientForTests();
  }
}

const RESOLVED = JSON.stringify({
  resolved_entities: { columns: ['query', 'dcid', 'name', 'types'], rows: [[KINGS, 'geoId/36047', 'Kings County', ['County']]] },
});
const cellsText = (notebook: { cells: Array<{ source: string[] | string }> }): string =>
  notebook.cells.map((c) => (Array.isArray(c.source) ? c.source.join('') : c.source)).join('\n');

test('#888 driven: an answered lookup reads as words in its lines and its notebook, and its operation type is unchanged', async () => {
  const { lines, call, trace } = await drive(async () => RESOLVED);
  const toolLines = lines.filter((l) => l.opts?.phase?.startsWith('tool_'));
  assert.deepEqual(toolLines.map((l) => [l.opts?.phase, l.message]), [
    ['tool_start', `Looking up the place "${KINGS}"`],
    ['tool_complete', `Looking up the place "${KINGS}"`],
    ['tool_result', `Looked up the place "${KINGS}"`],
  ]);
  assert.equal(call.reason, `to look up the place "${KINGS}"`);
  assert.equal(call.operationType, undefined, 'the call gained an operation type');

  const executed = synthesizeNotebook({
    query: 'Where is it?', defaultPortal: '', finalAnswer: 'There.', modelName: 'fake/model', modelAccess: 'through a fixture',
    generatedAt: '2026-01-15T12:00:00.000Z', toolCalls: [call as never],
  });
  assert.ok(cellsText(executed.notebook as never).includes(`- \`resolve_entities\` — to look up the place "${KINGS}"`));

  // Where the words enter a record: the notebook the package carries, and no other member.
  const { pkg } = buildEvidencePackage({
    trace: trace as never, prompt: 'Where is it?', output: 'There.', toolCalls: [call] as never, model: 'fake/model', portal: '',
    tokenUsage: { promptTokens: 10, completionTokens: 5 }, promptVisibility: 'full_text', title: 'A question', summary: 'There.',
    type: 'content/analysis/v1', extensions: { [NOTEBOOK_EXTENSION_KEY]: executed.notebook },
  } as never);
  const members = Object.entries(pkg).filter(([, value]) => /to look up the place/.test(JSON.stringify(value) ?? '')).map(([key]) => key);
  assert.deepEqual(members, ['extensions']);
  assert.match(JSON.stringify((pkg.extensions as Record<string, unknown>)[NOTEBOOK_EXTENSION_KEY]), /to look up the place/);
  assert.equal(pkg.queries.length, 1);
  assert.equal(pkg.queries[0].operationType, 'unknown', "the record's operation type moved");
});

test('#888 driven: a rejected lookup is recorded with the same reason, which titles its step in the skeleton notebook', async () => {
  const { lines, call } = await drive(async () => { throw new Error('fixture rejection'); });
  assert.equal(lines.find((l) => l.opts?.phase === 'tool_start')?.message, `Looking up the place "${KINGS}"`);
  assert.equal(call.failed, true);
  assert.equal(call.reason, `to look up the place "${KINGS}"`);
  const attribution = { host: null, origin: null, platformTitle: null } as unknown as Parameters<typeof generateNotebook>[4];
  const skeleton = generateNotebook('Where is it?', null, [call] as never, 'There.', attribution);
  assert.ok(cellsText(skeleton as never).includes(`## Step 1: to look up the place "${KINGS}"`));
});
