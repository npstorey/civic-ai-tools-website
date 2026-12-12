// CV3a (Sprint CV-1, website #837; contract §6.1 items 3 to 6, the markup half): the marks, the detail, the list, the
// count line and the record page's mismatch line, as `AnswerView` renders them from each adapter's model, through
// react-dom/server. The browser half (pointer and keyboard on the real build, the record page with every other origin
// refused, the hosts a cited answer contacts) is `scripts/layout-measure`'s check 9.
//
// WHAT IS DRIVEN. The three adapters (`adaptComparison`, `adaptNotebook`, `adaptRecord`) over the list as the routes and
// the record state it, and `AnswerView` over each model. Every expected line is read from the words table
// (`src/lib/cited-values/words.ts`), never from the code under test. Choosing is driven by the mark's own `onClick`, as a
// pointer's press and a native button's Enter and Space reach it: `CitedValues.tsx`'s `react` is a small hook runtime
// here, and its `react/jsx-runtime` records each button's handler.
//
// SHAPED TO FAIL. At the base the view draws no mark, no list and no line, and a markdown link in a value renders as a
// link, so every red fails at an assertion. The answer puts a multi-byte character before a cited figure (a place read
// as a string index lands two characters late), a figure in bold, in a table cell and in a list item, two figures side
// by side, and one cell cited twice (one entry, one number, two marks). One fixture's text at a place differs from its
// `shown`, so a list written from the text would list the wrong value.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as nodeModule from 'node:module';
import { createRequire } from 'node:module';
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
const CITED_VALUES_FILE = path.join(HERE, 'CitedValues.tsx');

// --- The hook runtime and the handler record, for CitedValues.tsx only -----------------------------------------------------

interface Pressable { part: string; n: number; onClick: () => void }
interface Runtime { cells: unknown[]; index: number; ids: number; pressables: Pressable[] }
const RUNTIME: Runtime = { cells: [], index: 0, ids: 0, pressables: [] };
(globalThis as unknown as { __cv3aRuntime: Runtime }).__cv3aRuntime = RUNTIME;
const requireHere = createRequire(import.meta.url);
const REACT_URL = pathToFileURL(requireHere.resolve('react')).href;
const JSX_URL = pathToFileURL(requireHere.resolve('react/jsx-runtime')).href;
const HOOKS_URL = 'file:///cv3a-cited-values-hooks/react.mjs';
const JSX_HOOK_URL = 'file:///cv3a-cited-values-hooks/jsx-runtime.mjs';
const HOOKS_SOURCE = `
  import React from '${REACT_URL}';
  export default React;
  export function useState(initial) {
    const rt = globalThis.__cv3aRuntime;
    const i = rt.index++;
    if (!(i in rt.cells)) rt.cells[i] = typeof initial === 'function' ? initial() : initial;
    const set = (update) => { rt.cells[i] = typeof update === 'function' ? update(rt.cells[i]) : update; };
    return [rt.cells[i], set];
  }
  export function useId() { return ':cv3a' + (globalThis.__cv3aRuntime.ids++) + ':'; }`;
const JSX_HOOK_SOURCE = `
  import * as R from '${JSX_URL}';
  export const Fragment = R.Fragment;
  const record = (props) => {
    if (props && typeof props.onClick === 'function' && typeof props['data-part'] === 'string') {
      globalThis.__cv3aRuntime.pressables.push({ part: props['data-part'], n: Number(props['data-cited-n']), onClick: props.onClick });
    }
  };
  export function jsx(type, props, key) { record(props); return R.jsx(type, props, key); }
  export function jsxs(type, props, key) { record(props); return R.jsxs(type, props, key); }`;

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
    const fromCited = from?.startsWith('file:') && fileURLToPath(from) === CITED_VALUES_FILE;
    if (fromCited && specifier === 'react') return { url: HOOKS_URL, format: 'module', shortCircuit: true };
    if (fromCited && specifier === 'react/jsx-runtime') return { url: JSX_HOOK_URL, format: 'module', shortCircuit: true };
    if (/^next\/[a-z-]+$/.test(specifier) && specifier !== 'next/server') return nextResolve(`${specifier}.js`, context);
    if (specifier.startsWith('@/')) {
      const found = firstFile(candidatesFor(path.join(SRC, specifier.slice(2))));
      if (found === null) throw new Error(`CV3a test hook: cannot resolve ${specifier}`);
      return { url: pathToFileURL(found).href, shortCircuit: true };
    }
    if (specifier.startsWith('.') && from?.startsWith('file:') && fileURLToPath(from).startsWith(SRC)) {
      const found = firstFile(candidatesFor(path.resolve(path.dirname(fileURLToPath(from)), specifier)));
      if (found !== null) return { url: pathToFileURL(found).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(loadUrl, context, nextLoad) {
    if (loadUrl === HOOKS_URL) return { format: 'module', source: HOOKS_SOURCE, shortCircuit: true };
    if (loadUrl === JSX_HOOK_URL) return { format: 'module', source: JSX_HOOK_SOURCE, shortCircuit: true };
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
const { AnswerLayoutsProvider } = (await import('@/components/answer-view/AnswerLayoutsProvider')) as unknown as {
  AnswerLayoutsProvider: ComponentType<{ value: unknown; children?: ReactNode }>;
};
const { adaptComparison } = (await import('@/components/answer-view/adapt-comparison')) as unknown as Mod;
const { adaptNotebook } = (await import('@/components/answer-view/adapt-notebook')) as unknown as Mod;
const { adaptRecord } = (await import('@/components/answer-view/adapt-record')) as unknown as Mod;
const { ANSWER_FIRST } = (await import('@/lib/answer-layout')) as unknown as Mod;
const { formatModelName } = (await import('@/lib/models')) as unknown as Mod;
// By a variable: the words table is the instrument's own reference, and lands with this test.
const WORDS_MODULE: string = '@/lib/cited-values/words';
const { citedWord } = (await import(WORDS_MODULE)) as { citedWord: (id: string, values?: Record<string, string | number>) => string };
const { SessionProvider } = (await import('next-auth/react')) as unknown as { SessionProvider: ComponentType<{ session: unknown; children?: ReactNode }> };

const render = (model: unknown, sectionHeading?: 'h2'): string => {
  RUNTIME.index = 0;
  RUNTIME.ids = 0;
  RUNTIME.pressables = [];
  return renderToStaticMarkup(createElement(SessionProvider, { session: null },
    createElement(AnswerLayoutsProvider, { value: { default: ANSWER_FIRST, offered: [ANSWER_FIRST] } },
      createElement(AnswerView, { model, ...(sectionHeading ? { sectionHeading } : {}) }))));
};
const fresh = () => { RUNTIME.cells = []; };
const count = (html: string, needle: string) => html.split(needle).length - 1;
/** React's text escaping, as the markup carries a string. */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** The markup's text, comments between text expressions removed. */
const plain = (html: string) => html.replace(/<!-- -->/g, '');
/** The first `[start, end]` of the k-th `shown` in `text`, in UTF-8 bytes. */
function place(text: string, shown: string, k = 0): [number, number] {
  let at = -1;
  for (let i = 0; i <= k; i++) {
    at = text.indexOf(shown, at + 1);
    assert.ok(at >= 0, `premise: the fixture text holds ${shown} (${k})`);
  }
  const start = Buffer.byteLength(text.slice(0, at), 'utf8');
  return [start, start + Buffer.byteLength(shown, 'utf8')];
}
/** The outerHTML of each element of `tag` carrying `attr` (one level of nesting of the same tag). */
function elements(html: string, tag: string, attr: string): string[] {
  const out: string[] = [];
  const open = new RegExp(`<${tag}\\b[^>]*${attr}[^>]*>`, 'g');
  for (let m = open.exec(html); m !== null; m = open.exec(html)) {
    const close = html.indexOf(`</${tag}>`, m.index);
    out.push(html.slice(m.index, close + tag.length + 3));
  }
  return out;
}
const marksOf = (html: string) => elements(html, 'button', 'data-part="cited-mark"');
/**
 * CV3c (the long value; Q-C = C1): each value element of entry `n`, its open tag and its text. The value is text in an
 * inline element before its number's button, never inside the button; its last word shares a nowrap span with the button.
 */
function valuesOf(html: string, n: number): Array<{ tag: string; text: string }> {
  const out: Array<{ tag: string; text: string }> = [];
  const open = new RegExp(`<span data-part="cited-mark-value" data-cited-n="${n}"[^>]*>`, 'g');
  for (let m = open.exec(html); m !== null; m = open.exec(html)) {
    const rest = html.slice(m.index + m[0].length);
    out.push({ tag: m[0], text: rest.slice(0, rest.indexOf('<button')).replace(/<[^>]+>/g, '') });
  }
  return out;
}
/** The markup of one mark whose shown text is one word: the value, then its number's button, its last word kept with it. */
const MARK = (n: number, shown: string) =>
  `<span data-part="cited-mark-value" data-cited-n="${n}"[^>]*><span style="white-space:nowrap">${shown}<button type="button" data-part="cited-mark" data-cited-n="${n}"[^>]*><sup[^>]*>${n}</sup></button></span></span>`;
/** The answer element's markup: the first `data-part="answer"` div, through the list part when there is one. */
const answerHtml = (html: string) => {
  const start = html.indexOf('data-part="answer"');
  const end = html.indexOf('data-part="disclosure"');
  assert.ok(start >= 0 && end > start, 'premise: the answer part, then the disclosure');
  return html.slice(start, end);
};

// --- The comparison: a fixture shaped to fail --------------------------------------------------------------------------

const ANSWER = [
  'Ñandú café — the Bronx had **1,694,251** complaints.',
  '',
  '| Borough | Count |',
  '|---|---|',
  '| Staten Island | 581,937 |',
  '',
  '- Queens: 2,000',
  '- Brooklyn: 3,000–4,000',
  '',
  'Again, Staten Island had 581,937.',
].join('\n');

const LIST = [
  { n: 1, value: 1694251, shown: '1,694,251', call: 2, row: 2, column: 'count', places: [place(ANSWER, '1,694,251')] },
  { n: 2, value: '581937', shown: '581,937', call: 2, row: 1, column: 'count', places: [place(ANSWER, '581,937'), place(ANSWER, '581,937', 1)] },
  { n: 3, value: 2000, shown: '2,000', call: 3, row: 1, column: 'total', places: [place(ANSWER, '2,000')] },
  { n: 4, value: 3000, shown: '3,000', call: 3, row: 2, column: 'total', places: [place(ANSWER, '3,000')] },
  { n: 5, value: 4000, shown: '4,000', call: 4, row: 1, column: 'total', places: [place(ANSWER, '4,000')] },
];
const CALLS = [
  { name: 'socrata__search', operationType: 'search', args: { query: 'complaints' } },
  { name: 'socrata__get_data', operationType: 'query', args: { type: 'query', dataset_id: 'cnt1-0001' }, resultSummary: { rows: 2, columns: 2 } },
  { name: 'socrata__get_data', operationType: 'query', args: { type: 'query', dataset_id: 'tot1-0001' } },
  { name: 'socrata__get_data', operationType: 'query', args: { type: 'query', dataset_id: 'tot2-0001' }, resultSummary: { rows: 1, columns: 1 } },
  { name: 'cite_values', operationType: 'cite_values', args: { citations: [] } },
];
const start = (iteration: number, toolName: string, operationType: string) => ({ message: 'm', timestamp: 0, phase: 'tool_start', iteration, toolName, operationType, isComplete: true });
const GROUPS = [
  { iteration: 1, label: 'Searching', isComplete: true, entries: [start(1, 'socrata__search', 'search')] },
  { iteration: 2, label: 'Querying', isComplete: true, entries: [start(2, 'socrata__get_data', 'query'), start(2, 'socrata__get_data', 'query')] },
  { iteration: 3, label: 'Querying', isComplete: true, entries: [start(3, 'socrata__get_data', 'query'), start(3, 'cite_values', 'cite_values')] },
];
const comparison = (content: string, citedValues: unknown) => adaptComparison({
  content, isComplete: true, isActive: false, queryText: 'How many?', toolsCalled: CALLS, progressGroups: GROUPS,
  progressLog: GROUPS.flatMap((g) => g.entries), model: 'vendor/model-fixture-1', evidenceTrace: null, instance: null,
  ...(citedValues === undefined ? {} : { citedValues }),
} as never);

const REF = {
  2: citedWord('N1.round.b', { place: 1, round: 2 }),
  3: citedWord('N1.round.b', { place: 2, round: 2 }),
  4: citedWord('N1.round.b', { place: 1, round: 3 }),
} as Record<number, string>;

// --- Item 3: B1, the marks and the detail --------------------------------------------------------------------------------

test('B1 (red): each place gets one mark carrying its number, named by M1.a; a cell cited twice is one number on both marks', () => {
  fresh();
  const html = render(comparison(ANSWER, LIST));
  const marks = marksOf(answerHtml(html));
  assert.equal(marks.length, 6, `one mark per place (five entries, one at two places): ${marks.length}`);
  for (const entry of LIST) {
    const mine = marks.filter((m) => m.includes(`data-cited-n="${entry.n}"`));
    assert.equal(mine.length, entry.places.length, `entry ${entry.n}: one mark per place`);
    for (const m of mine) {
      assert.ok(m.startsWith('<button type="button"'), `entry ${entry.n}: a native button, so Enter and Space choose it`);
      assert.ok(m.includes(`aria-label="${esc(citedWord('M1.a', { n: entry.n, shown: entry.shown }))}"`), `entry ${entry.n}: M1.a`);
      assert.ok(plain(m).includes(`>${entry.n}</sup>`), `entry ${entry.n}: the mark carries its number`);
      // CV3c (Q-C = C1): the button holds the number only; the value is text before it, which can break across lines.
      assert.ok(!plain(m).replace(/^<button[^>]*>/, '').includes(entry.shown), `entry ${entry.n}: the value is not inside the button`);
    }
    const values = valuesOf(plain(answerHtml(html)), entry.n);
    assert.equal(values.length, entry.places.length, `entry ${entry.n}: one value element per place`);
    for (const v of values) {
      assert.equal(v.text, esc(entry.shown), `entry ${entry.n}: the value element holds shown`);
      // The rider: no role and no tabindex on the value's element; the keyboard's control is the number's button.
      assert.ok(!/\brole=|\btabindex=/i.test(v.tag), `entry ${entry.n}: the value element takes no role and no tabindex: ${v.tag}`);
    }
  }
});

test('B1 (red): the figure after a multi-byte character, in bold, in a table cell and in a list item is marked where it stands', () => {
  fresh();
  const html = plain(answerHtml(render(comparison(ANSWER, LIST))));
  assert.match(html, new RegExp(`café — the Bronx had <strong>${MARK(1, '1,694,251')}</strong>`), 'in bold, after Ñ and ú');
  assert.match(html, new RegExp(`<td>Staten Island</td><td>${MARK(2, '581,937')}</td>`), 'in a table cell');
  assert.match(html, new RegExp(`<li>Queens: ${MARK(3, '2,000')}</li>`), 'in a list item');
  assert.match(html, new RegExp(`<li>Brooklyn: ${MARK(4, '3,000')}–${MARK(5, '4,000')}</li>`), 'two figures side by side');
  assert.match(html, new RegExp(`Again, Staten Island had ${MARK(2, '581,937')}\\.`), 'the second place of the cell cited twice');
  assert.ok(!html.includes('') && !html.includes(''), 'no token reaches the markup');
});

/** Render, press the pressable `part` for entry `n` (its first instance), render again. */
function choose(model: unknown, part: string, n: number): string {
  fresh();
  render(model);
  const press = RUNTIME.pressables.find((p) => p.part === part && p.n === n);
  assert.ok(press, `a ${part} for entry ${n} to choose`);
  press!.onClick();
  return render(model);
}
const detailsOf = (html: string) => elements(html, 'div', 'data-part="cited-detail"');

test('B1 (red): choosing a mark shows D1.a, the value (D3), where it is (D2.a.*), D5.A, D6.run and D9.b; choosing it again closes it', () => {
  const model = comparison(ANSWER, LIST);
  const cases: Array<[number, string]> = [
    [1, citedWord('D2.a.many', { row: 2, resultRows: 2, callRef: REF[2], column: 'count' })],
    [3, citedWord('D2.a.unknown', { row: 1, callRef: REF[3], column: 'total' })],
    [5, citedWord('D2.a.one', { callRef: REF[4], column: 'total' })],
  ];
  for (const [n, where] of cases) {
    const entry = LIST.find((e) => e.n === n)!;
    const after = plain(choose(model, 'cited-mark', n));
    const details = detailsOf(after);
    assert.equal(details.length, 1, `entry ${n}: one detail open`);
    const d = details[0];
    for (const line of [
      citedWord('D1.a', { n }),
      citedWord('D3', { value: String(entry.value) }),
      where,
      citedWord('D5.A'),
      citedWord('D6.run'),
      citedWord('D9.b', { callRef: REF[entry.call] }),
    ]) assert.ok(d.includes(`>${esc(line)}</p>`), `entry ${n}: the detail reads "${line}"`);
    assert.ok(!d.includes(esc(citedWord('D6.record.A'))), 'a run says D6.run, not the record\'s line');
    const open = marksOf(answerHtml(after)).find((m) => m.includes(`data-cited-n="${n}"`))!;
    assert.ok(open.includes('aria-expanded="true"') && open.includes('aria-controls='), `entry ${n}: the mark says it is open and what it controls`);
  }
  // CV3c (Q-C = C1): a pointer's click on the value's text opens the same detail as its number's button.
  const fromValue = detailsOf(plain(choose(model, 'cited-mark-value', 1)));
  assert.equal(fromValue.length, 1, 'a click on the value opens one detail');
  assert.ok(fromValue[0].includes(`>${esc(citedWord('D1.a', { n: 1 }))}</p>`), 'the value\'s own detail');
  // Choosing it again closes it.
  fresh();
  render(model);
  RUNTIME.pressables.find((p) => p.part === 'cited-mark' && p.n === 2)!.onClick();
  render(model);
  RUNTIME.pressables.find((p) => p.part === 'cited-mark' && p.n === 2)!.onClick();
  assert.equal(detailsOf(render(model)).length, 0, 'closed');
});

// --- Item 4: B3, the list and the count line -------------------------------------------------------------------------------

test('B3 (red): the count line counts distinct entries; the list holds the same numbers and shown as the marks, each entry a button', () => {
  fresh();
  const html = plain(render(comparison(ANSWER, LIST)));
  assert.ok(html.includes(`>${esc(citedWord('C1.a.many', { count: 5 }))}</p>`), 'C1.a.many counts five values, the cell cited twice once');
  assert.ok(html.includes(`>${esc(citedWord('L3.many', { count: 5 }))}</summary>`), 'L3.many');
  assert.ok(html.includes(`>${esc(citedWord('L1.a'))}</h4>`), 'L1.a heads the list');
  const buttons = elements(html, 'button', 'data-part="cited-entry-button"');
  assert.equal(buttons.length, 5, 'one entry per value');
  const expected: Record<number, string> = {
    1: citedWord('L2.a', { n: 1, shown: '1,694,251', callRef: REF[2], row: 2, resultRows: 2, column: 'count' }),
    2: `${citedWord('L2.a', { n: 2, shown: '581,937', callRef: REF[2], row: 1, resultRows: 2, column: 'count' })} · ${citedWord('L4', { p: 2 })}`,
    3: citedWord('L2.a.unknown', { n: 3, shown: '2,000', callRef: REF[3], row: 1, column: 'total' }),
    4: citedWord('L2.a.unknown', { n: 4, shown: '3,000', callRef: REF[3], row: 2, column: 'total' }),
    5: citedWord('L2.a', { n: 5, shown: '4,000', callRef: REF[4], row: 1, resultRows: 1, column: 'total' }),
  };
  buttons.forEach((b, i) => {
    assert.ok(b.startsWith('<button type="button"') && !b.includes('tabindex="-1"'), `entry ${i + 1}: a button, reached by Tab`);
    assert.ok(b.includes(`data-cited-n="${i + 1}"`), 'in the list\'s order');
    assert.ok(b.includes(`>${esc(expected[i + 1])}</button>`), `entry ${i + 1}: "${expected[i + 1]}"`);
  });
  const after = plain(choose(comparison(ANSWER, LIST), 'cited-entry-button', 4));
  assert.ok(detailsOf(after).some((d) => d.includes(`>${esc(citedWord('D1.a', { n: 4 }))}</p>`)), 'an entry opens its detail');
});

test('B3 (red): the list is the list, not the text: a place whose text is not shown lists shown, and draws no mark', () => {
  const text = 'Staten Island had 581,937 complaints.';
  const list = [{ n: 1, value: '999999', shown: '999,999', call: 2, row: 1, column: 'count', places: [place(text, '581,937')] }];
  fresh();
  const html = plain(render(comparison(text, list)));
  assert.equal(marksOf(answerHtml(html)).length, 0, 'no mark where the text does not hold shown');
  assert.ok(html.includes(`>${esc(citedWord('L2.a', { n: 1, shown: '999,999', callRef: REF[2], row: 1, resultRows: 2, column: 'count' }))}</button>`), 'the list lists shown');
  assert.ok(html.includes(`>${esc(citedWord('C1.a.one'))}</p>`), 'C1.a.one');
  // CV3b (CV3a's flag 5): a run's surface says S9 where it cannot mark an entry, as the record page does.
  assert.ok(html.includes(`>${esc(citedWord('S9.one'))}</p>`), 'a run says S9.one for the entry it could not mark');
});

test('B3, B7 (pin): an answer whose run cites nothing has no mark, no list and no line, and its markup is the base\'s', () => {
  fresh();
  const without = render(comparison(ANSWER, undefined));
  assert.equal(count(without, 'data-part="cited-'), 0);
  assert.equal(render(comparison(ANSWER, [])), without, 'an empty list is no list');
});

// --- Item 6: B5, markup in a value -----------------------------------------------------------------------------------------

const MARKUP_TEXT = 'Names: <b>Bold</b> then <img src=x onerror=alert(1)> then [Link](https://evil.example/) end.';
// CV3c (W24 = C): the detail draws the value (D3) only where it differs from the mark's text, so each value here carries
// markup of its own beyond its shown text, and D3 is drawn for every entry.
const MARKUP_LIST = ['<b>Bold</b>', '<img src=x onerror=alert(1)>', '[Link](https://evil.example/)'].map((shown, i) => (
  { n: i + 1, value: `${shown} <i>more</i>`, shown, call: 2, row: i + 1, column: 'name', places: [place(MARKUP_TEXT, shown)] }
));

test('B5 (red): a value or shown carrying <b>, <img onerror> or a markdown link is text in the mark, the detail and the list', () => {
  const model = comparison(MARKUP_TEXT, MARKUP_LIST);
  fresh();
  const html = render(model);
  const marks = marksOf(answerHtml(html));
  assert.equal(marks.length, 3, 'each value is marked');
  for (const entry of MARKUP_LIST) {
    // CV3c: the value's element, before its number's button, holds shown as text.
    assert.deepEqual(valuesOf(plain(answerHtml(html)), entry.n).map((v) => v.text), [esc(entry.shown)], `entry ${entry.n}: shown as text in the mark`);
  }
  const cited = answerHtml(html);
  assert.ok(!/<b>|<img|<a [^>]*evil\.example/.test(cited), 'no element is made from a value in the answer, the list or the line');
  for (const entry of MARKUP_LIST) {
    const after = choose(model, 'cited-mark', entry.n);
    const detail = detailsOf(after)[0];
    assert.ok(detail.includes(`>${esc(citedWord('D3', { value: entry.value }))}</p>`), `entry ${entry.n}: the detail shows the value as text`);
    assert.ok(!/<b>|<i>|<img|<a [^>]*evil\.example/.test(answerHtml(after)), `entry ${entry.n}: no element from the value, the detail open`);
  }
});

// --- The executed run: the Sandbox adapter ---------------------------------------------------------------------------------

test('B1, B3 (red): the executed run\'s markdown answer draws the marks and the list; a call is named by its step and its place there', () => {
  const answer = 'The Bronx had 1,694,251 complaints.';
  const notebook = {
    nbformat: 4, nbformat_minor: 5,
    metadata: { extensions: { 'org.civicaitools.notebook': { provenance: 'executed' } } },
    cells: [{ cell_type: 'code', metadata: { role: 'synthesis' }, execution_count: 1, source: ['x'], outputs: [{ output_type: 'display_data', metadata: {}, data: { 'text/markdown': answer } }] }],
  };
  const toolCalls = [
    { name: 'socrata__get_data', operationType: 'query', args: { type: 'query', dataset_id: 'a' }, resultSummary: { rows: 3, columns: 2 } },
    { name: 'socrata__get_data', operationType: 'query', args: { type: 'query', dataset_id: 'b' }, resultSummary: { rows: 5, columns: 2 } },
    { name: 'cite_values', operationType: 'cite_values', args: { citations: [] } },
  ];
  const stepGroups = [{ iteration: 1, label: 'Querying', isComplete: true, entries: [start(1, 'socrata__get_data', 'query'), start(1, 'socrata__get_data', 'query')] }, { iteration: 2, label: 'Naming', isComplete: true, entries: [start(2, 'cite_values', 'cite_values')] }];
  const list = [{ n: 1, value: 1694251, shown: '1,694,251', call: 2, row: 4, column: 'count', places: [place(answer, '1,694,251')] }];
  const model = adaptNotebook({ notebook, prompt: 'q', model: 'vendor/model-fixture-1', portal: '', toolCalls, stepGroups, instance: null, socrataMcpUrl: null, citedValues: list } as never);
  fresh();
  const html = plain(render(model));
  assert.equal(marksOf(answerHtml(html)).length, 1, 'the mark');
  const ref = citedWord('N1.round.b', { place: 2, round: 1 });
  assert.ok(html.includes(`>${esc(citedWord('L2.a', { n: 1, shown: '1,694,251', callRef: ref, row: 4, resultRows: 5, column: 'count' }))}</button>`), 'request 2 of step 1');
});

// --- Item 5: the record page's model (the browser half is check 9) --------------------------------------------------------

const MODEL = 'vendor/model-fixture-1';
const RECORD_TEXT = 'Ñandú: the Bronx had 1,694,251 complaints and Queens 2,000.';
const RECORD_LIST = [
  { n: 1, value: 1694251, shown: '1,694,251', call: 1, row: 2, column: 'count', places: [place(RECORD_TEXT, '1,694,251')] },
  { n: 2, value: 2000, shown: '2,000', call: 2, row: 1, column: 'total', places: [place(RECORD_TEXT, '2,000')] },
];
/** A record; `list` null carries no cited-values key. */
function recordPkg(output: unknown, list: unknown = RECORD_LIST): Record<string, unknown> {
  return {
    metadata: { schemaVersion: '0.1.0', packageId: 'cv3a', createdAt: '2026-12-10T12:00:00.000Z', signingKeyId: 'platform:fixture', captureMethod: 'chat-flow-stream' },
    prompt: { hash: 'd'.repeat(64), visibility: 'full_text', text: 'How many?' },
    queries: [
      { tool: 'socrata__get_data', operationType: 'query', arguments: { dataset_id: 'cnt1-0001' }, resultRows: 2, resultColumns: 2 },
      { tool: 'socrata__get_data', operationType: 'query', arguments: { dataset_id: 'tot1-0001' }, resultRows: 1, resultColumns: 1 },
      { tool: 'cite_values', operationType: 'cite_values', arguments: { citations: [] } },
    ],
    cost: { model: MODEL, promptTokens: 10, completionTokens: 5, totalTokens: 15, durationMs: 1000 },
    skillMetadata: { systemPromptHash: 'e'.repeat(64) },
    output,
    summary: 'A fixture.',
    dataSources: [],
    extensions: list === null ? {} : { 'org.civicaitools.cited-values': { values: list } },
  };
}
const ROW = { slug: 'cv3a-record', summary: 'A fixture.', contentProfile: null, captureMethod: 'chat-flow-stream' };
const recordModel = (pkg: Record<string, unknown>, resolution: Record<string, unknown> = {}) => adaptRecord({
  stored: pkg,
  resolution: { pkg, outputIsBlob: false, outputBlobRef: null, skillTextIsBlob: false, skillTextBlobRef: null, ...resolution },
  row: ROW,
  instance: null,
} as never);

test('B4 (red), the record\'s model: the record page draws the marks and the list from the record\'s bytes; a call is its step', () => {
  fresh();
  const html = plain(render(recordModel(recordPkg(RECORD_TEXT)), 'h2'));
  assert.equal(marksOf(answerHtml(html)).length, 2);
  assert.ok(html.includes(`>${esc(citedWord('L2.a', { n: 1, shown: '1,694,251', callRef: citedWord('N1.call', { call: 1 }), row: 2, resultRows: 2, column: 'count' }))}</button>`));
  assert.ok(html.includes(`>${esc(citedWord('L1.a'))}</h3>`), 'under the page\'s h2 sections, the list\'s heading is h3');
  assert.ok(!html.includes('data-part="cited-unmarked"'), 'every place holds shown: no S9');
  const after = plain(choose(recordModel(recordPkg(RECORD_TEXT)), 'cited-mark', 2));
  const detail = detailsOf(after)[0];
  for (const line of [citedWord('D6.record.A'), citedWord('D6.where.record'), citedWord('D2.a.one', { callRef: citedWord('N1.call', { call: 2 }), column: 'total' })]) {
    assert.ok(detail.includes(`>${esc(line)}</p>`), `the record's detail reads "${line}"`);
  }
  assert.ok(!detail.includes(`>${esc(citedWord('D6.run'))}</p>`), 'the record page does not say D6.run');
});

test('B4 (red), S9: a place that does not hold shown gets no mark and S9 says so; one entry, S9.one; two, S9.many', () => {
  const shifted = RECORD_LIST.map((e) => (e.n === 2 ? { ...e, places: [[e.places[0][0] - 2, e.places[0][1] - 2]] } : e));
  fresh();
  const one = plain(render(recordModel(recordPkg(RECORD_TEXT, shifted)), 'h2'));
  const marks = marksOf(answerHtml(one));
  assert.deepEqual(marks.map((m) => /data-cited-n="(\d+)"/.exec(m)![1]), ['1'], 'only the entry whose place holds shown is marked');
  assert.ok(one.includes(`>${esc(citedWord('S9.one'))}</p>`), 'S9.one');
  // CV3b (W16 = B): on a published analysis's page the count line reads its published form.
  assert.ok(one.includes(`>${esc((citedWord as (id: string, v?: Record<string, string | number>, s?: string) => string)('C1.a.many', { count: 2 }, 'published'))}</p>`), 'the count line still counts both');
  const both = RECORD_LIST.map((e) => ({ ...e, places: [[e.places[0][0] + 1, e.places[0][1] + 1]] }));
  fresh();
  const two = plain(render(recordModel(recordPkg(RECORD_TEXT, both)), 'h2'));
  assert.equal(marksOf(answerHtml(two)).length, 0);
  assert.ok(two.includes(`>${esc(citedWord('S9.many', { j: 2 }))}</p>`), 'S9.many');
});

test('B4 (red), the BlobRef output (§5 item 6): the page checks each place against the text it fetched and verified', () => {
  const ref = { ref: `blob:sha256:${'f'.repeat(64)}`, url: 'https://blobs.example.test/out.md', contentType: 'text/markdown', size: 64 };
  // The text fetched holds the first value where the list says, and not the second: the packager checked neither.
  const fetched = RECORD_TEXT.replace('2,000', '2,500');
  const stored = recordPkg(ref);
  fresh();
  const html = plain(render(adaptRecord({
    stored,
    resolution: { pkg: { ...stored, output: fetched }, outputIsBlob: true, outputBlobRef: ref, outputVerified: true, skillTextIsBlob: false, skillTextBlobRef: null },
    row: ROW, instance: null,
  } as never), 'h2'));
  assert.deepEqual(marksOf(answerHtml(html)).map((m) => /data-cited-n="(\d+)"/.exec(m)![1]), ['1']);
  assert.ok(html.includes(`>${esc(citedWord('S9.one'))}</p>`));
  // An output the page could not fetch shows no answer, and none of its cited values (A14).
  fresh();
  const gone = render(adaptRecord({
    stored,
    resolution: { pkg: { ...stored, output: '' }, outputIsBlob: true, outputBlobRef: ref, outputUnavailable: true, skillTextIsBlob: false, skillTextBlobRef: null },
    row: ROW, instance: null,
  } as never), 'h2');
  assert.equal(count(gone, 'data-part="cited-'), 0, 'no mark, no list, no line');
});

test('B7 (pin): a record with no cited values renders as it did; the answer\'s author line is the model\'s', () => {
  fresh();
  const html = render(recordModel(recordPkg(RECORD_TEXT, null)), 'h2');
  assert.equal(count(html, 'data-part="cited-'), 0);
  assert.ok(plain(html).includes(`Answer, written by the AI (${formatModelName(MODEL)})`));
});
