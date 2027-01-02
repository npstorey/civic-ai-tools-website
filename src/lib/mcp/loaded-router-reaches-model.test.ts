// S6 B2, the S2 move (website contract r1 §4; the seat's S2): `load_source`, the in-loop prompts, the tools a load
// adds and the lock section read the LOADED router, so a listed set reaches the model whole.
//
// RED: with the seam opened in this test (the loader's `admit` hook, every id of the real file) and a listed set
// holding a pack outside the eight, `load_source`'s enum and the directory prompt name that pack, a load of it adds
// its tools, and its composition states it and its base. Before the move all four were built from the static
// `civicRouter`, which knows the eight only (`tools.ts:89`, `socrata-skill.ts:624` at `ec2f4ff3`).
//
// PIN (B2): under the seam as the app kept it, the loaded router held the same eight, so every builder the move
// touched answered byte for byte what the static router answers. S6 B3 opened the seam, so that pin is restated at the
// hundred below (contract r2 §4, F6). The all-sources path's tools and prompt are not moved (B2-4), and are pinned
// below against FROZEN values through the path the routes take, so the pin can fail.
//
// The dispatch moved to the loaded router at B3 (leg 2); this file does not drive a call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { civicRouter } from '@typedstandards/civic-typed-router';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../..');

// S6 B3: every fetch is refused, so the all-sources composition (which fetches each source's guidance) takes each
// source's fallback, reaches no server, and composes the same prompt on every machine.
globalThis.fetch = (async () => {
  throw new TypeError('fetch failed');
}) as typeof fetch;

for (const name of ['SOURCE_ROUTING', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL']) delete process.env[name];
// Loopback addresses that answer nothing: no composition here reaches a server.
const EVERY_SOURCE: Record<string, string> = {
  SOCRATA_MCP_URL: 'http://127.0.0.1:9/socrata/mcp',
  DATA_COMMONS_MCP_URL: 'http://127.0.0.1:9/dc/mcp',
  DATA_COMMONS_API_KEY: 'placeholder',
  BOSTON_OPENCONTEXT_MCP_URL: 'http://127.0.0.1:9/boston/mcp',
  CKAN_MCP_URL: 'http://127.0.0.1:9/ckan/mcp',
  NYC_CHARTER_HOSTING: 'sandbox',
  NYC_CHECKBOOK_HOSTING: 'sandbox',
  NYS_LEGISLATION_HOSTING: 'sandbox',
  NYS_LEGISLATION_API_KEY: 'placeholder',
};
const TWO_SOURCES = ['SOCRATA_MCP_URL', 'DATA_COMMONS_MCP_URL'];

const inventory = await import('./inventory.ts');
const { readMcpEnvFromProcess } = await import('./registry.ts');
const tools = await import('./tools.ts');
const skill = await import('./socrata-skill.ts');
const routing = await import('./routing-mode.ts');

type Configured = ReturnType<typeof readMcpEnvFromProcess>;
function configuredWith(names: readonly string[]): Configured {
  const saved = Object.fromEntries(Object.keys(EVERY_SOURCE).map((name) => [name, process.env[name]]));
  for (const name of Object.keys(EVERY_SOURCE)) {
    if (names.includes(name)) process.env[name] = EVERY_SOURCE[name];
    else delete process.env[name];
  }
  try {
    return readMcpEnvFromProcess();
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}
const EVERY = configuredWith(Object.keys(EVERY_SOURCE));
const TWO = configuredWith(TWO_SOURCES);

const FILE = JSON.parse(fs.readFileSync(path.join(REPO, inventory.INVENTORY_FILE.path), 'utf8')) as { entries: Array<{ sourceId: string }> };
const ALL_IDS = FILE.entries.map((entry) => entry.sourceId);
const NOW = new Date('2026-12-18T12:00:00Z');

type Tool = { function: { name: string; parameters?: { properties?: { alias?: { enum?: string[] } } } } };
const enumOf = (tool: unknown) => (tool as Tool).function.parameters?.properties?.alias?.enum ?? [];
const namesOf = (list: unknown[]) => list.map((tool) => (tool as Tool).function.name);

test('S2 (red): with the seam opened in the test, a listed pack outside the eight reaches load_source, the directory, the tools and the components', async () => {
  inventory.setInventoryForTests({ document: FILE as never, admit: ALL_IDS });
  try {
    const pack = inventory.loadedInventory().admitted.find((entry) => entry.base !== undefined && !civicRouter.manifest.some((known) => known.sourceId === entry.sourceId));
    assert.ok(pack, 'premise: the file admits a pack outside the eight');
    const listed = ['socrata', pack.sourceId];

    assert.deepEqual(enumOf(tools.loadSourceTool(EVERY, listed)), ['socrata', pack.alias], 'load_source names the listed pack');
    const directoryPrompt = skill.composeDirectoryPrompt({ configured: EVERY, directory: listed, now: NOW });
    assert.ok(directoryPrompt.includes(pack.alias), 'the directory prompt names the listed pack');

    const directory = listed.map((sourceId) => ({ sourceId, alias: sourceId === 'socrata' ? 'socrata' : pack.alias, state: 'on' as const }));
    const session = await routing.createInLoopRouting({
      configured: EVERY, directory, searchable: directory, rule: routing.DIRECTORY_SET_RULE, selection: undefined, now: NOW,
      callTool: async () => 'unused',
    });
    assert.deepEqual(enumOf(session.firstTools[0]), ['socrata', pack.alias], 'the run\'s first tools offer the listed pack');
    assert.ok(session.firstSystemPrompt.includes(pack.alias), 'the run\'s first prompt names the listed pack');

    const loaded = await session.loadStep.load(pack.alias, {} as never);
    assert.equal(loaded.outcome, 'loaded');
    const packTools = namesOf(session.tools()).filter((name) => name.startsWith(`${pack.alias}__`));
    assert.ok(packTools.length > 0, `a load of ${pack.sourceId} adds its tools (got ${namesOf(session.tools()).join(', ')})`);
    const componentIds = session.components().map((component) => component.id);
    assert.ok(componentIds.includes(pack.id), 'the composition states the loaded pack');
  } finally {
    inventory.setInventoryForTests(null);
  }
});

// The deterministic fetchers both routers' compositions are given in the restated pin: no server is reached.
const fetchers = {
  publicationHost: 'datacommons.org',
  fetchPrompt: async (name: string) => `fixture guidance for ${name}`,
  fetchInstructions: async (sourceId: string) => `fixture instructions for ${sourceId}`,
};

// --- S2's pin, restated at the hundred (S6 B3, contract r2 §4, F6) ----------------------------------------------------
//
// Before B3 the loaded router held the eight, so every moved builder answered the static router byte for byte. From B3
// the app loads the hundred, so the pin is restated: the loaded router offers the static router's sources first, then
// the 91 generated packs (`:116`); over the eight's own sources, the tools a load adds, `load_source`, the directory
// prompt, the lock section and the in-loop prompt still answer the static router byte for byte (`:128`, `:151`); and
// over the hundred, a load of a generated pack adds its tools and the in-loop prompt names it.

const GENERATED_PACKS = 91;

for (const [label, configured] of [['the two always-on sources', TWO], ['every source', EVERY]] as const) {
  test(`S2 (pin, restated at the hundred): with ${label} configured, the loaded router offers the static router's sources, then the 91 packs`, async () => {
    const loadedRouter = inventory.loadedInventory().router;
    const offered = civicRouter.offeredSkillSources(configured);
    const hundred = loadedRouter.offeredSkillSources(configured);
    assert.deepEqual(hundred.slice(0, offered.length), offered, 'the static router\'s sources, first and in its order');
    const added = hundred.slice(offered.length);
    assert.equal(added.length, GENERATED_PACKS, 'the packs the file adds');
    for (const sourceId of added) {
      const entry = loadedRouter.manifest.find((candidate) => candidate.sourceId === sourceId);
      assert.equal(entry?.base, 'socrata', `${sourceId} is a pack on the Socrata base`);
      assert.ok(!civicRouter.manifest.some((known) => known.sourceId === sourceId), `${sourceId} is not one of the eight`);
    }

    // Over the eight's own sources, every moved builder answers what the static router answers.
    assert.equal(JSON.stringify(tools.loadSourceTool(configured, offered)), JSON.stringify(civicRouter.aliasedLoadSourceTool({ configured, selection: [...offered] })));
    assert.equal(
      skill.composeDirectoryPrompt({ configured, directory: offered, now: NOW }),
      civicRouter.directoryPrompt({ configured, today: '2026-12-18', selection: [...offered] }),
    );
    for (const lock of [undefined, 'data.cityofnewyork.us']) {
      for (const loaded of [[offered[0]], offered]) {
        assert.equal(
          JSON.stringify(tools.offeredMcpTools(tools.mcpToolsFor(lock, loadedRouter), configured, loaded, loadedRouter)),
          JSON.stringify(tools.offeredMcpTools(tools.mcpToolsFor(lock), configured, loaded)),
          `the tools after a load of ${loaded.join(', ')}, lock ${lock}`,
        );
      }
      if (lock) {
        assert.equal(
          skill.withPortalLockGuidance('PROMPT', lock, configured, offered, loadedRouter),
          civicRouter.aliasedWithPortalLockGuidance('PROMPT', lock, configured, offered),
          'the lock section',
        );
      }
    }
    for (const loaded of [[offered[0]], offered]) {
      const input = { portal: 'data.cityofchicago.org', configured, today: '2026-12-18', ...fetchers, selection: [...offered], loaded: [...loaded] };
      assert.equal(await loadedRouter.aliasedInLoopSystemPrompt(input), await civicRouter.aliasedInLoopSystemPrompt(input), `the in-loop prompt over ${loaded.join(', ')}`);
    }

    // Over the hundred: a load of a generated pack adds its tools, and the in-loop prompt names it.
    const pack = loadedRouter.manifest.find((entry) => entry.sourceId === added[0])!;
    const packTools = namesOf(tools.offeredMcpTools(tools.mcpToolsFor(undefined, loadedRouter), configured, [pack.sourceId], loadedRouter));
    assert.ok(packTools.length > 0 && packTools.every((name) => name.startsWith(`${pack.alias}__`)), `a load of ${pack.sourceId} adds its own tools: ${packTools.join(', ')}`);
    assert.equal(namesOf(tools.offeredMcpTools(tools.mcpToolsFor(undefined), configured, [pack.sourceId])).length, 0, 'the decoy: the static router offers it nothing');
    const hundredInput = { portal: 'data.cityofchicago.org', configured, today: '2026-12-18', ...fetchers, selection: [...hundred], loaded: [pack.sourceId] };
    assert.ok((await loadedRouter.aliasedInLoopSystemPrompt(hundredInput)).includes(pack.alias), 'the in-loop prompt over the hundred names the loaded pack');
  });
}

// --- B2-4, the all-sources pin, made able to fail (S6 B3, contract r2 §4, F6) -------------------------------------------
//
// Before B3 this pin compared two static reads (`tools.ts:36` and `:61`), so it could not fail. It now reads the path the
// three run routes take to build an all-sources run's tools (`offeredMcpTools(mcpToolsFor(lock), configured, selection)`,
// compare-stream/route.ts, query-notebook/route.ts and compare/route.ts) and its prompt (`composeSystemPrompt`), and
// compares them with FROZEN values: the eight's 63 tool names, and the sha256 of the prompt the eight compose with every
// source configured, no portal, on 2026-12-18, every fetch refused (51,798 characters). Fetch is refused in this file
// for every host, so the composition takes each source's fallback and is the same on every machine.
//
// The names are router 0.13.2's. At 0.13.1 they were 59 names and 47,922 characters (sha256 b15c63db…): 0.13.2 adds
// `data_commons__resolve_entities` and rewrites the Data Commons guidance for it, and no other line of the prompt moves.
// The prompt is router 0.15.0's (npstorey/civic-ai-tools#379; 0.13.2's was 49,647 characters, a240d96a…): the preamble's
// Data Commons line and the Data Commons, CKAN and Boston guidance move, the inventory file moves nothing here.
// Router 0.17.0 (#927) adds NYC Checkbook's three tools (60 names before) and moves the prompt (50,481 characters,
// a9062d81… before): the preamble's Socrata, Data Commons and NYC Checkbook lines, the Data Commons guidance, and NYC
// Checkbook's own guidance, new. The inventory file moves nothing here.
//
// RED: the same path given the loaded router (which holds the hundred) offers 245 names (242 before 0.17.0), and the pin fails on it.

const FROZEN_ALL_SOURCES_TOOL_NAMES: readonly string[] = Object.freeze([
  'socrata__get_data', 'socrata__search', 'socrata__fetch',
  'data_commons__resolve_entities', 'data_commons__search_indicators', 'data_commons__get_observations',
  'boston_opencontext__ckan__search_datasets', 'boston_opencontext__ckan__get_dataset', 'boston_opencontext__ckan__get_schema',
  'boston_opencontext__ckan__query_data', 'boston_opencontext__ckan__aggregate_data', 'boston_opencontext__ckan__execute_sql',
  'nyc_charter__search', 'nyc_charter__get_section', 'nyc_charter__list_titles', 'nyc_charter__get_title', 'nyc_charter__get_version',
  'nyc_checkbook__smart_search', 'nyc_checkbook__search_contracts', 'nyc_checkbook__get_contract', 'nyc_checkbook__search_spending',
  'nyc_checkbook__search_budget', 'nyc_checkbook__search_payroll', 'nyc_checkbook__search_revenue', 'nyc_checkbook__get_agency_spending',
  'nyc_checkbook__search_nycedc_contracts', 'nyc_checkbook__search_nycha_contracts',
  'nyc_checkbook__whats_changed', 'nyc_checkbook__about_betanyc', 'nyc_checkbook__about_data',
  'nyc_record__get_data', 'nyc_record__fetch',
  'nys_legislation__search_bills', 'nys_legislation__get_bill', 'nys_legislation__list_bills', 'nys_legislation__get_bill_votes',
  'nys_legislation__get_bill_updates', 'nys_legislation__list_laws', 'nys_legislation__get_law_tree', 'nys_legislation__get_law_section',
  'nys_legislation__list_members', 'nys_legislation__get_member', 'nys_legislation__search_members', 'nys_legislation__list_committees',
  'nys_legislation__get_committee', 'nys_legislation__get_committee_meetings', 'nys_legislation__list_calendars', 'nys_legislation__get_calendar',
  'nys_legislation__list_agendas', 'nys_legislation__get_agenda', 'nys_legislation__list_floor_transcripts', 'nys_legislation__get_floor_transcript',
  'nys_legislation__list_hearing_transcripts', 'nys_legislation__get_hearing_transcript', 'nys_legislation__get_updates', 'nys_legislation__search',
  'ckan__ckan_package_search', 'ckan__ckan_find_relevant_datasets', 'ckan__ckan_package_show', 'ckan__ckan_list_resources',
  'ckan__ckan_datastore_search', 'ckan__ckan_datastore_search_sql', 'ckan__ckan_status_show',
]);
const FROZEN_ALL_SOURCES_PROMPT = { length: 51_798, sha256: '05574ea468bdfca0e738bbb09cd29ec30849db853f49081633dc169e0c429dd1' };

/** The all-sources pin: the tool names the path offers, and the prompt it composes, against the frozen values. */
function assertAllSourcesPin(toolNames: readonly string[], prompt: string | undefined, label: string): void {
  assert.deepEqual(toolNames, FROZEN_ALL_SOURCES_TOOL_NAMES, `${label}: the all-sources tool names`);
  if (prompt !== undefined) {
    assert.deepEqual({ length: prompt.length, sha256: createHash('sha256').update(prompt).digest('hex') }, FROZEN_ALL_SOURCES_PROMPT, `${label}: the all-sources prompt`);
  }
}

test('B2-4 (pin): the all-sources path the routes take offers the eight\'s 63 tool names and composes the frozen prompt, locked and not', async () => {
  assert.equal(FROZEN_ALL_SOURCES_TOOL_NAMES.length, 63, 'premise: the frozen list holds 63 names');
  const composed = await skill.composeSystemPrompt({ configured: EVERY, now: NOW });
  for (const lock of [undefined, 'data.cityofnewyork.us']) {
    assertAllSourcesPin(namesOf(tools.offeredMcpTools(tools.mcpToolsFor(lock), EVERY, undefined)), composed.prompt, `lock ${lock}`);
  }
});

// The red, kept as the pin's proof that it can fail: committed first as a direct call (red at its commit), then wrapped.
test('B2-4 (able to fail): the same path given the loaded router offers 245 names, and the pin fails on it', () => {
  const loadedRouter = inventory.loadedInventory().router;
  const planted = namesOf(tools.offeredMcpTools(tools.mcpToolsFor(undefined, loadedRouter), EVERY, undefined, loadedRouter));
  assert.equal(planted.length, 245,'premise: the loaded router\'s all-sources tools');
  assert.throws(() => assertAllSourcesPin(planted, undefined, 'the path given the loaded router'), /the all-sources tool names/);
  assert.throws(() => assertAllSourcesPin(FROZEN_ALL_SOURCES_TOOL_NAMES, 'a prompt the eight did not compose', 'a changed prompt'), /the all-sources prompt/);
});
