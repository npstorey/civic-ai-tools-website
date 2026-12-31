// npstorey/civic-ai-tools#379: `us-census`, a source this instance runs that is in the inventory file and not in the
// router's code list. Everything here reads the configuration as the app does, `readMcpEnvFromProcess()`, never a
// configuration built by hand, and hands the sandbox SDK a recording stub, so no sandbox is created and no request
// leaves the machine. The key is a placeholder.
//
// WHAT IS CHECKED:
//   - switch and key set: its eight tools route to one hosted server, stated by the package it runs;
//   - switch set, key unset: not offered, and each tool's refusal names the key; switch unset: each names the switch;
//   - the key reaches that source's sandbox only, and every other source's sandbox is given what it was given before;
//   - the committed lockfile is for exactly the entry's pin (`lockfiles.test.ts` reads every hosted entry's);
//   - the tools a run is offered are the eight the entry pins. THE TWO FORMS OF THE HASH: the entry pins the tools as
//     the server sends them (`toolsRef.sha256`, `5001f24d…`), which the router checks at load. A list read through the
//     bridge comes back with one schema key in another position, so this file compares the SORTED form: each tool's
//     input schema with its keys sorted at every depth, the wrapper around it as it is.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as nodeModule from 'node:module';
import type OpenAI from 'openai';

const printed: string[] = [];
for (const level of ['log', 'warn', 'error', 'info'] as const) {
  console[level] = (...args: unknown[]) => {
    printed.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
  };
}

// --- The recording sandbox SDK ---------------------------------------------------

interface ResolveResult { url: string; format?: string | null; shortCircuit?: boolean }
interface LoadResult { format: string; source?: string; shortCircuit?: boolean }
const { registerHooks } = nodeModule as unknown as {
  registerHooks(hooks: {
    resolve?: (specifier: string, context: unknown, next: (s: string, c?: unknown) => ResolveResult) => ResolveResult;
    load?: (url: string, context: unknown, next: (u: string, c?: unknown) => LoadResult) => LoadResult;
  }): void;
};
const STUB_URL = 'file:///us-census-stub/vercel-sandbox.mjs';
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@vercel/sandbox') return { url: STUB_URL, format: 'module', shortCircuit: true };
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url === STUB_URL) {
      return {
        format: 'module',
        shortCircuit: true,
        source: `export const Sandbox = { getOrCreate: (params) => globalThis.__censusSdk.getOrCreate(params) };
                 export class APIError extends Error {}`,
      };
    }
    return next(url, context);
  },
});

interface Created { name: string; env: Record<string, string>; networkPolicy: unknown; updates: unknown[]; files: Array<{ path: string; content: string }> }
const created: Created[] = [];
const sdk = {
  async getOrCreate(params: { name: string; env: Record<string, string>; networkPolicy: unknown; onCreate?: (h: unknown) => Promise<void> }) {
    const record: Created = { name: params.name, env: { ...params.env }, networkPolicy: params.networkPolicy, updates: [], files: [] };
    created.push(record);
    const handle = {
      name: params.name,
      domain: () => 'https://sandbox.fixture.example',
      currentSession: () => ({ sessionId: `census-session-${created.length}` }),
      expiresAt: new Date(Date.now() + 600_000),
      extendTimeout: async () => {},
      writeFiles: async (files: Array<{ path: string; content: string }>) => { record.files.push(...files); },
      update: async (arg: unknown) => { record.updates.push(arg); },
      delete: async () => {},
      runCommand: async (p: { detached?: boolean }) => p.detached
        ? { logs: async function* () { yield { stream: 'stdout', data: 'BRIDGE_READY {}' }; } }
        : { exitCode: 0, stdout: async () => '', stderr: async () => '' },
    };
    await params.onCreate?.(handle);
    return handle;
  },
};
(globalThis as unknown as { __censusSdk: typeof sdk }).__censusSdk = sdk;

// --- The environment, and the app's own readers of it -----------------------------

const SWITCH = 'CENSUS_HOSTING';
const KEY = 'CENSUS_API_KEY';
/** A placeholder, never a real key. */
const PLACEHOLDER = 'placeholder-not-a-key-census-0123456789';
const LEGISLATION_KEY = 'NYS_LEGISLATION_API_KEY';
const LEGISLATION_PLACEHOLDER = 'placeholder-not-a-key-legislation-0123456789';
const SECRET = 'us-census-test-secret-not-a-real-one-0123456789';
const OTHER_HOSTED = ['nyc-charter', 'nyc-checkbook', 'nys-legislation'];
const VARIABLES = [
  'SOCRATA_MCP_URL', 'DATA_COMMONS_MCP_URL', 'BOSTON_OPENCONTEXT_MCP_URL', 'CKAN_MCP_URL', 'SOURCE_ROUTING', 'VERCEL_ENV', 'VERCEL_TARGET_ENV',
  'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', LEGISLATION_KEY, SWITCH, KEY,
  'SOURCE_BRIDGE_SECRET', 'VERCEL_TOKEN', 'VERCEL_TEAM_ID', 'VERCEL_PROJECT_ID', 'VERCEL_OIDC_TOKEN',
];
const OTHERS_ON = { NYC_CHARTER_HOSTING: 'sandbox', NYC_CHECKBOOK_HOSTING: 'sandbox', NYS_LEGISLATION_HOSTING: 'sandbox', [LEGISLATION_KEY]: LEGISLATION_PLACEHOLDER };

async function under<T>(env: Record<string, string>, body: () => Promise<T>): Promise<T> {
  const saved = Object.fromEntries(VARIABLES.map((name) => [name, process.env[name]]));
  for (const name of VARIABLES) delete process.env[name];
  Object.assign(process.env, { SOCRATA_MCP_URL: 'http://127.0.0.1:9/socrata', DATA_COMMONS_MCP_URL: 'http://127.0.0.1:9/dc/mcp', SOURCE_BRIDGE_SECRET: SECRET, SOURCE_ROUTING: 'in-loop' }, env);
  try {
    return await body();
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

const { loadedInventory } = await import('../inventory.ts');
const registry = await import('../registry.ts');
const lifecycle = await import('./lifecycle.ts');
const routing = await import('../routing-mode.ts');
const { offeredMcpTools, mcpToolsFor } = await import('../tools.ts');
const { PIN_LOCKFILES } = await import('./lockfiles.generated.ts');

const ENTRY = loadedInventory().manifest.find((entry) => entry.sourceId === 'us-census')!;
const EXPOSED = ENTRY.toolNames.map((tool) => `census__${tool}`);
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

test('premise: the entry is in the inventory file, not in the code list, and names its switch, its key and eight tools', async () => {
  const { CIVIC_MANIFEST } = await import('@typedstandards/civic-typed-router');
  assert.equal(CIVIC_MANIFEST.some((entry) => entry.sourceId === 'us-census'), false);
  assert.deepEqual([ENTRY.alias, ENTRY.configuration.addressVariable, ENTRY.configuration.keyVariable, EXPOSED.length], ['census', SWITCH, KEY, 8]);
});

test('switch and key set: the eight tools route to one hosted server, named by the package it runs', async () => {
  await under({ [SWITCH]: 'sandbox', [KEY]: PLACEHOLDER }, async () => {
    const configured = registry.readMcpEnvFromProcess();
    const built = registry.buildMcpRegistry(configured);
    assert.deepEqual(Object.keys(built.hosted), ['us-census'], 'the switch does not make the source one this instance runs');
    const server = built.hosted['us-census'];
    assert.deepEqual([server.label, server.alias, server.serverId, server.tools], [ENTRY.displayName, 'census', ENTRY.id, [...ENTRY.toolNames]]);
    assert.deepEqual(server.hosting, {
      kind: 'npm-package', package: '@cyanheads/census-mcp-server', version: '0.9.2', commit: '59c61eca983cad43349b03681df92b3f6a7dc063',
      outbound: ['api.census.gov', 'geocoding.geo.census.gov', 'tigerweb.geo.census.gov'],
    });
    for (const [i, name] of EXPOSED.entries()) {
      const routed = registry.routeToolCall(built, name);
      assert.equal(routed.server, server, `${name} is routed elsewhere`);
      assert.equal(routed.upstreamName, ENTRY.toolNames[i]);
      assert.equal(registry.routedSourceId(name, configured), 'us-census');
      assert.equal(Object.hasOwn(built.unconfiguredTools, name), false);
    }
    assert.deepEqual(registry.configuredMcpServers(configured).filter((row) => row.name === 'us-census'), [{ url: 'pkg:npm/%40cyanheads/census-mcp-server@0.9.2', name: 'us-census' }]);
    // A run whose sources are chosen in the loop may be shown it.
    const directory = routing.directorySet(configured, { enforced: true, states: { 'us-census': 'on' } });
    assert.ok(directory.some((entry) => entry.sourceId === 'us-census'), 'the directory leaves the source out');
    // The configuration carries no key.
    assert.ok(!JSON.stringify(configured).includes(PLACEHOLDER), 'the configuration carries the key');
  });
});

let clients = 0;
/** Every surface that refuses the source's tools, each naming `variable`; no sandbox call. */
async function refusedNaming(env: Record<string, string>, variable: string): Promise<void> {
  await under(env, async () => {
    const configured = registry.readMcpEnvFromProcess();
    const built = registry.buildMcpRegistry(configured);
    assert.deepEqual(built.hosted, {});
    assert.equal(registry.isSourceOffered(configured, 'us-census'), false);
    assert.deepEqual(EXPOSED.map((name) => built.unconfiguredTools[name]), EXPOSED.map(() => variable), `a tool is not refused naming ${variable}`);
    const before = created.length;
    const naming = (error: Error & { variable?: string }) => error instanceof registry.McpConfigurationError && error.variable === variable && error.message.includes(variable);
    // The client builds its registry once, when it is loaded: a copy loaded here
    // reads this environment.
    const client = (await import(`../client.ts?refusal=${(clients += 1)}`)) as typeof import('../client.ts');
    await assert.rejects(client.callMcpTool(EXPOSED[0], {}), naming);
    const directory = routing.directorySet(configured, { enforced: true, states: { socrata: 'on', 'us-census': 'on' } });
    assert.equal(directory.some((entry) => entry.sourceId === 'us-census'), false);
    const inLoop = await routing.createInLoopRouting({ configured, directory, searchable: directory, rule: routing.DIRECTORY_SET_RULE, selection: ['socrata'], callTool: client.callMcpTool });
    assert.equal((await inLoop.loadStep.load('census', { iteration: 1 })).outcome, 'not-offered');
    await assert.rejects(inLoop.executeToolCall(EXPOSED[0], {}), naming);
    assert.equal(created.length, before, 'an unconfigured source made a sandbox call');
  });
}

test('switch set, key unset: not offered, and every tool\'s refusal names the key, once in the log', async () => {
  const lines = () => printed.filter((line) => line.includes(KEY)).length;
  const before = lines();
  await refusedNaming({ [SWITCH]: 'sandbox' }, KEY);
  await refusedNaming({ [SWITCH]: 'sandbox', [KEY]: '  ' }, KEY);
  assert.equal(lines() - before, 1, `the log does not name ${KEY} exactly once`);
  assert.match(printed.filter((line) => line.includes(KEY)).at(-1)!, /CENSUS_HOSTING is sandbox/);
});

test('switch unset, or set to anything but sandbox: not offered, and every tool\'s refusal names the switch', async () => {
  await refusedNaming({}, SWITCH);
  await refusedNaming({ [KEY]: PLACEHOLDER }, SWITCH);
  await refusedNaming({ [SWITCH]: 'on', [KEY]: PLACEHOLDER }, SWITCH);
});

let environment = 0;
/** Wake every hosted source once, and return what each one's sandbox was given. */
async function wakeAll(env: Record<string, string>): Promise<Record<string, Created & { config: Record<string, unknown> }>> {
  return under({ ...env, VERCEL_ENV: `census${(environment += 1)}` }, async () => {
    const built = registry.buildMcpRegistry(registry.readMcpEnvFromProcess());
    const seen: Record<string, Created & { config: Record<string, unknown> }> = {};
    for (const [sourceId, server] of Object.entries(built.hosted)) {
      await lifecycle.wakeHostedSource(server, { secret: SECRET });
      const record = created.at(-1)!;
      seen[sourceId] = { ...record, config: JSON.parse(record.files.find((file) => file.path.endsWith('/bridge-config.json'))!.content) as Record<string, unknown> };
    }
    return seen;
  });
}

test('the key reaches the us-census sandbox only, by name; no other source\'s sandbox moves', async () => {
  const before = await wakeAll(OTHERS_ON);
  const seen = await wakeAll({ ...OTHERS_ON, [SWITCH]: 'sandbox', [KEY]: PLACEHOLDER });
  assert.deepEqual(Object.keys(seen), [...OTHER_HOSTED, 'us-census']);
  const census = seen['us-census'];
  assert.deepEqual(census.env, { SOURCE_BRIDGE_TOKEN: census.env.SOURCE_BRIDGE_TOKEN, [KEY]: PLACEHOLDER });
  assert.deepEqual(census.config, { package: '@cyanheads/census-mcp-server', version: '0.9.2', pinDir: census.config.pinDir, port: 8080, childEnv: [KEY] });
  assert.deepEqual(census.networkPolicy, { allow: ['registry.npmjs.org'] });
  assert.deepEqual(census.updates, [{ networkPolicy: { allow: ['api.census.gov', 'geocoding.geo.census.gov', 'tigerweb.geo.census.gov'] } }]);
  for (const sourceId of OTHER_HOSTED) {
    const { env, config, files } = seen[sourceId];
    assert.equal(Object.hasOwn(env, KEY), false, `${sourceId}'s sandbox has the key's name`);
    assert.ok(!JSON.stringify([env, config, files]).includes(PLACEHOLDER), `${sourceId}'s sandbox has the key`);
    assert.deepEqual(Object.keys(env), Object.keys(before[sourceId].env));
    assert.deepEqual([config, files, seen[sourceId].updates], [before[sourceId].config, before[sourceId].files, before[sourceId].updates]);
  }
  for (const line of printed) assert.ok(!line.includes(PLACEHOLDER), 'a log line carries the key');
});

test('the committed lockfile is for exactly the entry\'s pin, 0.9.2, and holds its 38 packages', () => {
  const lock = PIN_LOCKFILES['@cyanheads/census-mcp-server@0.9.2'];
  assert.ok(lock, 'no lockfile is committed for the entry\'s pin');
  assert.deepEqual(lock.packages['']?.dependencies, { '@cyanheads/census-mcp-server': '0.9.2' });
  assert.equal(lock.packages['node_modules/@cyanheads/census-mcp-server']?.version, '0.9.2');
  assert.equal(Object.keys(lock.packages).length - 1, 38);
});

type FunctionTool = Extract<OpenAI.ChatCompletionTool, { type: 'function' }>;
function keysSorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(keysSorted);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, member]) => [key, keysSorted(member)]));
}

test('the tools a run is offered are the eight the entry pins: compared in the sorted form, where the entry pins the form the server sends', async () => {
  await under({ [SWITCH]: 'sandbox', [KEY]: PLACEHOLDER }, async () => {
    const { router } = loadedInventory();
    const offered = offeredMcpTools(mcpToolsFor(undefined, router), registry.readMcpEnvFromProcess(), undefined, router)
      .filter((tool): tool is FunctionTool => tool.type === 'function' && EXPOSED.includes(tool.function.name));
    assert.deepEqual(offered.map((tool) => tool.function.name), EXPOSED);
    // By the server's own names, as the entry and the server have them.
    const own = offered.map(({ function: f }) => ({ type: 'function', function: { name: router.upstreamToolName(f.name), description: f.description, parameters: f.parameters } }));
    assert.equal(sha256(JSON.stringify(own)), '5001f24d73834d8038897e94b2aaafd57183b039ddb588017dbf29d0c1b4330c', 'not the form the entry pins');
    const sorted = own.map((tool) => ({ ...tool, function: { ...tool.function, parameters: keysSorted(tool.function.parameters) } }));
    assert.equal(sha256(JSON.stringify(sorted)), '282a90c1ed5b208f116ba5de5997caeecee6519841e8e6e2d9acab5c0977649e');
  });
});
