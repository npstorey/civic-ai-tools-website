// The hosted-source health check does not follow redirects.
//
// WHAT IS DRIVEN. The real `wakeHostedSource` and the `checkBridge` it returns, with the sandbox SDK replaced by a
// scripted one (the shape `dead-bridge-driven.test.ts` uses) and the bridge by a scripted server on loopback that
// answers `/health`. Each of the two checks is answered 301, 302, 307 and 308, pointing to another port, to another
// host name, and to another path on the same server.
//   - The check that waits for a bridge counts a redirect as "not ready": it asks the same address again, and the wake
//     fails at its deadline when nothing but a redirect ever comes.
//   - The check after a failed call counts a redirect as no answer: the bridge is started again, once.
// The second address receives no request in either.
//
// THE PREMISE is measured first: a `fetch` with no option of its own arrives at the second address for every status and
// target used here, so a count of zero says something.
//
// Run with: npm test
//   (or: node --test --experimental-strip-types src/lib/mcp/hosting/health-check-does-not-follow-redirects.test.ts)

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import * as nodeModule from 'node:module';
import type { AddressInfo } from 'node:net';

interface ResolveResult { url: string; format?: string | null; shortCircuit?: boolean }
interface LoadResult { format: string; source?: string; shortCircuit?: boolean }
type NextResolve = (specifier: string, context?: unknown) => ResolveResult;
type NextLoad = (url: string, context?: unknown) => LoadResult;
const { registerHooks } = nodeModule as unknown as {
  registerHooks(hooks: {
    resolve?: (specifier: string, context: unknown, nextResolve: NextResolve) => ResolveResult;
    load?: (url: string, context: unknown, nextLoad: NextLoad) => LoadResult;
  }): void;
};
const STUB_URL = 'file:///health-check-stub/vercel-sandbox.mjs';
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@vercel/sandbox') return { url: STUB_URL, format: 'module', shortCircuit: true };
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === STUB_URL) {
      return {
        format: 'module',
        shortCircuit: true,
        source: `export const Sandbox = { getOrCreate: (params) => globalThis.__healthCheckSdk.getOrCreate(params) };
                 export class APIError extends Error {}`,
      };
    }
    return nextLoad(url, context);
  },
});

for (const k of ['VERCEL_ENV', 'VERCEL_TARGET_ENV', 'VERCEL_TOKEN', 'http_proxy', 'https_proxy', 'HTTP_PROXY', 'HTTPS_PROXY']) delete process.env[k];
const SECRET = 'not-a-credential';
process.env.NYC_CHARTER_HOSTING = 'sandbox';
process.env.SOURCE_BRIDGE_SECRET = SECRET;
process.env.SOCRATA_MCP_URL = 'http://127.0.0.1:9/never';

// --- The scripted bridge, and the second address ----------------------------------------

/** Where the bridge's next `/health` answers send the request, one entry per answer; once empty it answers 200. */
let redirects: { status: number; location: string }[] = [];
/** How many `/health` requests reached the bridge's own address. */
let asked = 0;
/** Every request that arrived anywhere but there. */
let second: string[] = [];
let bridgeHost = '';

const bridge = http.createServer((req, res) => {
  if (req.headers.host !== bridgeHost || req.url !== '/health') {
    second.push(`${req.method} ${req.headers.host}${req.url}`);
    res.writeHead(200);
    res.end('{}');
    return;
  }
  asked += 1;
  const redirect = redirects.shift();
  if (redirect) res.writeHead(redirect.status, { location: redirect.location });
  else res.writeHead(200);
  res.end();
});
const other = http.createServer((req, res) => {
  second.push(`${req.method} ${req.headers.host}${req.url}`);
  res.writeHead(200);
  res.end('{}');
});

const portOf = (server: http.Server): number => (server.address() as AddressInfo).port;
const listen = (server: http.Server) => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

const STATUSES = [301, 302, 307, 308];
const targets = (): { to: string; location: string }[] => [
  { to: 'another port', location: `http://127.0.0.1:${portOf(other)}/health` },
  { to: 'another host name', location: `http://localhost:${portOf(bridge)}/health` },
  { to: 'another path on the same server', location: `http://${bridgeHost}/elsewhere/health` },
];
const cases = () => STATUSES.flatMap((status) => targets().map(({ to, location }) => ({ at: `${status} to ${to}`, status, location })));

// --- The scripted sandbox SDK ------------------------------------------------------------

const sdk = {
  sessionId: '',
  wake: 'running' as 'create' | 'running',
  /** Whether a bridge started by the lifecycle prints its ready line. */
  startsReady: true,
  starts: 0,
  async getOrCreate(params: { onCreate?: (h: unknown) => Promise<void> }) {
    const sessionId = sdk.sessionId;
    const handle = {
      domain: () => `http://${bridgeHost}`,
      currentSession: () => ({ sessionId }),
      expiresAt: new Date(Date.now() + 10 * 60_000),
      extendTimeout: async () => {},
      writeFiles: async () => {},
      update: async () => {},
      delete: async () => {},
      runCommand: async (command: { detached?: boolean }) => {
        if (!command.detached) return { exitCode: 0, stdout: async () => '', stderr: async () => '' };
        sdk.starts += 1;
        const ready = sdk.startsReady;
        return { logs: async function* () { if (ready) yield { stream: 'stdout', data: 'BRIDGE_READY {}' }; } };
      },
    };
    if (sdk.wake === 'create') await params.onCreate?.(handle);
    return handle;
  },
};
(globalThis as unknown as { __healthCheckSdk: typeof sdk }).__healthCheckSdk = sdk;

const { buildMcpRegistry, readMcpEnvFromProcess } = await import('../registry.ts');
const { wakeHostedSource, HostedSourceUnavailableError } = await import('./lifecycle.ts');
const SOURCE = buildMcpRegistry(readMcpEnvFromProcess()).hosted['nyc-charter'];

let sessions = 0;
/** Wake the source into a session this process has not seen: `running`, so the bridge is waited for, or `create`. */
function wakeNewSession(wake: 'create' | 'running', deadlineMs?: number) {
  sessions += 1;
  sdk.sessionId = `health-${sessions}`;
  sdk.wake = wake;
  sdk.startsReady = true;
  redirects = wake === 'create' ? [] : redirects;
  asked = 0;
  second = [];
  return wakeHostedSource(SOURCE, { secret: SECRET, ...(deadlineMs !== undefined ? { deadlineMs } : {}) });
}

const realLog = console.log;
before(async () => {
  await Promise.all([listen(bridge), listen(other)]);
  bridgeHost = `127.0.0.1:${portOf(bridge)}`;
  console.log = () => {};
});
after(() => {
  console.log = realLog;
  for (const server of [bridge, other]) {
    server.closeAllConnections();
    server.close();
  }
});

test('premise: a fetch with no option of its own arrives at the second address, for every status and target', async () => {
  for (const { at, status, location } of cases()) {
    redirects = [{ status, location }];
    second = [];
    const response = await fetch(`http://${bridgeHost}/health`);
    await response.body?.cancel();
    assert.equal(response.status, 200, at);
    assert.equal(second.length, 1, `${at}: the second address received ${second.length} requests`);
  }
});

test('waiting for a bridge: a redirect is not followed and is "not ready", so the same address is asked again', async () => {
  for (const { at, status, location } of cases()) {
    redirects = [{ status, location }];
    const woken = await wakeNewSession('running');
    assert.equal(woken.wake, 'running', at);
    assert.deepEqual(second, [], `${at}: the second address received a request`);
    assert.equal(asked, 2, `${at}: the bridge was asked ${asked} times, not once for the redirect and once more`);
  }
});

test('waiting for a bridge: when only a redirect ever comes, the wake fails unavailable at its deadline', async () => {
  const { location } = targets()[0];
  redirects = Array.from({ length: 50 }, () => ({ status: 307, location }));
  await assert.rejects(wakeNewSession('running', 600), (error: unknown) => error instanceof HostedSourceUnavailableError);
  redirects = [];
  assert.deepEqual(second, [], 'the second address received a request');
  assert.ok(asked >= 2, `the bridge was asked ${asked} times`);
});

test('after a failed call: a redirect is not followed and is no answer, so the bridge is started again, once', async () => {
  for (const { at, status, location } of cases()) {
    const woken = await wakeNewSession('create');
    const starts = sdk.starts;
    redirects = [{ status, location }];
    const state = await woken.checkBridge();
    assert.deepEqual(second, [], `${at}: the second address received a request`);
    assert.equal(state, 'recovered', at);
    assert.equal(sdk.starts - starts, 1, `${at}: the bridge was started ${sdk.starts - starts} times`);
  }
});

test('after a failed call: when the restart fails and the last check is a redirect too, the bridge is dead', async () => {
  const { location } = targets()[0];
  const woken = await wakeNewSession('create');
  sdk.startsReady = false;
  redirects = [{ status: 307, location }, { status: 307, location }];
  assert.equal(await woken.checkBridge(), 'dead');
  assert.deepEqual(second, [], 'the second address received a request');
  assert.equal(asked, 2, 'the bridge was asked once before the restart and once after');
});
