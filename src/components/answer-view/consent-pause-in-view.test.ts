// R9 P1, criteria 1 and 3 (#672, #668): a reader who is asked sees the
// question; Cancel on /explore ends it.
//
// CRITERION 1 (#672). When a holding pause arrives, the surface that owns the
// question box brings the run's step card into view (`scrollIntoView`, with
// `behavior: 'auto'` when the reader asked for reduced motion) and renders a
// compact prompt with the two equal buttons while the pause is open and
// unanswered: gone after a decision, after the hold ends, and when no pause
// is open. The source row's own copy does not change. Since UX-2 P4b the
// row is the Settings overlay's (the owner removed the Sources panel, #729
// comment 6728493444): the tests that read a row mount the overlay over the
// page, as its intercepted route mounts it.
//
// WHERE THE PROMPT SITS, measured (local dev server, headless Chrome, a held
// stream, at main ce77dcf): on the home page the submit scroll
// (`QuerySurface`, the results area to the viewport's top) leaves the question
// box above the viewport when a pause arrives (its top at -397 px at 390 px
// wide, -289 px at 1280 px), so a prompt under the question box would be out
// of view; the prompt sits at the top of the answer area, the part of the page
// the reader is looking at. Since UX-2 P3b-1 leg H the box docks at the send
// (plan v3, #729 6825049451): on the home page and /ask the prompt sits in the
// answer area, before the run's steps and ahead of the docked box, which follows
// the results. On /explore the question row stays in view, and the prompt sits
// under it.
//
// AMENDMENT 3 (the owner's preview read, the seat's ruling). At 393 x 852 the
// page's own scroll to the step card took the prompt 237 px above the
// viewport. Now nothing scrolls when the prompt is already in the viewport
// (below the sticky header) when the pause arrives; when it is not, the
// PROMPT is scrolled into view (`block: 'nearest'`), never the card. The
// harness has no layout, so the prompt's box and the viewport's height are
// stubbed here, and the assertion reads the scroll target and the no-scroll
// condition.
//
// CRITERION 3 (#668), the client half: on /explore, Cancel during a hold ends
// the step card and the source row's card (the server half, a hold that ends
// when its reader's stream is gone, is `src/app/api/consent-pause-driven.test.ts`).
//
// WHAT IS DRIVEN. The three real feeds, each through the real page component
// on R6's surface harness, as `consent-step-surfaces-driven.test.ts` drives
// them: the home page (`useStreamingComparison` → `ProgressLog`), `/ask` in
// notebook mode (`useNotebookStream` → the step view), `/explore`
// (`McpFlowDiagram` → `useLiveTrace` → `ProgressLog`). The harness attaches no
// refs and has no DOM, so `document.querySelectorAll` is answered here from
// the page's own rendered elements (attribute selectors only), and each
// element it returns records the `scrollIntoView` call made on it: the
// assertion reads which rendered element was scrolled, not that a call was
// made.
//
// Run with: npm test

import { afterEach, test } from 'node:test';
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

registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS, './BpmnViewer': 'export default function BpmnViewer() { return null; }' });

for (const name of [
  'NYC_CHARTER_HOSTING', 'DATA_COMMONS_MCP_URL', 'DATA_COMMONS_API_KEY', 'MODEL_API_BASE_URL', 'VERCEL_ENV', 'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET', 'OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'NEXT_PUBLIC_ANALYTICS_SERVICE', 'NEXT_PUBLIC_ANALYTICS_ID',
  'APP_HOST', 'NEXTAUTH_URL', 'SITE_DEPLOYMENT_GUIDE_URL', 'NEXT_PUBLIC_CAPTURE_TRACES',
]) delete process.env[name];
process.env.SOCRATA_MCP_URL = 'https://socrata.fixture.example';
process.env.BOSTON_OPENCONTEXT_MCP_URL = 'https://boston.fixture.example/mcp';
process.env.EXECUTOR_DRIVER = 'vercel-sandbox';

// --- A document answered from the page's own elements ---------------------------------------

interface Scroll { element: HostElement; options: unknown }
const scrolls: Scroll[] = [];
let page: Surface | null = null;
let reducedMotion = false;
const mediaQueries: string[] = [];
/** The viewport's height, and where the prompt sits in it (Amendment 3): in view unless a test says otherwise. */
let viewportHeight = 852;
const IN_VIEW = { top: 120, bottom: 160 };
let promptBox: { top: number; bottom: number } = IN_VIEW;
/** Leg H fix 2: the docked composer's bar, where a test places it (sticky at the window's bottom); out of view otherwise. */
const NO_BAR = { top: 0, bottom: 0 };
let barBox: { top: number; bottom: number } = NO_BAR;
/** The window's own scrolls (`scrollBy`), recorded: the prompt brought out from under the docked bar. */
const windowScrolls: Array<{ top?: number; behavior?: string }> = [];
/** What `document` hands back for a rendered element: its scroll, recorded, and its box (the prompt's and the bar's as stubbed). */
const nodeFor = (element: HostElement) => ({
  scrollIntoView: (options: unknown) => { scrolls.push({ element, options }); },
  getBoundingClientRect: () => {
    const box = element.props['data-part'] === 'consent-pause-prompt' ? promptBox : element.props['data-part'] === 'composer-bar' ? barBox : { top: 0, bottom: 0 };
    return { ...box, left: 0, right: 0, width: 0, height: box.bottom - box.top, x: 0, y: box.top };
  },
});

/** The docked composer's bar: a `composer-bar` inside a composer carrying `composer--docked`. */
const DOCKED_BAR = '.composer--docked > .composer-bar';
function dockedBars(): HostElement[] {
  const docked = (page?.elements() ?? []).filter((el) => el.props['data-part'] === 'composer' && String(el.props.className ?? '').split(/\s+/).includes('composer--docked'));
  return docked.flatMap((c) => [...within(c.props.children)].filter((el) => el.props['data-part'] === 'composer-bar'));
}

/** `[a="b"][c="d"]` → the rendered elements whose props carry every pair; the docked bar's selector, its bar. Anything else matches nothing. */
function select(selector: string): HostElement[] {
  if (selector === DOCKED_BAR) return dockedBars();
  const pairs = [...selector.matchAll(/\[([\w-]+)="([^"]*)"\]/g)].map((m) => [m[1], m[2]] as const);
  if (pairs.length === 0 || pairs.map(([k, v]) => `[${k}="${v}"]`).join('') !== selector.replace(/\s+/g, '')) return [];
  return (page?.elements() ?? []).filter((el) => pairs.every(([k, v]) => el.props[k] === v));
}

const ORIGIN = 'https://site.fixture.example';
const storage = new Map<string, string>();
const target = { addEventListener() {}, removeEventListener() {} };
Object.assign(globalThis as Record<string, unknown>, {
  window: {
    ...target,
    sessionStorage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => { storage.set(k, String(v)); }, removeItem: (k: string) => { storage.delete(k); } },
    location: { href: `${ORIGIN}/`, origin: ORIGIN, pathname: '/' },
    scrollTo() {},
    scrollBy: (options: { top?: number; behavior?: string }) => { windowScrolls.push(options); },
    get innerHeight() { return viewportHeight; },
    matchMedia: (query: string) => {
      mediaQueries.push(query);
      return { matches: query === '(prefers-reduced-motion: reduce)' && reducedMotion, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
    },
  },
  document: {
    ...target,
    querySelectorAll: (selector: string) => select(selector).map(nodeFor),
    querySelector: (selector: string) => {
      const [element] = select(selector);
      return element ? nodeFor(element) : null;
    },
  },
});

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Json = Record<string, unknown>;
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;

// E8 (S6 B3): the subject is the pause's mechanics at or below 12 sources, which the eight keep; the count is not.
(await load('lib/mcp/inventory-test-helpers.ts')).admitTheEight();

const Home = (await load('app/(marketing)/page.tsx')).default as ComponentType;
const QuerySurface = (await load('components/shared/QuerySurface.tsx')).default as ComponentType<Record<string, unknown>>;
const McpFlowDiagram = (await load('components/explore/McpFlowDiagram.tsx')).default as ComponentType;
const SettingsOverlay = (await load('components/settings/SettingsOverlay.tsx')).default as ComponentType<Record<string, unknown>>;
/** The page with the Settings overlay open over it: since the panel's removal, the overlay holds the source rows. */
const withSettings = (page: ReturnType<typeof h>) => h('div', null, page, h(SettingsOverlay, { mount: 'intercepted' }));
const flowsRoute = await load('app/api/flows/route.ts');
const consentRoute = await load('app/api/sources/consent/route.ts');
const { buildFlowsStatement, statementHash } = await load('lib/flows/statement.ts');
/** The step card's sentences by name (S4 W2b): an assertion on an outcome reads it here, so it moves with the words. */
const STEP_TEXT = (await load('components/answer-view/ConsentStep.tsx')).CONSENT_STEP_TEXT as Record<string, unknown>;
/** The pause's own facts, which a row's "More about this source" carries while the pause is live (S4 W2b fix round 2). */
const PauseFacts = (await load('components/answer-view/ConsentStep.tsx')).PauseFacts as ComponentType<Record<string, unknown>>;

// --- The held stream and the answers ------------------------------------------------------------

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
    // A stream the reader cancelled (the browser's abort path, below) is closed already.
    close: () => { if (!closed) { closed = true; try { controller.close(); } catch { /* cancelled by its reader */ } } },
  };
}

let decisions: Json[] = [];
function answers() {
  streams = [];
  decisions = [];
  const held = () => { const s = heldStream(); streams.push(s); return s.response; };
  return installFetch(ORIGIN, {
    '/api/models': () => new Response(JSON.stringify({ models: [{ id: 'fixture/model', name: 'Fixture model' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    '/api/flows': () => flowsRoute.GET(),
    '/api/sources/consent/decision': async (request: Request) => {
      if (request.method === 'GET') return new Response(JSON.stringify({ routing: 'in-loop', store: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      const body = JSON.parse(await request.text()) as Json;
      decisions.push(body);
      return new Response(JSON.stringify({ decision: body.decision, sourceId: 'boston-opencontext' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    },
    '/api/sources/consent': (request: Request) => (consentRoute[request.method] as (r: Request) => Promise<Response>)(request),
    '/api/compare-stream': held,
    '/api/query-notebook': held,
  });
}

const mounted: Surface[] = [];
afterEach(() => {
  for (const s of streams) s.close();
  for (const p of mounted.splice(0)) p.unmount();
  page = null;
  reducedMotion = false;
  scrolls.length = 0;
  promptBox = IN_VIEW;
  barBox = NO_BAR;
  windowScrolls.length = 0;
  viewportHeight = 852;
});
async function mountPage(element: ReturnType<typeof h>): Promise<Surface> {
  const p = await mount(element);
  mounted.push(p);
  page = p;
  return p;
}

const statement = await buildFlowsStatement();
const BOSTON = statement.sources.find((s: { sourceId: string }) => s.sourceId === 'boston-opencontext');
let run = 0;
const nextKey = () => `1e55${String(++run).padStart(4, '0')}0123456789abcdef01234567`;
const pauseOf = (key: string, holdMs = 60_000) => ({ key, source: BOSTON, outbound: [], links: statement.links, expiresAt: new Date(Date.now() + holdMs).toISOString(), entryExpiresAt: new Date(Date.now() + 600_000).toISOString(), holds: true });
const PAUSE_LINE = 'Waiting for your answer about Boston OpenContext, which is set to Ask first';
const LOAD_START = { message: 'Loading the Boston OpenContext source', phase: 'tool_start', iteration: 1, args: { alias: 'boston_opencontext' }, toolName: 'load_source', operationType: 'load_source' };
const LOAD_DONE = { message: 'Loaded the Boston OpenContext source', phase: 'tool_complete', iteration: 1, duration_ms: 3000, toolName: 'load_source', operationType: 'load_source' };
const QUESTION = 'How many service requests did Boston record in 2025?';

async function consentWith(states: Record<string, string>): Promise<void> {
  const written = await fetch('/api/sources/consent', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ states: Object.fromEntries(statement.sources.map((s: { sourceId: string }) => [s.sourceId, states[s.sourceId] ?? 'on'])), flowsVersion: statementHash(statement) }),
  });
  assert.equal(written.status, 200, 'premise: the consent was written');
}

const ANON = () => {
  sessions.server = null;
  sessions.client = { status: 'unauthenticated', data: null };
};
const SIGNED_IN_DB = () => {
  sessions.server = { user: { id: 'gh-fixture-account', dbId: '99999999-9999-4999-8999-999999999999' } };
  sessions.client = { status: 'authenticated', data: { user: { name: 'Fixture' } } };
  sessions.rows.clear();
};

// --- Reading the page ------------------------------------------------------------------------------

function* within(node: unknown): Generator<HostElement> {
  if (Array.isArray(node)) { for (const c of node) yield* within(c); return; }
  if (node === null || typeof node !== 'object' || !('props' in (node as object))) return;
  const el = node as HostElement;
  if (typeof el.type === 'string') yield el;
  yield* within((el.props as { children?: unknown }).children);
}
const buttonsIn = (el: HostElement) => [...within(el.props.children)].filter((x) => x.type === 'button');
const labels = (el: HostElement) => buttonsIn(el).map((b) => textOf(b));

function rowElements(surface: Surface): Set<unknown> {
  const inRow = new Set<unknown>();
  for (const row of surface.elements().filter((el) => el.props['data-source'] !== undefined)) for (const el of within(row)) inRow.add(el);
  return inRow;
}
/** The consent cards in the run's steps (never one in a Sources panel row). */
function stepCards(surface: Surface): HostElement[] {
  const inRow = rowElements(surface);
  return surface.elements().filter((el) => el.props['data-part'] === 'consent-step' && !inRow.has(el));
}
function rowCards(surface: Surface): HostElement[] {
  const inRow = rowElements(surface);
  return surface.elements().filter((el) => el.props['data-part'] === 'consent-step' && inRow.has(el));
}
const prompts = (surface: Surface) => surface.elements().filter((el) => el.props['data-part'] === 'consent-pause-prompt');
const summary = (surface: Surface) => JSON.stringify({ prompts: prompts(surface).map((p) => textOf(p)), steps: stepCards(surface).map((c) => labels(c)), rows: rowCards(surface).map((c) => labels(c)) });

const settle = async (surface: Surface, ms = 50) => {
  await new Promise((resolve) => setTimeout(resolve, ms));
  await surface.settle();
};
/** Long enough for the surface's deferred scroll (it waits for the card to render, as the results scroll does). */
const SCROLL_WAIT = 250;

function onePrompt(surface: Surface, where: string): HostElement {
  const found = prompts(surface);
  assert.equal(found.length, 1, `${where}: expected one compact prompt, found ${found.length}: ${summary(surface)}`);
  return found[0];
}

/** The pause's answers during the hold at twelve or fewer sources (S4 W2b: S100, then S96). */
const PAUSE_LABELS = ['Enable', "Don't enable", 'Enable all data sources'];

/** The prompt names the source and offers Enable and Don't enable, equal in style, then Enable all data sources (UX-2 P4b; S4 W2b), with the card's own words. */
function assertPrompt(prompt: HostElement, where: string): void {
  const text = textOf(prompt);
  // Moved by S4 W2b (npstorey/civic-ai-tools#335): the heading S146, and S100 and S96.
  assert.ok(text.startsWith('The AI has asked to use Boston OpenContext. Nothing has been sent to it yet.'), `${where}: the prompt reads: ${text}`);
  const buttons = buttonsIn(prompt);
  assert.deepEqual(buttons.map((b) => textOf(b)), PAUSE_LABELS, `${where}: the prompt's buttons`);
  assert.deepEqual(buttons[0].props.style, buttons[1].props.style, `${where}: the prompt's two buttons are styled differently`);
}

/** Document order: `a` comes before `b` in the page's elements (each read from the last render). */
function before(surface: Surface, a: HostElement, b: HostElement): boolean {
  const all = surface.elements();
  return all.indexOf(a) >= 0 && all.indexOf(a) < all.indexOf(b);
}
/** The question box as the last render has it (an element read before a re-render is not in it). */
const questionBox = (surface: Surface) => surface.elements().find((el) => el.type === 'textarea' && el.props['aria-label'] === 'Ask a question about open data')!;

/**
 * Leg H (dock at send): the prompt sits in the answer area (the results block under the run's heading), before the
 * run's steps, and ahead of the docked box, which follows the results.
 */
function assertPromptInAnswerArea(surface: Surface, prompt: HostElement, heading: string, where: string): void {
  const h2 = surface.elements().find((el) => el.type === 'h2' && textOf(el) === heading);
  assert.ok(h2, `${where}: premise: the run's heading "${heading}"`);
  const block = surface.elements().find((el) => (Array.isArray(el.props.children) ? el.props.children : [el.props.children]).includes(h2));
  assert.ok(block && [...within(block.props.children)].includes(prompt), `${where}: the prompt is not in the answer area`);
  assert.ok(before(surface, prompt, stepCards(surface)[0]), `${where}: the prompt does not come before the run's steps`);
  const composer = surface.elements().find((el) => el.props['data-part'] === 'composer');
  assert.ok(composer && String(composer.props.className ?? '').split(/\s+/).includes('composer--docked'), `${where}: the composer is not docked while the run streams (leg H: it docks at the send)`);
  assert.ok(before(surface, prompt, questionBox(surface)), `${where}: the prompt does not come ahead of the docked box`);
}

const describeScrolls = (made: Scroll[]) => JSON.stringify(made.map((m) => ({ part: m.element.props['data-part'], options: m.options })));

/** Amendment 3: the prompt was already in the viewport when the pause arrived, so the page did not move at all. */
function assertNoScroll(from: number, where: string): void {
  const made = scrolls.slice(from);
  assert.equal(made.length, 0, `${where}: the page scrolled while the prompt was in view: ${describeScrolls(made)}`);
}

/** Amendment 3: the prompt was out of view, so the one scroll made since `from` brought the PROMPT in (never the card). */
function assertScrolledToPrompt(from: number, behavior: 'smooth' | 'auto', where: string): void {
  const made = scrolls.slice(from);
  assert.equal(made.length, 1, `${where}: expected one scroll, to the prompt: ${describeScrolls(made)}`);
  assert.equal(made[0].element.props['data-part'], 'consent-pause-prompt', `${where}: the scroll went to ${describeScrolls(made)}`);
  assert.equal((made[0].options as { block?: string }).block, 'nearest', `${where}: the scroll's block`);
  assert.equal((made[0].options as { behavior?: string }).behavior, behavior, `${where}: the scroll's behavior`);
}

async function askOnQueryForm(surface: Surface): Promise<HostElement> {
  const box = surface.elements().find((el) => el.type === 'textarea' && el.props['aria-label'] === 'Ask a question about open data');
  assert.ok(box, 'premise: no question box');
  await surface.type(box!, QUESTION);
  await surface.submit(surface.elements().find((el) => el.type === 'form' && surface.elements().some((x) => x.type === 'textarea'))!);
  return box!;
}

async function askOnExplore(surface: Surface): Promise<void> {
  await surface.click(surface.button('Try your own'));
  // UX-2 P3b-1: /explore's question box is the shared composer's, found by its accessible name.
  const box = surface.elements().find((el) => el.type === 'textarea' && el.props['aria-label'] === 'Ask a question about open data');
  assert.ok(box, 'premise: no live question box');
  await surface.type(box!, QUESTION);
  await surface.submit(surface.elements().find((el) => el.type === 'form')!);
  await settle(surface, 600);
}

/** The Boston row's text with its card's text taken out: the row's own copy. */
function rowCopy(surface: Surface): string {
  const row = surface.elements().find((el) => el.props['data-source'] === 'boston-opencontext');
  assert.ok(row, 'premise: no Boston row');
  let text = textOf(row!);
  for (const card of [...within(row!.props.children)].filter((el) => el.props['data-part'] === 'consent-step')) text = text.replace(textOf(card), '');
  // The space the harness's text puts between the row's last line and the card goes with the card.
  return text.trimEnd();
}

// --- Criterion 1: the home page ----------------------------------------------------------------------

for (const [reduced, out] of [[false, false], [false, true], [true, true]] as const) {
  test(`criterion 1, the home page (a comparison surface)${reduced ? ', reduced motion' : ''}: ${out ? `the prompt above the viewport (-237 px at 393 x 852, the owner's read) is scrolled into view (${reduced ? 'auto' : 'smooth'}), never the card` : 'the prompt in the viewport: nothing scrolls'}; the compact prompt offers both buttons until a decision; leg H (dock at send): the prompt sits in the answer area, before the run's steps and ahead of the docked box`, async () => {
    ANON();
    answers();
    reducedMotion = reduced;
    if (out) { viewportHeight = 852; promptBox = { top: -237, bottom: -203 }; }
    await consentWith({ 'boston-opencontext': 'ask-first' });
    const p = await mountPage(withSettings(h(Home)));
    await askOnQueryForm(p);
    const stream = streams[0];
    assert.ok(stream, 'premise: the question was sent');
    await settle(p, SCROLL_WAIT);
    const rowBefore = rowCopy(p);
    stream.push({ type: 'progress', panel: 'withMcp', message: 'Reading your question...', phase: 'analyze' });
    stream.push({ type: 'progress', panel: 'withMcp', ...LOAD_START });
    await settle(p);
    assert.equal(prompts(p).length, 0, `a prompt before any pause: ${summary(p)}`);
    const from = scrolls.length;
    const key = nextKey();
    const pause = pauseOf(key);
    stream.push({ type: 'progress', panel: 'withMcp', message: PAUSE_LINE, phase: 'consent_pause', pause });
    await settle(p, SCROLL_WAIT);
    if (out) assertScrolledToPrompt(from, reduced ? 'auto' : 'smooth', 'the home page');
    else assertNoScroll(from, 'the home page');
    if (reduced) assert.ok(mediaQueries.includes('(prefers-reduced-motion: reduce)'), 'the reduced-motion query was never read');
    const prompt = onePrompt(p, 'the home page');
    assertPrompt(prompt, 'the home page');
    // Leg H: in the answer area, before the run's steps, ahead of the docked box.
    assertPromptInAnswerArea(p, prompt, 'Results', 'the home page');
    // The source row's own copy (the Settings overlay's row since UX-2 P4b) is byte-identical but for the card and, at the
    // end of its "More about this source", the pause's own facts (S4 W2b fix round 2: the row's card carries no
    // disclosure, so the row's carries them). Any other change to the row's copy still fails here.
    assert.equal(rowCopy(p), `${rowBefore} ${textOf(h(PauseFacts, { pause }))}`, 'the row\'s copy changed when the pause arrived');
    // A decision from the prompt posts the pause's own key; then the prompt goes and the card shows the outcome.
    await p.click(buttonsIn(prompt)[0]);
    await settle(p);
    assert.deepEqual(decisions, [{ key, decision: 'allow' }], 'the prompt did not post the pause\'s own key');
    assert.equal(prompts(p).length, 0, `the prompt stays after a decision: ${summary(p)}`);
    assert.deepEqual(labels(stepCards(p)[0]), [], 'the step card keeps its buttons after the prompt\'s decision');
    assert.equal(scrolls.length - from, out ? 1 : 0, 'a second scroll for the same pause');
    stream.close();
  });
}

// --- Criterion 1: /ask, notebook mode -------------------------------------------------------------------

test('criterion 1, /ask (the executed run): a holding pause shows the prompt, in view, with no scroll; leg H (dock at send): it sits in the answer area, before the run\'s steps and ahead of the docked box; a later line of the run (the hold over) takes the prompt away', async () => {
  SIGNED_IN_DB();
  answers();
  await consentWith({ 'boston-opencontext': 'ask-first' });
  const p = await mountPage(h(QuerySurface, { presentation: 'answer-first', defaultMode: 'notebook' }));
  await askOnQueryForm(p);
  const stream = streams[0];
  assert.ok(stream, 'premise: the question was sent');
  await settle(p, SCROLL_WAIT);
  stream.push({ type: 'phase', name: 'A', message: 'Discovering datasets…' });
  stream.push({ type: 'phase_a_progress', ...LOAD_START });
  await settle(p);
  assert.equal(prompts(p).length, 0, `a prompt before any pause: ${summary(p)}`);
  const from = scrolls.length;
  stream.push({ type: 'phase_a_progress', message: PAUSE_LINE, phase: 'consent_pause', pause: pauseOf(nextKey()) });
  await settle(p, SCROLL_WAIT);
  assertNoScroll(from, '/ask');
  const prompt = onePrompt(p, '/ask');
  assertPrompt(prompt, '/ask');
  assertPromptInAnswerArea(p, prompt, 'Answer', '/ask');
  stream.push({ type: 'phase_a_progress', ...LOAD_DONE });
  await settle(p);
  assert.equal(prompts(p).length, 0, `the prompt stays after the run moved past the pause: ${summary(p)}`);
  stream.close();
});

// --- Leg H fix 2: the prompt clears the docked bar ----------------------------------------------------------
//
// Since leg H the composer docks at the send, so while a run streams its bar (sticky, bottom 0) covers the window's
// bottom. A prompt whose lower part lies under the bar, or below the window, is not in view: the visible bottom is the
// bar's top. The prompt is brought out from under it by a scroll of the window (`scrollBy`) that puts its bottom above
// the bar's top. The harness has no layout, so the boxes are stubbed (an 844 px window, the bar from 766 to 844, as
// the instrument measures it at 1280) and the assertion reads the scroll made.

for (const [where, box] of [
  ['has its lower part under the bar', { top: 730, bottom: 790 }],
  ['lies below the window', { top: 900, bottom: 960 }],
] as const) {
  test(`leg H fix 2, the home page (docked at the send): a pause whose prompt ${where} scrolls the window so the whole prompt is above the docked bar`, async () => {
    ANON();
    answers();
    await consentWith({ 'boston-opencontext': 'ask-first' });
    const p = await mountPage(withSettings(h(Home)));
    await askOnQueryForm(p);
    const stream = streams[0];
    assert.ok(stream, 'premise: the question was sent');
    await settle(p, SCROLL_WAIT);
    assert.equal(dockedBars().length, 1, 'premise: the composer is docked while the run streams');
    stream.push({ type: 'progress', panel: 'withMcp', message: 'Reading your question...', phase: 'analyze' });
    stream.push({ type: 'progress', panel: 'withMcp', ...LOAD_START });
    await settle(p);
    viewportHeight = 844;
    barBox = { top: 766, bottom: 844 };
    promptBox = box;
    const from = scrolls.length;
    stream.push({ type: 'progress', panel: 'withMcp', message: PAUSE_LINE, phase: 'consent_pause', pause: pauseOf(nextKey()) });
    await settle(p, SCROLL_WAIT);
    onePrompt(p, `a prompt that ${where}`);
    const made = windowScrolls.filter((x) => typeof x.top === 'number');
    assert.equal(made.length, 1, `a prompt that ${where} was not brought out from under the docked bar: window scrolls ${JSON.stringify(windowScrolls)}, element scrolls ${describeScrolls(scrolls.slice(from))}`);
    const bottomAfter = box.bottom - made[0].top!;
    const topAfter = box.top - made[0].top!;
    assert.ok(bottomAfter <= barBox.top, `after the scroll the prompt's bottom (${bottomAfter}) is under the bar's top (${barBox.top})`);
    assert.ok(topAfter >= 80, `after the scroll the prompt's top (${topAfter}) is under the header's 80 px`);
    assert.equal(made[0].behavior, 'smooth', 'the scroll\'s behavior');
    stream.close();
  });
}

// --- Criterion 1: the hold's end on the clock --------------------------------------------------------------

test('criterion 1, the home page: the prompt goes when the hold\'s time is up, with no further line of the run', async () => {
  ANON();
  answers();
  await consentWith({ 'boston-opencontext': 'ask-first' });
  const p = await mountPage(h(Home));
  await askOnQueryForm(p);
  const stream = streams[0];
  stream.push({ type: 'progress', panel: 'withMcp', ...LOAD_START });
  stream.push({ type: 'progress', panel: 'withMcp', message: PAUSE_LINE, phase: 'consent_pause', pause: pauseOf(nextKey(), 400) });
  await settle(p);
  assert.equal(prompts(p).length, 1, `no prompt while the hold is open: ${summary(p)}`);
  await settle(p, 600);
  assert.equal(prompts(p).length, 0, `the prompt outlived the hold: ${summary(p)}`);
  stream.close();
});

// --- Criterion 1 and 3: /explore -------------------------------------------------------------------------------

test('criterion 1, /explore: a holding pause shows the prompt under the running question, in view, with no scroll; criterion 3: Cancel ends the step card, the row\'s card and the prompt', async () => {
  ANON();
  answers();
  await consentWith({ 'boston-opencontext': 'ask-first' });
  const p = await mountPage(withSettings(h(McpFlowDiagram)));
  await askOnExplore(p);
  const stream = streams[0];
  assert.ok(stream, 'premise: the question was sent');
  stream.push({ type: 'progress', panel: 'withMcp', message: 'Reading your question...', phase: 'analyze' });
  stream.push({ type: 'progress', panel: 'withMcp', ...LOAD_START });
  await settle(p);
  assert.equal(prompts(p).length, 0, `a prompt before any pause: ${summary(p)}`);
  const from = scrolls.length;
  stream.push({ type: 'progress', panel: 'withMcp', message: PAUSE_LINE, phase: 'consent_pause', pause: pauseOf(nextKey()) });
  await settle(p, SCROLL_WAIT);
  assertNoScroll(from, '/explore');
  const prompt = onePrompt(p, '/explore');
  assertPrompt(prompt, '/explore');
  const cancel = p.button('Cancel');
  assert.ok(before(p, cancel, prompt) && before(p, prompt, stepCards(p)[0]), '/explore: the prompt is not between the running question and the run\'s steps');
  // UX-2 HG (D3 A): during the hold the prompt holds the answers, and the step card none.
  assert.deepEqual(labels(prompt), PAUSE_LABELS, 'premise: the prompt offers the buttons during the hold');
  assert.deepEqual(labels(stepCards(p)[0]), [], 'premise: the step card offers none during the hold');

  // Criterion 3: Cancel during the hold.
  await p.click(cancel);
  await settle(p);
  assert.equal(prompts(p).length, 0, `the prompt stays after Cancel: ${summary(p)}`);
  for (const card of stepCards(p)) assert.deepEqual(labels(card), [], `a step card keeps its buttons after Cancel: ${summary(p)}`);
  // The Settings overlay's row (it was /explore's Sources panel, shown again once cancelled) carries no card that can still be answered.
  assert.ok(p.elements().some((el) => el.props['data-source'] === 'boston-opencontext'), 'premise: the Settings overlay shows no Boston row after Cancel');
  for (const card of rowCards(p)) assert.deepEqual(labels(card), [], `the row's card keeps its buttons after Cancel: ${summary(p)}`);
  assert.equal(decisions.length, 0, 'Cancel posted a decision');
  stream.close();
});

// --- Amendment 3, criterion 3: Cancel on the browser's abort path ---------------------------------------

/**
 * The harness's `fetch` drops the request's signal, so its streams never see
 * an abort. A browser's does not: aborting the request errors the response
 * body with an AbortError, and the SSE client's read loop then ends through
 * its `finally` (`onComplete`) before the promise's rejection is caught. This
 * wraps the streaming routes' answers so an abort does the same here.
 */
function abortLikeABrowser(): void {
  const inner = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const signal = init?.signal ?? undefined;
    const path = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, ORIGIN).pathname;
    if (!signal || !/^\/api\/(compare-stream|query-notebook)$/.test(path)) return inner(input, init);
    if (signal.aborted) throw new DOMException('The operation was aborted.', 'AbortError');
    const response = await inner(input, init);
    const reader = response.body!.getReader();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        signal.addEventListener('abort', () => {
          try { controller.error(new DOMException('The operation was aborted.', 'AbortError')); } catch { /* already closed */ }
          void reader.cancel().catch(() => {});
        }, { once: true });
      },
      async pull(controller) {
        const { value, done } = await reader.read();
        if (done) controller.close();
        else controller.enqueue(value);
      },
    });
    return new Response(body, { status: response.status, headers: response.headers });
  }) as typeof fetch;
}

test('criterion 3, /explore on the browser\'s abort path (Amendment 3, the owner\'s preview read): Cancel during a hold reads cancelled, not "Connection lost"; the step card and the row lose their buttons; the bus entry has ended', async () => {
  ANON();
  answers();
  abortLikeABrowser();
  await consentWith({ 'boston-opencontext': 'ask-first' });
  const p = await mountPage(withSettings(h(McpFlowDiagram)));
  await askOnExplore(p);
  const stream = streams[0];
  assert.ok(stream, 'premise: the question was sent');
  stream.push({ type: 'progress', panel: 'withMcp', ...LOAD_START });
  stream.push({ type: 'progress', panel: 'withMcp', message: PAUSE_LINE, phase: 'consent_pause', pause: pauseOf(nextKey()) });
  await settle(p, SCROLL_WAIT);
  // UX-2 HG (D3 A): during the hold the prompt holds the answers, and the step card none.
  assert.deepEqual(labels(onePrompt(p, '/explore')), PAUSE_LABELS, `premise: the prompt offers the buttons during the hold: ${summary(p)}`);
  assert.deepEqual(labels(stepCards(p)[0]), [], `premise: the step card offers none during the hold: ${summary(p)}`);
  await p.click(p.button('Cancel'));
  await settle(p, 200);
  const text = p.text();
  assert.ok(!text.includes('Connection lost before the query finished'), `Cancel reads as a lost connection: ${text.slice(0, 600)}`);
  assert.ok(text.includes('Query was cancelled.'), `the page does not say the query was cancelled: ${text.slice(0, 600)}`);
  for (const card of stepCards(p)) {
    assert.deepEqual(labels(card), [], `a step card keeps its buttons after Cancel: ${summary(p)}`);
    assert.ok(textOf(card).includes('This question is no longer waiting for an answer.'), `the step card after Cancel: ${textOf(card)}`);
  }
  assert.ok(p.elements().some((el) => el.props['data-source'] === 'boston-opencontext'), 'premise: the Settings overlay shows no Boston row after Cancel');
  assert.deepEqual(rowCards(p).map((c) => labels(c)).flat(), [], `the row's card offers an answer after Cancel: ${summary(p)}`);
  assert.equal(decisions.length, 0, 'Cancel posted a decision');
});

// --- Amendment 4, criterion 3: Cancel whatever the abort sets off, and a stream that ends on its own ------

/**
 * The owner's Safari read at 734ea6f (desktop /explore, Cancel during a hold) showed the "Connection
 * lost…" banner and the row's card still offering both answers in the hold's words; Not now there read
 * the in-hold sentence. Neither headless Chrome nor Playwright's WebKit 26.0 reproduced it. Two shapes
 * reach exactly that page on 734ea6f, and each is driven here:
 *   (1) the abort's consequences arrive inside `abort()`, before `cancel()`'s remaining lines: here the
 *       run's controller throws out of `abort()` after aborting, as an engine whose stream machinery
 *       throws while erroring the body would, so `cancel()` never reaches the bus or the cancelled state;
 *   (2) the run's stream ends on its own during the hold, with no abort: the banner is that path's own
 *       words, and nothing told the bus the hold was over.
 */
async function pausedOnExplore(): Promise<{ p: Surface; stream: Held }> {
  ANON();
  answers();
  abortLikeABrowser();
  await consentWith({ 'boston-opencontext': 'ask-first' });
  const p = await mountPage(withSettings(h(McpFlowDiagram)));
  await askOnExplore(p);
  const stream = streams[0];
  assert.ok(stream, 'premise: the question was sent');
  stream.push({ type: 'progress', panel: 'withMcp', ...LOAD_START });
  stream.push({ type: 'progress', panel: 'withMcp', message: PAUSE_LINE, phase: 'consent_pause', pause: pauseOf(nextKey()) });
  await settle(p, SCROLL_WAIT);
  // UX-2 HG (D3 A): during the hold the prompt holds the answers, and the step card none.
  assert.deepEqual(labels(onePrompt(p, '/explore')), PAUSE_LABELS, `premise: the prompt offers the buttons during the hold: ${summary(p)}`);
  assert.deepEqual(labels(stepCards(p)[0]), [], `premise: the step card offers none during the hold: ${summary(p)}`);
  return { p, stream };
}

test('criterion 3, /explore, Amendment 4 (1): Cancel during a hold when abort() itself throws: the page reads cancelled, and no card offers an answer', async () => {
  const { p } = await pausedOnExplore();
  // The run's controller already exists; its abort aborts, then throws, for the length of the click.
  const proto = AbortController.prototype as { abort: (reason?: unknown) => void };
  const nativeAbort = proto.abort;
  proto.abort = function abort(this: AbortController, reason?: unknown) {
    nativeAbort.call(this, reason);
    throw new TypeError('fixture: the body could not be errored');
  };
  try {
    await p.click(p.button('Cancel')).catch(() => { /* the handler threw, as the engine's abort did */ });
  } finally {
    proto.abort = nativeAbort;
  }
  await settle(p, 200);
  const text = p.text();
  assert.ok(!text.includes('Connection lost before the query finished'), `Cancel reads as a lost connection: ${text.slice(0, 400)}`);
  assert.ok(text.includes('Query was cancelled.'), `the page does not say the query was cancelled: ${text.slice(0, 400)}`);
  assert.deepEqual([...stepCards(p), ...rowCards(p)].map((c) => labels(c)).flat(), [], `a card offers an answer after Cancel: ${summary(p)}`);
});

test('criterion 3, /explore, Amendment 4 (2): the stream ends on its own during a hold: the hold is over, so the row\'s card reads the after-hold words, and Don\'t enable reads the after-hold sentence', async () => {
  const { p, stream } = await pausedOnExplore();
  stream.close();
  await settle(p, 200);
  assert.ok(p.text().includes('Connection lost before the query finished'), 'premise: the page does not read as a lost connection');
  const [row] = rowCards(p);
  assert.ok(row, `premise: the row shows no card for the pause after the drop: ${summary(p)}`);
  assert.ok(!textOf(row).includes('The question waits up to a minute for your answer.'), `the row's card still reads as the hold being open: ${textOf(row)}`);
  assert.ok(textOf(row).includes('The question went on without your answer, so it did not use this source.'), `the row's card after the drop: ${textOf(row)}`);
  // UX-2 P4b (W2): after the hold the row's card offers the pair only.
  assert.deepEqual(buttonsIn(row).map((b) => textOf(b)), ["Enable", "Don't enable"], 'the row\'s card after the drop');
  await p.click(buttonsIn(row).find((b) => textOf(b) === "Don't enable")!);
  await settle(p);
  const after = rowCards(p).map((c) => textOf(c)).join(' ') + ' ' + stepCards(p).map((c) => textOf(c)).join(' ');
  // Moved by S4 W2b (OUTCOME_LINES A): S157. The in-hold sentence is read by name, so the check can fail whatever its words.
  assert.ok(after.includes("You chose Don't enable. It is disabled for later questions."), `Don't enable after the drop: ${after.slice(-300)}`);
  assert.equal(typeof STEP_TEXT.declined, 'string', 'premise: the in-hold outcome is a sentence');
  assert.ok(!after.includes(STEP_TEXT.declined as string), 'Don\'t enable after the drop reads the in-hold sentence');
});
