// S6 B2-5, W6 (npstorey/civic-ai-tools#346; hub ADR-0041): what a `civicaitools-v2` record's page says about which
// sources the AI was shown, and what a run says before it is published, in the v2 bundle's words, verbatim.
//
// THE WORDS are read from the bundle itself: `src/lib/flows/fixtures/civicaitools-v2.bundle.json`, byte for byte the file
// at the hub tag `v0.1.20-typed-standards-spec`, held to the digest the installed verify-core names for
// `ai-assisted-analysis/civicaitools-v2`. Each sentence below is a template asserted to stand in its entry
// (`said`), with its `{…}` places filled by the record's facts.
//
// WHAT IS DRIVEN. `whereItWentFromPackage` rendered through `WhereItWent.tsx` to markup, and `adaptRecord`'s environment
// card, over a v2 record whose composition, trace and routing configuration are written as this site's runs write them.
// The run's own view is the same component over `chooserFromTrace`.
//
// THE SHAPES THAT CAN FAIL. Two records, one whose step Claude Haiku 5.5 made and one whose step MiMo-V2.6-Flash made, so
// a line that named a fixed model fails one of them. The listed count (12), the entries (4) and the total (100) differ,
// so a count read from the wrong number fails. The entries carry three different `listedBy` values and five different
// reasons. The decoy is the same record declaring v1: it shows none of these words.
//
// The v1 and pre-v1 pages are pinned by `src/lib/flows/source-chooser-v1-at-main.test.ts`.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as nodeModule from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PRODUCER_PROFILE_SUBTYPES } from '@typedstandards/verify-core';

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
const { chooserFromTrace, chooserCardItems } = (await import('@/lib/flows/source-chooser')) as unknown as { chooserFromTrace: (trace: unknown) => Model | null; chooserCardItems: (chooser: unknown) => Array<{ label: string; value: string }> };

const V1 = 'ai-assisted-analysis/civicaitools-v1';
const V2 = 'ai-assisted-analysis/civicaitools-v2';

// --- The bundle's sentences ------------------------------------------------------------------------------------------------

const BUNDLE_BYTES = fs.readFileSync(path.join(SRC, 'lib/flows/fixtures/civicaitools-v2.bundle.json'));
/** Each entry's words by its id: what a host says of a value, and of the value's absence. */
const BUNDLE_SENTENCES = new Map((JSON.parse(BUNDLE_BYTES.toString('utf8')) as { fields: Array<{ id: string; sentence: string; absent: string }> }).fields.map((f) => [f.id, `${f.sentence}\n${f.absent}`]));

test('the fixture is the v2 bundle the installed verify-core names, byte for byte', () => {
  const row = (PRODUCER_PROFILE_SUBTYPES as Record<string, { bundle?: { url: string; sha256: string } }>)[V2]?.bundle;
  assert.ok(row, `premise: the installed verify-core names a bundle for ${V2}`);
  assert.equal(createHash('sha256').update(BUNDLE_BYTES).digest('hex'), row!.sha256, `the installed bundle moved (${row!.url}): read its sentences again`);
});

/** A template of the bundle's, asserted to stand in `entry`'s words,its `{…}` places filled in order. */
function said(entry: string, template: string, ...values: Array<string | number>): string {
  assert.ok(BUNDLE_SENTENCES.get(entry)?.includes(template), `the bundle's ${entry} does not say: ${template}`);
  let i = 0;
  const text = template.replace(/\{[^}]*\}/g, () => String(values[i++]));
  assert.equal(i, values.length, `the template has ${i} places: ${template}`);
  return text;
}

const INVENTORY = 'civic';
const INVENTORY_VERSION = '1.0.0+0123456789ab';
const TOTAL = 100;
const LISTED = 12;

const IN_LOOP = 'The model chose which sources to load, from those this question could use.';
const HOST_INVENTORY = "{the host's name for the inventory, or its id as written}";
const shown = (listed: number) => said('composition.considered', `The model was shown {listed} of the {total} sources in the source inventory ${HOST_INVENTORY} (version {version}).`, listed, TOTAL, INVENTORY, INVENTORY_VERSION);
const FIRST_STEP = said('composition.considered', 'A first step narrowed the list before the AI began.');
const COULD_SEARCH = said('composition.considered', 'The AI could search for the other sources set up on the site that ran this question, less any turned off for it.');
/** The third group: its count, then what chose the first list, `opens` as the bundle opens it. */
function notShown(count: number, phrase: string, opens: 'Not shown to the AI:' | 'Not shown to the AI at first:' = 'Not shown to the AI:'): string {
  const whole = said('composition.routing', `Not shown to the AI: {considered.total − considered.listed} of {considered.total} sources in the source inventory ${HOST_INVENTORY} (version {version}). The first list of sources was chosen by {the rule's phrase, see composition.considered}.`, count, TOTAL, INVENTORY, INVENTORY_VERSION, phrase);
  if (opens !== 'Not shown to the AI:') assert.ok(BUNDLE_SENTENCES.get('composition.routing')!.includes(`opens '${opens}' in place of 'Not shown to the AI:'`));
  return whole.replace('Not shown to the AI:', opens);
}
const PHRASE = {
  capped: (cap: string) => said('composition.considered', 'a first step that narrowed the list to {cap} sources at most, before the AI began', cap),
  uncapped: said('composition.considered', 'a first step that narrowed the list before the AI began'),
  directorySet: said('composition.considered', 'a rule that lists every source set up on the site that ran this question, less any turned off for it'),
  readerPicked: said('composition.considered', 'the person who asked this question, who picked those sources'),
  unknown: (rule: string, version: string) => said('composition.considered', 'a rule recorded as {rule}, version {ruleVersion}, which this site cannot describe', rule, version),
};
const LISTED_BY = {
  shortlist: said('composition.sourcesOffered', 'what chose the first list, with no first step narrowing it'),
  builder: said('composition.sourcesOffered', 'a first step that narrowed the list'),
  search: said('composition.sourcesOffered', 'a search for sources that the AI asked for'),
  unknown: (value: string) => said('composition.sourcesOffered', 'something recorded as {listedBy}, which this site cannot describe', value),
};
/** One line of the second group: the source, its reason, and, where the record says, what listed it. */
function notLoaded(name: string, reason: string, phrase?: string): string {
  assert.ok(BUNDLE_SENTENCES.get('composition.sourcesOffered')!.includes("Listed by {listedBy as the host's phrase for it}."));
  return phrase === undefined ? `${name} — ${reason}` : `${name} — ${reason} Listed by ${phrase}.`;
}
/** The site's sentences for a reason (`SHOWN_ENABLED_AT_START`, `SHOWN_NOT_ENABLED_AT_START`, `CHOOSER_REASONS`), spelled out. */
const REASON = {
  on: 'Enabled when this question was sent, but not used.',
  askFirst: 'Not enabled when this question was sent.',
  declined: 'Not allowed, so it was not used for this question.',
  noAnswer: 'Not used, because the site that ran this question could not ask, or no answer arrived in time.',
  unavailable: 'Unavailable. The site that ran this question could not load it.',
};

// --- The record ----------------------------------------------------------------------------------------------------------

const ROUTER_ID = '@typedstandards/civic-typed-router';
const ROUTER_VERSION = '0.13.2';
const HAIKU = 'anthropic/claude-haiku-5.5';
const MIMO = 'xiaomi/mimo-v2.6-flash';

interface Entry { sourceId: string; alias: string; reason: string; listedBy?: string }
const entry = (sourceId: string, alias: string, reason: string, listedBy?: string): Entry => ({ sourceId, alias, reason, ...(listedBy ? { listedBy } : {}) });
const attr = (key: string, value: string | number) => ({ key, value: typeof value === 'string' ? { stringValue: value } : { intValue: String(value) } });

interface Shape {
  profile?: string;
  rule?: string;
  ruleVersion?: string;
  /** `null`: the record states nothing about what it considered. */
  listed?: number | null;
  total?: number;
  /** `null`: the record carries no routing configuration. */
  cap?: string | null;
  offersSearch?: boolean;
  /** The selection span: the model it names (`null` for none named) and its outcome (`null` for none stated); absent, no span. */
  selection?: { model: string | null; outcome: 'selected' | 'failed' | (string & {}) | null };
  offered: Entry[];
  loads?: Array<[alias: string, outcome: string]>;
  hits?: string[];
  /** The packs' calls, each through the server of the source it names. */
  packCalls?: PackCall[];
}

/** A pack's call: how it ended (`data`, a recorded failure kind, or `null` for an error flag with no kind), and through which source's server. */
interface PackCall { name: string; packId: string; ended: 'data' | (string & {}) | null; source?: string }

function runOf(shape: Shape) {
  const inventory = { id: INVENTORY, version: INVENTORY_VERSION, hash: 'e'.repeat(64) };
  const rule = shape.rule ?? 'fast-model-selection';
  const considered = shape.listed === null ? undefined : { inventory, total: shape.total ?? TOTAL, listed: shape.listed ?? LISTED, rule, ruleVersion: shape.ruleVersion ?? '1' };
  const routingConfiguration = shape.cap === null ? undefined : {
    rule: { id: rule, version: '1' }, cap: shape.cap ?? '25', search: shape.offersSearch === false ? 'none' : { method: 'bm25', version: '1' }, inventory, hash: 'f'.repeat(64),
  };
  const routing = { method: 'in-loop', version: ROUTER_VERSION };
  const components = [{ id: ROUTER_ID, version: ROUTER_VERSION }];
  const child = (name: string, attributes: ReturnType<typeof attr>[], i: number) => ({ name, spanId: `s${i}`, parentSpanId: 'r0', attributes });
  const spans: Array<[string, ReturnType<typeof attr>[]]> = [
    ...(shape.selection ? [['source_selection', [
      attr('gen_ai.system', 'openrouter'), ...(shape.selection.model === null ? [] : [attr('gen_ai.request.model', shape.selection.model)]),
      attr('selection.from', TOTAL), attr('selection.cap', 25), ...(shape.selection.outcome === null ? [] : [attr('selection.outcome', shape.selection.outcome)]),
    ]] as [string, ReturnType<typeof attr>[]]] : []),
    ['llm_inference', [attr('gen_ai.request.model', HAIKU), attr('gen_ai.system', 'openrouter')]],
    ...(shape.hits ? [['mcp_tool_call', [attr('tool.name', 'find_source'), attr('tool.operation_type', 'find_source'), attr('tool.search_outcome', 'searched'), attr('tool.search_query', 'contracts'), attr('tool.search_hits', JSON.stringify(shape.hits))]] as [string, ReturnType<typeof attr>[]]] : []),
    ...(shape.loads ?? [['socrata', 'loaded']]).map(([alias, outcome]): [string, ReturnType<typeof attr>[]] => ['mcp_tool_call', [attr('tool.name', 'load_source'), attr('tool.operation_type', 'load_source'), attr('tool.arguments', JSON.stringify({ alias })), attr('tool.load_outcome', outcome)]]),
    ['mcp_tool_call', [attr('tool.name', 'socrata__get_data'), attr('tool.operation_type', 'query'), attr('mcp.source', 'socrata')]],
    ...(shape.packCalls ?? []).map((c): [string, ReturnType<typeof attr>[]] => ['mcp_tool_call', [
      attr('tool.name', c.name), attr('tool.operation_type', 'query'), attr('mcp.source', c.source ?? 'socrata'), attr('mcp.alias', c.source ?? 'socrata'), attr('mcp.pack_id', c.packId),
      ...(c.ended === 'data' ? [attr('tool.response_rows', 1)] : [{ key: 'error', value: { boolValue: true } } as unknown as ReturnType<typeof attr>, ...(c.ended === null ? [] : [attr('error.kind', c.ended)])]),
    ]]),
  ];
  const root = { name: 'analysis', spanId: 'r0', attributes: [
    attr('analysis.routing', JSON.stringify(routing)), attr('analysis.sources_offered', JSON.stringify(shape.offered)), attr('analysis.components', JSON.stringify(components)),
    ...(considered ? [attr('analysis.considered', JSON.stringify(considered))] : []),
    ...(routingConfiguration ? [attr('analysis.routing_configuration', JSON.stringify(routingConfiguration))] : []),
  ] };
  const trace = { resourceSpans: [{ scopeSpans: [{ spans: [root, ...spans.map(([name, attributes], i) => child(name, attributes, i))] }] }] };
  const pkg: Json = {
    version: '0.1', producerProfile: shape.profile ?? V2, prompt: { text: 'How many?', hash: 'h'.repeat(64) }, output: 'An answer.', queries: [], dataSources: [],
    cost: { model: HAIKU, promptTokens: 4000, completionTokens: 600, totalTokens: 4600, durationMs: 1000 },
    metadata: { captureMethod: 'chat-flow-stream' }, trace,
    extensions: { 'org.civicaitools.composition': {
      assertedDate: '2026-12-23', sourcesOffered: shape.offered, components, routing, definitionHash: 'd'.repeat(64),
      ...(considered ? { considered } : {}), ...(routingConfiguration ? { routingConfiguration } : {}),
    } },
  };
  return { pkg, trace };
}

/** A narrowed run's list: three kept by the step, one of them loaded, and one a search returned. */
const NARROWED: Entry[] = [
  entry('socrata', 'socrata', 'selected', 'builder'),
  entry('data-commons', 'data_commons', 'not-consented', 'builder'),
  entry('nyc-charter', 'nyc_charter', 'selected', 'builder'),
  entry('nyc-checkbook', 'nyc_checkbook', 'not-consented', 'search'),
];
const WHOLE: Entry[] = NARROWED.map((e) => ({ ...e, listedBy: 'shortlist' }));

// --- Reading the page ------------------------------------------------------------------------------------------------------

const unescape = (text: string) =>
  text.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const flat = (html: string) => unescape(html.replace(/<!-- -->/g, '').replace(/<[^>]*>/g, '\n')).split('\n').map((s) => s.trim()).filter(Boolean);
const lines = (model: Model) => flat(renderToStaticMarkup(createElement(WhereItWent, { model })));

/** The section's lines of text, one per element, as a reader of the record meets them. */
function page(shape: Shape): string[] {
  const model = whereItWentFromPackage(runOf(shape).pkg, null);
  assert.ok(model, 'premise: the record has a "Where this question went"');
  return lines(model);
}
/** The same section on the run's own page, before it is published: the chooser read from the trace. */
function runPage(shape: Shape): string[] {
  const { pkg, trace } = runOf(shape);
  return lines({ ...whereItWentFromPackage(pkg, null)!, chooser: chooserFromTrace(trace) });
}
const RECORD_ROW = { slug: 's6-b2-selection', summary: 'A summary.', contentProfile: null, captureMethod: 'chat-flow-stream' };
const CARD = 'Sources chosen by';
function card(shape: Shape): string | undefined {
  const model = adaptRecord({ stored: runOf(shape).pkg, resolution: null, row: RECORD_ROW, instance: null, servedStatement: null });
  return (model.disclosure?.environment ?? []).find((i: { label: string }) => i.label === CARD)?.value;
}
/** The lines after `head`, `n` of them. */
function after(all: string[], head: string, n: number): string[] {
  const at = all.indexOf(head);
  assert.ok(at >= 0, `no line reads "${head}": ${JSON.stringify(all.slice(0, 12))}`);
  return all.slice(at + 1, at + 1 + n);
}
const has = (all: string[], line: string) => assert.ok(all.includes(line), `no line reads "${line}": ${JSON.stringify(all.slice(0, 12))}`);
const SECOND = 'Shown to the AI, not loaded:';
test('the second group\'s head is the bundle\'s', () => {
  said('composition.routing', "Shown to the AI, not loaded: {source} — {its last load's reason, or with no load its reason from composition.sourcesOffered}", 'a', 'b');
});

// --- A list a first step narrowed --------------------------------------------------------------------------------------------

for (const [model, name] of [[HAIKU, 'Claude Haiku 5.5'], [MIMO, 'MiMo-V2.6-Flash']] as const) {
  const shape: Shape = { offered: NARROWED, selection: { model, outcome: 'selected' } };

  test(`a list ${name} narrowed: the first line states the count, the step, and the search the AI was offered`, () => {
    has(page(shape), `${IN_LOOP} ${shown(LISTED)} ${FIRST_STEP} ${COULD_SEARCH}`);
  });

  test(`a list ${name} narrowed: "Sources chosen by" and the AI provider's row name it`, () => {
    assert.equal(card(shape), `the AI, ${said('trace.selectionSpan.requestModel', 'from a source list that {model} narrowed, given by {router component id} {version}', name, ROUTER_ID, ROUTER_VERSION)}`);
    has(page(shape), said('trace.selectionSpan.requestModel', 'Narrowed the list of sources shown to the AI: {model}', name));
  });
}

test('a model this site has no name for is given by its id as written', () => {
  const shape: Shape = { offered: NARROWED, selection: { model: 'example/unlisted-model', outcome: 'selected' } };
  assert.ok(card(shape)?.startsWith('the AI, from a source list that example/unlisted-model narrowed, given by '), card(shape));
  has(page(shape), 'Narrowed the list of sources shown to the AI: example/unlisted-model');
});

test('the third group: the count from considered, then what chose the first list, the cap in it', () => {
  has(page({ offered: NARROWED, selection: { model: HAIKU, outcome: 'selected' } }), notShown(TOTAL - LISTED, PHRASE.capped('25')));
});

test('a cap of 1 reads "1 source at most"; no cap, and no routing configuration, leave the cap out', () => {
  assert.ok(BUNDLE_SENTENCES.get('composition.considered')!.includes("('1 source at most' for a cap of 1)"));
  has(page({ offered: NARROWED, cap: '1' }), notShown(TOTAL - LISTED, PHRASE.capped('1').replace('1 sources', '1 source')));
  has(page({ offered: NARROWED, cap: 'none' }), notShown(TOTAL - LISTED, PHRASE.uncapped));
  has(page({ offered: NARROWED, cap: null }), notShown(TOTAL - LISTED, PHRASE.uncapped));
});

test('the sentence on searching is given only where the routing configuration states a search', () => {
  for (const shape of [{ offered: NARROWED, offersSearch: false }, { offered: NARROWED, cap: null }]) {
    has(page(shape), `${IN_LOOP} ${shown(LISTED)} ${FIRST_STEP}`);
  }
});

test('a record that names no model for the step says so, and its provider row has no line for one', () => {
  const words = `the AI, ${said('trace.selectionSpan.requestModel', "from a source list given by {router component id} {version} that a first step narrowed; the record does not name the model that made that step", ROUTER_ID, ROUTER_VERSION)}`;
  for (const shape of [{ offered: NARROWED }, { offered: NARROWED, selection: { model: null, outcome: 'selected' } }] as Shape[]) {
    assert.equal(card(shape), words);
    assert.ok(!page(shape).some((line) => line.startsWith('Narrowed the list')), 'a provider line with no model to name');
  }
});

// S7 W0 (npstorey/civic-ai-tools#371). A step that failed runs under `directory-set`, whose words the card and the first
// line keep; the AI provider's row says the step was tried, and by which model.
const FAILED = (model: string | null): Shape => ({ rule: 'directory-set', cap: 'none', offered: WHOLE, selection: { model, outcome: 'failed' } });
/** Any line of the section on a first step, `listedBy`'s own phrase aside. */
const stepLines = (all: string[]) => all.filter((line) => /[Nn]arrowed the list|[Tt]ried to narrow|first step narrowed/.test(line.replace(LISTED_BY.shortlist, '')));

test('a step that failed: the AI provider\'s row says it was tried and did not narrow the list, naming the model', () => {
  for (const [model, name] of [[HAIKU, 'Claude Haiku 5.5'], [MIMO, 'MiMo-V2.6-Flash'], ['example/unlisted-model', 'example/unlisted-model']] as const) {
    assert.deepEqual(stepLines(page(FAILED(model))), [said('trace.selectionSpan.requestModel', 'Tried to narrow the list of sources shown to the AI, and did not: {model}', name)]);
  }
});

test('a step that failed and whose span names no model: the row says the record does not name it', () => {
  assert.deepEqual(stepLines(page(FAILED(null))), [said('trace.selectionSpan.requestModel', 'Tried to narrow the list of sources shown to the AI, and did not; the record does not name the model')]);
});

test('a step that failed: "Sources chosen by" and the first line keep the words of the rule that chose the list', () => {
  for (const model of [HAIKU, null]) {
    assert.equal(card(FAILED(model)), `the AI, ${said('composition.routing', 'from a source list given by {router component id} {version}', ROUTER_ID, ROUTER_VERSION)}`);
    has(page(FAILED(model)), `${IN_LOOP} ${shown(LISTED)} ${said('composition.considered', 'Those were the sources set up on the site that ran this question, less any turned off for it.')}`);
  }
});

test('a step whose span states no outcome, or one the guidance does not define: neither sentence', () => {
  assert.ok(BUNDLE_SENTENCES.get('trace.selectionSpan.requestModel')!.includes('(selection.outcome is failed)'), 'the guidance gives the sentences for `failed`');
  for (const outcome of [null, 'timed-out']) {
    for (const model of [HAIKU, null]) assert.deepEqual(stepLines(page({ ...FAILED(model), selection: { model, outcome } })), [], `${outcome}, ${model}`);
  }
});

// --- The second group ------------------------------------------------------------------------------------------------------

test('each source shown and not loaded has its reason and what listed it, one line each; the loaded one is not among them', () => {
  const all = page({ offered: NARROWED, selection: { model: HAIKU, outcome: 'selected' }, hits: ['nyc-checkbook'] });
  has(all, 'Loaded: Socrata.');
  assert.deepEqual(after(all, SECOND, 4), [
    notLoaded('Data Commons', REASON.askFirst, LISTED_BY.builder),
    notLoaded('NYC Charter, Laws and Rules',REASON.on, LISTED_BY.builder),
    notLoaded('NYC Checkbook', REASON.askFirst, LISTED_BY.search),
    notShown(TOTAL - LISTED, PHRASE.capped('25'), 'Not shown to the AI at first:'),
  ]);
});

test('a source with a load reads that load\'s reason, not its stated one', () => {
  const loads: Shape['loads'] = [['socrata', 'loaded'], ['data_commons', 'declined'], ['nyc_charter', 'unavailable'], ['nyc_checkbook', 'no-answer']];
  assert.deepEqual(after(page({ rule: 'directory-set', cap: 'none', offered: WHOLE, loads }), SECOND, 3), [
    notLoaded('Data Commons', REASON.declined, LISTED_BY.shortlist),
    notLoaded('NYC Charter, Laws and Rules',REASON.unavailable, LISTED_BY.shortlist),
    notLoaded('NYC Checkbook', REASON.noAnswer, LISTED_BY.shortlist),
  ]);
});

test('a listedBy this site has no phrase for is given as written; an entry with none gives its reason alone', () => {
  const offered = [NARROWED[0], entry('nyc-charter', 'nyc_charter', 'selected', 'a-later-step'), entry('nyc-checkbook', 'nyc_checkbook', 'selected')];
  assert.deepEqual(after(page({ offered }), SECOND, 2), [
    notLoaded('NYC Charter, Laws and Rules',REASON.on, LISTED_BY.unknown('a-later-step')),
    notLoaded('NYC Checkbook', REASON.on),
  ]);
});

test('an empty group says none', () => {
  assert.ok(BUNDLE_SENTENCES.get('composition.routing')!.includes("An empty first or second group says 'none'."));
  const all = page({ offered: [NARROWED[0]] });
  has(all, `${SECOND} none.`);
  has(page({ offered: NARROWED, loads: [] }), 'Loaded: none.');
});

// --- The third group, and the other rules ------------------------------------------------------------------------------------

test('directory-set, reader-picked, and a rule or version this site cannot describe: the rule\'s words and its phrase', () => {
  const rows: Array<[Shape, string, string]> = [
    [{ rule: 'directory-set', offered: WHOLE }, said('composition.considered', 'Those were the sources set up on the site that ran this question, less any turned off for it.'), PHRASE.directorySet],
    [{ rule: 'reader-picked', offered: WHOLE }, said('composition.considered', 'The person who asked this question picked those sources. A picked source was left out if it was turned off, or not set up on the site that ran this question.'), PHRASE.readerPicked],
    ...([['nearest-sources', '3'], ['directory-set', '2'], ['fast-model-selection', '2']] as const).map(([rule, version]): [Shape, string, string] => [
      { rule, ruleVersion: version, offered: WHOLE },
      said('composition.considered', 'They were chosen by a rule recorded as {rule}, version {ruleVersion}, which this site cannot describe.', rule, version),
      PHRASE.unknown(rule, version),
    ]),
  ];
  for (const [shape, words, phrase] of rows) {
    const all = page({ cap: 'none', ...shape });
    has(all, `${IN_LOOP} ${shown(LISTED)} ${words}`);
    has(all, notShown(TOTAL - LISTED, phrase));
  }
});

test('after a search that returned a source, the counts are of the first list, and say so', () => {
  const all = page({ offered: NARROWED, hits: ['nyc-checkbook'] });
  assert.ok(BUNDLE_SENTENCES.get('composition.considered')!.includes("the first sentence says 'was first shown' in place of 'was shown'"));
  has(all, `${IN_LOOP} ${shown(LISTED).replace('was shown', 'was first shown')} ${FIRST_STEP} ${COULD_SEARCH}`);
  has(all, notShown(TOTAL - LISTED, PHRASE.capped('25'), 'Not shown to the AI at first:'));
  has(page({ offered: NARROWED, hits: [] }), notShown(TOTAL - LISTED, PHRASE.capped('25')));
});

test('a count of 0 says none, and still says what chose the first list', () => {
  const none = said('composition.routing', 'Not shown to the AI: none.');
  has(page({ rule: 'directory-set', cap: 'none', offered: WHOLE, listed: TOTAL }), `${none} The first list of sources was chosen by ${PHRASE.directorySet}.`);
});

test('a record that states nothing it considered says the count is not recorded, with no second sentence', () => {
  const all = page({ offered: WHOLE, listed: null });
  has(all, IN_LOOP);
  has(all, said('composition.routing', 'Not shown to the AI: not recorded'));
  assert.ok(!all.some((line) => line.includes('The first list of sources')));
});

// --- The run's own view, and the decoy ------------------------------------------------------------------------------------------

test('a run reads the same words before it is published as its record does after', () => {
  const shapes: Shape[] = [
    { offered: NARROWED, selection: { model: MIMO, outcome: 'selected' }, hits: ['nyc-checkbook'], loads: [['socrata', 'loaded'], ['data_commons', 'declined']] },
    { rule: 'directory-set', cap: 'none', offered: WHOLE },
    FAILED(HAIKU),
    FAILED(null),
    { rule: 'reader-picked', cap: 'none', offered: WHOLE },
  ];
  for (const shape of shapes) {
    assert.ok(runPage(shape).some((line) => line.startsWith('Not shown to the AI')), JSON.stringify(runPage(shape).slice(0, 8)));
    assert.deepEqual(runPage(shape), page(shape));
    assert.equal(chooserCardItems(chooserFromTrace(runOf(shape).trace)!).find((item) => item.label === CARD)?.value, card(shape));
  }
});

// S6 B3, W4: a source enabled at the start and not used. The words speak of the start, since the record does not say
// what came after; the sentence they replace is v1's "Where this question went" reason, and stays there.
test('a source enabled at the start and not used: the start\'s state, on the record\'s page and in the run\'s own view, with either reason that says enabled', () => {
  for (const reason of ['selected', 'configured']) {
    const shape: Shape = { rule: 'directory-set', cap: 'none', offered: [WHOLE[0], entry('nyc-charter', 'nyc_charter', reason, 'shortlist')] };
    for (const all of [page(shape), runPage(shape)]) {
      assert.deepEqual(after(all, SECOND, 1), ['NYC Charter, Laws and Rules — Enabled when this question was sent, but not used. Listed by what chose the first list, with no first step narrowing it.']);
      assert.ok(!all.some((line) => line.includes('Enabled, not used for this question.')));
    }
  }
});

// Website #894 (S6 B4): a source enabled at the start and never loaded can still have been reached, as the server a loaded
// pack's requests go through. Its line says so where the record proves it, claims no contact and no absence of one where a
// call may or may not have been sent, or its pack is not loaded, and keeps today's words where none was sent. Data Commons, enabled too, is the
// source no pack used: it keeps today's words in every row. The run's own Socrata call that `runOf` writes names no pack
// and counts for nothing here.
const USED_BY_ONE = 'Enabled when this question was sent. Not loaded, but requests to a loaded source went through its server.';
const USED_BY_SEVERAL = 'Enabled when this question was sent. Not loaded, but requests to loaded sources went through its server.';
const NOT_LOADED = 'Enabled when this question was sent, but not loaded.';
const cityRecord = (ended: PackCall['ended'], more: Partial<PackCall> = {}): PackCall => ({ name: 'nyc_record__get_data', packId: 'nyc-record@https://data.cityofnewyork.us/d/dg92-zbpx', ended, ...more });
const healthData = (ended: PackCall['ended'], more: Partial<PackCall> = {}): PackCall => ({ name: 'healthdata_gov__get_data', packId: 'healthdata-gov@https://healthdata.gov', ended, ...more });

/** Socrata and Data Commons shown and not loaded, two packs loaded, and `packCalls`; Socrata's and Data Commons' lines, in each view. */
function baseLines(packCalls: PackCall[], more: { reason?: string; loads?: Shape['loads'] } = {}): string[][] {
  const reason = more.reason ?? 'selected';
  const shape: Shape = {
    rule: 'directory-set', cap: 'none',
    offered: [entry('socrata', 'socrata', reason, 'shortlist'), entry('data-commons', 'data_commons', reason, 'shortlist'), entry('nyc-record', 'nyc_record', 'selected', 'shortlist'), entry('healthdata-gov', 'healthdata_gov', 'selected', 'shortlist')],
    loads: more.loads ?? [['nyc_record', 'loaded'], ['healthdata_gov', 'loaded']], packCalls,
  };
  return [page(shape), runPage(shape)].map((all) => after(all, SECOND, 2));
}
const bothViews = (socrata: string, dataCommons: string = REASON.on) => {
  const rows = [notLoaded('Socrata', socrata, LISTED_BY.shortlist), notLoaded('Data Commons', dataCommons, LISTED_BY.shortlist)];
  return [rows, rows];
};

test('the base of a loaded pack whose call returned data: its server was used, on the page and in the run\'s own view, with either reason that says enabled', () => {
  for (const reason of ['selected', 'configured']) assert.deepEqual(baseLines([cityRecord('data')], { reason }), bothViews(USED_BY_ONE));
  assert.deepEqual(baseLines([cityRecord('data'), cityRecord('data'), cityRecord('timeout')]), bothViews(USED_BY_ONE), 'two answered calls of one pack are not two packs');
});

test('the same, for a pack\'s tool called by its bare name: the pack is read from its id', () => {
  assert.deepEqual(baseLines([cityRecord('data', { name: 'get_data' })]), bothViews(USED_BY_ONE));
});

test('the base of two loaded packs whose calls returned data: the plural; a second pack counts only by a call that returned data', () => {
  assert.deepEqual(baseLines([cityRecord('data'), healthData('data')]), bothViews(USED_BY_SEVERAL));
  for (const ended of ['timeout', 'unknown', 'unavailable', 'refused_before_send', null]) assert.deepEqual(baseLines([cityRecord('data'), healthData(ended)]), bothViews(USED_BY_ONE), String(ended));
});

for (const ended of ['timeout', 'unknown', 'unavailable', 'a_later_kind', null]) {
  test(`no call returned data and one is recorded ${ended ?? 'failed with no kind'}: enabled, but not loaded, and no claim of contact`, () => {
    assert.deepEqual(baseLines([cityRecord(ended)]), bothViews(NOT_LOADED));
    assert.deepEqual(baseLines([healthData('base_changed'), cityRecord(ended), cityRecord('refused_before_send')]), bothViews(NOT_LOADED), 'beside calls that were not sent');
  });
}

test('no pack call, or only calls that were not sent: today\'s words', () => {
  assert.deepEqual(baseLines([]), bothViews(REASON.on));
  for (const ended of ['not_configured', 'not_offered', 'base_changed', 'refused_before_send']) assert.deepEqual(baseLines([cityRecord(ended)]), bothViews(REASON.on), ended);
});

test('a call counts for the source its span names and no other', () => {
  assert.deepEqual(baseLines([cityRecord('data', { source: 'data-commons' })]), bothViews(REASON.on, USED_BY_ONE), 'the source the call went through is read from its span');
  assert.deepEqual(baseLines([cityRecord('data'), healthData('timeout', { source: 'data-commons' })]), bothViews(USED_BY_ONE, NOT_LOADED));
});

// A pack's last load can end declined after the pack answered (its group turned off, then `load_source` again). Its call
// still went through the base's server, so "not used" would be false, and no loaded source made it.
test('a pack that is not loaded at the end never gives "requests to a loaded source": its sent call leaves the base enabled, but not loaded', () => {
  const loads: Shape['loads'] = [['nyc_record', 'loaded'], ['healthdata_gov', 'loaded'], ['nyc_record', 'declined']];
  for (const ended of ['data', 'timeout', 'unknown'] as const) assert.deepEqual(baseLines([cityRecord(ended)], { loads }), bothViews(NOT_LOADED), ended);
  assert.deepEqual(baseLines([cityRecord('data'), healthData('data')], { loads }), bothViews(USED_BY_ONE), 'two packs answered and one is loaded: the singular');
  assert.deepEqual(baseLines([cityRecord('data'), healthData('timeout')], { loads }), bothViews(NOT_LOADED), 'the one that answered is not the one that is loaded');
  for (const ended of ['not_offered', 'refused_before_send']) assert.deepEqual(baseLines([cityRecord(ended)], { loads }), bothViews(REASON.on), `${ended}: not sent`);
});

test('a sent call whose pack id names no source of the list: enabled, but not loaded', () => {
  const other = (ended: PackCall['ended']): PackCall => ({ name: 'other_pack__get_data', packId: 'other-pack@https://data.example.org', ended });
  assert.deepEqual(baseLines([other('data')]), bothViews(NOT_LOADED));
  assert.deepEqual(baseLines([other('data'), cityRecord('data')]), bothViews(USED_BY_ONE), 'beside a loaded pack\'s answered call');
  assert.deepEqual(baseLines([other('refused_before_send')]), bothViews(REASON.on), 'not sent');
});

test('a base with a load of its own, or not enabled at the start, keeps its own reason', () => {
  assert.deepEqual(baseLines([cityRecord('data')], { loads: [['socrata', 'declined'], ['nyc_record', 'loaded']] }), bothViews(REASON.declined));
  assert.deepEqual(baseLines([cityRecord('data')], { reason: 'not-consented' }), bothViews(REASON.askFirst, REASON.askFirst));
});

test('the decoy: the same records declaring v1 say none of it', () => {
  for (const shape of [{ offered: NARROWED, selection: { model: HAIKU, outcome: 'selected' } }, { rule: 'directory-set', cap: 'none', offered: WHOLE }, FAILED(HAIKU)] as Shape[]) {
    const all = page({ ...shape, profile: V1 }).join('\n');
    for (const words of ['Shown to the AI', 'Not shown', 'Listed by', 'arrowed the list', 'ried to narrow', 'cannot describe', 'The first list']) assert.ok(!all.includes(words), `a v1 record says "${words}"`);
    assert.ok(all.includes('Not requested: '), 'a v1 record keeps its third group');
    assert.equal(card({ ...shape, profile: V1 }), `the AI, from a source list given by ${ROUTER_ID} ${ROUTER_VERSION}`);
  }
});

// --- Who chose survives a count of 0 (S6 B3, the seat's 7870131284 item 2, over a v2 record) ----------------------------------
//
// A record whose total equals what it was shown can occur (an inventory every source of which was shown). Who chose must
// still show, in the considered sentences, where the rule's words follow the count, and after "none." The contrast is the
// same record with fewer listed, which carries the count.

for (const [rule, words, phrase] of [
  ['reader-picked', 'The person who asked this question picked those sources. A picked source was left out if it was turned off, or not set up on the site that ran this question.', PHRASE.readerPicked],
  ['directory-set', 'Those were the sources set up on the site that ran this question, less any turned off for it.', PHRASE.directorySet],
] as const) {
  test(`B3 item 2: a ${rule} record whose total equals what it was shown says who chose, with no count not shown`, () => {
    const all = page({ rule, cap: 'none', offered: WHOLE, listed: TOTAL });
    has(all, `${IN_LOOP} ${shown(TOTAL)} ${words}`);
    has(all, `Not shown to the AI: none. The first list of sources was chosen by ${phrase}.`);
  });

  test(`B3 item 2, the contrast: the same ${rule} record with fewer listed keeps the rule's words and carries the count`, () => {
    const all = page({ rule, cap: 'none', offered: WHOLE });
    has(all, `${IN_LOOP} ${shown(LISTED)} ${words}`);
    has(all, notShown(TOTAL - LISTED, phrase));
  });
}
