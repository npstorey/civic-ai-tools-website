// CV-S S1 (website #857), acceptance S1-3 (pin): a run whose calls are all Socrata's produces, byte for byte, what it
// produced at the base (`776cb7a4`), with no output format, with the present step and with the citing step, for a
// result inside the bound and for one the loop cuts by rows.
//
// What is pinned, for each case, as one sha256 over a canonical JSON of four parts:
//   - every tool message the model was sent (the wire, read off the scripted model server's last request);
//   - the run's tool-call records (`toolCalls`), each without `duration_ms`, which is a clock reading: the record's
//     `resultSummary` is site 1 of the one reader (`summarizeToolResult`);
//   - every `mcp_tool_call` span's attributes, without `tool.duration_ms`: `tool.response_rows` is site 1 again;
//   - the delivered answer.
// The hashes below were measured by this file at the base, before any reader moved (commit `776cb7a4`, recorded in
// this file's first commit). The results are the Socrata server's own, captured against a local stand-in
// (`scripts/fixtures/cv-sources/socrata/1761bcef/`, README there).
//
// What it does not pin: the packager and the bundle (they read the record and the span, pinned here, and are covered
// by the record goldens), and `/api/flows` (it reads no tool result; its bytes are pinned by
// `src/lib/flows/statement-bytes-pin.test.ts`).
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import OpenAI from 'openai';
import { runToolLoop, type ToolLoopOptions } from '../model-loop/run-tool-loop.ts';
import { startScriptedModelServer, type ScriptedReply } from '../model-loop/test-harness.ts';
import { createCiteStep, withCiteTool } from '../cited-values/step.ts';
import { createPresentStep, presentResultTool } from '../output-format/present-step.ts';
import { TraceBuilder, CIVICAITOOLS_TRACE_CONFIG } from '../evidence/trace.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const CAPTURES = path.join(ROOT, 'scripts/fixtures/cv-sources/socrata/1761bcef');

interface Capture {
  _meta: { arguments: Record<string, unknown> };
  result: { content: Array<{ type: string; text: string }> };
}
const capture = (name: string): { args: Record<string, unknown>; text: string } => {
  const c = JSON.parse(fs.readFileSync(path.join(CAPTURES, name), 'utf8')) as Capture;
  return { args: c._meta.arguments, text: c.result.content.filter((item) => item.type === 'text').map((item) => item.text).join('\n') };
};

const TOOL = 'socrata__get_data';
const SOURCE_TOOL = { type: 'function' as const, function: { name: TOOL, description: 'x', parameters: { type: 'object', properties: {} } } };

type Mode = 'plain' | 'present' | 'cite';
type Attr = { key: string; value?: unknown };
type Spans = { resourceSpans: Array<{ scopeSpans: Array<{ spans: Array<{ name: string; attributes?: Attr[] }> }> }> };

/** Object keys sorted, so the hash does not depend on the order a producer wrote them in. */
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().filter((key) => object[key] !== undefined).map((key) => `${JSON.stringify(key)}:${canonical(object[key])}`).join(',')}}`;
}

async function drive(mode: Mode, file: string, maxToolResultChars: number | undefined, after: ScriptedReply[]): Promise<{ observed: unknown; sha: string }> {
  const { args, text } = capture(file);
  const scripted = await startScriptedModelServer([{ toolCalls: [{ id: 'a', name: TOOL, args }] }, ...after]);
  try {
    const builder = new TraceBuilder(CIVICAITOOLS_TRACE_CONFIG);
    builder.startRoot('analysis', {});
    const citeStep = mode === 'cite' ? createCiteStep() : undefined;
    const presentStep = mode === 'present' ? createPresentStep() : undefined;
    const tools = mode === 'cite' ? withCiteTool([SOURCE_TOOL], citeStep) : mode === 'present' ? [SOURCE_TOOL, presentResultTool()] : [SOURCE_TOOL];
    const options: ToolLoopOptions = {
      client: new OpenAI({ baseURL: scripted.url, apiKey: 'fixture' }),
      endpointModel: 'fake/model',
      requestSettings: undefined,
      prompt: 'A question.',
      systemPrompt: 'A system prompt.',
      tools,
      executeToolCall: async () => text,
      finalTurn: 'blocking',
      trace: { builder, parentSpanId: builder.rootSpanId, resolveToolSource: () => 'socrata' },
      ...(citeStep ? { citeStep } : {}),
      ...(presentStep ? { presentStep } : {}),
      ...(maxToolResultChars === undefined ? {} : { maxToolResultChars }),
    };
    const result = await runToolLoop(options);
    builder.endRoot();
    const last = scripted.requests.at(-1) as { messages: Array<{ role: string; content: string }> };
    const spans = (builder.finalize() as unknown as Spans).resourceSpans[0].scopeSpans[0].spans
      .filter((span) => span.name === 'mcp_tool_call')
      .map((span) => (span.attributes ?? []).filter((a) => a.key !== 'tool.duration_ms'));
    const observed = {
      wire: last.messages.filter((m) => m.role === 'tool').map((m) => m.content),
      record: result.toolCalls.map((call) => ({ ...call, duration_ms: undefined })),
      spans,
      content: result.content,
    };
    return { observed, sha: createHash('sha256').update(canonical(observed), 'utf8').digest('hex') };
  } finally {
    await new Promise((resolve) => scripted.server.close(resolve));
  }
}

const CASES: Array<{ name: string; mode: Mode; file: string; bound?: number; after: ScriptedReply[] }> = [
  { name: 'plain, whole', mode: 'plain', file: 'get-data-soql.json', after: [{ content: 'An answer.' }] },
  { name: 'plain, cut by rows', mode: 'plain', file: 'get-data-default.json', bound: 1_000, after: [{ content: 'An answer.' }] },
  {
    name: 'present, whole',
    mode: 'present',
    file: 'get-data-soql.json',
    after: [
      { toolCalls: [{ id: 'b', name: 'present_result', args: { result: 1, label: 'neighborhood' } }] },
      { toolCalls: [{ id: 'c', name: 'present_result', args: { result: 9, label: 'neighborhood' } }] },
      { content: 'An answer.' },
    ],
  },
  {
    name: 'present, cut by rows',
    mode: 'present',
    file: 'get-data-default.json',
    bound: 1_000,
    after: [{ toolCalls: [{ id: 'b', name: 'present_result', args: { result: 1, label: 'nowhere' } }] }, { content: 'An answer.' }],
  },
  {
    name: 'cite, whole',
    mode: 'cite',
    file: 'get-data-soql.json',
    after: [
      { toolCalls: [{ id: 'b', name: 'cite_values', args: { citations: [{ call: 1, row: 4, column: 'days_open' }, { call: 1, row: 4, column: 'location_zipcode' }, { call: 3, row: 1, column: 'x' }] } }] },
      { content: 'Open [cite:1] days in ZIP [cite:2].' },
    ],
  },
  {
    name: 'cite, cut by rows',
    mode: 'cite',
    file: 'get-data-default.json',
    bound: 1_000,
    after: [
      { toolCalls: [{ id: 'b', name: 'cite_values', args: { citations: [{ call: 1, row: 1, column: 'days_open' }, { call: 1, row: 10, column: 'days_open' }, { call: 1, row: 1, column: 'nowhere' }] } }] },
      { content: 'Open [cite:1] days.' },
    ],
  },
];

/** Measured at the base (`776cb7a4`) by this file. */
const PINS: Record<string, string> = {
  'plain, whole': 'b4b9511912223b65455285ff3c7c6e2bae1819ace6bece0498667feb60bfd625',
  'plain, cut by rows': 'c6b8397386814d879a98cbf053550e651525fbc1b086d3c9a3b0a76e80f2d273',
  'present, whole': '917553761a4272518ee7f309abd5f314e86d39c7da30aaf90e4eda53b9bf49d9',
  'present, cut by rows': '7bbd49e15c6caa9665f91adcc9fb74cf6a5af51ec8b0c89c5bdf341d08c6bd04',
  'cite, whole': '5386064e4fc1413c19cd517e08adc6c770d64556db8cae0454c51e5ae2236a84',
  'cite, cut by rows': '5bbe4fbd361aa0c11c49729bcba27906c8d4a89d63d6e5dd4b5b50a5ff27d83c',
};

for (const c of CASES) {
  test(`S1-3 (pin): a Socrata run reads as it did at the base: ${c.name}`, async () => {
    const { observed, sha } = await drive(c.mode, c.file, c.bound, c.after);
    console.log(`# measured: ${c.name}: ${sha}`);
    const wire = (observed as { wire: string[] }).wire;
    assert.ok(wire.length >= 1, 'premise: the model was sent the source result');
    if (c.bound !== undefined) assert.match(wire[0], /\n\[Truncated: showing \d+ of \d+ rows\]$/, 'premise: the loop cut the result by rows');
    assert.equal(sha, PINS[c.name], `${c.name}: ${canonical(observed).slice(0, 2_000)}`);
  });
}
