// S6 B3, the seat's S2 scan (npstorey/civic-ai-tools#346; B3 contract r2 §4): no module reads the static router's
// dispatch map, except an entry listed below with its reason.
//
// THE PROPERTY. The static router (`civicRouter` of `@typedstandards/civic-typed-router`) knows the eight sources its
// code names. Since B3 the app admits the inventory file's 99, so any module that decides a call's source, target,
// upstream name or pack from the static router's map decides it wrong for the other 91: no dispatch, no filter, a
// record that names no pack. Every such reader moves to the map in force (`served-sources.ts`): the loaded router's
// on the server, the served one in the browser.
//
// WHAT COUNTS AS A READ, on any line of a tracked source file:
//   - `civicRouter.dispatchMap`, `civicRouter.sourceForAliasedName`, `civicRouter.aliasedMcpTools`: the map, a
//     lookup through it, or the tool list built from it;
//   - `resolveCalledName(civicRouter.…` with the static map as its first argument;
//   - the static router passed whole where a router is chosen: `servedSourceMapOf(civicRouter)`, `?? civicRouter`.
//
// THE UNIVERSE is `git ls-files`, every file of the JavaScript/TypeScript family, tests excluded, wherever it sits, so
// a new file or directory is scanned the day it is tracked (the #356 lesson). A file not yet added to the index is not
// seen: `git add` it before trusting a green.
//
// BIDIRECTIONAL. A read no entry allows fails, and an entry that no read matches fails: an entry outlives its reason
// silently otherwise. Entries are keyed by file and by the read's text, never by line number.
//
// BLIND SPOTS. A read through an alias (`const r = civicRouter; r.dispatchMap`) or a destructuring is not seen; nor is
// a read of `civicRouter.manifest` or `CIVIC_MANIFEST`, which many modules read for the eight's own hand-written words.
// The driven tests over a pack outside the eight (`a-pack-outside-the-eight-dispatches-driven.test.ts` and the F1
// table) are what see a wrong decision whatever its spelling.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

/** What counts as a read of the static router's map. */
const READS: readonly RegExp[] = [
  /civicRouter\s*\.\s*(dispatchMap|sourceForAliasedName|aliasedMcpTools)\b/g,
  /resolveCalledName\(\s*civicRouter\b/g,
  /servedSourceMapOf\(\s*civicRouter\s*\)/g,
  /\?\?\s*civicRouter\b(?!\s*\.)/g,
];

interface Read {
  readonly file: string;
  readonly line: number;
  readonly text: string;
}

interface Allowed {
  readonly file: string;
  /** The read's text, as `READS` matches it. */
  readonly read: string;
  readonly reason: string;
}

/** The reads allowed, each with its reason. */
const ALLOWED: readonly Allowed[] = [
  {
    file: 'src/lib/mcp/tools.ts',
    read: 'civicRouter.aliasedMcpTools',
    reason:
      'The all-sources path (B2-4): with no listed set, the tools offered are the static router\'s eight, and ' +
      '`loaded-router-reaches-model.test.ts` pins them, by name and by the prompt\'s hash, against what the routes build.',
  },
  {
    file: 'src/lib/mcp/served-sources.ts',
    read: 'servedSourceMapOf(civicRouter)',
    reason:
      'The map before one is served: a browser module evaluated before the picker answers, or a test with no inventory. ' +
      'The server serves the loaded router at load (`inventory.ts`), before any route runs.',
  },
  {
    file: 'src/lib/mcp/served-sources.ts',
    read: '?? civicRouter',
    reason:
      'The dispatch router before the loader serves one, which only a test that loads no inventory reaches; a server ' +
      'that loaded the file serves its router at load, and one whose file failed its check starts no run.',
  },
];

function isSource(name: string): boolean {
  return /\.(c|m)?[jt]sx?$/.test(name) && !/\.test\.(c|m)?[jt]sx?$/.test(name);
}

/** Every tracked source file, tests excluded, with its text. */
function trackedSources(): Map<string, string> {
  const listing = execFileSync('git', ['ls-files', '-z', '--full-name'], { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const names = listing.split('\0').filter((name) => name !== '' && isSource(name) && existsSync(join(REPO_ROOT, name)));
  assert.ok(names.length > 0, 'git ls-files reported no source files: the scan has stopped measuring');
  return new Map(names.map((name) => [name, readFileSync(join(REPO_ROOT, name), 'utf8')]));
}

/** Every read in `files`. */
function scan(files: ReadonlyMap<string, string>): Read[] {
  const reads: Read[] = [];
  for (const [file, text] of files) {
    text.split('\n').forEach((lineText, index) => {
      for (const pattern of READS) {
        for (const match of lineText.matchAll(pattern)) reads.push({ file, line: index + 1, text: match[0].replace(/\s+/g, ' ').replace(/ ?\. ?/g, '.') });
      }
    });
  }
  return reads;
}

/** The check: every read is allowed, and every entry matches a read. */
function check(reads: readonly Read[], allowed: readonly Allowed[]): void {
  const unallowed = reads.filter((read) => !allowed.some((entry) => entry.file === read.file && read.text.startsWith(entry.read)));
  assert.deepEqual(
    unallowed.map((read) => `${read.file}:${read.line} ${read.text}`),
    [],
    'a module reads the static router\'s map; move it to the map in force (served-sources.ts), or list it here with its reason',
  );
  const stale = allowed.filter((entry) => !reads.some((read) => read.file === entry.file && read.text.startsWith(entry.read)));
  assert.deepEqual(stale.map((entry) => `${entry.file} ${entry.read}`), [], 'an allowed entry matches no read: remove it');
}

const FILES = trackedSources();

test('S2: no tracked module reads the static router\'s dispatch map, except the entries listed with their reasons', () => {
  check(scan(FILES), ALLOWED);
});

test('S2, shown able to fail: a planted reader of the static map fails the check', () => {
  const planted = new Map(FILES);
  planted.set('src/lib/planted-reader.ts', "import { civicRouter } from '@typedstandards/civic-typed-router';\nexport const target = civicRouter.dispatchMap.get('healthdata_gov__get_data');\n");
  assert.throws(() => check(scan(planted), ALLOWED), /planted-reader\.ts:2 civicRouter\.dispatchMap/);
  // Each of the four spellings is seen.
  for (const line of ['civicRouter.sourceForAliasedName(name)', 'resolveCalledName(civicRouter.dispatchMap, offered, name)', 'new SourceMap(servedSourceMapOf(civicRouter))', 'const r = chosen ?? civicRouter;']) {
    assert.equal(scan(new Map([['src/x.ts', line]])).length > 0, true, `the scan does not see: ${line}`);
  }
});

test('S2, shown able to fail: an allowed entry no read matches fails the check', () => {
  // Over the reads the list allows, so this test reads the second half of the check whatever the tree holds.
  const allowedReads = scan(FILES).filter((read) => ALLOWED.some((entry) => entry.file === read.file && read.text.startsWith(entry.read)));
  assert.doesNotThrow(() => check(allowedReads, ALLOWED), 'premise: the list matches the reads it allows');
  const stale: Allowed = { file: 'src/lib/mcp/registry.ts', read: 'civicRouter.dispatchMap', reason: 'planted: a reader moved off the static map' };
  assert.throws(() => check(allowedReads, [...ALLOWED, stale]), /src\/lib\/mcp\/registry\.ts civicRouter\.dispatchMap/);
});
