// S7 W2 (npstorey/civic-ai-tools#371; contract 8127945144, G0 8128018293, the words' ruling 8128767679): the directory
// marks the portals this site can answer from, on both tabs one checkbox keeps only this site's sources, and the
// filters read their ruled words.
//
// THE RULE. A portal row is marked when a pack of the inventory that came from the portal catalogue is fixed to that
// portal and this instance offers the pack. A marked row carries the badge "This site's data source" and one link, "Ask
// with this source", to the address the servers tab builds. The mark never moves a row.
//
// WHAT IS DRIVEN. The directory page's own function over the inventory file and the portal files, so the props are the
// ones it passes; its wrapper on the surface harness. The expected marks are computed here from the inventory file. An
// instance that offers no portal's source is the same page with no server address set.
//
// WHAT MAKES IT ABLE TO FAIL. City Record's pack is fixed to New York City's portal and did not come from the catalogue.
// It stands before the portal's own pack in the file, so a join that let it in would still end on the right pack: the
// join is also driven on the reversed list, and with City Record's pack the only one offered.
//
// BLIND SPOTS, stated. No layout: that a marked row fits its cell, and its card below 640 px, is a browser's read. A row
// has one markup for both widths; the last test here reads that no narrow-screen rule hides a part of it.
//
// Run with: npm test

import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as nodeModule from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { ComponentType, ReactElement } from 'react';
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
} from './sources/surface-test-harness.ts';
import { within } from './ui/ui-test-helpers.ts';

const DATA_DIR = path.resolve(SRC, '..', 'data');
const { registerHooks } = nodeModule as unknown as {
  registerHooks(hooks: {
    load?: (url: string, context: unknown, nextLoad: (url: string, context?: unknown) => { format: string; source?: string }) => { format: string; source?: string; shortCircuit?: boolean };
  }): void;
};
registerHooks({
  load(loadUrl, context, nextLoad) {
    if (loadUrl.startsWith('file:')) {
      const file = fileURLToPath(loadUrl);
      if (file.startsWith(DATA_DIR + path.sep) && file.endsWith('.json')) {
        return { format: 'module', source: `export default ${fs.readFileSync(file, 'utf8')};`, shortCircuit: true };
      }
    }
    return nextLoad(loadUrl, context);
  },
});
registerSurfaceHooks({
  ...CONSENT_SURFACE_STUBS,
  'next/navigation': `
    const S = globalThis.__w3Sessions;
    export function useRouter() { return { push(u) { S.pushed.push(u); }, replace(u) { S.pushed.push(u); }, refresh() {}, back() {}, prefetch() {} }; }
    export function usePathname() { return '/directory'; }
    export function useSearchParams() { return new URLSearchParams(globalThis.__s7Search ?? ''); }
    export function redirect(u) { throw new Error('redirect ' + u); }
    export function notFound() { throw new Error('not found'); }`,
});

const { ENV_SPEC } = (await import(pathToFileURL(path.resolve(SRC, '..', 'scripts', 'preflight-env.mjs')).href)) as { ENV_SPEC: { name: string }[] };
for (const name of [...ENV_SPEC.map((row) => row.name), 'http_proxy', 'https_proxy', 'no_proxy']) delete process.env[name];
const SERVERS_SET = { SOCRATA_MCP_URL: 'https://socrata.fixture.example/mcp', BOSTON_OPENCONTEXT_MCP_URL: 'https://boston.fixture.example/mcp' };

const MARKETING = 'https://marketing.fixture.example';
const APP = 'https://app.fixture.example';
const target = { addEventListener() {}, removeEventListener() {} };
Object.assign(globalThis as Record<string, unknown>, {
  window: { ...target, location: { href: `${MARKETING}/directory`, origin: MARKETING, pathname: '/directory', search: '' }, scrollTo() {} },
  document: { ...target, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ click() {} }) },
});

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const DirectoryPage = (await load('app/(marketing)/directory/page.tsx')).default as () => Promise<ReactElement<{ children: ReactElement<Record<string, unknown>> }>>;
const DirectoryWrapper = (await load('components/DirectoryWrapper.tsx')).default as ComponentType<Record<string, unknown>>;
const { HostLinksProvider } = await load('components/HostLinksProvider.tsx');
const sourceMap = await load('lib/directory-source-map.ts');
const { buildFlowsStatement } = await load('lib/flows/statement.ts');

// --- What is expected, from the files ------------------------------------------------------------------------------

interface Entry { sourceId: string; kind: string; filter?: { portal?: string }; provenance?: { from?: string } }
interface Portal { id: string; name: string; platform: string; country_name: string; government_level: string; owner_type: string }
const readJson = <T>(...at: string[]): T => JSON.parse(fs.readFileSync(path.join(...at), 'utf8')) as T;
const INVENTORY_DIR = path.join(SRC, 'lib', 'mcp', 'inventory');
const ENTRIES = readJson<{ entries: Entry[] }>(INVENTORY_DIR, fs.readdirSync(INVENTORY_DIR).filter((f) => f.endsWith('.json'))[0]).entries;
const PORTALS = [...readJson<Portal[]>(DATA_DIR, 'portals', 'socrata.json'), ...readJson<Portal[]>(DATA_DIR, 'portals', 'ckan.json')];
const SNAPSHOT = readJson<Array<{ id: string; name: string; governmentLevel: string[]; categories: string[] }>>(SRC, 'lib', 'mcp', 'directory-fallback.json');

Object.assign(process.env, SERVERS_SET);
const OFFERED: string[] = (await buildFlowsStatement()).sources.map((s: { sourceId: string }) => s.sourceId);
/** Portal row → the source its mark links to: the catalogue's packs, by the portal each is fixed to. */
const EXPECTED = new Map(
  ENTRIES.filter((e) => e.provenance?.from === 'portal-catalog' && OFFERED.includes(e.sourceId) && PORTALS.some((p) => p.id === e.filter?.portal))
    .map((e) => [String(e.filter?.portal), e.sourceId]),
);
const NYC = 'data.cityofnewyork.us';
/** Server row → its source, by the one ruled table, for the sources offered. */
const EXPECTED_SERVERS = SNAPSHOT.map((e) => e.id).filter((id) => OFFERED.includes(sourceMap.DIRECTORY_SOURCE_MAP[id]));

// --- The page on the harness -----------------------------------------------------------------------------------------

const setSearch = (search: string) => { (globalThis as Record<string, unknown>).__s7Search = search; };
const mounted: Surface[] = [];
afterEach(() => {
  for (const s of mounted.splice(0)) s.unmount();
  setSearch('');
  Object.assign(process.env, SERVERS_SET);
});

interface Case { offered?: boolean; signedInHere?: boolean; split?: 'in' | 'out'; props?: Record<string, unknown> }

async function directory(search: string, c: Case = {}): Promise<Surface> {
  if (c.offered === false) for (const name of Object.keys(SERVERS_SET)) delete process.env[name];
  setSearch(search);
  sessions.server = null;
  sessions.pushed.length = 0;
  sessions.client = c.signedInHere ? { status: 'authenticated', data: { user: { name: 'Fixture' } } } : { status: 'unauthenticated', data: null };
  installFetch(MARKETING, {
    '/api/session-status': () => new Response(JSON.stringify({ signedIn: c.split === 'in' }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
  });
  const passed = (await DirectoryPage()).props.children.props;
  const split = c.split ? { sessionProbe: { statusUrl: `${APP}/api/session-status`, openAppHref: `${APP}/ask` }, askHref: `${APP}/ask` } : {};
  const s = await mount(h(HostLinksProvider, { value: { marketingOrigin: c.split ? MARKETING : '', signInHref: null } }, h(DirectoryWrapper, { ...passed, ...split, ...c.props })));
  mounted.push(s);
  await new Promise((resolve) => setTimeout(resolve, 30));
  await s.settle();
  return s;
}

const BADGE = "This site's data source";
const LINK = 'Ask with this source';
const ONLY = "This site's data sources only";
const ALL_ROWS = 'pageSize=5000';
const portalRows = (s: Surface): HostElement[] => s.elements().filter((el) => el.type === 'tr' && within(el).some((x) => x.type === 'td'));
/** A portal row's id: the row's own key, which is the portal's. */
const idsOf = (s: Surface): string[] => portalRows(s).map((el) => String(el.key).replace(/^.*\$/, ''));
const badgesIn = (el: HostElement) => within(el).filter((x) => x.type === 'span' && textOf(x) === BADGE);
const linksIn = (el: HostElement) => within(el).filter((x) => x.type === 'a' && textOf(x) === LINK);
const markedIds = (s: Surface): string[] => {
  const rows = portalRows(s);
  return idsOf(s).filter((_, i) => badgesIn(rows[i]).length > 0);
};
const serverCards = (s: Surface): HostElement[] => s.elements().filter((el) => el.props['data-server'] !== undefined);
const checkboxes = (s: Surface): HostElement[] =>
  s.elements().filter((el) => el.type === 'label' && textOf(el).trim() === ONLY).flatMap((el) => within(el).filter((x) => x.type === 'input' && x.props.type === 'checkbox'));
async function setOnly(s: Surface, checked: boolean): Promise<void> {
  const box = checkboxes(s);
  assert.equal(box.length, 1, `checkboxes "${ONLY}": ${box.length}`);
  if (checked) await s.check(box[0]);
  else { (box[0].props.onChange as (e: unknown) => void)({ target: { checked: false }, currentTarget: { checked: false } }); await s.settle(); }
}
const address = (): URLSearchParams => {
  const last = sessions.pushed.at(-1);
  assert.ok(last !== undefined, 'the address was not written');
  return new URL(last, MARKETING).searchParams;
};
const sorted = (xs: Iterable<string>) => [...xs].sort();

// --- Criterion 1: which rows are marked -------------------------------------------------------------------------------

test('premise: the inventory and the portal list share portals, New York City\'s among them, and City Record is fixed to it too', () => {
  assert.ok(EXPECTED.size > 50, `expected marks: ${EXPECTED.size}`);
  assert.equal(EXPECTED.get(NYC), 'data-cityofnewyork-us');
  const cityRecord = ENTRIES.find((e) => e.sourceId === 'nyc-record');
  assert.equal(cityRecord?.filter?.portal, NYC);
  assert.notEqual(cityRecord?.provenance?.from, 'portal-catalog');
  assert.ok(OFFERED.includes('nyc-record'));
});

test('criterion 1: the portals tab marks exactly the rows whose portal is a catalogue pack\'s, each linking to that pack', async () => {
  const s = await directory(`tab=portals&${ALL_ROWS}`);
  const ids = idsOf(s);
  assert.deepEqual(sorted(ids), sorted(PORTALS.map((p) => p.id)), 'premise: every portal is rendered');
  assert.deepEqual(sorted(markedIds(s)), sorted(EXPECTED.keys()));
  const rows = portalRows(s);
  const hrefs = Object.fromEntries(ids.flatMap((id, i) => linksIn(rows[i]).map((a) => [id, a.props.href])));
  assert.deepEqual(hrefs, Object.fromEntries([...EXPECTED].map(([id, source]) => [id, `/?source=${source}`])));
});

test('criterion 1: City Record\'s pack never marks New York City\'s row, whatever the order and whatever else is offered', () => {
  assert.equal(typeof sourceMap.offeredPortalSources, 'function', 'no join from the inventory to the portals');
  const all = Object.fromEntries(ENTRIES.filter((e) => e.provenance?.from === 'portal-catalog').map((e) => [e.filter?.portal, e.sourceId]));
  const ids = ENTRIES.map((e) => e.sourceId);
  assert.deepEqual({ ...sourceMap.offeredPortalSources(ENTRIES, ids) }, all);
  assert.deepEqual({ ...sourceMap.offeredPortalSources([...ENTRIES].reverse(), ids) }, all, 'the reversed list');
  assert.deepEqual({ ...sourceMap.offeredPortalSources(ENTRIES, ['nyc-record']) }, {}, 'only City Record offered');
  assert.deepEqual({ ...sourceMap.offeredPortalSources(ENTRIES, ['data-cityofnewyork-us']) }, { [NYC]: 'data-cityofnewyork-us' });
});

// --- Criterion 2: what a marked row carries ---------------------------------------------------------------------------

const ADDRESSES: Array<[string, Case, (id: string) => string]> = [
  ['signed out', {}, (id) => `/?source=${id}`],
  ['signed in', { signedInHere: true }, (id) => `/ask?source=${id}`],
  ['a split host, the probe says signed out', { split: 'out' }, (id) => `${MARKETING}/?source=${id}`],
  ['a split host, the probe says signed in', { split: 'in' }, (id) => `${APP}/ask?source=${id}`],
];
for (const [label, c, want] of ADDRESSES) {
  test(`criterion 2 (${label}): a marked row carries one badge and one link, to the address the servers tab builds; an unmarked row neither`, async () => {
    const servers = await directory('', c);
    const card = serverCards(servers).find((el) => el.props['data-server'] === 'socrata-mcp-server')!;
    assert.deepEqual(linksIn(card).map((a) => a.props.href), [want('socrata')], 'premise: the servers tab\'s address');
    const s = await directory(`tab=portals&${ALL_ROWS}`, c);
    const ids = idsOf(s);
    portalRows(s).forEach((row, i) => {
      const source = EXPECTED.get(ids[i]);
      const count = source === undefined ? 0 : 1;
      assert.equal(badgesIn(row).length, count, `${ids[i]}: badges`);
      const links = linksIn(row);
      assert.deepEqual(links.map((a) => a.props.href), source === undefined ? [] : [want(source)], `${ids[i]}: the link`);
      assert.deepEqual(links.map((a) => a.props.target ?? null), links.map(() => null), `${ids[i]}: the link leaves the site`);
    });
  });
}

test('criterion 2: the badge and the link look the same on both tabs', async () => {
  const card = serverCards(await directory('')).find((el) => el.props['data-server'] === 'socrata-mcp-server')!;
  const row = portalRows(await directory(`tab=portals&q=${NYC}`)).find((el) => linksIn(el).length > 0);
  assert.ok(row, 'no marked row');
  assert.deepEqual(badgesIn(row!).map((el) => el.props.style), badgesIn(card).map((el) => el.props.style));
  assert.deepEqual(linksIn(row!).map((el) => el.props.style), linksIn(card).map((el) => el.props.style));
});

// --- Criterion 3: the checkbox ----------------------------------------------------------------------------------------

test('criterion 3: on the portals tab the checkbox keeps exactly the marked rows, is kept in the address, and is cleared by "Clear filters"', async () => {
  const s = await directory(`tab=portals&${ALL_ROWS}`);
  assert.equal(checkboxes(s).length, 1);
  assert.equal(checkboxes(s)[0].props.checked, false);
  await setOnly(s, true);
  assert.equal(checkboxes(s)[0].props.checked, true);
  assert.deepEqual(sorted(idsOf(s)), sorted(EXPECTED.keys()));
  assert.equal(address().get('tab'), 'portals');
  assert.equal(address().get('site'), 'true');
  await s.click(s.button('Clear filters'));
  assert.equal(checkboxes(s)[0].props.checked, false);
  assert.equal(sessions.pushed.at(-1), '/directory?tab=portals');
  assert.ok(s.text().includes(`Showing all ${PORTALS.length.toLocaleString()} portals`));
});

test('criterion 3: on the servers tab the checkbox keeps exactly the marked rows, is kept in the address, and is cleared by "Clear filters"', async () => {
  assert.ok(EXPECTED_SERVERS.length > 1 && EXPECTED_SERVERS.length < SNAPSHOT.length, 'premise');
  const s = await directory('');
  assert.equal(serverCards(s).length, SNAPSHOT.length);
  await setOnly(s, true);
  assert.deepEqual(sorted(serverCards(s).map((el) => String(el.props['data-server']))), sorted(EXPECTED_SERVERS));
  assert.deepEqual(serverCards(s).map((el) => badgesIn(el).length), EXPECTED_SERVERS.map(() => 1));
  assert.equal(address().get('site'), 'true');
  await s.click(s.button('Clear filters'));
  assert.equal(checkboxes(s)[0].props.checked, false);
  assert.equal(sessions.pushed.at(-1), '/directory');
  assert.equal(serverCards(s).length, SNAPSHOT.length);
});

test('criterion 3: an address with the checkbox\'s value opens each tab with it on; unchecking takes the value out', async () => {
  const portals = await directory(`tab=portals&site=true&${ALL_ROWS}`);
  assert.equal(checkboxes(portals)[0]?.props.checked, true);
  assert.deepEqual(sorted(idsOf(portals)), sorted(EXPECTED.keys()));
  await setOnly(portals, false);
  assert.equal(address().has('site'), false);
  assert.equal(portalRows(portals).length, PORTALS.length);
  const servers = await directory('site=true');
  assert.equal(checkboxes(servers)[0]?.props.checked, true);
  assert.deepEqual(sorted(serverCards(servers).map((el) => String(el.props['data-server']))), sorted(EXPECTED_SERVERS));
  await setOnly(servers, false);
  assert.equal(address().has('site'), false);
});

test('criterion 3: the checkbox works with the other filters on both tabs, whichever is set first', async () => {
  const local = PORTALS.filter((p) => EXPECTED.has(p.id) && p.government_level === 'local').map((p) => p.id);
  assert.ok(local.length > 0 && local.length < EXPECTED.size, 'premise');
  const s = await directory(`tab=portals&govLevel=local&${ALL_ROWS}`);
  await setOnly(s, true);
  assert.deepEqual(sorted(idsOf(s)), sorted(local));
  assert.deepEqual([address().get('govLevel'), address().get('site')], ['local', 'true']);
  const search = s.elements().find((el) => el.type === 'input' && el.props.placeholder === 'Search portals...')!;
  await s.type(search, NYC);
  assert.deepEqual(idsOf(s), [NYC]);
  assert.deepEqual([address().get('q'), address().get('govLevel'), address().get('site')], [NYC, 'local', 'true']);

  const state = SNAPSHOT.filter((e) => EXPECTED_SERVERS.includes(e.id) && e.governmentLevel.includes('state')).map((e) => e.id);
  assert.ok(state.length > 0 && state.length < EXPECTED_SERVERS.length, 'premise');
  const servers = await directory('level=state');
  await setOnly(servers, true);
  assert.deepEqual(sorted(serverCards(servers).map((el) => String(el.props['data-server']))), sorted(state));
  assert.deepEqual([address().get('level'), address().get('site')], ['state', 'true']);
});

test('criterion 3: an instance that offers none of these sources shows no mark and no checkbox, and an address with its value filters nothing', async () => {
  for (const [search, rows, total] of [[`tab=portals&site=true&${ALL_ROWS}`, portalRows, PORTALS.length], ['site=true', serverCards, SNAPSHOT.length]] as const) {
    // Data Commons is offered with no address set, so the statement's ids are emptied for the servers tab.
    const s = await directory(search, { offered: false, props: { offeredSourceIds: [] } });
    assert.equal(rows(s).length, total, search);
    assert.equal(checkboxes(s).length, 0, search);
    assert.ok(!s.text().includes(BADGE) && !s.text().includes(LINK), search);
    assert.equal(s.buttons('Clear filters').length, 0, search);
  }
});

// --- Rider 3: the mark moves no row --------------------------------------------------------------------------------------

for (const sort of ['name', 'datasets', 'country', 'ownerType']) {
  test(`rider 3: sorted by ${sort}, the portals tab lists the same order with and without marks`, async () => {
    const withMarks = await directory(`tab=portals&sort=${sort}&${ALL_ROWS}`);
    assert.equal(markedIds(withMarks).length, EXPECTED.size, 'the marks');
    const order = idsOf(withMarks);
    const without = await directory(`tab=portals&sort=${sort}&${ALL_ROWS}`, { offered: false });
    assert.deepEqual(markedIds(without), []);
    assert.deepEqual(order, idsOf(without));
  });
}

// --- Rider 4: the three places the portals tab writes its address ----------------------------------------------------------

test('rider 4: with the checkbox on, setting a filter keeps it in the address', async () => {
  const s = await directory('tab=portals&site=true');
  await s.type(s.elements().find((el) => el.type === 'input' && el.props.placeholder === 'Search portals...')!, 'data');
  assert.deepEqual([address().get('q'), address().get('site')], ['data', 'true']);
});

test('rider 4: with the checkbox on, a page change keeps it in the address and stays among the marked rows', async () => {
  const s = await directory('tab=portals&site=true');
  const first = idsOf(s);
  await s.click(s.button('Next'));
  assert.deepEqual([address().get('page'), address().get('site')], ['2', 'true']);
  const second = idsOf(s);
  assert.equal(second.length, 25);
  assert.deepEqual([...first, ...second].filter((id) => !EXPECTED.has(id)), []);
  assert.deepEqual(second.filter((id) => first.includes(id)), []);
});

test('rider 4: with the checkbox on, a page-size change keeps it in the address', async () => {
  const s = await directory('tab=portals&site=true');
  await s.click(s.button('50'));
  assert.deepEqual([address().get('pageSize'), address().get('site')], ['50', 'true']);
  assert.equal(idsOf(s).length, 50);
});

// --- Criterion 4: the words, and what they leave as it is --------------------------------------------------------------------

/** The options of the filter whose trigger reads `trigger`, counts cut. */
async function optionsOf(s: Surface, trigger: string): Promise<string[]> {
  const find = () => s.elements().filter((el) => el.type === 'button' && el.props['aria-haspopup'] === 'menu' && textOf(el).replace(/[▾\s]+$/u, '') === trigger);
  assert.equal(find().length, 1, `filters reading "${trigger}": ${find().length}`);
  await s.click(find()[0]);
  const items = s.elements().filter((el) => el.props.role === 'menuitemradio').map((el) => textOf(el).replace(/\s*\([\d,]+\)$/, '').replace(/^✓\s*/, '').trim());
  await s.click(find()[0]);
  return items;
}
const DOMAINS = {
  'open-data-portals': 'Open data portals', 'census-demographics': 'Census and demographics', 'legislation-legal': 'Legislation and legal',
  'elections-campaign-finance': 'Elections and campaign finance', 'health-public-health': 'Health and public health', 'economic-financial': 'Economic and financial',
  'government-contracting': 'Government contracting', 'geospatial-gis': 'Geospatial and GIS', 'weather-environment': 'Weather and environment', education: 'Education',
  transportation: 'Transportation', 'international-government': 'International government', 'framework-multi-portal': 'Frameworks and multi-portal',
  'civic-adjacent': 'Civic-adjacent', 'federal-government': 'Federal government',
} as Record<string, string>;
const LEVELS = { local: 'Local', state: 'State', federal: 'Federal', international: 'International', global: 'Worldwide', multi: 'More than one level' };

test('criterion 4: the servers tab\'s filters read their ruled words', async () => {
  const { DOMAIN_LABELS, GOVERNMENT_LEVEL_LABELS } = await load('lib/mcp/directory-data.ts');
  assert.deepEqual({ ...DOMAIN_LABELS }, DOMAINS);
  assert.deepEqual({ ...GOVERNMENT_LEVEL_LABELS }, LEVELS);
  const s = await directory('');
  const domains = await optionsOf(s, 'All domains');
  assert.equal(domains[0], 'All domains');
  assert.deepEqual(sorted(domains.slice(1)), sorted(new Set(SNAPSHOT.flatMap((e) => e.categories).map((c) => DOMAINS[c]))));
  assert.deepEqual(await optionsOf(s, 'All levels'), ['All levels', ...Object.values(LEVELS)]);
  assert.deepEqual(await optionsOf(s, 'All transports'), ['All transports', 'stdio', 'HTTP', 'SSE']);
  assert.deepEqual(await optionsOf(s, 'All platforms'), ['All platforms', 'Socrata', 'CKAN', 'ArcGIS', 'Data Commons', 'Custom API']);
  assert.deepEqual(await optionsOf(s, 'Name A-Z'), ['Name A-Z', 'Recently added', 'Government level', 'Category']);
});

test('criterion 4: the portals tab\'s filters read their ruled words, each level with its count', async () => {
  const s = await directory('tab=portals');
  assert.deepEqual(await optionsOf(s, 'All platforms'), ['All platforms', 'Socrata', 'CKAN']);
  assert.equal((await optionsOf(s, 'All countries'))[0], 'All countries');
  assert.equal((await optionsOf(s, 'All owner types'))[0], 'All owner types');
  assert.deepEqual(sorted(await optionsOf(s, 'All levels')), sorted(['All levels', 'National', 'State or region', 'Local', 'International']));
  assert.deepEqual(await optionsOf(s, 'Name A-Z'), ['Name A-Z', 'Dataset count', 'Country A-Z', 'Owner type']);
  const federal = PORTALS.filter((p) => p.government_level === 'federal').length;
  const chosen = await directory('tab=portals&govLevel=federal');
  assert.equal(chosen.elements().filter((el) => el.type === 'button' && textOf(el).startsWith(`National (${federal})`)).length, 1, 'the chosen level\'s words and count');
});

test('criterion 4: the line under the portals tab\'s counts reads its ruled words', async () => {
  const text = (await directory('tab=portals')).text().replace(/\s+/g, ' ');
  assert.ok(text.includes('MCP compatibility: Socrata portals work with socrata-mcp-server · CKAN portals work with ckan-mcp-server (ondata)'), text.slice(0, 700));
});

test('criterion 4: each filter value in an address still selects the rows that carry it', async () => {
  for (const level of new Set(PORTALS.map((p) => p.government_level).filter(Boolean))) {
    const s = await directory(`tab=portals&govLevel=${level}&${ALL_ROWS}`);
    assert.deepEqual(sorted(idsOf(s)), sorted(PORTALS.filter((p) => p.government_level === level).map((p) => p.id)), `govLevel=${level}`);
  }
  for (const level of Object.keys(LEVELS)) {
    const s = await directory(`level=${level}`);
    assert.deepEqual(sorted(serverCards(s).map((el) => String(el.props['data-server']))), sorted(SNAPSHOT.filter((e) => e.governmentLevel.includes(level)).map((e) => e.id)), `level=${level}`);
  }
  for (const domain of new Set(SNAPSHOT.flatMap((e) => e.categories))) {
    const s = await directory(`domain=${domain}`);
    assert.deepEqual(sorted(serverCards(s).map((el) => String(el.props['data-server']))), sorted(SNAPSHOT.filter((e) => e.categories.includes(domain)).map((e) => e.id)), `domain=${domain}`);
  }
});

/** The text "Download CSV" hands the browser. */
async function csvOf(s: Surface): Promise<string> {
  const real = URL.createObjectURL;
  const blobs: Blob[] = [];
  URL.createObjectURL = ((blob: Blob) => { blobs.push(blob); return 'blob:fixture'; }) as typeof URL.createObjectURL;
  try { await s.click(s.button('Download CSV')); } finally { URL.createObjectURL = real; }
  assert.equal(blobs.length, 1);
  return blobs[0].text();
}

test('rider 2: the servers CSV carries the page\'s labels under the same headings', async () => {
  const servers = [{
    id: 'fixture', name: 'fixture', description: 'A fixture, quoted', repoUrl: 'https://github.com/fixture/fixture', transport: ['stdio', 'http'],
    categories: ['census-demographics', 'geospatial-gis', 'framework-multi-portal'], governmentLevel: ['global', 'multi', 'federal'], maintainer: 'fixture', status: 'active', dateAdded: '2026-01-01',
  }];
  assert.equal(await csvOf(await directory('', { props: { servers } })), [
    'Name,Description,URL,Transport,Categories,Government Level,Data Platform,Maintainer,Status,Verification,Jurisdiction,Tool Count,API Key Required,Data Sources,Notes',
    'fixture,"A fixture, quoted",https://github.com/fixture/fixture,stdio; http,Census and demographics; Geospatial and GIS; Frameworks and multi-portal,Worldwide; More than one level; Federal,,fixture,active,,,,,,',
  ].join('\n'));
});

test('criterion 4: the portal CSV carries the values, not the labels, and nothing of the mark', async () => {
  const portal = { url: `https://${NYC}`, platform: 'socrata', catalog_type: 'Open data portal', country: 'US', country_name: 'United States', owner_name: 'Fixture', api_endpoint: '', dataset_count: 7, status: 'active' };
  const portals = [
    { ...portal, id: NYC, name: 'A', government_level: 'federal', owner_type: 'Central government' },
    { ...portal, id: 'b.fixture.example', name: 'B', government_level: 'state', owner_type: 'Regional government' },
  ];
  assert.equal(await csvOf(await directory('tab=portals', { props: { portals } })), [
    'Name,ID,URL,Platform,Country,Owner,Owner Type,Government Level,Datasets,API Endpoint',
    `A,${NYC},https://${NYC},socrata,United States,Fixture,Central government,federal,7,`,
    `B,b.fixture.example,https://${NYC},socrata,United States,Fixture,Regional government,state,7,`,
  ].join('\n'));
});

// --- Criterion 2, below 640 px ---------------------------------------------------------------------------------------------------

test('criterion 2 (cards): a row is one markup at every width, and the narrow-screen rules hide only the table\'s head', () => {
  const css = fs.readFileSync(path.join(SRC, 'app', 'globals.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const hidden = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((m) => /\.portal-table|\.directory-row-action/.test(m[1]) && /display:\s*none|visibility:\s*hidden/.test(m[2])).map((m) => m[1].trim());
  assert.deepEqual(hidden, ['.portal-table thead']);
});
