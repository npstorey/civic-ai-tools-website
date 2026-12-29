// npstorey/civic-ai-tools#379: the U.S. Census source's words, as each surface prints them.
//
// WHAT IS DRIVEN. The real components on the surface harness, over the inventory file as the site loads it, with every
// optional source set up: the source's row (`SourceRow.tsx`, the one Settings and the picker print), the pause card
// (`ConsentStep.tsx`), the privacy page (`page.tsx`) and the footer's line (`CensusNotice.tsx`). The privacy page and
// the footer are also rendered with Census not set up.
//
// WHAT IS PINNED, byte for byte:
//   - the description line, upper-cased first on the row and the card, as stored after "U.S. Census: " on the privacy page;
//   - the Bureau's notice, right after the reach sentence on the same three, and in the footer; on no other source, and
//     nowhere where Census is not set up;
//   - the sentence that says where the key travels, on the privacy page. Every other hosted source keeps its own;
//   - the Bureau's logging statement once, where the statement has it three times, one per host;
//   - the freshness and the traces of Census's three hosted statements.
//
// THE SHAPES THAT CAN FAIL. The statement is read first: it must hold the Bureau's line three times, or "once" would
// say nothing. Every other source is read too: none has two equal lines, so joining moves none of them. NYS Open
// Legislation takes a key as well, so a sentence changed for every keyed source fails here.
//
// RED AT 99c8d3ab: no description line and no notice, the Bureau's line three times, a privacy page with no key
// sentence, an empty freshness and a trace that reads `env:undefined`, and no footer component.
//
// BLIND SPOTS. Node, not a browser: no layout and no colour is measured. That the root layout mounts the footer's line
// is read from its source; the built pages are read apart from this file.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ComponentType } from 'react';
import { CONSENT_SURFACE_STUBS, SRC, h, installFetch, mount, registerSurfaceHooks, type HostElement, type Surface } from './surface-test-harness.ts';
import { attr, readText } from '../ui/ui-test-helpers.ts';

registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS, 'next/script': 'export default function Script() { return null; }' });

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Json = Record<string, unknown>;
interface Line extends Json { holder: string }
interface Source extends Json { sourceId: string; displayName: string; recipients: Array<{ host?: string; keptBy: Line[] }> }
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const REPO = path.resolve(SRC, '..');

const { ENV_SPEC } = (await import(pathToFileURL(path.join(REPO, 'scripts', 'preflight-env.mjs')).href)) as { ENV_SPEC: { name: string }[] };
for (const name of [...ENV_SPEC.map((row) => row.name), 'http_proxy', 'https_proxy', 'no_proxy']) delete process.env[name];
/** Every other optional source set up, so each one's words are read beside Census's. Nothing is called. */
Object.assign(process.env, {
  RATE_LIMIT_SECRET: 'fixture',
  SOCRATA_MCP_URL: 'https://socrata.fixture.example',
  BOSTON_OPENCONTEXT_MCP_URL: 'https://boston.fixture.example/mcp',
  CKAN_MCP_URL: 'https://ckan.fixture.example/mcp',
  NYC_CHARTER_HOSTING: 'sandbox',
  NYC_CHECKBOOK_HOSTING: 'sandbox',
  NYS_LEGISLATION_HOSTING: 'sandbox',
  NYS_LEGISLATION_API_KEY: 'fixture',
});

function setUpCensus(yes: boolean): void {
  if (yes) Object.assign(process.env, { CENSUS_HOSTING: 'sandbox', CENSUS_API_KEY: 'fixture' });
  else {
    delete process.env.CENSUS_HOSTING;
    delete process.env.CENSUS_API_KEY;
  }
}

const { buildFlowsStatementFor } = await load('lib/flows/statement.ts');
const SourceRow = (await load('components/sources/SourceRow.tsx')).default as ComponentType<Json>;
const ConsentStep = (await load('components/answer-view/ConsentStep.tsx')).default as ComponentType<Json>;
const PrivacyPage = (await load('app/(app)/privacy/page.tsx')).default as ComponentType;
const flowsRoute = await load('app/api/flows/route.ts');

const CENSUS = 'us-census';
const WHAT = "statistics from the U.S. Census Bureau: population, income, poverty, housing, education, commuting, health insurance coverage and business counts, for the nation, states, counties, cities, census tracts and other areas. For city populations, it has the 2000, 2010 and 2020 Census counts and American Community Survey estimates. It does not have the Census Bureau's yearly population estimates for cities, such as those for the years since 2020.";
const WHAT_PRINTED = `S${WHAT.slice(1)}`;
const NOTICE = 'This product uses the Census Bureau Data API but is not endorsed or certified by the Census Bureau.';
const KEY = 'This site gives it an access key, which its software sends in the web address of its requests to api.census.gov for figures and for the values a filter can take. Its other requests do not carry the key.';
const NYS_KEY = 'This site gives it an access key, which its software sends in the web address of every request it makes to legislation.nysenate.gov.';
const REACH = "This site reaches it through an MCP server, a connector that cyanheads publishes, running at this site's sandbox.";
const BUREAU_LINE = "U.S. Census Bureau says it keeps facts about each request (how long: the logs may be kept indefinitely. The policy covers the Bureau's web sites and does not mention its API) (its statement, read 2026-12-28)";
const BUREAU_SAYS = 'U.S. Census Bureau says it keeps';
const FRESHNESS = "Live: each data query calls the Census Bureau's Data API; the server may reuse a dataset's list of variables, geographies or codes for up to 24 hours. A figure changes only when the Bureau publishes a release, and each belongs to a dataset and a vintage.";

const count = (text: string, part: string): number => text.split(part).length - 1;

setUpCensus(true);
const STATEMENT = buildFlowsStatementFor(null) as { sources: Source[] };
const CENSUS_SOURCE = STATEMENT.sources.find((s) => s.sourceId === CENSUS) as Source;
const OTHERS = STATEMENT.sources.filter((s) => s.sourceId !== CENSUS);
const holdersOf = (source: Source): Line[] => source.recipients.flatMap((r) => r.keptBy);

async function textOfRow(source: Source): Promise<string> {
  const control = { sourceId: source.sourceId, name: source.displayName, state: 'ask-first', since: undefined, inForce: false, writing: false, setState: async () => true, confirmed: null, setConfirmed: () => {} };
  const row = await mount(h(SourceRow, { source, control, consent: { routing: 'in-loop', store: true, pauses: {} } }));
  const text = row.text();
  row.unmount();
  return text;
}

const ORIGIN = 'https://site.fixture.example';
async function textOfCard(source: Source): Promise<string> {
  installFetch(ORIGIN, {
    '/api/sources/consent/decision': () => new Response(JSON.stringify({ routing: 'in-loop' }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    '/api/flows': () => flowsRoute.GET(),
  });
  const pause = { key: 'census-words-fixture-key-0000000', source, outbound: [], links: { privacy: '/privacy', deploymentGuideOmitted: 'fixture' }, expiresAt: new Date(Date.now() + 60_000).toISOString(), holds: true };
  const card = await mount(h(ConsentStep, { pause }));
  const text = card.text();
  card.unmount();
  return text;
}

interface Read { id: string; trace: string; text: string }
async function privacyStatements(): Promise<Read[]> {
  const page: Surface = await mount(h(PrivacyPage));
  const read = page.elements().flatMap((el: HostElement): Read[] => {
    const id = attr(el, 'data-statement');
    return id === null ? [] : [{ id, trace: attr(el, 'data-trace') ?? '', text: readText(el) }];
  });
  page.unmount();
  return read;
}
const privacyOn = await privacyStatements();
setUpCensus(false);
const privacyOff = await privacyStatements();
setUpCensus(true);
const statementIn = (read: readonly Read[], id: string): Read => {
  const found = read.filter((s) => s.id === id);
  assert.equal(found.length, 1, `the privacy page's statement ${id}: ${found.length}`);
  return found[0];
};

test('premise: with Census set up the statement has its row, with the Bureau\'s line once for each of three hosts', () => {
  assert.ok(CENSUS_SOURCE, 'the statement has no us-census row');
  assert.deepEqual(CENSUS_SOURCE.recipients.map((r) => r.host), [undefined, 'api.census.gov', 'geocoding.geo.census.gov', 'tigerweb.geo.census.gov']);
  assert.deepEqual(holdersOf(CENSUS_SOURCE).map((k) => k.holder), ['Vercel', 'U.S. Census Bureau', 'U.S. Census Bureau', 'U.S. Census Bureau']);
  assert.ok(OTHERS.length > 90, `the other sources: ${OTHERS.length}`);
});

test('the description line is the ruled text, on the row, the pause card and the privacy page', async () => {
  const { SOURCE_DESCRIPTIONS } = await load('lib/sources/copy.ts');
  assert.equal(SOURCE_DESCRIPTIONS[CENSUS]?.what, WHAT);
  assert.ok((await textOfRow(CENSUS_SOURCE)).includes(WHAT_PRINTED), 'the row');
  assert.ok((await textOfCard(CENSUS_SOURCE)).includes(WHAT_PRINTED), 'the pause card');
  const row = statementIn(privacyOn, `source-row-${CENSUS}`).text;
  assert.ok(row.startsWith(`U.S. Census: ${WHAT} ${REACH}`), `the privacy page: ${row}`);
});

test('the Bureau\'s notice follows the reach sentence on the row, the pause card and the privacy page', async () => {
  for (const [where, text] of [
    ['the row', await textOfRow(CENSUS_SOURCE)],
    ['the pause card', await textOfCard(CENSUS_SOURCE)],
    ['the privacy page', statementIn(privacyOn, `source-row-${CENSUS}`).text],
  ] as const) {
    assert.ok(text.includes(`${REACH} ${NOTICE}`), `${where}: ${text}`);
    assert.equal(count(text, NOTICE), 1, where);
  }
  assert.match(statementIn(privacyOn, `source-row-${CENSUS}`).trace, /const:src\/lib\/sources\/copy\.ts#CENSUS_NOTICE/);
});

test('no other source prints the notice, and with Census not set up the privacy page prints nothing of Census', async () => {
  const shown = OTHERS.filter((s) => !['socrata', 'ckan-server', 'nys-legislation', 'data-commons'].includes(s.sourceId)).slice(0, 3);
  for (const source of [...OTHERS.filter((s) => ['socrata', 'ckan-server', 'nys-legislation', 'data-commons'].includes(s.sourceId)), ...shown]) {
    assert.ok(!(await textOfRow(source)).includes(NOTICE), `${source.sourceId}'s row`);
    assert.ok(!(await textOfCard(source)).includes(NOTICE), `${source.sourceId}'s card`);
  }
  assert.deepEqual(privacyOn.filter((s) => s.text.includes(NOTICE)).map((s) => s.id), [`source-row-${CENSUS}`]);
  assert.deepEqual(privacyOff.filter((s) => /census/i.test(`${s.id} ${s.trace}`) || s.text.includes('Census Bureau')).map((s) => s.id), []);
});

test('the privacy page says where the key travels in the ruled words, with the freshness and the switch that sets the source up', () => {
  const lifecycle = statementIn(privacyOn, `recipient-hosted-${CENSUS}`);
  assert.equal(lifecycle.text, `The data source U.S. Census runs in a Vercel Sandbox this site starts, running version 0.9.2 of its publisher's software. ${KEY} How current its data is: ${FRESHNESS}`);
  for (const id of [`recipient-hosted-${CENSUS}`, `recipient-hosted-exchange-${CENSUS}`, `held-sandbox-platform-${CENSUS}`, `source-row-${CENSUS}`, `source-table-row-${CENSUS}`]) {
    const { trace } = statementIn(privacyOn, id);
    assert.ok(trace.split(' ').includes('env:CENSUS_HOSTING'), `${id} does not trace its switch: ${trace}`);
  }
  assert.deepEqual(privacyOn.filter((s) => s.trace.includes('undefined')).map((s) => s.id), []);
});

test('every other hosted source keeps its own statement: NYS Open Legislation\'s key sentence, and none for a source without a key', () => {
  assert.ok(statementIn(privacyOn, 'recipient-hosted-nys-legislation').text.includes(`software. ${NYS_KEY} How current`));
  assert.ok(!statementIn(privacyOn, 'recipient-hosted-nyc-checkbook').text.includes('access key'));
  // Every statement but the ones about Census, and the one that counts the sources a first Allow enables, is the same
  // whether or not Census is set up.
  const ofCensus = /us-census/;
  assert.deepEqual(privacyOn.filter((s) => !ofCensus.test(s.id)), privacyOff, 'setting Census up moved another statement');
});

test('the Bureau\'s logging statement prints once on the row, the pause card and the privacy page', async () => {
  const row = await textOfRow(CENSUS_SOURCE);
  // The readers put a space where one element's text meets another's: "( its statement ,".
  const plain = (text: string): string => text.replaceAll('( ', '(').replaceAll(' ,', ',');
  assert.ok(plain(row).includes(BUREAU_LINE), `the row: ${row}`);
  const privacyRow = plain(statementIn(privacyOn, `source-row-${CENSUS}`).text);
  assert.ok(privacyRow.includes(`; ${BUREAU_LINE}. How current its data is: ${FRESHNESS}`), `the privacy page: ${privacyRow}`);
  for (const [where, text] of [
    ['the row', row],
    ['the pause card', await textOfCard(CENSUS_SOURCE)],
    ['the privacy page\'s row', privacyRow],
    ['the privacy page\'s table', statementIn(privacyOn, `source-table-row-${CENSUS}`).text],
  ] as const) assert.equal(count(text, BUREAU_SAYS), 1, `${where}: ${text}`);
});

test('joining takes out only a line equal to an earlier one in every field, and no other source has one', async () => {
  const { joinedKeptBy } = await load('lib/sources/source-name.ts');
  assert.equal(typeof joinedKeptBy, 'function', 'source-name.ts exports no joinedKeptBy');
  for (const source of OTHERS) assert.deepEqual(joinedKeptBy(holdersOf(source)), holdersOf(source), `${source.sourceId}'s lines moved`);
  assert.deepEqual(joinedKeptBy(holdersOf(CENSUS_SOURCE)).map((k: Line) => k.holder), ['Vercel', 'U.S. Census Bureau']);
  const line = { holder: 'A holder', keeps: 'metadata', statementUrl: 'https://holder.fixture.example', readOn: '2026-01-01' };
  const others = [{ ...line, holder: 'Another' }, { ...line, keeps: 'content' }, { ...line, readOn: '2026-01-02' }, { ...line, retention: 'a week' }];
  assert.deepEqual(joinedKeptBy([line, ...others, { ...line }]), [line, ...others], 'a line that differs in one field was joined');
});

test('the footer\'s line is the notice where Census is set up, 13px in the secondary text colour, and nothing where it is not', async () => {
  assert.ok(fs.existsSync(path.join(SRC, 'components', 'CensusNotice.tsx')), 'no footer component');
  const Notice = (await load('components/CensusNotice.tsx')).default as ComponentType;
  const on = await mount(h(Notice));
  const [p] = on.elements();
  assert.equal(p.type, 'p');
  assert.equal(on.text(), NOTICE);
  const style = p.props.style as Record<string, unknown>;
  assert.deepEqual([style.fontSize, style.color, style.opacity], ['13px', 'var(--text-secondary)', undefined]);
  on.unmount();
  // The switch without the key is not set up, as everywhere else the source is read.
  for (const env of [{}, { CENSUS_HOSTING: 'sandbox' }, { CENSUS_API_KEY: 'fixture' }]) {
    setUpCensus(false);
    Object.assign(process.env, env);
    const off = await mount(h(Notice));
    assert.equal(off.elements().length, 0, `with ${Object.keys(env).join(', ') || 'neither'} set, the footer prints: ${off.text()}`);
    off.unmount();
  }
  setUpCensus(true);
});

test('with an inventory that fails its check the footer\'s line renders nothing, set up or not, and the failure stays typed', async () => {
  const { setInventoryForTests, loadedInventory, inventoryUnavailableError } = await load('lib/mcp/inventory.ts');
  const Notice = (await load('components/CensusNotice.tsx')).default as ComponentType;
  const { document } = loadedInventory();
  // One display name changed: the document still builds, and its hash is not the tag's.
  const changed = { ...document, entries: document.entries.map((entry: Json, i: number) => (i === 0 ? { ...entry, displayName: `${entry.displayName}x` } : entry)) };
  setInventoryForTests({ document: changed });
  try {
    assert.throws(() => loadedInventory(), { name: 'InventoryIntegrityError' }, 'premise: the changed document loaded');
    const printed: string[] = [];
    for (const yes of [true, false]) {
      setUpCensus(yes);
      const footer = await mount(h(Notice));
      if (footer.elements().length > 0) printed.push(`Census ${yes ? 'set up' : 'not set up'}: ${footer.text()}`);
      footer.unmount();
    }
    assert.deepEqual(printed, []);
    assert.equal(inventoryUnavailableError()?.name, 'InventoryIntegrityError');
  } finally {
    setInventoryForTests(null);
    setUpCensus(true);
  }
  const after = await mount(h(Notice));
  assert.equal(after.text(), NOTICE, 'with the file\'s own inventory back, the line is back');
  after.unmount();
});

test('the root layout mounts the line once, inside the footer of every page', () => {
  const layout = fs.readFileSync(path.join(SRC, 'app', 'layout.tsx'), 'utf8');
  const footer = layout.slice(layout.indexOf('<footer '), layout.indexOf('</footer>'));
  assert.ok(footer.length > 0, 'premise: the layout has a footer');
  assert.equal(count(layout, '<CensusNotice />'), 1);
  assert.equal(count(footer, '<CensusNotice />'), 1);
});

test('on a site that can ask, the privacy page counts and names the sources a first Allow enables: one, two and three', async () => {
  const canAsk = { SOURCE_ROUTING: 'in-loop', KV_REST_API_URL: 'https://kv.fixture.example', KV_REST_API_TOKEN: 'fixture' };
  const addresses = { SOCRATA_MCP_URL: process.env.SOCRATA_MCP_URL, CKAN_MCP_URL: process.env.CKAN_MCP_URL };
  Object.assign(process.env, canAsk);
  try {
    for (const [removed, sentence] of [
      [[], 'On this site, your first Allow also enables three data sources, Socrata, CKAN and U.S. Census.'],
      [['CKAN_MCP_URL'], 'On this site, your first Allow also enables two data sources, Socrata and U.S. Census.'],
      [['SOCRATA_MCP_URL'], 'On this site, your first Allow also enables two data sources, CKAN and U.S. Census.'],
      [['SOCRATA_MCP_URL', 'CKAN_MCP_URL'], 'On this site, your first Allow also enables one data source, U.S. Census.'],
    ] as Array<[string[], string]>) {
      for (const name of removed) delete process.env[name];
      const { text } = statementIn(await privacyStatements(), 'consent-1');
      assert.ok(text.includes(sentence), `without ${removed.join(', ') || 'none'}: ${text}`);
      assert.equal(count(text, 'your first Allow'), 1);
      Object.assign(process.env, addresses);
    }
  } finally {
    Object.assign(process.env, addresses);
    for (const name of Object.keys(canAsk)) delete process.env[name];
  }
});
