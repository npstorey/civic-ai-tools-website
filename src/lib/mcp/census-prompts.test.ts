// npstorey/civic-ai-tools#379: which source the system prompt names for U.S. Census Bureau figures, in every state a run
// can be in, through the compose path the app uses.
//
// WHAT IS DRIVEN. The configuration is read as the app reads it (`readMcpEnvFromProcess`), from the switch and a
// placeholder key; the directory is `directorySet`'s; the run is `createInLoopRouting`'s, over the loaded inventory's
// router, and loads one source per step as a model does. Each prompt is also composed by `composeInLoopSystemPrompt`
// itself and must be the run's, byte for byte. The all-sources prompt is `composeSystemPrompt`'s, with the tools its
// routes build. `fetch` is answered here: Data Commons and Boston OpenContext send stand-in instructions, the Socrata
// server has no guidance prompt (so its fallback is composed), and no request leaves the machine.
//
// THE STATES.
//   1. Census listed, nothing loaded.
//   2. Data Commons loaded, Census listed and not loaded: the run loads Data Commons first. Data Commons' guidance is in
//      the prompt and the Census source's is not, so a rule that read the loaded sources alone would send the Bureau's
//      figures to Data Commons here.
//   3. Both loaded; then every other source with words of its own, one at a time.
//   4. Census off, three ways: the switch unset, the switch set with no key, and the source turned off by the reader.
//
// WHAT IS CHECKED, LINE BY LINE. Every line of the prompt, and of the tools offered beside it, that mentions the
// Bureau's figures (`FIGURES`) is read:
//   - Census listed: the line states the condition "where a U.S. Census Bureau source is listed", or is the Census
//     source's own and does not name Data Commons, or is one of `FACTS`, which state something and send nothing, or is
//     a line of Data Commons' worked example, held whole (`WORKED_EXAMPLE`). Any other line fails, so a new or reworded
//     line is read by a person before it passes;
//   - Census off: no line names the source's tools, alias or rule, and Data Commons is named for those figures;
//   - in every state the tools agree with the prompt: `load_source` takes the aliases the directory lists, the prompt
//     names no tool that is not offered, and the Census tools are offered exactly when the source is loaded.
//
// SHOWN ABLE TO FAIL. The tests named "able to fail" put back the words of router 0.13.2, which sent the Bureau's figures
// to Data Commons, line by line, and move a tool, an alias or a rule; each is found by the check it is for.
//
// BLIND SPOTS. What Data Commons, Boston OpenContext and the Socrata server send at run time is not read here, so a
// line of theirs about the Bureau's figures is not checked. A model's choice is not measured.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// --- The environment ------------------------------------------------------------------------------------------------

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const { ENV_SPEC } = (await import(pathToFileURL(path.join(REPO, 'scripts', 'preflight-env.mjs')).href)) as { ENV_SPEC: Array<{ name: string }> };
for (const name of ENV_SPEC.map((row) => row.name)) delete process.env[name];

const SWITCH = 'CENSUS_HOSTING';
const KEY = 'CENSUS_API_KEY';
/** A placeholder, never a real key. */
const PLACEHOLDER = 'placeholder-not-a-key';
// Every source with words of its own is set up, so each one's guidance is read beside Census's.
Object.assign(process.env, {
  SOCRATA_MCP_URL: 'https://socrata.fixture.example/mcp',
  DATA_COMMONS_MCP_URL: 'https://data-commons.fixture.example/mcp',
  BOSTON_OPENCONTEXT_MCP_URL: 'https://boston.fixture.example/mcp',
  CKAN_MCP_URL: 'https://ckan.fixture.example/mcp',
  NYC_CHARTER_HOSTING: 'sandbox',
  NYC_CHECKBOOK_HOSTING: 'sandbox',
  NYS_LEGISLATION_HOSTING: 'sandbox',
  NYS_LEGISLATION_API_KEY: PLACEHOLDER,
});

// --- The sources' answers -------------------------------------------------------------------------------------------

const INSTRUCTIONS: Record<string, string> = {
  'data-commons.fixture.example': 'Fixture Data Commons instructions: name places by DCID.',
  'boston.fixture.example': 'Fixture Boston OpenContext instructions: search before you query.',
};
const asked: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const { hostname } = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  const message = JSON.parse(String(init?.body ?? '{}')) as { id?: unknown; method?: string };
  asked.push(`${hostname} ${message.method}`);
  if (message.id === undefined) return new Response(null, { status: 202 });
  const answer = message.method === 'initialize'
    ? { result: { protocolVersion: '2024-11-05', capabilities: {}, serverInfo: { name: 'fixture', version: '0' }, ...(INSTRUCTIONS[hostname] ? { instructions: INSTRUCTIONS[hostname] } : {}) } }
    : { error: { code: -32601, message: 'fixture: no such method' } };
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: message.id, ...answer }), { status: 200, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;

for (const level of ['log', 'warn'] as const) console[level] = () => {};

const { loadedInventory } = await import('./inventory.ts');
const { readMcpEnvFromProcess } = await import('./registry.ts');
const { composeInLoopSystemPrompt, composeSystemPrompt } = await import('./socrata-skill.ts');
const { createInLoopRouting, directorySet, DIRECTORY_SET_RULE } = await import('./routing-mode.ts');
const { mcpToolsFor, offeredMcpTools } = await import('./tools.ts');

type Configured = ReturnType<typeof readMcpEnvFromProcess>;
interface Tool { function: { name: string; description?: string; parameters?: { properties?: { alias?: { enum?: string[] } } } } }
interface Step { state: string; prompt: string; tools: Tool[] }

const NOW = new Date('2026-12-28T12:00:00Z');
const { router } = loadedInventory();
const CENSUS = router.manifest.find((entry) => entry.sourceId === 'us-census')!;
const CENSUS_TOOLS = CENSUS.toolNames.map((name) => `${CENSUS.alias}__${name}`);
/** The other sources with words of their own, in the order the run loads them after Data Commons and Census. */
const THE_REST = ['boston_opencontext', 'ckan', 'socrata', 'nyc_charter', 'nyc_checkbook', 'nyc_record', 'nys_legislation'];

/** The configuration with these set, as the app reads it. */
function configuredWith(env: Record<string, string>): Configured {
  delete process.env[SWITCH];
  delete process.env[KEY];
  Object.assign(process.env, env);
  return readMcpEnvFromProcess();
}

/** A run: its first prompt and tools, then both again after each load, one source per step. */
async function run(configured: Configured, aliases: readonly string[], states: Record<string, string> = {}): Promise<Step[]> {
  // With nothing stored, every configured source is listed and On; with a stored state, the gate is on and the rest are On.
  const enforced = Object.keys(states).length > 0;
  const stored = enforced ? { ...Object.fromEntries(router.manifest.map((entry) => [entry.sourceId, 'on'])), ...states } : {};
  const directory = directorySet(configured, { enforced, states: stored });
  const ids = directory.map((entry) => entry.sourceId);
  const routing = await createInLoopRouting({
    configured, directory, searchable: directory, rule: DIRECTORY_SET_RULE, selection: undefined, now: NOW,
    callTool: async () => assert.fail('a source was called'),
  });
  const steps: Step[] = [];
  const read = async (state: string) => {
    const { prompt } = await composeInLoopSystemPrompt({ configured, directory: ids, loaded: routing.loaded(), now: NOW });
    assert.equal(prompt, routing.systemPrompt(), `${state}: composeInLoopSystemPrompt does not compose the run's prompt`);
    steps.push({ state, prompt, tools: routing.tools() as unknown as Tool[] });
  };
  await read('nothing loaded');
  for (const alias of aliases) {
    const { outcome } = await routing.loadStep.load(alias, {} as never);
    assert.equal(outcome, 'loaded', `${alias} did not load`);
    await read(`after loading ${alias}`);
  }
  return steps;
}

// --- The checks -----------------------------------------------------------------------------------------------------

/** A line that mentions the Bureau's figures. */
const FIGURES = /census|\bACS\b|decennial|demographic|population|poverty|income|how many people/i;
/** The condition, as the router states it. */
const CONDITION = /where (?:a U\.S\. Census Bureau source|one) is listed|when no U\.S\. Census Bureau source is listed/i;
/** Words that send a reader to Data Commons, or call one of its tools. No fact may hold them. */
const SENDS = /(?:\b(?:use|from|for|see|query)\b[^.]*|→ )Data Commons|\b(?:call|use) data_commons__/i;

/** Lines that mention those figures, state something, and send nothing: each by its opening words, and where it is. */
const FACTS: ReadonlyArray<[opening: string, where: string]> = [
  ['- `socrata`: Socrata open data portals: records that cities and states publish', 'directory: not the source for census demographics'],
  ['- `boston_opencontext`: Boston OpenContext: the City of Boston\'s open data', 'directory: holds no census statistics'],
  ['- **Multi-source equity questions** that join operational data against demographic context', 'preamble: attribute each figure, mind geography'],
  ['| geoId/<11-digit FIPS> | geoId/36061010100 | US census tract |', 'Data Commons: a place identifier'],
  ['| geoId/<12-digit FIPS> | geoId/360610101001 | US census block group |', 'Data Commons: a place identifier'],
  ['- Count_Person — total population', 'Data Commons: a variable identifier'],
  ['- Median_Income_Household — ', 'Data Commons: a variable identifier'],
  ['- Count_Person_BelowPovertyLevelInThePast12Months — persons below poverty (ACS count)', 'Data Commons: a variable identifier'],
  ['- Percent_Person_BelowPovertyLevelInThePast12Months — same, as a percent', 'Data Commons: a variable identifier'],
  ['1. **Verify the variable matches intent.** If the user asks for "poverty rate,"', 'Data Commons: count or percent'],
  ['Data Commons natively supports **US census tract**', 'Data Commons: the place types it holds'],
  ['For civic analyses that need community-district or council-district resolution', 'Data Commons: work at the tract level'],
  ['3. **Surface the vintage.** ACS releases annually', 'Data Commons: state the vintage'],
  ['1. **Split the question.** Which part is demographic, which is operational?', 'Data Commons: the join pattern'],
  ['4. **Join on tract DCID** (or the tract GEOID, from a U.S. Census Bureau source)', 'Data Commons: the join pattern'],
  ['If a question is genuinely ambiguous — "how many New Yorkers earn under $50k?"', 'Data Commons: ask before querying'],
  ['Attribute every Data Commons observation with the **source dataset**', 'Data Commons: citing what it returned'],
  ['1. The variable exists but is suppressed at that resolution (ACS small-area non-publication)', 'Data Commons: an empty result'],
  ['- **Neighborhoods** — not Census tracts.', 'Boston OpenContext: geography'],
  ['- **ZIP codes** — 021xx range.', 'Boston OpenContext: geography'],
  ['Neighborhoods do NOT map cleanly to Census tracts.', 'Boston OpenContext: geography'],
  ['- **Neighborhoods**: not Census tracts.', 'CKAN: geography'],
  ['- **ZIP codes**: the `021xx` range.', 'CKAN: geography'],
  ['Neighborhoods do **not** map cleanly to Census tracts.', 'CKAN: geography'],
];
/** Data Commons' worked example: a household income figure, fetched with its own tools, with no condition beside it. It
 *  shows the tools' order and is not an instruction about which source to use, but the figure is one the Bureau
 *  publishes. It is the router's text, whole lines, held here as it stands so that a change to it is read. */
const WORKED_EXAMPLE: readonly string[] = [
  'User: *"What was the median household income for Manhattan?"*',
  '2. Call data_commons__search_indicators with the query "median household income" and entity_dcids ["geoId/36061"]. The response lists candidate variable DCIDs — typically Median_Income_Household and close relatives — kept to those with data for that county.',
  '3. Call data_commons__get_observations with variable_dcids ["Median_Income_Household"] and entity_dcids ["geoId/36061"], and no date, for the latest observation. The response gives the value, its date, and its source_metadata.',
];
/** Rows of Boston OpenContext's table that compares its tools with Socrata's: they name Socrata's tool, loaded or not. */
const COMPARISON_ROWS = /^\| (?:Schema discovery|Aggregation) \|/;
/** The same in the tools of another source. */
const TOOL_FACTS: ReadonlyArray<[opening: string, where: string]> = [
  ['Find the statistical variables (indicators) and topics in Google Data Commons that match one concept — the knowledge graph aggregating US Census Bureau (ACS, Decennial)', 'data_commons__search_indicators: what the graph holds'],
  ['- { "query": "population", "entity_dcids": ["geoId/36"]', 'data_commons__search_indicators: an example call'],
  ['- Census Tract: "geoId/36061013700"', 'data_commons__get_observations: a place identifier'],
  ['Optional: up to 3 terms, most specific first, for the type of the places inside this one', 'data_commons__resolve_entities: an example argument'],
  ['- query: one concept per call (e.g. "median household income")', 'data_commons__search_indicators: an example argument'],
  ['- { "query": "median household income", "entity_dcids": ["geoId/17031"] }', 'data_commons__search_indicators: an example call'],
  ['One concept, e.g. "median household income", "poverty rate", "asthma prevalence".', 'data_commons__search_indicators: an example argument'],
  ['- Latest median household income for New York County (Manhattan):', 'data_commons__get_observations: the title of an example call'],
  ['{ "variable_dcids": ["Median_Income_Household"], "entity_dcids": ["geoId/36061"] }', 'data_commons__get_observations: an example call'],
  ['{ "variable_dcids": ["Median_Income_Household"], "entity_dcids": ["geoId/36"], "child_entity_type_dcid": "County" }', 'data_commons__get_observations: an example call'],
  ['Variable DCIDs from data_commons__search_indicators that share the same observation_properties', 'data_commons__get_observations: an example argument'],
];

const linesOf = (text: string): string[] => text.split('\n').map((line) => line.trim()).filter((line) => line !== '');
const CENSUS_GUIDANCE = new Set(linesOf(await CENSUS.guidance.fetchText({} as never, router.aliasedView)));
const CENSUS_RULE = '- **U.S. Census Bureau figures** (population, income, poverty, housing, educational attainment, commuting, health insurance coverage) for U.S. geographies → the U.S. Census Bureau source.';
const DATA_COMMONS_RULE = '- **Demographics, poverty, income, education, health, labor, environment** for any geography → Data Commons.';
const isDirectoryLineOf = (alias: string) => (line: string) => line.startsWith(`- \`${alias}\`: `);

/** The Census source's own: its directory line, preamble entry, rule, guidance and citation. None names Data Commons for
 *  its figures; the closing citation line names every loaded source. */
function isCensusOwn(line: string): boolean {
  if (/^When you get results, summarize clearly and cite /.test(line)) return true;
  const own = isDirectoryLineOf(CENSUS.alias)(line) || line === CENSUS_RULE || CENSUS_GUIDANCE.has(line) || /^\d+\. \*\*U\.S\. Census MCP Server\*\* — /.test(line);
  return own && !line.includes('Data Commons');
}

/** The lines that mention the Bureau's figures and are none of the three allowed kinds. */
function sentWithNoCondition(text: string, facts: ReadonlyArray<[string, string]> = FACTS): string[] {
  return linesOf(text).filter((line) =>
    FIGURES.test(line) && !CONDITION.test(line) && !isCensusOwn(line) && !WORKED_EXAMPLE.includes(line) && !facts.some(([opening]) => line.startsWith(opening) && !SENDS.test(line)));
}

/** The lines that name the Census source's tools, alias or rule, or say to use a Census source with no condition. */
function namesCensus(text: string): string[] {
  return linesOf(text).filter((line) =>
    /\bcensus__|`census`|U\.S\. Census MCP Server/.test(line) || line === CENSUS_RULE || (/U\.S\. Census Bureau source/.test(line) && !CONDITION.test(line) && !/^4\. \*\*Join on tract DCID\*\*/.test(line)));
}

/** Every string a tool gives the model but its name: descriptions at any depth, and enum values. */
function wordsOf(tool: Tool): string {
  const words: string[] = [];
  const walk = (value: unknown): void => {
    if (typeof value === 'string') words.push(value);
    else if (value !== null && typeof value === 'object') Object.values(value).forEach(walk);
  };
  walk({ ...tool.function, name: undefined });
  return words.join('\n');
}

const namesIn = (tools: readonly Tool[]): string[] => tools.map((tool) => tool.function.name);
const isCensusTool = (name: string): boolean => name.startsWith(`${CENSUS.alias}__`);

/** Where the tools offered and the prompt beside them disagree. */
function disagreements({ prompt, tools }: Pick<Step, 'prompt' | 'tools'>): string[] {
  const offered = namesIn(tools);
  const loadable = tools.find((tool) => tool.function.name === 'load_source')?.function.parameters?.properties?.alias?.enum ?? [];
  const listed = [...prompt.matchAll(/^- `([a-z0-9_]+)`: /gm)].map((match) => match[1]);
  const named = [...new Set([...linesOf(prompt).filter((line) => !COMPARISON_ROWS.test(line)).join('\n').matchAll(/\b[a-z0-9]+(?:_[a-z0-9]+)*__[a-z0-9_]+/g)].map((match) => match[0]))];
  return [
    ...named.filter((name) => !offered.includes(name)).map((name) => `the prompt names ${name}, which is not offered`),
    ...offered.filter(isCensusTool).filter((name) => !named.includes(name)).map((name) => `${name} is offered and the prompt does not name it`),
    ...loadable.filter((alias) => !listed.includes(alias)).map((alias) => `load_source takes ${alias}, which the directory does not list`),
    ...listed.filter((alias) => !loadable.includes(alias)).map((alias) => `the directory lists ${alias}, which load_source does not take`),
  ];
}

const toolLinesSent = (tools: readonly Tool[]): string[] =>
  tools.filter((tool) => !isCensusTool(tool.function.name) && tool.function.name !== 'load_source').flatMap((tool) => sentWithNoCondition(wordsOf(tool), TOOL_FACTS));

// --- Census listed ---------------------------------------------------------------------------------------------------

const ON = { [SWITCH]: 'sandbox', [KEY]: PLACEHOLDER };
const configuredOn = configuredWith(ON);
const listed = await run(configuredOn, ['data_commons', 'census', ...THE_REST]);
const [LISTED, DATA_COMMONS_LOADED, BOTH_LOADED] = listed;
const EVERY_LOADED = listed.at(-1)!;

test('the states are the ones named: Census listed throughout, Data Commons loaded first, then Census', () => {
  assert.equal(listed.length, 3 + THE_REST.length);
  for (const { state, prompt } of listed) assert.equal(linesOf(prompt).filter(isDirectoryLineOf('census')).length, 1, `${state}: Census is not listed once`);
  assert.equal(LISTED.prompt.includes('Source selection rules:'), false, 'something is loaded at the start');
  assert.ok(DATA_COMMONS_LOADED.prompt.includes(INSTRUCTIONS['data-commons.fixture.example']), 'Data Commons\' instructions are not in the prompt');
  assert.ok(EVERY_LOADED.prompt.includes(INSTRUCTIONS['boston.fixture.example']), 'Boston OpenContext\'s instructions are not in the prompt');
  const holdsGuidance = ({ prompt }: Step) => linesOf(prompt).some((line) => CENSUS_GUIDANCE.has(line) && /Census/.test(line));
  assert.deepEqual([LISTED, DATA_COMMONS_LOADED, BOTH_LOADED, EVERY_LOADED].map(holdsGuidance), [false, false, true, true], 'where the Census guidance is');
});

test('Census listed or loaded: no line of the prompt or of a tool sends the Bureau\'s figures to Data Commons without the condition', () => {
  for (const { state, prompt, tools } of listed) {
    assert.deepEqual(sentWithNoCondition(prompt), [], `${state}: the prompt`);
    assert.deepEqual(toolLinesSent(tools), [], `${state}: the tools`);
    assert.equal(linesOf(prompt).includes(DATA_COMMONS_RULE), false, `${state}: the rule for a site with no Census source is stated`);
  }
  // The rule that names the Census source is stated as soon as any source is loaded, Census itself or not.
  for (const { state, prompt } of listed.slice(1)) assert.ok(linesOf(prompt).includes(CENSUS_RULE), `${state}: the Census rule is not stated`);
});

test('every fact the check passes over is a line of these prompts and tools, and sends nothing to Data Commons', () => {
  const prompts = linesOf(EVERY_LOADED.prompt);
  const tools = EVERY_LOADED.tools.flatMap((tool) => linesOf(wordsOf(tool)));
  for (const [facts, lines] of [[FACTS, prompts], [TOOL_FACTS, tools]] as const) {
    for (const [opening, where] of facts) {
      const found = lines.filter((line) => line.startsWith(opening));
      assert.ok(found.length > 0, `no line opens with: ${opening} (${where})`);
      for (const line of found) assert.ok(FIGURES.test(line) && !SENDS.test(line), `not a fact: ${line}`);
    }
  }
  assert.deepEqual(WORKED_EXAMPLE.filter((line) => !linesOf(DATA_COMMONS_LOADED.prompt).includes(line)), [], 'the worked example moved');
});

test('Census listed or loaded: the tools offered agree with the prompt, and the Census tools come with the load', () => {
  for (const step of listed) assert.deepEqual(disagreements(step), [], step.state);
  const censusTools = (step: Step) => namesIn(step.tools).filter(isCensusTool);
  assert.deepEqual([censusTools(LISTED), censusTools(DATA_COMMONS_LOADED)], [[], []]);
  assert.deepEqual(censusTools(BOTH_LOADED), CENSUS_TOOLS);
  assert.deepEqual(censusTools(EVERY_LOADED), CENSUS_TOOLS);
});

// --- Census off -------------------------------------------------------------------------------------------------------

const OFF: Array<{ how: string; env: Record<string, string>; states?: Record<string, string> }> = [
  { how: 'the switch unset', env: {} },
  { how: 'the switch set with no key', env: { [SWITCH]: 'sandbox' } },
  { how: 'turned off by the reader', env: ON, states: { 'us-census': 'off' } },
];
const off: Array<{ how: string; steps: Step[] }> = [];
for (const { how, env, states } of OFF) off.push({ how, steps: await run(configuredWith(env), ['data_commons', ...THE_REST], states) });

/** What a prompt with no Census source must say of the Bureau's figures: Data Commons, for a run with it listed or loaded. */
function dataCommonsNotNamed(prompt: string, loaded: boolean): string[] {
  const lines = linesOf(prompt);
  const missing: string[] = [];
  if (loaded && !lines.includes(DATA_COMMONS_RULE)) missing.push('the rule that sends demographics to Data Commons');
  if (loaded && !lines.some((line) => /^\d+\. \*\*Google Data Commons\*\* — .*U\.S\. Census Bureau \(ACS, Decennial\).*otherwise use Data Commons\./.test(line))) missing.push('the preamble entry of Data Commons for Census figures');
  return missing;
}

test('Census off, three ways: no line names a Census tool or tells the model to load Census, and Data Commons is named', () => {
  for (const { how, steps } of off) {
    for (const [i, { state, prompt, tools }] of steps.entries()) {
      const at = `${how}, ${state}`;
      assert.deepEqual(namesCensus(prompt), [], `${at}: the prompt`);
      assert.deepEqual(tools.flatMap((tool) => namesCensus(`${tool.function.name}\n${wordsOf(tool)}`)), [], `${at}: the tools`);
      assert.ok(linesOf(prompt).some((line) => isDirectoryLineOf('data_commons')(line) && /U\.S\. Census Bureau \(ACS, Decennial\).*otherwise use Data Commons\./.test(line)), `${at}: the directory does not name Data Commons for the figures`);
      assert.deepEqual(dataCommonsNotNamed(prompt, i > 0), [], at);
    }
  }
});

test('Census off, three ways: the tools offered agree with the prompt, none is Census\'s, and the three prompts are one', () => {
  for (const { how, steps } of off) {
    for (const step of steps) {
      assert.deepEqual(disagreements(step), [], `${how}, ${step.state}`);
      assert.deepEqual(namesIn(step.tools).filter(isCensusTool), [], `${how}, ${step.state}`);
      const load = step.tools.find((tool) => tool.function.name === 'load_source')!;
      assert.equal(load.function.parameters?.properties?.alias?.enum?.includes('census'), false, `${how}, ${step.state}: load_source takes census`);
    }
    assert.deepEqual(steps, off[0].steps, `${how}: the run differs from the one with the switch unset`);
  }
});

// --- All sources ------------------------------------------------------------------------------------------------------

/** The all-sources run as its routes build it: the prompt, and the tools. */
async function allSources(configured: Configured, selection?: readonly string[]): Promise<Step> {
  const { prompt } = await composeSystemPrompt({ configured, selection: selection && [...selection], now: NOW });
  return { state: 'all sources', prompt, tools: offeredMcpTools(mcpToolsFor(undefined), configured, selection && [...selection]) as unknown as Tool[] };
}

test('the all-sources prompt with Census set up names no Census tool and names Data Commons for the figures', async () => {
  const everySelected = router.manifest.map((entry) => entry.sourceId);
  assert.ok(everySelected.includes('us-census'), 'premise: the selection names Census');
  for (const [how, selection] of [['no selection', undefined], ['a selection that names Census', everySelected]] as const) {
    const { prompt, tools } = await allSources(configuredOn, selection);
    assert.deepEqual(namesCensus(prompt), [], `${how}: the prompt`);
    assert.deepEqual(tools.flatMap((tool) => namesCensus(`${tool.function.name}\n${wordsOf(tool)}`)), [], `${how}: the tools`);
    assert.deepEqual(dataCommonsNotNamed(prompt, true), [], how);
    const named = [...prompt.matchAll(/\b[a-z0-9]+(?:_[a-z0-9]+)*__[a-z0-9_]+/g)].map((match) => match[0]);
    assert.deepEqual(named.filter((name) => !namesIn(tools).includes(name)), [], `${how}: the prompt names a tool that is not offered`);
    assert.deepEqual({ prompt, tools }, await allSources(configuredWith({}), selection).then((unset) => ({ prompt: unset.prompt, tools: unset.tools })), `${how}: setting Census up moved the run`);
  }
});

test('no request but the three addressed servers\' own handshakes and prompt was made: no Census request, no tool call', () => {
  const hosts = new Set(asked.map((line) => line.split(' ')[0]));
  assert.deepEqual([...hosts].sort(), ['boston.fixture.example', 'data-commons.fixture.example', 'socrata.fixture.example']);
  assert.deepEqual(asked.filter((line) => line.endsWith('tools/call')), []);
});

// --- Able to fail -----------------------------------------------------------------------------------------------------

/** Router 0.13.2's lines, which sent the Bureau's figures to Data Commons, each by the opening of the line that replaced it. */
const BEFORE: ReadonlyArray<[now: string, before: string]> = [
  ['- `data_commons`: ', '- `data_commons`: Google Data Commons: statistical series from the U.S. Census Bureau (ACS, Decennial), BLS, CDC, the Department of Education, EPA and other official agencies, for countries, states, counties, cities, census tracts and ZIP code areas. Cannot return city operational records such as 311 requests, permits or inspections, and has no figures for city-drawn areas such as community districts, council districts or neighborhoods.'],
  ['2. **Google Data Commons** — ', '2. **Google Data Commons** — authoritative federal and international statistical data from the U.S. Census Bureau (ACS, Decennial), BLS, CDC, Department of Education, EPA, and other official agencies. Tools: data_commons__resolve_entities, data_commons__search_indicators, data_commons__get_observations.'],
  ['- **Labor, health, environment, education outcomes** ', DATA_COMMONS_RULE],
  ['Data Commons is a unified knowledge graph ', 'Data Commons is a unified knowledge graph of aggregated statistics from authoritative sources: U.S. Census Bureau (ACS, Decennial), BLS, CDC, Department of Education, EPA, and many international statistical agencies. Use it for demographic, labor, health, education, and environment indicators — anything that answers "how many people / what share / what rate" for a place and a time.'],
  ['- **Use Data Commons when** ', '- **Use Data Commons when** the question needs an ACS / Decennial / BLS / CDC / NCES / EPA figure with an auditable source and vintage.'],
  ['- **Use both when** ', '- **Use both when** equity questions need operational data joined against demographic context. See *Cross-source decision logic* below.'],
  ['When a question touches both demographic data ', 'When a question touches both demographic data (Data Commons) and civic operational data (Socrata), plan the work before making tool calls:'],
  ['3. **Fetch demographic data from ', '3. **Fetch demographic data from Data Commons** at census tract, or the nearest supported geography.'],
  ['- **For Boston demographics** ', '- **Use Data Commons for Boston demographics** — ACS / Census / BLS figures for Boston, Suffolk County (geoId/25025), Boston city (geoId/2507000), or tracts. Don\'t go hunting for demographic tables on Analyze Boston.'],
  ['When a question mixes operational and demographic data ("311 noise per capita by neighborhood"), plan a multi-source analysis: operational counts from OpenContext', 'When a question mixes operational and demographic data ("311 noise per capita by neighborhood"), plan a multi-source analysis: operational counts from OpenContext, population denominator from Data Commons at tract level.'],
  ['- **For demographics** (ACS and Census figures)', '- **Use Data Commons for demographics**: ACS, Census and BLS figures. A CKAN portal is not where demographic tables are.'],
  ['When a question mixes operational and demographic data ("311 noise per capita by neighborhood"), plan a multi-source analysis: operational counts from the portal', 'When a question mixes operational and demographic data ("311 noise per capita by neighborhood"), plan a multi-source analysis: operational counts from the portal, the population denominator from Data Commons.'],
];

/** `prompt` with the one line that opens with `opening` replaced. */
function withLine(prompt: string, opening: string, line: string): string {
  const lines = prompt.split('\n');
  const at = lines.flatMap((text, i) => (text.startsWith(opening) ? [i] : []));
  assert.equal(at.length, 1, `premise: one line opens with ${opening} (${at.length})`);
  lines[at[0]] = line;
  return lines.join('\n');
}

test('able to fail: each line of router 0.13.2 that sent the figures to Data Commons is found, alone', () => {
  for (const [opening, before] of BEFORE) {
    assert.deepEqual(sentWithNoCondition(withLine(EVERY_LOADED.prompt, opening, before)), [before.trim()], `not found: ${before}`);
  }
});

test('able to fail: a rule that read the loaded sources alone is found with Data Commons loaded first', () => {
  const reads = linesOf(DATA_COMMONS_LOADED.prompt).filter((line) => line !== CENSUS_RULE).join('\n');
  const loadedAlone = withLine(reads, '- **Labor, health, environment, education outcomes** ', DATA_COMMONS_RULE);
  assert.deepEqual(sentWithNoCondition(loadedAlone), [DATA_COMMONS_RULE]);
});

test('able to fail: a tool line that sends the figures to Data Commons is found', () => {
  const [tool] = DATA_COMMONS_LOADED.tools.filter((candidate) => candidate.function.name === 'data_commons__get_observations');
  const sending = 'Use this tool for ACS and Decennial Census figures.';
  const moved = { function: { ...tool.function, description: `${tool.function.description}\n${sending}` } };
  assert.deepEqual(toolLinesSent([...DATA_COMMONS_LOADED.tools.filter((candidate) => candidate !== tool), moved]), [sending]);
});

test('able to fail: with Census off, a Census tool, its directory line, its rule and an unconditional line are each found', () => {
  const { prompt } = off[0].steps.at(-1)!;
  const directoryLine = linesOf(LISTED.prompt).find(isDirectoryLineOf('census'))!;
  for (const line of [directoryLine, CENSUS_RULE, 'Call `census__census_query_data` for the figure.', 'For population, load the U.S. Census Bureau source first.']) {
    assert.deepEqual(namesCensus(`${prompt}\n${line}`), [line]);
  }
  assert.equal(namesCensus(BOTH_LOADED.prompt).length > CENSUS_TOOLS.length / 2, true, 'a prompt with Census loaded passes the check for one without');
  assert.deepEqual(dataCommonsNotNamed(prompt.replace(DATA_COMMONS_RULE, ''), true), ['the rule that sends demographics to Data Commons']);
  assert.equal(dataCommonsNotNamed(DATA_COMMONS_LOADED.prompt, true).length, 1, 'a prompt with Census listed passes as one without');
});

test('able to fail: tools that part from the prompt are found, each way', () => {
  const without = BOTH_LOADED.tools.filter((tool) => tool.function.name !== 'census__census_query_data');
  assert.deepEqual(disagreements({ prompt: BOTH_LOADED.prompt, tools: without }), ['the prompt names census__census_query_data, which is not offered']);
  assert.deepEqual(disagreements({ prompt: DATA_COMMONS_LOADED.prompt, tools: BOTH_LOADED.tools }), CENSUS_TOOLS.map((name) => `${name} is offered and the prompt does not name it`));
  const offFirst = off[0].steps[0];
  assert.deepEqual(disagreements({ prompt: offFirst.prompt, tools: LISTED.tools }), ['load_source takes census, which the directory does not list']);
  assert.deepEqual(disagreements({ prompt: LISTED.prompt, tools: offFirst.tools }), ['the directory lists census, which load_source does not take']);
});
