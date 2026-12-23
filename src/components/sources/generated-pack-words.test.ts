// S6 B1-1 (npstorey/civic-ai-tools#346; card 2 = B): a Socrata pack the router's code does not name, loaded from the
// inventory file and admitted by the seam, shows in the served statement, in Settings and in the picker, with words
// built from its own entry.
//
// THE FIXTURE. The inventory file the app keeps (`src/lib/mcp/inventory/civic-inventory.2026-12-20.1.json`, unchanged,
// so its hash check passes), with the seam widened by one id, `data-cityofchicago-org`: a Socrata pack of the file whose
// id no line of the router's code names, and that the words table (`SOURCE_DESCRIPTIONS`) has no entry for. Set through
// the loader's test hook (`setInventoryForTests`), which no app module calls. Every source is configured, so the pack's
// base, Socrata, has an address.
//
// ITS WORDS, as the contract writes them:
//   - card 2 = B's what-line, from its first place name and its portal's domain:
//     "Chicago open data, from data.cityofchicago.org.";
//   - the reach sentence with the Socrata source's publisher, linked as Socrata's row links it, then where it runs;
//   - no City Record examples sentence;
//   - no "not stated";
//   - its name as the file writes it, "Chicago Open Data", and its freshness line as the file writes it.
//
// WHERE IT SHOWS. The served statement (`/api/flows`, the real route), the Settings row (`SourceRow.tsx`, the real
// component, which is also the picker's set-up row), and the picker: its entries from the server route
// (`/api/sources/picker`, the real route), its rows (`pickerRows`) for the word "chicago", set up and not set up.
//
// RED at the base: no path loads a file (the app's sources are the router's code list of eight), and the words table
// is pinned to the manifest: a source without an entry reads with no what-line and "not stated". Every test below
// fails at an assertion there. Modules the build adds are imported through a path held in a variable, so this file
// type-checks at the base.
//
// BLIND SPOTS, stated. Node, not a browser: no layout. The picker panel's own mount (its consent hook, its focus) is
// driven in `src/components/composer/picks/picker-surfaces.test.ts`; here its rows function is called with what the
// panel passes it.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ComponentType } from 'react';
import { CONSENT_SURFACE_STUBS, SRC, h, mount, registerSurfaceHooks, type Surface } from './surface-test-harness.ts';

registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS });

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const loadIfPresent = async (rel: string): Promise<Mod | null> => {
  const at = pathToFileURL(path.join(SRC, rel)).href;
  return ((await import(at).catch(() => null)) as Mod | null);
};
const REPO = path.resolve(SRC, '..');

const { ENV_SPEC } = (await import(pathToFileURL(path.join(REPO, 'scripts', 'preflight-env.mjs')).href)) as { ENV_SPEC: { name: string }[] };
for (const name of [...ENV_SPEC.map((row) => row.name), 'http_proxy', 'https_proxy', 'no_proxy']) delete process.env[name];
const SOCRATA_HOST = 'socrata.fixture.example';
Object.assign(process.env, {
  RATE_LIMIT_SECRET: 'fixture',
  SOCRATA_MCP_URL: `https://${SOCRATA_HOST}/mcp`,
  BOSTON_OPENCONTEXT_MCP_URL: 'https://boston.fixture.example/mcp',
  CKAN_MCP_URL: 'https://ckan.fixture.example/mcp',
  NYC_CHARTER_HOSTING: 'sandbox',
  NYC_CHECKBOOK_HOSTING: 'sandbox',
  NYS_LEGISLATION_HOSTING: 'sandbox',
  NYS_LEGISLATION_API_KEY: 'fixture',
  EXECUTOR_DRIVER: 'vercel-sandbox',
});

const inventory = await load('lib/mcp/inventory.ts');
const { CIVIC_MANIFEST } = await import('@typedstandards/civic-typed-router');
const { buildFlowsStatementFor } = await load('lib/flows/statement.ts');
const { sourceRowLines, readerSourceName } = await load('lib/sources/source-name.ts');
const { SOURCE_DESCRIPTIONS, REACH_SENTENCE, NYC_RECORD_EXAMPLES_SENTENCE } = await load('lib/sources/copy.ts');
const SourceRow = (await load('components/sources/SourceRow.tsx')).default as ComponentType<Json>;
const { pickerRows } = await load('components/composer/picks/PickerPanel.tsx');
const flowsRoute = await load('app/api/flows/route.ts');
const PICKER_ROUTE = 'app/api/sources/picker/route.ts';
const pickerRoute = await loadIfPresent(PICKER_ROUTE);

const FILE = path.join(SRC, 'lib', 'mcp', 'inventory', 'civic-inventory.2026-12-20.1.json');
const DOCUMENT = JSON.parse(fs.readFileSync(FILE, 'utf8')) as { entries: Json[] };
const PACK_ID = 'data-cityofchicago-org';
const FILE_ENTRY = DOCUMENT.entries.find((entry) => entry.sourceId === PACK_ID)!;

inventory.setInventoryForTests({ document: DOCUMENT, admit: [...CIVIC_MANIFEST.map((entry) => entry.sourceId), PACK_ID] });

// --- The words, written before the run ------------------------------------------------------------------------------

const NAME = 'Chicago Open Data';
const WHAT = 'Chicago open data, from data.cityofchicago.org.';
const REACH = `${REACH_SENTENCE.throughSocrata}${SOURCE_DESCRIPTIONS.socrata.publisher}${REACH_SENTENCE.after}${SOCRATA_HOST}${REACH_SENTENCE.end}`;
const FRESHNESS = 'Live: queries reach data.cityofchicago.org when they are made (a row fetched by its ID may be reused for up to five minutes); each dataset updates on its publisher\'s schedule.';
const EXAMPLES = NYC_RECORD_EXAMPLES_SENTENCE.before.trim();

const flat = (segments: Array<string | { text: string }>): string => segments.map((s) => (typeof s === 'string' ? s : s.text)).join('');

function control(sourceId: string, name: string): Json {
  return { sourceId, name, state: 'ask-first', since: undefined, inForce: false, writing: false, setState: async () => true, confirmed: null, setConfirmed: () => {} };
}
async function rowOf(source: Json): Promise<Surface> {
  return mount(h(SourceRow, { source, control: control(source.sourceId, readerSourceName(source)), consent: { routing: 'in-loop', store: true, pauses: {} } }));
}
function statement(): { sources: Json[] } {
  return buildFlowsStatementFor(null) as { sources: Json[] };
}
async function served(): Promise<Json> {
  assert.ok(pickerRoute, `${PICKER_ROUTE} is absent: the picker's entries are not served`);
  const response = (await pickerRoute!.GET()) as Response;
  assert.equal(response.status, 200);
  return (await response.json()) as Json;
}

test('B1-1 premise: the pack is the file\'s, a Socrata pack with a place and a portal, and neither the router\'s code nor the words table names it', () => {
  assert.equal(FILE_ENTRY.displayName, NAME);
  assert.equal(FILE_ENTRY.freshness, FRESHNESS);
  assert.equal(FILE_ENTRY.base, 'socrata-mcp-server@https://github.com/npstorey/socrata-mcp-server');
  assert.deepEqual(FILE_ENTRY.place.names[0], 'Chicago');
  assert.equal(FILE_ENTRY.place.portalDomain, 'data.cityofchicago.org');
  assert.equal(CIVIC_MANIFEST.some((entry) => entry.sourceId === PACK_ID), false);
  assert.equal(Object.hasOwn(SOURCE_DESCRIPTIONS, PACK_ID), false);
});

test('B1-1: the served statement lists the pack, with its name, freshness and place as the file writes them, and its base', async () => {
  const response = (await flowsRoute.GET()) as Response;
  const body = (await response.json()) as { sources: Json[] };
  const row = body.sources.find((source) => source.sourceId === PACK_ID);
  assert.ok(row, `the served statement lists no ${PACK_ID}: ${body.sources.map((s) => s.sourceId).join(', ')}`);
  assert.equal(row!.displayName, NAME);
  assert.equal(row!.freshness, FRESHNESS);
  assert.deepEqual(row!.place, FILE_ENTRY.place);
  assert.equal(row!.base, 'socrata');
  assert.equal(row!.host, SOCRATA_HOST, 'the pack runs at its base\'s address');
  assert.equal(row!.publisher, 'not stated', 'premise: the file states no publisher for the pack; the words take its base\'s');
});

test('B1-1: card 2 = B\'s words for the pack: the what-line from its place, the reach sentence with Socrata\'s publisher, no examples sentence, no "not stated"', () => {
  const row = statement().sources.find((source) => source.sourceId === PACK_ID);
  assert.ok(row, `the statement lists no ${PACK_ID}`);
  const lines = sourceRowLines(row);
  assert.equal(lines.what, WHAT);
  assert.equal(flat(lines.reach), REACH);
  assert.deepEqual(lines.reach[1], { link: SOURCE_DESCRIPTIONS.socrata.link, text: SOURCE_DESCRIPTIONS.socrata.publisher });
  assert.ok(!flat(lines.reach).includes(EXAMPLES), 'the pack\'s row carries City Record\'s examples sentence');
  assert.ok(!`${lines.what} ${flat(lines.reach)}`.includes('not stated'), 'the pack\'s words say "not stated"');
});

test('B1-1: the words come from the row\'s served fields alone: a row with a place and a base, and no table entry, reads card 2 = B', () => {
  const row: Json = {
    sourceId: PACK_ID,
    displayName: NAME,
    publisher: 'not stated',
    variant: { variant: 'remote', kind: 'remote', runsAt: 'other' },
    host: SOCRATA_HOST,
    place: FILE_ENTRY.place,
    base: 'socrata',
  };
  const lines = sourceRowLines(row);
  assert.equal(lines.what, WHAT);
  assert.equal(flat(lines.reach), REACH);
  // Decoy: without a place there are no words to build a what-line from, and the publisher is the statement's.
  assert.equal(sourceRowLines({ ...row, place: undefined }).what, null);
});

test('B1-1 decoy: the words of the eight are the table\'s, unmoved: City Record keeps its examples sentence, Socrata its own what-line', () => {
  const rows = statement().sources;
  const record = rows.find((source) => source.sourceId === 'nyc-record')!;
  assert.equal(sourceRowLines(record).what, SOURCE_DESCRIPTIONS['nyc-record'].what);
  assert.ok(flat(sourceRowLines(record).reach).includes(EXAMPLES));
  const socrata = rows.find((source) => source.sourceId === 'socrata')!;
  assert.equal(sourceRowLines(socrata).what, SOURCE_DESCRIPTIONS.socrata.what);
});

test('B1-1: the Settings row (also the picker\'s set-up row) renders the pack\'s name, its what-line and its reach sentence, with no "not stated"', async () => {
  const row = statement().sources.find((source) => source.sourceId === PACK_ID);
  assert.ok(row, `the statement lists no ${PACK_ID}`);
  const text = (await rowOf(row!)).text();
  assert.ok(text.includes(NAME), text);
  assert.ok(text.includes(WHAT), text);
  assert.ok(text.includes(REACH), text);
  assert.ok(text.includes(FRESHNESS), text);
  assert.ok(!text.includes(EXAMPLES), 'the row prints City Record\'s examples sentence');
  // Card 2's "no pack prints 'not stated'" is about the pack's words: no unstated publisher. The log holders' lines
  // ("Who holds its logs") are the hosting's postures, which the pack shares with its base and with City Record, whose
  // row prints the same holder line; they are not the pack's words.
  assert.ok(!text.includes(REACH_SENTENCE.unstated.trim()), `the row's reach sentence says the publisher is not stated: ${text}`);
  const unstatedHolders = (t: string) => t.match(/[^:;.]+: not stated/g) ?? [];
  const record = statement().sources.find((source) => source.sourceId === 'nyc-record')!;
  const recordText = (await rowOf(record)).text();
  assert.deepEqual(unstatedHolders(text), unstatedHolders(recordText), `the pack's row says "not stated" where City Record's does not: ${text}`);
  assert.equal(text.split('not stated').length - 1, unstatedHolders(text).length, `the row says "not stated" outside a log holder's line: ${text}`);
});

test('B1-1: the picker\'s entries are served from the seam\'s output, the pack among them with its words\' fields', async () => {
  const body = await served();
  const ids = (body.entries as Json[]).map((entry) => entry.sourceId);
  assert.deepEqual(ids, [...CIVIC_MANIFEST.map((entry) => entry.sourceId), PACK_ID]);
  const entry = (body.entries as Json[]).find((e) => e.sourceId === PACK_ID)!;
  assert.equal(entry.displayName, NAME);
  assert.deepEqual(entry.place, FILE_ENTRY.place);
  assert.equal(entry.base, 'socrata');
  assert.ok((body.searchable as string[]).includes(PACK_ID), 'the pack is not searchable');
});

test('B1-1: the picker finds the pack for "chicago": set up, as the Settings row; not set up, with its what-line', async () => {
  const body = await served();
  const full = statement() as Json;
  const setUp = pickerRows('chicago', full, body) as { rows: Json[]; searched: boolean };
  assert.equal(setUp.searched, true);
  const hit = setUp.rows.find((row) => row.sourceId === PACK_ID);
  assert.ok(hit, `the picker found no ${PACK_ID} for "chicago": ${JSON.stringify(setUp.rows.map((r) => r.sourceId))}`);
  assert.equal(hit!.kind, 'set-up');
  assert.equal(hit!.name, NAME);
  // Not set up: the statement without the pack's row, as on a site that has not configured it.
  const without = { ...full, sources: full.sources.filter((source: Json) => source.sourceId !== PACK_ID) };
  const notSetUp = (pickerRows('chicago', without, body) as { rows: Json[] }).rows.find((row) => row.sourceId === PACK_ID);
  assert.deepEqual(notSetUp, { kind: 'not-set-up', sourceId: PACK_ID, name: NAME, what: WHAT });
});
