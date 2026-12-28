// Layouts of an earlier renderer version are drawn as they were (npstorey/civic-ai-tools#399): the published
// `answer-first` nodes (versions 1 and 2) and both version 2 built-ins, over a finished run that has a map, cited
// values, a request that did not complete and its flows. The record page's half is in `record-page-layout.test.ts`.
//
// THE GOLDENS WERE NOT WRITTEN BY HAND. Each is this file's output on website main 95c67646, before any renderer change
// (`EARLIER_LAYOUTS_OUT` names the directory they were written to), the foot and its menu included. A difference here is
// a change to what an earlier version draws; a golden is never re-captured for one.
//
// THE VERSION 3 GOLDENS are the two built-ins over the same run, taken when version 3 was written
// (`VERSION_3_LAYOUTS_OUT`), so a later version has a version 3 capture to hold as these hold versions 1 and 2.
//
// Rendered by react-dom/server, in UTC, as the server renders the view before the menu reads the session.
//
// Run with: npm test (or node --test --experimental-strip-types src/components/answer-view/answer-view-earlier-versions.test.ts)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as nodeModule from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { createElement, type ComponentType, type ReactNode } from 'react';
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
      if (found === null) throw new Error(`earlier-versions test hook: cannot resolve ${specifier}`);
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
      if (file.startsWith(SRC) && /\.tsx?$/.test(file)) {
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

type AnyComponent = ComponentType<Record<string, unknown>>;
type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const { default: AnswerView } = (await import('@/components/answer-view/AnswerView')) as unknown as { default: AnyComponent };
const { AnswerLayoutsProvider } = (await import('@/components/answer-view/AnswerLayoutsProvider')) as unknown as { AnswerLayoutsProvider: ComponentType<{ value: unknown; children?: ReactNode }> };
const { OutputFormatProvider } = (await import('@/components/OutputFormatProvider')) as unknown as { OutputFormatProvider: ComponentType<{ value: unknown; children?: ReactNode }> };
const { SessionProvider } = (await import('next-auth/react')) as unknown as { SessionProvider: ComponentType<{ session: unknown; children?: ReactNode }> };
const { adaptComparison } = (await import('@/components/answer-view/adapt-comparison')) as unknown as Mod;
const { ANSWER_FIRST, ENVELOPE_ORDER } = await import('@/lib/answer-layout');
const { committedLayoutNodes } = await import('@/lib/answer-layout/held');
const { ANSWER_FIRST_V2, ENVELOPE_ORDER_V2 } = await import('@/lib/answer-layout/version-2-layouts-fixture');
const { FIXTURE_FORMATS, runInput } = await import('@/components/answer-view/page-order-fixture');

const NODE_V1 = '770ed52e2abfc0c7d4626953c9f715c11a50e63bd911fa2bed56b77a76fe0ee7';
const NODE_V2 = 'c1ed395142ed4c8be33f39608d2c89ca42c95f7f57db676727892ea5bf06c4b2';
function nodeLayout(id: string) {
  const node = committedLayoutNodes().find((n) => n.nodeId === id);
  assert.ok(node, `the site holds the published node ${id}`);
  return node!.layout;
}

function inUtc<T>(fn: () => T): T {
  const before = process.env.TZ;
  process.env.TZ = 'UTC';
  try {
    return fn();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

function renderRun(layout: { name: string; version: number }): string {
  const offered = [layout, ...[ANSWER_FIRST_V2, ENVELOPE_ORDER_V2].filter((l) => l.name !== layout.name)];
  const view = createElement(AnswerView, {
    model: adaptComparison(runInput()),
    notices: createElement('div', null, 'The answer may be incomplete.'),
    disclosureExtras: createElement('div', null, 'Extras'),
    actions: createElement('div', null, 'Actions'),
  });
  return inUtc(() => renderToStaticMarkup(createElement(SessionProvider, { session: null }, createElement(OutputFormatProvider, { value: FIXTURE_FORMATS }, createElement(AnswerLayoutsProvider, { value: { default: layout, offered } }, view)))));
}

const OUT = process.env.EARLIER_LAYOUTS_OUT;
for (const [name, file, layout] of [
  ['the published answer-first v1 node', 'earlier-layouts-run-answer-first-v1.golden.txt', nodeLayout(NODE_V1)],
  ['the version 2 answer-first', 'earlier-layouts-run-answer-first-v2.golden.txt', ANSWER_FIRST_V2],
  ['the version 2 envelope-order', 'earlier-layouts-run-envelope-order-v2.golden.txt', ENVELOPE_ORDER_V2],
] as const) {
  test(`(c) a run with a map and cited values, under ${name}: the markup is what it was`, () => {
    const actual = renderRun(layout);
    if (OUT !== undefined) {
      fs.writeFileSync(path.join(OUT, file), actual);
      return;
    }
    const golden = fs.readFileSync(path.join(HERE, file), 'utf8');
    for (const part of ['map', 'cited-values', 'where-it-went', 'refused-requests', 'map-open']) assert.ok(golden.includes(`data-part="${part}"`), `premise: the capture holds ${part}`);
    if (actual === golden) return;
    let i = 0;
    while (i < golden.length && golden[i] === actual[i]) i++;
    assert.fail(`${name}: the markup moved at character ${i}:\n  was: …${golden.slice(Math.max(0, i - 60), i + 80)}…\n  now: …${actual.slice(Math.max(0, i - 60), i + 80)}…`);
  });
}

test('(c) the published answer-first v2 node draws what the version 2 built-in draws', () => {
  assert.equal(renderRun(nodeLayout(NODE_V2)), renderRun(ANSWER_FIRST_V2));
});

const OUT_3 = process.env.VERSION_3_LAYOUTS_OUT;
for (const [name, file, layout] of [
  ['answer-first', 'version-3-layouts-run-answer-first.golden.txt', ANSWER_FIRST],
  ['envelope-order', 'version-3-layouts-run-envelope-order.golden.txt', ENVELOPE_ORDER],
] as const) {
  test(`version 3: a run with a map and cited values, under the built-in ${name}: the markup is its golden`, () => {
    const actual = renderRun(layout);
    if (OUT_3 !== undefined) {
      fs.writeFileSync(path.join(OUT_3, file), actual);
      return;
    }
    assert.equal(layout.version, 3, 'premise: the built-in is version 3; pin this golden to it when it moves on');
    const golden = fs.readFileSync(path.join(HERE, file), 'utf8');
    for (const part of ['map', 'cited-values', 'where-it-went', 'refused-requests', 'map-open']) assert.ok(golden.includes(`data-part="${part}"`), `premise: the capture holds ${part}`);
    if (actual === golden) return;
    let i = 0;
    while (i < golden.length && golden[i] === actual[i]) i++;
    assert.fail(`${name}: the markup moved at character ${i}:\n  was: …${golden.slice(Math.max(0, i - 60), i + 80)}…\n  now: …${actual.slice(Math.max(0, i - 60), i + 80)}…`);
  });
}
