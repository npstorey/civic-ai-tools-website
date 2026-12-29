// WEB-WORDS part A (npstorey/civic-ai-tools-website#890, item 1): the two lookups, `fetch` and `resolve_entities`, read
// "look up" wherever the site shows a call's type: the call card's title, both call labels (the chat view's and the
// record page's) and the notebook's live line.
//
// THE DEFECT. A record states no operation type for either tool (`fetch` is two operations behind one name,
// `operation-types.ts`), and a published one states `unknown`. So the four places read "fetch", "fetch (unknown)" or
// "resolve_entities": a function's name, or a word that says the record is broken.
//
// THE RULE. The word is drawn, never recorded: `deriveOperationType` still answers `undefined` for both tools, so a
// published record's bytes do not move, and an older record takes the word on its page.
//
// WHAT IS DRIVEN. The real card on the surface harness; `deliberativeTraceLine`; `adaptRecord` over a saved production
// package with these calls in place of its own; and `/ask`'s real `useNotebookStream`, fed the route's events.
//
// SHAPED TO FAIL. `fetch` is driven with an id and without one, bare and under an alias, and the id is searched for in
// what each place prints. The control tools beside them (`get_section`, typed by nothing, and `get_data`) must not take
// the word, so a rule that said "look up" for every untyped call is red here.
//
// Run with: npm test

import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ComponentType } from 'react';
import { CONSENT_SURFACE_STUBS, SRC, h, installFetch, mount, registerSurfaceHooks, sessions, textOf, type Surface } from './sources/surface-test-harness.ts';

registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS });
sessions.server = null;
sessions.client = { status: 'unauthenticated', data: null };

const ORIGIN = 'https://site.fixture.example';
const target = { addEventListener() {}, removeEventListener() {} };
Object.assign(globalThis as Record<string, unknown>, {
  window: { ...target, location: { href: `${ORIGIN}/ask`, origin: ORIGIN, pathname: '/ask' }, scrollTo() {}, matchMedia: () => ({ matches: false, ...target }) },
  document: { ...target },
});

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Json> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Json;
const operationTypes = await load('lib/mcp/operation-types.ts');
const { OP_BADGE_TOOLTIPS } = await load('components/tool-badges.ts');
const ToolCallCard = (await load('components/ToolCallCard.tsx')).default as ComponentType<Json>;
const { deliberativeTraceLine } = await load('components/answer-view/buildChatEvidenceView.ts');
const { adaptRecord } = await load('components/answer-view/adapt-record.ts');
const { useNotebookStream } = await load('hooks/useNotebookStream.ts');
const { generateToolReason } = await load('lib/streaming.ts');

const LOOK_UP = 'look up';
const ID = 'record:data.example.org/efgh-5678/7';
const ID_PIECES = ['record:', 'data.example.org', 'efgh-5678'];
const COOK = 'Cook County, Illinois';

interface Lookup { what: string; name: string; bare: string; args: Json; live: string }
const LOOKUPS: Lookup[] = [
  { what: 'fetch with an id', name: 'socrata__fetch', bare: 'fetch', args: { id: ID }, live: 'look up' },
  { what: 'fetch without an id', name: 'socrata__fetch', bare: 'fetch', args: {}, live: 'look up' },
  { what: 'fetch, by its bare name', name: 'fetch', bare: 'fetch', args: { id: ID }, live: 'look up' },
  { what: 'fetch whose arguments carry a "type"', name: 'fetch', bare: 'fetch', args: { id: ID, type: 'zz_not_an_operation' }, live: 'look up' },
  { what: 'resolve_entities with a place', name: 'data_commons__resolve_entities', bare: 'resolve_entities', args: { entities: [{ name: COOK }] }, live: `look up (the place "${COOK}")` },
  { what: 'resolve_entities with no place', name: 'data_commons__resolve_entities', bare: 'resolve_entities', args: {}, live: 'look up' },
];

const noId = (where: string, shown: string) => {
  for (const piece of ID_PIECES) assert.ok(!shown.includes(piece), `${where} prints ${piece}: ${shown}`);
};

const mounted: Surface[] = [];
afterEach(() => { for (const surface of mounted.splice(0)) surface.unmount(); });

/** The card's badge: its words and its tooltip. The step number's circle is the other span with a background. */
async function badgeOf(call: Json): Promise<{ word: string; tooltip: unknown; card: string }> {
  const surface = await mount(h(ToolCallCard, { stepNumber: 1, ...call }));
  mounted.push(surface);
  const badge = surface.elements().find((el) => el.type === 'span' && 'data-tooltip' in el.props);
  assert.ok(badge, 'premise: the card has its badge');
  return { word: textOf(badge), tooltip: badge.props['data-tooltip'], card: surface.elements().filter((el) => el.type === 'button').map((el) => textOf(el)).join(' ') };
}

/** The labels of section D on a record page, for these recorded queries. */
function recordLabels(queries: Json[]): string[] {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'lib/flows/fixtures/record-cbd1c7.package.json'), 'utf8')) as Json;
  pkg.queries = queries.map((query) => ({ ...pkg.queries[0], datasetId: undefined, portal: undefined, ...query }));
  const model = adaptRecord({ stored: pkg, resolution: null, row: { slug: 'fixture', summary: 'fixture', contentProfile: null, captureMethod: null }, instance: null, servedStatement: null }) as Json;
  return (model.disclosure.recordTrace as Array<{ label: string }>).map((entry) => entry.label);
}

// --- The premise: nothing is recorded ------------------------------------------------------------------------------

test('A (pin): neither tool derives an operation type, so no record states the word', () => {
  for (const { name, args, what } of LOOKUPS) assert.equal(operationTypes.deriveOperationType(name, args), undefined, what);
  assert.ok(!operationTypes.DERIVABLE_OPERATION_TYPES.includes(LOOK_UP));
});

// --- The one function ------------------------------------------------------------------------------------------------

test('A (red): one function gives the word for the two tools, over an absent type and a published "unknown"; every other call keeps its own', () => {
  const shown = operationTypes.shownOperationType as (name: string | undefined, type: string | undefined) => string | undefined;
  assert.equal(typeof shown, 'function', 'operation-types.ts exports no shownOperationType');
  for (const name of ['fetch', 'socrata__fetch', 'resolve_entities', 'data_commons__resolve_entities']) {
    assert.equal(shown(name, undefined), LOOK_UP, name);
    assert.equal(shown(name, 'unknown'), LOOK_UP, `${name}, published`);
    assert.equal(shown(name, 'metadata'), 'metadata', `${name}: a type a record does state is what it says`);
  }
  for (const name of ['nyc_charter__get_section', 'get_data', undefined]) {
    assert.equal(shown(name, undefined), undefined, String(name));
    assert.equal(shown(name, 'unknown'), 'unknown', String(name));
    assert.equal(shown(name, 'query'), 'query', String(name));
  }
});

// --- The four places ---------------------------------------------------------------------------------------------------

for (const { what, name, args } of LOOKUPS) {
  test(`A (red): the call card's title, ${what}`, async () => {
    const { word, tooltip, card } = await badgeOf({ name, args, reason: generateToolReason(args, name) });
    assert.equal(word, LOOK_UP);
    assert.equal(typeof tooltip, 'string', 'the word has a tooltip, as the other types have');
    assert.equal(tooltip, OP_BADGE_TOOLTIPS[LOOK_UP]);
    noId('the card\'s closed row', card);
  });
}

test('A (pin): the card\'s title for a call typed by nothing is still its name, and a typed call\'s its type', async () => {
  assert.equal((await badgeOf({ name: 'nyc_charter__get_section', args: { citation: '24-218' } })).word, 'get_section');
  assert.equal((await badgeOf({ name: 'socrata__get_data', args: { type: 'query' }, operationType: 'query' })).word, 'query');
});

for (const { what, name, bare, args } of LOOKUPS) {
  test(`A (red): the chat view's call label, ${what}`, () => {
    const line = deliberativeTraceLine({ name, args, reason: generateToolReason(args, name) }, 1) as { label: string };
    assert.equal(line.label, `${bare} (${LOOK_UP})`);
    noId('the chat view\'s line', JSON.stringify(line));
  });
}

test('A (red): the record page\'s call labels, for records that state "unknown", as every published one does, or no type', () => {
  const labels = recordLabels([
    ...LOOKUPS.map(({ name, args }) => ({ tool: name, arguments: args, operationType: 'unknown' })),
    { tool: 'fetch', arguments: { id: ID }, operationType: undefined },
    // The controls: their labels are today's.
    { tool: 'nyc_charter__get_section', arguments: {}, operationType: 'unknown' },
    { tool: 'socrata__get_data', arguments: { type: 'query' }, operationType: 'query' },
  ]);
  assert.deepEqual(labels, [...LOOKUPS.map(({ bare }) => `${bare} (${LOOK_UP})`), `fetch (${LOOK_UP})`, 'get_section (unknown)', 'get_data (query)']);
});

/** The notebook's live line after each event, from the real hook. */
async function liveLines(events: Json[]): Promise<{ lines: string[]; toolCalls: Json[] }> {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  installFetch(ORIGIN, {
    '/api/sources/picker': () => Response.json({ error: 'fixture' }, { status: 503 }),
    '/api/query-notebook': () => new Response(new ReadableStream<Uint8Array>({ start(c) { controller = c; } }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } }),
  });
  let toolCalls: Json[] = [];
  const Notebook = () => {
    const notebook = useNotebookStream();
    toolCalls = notebook.state.toolCalls;
    return h('div', null,
      h('button', { type: 'button', onClick: () => { void notebook.start('How many?', 'fixture/model', ''); } }, 'Notebook'),
      h('p', { 'data-part': 'line' }, notebook.state.detail),
    );
  };
  const surface = await mount(h(Notebook as never));
  mounted.push(surface);
  await surface.click(surface.button('Notebook'));
  const tick = () => new Promise((resolve) => setTimeout(resolve, 20));
  await tick();
  assert.ok(controller, 'premise: the run\'s stream opened');
  const lines: string[] = [];
  for (const event of events) {
    controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
    await tick();
    await surface.settle();
    lines.push(textOf(surface.elements().find((el) => el.props['data-part'] === 'line')!));
  }
  controller.close();
  await tick();
  return { lines, toolCalls };
}

test('A (red): the notebook\'s live line, for each lookup; the call it stores states no type', async () => {
  const events = LOOKUPS.map(({ name, args }) => ({ type: 'phase_a_tool_call', name, args, reason: generateToolReason(args, name) }));
  const { lines, toolCalls } = await liveLines(events);
  assert.deepEqual(lines, LOOKUPS.map(({ live }) => live));
  for (const line of lines) noId('the live line', line);
  assert.deepEqual(toolCalls.map((call) => call.operationType), LOOKUPS.map(() => undefined), 'the word reached the calls a publish sends');
});

test('A (pin): the notebook\'s live line for every other call is today\'s', async () => {
  const section = { citation: '24-218' };
  const catalog = { type: 'catalog', query: 'noise' };
  const { lines } = await liveLines([
    { type: 'phase_a_tool_call', name: 'nyc_charter__get_section', args: section, reason: generateToolReason(section, 'nyc_charter__get_section') },
    { type: 'phase_a_tool_call', name: 'socrata__get_data', args: catalog, operationType: 'catalog', reason: generateToolReason(catalog, 'socrata__get_data') },
  ]);
  assert.deepEqual(lines, ['get_section (to call get_section)', 'catalog (to find datasets about "noise")']);
});
