// S6 B2, contract r2 §4a (npstorey/civic-ai-tools#346; the seat's 7847049135, Q2 = A: the words are built): a published
// analysis whose list a first step narrowed says so, in B0b's ruled words (card 4 = B, card 5 = B).
//
//   - W407, the rule's words in the sources line of "Where this question went", after the considered sentence;
//   - W408, the rule's phrase after the "Not shown" count, a line after the groups, with the cap the record states;
//   - W513 (the record names the model that made the step) or W414 (it does not), the value of "Sources chosen by" in
//     "Model + environment", before the router's name and version;
//   - W508, under the AI provider's row, naming the model that made the step;
//   - W416 and W417, the phrases after the "Not shown" count for the two rules a page states today (the rule that lists
//     every source set up, and a reader's picks): driven on a directory-set record's page, and pinned at the builder;
//   - S6 B3 (the seat's 7870131284 item 2): a reader-picked or directory-set record whose total equals what it was shown,
//     so it has no "Not shown" line, still says who chose, in the rule's words after the considered count.
//
// WHAT IS DRIVEN. `whereItWentFromPackage` rendered through `WhereItWent.tsx` to markup, and `adaptRecord`'s environment,
// over a record whose composition states the selection's rule and the routing configuration's cap, and whose trace holds
// the selection's span as `listedSetFor` writes it, then the answer's inference.
//
// THE SHAPES THAT CAN FAIL. Two records, one whose step Claude Haiku 5.5 made and one whose step MiMo-V2.6-Flash made,
// each answered by itself (B0a = C), so a line that named a fixed model fails one of them. The shown count (12) is not
// the offered count (7) and the total (100) is neither, so a "Not shown" count read from the wrong number fails. The
// decoys: the same record under `directory-set` (no selection) shows none of the selection's words and its "Not shown"
// line reads W416, and a record that states the rule but holds no selection span names no model (W414, no W508 row).
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as nodeModule from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

interface ResolveResult { url: string; format?: string | null; shortCircuit?: boolean }
interface LoadResult { format: string; source?: string; shortCircuit?: boolean }
type NextResolve = (specifier: string, context?: unknown) => ResolveResult;
type NextLoad = (url: string, context?: unknown) => LoadResult;
const { registerHooks } = nodeModule as unknown as {
  registerHooks(hooks: {
    resolve?: (specifier: string, context: unknown, nextResolve: NextResolve) => ResolveResult;
    load?: (url: string, context: unknown, nextLoad: NextLoad) => LoadResult;
  }): void;
};

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, '..', '..');

function firstFile(candidates: string[]): string | null {
  for (const candidate of candidates) {
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch { /* next candidate */ }
  }
  return null;
}
const candidatesFor = (base: string) => [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')];

registerHooks({
  resolve(specifier, context, nextResolve) {
    const from = (context as { parentURL?: string }).parentURL;
    if (/^next\/[a-z-]+$/.test(specifier) && specifier !== 'next/server') return nextResolve(`${specifier}.js`, context);
    if (specifier.startsWith('@/')) {
      const found = firstFile(candidatesFor(path.join(SRC, specifier.slice(2))));
      if (found === null) throw new Error(`selection record test hook: cannot resolve ${specifier}`);
      return { url: pathToFileURL(found).href, shortCircuit: true };
    }
    if (specifier.startsWith('.') && from?.startsWith('file:') && fileURLToPath(from).startsWith(SRC)) {
      const found = firstFile(candidatesFor(path.resolve(path.dirname(fileURLToPath(from)), specifier)));
      if (found !== null) return { url: pathToFileURL(found).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(loadUrl, context, nextLoad) {
    if (loadUrl.startsWith('file:')) {
      const file = fileURLToPath(loadUrl);
      if (file.startsWith(SRC) && /\.tsx$/.test(file)) {
        const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
          fileName: file,
          compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
        });
        return { format: 'module', source: out.outputText, shortCircuit: true };
      }
    }
    return nextLoad(loadUrl, context);
  },
});

type Model = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Json = Record<string, unknown>;
const { default: WhereItWent } = (await import('@/components/answer-view/WhereItWent')) as unknown as { default: ComponentType<{ model: unknown }> };
const { adaptRecord } = (await import('@/components/answer-view/adapt-record')) as unknown as { adaptRecord: (input: Json) => Model };
const { whereItWentFromPackage } = (await import('@/lib/flows/where-it-went')) as unknown as { whereItWentFromPackage: (pkg: unknown, served: unknown) => Model | null };
const copy = (await import('@/lib/sources/copy')) as unknown as Model;
const chooserModule = (await import('@/lib/flows/source-chooser')) as unknown as Model;

// --- The ruled words, byte for byte (B0b `words/words.md`, card 4 = B, card 5 = B) -----------------------------------------

const W = {
  // S6 B3 (the seat's 7871273369, the owner's choice on the cold read's F1): the second sentence names the set the run
  // could search, the candidate list, in place of "The AI could search for the others.", which also counted the held
  // server, a source not set up and any turned off. The first sentence is unchanged.
  W407: 'A first step narrowed the list to those sources before the AI began. The AI could search for the other sources set up on the site that ran this question, less any turned off for it.',
  W408: 'a first step that narrowed the list to 25 sources at most',
  W414: 'the AI, from a source list that a first step narrowed, given by',
  W416: 'a rule. The rule lists every source set up on the site that ran this question, less any turned off for it.',
  W417: 'the person who asked this question, who picked the sources shown',
  W508: (name: string) => `Narrowed the list to the sources shown to the AI: ${name}`,
  W513: (name: string) => `the AI, from a source list that ${name} narrowed, given by`,
};
/** The published profile's draft head of the "Not shown" line: the count, the inventory's id and version, "chosen by". */
const notShownHead = (n: number, total: number, inventory: string, version: string) => `Not shown: ${n} of ${total} sources in ${inventory} ${version} chosen by `;

// --- The record ----------------------------------------------------------------------------------------------------------

const ROUTER_ID = '@typedstandards/civic-typed-router';
const ROUTER_VERSION = '0.13.1';
const INVENTORY = 'civic-inventory';
const INVENTORY_VERSION = '1.0.0+0123456789ab';
const TOTAL = 100;
const LISTED = 12;
const SELECTION_RULE = { id: 'fast-model-selection', version: '1' };
const DIRECTORY_SET = { id: 'directory-set', version: '1' };
const HAIKU = 'anthropic/claude-haiku-5.5';
const MIMO = 'xiaomi/mimo-v2.6-flash';

const OFFERED = [
  { sourceId: 'socrata', alias: 'socrata', reason: 'selected' },
  { sourceId: 'data-commons', alias: 'data_commons', reason: 'not-consented' },
  { sourceId: 'boston-opencontext', alias: 'boston', reason: 'not-consented' },
  { sourceId: 'nyc-charter', alias: 'nyc_charter', reason: 'selected' },
  { sourceId: 'nyc-checkbook', alias: 'nyc_checkbook', reason: 'selected' },
  { sourceId: 'nyc-record', alias: 'nyc_record', reason: 'selected' },
  { sourceId: 'nys-legislation', alias: 'nys_legislation', reason: 'selected' },
];
/** The twelve aliases the run showed the AI: three of the offered and nine more of the hundred. */
const SHOWN = ['socrata', 'data_commons', 'nyc_charter', ...Array.from({ length: LISTED - 3 }, (_, i) => `listed_${i}`)];

function attr(key: string, value: string | number) {
  return { key, value: typeof value === 'string' ? { stringValue: value } : { intValue: String(value) } };
}

interface Shape { rule: { id: string; version: string }; selector?: string | null; answering: string; total?: number }

function packageOf(shape: Shape): Json {
  const selection = shape.rule.id === SELECTION_RULE.id;
  const child = (spanId: string, name: string, attributes: ReturnType<typeof attr>[]) => ({ name, spanId, parentSpanId: 'r0', attributes });
  const spans = [
    { name: 'analysis', spanId: 'r0', attributes: [attr('analysis.sources_offered', JSON.stringify(OFFERED))] },
    ...(shape.selector ? [child('s0', 'source_selection', [
      attr('gen_ai.system', 'openrouter'), attr('gen_ai.request.model', shape.selector), attr('selection.from', TOTAL), attr('selection.cap', 25),
      attr('gen_ai.response.prompt_tokens', 15000), attr('gen_ai.response.completion_tokens', 200), attr('selection.outcome', 'selected'), attr('selection.listed', LISTED),
    ])] : []),
    child('s1', 'llm_inference', [attr('gen_ai.request.model', shape.answering), attr('gen_ai.system', 'openrouter')]),
    child('s2', 'mcp_tool_call', [attr('tool.name', 'load_source'), attr('tool.operation_type', 'load_source'), attr('tool.arguments', '{"alias":"socrata"}'), attr('tool.load_outcome', 'loaded')]),
    child('s3', 'mcp_tool_call', [attr('tool.name', 'socrata__get_data'), attr('tool.operation_type', 'query'), attr('mcp.source', 'socrata')]),
  ];
  return {
    version: '0.1', prompt: { text: 'How many?', hash: 'h'.repeat(64) }, output: 'An answer.', queries: [], dataSources: [],
    cost: { model: shape.answering, promptTokens: 4000, completionTokens: 600, totalTokens: 4600, durationMs: 1000 },
    metadata: { captureMethod: 'chat-flow-stream' },
    trace: { resourceSpans: [{ scopeSpans: [{ spans }] }] },
    extensions: {
      'org.civicaitools.composition': {
        assertedDate: '2026-12-18',
        sourcesOffered: OFFERED,
        components: [{ id: ROUTER_ID, version: ROUTER_VERSION }],
        routing: { method: 'in-loop', version: ROUTER_VERSION },
        definitionHash: 'd'.repeat(64),
        considered: { inventory: { id: INVENTORY, version: INVENTORY_VERSION, hash: 'e'.repeat(64) }, total: shape.total ?? TOTAL, listed: selection ? LISTED : OFFERED.length, rule: shape.rule.id, ruleVersion: shape.rule.version },
        routingConfiguration: { rule: shape.rule, cap: selection ? '25' : 'none', search: { method: 'bm25', version: '1' }, inventory: { id: INVENTORY, version: INVENTORY_VERSION, hash: 'e'.repeat(64) }, hash: 'f'.repeat(64) },
      },
      'org.civicaitools.environment': {
        toolDefinitions: [{ type: 'function', function: { name: 'load_source', parameters: { type: 'object', properties: { alias: { type: 'string', enum: selection ? SHOWN : OFFERED.map((o) => o.alias) } } } } }],
      },
    },
  };
}

// --- Reading the page ------------------------------------------------------------------------------------------------------

const unescape = (text: string) =>
  text.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const flat = (html: string) => unescape(html.replace(/<!-- -->/g, '').replace(/<[^>]*>/g, '\n')).split('\n').map((s) => s.trim()).filter(Boolean);

/** The section's lines of text, one per element, as a reader meets them. */
function sectionLines(pkg: Json): string[] {
  const model = whereItWentFromPackage(pkg, null);
  assert.ok(model, 'premise: the record has a "Where this question went"');
  return flat(renderToStaticMarkup(createElement(WhereItWent, { model })));
}
const RECORD_ROW = { slug: 's6-b2-selection', summary: 'A summary.', contentProfile: null, captureMethod: 'chat-flow-stream' };
function card(pkg: Json): string | undefined {
  const model = adaptRecord({ stored: pkg, resolution: null, row: RECORD_ROW, instance: null, servedStatement: null });
  return (model.disclosure?.environment ?? []).find((i: { label: string }) => i.label === 'Sources chosen by')?.value;
}
const CONSIDERED = `The model was shown ${LISTED} of the ${TOTAL} sources in the source inventory ${INVENTORY} (version ${INVENTORY_VERSION}).`;
const NOT_SHOWN = `${notShownHead(TOTAL - LISTED, TOTAL, INVENTORY, INVENTORY_VERSION)}${W.W408}.`;

// --- The records the ruling is for: each selector names itself ---------------------------------------------------------------

for (const [selector, name] of [[HAIKU, 'Claude Haiku 5.5'], [MIMO, 'MiMo-V2.6-Flash']] as const) {
  const pkg = packageOf({ rule: SELECTION_RULE, selector, answering: selector });

  test(`§4a, the record page, ${name} made the step (red): the sources line says W407 after the considered sentence`, () => {
    const lines = sectionLines(pkg);
    assert.ok(lines.some((line) => line.endsWith(`${CONSIDERED} ${W.W407}`)), `no line ends with the considered sentence and W407: ${JSON.stringify(lines.slice(0, 4))}`);
  });

  test(`§4a, the record page, ${name} made the step (red): a "Not shown" line after the groups, with W408 and the record's cap`, () => {
    const lines = sectionLines(pkg);
    const at = lines.indexOf(NOT_SHOWN);
    assert.ok(at > 0, `no "Not shown" line: ${JSON.stringify(lines.slice(0, 8))}`);
    assert.ok(at > lines.findIndex((line) => line.startsWith('Not requested: ')), 'the "Not shown" line comes after the groups');
  });

  test(`§4a, the record page, ${name} made the step (red): "Sources chosen by" reads W513 naming it, then the router and its version`, () => {
    assert.equal(card(pkg), `${W.W513(name)} ${ROUTER_ID} ${ROUTER_VERSION}`);
  });

  test(`§4a, the record page, ${name} made the step (red): W508 under the AI provider's row names it`, () => {
    const lines = sectionLines(pkg);
    const model = lines.indexOf(`The model: ${name}`);
    assert.ok(model > 0, `premise: the provider row names the answering model: ${JSON.stringify(lines)}`);
    assert.equal(lines[model + 1], W.W508(name));
  });
}

// --- The decoys ----------------------------------------------------------------------------------------------------------------

test('§4a, the decoy: the same record under directory-set shows none of the selection\'s words, and the card as before', () => {
  const pkg = packageOf({ rule: DIRECTORY_SET, selector: null, answering: HAIKU });
  const text = sectionLines(pkg).join('\n');
  for (const words of [W.W407, W.W408, W.W508('Claude Haiku 5.5'), 'Narrowed', 'narrowed']) assert.ok(!text.includes(words), `a directory-set record says "${words}"`);
  assert.equal(card(pkg), copy.SOURCE_CHOOSER_CARD.inLoop(ROUTER_ID, ROUTER_VERSION));
});

test('§4a (red): a directory-set record\'s "Not shown" line reads W416, after the groups', () => {
  const lines = sectionLines(packageOf({ rule: DIRECTORY_SET, selector: null, answering: HAIKU }));
  const at = lines.indexOf(`${notShownHead(TOTAL - OFFERED.length, TOTAL, INVENTORY, INVENTORY_VERSION)}${W.W416}`);
  assert.ok(at > lines.findIndex((line) => line.startsWith('Not requested: ')), `no W416 line after the groups: ${JSON.stringify(lines.slice(0, 8))}`);
});

test('§4a (red): a record that states the rule and holds no selection span reads W414, and no W508 row', () => {
  const pkg = packageOf({ rule: SELECTION_RULE, selector: null, answering: HAIKU });
  assert.equal(card(pkg), `${W.W414} ${ROUTER_ID} ${ROUTER_VERSION}`);
  assert.ok(!sectionLines(pkg).some((line) => line.startsWith('Narrowed the list')), 'a W508 row with no model to name');
});

// --- W416 and W417, at the line's builder ----------------------------------------------------------------------------------------

test('§4a (red): the "Not shown" line\'s builder says W416 for directory-set and W417 for reader-picked, with one stop', () => {
  const line = chooserModule.notShownLine as (c: Json, shown: number, cap?: string | null) => string | null;
  assert.equal(typeof line, 'function', 'the builder is exported');
  const considered = (rule: string) => ({ inventory: INVENTORY, version: INVENTORY_VERSION, total: TOTAL, listed: 7, rule, ruleVersion: '1' });
  assert.equal(line(considered('directory-set'), 7), `${notShownHead(93, TOTAL, INVENTORY, INVENTORY_VERSION)}${W.W416}`);
  assert.equal(line(considered('reader-picked'), 7), `${notShownHead(93, TOTAL, INVENTORY, INVENTORY_VERSION)}${W.W417}.`);
  assert.equal(line(considered('fast-model-selection'), 12, '25'), `${notShownHead(88, TOTAL, INVENTORY, INVENTORY_VERSION)}${W.W408}.`);
  assert.equal(line(considered('fast-model-selection'), 12, null), null, 'the selection\'s phrase states a cap: with none recorded, no line');
  assert.equal(line(considered('a-rule-with-no-words'), 7), null, 'a rule this site has no phrase for has no line');
});

// --- Who chose survives the "Not shown" line (S6 B3, the seat's 7870131284 item 2) -------------------------------------------
//
// From the second fix leg until leg D, a run with no selection call recorded `considered.total` as the list it was given,
// equal to `listed`, so `notShownLine` wrote no line for those `directory-set` and `reader-picked` records. Leg D (the seat's
// 7870298121) restored the file's count, so new records carry the line again; a record whose total equals what it was
// shown can still occur (an inventory every source of which was shown). Who chose must still show.
// It does, in the considered sentences, where the rule's words follow the count (`consideredSentences`). These pin that on
// the rendered page, for a record whose total equals what it was shown (the shape with no "Not shown" line) and, as the
// contrast that makes the absence mean something, the same record with a larger total, which does carry the line.

const READER_PICKED = { id: 'reader-picked', version: '1' };
/** The rule's words, byte for byte (bundle revision 5 `:106`; `chooser-reader-picked-revision-5.test.ts`). */
const RULE_WORDS = {
  'reader-picked': 'The person who asked this question picked those sources. A picked source was left out if it was turned off, or not set up on the site that ran this question.',
  'directory-set': 'Those were the sources set up on the site that ran this question, less any turned off for it.',
} as const;
const SHOWN_ALL = `The model was shown ${OFFERED.length} of the ${OFFERED.length} sources in the source inventory ${INVENTORY} (version ${INVENTORY_VERSION}).`;

for (const rule of [READER_PICKED, DIRECTORY_SET]) {
  const id = rule.id as keyof typeof RULE_WORDS;

  test(`B3 item 2 (red): a ${id} record whose total equals what it was shown says who chose, with no "Not shown" line`, () => {
    const lines = sectionLines(packageOf({ rule, selector: null, answering: HAIKU, total: OFFERED.length }));
    assert.ok(!lines.some((line) => line.startsWith('Not shown: ')), `a "Not shown" line where every source was shown: ${JSON.stringify(lines)}`);
    assert.ok(lines.some((line) => line.endsWith(`${SHOWN_ALL} ${RULE_WORDS[id]}`)), `no line says who chose after the count: ${JSON.stringify(lines.slice(0, 6))}`);
  });

  test(`B3 item 2, the contrast: the same ${id} record with a larger total keeps the rule's words and carries a "Not shown" line`, () => {
    const lines = sectionLines(packageOf({ rule, selector: null, answering: HAIKU }));
    assert.ok(lines.some((line) => line.startsWith(`Not shown: ${TOTAL - OFFERED.length} of ${TOTAL} `)), `premise: no "Not shown" line: ${JSON.stringify(lines)}`);
    assert.ok(lines.some((line) => line.endsWith(RULE_WORDS[id])), `the rule's words are gone: ${JSON.stringify(lines.slice(0, 6))}`);
  });
}
