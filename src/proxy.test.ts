// The proxy (`src/proxy.ts`), driven: the site gate first, then host-topology
// routing for exactly the requests that reached it before the gate existed.
//
// WHY THE SECOND HALF. Until #550 the matcher alone kept `/api/`, `/_next/`,
// `/.well-known/` and three single paths away from `decideRoute` (#263: a
// redirect there breaks every cross-origin reader). The gate has to see those
// requests, so the matcher now lets them in and `bypassesHostRouting` keeps
// them out of `decideRoute`. The former matcher is written out below, compiled
// by Next's own compiler and matched the way Next's router matches it (the path
// as received, or decoded), and the two are compared path by path.
//
// NOT SEEN HERE: what Next does before and after the proxy. That is measured on
// a built server, by hand; see #550.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as nodeModule from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server.js';

const SRC = path.dirname(fileURLToPath(import.meta.url));

interface Resolved { url: string; shortCircuit?: boolean }
type Next = (specifier: string, context?: unknown) => Resolved;
const { registerHooks } = nodeModule as unknown as {
  registerHooks(hooks: { resolve(specifier: string, context: unknown, next: Next): Resolved }): void;
};
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'next/server') return next('next/server.js', context);
    if (specifier.startsWith('@/')) {
      const file = path.join(SRC, `${specifier.slice(2)}.ts`);
      if (fs.existsSync(file)) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    return next(specifier, context);
  },
});

const { NextRequest } = await import('next/server.js');
const { proxy, config } = await import('./proxy.ts');
const { bypassesHostRouting } = await import('./lib/host-routing.ts');

const env = process.env as Record<string, string | undefined>;
const SETTINGS = ['SITE_GATE_USERNAME', 'SITE_GATE_PASSWORD', 'APP_HOST', 'MARKETING_HOST', 'APP_ONLY', 'SERVE_MARKETING'];
const GATE = { SITE_GATE_USERNAME: 'reader', SITE_GATE_PASSWORD: 'made-up-value' }; // gitleaks:allow
const PASSWORD = `Basic ${Buffer.from('reader:made-up-value').toString('base64')}`; // gitleaks:allow

function drive(pathname: string, settings: Record<string, string>, init: { method?: string; host?: string; authorization?: string } = {}) {
  for (const name of SETTINGS) delete env[name];
  Object.assign(env, settings);
  const headers = new Headers({ host: init.host ?? 'www.example.test' });
  if (init.authorization) headers.set('authorization', init.authorization);
  return proxy(new NextRequest(`https://internal.test${pathname}`, { method: init.method ?? 'GET', headers }));
}
/** What the proxy told Next to do. */
function told(response: Response): string {
  if (response.headers.get('x-middleware-next') === '1') return 'serve';
  if (response.headers.has('x-middleware-rewrite')) return `rewrite ${response.status}`;
  if (response.headers.has('location')) return `redirect ${response.headers.get('location')}`;
  return `answer ${response.status}`;
}

// --- The gate ----------------------------------------------------------------------------

test('a refused request is answered here, in the ruled words, and is never stored', async () => {
  const wrong = drive('/ask', GATE);
  assert.equal(told(wrong), 'answer 401');
  assert.equal(await wrong.text(), 'This site asks for a username and password.');
  assert.equal(wrong.headers.get('www-authenticate'), 'Basic realm="This site", charset="UTF-8"');
  assert.equal(wrong.headers.get('cache-control'), 'no-store');
  assert.match(wrong.headers.get('content-type') ?? '', /^text\/plain/);

  const shut = drive('/ask', { SITE_GATE_USERNAME: 'reader' }, { authorization: PASSWORD });
  assert.equal(told(shut), 'answer 503');
  assert.equal(await shut.text(), 'This site is not available. Its access settings are incomplete.');
  assert.equal(shut.headers.get('www-authenticate'), null, 'no prompt where no password could work');
  assert.equal(shut.headers.get('cache-control'), 'no-store');

  assert.equal(told(drive('/ask', GATE, { authorization: PASSWORD })), 'serve');
  assert.equal(told(drive('/ask', {})), 'serve', 'nothing set, nothing asked');
});

test('the gate comes before host routing: a refused request learns no redirect and no withheld route', () => {
  const split = { MARKETING_HOST: 'example.test', APP_HOST: 'app.example.test' };
  for (const [pathname, host, passed] of [
    ['/', 'app.example.test', 'redirect https://internal.test/ask'],
    ['/about', 'app.example.test', 'rewrite 404'],
    ['/about', 'www.example.test', 'redirect https://example.test/about'],
  ]) {
    assert.equal(told(drive(pathname, { ...split, ...GATE }, { host })), 'answer 401', pathname);
    assert.equal(told(drive(pathname, { ...split, ...GATE }, { host, authorization: PASSWORD })), passed, pathname);
    assert.equal(told(drive(pathname, split, { host })), passed, `${pathname}, no gate`);
  }
});

test('the gate reads the request: its method, its path and its header', () => {
  const token = 'Bearer evpub_x';
  assert.equal(told(drive('/api/records', GATE, { method: 'POST', authorization: token })), 'serve');
  assert.equal(told(drive('/api/records', GATE, { method: 'PUT', authorization: token })), 'answer 401');
  assert.equal(told(drive('/api/models', GATE, { method: 'POST', authorization: token })), 'answer 401');
  assert.equal(told(drive('/api/health', GATE)), 'serve');
  assert.equal(told(drive('/api/models', GATE)), 'answer 401');
});

test('what the password opened is marked not to be stored; every other answer is left alone', () => {
  const split = { MARKETING_HOST: 'example.test', APP_HOST: 'app.example.test' };
  // Next sends a prerendered page with `s-maxage`, which lets a shared cache in
  // front keep it and hand it to a request that brought no password.
  for (const [pathname, host, outcome] of [
    ['/learn', 'example.test', 'serve'],
    ['/api/models', 'example.test', 'serve'],
    ['/file.svg', 'example.test', 'serve'],
    ['/learn', 'app.example.test', 'rewrite 404'],
    ['/', 'app.example.test', 'redirect https://internal.test/ask'],
  ]) {
    const opened = drive(pathname, { ...split, ...GATE }, { host, authorization: PASSWORD });
    assert.equal(told(opened), outcome, pathname);
    assert.equal(opened.headers.get('cache-control'), 'private, no-store', pathname);
    const noGate = drive(pathname, split, { host, authorization: PASSWORD });
    assert.equal(told(noGate), outcome, `${pathname}, no gate`);
    assert.equal(noGate.headers.get('cache-control'), null, `${pathname}, no gate`);
  }
  assert.equal(drive('/health', GATE, { authorization: PASSWORD }).headers.get('cache-control'), null, 'an open path');
});

// --- What reaches decideRoute --------------------------------------------------------------

const FORMER_MATCHER = '/((?!api/|_next/|\\.well-known/|favicon\\.ico|robots\\.txt|health$).*)';

/** Whether a matcher admits a path, as Next's router asks: as received, or decoded. */
function admits(matcher: string): (pathname: string) => boolean {
  const compiled = (pathname: string) =>
    unstable_doesMiddlewareMatch({ config: { matcher: [matcher] }, url: `https://internal.test${pathname}` });
  return (pathname) => {
    let decoded = pathname;
    try { decoded = decodeURIComponent(pathname); } catch { /* matched as received only */ }
    return compiled(pathname) || compiled(decoded);
  };
}

const PATHS = [
  '/', '/ask', '/about', '/records', '/records/a-slug', '/dashboard', '/auth/device', '/talks/x', '/settings', '/unknown',
  // Bare `/api` and `/.well-known` were never excluded: the exclusions carry a slash.
  '/api', '/api/', '/api/models', '/api/records/x/commitment', '/apiary', '/API/models', '/%61pi/models', '/api%2Fmodels',
  '/_next', '/_next/', '/_next/image', '/_next/static/chunks/a.js', '/_nextish', '/_next%2Fimage',
  '/.well-known', '/.well-known/', '/.well-known/typed-publisher.json', '/.well-knownx',
  // `favicon.ico` and `robots.txt` were not anchored; `health` was.
  '/favicon.ico', '/favicon.icox', '/favicon.ico/x', '/robots.txt', '/robots.txt.bak', '/favicon-ico', '/robotsxtxt',
  '/health', '/health/', '/health/x', '/healthcare', '/healthz', '/Health', '/%68ealth', '/health%0A',
  '/x/api/models', '/x/health', '/%', '/%zz',
];

test('decideRoute is reached by exactly the paths the former matcher admitted', () => {
  const formerly = admits(FORMER_MATCHER);
  const admitted = PATHS.filter(formerly);
  assert.ok(admitted.length > 10 && admitted.length < PATHS.length - 10, 'the table holds both kinds');
  for (const pathname of PATHS) assert.equal(!bypassesHostRouting(pathname), formerly(pathname), pathname);
});

test('a path kept from decideRoute is served on a host spelling that would redirect a page', () => {
  for (const pathname of ['/api/models', '/.well-known/x.json', '/favicon.icox', '/robots.txt.bak', '/health', '/_next/image']) {
    assert.equal(told(drive(pathname, { MARKETING_HOST: 'example.test' })), 'serve', pathname);
  }
  for (const pathname of ['/records', '/apiary', '/health/x', '/healthcare']) {
    assert.equal(told(drive(pathname, { MARKETING_HOST: 'example.test' })), `redirect https://example.test${pathname}`, pathname);
  }
});

// --- What reaches the proxy ----------------------------------------------------------------

test('the matcher admits every path but the built static files, however it is spelled', () => {
  const now = admits(config.matcher[0]);
  assert.equal(config.matcher.length, 1);
  for (const pathname of PATHS) {
    assert.equal(now(pathname), !pathname.startsWith('/_next/static/'), pathname);
  }
  for (const pathname of ['/_next/static', '/_next/staticx/a', '/_next%2Fstatic/a', '/%5Fnext/static/a', '/_NEXT/static/a', '/x/_next/static/a']) {
    assert.equal(now(pathname), true, pathname);
  }
});
