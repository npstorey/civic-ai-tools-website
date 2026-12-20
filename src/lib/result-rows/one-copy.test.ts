// CV-S S1 (website #857), acceptance S1-2: the rule for where a result's rows are has one copy,
// `src/lib/result-rows/rows.ts`, and no other file carries a second one.
//
// WHAT IT SCANS. The universe is derived, not listed: `git ls-files` supplies every path this repository tracks, and
// the scan reads the JavaScript/TypeScript family (/\.(c|m)?[jt]sx?$/), tests excluded, parsed as a TypeScript syntax
// tree (the `model-call-registry.test.ts` and `tool-call-senders.test.ts` precedent). That is `src/` and everything
// else tracked: `scripts/`, the root configuration. A comment is not syntax, so prose naming the rule is no copy.
//
// WHAT A COPY IS. Any of these five shapes, each one the base (`776cb7a4`) carried at a site that read rows on its own:
//   A. `Array.isArray(x.data)` or `Array.isArray(x['data'])`: the list tested at the member `data`
//      (`run-tool-loop.ts`, `raw-json.ts`, `plain-map.ts`);
//   B. a comparison with the text `'data'`: a member chosen by name (`step.ts`, writing numbered rows back);
//   C. an object literal that begins by spreading another and sets `data` to anything but an object literal: rows
//      written back at that member of a copy (`run-tool-loop.ts`, the bound's envelope);
//   D. a variable named for rows (`rows`, `kept`, `rowList`: any name containing "row") set from a member `data`
//      (`run-tool-loop.ts`);
//   E. the element test: `.every(f)` where `f` is `isRawObject` or `isRowObject`, or a function whose body holds
//      `!Array.isArray(...)`, "not a list" (`raw-json.ts`, `plain-map.ts`).
// `rows.ts` is the one file allowed to carry them, and it is checked the other way too: it must carry E and export
// `findRows`, so a move of the rule out of it fails here rather than leaving this scan with nothing to measure.
//
// RED at the base, measured by this file before any reader moved: A at `run-tool-loop.ts`, `raw-json.ts` and
// `plain-map.ts`; B at `step.ts`; C and D at `run-tool-loop.ts`; E at `raw-json.ts` (twice) and `plain-map.ts`.
//
// BLIND SPOTS. The rule written another way: the member reached through a variable key (`x[key]`), destructuring
// (`const { data } = parsed`), `Reflect.get`, or `Object.entries`; a list recognised without `Array.isArray`
// (`instanceof Array`, a `.length` test); rows written back by a spread that is not first, or by assignment
// (`copy.data = kept`); an element test written as a loop, `.some` negated, or `.filter` compared by length; a
// variable for rows with a name that does not say so. Each narrowing above (C's object literal and first spread, E's
// negation) was made to pass over an event rebuilt with an object under `data` (`scripts/layout-measure`), a trace
// event (`compare-stream/route.ts`) and a list of pairs (`cited-values/reader.ts`), none of them a result's rows. The first-element rule the base's
// `summarizeToolResult` used (`typeof rows[0] === 'object'`) has no shape of its own here: it sat beside A, which
// this scan finds. A file git does not track, and every other repository (the hub, the router, the harness), are
// outside it. What the scan cannot see, `rows.test.ts` holds by behaviour: all eight sites fed the same inputs.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const HOME = 'src/lib/result-rows/rows.ts';

function trackedSourceFiles(): string[] {
  const listing = execFileSync('git', ['ls-files', '-z', '--full-name'], { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const tracked = listing
    .split('\0')
    .filter((name) => name !== '' && /\.(c|m)?[jt]sx?$/.test(name) && !/\.test\.(c|m)?[jt]sx?$/.test(name));
  assert.ok(tracked.length > 0, 'git ls-files reported no source files: the scan has stopped measuring');
  return tracked.filter((name) => existsSync(posix.join(REPO_ROOT, name)));
}

function parse(file: string, text: string): ts.SourceFile {
  const kind = /\.tsx$/.test(file) ? ts.ScriptKind.TSX
    : /\.jsx$/.test(file) ? ts.ScriptKind.JSX
    : /\.(c|m)?ts$/.test(file) ? ts.ScriptKind.TS
    : ts.ScriptKind.JS;
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
}

/** An expression without the parentheses, `as`, `satisfies`, `!` and `<T>` wrapped around it. */
function unwrap(node: ts.Node): ts.Node {
  let at = node;
  while (ts.isParenthesizedExpression(at) || ts.isAsExpression(at) || ts.isSatisfiesExpression(at) || ts.isNonNullExpression(at) || ts.isTypeAssertionExpression(at)) at = at.expression;
  return at;
}

const isText = (node: ts.Node, text: string): boolean => (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && node.text === text;

/** Whether an expression reads the member `data`: `x.data`, `x?.data` or `x['data']`. */
function readsData(node: ts.Node): boolean {
  const at = unwrap(node);
  if (ts.isPropertyAccessExpression(at)) return at.name.text === 'data';
  if (ts.isElementAccessExpression(at)) return isText(unwrap(at.argumentExpression), 'data');
  return false;
}

const isArrayIsArray = (node: ts.CallExpression): boolean => {
  const callee = unwrap(node.expression);
  return ts.isPropertyAccessExpression(callee) && callee.name.text === 'isArray' && ts.isIdentifier(callee.expression) && callee.expression.text === 'Array';
};

/** Whether a function body holds `!Array.isArray(...)`: an element tested for not being a list. */
function refusesLists(node: ts.Node): boolean {
  let found = false;
  const visit = (n: ts.Node): void => {
    if (found) return;
    if (ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.ExclamationToken) {
      const operand = unwrap(n.operand);
      if (ts.isCallExpression(operand) && isArrayIsArray(operand)) {
        found = true;
        return;
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(node);
  return found;
}

const COMPARISONS = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken]);
const ELEMENT_TESTS = new Set(['isRawObject', 'isRowObject']);

/** Every place in a file that carries one of the five shapes, as "path:line shape". */
function copiesIn(file: string, sf: ts.SourceFile): string[] {
  const found: string[] = [];
  const at = (node: ts.Node, shape: string) => found.push(`${file}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1} ${shape}`);
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && isArrayIsArray(node) && node.arguments.length === 1 && readsData(node.arguments[0])) at(node, 'A');
    if (ts.isBinaryExpression(node) && COMPARISONS.has(node.operatorToken.kind) && (isText(unwrap(node.left), 'data') || isText(unwrap(node.right), 'data'))) at(node, 'B');
    if (ts.isObjectLiteralExpression(node) && node.properties.length > 0 && ts.isSpreadAssignment(node.properties[0])
      && node.properties.some((p) => (ts.isShorthandPropertyAssignment(p) && p.name.text === 'data')
        || (ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) && p.name.text === 'data' && !ts.isObjectLiteralExpression(unwrap(p.initializer))))) at(node, 'C');
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && /row/i.test(node.name.text) && node.initializer && readsData(node.initializer)) at(node, 'D');
    if (ts.isCallExpression(node)) {
      const callee = unwrap(node.expression);
      const test = node.arguments[0] === undefined ? undefined : unwrap(node.arguments[0]);
      if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'every' && test !== undefined
        && ((ts.isIdentifier(test) && ELEMENT_TESTS.has(test.text)) || ((ts.isArrowFunction(test) || ts.isFunctionExpression(test)) && refusesLists(test.body)))) at(node, 'E');
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

const scan = (): Map<string, string[]> => {
  const byFile = new Map<string, string[]>();
  for (const file of trackedSourceFiles()) {
    const copies = copiesIn(file, parse(file, readFileSync(posix.join(REPO_ROOT, file), 'utf8')));
    if (copies.length > 0) byFile.set(file, copies);
  }
  return byFile;
};

test('S1-2: no tracked file but rows.ts carries a copy of the rule for where a result\'s rows are', () => {
  const elsewhere = [...scan()].filter(([file]) => file !== HOME).flatMap(([, copies]) => copies);
  assert.deepEqual(elsewhere, [], `a second copy of the rule, outside ${HOME}`);
});

test('S1-2: rows.ts carries the rule, so the scan above is measuring something', () => {
  const home = scan().get(HOME) ?? [];
  assert.ok(home.some((copy) => copy.endsWith(' E')), `${HOME} carries no element test: ${JSON.stringify(home)}`);
  const sf = parse(HOME, readFileSync(posix.join(REPO_ROOT, HOME), 'utf8'));
  const exported = sf.statements.some((s) => ts.isFunctionDeclaration(s) && s.name?.text === 'findRows' && (ts.getCombinedModifierFlags(s) & ts.ModifierFlags.Export) !== 0);
  assert.ok(exported, `${HOME} does not export findRows`);
});

test('S1-2: the scan finds each shape it names (a fixture per shape, so a shape that stopped matching fails here)', () => {
  const shapes = {
    A: 'const ok = Array.isArray((parsed as { data?: unknown }).data);',
    B: 'const pick = (key: string) => key === "data";',
    C: 'const out = { ...envelope, data: kept };',
    D: 'const rows = envelope.data;',
    E: 'const all = list.every((row) => row !== null && !Array.isArray(row));',
  };
  for (const [shape, code] of Object.entries(shapes)) {
    assert.deepEqual(copiesIn('fixture.ts', parse('fixture.ts', code)).map((copy) => copy.split(' ')[1]), [shape], code);
  }
  // Not copies: a comment; a member `data` read and not tested as a list; another member; an event rebuilt with an
  // object under `data`; an element test that asks for lists.
  const near = [
    '// Array.isArray(x.data)',
    'const n = event.data;',
    'const ok = Array.isArray(data.attestations);',
    'const e2 = { ...e, data: { ...e.data, n: 1 } };',
    'const event = { type: "trace", data: traceJson, ...(kept ? { kept } : {}) };',
    'const pairs = places.every((p) => Array.isArray(p) && p.length === 2);',
  ].join('\n');
  assert.deepEqual(copiesIn('fixture.ts', parse('fixture.ts', near)), []);
});
