// S6 B3, F13 (R3 = B; npstorey/civic-ai-tools#346; contract r2 §4): `/privacy`'s Socrata-group disclosure.
//
// THE CRITERION. Under the group's row in "Each data source" (`sourceTable`, `privacy-facts.ts`), the disclosure shows
// B3-L31 once, then each generated pack as B3-L32 (91 lines at the hundred). The Socrata source and NYC City Record keep
// their full lines; other groups are unchanged.
//
// B3-L31, ruled: "Of the 93 sources in this group, 91 are open data portals. This site reaches each one through the
// Socrata source's MCP server, a connector that npstorey publishes. Who holds their logs is in this group's row. Their
// data is live: each of the AI's searches reaches the portal when it runs. A row fetched by its ID may be reused for up
// to five minutes. Each dataset updates on its own schedule." ("npstorey" read from `SOURCE_DESCRIPTIONS.socrata`.)
// B3-L32, ruled by example: "HealthData.gov (U.S. Department of Health and Human Services): United States open data,
// from healthdata.gov." 91 lines, 7,607 characters joined by newlines.
//
// WHAT IS DRIVEN. `sourceTable` over `buildFlowsStatementFor`, at the hundred (the file as the app loads it, the Socrata
// address set) and at the eight (the inventory's test hook).
//
// WHAT MAKES IT ABLE TO FAIL. The full pack lines `sourceRow` writes are measured (41,972 characters joined, the
// contract's red) and none may sit in the disclosure; B3-L31 and the first B3-L32 line are pinned byte for byte, the
// B3-L32 lines by count and joined length; the two full lines are compared with `sourceRow`'s own output; at the eight
// the group's disclosure must equal today's two full lines, with no B3-L31.
//
// RED at the head before F13: the disclosure holds 93 full lines, 91 of them the packs'.
//
// Run with: npm test

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFlowsStatementFor } from './flows/statement.ts';
import { buildPrivacySections, sourceRow, sourceTable } from './privacy-facts.ts';
import { readerBlocks } from './sources/reader-groups.ts';
import { SOURCE_DESCRIPTIONS } from './sources/copy.ts';
import { admitTheEight, admitTheFile } from './mcp/inventory-test-helpers.ts';

after(() => admitTheFile());

for (const name of ['DATA_COMMONS_MCP_URL', 'BOSTON_OPENCONTEXT_MCP_URL', 'CKAN_MCP_URL']) delete process.env[name];
// The contract's measures were taken at a Socrata address of this length (23 characters).
process.env.SOCRATA_MCP_URL = 'https://socrata.fixture.example';
process.env.RATE_LIMIT_SECRET = 'fixture';

type Line = { id: string; parts: Array<string | { link: string; text: string }> };
const text = (line: Line) => line.parts.map((p) => (typeof p === 'string' ? p : p.text)).join('');

const B3_L31 =
  "Of the 93 sources in this group, 91 are open data portals. This site reaches each one through the Socrata source's "
  + 'MCP server, a connector that npstorey publishes. Who holds their logs is in this group\'s row. Their data is live: '
  + "each of the AI's searches reaches the portal when it runs. A row fetched by its ID may be reused for up to five "
  + 'minutes. Each dataset updates on its own schedule.';
const FIRST_B3_L32 = 'HealthData.gov (U.S. Department of Health and Human Services): United States open data, from healthdata.gov.';

const statement = buildFlowsStatementFor(null);
const group = readerBlocks(statement.sources).find((b) => b.kind === 'group' && b.classId === 'socrata');
const members = group && group.kind === 'group' ? group.members : [];
const isGenerated = (sourceId: string) => !Object.prototype.hasOwnProperty.call(SOURCE_DESCRIPTIONS, sourceId);
const packs = members.filter((m) => isGenerated(m.sourceId) && m.base === 'socrata');
const disclosure = (): Line[] => sourceTable(statement).rows.find((r) => r.row.id === 'source-table-row-socrata')!.lines as Line[];

test('premise, at the hundred: the Socrata group holds 93 sources, 91 of them generated packs, each sharing the group\'s holders', () => {
  assert.equal(members.length, 93);
  assert.equal(packs.length, 91);
  assert.deepEqual(members.filter((m) => !isGenerated(m.sourceId)).map((m) => m.sourceId), ['socrata', 'nyc-record']);
  for (const pack of packs) {
    assert.ok(text(sourceRow(pack, { sameAsGroup: true }) as Line).includes('the same as its group'), pack.sourceId);
  }
});

test('F13 red measure: the 91 full pack lines sourceRow writes are 41,972 characters joined, and the disclosure holds none of them', () => {
  const full = packs.map((p) => text(sourceRow(p, { sameAsGroup: true }) as Line));
  assert.equal(full.join('\n').length, 41972);
  const shown = new Set(disclosure().map(text));
  const held = full.filter((line) => shown.has(line));
  assert.equal(held.length, 0, `${held.length} full pack lines in the disclosure`);
});

test('F13 (R3 = B): the disclosure is the two full lines, B3-L31 once, then 91 B3-L32 lines', () => {
  const lines = disclosure();
  const socrata = members.find((m) => m.sourceId === 'socrata')!;
  const record = members.find((m) => m.sourceId === 'nyc-record')!;
  const serverHolders = JSON.stringify(socrata.recipients.flatMap((r) => r.keptBy));
  const same = (m: typeof socrata) => JSON.stringify(m.recipients.flatMap((r) => r.keptBy)) === serverHolders;
  assert.equal(lines.length, 2 + 1 + 91, `${lines.length} lines`);
  assert.equal(text(lines[0]), text(sourceRow(socrata, { sameAsGroup: same(socrata) }) as Line), 'the Socrata source\'s full line');
  assert.equal(text(lines[1]), text(sourceRow(record, { sameAsGroup: same(record) }) as Line), 'NYC City Record\'s full line');
  assert.equal(text(lines[2]), B3_L31);
  assert.equal(lines.filter((l) => text(l) === B3_L31).length, 1, 'B3-L31 once');
  const packLines = lines.slice(3).map(text);
  assert.equal(packLines[0], FIRST_B3_L32);
  assert.equal(packLines.join('\n').length, 7607);
  assert.ok(packLines.every((l) => !l.includes('This site reaches it through') && !l.includes('How current its data is')), 'a pack line carries a full line\'s sentences');
});

test('F13: the sections\' JSON size at the hundred (reported against r1 F13\'s 434,635 bytes)', () => {
  const size = Buffer.byteLength(JSON.stringify(buildPrivacySections(null)), 'utf8');
  console.log(`F13 sections JSON: ${size} bytes`);
  assert.ok(size < 434635, `${size} bytes`);
});

test('F13: at the eight the Socrata group\'s disclosure is unchanged: its two full lines, no B3-L31', () => {
  admitTheEight();
  try {
    const eight = buildFlowsStatementFor(null);
    const block = readerBlocks(eight.sources).find((b) => b.kind === 'group' && b.classId === 'socrata');
    assert.ok(block && block.kind === 'group');
    const lines = sourceTable(eight).rows.find((r) => r.row.id === 'source-table-row-socrata')!.lines as Line[];
    assert.deepEqual(lines.map((l) => l.id), ['source-row-socrata', 'source-row-nyc-record']);
    assert.ok(lines.every((l) => !text(l).includes('open data portals')));
  } finally {
    admitTheFile();
  }
});
