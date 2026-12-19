// S6 B2, the S2 move (website contract r1 §4; the seat's S2): `load_source`, the in-loop prompts, the tools a load
// adds and the lock section read the LOADED router, so a listed set reaches the model whole.
//
// RED: with the seam opened in this test (the loader's `admit` hook, every id of the real file) and a listed set
// holding a pack outside the eight, `load_source`'s enum and the directory prompt name that pack, a load of it adds
// its tools, and its composition states it and its base. Before the move all four were built from the static
// `civicRouter`, which knows the eight only (`tools.ts:89`, `socrata-skill.ts:624` at `ec2f4ff3`).
//
// PIN: under the seam as the app keeps it (no hook), the loaded router holds the same eight, so every builder the
// move touched answers byte for byte what the static router answers, with the two always-on sources configured and
// with every source configured. The all-sources path's tools and prompt are not moved (B2-4 stays a pin for B3,
// the seat's S7), and are pinned here too.
//
// What this does not see: the dispatch (`routing-mode.ts`'s `calledSourceId`, `registry.ts`'s `dispatchTargetOf`)
// stays on `civicRouter.dispatchMap` until B3 (B1's flag 5), so a call to a pack outside the eight is not sent; at
// B2's merge no such pack is listed, since the seam stays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { civicRouter } from '@typedstandards/civic-typed-router';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../..');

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

// The deterministic fetchers both routers' compositions are given in the pin: no server is reached.
const fetchers = {
  publicationHost: 'datacommons.org',
  fetchPrompt: async (name: string) => `fixture guidance for ${name}`,
  fetchInstructions: async (sourceId: string) => `fixture instructions for ${sourceId}`,
};

for (const [label, configured] of [['the two always-on sources', TWO], ['every source', EVERY]] as const) {
  test(`S2 (pin): under the seam, with ${label} configured, every moved builder answers what the static router answers`, async () => {
    const loadedRouter = inventory.loadedInventory().router;
    const offered = civicRouter.offeredSkillSources(configured);
    assert.deepEqual(loadedRouter.offeredSkillSources(configured), offered, 'the offered sources');

    // load_source and the directory prompt, through this site's builders.
    assert.equal(JSON.stringify(tools.loadSourceTool(configured, offered)), JSON.stringify(civicRouter.aliasedLoadSourceTool({ configured, selection: [...offered] })));
    assert.equal(
      skill.composeDirectoryPrompt({ configured, directory: offered, now: NOW }),
      civicRouter.directoryPrompt({ configured, today: '2026-12-18', selection: [...offered] }),
    );
    // The tools a load adds, the lock section and the all-sources tools, locked and not.
    for (const lock of [undefined, 'data.cityofnewyork.us']) {
      for (const loaded of [[offered[0]], offered]) {
        assert.equal(
          JSON.stringify(tools.offeredMcpTools(tools.mcpToolsFor(lock, loadedRouter), configured, loaded, loadedRouter)),
          JSON.stringify(tools.offeredMcpTools(tools.mcpToolsFor(lock), configured, loaded)),
          `the tools after a load of ${loaded.join(', ')}, lock ${lock}`,
        );
      }
      // The all-sources path stays on the static router: the same tool names it offered before (the withheld
      // arguments are this site's and leave the names as they are).
      assert.deepEqual(
        namesOf(tools.offeredMcpTools(tools.mcpToolsFor(lock), configured, undefined)),
        namesOf(civicRouter.aliasedOfferedMcpTools(civicRouter.aliasedMcpToolsFor(lock), configured, undefined)),
        `all-sources tools, lock ${lock}`,
      );
      if (lock) {
        assert.equal(
          skill.withPortalLockGuidance('PROMPT', lock, configured, offered, loadedRouter),
          civicRouter.aliasedWithPortalLockGuidance('PROMPT', lock, configured, offered),
          'the lock section',
        );
      }
    }
    // The in-loop composition and the all-sources composition: each router given the same fetchers.
    for (const loaded of [[offered[0]], offered]) {
      const input = { portal: 'data.cityofchicago.org', configured, today: '2026-12-18', ...fetchers, selection: [...offered], loaded: [...loaded] };
      assert.equal(await loadedRouter.aliasedInLoopSystemPrompt(input), await civicRouter.aliasedInLoopSystemPrompt(input), `the in-loop prompt over ${loaded.join(', ')}`);
    }
    const allInput = { portal: 'data.cityofchicago.org', configured, today: '2026-12-18', ...fetchers, selection: undefined };
    assert.equal(await loadedRouter.aliasedBuildSystemPrompt(allInput), await civicRouter.aliasedBuildSystemPrompt(allInput), 'the all-sources prompt');
  });
}
