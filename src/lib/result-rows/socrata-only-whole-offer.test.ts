// CV-S S2F (website #857), acceptance S2F-1 (a pin; the cold read's F1): a run whose calls are all Socrata's, offered
// the site's whole set of tools (`mcpTools`), states exactly how it differs from the base in each mode.
//
// WHY THIS FILE. `socrata-bytes-pin.test.ts` offers one Socrata tool, so it cannot see what the steps' composers do to
// the other tools in the offer. With the citing step or the map step, `withSiteSetArgumentsWithheld`
// (`declarations.ts`) takes `response_format` out of the two declared CKAN schemas, and that offer is sent on every
// request to the model and recorded as the run's `toolDefinitions` (`compare-stream/route.ts`, `packager.ts`), whether
// or not the run calls CKAN. The cold read measured it over the 59 tools; this file states it as the only difference.
//
// WHAT IS DRIVEN. The one loop (`runToolLoop`), the scripted model server, the composers in the order the routes apply
// them (`withCiteTool(withPresentTool(offer, format), citeStep)`), and the run record's encoding
// (`runRecordAttributes`). The source answers the one `socrata__get_data` call with the committed Socrata capture
// (`scripts/fixtures/cv-sources/socrata/1761bcef/get-data-soql.json`).
//
// SHAPED TO FAIL. The offer difference is computed member by member over the whole schema of every tool, so a third
// property removed anywhere, a property added, or a tool reordered fails by name. A planted third removed property was
// shown red before this file was committed (the phase report gives the run).
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import OpenAI from 'openai';
import type { ChatCompletionTool } from 'openai/resources/chat/completions';
import { runToolLoop, type ToolLoopOptions } from '../model-loop/run-tool-loop.ts';
import { startScriptedModelServer } from '../model-loop/test-harness.ts';
import { createCiteStep, withCiteTool, CITE_VALUES_TOOL_NAME } from '../cited-values/step.ts';
import { createPresentStep, withPresentTool } from '../output-format/present-step.ts';
import { PLAIN_MAP_FORMAT } from '../output-format/registry.ts';
import { RUN_RECORD_ATTRIBUTE, runRecordAttributes } from '../evidence/trace.ts';
import { mcpTools } from '../mcp/tools.ts';
import { withSiteSetArgumentsWithheld } from './declarations.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const CAPTURE = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/cv-sources/socrata/1761bcef/get-data-soql.json'), 'utf8')) as {
  _meta: { arguments: Record<string, unknown> };
  result: { content: Array<{ type: string; text: string }> };
};
const SOCRATA_ARGS = CAPTURE._meta.arguments;
const SOCRATA_TEXT = CAPTURE.result.content.filter((item) => item.type === 'text').map((item) => item.text).join('\n');

const SEARCH = 'ckan__ckan_datastore_search';
const SQL = 'ckan__ckan_datastore_search_sql';
const nameOf = (tool: ChatCompletionTool): string => (tool.type === 'function' ? tool.function.name : '');
const WHOLE: ChatCompletionTool[] = mcpTools;
const NO_CKAN: ChatCompletionTool[] = mcpTools.filter((tool) => !nameOf(tool).startsWith('ckan__'));

type Mode = 'neither' | 'cite' | 'map';
const MODES: Mode[] = ['neither', 'cite', 'map'];
const STEP_TOOL: Record<Exclude<Mode, 'neither'>, string> = { cite: CITE_VALUES_TOOL_NAME, map: 'present_result' };

interface Driven {
  /** The tools of every request to the model, each as sent. */
  offers: unknown[][];
  /** The record's `toolDefinitions`, as the run record encodes it. */
  definitions: unknown[];
  /** What the source was sent, by call. */
  sent: Array<{ name: string; args: Record<string, unknown> }>;
  /** Every tool message of the last request. */
  told: string[];
  /** The run's call records, each without its clock reading. */
  record: unknown[];
}

async function drive(mode: Mode, offer: ChatCompletionTool[]): Promise<Driven> {
  const scripted = await startScriptedModelServer([{ toolCalls: [{ id: 'a', name: 'socrata__get_data', args: structuredClone(SOCRATA_ARGS) }] }, { content: 'An answer.' }]);
  try {
    const citeStep = mode === 'cite' ? createCiteStep() : undefined;
    const presentStep = mode === 'map' ? createPresentStep() : undefined;
    // The routes' composition (`compare-stream/route.ts`, `offeredTools`).
    const tools = withCiteTool(withPresentTool(offer, mode === 'map' ? PLAIN_MAP_FORMAT : undefined), citeStep);
    const sent: Driven['sent'] = [];
    const options: ToolLoopOptions = {
      client: new OpenAI({ baseURL: scripted.url, apiKey: 'fixture' }),
      endpointModel: 'fake/model',
      requestSettings: undefined,
      prompt: 'A question.',
      systemPrompt: 'A system prompt.',
      tools,
      executeToolCall: async (name, args) => {
        sent.push({ name, args: structuredClone(args) });
        return SOCRATA_TEXT;
      },
      finalTurn: 'blocking',
      ...(citeStep ? { citeStep } : {}),
      ...(presentStep ? { presentStep } : {}),
    };
    const result = await runToolLoop(options);
    const encoded = runRecordAttributes({ assertedDate: '2026-12-18', mcpServers: [], toolDefinitions: tools, sourcesOffered: [], components: [] });
    const last = scripted.requests.at(-1) as { messages: Array<{ role: string; content: string }> };
    return {
      offers: scripted.requests.filter((r) => Array.isArray(r.tools)).map((r) => r.tools as unknown[]),
      definitions: JSON.parse(encoded[RUN_RECORD_ATTRIBUTE.toolDefinitions]) as unknown[],
      sent,
      told: last.messages.filter((m) => m.role === 'tool').map((m) => m.content),
      record: result.toolCalls.map((call) => JSON.parse(JSON.stringify({ ...call, duration_ms: undefined })) as unknown),
    };
  } finally {
    await new Promise((resolve) => scripted.server.close(resolve));
  }
}

/** Object keys sorted, so the hash does not depend on the order a producer wrote them in. */
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().filter((key) => object[key] !== undefined).map((key) => `${JSON.stringify(key)}:${canonical(object[key])}`).join(',')}}`;
}

/** Every member where `after` differs from `before`, as `<path> removed|added|changed`, walking the whole of both. */
function differences(before: unknown, after: unknown, at = ''): string[] {
  const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (Array.isArray(before) && Array.isArray(after)) {
    if (before.length !== after.length) return [`${at} changed`];
    return before.flatMap((item, i) => differences(item, after[i], `${at}[${i}]`));
  }
  if (isObject(before) && isObject(after)) {
    const out: string[] = [];
    const keysBefore = Object.keys(before);
    const keysAfter = Object.keys(after);
    for (const key of keysBefore) {
      if (!Object.hasOwn(after, key)) out.push(`${at}.${key} removed`);
      else out.push(...differences(before[key], after[key], `${at}.${key}`));
    }
    for (const key of keysAfter) if (!Object.hasOwn(before, key)) out.push(`${at}.${key} added`);
    // The order of the members that both carry, which a JSON text keeps.
    const common = keysBefore.filter((key) => Object.hasOwn(after, key));
    if (common.join('\u0000') !== keysAfter.filter((key) => Object.hasOwn(before, key)).join('\u0000')) out.push(`${at} reordered`);
    return out;
  }
  return JSON.stringify(before) === JSON.stringify(after) ? [] : [`${at} changed`];
}

/** How a step's offer differs from the neither-step offer: per tool by name, then the tools the step added. */
function offerDifference(neither: unknown[], step: unknown[]): { changed: string[]; added: string[] } {
  const names = (tools: unknown[]) => tools.map((t) => (t as { function: { name: string } }).function.name);
  const before = names(neither);
  const after = names(step);
  assert.deepEqual(after.slice(0, before.length), before, 'the step\'s offer keeps every tool, in its order');
  const changed = neither.flatMap((tool, i) => differences(tool, step[i]).map((d) => `${before[i]}: ${d.replace(/^\./, '')}`));
  return { changed, added: after.slice(before.length) };
}

const whole: Partial<Record<Mode, Driven>> = {};
const noCkan: Partial<Record<Mode, Driven>> = {};
async function runs(): Promise<{ whole: Record<Mode, Driven>; noCkan: Record<Mode, Driven> }> {
  for (const mode of MODES) {
    whole[mode] ??= await drive(mode, WHOLE);
    noCkan[mode] ??= await drive(mode, NO_CKAN);
  }
  return { whole: whole as Record<Mode, Driven>, noCkan: noCkan as Record<Mode, Driven> };
}

test('S2F-1 (pin), premise: the whole offer holds both declared CKAN tools with response_format, and the run calls Socrata only', async () => {
  const { whole: w } = await runs();
  for (const name of [SEARCH, SQL]) {
    const tool = WHOLE.find((t) => nameOf(t) === name);
    assert.ok(tool && tool.type === 'function', `${name} is not offered`);
    assert.ok(Object.hasOwn((tool.function.parameters as { properties: object }).properties, 'response_format'), `${name} offers no response_format`);
  }
  assert.ok(NO_CKAN.length < WHOLE.length && NO_CKAN.length > 0, 'the offer without CKAN is a smaller, non-empty offer');
  for (const mode of MODES) {
    assert.deepEqual(w[mode].sent.map((s) => s.name), ['socrata__get_data'], `${mode}: the source was sent one Socrata call`);
    // The cold read's measure of the offer (sha256 over the key-sorted JSON), printed so a reader can set them side by side.
    console.log(`# measured: ${mode}: ${w[mode].offers[0].length} tools offered, ${createHash('sha256').update(canonical(w[mode].offers[0]), 'utf8').digest('hex')}`);
  }
});

test('S2F-1 (pin): with neither step, the tools offered and the record\'s toolDefinitions are the base\'s offer', async () => {
  const { whole: w } = await runs();
  const base = JSON.parse(JSON.stringify(WHOLE)) as unknown[];
  assert.ok(w.neither.offers.length >= 1);
  for (const offer of w.neither.offers) assert.deepEqual(offer, base, 'a request offered other tools than the base\'s');
  assert.deepEqual(w.neither.definitions, base, 'the record states other tools than the base\'s');
});

for (const mode of ['cite', 'map'] as const) {
  test(`S2F-1 (pin): with the ${mode === 'cite' ? 'citing' : 'map'} step, the offer differs from the neither-step offer only by response_format on the two CKAN datastore tools, and by the step's own tool`, async () => {
    const { whole: w } = await runs();
    const neither = w.neither.offers[0];
    for (const offer of [...w[mode].offers, w[mode].definitions]) {
      const { changed, added } = offerDifference(neither, offer);
      assert.deepEqual(changed, [`${SEARCH}: function.parameters.properties.response_format removed`, `${SQL}: function.parameters.properties.response_format removed`]);
      assert.deepEqual(added, [STEP_TOOL[mode]]);
    }
    assert.deepEqual(w[mode].definitions, w[mode].offers[0], 'the record states the tools the model was offered');
  });
}

test('S2F-1 (pin): an offer with no CKAN tool is, byte for byte, the base\'s in all three modes, apart from the step\'s own tool', async () => {
  const { noCkan: n } = await runs();
  assert.equal(withSiteSetArgumentsWithheld(NO_CKAN), NO_CKAN, 'the composers hand an offer with no declared tool back as it is');
  const base = JSON.stringify(NO_CKAN);
  for (const mode of MODES) {
    for (const offer of [...n[mode].offers, n[mode].definitions]) {
      assert.equal(JSON.stringify(offer.slice(0, NO_CKAN.length)), base, `${mode}: the source tools moved`);
      assert.deepEqual(offer.slice(NO_CKAN.length).map((t) => (t as { function: { name: string } }).function.name), mode === 'neither' ? [] : [STEP_TOOL[mode]]);
    }
  }
});

test('S2F-1 (pin): the calls sent and recorded are equal across the three modes and both offers, and within a mode the results the model is sent do not depend on the offer', async () => {
  const { whole: w, noCkan: n } = await runs();
  const sent = JSON.stringify(w.neither.sent);
  const record = JSON.stringify(w.neither.record);
  for (const mode of MODES) {
    for (const run of [w[mode], n[mode]]) {
      assert.equal(JSON.stringify(run.sent), sent, `${mode}: the source was sent another call`);
      assert.equal(JSON.stringify(run.record), record, `${mode}: the call was recorded otherwise`);
    }
    // Each step writes its call's number before a result, and the citing step numbers the rows, so the results the
    // model is sent differ by mode (S1-3 pins those bytes per mode); within a mode, the offer changes none of them.
    assert.deepEqual(w[mode].told, n[mode].told, `${mode}: the results sent depend on the offer`);
  }
});
