// Sprint 238, ruling D2 — the optional-source rule, at the seams it lives in.
//
// `an-unconfigured-source-is-absent.test.ts` drives the unset case through the
// three query routes. This file holds the pieces that decide it, over explicit
// configurations rather than this process's environment, and in BOTH
// directions: configured, each seam returns exactly what it returned before the
// rule (the same array, the same constants); unconfigured, it drops the source.
//
// What makes the set-case assertions able to fail: they compare against the
// pre-rule values themselves — `CROSS_SOURCE_PREAMBLE`, which
// `prompt-advertised-tools.test.ts` still reads as three sources, the pinned
// outro text `skill-composition.test.ts` asserts, and `mcpTools` by identity.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMcpRegistry,
  configuredMcpServers,
  isSourceOffered,
  routedSourceId,
  withheldToolNames,
  type McpRegistryEnv,
} from './registry.ts';
import { civicRouter, NYC_CHARTER_TOOL_NAMES } from '@typedstandards/civic-typed-router';
import { loadedInventory } from './inventory.ts';
import { mcpTools, mcpToolsFor, offeredMcpTools } from './tools.ts';
import {
  CROSS_SOURCE_PREAMBLE,
  crossSourcePreamble,
  offeredSkillSources,
  outroFor,
  portalLockGuidance,
} from './socrata-skill.ts';

const CKAN_TOOLS = [
  'ckan__search_datasets',
  'ckan__get_dataset',
  'ckan__query_data',
  'ckan__get_schema',
  'ckan__execute_sql',
  'ckan__aggregate_data',
];

/** The six as the model is offered them, `boston_opencontext__<tool>`, since #599 W3:
 *  read off the router's dispatch map, never composed by hand. */
const CKAN_EXPOSED = CKAN_TOOLS.map(
  (tool) => [...civicRouter.dispatchMap.values()].find((t) => t.upstreamName === civicRouter.upstreamToolName(tool))!.exposedName,
);

/** Router 0.3.0's hosted source (#617 P3), as the model is offered its tools.
 *  NYC_CHARTER_HOSTING is unset in UNSET and SET, so in both its five are
 *  withheld and refused naming the switch: the move the anchor names for the
 *  pin. ALL_ON switches it on too, so "every optional source configured" still
 *  has an instance to hold the pre-rule identities to. */
const CHARTER_EXPOSED = NYC_CHARTER_TOOL_NAMES.map((tool) => `nyc_charter__${tool}`);

/** Router 0.6.0's three more hosted sources (R8 W3), each offered by its own
 *  switch, unset in UNSET and SET: their forty-one tools are withheld and
 *  refused naming each one's switch, beside Charter's five. ALL_ON switches
 *  all four on.
 *
 *  S2-B: two since router 0.8.0, under which NYC City Record is a pack over
 *  Socrata, offered wherever Socrata is: their thirty-four tools, beside
 *  Charter's five. Since router 0.12.0 (CKAN-2-WEB P1) the hosted CKAN server
 *  offers seven tools of its own, offered by its address (`CKAN_MCP_URL`), in
 *  place of router 0.11.0's Boston pack's six. */
const NEW_HOSTED = civicRouter.manifest.filter((entry) => ['nyc-checkbook', 'nys-legislation', 'ckan-server'].includes(entry.sourceId));
/** The website's preamble helper composes the three code sources' entries; a pack's entry is the router's (its goldens). */
const CODE_SOURCES = <T extends string>(sources: readonly T[]): T[] => sources.filter((id) => id !== 'nyc-record');
const NEW_HOSTED_EXPOSED = NEW_HOSTED.flatMap((entry) => entry.toolNames.map((tool) => `${entry.alias}__${tool}`));
/**
 * `us-census` (npstorey/civic-ai-tools#379): a hosted source of the inventory file (2026-12-28.1) that is not in the
 * router's code list, offered by its own switch. Its eight tools are withheld in UNSET and SET and refused naming the
 * switch, as Charter's are; ALL_ON switches it on.
 */
const CENSUS_EXPOSED = loadedInventory().router.manifest
  .filter((entry) => entry.sourceId === 'us-census')
  .flatMap((entry) => entry.toolNames.map((tool) => `${entry.alias}__${tool}`));
/**
 * A NAMED EXCEPTION, #916: `nyc-311`, `nyc-council` and `ny-data-registry` are hosted sources of the inventory file
 * (2026-12-31.1), and this app reads no switch for them yet. Their forty-eight tools are withheld in every
 * configuration below, ALL_ON included, and refused naming each one's switch. The step that adds a source's switch puts
 * it in ALL_ON and takes it off this list; `inventory.test.ts` sets the three switches and fails until it does.
 */
const NOT_YET_CONFIGURABLE = ['nyc-311', 'nyc-council', 'ny-data-registry'];
const NOT_YET_CONFIGURABLE_ENTRIES = loadedInventory().router.manifest.filter((entry) => NOT_YET_CONFIGURABLE.includes(entry.sourceId));
const NOT_YET_CONFIGURABLE_EXPOSED = NOT_YET_CONFIGURABLE_ENTRIES.flatMap((entry) => entry.toolNames.map((tool) => `${entry.alias}__${tool}`));
const notYetConfigurable = Object.fromEntries(NOT_YET_CONFIGURABLE_ENTRIES.flatMap((entry) => entry.toolNames.map((tool) => [`${entry.alias}__${tool}`, entry.configuration.addressVariable])));
const HOSTED_EXPOSED = [...CHARTER_EXPOSED, ...NEW_HOSTED_EXPOSED, ...CENSUS_EXPOSED, ...NOT_YET_CONFIGURABLE_EXPOSED];
const HOSTED_PREFIXES = ['nyc_charter__', ...NEW_HOSTED.map((entry) => `${entry.alias}__`)];

const UNSET: McpRegistryEnv = { socrataUrl: 'https://socrata.invalid', dataCommonsUrl: 'https://data-commons.invalid' };
const SET: McpRegistryEnv = { ...UNSET, bostonOpencontextUrl: 'https://opencontext.invalid/mcp' };
const ALL_ON: McpRegistryEnv = { ...SET, nycCharterHosting: 'sandbox', nycCheckbookHosting: 'sandbox', nysLegislationHosting: 'sandbox', ckanUrl: 'https://ckan.invalid/mcp', hostedSources: { 'us-census': 'sandbox' } };
const hostedUnconfigured = {
  ...Object.fromEntries(CHARTER_EXPOSED.map((tool) => [tool, 'NYC_CHARTER_HOSTING'])),
  ...Object.fromEntries(NEW_HOSTED.flatMap((entry) => entry.toolNames.map((tool) => [`${entry.alias}__${tool}`, entry.configuration.addressVariable]))),
  ...Object.fromEntries(CENSUS_EXPOSED.map((tool) => [tool, 'CENSUS_HOSTING'])),
  ...notYetConfigurable,
};
const NEEDLES = ['Boston OpenContext', 'ckan__', 'data-mcp.boston.gov'];

const names = (tools: typeof mcpTools) => tools.map((t) => (t.type === 'function' ? t.function.name : t.type));

test('the registry: configured, the Boston server routes its six tools; unset, they resolve to no server and name the variable', () => {
  const set = buildMcpRegistry(SET);
  assert.equal(set.servers['boston-opencontext']?.endpointUrl, 'https://opencontext.invalid/mcp');
  assert.deepEqual(set.unconfiguredTools, hostedUnconfigured, 'with Boston set, only the hosted sources\' tools (switches unset) are refused, each naming its own switch');
  assert.deepEqual([...new Set(Object.values(hostedUnconfigured))], ['NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'CKAN_MCP_URL', 'CENSUS_HOSTING', 'NYC_311_HOSTING', 'NYC_COUNCIL_HOSTING', 'NY_DATA_REGISTRY_HOSTING']);
  assert.deepEqual(buildMcpRegistry(ALL_ON).unconfiguredTools, notYetConfigurable, 'with every optional source on, only the three with no switch are refused');
  // Router 0.12.0 (CKAN-2-WEB P1): with every optional source on, the CKAN server's own seven route to it.
  const allOn = buildMcpRegistry(ALL_ON);
  const ckan = civicRouter.manifest.find((entry) => entry.sourceId === 'ckan-server')!;
  assert.deepEqual(ckan.toolNames.map((tool) => allOn.toolIndex[`${ckan.alias}__${tool}`]), Array(7).fill('ckan-server'));
  const unset = buildMcpRegistry(UNSET);
  assert.equal(unset.servers['boston-opencontext'], undefined);
  for (const tool of CKAN_EXPOSED) {
    assert.equal(unset.toolIndex[tool], undefined, `${tool} is routable with the source unset`);
    assert.equal(unset.unconfiguredTools[tool], 'BOSTON_OPENCONTEXT_MCP_URL', `${tool} does not name its variable`);
  }
  assert.deepEqual(Object.keys(unset.unconfiguredTools).sort(), [...CKAN_EXPOSED, ...HOSTED_EXPOSED].sort(), 'unset refuses more or fewer than Boston OpenContext\'s six and the hosted sources\' and the CKAN server\'s fifty-four');
  assert.deepEqual(Object.keys(unset.servers), ['socrata', 'data-commons']);
  assert.deepEqual(Object.keys(set.servers), ['socrata', 'data-commons', 'boston-opencontext'], 'insertion order moved');
  // An empty string is unset, as `configuredAddressForSource` reads it.
  assert.equal(buildMcpRegistry({ ...UNSET, bostonOpencontextUrl: '' }).servers['boston-opencontext'], undefined);
});

test('offered and withheld agree with the registry, and only optional sources are ever withheld', () => {
  assert.equal(isSourceOffered(SET, 'boston-opencontext'), true);
  assert.equal(isSourceOffered(UNSET, 'boston-opencontext'), false);
  assert.equal(isSourceOffered(UNSET, 'data-commons'), true);
  // Socrata is required, not optional: its absence refuses the query up front.
  assert.equal(isSourceOffered({ dataCommonsUrl: 'https://data-commons.invalid' }, 'socrata'), true);
  assert.equal(isSourceOffered(SET, 'nyc-charter'), false);
  assert.equal(isSourceOffered(ALL_ON, 'nyc-charter'), true);
  assert.equal(CENSUS_EXPOSED.length, 8);
  assert.deepEqual([isSourceOffered(SET, 'us-census'), isSourceOffered(ALL_ON, 'us-census')], [false, true]);
  assert.equal(NOT_YET_CONFIGURABLE_EXPOSED.length, 48);
  assert.deepEqual(NOT_YET_CONFIGURABLE.map((id) => isSourceOffered(ALL_ON, id)), [false, false, false]);
  assert.deepEqual(withheldToolNames(ALL_ON), NOT_YET_CONFIGURABLE_EXPOSED);
  for (const entry of NEW_HOSTED) {
    assert.equal(isSourceOffered(SET, entry.sourceId), false);
    assert.equal(isSourceOffered(ALL_ON, entry.sourceId), true);
  }
  assert.deepEqual(withheldToolNames(SET), HOSTED_EXPOSED);
  assert.deepEqual(withheldToolNames(UNSET), [...CKAN_EXPOSED, ...HOSTED_EXPOSED]);
  assert.deepEqual(withheldToolNames({ dataCommonsUrl: 'https://data-commons.invalid' }), [...CKAN_EXPOSED, ...HOSTED_EXPOSED], 'Socrata tools were withheld');
});

test('the offered tools: configured, the very same array; unset, the list without the six ckan__ tools', () => {
  for (const locked of [undefined, 'records.city-a.example']) {
    const all = mcpToolsFor(locked);
    assert.equal(offeredMcpTools(all, ALL_ON), all, 'an instance with every optional source on is not handed the same array');
    // SET: Boston on, the three hosted switches unset: the vocabulary less
    // the hosted sources' thirty-nine (Charter's five, and thirty-four since
    // router 0.8.0 made City Record a pack; router 0.6.0's forty-one before),
    // and the CKAN server's seven since router 0.12.0 (the Boston pack's six
    // under 0.11.0; `CKAN_MCP_URL` unset). Forty-nine in all since router
    // 0.17.0, whose NYC Checkbook pin has three more tools (#927).
    const set = offeredMcpTools(all, SET);
    assert.deepEqual(set, all.filter((t) => t.type === 'function' && !HOSTED_PREFIXES.some((prefix) => t.function.name.startsWith(prefix))), 'SET is not the vocabulary less the hosted sources\' tools');
    assert.equal(names(all).length - names(set).length, 49);
    const offered = offeredMcpTools(all, UNSET);
    assert.deepEqual(names(offered), names(set).filter((n) => !n.startsWith('boston_opencontext__ckan__')));
    assert.equal(names(set).length - names(offered).length, 6);
    assert.deepEqual(offered, set.filter((t) => t.type === 'function' && !t.function.name.startsWith('boston_opencontext__ckan__')), 'the kept schemas changed');
  }
});

test('the prompt pieces: configured, the pre-rule text; unset, the same lines less the source', () => {
  // S2-B: router 0.8.0 offers NYC City Record (a pack over Socrata) wherever Socrata is.
  assert.deepEqual(offeredSkillSources(SET), ['socrata', 'data-commons', 'boston-opencontext', 'nyc-record']);
  assert.deepEqual(offeredSkillSources(UNSET), ['socrata', 'data-commons', 'nyc-record']);
  assert.equal(crossSourcePreamble(CODE_SOURCES(offeredSkillSources(SET))), CROSS_SOURCE_PREAMBLE);
  assert.equal(
    outroFor(CODE_SOURCES(offeredSkillSources(SET))),
    'When you get results, summarize clearly and cite the dataset ID (for Socrata), the variable DCID + source dataset (for Data Commons), or the resource UUID + dataset title (for Boston OpenContext).',
  );

  const unset = crossSourcePreamble(CODE_SOURCES(offeredSkillSources(UNSET)));
  for (const needle of NEEDLES) assert.ok(!unset.includes(needle), `the unset preamble carries ${needle}`);
  assert.match(unset, /^You have access to TWO MCP data sources/);
  // Every other line is a line of the three-source preamble, so every tool it
  // names is one `prompt-advertised-tools.test.ts` already holds callable.
  const threeSourceLines = new Set(CROSS_SOURCE_PREAMBLE.split('\n'));
  const foreign = unset.split('\n').slice(1).filter((line) => !threeSourceLines.has(line));
  assert.deepEqual(foreign, [], 'the unset preamble has a line the three-source preamble does not');
  assert.equal([...unset.matchAll(/Tools:\s*([^.\n]+)\./g)].length, 2);

  const outro = outroFor(CODE_SOURCES(offeredSkillSources(UNSET)));
  assert.equal(outro, 'When you get results, summarize clearly and cite the dataset ID (for Socrata) or the variable DCID + source dataset (for Data Commons).');
});

test('the lock section names Boston OpenContext only where it is configured', () => {
  // S3-B W2 (G0-6 = A on npstorey/civic-ai-tools#318, A7's listed exception): since router 0.10.0 a lock to a portal
  // other than City Record's own (data.cityofnewyork.us) leaves City Record's pack out of the lock text, which named it
  // as remaining available while every call to it was refused (premise 9). Before: "(Data Commons, Boston
  // OpenContext for Boston, and City Record for New York City notices) are separate, remain available".
  assert.match(portalLockGuidance('records.city-a.example', SET), /\(Data Commons, and Boston OpenContext for Boston\) are separate, remain available/);
  const unset = portalLockGuidance('records.city-a.example', UNSET);
  for (const needle of NEEDLES) assert.ok(!unset.includes(needle), `the unset lock section carries ${needle}`);
  assert.match(unset, /the other data source described above \(Data Commons\) is separate, remains available, and keeps its own scope\.$/);
});

test('trace attribution: the routed source, or none — never a throw', () => {
  assert.equal(routedSourceId('ckan__query_data', SET), 'boston-opencontext');
  // By full name (S2-B, G1-1 = A): a bare get_data is refused as ambiguous since router 0.8.0.
  assert.equal(routedSourceId('socrata__get_data', SET), 'socrata');
  assert.equal(routedSourceId('get_observations', UNSET), 'data-commons');
  assert.equal(routedSourceId('ckan__query_data', UNSET), undefined);
  assert.equal(routedSourceId('no_such_tool', SET), undefined);
});

test('the record: configured, the Boston entry as configured; unset, none', () => {
  assert.deepEqual(configuredMcpServers(SET).at(-1), { url: 'https://opencontext.invalid/mcp', name: 'boston-opencontext' });
  assert.deepEqual(configuredMcpServers(UNSET).map((s) => s.name), ['socrata', 'data-commons']);
});
