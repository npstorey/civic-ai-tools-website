// OF4 criterion 1 (Sprint OF-1, website #810): the button that opens a drawn map on the map provider's site, and its
// line, as `AnswerView` renders them through react-dom/server. The browser half (no request to the provider's host before a click; the tab) is
// `scripts/layout-measure`'s check 7 and the G0b drive.
//
// WHERE IT SHOWS: a drawn map with at least one point, on a live run whose map the site kept or on a record page, on an
// instance whose output-format setting is on and that has a site origin (the root layout's `OutputFormatProvider`
// carries `mapSend` on the map format then). WHERE IT DOES NOT: the setting off (no provider), no origin (no
// `mapSend`), "Auto", any "No map" outcome, a map with no drawable point, a live run whose map was not kept.
//
// WHAT MAKES IT ABLE TO FAIL. Each "does not show" case differs from the shown case by one condition, and the shown case
// is asserted in the same file; a part that ignored the condition shows the button and fails.
//
// Run with: npm test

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
    try { if (fs.statSync(candidate).isFile()) return candidate; } catch { /* next */ }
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
      if (found === null) throw new Error(`OF4 test hook: cannot resolve ${specifier}`);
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
const { handleComparisonEvent } = (await import('@/hooks/useStreamingComparison')) as unknown as Mod;
const { ANSWER_FIRST } = (await import('@/lib/answer-layout')) as unknown as Mod;
const mapPart = (await import('@/lib/output-format/map-part')) as unknown as Mod;
const WORDS = (await import('@/lib/output-format/map-words')) as unknown as Mod;

/**
 * The words the button and its lines read: G0b's ruled S1 to S6 (the owner's OA-1703), pinned here byte for byte, and
 * the module's constants read against them, so a word that moves in `map-words.ts` fails here as well as there.
 */
const RULED = {
  button: 'Open this map on Squidmaps',
  send: 'This sends Squidmaps the points and labels shown here, not the question.',
  lifetime: 'The map there is temporary unless you save it to an account on Squidmaps. Squidmaps sets how long it lasts. Anyone with the Squidmaps link can see the map until it expires.',
  opening: 'Opening…',
  busy: 'Squidmaps cannot make another map for this site right now. Try again later.',
  failed: 'The map could not be opened on Squidmaps. Try again later.',
  swept: 'This site no longer keeps a copy of this map to send to Squidmaps.',
} as const;
/** Where S2's first sentence links: the privacy page's statement about the send (S10), by its anchor. */
const PRIVACY_HREF = '/privacy#recipient-map-provider';
function words(): typeof RULED & { line: string } {
  const read: Record<keyof typeof RULED, string> = {
    button: WORDS.MAP_OPEN_BUTTON, send: WORDS.MAP_OPEN_LINE_SEND, lifetime: WORDS.MAP_OPEN_LINE_LIFETIME, opening: WORDS.MAP_OPENING,
    busy: WORDS.MAP_OPEN_BUSY, failed: WORDS.MAP_OPEN_FAILED, swept: WORDS.MAP_OPEN_SWEPT,
  };
  assert.deepEqual(read, RULED, 'map-words.ts does not hold the ruled words');
  assert.equal(WORDS.MAP_SEND_PRIVACY_HREF, PRIVACY_HREF, 'S2 does not link to the privacy page\'s statement about the send');
  // S2 as rendered: its first sentence a link to S10, then its other three sentences.
  return { ...RULED, line: `<a href="${PRIVACY_HREF}">${esc(RULED.send)}</a> ${esc(RULED.lifetime)}` };
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/'/g, '&#x27;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// --- A map run, as `map-part-view.test.ts` builds one ---------------------------------------------------------------------

type Attr = { key: string; value: { stringValue: string } };
const attr = (key: string, value: string): Attr => ({ key, value: { stringValue: value } });
const traceWith = (root: Record<string, string>) => ({ resourceSpans: [{ scopeSpans: [{ spans: [{ spanId: 'r', name: 'analysis', attributes: Object.entries(root).map(([k, v]) => attr(k, v)) }] }] }] });
const MAP_REF = JSON.stringify({ id: 'plain-map', version: '1' });
const feature = (id: string, lon: number, lat: number, name?: unknown) => ({ type: 'Feature', id, geometry: { type: 'Point', coordinates: [lon, lat] }, properties: name === undefined ? {} : { name } });
const mapOf = (features: unknown[]) => ({ name: 'n', description: '', basemap: null, extent: { zoom: { mode: 'range', min: 0, max: 22 } }, view: null, legend: null, features });
const DRAWN = { outcome: { drawn: true }, counts: { returned: 5, drawn: 3, withoutLocation: 2, beyondCap: 0 }, map: mapOf([feature('1', -73.99, 40.71, 'Noise'), feature('2', -73.98, 40.72, 'Heat'), feature('4', -73.95, 40.75)]) };
/** A drawn outcome whose one feature fails the point condition: nothing to plot. */
const NO_DRAWABLE_POINT = { outcome: { drawn: true }, counts: { returned: 1, drawn: 1, withoutLocation: 0, beyondCap: 0 }, map: mapOf([feature('1', 500, 40.7, 'Off the map')]) };
const NO_MAP = { outcome: { drawn: false, reason: 'no-location-columns' }, counts: { returned: 2, drawn: 0, withoutLocation: 2, beyondCap: 0 } };
const CALLS = [
  { name: 'socrata__get_data', operationType: 'query', args: { type: 'query', dataset_id: 'pts1-0001', query: 'SELECT *' }, resultSummary: { rows: 5, columns: 4 } },
  { name: 'present_result', operationType: 'present_result', args: { result: 1, label: 'complaint_type' }, presentOutcome: 'accepted' },
];
const GROUPS = [
  { iteration: 1, label: 'Querying data', isComplete: true, entries: [{ message: 'q', timestamp: 0, phase: 'tool_start', iteration: 1, toolName: 'socrata__get_data', operationType: 'query', isComplete: true }] },
  { iteration: 2, label: 'Choosing what to map', isComplete: true, entries: [{ message: 'Choosing what to map', timestamp: 0, phase: 'tool_start', iteration: 2, toolName: 'present_result', operationType: 'present_result', isComplete: true }] },
];
const mapTrace = (result: unknown) => traceWith({ 'analysis.output_format': MAP_REF, 'analysis.output_format_result': JSON.stringify(result) });
const KEPT = 'b'.repeat(64);
const runModel = (trace: unknown, keptMap?: string) => adaptComparison({
  content: 'The complaints cluster in three places.', isComplete: true, isActive: false, queryText: 'Where?', toolsCalled: CALLS,
  progressGroups: GROUPS, progressLog: GROUPS.flatMap((g) => g.entries), model: 'vendor/model-fixture-1', evidenceTrace: trace, instance: null,
  ...(keptMap !== undefined ? { keptMap } : {}),
});

/** The root layout's provider: the map format, with `mapSend` when the instance offers the button. */
const OFFERED = (mapSend: boolean) => [{ id: 'plain-map', version: '1', label: 'Map', kind: 'map', ...(mapSend ? { mapSend: true } : {}) }];
function render(model: unknown, offered: unknown[] | null = OFFERED(true)): string {
  const view = createElement(SessionProvider, { session: null }, createElement(AnswerLayoutsProvider, { value: { default: ANSWER_FIRST, offered: [ANSWER_FIRST] } }, createElement(AnswerView, { model })));
  return renderToStaticMarkup(offered === null ? view : createElement(OutputFormatProvider, { value: offered }, view));
}
const RECORD_FIXTURE = { extensions: { 'org.civicaitools.output-format': { preset: { id: 'plain-map', version: '1' }, ...DRAWN } }, queries: [{ tool: 'socrata__get_data', operationType: 'query', arguments: { dataset_id: 'pts1-0001' } }, { tool: 'present_result', operationType: 'present_result', arguments: { result: 1, label: 'complaint_type' } }], trace: { resourceSpans: [{ scopeSpans: [{ spans: [{ name: 'mcp_tool_call', attributes: [attr('tool.operation_type', 'present_result'), attr('tool.present_outcome', 'accepted')] }] }] }] } };
const recordModel = (send: unknown = { record: 'fixture-slug' }) => ({ ...runModel(traceWith({})), map: mapPart.mapPartFromRecord(RECORD_FIXTURE), ...(send ? { mapSend: send } : {}) });

// --- Criterion 1 (red): where the button and its line show ---------------------------------------------------------------

test('OF4 criterion 1 (red): a live run whose map the site kept shows the button and its line, after the map\'s table', () => {
  const w = words();
  const model = runModel(mapTrace(DRAWN), KEPT);
  assert.deepEqual(model.mapSend, { run: KEPT }, 'the run\'s view does not carry the kept map');
  const html = render(model);
  assert.equal(html.split('data-part="map-open"').length - 1, 1, 'no button, or more than one');
  assert.match(html, new RegExp(`<button[^>]*data-part="map-open"[^>]*>${esc(w.button)}</button>`), 'the button does not read its words');
  assert.ok(html.includes(`>${w.line}<`), 'the line beside the button is missing');
  assert.ok(html.indexOf('data-part="map-table"') < html.indexOf('data-part="map-open"'), 'the button is not after the table');
});

test('OF4 criterion 1 (red): a record page\'s drawn map shows the button and its line', () => {
  const w = words();
  const html = render(recordModel());
  assert.match(html, new RegExp(`<button[^>]*data-part="map-open"[^>]*>${esc(w.button)}</button>`));
  assert.ok(html.includes(`>${w.line}<`));
});

const ABSENT: Array<[string, () => string]> = [
  ['the setting off (no provider)', () => render(runModel(mapTrace(DRAWN), KEPT), null)],
  ['the setting off, on a record page', () => render(recordModel(), null)],
  ['an instance with no site origin (no mapSend)', () => render(runModel(mapTrace(DRAWN), KEPT), OFFERED(false))],
  ['an instance with no site origin, on a record page', () => render(recordModel(), OFFERED(false))],
  ['"Auto"', () => render(runModel(traceWith({}), KEPT))],
  ['a "No map" outcome', () => render(runModel(mapTrace(NO_MAP), KEPT))],
  ['a map with no drawable point', () => render(runModel(mapTrace(NO_DRAWABLE_POINT), KEPT))],
  ['a live run whose map was not kept', () => render(runModel(mapTrace(DRAWN)))],
  ['a record page with nothing to name', () => render(recordModel(null))],
];
for (const [name, html] of ABSENT) {
  test(`OF4 criterion 1 (red): no button and no line for ${name}`, () => {
    const w = words();
    const out = html();
    assert.ok(!out.includes('data-part="map-open'), `${name}: the button shows`);
    assert.ok(!out.includes(esc(w.send)), `${name}: the line shows`);
  });
}

test('OF4 criterion 1 (red): the run\'s trace event states the kept map, and the page holds it for the view', () => {
  const panel = { content: '', progress: null, progressLog: [], progressGroups: [], isComplete: false };
  let state: Record<string, any> = { withoutMcp: { ...panel }, withMcp: { ...panel }, isLoading: true, error: null, evidenceTrace: null, mcpOnly: true }; // eslint-disable-line @typescript-eslint/no-explicit-any
  const setState = (u: unknown) => { state = typeof u === 'function' ? (u as (s: unknown) => typeof state)(state) : u as typeof state; };
  handleComparisonEvent({ type: 'trace', panel: 'withMcp', data: mapTrace(DRAWN), keptMap: KEPT }, setState);
  assert.equal(state.withMcp.keptMap, KEPT, 'the kept map is not held');
  assert.deepEqual(state.evidenceTrace, mapTrace(DRAWN), 'the trace is not the event\'s data, unchanged');
  handleComparisonEvent({ type: 'trace', panel: 'withMcp', data: mapTrace(DRAWN) }, setState);
  assert.equal(state.withMcp.keptMap, undefined, 'a trace that states no kept map left an earlier one');
});

// --- Criterion 3 (red), the page half: each state of the button and its line ----------------------------------------------

const mapOpenModule = await import(pathToFileURL(path.join(SRC, 'components/answer-view/MapPart.tsx')).href) as Mod;
// The busy and failed states keep the button and S2, since a later click can succeed there; the swept state is below.
for (const [state, expect] of [
  ['sending', (w: ReturnType<typeof words>) => ({ button: w.opening, disabled: true, line: null })],
  ['busy', (w: ReturnType<typeof words>) => ({ button: w.button, disabled: false, line: w.busy })],
  ['failed', (w: ReturnType<typeof words>) => ({ button: w.button, disabled: false, line: w.failed })],
] as const) {
  test(`OF4 criterion 3 (red): while ${state}, the button and the line beside it`, () => {
    const w = words();
    assert.equal(typeof mapOpenModule.MapOpen, 'function', 'MapPart.tsx exports no MapOpen');
    const html = renderToStaticMarkup(createElement(mapOpenModule.MapOpen as AnyComponent, { state, onOpen: () => {} }));
    const e = expect(w);
    assert.match(html, new RegExp(`<button[^>]*data-part="map-open"[^>]*>${esc(e.button)}</button>`), html);
    assert.equal(/<button[^>]*disabled=""/.test(html), e.disabled, `disabled: ${html}`);
    assert.ok(html.includes(`>${w.line}<`), 'the line beside the button left');
    if (e.line !== null) assert.match(html, new RegExp(`data-part="map-open-outcome"[^>]*>${esc(e.line)}<`), html);
    else assert.ok(!html.includes('data-part="map-open-outcome"'), html);
  });
}

// G0b card 4 = A (the owner's OA-1703): a live answer whose kept map the site no longer holds can never be sent, so the
// button and S2 give way to S6. Neither is rendered, and S6 is, in the status line a screen reader hears.
test('OF4 G0b card 4 = A (red): while swept, S6 shows, and the button and its line do not', () => {
  const w = words();
  const html = renderToStaticMarkup(createElement(mapOpenModule.MapOpen as AnyComponent, { state: 'swept', onOpen: () => {} }));
  assert.match(html, new RegExp(`<p role="status" data-part="map-open-outcome"[^>]*>${esc(w.swept)}</p>`), `S6 is not shown: ${html}`);
  assert.ok(!html.includes('data-part="map-open"'), `the button is shown beside S6: ${html}`);
  assert.ok(!html.includes('data-part="map-open-line"'), `S2 is shown beside S6: ${html}`);
  assert.ok(!html.includes(esc(w.send)) && !html.includes(esc(w.lifetime)), `S2's words are shown beside S6: ${html}`);
});
