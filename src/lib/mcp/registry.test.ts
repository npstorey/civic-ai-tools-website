// Unit tests for the multi-MCP routing registry.
//
// Run with: node --test --experimental-strip-types src/lib/mcp/registry.test.ts
//
// These tests assert the M9.1 routing contract: Socrata tool names route to
// the Socrata endpoint; Data Commons tool names route to the Data Commons
// endpoint with the X-API-Key header attached; unknown tools do not
// accidentally resolve to either server.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMcpRegistry,
  getMissingMcpRoutingError,
  McpConfigurationError,
  resolveServerForTool,
  readMcpEnvFromProcess,
  routeToolCall,
  routedSourceId,
  skillRoutingTraceAttributes,
  SOCRATA_TRUSTED_CLIENT_KEY_HEADER,
  type McpServerConfig,
} from './registry.ts';
import { buildMcpRequestHeaders } from './client.ts';
import { dispatchRouter } from './served-sources.ts';
import { CIVIC_MANIFEST, civicRouter, createCivicRouter } from '@typedstandards/civic-typed-router';

const TEST_ENV = {
  socrataUrl: 'https://socrata-mcp.example.org',
  dataCommonsUrl: 'https://api.datacommons.org/mcp',
  dataCommonsApiKey: 'test-key-abc',
  bostonOpencontextUrl: 'https://data-mcp.boston.example.org/mcp',
};

test('Socrata tool names route to the Socrata endpoint', () => {
  const registry = buildMcpRegistry(TEST_ENV);
  // By full name (S2-B, G1-1 = A): since router 0.8.0 a bare get_data or fetch is refused as ambiguous, because
  // NYC City Record, a pack over Socrata, has both.
  for (const toolName of ['socrata__get_data', 'socrata__search', 'socrata__fetch']) {
    // An addressed server: these sources are configured with an address.
    const server = resolveServerForTool(registry, toolName) as McpServerConfig | undefined;
    assert.ok(server, `expected server for tool "${toolName}"`);
    assert.equal(server!.sourceId, 'socrata');
    assert.equal(server!.endpointUrl, 'https://socrata-mcp.example.org/mcp');
    assert.equal(server!.headers, undefined, 'Socrata server carries no auth headers');
  }
});

test('Data Commons tool names route to the Data Commons endpoint with X-API-Key', () => {
  const registry = buildMcpRegistry(TEST_ENV);
  for (const toolName of ['search_indicators', 'get_observations']) {
    // An addressed server: these sources are configured with an address.
    const server = resolveServerForTool(registry, toolName) as McpServerConfig | undefined;
    assert.ok(server, `expected server for tool "${toolName}"`);
    assert.equal(server!.sourceId, 'data-commons');
    assert.equal(server!.endpointUrl, 'https://api.datacommons.org/mcp');
    assert.deepEqual(server!.headers, { 'X-API-Key': 'test-key-abc' });
  }
});

test('Boston OpenContext tool names route to the OpenContext endpoint with no auth header', () => {
  const registry = buildMcpRegistry(TEST_ENV);
  const expected = [
    'ckan__search_datasets',
    'ckan__get_dataset',
    'ckan__query_data',
    'ckan__get_schema',
    'ckan__execute_sql',
    'ckan__aggregate_data',
  ];
  for (const toolName of expected) {
    // An addressed server: these sources are configured with an address.
    const server = resolveServerForTool(registry, toolName) as McpServerConfig | undefined;
    assert.ok(server, `expected server for tool "${toolName}"`);
    assert.equal(server!.sourceId, 'boston-opencontext');
    assert.equal(server!.endpointUrl, 'https://data-mcp.boston.example.org/mcp');
    assert.equal(server!.headers, undefined, 'OpenContext is unauthenticated; no auth headers expected');
  }
});

test('Unknown tool names do not resolve to any server', () => {
  const registry = buildMcpRegistry(TEST_ENV);
  assert.equal(resolveServerForTool(registry, 'get_observation_typo'), undefined);
  assert.equal(resolveServerForTool(registry, 'delete_data'), undefined);
  assert.equal(resolveServerForTool(registry, ''), undefined);
});

test('Bare Socrata URL gets /mcp appended; DC + OpenContext URLs are not double-appended', () => {
  const registry = buildMcpRegistry({
    socrataUrl: 'https://socrata-mcp.example.org',
    dataCommonsUrl: 'https://api.datacommons.org/mcp',
    bostonOpencontextUrl: 'https://data-mcp.boston.example.org/mcp',
  });
  assert.equal(registry.servers.socrata.endpointUrl, 'https://socrata-mcp.example.org/mcp');
  assert.equal(registry.servers['data-commons'].endpointUrl, 'https://api.datacommons.org/mcp');
  assert.equal(registry.servers['boston-opencontext'].endpointUrl, 'https://data-mcp.boston.example.org/mcp');
});

test('Trailing slash on any env var is normalized', () => {
  const registry = buildMcpRegistry({
    socrataUrl: 'https://socrata-mcp.example.org/',
    dataCommonsUrl: 'https://api.datacommons.org/mcp/',
    bostonOpencontextUrl: 'https://data-mcp.boston.example.org/mcp/',
  });
  assert.equal(registry.servers.socrata.endpointUrl, 'https://socrata-mcp.example.org/mcp');
  assert.equal(registry.servers['data-commons'].endpointUrl, 'https://api.datacommons.org/mcp');
  assert.equal(registry.servers['boston-opencontext'].endpointUrl, 'https://data-mcp.boston.example.org/mcp');
});

test('Missing Data Commons API key omits the auth header entirely', () => {
  const registry = buildMcpRegistry({
    socrataUrl: 'https://socrata-mcp.example.org',
    dataCommonsUrl: 'https://api.datacommons.org/mcp',
    bostonOpencontextUrl: 'https://data-mcp.boston.example.org/mcp',
    // no dataCommonsApiKey
  });
  assert.equal(registry.servers['data-commons'].headers, undefined);
});

test('readMcpEnvFromProcess: Socrata and Boston OpenContext have NO fallback; Data Commons keeps its public default (#258 C4; sprint 238 D2)', () => {
  const originalSocrata = process.env.SOCRATA_MCP_URL;
  const originalDc = process.env.DATA_COMMONS_MCP_URL;
  const originalKey = process.env.DATA_COMMONS_API_KEY;
  const originalBoston = process.env.BOSTON_OPENCONTEXT_MCP_URL;
  delete process.env.SOCRATA_MCP_URL;
  delete process.env.DATA_COMMONS_MCP_URL;
  delete process.env.DATA_COMMONS_API_KEY;
  delete process.env.BOSTON_OPENCONTEXT_MCP_URL;
  try {
    const env = readMcpEnvFromProcess();
    // Unset means unconfigured — never a substituted reference host.
    assert.equal(env.socrataUrl, undefined);
    // The Data Commons default is a third-party PUBLIC endpoint, not
    // reference infrastructure; it stays.
    assert.equal(env.dataCommonsUrl, 'https://api.datacommons.org/mcp');
    assert.equal(env.dataCommonsApiKey, undefined);
    // Boston OpenContext is opt-in (sprint 238, D2): unset is unconfigured —
    // no substituted endpoint — and so are empty and whitespace-only.
    assert.equal(env.bostonOpencontextUrl, undefined);
    process.env.BOSTON_OPENCONTEXT_MCP_URL = '';
    assert.equal(readMcpEnvFromProcess().bostonOpencontextUrl, undefined);
    process.env.BOSTON_OPENCONTEXT_MCP_URL = '   ';
    assert.equal(readMcpEnvFromProcess().bostonOpencontextUrl, undefined);
    process.env.BOSTON_OPENCONTEXT_MCP_URL = 'https://opencontext.example.org/mcp';
    assert.equal(readMcpEnvFromProcess().bostonOpencontextUrl, 'https://opencontext.example.org/mcp');

    // Empty and whitespace-only count as absent, matching the preflight.
    process.env.SOCRATA_MCP_URL = '   ';
    assert.equal(readMcpEnvFromProcess().socrataUrl, undefined);

    // Set, the exact configured value comes through.
    process.env.SOCRATA_MCP_URL = 'https://socrata-mcp.example.org';
    assert.equal(readMcpEnvFromProcess().socrataUrl, 'https://socrata-mcp.example.org');
  } finally {
    if (originalSocrata !== undefined) process.env.SOCRATA_MCP_URL = originalSocrata;
    else delete process.env.SOCRATA_MCP_URL;
    if (originalDc !== undefined) process.env.DATA_COMMONS_MCP_URL = originalDc;
    if (originalKey !== undefined) process.env.DATA_COMMONS_API_KEY = originalKey;
    if (originalBoston !== undefined) process.env.BOSTON_OPENCONTEXT_MCP_URL = originalBoston;
    else delete process.env.BOSTON_OPENCONTEXT_MCP_URL;
  }
});

// socrata-mcp-server#110: the trusted-client key. The value below is an
// obvious fake; nothing here reaches a network.
const FAKE_TRUSTED_KEY = 'fake-trusted-client-key-for-tests';

test('readMcpEnvFromProcess: SOCRATA_TRUSTED_CLIENT_KEY is read when set, and absent (not empty) when unset, empty or whitespace', () => {
  const original = process.env.SOCRATA_TRUSTED_CLIENT_KEY;
  try {
    delete process.env.SOCRATA_TRUSTED_CLIENT_KEY;
    assert.ok(!('socrataTrustedClientKey' in readMcpEnvFromProcess()), 'unset: the field is absent, so the configuration keeps its shape');
    process.env.SOCRATA_TRUSTED_CLIENT_KEY = '';
    assert.ok(!('socrataTrustedClientKey' in readMcpEnvFromProcess()));
    process.env.SOCRATA_TRUSTED_CLIENT_KEY = '   ';
    assert.ok(!('socrataTrustedClientKey' in readMcpEnvFromProcess()));
    process.env.SOCRATA_TRUSTED_CLIENT_KEY = FAKE_TRUSTED_KEY;
    assert.equal(readMcpEnvFromProcess().socrataTrustedClientKey, FAKE_TRUSTED_KEY);
  } finally {
    if (original !== undefined) process.env.SOCRATA_TRUSTED_CLIENT_KEY = original;
    else delete process.env.SOCRATA_TRUSTED_CLIENT_KEY;
  }
});

test('socrata-mcp-server#110: with the key set, the Socrata server sends X-Trusted-Client-Key on every request and no other server does', () => {
  const registry = buildMcpRegistry({ ...TEST_ENV, socrataTrustedClientKey: FAKE_TRUSTED_KEY });
  const socrata = registry.servers.socrata;
  assert.deepEqual(socrata.headers, { [SOCRATA_TRUSTED_CLIENT_KEY_HEADER]: FAKE_TRUSTED_KEY });
  assert.equal(SOCRATA_TRUSTED_CLIENT_KEY_HEADER, 'X-Trusted-Client-Key');
  // Before a session (the handshake, a modern request) and on one.
  for (const sessionId of [null, 'session-xyz']) {
    assert.equal(buildMcpRequestHeaders(socrata, sessionId)['X-Trusted-Client-Key'], FAKE_TRUSTED_KEY);
  }
  // A pack over Socrata (NYC City Record) is sent to the base's server object, so its calls carry it too.
  const pack = resolveServerForTool(registry, 'nyc_record__get_data') as McpServerConfig | undefined;
  assert.equal(pack, socrata, 'premise — a pack call resolves to the Socrata server object');
  // No other server carries it; Data Commons keeps exactly its own key.
  assert.deepEqual(registry.servers['data-commons'].headers, { 'X-API-Key': 'test-key-abc' });
  for (const [sourceId, server] of Object.entries(registry.servers)) {
    if (sourceId === 'socrata') continue;
    assert.ok(!('X-Trusted-Client-Key' in buildMcpRequestHeaders(server, null)), `${sourceId} must not receive the Socrata key`);
  }
});

test('socrata-mcp-server#110: with the key unset, the Socrata server sends no X-Trusted-Client-Key header', () => {
  const socrata = buildMcpRegistry(TEST_ENV).servers.socrata;
  assert.equal(socrata.headers, undefined);
  assert.ok(!('X-Trusted-Client-Key' in buildMcpRequestHeaders(socrata, null)));
});

// The hosted CKAN server's trusted-client key: the same header, its own
// variable and its own value. Two obvious fakes, never equal, so a key sent to
// the wrong server cannot read as the right one.
const FAKE_CKAN_KEY = 'fake-ckan-trusted-client-key-for-tests';
const CKAN_ENV = { ...TEST_ENV, ckanUrl: 'https://ckan-mcp.example.org' };

test('readMcpEnvFromProcess: CKAN_TRUSTED_CLIENT_KEY is read when set; unset, empty or whitespace, the configuration keeps its exact shape', () => {
  const names = ['CKAN_TRUSTED_CLIENT_KEY', 'SOCRATA_TRUSTED_CLIENT_KEY'] as const;
  const originals = names.map((name) => process.env[name]);
  try {
    // Beside the Socrata key unset and set: neither variable moves the other's field.
    for (const socrata of [undefined, FAKE_TRUSTED_KEY]) {
      if (socrata === undefined) delete process.env.SOCRATA_TRUSTED_CLIENT_KEY;
      else process.env.SOCRATA_TRUSTED_CLIENT_KEY = socrata;
      delete process.env.CKAN_TRUSTED_CLIENT_KEY;
      const unset = readMcpEnvFromProcess();
      assert.ok(!('ckanTrustedClientKey' in unset), 'unset: the field is absent');
      assert.equal(unset.socrataTrustedClientKey, socrata);
      for (const blank of ['', '   ']) {
        process.env.CKAN_TRUSTED_CLIENT_KEY = blank;
        const read = readMcpEnvFromProcess();
        assert.ok(!('ckanTrustedClientKey' in read), `${JSON.stringify(blank)}: the field is absent`);
        assert.deepEqual(read, unset, `${JSON.stringify(blank)}: the configuration is the unset one`);
      }
      process.env.CKAN_TRUSTED_CLIENT_KEY = FAKE_CKAN_KEY;
      assert.deepEqual(readMcpEnvFromProcess(), { ...unset, ckanTrustedClientKey: FAKE_CKAN_KEY }, 'set: one field more, and nothing else moves');
    }
  } finally {
    names.forEach((name, i) => {
      if (originals[i] !== undefined) process.env[name] = originals[i];
      else delete process.env[name];
    });
  }
});

test('with both keys set, the CKAN server and the Socrata server each send their own key, and no other server sends one', () => {
  const registry = buildMcpRegistry({ ...CKAN_ENV, socrataTrustedClientKey: FAKE_TRUSTED_KEY, ckanTrustedClientKey: FAKE_CKAN_KEY });
  assert.deepEqual(registry.servers['ckan-server'].headers, { 'X-Trusted-Client-Key': FAKE_CKAN_KEY });
  assert.deepEqual(registry.servers.socrata.headers, { 'X-Trusted-Client-Key': FAKE_TRUSTED_KEY });
  // Every tool of the CKAN server's own, before a session (the handshake, a modern request) and on one.
  const own = Object.keys(registry.toolIndex).filter((name) => registry.toolIndex[name] === 'ckan-server');
  assert.equal(own.length, 7, 'premise — the CKAN server routes its seven tools');
  for (const toolName of own) {
    const server = resolveServerForTool(registry, toolName) as McpServerConfig;
    for (const sessionId of [null, 'session-xyz']) {
      assert.equal(buildMcpRequestHeaders(server, sessionId)['X-Trusted-Client-Key'], FAKE_CKAN_KEY, toolName);
    }
  }
  const others = Object.entries(registry.servers).filter(([sourceId]) => sourceId !== 'ckan-server' && sourceId !== 'socrata');
  assert.deepEqual(others.map(([sourceId]) => sourceId), ['data-commons', 'boston-opencontext'], 'premise — the other addressed servers are here');
  for (const [sourceId, server] of others) {
    assert.ok(!('X-Trusted-Client-Key' in buildMcpRequestHeaders(server, null)), `${sourceId} must receive neither key`);
  }
});

test('with one trusted-client key set, or neither, a server whose key is unset sends no X-Trusted-Client-Key header', () => {
  const ckanOnly = buildMcpRegistry({ ...CKAN_ENV, ckanTrustedClientKey: FAKE_CKAN_KEY }).servers;
  assert.deepEqual(ckanOnly['ckan-server'].headers, { 'X-Trusted-Client-Key': FAKE_CKAN_KEY });
  assert.equal(ckanOnly.socrata.headers, undefined);
  const socrataOnly = buildMcpRegistry({ ...CKAN_ENV, socrataTrustedClientKey: FAKE_TRUSTED_KEY }).servers;
  assert.deepEqual(socrataOnly.socrata.headers, { 'X-Trusted-Client-Key': FAKE_TRUSTED_KEY });
  const neither = buildMcpRegistry(CKAN_ENV).servers;
  for (const server of [socrataOnly['ckan-server'], neither['ckan-server']]) {
    assert.equal(server.headers, undefined);
    assert.ok(!('X-Trusted-Client-Key' in buildMcpRequestHeaders(server, null)));
  }
});

// The inventory holds no pack over the CKAN server, and `servedSourceMapOf`
// (`./served-sources.ts`) refuses one, so no run can send such a call today.
// This is the registry's half: a pack over it, in a router built here, has no
// server of its own and is sent to the CKAN server's object, key included.
test('a pack over the CKAN server is sent to that server, with its key', () => {
  const template = CIVIC_MANIFEST.find((entry) => entry.sourceId === 'nyc-record')!;
  const base = CIVIC_MANIFEST.find((entry) => entry.sourceId === 'ckan-server')!;
  const pack = {
    ...template,
    id: 'fixture-ckan-pack@https://data.example.org',
    alias: 'fixture_ckan',
    sourceId: 'fixture-ckan-pack',
    displayName: 'Fixture CKAN pack',
    base: base.sourceId,
    configuration: base.configuration,
    toolNames: ['ckan_package_search'],
    tools: base.tools.filter((tool) => tool.type === 'function' && tool.function.name === 'ckan_package_search'),
    toolsFor: undefined,
  } as unknown as (typeof CIVIC_MANIFEST)[number];
  const router = createCivicRouter([...CIVIC_MANIFEST, pack]);
  const registry = buildMcpRegistry({ ...CKAN_ENV, socrataTrustedClientKey: FAKE_TRUSTED_KEY, ckanTrustedClientKey: FAKE_CKAN_KEY }, undefined, router);
  const routed = resolveServerForTool(registry, 'fixture_ckan__ckan_package_search', router.dispatchMap) as McpServerConfig | undefined;
  assert.ok(routed, 'premise — the pack call resolves to a server');
  assert.equal(routed, registry.servers['ckan-server']);
  assert.equal(buildMcpRequestHeaders(routed, null)['X-Trusted-Client-Key'], FAKE_CKAN_KEY);
});

test('#258 C4: with no socrataUrl the registry omits the Socrata server and names the variable per tool', () => {
  const registry = buildMcpRegistry({
    dataCommonsUrl: 'https://api.datacommons.org/mcp',
    bostonOpencontextUrl: 'https://data-mcp.boston.example.org/mcp',
  });
  assert.equal(registry.servers.socrata, undefined, 'no Socrata server entry');
  for (const toolName of ['get_data', 'search', 'fetch']) {
    // Either spelling resolves to no server; the variable is recorded under
    // the exposed name the model is offered (#599 W3).
    const upstream = civicRouter.upstreamToolName(toolName);
    const exposed = [...civicRouter.dispatchMap.values()].find((t) => t.sourceId === 'socrata' && t.upstreamName === upstream)!.exposedName;
    assert.equal(resolveServerForTool(registry, upstream), undefined, `${upstream} resolves to no server`);
    assert.equal(resolveServerForTool(registry, exposed), undefined, `${exposed} resolves to no server`);
    assert.equal(registry.unconfiguredTools[exposed], 'SOCRATA_MCP_URL', `${exposed} names its missing variable`);
  }
  // The other sources are unaffected.
  assert.equal(resolveServerForTool(registry, 'search_indicators')!.sourceId, 'data-commons');
  assert.equal(resolveServerForTool(registry, 'ckan__query_data')!.sourceId, 'boston-opencontext');
  // A registry with every source on has nothing unconfigured. With a hosted
  // source's switch unset (router 0.3.0, #617 P3; router 0.6.0's three more,
  // R8 W3, two since router 0.8.0 made NYC City Record a pack over Socrata), its
  // tools are refused naming its own switch, and nothing else is.
  // The U.S. Census server is one more, named by the inventory file and not by
  // the code list (npstorey/civic-ai-tools#379), so its rows are read there.
  // So are the three this app reads no switch for yet (#916): no
  // configuration offers them, so their tools are refused in every one.
  const NO_SWITCH_YET = ['nyc-311', 'nyc-council', 'ny-data-registry'];
  const switchedTools = (sourceIds: readonly string[]) => Object.fromEntries(
    [...civicRouter.manifest, ...dispatchRouter().manifest.filter((e) => ['us-census', ...NO_SWITCH_YET].includes(e.sourceId))]
      .filter((e) => sourceIds.includes(e.sourceId))
      .flatMap((e) => e.toolNames.map((t) => [`${e.alias}__${t}`, e.configuration.addressVariable])),
  );
  // Router 0.11.0 (CKAN-1 P3): the Boston pack is optional and its base's
  // variable, `CKAN_MCP_URL`, is unset in every registry here, so its six
  // tools are refused naming it, as an unset switch's are. Since router
  // 0.12.0 (CKAN-2-WEB P1) the pack is retired and the CKAN server's own
  // seven tools are refused naming it instead.
  assert.deepEqual(
    buildMcpRegistry({ ...TEST_ENV, nycCharterHosting: 'sandbox', nycCheckbookHosting: 'sandbox', nysLegislationHosting: 'sandbox', hostedSources: { 'us-census': 'sandbox' } }).unconfiguredTools,
    switchedTools(['ckan-server', ...NO_SWITCH_YET]),
  );
  assert.deepEqual(
    buildMcpRegistry({ ...TEST_ENV, nycCharterHosting: 'sandbox' }).unconfiguredTools,
    switchedTools(['nyc-checkbook', 'nys-legislation', 'ckan-server', 'us-census', ...NO_SWITCH_YET]),
  );
  assert.deepEqual(
    buildMcpRegistry(TEST_ENV).unconfiguredTools,
    switchedTools(['nyc-charter', 'nyc-checkbook', 'nys-legislation', 'ckan-server', 'us-census', ...NO_SWITCH_YET]),
  );
  assert.equal(
    Object.values(buildMcpRegistry(TEST_ENV).unconfiguredTools).filter((v) => v === 'NYC_CHARTER_HOSTING').length,
    5,
    "Charter's five tools name its switch, as before the bump",
  );
});

test('#258 C4: getMissingMcpRoutingError refuses on unset/empty and passes on a configured value', () => {
  const originalSocrata = process.env.SOCRATA_MCP_URL;
  try {
    delete process.env.SOCRATA_MCP_URL;
    const missing = getMissingMcpRoutingError();
    assert.ok(missing instanceof McpConfigurationError);
    assert.equal(missing!.code, 'mcp_not_configured');
    assert.match(missing!.message, /SOCRATA_MCP_URL/, 'the error names the variable');

    process.env.SOCRATA_MCP_URL = '   ';
    assert.ok(getMissingMcpRoutingError() instanceof McpConfigurationError, 'whitespace-only is absent');

    process.env.SOCRATA_MCP_URL = 'https://socrata-mcp.example.org';
    assert.equal(getMissingMcpRoutingError(), null);
  } finally {
    if (originalSocrata !== undefined) process.env.SOCRATA_MCP_URL = originalSocrata;
    else delete process.env.SOCRATA_MCP_URL;
  }
});

test('#258 A9: the trace records exactly the configured Socrata URL, or omits the field entirely', () => {
  // Configured: the recorded value is the configured value, verbatim.
  const configured = skillRoutingTraceAttributes({
    socrataUrl: 'https://socrata-mcp.example.org',
    dataCommonsUrl: 'https://api.datacommons.org/mcp',
    bostonOpencontextUrl: 'https://data-mcp.boston.example.org/mcp',
  });
  assert.deepEqual(configured, {
    'skill.mcp_server_url': 'https://socrata-mcp.example.org',
    'skill.data_commons_url': 'https://api.datacommons.org/mcp',
  });

  // Unconfigured: the key is ABSENT — not defaulted, not empty-string.
  const unconfigured = skillRoutingTraceAttributes({
    dataCommonsUrl: 'https://api.datacommons.org/mcp',
    bostonOpencontextUrl: 'https://data-mcp.boston.example.org/mcp',
  });
  assert.ok(!('skill.mcp_server_url' in unconfigured), 'no defaulted routing in the signed trace');
  assert.deepEqual(unconfigured, { 'skill.data_commons_url': 'https://api.datacommons.org/mcp' });
});

test('Stateless server: request headers omit mcp-session-id, keep X-API-Key', () => {
  // The Data Commons hosted endpoint is stateless and returns no
  // mcp-session-id on initialize. Tool calls against such a server must
  // still carry the registry-supplied headers (X-API-Key) but NOT an
  // mcp-session-id header — which would otherwise be 'null' or 'undefined'
  // coerced to a string.
  const registry = buildMcpRegistry(TEST_ENV);
  const dataCommons = registry.servers['data-commons'];
  const headers = buildMcpRequestHeaders(dataCommons, null);
  assert.equal(headers['Content-Type'], 'application/json');
  assert.equal(headers['Accept'], 'application/json, text/event-stream');
  assert.equal(headers['X-API-Key'], 'test-key-abc');
  assert.ok(!('mcp-session-id' in headers), 'stateless server must not emit mcp-session-id header');

  // Contrast: a stateful Socrata server with an issued session id should
  // include the header.
  const socrata = registry.servers.socrata;
  const statefulHeaders = buildMcpRequestHeaders(socrata, 'session-xyz');
  assert.equal(statefulHeaders['mcp-session-id'], 'session-xyz');

  // Socrata before initialize completes (sessionId still null) — should also
  // omit the header. Covers the `initialize` request itself.
  const preInitHeaders = buildMcpRequestHeaders(socrata, null);
  assert.ok(!('mcp-session-id' in preInitHeaders));
});

test('Every tool appears in exactly one server (no accidental overlap)', () => {
  const registry = buildMcpRegistry(TEST_ENV);
  const allTools = new Map<string, string>();
  for (const [sourceId, server] of Object.entries(registry.servers)) {
    for (const tool of server.tools) {
      assert.ok(
        !allTools.has(tool),
        `tool "${tool}" appears in both "${allTools.get(tool)}" and "${sourceId}"`,
      );
      allTools.set(tool, sourceId);
    }
  }
  // 3 Socrata + 3 Data Commons + 6 Boston OpenContext = 12. Re-pinned at DC-FIX P3 (router 0.13.1 to 0.13.2, hub #255):
  // Data Commons gains `resolve_entities`.
  assert.equal(allTools.size, 12, 'registry should host exactly 12 tools across three sources');
});

// R8 W3 criterion 1: router 0.6.0's three hosted entries (two since router
// 0.8.0, under which NYC City Record is a pack over Socrata), each offered by its
// own switch, read by name in `readMcpEnvFromProcess`. Set alone (State
// legislation with a placeholder key, never a real one), a switch puts exactly
// its own source in the hosted map and offers exactly its own tools beside the
// addressed sources'; red at the pin commit, where the reader passes Charter's
// switch only and no switch reaches the router.
const HOSTING_VARIABLES = ['NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'NYS_LEGISLATION_API_KEY'] as const;
const NEW_HOSTED = [
  { sourceId: 'nyc-checkbook', variable: 'NYC_CHECKBOOK_HOSTING' },
  { sourceId: 'nys-legislation', variable: 'NYS_LEGISLATION_HOSTING' },
] as const;

test('R8 W3 criterion 1: each new switch, set alone, puts its source in the hosted map and offers its tools', async () => {
  const { offeredMcpTools, mcpTools } = await import('./tools.ts');
  const saved = Object.fromEntries(HOSTING_VARIABLES.map((name) => [name, process.env[name]]));
  try {
    for (const { sourceId, variable } of NEW_HOSTED) {
      for (const name of HOSTING_VARIABLES) delete process.env[name];
      process.env[variable] = 'sandbox';
      if (sourceId === 'nys-legislation') process.env.NYS_LEGISLATION_API_KEY = 'placeholder-not-a-key-r8-w3';
      const configured = readMcpEnvFromProcess();
      const registry = buildMcpRegistry(configured);
      const entry = civicRouter.manifest.find((candidate) => candidate.sourceId === sourceId)!;
      assert.deepEqual(Object.keys(registry.hosted), [sourceId], `${variable}=sandbox hosts ${sourceId} and nothing else`);
      assert.deepEqual(registry.hosted[sourceId].tools, [...entry.toolNames], `${sourceId} hosts its manifest tools`);
      const offered = offeredMcpTools(mcpTools, configured).map((tool) => (tool as { function: { name: string } }).function.name);
      for (const tool of entry.toolNames) {
        assert.ok(offered.includes(`${entry.alias}__${tool}`), `${entry.alias}__${tool} is offered while ${variable} is set`);
      }
      for (const other of NEW_HOSTED.filter((candidate) => candidate.sourceId !== sourceId)) {
        const otherAlias = civicRouter.manifest.find((candidate) => candidate.sourceId === other.sourceId)!.alias;
        assert.ok(!offered.some((name) => name.startsWith(`${otherAlias}__`)), `${otherAlias}'s tools are not offered while only ${variable} is set`);
      }
    }
  } finally {
    for (const name of HOSTING_VARIABLES) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  }
});

// --- S2-B W2 and W3 (npstorey/civic-ai-tools#309): NYC City Record, a pack over the Socrata server ----
//
// Since router 0.8.0 City Record's tools are the Socrata server's `get_data`
// and `fetch`, exposed as `nyc_record__get_data` and `nyc_record__fetch`. A
// call of one goes to the Socrata server under its upstream name, and the
// call is attributed to the base (`socrata`), never to the pack's `sourceId`.
// With `SOCRATA_MCP_URL` unset it is refused per call naming that variable,
// as `socrata__get_data` is. At f0c1eca (router 0.6.0) neither name is in the
// dispatch map and both refuse with "No MCP server registered".

const PACK_TOOLS = ['nyc_record__get_data', 'nyc_record__fetch'] as const;

test('S2-B W2: a pack call routes to the Socrata server under its upstream name, attributed to socrata', () => {
  const registry = buildMcpRegistry(TEST_ENV);
  for (const name of PACK_TOOLS) {
    const call = routeToolCall(registry, name);
    assert.equal(call.server.sourceId, 'socrata', `${name} is not routed to the Socrata server`);
    assert.equal((call.server as McpServerConfig).endpointUrl, 'https://socrata-mcp.example.org/mcp');
    assert.equal(call.exposedName, name);
    assert.equal(call.upstreamName, name.slice('nyc_record__'.length), `${name} is not sent under its upstream name`);
    assert.equal(routedSourceId(name, TEST_ENV), 'socrata', `${name} is not attributed to the base`);
  }
});

test('S2-B W3: with no socrataUrl a pack call is refused per call naming SOCRATA_MCP_URL, as socrata__get_data is', () => {
  const registry = buildMcpRegistry({ ...TEST_ENV, socrataUrl: undefined });
  const refusal = (name: string): unknown => {
    try {
      routeToolCall(registry, name);
    } catch (error) {
      return error;
    }
    return undefined;
  };
  const control = refusal('socrata__get_data');
  assert.ok(control instanceof McpConfigurationError && /SOCRATA_MCP_URL/.test(control.message), 'premise: socrata__get_data is refused naming SOCRATA_MCP_URL');
  for (const name of PACK_TOOLS) {
    const error = refusal(name);
    assert.ok(
      error instanceof McpConfigurationError && /SOCRATA_MCP_URL/.test(error.message),
      `${name} is not refused naming SOCRATA_MCP_URL: ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`,
    );
    assert.equal(registry.unconfiguredTools[name], 'SOCRATA_MCP_URL');
  }
});
