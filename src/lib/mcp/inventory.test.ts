// S6 B1 (npstorey/civic-ai-tools#346): the inventory file the app loads, and the seam that keeps the app to the eight.
//
// WHAT IS CHECKED, in this order (each `node --test` file is its own process, so the first test below is the first
// read of the file in it):
//   - B1-file, the load: the app's loader loads the file under the pinned router, 100 entries, `nyc-record-server`
//     held;
//   - B1-file, byte-identical: the bytes kept here are the tag's (raw SHA-256 `e6b10e23…`, 325,424 bytes), and the
//     router's `canonicalJson` of them hashes to the tag's `.sha256` (`78457cdb…`);
//   - B1-file, fail closed: one changed byte fails the check, with the typed error and the reader-facing words only;
//   - the seam: `admittedSources` admits exactly the eight ids `CIVIC_MANIFEST` names, and on two configurations
//     (every source configured; production's set as B1-0 read it from its served statement on 2026-12-18) the app
//     offers exactly, or only, those.
//
// WHAT MAKES THE SEAM'S CHECK ABLE TO FAIL. The same two configurations run with a seam that admits one more id, a
// Socrata pack of the file that production's set would offer (`data-cityofchicago-org`), and the same check must
// refuse both.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalJson, CIVIC_MANIFEST, createCivicRouter, readMcpEnv, sha256Hex, type InventoryDocument, type McpRegistryEnv } from '@typedstandards/civic-typed-router';
import { SOURCE_DESCRIPTIONS } from '../sources/copy.ts';
import {
  ADMITTED_SOURCE_IDS,
  admittedSources,
  INVENTORY_FILE,
  InventoryIntegrityError,
  inventoryUnavailableError,
  loadedInventory,
  loadInventory,
} from './inventory.ts';
import { friendlyStreamError } from '../streaming.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const FILE = path.join(ROOT, INVENTORY_FILE.path);

const THE_EIGHT = ['socrata', 'data-commons', 'boston-opencontext', 'nyc-charter', 'nyc-checkbook', 'nyc-record', 'nys-legislation', 'ckan-server'];
const PLANTED = 'data-cityofchicago-org';

test('B1-file, the load: the app\'s loader loads the file under the pinned router: 100 entries, nyc-record-server held', () => {
  assert.equal(inventoryUnavailableError(), null, 'the file failed its check at module load');
  const loaded = loadedInventory();
  assert.equal(loaded.total, 100);
  assert.equal(loaded.manifest.length, 100);
  assert.deepEqual(loaded.held.map((entry) => entry.sourceId), ['nyc-record-server']);
  assert.deepEqual(loaded.reference, { id: 'civic', version: '2026-12-20.1+78457cdb578e', hash: INVENTORY_FILE.canonicalSha256 });
});

test('B1-file, byte-identical: the bytes kept here are the tag\'s, raw and canonical', () => {
  const bytes = fs.readFileSync(FILE);
  assert.equal(bytes.length, 325424);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), INVENTORY_FILE.rawSha256);
  assert.equal(INVENTORY_FILE.rawSha256, 'e6b10e2372b85ab70701279534334e9fb1ed0efee016f9c6a87f9753aeaa57bb');
  assert.equal(sha256Hex(canonicalJson(JSON.parse(bytes.toString('utf8')))), INVENTORY_FILE.canonicalSha256);
  assert.equal(INVENTORY_FILE.canonicalSha256, '78457cdb578e8217352d587d8cf3391e547014c91335c0cdca95bf4296bb67c1');
});

test('B1-file, fail closed: one changed byte fails the check at load, with the typed error and the reader-facing words only', () => {
  const text = fs.readFileSync(FILE, 'utf8');
  const at = text.indexOf('Chicago Open Data');
  assert.ok(at > 0, 'premise: the file names Chicago Open Data');
  const changed = `${text.slice(0, at)}Chicagp${text.slice(at + 'Chicago'.length)}`;
  assert.equal(Buffer.byteLength(changed), Buffer.byteLength(text), 'premise: one byte changed, none added');
  let thrown: unknown;
  try {
    loadInventory(JSON.parse(changed) as InventoryDocument);
  } catch (error) {
    thrown = error;
  }
  assert.ok(thrown instanceof InventoryIntegrityError, `a changed byte loaded: ${String(thrown)}`);
  const error = thrown as InventoryIntegrityError;
  assert.equal(error.code, 'mcp_unavailable');
  assert.equal(error.message, friendlyStreamError({ code: 'mcp_unavailable' }));
  for (const leak of [INVENTORY_FILE.canonicalSha256.slice(0, 8), 'inventory', '.json', 'hash']) {
    assert.ok(!error.message.includes(leak), `the reader's words carry "${leak}"`);
  }
  // The unchanged bytes load.
  assert.equal(loadInventory(JSON.parse(text) as InventoryDocument).total, 100);
});

/** Each source configured, Boston's address included. */
const EVERY_SOURCE: McpRegistryEnv = readMcpEnv({
  SOCRATA_MCP_URL: 'https://socrata.fixture.example/mcp',
  DATA_COMMONS_MCP_URL: 'https://dc.fixture.example/mcp',
  BOSTON_OPENCONTEXT_MCP_URL: 'https://boston.fixture.example/mcp',
  CKAN_MCP_URL: 'https://ckan.fixture.example/mcp',
  NYC_CHARTER_HOSTING: 'sandbox',
  NYC_CHECKBOOK_HOSTING: 'sandbox',
  NYS_LEGISLATION_HOSTING: 'sandbox',
  NYS_LEGISLATION_API_KEY: 'fixture-legislation-key',
});

/** Production's configured set, as B1-0 read it from the statement production served signed out (2026-12-18): Boston
 *  OpenContext unset, every other source set. */
const PRODUCTION: McpRegistryEnv = readMcpEnv({
  SOCRATA_MCP_URL: 'https://socrata.fixture.example/mcp',
  DATA_COMMONS_MCP_URL: 'https://dc.fixture.example/mcp',
  CKAN_MCP_URL: 'https://ckan.fixture.example/mcp',
  NYC_CHARTER_HOSTING: 'sandbox',
  NYC_CHECKBOOK_HOSTING: 'sandbox',
  NYS_LEGISLATION_HOSTING: 'sandbox',
  NYS_LEGISLATION_API_KEY: 'fixture-legislation-key',
});
const PRODUCTION_SET = ['socrata', 'data-commons', 'nyc-charter', 'nyc-checkbook', 'nyc-record', 'nys-legislation', 'ckan-server'];

/** What the app offers under `configured`, through a loaded inventory's router; and every id it states as offered. */
function offeredBy(router: ReturnType<typeof loadedInventory>['router'], configured: McpRegistryEnv): { offered: string[]; stated: string[] } {
  return {
    offered: router.offeredSkillSources(configured),
    stated: router.sourcesOffered(configured, undefined).map((entry) => entry.sourceId),
  };
}

/** The check: only ids among the eight, and exactly `expected`. */
function checkOffered(got: { offered: string[]; stated: string[] }, expected: readonly string[]): void {
  for (const id of [...got.offered, ...got.stated]) assert.ok(THE_EIGHT.includes(id), `the app offers or states ${id}, which is not one of the eight`);
  assert.deepEqual(got.offered, [...expected]);
}

test('the seam: admittedSources admits exactly the eight ids CIVIC_MANIFEST names, and nyc-record-server stays held', () => {
  assert.deepEqual([...ADMITTED_SOURCE_IDS], CIVIC_MANIFEST.map((entry) => entry.sourceId));
  assert.deepEqual([...ADMITTED_SOURCE_IDS], THE_EIGHT);
  const loaded = loadedInventory();
  assert.deepEqual(admittedSources(loaded.manifest).map((entry) => entry.sourceId), THE_EIGHT);
  assert.deepEqual(loaded.admitted.map((entry) => entry.sourceId), THE_EIGHT);
  assert.deepEqual(loaded.router.manifest.map((entry) => entry.sourceId), THE_EIGHT);
  const held = loaded.manifest.find((entry) => entry.sourceId === 'nyc-record-server');
  assert.ok(held?.held, 'nyc-record-server is not held');
  assert.equal(admittedSources(loaded.manifest, [...THE_EIGHT, 'nyc-record-server']).some((entry) => entry.sourceId === 'nyc-record-server'), false, 'the seam admits a held entry');
});

test('the seam, with the real file: every source configured offers exactly the eight; production\'s set offers only ids among them', () => {
  const { router } = loadedInventory();
  checkOffered(offeredBy(router, EVERY_SOURCE), THE_EIGHT);
  checkOffered(offeredBy(router, PRODUCTION), PRODUCTION_SET);
});

/** Rider 2's check: what the router states as offered names only the seam's ids, each once. */
function checkStatedOffered(stated: ReadonlyArray<{ sourceId: string; reason: string }>, admitted: readonly string[]): void {
  for (const entry of stated) assert.ok(admitted.includes(entry.sourceId), `sourcesOffered states ${entry.sourceId} (${entry.reason}), which the seam leaves out`);
  assert.equal(new Set(stated.map((entry) => entry.sourceId)).size, stated.length, 'sourcesOffered states a source twice');
}

test('rider 2: sourcesOffered is built over the seam\'s output: no entry, and no reason, for a source the seam leaves out', () => {
  const loaded = loadedInventory();
  const admitted = loaded.admitted.map((entry) => entry.sourceId);
  for (const configured of [EVERY_SOURCE, PRODUCTION]) {
    const stated = loaded.router.sourcesOffered(configured, undefined);
    checkStatedOffered(stated, admitted);
    assert.deepEqual(stated.map((entry) => entry.sourceId), admitted, 'sourcesOffered does not state every admitted source');
  }
  // Shown able to fail: a router over the whole file states the seam-excluded Chicago pack, with a reason.
  const whole = createCivicRouter(loaded.manifest.filter((entry) => entry.held === undefined));
  const stated = whole.sourcesOffered(PRODUCTION, undefined);
  const planted = stated.find((entry) => entry.sourceId === PLANTED);
  assert.ok(planted && typeof planted.reason === 'string', `premise: the whole file's router states ${PLANTED} with a reason`);
  assert.throws(() => checkStatedOffered(stated, admitted), assert.AssertionError);
});

test('the words table holds exactly the seam\'s ids: the two-way pin of source-name.test.ts reads the eight, never a held entry', () => {
  const loaded = loadedInventory();
  assert.deepEqual(Object.keys(SOURCE_DESCRIPTIONS).sort(), loaded.admitted.map((entry) => entry.sourceId).sort());
  assert.equal(Object.hasOwn(SOURCE_DESCRIPTIONS, 'nyc-record-server'), false);
});

test('the seam, shown able to fail: a seam admitting one more id, a Socrata pack production would offer, fails both runs', () => {
  const document = JSON.parse(fs.readFileSync(FILE, 'utf8')) as InventoryDocument;
  const wider = loadInventory(document, INVENTORY_FILE.canonicalSha256, [...ADMITTED_SOURCE_IDS, PLANTED]);
  for (const [label, configured, expected] of [['every source', EVERY_SOURCE, THE_EIGHT], ['production\'s set', PRODUCTION, PRODUCTION_SET]] as const) {
    const got = offeredBy(wider.router, configured);
    assert.ok(got.offered.includes(PLANTED), `premise (${label}): the planted pack is offered once admitted`);
    assert.throws(() => checkOffered(got, expected), assert.AssertionError, `${label}: the check passed a seam that admits ${PLANTED}`);
  }
});
