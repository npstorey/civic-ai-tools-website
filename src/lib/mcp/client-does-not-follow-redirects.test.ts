// The MCP client does not follow redirects.
//
// WHAT IS DRIVEN. The real client (`client.ts`), a fresh copy per case, against a scripted server on loopback. Each
// request the client sends has its case: `server/discover`, `initialize`, `notifications/initialized`, `tools/call`
// (in both protocol eras), `tools/list`, `prompts/get` and the `DELETE` that closes a replaced session. Each is
// answered 301, 302, 307 and 308, pointing to another port, to another host name, and to another path on the same
// server. The second address receives no request. A refused redirect is the failure an unreachable server is: the same
// error, the same words, `unavailable` on the call's record, no address in the log, no second attempt, and nothing
// kept from it, so the next call is answered.
//
// THE PREMISE is measured first: a `fetch` with no option of its own arrives at the second address for every status and
// target used here, so a count of zero says something.
//
// THE CENSUS reads `client.ts` as a syntax tree: the name `fetch` appears once, inside `requestServer`, whose options
// end with `redirect: 'error'`, and the file imports no other way to send a request. BLIND SPOTS, stated: a request
// sent by a module this file imports, and a name put together at run time.
//
// Run with: npm test
//   (or: node --test --experimental-strip-types src/lib/mcp/client-does-not-follow-redirects.test.ts)

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import ts from 'typescript';

type Client = typeof import('./client.ts');
type Message = { id?: unknown; method?: string; params?: { name?: string } };

const ROWS = JSON.stringify({ data: [{ count: '4812' }], total_rows: 1 });
const STATUSES = [301, 302, 307, 308];

for (const k of ['DATA_COMMONS_API_KEY', 'SITE_DEFAULT_PORTAL', 'SITE_PORTAL_LOCKED', 'http_proxy', 'https_proxy', 'HTTP_PROXY', 'HTTPS_PROXY']) delete process.env[k];
process.env.OPENROUTER_API_KEY = 'not-a-credential';

// --- The scripted server, and the second address ---------------------------------------

/** What the server answers with a redirect: the request's method name (or `DELETE`), the status and the address. */
let redirect: { on: string; status: number; location: string } | null = null;
let modern = false;
let seen: { method: string; session: string | undefined }[] = [];
/** Every request that arrived anywhere but the configured address. */
let second: string[] = [];
const sessions = new Set<string>();
let opened = 0;
let configuredHost = '';

async function bodyOf(req: http.IncomingMessage): Promise<string> {
  let body = '';
  for await (const chunk of req) body += chunk;
  return body;
}

function answer(res: http.ServerResponse, status: number, payload: Record<string, unknown> | null, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(payload === null ? undefined : JSON.stringify({ jsonrpc: '2.0', ...payload }));
}

const configured = http.createServer(async (req, res) => {
  const body = await bodyOf(req);
  if (req.headers.host !== configuredHost || req.url !== '/mcp') {
    second.push(`${req.method} ${req.headers.host}${req.url}`);
    answer(res, 200, { id: 1, result: {} });
    return;
  }
  const msg = (body === '' ? {} : JSON.parse(body)) as Message;
  const method = req.method === 'DELETE' ? 'DELETE' : String(msg.method);
  const session = req.headers['mcp-session-id'] as string | undefined;
  seen.push({ method, session });
  if (redirect?.on === method) {
    res.writeHead(redirect.status, { location: redirect.location });
    res.end();
    return;
  }
  const id = msg.id ?? null;
  if (method === 'server/discover') {
    if (modern) answer(res, 200, { id, result: { supportedVersions: ['2026-07-28'], capabilities: { tools: {} } } });
    else answer(res, 400, { id, error: { code: -32000, message: 'Bad Request: No valid session ID provided' } });
    return;
  }
  if (method === 'initialize') {
    opened += 1;
    sessions.add(`session-${opened}`);
    answer(res, 200, { id, result: { protocolVersion: '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'scripted', version: '0' } } }, { 'mcp-session-id': `session-${opened}` });
    return;
  }
  if (!modern && (session === undefined || !sessions.has(session))) {
    answer(res, 404, { id, error: { code: -32001, message: 'Session not found' } });
    return;
  }
  if (method === 'DELETE') { sessions.delete(session!); answer(res, 200, null); return; }
  if (method === 'notifications/initialized') { answer(res, 202, null); return; }
  const complete = modern ? { resultType: 'complete' } : {};
  if (method === 'tools/list') answer(res, 200, { id, result: { ...complete, tools: [{ name: 'get_data' }] } });
  else if (method === 'prompts/get') answer(res, 200, { id, result: { ...complete, messages: [{ role: 'user', content: { type: 'text', text: 'guidance' } }] } });
  else answer(res, 200, { id, result: { ...complete, content: [{ type: 'text', text: ROWS }] } });
});

const other = http.createServer(async (req, res) => {
  await bodyOf(req);
  second.push(`${req.method} ${req.headers.host}${req.url}`);
  answer(res, 200, { id: 1, result: {} });
});

const portOf = (server: http.Server): number => (server.address() as AddressInfo).port;
const listen = (server: http.Server) => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

const targets = (): { to: string; location: string }[] => [
  { to: 'another port', location: `http://127.0.0.1:${portOf(other)}/mcp` },
  { to: 'another host name', location: `http://localhost:${portOf(configured)}/mcp` },
  { to: 'another path on the same server', location: `http://127.0.0.1:${portOf(configured)}/elsewhere/mcp` },
];

// --- The client, its clock and its log --------------------------------------------------

const { classifyStreamError, friendlyStreamError, describeToolFailureForLlm } = await import('../streaming.ts');
const { BASE_READ_KEPT_MS } = await import('./base-check.ts');

let copies = 0;
/** A copy of the client with no session, era or server state of its own yet. */
async function freshClient(address: string): Promise<Client> {
  process.env.SOCRATA_MCP_URL = address;
  copies += 1;
  return (await import(`./client.ts?copy=${copies}`)) as Client;
}

let logged: string[] = [];
const realConsole = { log: console.log, warn: console.warn, error: console.error };
const realNow = Date.now;
let ahead = 0;

before(async () => {
  await Promise.all([listen(configured), listen(other)]);
  configuredHost = `127.0.0.1:${portOf(configured)}`;
  Date.now = () => realNow() + ahead;
  const keep = (...args: unknown[]) => { logged.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')); };
  console.log = keep;
  console.warn = keep;
  console.error = keep;
});

after(() => {
  Object.assign(console, realConsole);
  Date.now = realNow;
  configured.closeAllConnections();
  other.closeAllConnections();
  configured.close();
  other.close();
});

function reset(): void {
  redirect = null;
  modern = false;
  seen = [];
  second = [];
  logged = [];
  ahead = 0;
}

const TOOL_ARGS = { type: 'query', dataset_id: 'abcd-1234', select: 'count(*)', portal: 'data.example.org' };
const callTool = (client: Client) => client.callMcpTool('socrata__get_data', TOOL_ARGS);
const listTools = async (client: Client) => JSON.stringify((await client.readServerTools('socrata')).tools);
const getPrompt = (client: Client) => client.callMcpPrompt('guidance', {});

async function settle(run: () => Promise<string>): Promise<{ value?: string; error?: unknown }> {
  try {
    return { value: await run() };
  } catch (error) {
    return { error };
  }
}

async function until(holds: () => boolean, what: string): Promise<void> {
  const deadline = realNow() + 5_000;
  while (!holds()) {
    assert.ok(realNow() < deadline, `did not happen in 5 s: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/** The failure an unreachable server is today: nothing listens on port 1. */
async function unreachable(): Promise<Error> {
  const { error } = await settle(async () => callTool(await freshClient('http://127.0.0.1:1')));
  assert.ok(error instanceof Error, 'premise: a call to an unreachable server fails');
  return error;
}

// --- The premise ------------------------------------------------------------------------

test('premise: a fetch with no option of its own arrives at each second address, for each status', async () => {
  for (const status of STATUSES) {
    for (const { to, location } of targets()) {
      reset();
      redirect = { on: 'tools/call', status, location };
      const response = await fetch(`http://${configuredHost}/mcp`, { method: 'POST', body: JSON.stringify({ id: 1, method: 'tools/call' }) });
      await response.text();
      assert.equal(second.length, 1, `${status} to ${to}`);
    }
  }
});

// --- Every request the client sends, redirected ------------------------------------------

/** The requests whose failure is the call's failure. */
const FAILS_THE_CALL: { on: string; modern?: true; run: (client: Client) => Promise<string>; answered: string }[] = [
  { on: 'server/discover', run: callTool, answered: ROWS },
  { on: 'initialize', run: callTool, answered: ROWS },
  { on: 'tools/call', run: callTool, answered: ROWS },
  { on: 'tools/call', modern: true, run: callTool, answered: ROWS },
  { on: 'tools/list', run: listTools, answered: '[{"name":"get_data"}]' },
  { on: 'prompts/get', run: getPrompt, answered: 'guidance' },
];

function assertNoAddressLogged(at: string): void {
  const places = ['http:', 'localhost', '127.0.0.1', 'elsewhere', String(portOf(configured)), String(portOf(other))];
  for (const line of logged) {
    for (const place of places) assert.ok(!line.includes(place), `${at}: the log names an address: ${line}`);
  }
}

for (const c of FAILS_THE_CALL) {
  test(`a redirected ${c.on}${c.modern ? ' (the later era)' : ''} is not followed, and fails as an unreachable server does`, async () => {
    reset();
    const plain = await unreachable();
    for (const status of STATUSES) {
      for (const { to, location } of targets()) {
        const at = `${status} to ${to}`;
        reset();
        modern = c.modern === true;
        redirect = { on: c.on, status, location };
        const client = await freshClient(`http://${configuredHost}/mcp`);
        const { value, error } = await settle(() => c.run(client));

        assert.deepEqual(second, [], `${at}: the second address received a request`);
        assert.equal(seen.filter((s) => s.method === c.on).length, 1, `${at}: the redirected request was sent once`);
        assert.equal(value, undefined, `${at}: the call was answered`);
        assert.ok(error instanceof Error);
        assert.equal(error.name, plain.name, at);
        assert.equal(error.message, plain.message, at);
        assert.equal(classifyStreamError(error), 'mcp_unavailable', at);
        assert.equal(friendlyStreamError(error), friendlyStreamError(plain), at);
        assert.equal(describeToolFailureForLlm('socrata__get_data', error), describeToolFailureForLlm('socrata__get_data', plain), at);
        assertNoAddressLogged(at);

        // Nothing was kept from it: the next call on the same client is answered.
        redirect = null;
        assert.equal(await c.run(client), c.answered, `${at}: the next call`);
      }
    }
  });
}

test('a redirected initialized notification is not followed, and the call is answered', async () => {
  for (const status of STATUSES) {
    for (const { to, location } of targets()) {
      const at = `${status} to ${to}`;
      reset();
      redirect = { on: 'notifications/initialized', status, location };
      const client = await freshClient(`http://${configuredHost}/mcp`);
      assert.equal(await callTool(client), ROWS, at);
      assert.deepEqual(second, [], `${at}: the second address received a request`);
      assert.equal(seen.filter((s) => s.method === 'notifications/initialized').length, 1, at);
      assertNoAddressLogged(at);
    }
  }
});

test('a redirected DELETE is not followed, and the call is answered', async () => {
  for (const status of STATUSES) {
    for (const { to, location } of targets()) {
      const at = `${status} to ${to}`;
      reset();
      const client = await freshClient(`http://${configuredHost}/mcp`);
      assert.equal(await callTool(client), ROWS, `premise, ${at}`);
      redirect = { on: 'DELETE', status, location };
      ahead = BASE_READ_KEPT_MS + 1_000;
      assert.equal(await callTool(client), ROWS, at);
      await until(() => second.length > 0 || logged.some((line) => line.includes('replaced session')), `${at}: the DELETE settled`);
      assert.deepEqual(second, [], `${at}: the second address received a request`);
      assert.equal(seen.filter((s) => s.method === 'DELETE').length, 1, at);
      assertNoAddressLogged(at);
    }
  }
});

// --- What the record of a run says -------------------------------------------------------

test('through the loop, a redirected call is recorded failed, unavailable', async () => {
  reset();
  const { startScriptedModelServer } = await import('../model-loop/test-harness.ts');
  const { runToolLoop } = await import('../model-loop/run-tool-loop.ts');
  const { _resetDefaultModelClientForTests, getModelClient } = await import('../model-client.ts');
  const model = await startScriptedModelServer([
    { toolCalls: [{ id: 'redirected', name: 'socrata__get_data', args: TOOL_ARGS }] },
    { content: 'An answer.' },
  ]);
  process.env.MODEL_API_BASE_URL = model.url;
  _resetDefaultModelClientForTests();
  redirect = { on: 'tools/call', status: 307, location: targets()[0].location };
  const client = await freshClient(`http://${configuredHost}/mcp`);
  try {
    const result = await runToolLoop({
      client: getModelClient(),
      endpointModel: 'fake/model',
      requestSettings: undefined,
      prompt: 'One call, redirected.',
      tools: [],
      executeToolCall: (name, args) => client.callMcpTool(name, args),
    });
    assert.equal(result.toolCalls.length, 1);
    assert.equal(result.toolCalls[0].failed, true);
    assert.equal(result.toolCalls[0].failureKind, 'unavailable');
    assert.deepEqual(second, []);
  } finally {
    await new Promise((resolve) => model.server.close(resolve));
    _resetDefaultModelClientForTests();
  }
});

// --- What does not change ----------------------------------------------------------------

test('a normal answer, a session retry and the DELETE of a replaced session', async () => {
  reset();
  const client = await freshClient(`http://${configuredHost}/mcp`);
  assert.equal(await callTool(client), ROWS);
  assert.deepEqual(seen.map((s) => s.method), ['server/discover', 'initialize', 'notifications/initialized', 'tools/call']);

  // The server forgets the session: one new handshake, and the call once more.
  const first = seen[3].session;
  sessions.clear();
  seen = [];
  assert.equal(await callTool(client), ROWS);
  assert.deepEqual(seen.map((s) => s.method), ['tools/call', 'initialize', 'notifications/initialized', 'tools/call']);
  assert.equal(seen[0].session, first);
  const renewed = seen[3].session;
  assert.notEqual(renewed, first);

  // Past the bound the session is replaced, and the one it replaces is closed.
  seen = [];
  ahead = BASE_READ_KEPT_MS + 1_000;
  assert.equal(await callTool(client), ROWS);
  await until(() => seen.some((s) => s.method === 'DELETE'), 'the replaced session was closed');
  assert.equal(seen.find((s) => s.method === 'DELETE')?.session, renewed);
  await until(() => !sessions.has(renewed!), 'the server let the session go');
  assert.deepEqual(second, []);
});

// --- The census --------------------------------------------------------------------------

const HELPER = 'requestServer';
const OTHER_SENDERS = /^(node:)?(http|https|http2|net|tls)$|^(undici|axios|got|ky|node-fetch|cross-fetch|eventsource)(\/|$)|^@modelcontextprotocol\/sdk(\/|$)/;

/** Every way `text` can send a request other than through the helper, and every way the helper can follow a redirect. */
function census(text: string): string[] {
  const sf = ts.createSourceFile('client.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found: string[] = [];
  let throughHelper = 0;
  const line = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const enclosing = (n: ts.Node): string | undefined => {
    for (let p = n.parent; p; p = p.parent) if (ts.isFunctionLike(p)) return p.name && ts.isIdentifier(p.name) ? p.name.text : undefined;
    return undefined;
  };
  const refuses = (call: ts.CallExpression): boolean => {
    const options = call.arguments[1];
    if (options === undefined || !ts.isObjectLiteralExpression(options)) return false;
    const last = options.properties.at(-1);
    return last !== undefined && ts.isPropertyAssignment(last) && last.name.getText(sf) === 'redirect' && ts.isStringLiteral(last.initializer) && last.initializer.text === 'error';
  };
  const visit = (n: ts.Node): void => {
    if (ts.isIdentifier(n) && n.text === 'fetch') {
      const call = n.parent;
      if (!ts.isCallExpression(call) || call.expression !== n || enclosing(n) !== HELPER) found.push(`line ${line(n)}: fetch outside ${HELPER}`);
      else if (!refuses(call)) found.push(`line ${line(n)}: ${HELPER} does not end its options with redirect: 'error'`);
      else throughHelper += 1;
    }
    if (ts.isStringLiteralLike(n)) {
      if (n.text === 'fetch') found.push(`line ${line(n)}: fetch named by a string`);
      if (OTHER_SENDERS.test(n.text)) found.push(`line ${line(n)}: ${n.text} sends requests`);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  if (throughHelper !== 1) found.push(`${HELPER} holds ${throughHelper} fetch calls that refuse a redirect, not one`);
  return found;
}

test('census: every request in client.ts goes through the one helper that refuses a redirect', () => {
  const text = readFileSync(new URL('./client.ts', import.meta.url), 'utf8');
  assert.deepEqual(census(text), []);
  assert.ok((text.match(/\brequestServer\(server, /g) ?? []).length >= 7, 'the seven requests the client sends are not all read');
});

test('census, the instrument: each call that does not use the helper is found', () => {
  const helper = "function requestServer(server, init) { return fetch(server.endpointUrl, { ...init, redirect: 'error' }); }\n";
  assert.deepEqual(census(`${helper}// fetch(url) in a comment\nasync function a(server) { await requestServer(server, { method: 'POST' }); }`), []);
  const decoys: Record<string, string> = {
    'a new call': `${helper}async function a(s) { await fetch(s.endpointUrl, { method: 'POST' }); }`,
    'a new call that carries the option itself': `${helper}async function a(s) { await fetch(s.endpointUrl, { redirect: 'error' }); }`,
    'a call on the global object': `${helper}async function a(s) { await globalThis.fetch(s.endpointUrl); }`,
    'a call by a string name': `${helper}async function a(s) { await globalThis['fetch'](s.endpointUrl); }`,
    'an alias': `${helper}const send = fetch;`,
    'another way to send': `import { request } from 'undici';\n${helper}`,
    'a helper without the option': 'function requestServer(server, init) { return fetch(server.endpointUrl, { ...init }); }',
    'a helper whose caller can replace the option': "function requestServer(server, init) { return fetch(server.endpointUrl, { redirect: 'error', ...init }); }",
    'a helper that follows': "function requestServer(server, init) { return fetch(server.endpointUrl, { ...init, redirect: 'follow' }); }",
  };
  for (const [name, text] of Object.entries(decoys)) assert.notDeepEqual(census(text), [], `not found: ${name}`);
});
