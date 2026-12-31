// The site gate's decision (`src/lib/site-gate.ts`, #550): which settings turn
// it on, which requests it checks, and what it answers. Every allowed case sits
// beside a refused twin that differs from it in one respect.
//
// The proxy that applies the decision is driven in `src/proxy.test.ts`, and the
// route tree is walked in `src/lib/site-gate-routes.test.ts`.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  askSignedOutInForce,
  decideSiteGate,
  hidesComparison,
  readSiteGate,
  readSwitch,
  type GateRequest,
  type SiteGate,
} from './site-gate.ts';
import { parseBearerHeader } from './bearer-header.ts';

const NAME = 'reader';
const PASS = 'pa:ss wörd-1'; // a colon, an inner space and a non-ASCII letter: all allowed in a password
const ENV = { SITE_GATE_USERNAME: NAME, SITE_GATE_PASSWORD: PASS };
const ON: SiteGate = { state: 'on', username: NAME, password: PASS };
const SHUT: SiteGate = { state: 'misconfigured', names: ['SITE_GATE_PASSWORD'] };

const basic = (username: string, password: string, scheme = 'Basic') =>
  `${scheme} ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`;
const ask = (pathname: string, authorization: string | null = null, method = 'GET'): GateRequest => ({ method, pathname, authorization });

const passes = (request: GateRequest, gate: SiteGate, by: string, note?: string) =>
  assert.deepEqual(decideSiteGate(request, gate), { kind: 'pass', by }, note ?? `${request.method} ${request.pathname}`);
const refuses = (request: GateRequest, gate: SiteGate, status: 401 | 503, note?: string) =>
  assert.deepEqual(decideSiteGate(request, gate), { kind: 'refuse', status }, note ?? `${request.method} ${request.pathname}`);

// --- The settings ----------------------------------------------------------------------

test('both settings turn the gate on; neither leaves it off', () => {
  assert.deepEqual(readSiteGate(ENV), ON);
  assert.deepEqual(readSiteGate({}), { state: 'off' });
});

test('every half-set or malformed pair is misconfigured, and names what to fix', () => {
  const U = 'SITE_GATE_USERNAME';
  const P = 'SITE_GATE_PASSWORD';
  const rows: [string | undefined, string | undefined, string[]][] = [
    [NAME, undefined, [P]],
    [NAME, '', [P]],
    [NAME, '  ', [P]],
    [undefined, PASS, [U]],
    ['', PASS, [U]],
    ['\t', PASS, [U]],
    ['', '', [U, P]],
    // One name present and empty, the other absent: configured, and neither is good.
    ['', undefined, [U, P]],
    [undefined, '', [U, P]],
    ['rea:der', PASS, [U]],
    [' reader', PASS, [U]],
    ['reader ', PASS, [U]],
    [NAME, ' pass', [P]],
    [NAME, 'pass ', [P]],
    [NAME, 'pass\n', [P]],
    ['rea:der', 'pass\n', [U, P]],
  ];
  for (const [username, password, names] of rows) {
    const env: Record<string, string> = {};
    if (username !== undefined) env[U] = username;
    if (password !== undefined) env[P] = password;
    assert.deepEqual(readSiteGate(env), { state: 'misconfigured', names }, JSON.stringify(env));
    refuses(ask('/ask', basic(username ?? '', password ?? '')), readSiteGate(env), 503, `refused with ${JSON.stringify(env)}`);
  }
});

// --- The password ----------------------------------------------------------------------

test('the right username and password pass; each wrong or undecodable pair is refused', () => {
  passes(ask('/ask', basic(NAME, PASS)), ON, 'password');
  passes(ask('/ask', basic(NAME, PASS, 'basic')), ON, 'password', 'the scheme is case-insensitive');
  passes(ask('/ask', basic(NAME, PASS, 'BASIC')), ON, 'password', 'the scheme is case-insensitive');
  const good = basic(NAME, PASS).slice('Basic '.length);
  const refused: [string, string | null][] = [
    ['no header', null],
    ['an empty header', ''],
    ['wrong password', basic(NAME, `${PASS}x`)],
    ['wrong username', basic('Reader', PASS)],
    ['both wrong', basic('x', 'y')],
    ['empty password', basic(NAME, '')],
    ['the pair swapped', basic(PASS, NAME)],
    ['no colon', `Basic ${Buffer.from(`${NAME}${PASS}`).toString('base64')}`],
    ['not base64', 'Basic %%%%'],
    ['scheme alone', 'Basic'],
    ['the pair, then another word', `Basic ${good} x`],
    ['two headers joined', `Basic ${good}, Basic ${good}`],
    ['another scheme', `Digest ${good}`],
    ['the pair as a Bearer token', `Bearer ${good}`],
  ];
  for (const [what, header] of refused) refuses(ask('/ask', header), ON, 401, what);
});

// --- What stays open -------------------------------------------------------------------

test('the open paths answer with the gate on and with it misconfigured; their near spellings are checked', () => {
  const open: [string, string?][] = [
    ['/health'], ['/api/health'], ['/favicon.ico'], ['/robots.txt'], ['/health', 'HEAD'],
    ['/.well-known/typed-publisher.json'], ['/.well-known/a/b.json'],
    ['/_next/static/chunks/main.js'],
    ['/api/auth/device/code', 'POST'], ['/api/auth/device/token', 'POST'],
  ];
  const checked: [string, string?][] = [
    ['/health/x'], ['/healthz'], ['/health/'], ['/HEALTH'], ['/%68ealth'], ['/api/healthz'], ['/api/health/x'], ['/api/Health'],
    ['/favicon.icox'], ['/favicon.ico/x'], ['/robots.txt.bak'], ['/Robots.txt'],
    ['/.well-known'], ['/.well-knownx/a'], ['/.Well-known/a'],
    ['/.well-known/../ask'], ['/.well-known/%2e%2e/ask'], ['/.well-known/..%2fask'], ['/.well-known/a\\b'], ['/.well-known//ask'],
    ['/_next/static'], ['/_next/staticx/a'], ['/_next/static/../ask'], ['/_next/static/..%2fask'],
    ['/_next/image'], ['/_next/data/build/ask.json'],
    ['/api/auth/device/code'], ['/api/auth/device/code', 'OPTIONS'], ['/api/auth/device/token', 'GET'], ['/api/auth/device/token/', 'POST'],
    ['/api/auth/device/lookup'], ['/api/auth/device/approve', 'POST'],
    ['/'], ['/ask'], ['/ask', 'HEAD'], ['/ask', 'OPTIONS'], ['/ask', 'POST'], ['/api/models'], ['/api/auth/session'],
    ['/bpmn/mcp-query-flow.bpmn'], ['/icon.svg'], ['/apple-icon.png'],
  ];
  for (const [path, method] of open) {
    passes(ask(path, null, method), ON, 'open');
    passes(ask(path, null, method), SHUT, 'open');
  }
  for (const [path, method] of checked) {
    refuses(ask(path, null, method), ON, 401);
    refuses(ask(path, basic(NAME, PASS), method), SHUT, 503);
    passes(ask(path, basic(NAME, PASS), method), ON, 'password');
  }
});

// --- The token callers -----------------------------------------------------------------

test('a publishing token reaches the publishing routes only, by their own method', () => {
  const token = 'Bearer evpub_abcDEF123';
  const listed = ['/api/records', '/api/evidence', '/api/records/a-slug_1/publish', '/api/evidence/a-slug_1/publish', '/api/blob/upload-token'];
  for (const path of listed) {
    passes(ask(path, token, 'POST'), ON, 'own-check');
    for (const method of ['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'post']) refuses(ask(path, token, method), ON, 401);
    refuses(ask(path, null, 'POST'), ON, 401, `${path} with no header`);
    refuses(ask(path, 'Bearer other_abc', 'POST'), ON, 401, `${path} with a token of another kind`);
    refuses(ask(`${path}/`, token, 'POST'), ON, 401, `${path} with a trailing slash`);
    refuses(ask(path, token, 'POST'), SHUT, 503, `${path} with the settings incomplete`);
  }
  for (const path of [
    '/api/compare-stream', '/api/models', '/ask', '/api/records/a/withdraw', '/api/records/a/b/publish', '/api/records//publish',
    '/api/records/%61/publish', '/api/records/..%2fx/publish', '/api/Records', '/api/recordsx', '/api/auth/tokens',
  ]) refuses(ask(path, token, 'POST'), ON, 401);
});

test('a malformed Bearer header is refused where a well-formed one passes', () => {
  passes(ask('/api/records', 'bearer evpub_a', 'POST'), ON, 'own-check');
  for (const header of ['Bearer evpub_a b', 'Bearer', 'Bearer ', 'Bearerevpub_a', 'Bearer evpub_a, Bearer evpub_a', 'Token evpub_a', 'evpub_a']) {
    assert.equal(parseBearerHeader(header), null, header);
    refuses(ask('/api/records', header, 'POST'), ON, 401, header);
  }
});

test('the scheduled job passes on its Bearer header, and is refused without one', () => {
  passes(ask('/api/cron/blob-gc', 'Bearer any-value'), ON, 'own-check');
  refuses(ask('/api/cron/blob-gc'), ON, 401);
  refuses(ask('/api/cron/blob-gc', 'Bearer a b'), ON, 401);
  refuses(ask('/api/cron/blob-gc', 'Bearer any-value', 'POST'), ON, 401);
  refuses(ask('/api/cron/blob-gc', 'Bearer any-value', 'HEAD'), ON, 401);
  refuses(ask('/api/cron/blob-gc', 'Bearer any-value'), SHUT, 503);
  refuses(ask('/api/cron', 'Bearer any-value'), ON, 401);
});

test('with the gate off every request passes', () => {
  for (const path of ['/', '/ask', '/api/models', '/health', '/anything/else']) {
    passes(ask(path), { state: 'off' }, 'off');
    refuses(ask(path === '/health' ? '/health/x' : path), ON, 401);
  }
});

// --- The two switches ------------------------------------------------------------------

test('a switch is on for "on", in any case and trimmed; anything else is off, and named', () => {
  for (const raw of ['on', 'ON', ' On ']) assert.equal(readSwitch(raw), 'on', JSON.stringify(raw));
  for (const raw of [undefined, '', '  ', 'off', ' OFF']) assert.equal(readSwitch(raw), 'off', JSON.stringify(raw));
  for (const raw of ['1', 'true', 'yes', 'onn']) assert.equal(readSwitch(raw), 'unrecognized', raw);
  assert.equal(hidesComparison({ SITE_HIDE_COMPARISON: 'on' }), true);
  assert.equal(hidesComparison({ SITE_HIDE_COMPARISON: '1' }), false);
  assert.equal(hidesComparison({}), false);
});

test('signed-out asking is in force with the switch and a working gate, and not otherwise', () => {
  const SITE_ASK_SIGNED_OUT = 'on';
  assert.equal(askSignedOutInForce({ ...ENV, SITE_ASK_SIGNED_OUT }), true);
  assert.equal(askSignedOutInForce({ SITE_ASK_SIGNED_OUT }), false, 'no gate');
  assert.equal(askSignedOutInForce({ SITE_GATE_USERNAME: NAME, SITE_ASK_SIGNED_OUT }), false, 'the gate misconfigured');
  assert.equal(askSignedOutInForce(ENV), false, 'the switch unset');
  assert.equal(askSignedOutInForce({ ...ENV, SITE_ASK_SIGNED_OUT: '1' }), false, 'the switch unrecognized');
});
