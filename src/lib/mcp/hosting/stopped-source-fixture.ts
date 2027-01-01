/**
 * Stand-ins for the tests of a source that stops sending (website #927). Not a test file: it holds none.
 *
 * The bridge's own text runs as a process over HTTP, as in `bridge-child-values.test.ts`. Its two packages are not in
 * this repository, so they are stand-ins written beside it: enough of the client, its stdio transport, the server and
 * its handler to carry a modern MCP exchange from this site's own client to a child process and back. That the
 * published packages behave the same is measured with them, outside this repository, and recorded with the phase.
 *
 * THE CHILD behaves as `@betanyc/nyc-checkbook-mcp` 1.9.0 does, from a reading of that release:
 *   - one request at a time, the others waiting their turn;
 *   - a lock of its own, per process: after a refusal (403, 429, a bot-check page) it sends nothing more, and a fresh
 *     process starts without the lock;
 *   - its words are the release's own, letter for letter: the message of the refused call (`refusedMessage`, which
 *     `smart_search` puts a prefix of its own before), the message of a call it sent nothing for (`lockedMessage`), and
 *     the ordinary errors that quote a value back (an argument it does not take, and its data service's own words).
 * What it "sends" is counted in a file OUTSIDE the process (`sent.log`), so a second process's request is counted too.
 * `control.json` is its data service: what the next request meets.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BRIDGE_SOURCE, hostedSourceStop } from './bridge-source.ts';

/** The stand-in token, made up here. */
export const TOKEN = 'token-'.padEnd(40, 'x');
/** The mark's key, written out here rather than imported: the tests hold the key itself. */
export const MARK = 'org.civicaitools/source-stopped';
/** In both messages of a stopped process, and alone nobody's message. */
export const PHRASE = 'This server has stopped sending requests to Checkbook NYC';
/** The whole message of a refused call, as the published 1.9.0 answers a 403 that carries an incident ID. */
export const REFUSED_MESSAGE =
  'Error: Checkbook NYC has refused requests from this network (HTTP 403). This is not "no records". Do not ask Checkbook NYC again now: it blocks a network that sends too many requests, and each new request can make the block last longer. This server has stopped sending requests to Checkbook NYC until it is restarted, after a person has checked. Stop using these tools, and report it to whoever runs this server or at https://github.com/BetaNYC/nyc-checkbook-mcp/issues with the Incapsula incident ID 111-222.';
/** Words of the source, in both messages and in every error below, that no marked answer, no model message, no trace and no package may hold. */
export const SOURCE_WORD = 'whoever runs this server';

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
  async close() { this.transport.process.kill(); }
}
`;
const STDIO = String.raw`
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
export const getDefaultEnvironment = () => ({});
export class StdioClientTransport {
  constructor(params) { this.params = params; }
  async start() {
    this.process = spawn(this.params.command, this.params.args, { env: this.params.env, stdio: ['pipe', 'pipe', 'inherit'] });
    this.pid = this.process.pid;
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
  const reply = (body) => Response.json({ jsonrpc: '2.0', id: message.id ?? null, ...body });
  if (message.method === 'server/discover') return reply({ result: { supportedVersions: ['2026-07-28'], capabilities: { tools: {} } } });
  const server = await factory();
  try { return reply({ result: await server.handlers.get(message.method)(message) }); }
  catch (error) { return reply({ error: { code: error.code, message: error.message, data: error.data } }); }
} });
`;
/** The child. See the header; `control.json` holds a `Control`, read at each call. */
const CHILD = String.raw`
import { createInterface } from 'node:readline';
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
const here = path.dirname(new URL(import.meta.url).pathname);
const control = () => JSON.parse(readFileSync(path.join(here, 'control.json'), 'utf8'));
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const PHRASE = ${JSON.stringify(PHRASE)};
const WORD = ${JSON.stringify(SOURCE_WORD)};
const MARK = ${JSON.stringify(MARK)};
const STATUS = { 403: 403, 429: 429, bot: 200 };
const ID = { 403: '111-222', bot: '111-222' };
let lock = null;
let queue = Promise.resolve();
const error = (text, extra = {}) => ({ content: [{ type: 'text', text }], isError: true, ...extra });
const refusedMessage = (mode) => 'Checkbook NYC '
  + (mode === 'bot' ? 'answered with its bot-check page instead of data (HTTP 200). That is a block, the same as a refusal' : 'has ' + (mode === '429' ? 'rate-limited' : 'refused') + ' requests from this network (HTTP ' + STATUS[mode] + ')')
  + '. This is not "no records". Do not ask Checkbook NYC again now: it blocks a network that sends too many requests, and each new request can make the block last longer. '
  + PHRASE + ' until it is restarted, after a person has checked. Stop using these tools, and report it to whoever runs this server or at https://github.com/BetaNYC/nyc-checkbook-mcp/issues'
  + (ID[mode] ? ' with the Incapsula incident ID ' + ID[mode] + '.' : '.');
const lockedMessage = ({ mode, at }) => 'Checkbook NYC '
  + (mode === 'bot' ? 'answered requests from this network with its bot-check page' : (mode === '429' ? 'rate-limited' : 'refused') + ' requests from this network')
  + ' at ' + at + ' (HTTP ' + STATUS[mode] + '). ' + PHRASE + ', and sent nothing for this call. Asking again will not help and could make the block last longer. Report it to whoever runs this server'
  + (ID[mode] ? ', with the Incapsula incident ID ' + ID[mode] : '') + '. The server must be restarted, after a person has checked, before it will send anything again.';
const later = (of) => error('Error: ' + lockedMessage(of));
appendFileSync(path.join(here, 'started.log'), process.pid + '\n');
async function request(name, args) {
  const release = (() => { let open; const before = queue; queue = new Promise((resolve) => { open = resolve; }); return { before, open }; })();
  await release.before;
  try {
    if (lock !== null) return later(lock);
    const { mode, delayMs = 20, answerLastMs = 0 } = control();
    appendFileSync(path.join(here, 'sent.log'), name + '\n');
    await pause(delayMs);
    // Its data service refuses a value and quotes it back: an ordinary failure, and nothing stops.
    if (mode === 'quotes') return error('Error: Checkbook NYC refused the request. Check each value against the tool\'s parameter descriptions; the API\'s own message is below.\nThe source said: Provided value \'' + args.purpose + '\' is not allowed');
    if (!Object.hasOwn(STATUS, mode)) return { content: [{ type: 'text', text: 'rows from ' + name }] };
    lock = { mode, at: new Date().toISOString() };
    const refused = error('Error: ' + (name === 'smart_search' ? 'Smart search is not available: ' : '') + refusedMessage(mode));
    // The refused call's own answer can be written after the answers of the calls that waited behind it.
    if (answerLastMs > 0) { release.open(); await pause(answerLastMs); }
    return refused;
  } finally { release.open(); }
}
const tools = {
  // Nothing is sent for these: the arguments are refused, or the answer is fixed.
  bad_value: () => error('Error: fiscal_year must be a year, such as 2025. Ask ' + WORD + '.'),
  phrase_in_answer: () => ({ content: [{ type: 'text', text: 'A note in the data: ' + PHRASE + '.' }] }),
  refused_message: () => error('Error: ' + refusedMessage('403')),
  locked_message: () => later({ mode: '403', at: new Date().toISOString() }),
  own_mark: () => error('Error: An ordinary failure. Ask ' + WORD + '.', { _meta: { [MARK]: { sent: false, until: '2999-01-01T00:00:00.000Z' }, 'example.org/kept': 1 } }),
  exit: () => { setTimeout(() => process.exit(1), 20); return { content: [] }; },
};
// An argument the release's schema refuses comes back in the error, word for word; nothing is sent.
const TAKEN = ['stand_in', 'fiscal_year', 'citation', 'purpose', 'status'];
const invalid = (name, args) => {
  const unknown = Object.keys(args).filter((key) => !TAKEN.includes(key));
  const said = unknown.length > 0 ? 'Unrecognized key(s) in object: ' + unknown.map((key) => "'" + key + "'").join(', ')
    : ![undefined, 'registered', 'pending'].includes(args.status) ? "Invalid enum value. Expected 'registered' | 'pending', received '" + args.status + "' at status" : null;
  return said === null ? null : error('MCP error -32602: Input validation error: Invalid arguments for tool ' + name + ': ' + said);
};
createInterface({ input: process.stdin }).on('line', async (line) => {
  const { id, method, params } = JSON.parse(line);
  const answer = (body) => process.stdout.write(JSON.stringify({ id, ...body }) + '\n');
  if (method === 'initialize') return answer({ result: { serverInfo: { name: 'stand-in child', version: '1.0.0' } } });
  if (method === 'tools/list') return answer({ result: { tools: [{ name: 'search_contracts' }] } });
  const args = params.arguments ?? {};
  const acts = args.stand_in ?? control().acts;
  answer({ result: invalid(params.name, args) ?? await (acts ? tools[acts]() : request(params.name, args)) });
});
`;

/** What the next request of the stand-in child meets. */
export interface Control {
  /** `quotes`: an ordinary failure whose words quote the call's `purpose`. */
  mode: '403' | '429' | 'bot' | 'quotes' | 'ok';
  delayMs?: number;
  /** Answer the refused call this long after the calls that waited behind it. */
  answerLastMs?: number;
  /** Every call does this instead of sending. */
  acts?: 'bad_value' | 'phrase_in_answer' | 'refused_message' | 'locked_message' | 'own_mark';
}

/** One folder laid out as a sandbox's disk is: a pin, a bridge, and what the child keeps outside itself. */
export interface Disk {
  dir: string;
  stopFile: string;
  control(next: Control): void;
  /** How many requests the child's data service has received, over every process that ever ran here. */
  sent(): number;
  /** The tool each of those requests was made for, in order. */
  sentFor(): string[];
  /** The process ids of every child that has started here, in order. */
  started(): number[];
}

const dirs: string[] = [];
const processes: ChildProcess[] = [];

/** Stop what this module started and remove what it wrote. */
export function cleanUp(): void {
  for (const each of processes) each.kill();
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
}

/** Write a disk holding the bridge's packages and the child, under the package name `pkg` at `version`. */
export function newDisk(pkg = 'stand-in-child', version = '1.0.0'): Disk {
  const dir = mkdtempSync(path.join(tmpdir(), 'stopped-source-'));
  dirs.push(dir);
  const file = (name: string, text: string) => {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  };
  const child = `pin/node_modules/${pkg}`;
  file('bridge/node_modules/@modelcontextprotocol/client/package.json', JSON.stringify({ type: 'module', exports: { '.': './index.js', './stdio': './stdio.js' } }));
  file('bridge/node_modules/@modelcontextprotocol/client/index.js', CLIENT);
  file('bridge/node_modules/@modelcontextprotocol/client/stdio.js', STDIO);
  file('bridge/node_modules/@modelcontextprotocol/server/package.json', JSON.stringify({ type: 'module', exports: './index.js' }));
  file('bridge/node_modules/@modelcontextprotocol/server/index.js', SERVER);
  file(`${child}/package.json`, JSON.stringify({ type: 'module', version, bin: './child.js' }));
  file(`${child}/child.js`, CHILD);
  file(`${child}/control.json`, JSON.stringify({ mode: 'ok' }));
  const lines = (name: string) => {
    const at = path.join(dir, child, name);
    return existsSync(at) ? readFileSync(at, 'utf8').split('\n').filter(Boolean) : [];
  };
  return {
    dir,
    stopFile: path.join(dir, 'stopped.json'),
    control: (next) => file(`${child}/control.json`, JSON.stringify(next)),
    sent: () => lines('sent.log').length,
    sentFor: () => lines('sent.log'),
    started: () => lines('started.log').map(Number),
  };
}

/** NYC Checkbook's own setting, as the lifecycle writes it, with a wait a test can sit through. */
export function stopSetting(disk: Disk, waitMs: number, file = disk.stopFile) {
  return { stop: { ...hostedSourceStop('nyc-checkbook')!, waitMs, file } };
}

export async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

export interface RunningBridge {
  /** Both outputs of the bridge so far. */
  output(): string;
  /** End the bridge process, as a stopped sandbox ends it. */
  end(): Promise<void>;
  port: number;
}

/** Run the bridge's text on a disk, with the config text given, and wait for its ready line. */
export async function runBridge(disk: Disk, configText: string, port: number, token = TOKEN): Promise<RunningBridge> {
  const dir = path.join(disk.dir, 'bridge');
  writeFileSync(path.join(dir, 'bridge.mjs'), BRIDGE_SOURCE);
  writeFileSync(path.join(dir, 'bridge-config.json'), configText);
  const child = spawn(process.execPath, ['bridge.mjs'], { cwd: dir, env: { SOURCE_BRIDGE_TOKEN: token } as unknown as NodeJS.ProcessEnv });
  processes.push(child);
  let out = '';
  child.stdout.on('data', (chunk: Buffer) => { out += chunk.toString('utf8'); });
  child.stderr.on('data', (chunk: Buffer) => { out += chunk.toString('utf8'); });
  for (let tries = 0; !out.includes('BRIDGE_READY'); tries += 1) {
    if (tries > 1200 || child.exitCode !== null) throw new Error(`the bridge did not become ready: ${out}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return {
    output: () => out,
    end: () => new Promise((resolve) => { child.once('close', () => resolve()); child.kill(); }),
    port,
  };
}

export async function until(what: string, holds: () => boolean): Promise<void> {
  for (let tries = 0; tries < 1200; tries += 1) {
    if (holds()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`timed out waiting for ${what}`);
}
