// S7 W1 (npstorey/civic-ai-tools#371): the topic filter, in Settings' Data sources and in the picker.
//
// THE CRITERIA. For every topic the menu offers, both surfaces list exactly the sources that name it and the general
// sources, those naming it first, each part in the list's own order. A general source's row says so while a topic is
// chosen, and at no other time. There is no topic menu at twelve or fewer sources. Topic, place and words apply
// together. The topics come from the picker's route: `/api/flows` carries none, and when the picker's route cannot be
// read neither surface shows the menu and the rest is unchanged.
//
// WHAT IS DRIVEN. The surfaces `place-filter.test.ts` drives, the same way: the real `SettingsOverlay.tsx` and
// `PickerPanel.tsx` on the surface harness, over the real flows, consent, decision and picker routes.
//
// WHAT MAKES IT ABLE TO FAIL. Every expected list is computed here from the inventory file the app loads, never from a
// function under test, and compared in order. Every topic is driven, so one that listed a source too many, dropped the
// general ones, or put them first fails. Each premise states that the case it needs exists in the file.
//
// BLIND SPOTS, stated. Node, not a browser: no layout and no native menu.
//
// Run with: npm test

import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ComponentType } from 'react';
import {
  CONSENT_SURFACE_STUBS,
  SRC,
  h,
  installFetch,
  mount,
  registerSurfaceHooks,
  sessions,
  textOf,
  type Answer,
  type HostElement,
  type Surface,
} from './surface-test-harness.ts';
import { FAKE_VERCEL_KV_MODULE, FakeDecisionKv } from '../../lib/sources/decision-store-for-tests.ts';

registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS, '@vercel/kv': FAKE_VERCEL_KV_MODULE });

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const REPO = path.resolve(SRC, '..');

const { ENV_SPEC } = (await import(pathToFileURL(path.join(REPO, 'scripts', 'preflight-env.mjs')).href)) as { ENV_SPEC: { name: string }[] };
for (const name of [...ENV_SPEC.map((row) => row.name), 'http_proxy', 'https_proxy', 'no_proxy']) delete process.env[name];
const BOSTON_URL = 'https://boston.fixture.example/mcp';
Object.assign(process.env, {
  RATE_LIMIT_SECRET: 'fixture',
  SOCRATA_MCP_URL: 'https://socrata.fixture.example/mcp',
  DATA_COMMONS_MCP_URL: 'https://dc.fixture.example/mcp',
  DATA_COMMONS_API_KEY: 'fixture',
  BOSTON_OPENCONTEXT_MCP_URL: BOSTON_URL,
  CKAN_MCP_URL: 'https://ckan.fixture.example/mcp',
  NYC_CHARTER_HOSTING: 'sandbox',
  NYC_CHECKBOOK_HOSTING: 'sandbox',
  NYS_LEGISLATION_HOSTING: 'sandbox',
  NYS_LEGISLATION_API_KEY: 'fixture',
  EXECUTOR_DRIVER: 'vercel-sandbox',
});
(globalThis as unknown as { __w2DecisionKv: FakeDecisionKv }).__w2DecisionKv = new FakeDecisionKv();

const ORIGIN = 'https://site.fixture.example';
const target = { addEventListener() {}, removeEventListener() {} };
Object.assign(globalThis as Record<string, unknown>, {
  window: { ...target, location: { href: `${ORIGIN}/settings`, origin: ORIGIN, pathname: '/settings', search: '' }, scrollTo() {} },
  document: { ...target, querySelector: () => null, querySelectorAll: () => [] },
});

const helpers = await load('lib/mcp/inventory-test-helpers.ts');
const inventory = await load('lib/mcp/inventory.ts');
const SettingsOverlay = (await load('components/settings/SettingsOverlay.tsx')).default as ComponentType<Json>;
const PickerPanel = (await load('components/composer/picks/PickerPanel.tsx')).default as ComponentType<Json>;
const SourceRow = (await load('components/sources/SourceRow.tsx')).default as ComponentType<Json>;
const picksStore = await load('components/composer/picks/store.ts');
const pickerEntriesStore = await load('components/composer/picks/entries.ts');
const { readerRanking } = await load('components/composer/picks/search.ts');
const consentHook = await load('components/sources/useSourceConsent.ts');
const flowsRoute = await load('app/api/flows/route.ts');
const consentRoute = await load('app/api/sources/consent/route.ts');
const decisionRoute = await load('app/api/sources/consent/decision/route.ts');
const pickerRoute = await load('app/api/sources/picker/route.ts');
const { buildFlowsStatementFor } = await load('lib/flows/statement.ts');
const { readerSourceName, sourceRowLines } = await load('lib/sources/source-name.ts');
const { SETTINGS_TEXT } = await load('lib/sources/copy.ts');

// --- The ruled words, byte for byte (2026-12-27) --------------------------------------------------------------------------

const MENU_NAME = 'Filter data sources by topic';
const ALL_TOPICS = 'All topics';
const COVERS_MANY = 'Covers many topics';
const TOPIC_NAMES: Record<string, string> = {
  '311-service-requests': '311 service requests',
  'budget-finance': 'Budget and finance',
  demographics: 'Demographics',
  'economy-labor': 'Economy and labor',
  education: 'Education',
  elections: 'Elections',
  environment: 'Environment',
  'government-operations': 'Government operations',
  health: 'Health',
  housing: 'Housing',
  inspections: 'Inspections',
  'law-rules': 'Laws and rules',
  legislation: 'Legislation',
  'payroll-workforce': 'Payroll and workforce',
  'permits-licensing': 'Permits and licensing',
  'property-land': 'Property and land',
  'public-notices': 'Public notices',
  'public-safety': 'Public safety',
  'spending-contracts': 'Spending and contracts',
  transportation: 'Transportation',
};
const PLACE_NAME = 'Filter data sources by place';
const shownLine = (shown: number, total: number) => `${shown} of ${total} sources shown`;

// --- What the file says ---------------------------------------------------------------------------------------------------

const DOCUMENT = JSON.parse(fs.readFileSync(path.join(REPO, inventory.INVENTORY_FILE.path as string), 'utf8')) as { entries: Json[] };
const CATEGORIES = new Map<string, string[]>(DOCUMENT.entries.map((entry) => [entry.sourceId as string, (entry.categories ?? []) as string[]]));
const names = (id: string, topic: string): boolean => (CATEGORIES.get(id) ?? []).includes(topic);
const general = (id: string): boolean => names(id, 'general');

function statement(): { sources: Json[] } {
  return buildFlowsStatementFor(null) as { sources: Json[] };
}
const listedIds = (): string[] => statement().sources.map((source) => source.sourceId as string);
/** The sources naming `topic`, then the general ones, each in `ids`' order. */
const byTopic = (ids: string[], topic: string): string[] => [...ids.filter((id) => names(id, topic)), ...ids.filter(general)];
/** The menu `ids` should give: the topics at least one of them names, by name. */
function menuFor(ids: string[]): Array<[string, string]> {
  const codes = [...new Set(ids.flatMap((id) => CATEGORIES.get(id) ?? []))].filter((code) => code !== 'general');
  return codes.map((code): [string, string] => [code, TOPIC_NAMES[code]]).sort(([, a], [, b]) => (a < b ? -1 : 1));
}

// --- The fixture ------------------------------------------------------------------------------------------------------------

function answers(picker: Answer = () => pickerRoute.GET()) {
  return installFetch(ORIGIN, {
    '/api/flows': () => flowsRoute.GET(),
    '/api/sources/picker': picker,
    '/api/sources/consent/decision': (request: Request) => (decisionRoute[request.method] as (r: Request) => Promise<Response>)(request),
    '/api/sources/consent': (request: Request) => (consentRoute[request.method] as (r: Request) => Promise<Response>)(request),
  });
}
sessions.server = null;
sessions.client = { status: 'unauthenticated', data: null };

const mounted: Surface[] = [];
afterEach(() => {
  for (const s of mounted.splice(0)) s.unmount();
  picksStore.resetPicksForTests?.();
  pickerEntriesStore.resetPickerEntriesForTests();
  helpers.admitTheFile();
  process.env.BOSTON_OPENCONTEXT_MCP_URL = BOSTON_URL;
});
async function settled(element: ReturnType<typeof h>): Promise<Surface> {
  const s = await mount(element);
  mounted.push(s);
  await new Promise((resolve) => setTimeout(resolve, 30));
  await s.settle();
  return s;
}
/** Settings, opened: it reads what it needs itself. */
async function settings(picker?: Answer): Promise<Surface> {
  answers(picker);
  return settled(h(SettingsOverlay, {}));
}
/** The picker, as the question box opens it: the box has read the picker's entries first. */
async function picker(answer?: Answer): Promise<Surface> {
  answers(answer);
  await consentHook.refreshConsent();
  await pickerEntriesStore.loadPickerEntries();
  return settled(h(PickerPanel, { docked: false }));
}
const SURFACES: Array<[string, (answer?: Answer) => Promise<Surface>]> = [['Settings', settings], ['the picker', picker]];

const rowsOf = (s: Surface): HostElement[] => s.elements().filter((el) => typeof el.props['data-source'] === 'string');
const rowIds = (s: Surface): string[] => rowsOf(s).map((el) => el.props['data-source'] as string);
const labelled = (s: Surface): string[] => rowsOf(s).filter((el) => textOf(el).includes(COVERS_MANY)).map((el) => el.props['data-source'] as string);
const searchField = (s: Surface): HostElement => s.elements().find((el) => el.type === 'input' && el.props.type === 'search')!;
const placeGroups = (s: Surface): HostElement[] => s.elements().filter((el) => el.props['aria-label'] === PLACE_NAME);
const topicMenus = (s: Surface): HostElement[] => s.elements().filter((el) => el.type === 'select');
function topicMenu(s: Surface): HostElement {
  const menus = topicMenus(s);
  assert.equal(menus.length, 1, `no one topic menu: ${menus.length} found`);
  assert.equal(menus[0].props['aria-label'], MENU_NAME);
  return menus[0];
}
/** The menu's options, as [value, words]. */
function optionsOf(s: Surface): Array<[string, string]> {
  const menu = topicMenu(s);
  const markup = s.markup();
  const start = markup.indexOf('<select');
  const inside = markup.slice(start, markup.indexOf('</select>', start));
  assert.ok(menu && start >= 0);
  return [...inside.matchAll(/<option[^>]*value="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map((m): [string, string] => [m[1], m[2]]);
}
async function chooseTopic(s: Surface, topic: string): Promise<void> {
  await s.type(topicMenu(s), topic);
  await s.settle();
  assert.equal(topicMenu(s).props.value, topic, 'the menu shows the topic chosen');
}
async function chooseAllTopics(s: Surface): Promise<void> {
  await chooseTopic(s, optionsOf(s)[0][0]);
}
async function choosePlace(s: Surface, place: string): Promise<void> {
  const choice = s.elements().find((el) => el.type === 'button' && el.props['data-choice'] === place);
  assert.ok(choice, `no place choice ${place}`);
  await s.click(choice!);
  await s.settle();
}

// --- What the routes serve ---------------------------------------------------------------------------------------------------

test('the picker\'s route serves each entry\'s categories, as the inventory file writes them', async () => {
  const served = (await ((await pickerRoute.GET()) as Response).json()) as { entries: Json[] };
  // Every admitted source, set up or not: the flows statement below lists the 99 this configuration sets up. 103 since
  // the 2026-12-31.1 inventory (#927), which admits three more; this site has no switch for them, so the 99 stand.
  assert.equal(served.entries.length, 103);
  assert.deepEqual(
    served.entries.map((entry) => [entry.sourceId, entry.categories]),
    served.entries.map((entry) => [entry.sourceId, CATEGORIES.get(entry.sourceId as string)]),
  );
});

test('no source row of the flows statement carries categories: a record states the hash of that statement', async () => {
  const served = (await ((await flowsRoute.GET()) as Response).json()) as { sources: Json[] };
  assert.equal(served.sources.length, 99);
  const carrying = (sources: Json[]) => sources.filter((source) => JSON.stringify(source).includes('"categories"')).map((source) => source.sourceId);
  assert.deepEqual(carrying(served.sources), []);
  // Shown able to fail: one planted row is found.
  assert.deepEqual(carrying([...served.sources, { sourceId: 'planted', categories: ['health'] }]), ['planted']);
});

// --- The menu -----------------------------------------------------------------------------------------------------------------

test('premise: at the hundred the listed sources name nineteen topics, each a ruled name; elections is not one of them', () => {
  const menu = menuFor(listedIds());
  assert.equal(menu.length, 19);
  assert.ok(menu.every(([, name]) => name !== undefined));
  assert.ok(!menu.some(([code]) => code === 'elections'));
  assert.ok(listedIds().some(general));
});

for (const [name, open] of SURFACES) {
  test(`${name} shows one topic menu under the place choice: "All topics", then the topics a listed source names, A to Z`, async () => {
    const s = await open();
    assert.deepEqual(optionsOf(s).map(([, words]) => words), [ALL_TOPICS, ...menuFor(listedIds()).map(([, words]) => words)]);
    assert.deepEqual(optionsOf(s).slice(1), menuFor(listedIds()));
    assert.equal(topicMenu(s).props.value, optionsOf(s)[0][0], '"All topics" is chosen first');
    const order = s.elements();
    assert.ok(order.indexOf(placeGroups(s)[0]) < order.indexOf(topicMenu(s)), 'the menu is under the place choice');
    assert.ok(order.indexOf(topicMenu(s)) < order.indexOf(rowsOf(s)[0]), 'the menu is above the rows');
  });

  test(`${name}: each topic lists the sources naming it, then the general ones, in the list's order; the general rows say so`, async () => {
    const ids = listedIds();
    const s = await open();
    const before = rowIds(s);
    assert.deepEqual(labelled(s), [], 'no row is labelled before a topic is chosen');
    for (const [topic] of menuFor(ids)) {
      await chooseTopic(s, topic);
      assert.deepEqual(rowIds(s), byTopic(ids, topic), `${topic}: the rows, in order`);
      assert.deepEqual(labelled(s), ids.filter(general), `${topic}: the rows that say "${COVERS_MANY}"`);
      if (name === 'Settings') assert.ok(s.text().includes(shownLine(byTopic(ids, topic).length, ids.length)), `${topic}: the count line`);
    }
    await chooseAllTopics(s);
    assert.deepEqual(rowIds(s), before, '"All topics" lists what was listed before');
    assert.deepEqual(labelled(s), [], 'no row is labelled under "All topics"');
  });

  test(`${name}: topic, place and words narrow together`, async () => {
    const sources = statement().sources;
    const ids = listedIds();
    const levelOf = new Map(sources.map((source) => [source.sourceId as string, source.place?.level as string | undefined]));
    const TOPIC = 'budget-finance';
    const PLACE = 'local';
    const WORDS = 'california';
    const s = await open();
    await chooseTopic(s, TOPIC);
    await choosePlace(s, PLACE);
    const atPlace = byTopic(ids, TOPIC).filter((id) => levelOf.get(id) === PLACE);
    assert.ok(atPlace.length < byTopic(ids, TOPIC).length, 'premise: the place narrows the topic');
    assert.deepEqual(rowIds(s), atPlace, 'topic and place');
    await s.type(searchField(s), WORDS);
    await s.settle();
    let expected: string[];
    if (name === 'Settings') {
      const held = (source: Json) => [readerSourceName(source), sourceRowLines(source).what ?? '', ...(source.place?.names ?? [])].some((text: string) => text.toLowerCase().includes(WORDS));
      const matching = new Set(sources.filter(held).map((source) => source.sourceId as string));
      expected = atPlace.filter((id) => matching.has(id));
      assert.ok(s.text().includes(shownLine(expected.length, ids.length)), 'the count line counts what is left');
    } else {
      // With words the picker keeps its ranking's order.
      const served = (await ((await pickerRoute.GET()) as Response).json()) as Json;
      const kept = new Set(atPlace);
      expected = (readerRanking(WORDS, served) as string[]).filter((id) => kept.has(id));
    }
    assert.ok(expected.some((id) => names(id, TOPIC)) && expected.some(general), `premise: both kinds are left: ${expected.join(', ')}`);
    assert.ok(expected.length < atPlace.length, 'premise: the words narrow it');
    assert.deepEqual(rowIds(s), expected, 'topic, place and words');
    assert.deepEqual(labelled(s), expected.filter(general));
    await s.type(searchField(s), 'zzzz-nothing');
    await s.settle();
    assert.deepEqual(rowIds(s), []);
    assert.ok(s.text().includes(SETTINGS_TEXT.noMatch), 'the "no match" line');
  });
}

test('the label sits between the row\'s "what" line and its Enable and Disable buttons, in both', async () => {
  for (const [name, open] of SURFACES) {
    const s = await open();
    await chooseTopic(s, 'health');
    const row = rowsOf(s).find((el) => el.props['data-source'] === 'data-cityofchicago-org')!;
    const text = textOf(row);
    const source = statement().sources.find((each) => each.sourceId === 'data-cityofchicago-org')!;
    const what = sourceRowLines(source).what as string;
    const at = [text.indexOf(what.slice(1)), text.indexOf(COVERS_MANY), text.indexOf('Enable')];
    assert.ok(at.every((i) => i >= 0) && at[0] < at[1] && at[1] < at[2], `${name}: ${text.slice(0, 200)}`);
  }
});

test('the picker: a general source this site has not set up says so too, above its "not set up" line; a named one does not', async () => {
  delete process.env.BOSTON_OPENCONTEXT_MCP_URL;
  assert.ok(!listedIds().includes('boston-opencontext'), 'premise: Boston OpenContext is not set up');
  assert.ok(general('boston-opencontext'), 'premise: it is a general source');
  const s = await picker();
  await s.type(searchField(s), 'boston');
  const row = () => rowsOf(s).find((el) => el.props['data-source'] === 'boston-opencontext' && el.props['data-row-kind'] === 'not-set-up');
  assert.ok(row(), 'premise: the search finds it, as a source not set up');
  assert.ok(!textOf(row()!).includes(COVERS_MANY), 'no label before a topic is chosen');
  await chooseTopic(s, 'health');
  const text = textOf(row()!);
  const notSetUp = s.elements().find((el) => el.props['data-part'] === 'not-set-up')!;
  assert.ok(text.indexOf(COVERS_MANY) > 0 && text.indexOf(COVERS_MANY) < text.indexOf(textOf(notSetUp)), text);
});

// --- At twelve and thirteen ----------------------------------------------------------------------------------------------------

function admitExactly(n: number): void {
  const eight = helpers.THE_EIGHT as string[];
  const ids = [...eight, ...listedIds().filter((id) => !eight.includes(id))].slice(0, n);
  inventory.setInventoryForTests({ document: DOCUMENT, admit: ids });
  assert.equal(listedIds().length, n, `premise: the statement lists ${n} sources`);
}

for (const [n, shown] of [[12, 0], [13, 1]] as const) {
  test(`at exactly ${n} sources there ${shown ? 'is a topic menu, of the topics those sources name,' : 'is no topic menu'} in Settings and in the picker`, async () => {
    admitExactly(n);
    for (const [name, open] of SURFACES) {
      const s = await open();
      assert.equal(topicMenus(s).length, shown, `${name} at ${n}`);
      if (shown) {
        assert.deepEqual(optionsOf(s).slice(1), menuFor(listedIds()));
        assert.ok(optionsOf(s).length < 20, 'premise: fewer topics than the hundred name');
      }
    }
  });
}

// --- When the picker's route cannot be read --------------------------------------------------------------------------------------

const FAILURES: Array<[string, Answer]> = [
  ['answers 503', () => new Response(JSON.stringify({ error: 'no' }), { status: 503 })],
  ['cannot be reached', () => { throw new TypeError('fetch failed'); }],
];
for (const [how, failing] of FAILURES) {
  test(`when the picker's route ${how}, neither surface shows a topic menu, and the list, the place choice and the search work`, async () => {
    const sources = statement().sources;
    const local = sources.filter((source) => source.place?.level === 'federal').map((source) => source.sourceId);
    for (const [name, open] of SURFACES) {
      const working = await open();
      const rows = rowIds(working);
      for (const m of mounted.splice(0)) m.unmount();
      picksStore.resetPicksForTests?.();
      pickerEntriesStore.resetPickerEntriesForTests();
      const s = await open(failing);
      assert.equal(topicMenus(s).length, 0, `${name}: a topic menu is shown`);
      assert.deepEqual(rowIds(s), rows, `${name}: the rows`);
      assert.deepEqual(labelled(s), []);
      assert.equal(placeGroups(s).length, 1, `${name}: the place choice`);
      await choosePlace(s, 'federal');
      assert.deepEqual(rowIds(s), local, `${name}: the place choice narrows`);
      if (name === 'Settings') {
        await s.type(searchField(s), 'health');
        assert.ok(rowIds(s).length > 0 && rowIds(s).length < local.length, 'Settings\' search narrows');
      }
      for (const m of mounted.splice(0)) m.unmount();
      picksStore.resetPicksForTests?.();
      pickerEntriesStore.resetPickerEntriesForTests();
    }
  });
}

test('Settings reads the picker\'s route when it opens, and does not read it again while the page holds the answer', async () => {
  const { sent } = answers();
  const reads = () => sent.filter((request) => request.path === '/api/sources/picker').length;
  await settled(h(SettingsOverlay, {}));
  assert.equal(reads(), 1);
  for (const m of mounted.splice(0)) m.unmount();
  await settled(h(SettingsOverlay, {}));
  assert.equal(reads(), 1);
});

// --- The row, with and without the prop -------------------------------------------------------------------------------------------

test('SourceRow: without `coversManyTopics` the row has no label; with it, the label is the only difference', async () => {
  const source = statement().sources.find((each) => each.sourceId === 'data-cityofchicago-org')!;
  const control = { sourceId: source.sourceId, name: readerSourceName(source), state: 'on', since: undefined, inForce: true, writing: false, setState: async () => true, confirmed: null, setConfirmed: () => {}, sinceLine: false };
  const consent = { routing: 'in-loop', store: true, pauses: {} };
  const row = async (extra: Json) => (await settled(h(SourceRow, { source, control, consent, ...extra }))).markup();
  const without = await row({});
  assert.ok(!without.includes(COVERS_MANY));
  assert.equal(await row({ coversManyTopics: false }), without);
  const label = `<div data-part="covers-many-topics">${COVERS_MANY}</div>`;
  const withLabel = await row({ coversManyTopics: true });
  assert.ok(withLabel.includes(label), withLabel.slice(0, 400));
  assert.equal(withLabel.replace(label, ''), without);
});
