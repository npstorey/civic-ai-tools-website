// S6 B3-1 (npstorey/civic-ai-tools#346; card 1 = A, R1 = A): the place filter, at the hundred.
//
// THE CRITERION (contract r2 §4). A place choice narrows Settings' and the picker's rows to that level. Settings'
// search matches place names. There is no control at twelve or fewer sources. Words W101-W106 as ruled. The search
// field's placeholder in both is B3-L1; the accessible name stays "Search data sources"; the picker's index is
// unchanged.
//
// WHAT IS DRIVEN. The served statement at the hundred (every source configured, the seam removed), Settings' Data
// sources (`SettingsOverlay.tsx`, the real component on the surface harness, with the real flows, consent and decision
// routes), the picker's panel (`PickerPanel.tsx`, mounted the same way, with the real picker route), and the picker's
// rows (`pickerRows`). At the eight (`admitTheEight()`, the test hook) both surfaces are mounted again for the
// "no control" half.
//
// WHAT MAKES IT ABLE TO FAIL. The levels are read from the file, not written here, and every choice is driven: each
// must leave exactly the sources of its level, so a choice that narrowed nothing, or narrowed to the wrong level,
// fails. The place-name search is driven on a source of the file whose place name neither its reader name nor its
// what-line holds, found at run time; a search that read only those two finds nothing for it.
//
// RED at the head before B3-1: no control narrows either list by place; `source-search.ts` reads no place; the
// placeholder reads "Search data sources".
//
// BLIND SPOTS, stated. Node, not a browser: no layout, no focus, no arrow keys between the radios (the browser's own).
//
// Run with: npm test

import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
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
Object.assign(process.env, {
  RATE_LIMIT_SECRET: 'fixture',
  SOCRATA_MCP_URL: 'https://socrata.fixture.example/mcp',
  DATA_COMMONS_MCP_URL: 'https://dc.fixture.example/mcp',
  DATA_COMMONS_API_KEY: 'fixture',
  BOSTON_OPENCONTEXT_MCP_URL: 'https://boston.fixture.example/mcp',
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
const SettingsOverlay = (await load('components/settings/SettingsOverlay.tsx')).default as ComponentType<Json>;
const PickerPanel = (await load('components/composer/picks/PickerPanel.tsx')).default as ComponentType<Json>;
const { pickerRows } = await load('components/composer/picks/PickerPanel.tsx');
const picksStore = await load('components/composer/picks/store.ts');
const consentHook = await load('components/sources/useSourceConsent.ts');
const flowsRoute = await load('app/api/flows/route.ts');
const consentRoute = await load('app/api/sources/consent/route.ts');
const decisionRoute = await load('app/api/sources/consent/decision/route.ts');
const pickerRoute = await load('app/api/sources/picker/route.ts');
const { buildFlowsStatementFor } = await load('lib/flows/statement.ts');
const { readerSourceName, sourceRowLines } = await load('lib/sources/source-name.ts');
const search = await load('lib/sources/source-search.ts');

// --- The ruled words, byte for byte (card 1 = A, W101-W106; R1 = A, B3-L1) --------------------------------------------

const W101 = 'Filter data sources by place';
const CHOICES: Array<[string, string]> = [
  ['all', 'All places'], // W102
  ['local', 'City or county'], // W103
  ['state', 'State'], // W104
  ['federal', 'Federal'], // W105
  ['multiple', 'More than one place'], // W106
];
const B3_L1 = 'Search by name or place';
const SEARCH_NAME = 'Search data sources';
const shownLine = (shown: number, total: number) => `${shown} of ${total} sources shown`;

// --- The fixture --------------------------------------------------------------------------------------------------------

function answers() {
  return installFetch(ORIGIN, {
    '/api/flows': () => flowsRoute.GET(),
    '/api/sources/picker': () => pickerRoute.GET(),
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
  helpers.admitTheFile();
});
async function settled(element: ReturnType<typeof h>): Promise<Surface> {
  const s = await mount(element);
  mounted.push(s);
  await new Promise((resolve) => setTimeout(resolve, 30));
  await s.settle();
  return s;
}
async function settings(): Promise<Surface> {
  answers();
  return settled(h(SettingsOverlay, {}));
}
async function picker(): Promise<Surface> {
  answers();
  await consentHook.refreshConsent();
  return settled(h(PickerPanel, { docked: false }));
}

function statement(): { sources: Json[] } {
  return buildFlowsStatementFor(null) as { sources: Json[] };
}
const levelOf = (source: Json): string | undefined => source.place?.level;
const rowIds = (s: Surface): string[] => s.elements().filter((el) => typeof el.props['data-source'] === 'string').map((el) => el.props['data-source'] as string);
const searchField = (s: Surface): HostElement => {
  const found = s.elements().filter((el) => el.type === 'input' && el.props.type === 'search');
  assert.equal(found.length, 1, `no one search field: ${s.text().slice(0, 300)}`);
  return found[0];
};
// The control is a group named W101 of five buttons, one pressed (the site's control, as a source's Enable and Disable;
// native radios are the class `source-state-groups.test.ts` keeps off a page holding Settings). Before the green this
// reader looked for a `radiogroup` of radios; the red was the same: no control of either kind was rendered.
const placeGroups = (s: Surface): HostElement[] => s.elements().filter((el) => el.props['aria-label'] === W101 || el.props.role === 'radiogroup');
function choicesOf(group: HostElement): HostElement[] {
  const found: HostElement[] = [];
  const walk = (child: unknown): void => {
    if (Array.isArray(child)) { for (const c of child) walk(c); return; }
    if (child === null || typeof child !== 'object' || !('props' in (child as object))) return;
    const el = child as HostElement;
    if (el.type === 'button') found.push(el);
    walk((el.props as { children?: unknown }).children);
  };
  walk((group.props as { children?: unknown }).children);
  return found;
}
/** The place control: one group named W101, with the five choices in the ruled order. */
function placeControl(s: Surface): { group: HostElement; choices: HostElement[] } {
  const groups = placeGroups(s);
  assert.equal(groups.length, 1, `no one place control (named "${W101}"): ${groups.length} found`);
  assert.equal(groups[0].props.role, 'group');
  const choices = choicesOf(groups[0]);
  assert.deepEqual(choices.map((c) => c.props['data-choice']), CHOICES.map(([value]) => value));
  return { group: groups[0], choices };
}
async function choose(s: Surface, value: string): Promise<void> {
  const choice = placeControl(s).choices.find((c) => c.props['data-choice'] === value)!;
  await s.click(choice);
  await s.settle();
}

// --- The premise --------------------------------------------------------------------------------------------------------

test('B3-1 premise: at the hundred the statement lists 99 sources, each with a level, so every choice leaves some and none leaves all', () => {
  const sources = statement().sources;
  assert.equal(sources.length, 99);
  for (const [value] of CHOICES.slice(1)) {
    const n = sources.filter((source) => levelOf(source) === value).length;
    assert.ok(n > 0 && n < sources.length, `${value}: ${n}`);
  }
  assert.equal(sources.filter((source) => levelOf(source) === 'federal').length, 10, 'card 1\'s picture: "10 of 99 sources shown"');
});

// --- The words and the search ---------------------------------------------------------------------------------------------

test('B3-1: Settings\' search matches a place name (source-search reads place names)', () => {
  const sources = [
    { sourceId: 'kc', name: 'Open Data KC', what: 'Open data, from data.kcmo.org.', placeNames: ['Kansas City', 'Missouri'] },
    { sourceId: 'other', name: 'Another portal', what: 'Open data, from example.org.', placeNames: ['Elsewhere'] },
  ];
  assert.deepEqual(search.matchingSources(sources, 'missouri').map((s: Json) => s.sourceId), ['kc']);
  assert.deepEqual(search.matchingSources(sources, 'nowhere at all').map((s: Json) => s.sourceId), []);
});

test('B3-1: a choice keeps the sources of its level; "All places" keeps every one, a level not among the five only there', () => {
  assert.equal(typeof search.atPlace, 'function', 'source-search has no place choice');
  const at = (level: string | undefined, choice: string) => search.atPlace(level, choice) as boolean;
  for (const [choice] of CHOICES) assert.equal(at('international', choice), choice === 'all', choice);
  assert.equal(at(undefined, 'all'), true);
  assert.equal(at(undefined, 'local'), false);
  assert.equal(at('federal', 'federal'), true);
  assert.equal(at('federal', 'state'), false);
});

// --- Settings --------------------------------------------------------------------------------------------------------------

test('B3-1 (R1 = A): Settings\' search field reads B3-L1 as its hint; its accessible name stays "Search data sources"', async () => {
  const s = await settings();
  const field = searchField(s);
  assert.equal(field.props.placeholder, B3_L1);
  assert.equal(field.props['aria-label'], SEARCH_NAME);
});

test('B3-1: Settings at the hundred shows the place control, W101-W106, "All places" chosen', async () => {
  const s = await settings();
  const { choices } = placeControl(s);
  assert.deepEqual(choices.map((c) => textOf(c)), CHOICES.map(([, words]) => words));
  assert.deepEqual(choices.map((c) => c.props['aria-pressed'] === 'true'), [true, false, false, false, false]);
  assert.equal(s.elements().filter((el) => el.type === 'input' && el.props.type === 'radio').length, 0, 'a radio is rendered');
});

test('B3-1: each place choice narrows Settings\' rows to exactly that level, under the count line', async () => {
  const sources = statement().sources;
  const s = await settings();
  for (const [value] of CHOICES.slice(1)) {
    await choose(s, value);
    assert.deepEqual(placeControl(s).choices.filter((c) => c.props['aria-pressed'] === 'true').map((c) => c.props['data-choice']), [value], 'one choice at a time');
    const expected = sources.filter((source) => levelOf(source) === value).map((source) => source.sourceId);
    assert.deepEqual([...rowIds(s)].sort(), [...expected].sort(), `${value}: the rows shown`);
    assert.ok(s.text().includes(shownLine(expected.length, sources.length)), `${value}: no count line "${shownLine(expected.length, sources.length)}"`);
  }
  await choose(s, 'all');
  assert.ok(!s.text().includes(shownLine(sources.length, sources.length)), '"All places" with no words prints a count line');
});

test('B3-1: a place choice and words both apply in Settings', async () => {
  const sources = statement().sources;
  const s = await settings();
  await choose(s, 'local');
  await s.type(searchField(s), 'new york');
  const expected = sources.filter((source) => levelOf(source) === 'local'
    && [readerSourceName(source), sourceRowLines(source).what ?? '', ...(source.place?.names ?? [])].some((t: string) => t.toLowerCase().includes('new york')));
  assert.ok(expected.length > 0, 'premise: a local source names New York');
  assert.deepEqual([...rowIds(s)].sort(), expected.map((source) => source.sourceId).sort());
});

test('B3-1: Settings\' search finds a source by a place name its name and what-line do not hold', async () => {
  const sources = statement().sources;
  const witness = sources.flatMap((source) => {
    const held = `${readerSourceName(source)} ${sourceRowLines(source).what ?? ''}`.toLowerCase();
    const name = (source.place?.names ?? []).find((n: string) => n.trim().length > 3 && !held.includes(n.toLowerCase()));
    return name === undefined ? [] : [{ source, name: name as string }];
  })[0];
  assert.ok(witness, 'premise: some source has a place name its name and what-line do not hold');
  const s = await settings();
  await s.type(searchField(s), witness.name);
  assert.ok(rowIds(s).includes(witness.source.sourceId), `"${witness.name}" did not find ${witness.source.sourceId}: ${rowIds(s).join(', ')}`);
});

// --- The picker ------------------------------------------------------------------------------------------------------------

test('B3-1 (R1 = A): the picker\'s search field reads B3-L1 as its hint; its accessible name stays "Search data sources"', async () => {
  const s = await picker();
  const field = searchField(s);
  assert.equal(field.props.placeholder, B3_L1);
  assert.equal(field.props['aria-label'], SEARCH_NAME);
});

test('B3-1: the picker at the hundred shows the place control, and each choice narrows its rows to that level', async () => {
  const sources = statement().sources;
  const s = await picker();
  placeControl(s);
  for (const [value] of CHOICES.slice(1)) {
    await choose(s, value);
    const expected = sources.filter((source) => levelOf(source) === value).map((source) => source.sourceId);
    assert.deepEqual([...rowIds(s)].sort(), [...expected].sort(), `${value}: the picker's rows`);
  }
});

test('B3-1: the picker\'s rows for words are the ranking\'s (its index unchanged), narrowed by the place choice', async () => {
  const response = (await pickerRoute.GET()) as Response;
  const served = (await response.json()) as Json;
  const full = statement() as Json;
  const all = pickerRows('new york', full, served) as { rows: Json[]; searched: boolean };
  assert.equal(all.searched, true);
  assert.ok(all.rows.length > 1, 'premise: "new york" finds several');
  const local = pickerRows('new york', full, served, 'local') as { rows: Json[] };
  // A hit this site has not set up has no row in the statement: its level is the served entry's. Since the 2026-12-31.1
  // inventory (#927) two such hits are local, NYC 311 and NYC Council, and the picker lists them as not set up.
  const levelById = new Map<string, string | undefined>([...served.entries, ...full.sources].map((source: Json) => [source.sourceId, levelOf(source)]));
  const notSetUp = local.rows.filter((row) => row.kind === 'not-set-up').map((row) => row.sourceId).sort();
  assert.deepEqual(notSetUp, ['nyc-311', 'nyc-council'], 'the local hits this site has not set up');
  assert.deepEqual(local.rows.map((row) => row.sourceId), all.rows.map((row) => row.sourceId).filter((id) => levelById.get(id) === 'local'), 'the ranking\'s order, narrowed');
  assert.ok(local.rows.length < all.rows.length, 'the choice narrowed nothing');
});

// --- At twelve or fewer -----------------------------------------------------------------------------------------------------

test('B3-1: at the eight there is no place control, in Settings or in the picker; the hint is B3-L1 in both', async () => {
  helpers.admitTheEight();
  assert.ok(statement().sources.length <= 12, 'premise: twelve or fewer sources');
  const s = await settings();
  assert.equal(placeGroups(s).length, 0, 'Settings shows a place control at twelve or fewer');
  assert.equal(searchField(s).props.placeholder, B3_L1);
  const p = await picker();
  assert.equal(placeGroups(p).length, 0, 'the picker shows a place control at twelve or fewer');
  assert.equal(searchField(p).props.placeholder, B3_L1);
});

// --- The boundary: twelve and thirteen (B3's cold read N2, the seat's 7871234922) -----------------------------------------
//
// The eight and the hundred leave any threshold from 8 to 98 green. Here the file is admitted at exactly twelve and
// exactly thirteen sources (the eight, then the file's next sources in the statement's order), and both surfaces are
// mounted at each: no control at twelve, a control at thirteen. Shown red by moving `PLACE_FILTER_ABOVE` to 11 and to 13
// in a local change that was reverted, not committed.

const inventory = await load('lib/mcp/inventory.ts');
const inventoryFile = ((await import(pathToFileURL(path.join(SRC, 'lib', 'mcp', 'inventory', 'civic-inventory.2026-12-31.1.json')).href, { with: { type: 'json' } })) as { default: unknown }).default;

function admitExactly(n: number): void {
  const fileIds = statement().sources.map((source) => source.sourceId as string);
  const ids = [...helpers.THE_EIGHT as string[], ...fileIds.filter((id) => !(helpers.THE_EIGHT as string[]).includes(id))].slice(0, n);
  inventory.setInventoryForTests({ document: inventoryFile, admit: ids });
  assert.equal(statement().sources.length, n, `premise: the statement lists ${n} sources`);
}

for (const [n, shown] of [[12, false], [13, true]] as const) {
  test(`B3-1 (N2): at exactly ${n} sources ${shown ? 'Settings and the picker show the place control' : 'neither Settings nor the picker shows a place control'}`, async () => {
    admitExactly(n);
    const s = await settings();
    const p = await picker();
    assert.deepEqual([placeGroups(s).length, placeGroups(p).length], shown ? [1, 1] : [0, 0], `[Settings, the picker] place controls at ${n} sources`);
    if (shown) {
      placeControl(s);
      placeControl(p);
    }
    assert.equal(search.placeFilterShown(n), shown, `placeFilterShown(${n})`);
  });
}
