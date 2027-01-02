// S6 B1-3 (npstorey/civic-ai-tools#346): the usage table accepts a run that offered every source of the inventory file
// the app keeps, `2026-12-31.1`.
//
// THE LIMIT. `usage_counts` is keyed on eight columns, `sources_offered` among them (`src/lib/db/schema.ts`), and a
// Postgres btree key holds at most 2,704 bytes: the figure B1-0's refused control insert printed in a container
// Postgres. A row whose key passes it is refused, and the run's count is lost. The other seven columns are short and
// from closed sets, so `sources_offered` is the column that grows with the file.
//
// WHAT IS BUILT. `usageRow`, the one builder of the row (`src/lib/usage/count.ts`), for a run offered every source of
// the file, two ways: the router's own offered list over every entry of the file with every source configured (103 ids:
// the held server is not configured), and every id of the file with an offering reason (104 ids, the widest value the
// column can take from this file). Each value's byte length is asserted below 2,704.
//
// WHAT MAKES IT ABLE TO FAIL. The same assertion is run over a row built from a planted list of ids past the limit,
// and must throw.
//
// The container insert is B1-0's measurement and is not repeated here: no container runs in the build (Q2 = A).
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as nodeModule from 'node:module';
import { civicKinds, createCivicRouter, manifestFromInventory, readManifestEnv, type InventoryDocument } from '@typedstandards/civic-typed-router';

type NextResolve = (specifier: string, context?: unknown) => { url: string };
const { registerHooks } = nodeModule as unknown as {
  registerHooks(hooks: { resolve?: (specifier: string, context: unknown, nextResolve: NextResolve) => { url: string } }): void;
};
registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === 'next/server' ? 'next/server.js' : specifier, context);
  },
});

const { usageRow } = await import('./count.ts');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FILE = path.resolve(HERE, '..', 'mcp', 'inventory', 'civic-inventory.2026-12-31.1.json');
const BTREE_KEY_LIMIT = 2704;

const document = JSON.parse(fs.readFileSync(FILE, 'utf8')) as InventoryDocument;
const TOOLS_PATHS = ['tools/us-census.json', 'tools/nyc-311.json', 'tools/nyc-council.json', 'tools/ny-data-registry.json'];
const toolsFiles = Object.fromEntries(TOOLS_PATHS.map((file) => [file, JSON.parse(fs.readFileSync(path.join(path.dirname(FILE), file), 'utf8')) as unknown]));
const manifest = manifestFromInventory(document, civicKinds({ toolsFiles }));

/** Every source configured: each address set, each hosting switch on. No request is sent. Read by the router's own
 *  reader over the file's manifest, which knows the file's switches (`CENSUS_HOSTING`), not by the app's. */
const EVERY_SOURCE = readManifestEnv(manifest, {
  SOCRATA_MCP_URL: 'https://socrata.example.invalid/mcp',
  DATA_COMMONS_MCP_URL: 'https://api.datacommons.org/mcp',
  BOSTON_OPENCONTEXT_MCP_URL: 'https://boston.example.invalid/mcp',
  NYC_CHARTER_HOSTING: 'sandbox',
  NYC_CHECKBOOK_HOSTING: 'sandbox',
  NYS_LEGISLATION_HOSTING: 'sandbox',
  CKAN_MCP_URL: 'https://ckan.example.invalid/mcp',
  CENSUS_HOSTING: 'sandbox',
  // Three switches this app does not read yet (#916): set here for the widest list the file can give.
  NYC_311_HOSTING: 'sandbox',
  NYC_COUNCIL_HOSTING: 'sandbox',
  NY_DATA_REGISTRY_HOSTING: 'sandbox',
});

function rowFor(sourcesOffered: ReadonlyArray<{ sourceId: string; reason: unknown }>) {
  return usageRow({
    surface: 'compare-stream',
    session: null,
    model: { declared: 'example/model' },
    outcome: 'complete',
    sourcesOffered,
    toolCalls: [],
    resolveSource: () => undefined,
    endedAt: new Date('2026-12-17T00:00:00Z'),
  });
}

function assertUnderLimit(value: string, label: string): number {
  const bytes = Buffer.byteLength(value, 'utf8');
  assert.ok(bytes < BTREE_KEY_LIMIT, `${label}: sources_offered is ${bytes} bytes, not below ${BTREE_KEY_LIMIT}`);
  return bytes;
}

test('B1-3 premise: the file holds 104 entries, one held', () => {
  assert.equal(manifest.length, 104);
  assert.deepEqual(manifest.filter((entry) => entry.held !== undefined).map((entry) => entry.sourceId), ['nyc-record-server']);
});

test('B1-3: a run offered every source of 2026-12-31.1 builds a sources_offered key below the btree limit', (t) => {
  const offered = createCivicRouter(manifest).sourcesOffered(EVERY_SOURCE, undefined);
  const routerRow = rowFor(offered);
  assert.equal(routerRow.sourcesOffered.split(',').length, 103, 'premise: every source but the held server is offered');
  const routerBytes = assertUnderLimit(routerRow.sourcesOffered, 'the router\'s offered list');

  const everyId = rowFor(manifest.map((entry) => ({ sourceId: entry.sourceId, reason: 'configured' })));
  assert.equal(everyId.sourcesOffered.split(',').length, 104);
  const everyBytes = assertUnderLimit(everyId.sourcesOffered, 'every id of the file');
  t.diagnostic(`sources_offered: ${routerBytes} bytes for the router's 103 offered ids; ${everyBytes} bytes for all 104 ids; limit ${BTREE_KEY_LIMIT}`);
});

test('B1-3, shown able to fail: a planted value past the limit is refused by the same assertion', () => {
  const planted = rowFor(Array.from({ length: 200 }, (_, i) => ({ sourceId: `planted-source-${String(i).padStart(3, '0')}`, reason: 'configured' })));
  assert.ok(Buffer.byteLength(planted.sourcesOffered, 'utf8') >= BTREE_KEY_LIMIT, 'premise: the planted value passes the limit');
  assert.throws(() => assertUnderLimit(planted.sourcesOffered, 'planted'), assert.AssertionError);
});
