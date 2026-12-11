// OF4 G0b card 4 = A (Sprint OF-1, website #810; the owner's OA-1703): in the swept state, a live answer whose kept map
// the site no longer holds, the button and S2 give way to S6. The busy and failed states keep both, since a later click
// can succeed there.
//
// WHAT IS DRIVEN. The real `MapPart` on the surface harness, its real `useMapOpen` hook and `openMapOnProvider`: a run's
// drawn map with a kept map to name, on an instance that offers the button, then a click on the button. The page's
// `window.open` and `window.fetch` are this file's: the tab is a stand-in that records what it is sent, and the post to
// the site's own route answers as that route answers each ending (`map-send-driven.test.ts`). Nothing reaches a network.
//
// WHAT MAKES IT ABLE TO FAIL. Each ending differs from the others by the route's answer alone, and every state is read
// from the same mount after the same click. At the build before card 4's fix, MapOpen rendered the button and S2 in
// every state, so the swept drive fails at its assertions that they are gone; the busy and failed drives pin that they
// stay.
//
// FOCUS IN THE SWEPT STATE (the seat's 7624065903, as corrected by 7625233430). When the click ends swept, the button
// that held focus is removed, so S6's line takes `tabindex="-1"` and receives focus as it replaces the button. The
// harness models no focus and attaches no refs, so this file reads the half it can see: after the swept click, S6's line
// carries `tabindex="-1"`, and the busy and failed status lines carry none. Where focus goes is read in a real browser
// (`document.activeElement` after a click that ends swept), outside this suite. At the build before the fix the status
// line carried no `tabindex` in any state, so the swept drive fails at that assertion.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { h, mount, registerSurfaceHooks, type Surface } from '../sources/surface-test-harness.ts';
import { attr as attrOf, byPart, readText } from '../ui/ui-test-helpers.ts';

registerSurfaceHooks();

const { default: MapPart } = await import('@/components/answer-view/MapPart');
const { OutputFormatProvider } = await import('@/components/OutputFormatProvider');
const { mapPartFromTrace } = await import('@/lib/output-format/map-part');

/** G0b's ruled words this file reads, byte for byte (S1, S2, S4, S5, S6). */
const BUTTON = 'Open this map on Squidmaps';
const S2 = 'This sends Squidmaps the points and labels shown here, not the question. The map there is temporary unless you save it to an account on Squidmaps. Squidmaps sets how long it lasts. Anyone with the Squidmaps link can see the map until it expires.';
const BUSY = 'Squidmaps cannot make another map for this site right now. Try again later.';
const FAILED = 'The map could not be opened on Squidmaps. Try again later.';
const SWEPT = 'This site no longer keeps a copy of this map to send to Squidmaps.';

// --- A run's drawn map, as `map-open-view.test.ts` builds one --------------------------------------------------------

type Attr = { key: string; value: { stringValue: string } };
const attr = (key: string, value: string): Attr => ({ key, value: { stringValue: value } });
const traceWith = (root: Record<string, string>) => ({ resourceSpans: [{ scopeSpans: [{ spans: [{ spanId: 'r', name: 'analysis', attributes: Object.entries(root).map(([k, v]) => attr(k, v)) }] }] }] });
const feature = (id: string, lon: number, lat: number, name: string) => ({ type: 'Feature', id, geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { name } });
const DRAWN = {
  outcome: { drawn: true },
  counts: { returned: 3, drawn: 2, withoutLocation: 1, beyondCap: 0 },
  map: { name: 'n', description: '', basemap: null, extent: { zoom: { mode: 'range', min: 0, max: 22 } }, view: null, legend: null, features: [feature('1', -73.99, 40.71, 'Noise'), feature('2', -73.98, 40.72, 'Heat')] },
};
const TRACE = traceWith({ 'analysis.output_format': JSON.stringify({ id: 'plain-map', version: '1' }), 'analysis.output_format_result': JSON.stringify(DRAWN) });
const CALLS = [
  { name: 'socrata__get_data', operationType: 'query', args: { type: 'query', dataset_id: 'pts1-0001', query: 'SELECT *' }, resultSummary: { rows: 3, columns: 4 } },
  { name: 'present_result', operationType: 'present_result', args: { result: 1, label: 'complaint_type' }, presentOutcome: 'accepted' },
];
const KEPT = 'c'.repeat(64);
/** The root layout's provider on an instance that offers the button. */
const OFFERED = [{ id: 'plain-map', version: '1', label: 'Map', kind: 'map', mapSend: true }];

// --- The page's window: a stand-in tab, and the route's answer for one ending ----------------------------------------

interface Tab { opener: unknown; closed: boolean; location: { href: string }; close(): void }
const posts: string[] = [];
function pageWindow(status: number, outcome: string) {
  const tab: Tab = { opener: {}, closed: false, location: { href: 'about:blank' }, close() { this.closed = true; } };
  (globalThis as unknown as { window: unknown }).window = {
    open: () => tab,
    fetch: async (url: string, init: { body: string }) => {
      posts.push(`${url} ${init.body}`);
      return new Response(JSON.stringify({ outcome }), { status, headers: { 'content-type': 'application/json' } });
    },
  };
  return tab;
}

/** Mount the run's map part, click its button once, and wait for the click's outcome to render. */
async function clickTo(status: number, outcome: string): Promise<{ surface: Surface; tab: Tab }> {
  posts.length = 0;
  const tab = pageWindow(status, outcome);
  const model = mapPartFromTrace(TRACE, CALLS);
  assert.ok(model !== null && model.outcome?.kind === 'drawn', 'premise: the run draws a map');
  const surface = await mount(h(OutputFormatProvider, { value: OFFERED as never, children: h(MapPart, { map: model, send: { run: KEPT } }) }));
  assert.equal(readText(surface.button(BUTTON)), BUTTON, 'premise: the button shows before the click');
  assert.equal(readText(byPart(surface, 'map-open-line')[0]), S2, 'premise: S2 shows before the click');
  await surface.click(surface.button(BUTTON));
  for (let i = 0; i < 20 && tab.closed === false; i++) await new Promise((r) => setImmediate(r));
  await surface.settle();
  assert.deepEqual(posts, [`/api/map-send ${JSON.stringify({ run: KEPT })}`], 'premise: one post, naming the kept map');
  assert.equal(tab.closed, true, 'premise: the click ended other than opened');
  return { surface, tab };
}

test('OF4 G0b card 4 = A (red): after a click answered "not kept", S6 shows, and the button and S2 do not', async () => {
  const { surface } = await clickTo(404, 'not-kept');
  const outcome = byPart(surface, 'map-open-outcome');
  assert.equal(outcome.length, 1, `S6 is not shown: ${surface.markup()}`);
  assert.equal(readText(outcome[0]), SWEPT);
  assert.equal(outcome[0].props.role, 'status', 'S6 is not in the status line a screen reader hears');
  assert.deepEqual(byPart(surface, 'map-open'), [], `the button is shown beside S6: ${surface.markup()}`);
  assert.deepEqual(byPart(surface, 'map-open-line'), [], `S2 is shown beside S6: ${surface.markup()}`);
  assert.ok(!surface.text().includes(BUTTON) && !surface.text().includes('This sends Squidmaps'), `the button's or S2's words are shown: ${surface.text()}`);
  surface.unmount();
});

test('OF4 focus in the swept state (red): after a click answered "not kept", S6\'s line takes tabindex="-1", so it can receive focus as it replaces the button', async () => {
  const { surface } = await clickTo(404, 'not-kept');
  const outcome = byPart(surface, 'map-open-outcome');
  assert.equal(outcome.length, 1, `S6 is not shown: ${surface.markup()}`);
  assert.equal(readText(outcome[0]), SWEPT, 'premise: the line is S6');
  assert.equal(attrOf(outcome[0], 'tabindex'), '-1', `S6's line carries no tabindex="-1": ${surface.markup()}`);
  surface.unmount();
});

for (const [name, status, answer, line] of [
  ['the provider\'s limit', 429, 'busy', BUSY],
  ['any other failure', 502, 'failed', FAILED],
] as const) {
  test(`OF4 G0b card 4 = A (pin): after a click that ended in ${name}, the button and S2 stay, with the line beside them`, async () => {
    const { surface } = await clickTo(status, answer);
    assert.equal(readText(surface.button(BUTTON)), BUTTON, 'the button left');
    assert.equal(readText(byPart(surface, 'map-open-line')[0]), S2, 'S2 left');
    assert.equal(readText(byPart(surface, 'map-open-outcome')[0]), line);
    // Focus in the swept state (pin): the button stays here, so the status line takes no tabindex.
    assert.equal(attrOf(byPart(surface, 'map-open-outcome')[0], 'tabindex'), null, `the ${answer} status line carries a tabindex: ${surface.markup()}`);
    surface.unmount();
  });
}
