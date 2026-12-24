// S6 B2-5, fix round 1 (npstorey/civic-ai-tools#346): what a `civicaitools-v2` record's page, and a run's own view, say
// of a source the AI was shown and never loaded, whose stated reason is `not-consented`.
//
// THE DEFECT. The reason is the source's state when the run began. An answer given at another source's pause ("Enable
// all", a group's answer, or a card that names several sources) can enable, refuse or ask about this source, and the
// record has no load span for it. "Not enabled: not asked for this question." was then false. The sentence now says what
// the reason states: the source was not enabled when the question was sent.
//
// WHAT IS DRIVEN. The real `directorySet`, `createInLoopRouting` and `sourcesShown`, with a stub pause that gives one
// answer. The run loads Socrata and nothing else. Its list, with the reasons the routes give it (`recordSourcesOffered`),
// and its one load are read twice: as a v2 record (`chooserFromPackage`) and as the run before it is published
// (`chooserFromTrace`).
//
// THE SHAPE THAT CAN FAIL. Each answered case first shows that the answer covered the source that was not loaded: in a
// second run with the same answer, a later load of it is `loaded` or `declined` with no second pause, and on the card
// that names several sources the card named it. The untouched case is the contrast: there the later load does pause.
//
// No live endpoint, no credential: every address is loopback.
//
// Run with: npm test

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  if (url.hostname !== '127.0.0.1') throw new TypeError('fetch failed');
  return realFetch(input, init);
}) as typeof fetch;

const mcp = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const msg = body ? (JSON.parse(body) as { id?: unknown; method?: string }) : {};
  if (msg.id === undefined) { res.writeHead(202); res.end(); return; }
  const answer = msg.method === 'initialize'
    ? { result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 's6-b2-fix-1', version: '0' } } }
    : { error: { code: -32603, message: 'fixture: no guidance here' } };
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...answer }));
});
await new Promise<void>((resolve) => mcp.listen(0, '127.0.0.1', () => resolve()));
mcp.unref();
const ORIGIN = `http://127.0.0.1:${(mcp.address() as AddressInfo).port}`;

for (const name of [
  'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL', 'SOURCE_ROUTING', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'DATA_COMMONS_API_KEY',
  'BOSTON_OPENCONTEXT_MCP_URL', 'CKAN_MCP_URL', 'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING',
]) {
  delete process.env[name];
}
process.env.SOCRATA_MCP_URL = `${ORIGIN}/socrata/mcp`;
process.env.DATA_COMMONS_MCP_URL = `${ORIGIN}/dc/mcp`;
process.env.RATE_LIMIT_SECRET = 'fixture';

const { readMcpEnvFromProcess } = await import('../mcp/registry.ts');
const { admitTheEight, admitTheFile } = await import('../mcp/inventory-test-helpers.ts');
const { createInLoopRouting, directorySet, sourcesShown, DIRECTORY_SET_RULE } = await import('../mcp/routing-mode.ts');
type RoutingInput = Parameters<typeof createInLoopRouting>[0];
type PauseDecision = Awaited<ReturnType<NonNullable<RoutingInput['pause']>['ask']>>['decision'];
const { SELECTION_RULE } = await import('../mcp/source-selection.ts');
const { recordSourcesOffered } = await import('../sources/consent.ts');
const { chooserFromPackage, chooserFromTrace, chooserLines } = await import('./source-chooser.ts');

/** The sentence, spelled out, so that the assertion does not lean on the constant it tests. */
const SENTENCE = 'Not enabled when this question was sent.';
const LISTED_BY = {
  shortlist: 'Listed by what chose the first list, with no first step narrowing it.',
  builder: 'Listed by a first step that narrowed the list.',
};
const NAME: Readonly<Record<string, string>> = { 'data-commons': 'Data Commons', 'nyc-record': 'NYC City Record' };
const ALIAS: Readonly<Record<string, string>> = { socrata: 'socrata', 'data-commons': 'data_commons', 'nyc-record': 'nyc_record' };

// E8 (S6 B3): the subject is the words for a source shown and not loaded, its cases written over three sources; not the count.
admitTheEight();
after(admitTheFile);

const configured = readMcpEnvFromProcess();

interface Case {
  name: string;
  /** The reader's stored states; a source with none is Ask first. */
  states: Record<string, string>;
  /** The answer at Socrata's pause; absent, Socrata is On and no pause is held. */
  decision?: PauseDecision;
  /** The sources a class answer is for. */
  members?: string[];
  /** The list a first step narrowed, whose pause is one card for every Ask-first source on it. */
  narrowed?: true;
  /** The sources the AI was shown and did not load. */
  notLoaded: string[];
  /** What a later load of one of them does. */
  later: { outcome: string; pauses: number };
}

const CASES: Case[] = [
  { name: 'the group is enabled', states: { 'data-commons': 'off' }, decision: 'allow-class', members: ['socrata', 'nyc-record'], notLoaded: ['nyc-record'], later: { outcome: 'loaded', pauses: 0 } },
  { name: 'the group is refused', states: { 'data-commons': 'off' }, decision: 'off-class', members: ['socrata', 'nyc-record'], notLoaded: ['nyc-record'], later: { outcome: 'declined', pauses: 0 } },
  { name: 'every source is enabled', states: {}, decision: 'allow-all', notLoaded: ['data-commons', 'nyc-record'], later: { outcome: 'loaded', pauses: 0 } },
  { name: 'the sources on one card are enabled', states: {}, decision: 'allow-these', narrowed: true, notLoaded: ['data-commons', 'nyc-record'], later: { outcome: 'loaded', pauses: 0 } },
  { name: 'the sources on one card are refused', states: {}, decision: 'off-these', narrowed: true, notLoaded: ['data-commons', 'nyc-record'], later: { outcome: 'declined', pauses: 0 } },
  { name: 'no answer about any source', states: { socrata: 'on' }, notLoaded: ['data-commons', 'nyc-record'], later: { outcome: 'no-answer', pauses: 1 } },
];

/** A run under `c`, with each pause it held: the source it asked about, and the sources its card named. */
async function sessionOf(c: Case) {
  const pauses: Array<{ sourceId: string; card?: readonly string[] }> = [];
  const directory = directorySet(configured, { enforced: true, states: c.states });
  const session = await createInLoopRouting({
    configured, directory, searchable: directory, selection: Object.keys(c.states).filter((id) => c.states[id] === 'on') as RoutingInput['selection'],
    ...(c.narrowed ? { rule: SELECTION_RULE, cap: '25' } : { rule: DIRECTORY_SET_RULE }),
    pause: {
      ask: async (sourceId, _report, together) => {
        pauses.push({ sourceId, ...(together ? { card: together.members } : {}) });
        return { decision: c.decision ?? 'no-answer', held: true, ...(c.members ? { members: c.members } : {}) };
      },
    },
  });
  const load = async (sourceId: string) => session.loadStep.load(ALIAS[sourceId], {} as Parameters<typeof session.loadStep.load>[1]);
  return { session, pauses, load };
}

const attr = (key: string, stringValue: string) => ({ key, value: { stringValue } });

/** The second group's lines, as the published record's page and the run's own view give them. */
function shownNotLoadedOf(offered: unknown, outcome: string): { record: string[]; run: string[] } {
  const routing = { method: 'in-loop', version: '0.13.2' };
  const trace = {
    resourceSpans: [{ scopeSpans: [{ spans: [
      { name: 'analysis', spanId: 'r0', attributes: [attr('analysis.routing', JSON.stringify(routing)), attr('analysis.sources_offered', JSON.stringify(offered))] },
      { name: 'mcp_tool_call', spanId: 's1', parentSpanId: 'r0', attributes: [attr('tool.name', 'load_source'), attr('tool.operation_type', 'load_source'), attr('tool.arguments', JSON.stringify({ alias: 'socrata' })), attr('tool.load_outcome', outcome)] },
    ] }] }],
  };
  const pkg = { producerProfile: 'ai-assisted-analysis/civicaitools-v2', trace, extensions: { 'org.civicaitools.composition': { routing, sourcesOffered: offered } } };
  const itemsOf = (chooser: Parameters<typeof chooserLines>[0]) => {
    const group = chooserLines(chooser).find((line) => line.text === 'Shown to the AI, not loaded:');
    assert.ok(group?.items, 'premise: the group has a line for each source');
    return group.items;
  };
  const run = chooserFromTrace(trace);
  assert.ok(run, 'premise: the run states what chose its sources');
  return { record: itemsOf(chooserFromPackage(pkg)), run: itemsOf(run) };
}

for (const c of CASES) {
  test(`shown and not loaded, not enabled at the start, ${c.name}: "${SENTENCE}"`, async () => {
    // The answer covered each source: a second run, the same answer, then a load of that source.
    for (const sourceId of c.notLoaded) {
      const { pauses, load } = await sessionOf(c);
      await load('socrata');
      const before = pauses.length;
      assert.equal(before, c.decision === undefined ? 0 : 1, 'premise: one pause for the answered cases, at Socrata');
      if (c.narrowed) assert.ok(pauses[0].card?.includes(sourceId), `premise: the card named ${sourceId}`);
      const { outcome } = await load(sourceId);
      assert.deepEqual({ outcome, pauses: pauses.length - before }, c.later, `premise: a later load of ${sourceId}`);
    }

    // The run whose record is read: Socrata's load, and no other.
    const { session, load } = await sessionOf(c);
    const { outcome } = await load('socrata');
    const shown = sourcesShown(recordSourcesOffered(session.sourcesOffered, c.states), session);
    for (const sourceId of c.notLoaded) assert.equal(shown.find((source) => source.sourceId === sourceId)?.reason, 'not-consented', `premise: ${sourceId}'s stated reason`);

    const lines = shownNotLoadedOf(shown, outcome);
    const expected = c.notLoaded.map((sourceId) => `${NAME[sourceId]} — ${SENTENCE} ${LISTED_BY[c.narrowed ? 'builder' : 'shortlist']}`);
    // Socrata is in the group too where its own load was declined, with that load's reason.
    for (const [view, items] of Object.entries(lines)) assert.deepEqual(items.filter((item) => !item.startsWith('Socrata')), expected, `the ${view}'s lines`);
  });
}
