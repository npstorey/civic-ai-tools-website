// UX-2 P6 + P10 (#729), criterion 12 (contract p6p10.md v5.2; P10-11, item 14): the sources sentence reads N and the
// names from the instance's statement, never typed. S6 B3, F12 (npstorey/civic-ai-tools#346; contract r2 §4, R2 = B):
// above twelve sources the sentence is B3-L33; at twelve or fewer, today's.
//
// THE RULE AT TWELVE OR FEWER. "This site answers from <N> data sources: <names>." with the names in the statement's
// order, each its reader name (`readerSourceName`), joined "A, B and C"; at N = 1, "This site answers from 1 data
// source: <name>." There is no N = 0 form (D-15): the statement always lists one source or more.
//
// THE RULE ABOVE TWELVE (B3-L33, ruled verbatim at the hundred): "This site can answer from 99 data sources. Of these,
// 93 are reached through Socrata. The others are Data Commons; Boston OpenContext; NYC Charter, Laws and Rules; NYC
// Checkbook; NYS Open Legislation; and CKAN. Data source settings lists all 99." The counts, the server and the names are
// read from the statement as `readerBlocks` groups it; with CKAN_MCP_URL unset it reads 98 and drops CKAN.
//
// WHAT IS DRIVEN. `sourcesSentence` over the statement `buildFlowsStatement()` builds: at the eight (the inventory's
// test hook admitting the eight, under production's environment: six sources), and at the hundred (the file as the app
// loads it) with every source configured, CKAN set and unset; and over slices of the hundred's statement at twelve and
// thirteen, the boundary.
//
// WHAT MAKES IT ABLE TO FAIL. A typed "six" reads red on the two-source fixture; a fixed name list reads red on either
// fixture; the singular form is driven at N = 1. Both hundred forms are pinned byte for byte from the ruled line, so a
// typed count, a missed CKAN or a comma join fails; the twelve slice must keep today's form and the thirteen slice must
// not.
//
// RED at the head before F12: at the hundred `sourcesSentence` returns today's sentence naming every source (3,095
// characters, measured in this item's red run).
//
// BLIND SPOTS, stated. When a static page reads the statement (build time, for `/project` and `/learn`) is the gate
// record's, not this test's.
//
// Run with: npm test

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFlowsStatement } from './statement.ts';
import { readerSourceName } from '../sources/source-name.ts';
import { sourcesSentence } from './sources-sentence.ts';
import { admitTheEight, admitTheFile } from '../mcp/inventory-test-helpers.ts';

after(() => admitTheFile());

for (const name of ['DATA_COMMONS_MCP_URL', 'BOSTON_OPENCONTEXT_MCP_URL', 'CKAN_MCP_URL']) delete process.env[name];
process.env.SOCRATA_MCP_URL = 'https://socrata.fixture.example';
process.env.NYC_CHARTER_HOSTING = 'sandbox';
process.env.NYC_CHECKBOOK_HOSTING = 'sandbox';
process.env.NYS_LEGISLATION_HOSTING = 'sandbox';
// The legislation source is configured only with its key; a fixture value, never a key.
process.env.NYS_LEGISLATION_API_KEY = 'fixture';

// --- At the eight: today's sentence, unchanged ------------------------------------------------------------------------

admitTheEight();
const statement = await buildFlowsStatement();
admitTheFile();
const names = (sources: typeof statement.sources) => sources.map((s) => readerSourceName(s));

test('premise, at the eight: production\'s six sources, in production\'s order', () => {
  assert.deepEqual(statement.sources.map((s) => s.sourceId), ['socrata', 'data-commons', 'nyc-charter', 'nyc-checkbook', 'nyc-record', 'nys-legislation']);
});

test('criterion 12, at the eight: with production\'s six, the sentence reads "6" and the six names in the statement\'s order', () => {
  const n = names(statement.sources);
  assert.equal(sourcesSentence(statement.sources), `This site answers from 6 data sources: ${n.slice(0, -1).join(', ')} and ${n[5]}.`);
});

test('criterion 12: with a two-source fixture, the sentence reads "2" and the two names', () => {
  const two = statement.sources.slice(0, 2);
  const n = names(two);
  assert.equal(sourcesSentence(two), `This site answers from 2 data sources: ${n[0]} and ${n[1]}.`);
});

test('criterion 12: with one source, the singular form', () => {
  const one = statement.sources.slice(0, 1);
  assert.equal(sourcesSentence(one), `This site answers from 1 data source: ${names(one)[0]}.`);
});

// --- At the hundred: B3-L33 ---------------------------------------------------------------------------------------------

process.env.BOSTON_OPENCONTEXT_MCP_URL = 'https://boston.fixture.example/mcp';
process.env.CKAN_MCP_URL = 'https://ckan.fixture.example/mcp';
const hundred = await buildFlowsStatement();
delete process.env.CKAN_MCP_URL;
const hundredNoCkan = await buildFlowsStatement();

const B3_L33 =
  'This site can answer from 99 data sources. Of these, 93 are reached through Socrata. The others are Data Commons; '
  + 'Boston OpenContext; NYC Charter, Laws and Rules; NYC Checkbook; NYS Open Legislation; and CKAN. Data source settings '
  + 'lists all 99.';
const B3_L33_NO_CKAN =
  'This site can answer from 98 data sources. Of these, 93 are reached through Socrata. The others are Data Commons; '
  + 'Boston OpenContext; NYC Charter, Laws and Rules; NYC Checkbook; and NYS Open Legislation. Data source settings '
  + 'lists all 98.';

test('premise, at the hundred: 99 sources with CKAN set, 98 without', () => {
  assert.equal(hundred.sources.length, 99);
  assert.equal(hundredNoCkan.sources.length, 98);
});

test('F12 (R2 = B): at the hundred, CKAN set, the sentence is B3-L33 byte for byte', () => {
  const got = sourcesSentence(hundred.sources);
  assert.equal(got, B3_L33, `${got.length} characters: ${got.slice(0, 160)}`);
});

test('F12 (R2 = B): at the hundred, CKAN unset (production), B3-L33 reads 98 and drops CKAN', () => {
  assert.equal(sourcesSentence(hundredNoCkan.sources), B3_L33_NO_CKAN);
});

test('F12: the boundary. Twelve sources keep today\'s sentence; thirteen take B3-L33\'s form', () => {
  const twelve = hundred.sources.slice(0, 12);
  const n = names(twelve);
  assert.equal(sourcesSentence(twelve), `This site answers from 12 data sources: ${n.slice(0, -1).join(', ')} and ${n[11]}.`);
  const thirteen = sourcesSentence(hundred.sources.slice(0, 13));
  assert.ok(thirteen.startsWith('This site can answer from 13 data sources. '), thirteen.slice(0, 160));
  assert.ok(thirteen.endsWith(' Data source settings lists all 13.'), thirteen.slice(-160));
});

// --- B3-L33 by its number of others (B3's cold read item 3a; the seat's 7871234922) -------------------------------------
//
// With exactly one other, the sentence reads "The other is {name}."; two or more keep "The others are …" as ruled. Driven
// on statements built under two self-hosted configurations: Socrata alone set (Data Commons is configured by default, so
// one other), and Socrata with Boston OpenContext (two). The hundred's 98- and 99-source forms are pinned above, unchanged.

for (const name of ['NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'NYS_LEGISLATION_API_KEY', 'BOSTON_OPENCONTEXT_MCP_URL', 'CKAN_MCP_URL']) delete process.env[name];
const socrataAlone = await buildFlowsStatement();
process.env.BOSTON_OPENCONTEXT_MCP_URL = 'https://boston.fixture.example/mcp';
const socrataAndBoston = await buildFlowsStatement();

test('B3-L33 (red): Socrata alone set leaves one other, and the sentence reads "The other is Data Commons."', () => {
  assert.deepEqual(socrataAlone.sources.filter((s) => s.sourceId === 'socrata' || !('base' in s && s.base)).map((s) => s.sourceId), ['socrata', 'data-commons'], 'premise: Socrata and Data Commons, and the packs over Socrata');
  assert.equal(
    sourcesSentence(socrataAlone.sources),
    `This site can answer from ${socrataAlone.sources.length} data sources. Of these, 93 are reached through Socrata. The other is Data Commons. Data source settings lists all ${socrataAlone.sources.length}.`,
  );
});

test('B3-L33: Socrata and Boston OpenContext leave two others, and the sentence keeps "The others are …" as ruled', () => {
  assert.equal(socrataAndBoston.sources.length, socrataAlone.sources.length + 1, 'premise: one more source');
  assert.equal(
    sourcesSentence(socrataAndBoston.sources),
    `This site can answer from ${socrataAndBoston.sources.length} data sources. Of these, 93 are reached through Socrata. The others are Data Commons; and Boston OpenContext. Data source settings lists all ${socrataAndBoston.sources.length}.`,
  );
});
