// S6 B3, the seat's ruling 1 on leg 2 (npstorey/civic-ai-tools#346): `setInventoryForTests` is test-only.
//
// THE PROPERTY. `setInventoryForTests` (`inventory.ts`) loads a document in place of the inventory file and can narrow
// what the app admits (`admit`). Tests use it to keep a mechanism at a fixed eight-entry inventory where the count is
// not the test's subject (the E8 restatements). An app module that called it would change what every route offers,
// dispatches and states as considered, without the file changing. So no tracked module calls or imports it except the
// module that defines it, a test, or a test's fixture.
//
// WHAT COUNTS AS A USE: the identifier `setInventoryForTests` anywhere in a file's code, comments removed. That covers a
// named import, a namespace call (`inventory.setInventoryForTests(…)`), a re-export and a destructuring.
//
// THE UNIVERSE is `git ls-files`, every file of the JavaScript/TypeScript family, wherever it sits (wider than `src/`,
// the #356 lesson). Exempt: the defining module (`src/lib/mcp/inventory.ts`); tests (`*.test.*`); a test's fixture
// (a file under a `fixtures/` directory, or one named `*-fixture.*` or `*test-helpers.*`). A file not yet added to the
// index is not seen: `git add` it before trusting a green.
//
// BIDIRECTIONAL. The definer must still define it: if the hook is renamed or moved, this test fails rather than passing
// over a name nothing carries.
//
// BLIND SPOTS. A use through a computed name (`inventory['setInventory' + 'ForTests']`) is not seen, and neither is a
// module named like a fixture that is not one.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const DEFINER = 'src/lib/mcp/inventory.ts';
const HOOK = /\bsetInventoryForTests\b/;

function isCode(name: string): boolean {
  return /\.(c|m)?[jt]sx?$/.test(name);
}

/** A test, or a test's fixture: exempt from the scan. */
function isTestOrFixture(name: string): boolean {
  return /\.test\.(c|m)?[jt]sx?$/.test(name) || /(^|\/)fixtures\//.test(name) || /(-fixture|test-helpers)\.(c|m)?[jt]sx?$/.test(name);
}

/** The text with its comments removed (line and block), so a comment that names the hook is not a use. */
function withoutComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');
}

/** Every tracked code file, with its text. */
function trackedCode(): Map<string, string> {
  const listing = execFileSync('git', ['ls-files', '-z', '--full-name'], { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const names = listing.split('\0').filter((name) => name !== '' && isCode(name) && existsSync(join(REPO_ROOT, name)));
  assert.ok(names.length > 0, 'git ls-files reported no code files: the scan has stopped measuring');
  return new Map(names.map((name) => [name, readFileSync(join(REPO_ROOT, name), 'utf8')]));
}

/** The files, other than the definer, a test or a fixture, that use the hook. */
function users(files: ReadonlyMap<string, string>): string[] {
  return [...files]
    .filter(([name, text]) => name !== DEFINER && !isTestOrFixture(name) && HOOK.test(withoutComments(text)))
    .map(([name]) => name)
    .sort();
}

function check(files: ReadonlyMap<string, string>): void {
  assert.ok(HOOK.test(withoutComments(files.get(DEFINER) ?? '')), `${DEFINER} no longer defines setInventoryForTests: move this scan with it`);
  assert.deepEqual(users(files), [], 'an app module uses setInventoryForTests, the test-only inventory hook');
}

const FILES = trackedCode();

test('setInventoryForTests: no tracked module uses it but its definer, a test or a test fixture', () => {
  check(FILES);
});

test('setInventoryForTests, shown able to fail: a planted app module that uses it fails the check', () => {
  const spellings = [
    "import { setInventoryForTests } from './inventory.ts';\nsetInventoryForTests(null);\n",
    "import * as inventory from '@/lib/mcp/inventory';\nexport function reset() { inventory.setInventoryForTests(null); }\n",
    "export { setInventoryForTests } from './inventory.ts';\n",
    "import * as inventory from './inventory.ts';\nconst { setInventoryForTests } = inventory;\n",
  ];
  for (const text of spellings) {
    const planted = new Map(FILES);
    planted.set('src/lib/planted-app-module.ts', text);
    assert.throws(() => check(planted), /planted-app-module\.ts/, `the scan does not see: ${text}`);
  }
  // A comment that names it is not a use; a test or a fixture that uses it is exempt.
  const exempt = new Map(FILES);
  exempt.set('src/lib/commented.ts', '// setInventoryForTests is the hook\n/* setInventoryForTests */\nexport const x = 1;\n');
  exempt.set('src/lib/planted.test.ts', "import * as inventory from './mcp/inventory.ts';\ninventory.setInventoryForTests(null);\n");
  exempt.set('src/lib/fixtures/planted.ts', "import { setInventoryForTests } from '../mcp/inventory.ts';\n");
  assert.doesNotThrow(() => check(exempt));
});

test('setInventoryForTests, shown able to fail: a definer that no longer defines it fails the check', () => {
  const renamed = new Map(FILES);
  renamed.set(DEFINER, (FILES.get(DEFINER) ?? '').replaceAll('setInventoryForTests', 'loadInventoryInPlaceForTests'));
  assert.throws(() => check(renamed), /no longer defines setInventoryForTests/);
});
