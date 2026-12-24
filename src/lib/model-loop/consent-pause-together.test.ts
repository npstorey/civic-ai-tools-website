// S6 B2 (npstorey/civic-ai-tools#346; website contract r1 §4): B2-3 with the seat's S3. When a selection holds sources
// asked about first, one card asks for them together, and that card is one hold of up to 60 s, counted once against the
// run's 120 s.
//
// WHAT IS DRIVEN. `runToolLoop` with the options an in-loop run is given (`createInLoopRouting`, under the selection's
// rule and cap) and the pause a streaming route hands it (`createConsentPause`), against the scripted model endpoint and
// the fake store, on a fake clock: the harness of `consent-pause-class.test.ts`, copied.
//
// THE SHAPE THAT CAN FAIL (S3). Three Ask-first sources in one selection, each loaded in turn, nobody answering. Today
// the run holds 60 s for the first, 60 s for the second, and cannot hold for the third (the run's 120 s are spent):
// two entries, two holds, and a third load recorded as not asked. Under one card: one entry, one hold of 60 s, and all
// three recorded as asked and not answered.
// THE DECOY. The same three under `directory-set` (no selection) keep today's three pauses, so the instrument sees a
// second hold when one happens.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { FakeDecisionKv } from '../sources/decision-store-for-tests.ts';

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Json = Record<string, unknown>;

// --- The loopback MCP sources ----------------------------------------------------------------

const ONE_ROW = JSON.stringify({ data: [{ count: '512' }], total_rows: 1 });
/** Every request a source received, by its path and JSON-RPC method, in order (S6 B2 fold, L3: what is sent). */
const received: Array<{ path: string; method: string }> = [];
const mcp = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  received.push({ path: req.url ?? '', method: body ? String((JSON.parse(body) as { method?: unknown }).method) : '' });
  const msg = body ? (JSON.parse(body) as { id?: unknown; method?: string }) : {};
  if (msg.id === undefined) { res.writeHead(202); res.end(); return; }
  const reply = (payload: Record<string, unknown>) => JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...payload });
  if (msg.method === 'initialize') {
    res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'civic-s6-b2' });
    res.end(reply({ result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'civic-s6-b2-fixture', version: '0' } } }));
    return;
  }
  if (msg.method === 'prompts/get') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(reply({ error: { code: -32603, message: 'fixture: no skill guidance here' } }));
    return;
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.end(`event: message\ndata: ${reply({ result: { content: [{ type: 'text', text: ONE_ROW }] } })}\n\n`);
});
await new Promise<void>((resolve) => mcp.listen(0, '127.0.0.1', () => resolve()));
mcp.unref();
const MCP_ORIGIN = `http://127.0.0.1:${(mcp.address() as AddressInfo).port}`;

// --- Environment, before any app module loads ----------------------------------------

for (const name of ['DATA_COMMONS_API_KEY', 'NYC_CHARTER_HOSTING', 'MODEL_API_KIND', 'MODEL_API_AUTH', 'MODEL_API_VERSION', 'SOURCE_ROUTING', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'SITE_DEPLOYMENT_GUIDE_URL']) {
  delete process.env[name];
}
process.env.SOCRATA_MCP_URL = `${MCP_ORIGIN}/socrata/mcp`;
process.env.DATA_COMMONS_MCP_URL = `${MCP_ORIGIN}/dc/mcp`;
process.env.BOSTON_OPENCONTEXT_MCP_URL = `${MCP_ORIGIN}/boston/mcp`;
process.env.RATE_LIMIT_SECRET = 'fixture';

// E8 (S6 B3): the subject is pauses together in one run, its listed set written at four sources; not the count.
(await import('../mcp/inventory-test-helpers.ts')).admitTheEight();

const { readMcpEnvFromProcess } = await import('../mcp/registry.ts');
const flows = (await import('../flows/statement.ts')) as Mod;
const { TraceBuilder, CIVICAITOOLS_TRACE_CONFIG, hash } = await import('../evidence/trace.ts');
const routingMode = (await import('../mcp/routing-mode.ts')) as Mod;
const decision = (await import('../sources/decision.ts')) as Mod;
const { SELECTION_RULE } = await import('../mcp/source-selection.ts');
const { runToolLoop } = await import('./run-tool-loop.ts');
const { startScriptedModelServer } = await import('./test-harness.ts');
const { createModelClient } = await import('../model-client.ts');

const configured = readMcpEnvFromProcess();
const statement = flows.buildFlowsStatementFor(null);
const PROMPT = 'How many potholes were reported in 2025?';

// --- The fake clock and the drive ------------------------------------------------------------

interface Clock { now: () => number; sleep: (ms: number) => Promise<void>; at: Array<{ t: number; act: () => Promise<void> | void }>; t: number }

function clock(): Clock {
  const c: Clock = {
    t: 1_800_000_000_000,
    at: [],
    now: () => c.t,
    sleep: async (ms: number) => {
      c.t += ms;
      for (const due of c.at.filter((a) => a.t <= c.t)) {
        c.at.splice(c.at.indexOf(due), 1);
        await due.act();
      }
      await new Promise((resolve) => setTimeout(resolve, 2));
    },
  };
  return c;
}

interface Drive {
  result: Awaited<ReturnType<typeof runToolLoop>>;
  spans: Json[];
  pauses: Json[];
  kv: FakeDecisionKv;
  heldMs: number;
}

const THREE_ASK_FIRST = { socrata: 'ask-first', 'data-commons': 'ask-first', 'boston-opencontext': 'ask-first', 'nyc-record': 'on' };
const ASK_FIRST_IDS = ['socrata', 'data-commons', 'boston-opencontext'];

/** The request as the decision route reads it, except that its headers cannot be read: the consent's move throws. */
function moveFails(request: Request): Request {
  return new Proxy(request, {
    get(target, prop) {
      if (prop === 'headers') return { get() { throw new Error('fixture: the consent cannot be read'); } };
      const value = Reflect.get(target, prop, target) as unknown;
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
}

async function drive(options: { selected: boolean; decide?: string; byRouteMoveFails?: Json[] }): Promise<Drive> {
  const c = clock();
  const kv = new FakeDecisionKv(c.now);
  const directory = routingMode.directorySet(configured, { enforced: true, states: THREE_ASK_FIRST }) as Array<{ sourceId: string }>;
  // The selection listed the three Ask-first sources and left the On one out; directory-set lists all four.
  const listed = options.selected ? directory.filter((entry) => ASK_FIRST_IDS.includes(entry.sourceId)) : directory;
  assert.equal(listed.length, options.selected ? 3 : 4, 'premise: the listed set');
  const selection = ['nyc-record'];
  const pauses: Json[] = [];
  const pause = decision.createConsentPause({ store: kv, statement, configured, secret: process.env.RATE_LIMIT_SECRET, now: c.now, sleep: c.sleep });
  const session = await routingMode.createInLoopRouting({
    configured, directory: listed, searchable: directory, selection, pause,
    ...(options.selected ? { rule: SELECTION_RULE, cap: '25' } : { rule: routingMode.DIRECTORY_SET_RULE }),
  } as Parameters<typeof routingMode.createInLoopRouting>[0]);
  const scripted = await startScriptedModelServer([
    { toolCalls: [{ id: 'load-socrata', name: 'load_source', args: { alias: 'socrata' } }] },
    { toolCalls: [{ id: 'load-dc', name: 'load_source', args: { alias: 'data_commons' } }] },
    { toolCalls: [{ id: 'load-boston', name: 'load_source', args: { alias: 'boston_opencontext' } }] },
    { content: 'The answer, with what could not be checked.' },
  ]);
  process.env.MODEL_API_BASE_URL = scripted.url;
  const builder = new TraceBuilder(CIVICAITOOLS_TRACE_CONFIG);
  builder.startRoot('analysis', {});
  const start = c.t;
  try {
    const result = await runToolLoop({
      client: createModelClient({ apiKey: 'placeholder-model-key-s6-b2' }),
      endpointModel: 'fake/model',
      requestSettings: undefined,
      prompt: PROMPT,
      systemPrompt: session.firstSystemPrompt,
      tools: session.firstTools,
      executeToolCall: session.executeToolCall,
      loadStep: session.loadStep,
      ...(session.searchStep ? { searchStep: session.searchStep } : {}),
      trace: { builder, parentSpanId: builder.rootSpanId, systemPromptHash: hash(session.firstSystemPrompt), resolveToolSource: session.resolveToolSource },
      onEvent: (event) => {
        const e = event as unknown as Json;
        if (e.type !== 'consent_pause') return;
        const payload = e.pause as Json;
        pauses.push(payload);
        if (options.decide && typeof payload.key === 'string') {
          const name = `${decision.DECISION_KEY_PREFIX}${payload.key}`;
          c.at.push({
            t: c.t + 2_000,
            act: async () => {
              if (options.byRouteMoveFails) {
                // The real decision route, whose move throws after the decision is written (S6 B2 r2 §4a).
                const request = new Request('https://site.fixture.example/api/sources/consent/decision', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: payload.key, decision: options.decide }) });
                const original = console.error;
                console.error = () => {};
                try {
                  const response = (await decision.answerConsentDecision(moveFails(request), null, { store: kv })) as Response;
                  options.byRouteMoveFails.push({ status: response.status, ...((await response.json()) as Json) });
                } finally {
                  console.error = original;
                }
                return;
              }
              const entry = JSON.parse(kv.entries.get(name)!.value) as Json;
              await kv.set(name, { ...entry, decision: options.decide }, { xx: true, keepTtl: true });
            },
          });
        }
      },
    });
    builder.endRoot();
    const otlp = builder.finalize() as unknown as { resourceSpans: Array<{ scopeSpans: Array<{ spans: Json[] }> }> };
    const spans = otlp.resourceSpans.flatMap((r) => r.scopeSpans.flatMap((s) => s.spans));
    return { result, spans, pauses, kv, heldMs: c.t - start };
  } finally {
    delete process.env.MODEL_API_BASE_URL;
    await new Promise<void>((resolve) => scripted.server.close(() => resolve()));
  }
}

function loadSpans(d: Drive): Array<{ alias: string; outcome: unknown; asked: unknown }> {
  return d.spans.flatMap((span) => {
    const attrs = new Map(((span.attributes ?? []) as Array<{ key: string; value: Json }>).map((a) => [a.key, Object.values(a.value)[0]]));
    if (attrs.get('tool.operation_type') !== 'load_source') return [];
    const args = JSON.parse(String(attrs.get('tool.arguments') ?? '{}')) as Json;
    return [{ alias: String(args.alias), outcome: attrs.get('tool.load_outcome'), asked: attrs.get('tool.load_asked') }];
  });
}
const holding = (d: Drive) => d.pauses.filter((p) => p.holds === true);

test('S3 decoy: under directory-set, three Ask-first sources unanswered hold 60 s, 60 s, then none', async () => {
  const d = await drive({ selected: false });
  assert.equal(holding(d).length, 2, 'the instrument reads each hold');
  assert.equal(d.kv.decisionKeys().length, 2);
  assert.deepEqual(loadSpans(d).map((s) => s.asked), [true, true, false]);
});

test('B2-3 with S3: three Ask-first sources in one selection, unanswered, hold once for 60 s, on one card that names all three', async () => {
  const d = await drive({ selected: true });
  assert.equal(holding(d).length, 1, `the run held ${holding(d).length} times`);
  assert.equal(d.kv.decisionKeys().length, 1, 'one entry for the one card');
  assert.ok(d.heldMs >= 60_000 && d.heldMs < 120_000, `held ${d.heldMs} ms in all, not one minute`);
  const together = holding(d)[0].together as { members: Array<{ sourceId: string }>; listed: number } | undefined;
  assert.ok(together, 'the card asks about the sources together');
  assert.deepEqual(together!.members.map((m) => m.sourceId).sort(), [...ASK_FIRST_IDS].sort());
  assert.equal(together!.listed, 3);
  assert.deepEqual(loadSpans(d), [
    { alias: 'socrata', outcome: 'no-answer', asked: true },
    { alias: 'data_commons', outcome: 'no-answer', asked: true },
    { alias: 'boston_opencontext', outcome: 'no-answer', asked: true },
  ]);
});

test('B2-3: "Enable these" on the one card loads all three, with no further pause', async () => {
  const d = await drive({ selected: true, decide: 'allow-these' });
  assert.equal(holding(d).length, 1);
  assert.deepEqual(loadSpans(d).map((s) => [s.outcome, s.asked]), [['loaded', true], ['loaded', true], ['loaded', true]]);
});

// S6 B2, contract r2 §4a (the seat's 7847049135): what the group path sends after an Enable whose move did not take. The
// real decision route answers 200 `moved: false`; the decision it wrote first stands, and the run loads all three, so the
// AI's searches for this question are sent to them. The card's line for that answer is pinned with the run's answer in
// `src/components/answer-view/consent-pause-together-card.test.ts`.
test('B2-3: "Enable these" whose move did not take: the route answers moved: false, and the run still loads all three', async () => {
  const answers: Json[] = [];
  const d = await drive({ selected: true, decide: 'allow-these', byRouteMoveFails: answers });
  assert.deepEqual(answers, [{ status: 200, decision: 'allow-these', sourceId: 'socrata', moved: false }]);
  assert.equal(holding(d).length, 1);
  assert.deepEqual(loadSpans(d).map((s) => [s.outcome, s.asked]), [['loaded', true], ['loaded', true], ['loaded', true]]);
});

test('B2-3: "Don\'t enable these" on the one card declines all three, with no further pause', async () => {
  const d = await drive({ selected: true, decide: 'off-these' });
  assert.equal(holding(d).length, 1);
  assert.deepEqual(loadSpans(d).map((s) => [s.outcome, s.asked]), [['declined', true], ['declined', true], ['declined', true]]);
});

// S6 B2, the research check's fold (L3; the seat's read of it): "Don't enable these" whose move did not take, traced as
// r2 traced Enable these. The decision route writes the decision before it moves the consent (`answerConsentDecision`,
// `decision.ts`), and answers 200 `moved: false` when the move throws; the run's pause polls the decision it wrote,
// `off-these`, for the card's members (`createConsentPause`); and the run takes it as Don't enable for each member
// (`routing-mode.ts`, the one card's branch), so each `load_source` is declined. Nothing is sent to them for this
// question: no source receives a request of any kind. The card's line for that answer is pinned with the run's answer
// in `src/components/answer-view/consent-pause-together-card.test.ts`.
//
// THE SHAPE THAT CAN FAIL. The same drive answered "Enable these" through the same failing route loads the three, and
// the sources do receive requests: the instrument reads a request when one is made.
test('B2-3 fold, L3: "Don\'t enable these" whose move did not take: the route answers moved: false, the run declines all three, and nothing is sent to them', async () => {
  const answers: Json[] = [];
  const from = received.length;
  const d = await drive({ selected: true, decide: 'off-these', byRouteMoveFails: answers });
  const sent = received.slice(from);
  assert.deepEqual(answers, [{ status: 200, decision: 'off-these', sourceId: 'socrata', moved: false }], 'premise: the route saved the decision and the move threw');
  assert.equal(holding(d).length, 1);
  assert.deepEqual(loadSpans(d).map((s) => [s.outcome, s.asked]), [['declined', true], ['declined', true], ['declined', true]]);
  assert.deepEqual(sent, [], 'a source was sent a request after Don\'t enable these');

  const contrast: Json[] = [];
  const fromContrast = received.length;
  const allowed = await drive({ selected: true, decide: 'allow-these', byRouteMoveFails: contrast });
  assert.deepEqual(contrast, [{ status: 200, decision: 'allow-these', sourceId: 'socrata', moved: false }]);
  assert.deepEqual(loadSpans(allowed).map((s) => s.outcome), ['loaded', 'loaded', 'loaded']);
  assert.ok(received.length > fromContrast, 'the instrument: a drive that loads the sources sends them requests');
});
