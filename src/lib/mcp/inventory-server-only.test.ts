// S6 B1, B1-file "server only" (npstorey/civic-ai-tools#346; Q1 = A as R2 rules it): no `'use client'` module reaches
// the inventory loader or the inventory file, by any chain of imports. The file is 324,955 bytes and a bundled JSON
// import, so a client module that reached the loader would ship it to the browser. `server-only` is not installed, so
// this walk is the guard.
//
// WHAT IS WALKED. The universe is derived, not listed: `git ls-files src`, every tracked file whose name ends in
// .ts, .tsx, .js, .jsx or .mjs and is not a test. A module is a client module when its first statement is the
// `'use client'` directive. From each client module the walk follows every import that is bundled: a static `import`
// whose clause is not type-only (a named import whose every specifier is `type` is type-only), a side-effect import, an
// `export … from` that is not type-only, and a dynamic `import()` with a string literal (Next bundles its target as a
// chunk). `@/` resolves to `src/`; a relative specifier resolves with or without its extension. A module the walk
// reaches is a finding when it is the loader (`src/lib/mcp/inventory.ts`) or any file under `src/lib/mcp/inventory/`.
//
// WHAT MAKES IT ABLE TO FAIL. The same walk runs first over the real tree with one planted line: a client module
// (`src/components/sources/useSourceConsent.ts`) given a value import of a module that imports the loader, read from
// the planted text instead of the disk. It must report that client module, and every client module that reaches it.
//
// BLIND SPOTS, stated. A `require()`, an `import()` whose argument is not a string literal, and an import from a
// package are not followed. A file not yet `git add`ed is not in the universe until it is staged.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const LOADER = 'src/lib/mcp/inventory.ts';
const FILE_DIR = 'src/lib/mcp/inventory/';
const SOURCE = /\.(ts|tsx|js|jsx|mjs)$/;
const TEST = /\.test\.(ts|tsx|js|jsx|mjs)$/;

function tracked(): string[] {
  const out = execFileSync('git', ['ls-files', '-z', '--', 'src'], { cwd: REPO, encoding: 'utf8' });
  return out.split('\0').filter((f) => f.length > 0);
}

const ALL = tracked();
const FILES = new Set(ALL);
const MODULES = ALL.filter((f) => SOURCE.test(f) && !TEST.test(f));

function resolve(from: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith('@/')) base = path.posix.join('src', specifier.slice(2));
  else if (specifier.startsWith('.')) base = path.posix.normalize(path.posix.join(path.posix.dirname(from), specifier));
  else return null;
  const candidates = [base, ...['.ts', '.tsx', '.js', '.jsx', '.mjs'].map((e) => base + e), ...['/index.ts', '/index.tsx', '/index.js'].map((e) => base + e)];
  for (const candidate of candidates) if (FILES.has(candidate)) return candidate;
  return null;
}

interface Parsed { client: boolean; deps: string[] }

/** Whether a module is a client module, and the local files it bundles. */
function parse(file: string, text: string): Parsed {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const first = sf.statements[0];
  const client = first !== undefined && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) && first.expression.text === 'use client';
  const deps = new Set<string>();
  const add = (specifier: string) => {
    const resolved = resolve(file, specifier);
    if (resolved !== null) deps.add(resolved);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      let bundled = true;
      if (clause) {
        if (clause.isTypeOnly) bundled = false;
        else if (!clause.name && clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
          const elements = clause.namedBindings.elements;
          if (elements.length > 0 && elements.every((e) => e.isTypeOnly)) bundled = false;
        }
      }
      if (bundled) add(node.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) && !node.isTypeOnly) {
      add(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) {
      add(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return { client, deps: [...deps] };
}

const isInventory = (file: string) => file === LOADER || file.startsWith(FILE_DIR);

/** Every client module that reaches the loader or the file, with one chain each. */
function findings(read: (file: string) => string): Array<{ client: string; chain: string[] }> {
  const parsed = new Map<string, Parsed>();
  const parsedOf = (file: string): Parsed => {
    let p = parsed.get(file);
    if (!p) {
      p = SOURCE.test(file) ? parse(file, read(file)) : { client: false, deps: [] };
      parsed.set(file, p);
    }
    return p;
  };
  const out: Array<{ client: string; chain: string[] }> = [];
  for (const file of MODULES) {
    if (!parsedOf(file).client) continue;
    const parent = new Map<string, string | null>([[file, null]]);
    const queue = [file];
    let hit: string | null = null;
    while (queue.length > 0 && hit === null) {
      const current = queue.shift()!;
      if (isInventory(current)) { hit = current; break; }
      for (const dep of parsedOf(current).deps) {
        if (!parent.has(dep)) { parent.set(dep, current); queue.push(dep); }
      }
    }
    if (hit !== null) {
      const chain: string[] = [];
      for (let at: string | null = hit; at !== null; at = parent.get(at) ?? null) chain.unshift(at);
      out.push({ client: file, chain });
    }
  }
  return out;
}

const onDisk = (file: string) => fs.readFileSync(path.join(REPO, file), 'utf8');

test('server only: premise: the loader and the file are tracked, and the universe holds client modules', () => {
  assert.ok(FILES.has(LOADER), `${LOADER} is not tracked`);
  assert.ok(ALL.some((f) => f.startsWith(FILE_DIR) && f.endsWith('.json')), `no file is tracked under ${FILE_DIR}`);
  const clients = MODULES.filter((f) => parse(f, onDisk(f)).client);
  assert.ok(clients.length >= 90, `only ${clients.length} client modules`);
});

test('server only, shown able to fail: one planted client import of a module that imports the loader is found', () => {
  const PLANTED_IN = 'src/components/sources/useSourceConsent.ts';
  const VIA = 'src/lib/mcp/routing-mode.ts';
  assert.ok(FILES.has(PLANTED_IN) && parse(PLANTED_IN, onDisk(PLANTED_IN)).client, `premise: ${PLANTED_IN} is a client module`);
  const plantedVia = `import { loadedInventory } from '@/lib/mcp/inventory';\n${onDisk(VIA)}`;
  const plantedClient = `${onDisk(PLANTED_IN)}\nimport '@/lib/mcp/routing-mode';\n`;
  const found = findings((file) => (file === VIA ? plantedVia : file === PLANTED_IN ? plantedClient : onDisk(file)));
  const mine = found.find((f) => f.client === PLANTED_IN);
  assert.ok(mine, `the planted import was not found: ${JSON.stringify(found.map((f) => f.client))}`);
  assert.deepEqual(mine!.chain, [PLANTED_IN, VIA, LOADER]);
  assert.ok(found.length > 1, 'premise: the client modules that import the planted one reach the loader too');
});

test('server only: no \'use client\' module reaches the inventory loader or the file, by any chain of imports', () => {
  const found = findings(onDisk);
  assert.deepEqual(found.map((f) => f.chain.join(' -> ')), []);
});
