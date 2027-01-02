// S4 W2c (npstorey/civic-ai-tools#335): the privacy page's "Each data source" as a class table (criterion B5; C5 = A),
// the page's other sentences W2 uses (S119 to S121), and the public dashboard link (7146454700 item 5; 7227321296 C3).
//
// B5 (red). The privacy page prints the class table: per class its count, where it runs, each holder's posture with
// its page and date; every source one step below; "not stated" and "not read" each defined on the page. The words are
// the taken forms (planning's W2 words list, byte for byte): S31 to S33 above the table, S34's four heads, S36's
// disclosures, S37 in a grouped source's own line, S38 after a group's holders when a member names another, and S39
// and S40 under the table as its key.
//
// WHAT IS DRIVEN. The real page (`page.tsx`) and the real facts module, mounted on the surface harness, under
// production's seven sources (one group of two, Socrata and NYC City Record, and five alone), and under the 200-source
// fixture through the statement's and the groups' test hooks (A14). The S38 case is the fixture with one Boston
// OpenContext pack given a log holder its group's line does not name, as the C5 card's pictures draw it.
//
// THE SHAPES THAT CAN FAIL. Each row's holders cell is compared with what that source's own line prints today (its
// holders between "Who holds its logs: " and ". How current"), so a cell that dropped a page or a date fails; a member
// whose holders differ from its group's must keep its own, so a builder that wrote S37 for every member fails.
//
// BLIND SPOT, stated. The harness has no layout: that each row is a stacked block with the four heads as labels at 390
// is read from the cells' `data-label` and the stylesheet's rule, not measured in a browser.
//
// RED AT THE BASE (7ef41d4): "Each data source" is one line per source, all in view; no table, no key; S119 is one
// item; S120 and S121 say "set to Ask first"; no dashboard link and no setting for it.
//
// Run with: npm test

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { h, mount, registerSurfaceHooks, SRC, type HostElement, type Surface } from '../../../components/sources/surface-test-harness.ts';
import { attr, readText, within } from '../../../components/ui/ui-test-helpers.ts';
import { beforeCheckbook190 } from '../../../lib/flows/checkbook-pin-test-helper.ts';
import { beforeTheErrorOutputLine } from '../../../lib/flows/error-output-line-test-helper.ts';
import type { FlowsStatement } from '../../../lib/flows/statement.ts';

registerSurfaceHooks({ 'next/script': 'export default function Script() { return null; }' });

const REPO = path.resolve(SRC, '..');
type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
// E8 (S6 B3): the subject is the source table's shape, written at seven rows with a statement pin; not the count.
(await import(pathToFileURL(path.join(SRC, 'lib', 'mcp', 'inventory-test-helpers.ts')).href)).admitTheEight();
const { default: PrivacyPage } = await import('@/app/(app)/privacy/page');
const facts = (await import(pathToFileURL(path.join(SRC, 'lib', 'privacy-facts.ts')).href)) as Mod;
const flows = (await import(pathToFileURL(path.join(SRC, 'lib', 'flows', 'statement.ts')).href)) as Mod;
const groups = (await import(pathToFileURL(path.join(SRC, 'lib', 'sources', 'reader-groups.ts')).href)) as Mod;
const { ENV_SPEC } = (await import(pathToFileURL(path.join(REPO, 'scripts', 'preflight-env.mjs')).href)) as { ENV_SPEC: { name: string }[] };
const fixture = JSON.parse(fs.readFileSync(path.join(SRC, 'lib', 'sources', 'fixtures', 'manifest-200.json'), 'utf8')) as { addresses: Record<string, string>; entries: Mod[] };

const CLEARED = [...ENV_SPEC.map((row) => row.name), 'http_proxy', 'https_proxy', 'no_proxy', 'ANALYTICS_DASHBOARD_URL'];

// Production's seven.
const SEVEN: Record<string, string> = {
  SOCRATA_MCP_URL: 'https://socrata.fixture.example',
  DATA_COMMONS_MCP_URL: 'https://dc.fixture.example/mcp',
  NYC_CHARTER_HOSTING: 'sandbox',
  NYC_CHECKBOOK_HOSTING: 'sandbox',
  NYS_LEGISLATION_HOSTING: 'sandbox',
  NYS_LEGISLATION_API_KEY: 'fixture-key',
  CKAN_MCP_URL: 'https://ckan.fixture.example/mcp',
  EXECUTOR_DRIVER: 'none',
};

// --- The taken forms ---------------------------------------------------------------------------------------------------

const S31 = 'Sources that share a server are listed as a group. A server is the connector this site reaches a source through. A group is the source the server belongs to, and the other sources reached through it. A source that shares no server is listed by itself.';
const S32 = "Each group's line gives how many sources it has, where it runs, who holds its logs and what they say they keep.";
const S33 = "Each source's own line gives what the source is, who publishes its server, and how current its data is. In a group, it is in the list under the group's line.";
const KEPT = "Where we read the holder's own page, the logs line gives that page and the date we read it.";
const S34 = ['Group or source', 'How many sources', 'Where it runs', 'Who holds its logs, and what each says it keeps'];
const S36 = { two: 'Each of the two sources', 157: 'Each of the 157 sources', alone: "This source's own line" };
const S37 = 'Who holds its logs: the same as its group.';
const S38 = 'Some sources in this group have another log holder. Each one\'s own line names it.';
const S39 = 'If a provider says nothing, we write "not stated."';
const S40 = 'If we have not read a recipient\'s page, we write "not read."';
// S119[1] moved by GR1-B part 2 (KEPT-FLAG = A, npstorey/civic-ai-tools#335): the item names the set-on-its-own flag.
const S119 = [
  "your consent to send questions onward: each source's state (enabled, disabled or not answered yet), whether you set it on its own, and the flows statement it refers to",
  'the dates you gave that consent and last changed it',
];
const S119_OLD = "your consent to send questions onward: each source's state (On, Ask first or Off), the flows statement it refers to, and the dates you gave it and last changed it";
const S120 = 'A question can stop to ask about a data source not answered yet.';
const S121 = 'A question may need a data source not answered yet. Then the site cannot stop to ask you, because it has no store to keep your answer in. The source is not used for that question. You can enable it in Data source settings for your next question.';
// Drafted by S4 W2c for the words check and the owner's gate: the dashboard link's sentence, in the shape
// typedstandards shipped ("Plausible's counts for this site are public", typedstandards `PrivacyStatement.tsx:73` at
// a59453c1), the service named from the configuration.
const DASHBOARD = "Plausible's counts for this site are public: anyone can see them at plausible.io/site.fixture.example.";
const DASHBOARD_URL = 'https://plausible.io/site.fixture.example';

// --- Driving -----------------------------------------------------------------------------------------------------------

function fixtureInputs(entries: Mod[] = fixture.entries): Mod {
  return {
    manifest: entries,
    variantInForce: (entry: Mod) => entry.hostings[0],
    addressFor: (id: string) => fixture.addresses[entries.find((e) => e.sourceId === id)?.base ?? id],
  };
}

beforeEach(() => {
  flows.setFlowsSourceInputsForTests(null);
  groups.setGroupManifestForTests(null);
});

async function page(config: Record<string, string>, hooks?: () => void): Promise<Surface> {
  const saved: Record<string, string | undefined> = {};
  for (const name of [...CLEARED, ...Object.keys(config)]) {
    saved[name] = process.env[name];
    delete process.env[name];
  }
  Object.assign(process.env, { RATE_LIMIT_SECRET: 'fixture' }, config);
  try {
    hooks?.();
    return await mount(h(PrivacyPage));
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

/**
 * Rendered text as a browser reads it: `readText` turns each tag into a space, so a link reads "( its statement ," and
 * "BetaNYC 's"; the space a tag left after an opening parenthesis or before punctuation is dropped, on both sides of a
 * comparison.
 */
const norm = (text: string): string => text.replace(/\(\s+/g, '(').replace(/\s+([,.;:)'])/g, '$1');

const statementEl = (s: Surface, id: string): HostElement | undefined => s.elements().find((el) => attr(el, 'data-statement') === id);
const sectionEl = (s: Surface, id: string): HostElement => {
  const found = s.elements().find((el) => el.type === 'section' && el.props.id === id);
  assert.ok(found, `premise: the page has a section "${id}"`);
  return found!;
};

interface Row { cells: string[]; summary: string; lines: Array<{ id: string; text: string }>; open: boolean; labels: Array<string | null> }

/** The table's heads and rows, as a reader reads them: each row's four cells, its disclosure's summary and lines. */
function tableOf(s: Surface): { heads: string[]; rows: Row[]; after: string[] } {
  const section = sectionEl(s, 'consent-4');
  const inner = within(section);
  const tables = inner.filter((el) => el.type === 'table');
  assert.equal(tables.length, 1, `"Each data source" has ${tables.length} table(s); it reads: ${readText(section).slice(0, 400)}`);
  const all = within(tables[0]);
  const heads = all.filter((el) => el.type === 'th' && attr(el, 'scope') === 'col').map(readText);
  const rows: Row[] = [];
  for (const tr of all.filter((el) => el.type === 'tr' && (attr(el, 'data-statement') ?? '').startsWith('source-table-row-'))) {
    const cells = within(tr).filter((el) => el.type === 'th' || el.type === 'td');
    rows.push({ cells: cells.map((c) => norm(readText(c))), labels: cells.map((c) => attr(c, 'data-label')), summary: '', lines: [], open: false });
  }
  const details = all.filter((el) => el.type === 'details');
  assert.equal(details.length, rows.length, 'premise: one disclosure under each row');
  details.forEach((d, i) => {
    const parts = within(d);
    rows[i].summary = readText(parts.find((el) => el.type === 'summary')!);
    rows[i].open = attr(d, 'open') !== null;
    rows[i].lines = parts.filter((el) => (attr(el, 'data-statement') ?? '').startsWith('source-row-')).map((el) => ({ id: attr(el, 'data-statement')!, text: norm(readText(el)) }));
  });
  const tableAt = inner.indexOf(tables[0]);
  const after = inner.slice(tableAt + 1 + all.length).filter((el) => attr(el, 'data-statement') !== null).map(readText);
  return { heads, rows, after };
}

/** What a source's own line prints today for its holders: between "Who holds its logs: " and ". How current". */
function holdersOf(lineText: string): string {
  const from = lineText.indexOf('Who holds its logs: ');
  const to = lineText.lastIndexOf('. How current its data is: ');
  assert.ok(from >= 0 && to > from, `premise: a source's line names its holders: ${lineText}`);
  return lineText.slice(from + 'Who holds its logs: '.length, to);
}

/** A source's line as `sourceRow` builds it, read as text. */
function rowText(source: Mod | undefined): string {
  assert.ok(source, 'premise: the source is configured');
  return norm((facts.sourceRow(source).parts as Array<string | { text?: string; code?: string }>).map((p) => (typeof p === 'string' ? p : p.text ?? p.code ?? '')).join(''));
}

// --- B5: the class table at production's seven ---------------------------------------------------------------------------

test('B5 (seven): "Each data source" opens with S31 to S33 and the kept sentence', async () => {
  const s = await page(SEVEN);
  const lead = statementEl(s, 'consent-4');
  assert.ok(lead, 'premise: the section\'s sentences render');
  assert.equal(readText(lead!), [S31, S32, S33, KEPT].join(' '));
  s.unmount();
});

test('B5 (seven): the table has S34\'s four heads, one row for the group of two and one for each source alone, each with its count, where it runs and its holders', async () => {
  const s = await page(SEVEN);
  const statement = withEnv(SEVEN, () => flows.buildFlowsStatementFor(null));
  const byId = new Map((statement.sources as Mod[]).map((src) => [src.sourceId as string, src]));
  const { heads, rows } = tableOf(s);
  assert.deepEqual(heads, S34);
  const expected = [
    ['Sources reached through Socrata', 'two', 'socrata.fixture.example', holdersOf(rowText(byId.get('socrata')))],
    ['Data Commons', 'one', 'dc.fixture.example', holdersOf(rowText(byId.get('data-commons')))],
    ['NYC Charter, Laws and Rules', 'one', "this site's sandbox", holdersOf(rowText(byId.get('nyc-charter')))],
    ['NYC Checkbook', 'one', "this site's sandbox", holdersOf(rowText(byId.get('nyc-checkbook')))],
    ['NYS Open Legislation', 'one', "this site's sandbox", holdersOf(rowText(byId.get('nys-legislation')))],
    ['CKAN', 'one', 'ckan.fixture.example', holdersOf(rowText(byId.get('ckan-server')))],
  ];
  assert.deepEqual(rows.map((r) => r.cells), expected);
  assert.ok(rows[5].cells[3].includes(': not read'), `premise: CKAN's second holder reads "not read": ${rows[5].cells[3]}`);
  for (const row of rows) assert.deepEqual(row.labels, S34, 'each cell carries its head as its label, for the stacked rows at 390');
  s.unmount();
});

test('B5 (seven): under each row a closed disclosure opens its sources\' own lines: S36[1] for the group, each member\'s line with S37; S36[3] for a source alone, its line as today', async () => {
  const s = await page(SEVEN);
  const statement = withEnv(SEVEN, () => flows.buildFlowsStatementFor(null));
  const byId = new Map((statement.sources as Mod[]).map((src) => [src.sourceId as string, src]));
  const { rows } = tableOf(s);
  assert.ok(rows.every((r) => !r.open), 'a disclosure renders open');
  assert.equal(rows[0].summary, S36.two);
  assert.deepEqual(rows[0].lines.map((l) => l.id), ['source-row-socrata', 'source-row-nyc-record']);
  for (const line of rows[0].lines) {
    const today = rowText(byId.get(line.id.slice('source-row-'.length)));
    assert.equal(line.text, today.replace(`Who holds its logs: ${holdersOf(today)}. `, `${S37} `), `${line.id} does not read its line with S37 in place of its holders`);
  }
  for (const row of rows.slice(1)) {
    assert.equal(row.summary, S36.alone);
    assert.equal(row.lines.length, 1, 'a source alone has one line');
    assert.equal(row.lines[0].text, rowText(byId.get(row.lines[0].id.slice('source-row-'.length))), `${row.lines[0].id} does not read as today`);
    assert.ok(!row.lines[0].text.includes(S37), 'a source alone reads "the same as its group"');
  }
  s.unmount();
});

test('B5 (seven): under the table, S39 then S40 define "not stated" and "not read"', async () => {
  const s = await page(SEVEN);
  const { after } = tableOf(s);
  assert.equal(after[0], `${S39} ${S40}`, `the table's key: ${JSON.stringify(after)}`);
  s.unmount();
});

test('B5: at 390 each row is a stacked block with the four heads as labels (the stylesheet\'s rule)', () => {
  const css = fs.readFileSync(path.join(SRC, 'app', 'globals.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const media = [...css.matchAll(/@media[^{]*max-width:\s*(\d+)px[^{]*\{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g)].filter((m) => m[2].includes('.privacy-source-table'));
  assert.ok(media.length > 0, 'no media rule stacks the privacy page\'s source table');
  assert.ok(Number(media[0][1]) >= 390, 'the stacking rule does not apply at 390');
  assert.match(media[0][2], /\.privacy-source-table[^{]*\btd\b[^{]*\{[^}]*display:\s*block/, 'the cells are not stacked');
  assert.match(media[0][2], /::before\s*\{[^}]*content:\s*attr\(data-label\)/, 'the heads are not shown as labels');
});

// --- B5 at the 200-source fixture, and S38 --------------------------------------------------------------------------------

function withEnv<T>(config: Record<string, string>, run: () => T): T {
  const saved: Record<string, string | undefined> = {};
  for (const name of [...CLEARED, ...Object.keys(config)]) {
    saved[name] = process.env[name];
    delete process.env[name];
  }
  Object.assign(process.env, { RATE_LIMIT_SECRET: 'fixture' }, config);
  try {
    return run();
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

test('B5 (200): the Socrata group\'s row counts 157, and its disclosure is S36[2]', async () => {
  const s = await page({ EXECUTOR_DRIVER: 'none' }, () => {
    flows.setFlowsSourceInputsForTests(fixtureInputs());
    groups.setGroupManifestForTests(fixture.entries);
  });
  const { rows } = tableOf(s);
  const socrata = rows.find((r) => r.cells[0] === 'Sources reached through Socrata');
  assert.ok(socrata, `premise: the Socrata group has a row: ${rows.slice(0, 5).map((r) => r.cells[0]).join(' | ')}`);
  assert.equal(socrata!.cells[1], '157');
  assert.equal(socrata!.summary, S36[157]);
  assert.equal(socrata!.lines.length, 157);
  assert.ok(!rows.some((r) => r.cells[3].includes(S38)), 'S38 shows where no member names another holder');
  s.unmount();
});

test('B5 (200), S38: a member that names a holder its group\'s line does not keeps its own holders, and the group\'s row says so', async () => {
  const entries = structuredClone(fixture.entries) as Mod[];
  const boston = entries.filter((e) => e.base === 'boston-opencontext');
  assert.ok(boston.length > 1, 'premise: the fixture has Boston OpenContext packs');
  const pack = boston[0];
  pack.hostings[0].logging = [...pack.hostings[0].logging, { holder: 'A fixture portal operator', keeps: 'not-stated', statedBy: 'manifest' }];
  const s = await page({ EXECUTOR_DRIVER: 'none' }, () => {
    flows.setFlowsSourceInputsForTests(fixtureInputs(entries));
    groups.setGroupManifestForTests(entries);
  });
  const { rows } = tableOf(s);
  const group = rows.find((r) => r.cells[0] === 'Sources reached through Boston OpenContext');
  assert.ok(group, 'premise: the Boston OpenContext group has a row');
  assert.ok(group!.cells[3].endsWith(` ${S38}`), `the group's holders do not end with S38: ${group!.cells[3]}`);
  assert.ok(!group!.cells[3].includes('A fixture portal operator'), 'the group\'s line names the member\'s own holder');
  const own = group!.lines.find((l) => l.id === `source-row-${pack.sourceId}`);
  assert.ok(own && own.text.includes('A fixture portal operator: not stated') && !own.text.includes(S37), `the member does not print its own holders: ${own?.text}`);
  const others = group!.lines.filter((l) => l.id !== `source-row-${pack.sourceId}`);
  assert.ok(others.length > 0 && others.every((l) => l.text.includes(S37)), 'the other members do not read S37');
  s.unmount();
});

// --- S119 to S121 ----------------------------------------------------------------------------------------------------------

test('S119: with a database, "What the site keeps" lists the consent as two items, S119[1] and S119[2]', async () => {
  const s = await page({ ...SEVEN, DATABASE_URL: 'fixture', GITHUB_CLIENT_ID: 'fixture', GITHUB_CLIENT_SECRET: 'fixture' });
  const kept = statementEl(s, 'also-kept');
  assert.ok(kept, 'premise: the list renders with a database');
  const items = within(kept!).filter((el) => el.type === 'li').map(readText);
  assert.deepEqual(items.slice(-2), S119, `the consent items: ${JSON.stringify(items)}`);
  assert.ok(!items.includes(S119_OLD), 'the old item remains');
  s.unmount();
});

// GR1-B part 2 (KEPT-FLAG = A): the kept item is not part of what a reader agrees to. The flows statement a consent
// refers to, as `GET /api/flows` serves it through its handler under the S119 test's configuration, is pinned to its
// bytes' SHA-256 and its version at af529df, so the item's move asks no reader again. Re-pinned at S6 B1 (router 0.12.0
// to 0.13.1): the bytes move by Socrata's and City Record's freshness lines alone (0.13.1 with the two lines set back
// reproduces `0c2808ee…`); the version, which no freshness line enters, does not move. Re-pinned again at S6 B1 (the
// inventory file loaded): every row gains the file's `place`, and City Record's its `base`, and nothing else moves:
// with those two fields taken out the bytes are `ecf78fb3…`, the value pinned at the router bump. Neither field enters
// the version. Re-pinned by npstorey/civic-ai-tools#379: the bytes move by the basis line on NYS Open Legislation's
// error output alone; with that line read back they are `1806b476…`, the value pinned before. No basis enters a version.
// Re-pinned by #927 (NYC Checkbook's package 1.6.3 to 1.9.0): the bytes move by that source's row alone; with the row
// read back they are `ebff6d27…`, the value pinned before. The base version does not move.
const FLOWS_AT_AF529DF = {
  sha256: 'c9a334f8ee3629bb1bf8644893fffddc39e5d95b671ee59f6f98a81b2a0716d6',
  version: '50af798f119d07dd67c24953305634e56c6abcfa26ae44c7f59e19bac4599aa8',
};
const FLOWS_BEFORE_CHECKBOOK_1_9_0_SHA256 = 'ebff6d279f114d075af1c0021f48b883a6901d675b9eb1fcc8fcc4affa58d349';
const FLOWS_BEFORE_THE_ERROR_OUTPUT_LINE_SHA256 = '1806b476affeb2fcfaac60ec582154f0602c076f065f7b98898df2c62ccbfebf';
const FLOWS_WITHOUT_PLACE_AND_BASE_SHA256 = 'ecf78fb32af6b0d3bb85e7e58eae0440e5df2d98fb2dfdf50f4046f5bc8f9312';

test('GR1-B part 2, KEPT-FLAG (pin): GET /api/flows serves the flows statement af529df served, byte for byte and at the same version', async () => {
  const config: Record<string, string> = { ...SEVEN, DATABASE_URL: 'fixture', GITHUB_CLIENT_ID: 'fixture', GITHUB_CLIENT_SECRET: 'fixture', RATE_LIMIT_SECRET: 'fixture' };
  const saved: Record<string, string | undefined> = {};
  for (const name of [...CLEARED, ...Object.keys(config)]) {
    saved[name] = process.env[name];
    delete process.env[name];
  }
  Object.assign(process.env, config);
  let body: string;
  try {
    const { GET } = (await import('@/app/api/flows/route')) as Mod;
    const response = (await GET()) as Response;
    assert.equal(response.status, 200, 'premise: the handler answered');
    body = await response.text();
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
  const statement = JSON.parse(body) as { version?: unknown; sources: Mod[] };
  const sha256 = crypto.createHash('sha256').update(body).digest('hex');
  assert.deepEqual({ sha256, version: statement.version }, FLOWS_AT_AF529DF, 'the flows statement moved');
  const { serializeFlowsStatement } = (await import('@/lib/flows/statement')) as Mod;
  const at163: Mod = beforeCheckbook190(statement as unknown as FlowsStatement);
  assert.equal(crypto.createHash('sha256').update(serializeFlowsStatement(at163)).digest('hex'), FLOWS_BEFORE_CHECKBOOK_1_9_0_SHA256, 'more than NYC Checkbook\'s row moved');
  const before = beforeTheErrorOutputLine(at163 as unknown as typeof statement);
  assert.equal(crypto.createHash('sha256').update(serializeFlowsStatement(before)).digest('hex'), FLOWS_BEFORE_THE_ERROR_OUTPUT_LINE_SHA256, 'more than the error-output line moved');
  const without = serializeFlowsStatement({ ...before, sources: before.sources.map(({ place: _place, base: _base, ...rest }) => rest) }); // eslint-disable-line @typescript-eslint/no-unused-vars
  assert.equal(crypto.createHash('sha256').update(without).digest('hex'), FLOWS_WITHOUT_PLACE_AND_BASE_SHA256, 'more than the place and the base moved');
});

test('S120: on a site that pauses with the store, the pause store\'s statement opens with S120', async () => {
  const s = await page({ ...SEVEN, SOURCE_ROUTING: 'in-loop', KV_REST_API_URL: 'https://kv.example.test', KV_REST_API_TOKEN: 'fixture' });
  const store = statementEl(s, 'recipient-pause-store');
  assert.ok(store, 'premise: the pause store\'s statement renders');
  assert.ok(readText(store!).startsWith(`${S120} `), readText(store!));
  s.unmount();
});

test('S121: on a site that routes in the loop with no store, the pause\'s memory statement is S121', async () => {
  const s = await page({ ...SEVEN, SOURCE_ROUTING: 'in-loop' });
  const memory = statementEl(s, 'recipient-pause-memory');
  assert.ok(memory, 'premise: the pause memory\'s statement renders');
  assert.equal(readText(memory!), S121);
  s.unmount();
});

// --- The public dashboard link ---------------------------------------------------------------------------------------------

const PLAUSIBLE = { NEXT_PUBLIC_ANALYTICS_SERVICE: 'plausible', NEXT_PUBLIC_ANALYTICS_ID: 'pa-fixture' };

test('the dashboard setting is declared: ANALYTICS_DASHBOARD_URL is an ENV_SPEC variable', () => {
  assert.ok(ENV_SPEC.some((row) => row.name === 'ANALYTICS_DASHBOARD_URL'), 'ENV_SPEC does not declare ANALYTICS_DASHBOARD_URL');
});

test('the dashboard link: shown when analytics is on and the setting is set, after the analytics statement', async () => {
  const s = await page({ ...SEVEN, ...PLAUSIBLE, ANALYTICS_DASHBOARD_URL: DASHBOARD_URL });
  const link = statementEl(s, 'recipient-analytics-dashboard');
  assert.ok(link, `no dashboard statement: ${s.elements().map((el) => attr(el, 'data-statement')).filter(Boolean).join(' ')}`);
  assert.equal(norm(readText(link!)), DASHBOARD);
  const anchors = within(link!).filter((el) => el.type === 'a');
  assert.deepEqual(anchors.map((a) => a.props.href), [DASHBOARD_URL]);
  const ids = s.elements().map((el) => attr(el, 'data-statement')).filter((id): id is string => id !== null);
  assert.equal(ids.indexOf('recipient-analytics-dashboard'), ids.indexOf('recipient-analytics-plausible') + 1, 'the link does not follow the analytics statement');
  s.unmount();
});

for (const [name, config] of [
  ['analytics off, the setting set', { ...SEVEN, ANALYTICS_DASHBOARD_URL: DASHBOARD_URL }],
  ['analytics on, the setting unset', { ...SEVEN, ...PLAUSIBLE }],
  ['analytics on, the setting not an https address', { ...SEVEN, ...PLAUSIBLE, ANALYTICS_DASHBOARD_URL: 'javascript:alert(1)' }],
] as Array<[string, Record<string, string>]>) {
  test(`the dashboard link: hidden with ${name}`, async () => {
    const s = await page(config);
    assert.ok(statementEl(s, 'basis'), 'premise: the page rendered');
    assert.equal(statementEl(s, 'recipient-analytics-dashboard'), undefined, `${name}: the dashboard link shows`);
    assert.ok(!s.text().includes('counts for this site are public'), `${name}: the dashboard sentence shows`);
    s.unmount();
  });
}

// S4 W2 final words round (OA-1379, G19 A): the possessive takes an apostrophe alone after a name ending in "s". On a
// Google Analytics site the dashboard sentence (G13) reads "Google Analytics'", where "Plausible's" (above) keeps "'s".
test('G19 A: the dashboard sentence on a Google Analytics site reads "Google Analytics\' counts"', async () => {
  const url = 'https://analytics.fixture.example/site';
  const s = await page({ ...SEVEN, NEXT_PUBLIC_ANALYTICS_SERVICE: 'google-analytics', NEXT_PUBLIC_ANALYTICS_ID: 'G-FIXTURE', ANALYTICS_DASHBOARD_URL: url });
  const link = statementEl(s, 'recipient-analytics-dashboard');
  assert.ok(link, 'premise: the dashboard statement renders');
  assert.equal(norm(readText(link!)), "Google Analytics' counts for this site are public: anyone can see them at analytics.fixture.example/site.");
  s.unmount();
});

// S4 W2 final words round (OA-1379, G14 C): on a site that can ask (in-loop routing and the decision store set), "How
// consent works" says what the first Allow enables, right after the Allow paragraph (`ALLOW_EFFECT`) and before X2b, with
// the names of the sources in `FIRST_ALLOW_ENABLES` this site configures. WHAT MAKES IT ABLE TO FAIL: the sentence is
// read in place between its two neighbours, in its two-source and both one-source forms, and its absence is read on a
// site that can ask but configures neither source and on two that cannot ask (no store; routing all-sources).
const CAN_ASK = { SOURCE_ROUTING: 'in-loop', KV_REST_API_URL: 'https://kv.fixture.example', KV_REST_API_TOKEN: 'fixture' };
const BEFORE_G14 = "Don't allow: nothing is sent. You are asked again when you send a question.";
const AFTER_G14 = 'You can enable or disable each data source in Data source settings at any time.';
const G14 = {
  two: 'On this site, your first Allow also enables two data sources, Socrata and CKAN.',
  socrata: 'On this site, your first Allow also enables one data source, Socrata.',
  ckan: 'On this site, your first Allow also enables one data source, CKAN.',
};
const without = (config: Record<string, string>, ...names: string[]): Record<string, string> =>
  Object.fromEntries(Object.entries(config).filter(([name]) => !names.includes(name)));

for (const [form, config] of [
  ['two', { ...SEVEN, ...CAN_ASK }],
  ['socrata', { ...without(SEVEN, 'CKAN_MCP_URL'), ...CAN_ASK }],
  ['ckan', { ...without(SEVEN, 'SOCRATA_MCP_URL'), ...CAN_ASK }],
] as Array<[keyof typeof G14, Record<string, string>]>) {
  test(`G14 C (${form}): on a site that can ask, "How consent works" says what the first Allow enables, after the Allow paragraph`, async () => {
    const s = await page(config);
    const how = statementEl(s, 'consent-1');
    assert.ok(how, 'premise: "How consent works" renders');
    const text = readText(how!);
    assert.ok(text.includes(`${BEFORE_G14} ${G14[form]} ${AFTER_G14}`), `the first-Allow sentence is not between the Allow paragraph and X2b: ${text}`);
    assert.equal(text.split('your first Allow').length - 1, 1, 'the sentence appears more than once');
    s.unmount();
  });
}

for (const [name, config] of [
  ['can ask, neither source configured', { ...without(SEVEN, 'SOCRATA_MCP_URL', 'CKAN_MCP_URL'), ...CAN_ASK }],
  ['cannot ask: no store', { ...SEVEN, SOURCE_ROUTING: 'in-loop' }],
  ['cannot ask: routing all-sources', { ...SEVEN, KV_REST_API_URL: CAN_ASK.KV_REST_API_URL, KV_REST_API_TOKEN: CAN_ASK.KV_REST_API_TOKEN }],
] as Array<[string, Record<string, string>]>) {
  test(`G14 C: no first-Allow sentence where ${name}`, async () => {
    const s = await page(config);
    const how = statementEl(s, 'consent-1');
    assert.ok(how, 'premise: "How consent works" renders');
    const text = readText(how!);
    assert.ok(text.includes(`${BEFORE_G14} ${AFTER_G14}`), `${name}: the Allow paragraph is not followed by X2b: ${text}`);
    assert.ok(!text.includes('your first Allow'), `${name}: the first-Allow sentence shows`);
    s.unmount();
  });
}
