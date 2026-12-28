// The run and the record the page-order tests draw (npstorey/civic-ai-tools#399): each holds a map, cited values, a
// request that did not complete, a dataset and several steps, so every part a layout can place is there to be placed.
//
// Plain data, and safe under any test harness: no component, no adapter. Test data only; no source module reads it.

type Json = Record<string, unknown>;

/** The first `[start, end]` of `shown` in `text`, in UTF-8 bytes. */
function place(text: string, shown: string): [number, number] {
  const at = text.indexOf(shown);
  if (at < 0) throw new Error(`the fixture text does not hold ${shown}`);
  const start = Buffer.byteLength(text.slice(0, at), 'utf8');
  return [start, start + Buffer.byteLength(shown, 'utf8')];
}

const attr = (key: string, value: string) => ({ key, value: { stringValue: value } });
const feature = (id: string, lon: number, lat: number, name?: string) =>
  ({ type: 'Feature', id, geometry: { type: 'Point', coordinates: [lon, lat] }, properties: name === undefined ? {} : { name } });

export const FIXTURE_MODEL = 'vendor/model-fixture-1';
export const FIXTURE_ANSWER = 'Brooklyn had 1,234 complaints, and Queens had 987.';
export const FIXTURE_QUESTION = 'Where are the complaints?';
export const FIXTURE_DATASET = 'pts1-0001';
export const FIXTURE_PORTAL_HOST = 'data.fixture.example';

/** A drawn map: three of five rows, one with no label. */
export const FIXTURE_MAP = {
  outcome: { drawn: true },
  counts: { returned: 5, drawn: 3, withoutLocation: 2, beyondCap: 0 },
  map: {
    name: 'n', description: '', basemap: null, extent: { zoom: { mode: 'range', min: 0, max: 22 } }, view: null, legend: null,
    features: [feature('1', -73.99, 40.71, 'Noise'), feature('2', -73.98, 40.72, 'Heat'), feature('4', -73.95, 40.75)],
  },
};

/** Two cited values, both from the second call: the answered query. */
export const FIXTURE_CITED = [
  { n: 1, value: 1234, shown: '1,234', call: 2, row: 1, column: 'n', places: [place(FIXTURE_ANSWER, '1,234')] },
  { n: 2, value: 987, shown: '987', call: 2, row: 2, column: 'n', places: [place(FIXTURE_ANSWER, '987')] },
];

// --- The run -------------------------------------------------------------------------------------------------------------

const start = (iteration: number, toolName: string, operationType: string, message: string): Json =>
  ({ message, timestamp: 0, phase: 'tool_start', iteration, toolName, operationType, isComplete: true });
const queryArgs = (select: string) => ({ type: 'query', portal: FIXTURE_PORTAL_HOST, dataset_id: FIXTURE_DATASET, query: select });

/** Four calls in three rounds: a query that did not complete and one that did, the map's step, the citing step. */
export const RUN_CALLS: Json[] = [
  { name: 'socrata__get_data', operationType: 'query', args: queryArgs('SELECT nope'), failed: true },
  { name: 'socrata__get_data', operationType: 'query', args: queryArgs('SELECT *'), resultSummary: { rows: 5, columns: 4 } },
  { name: 'present_result', operationType: 'present_result', args: { result: 2, label: 'complaint_type' }, presentOutcome: 'accepted' },
  { name: 'cite_values', operationType: 'cite_values', args: { citations: [{ call: 2, row: 1, column: 'n' }, { call: 2, row: 2, column: 'n' }] }, citeOutcome: 'accepted' },
];
export const RUN_GROUPS: Json[] = [
  { iteration: 1, label: 'Querying data', isComplete: true, entries: [{ ...start(1, 'socrata__get_data', 'query', 'Querying first'), failed: true }, start(1, 'socrata__get_data', 'query', 'Querying second')] },
  { iteration: 2, label: 'Choosing what to map', isComplete: true, entries: [start(2, 'present_result', 'present_result', 'Choosing what to map')] },
  { iteration: 3, label: 'Naming the values', isComplete: true, entries: [start(3, 'cite_values', 'cite_values', 'Naming the values')] },
];
export const RUN_FLOWS: Json = {
  reached: [
    { kind: 'model', name: 'Fixture endpoint', model: FIXTURE_MODEL, service: 'openrouter', recipients: [{ role: 'Fixture endpoint', place: 'model.fixture.example', got: 'your question', keptBy: [{ holder: 'model.fixture.example', keeps: 'operator-states' }] }] },
    { kind: 'source', sourceId: 'socrata', name: 'Socrata', calls: 2, recipients: [{ role: 'Data source', place: 'socrata.fixture.example', got: 'the searches', keptBy: [{ holder: 'socrata.fixture.example', keeps: 'not-stated' }] }] },
  ],
  notReached: [],
  statement: { kind: 'in-force' },
};
export const RUN_TRACE: Json = {
  resourceSpans: [{ scopeSpans: [{ spans: [{
    spanId: 'r', name: 'analysis',
    attributes: [attr('analysis.output_format', JSON.stringify({ id: 'plain-map', version: '1' })), attr('analysis.output_format_result', JSON.stringify(FIXTURE_MAP))],
  }] }] }],
};
/** The formats an instance offers, the map's among them with its send button. */
export const FIXTURE_FORMATS = [{ id: 'plain-map', version: '1', label: 'Map', kind: 'map', mapSend: true }];

/** What the comparison hands its adapter for the finished run; `over` changes one property at a time. */
export function runInput(over: Json = {}): Json {
  return {
    content: FIXTURE_ANSWER, isComplete: true, isActive: false, queryText: FIXTURE_QUESTION, toolsCalled: RUN_CALLS,
    progressGroups: RUN_GROUPS, progressLog: RUN_GROUPS.flatMap((g) => g.entries as Json[]), duration_ms: 9400,
    model: FIXTURE_MODEL, portal: FIXTURE_PORTAL_HOST, evidenceTrace: RUN_TRACE, instance: null, flows: RUN_FLOWS,
    citedValues: FIXTURE_CITED, keptMap: 'b'.repeat(64),
    ...over,
  };
}

// --- The record ------------------------------------------------------------------------------------------------------------

const callSpan = (tool: string, operation: string, extra: Array<[string, string]> = []) => ({
  name: 'mcp_tool_call',
  attributes: [attr('tool.name', tool), attr('tool.operation_type', operation), ...extra.map(([k, v]) => attr(k, v))],
});

export const FIXTURE_SOURCE: Json = {
  sourceId: 'socrata', catalogType: 'socrata', portalUrl: `https://${FIXTURE_PORTAL_HOST}`, datasetId: FIXTURE_DATASET,
  datasetUrl: `https://${FIXTURE_PORTAL_HOST}/d/${FIXTURE_DATASET}`, accessTimestamp: '2026-12-10T12:00:00.000Z',
};

/** The record's own parts that carry the map, the cited values, the calls and the dataset, over whatever package holds them. */
export function recordFields(): Json {
  return {
    output: FIXTURE_ANSWER,
    queries: [
      { tool: 'socrata__get_data', operationType: 'query', arguments: queryArgs('SELECT nope'), failed: true },
      { tool: 'socrata__get_data', operationType: 'query', arguments: queryArgs('SELECT *'), resultRows: 5, resultColumns: 4 },
      { tool: 'present_result', operationType: 'present_result', arguments: { result: 2, label: 'complaint_type' } },
      { tool: 'cite_values', operationType: 'cite_values', arguments: { citations: [{ call: 2, row: 1, column: 'n' }, { call: 2, row: 2, column: 'n' }] } },
    ],
    trace: { resourceSpans: [{ scopeSpans: [{ spans: [
      callSpan('socrata__get_data', 'query'), callSpan('socrata__get_data', 'query'),
      callSpan('present_result', 'present_result', [['tool.present_outcome', 'accepted']]),
      callSpan('cite_values', 'cite_values', [['tool.cite_outcome', 'accepted']]),
    ] }] }] },
    dataSources: [FIXTURE_SOURCE],
    extensions: {
      'org.civicaitools.output-format': { preset: { id: 'plain-map', version: '1' }, ...FIXTURE_MAP },
      'org.civicaitools.cited-values': { values: FIXTURE_CITED },
    },
  };
}

/** What the record page hands its adapter; `over` changes the package. */
export function recordInput(over: Json = {}): Json {
  const pkg: Json = {
    metadata: { schemaVersion: '0.1.0', packageId: 'page-order', createdAt: '2026-12-10T12:00:00.000Z', signingKeyId: 'platform:fixture', captureMethod: 'chat-flow-stream' },
    prompt: { hash: 'd'.repeat(64), visibility: 'full_text', text: FIXTURE_QUESTION },
    cost: { model: FIXTURE_MODEL, promptTokens: 10, completionTokens: 5, totalTokens: 15, durationMs: 1000 },
    skillMetadata: { systemPromptHash: 'e'.repeat(64) },
    summary: 'A fixture.',
    ...recordFields(),
    ...over,
  };
  return {
    stored: pkg,
    resolution: { pkg, outputIsBlob: false, outputBlobRef: null, skillTextIsBlob: false, skillTextBlobRef: null },
    row: { slug: 'page-order-record', summary: 'A fixture.', contentProfile: null, captureMethod: 'chat-flow-stream' },
    instance: null,
  };
}
