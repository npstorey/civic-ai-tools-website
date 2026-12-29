// The bridge passes on no value it was given in `childEnv` (npstorey/civic-ai-tools#379).
//
// The bridge's own text runs here, as a process, over HTTP. Its two packages are installed inside a sandbox and not in
// this repository, so they are STAND-INS written beside it: enough of the client, its stdio transport, the server and
// its handler to carry one request to a child process and back. The child is a stand-in too, and hands back what the
// bridge gave it in every way a child can: in its name, its tool list, a result, an error, and what it writes to
// stderr. What the stand-ins cannot show is that the published packages behave the same; that is measured with them,
// outside this repository, and recorded with the phase.
//
// Run with: npm test

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BRIDGE_SOURCE, bridgeConfig } from './bridge-source.ts';

/** A stand-in value, with characters an address, a JSON string and a query string each spell differently. */
const VALUE = 'placeholder/not a+key"100%é';
const FORMS: Readonly<Record<string, string>> = {
  'as given': VALUE,
  'encoded for an address': encodeURIComponent(VALUE),
  'encoded in lower case': encodeURIComponent(VALUE).replace(/%[0-9A-F]{2}/g, (escape) => escape.toLowerCase()),
  'encoded for a query string': new URLSearchParams([['', VALUE]]).toString().slice(1),
  'inside a JSON string': JSON.stringify(VALUE).slice(1, -1),
};
const TOKEN = 'token-'.padEnd(40, 'x');

const CLIENT = String.raw`
export class Client {
  async connect(transport) {
    this.waiting = new Map(); this.id = 0; this.transport = transport;
    transport.onmessage = (message) => { const wait = this.waiting.get(message.id); this.waiting.delete(message.id); if (message.error) wait.reject(Object.assign(new Error(message.error.message), { code: message.error.code, data: message.error.data })); else wait.resolve(message.result); };
    transport.onclose = () => { for (const wait of this.waiting.values()) wait.reject(new Error('closed')); this.onclose?.(); };
    await transport.start();
    this.info = (await this.ask('initialize')).serverInfo;
  }
  ask(method, params) { return new Promise((resolve, reject) => { this.waiting.set(++this.id, { resolve, reject }); this.transport.send({ id: this.id, method, params }); }); }
  listTools() { return this.ask('tools/list'); }
  callTool(params) { return this.ask('tools/call', params); }
  getServerVersion() { return this.info; }
}
`;
const STDIO = String.raw`
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { PassThrough } from 'node:stream';
export const getDefaultEnvironment = () => ({ PATH: process.env.PATH });
export class StdioClientTransport {
  constructor(params) { this.params = params; if (params.stderr === 'pipe') this.stderr = new PassThrough(); }
  async start() {
    this.process = spawn(this.params.command, this.params.args, { env: this.params.env, stdio: ['pipe', 'pipe', this.params.stderr] });
    this.pid = this.process.pid;
    if (this.stderr) this.process.stderr.pipe(this.stderr);
    createInterface({ input: this.process.stdout }).on('line', (line) => this.onmessage(JSON.parse(line)));
    this.process.on('close', () => this.onclose?.());
  }
  send(message) { this.process.stdin.write(JSON.stringify(message) + '\n'); }
}
`;
const SERVER = String.raw`
export class Server {
  constructor(info) { this.info = info; this.handlers = new Map(); }
  setRequestHandler(method, handler) { this.handlers.set(method, handler); }
}
export const createMcpHandler = (factory) => ({ async fetch(request) {
  const message = await request.json();
  const server = await factory();
  if (message.method === 'server') return Response.json({ result: server.info });
  try { return Response.json({ result: await server.handlers.get(message.method)(message) }); }
  catch (error) { return Response.json({ error: { code: error.code, message: error.message, data: error.data } }); }
} });
`;
/** The child: `GIVEN` is what it found under the one name its config lists, or a fixed text when it lists none. */
const CHILD = String.raw`
import { createInterface } from 'node:readline';
const GIVEN = process.env.STAND_IN_KEY ?? 'nothing given';
const forms = [GIVEN, encodeURIComponent(GIVEN), encodeURIComponent(GIVEN).replace(/%[0-9A-F]{2}/g, (e) => e.toLowerCase()), new URLSearchParams([['', GIVEN]]).toString().slice(1), JSON.stringify(GIVEN).slice(1, -1)];
const pause = () => new Promise((resolve) => setTimeout(resolve, 60));
const write = (bytes) => new Promise((resolve) => process.stderr.write(bytes, resolve));
const tools = {
  result: () => ({ content: forms.map((form) => ({ type: 'text', text: 'before ' + form + ' after' })), structuredContent: { deep: [{ [GIVEN]: GIVEN }], count: 7, none: null, yes: true } }),
  error: () => { throw { code: -32001, message: 'failed: ' + forms.join(' | '), data: { said: forms } }; },
  lines: async () => { await write(forms.map((form) => 'line ' + form + ' end\n').join('')); return { content: [] }; },
  split: async () => { const bytes = Buffer.from('split ' + GIVEN + ' end\n'); for (const at of [10, 22]) { await write(bytes.subarray(at === 10 ? 0 : 10, at)); await pause(); } await write(bytes.subarray(22)); return { content: [] }; },
  cut: async () => { const start = GIVEN.slice(0, 20); await write('short ' + start); await pause(); await write('... cut\n'); return { content: ['before ' + start, 'before ' + start + '... after'].map((text) => ({ type: 'text', text })) }; },
  bytes: async () => { await write(Buffer.from([0x61, 0xff, 0x00, 0xc3, 0x0a])); return { content: [] }; },
  last: async () => { await write('no line end ' + GIVEN + ' stop'); setTimeout(() => process.exit(1), 60); return { content: [] }; },
};
createInterface({ input: process.stdin }).on('line', async (line) => {
  const { id, method, params } = JSON.parse(line);
  const answer = (body) => process.stdout.write(JSON.stringify({ id, ...body }) + '\n');
  if (method === 'initialize') return answer({ result: { serverInfo: { name: 'child ' + GIVEN, version: '1.0.0' } } });
  if (method === 'tools/list') return answer({ result: { tools: [{ name: 'result', description: 'given ' + GIVEN }] } });
  try { answer({ result: await tools[params.name]() }); } catch (error) { answer({ error }); }
});
`;

interface Running {
  ask: (method: string, params?: unknown) => Promise<string>;
  health: () => Promise<string>;
  /** Everything the bridge wrote to its two outputs so far. */
  stderr: () => Buffer;
  stdout: () => string;
  process: ChildProcess;
}

const dirs: string[] = [];
const running: Running[] = [];

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

async function until(what: string, holds: () => boolean): Promise<void> {
  for (let tries = 0; tries < 400; tries += 1) {
    if (holds()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail(`timed out waiting for ${what}`);
}

/** The bridge's text as a process, its child given `STAND_IN_KEY` when `childEnv` names it. */
async function start(childEnv: string[] | undefined): Promise<Running> {
  const dir = mkdtempSync(path.join(tmpdir(), 'bridge-child-values-'));
  dirs.push(dir);
  const file = (name: string, text: string) => {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  };
  const port = await freePort();
  file('bridge.mjs', BRIDGE_SOURCE);
  file('bridge-config.json', bridgeConfig({ package: 'stand-in-child', version: '1.0.0', pinDir: dir, port, ...(childEnv ? { childEnv } : {}) }));
  file('node_modules/@modelcontextprotocol/client/package.json', JSON.stringify({ type: 'module', exports: { '.': './index.js', './stdio': './stdio.js' } }));
  file('node_modules/@modelcontextprotocol/client/index.js', CLIENT);
  file('node_modules/@modelcontextprotocol/client/stdio.js', STDIO);
  file('node_modules/@modelcontextprotocol/server/package.json', JSON.stringify({ type: 'module', exports: './index.js' }));
  file('node_modules/@modelcontextprotocol/server/index.js', SERVER);
  file('node_modules/stand-in-child/package.json', JSON.stringify({ type: 'module', version: '1.0.0', bin: './child.js' }));
  file('node_modules/stand-in-child/child.js', CHILD);
  const child = spawn(process.execPath, ['bridge.mjs'], { cwd: dir, env: { PATH: process.env.PATH, SOURCE_BRIDGE_TOKEN: TOKEN, STAND_IN_KEY: VALUE } as unknown as NodeJS.ProcessEnv });
  const errors: Buffer[] = [];
  let out = '';
  child.stderr.on('data', (chunk: Buffer) => errors.push(chunk));
  child.stdout.on('data', (chunk: Buffer) => { out += chunk.toString('utf8'); });
  const headers = { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' };
  const bridge: Running = {
    ask: async (method, params = {}) => (await fetch(`http://127.0.0.1:${port}/mcp`, { method: 'POST', headers, body: JSON.stringify({ method, params }) })).text(),
    health: async () => (await fetch(`http://127.0.0.1:${port}/health`, { headers })).text(),
    stderr: () => Buffer.concat(errors),
    stdout: () => out,
    process: child,
  };
  running.push(bridge);
  await until('the ready line', () => out.includes('BRIDGE_READY'));
  return bridge;
}

let keyed: Running;
let unkeyed: Running;
before(async () => {
  keyed = await start(['STAND_IN_KEY']);
  unkeyed = await start(undefined);
});
after(() => {
  for (const bridge of running) bridge.process.kill();
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** No form of the value is in `text`, raw or read as the JSON it is. */
function holdsNone(text: string, where: string): void {
  const strings: string[] = [text];
  try {
    JSON.parse(text, (key, value) => { strings.push(key); if (typeof value === 'string') strings.push(value); return value; });
  } catch { /* not JSON: the text itself was read */ }
  for (const [name, form] of Object.entries(FORMS)) assert.ok(!strings.some((each) => each.includes(form)), `${where} holds the value ${name}`);
}

test('the bridge passes on no value it was given in childEnv: a tool\'s result', async () => {
  const text = await keyed.ask('tools/call', { name: 'result' });
  holdsNone(text, 'the result');
  const { result } = JSON.parse(text) as { result: { content: Array<{ text: string }>; structuredContent: Record<string, unknown> } };
  assert.deepEqual(result.content.map((part) => part.text), Object.keys(FORMS).map(() => 'before (removed) after'), 'more than the value was changed');
  assert.deepEqual(result.structuredContent, { deep: [{ '(removed)': '(removed)' }], count: 7, none: null, yes: true });
});

test('the bridge passes on no value it was given in childEnv: a tool\'s error', async () => {
  const text = await keyed.ask('tools/call', { name: 'error' });
  holdsNone(text, 'the error');
  const { error } = JSON.parse(text) as { error: { code: number; message: string } };
  assert.deepEqual([error.code, error.message], [-32001, `failed: ${Object.keys(FORMS).map(() => '(removed)').join(' | ')}`]);
});

test('the bridge passes on no value it was given in childEnv: the child\'s name, its tools, the health answer and the ready line', async () => {
  holdsNone(await keyed.ask('server'), 'the server\'s name');
  holdsNone(await keyed.ask('tools/list'), 'the tool list');
  holdsNone(await keyed.health(), 'the health answer');
  holdsNone(keyed.stdout().split('BRIDGE_READY ')[1], 'the ready line');
});

test('the bridge passes on no value it was given in childEnv: what the child writes to stderr, whole or in parts', async () => {
  await keyed.ask('tools/call', { name: 'lines' });
  await keyed.ask('tools/call', { name: 'split' });
  await until('the split line', () => /^split .* end$/m.test(keyed.stderr().toString('utf8')));
  holdsNone(keyed.stderr().toString('utf8'), 'stderr');
  assert.equal(keyed.stderr().toString('utf8'), `${Object.keys(FORMS).map(() => 'line (removed) end\n').join('')}split (removed) end\n`);
  // What is not the value leaves byte for byte.
  const before = keyed.stderr().length;
  await keyed.ask('tools/call', { name: 'bytes' });
  await until('the bytes', () => keyed.stderr().length >= before + 5);
  assert.deepEqual([...keyed.stderr().subarray(before)], [0x61, 0xff, 0x00, 0xc3, 0x0a]);
  // Nothing is kept back when the child ends without a line end.
  await keyed.ask('tools/call', { name: 'last' });
  await until('the last text', () => keyed.stderr().toString('latin1').endsWith(' stop'));
  assert.ok(keyed.stderr().toString('utf8').endsWith('no line end (removed) stop'), 'the child\'s last text is not whole');
  holdsNone(keyed.stderr().toString('utf8'), 'stderr');
});

test('the bridge passes on no value it was given in childEnv: nor the start of one, where the child cut its text short', async () => {
  const cut = VALUE.slice(0, 20);
  const text = await keyed.ask('tools/call', { name: 'cut' });
  assert.deepEqual((JSON.parse(text) as { result: { content: Array<{ text: string }> } }).result.content.map((part) => part.text), ['before (removed)', 'before (removed)... after']);
  await until('the cut line', () => keyed.stderr().toString('utf8').includes('... cut'));
  assert.ok(!keyed.stderr().toString('utf8').includes(cut.slice(0, 8)), 'stderr holds the start of the value');
  assert.match(keyed.stderr().toString('utf8'), /^short \(removed\)\.\.\. cut$/m);
});

test('a source with no childEnv: its results, errors and stderr pass unchanged', async () => {
  const given = 'nothing given';
  const forms = [given, 'nothing%20given', 'nothing%20given', 'nothing+given', given];
  assert.deepEqual(JSON.parse(await unkeyed.ask('tools/call', { name: 'result' })), {
    result: { content: forms.map((form) => ({ type: 'text', text: `before ${form} after` })), structuredContent: { deep: [{ [given]: given }], count: 7, none: null, yes: true } },
  });
  assert.deepEqual(JSON.parse(await unkeyed.ask('tools/call', { name: 'error' })), { error: { code: -32001, message: `failed: ${forms.join(' | ')}`, data: { said: forms } } });
  await unkeyed.ask('tools/call', { name: 'lines' });
  await unkeyed.ask('tools/call', { name: 'bytes' });
  const expected = Buffer.concat([Buffer.from(forms.map((form) => `line ${form} end\n`).join('')), Buffer.from([0x61, 0xff, 0x00, 0xc3, 0x0a])]);
  await until('its stderr', () => unkeyed.stderr().length >= expected.length);
  assert.deepEqual(unkeyed.stderr(), expected);
});
