// S6 B2, contract r2 §4a (npstorey/civic-ai-tools#346; the seat's 7847049135, Q2 = A): a running answer whose list a
// first step narrowed shows that step as its first row, in B0b's ruled words (card 4 = B, card 5 = B): W405 while it is
// open; closed, W507 naming the model that made the step, or W406 where the event names none.
//
// WHAT IS DRIVEN. The listing the run routes take (`inLoopListing`, with a stubbed selector: no model is called), the
// progress event a streaming route writes from it (`selectionProgressEvent`), the step log's fold
// (`applyProgressEvent`), and `ProgressLog` rendered to markup, as the answer view renders a running answer's steps.
//
// THE SHAPES THAT CAN FAIL. Two runs, one on Claude Haiku 5.5 and one on MiMo-V2.6-Flash, each selecting for itself
// (B0a = C), so a row that named a fixed model fails one of them. The directory holds 30 sources and the selection lists
// 12. The total is the 30 the selection was given (S6 B3 second fix leg), which is neither the listed 12, the admitted
// 100 nor the file's 101, so a count read from the wrong number fails. The decoy: a run on a model the map
// does not name has no listing to report and no row (S6 B3: before GR2-2 the decoy was Claude Sonnet 5.5).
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
      if (found === null) throw new Error(`selection step row test hook: cannot resolve ${specifier}`);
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

type Loose = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const selection = (await import('@/lib/mcp/source-selection')) as unknown as Loose;
const streaming = (await import('@/lib/streaming')) as unknown as Loose;
const steps = (await import('@/lib/answer-view/steps')) as unknown as Loose;
const { loadedInventory } = (await import('@/lib/mcp/inventory')) as unknown as Loose;
const { _resetModelCatalogForTests } = (await import('@/lib/model-resolver')) as unknown as Loose;
const { default: ProgressLog } = (await import('@/components/ProgressLog')) as unknown as { default: ComponentType<Loose> };

// --- The ruled words, byte for byte (B0b `words/words.md`, card 4 = B, card 5 = B) -----------------------------------------

const W405 = 'Narrowing the list of sources for this question';
const W406 = (listed: number, total: number) => `Narrowed the list to ${listed} of the ${total} sources this question could use. The AI can search for the others.`;
const W507 = (name: string, listed: number, total: number) =>
  `${name} narrowed the list to ${listed} of the ${total} sources this question could use, in a step before the AI answers. The AI can search for the others.`;

// --- The run -------------------------------------------------------------------------------------------------------------

const LISTED = 12;
const DIRECTORY = Array.from({ length: 30 }, (_, i) => ({ sourceId: `source-${i}`, alias: `source_${i}`, state: 'on' }));
/** STUB (named): a selector that names twelve sources and reports usage; no model is called. */
const stubSelector = async ({ directory }: { directory: Array<{ alias: string }> }) => ({
  aliases: directory.slice(0, LISTED).map((entry) => entry.alias),
  usage: { prompt_tokens: 15000, completion_tokens: 200 },
});

const unescape = (text: string) =>
  text.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const flat = (html: string) => unescape(html.replace(/<!-- -->/g, '').replace(/<[^>]*>/g, '\n')).split('\n').map((s) => s.trim()).filter(Boolean);

/** The running answer's rows, as `ProgressLog` renders the log's standalone entries while the run is under way. */
function rows(progressLog: unknown[]): string[] {
  return flat(renderToStaticMarkup(createElement(ProgressLog, { groups: [], standaloneEntries: progressLog, variant: 'with-mcp', isActive: true, isComplete: false })));
}

async function listingFor(declared: string) {
  return selection.inLoopListing({ picked: false, model: { declared, endpointModel: `fixture-${declared}` }, question: 'How many permits?', directory: DIRECTORY, selector: stubSelector });
}

// S6 B3 fix leg (the seat's ruling 7868946812, item 1) pinned the admitted count, 99. The second fix leg (the seat's
// 7869439142, item 1): the row counts the candidate list the selection call was given, here the 30 of `DIRECTORY`.
const TOTAL: number = DIRECTORY.length;

test('premise: the candidates\' count is the directory\'s length, and neither the file\'s count, the admitted count nor the listed count', () => {
  const loaded = loadedInventory();
  assert.equal(loaded.total, 101, 'premise: the file holds 101 entries');
  assert.equal(loaded.held.length, 1, 'premise: the loader holds one');
  assert.equal(loaded.admitted.length, 100, 'premise: the app admits 100');
  assert.equal(TOTAL, 30);
  assert.notEqual(TOTAL, loaded.total, 'premise: a total read from the file fails');
  assert.notEqual(TOTAL, loaded.admitted.length, 'premise: a total read from the admitted count fails');
  assert.notEqual(TOTAL, LISTED, 'premise: a total read from the listed count fails');
});

for (const [declared, name] of [['anthropic/claude-haiku-5.5', 'Claude Haiku 5.5'], ['xiaomi/mimo-v2.6-flash', 'MiMo-V2.6-Flash']] as const) {
  test(`§4a, the step row (red): a run on ${name} shows W507 naming it, as its first row, closed`, async () => {
    const listing = await listingFor(declared);
    assert.equal(typeof streaming.selectionProgressEvent, 'function', 'streaming.ts exports the event builder');
    const event = streaming.selectionProgressEvent(listing.narrowed);
    assert.equal(event.phase, 'source_selection');
    const log = steps.applyProgressEvent({ progressLog: [], progressGroups: [] }, event, 0);
    const [first] = rows(log.progressLog);
    assert.equal(first, W507(name, LISTED, TOTAL));
    assert.equal(log.progressLog[0].isComplete, true, 'the row is closed');
  });
}

test('§4a, the step row (red): open, the row reads W405', () => {
  assert.equal(rows([{ message: 'anything', timestamp: 0, phase: 'source_selection', isComplete: false }])[0], W405);
});

test('§4a, the step row (red): a step whose model is not named reads W406', () => {
  assert.equal(typeof streaming.formatSelectionStep, 'function', 'streaming.ts exports the row builder');
  assert.equal(streaming.formatSelectionStep({ listed: LISTED, total: TOTAL }), W406(LISTED, TOTAL));
});

// S6 B3 (GR2-2): Claude Sonnet 5.5 and Claude Opus 5.5 are selected by Claude Haiku 5.5, so their row names Claude Haiku
// 5.5 as the model that made the step. The decoy moves to a model the map does not name.
for (const declared of ['anthropic/claude-sonnet-5.5', 'anthropic/claude-opus-5.5']) {
  test(`§4a and B3-4, the step row: a run on ${declared} shows W507 naming Claude Haiku 5.5, the model that made the step`, async () => {
    const listing = await listingFor(declared);
    const log = steps.applyProgressEvent({ progressLog: [], progressGroups: [] }, streaming.selectionProgressEvent(listing.narrowed), 0);
    assert.equal(rows(log.progressLog)[0], W507('Claude Haiku 5.5', LISTED, TOTAL));
  });
}

test('§4a, the decoy: a run on a model the map does not name has nothing to report', async () => {
  const listing = await listingFor('example/unlisted-model');
  assert.equal(listing.narrowed, undefined);
  assert.equal(listing.rule.id, 'directory-set');
});

// S7 W0 (npstorey/civic-ai-tools#371): a step that ran and did not narrow the list has a row too, in the published
// guidance's words (`civicaitools-v2`, `trace.selectionSpan.requestModel`), read here from the bundle.
const GUIDANCE = (JSON.parse(fs.readFileSync(path.join(SRC, 'lib/flows/fixtures/civicaitools-v2.bundle.json'), 'utf8')) as { fields: Array<{ id: string; sentence: string }> })
  .fields.find((f) => f.id === 'trace.selectionSpan.requestModel')?.sentence ?? '';
const TRIED = 'Tried to narrow the list of sources shown to the AI, and did not: {model}';
/** STUBS (named): a request the provider refused, and an answer that names no source of the list. */
const NOT_NARROWED: Array<[why: string, selector: () => Promise<{ aliases: string[] }>]> = [
  ['a failed request', async () => { throw new Error('fixture: refused'); }],
  ['an answer that names no source', async () => ({ aliases: ['not_a_source_anywhere'] })],
];
for (const [declared, name] of [['anthropic/claude-sonnet-5.5', 'Claude Haiku 5.5'], ['xiaomi/mimo-v2.6-flash', 'MiMo-V2.6-Flash']] as const) {
  for (const [why, selector] of NOT_NARROWED) {
    test(`the step row: ${declared}, ${why}: the row says ${name} tried to narrow the list and did not, closed`, async () => {
      assert.ok(GUIDANCE.includes(`'${TRIED}'`), 'the bundle says it');
      const listing = await selection.inLoopListing({ picked: false, model: { declared, endpointModel: `fixture-${declared}` }, question: 'How many permits?', directory: DIRECTORY, selector });
      assert.equal(listing.narrowed, undefined, 'nothing was narrowed');
      assert.equal(listing.rule.id, 'directory-set');
      assert.ok(listing.notNarrowed, 'the listing reports the step');
      const log = steps.applyProgressEvent({ progressLog: [], progressGroups: [] }, streaming.selectionProgressEvent(listing.notNarrowed), 0);
      assert.deepEqual(rows(log.progressLog), [TRIED.replace('{model}', name)]);
      assert.equal(log.progressLog[0].isComplete, true, 'the row is closed');
    });
  }
}

test('no step, nothing to report: a reader\'s picks, 25 sources, a model the map does not name, and a selector this instance does not serve', async () => {
  const SONNET = 'anthropic/claude-sonnet-5.5';
  const run = (over: Loose) => selection.inLoopListing({
    picked: false, model: { declared: SONNET, endpointModel: 'fixture-sonnet' }, question: 'How many permits?', directory: DIRECTORY,
    selector: async () => { assert.fail('a selection was asked for'); }, ...over,
  });
  const nothing = (listing: Loose, why: string) => assert.deepEqual([listing.narrowed, listing.notNarrowed], [undefined, undefined], why);
  nothing(await run({ picked: true }), 'picks');
  nothing(await run({ directory: DIRECTORY.slice(0, 25) }), '25 sources');
  nothing(await run({ model: { declared: 'example/unlisted-model', endpointModel: 'fixture-unlisted' } }), 'an unlisted model');
  const before = process.env.MODEL_CATALOG;
  process.env.MODEL_CATALOG = JSON.stringify([{ id: SONNET, name: 'Fixture', provider: 'Example Provider', supports_tools: true, endpointModel: 'fixture-sonnet', model: SONNET, default: true, evaluator: 1 }]);
  _resetModelCatalogForTests();
  try {
    nothing(await run({}), 'a selector this instance does not serve');
  } finally {
    if (before === undefined) delete process.env.MODEL_CATALOG;
    else process.env.MODEL_CATALOG = before;
    _resetModelCatalogForTests();
  }
});
