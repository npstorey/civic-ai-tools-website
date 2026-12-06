/**
 * The requirement this file guards: a withdrawn consent holds on every route that sends a question, or text from it,
 * to the AI provider. Every such route reads the consent in force before any request to the provider.
 *
 * THE CLASS IS DERIVED, NOT LISTED. A list of routes is true on the day it is written and silent the day a route is
 * added. So the class is computed from the tree each run:
 *   - the universe is `git ls-files`: every tracked JavaScript/TypeScript source that is not a test, wherever it sits
 *     (the same universe as `src/lib/model-loop/model-call-registry.test.ts`);
 *   - a MODEL FILE is a file in that universe whose code, comments removed, calls `chat.completions.create(`. The
 *     client's constructor is not a send, so the module that builds the client is not one: nearly every module reads
 *     its configuration;
 *   - an ENTRY is every `route`, `page` and `layout` file under `src/app`, and every file whose first statement is the
 *     `'use server'` directive;
 *   - an entry is IN THE CLASS when its runtime import closure reaches a model file. Edges are static imports,
 *     re-exports, `import()` and `require()` with a literal specifier, `@/` resolved to `src/`. `import type` and
 *     `export type` are not edges: they are erased at compile time.
 *
 * WHAT "READS THE CONSENT IN FORCE" MEANS HERE. The entry's own code imports the consent gate
 * (`src/lib/sources/consent-gate.ts`) and calls one of its readers: every function that module exports whose name
 * ends in `onsentInForce`, derived from the module's text, so a reader added there is accepted and a reader removed
 * there stops being accepted. An entry that only re-exports another module's handler (an alias address) reads it when
 * every module it re-exports from reads it.
 *
 * EXCEPTIONS are listed below, each with its reason, and checked in both directions, as the registry test checks its
 * lists: an exception that no longer reaches a model file, or that now reads the consent, is a false statement about
 * the tree and fails.
 *
 * BLIND SPOTS, stated so no reader has to infer them.
 *   - A module named by a non-literal specifier (`import(name)`), or a call made through a function passed in at run
 *     time, is not an edge: an entry that reaches a model file only that way is not seen.
 *   - A model request made by any means other than `chat.completions.create(` (a hand-built `fetch` to the provider, a
 *     different client method) is not a model file here.
 *   - "Reads" is a call in the entry's own source, not its position: that the read comes BEFORE the first request to
 *     the provider, and that its refusal is answered, is driven in the route tests, not read here.
 *   - A file that is not tracked (`git add` it) is not in the universe; a tracked file deleted from the working tree is
 *     skipped. If git cannot answer, the scan throws rather than narrowing.
 *
 * Run with: npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const GATE_FILE = 'src/lib/sources/consent-gate.ts';
const SEND = /chat\.completions\.create\s*\(/;

/**
 * Entries that reach a model file and send nothing to the AI provider, each with the reason. Checked in both
 * directions below.
 */
const SENDS_NOTHING: Record<string, string> = {
  'src/app/(app)/evidence/[slug]/page.tsx':
    'The record page reads stored evaluations only (`loadEvaluationViews`); it calls no model and sends nothing.',
  'src/app/(app)/records/[slug]/page.tsx':
    'The second address of the same record page, by re-export: it reads stored evaluations only and sends nothing.',
};

const SOURCE = /\.(c|m)?[jt]sx?$/;
const TEST_FILE = /\.test\.(c|m)?[jt]sx?$/;
const ENTRY = /^src\/app\/.*\/(route|page|layout)\.(t|j)sx?$|^src\/app\/(page|layout)\.(t|j)sx?$/;
const USE_SERVER = /^\s*['"]use server['"]/;
const IMPORT = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|require\s*\(\s*['"]([^'"]+)['"]\s*\)|^\s*import\s*['"]([^'"]+)['"]/gm;
const TYPE_ONLY = /^(import|export)\s+type\s/;
const EXTENSIONS = ['', '.ts', '.tsx', '.js', '.mjs', '.cjs', '.jsx', '/index.ts', '/index.tsx', '/index.js'];
const PURE_REEXPORT = /^(?:export\s*\{[^}]*\}\s*from\s*['"][^'"]+['"]\s*;?\s*)+$/;

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

interface Tree {
  code: Map<string, string>;
  deps: Map<string, string[]>;
  sinks: Set<string>;
  entries: string[];
  readers: string[];
}

function readTree(): Tree {
  const listing = execFileSync('git', ['ls-files', '-z', '--full-name'], { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const tracked = listing.split('\0').filter((f) => f !== '' && SOURCE.test(f) && !TEST_FILE.test(f) && existsSync(posix.join(REPO_ROOT, f)));
  assert.ok(tracked.length > 0, 'git ls-files listed no source file: the scan has stopped measuring');
  const known = new Set(tracked);
  const code = new Map(tracked.map((f) => [f, stripComments(readFileSync(posix.join(REPO_ROOT, f), 'utf8'))]));
  const resolve = (from: string, spec: string): string | null => {
    let base: string;
    if (spec.startsWith('@/')) base = posix.join('src', spec.slice(2));
    else if (spec.startsWith('.')) base = posix.normalize(posix.join(posix.dirname(from), spec));
    else return null;
    for (const ext of EXTENSIONS) if (known.has(base + ext)) return base + ext;
    return null;
  };
  const deps = new Map<string, string[]>();
  for (const [file, text] of code) {
    const out = new Set<string>();
    for (const m of text.matchAll(IMPORT)) {
      if (TYPE_ONLY.test(m[0])) continue;
      const spec = m[1] ?? m[2] ?? m[3] ?? m[4];
      const target = spec ? resolve(file, spec) : null;
      if (target && target !== file) out.add(target);
    }
    deps.set(file, [...out].sort());
  }
  const sinks = new Set([...code].filter(([, text]) => SEND.test(text)).map(([f]) => f));
  const entries = tracked.filter((f) => ENTRY.test(f) || USE_SERVER.test(code.get(f) ?? '')).sort();
  const gate = code.get(GATE_FILE);
  assert.ok(gate !== undefined, `${GATE_FILE} is not tracked: the guard has no gate to read`);
  const readers = [...gate.matchAll(/export\s+(?:async\s+)?function\s+(\w*onsentInForce)\s*\(/g)].map((m) => m[1]).sort();
  return { code, deps, sinks, entries, readers };
}

function reachesSink(tree: Tree, entry: string): boolean {
  const seen = new Set([entry]);
  const queue = [entry];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (tree.sinks.has(cur)) return true;
    for (const d of tree.deps.get(cur) ?? []) if (!seen.has(d)) { seen.add(d); queue.push(d); }
  }
  return false;
}

function readsConsent(tree: Tree, file: string, seen = new Set<string>()): boolean {
  if (seen.has(file)) return false;
  seen.add(file);
  const text = tree.code.get(file) ?? '';
  const deps = tree.deps.get(file) ?? [];
  const calls = tree.readers.some((name) => new RegExp(`\\b${name}\\s*\\(`).test(text));
  if (deps.includes(GATE_FILE) && calls) return true;
  if (PURE_REEXPORT.test(text.trim()) && deps.length > 0) return deps.every((d) => readsConsent(tree, d, seen));
  return false;
}

function theClass(tree: Tree): { members: string[]; ungated: string[]; gated: string[] } {
  const members = tree.entries.filter((e) => reachesSink(tree, e));
  const gated = members.filter((e) => readsConsent(tree, e));
  const ungated = members.filter((e) => !gated.includes(e) && !(e in SENDS_NOTHING));
  return { members, ungated, gated };
}

test('a withdrawn consent holds on every route that sends a question, or text from it, to the AI provider: every entry that reaches a model file reads the consent in force', () => {
  const tree = readTree();
  assert.ok(tree.sinks.size > 0, 'no model file found: the scan has stopped measuring');
  assert.ok(tree.entries.length > 0, 'no entry found: the scan has stopped measuring');
  assert.ok(tree.readers.includes('consentInForce'), `premise: the gate exports its reader, found ${JSON.stringify(tree.readers)}`);
  const { members, ungated, gated } = theClass(tree);
  console.log(`# consent-route-class sinks=${JSON.stringify([...tree.sinks].sort())} readers=${JSON.stringify(tree.readers)}`);
  console.log(`# consent-route-class members=${members.length} gated=${gated.length} excepted=${members.filter((m) => m in SENDS_NOTHING).length}`);
  assert.ok(gated.length > 0, 'no member reads the consent in force: the reader is not being recognised');
  assert.deepEqual(
    ungated,
    [],
    `these entries reach a file that calls the model and read no consent in force: ${JSON.stringify(ungated)}. ` +
      `Read it (a reader exported by ${GATE_FILE}) before any request to the provider, or, for an entry that sends ` +
      'nothing, list it in SENDS_NOTHING with its reason.',
  );
});

test('each entry listed as sending nothing still reaches a model file, still reads no consent, and carries its reason', () => {
  const tree = readTree();
  const { members } = theClass(tree);
  for (const [entry, reason] of Object.entries(SENDS_NOTHING)) {
    assert.ok(reason.trim().length > 0, `${entry} is listed without a reason`);
    assert.ok(tree.entries.includes(entry), `${entry} is listed but is not a tracked entry: remove it`);
    assert.ok(members.includes(entry), `${entry} is listed but no longer reaches a model file: remove it`);
    assert.ok(!readsConsent(tree, entry), `${entry} is listed but now reads the consent in force: remove it`);
  }
});
