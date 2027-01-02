// npstorey/civic-ai-tools#379: a hosted source of the inventory file that the router's code list does not name is
// known to every reader that must know it.
//
// THE PROPERTY. `CIVIC_MANIFEST` names eight sources. Since `us-census` the inventory file names a source this instance
// can run that is not one of them, so a module that finds a hosted source only through `CIVIC_MANIFEST` does not see it:
// the call would be refused, installed from no lockfile, or left out of the record's data sources.
//
// TWO HALVES.
//   1. THE LIST. Every tracked source file that reads `CIVIC_MANIFEST` is listed below with the number of lines that
//      read it and why each may: it reads the map or the manifest in force as well (`changed`, or it already did), or it
//      needs no hosted source outside the eight. A new reader, or one more line in a listed file, fails until someone
//      reads it and says which.
//   2. THE DRIVE. For every hosted source the loaded file offers, with its switch and key set, each reader that must
//      know it is asked, so a listed reader that stops knowing one fails whatever its spelling.
//
// THE UNIVERSE of the list is `git ls-files`, every JavaScript/TypeScript file, tests and test helpers excluded, so a
// new file is read the day it is tracked. BLIND SPOTS: a comment line is not a read, by its leading marker only; a read
// through a re-export or an alias of the constant is not seen; the drive is what sees those.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CIVIC_MANIFEST } from '@typedstandards/civic-typed-router';
import { ENV_SPEC } from '../../../scripts/preflight-env.mjs';
import { dataSourceRegistry } from '../evidence/data-sources.ts';
import { renderFetchToolCell } from '../notebook-author/tool-to-cell.ts';
import { pinLockfileKey } from './hosting/install-manifests.ts';
import { PIN_LOCKFILES } from './hosting/lockfiles.generated.ts';
import { loadedInventory } from './inventory.ts';
import { buildMcpRegistry, HOSTED_SOURCE_KEY_VARIABLE, hostedServerPurl, npmPackageVariants, readMcpEnvFromProcess } from './registry.ts';
import { sourceMap } from './served-sources.ts';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

// --- 1. The list --------------------------------------------------------------------

/** `[lines that read the constant, import lines left out; why they may]`. */
const READERS: Readonly<Record<string, readonly [number, string]>> = {
  'scripts/eval-models.mjs': [3, 'The refusal of a run that would start a sandbox, and the variables it prints, read `serverEntriesInForce`. The three left: Socrata\'s own entry, twice, and the consent of an evaluation row, whose questions are for the eight.'],
  'src/components/answer-view/adapt-comparison.ts': [1, 'Falls back to the map in force for a name the eight do not hold.'],
  'src/lib/evidence/data-sources.ts': [2, 'The hosted entries of the eight first, so none moves, then the map in force\'s; the other line is the CKAN server\'s own entry.'],
  'src/lib/flows/recorded-alias.ts': [2, 'The source of an alias falls back to the map in force; the other line reads a recorded alias against the current one, and a source with no entry there keeps the recorded one.'],
  'src/lib/flows/search-words.ts': [1, 'Falls back to the map in force.'],
  'src/lib/flows/source-chooser.ts': [3, 'Two fall back to the map in force; the third reads packs only.'],
  'src/lib/mcp/operation-types.ts': [1, 'Boston OpenContext\'s own entry.'],
  'src/lib/mcp/pack-filter.ts': [1, 'The CKAN server\'s own entry.'],
  'src/lib/mcp/registry.ts': [6, '`serverEntriesInForce` is the code list, then the manifest in force\'s other server entries. The four left: the identity of a source with an address, the default manifest a pack\'s base is read from, and the variable of an old name\'s server and of a pack\'s base, all sources with an address.'],
  'src/lib/model-loop/replay-loop.ts': [1, 'An in-loop record replays against the manifest in force; the code list is for the other records, and all-sources mode offers the eight only.'],
  'src/lib/notebook-author/tool-to-cell.ts': [3, 'A step\'s hosted source falls back to the map in force, as an alias does; the third line is the CKAN server\'s own entry.'],
  'src/lib/privacy-facts.ts': [3, 'Traces, not facts: two name the constant as where a statement is read from, and the third asks whether the code list holds a source, to name the right one. A hosted source\'s key, freshness and switch are read from `serverEntriesInForce`.'],
  'src/lib/sources/consent.ts': [1, 'A default for a caller that passes no ids; every caller in the app passes the ids in force.'],
  'src/lib/sources/reader-groups.ts': [1, 'The last fallback, after the manifest it is given.'],
};

/** The lines of `text` that read the constant: not an import's, not a comment's. */
function readingLines(text: string): number {
  return text.split('\n').filter((line) => /\bCIVIC_MANIFEST\b/.test(line) && !/^\s*(\/\/|\/?\*)/.test(line) && !/^\s*import\b/.test(line) && !/^\s*CIVIC_MANIFEST,\s*$/.test(line)).length;
}

function trackedReaders(planted: ReadonlyMap<string, string> = new Map()): Record<string, number> {
  const listing = execFileSync('git', ['ls-files', '-z', '--full-name'], { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const names = listing.split('\0').filter((name) => /\.(c|m)?[jt]sx?$/.test(name) && !/(\.test|-test-helpers)\.(c|m)?[jt]sx?$/.test(name) && existsSync(join(REPO_ROOT, name)));
  assert.ok(names.length > 0, 'git ls-files reported no source files: the scan has stopped measuring');
  const texts = new Map([...names.map((name): [string, string] => [name, readFileSync(join(REPO_ROOT, name), 'utf8')]), ...planted]);
  return Object.fromEntries([...texts].map(([name, text]): [string, number] => [name, readingLines(text)]).filter(([, count]) => count > 0));
}

const EXPECTED = Object.fromEntries(Object.entries(READERS).map(([name, [count]]) => [name, count]));

test('every file that reads the code list is listed, by exact count, with why it may', () => {
  assert.deepEqual(trackedReaders(), EXPECTED, 'a reader of CIVIC_MANIFEST is not listed, or a listed one moved: say why it may read the eight, or read the manifest or map in force');
  for (const [name, [, reason]] of Object.entries(READERS)) assert.ok(reason.length > 0, `${name} states no reason`);
});

test('the list, shown able to fail: a new reader, and one more line in a listed one', () => {
  const planted = 'src/lib/planted-reader.ts';
  assert.notDeepEqual(trackedReaders(new Map([[planted, 'export const hosted = CIVIC_MANIFEST.filter((entry) => entry.hostings.length > 0);\n']])), EXPECTED);
  const listed = 'src/lib/flows/search-words.ts';
  assert.notDeepEqual(trackedReaders(new Map([[listed, `${readFileSync(join(REPO_ROOT, listed), 'utf8')}\nexport const more = CIVIC_MANIFEST.length;\n`]])), EXPECTED);
});

// --- 2. The drive ---------------------------------------------------------------------

type Entry = ReturnType<typeof loadedInventory>['manifest'][number];

const { manifest, admitted } = loadedInventory();
const HOSTED = admitted.filter((entry) => npmPackageVariants(entry).length > 0);
const THE_EIGHT = new Set(CIVIC_MANIFEST.map((entry) => entry.sourceId));

function under<T>(env: Readonly<Record<string, string>>, body: () => T): T {
  const saved = Object.fromEntries(Object.keys(env).map((name) => [name, process.env[name]]));
  Object.assign(process.env, env);
  try {
    return body();
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

/** What does not know `entry`, a hosted source, with its switch and key set as an operator sets them. */
function unknownTo(entry: Entry): string[] {
  const missing: string[] = [];
  const pin = npmPackageVariants(entry)[0];
  const { addressVariable, keyVariable: declaredKey } = entry.configuration;
  const keyVariable = Object.hasOwn(HOSTED_SOURCE_KEY_VARIABLE, entry.sourceId) ? HOSTED_SOURCE_KEY_VARIABLE[entry.sourceId] : undefined;
  if (pin.keyIn !== undefined && keyVariable === undefined) missing.push('the key variable');
  if (declaredKey !== undefined && keyVariable !== declaredKey) missing.push('the key variable the entry names');
  const built = under({ [addressVariable]: 'sandbox', ...(keyVariable ? { [keyVariable]: 'placeholder-not-a-key' } : {}) }, () => buildMcpRegistry(readMcpEnvFromProcess()));
  if (built.hosted[entry.sourceId]?.hosting.version !== pin.version) missing.push('the registry');
  if (!Object.hasOwn(PIN_LOCKFILES, pinLockfileKey(pin))) missing.push('the lockfiles');
  for (const name of [addressVariable, ...(keyVariable ? [keyVariable] : [])]) {
    if (!(ENV_SPEC as Array<{ name: string }>).some((row) => row.name === name)) missing.push(`the preflight (${name})`);
  }
  const row = Object.hasOwn(dataSourceRegistry(), entry.sourceId) ? dataSourceRegistry()[entry.sourceId] : undefined;
  if (row?.aggregatePortalUrl !== hostedServerPurl(pin) || row.displayName !== entry.displayName.replace(/ MCP Server$/, '')) missing.push('the record\'s data sources');
  if (sourceMap().source(entry.sourceId) === undefined) missing.push('the served map');
  // A call that is a step names the source that ran, and its pin.
  for (const tool of entry.toolNames) {
    const cell = renderFetchToolCell({ name: `${entry.alias}__${tool}`, args: {} }, { dataFrameIndex: 1, defaultPortal: '' });
    const text = (cell?.cells ?? []).map((each) => (Array.isArray(each.source) ? each.source.join('') : each.source)).join('\n');
    if (cell !== null && !(text.includes(entry.displayName) && text.includes(`${pin.package}@${pin.version}`))) missing.push(`the notebook (${tool})`);
  }
  return missing;
}

/**
 * A NAMED EXCEPTION, #916: the three hosted sources this app reads no switch for yet, each with the readers that do not
 * know it. Nothing runs one of them: the registry builds no server for it with its switch set. The step that adds a
 * source's switch takes it off this list; this test fails until it does.
 */
const NO_SWITCH_YET: Readonly<Record<string, readonly string[]>> = {
  'nyc-311': ['the key variable', 'the key variable the entry names', 'the registry', 'the preflight (NYC_311_HOSTING)'],
  'nyc-council': ['the key variable', 'the key variable the entry names', 'the registry', 'the preflight (NYC_COUNCIL_HOSTING)'],
  'ny-data-registry': ['the registry', 'the preflight (NY_DATA_REGISTRY_HOSTING)'],
};

test('every hosted source the file offers is known to each reader that must know it, inside the eight or not, but the three with no switch', () => {
  assert.ok(HOSTED.some((entry) => !THE_EIGHT.has(entry.sourceId) && !Object.hasOwn(NO_SWITCH_YET, entry.sourceId)), 'premise: the file offers a hosted source outside the eight that this app can run');
  assert.deepEqual(Object.fromEntries(HOSTED.map((entry) => [entry.sourceId, unknownTo(entry)])), Object.fromEntries(HOSTED.map((entry) => [entry.sourceId, NO_SWITCH_YET[entry.sourceId] ?? []])));
  assert.equal(manifest.length > admitted.length, true, 'premise: the file holds an entry it does not offer');
});

test('the drive, shown able to fail: a hosted source nothing was told of is unknown to each', () => {
  const census = HOSTED.find((entry) => entry.sourceId === 'us-census')!;
  const planted: Entry = {
    ...census,
    sourceId: 'planted-source',
    alias: 'planted',
    configuration: { ...census.configuration, addressVariable: 'PLANTED_HOSTING', keyVariable: 'PLANTED_API_KEY' },
    hostings: census.hostings.map((variant) => ({ ...variant, version: '0.0.1' })) as Entry['hostings'],
  };
  assert.deepEqual(unknownTo(planted), [
    'the key variable', 'the key variable the entry names', 'the registry', 'the lockfiles', 'the preflight (PLANTED_HOSTING)', 'the record\'s data sources', 'the served map',
  ]);
});
