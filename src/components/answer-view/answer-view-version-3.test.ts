// Renderer `answer-view/3` (npstorey/civic-ai-tools#399): the parts a layout can place, the lines no layout can move,
// the group heading, the folded steps, the dataset line, the notice's place and the foot, as `AnswerView` draws them.
//
// WHAT IS DRIVEN. The real adapters (`adaptComparison`, `adaptRecord`) and the real `AnswerView`,
// mounted on `src/components/sources/surface-test-harness.ts`: every component under `src/` keeps its state, and a click
// is the element's own `onClick`. The run and the record are `page-order-fixture.ts`'s, each with a map, cited values, a
// request that did not complete and several steps.
//
// SHAPED TO FAIL. Every layout here is written out in this file at `answer-view/3`, not read from the built-ins, so a
// case fails on a renderer that does not know version 3 by what it draws. A layout places the part under test where its
// default place is not. Where a case says a line or a heading is absent, it first shows one present.
//
// BLIND SPOTS, stated. No browser: no layout, focus, scroll or `toggle` event. The markup of versions 1 and 2 is
// `answer-view-earlier-versions.test.ts`'s and the record page test's.
//
// Run with: npm test (or node --test --experimental-strip-types src/components/answer-view/answer-view-version-3.test.ts)

import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ComponentType, ReactNode } from 'react';
import type { LayoutPayload } from '@typedstandards/produce-core';
import { CONSENT_SURFACE_STUBS, SRC, h, mount, registerSurfaceHooks, sessions, textOf, type HostElement, type Surface } from '../sources/surface-test-harness.ts';
import { FIXTURE_CITED, FIXTURE_DATASET, FIXTURE_FORMATS, FIXTURE_PORTAL_HOST, FIXTURE_SOURCE, RUN_CALLS, RUN_GROUPS, recordInput, runInput } from './page-order-fixture.ts';
import { ANSWER_FIRST_V2, ENVELOPE_ORDER_V2 } from '../../lib/answer-layout/version-2-layouts-fixture.ts';

registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS });
sessions.server = null;
sessions.client = { status: 'unauthenticated', data: null };

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Json = Record<string, unknown>;
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const AnswerView = (await load('components/answer-view/AnswerView.tsx')).default as ComponentType<Record<string, unknown>>;
const AnswerLayoutsProvider = (await load('components/answer-view/AnswerLayoutsProvider.tsx')).AnswerLayoutsProvider as ComponentType<Record<string, unknown>>;
const OutputFormatProvider = (await load('components/OutputFormatProvider.tsx')).OutputFormatProvider as ComponentType<Record<string, unknown>>;
const { adaptComparison } = await load('components/answer-view/adapt-comparison.ts');
const { adaptRecord } = await load('components/answer-view/adapt-record.ts');
const { unknownPartNames } = (await load('lib/answer-layout/index.ts')) as { unknownPartNames: (l: LayoutPayload) => string[] };

// --- The layouts, written out -----------------------------------------------------------------------------------------------

const DISCLOSURE = { label: 'Learn more about how this analysis was produced', order: ['A', 'B', 'C', 'D', 'E', 'G', 'signers', 'verification'], openByDefault: false };
const ANSWER_FIRST_3: LayoutPayload = {
  name: 'answer-first', version: 3, appliesTo: ['default', 'datHere'],
  order: ['answer', 'map', 'sources', 'cited-values', 'where-it-went', 'status', 'steps', 'citation', 'attestations', 'disclosure', 'actions'],
  disclosure: DISCLOSURE, steps: { placement: 'below', openByDefault: false }, rendererVersion: 'answer-view/3',
};
const ENVELOPE_ORDER_3: LayoutPayload = {
  ...ANSWER_FIRST_3, name: 'envelope-order',
  order: ['status', 'disclosure', 'steps', 'attestations', 'answer', 'cited-values', 'map', 'sources', 'where-it-went', 'citation', 'actions'],
  steps: { placement: 'below', openByDefault: true },
};
const withOrder = (name: string, order: string[]): LayoutPayload => ({ ...ANSWER_FIRST_3, name, order });
const GROUP_HEADING = 'Where this came from';

// --- Mounting and reading ----------------------------------------------------------------------------------------------------

const mounted: Surface[] = [];
afterEach(() => { for (const s of mounted.splice(0)) s.unmount(); });

const run = (over: Json = {}): Json => adaptComparison(runInput(over)) as Json;
const record = (over: Json = {}): Json => adaptRecord(recordInput(over)) as Json;
/** The model with a fact in its status row, which the fixture record states none of. */
const withFact = (model: Json): Json => ({ ...model, status: { ...(model.status as Json), facts: [{ text: 'A fact' }] } });
const NOTICE = h('div', { 'data-part': 'fixture-notice' }, 'The answer may be incomplete.');
/** What the record page hands the view beside the model, as stand-ins that carry the page's own part names. */
const RECORD_PROPS: Json = {
  sectionHeading: 'h2',
  statusArea: h('div', { 'data-part': 'trust-rows' }, 'Trust rows'),
  reviewsLine: h('div', { 'data-part': 'reviews-summary' }, 'One review'),
  recordSections: { attestations: h('section', { id: 'reviews' }, 'Reviews') },
  citationBlock: h('div', null, 'Citation block'),
  actions: h('div', null, 'Actions'),
};

async function show(model: Json, layout: LayoutPayload, props: Json = {}, offered: LayoutPayload[] = [layout]): Promise<Surface> {
  const view = h(AnswerView, { model, actions: h('div', null, 'Actions'), ...props });
  const laidOut = h(AnswerLayoutsProvider, { value: { default: layout, offered } }, view);
  const s = await mount(h(OutputFormatProvider, { value: FIXTURE_FORMATS }, laidOut));
  mounted.push(s);
  await s.settle();
  return s;
}

const prop = (el: HostElement, name: string) => (el.props as Json)[name];
const byPart = (s: Surface, name: string) => s.elements().filter((el) => prop(el, 'data-part') === name);
const markupOf = (s: Surface) => s.markup().replace(/<!-- -->/g, '');

function childrenOf(el: HostElement): HostElement[] {
  const out: HostElement[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (node !== null && typeof node === 'object' && 'props' in node && typeof (node as HostElement).type === 'string') out.push(node as HostElement);
  };
  walk((el.props as { children?: ReactNode }).children);
  return out;
}
/** The view's own children, each by its `data-part`, or by the first one inside it (the answer's wrapper carries none). */
function placed(s: Surface): string[] {
  const root = s.elements().find((el) => (prop(el, 'style') as Json | undefined)?.maxWidth === '900px');
  assert.ok(root, 'the view renders');
  const nameOf = (el: HostElement): string | null => {
    const own = prop(el, 'data-part');
    if (typeof own === 'string') return own;
    for (const child of childrenOf(el)) {
      const found = nameOf(child);
      if (found !== null) return found;
    }
    return null;
  };
  return childrenOf(root!).map((el) => nameOf(el) ?? `<${el.type}>`);
}
/** `names`, as they stand in the view, once each. */
const only = (s: Surface, names: string[]) => placed(s).filter((p) => names.includes(p));

// --- (a), (b): the parts a layout can place ------------------------------------------------------------------------------------

test('(a) a version 3 layout that names `map` places it there, with its download, its action and its send line', async () => {
  const layout = withOrder('fixture-map-late', ['answer', 'sources', 'cited-values', 'where-it-went', 'status', 'steps', 'citation', 'map', 'attestations', 'disclosure', 'actions']);
  const s = await show(run(), layout);
  assert.deepEqual(only(s, ['answer', 'citation', 'map', 'disclosure']), ['answer', 'citation', 'map', 'disclosure'], 'the map sits between the citation and the disclosure');
  const map = byPart(s, 'map');
  assert.equal(map.length, 1, 'one map part');
  const inside = markupOf(s).slice(markupOf(s).indexOf('data-part="map"'));
  for (const part of ['map-plot', 'map-count-line', 'map-table', 'map-download', 'map-open', 'map-open-line']) {
    assert.equal(byPart(s, part).length, 1, `${part}, once`);
    assert.ok(inside.indexOf(`data-part="${part}"`) < inside.indexOf('data-part="disclosure"') && inside.includes(`data-part="${part}"`), `${part} travels with the map`);
  }
});

test('(b) a version 3 layout that names `cited-values` and `where-it-went` places each there; the marks stay in the answer', async () => {
  const layout = withOrder('fixture-lists-late', ['answer', 'map', 'sources', 'status', 'steps', 'where-it-went', 'citation', 'cited-values', 'attestations', 'disclosure', 'actions']);
  const s = await show(run(), layout);
  assert.deepEqual(
    only(s, ['answer', 'steps-fold', 'where-it-went', 'citation', 'cited-values', 'disclosure']),
    ['answer', 'steps-fold', 'where-it-went', 'citation', 'cited-values', 'disclosure'],
  );
  const answer = byPart(s, 'answer')[0];
  const marks = (el: HostElement): number => childrenOf(el).reduce((n, c) => n + (prop(c, 'data-part') === 'cited-mark' ? 1 : 0) + marks(c), 0);
  assert.equal(marks(answer), 2, 'both marks are in the answer text');
});

// --- (d): an unknown name ------------------------------------------------------------------------------------------------------

test('(d) at version 3 a name the renderer does not know is returned, and every part it holds is still drawn', async () => {
  const order = ANSWER_FIRST_3.order;
  const unknown = withOrder('fixture-unknown', ['TIMELINE-v3', ...order]);
  assert.deepEqual(unknownPartNames(unknown), ['TIMELINE-v3'], 'the one unknown name');
  const s = await show(run(), unknown, { notices: NOTICE });
  const known = await show(run(), ANSWER_FIRST_3, { notices: NOTICE });
  assert.deepEqual(placed(s), placed(known), 'the parts, as the layout without the name draws them');
  assert.ok(!s.markup().includes('TIMELINE-v3'), 'the unknown name renders nothing');
  // A layout that names nothing still draws every part.
  const none = await show(run(), withOrder('fixture-names-none', []));
  for (const part of ['answer', 'map', 'cited-values', 'sources', 'where-it-went', 'status-row', 'refused-requests', 'steps', 'citation', 'disclosure', 'actions']) {
    assert.ok(byPart(none, part).length > 0, `${part} is drawn though no layout names it`);
  }
});

test('(d) at versions 1 and 2 the three names are unknown names, and each part keeps its place in those versions', async () => {
  for (const rendererVersion of ['answer-view/1', 'answer-view/2']) {
    const layout = { ...ANSWER_FIRST_V2, name: 'fixture-earlier', rendererVersion, order: ['map', 'cited-values', 'where-it-went', ...ANSWER_FIRST_V2.order] };
    assert.deepEqual(unknownPartNames(layout), ['map', 'cited-values', 'where-it-went'], rendererVersion);
    const s = await show(run(), layout);
    const base = await show(run(), { ...layout, order: ANSWER_FIRST_V2.order });
    assert.equal(markupOf(s), markupOf(base), `${rendererVersion}: naming them changes nothing`);
  }
});

// --- (e): the lines no layout can move ---------------------------------------------------------------------------------------------

test('(e) the refused-request and unrecorded lines come first in the view, under a layout that places `status` last', async () => {
  const last = withOrder('fixture-status-last', [...ANSWER_FIRST_3.order.filter((n) => n !== 'status'), 'status']);
  const s = await show(run(), last);
  assert.equal(placed(s)[0], 'refused-requests', `the first part: ${placed(s).join(', ')}`);
  assert.equal(byPart(s, 'refused-requests').length, 1, 'once');
  assert.ok(textOf(byPart(s, 'refused-requests')[0]).includes('did not complete'), 'the line itself');
  // The status facts stay where the layout places `status`: after the actions, before the foot.
  assert.deepEqual(placed(s).slice(-3), ['actions', 'status-row', 'layout-foot']);
});

test('(e) on a record each line comes first, then the reviews line; the trust rows travel with `status`', async () => {
  const last = withOrder('fixture-status-last', [...ANSWER_FIRST_3.order.filter((n) => n !== 'status'), 'status']);
  const call = { tool: 'socrata__get_data', operationType: 'query', arguments: {} };
  for (const [kind, model] of [
    ['refused', record()],
    ['unrecorded', record({ queries: [call, call], trace: undefined, extensions: {} })],
  ] as Array<['refused' | 'unrecorded', Json]>) {
    const status = model.status as Record<'refused' | 'unrecorded', string | null>;
    assert.ok(status[kind], `premise: the record has its ${kind} line`);
    const s = await show(withFact(model), last, RECORD_PROPS);
    assert.deepEqual(placed(s).slice(0, 3), ['refused-requests', 'reviews-summary', 'answer'], kind);
    assert.equal(textOf(byPart(s, 'refused-requests')[0]), status[kind], 'the line, unchanged');
    assert.deepEqual(placed(s).slice(-4), ['actions', 'status-row', 'trust-rows', 'layout-foot'], kind);
  }
});

// --- (f): the move from a cited value to its step -----------------------------------------------------------------------------------

/** Open entry `n`'s detail from the list, then choose its "Show …" button. */
async function moveFromList(s: Surface, n: number): Promise<void> {
  const entry = byPart(s, 'cited-entry-button').find((el) => Number(prop(el, 'data-cited-n')) === n);
  assert.ok(entry, `a list entry for value ${n}`);
  await s.click(entry!);
  const moves = byPart(s, 'cited-move').filter((el) => Number(prop(el, 'data-cited-n')) === n);
  assert.equal(moves.length, 1, 'one "Show …" button');
  await s.click(moves[0]);
  await s.settle();
}
const marked = (s: Surface) => s.elements().filter((el) => prop(el, 'data-cited-target') !== undefined);
function fold(s: Surface): HostElement {
  const folds = byPart(s, 'steps-fold');
  assert.equal(folds.length, 1, `the steps are in one fold (found ${folds.length})`);
  return folds[0];
}
const isOpen = (s: Surface) => prop(fold(s), 'open') === true;
/** What a browser does when the reader closes the fold: the element's `toggle` event, with the state it now has. */
async function toggle(s: Surface, open: boolean): Promise<void> {
  (prop(fold(s), 'onToggle') as (e: unknown) => void)({ currentTarget: { open }, target: { open } });
  await s.settle();
}

for (const [name, model, props] of [['the run', () => run(), {}], ['the record', () => record(), RECORD_PROPS]] as Array<[string, () => Json, Json]>) {
  test(`(f) ${name}: the move from a cited value to its step opens the folded steps and marks the call, with the list outside the answer`, async () => {
    const s = await show(model(), ANSWER_FIRST_3, props);
    assert.equal(isOpen(s), false, 'the steps start folded');
    assert.deepEqual(only(s, ['answer', 'sources', 'cited-values']).slice(-1), ['cited-values'], 'premise: the list is a part of its own');
    await moveFromList(s, 1);
    assert.equal(isOpen(s), true, 'the move opened the fold');
    assert.equal(marked(s).length, 1, 'one call is marked');
    // Closed by the reader, and moved to again: it opens again.
    await toggle(s, false);
    assert.equal(isOpen(s), false, 'the reader can close it');
    const again = byPart(s, 'cited-move')[0];
    await s.click(again);
    assert.equal(isOpen(s), true, 'a second move opens it again');
  });
}

// --- (h): the group heading ---------------------------------------------------------------------------------------------------------

const headings = (s: Surface) => byPart(s, 'group-heading').map((el) => textOf(el));

test('(h) the group heading stands over an unbroken run of the four parts, in any order, with no author line', async () => {
  const orders = [
    ANSWER_FIRST_3.order,
    ['answer', 'map', 'status', 'where-it-went', 'cited-values', 'sources', 'steps', 'citation', 'attestations', 'disclosure', 'actions'],
  ];
  for (const order of orders) {
    const s = await show(run(), withOrder('fixture-group', order));
    assert.deepEqual(headings(s), [GROUP_HEADING], order.join(', '));
    const parts = placed(s);
    const at = parts.indexOf('group-heading');
    const group = ['sources', 'cited-values', 'where-it-went', 'status-row'];
    assert.deepEqual([...parts.slice(at + 1, at + 5)].sort(), [...group].sort(), `the four parts follow it: ${parts.join(', ')}`);
    assert.equal(byPart(s, 'group-heading')[0].type, 'h3', 'a run\'s section level');
    assert.ok(!/data-author="(group|where)/.test(s.markup()), 'no author line of its own');
  }
  const onRecord = await show(record(), ANSWER_FIRST_3, RECORD_PROPS);
  assert.deepEqual(headings(onRecord), [GROUP_HEADING]);
  assert.equal(byPart(onRecord, 'group-heading')[0].type, 'h2', 'the record page\'s section level');
});

test('(h) no heading where another part breaks the run, and none where the four parts draw nothing', async () => {
  const whole = await show(run(), ANSWER_FIRST_3);
  assert.deepEqual(headings(whole), [GROUP_HEADING], 'premise: unbroken, the heading is drawn');
  const broken = withOrder('fixture-broken', ['answer', 'sources', 'cited-values', 'map', 'where-it-went', 'status', 'steps', 'citation', 'attestations', 'disclosure', 'actions']);
  assert.deepEqual(headings(await show(run(), broken)), [], 'the map breaks the run');
  assert.deepEqual(headings(await show(run(), ENVELOPE_ORDER_3)), [], 'the record order does not bring them together');
  const bare = run({ toolsCalled: [], progressGroups: [], progressLog: [], evidenceTrace: undefined, flows: undefined, citedValues: undefined, keptMap: undefined });
  assert.deepEqual([bare.sources, bare.whereItWent, bare.status], [null, undefined, null], 'premise: nothing to put under the heading');
  assert.deepEqual(headings(await show(bare, ANSWER_FIRST_3)), [], 'an empty group has no heading');
});

// --- (i): the folded line -------------------------------------------------------------------------------------------------------------

const summaryOf = (s: Surface) => textOf(childrenOf(fold(s)).find((el) => el.type === 'summary')!);
const oneStep = { toolsCalled: [RUN_CALLS[1]], progressGroups: [{ ...RUN_GROUPS[0], entries: [(RUN_GROUPS[0].entries as Json[])[1]] }], progressLog: [], citedValues: undefined, evidenceTrace: null, keptMap: undefined };

test('(i) the folded line states the count, for one step and for several, and holds every step', async () => {
  const several = await show(run(), ANSWER_FIRST_3);
  assert.equal(summaryOf(several), 'How this was worked out: 3 steps', 'the run: three rounds, as its cited values number them');
  assert.equal(summaryOf(await show(run(oneStep), ANSWER_FIRST_3)), 'How this was worked out: 1 step');

  const rec = await show(record(), ANSWER_FIRST_3, RECORD_PROPS);
  const steps = byPart(rec, 'step').length;
  assert.equal(steps, 4, 'premise: the record\'s steps');
  assert.equal(summaryOf(rec), 'How this was worked out: 4 steps');
  const inside = (el: HostElement): number => childrenOf(el).reduce((n, c) => n + (prop(c, 'data-part') === 'step' ? 1 : 0) + inside(c), 0);
  assert.equal(inside(fold(rec)), steps, 'every step is inside the fold');
  assert.equal(byPart(rec, 'steps').length, 1, 'and nowhere else');
});

test('(i) without cited values a finished run counts its calls, as its steps number them', async () => {
  const s = await show(run({ citedValues: undefined }), ANSWER_FIRST_3);
  assert.equal(summaryOf(s), `How this was worked out: ${RUN_CALLS.length} steps`);
});

const inFold = (s: Surface): HostElement[] => {
  const under = (el: HostElement): HostElement[] => childrenOf(el).flatMap((c) => [c, ...under(c)]);
  return under(fold(s));
};
/** The numbers on the cards drawn inside the fold: each card's 20 px circle (`ToolCallCard`). */
const cardNumbers = (s: Surface) => inFold(s).filter((el) => {
  const style = prop(el, 'style') as Json | undefined;
  return el.type === 'span' && style?.width === '20px' && style?.borderRadius === '50%';
}).map((el) => textOf(el));
/** The "Step r" headings drawn inside the fold, which number the steps of an answer with cited values. */
const roundNumbers = (s: Surface) => inFold(s).filter((el) => prop(el, 'data-part') === 'step-round-heading').map((el) => /^Step (\d+)/.exec(textOf(el))?.[1]);
const statedCount = (s: Surface) => Number(/: (\d+) steps?$/.exec(summaryOf(s))?.[1]);
const stepsToggle = (s: Surface) => inFold(s).find((el) => el.type === 'button' && /^(Hide steps|Show all steps)$/.test(textOf(el)));
const upTo = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1));
/** The run with one call no step of the log holds: its last. */
const oneUnplaced = { progressGroups: RUN_GROUPS.slice(0, 2), progressLog: [] };

test('(i) opening the fold of a finished run shows every numbered step, as many as the line states, with no second click', async () => {
  const cases: Array<[string, Json, (s: Surface) => unknown[], number, number]> = [
    ['with cited values', {}, roundNumbers, 3, RUN_CALLS.length],
    ['without cited values', { citedValues: undefined }, cardNumbers, RUN_CALLS.length, RUN_CALLS.length],
    ['one call', oneStep, cardNumbers, 1, 1],
    ['one call, with cited values', { ...oneStep, citedValues: FIXTURE_CITED.map((c) => ({ ...c, call: 1 })) }, roundNumbers, 1, 1],
    ['a call in no step, with cited values', oneUnplaced, roundNumbers, 2, 3],
    ['a call in no step, without cited values', { ...oneUnplaced, citedValues: undefined }, cardNumbers, 3, 3],
  ];
  const seen: Json[] = [];
  const expected: Json[] = [];
  for (const [name, over, numbers, count, cards] of cases) {
    const s = await show(run(over), ANSWER_FIRST_3);
    assert.equal(isOpen(s), false, `premise: ${name}: folded`);
    await toggle(s, true);
    seen.push({ name, stated: statedCount(s), numbered: numbers(s), cards: cardNumbers(s).length });
    expected.push({ name, stated: count, numbered: upTo(count), cards });
  }
  assert.deepEqual(seen, expected);
});

test('(i) "Hide steps" hides the steps in the open fold and "Show all steps" shows them again', async () => {
  const s = await show(run({ citedValues: undefined }), ANSWER_FIRST_3);
  await toggle(s, true);
  assert.equal(textOf(stepsToggle(s)!), 'Hide steps');
  await s.click(stepsToggle(s)!);
  assert.deepEqual([cardNumbers(s), textOf(stepsToggle(s)!), isOpen(s)], [[], 'Show all steps', true]);
  await s.click(stepsToggle(s)!);
  assert.deepEqual(cardNumbers(s), upTo(RUN_CALLS.length));
});

test('(i) a move from a cited value still marks its call after the reader chose "Hide steps"', async () => {
  const s = await show(run(), ANSWER_FIRST_3);
  await toggle(s, true);
  assert.equal(textOf(stepsToggle(s)!), 'Hide steps');
  await s.click(stepsToggle(s)!);
  assert.deepEqual([roundNumbers(s), marked(s).length], [[], 0], 'premise: hidden, and nothing marked');
  await moveFromList(s, 1);
  assert.deepEqual([roundNumbers(s), marked(s).length], [upTo(3), 1], 'the steps are back, with the call marked');
  // Hidden again after the move, and moved to again.
  await s.click(stepsToggle(s)!);
  assert.deepEqual([roundNumbers(s), marked(s).length], [[], 0]);
  await s.click(byPart(s, 'cited-move')[0]);
  assert.deepEqual([roundNumbers(s), marked(s).length], [upTo(3), 1]);
});

test('(i) outside a fold a finished run starts with its steps hidden, as before', async () => {
  for (const layout of [ENVELOPE_ORDER_3, ANSWER_FIRST_V2, ENVELOPE_ORDER_V2]) {
    const s = await show(run({ citedValues: undefined }), layout);
    assert.equal(byPart(s, 'steps-fold').length, 0, `premise: ${layout.name} v${layout.version} has no fold`);
    const buttons = s.elements().filter((el) => el.type === 'button').map((el) => textOf(el));
    assert.ok(buttons.includes('Show all steps') && !buttons.includes('Hide steps'), `${layout.name} v${layout.version}`);
  }
});

test('(i) a layout whose steps are open draws them with no fold, and `placement` changes nothing', async () => {
  const open = await show(run(), { ...ANSWER_FIRST_3, name: 'fixture-open', steps: { placement: 'below', openByDefault: true } });
  assert.equal(byPart(open, 'steps-fold').length, 0);
  assert.equal(byPart(open, 'steps').length, 1);
  const sideways = await show(run(), { ...ANSWER_FIRST_3, steps: { placement: 'SIDEWAYS', openByDefault: false } });
  assert.equal(byPart(sideways, 'steps-fold').length, 1, 'folded whatever `placement` says');
  assert.deepEqual(placed(sideways), placed(await show(run(), ANSWER_FIRST_3)));
});

/** A pause about a source, holding the run: the question a reader has not answered. */
const pauseEntry = (key: string, isComplete: boolean): Json => ({
  message: 'Waiting', timestamp: 0, phase: 'consent_pause', isComplete,
  pause: {
    key, holds: true, outbound: [], links: {}, expiresAt: new Date(Date.now() + 60_000).toISOString(), entryExpiresAt: new Date(Date.now() + 600_000).toISOString(),
    source: { sourceId: 'boston-opencontext', displayName: 'Boston OpenContext', publisher: 'not stated', variant: 'addressed', freshness: 'not stated', recipients: [], version: 'v' },
  },
});

test('(i) the fold starts open while a question about a source inside it is unanswered, and folded once the run moved on', async () => {
  const asking = (isComplete: boolean) => run({ ...oneStep, isComplete: false, isActive: true, progressLog: [pauseEntry(`fixture-pause-${isComplete}`, isComplete)] });
  const s = await show(asking(false), ANSWER_FIRST_3);
  assert.equal(byPart(s, 'consent-step').length, 1, 'premise: the question is in the steps');
  assert.equal(isOpen(s), true, 'open: the reader has not answered');
  assert.equal(isOpen(await show(asking(true), ANSWER_FIRST_3)), false, 'folded: the run went on');
});

// --- (j): the foot ----------------------------------------------------------------------------------------------------------------------

const footLine = (s: Surface) => textOf(byPart(s, 'layout-line')[0]);
const options = (s: Surface) => s.elements().filter((el) => el.type === 'option').map((el) => [prop(el, 'value'), textOf(el)]);

test('(j) the foot shows the reader\'s name beside the name and version, the menu the reader\'s name alone, and "Page order" labels it', async () => {
  const s = await show(run(), ANSWER_FIRST_3, {}, [ANSWER_FIRST_3, ENVELOPE_ORDER_3]);
  assert.equal(footLine(s), 'Shown under layout Answer first (answer-first v3)');
  assert.deepEqual(options(s), [['answer-first@3', 'Answer first'], ['envelope-order@3', 'Record order']]);
  const label = s.elements().find((el) => el.type === 'label');
  assert.ok(label && textOf(label).startsWith('Page order'), `the menu's label: ${label ? textOf(label) : 'none'}`);
  assert.ok(!s.text().includes('Show under layout'));
  assert.equal(footLine(await show(run(), ENVELOPE_ORDER_3)), 'Shown under layout Record order (envelope-order v3)');
});

test('(j) an operator\'s layout, or an earlier version of a built-in, shows its own name and version, on the line and in the menu', async () => {
  const own = withOrder('city-hall', ANSWER_FIRST_3.order);
  const s = await show(run(), own, {}, [own, ANSWER_FIRST_V2, ANSWER_FIRST_3]);
  assert.equal(footLine(s), 'Shown under layout city-hall v3');
  assert.deepEqual(options(s).map(([, text]) => text), ['city-hall v3', 'answer-first v2', 'Answer first']);
  assert.equal(footLine(await show(run(), ANSWER_FIRST_V2)), 'Shown under layout answer-first v2');
});

test('(j) a record published under another layout names both', async () => {
  const model = { ...record(), publishedLayout: { held: true, name: 'answer-first', version: 2 } };
  assert.equal(footLine(await show(model, ANSWER_FIRST_3, RECORD_PROPS)), 'Published under layout answer-first v2; shown under layout Answer first (answer-first v3)');
});

// --- (k): author lines -------------------------------------------------------------------------------------------------------------------

test('(k) no author line changed: version 3 draws the lines version 2 draws, word for word', async () => {
  const lines = (s: Surface) => s.elements().filter((el) => prop(el, 'data-author') !== undefined).map((el) => `${String(prop(el, 'data-author'))}: ${textOf(el)}`).sort();
  for (const [name, model, props, least] of [['the run', () => run(), {}, 3], ['the record', () => record(), RECORD_PROPS, 3]] as Array<[string, () => Json, Json, number]>) {
    const before = lines(await show(model(), ANSWER_FIRST_V2, props));
    assert.ok(before.length >= least, `premise: ${name} carries its author lines (${before.length})`);
    for (const layout of [ANSWER_FIRST_3, ENVELOPE_ORDER_3, ENVELOPE_ORDER_V2]) assert.deepEqual(lines(await show(model(), layout, props)), before, `${name}, ${layout.name} v${layout.version}`);
  }
});

// --- (l): the map's marks, words and controls ------------------------------------------------------------------------------------------------

const CSS = fs.readFileSync(path.join(SRC, 'app', 'globals.css'), 'utf8');
/** A token's colour, through any chain of `var()`, as [r, g, b]. */
function token(value: string): [number, number, number] {
  const name = /^var\((--[\w-]+)\)$/.exec(value.trim())?.[1];
  if (name !== undefined) {
    const declared = new RegExp(`${name}:\\s*([^;]+);`).exec(CSS)?.[1];
    assert.ok(declared, `globals.css declares ${name}`);
    return token(declared!);
  }
  const hex = /^#([0-9a-f]{6})$/i.exec(value.trim())?.[1];
  assert.ok(hex, `${value} is a six-digit colour`);
  return [0, 2, 4].map((i) => parseInt(hex!.slice(i, i + 2), 16)) as [number, number, number];
}
function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map((c) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: number[], b: number[]) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const over = (top: number[], alpha: number, under: number[]) => top.map((c, i) => c * alpha + under[i] * (1 - alpha));
const px = (value: unknown) => Number(/^(\d+(?:\.\d+)?)px$/.exec(String(value))?.[1] ?? NaN);

test('(l) the map: one mark style, 3:1 marks and 4.5:1 text from the tokens, controls of at least 24 px, alternative text and a table', async (t) => {
  const s = await show(run(), ANSWER_FIRST_3);
  const under = (el: HostElement): HostElement[] => childrenOf(el).flatMap((c) => [c, ...under(c)]);
  const map = byPart(s, 'map')[0];
  const all = under(map);

  // No meaning by colour alone: every mark is drawn alike, and what a mark is (its row, its label) is text in the table.
  const circles = all.filter((el) => el.type === 'circle');
  assert.equal(circles.length, 3, 'one mark per mapped row');
  assert.equal(new Set(circles.map((el) => JSON.stringify([prop(el, 'style'), prop(el, 'r')]))).size, 1, 'the marks differ in place only');

  const plot = all.find((el) => prop(el, 'data-part') === 'map-plot')!;
  const ground = token(String((prop(plot, 'style') as Json).backgroundColor));
  const mark = prop(circles[0], 'style') as { fill: string; fillOpacity: number; stroke: string };
  const fill = contrast(over(token(mark.fill), mark.fillOpacity, ground), ground);
  const edge = contrast(token(mark.stroke), ground);
  t.diagnostic(`marks: fill ${fill.toFixed(2)}, edge ${edge.toFixed(2)}`);
  assert.ok(fill >= 3 && edge >= 3, `marks: fill ${fill.toFixed(2)}, edge ${edge.toFixed(2)}`);

  // The map's words stand on the page's ground; an element with no colour of its own reads as `--text-primary`.
  assert.equal(all.filter((el) => el.type === 'text').length, 0, 'no words are drawn on the plot itself');
  const page = token('var(--background)');
  const colours = new Set(['var(--text-primary)', ...all.map((el) => (prop(el, 'style') as Json | undefined)?.color).filter((c): c is string => typeof c === 'string' && c !== 'inherit')]);
  for (const colour of colours) {
    const ratio = contrast(token(colour), page);
    t.diagnostic(`text ${colour}: ${ratio.toFixed(2)}`);
    assert.ok(ratio >= 4.5, `${colour} on the page: ${ratio.toFixed(2)}`);
  }

  // Each control's box: its padding and border, and at the least one em of text.
  const controls = all.filter((el) => el.type === 'button');
  assert.deepEqual(controls.map((el) => prop(el, 'data-part')), ['map-download', 'map-open'], 'premise: the map\'s two controls');
  // Anything else a reader can act on is a link inside a sentence, whose size is its line's.
  const others = all.filter((el) => ['a', 'summary', 'select', 'input'].includes(String(el.type)));
  const sentences = all.filter((el) => el.type === 'p').flatMap(under);
  assert.ok(others.every((el) => el.type === 'a' && sentences.includes(el)), `also in the map: ${others.map((el) => `<${el.type}> ${textOf(el)}`).join(', ')}`);
  for (const el of controls) {
    const style = prop(el, 'style') as Json;
    const [vertical, horizontal] = String(style.padding).split(' ').map(px);
    const border = px(String(style.border).split(' ')[0]);
    const height = 2 * vertical + 2 * border + px(style.fontSize);
    const width = 2 * horizontal + 2 * border + px(style.fontSize);
    t.diagnostic(`${String(prop(el, 'data-part'))}: at least ${width} by ${height} px`);
    assert.ok(height >= 24 && width >= 24, `${String(prop(el, 'data-part'))}: at least ${width} by ${height}`);
  }

  assert.equal(prop(plot, 'role'), 'img');
  assert.match(String(prop(plot, 'aria-label')), /^Map of 3 points from dataset pts1-0001\./, 'the alternative text');
  const rows = all.filter((el) => el.type === 'tr');
  assert.equal(rows.length, 4, 'the table: its heading and one row per mark');
});

// --- (m): the dataset line ---------------------------------------------------------------------------------------------------------------------

const socrata = (id: string, host = 'data.cityofnewyork.us') => ({ sourceId: 'socrata', catalogType: 'socrata', portalUrl: `https://${host}`, datasetId: id, datasetUrl: `https://${host}/d/${id}`, accessTimestamp: '2026-12-10T12:00:00.000Z' });
const COMMONS = { sourceId: 'data-commons', catalogType: 'data-commons', portalUrl: 'https://datacommons.org', accessTimestamp: '2026-12-10T12:00:00.000Z' };
async function datasetLine(dataSources: unknown, layout: LayoutPayload = ANSWER_FIRST_3): Promise<{ text: string; links: Array<[string, unknown]> } | null> {
  const s = await show(record({ dataSources }), layout, RECORD_PROPS);
  const lines = byPart(s, 'dataset-line');
  if (lines.length === 0) return null;
  assert.equal(lines.length, 1, 'one line');
  const under = (el: HostElement): HostElement[] => childrenOf(el).flatMap((c) => [c, ...under(c)]);
  assert.ok(!under(lines[0]).some((el) => prop(el, 'data-author') !== undefined), 'no author line of its own');
  return { text: textOf(lines[0]), links: under(lines[0]).filter((el) => el.type === 'a').map((el) => [textOf(el), prop(el, 'href')]) };
}

test('(m) a record names the dataset it read, linked, first in the group; several; more than one portal; a source with no dataset id', async () => {
  const one = await datasetLine([socrata('erm2-nwe9')]);
  assert.deepEqual(one, { text: 'The AI looked at dataset erm2-nwe9 on data.cityofnewyork.us', links: [['erm2-nwe9', 'https://data.cityofnewyork.us/d/erm2-nwe9']] });
  const several = await datasetLine([socrata('erm2-nwe9'), socrata('qyyg-4tf5'), socrata('erm2-nwe9')]);
  assert.deepEqual(several, {
    text: 'The AI looked at datasets erm2-nwe9 and qyyg-4tf5 on data.cityofnewyork.us',
    links: [['erm2-nwe9', 'https://data.cityofnewyork.us/d/erm2-nwe9'], ['qyyg-4tf5', 'https://data.cityofnewyork.us/d/qyyg-4tf5']],
  });
  assert.equal((await datasetLine([socrata('erm2-nwe9'), socrata('aaaa-1111', 'data.example.test')]))?.text,
    'The AI looked at dataset erm2-nwe9 on data.cityofnewyork.us and dataset aaaa-1111 on data.example.test');
  assert.deepEqual(await datasetLine([COMMONS]), { text: 'The AI looked at Data Commons', links: [] });
  assert.equal((await datasetLine([socrata('erm2-nwe9'), COMMONS]))?.text, 'The AI looked at dataset erm2-nwe9 on data.cityofnewyork.us and Data Commons');

  const s = await show(record(), ANSWER_FIRST_3, RECORD_PROPS);
  const parts = placed(s);
  assert.equal(parts[parts.indexOf('group-heading') + 1], 'dataset-line', `directly under the heading: ${parts.join(', ')}`);
  assert.equal(textOf(byPart(s, 'dataset-line')[0]), `The AI looked at dataset ${FIXTURE_DATASET} on ${FIXTURE_PORTAL_HOST}`);
});

test('(m) a record that names no source shows no line; no line at version 2; an address the record states for another host is not linked', async () => {
  assert.ok(await datasetLine([FIXTURE_SOURCE]), 'premise: a record that names one shows it');
  for (const none of [[], undefined]) assert.equal(await datasetLine(none), null);
  assert.equal(await datasetLine([FIXTURE_SOURCE], ANSWER_FIRST_V2), null, 'version 2 draws none');
  for (const datasetUrl of ['javascript:alert(1)', 'https://elsewhere.example/d/erm2-nwe9']) {
    const line = await datasetLine([{ ...socrata('erm2-nwe9'), datasetUrl }]);
    assert.deepEqual(line?.links, [['erm2-nwe9', 'https://data.cityofnewyork.us/d/erm2-nwe9']], `${datasetUrl}: the portal's own address`);
  }
});

// --- (n): the notice -----------------------------------------------------------------------------------------------------------------------------

test('(n) the "may be incomplete" notice is directly under the answer text and above the map, under every version 3 layout', async () => {
  for (const layout of [ANSWER_FIRST_3, ENVELOPE_ORDER_3, withOrder('fixture-sources-first', ['sources', 'status', 'answer', 'map'])]) {
    const s = await show(run(), layout, { notices: NOTICE });
    const parts = placed(s);
    assert.equal(parts.filter((p) => p === 'fixture-notice').length, 1, `${layout.name}: once`);
    assert.equal(parts[parts.indexOf('answer') + 1], 'fixture-notice', `${layout.name}: ${parts.join(', ')}`);
    assert.ok(parts.indexOf('fixture-notice') < parts.indexOf('map'), `${layout.name}: above the map`);
  }
});

// --- The whole order, for the run and the record -----------------------------------------------------------------------------------------------------

test('version 3\'s two built-in orders, as drawn: a run, and a record', async () => {
  assert.deepEqual(placed(await show(run(), ANSWER_FIRST_3, { notices: NOTICE })), [
    'refused-requests', 'answer', 'fixture-notice', 'map', 'group-heading', 'sources', 'cited-values', 'where-it-went', 'status-row', 'steps-fold', 'citation', 'disclosure', 'actions', 'layout-foot',
  ]);
  assert.deepEqual(placed(await show(withFact(record()), ANSWER_FIRST_3, RECORD_PROPS)), [
    'refused-requests', 'reviews-summary', 'answer', 'map', 'group-heading', 'dataset-line', 'cited-values', 'where-it-went', 'status-row', 'trust-rows', 'steps-fold', 'citation', 'attestations', 'disclosure', 'actions', 'layout-foot',
  ]);
  assert.deepEqual(placed(await show(withFact(record()), ENVELOPE_ORDER_3, RECORD_PROPS)), [
    'refused-requests', 'reviews-summary', 'status-row', 'trust-rows', 'disclosure', 'steps', 'attestations', 'answer', 'cited-values', 'map', 'dataset-line', 'where-it-went', 'citation', 'actions', 'layout-foot',
  ]);
});
