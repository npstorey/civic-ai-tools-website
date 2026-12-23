// UX-2 P3b-1 (#729), criteria 2 and 3: the composer's example row, and `/explore` on the shared box.
//
// CRITERION 2 (1B). The example row is P9's `ChipRow` (`src/components/ui/Page.tsx:93-99`): a `ui-chip-row` group,
// named by the pending word `CHIP_ROW_LABEL` (`composer/copy.ts`; read from the module, since it is not ruled),
// holding one `<button>` per offered example, in order, with no "·" between them (`QueryForm.tsx:437` drew one).
// `globals.css` resolves the class to `flex-wrap: nowrap` and `overflow-x: auto` (`Page.test.ts`'s read, reused). Since
// #868 the home row also carries `ui-chip-row--wrap` (ChipRow's `wrap`), which wraps it instead.
// A chip fills the box and sends nothing (`QueryForm.tsx:331-336`), so a chip reaches a run only through the box's
// submit: the reading behind "the second question" (`composer-dock.test.ts`).
//
// CRITERION 3 (1C). `/explore`'s "Try your own" renders the shared composer in place of its own `<input
// class="live-query-input">` and "Run" (`TraceControls.tsx:318-346`): the box and the arrow, no chips. The consent
// card renders once; after Allow the live run posts `/api/compare-stream` with `mcpOnly: true` and the first offered
// model, as today (`useLiveTrace.ts:350-351`); no first-time line renders there (relay 55, item c: a finished run
// shows "New query", not a box an answer sits beside), and the composer never docks.
//
// WHAT IS DRIVEN. The home page component and `/explore`'s diagram (`McpFlowDiagram`, its BPMN canvas stubbed), on
// the surface harness; the routes as `composer-dock.test.ts` answers them.
//
// WHAT MAKES IT ABLE TO FAIL. At the base no element carries `data-part="composer"`, the example row is a wrapping
// flex of `<span>`s with a "·" between chips, and `/explore` renders its own input and "Run".
//
// BLIND SPOTS, stated. No layout: one line at every width and the sideways scroll at 390 px were criterion 5's
// instrument's reads (CR), not this file's; since #868 every chip whole at 320, 390 and 1280 px is a headless Chrome
// read, not this file's.
//
// Run with: npm test

import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ComponentType } from 'react';
import {
  CONSENT_SURFACE_STUBS,
  SRC,
  h,
  installFetch,
  mount,
  registerSurfaceHooks,
  sessions,
  textOf,
  type HostElement,
  type Surface,
} from '../sources/surface-test-harness.ts';
import { attr, childrenOf, classesOf, cssRules, within } from '../ui/ui-test-helpers.ts';

registerSurfaceHooks({
  ...CONSENT_SURFACE_STUBS,
  // `/explore`'s BPMN canvas: a browser-only library and a stylesheet import.
  './BpmnViewer': 'export default function BpmnViewer() { return null; }',
});

for (const name of [
  'NYC_CHARTER_HOSTING', 'DATA_COMMONS_MCP_URL', 'DATA_COMMONS_API_KEY', 'MODEL_API_BASE_URL', 'VERCEL_ENV', 'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET', 'OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'NEXT_PUBLIC_ANALYTICS_SERVICE', 'NEXT_PUBLIC_ANALYTICS_ID',
  'APP_HOST', 'NEXTAUTH_URL', 'SITE_DEPLOYMENT_GUIDE_URL', 'NEXT_PUBLIC_CAPTURE_TRACES',
  'BOSTON_OPENCONTEXT_MCP_URL',
]) delete process.env[name];
process.env.SOCRATA_MCP_URL = 'https://socrata.fixture.example';
process.env.EXECUTOR_DRIVER = 'vercel-sandbox';

const ORIGIN = 'https://site.fixture.example';
const storage = new Map<string, string>();
const target = { addEventListener() {}, removeEventListener() {} };
Object.assign(globalThis as Record<string, unknown>, {
  window: {
    ...target,
    sessionStorage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => { storage.set(k, String(v)); }, removeItem: (k: string) => { storage.delete(k); } },
    location: { href: `${ORIGIN}/`, origin: ORIGIN, pathname: '/' },
    scrollTo() {},
    innerHeight: 852,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
  },
  document: { ...target, querySelector: () => null, querySelectorAll: () => [] },
});

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Json = Record<string, unknown>;
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;

const Home = (await load('app/(marketing)/page.tsx')).default as ComponentType;
const McpFlowDiagram = (await load('components/explore/McpFlowDiagram.tsx')).default as ComponentType;
const { CHIP_ROW_LABEL } = await load('components/composer/copy.ts');
const { offeredExampleQueries } = await load('lib/query-presentation.ts');
const { cancelConsentPauses } = await load('components/sources/useSourceConsent.ts');
const flowsRoute = await load('app/api/flows/route.ts');
const consentRoute = await load('app/api/sources/consent/route.ts');
const { consentInForce } = await load('lib/sources/consent-gate.ts');

const BOX_LABEL = 'Ask a question about open data';
const FIXTURE_MODEL = 'fixture/model';

// --- The answers (as composer-dock.test.ts gives them) -----------------------------------------------------------

interface Held { response: Response; push: (event: Json) => void; close: () => void }
let streams: Held[] = [];
function heldStream(): Held {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let closed = false;
  const body = new ReadableStream<Uint8Array>({ start(c) { controller = c; } });
  const enc = new TextEncoder();
  return {
    response: new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }),
    push: (event) => { if (!closed) { try { controller.enqueue(enc.encode(`data: ${JSON.stringify(event)}\n\n`)); } catch { closed = true; } } },
    close: () => { if (!closed) { closed = true; try { controller.close(); } catch { /* cancelled by its reader */ } } },
  };
}

let queries: Array<{ path: string; body: Json }> = [];
function queryRoute(routePath: string) {
  return async (request: Request): Promise<Response> => {
    const body = JSON.parse(await request.clone().text() || '{}') as Json;
    queries.push({ path: routePath, body });
    const decision = await consentInForce(request, sessions.server);
    if (!decision.ok) return new Response(JSON.stringify(decision.payload), { status: 403, headers: { 'Content-Type': 'application/json' } });
    const held = heldStream();
    streams.push(held);
    return held.response;
  };
}

function answers() {
  streams = [];
  queries = [];
  return installFetch(ORIGIN, {
    '/api/models': () => new Response(JSON.stringify({ models: [{ id: FIXTURE_MODEL, name: 'Fixture model' }, { id: 'fixture/second', name: 'Second fixture model' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    '/api/flows': () => flowsRoute.GET(),
    '/api/sources/consent': (request: Request) => (consentRoute[request.method] as (r: Request) => Promise<Response>)(request),
    '/api/compare-stream': queryRoute('/api/compare-stream'),
    '/api/query-notebook': queryRoute('/api/query-notebook'),
  });
}

const ANON = () => {
  sessions.server = null;
  sessions.client = { status: 'unauthenticated', data: null };
};

const mounted: Surface[] = [];
beforeEach(() => {
  storage.clear();
  sessions.rows.clear();
});
afterEach(() => {
  for (const s of streams) s.close();
  for (const p of mounted.splice(0)) p.unmount();
  cancelConsentPauses();
});

const settle = async (surface: Surface, ms = 50) => {
  await new Promise((resolve) => setTimeout(resolve, ms));
  await surface.settle();
};

async function mountPage(element: ReturnType<typeof h>): Promise<Surface> {
  const p = await mount(element);
  mounted.push(p);
  await settle(p);
  return p;
}

// --- Reading the page ------------------------------------------------------------------------------------------

const part = (el: HostElement): unknown => el.props['data-part'];

function composerOf(surface: Surface): HostElement {
  const found = surface.elements().filter((el) => part(el) === 'composer');
  assert.equal(found.length, 1, `expected one data-part="composer", found ${found.length}; the page reads: ${surface.text().slice(0, 300)}`);
  return found[0];
}

function boxIn(composer: HostElement): HostElement {
  const found = within(composer).filter((el) => el.type === 'textarea');
  assert.equal(found.length, 1, `expected one question box inside the composer, found ${found.length}`);
  return found[0];
}

// --- Criterion 2: the chip row ---------------------------------------------------------------------------------

test('criterion 2, the home page: the example row is a ui-chip-row named by the pending label, one <button> per offered example, in order, with no "·"', async () => {
  ANON();
  answers();
  const page = await mountPage(h(Home));
  const composer = composerOf(page);
  const rows = within(composer).filter((el) => classesOf(el).includes('ui-chip-row'));
  assert.equal(rows.length, 1, `ui-chip-row elements inside the composer: ${rows.length}`);
  const row = rows[0];
  assert.equal(attr(row, 'role'), 'group', 'the row is not a named group');
  assert.equal(attr(row, 'aria-label'), CHIP_ROW_LABEL, 'the row is not named by CHIP_ROW_LABEL');
  // #868 D1: a chip shows the suggestion's short label, never its full question.
  const offered = offeredExampleQueries(false, '') as Array<{ label: string; text: string }>;
  const expected = offered.map((e) => e.label);
  assert.ok(expected.length >= 2, 'premise: at least two offered examples, so a separator could appear');
  const kids = childrenOf(row);
  assert.deepEqual(kids.map((el) => el.type), expected.map(() => 'button'), `the row's children are not one <button> per example: ${JSON.stringify(kids.map((el) => el.type))}`);
  assert.deepEqual(kids.map((el) => textOf(el)), expected, 'the chips\' words, in order');
  for (const chip of kids) assert.equal(attr(chip, 'type'), 'button', `a chip is not type="button": ${textOf(chip)}`);
  assert.ok(!textOf(row).includes('·'), `the row carries a "·": ${textOf(row)}`);
  // Nothing else of the composer draws a separator between the chips either (the page's own "·" elsewhere, in the
  // band beneath the surface, is not the composer's).
  const outside = within(composer).filter((el) => !within(row).includes(el) && el.type === 'span' && textOf(el) === '·');
  assert.equal(outside.length, 0, `"·" separators in the composer outside the row: ${outside.length}`);
});

test('criterion 2: globals.css resolves ui-chip-row to flex-wrap: nowrap and overflow-x: auto', () => {
  const declared = cssRules('.ui-chip-row').join(';');
  assert.match(declared, /flex-wrap\s*:\s*nowrap/, 'globals.css: .ui-chip-row wraps');
  assert.match(declared, /overflow-x\s*:\s*auto/, 'globals.css: .ui-chip-row does not scroll sideways');
});

// #868, requirement 1: every suggested question under the home page's box is fully visible at 320, 390 and 1280 px.
// Measured in headless Chrome at `0ddb9c79` (production and a local build, the same boxes): the scrolling row showed
// only the first chip whole at 390 and 320, and at 320 "Restaurant inspection grades by NYC borough" (307 px) was wider
// than the row (272 px), so no scroll position showed it whole. The home row now opts into ChipRow's `wrap`, whose
// rules `Page.test.ts` reads. Where each chip lands is the browser's read; this row holds the shape. WHAT MAKES IT ABLE
// TO FAIL: at `0ddb9c79` the row carries `ui-chip-row` alone.
test('#868: the home page\'s example row wraps (ui-chip-row--wrap), so every chip shows in full without a sideways scroll', async () => {
  ANON();
  answers();
  const page = await mountPage(h(Home));
  const row = within(composerOf(page)).find((el) => classesOf(el).includes('ui-chip-row'));
  assert.ok(row, 'premise: a ui-chip-row inside the composer');
  assert.ok(classesOf(row!).includes('ui-chip-row--wrap'), `the home row does not wrap: [${classesOf(row!).join(' ')}]`);
});

// #868, the chip's accessible name: the label it shows (WCAG 2.5.3, label in name: a reader who speaks a control by
// the words they see reaches it), with the full question as its description, the words a click puts in the box.
test('#868: a chip is named by its label alone and described by its full question', async () => {
  ANON();
  answers();
  const page = await mountPage(h(Home));
  const row = within(composerOf(page)).find((el) => classesOf(el).includes('ui-chip-row'));
  assert.ok(row, 'no ui-chip-row inside the composer');
  const offered = offeredExampleQueries(false, '') as Array<{ label: string; text: string }>;
  const kids = childrenOf(row!);
  assert.equal(kids.length, offered.length, 'premise: one chip per offered suggestion');
  kids.forEach((chip, i) => {
    assert.equal(attr(chip, 'aria-label'), null, `"${offered[i].label}": an aria-label replaces the shown words`);
    assert.equal(attr(chip, 'aria-labelledby'), null, `"${offered[i].label}": aria-labelledby replaces the shown words`);
    assert.equal(textOf(chip), offered[i].label, 'the chip\'s name (its text)');
    assert.equal(attr(chip, 'title'), offered[i].text, `"${offered[i].label}": the full question is not its description`);
  });
});

test('criterion 2, the reading of "the second question": a chip fills the box with its full question and sends nothing', async () => {
  ANON();
  answers();
  const page = await mountPage(h(Home));
  const row = within(composerOf(page)).find((el) => classesOf(el).includes('ui-chip-row'));
  assert.ok(row, 'no ui-chip-row inside the composer');
  const first = childrenOf(row!)[0];
  const [example] = offeredExampleQueries(false, '') as Array<{ label: string; text: string }>;
  assert.equal(textOf(first), example.label, 'premise: the first chip shows the first label');
  await page.click(first);
  await settle(page);
  assert.equal(boxIn(composerOf(page)).props.value, example.text, 'the chip did not fill the box with its full question');
  assert.equal(queries.length, 0, 'a chip sent a question');
});

// #868 D2: a click selects the suggestion's portal (one with none would select "All portals", ''). Driven to the
// request: each chip, clicked on a fresh page and sent from the box, posts its full question and its portal. Able to
// fail: the Chicago chip after two NYC ones, on an instance with no default portal, where today's click sends ''.
test('#868 D2: each chip\'s send posts its full question and its portal', async () => {
  ANON();
  const offered = offeredExampleQueries(false, '') as Array<{ label: string; text: string; portal?: string }>;
  const sent: Array<[string, unknown, unknown]> = [];
  for (let i = 0; i < offered.length; i++) {
    answers();
    const page = await mountPage(h(Home));
    const row = within(composerOf(page)).find((el) => classesOf(el).includes('ui-chip-row'));
    assert.ok(row, 'no ui-chip-row inside the composer');
    await page.click(childrenOf(row!)[i]);
    await settle(page);
    const forms = page.elements().filter((el) => el.type === 'form' && within(el).includes(boxIn(composerOf(page))));
    assert.equal(forms.length, 1, 'premise: one form holds the box');
    await page.submit(forms[0]);
    await settle(page);
    // The first send opens the consent card (criterion 3); a later one runs on the consent already given.
    if (page.buttons('Allow').length > 0) {
      await page.click(page.button('Allow'));
      await settle(page, 600);
    }
    assert.equal(queries.length, 1, `"${offered[i].label}": the send did not reach the route`);
    sent.push([offered[i].label, queries[0].body.query, queries[0].body.portal]);
    page.unmount();
    mounted.splice(mounted.indexOf(page), 1);
  }
  assert.deepEqual(sent, offered.map((e) => [e.label, e.text, e.portal ?? '']));
  assert.ok(new Set(sent.map((s) => s[2])).size >= 2, 'premise: at least two distinct portals sent, so a stale selection would show');
});

// --- Criterion 3: /explore -------------------------------------------------------------------------------------

async function openLive(page: Surface): Promise<void> {
  await page.click(page.button('Try your own'));
  await settle(page);
}

test('criterion 3, /explore: "Try your own" renders the shared composer (the box and the arrow, no chips), and no input.live-query-input and no "Run"', async () => {
  ANON();
  answers();
  const page = await mountPage(h(McpFlowDiagram));
  await openLive(page);
  const composer = composerOf(page);
  const box = boxIn(composer);
  assert.equal(box.props['aria-label'], BOX_LABEL, 'the shared box\'s accessible name');
  assert.equal(within(composer).filter((el) => el.type === 'button' && el.props.type === 'submit').length, 1, 'the composer has no one submit control (the arrow)');
  assert.equal(within(composer).filter((el) => classesOf(el).includes('ui-chip-row') || part(el) === 'chip-row').length, 0, '/explore\'s composer carries chips');
  assert.equal(page.elements().filter((el) => el.type === 'input' && classesOf(el).includes('live-query-input')).length, 0, 'the old live input is still rendered');
  assert.equal(page.buttons('Run').length, 0, 'the old "Run" button is still rendered');
});

test('criterion 3, /explore: a submit shows the consent card once; after Allow the live run posts /api/compare-stream with mcpOnly and the first offered model; no first-time line, and no dock, after the run finishes', async () => {
  ANON();
  answers();
  const page = await mountPage(h(McpFlowDiagram));
  await openLive(page);
  const composer = composerOf(page);
  await page.type(boxIn(composer), 'Most common 311 complaints in Brooklyn');
  const forms = page.elements().filter((el) => el.type === 'form' && within(el).includes(boxIn(composerOf(page))));
  assert.equal(forms.length, 1, `forms holding the box: ${forms.length}`);
  assert.equal(page.elements().filter((el) => el.type === 'form').length, 1, 'the page has more than one <form>');
  await page.submit(forms[0]);
  await settle(page);
  assert.equal(queries.length, 0, 'the question was sent before the card was answered');
  assert.equal(page.buttons('Allow').length, 1, `the consent card is not shown once: ${page.buttons('Allow').length} Allow buttons`);
  assert.equal(page.elements().filter((el) => part(el) === 'consent-card').length, 1, 'data-part="consent-card" is not rendered once');

  await page.click(page.button('Allow'));
  await settle(page, 600);
  assert.equal(queries.length, 1, `requests to a query route after Allow: ${queries.length}`);
  assert.equal(queries[0].path, '/api/compare-stream', 'the live run went elsewhere');
  assert.equal(queries[0].body.mcpOnly, true, 'the live run is not mcpOnly');
  assert.equal(queries[0].body.model, FIXTURE_MODEL, 'the live run did not send the first offered model');

  const stream = streams[0];
  assert.ok(stream, 'premise: the run was served');
  stream.push({ type: 'complete', panel: 'withMcp', data: { content: 'A fixture answer.', duration_ms: 1, tools_called: [] } });
  stream.close();
  await settle(page);
  assert.equal(page.elements().filter((el) => part(el) === 'first-time-line').length, 0, 'a first-time line on /explore');
  assert.ok(!page.text().includes('A new question replaces this answer'), 'X24\'s words on /explore');
  for (const el of page.elements().filter((x) => part(x) === 'composer')) {
    assert.ok(!classesOf(el).includes('composer--docked'), 'the composer docked on /explore');
  }
});
