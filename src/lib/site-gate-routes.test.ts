// The site gate against the route tree (#550): what a request carrying only a
// Bearer header reaches, over every page and route file there is.
//
// TWO CLAIMS.
//   1. With the gate on, a request with a well-formed publishing token and no
//      password passes on exactly the methods and routes written out in PASSES
//      below. The routes are read from the tree, so a route added later is
//      asked the same question with no edit here, and passes only if someone
//      adds it to the list. All seven methods are asked, whatever the file
//      exports: Next answers HEAD and OPTIONS for routes that export neither.
//   2. A route the gate leaves to its own token check makes one. Its handler is
//      parsed, and must refuse a caller `resolveRequestUser` did not name, or a
//      header that is not `Bearer <CRON_SECRET>`.
// Each claim is followed by a planted case that breaks it.
//
// BLIND SPOTS. The second claim reads a shape, not a run: a handler that did
// work before its check would still pass. The routes' own suites drive them.
// A dynamic segment is asked with one plain value.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { OWN_CHECK_ROUTES, decideSiteGate, type SiteGate } from './site-gate.ts';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'app');
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
const ON: SiteGate = { state: 'on', username: 'reader', password: 'made-up-value' }; // gitleaks:allow
const TOKEN = 'Bearer evpub_abc123';

// --- The tree ----------------------------------------------------------------------------

/** Every address the tree answers, `[slug]` kept as written; groups and slots carry no segment. */
function routesOf(root: string): string[] {
  const found = new Set<string>();
  for (const entry of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/^(route|page)\.(ts|tsx|js|jsx)$/.test(entry.name)) continue;
    const segments = path.relative(root, entry.parentPath).split(path.sep).filter(Boolean);
    if (segments.some((s) => s.startsWith('(.'))) continue; // an intercepting route has the address it intercepts
    found.add(`/${segments.filter((s) => !/^[(@]/.test(s)).join('/')}`);
  }
  return [...found].sort();
}
const addressed = (route: string) => route.replace(/\[[^\]]+\]/g, 'a-slug');

type Decide = typeof decideSiteGate;
function passing(routes: string[], decide: Decide): string[] {
  return routes
    .flatMap((route) => METHODS.map((method) => ({ route, method })))
    .filter(({ route, method }) => decide({ method, pathname: addressed(route), authorization: TOKEN }, ON).kind === 'pass')
    .map(({ route, method }) => `${method} ${route}`)
    .sort();
}

const everyMethod = (route: string) => METHODS.map((method) => `${method} ${route}`);
const PASSES = [
  ...everyMethod('/health'), ...everyMethod('/api/health'), ...everyMethod('/.well-known/typed-publisher.json'),
  'POST /api/auth/device/code', 'POST /api/auth/device/token',
  'POST /api/records', 'POST /api/evidence', 'POST /api/records/[slug]/publish', 'POST /api/evidence/[slug]/publish',
  'POST /api/blob/upload-token', 'GET /api/cron/blob-gc',
].sort();

test('a Bearer header alone passes on the listed routes and on no other in the tree', () => {
  const routes = routesOf(APP);
  assert.ok(routes.includes('/ask') && routes.includes('/api/compare-stream') && routes.includes('/'), 'the walk found the tree');
  assert.ok(routes.length > 60, `only ${routes.length} routes found`);
  assert.deepEqual(passing(routes, decideSiteGate), PASSES);
});

test('planted: a new route is refused, and one the gate would let through is reported', () => {
  const planted = [...routesOf(APP), '/api/new-thing', '/api/records/[slug]/publish-all'];
  assert.deepEqual(passing(planted, decideSiteGate), PASSES, 'a new route needs no edit here to be refused');
  const open = passing([...planted, '/.well-known/new-thing.json'], decideSiteGate);
  assert.equal(open.length, PASSES.length + METHODS.length, 'a new route under an open prefix is not on the list');
  const lax: Decide = (request, gate) => (request.authorization?.startsWith('Bearer ') ? { kind: 'pass', by: 'own-check' } : decideSiteGate(request, gate));
  assert.ok(passing(planted, lax).includes('POST /api/new-thing'), 'a gate that took any Bearer header is seen');
});

// --- The listed routes' own checks ----------------------------------------------------------

/** The function a route file exports under this method, followed through a re-export. */
function handlerOf(source: string, method: string, read: (specifier: string) => string): ts.Node | null {
  const file = ts.createSourceFile('route.ts', source, ts.ScriptTarget.Latest, true);
  for (const statement of file.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === method) return statement.body ?? null;
    if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && statement.exportClause && ts.isNamedExports(statement.exportClause)
      && statement.exportClause.elements.some((e) => e.name.text === method && !e.propertyName)) {
      return handlerOf(read((statement.moduleSpecifier as ts.StringLiteral).text), method, read);
    }
  }
  return null;
}
function* nodes(root: ts.Node): Generator<ts.Node> {
  yield root;
  for (const child of root.getChildren()) yield* nodes(child);
}
/** An `if` in this handler with exactly this condition, whose branch returns or throws. */
function refusesWhen(handler: ts.Node, condition: string): boolean {
  return [...nodes(handler)].some((node) => ts.isIfStatement(node) && node.expression.getText() === condition
    && [...nodes(node.thenStatement)].some((inner) => ts.isReturnStatement(inner) || ts.isThrowStatement(inner)));
}
/** The name a `const` in this handler gives to this expression. */
function nameOf(handler: ts.Node, expression: string): string | null {
  for (const node of nodes(handler)) {
    if (ts.isVariableDeclaration(node) && node.initializer?.getText() === expression) return node.name.getText();
  }
  return null;
}
function checksItsToken(source: string, method: string, token: 'publish' | 'any', read: (specifier: string) => string): boolean {
  const handler = handlerOf(source, method, read);
  if (!handler) return false;
  if (token === 'publish') {
    const caller = nameOf(handler, 'await resolveRequestUser(request)');
    return caller !== null && refusesWhen(handler, `!${caller}`);
  }
  const secret = nameOf(handler, 'process.env.CRON_SECRET');
  const header = nameOf(handler, "request.headers.get('authorization')");
  return secret !== null && header !== null && refusesWhen(handler, `!${secret} || ${header} !== \`Bearer \${${secret}}\``);
}

const readApp = (specifier: string) => fs.readFileSync(path.join(APP, `${specifier.replace(/^@\/app\//, '')}.ts`), 'utf8');
const sourceOf = (route: string) => readApp(`@/app${route}/route`);

test('every route left to its own check exists, and refuses a caller its check does not name', () => {
  assert.equal(OWN_CHECK_ROUTES.length, 6);
  for (const { method, route, token } of OWN_CHECK_ROUTES) {
    assert.equal(checksItsToken(sourceOf(route), method, token, readApp), true, `${method} ${route}`);
  }
});

test('planted: a listed route that stops checking is reported', () => {
  for (const { method, route, token } of OWN_CHECK_ROUTES) {
    // The change is made in the file that holds the handler, which a re-export reaches.
    const without = (source: string) => (token === 'publish'
      ? source.replaceAll('await resolveRequestUser(request)', "{ userId: 'x' }")
      : source.replaceAll('process.env.CRON_SECRET', "'fixed'"));
    const read = (specifier: string) => without(readApp(specifier));
    assert.equal(checksItsToken(without(sourceOf(route)), method, token, read), false, `${method} ${route}`);
  }
  const ignored = sourceOf('/api/blob/upload-token').replace('if (!auth)', 'if (false)');
  assert.equal(checksItsToken(ignored, 'POST', 'publish', readApp), false, 'called, and its answer ignored');
  assert.equal(checksItsToken('export const x = 1;', 'POST', 'publish', readApp), false, 'no handler at all');
});
