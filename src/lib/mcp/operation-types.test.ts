// Unit tests for operation-type and source derivation used by the M9.3
// multi-source evidence integration.
//
// Run with: npm test

import { test } from 'node:test';
import { civicRouter } from '@typedstandards/civic-typed-router';
import assert from 'node:assert/strict';
import { deriveOperationType, sourceIdForToolName, upstreamToolName } from './operation-types.ts';
import { mcpTools } from './tools.ts';
import { routedSourceId, type McpRegistryEnv } from './registry.ts';

test('Data Commons: search_indicators maps to "search"', () => {
  assert.equal(deriveOperationType('search_indicators', { query: 'median income' }), 'search');
});

test('Data Commons: get_observations maps to "query"', () => {
  assert.equal(
    deriveOperationType('get_observations', {
      variable_dcid: 'Median_Income_Household',
      place_dcid: 'geoId/36061',
    }),
    'query',
  );
});

test('Data Commons: tool-name mapping wins even if args.type is present', () => {
  // Defensive: even if an LLM hallucinated a `type` arg for a DC tool, the
  // tool-name mapping is still authoritative.
  assert.equal(
    deriveOperationType('get_observations', { type: 'catalog', variable_dcid: 'X' }),
    'query',
  );
});

test('Socrata get_data falls through to args.type', () => {
  assert.equal(deriveOperationType('get_data', { type: 'query', dataset_id: 'abc-1234' }), 'query');
  assert.equal(deriveOperationType('get_data', { type: 'catalog' }), 'catalog');
  assert.equal(deriveOperationType('get_data', { type: 'metadata' }), 'metadata');
  assert.equal(deriveOperationType('get_data', { type: 'metrics' }), 'metrics');
});

test('Unknown tool with no args.type returns undefined', () => {
  assert.equal(deriveOperationType('mystery_tool', {}), undefined);
});

test('args.type that is not a string is ignored', () => {
  // Be defensive: if an args.type comes through as a non-string, don't coerce.
  assert.equal(deriveOperationType('get_data', { type: 42 }), undefined);
  assert.equal(deriveOperationType('get_data', { type: null }), undefined);
});

test('sourceIdForToolName: Socrata tools', () => {
  assert.equal(sourceIdForToolName('get_data'), 'socrata');
  assert.equal(sourceIdForToolName('search'), 'socrata');
  assert.equal(sourceIdForToolName('fetch'), 'socrata');
});

test('sourceIdForToolName: Data Commons tools', () => {
  assert.equal(sourceIdForToolName('search_indicators'), 'data-commons');
  assert.equal(sourceIdForToolName('get_observations'), 'data-commons');
});

test('sourceIdForToolName: Boston OpenContext tools', () => {
  for (const toolName of [
    'ckan__search_datasets',
    'ckan__get_dataset',
    'ckan__query_data',
    'ckan__get_schema',
    'ckan__execute_sql',
    'ckan__aggregate_data',
  ]) {
    assert.equal(sourceIdForToolName(toolName), 'boston-opencontext', `expected "${toolName}" to route to boston-opencontext`);
  }
});

test('Boston OpenContext: operation types map per tool', () => {
  assert.equal(deriveOperationType('ckan__search_datasets', { query: '311' }), 'search');
  assert.equal(deriveOperationType('ckan__get_dataset', { dataset_id: 'x' }), 'metadata');
  assert.equal(deriveOperationType('ckan__get_schema', { resource_id: 'x' }), 'metadata');
  assert.equal(deriveOperationType('ckan__query_data', { resource_id: 'x' }), 'query');
  assert.equal(deriveOperationType('ckan__execute_sql', { sql: 'SELECT 1' }), 'query');
  assert.equal(deriveOperationType('ckan__aggregate_data', { resource_id: 'x', metrics: {} }), 'query');
});

test('sourceIdForToolName: unknown tool returns undefined', () => {
  assert.equal(sourceIdForToolName('mystery_tool'), undefined);
  assert.equal(sourceIdForToolName(''), undefined);
});

// --- #323: the two Socrata tools that became callable when they got schemas ---
//
// Before `search` and `fetch` had entries in `mcpTools`, the model could not
// call either, so how they typed here was inert. Now they can be called, and
// the answer lands in a signed package's `queries[].operationType`.

test('Socrata search maps to "search", like every other name-keyed discovery tool', () => {
  assert.equal(deriveOperationType('search', { query: '311 noise complaints' }), 'search');
  // The same answer the other two discovery tools give, which is the point:
  // one operation, three sources, one label.
  assert.equal(deriveOperationType('search_indicators', { query: 'x' }), 'search');
  assert.equal(deriveOperationType('ckan__search_datasets', { query: 'x' }), 'search');
});

test('Socrata search is not typed "query", so its preview rows stay out of "records analyzed"', () => {
  // The server enriches some catalog hits with a few preview rows. Those are an
  // enrichment of a dataset descriptor, not rows the analysis queried, and
  // `records analyzed` sums only operationType === 'query' (#339).
  assert.notEqual(deriveOperationType('search', { query: 'x' }), 'query');
});

test('Socrata fetch is deliberately unmapped, because its operation is not knowable from its name', () => {
  // Not an oversight — a measurement. `handleFetchTool` returns dataset
  // METADATA for a `dataset:` identifier and ONE DATA ROW for a `record:`
  // identifier, and nothing in the tool name says which. Deciding here would
  // mean reimplementing the server's identifier grammar in this repository and
  // writing the guess into a signed package. `undefined` becomes 'unknown' at
  // `packager.ts`, which asserts nothing false.
  //
  // This test fails if someone adds an entry for `fetch`. That is the intent:
  // the fix is the server reporting the operation it performed, not this file
  // guessing, so a future entry should arrive with that change and with this
  // test rewritten deliberately rather than deleted in passing.
  assert.equal(
    deriveOperationType('fetch', { id: 'dataset:data.cityofnewyork.us:erm2-nwe9' }),
    undefined,
  );
  assert.equal(
    deriveOperationType('fetch', { id: 'record:data.cityofnewyork.us:erm2-nwe9:12345' }),
    undefined,
  );

  // The source, by contrast, IS knowable from the name and always was.
  assert.equal(sourceIdForToolName('fetch'), 'socrata');
});

test('#323: every tool the model can call is either typed or knowingly untyped', () => {
  // The property, not the two instances. Every name in `mcpTools` must resolve
  // to a source — a tool whose calls cannot be attributed has no business being
  // advertised — and every one must either derive an operation type or be on
  // the short list of tools measured to have none derivable from their name.
  // A tenth tool added to `mcpTools` without a decision here fails this.
  const UNTYPED_BY_MEASUREMENT: Record<string, string> = {
    fetch: 'returns metadata or one row depending on the id shape — see operation-types.ts',
    // NYC Charter, Laws and Rules' four other tools (#617 P4): measured
    // against each kind's readers and left untyped, because no kind is true
    // of them (operation-types.ts states each reading). Its `search` derives
    // `search` from Socrata's row and is not listed.
    get_section: 'returns the text of a section of law: "query" would count it in records analyzed, "metadata" reads columns',
    list_titles: 'returns chapter and title headings: "catalog" reads datasets, "metadata" reads columns',
    get_title: 'returns chapter and title headings: "catalog" reads datasets, "metadata" reads columns',
    get_version: 'returns currency dates and section counts: "metrics" reads dataset statistics',
    // Router 0.6.0's three hosted sources (R8 W3; the G0 record 6299541942 §2):
    // 39 of their 41 tools derive nothing, and `get_updates` derives nothing once
    // the `args.type` pass-through is kept to `get_data`. Each was measured
    // against each kind's readers and left untyped, because no kind is true of
    // it as a reader reads it (the reading Charter's four took). NYS Open
    // Legislation's `search` derives `search` and is not listed. S2-B: NYC City
    // Record's seven went with router 0.8.0, under which it is a pack whose
    // tools are Socrata's `get_data` (typed) and `fetch` (listed above).
    smart_search: "Checkbook NYC: free-text search over its spending, contract, budget and payroll records: \"search\" reads what a source holds on a topic, \"query\" would count them in records analyzed",
    search_contracts: "Checkbook NYC: filtered contract records: \"query\" would count them in records analyzed and narrate a SoQL-style query",
    get_contract: "Checkbook NYC: one contract's details: \"query\" would count it in records analyzed, \"metadata\" reads columns",
    search_spending: "Checkbook NYC: filtered spending (check) records: \"query\" would count them in records analyzed and narrate a SoQL-style query",
    search_budget: "Checkbook NYC: filtered budget records: \"query\" would count them in records analyzed and narrate a SoQL-style query",
    search_payroll: "Checkbook NYC: filtered payroll records: \"query\" would count them in records analyzed and narrate a SoQL-style query",
    search_revenue: "Checkbook NYC: filtered revenue records: \"query\" would count them in records analyzed and narrate a SoQL-style query",
    get_agency_spending: "Checkbook NYC: one agency's spending for a year: \"query\" would count it in records analyzed, \"metrics\" reads dataset statistics",
    search_nycedc_contracts: "Checkbook NYC: filtered NYCEDC contract records: \"query\" would count them in records analyzed and narrate a SoQL-style query",
    search_nycha_contracts: "Checkbook NYC: filtered NYCHA contract records: \"query\" would count them in records analyzed and narrate a SoQL-style query",
    // Router 0.17.0 (#927): the three tools NYC Checkbook's server has from 1.9.0 that say what the server is. None
    // reads a record: each answers from the package's own files and sends no request.
    whats_changed: "NYC Checkbook: what changed in the server's releases: \"metadata\" reads columns, \"catalog\" reads datasets, \"search\" reads what a source holds on a topic",
    about_betanyc: "NYC Checkbook: who publishes the server: \"metadata\" reads columns, \"catalog\" reads datasets",
    about_data: "NYC Checkbook: where the server's data comes from: \"metadata\" reads columns, \"catalog\" reads datasets",
    search_bills: "NYS Open Legislation: bills matching a keyword: \"search\" reads what a source holds on a topic, \"query\" would count them in records analyzed",
    get_bill: "NYS Open Legislation: one bill's text and status: \"query\" would count it in records analyzed, \"metadata\" reads columns",
    list_bills: "NYS Open Legislation: a session's bills: \"catalog\" reads datasets, \"query\" would count them in records analyzed",
    get_bill_votes: "NYS Open Legislation: one bill's recorded votes: \"query\" would count them in records analyzed, \"metrics\" reads dataset statistics",
    get_bill_updates: "NYS Open Legislation: a feed of bill changes: \"query\" would count them in records analyzed, \"metadata\" reads columns",
    list_laws: "NYS Open Legislation: the law bodies it holds: \"catalog\" reads datasets",
    get_law_tree: "NYS Open Legislation: a law's table of contents: \"catalog\" reads datasets, \"metadata\" reads columns",
    get_law_section: "NYS Open Legislation: the text of a section of law: \"query\" would count it in records analyzed, \"metadata\" reads columns",
    list_members: "NYS Open Legislation: a chamber's members: \"query\" would count them in records analyzed, \"catalog\" reads datasets",
    get_member: "NYS Open Legislation: one legislator's profile: \"query\" would count it in records analyzed, \"metadata\" reads columns",
    search_members: "NYS Open Legislation: legislators matching a name: \"search\" reads what a source holds on a topic, \"query\" would count them in records analyzed",
    list_committees: "NYS Open Legislation: a chamber's committees: \"catalog\" reads datasets",
    get_committee: "NYS Open Legislation: one committee's details: \"metadata\" reads columns",
    get_committee_meetings: "NYS Open Legislation: one committee's meetings: \"query\" would count them in records analyzed",
    list_calendars: "NYS Open Legislation: a year's floor calendars: \"catalog\" reads datasets",
    get_calendar: "NYS Open Legislation: one floor calendar: \"query\" would count it in records analyzed, \"metadata\" reads columns",
    list_agendas: "NYS Open Legislation: a year's committee agendas: \"catalog\" reads datasets",
    get_agenda: "NYS Open Legislation: one committee agenda: \"query\" would count it in records analyzed, \"metadata\" reads columns",
    list_floor_transcripts: "NYS Open Legislation: a year's floor transcripts: \"catalog\" reads datasets",
    get_floor_transcript: "NYS Open Legislation: one floor transcript's text: \"query\" would count it in records analyzed",
    list_hearing_transcripts: "NYS Open Legislation: a year's hearing transcripts: \"catalog\" reads datasets",
    get_hearing_transcript: "NYS Open Legislation: one hearing transcript's text: \"query\" would count it in records analyzed",
    get_updates: "NYS Open Legislation: changes across its content types; its `type` argument (processed, published) names the date the feed is keyed on, not an operation, so the `args.type` pass-through is kept to get_data (R8 W3)",
    // Router 0.12.0 (CKAN-2-WEB P1): the hosted CKAN server's seventh tool. It reads no dataset: it states whether an
    // address answers as a CKAN portal, its version and its locale.
    ckan_status_show: "CKAN server: whether a portal answers, its CKAN version and locale: \"metadata\" reads a dataset's columns, \"catalog\" reads datasets, \"metrics\" reads dataset statistics",
    // Router 0.13.2 (DC-FIX P3, hub #255): the hosted Data Commons server's place lookup.
    resolve_entities: "Data Commons: the DCIDs that place names stand for: \"search\" reads what a source holds on a topic, \"query\" would count them in records analyzed, \"metadata\" reads columns",
  };

  // Every source on, so dispatch can be asked about every exposed name.
  const ALL_ON: McpRegistryEnv = {
    socrataUrl: 'https://socrata.invalid',
    dataCommonsUrl: 'https://data-commons.invalid/mcp',
    bostonOpencontextUrl: 'https://opencontext.invalid/mcp',
    nycCharterHosting: 'sandbox',
    nycCheckbookHosting: 'sandbox',
    nysLegislationHosting: 'sandbox',
    // Router 0.11.0 (CKAN-1 P3): the hosted CKAN server; its own seven tools since router 0.12.0.
    ckanUrl: 'https://ckan.invalid/mcp',
  };
  const exposedNames = mcpTools.flatMap((t) => (t.type === 'function' ? [t.function.name] : []));
  // The CKAN server's seven (router 0.12.0; CKAN-2-WEB P1) are in the loop below: premise that it reaches them.
  assert.ok(exposedNames.filter((name) => civicRouter.dispatchMap.get(name)?.sourceId === 'ckan-server').length === 7, 'premise: the vocabulary holds the CKAN server\'s seven');

  for (const tool of mcpTools) {
    if (tool.type !== 'function') continue;
    // The model is offered each tool as `<alias>__<upstream>` since #599 W3;
    // the decisions below are keyed by the upstream name, and both spellings
    // must resolve.
    const exposed = tool.function.name;
    const name = upstreamToolName(exposed);
    assert.notEqual(name, exposed, `mcpTools offers "${exposed}" under no alias`);
    assert.ok(sourceIdForToolName(exposed), `"${exposed}" resolves to no source`);
    // Dispatch attributes the exposed name to its own source (the record's
    // `mcp.source`, through `routedSourceId`); a pack's tool to its base's, the
    // server the call goes to (S2-B, G0-B5 A: City Record's calls are Socrata's).
    const base = civicRouter.dispatchMap.get(exposed)?.base;
    assert.equal(routedSourceId(exposed, ALL_ON), base ?? sourceIdForToolName(exposed), `dispatch and the index disagree on "${exposed}"`);
    const sharers = exposedNames.filter((other) => upstreamToolName(other) === name);
    if (sharers.length === 1) {
      assert.equal(sourceIdForToolName(exposed), sourceIdForToolName(name), `"${exposed}" and "${name}" resolve to different sources`);
    } else {
      // A bare name two sources share (#617 correction q): the index keeps it
      // on the first source in manifest order, whatever is configured, and
      // dispatch refuses the bare spelling while both are offered, so no call
      // is ever attributed by the bare index alone.
      assert.equal(sourceIdForToolName(name), sourceIdForToolName(sharers[0]), `the index moved "${name}" off its first source`);
      assert.equal(routedSourceId(name, ALL_ON), undefined, `dispatch attributed the shared bare "${name}" to one source while both are offered`);
    }

    assert.ok(
      sourceIdForToolName(name),
      `mcpTools advertises "${name}" but sourceIdForToolName does not know it — its calls could not be attributed to a source.`,
    );

    // `get_data` carries its operation in args.type, so it is exercised with one.
    const args = name === upstreamToolName('get_data') ? { type: 'query' } : {};
    const derived = deriveOperationType(name, args);
    assert.ok(
      derived !== undefined || name in UNTYPED_BY_MEASUREMENT,
      `mcpTools advertises "${name}" and no operation type derives from it. Either map it in ` +
        'TOOL_OPERATION_TYPES, or add it to UNTYPED_BY_MEASUREMENT here with the measurement that ' +
        'says its operation is not knowable from its name — "unknown" in a signed package should ' +
        'be a decision, not an accident.',
    );
  }

  // The shared bare name this guard was restated for, by name: Socrata keeps
  // `search` in the index, and Charter's search is Charter's through dispatch.
  assert.equal(sourceIdForToolName('search'), 'socrata');
  assert.equal(routedSourceId('nyc_charter__search', ALL_ON), 'nyc-charter');
  // Router 0.6.0 (R8 W3): NYS Open Legislation has a `search` too, so a bare
  // search is Socrata's only with both other holders unset, and refused as
  // ambiguous while either is on.
  assert.equal(routedSourceId('nys_legislation__search', ALL_ON), 'nys-legislation');
  assert.equal(routedSourceId('search', { ...ALL_ON, nycCharterHosting: undefined, nysLegislationHosting: undefined }), 'socrata', 'with Charter and State legislation unset a bare search is no longer Socrata\'s');
  assert.equal(routedSourceId('search', { ...ALL_ON, nycCharterHosting: undefined }), undefined, 'with State legislation on a bare search was attributed to one source');

  for (const name of Object.keys(UNTYPED_BY_MEASUREMENT)) {
    assert.equal(
      deriveOperationType(name, {}),
      undefined,
      `"${name}" is listed as knowingly untyped but now derives an operation type. Remove it from ` +
        'UNTYPED_BY_MEASUREMENT — a stale exemption is a false statement about the tree.',
    );
  }
});

// R8 W3 criterion 4 (b): `args.type` is an operation type only for `get_data`
// (#323), so the pass-through is kept to it. NYS Open Legislation's
// `get_updates` carries a `type` (processed, published) that names the date its
// feed is keyed on; before the narrowing it was recorded as that string.
test('R8 W3 criterion 4 (b): get_updates with a type derives nothing; get_data with each type is unchanged', () => {
  for (const type of ['processed', 'published']) {
    for (const name of ['nys_legislation__get_updates', 'get_updates']) {
      assert.equal(deriveOperationType(name, { type, from: '2026-01-01', to: '2026-01-31' }), undefined, `${name} with type ${type}`);
    }
  }
  for (const type of ['catalog', 'metadata', 'query', 'metrics']) {
    assert.equal(deriveOperationType('socrata__get_data', { type }), type);
    assert.equal(deriveOperationType('get_data', { type }), type);
  }
  // The map still answers first: State legislation's search keeps `search`
  // whatever its `type`.
  for (const type of ['bills', 'laws', 'agendas', 'calendars', 'transcripts', 'hearings']) {
    assert.equal(deriveOperationType('nys_legislation__search', { type, term: 'x' }), 'search');
  }
  // A name no source offers, carrying a string `type`, records nothing either.
  assert.equal(deriveOperationType('no_such_tool', { type: 'query' }), undefined);
});

// CKAN-1 P3 (npstorey/civic-ai-tools#314), stage R, criterion A17: a row for each of the Boston pack's six tools, in
// both spellings. RED at stage L (`a9f092b`): none of the six derives an operation type. CKAN-2-WEB P1: router 0.12.0
// retired the pack, and the six rows are the CKAN server's own tools' (`ckan__<name>`); its seventh, `ckan_status_show`,
// derives none (the test above lists it).
test('A17: the CKAN server\'s six data tools each derive their operation type, in either spelling, and ckan_status_show none', () => {
  const EXPECTED: Record<string, string> = {
    ckan_package_search: 'search',
    ckan_find_relevant_datasets: 'search',
    ckan_package_show: 'metadata',
    ckan_list_resources: 'metadata',
    ckan_datastore_search: 'query',
    ckan_datastore_search_sql: 'query',
  };
  const pack = civicRouter.manifest.find((entry) => entry.sourceId === 'ckan-server')!;
  assert.deepEqual([...pack.toolNames].sort(), [...Object.keys(EXPECTED), 'ckan_status_show'].sort(), 'premise: the server\'s seven tools are the six rows and ckan_status_show');
  assert.equal(deriveOperationType(`${pack.alias}__ckan_status_show`, { server_url: 'https://data.boston.gov' }), undefined);
  const derived = Object.fromEntries(Object.keys(EXPECTED).flatMap((upstream) => [
    [`${pack.alias}__${upstream}`, deriveOperationType(`${pack.alias}__${upstream}`, { server_url: 'https://data.boston.gov' })],
    [upstream, deriveOperationType(upstream, { server_url: 'https://data.boston.gov' })],
  ]));
  assert.deepEqual(derived, Object.fromEntries(Object.entries(EXPECTED).flatMap(([upstream, type]) => [[`${pack.alias}__${upstream}`, type], [upstream, type]])));
});
