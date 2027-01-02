// S6 B1 (npstorey/civic-ai-tools#346): the inventory file the app loads, and (S6 B3) the app's admitting all of it.
//
// WHAT IS CHECKED, in this order (each `node --test` file is its own process, so the first test below is the first
// read of the file in it):
//   - B1-file, the load: the app's loader loads the file under the pinned router, 104 entries, `nyc-record-server`
//     held;
//   - B1-file, byte-identical: the bytes kept here are the tag's (raw SHA-256 `507c1d21…`, 363,212 bytes), and the
//     router's `canonicalJson` of them hashes to the tag's `.sha256` (`1d2ad281…`);
//   - B1-file, fail closed: one changed byte fails the check, with the typed error and the reader-facing words only;
//   - the tools files (npstorey/civic-ai-tools#379): the tools of four entries are data. Each tools file is the tag's
//     bytes (`TOOLS_FILES`), and one changed byte in any, or a file's absence, fails the load closed as the inventory's
//     own does, though the inventory's bytes did not move;
//   - the seam's removal (S6 B3, B3 contract r2 §4): the app admits every entry of the file the loader did not hold,
//     103, in the file's order, `nyc-record-server` held; on two configurations the app offers exactly 100 (every
//     source it can configure; `NOT_YET_CONFIGURABLE` names the three it cannot) and 98 (production's set as B1-0 read
//     it from its served statement on 2026-12-18, with Boston OpenContext and `us-census` unset).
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
import { canonicalJson, CIVIC_MANIFEST, createCivicRouter, readManifestEnv, readMcpEnv, sha256Hex, type InventoryDocument, type McpRegistryEnv } from '@typedstandards/civic-typed-router';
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

/** The tools files the inventory names, by source: the file's bytes, their SHA-256 and the tool count. Each is at the
 *  path its entry states, `tools/<id>.json`, beside the inventory. */
const TOOLS_FILES: Readonly<Record<string, readonly [bytes: number, rawSha256: string, tools: number]>> = {
  'us-census': [58547, '427798586348dfb254e8181037b79e27013d7b6c330ff63629d505dbfa118fbb', 8],
  'nyc-311': [48285, 'adccc3a370bda9018332251f57c06e5ecdfe36e77b15c67ad77eb147162c4729', 24],
  'nyc-council': [11977, '15451e034ad5833bfa2e2b574a555c1de0bfa87336b58c09e88255c7e110d093', 12],
  'ny-data-registry': [20435, '92756a29eaae93da1a4f374255d7de5106b8bddabfe3ad43f95b75f32795798c', 12],
};
const toolsPathOf = (id: string): string => `tools/${id}.json`;
const toolsTextOf = (id: string): string => fs.readFileSync(path.join(path.dirname(FILE), toolsPathOf(id)), 'utf8');

/**
 * A NAMED EXCEPTION, #916: the file's sources this app has no configuration for yet. The app admits them, reads no
 * switch for them and offers them nowhere. The step that adds a source's switch takes it off this list; the test below
 * that sets the switches and the keys fails until it does.
 */
const NOT_YET_CONFIGURABLE = ['nyc-311', 'nyc-council', 'ny-data-registry'];
/**
 * A NAMED EXCEPTION, #916: admitted sources that are not Socrata packs and have no words of their own yet. No reader is
 * offered one. The step that adds a source's words takes it off this list; the words test fails until it does.
 */
const WORDS_OWED = ['nyc-311', 'nyc-council', 'ny-data-registry'];

test('B1-file, the load: the app\'s loader loads the file under the pinned router: 104 entries, nyc-record-server held', () => {
  assert.equal(inventoryUnavailableError(), null, 'the file failed its check at module load');
  const loaded = loadedInventory();
  assert.equal(loaded.total, 104);
  assert.equal(loaded.manifest.length, 104);
  assert.deepEqual(loaded.held.map((entry) => entry.sourceId), ['nyc-record-server']);
  assert.deepEqual(loaded.reference, { id: 'civic', version: '2026-12-31.1+1d2ad2811ee7', hash: INVENTORY_FILE.canonicalSha256 });
});

test('B1-file, byte-identical: the bytes kept here are the tag\'s, raw and canonical', () => {
  const bytes = fs.readFileSync(FILE);
  assert.equal(bytes.length, 363212);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), INVENTORY_FILE.rawSha256);
  assert.equal(INVENTORY_FILE.rawSha256, '507c1d21de6feb055cb29bfe151a567e8301232b62a4ed292db2f211d2cb209a');
  assert.equal(sha256Hex(canonicalJson(JSON.parse(bytes.toString('utf8')))), INVENTORY_FILE.canonicalSha256);
  assert.equal(INVENTORY_FILE.canonicalSha256, '1d2ad2811ee7b1afa43bdf77ce911a5ba928b856b481a28998ce90463a37f0a5');
});

test('the tools files, byte-identical: the bytes kept here are the tag\'s, and they are the tools each source is built from', () => {
  // The entry's own pin (`toolsRef.sha256`) covers the parsed tools at load. It does not cover white space between
  // members, which changes no tool; this raw hash does.
  for (const [id, [length, rawSha256, count]] of Object.entries(TOOLS_FILES)) {
    const text = toolsTextOf(id);
    assert.equal(Buffer.byteLength(text), length, id);
    assert.equal(createHash('sha256').update(text).digest('hex'), rawSha256, id);
    const entry = loadedInventory().manifest.find((candidate) => candidate.sourceId === id);
    assert.ok(entry, `the file has no ${id} entry`);
    assert.deepEqual(entry.toolNames, (JSON.parse(text) as { tools: Array<{ name: string }> }).tools.map((tool) => tool.name), id);
    assert.equal(entry.toolNames.length, count, id);
  }
  // Every tools file the inventory names is kept, and no other.
  const document = JSON.parse(fs.readFileSync(FILE, 'utf8')) as { entries: Array<{ toolsRef?: { file?: string } }> };
  const paths = Object.keys(TOOLS_FILES).map(toolsPathOf).sort();
  assert.deepEqual(document.entries.flatMap((candidate) => candidate.toolsRef?.file ?? []).sort(), paths);
  assert.deepEqual(fs.readdirSync(path.join(path.dirname(FILE), 'tools')).map((name) => `tools/${name}`).sort(), paths);
});

test('the tools files, fail closed: one changed byte in any, or no file, fails the load, with the typed error and the reader-facing words only', () => {
  const document = JSON.parse(fs.readFileSync(FILE, 'utf8')) as InventoryDocument;
  const all: Record<string, unknown> = Object.fromEntries(Object.keys(TOOLS_FILES).map((id) => [toolsPathOf(id), JSON.parse(toolsTextOf(id))]));
  const changed = (id: string, needle: string): unknown => {
    const text = toolsTextOf(id);
    const at = text.indexOf(needle);
    assert.ok(at > 0, `premise: ${id}'s tools file holds ${needle}`);
    // The needle's last letter or digit, moved by one.
    const last = at + needle.length - 1;
    const moved = `${text.slice(0, last)}${text[last] === 'z' || text[last] === '9' ? 'a' : String.fromCharCode(text.charCodeAt(last) + 1)}${text.slice(last + 1)}`;
    assert.equal(Buffer.byteLength(moved), Buffer.byteLength(text), 'premise: one byte changed, none added');
    return JSON.parse(moved);
  };
  const cases: Array<[label: string, id: string, toolsFiles: Readonly<Record<string, unknown>>]> = Object.keys(TOOLS_FILES).flatMap((id) => {
    const at = toolsPathOf(id);
    const { version, tools } = all[at] as { version: string; tools: Array<{ name: string; description: string }> };
    const without = Object.fromEntries(Object.entries(all).filter(([name]) => name !== at));
    const words = /^[A-Za-z ]{8,}/.exec(tools[0].description)![0].trimEnd();
    return [
      [`${id}: a tool's description`, id, { ...all, [at]: changed(id, `"description": "${words}`) }],
      [`${id}: a tool's name`, id, { ...all, [at]: changed(id, `"name": "${tools[0].name}`) }],
      [`${id}: the pinned version`, id, { ...all, [at]: changed(id, `"${version}`) }],
      [`${id}: no file`, id, without],
    ] as Array<[string, string, Readonly<Record<string, unknown>>]>;
  });
  assert.equal(cases.length, 16);
  for (const [label, id, toolsFiles] of cases) {
    let thrown: unknown;
    try {
      loadInventory(document, INVENTORY_FILE.canonicalSha256, undefined, toolsFiles);
    } catch (error) {
      thrown = error;
    }
    assert.ok(thrown instanceof InventoryIntegrityError, `${label}: the inventory loaded: ${String(thrown)}`);
    // The loader names the entry by its alias.
    const { alias } = loadedInventory().manifest.find((entry) => entry.sourceId === id)!;
    assert.ok((thrown as InventoryIntegrityError).detail.includes(`${alias}: toolsRef`), `${label}: refused for another reason: ${(thrown as InventoryIntegrityError).detail}`);
    assert.equal((thrown as InventoryIntegrityError).message, friendlyStreamError({ code: 'mcp_unavailable' }), label);
  }
  // The unchanged bytes load.
  assert.equal(loadInventory(document, INVENTORY_FILE.canonicalSha256, undefined, all).total, 104);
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
  assert.equal(loadInventory(JSON.parse(text) as InventoryDocument).total, 104);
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

/** Each source this app can configure, configured: Boston's address and the Census server's switch included. */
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

/** The file's entries the loader did not hold, in the file's order: the 103 the app admits once the seam is gone. */
function offerable(): string[] {
  return loadedInventory().manifest.filter((entry) => entry.held === undefined).map((entry) => entry.sourceId);
}

/** The admitted sources this app can be configured to offer: all but the named exception. */
function configurable(): string[] {
  return offerable().filter((id) => !NOT_YET_CONFIGURABLE.includes(id));
}

/** What production's set offers: every source the app can configure but the two it leaves unset. */
function offeredInProduction(): string[] {
  return configurable().filter((id) => id !== 'boston-opencontext' && id !== 'us-census');
}

/** The check: only ids the file offers, and exactly `expected`; every one of the file's stated, with or without a reason. */
function checkOffered(got: { offered: string[]; stated: string[] }, expected: readonly string[]): void {
  const file = offerable();
  for (const id of [...got.offered, ...got.stated]) assert.ok(file.includes(id), `the app offers or states ${id}, which the file does not offer`);
  assert.deepEqual(got.offered, [...expected]);
  assert.deepEqual(got.stated, file);
}

test('the seam\'s removal: the app admits the file\'s 103 entries the loader did not hold, in its order, and nyc-record-server stays held', () => {
  const loaded = loadedInventory();
  const ids = offerable();
  assert.equal(ids.length, 103);
  for (const id of [...THE_EIGHT, PLANTED, 'healthdata-gov', ...Object.keys(TOOLS_FILES)]) assert.ok(ids.includes(id), `premise: the file offers ${id}`);
  assert.deepEqual(admittedSources(loaded.manifest).map((entry) => entry.sourceId), ids);
  assert.deepEqual(loaded.admitted.map((entry) => entry.sourceId), ids);
  assert.deepEqual(loaded.router.manifest.map((entry) => entry.sourceId), ids);
  const held = loaded.manifest.find((entry) => entry.sourceId === 'nyc-record-server');
  assert.ok(held?.held, 'nyc-record-server is not held');
  assert.equal(loaded.admitted.some((entry) => entry.sourceId === 'nyc-record-server'), false, 'the app admits a held entry');
  assert.equal(admittedSources(loaded.manifest, [...ids, 'nyc-record-server']).some((entry) => entry.sourceId === 'nyc-record-server'), false, 'a test\'s narrowing admits a held entry');
  // The file is unchanged: the same bytes, the same reference.
  assert.deepEqual(loaded.reference, { id: 'civic', version: '2026-12-31.1+1d2ad2811ee7', hash: INVENTORY_FILE.canonicalSha256 });
});

test('with the real file: every source configured offers 100, every admitted one but the three with no switch; production\'s set offers 98, Boston OpenContext and us-census out too', () => {
  const { router } = loadedInventory();
  const ids = configurable();
  assert.equal(ids.length, 100);
  checkOffered(offeredBy(router, EVERY_SOURCE), ids);
  checkOffered(offeredBy(router, PRODUCTION), offeredInProduction());
  assert.equal(offeredBy(router, PRODUCTION).offered.length, 98);
  for (const id of PRODUCTION_SET) assert.ok(offeredBy(router, PRODUCTION).offered.includes(id), `production's set does not offer ${id}`);
});

test('the named exception, true today: with its switch and its key set, each of the three is stated not configured and offered nowhere', () => {
  const { router } = loadedInventory();
  const variables = Object.fromEntries(NOT_YET_CONFIGURABLE.flatMap((id) => {
    const { addressVariable, keyVariable } = loadedInventory().manifest.find((entry) => entry.sourceId === id)!.configuration;
    return [[addressVariable, 'sandbox'], ...(keyVariable ? [[keyVariable, 'fixture-key']] : [])];
  })) as Record<string, string>;
  assert.deepEqual(Object.keys(variables), ['NYC_311_HOSTING', 'NYC_311_API_KEY', 'NYC_COUNCIL_HOSTING', 'LEGISTAR_TOKEN', 'NY_DATA_REGISTRY_HOSTING']);
  // Read as the app reads its own environment, so the step that makes the app read a switch fails this test.
  const switchedOn = readAsTheApp({ SOCRATA_MCP_URL: 'https://socrata.fixture.example/mcp', ...variables });
  // Able to fail: the router offers each source to a configuration that carries its switch.
  const read = router.offeredSkillSources(readManifestEnv(router.manifest, variables));
  for (const id of NOT_YET_CONFIGURABLE) assert.ok(read.includes(id), `premise: the switch of ${id}, read, offers it`);
  const unoffered = router.sourcesOffered(switchedOn, undefined).filter((entry) => NOT_YET_CONFIGURABLE.includes(entry.sourceId));
  assert.deepEqual(unoffered.map((entry) => [entry.sourceId, entry.reason]), NOT_YET_CONFIGURABLE.map((id) => [id, 'not-configured']));
  assert.deepEqual(router.offeredSkillSources(switchedOn).filter((id) => NOT_YET_CONFIGURABLE.includes(id)), []);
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

test('the words table holds the sources with words of their own: the eight and us-census; every other admitted source but the three owed is a Socrata pack whose words are generated', () => {
  const loaded = loadedInventory();
  assert.deepEqual(Object.keys(SOURCE_DESCRIPTIONS).sort(), [...THE_EIGHT, 'us-census'].sort());
  const wordless = loaded.admitted.filter((entry) => !Object.hasOwn(SOURCE_DESCRIPTIONS, entry.sourceId) && entry.base !== 'socrata');
  assert.deepEqual(wordless.map((entry) => entry.sourceId), WORDS_OWED, 'an admitted source has no words of its own and is not a Socrata pack, or a source named as owed has its words');
  assert.equal(Object.hasOwn(SOURCE_DESCRIPTIONS, 'nyc-record-server'), false);
});

test('shown able to fail: a loader that leaves out one pack production would offer, the eight-source seam\'s shape, fails both runs', () => {
  const document = JSON.parse(fs.readFileSync(FILE, 'utf8')) as InventoryDocument;
  const narrower = loadInventory(document, INVENTORY_FILE.canonicalSha256, offerable().filter((id) => id !== PLANTED));
  const ids = configurable();
  for (const [label, configured, expected] of [['every source', EVERY_SOURCE, ids], ['production\'s set', PRODUCTION, offeredInProduction()]] as const) {
    const got = offeredBy(narrower.router, configured);
    assert.ok(!got.offered.includes(PLANTED), `premise (${label}): the left-out pack is not offered`);
    assert.throws(() => checkOffered(got, expected), assert.AssertionError, `${label}: the check passed a loader that leaves out ${PLANTED}`);
  }
  // And the eight-source seam itself fails.
  const eight = loadInventory(document, INVENTORY_FILE.canonicalSha256, CIVIC_MANIFEST.map((entry) => entry.sourceId));
  assert.throws(() => checkOffered(offeredBy(eight.router, EVERY_SOURCE), ids), assert.AssertionError);
});
