// S6 B1 (npstorey/civic-ai-tools#346): the inventory file the app loads, and (S6 B3) the app's admitting all of it.
//
// WHAT IS CHECKED, in this order (each `node --test` file is its own process, so the first test below is the first
// read of the file in it):
//   - B1-file, the load: the app's loader loads the file under the pinned router, 101 entries, `nyc-record-server`
//     held;
//   - B1-file, byte-identical: the bytes kept here are the tag's (raw SHA-256 `82c9ba49…`, 338,653 bytes), and the
//     router's `canonicalJson` of them hashes to the tag's `.sha256` (`612f255e…`);
//   - B1-file, fail closed: one changed byte fails the check, with the typed error and the reader-facing words only;
//   - the tools file (npstorey/civic-ai-tools#379): `us-census` is the first entry whose tools are data. Its tools file
//     is the tag's bytes (raw SHA-256 `42779858…`, 58,547 bytes), and one changed byte in it, or the file's absence,
//     fails the load closed as the inventory's own does, though the inventory's bytes did not move;
//   - the seam's removal (S6 B3, B3 contract r2 §4): the app admits every entry of the file the loader did not hold,
//     100, in the file's order, `nyc-record-server` held; on two configurations the app offers exactly 100 (every
//     source configured) and 98 (production's set as B1-0 read it from its served statement on 2026-12-18, with Boston
//     OpenContext and `us-census` unset).
//
// WHAT MAKES THE CHECK ABLE TO FAIL. The same two configurations run with a loader that leaves out one pack of the
// file that production's set would offer (`data-cityofchicago-org`), the eight-source seam's shape, and the same check
// must refuse both.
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
  admittedSources,
  INVENTORY_FILE,
  InventoryIntegrityError,
  inventoryUnavailableError,
  loadedInventory,
  loadInventory,
} from './inventory.ts';
import { readMcpEnvFromProcess } from './registry.ts';
import { friendlyStreamError } from '../streaming.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const FILE = path.join(ROOT, INVENTORY_FILE.path);

const THE_EIGHT = ['socrata', 'data-commons', 'boston-opencontext', 'nyc-charter', 'nyc-checkbook', 'nyc-record', 'nys-legislation', 'ckan-server'];
const PLANTED = 'data-cityofchicago-org';

/** The one tools file the inventory names, by the path its entry states, beside the inventory. */
const TOOLS_PATH = 'tools/us-census.json';
const TOOLS_FILE = path.join(path.dirname(FILE), TOOLS_PATH);

/**
 * A NAMED EXCEPTION, npstorey/civic-ai-tools#379: admitted sources that are not Socrata packs and have no words of their
 * own yet. No instance sets one's switch. The step that adds the words empties this list; the words test fails until it does.
 */
const WORDS_OWED = ['us-census'];

test('B1-file, the load: the app\'s loader loads the file under the pinned router: 101 entries, nyc-record-server held', () => {
  assert.equal(inventoryUnavailableError(), null, 'the file failed its check at module load');
  const loaded = loadedInventory();
  assert.equal(loaded.total, 101);
  assert.equal(loaded.manifest.length, 101);
  assert.deepEqual(loaded.held.map((entry) => entry.sourceId), ['nyc-record-server']);
  assert.deepEqual(loaded.reference, { id: 'civic', version: '2026-12-28.1+612f255eb407', hash: INVENTORY_FILE.canonicalSha256 });
});

test('B1-file, byte-identical: the bytes kept here are the tag\'s, raw and canonical', () => {
  const bytes = fs.readFileSync(FILE);
  assert.equal(bytes.length, 338653);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), INVENTORY_FILE.rawSha256);
  assert.equal(INVENTORY_FILE.rawSha256, '82c9ba490ef9f79c8336962f012f5523a42d8aabe0ca60e629d3402b19bbdc16');
  assert.equal(sha256Hex(canonicalJson(JSON.parse(bytes.toString('utf8')))), INVENTORY_FILE.canonicalSha256);
  assert.equal(INVENTORY_FILE.canonicalSha256, '612f255eb4071a852058eac30616b243b8b1fc33312e1f93bb9c9a32bd8a89db');
});

test('the tools file, byte-identical: the bytes kept here are the tag\'s, and they are the tools us-census is built from', () => {
  // The entry's own pin (`toolsRef.sha256`) covers the parsed tools at load. It does not cover white space between
  // members, which changes no tool; this raw hash does.
  const bytes = fs.readFileSync(TOOLS_FILE);
  assert.equal(bytes.length, 58547);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), '427798586348dfb254e8181037b79e27013d7b6c330ff63629d505dbfa118fbb');
  const entry = loadedInventory().manifest.find((candidate) => candidate.sourceId === 'us-census');
  assert.ok(entry, 'the file has no us-census entry');
  assert.deepEqual(entry.toolNames, (JSON.parse(bytes.toString('utf8')) as { tools: Array<{ name: string }> }).tools.map((tool) => tool.name));
  assert.equal(entry.toolNames.length, 8);
  // Every tools file the inventory names is kept, and no other.
  const document = JSON.parse(fs.readFileSync(FILE, 'utf8')) as { entries: Array<{ toolsRef?: { file?: string } }> };
  assert.deepEqual(document.entries.flatMap((candidate) => candidate.toolsRef?.file ?? []), [TOOLS_PATH]);
  assert.deepEqual(fs.readdirSync(path.dirname(TOOLS_FILE)).filter((name) => name.endsWith('.json')), [path.basename(TOOLS_FILE)]);
});

test('the tools file, fail closed: one changed byte, or no file, fails the load, with the typed error and the reader-facing words only', () => {
  const document = JSON.parse(fs.readFileSync(FILE, 'utf8')) as InventoryDocument;
  const text = fs.readFileSync(TOOLS_FILE, 'utf8');
  const changedAt = (needle: string, replacement: string): string => {
    const at = text.indexOf(needle);
    assert.ok(at > 0, `premise: the tools file holds ${needle}`);
    const changed = `${text.slice(0, at)}${replacement}${text.slice(at + needle.length)}`;
    assert.equal(Buffer.byteLength(changed), Buffer.byteLength(text), 'premise: one byte changed, none added');
    return changed;
  };
  const cases: Array<[string, Readonly<Record<string, unknown>>]> = [
    ['a tool\'s description', { [TOOLS_PATH]: JSON.parse(changedAt('Browse available', 'Browse availably')) }],
    ['a tool\'s name', { [TOOLS_PATH]: JSON.parse(changedAt('"census_list_datasets"', '"census_list_datasetz"')) }],
    ['the pinned version', { [TOOLS_PATH]: JSON.parse(changedAt('"0.9.2"', '"0.9.3"')) }],
    ['no file', {}],
  ];
  for (const [label, toolsFiles] of cases) {
    let thrown: unknown;
    try {
      loadInventory(document, INVENTORY_FILE.canonicalSha256, undefined, toolsFiles);
    } catch (error) {
      thrown = error;
    }
    assert.ok(thrown instanceof InventoryIntegrityError, `${label}: the inventory loaded: ${String(thrown)}`);
    assert.match((thrown as InventoryIntegrityError).detail, /us-census|toolsRef/, `${label}: refused for another reason`);
    assert.equal((thrown as InventoryIntegrityError).message, friendlyStreamError({ code: 'mcp_unavailable' }), label);
  }
  // The unchanged bytes load.
  assert.equal(loadInventory(document, INVENTORY_FILE.canonicalSha256, undefined, { [TOOLS_PATH]: JSON.parse(text) }).total, 101);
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
  assert.equal(loadInventory(JSON.parse(text) as InventoryDocument).total, 101);
});

/** `variables` read as the app reads its own environment, and the environment put back. */
function readAsTheApp(variables: Record<string, string>): McpRegistryEnv {
  const saved = Object.keys(variables).map((name) => [name, process.env[name]] as const);
  Object.assign(process.env, variables);
  try {
    return readMcpEnvFromProcess();
  } finally {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

/** Each source configured, Boston's address and the Census server's switch included. */
const EVERY_SOURCE: McpRegistryEnv = readAsTheApp({
  SOCRATA_MCP_URL: 'https://socrata.fixture.example/mcp',
  DATA_COMMONS_MCP_URL: 'https://dc.fixture.example/mcp',
  BOSTON_OPENCONTEXT_MCP_URL: 'https://boston.fixture.example/mcp',
  CKAN_MCP_URL: 'https://ckan.fixture.example/mcp',
  NYC_CHARTER_HOSTING: 'sandbox',
  NYC_CHECKBOOK_HOSTING: 'sandbox',
  NYS_LEGISLATION_HOSTING: 'sandbox',
  NYS_LEGISLATION_API_KEY: 'fixture-legislation-key',
  CENSUS_HOSTING: 'sandbox',
  CENSUS_API_KEY: 'fixture-census-key',
});

/** Production's configured set, as B1-0 read it from the statement production served signed out (2026-12-18): Boston
 *  OpenContext unset, every other source of that day's file set. `us-census` came later and is unset. */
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

/** The file's entries the loader did not hold, in the file's order: the 100 the app admits once the seam is gone. */
function offerable(): string[] {
  return loadedInventory().manifest.filter((entry) => entry.held === undefined).map((entry) => entry.sourceId);
}

/** What production's set offers: every admitted source but the two it leaves unset. */
function offeredInProduction(): string[] {
  return offerable().filter((id) => id !== 'boston-opencontext' && id !== 'us-census');
}

/** The check: only ids the file offers, and exactly `expected`; every one of the file's stated, with or without a reason. */
function checkOffered(got: { offered: string[]; stated: string[] }, expected: readonly string[]): void {
  const file = offerable();
  for (const id of [...got.offered, ...got.stated]) assert.ok(file.includes(id), `the app offers or states ${id}, which the file does not offer`);
  assert.deepEqual(got.offered, [...expected]);
  assert.deepEqual(got.stated, file);
}

test('the seam\'s removal: the app admits the file\'s 100 entries the loader did not hold, in its order, and nyc-record-server stays held', () => {
  const loaded = loadedInventory();
  const ids = offerable();
  assert.equal(ids.length, 100);
  for (const id of [...THE_EIGHT, PLANTED, 'healthdata-gov', 'us-census']) assert.ok(ids.includes(id), `premise: the file offers ${id}`);
  assert.deepEqual(admittedSources(loaded.manifest).map((entry) => entry.sourceId), ids);
  assert.deepEqual(loaded.admitted.map((entry) => entry.sourceId), ids);
  assert.deepEqual(loaded.router.manifest.map((entry) => entry.sourceId), ids);
  const held = loaded.manifest.find((entry) => entry.sourceId === 'nyc-record-server');
  assert.ok(held?.held, 'nyc-record-server is not held');
  assert.equal(loaded.admitted.some((entry) => entry.sourceId === 'nyc-record-server'), false, 'the app admits a held entry');
  assert.equal(admittedSources(loaded.manifest, [...ids, 'nyc-record-server']).some((entry) => entry.sourceId === 'nyc-record-server'), false, 'a test\'s narrowing admits a held entry');
  // The file is unchanged: the same bytes, the same reference.
  assert.deepEqual(loaded.reference, { id: 'civic', version: '2026-12-28.1+612f255eb407', hash: INVENTORY_FILE.canonicalSha256 });
});

test('with the real file: every source configured offers all 100; production\'s set offers 98, Boston OpenContext and us-census out', () => {
  const { router } = loadedInventory();
  const ids = offerable();
  checkOffered(offeredBy(router, EVERY_SOURCE), ids);
  checkOffered(offeredBy(router, PRODUCTION), offeredInProduction());
  assert.equal(offeredBy(router, PRODUCTION).offered.length, 98);
  for (const id of PRODUCTION_SET) assert.ok(offeredBy(router, PRODUCTION).offered.includes(id), `production's set does not offer ${id}`);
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
  // Shown able to fail: a router over the whole file, the held entry included, states nyc-record-server.
  const whole = createCivicRouter([...loaded.manifest]);
  const stated = whole.sourcesOffered(PRODUCTION, undefined);
  assert.ok(stated.some((entry) => entry.sourceId === 'nyc-record-server'), 'premise: the whole file\'s router states the held entry');
  assert.throws(() => checkStatedOffered(stated, admitted), assert.AssertionError);
});

test('the words table holds the sources with words of their own: the eight; every other admitted source but us-census is a Socrata pack whose words are generated', () => {
  const loaded = loadedInventory();
  assert.deepEqual(Object.keys(SOURCE_DESCRIPTIONS).sort(), [...THE_EIGHT].sort());
  const wordless = loaded.admitted.filter((entry) => !Object.hasOwn(SOURCE_DESCRIPTIONS, entry.sourceId) && entry.base !== 'socrata');
  assert.deepEqual(wordless.map((entry) => entry.sourceId), WORDS_OWED, 'an admitted source has no words of its own and is not a Socrata pack, or a source named as owed has its words');
  assert.equal(Object.hasOwn(SOURCE_DESCRIPTIONS, 'nyc-record-server'), false);
});

test('shown able to fail: a loader that leaves out one pack production would offer, the eight-source seam\'s shape, fails both runs', () => {
  const document = JSON.parse(fs.readFileSync(FILE, 'utf8')) as InventoryDocument;
  const narrower = loadInventory(document, INVENTORY_FILE.canonicalSha256, offerable().filter((id) => id !== PLANTED));
  const ids = offerable();
  for (const [label, configured, expected] of [['every source', EVERY_SOURCE, ids], ['production\'s set', PRODUCTION, offeredInProduction()]] as const) {
    const got = offeredBy(narrower.router, configured);
    assert.ok(!got.offered.includes(PLANTED), `premise (${label}): the left-out pack is not offered`);
    assert.throws(() => checkOffered(got, expected), assert.AssertionError, `${label}: the check passed a loader that leaves out ${PLANTED}`);
  }
  // And the eight-source seam itself fails.
  const eight = loadInventory(document, INVENTORY_FILE.canonicalSha256, CIVIC_MANIFEST.map((entry) => entry.sourceId));
  assert.throws(() => checkOffered(offeredBy(eight.router, EVERY_SOURCE), ids), assert.AssertionError);
});
