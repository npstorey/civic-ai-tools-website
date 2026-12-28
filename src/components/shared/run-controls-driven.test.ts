// One set of controls for both modes (npstorey/civic-ai-tools#399): progress,
// error, cut-short banner, publish and footer.
//
// WHAT IS DRIVEN. `/ask`'s surface (`QuerySurface`, answer-first) on the surface
// harness, in Standard and in Sandbox: a question typed and sent, the run route
// answered with a fixture stream, and the page read and clicked.
//
// THE ITEM LIST (criterion b). `BASE_ITEMS` names every item the controls showed
// in each mode before they became shared, read off this file's own renders of
// that tree. Each is found still, except the three in `REPLACED`.
//
// BLIND SPOTS, stated. No browser: no layout, and nothing holds the focus. What
// is read of it is the request: which element the page looked up by its id, that
// the element was on the page and not disabled, and where the caret was put. The
// harness attaches no element to a ref, so where the page scrolls is not read
// here. The run routes are fixtures; their own tests hold what they send.
//
// Run with: npm test

import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ComponentType, ReactElement } from 'react';
import {
  CONSENT_SURFACE_STUBS,
  SRC,
  h,
  installFetch,
  mount,
  readableText,
  registerSurfaceHooks,
  sessions,
  textOf,
  type HostElement,
  type Surface,
} from '../sources/surface-test-harness.ts';

registerSurfaceHooks({
  ...CONSENT_SURFACE_STUBS,
  'next/headers': `export async function headers() { return new Headers({ 'x-forwarded-for': '203.0.113.72' }); }`,
});

for (const name of [
  'NYC_CHARTER_HOSTING', 'DATA_COMMONS_MCP_URL', 'DATA_COMMONS_API_KEY', 'MODEL_API_BASE_URL', 'VERCEL_ENV', 'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET', 'OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'NEXT_PUBLIC_ANALYTICS_SERVICE', 'NEXT_PUBLIC_ANALYTICS_ID',
  'APP_HOST', 'NEXTAUTH_URL', 'SITE_DEPLOYMENT_GUIDE_URL', 'NEXT_PUBLIC_CAPTURE_TRACES',
]) delete process.env[name];
process.env.SOCRATA_MCP_URL = 'https://socrata.fixture.example';
process.env.BOSTON_OPENCONTEXT_MCP_URL = 'https://boston.fixture.example/mcp';

const ORIGIN = 'https://site.fixture.example';
const storage = new Map<string, string>();
const target = { addEventListener() {}, removeEventListener() {} };
/** What the page handed the browser to save, and to put on the clipboard. */
const downloads: { name: string; blob: Blob }[] = [];
const copied: string[] = [];
const blobs = new Map<string, Blob>();
/** The last element the page asked to take the focus, and the caret it set: null until it asks. */
let focusAsked: { id: string; disabled: boolean; caret: [number, number] | null } | null = null;
/** An element of the page as last drawn, by its id, with the two methods that move the focus and the caret. */
const elementById = (id: string) => {
  const found = mounted.at(-1)?.elements().find((el) => el.props.id === id);
  if (!found) return null;
  const moved = { id, disabled: found.props.disabled === true, caret: null as [number, number] | null };
  return {
    value: found.props.value,
    focus() { focusAsked = moved; },
    setSelectionRange(start: number, end: number) { moved.caret = [start, end]; },
  };
};
Object.assign(globalThis as Record<string, unknown>, {
  window: {
    ...target,
    dispatchEvent: () => true,
    sessionStorage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => { storage.set(k, String(v)); }, removeItem: (k: string) => { storage.delete(k); } },
    location: { href: `${ORIGIN}/ask`, origin: ORIGIN, pathname: '/ask', search: '' },
    history: { replaceState() {}, pushState() {} },
    scrollTo() {},
    scrollBy() {},
    innerHeight: 852,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
  },
  document: {
    ...target,
    querySelector: () => null,
    querySelectorAll: () => [],
    getElementById: elementById,
    body: { appendChild() {}, removeChild() {} },
    createElement: () => {
      const link = { href: '', download: '', click() { const blob = blobs.get(link.href); if (blob) downloads.push({ name: link.download, blob }); } };
      return link;
    },
  },
});
URL.createObjectURL = (blob) => { const url = `blob:fixture/${blobs.size + 1}`; blobs.set(url, blob as Blob); return url; };
URL.revokeObjectURL = () => {};
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'fixture', clipboard: { writeText: async (text: string) => { copied.push(text); } } } });

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const component = async (rel: string, name = 'default') => (await load(rel))[name] as ComponentType<Record<string, unknown>>;
const QuerySurface = await component('components/shared/QuerySurface.tsx');
const HostLinksProvider = await component('components/HostLinksProvider.tsx', 'HostLinksProvider');
const SignInOptionsProvider = await component('components/SignInOptionsProvider.tsx', 'SignInOptionsProvider');
const { DEFAULT_HOST_LINKS } = await load('lib/host-links.ts');
const { cancelConsentPauses } = await load('components/sources/useSourceConsent.ts');
const flowsRoute = await load('app/api/flows/route.ts');
const consentRoute = await load('app/api/sources/consent/route.ts');
const { friendlyStreamError } = await load('lib/streaming.ts');
const { MODE_STORAGE_KEY } = await load('lib/query-presentation.ts');
const { OutputFormatProvider } = await load('components/OutputFormatProvider.tsx');
const { OUTPUT_FORMAT_STORAGE_KEY, offeredOutputFormats, storedOutputFormatValue } = await load('lib/output-format/registry.ts');
const picks = await load('components/composer/picks/store.ts');
const { buildFlowsStatement, statementHash } = await load('lib/flows/statement.ts');
const statement = await buildFlowsStatement();

// --- The two modes, and what each run route answers --------------------------------

type Mode = 'standard' | 'sandbox';
const ROUTE: Record<Mode, string> = { standard: '/api/compare-stream', sandbox: '/api/query-notebook' };
const QUESTION = 'QUESTION-ux1p3 How many noise complaints were there in Queens?';
const ANSWER = 'ANSWER-ux1p3: 4,812 complaints were filed.';
const PORTAL = 'data.example.org';

type Event = Record<string, unknown>;
type RunAnswer = () => Response;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const lines = (events: Event[]) => events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('');
const SSE = { status: 200, headers: { 'Content-Type': 'text/event-stream' } };
/** A run that ended: these events, then the stream's end. */
const ended = (events: Event[]): RunAnswer => () => new Response(lines(events), SSE);
/** A run still under way: these events, and the stream left open. */
const open = (events: Event[]): RunAnswer => () => new Response(new ReadableStream({
  start(controller) { if (events.length > 0) controller.enqueue(new TextEncoder().encode(lines(events))); },
}), SSE);

const CALL = { type: 'query', dataset_id: 'erm2-nwe9', portal: PORTAL, select: 'count(*)' };
const standardSteps: Event[] = [
  { type: 'progress', panel: 'withMcp', message: 'Analyzing your question...', phase: 'analyze' },
  { type: 'progress', panel: 'withMcp', message: 'STEP-ux1p3 Counting complaints...', phase: 'tool_start', iteration: 1, toolName: 'socrata__get_data', operationType: 'query', args: CALL },
];
const complete = (over: Event = {}): Event[] => [
  ...standardSteps,
  { type: 'progress', panel: 'withMcp', message: 'STEP-ux1p3 Counting complaints...', phase: 'tool_complete', iteration: 1, toolName: 'socrata__get_data', operationType: 'query', duration_ms: 1200 },
  { type: 'token', panel: 'withMcp', content: ANSWER },
  {
    type: 'complete', panel: 'withMcp',
    data: {
      content: ANSWER, duration_ms: 9400, tokens_used: 2100, prompt_tokens: 1800, completion_tokens: 300,
      tools_called: [{ name: 'socrata__get_data', args: CALL, operationType: 'query', duration_ms: 1200, resultSummary: { rows: 1, columns: 1 }, reason: 'to count complaints' }],
      ...over,
    },
  },
  { type: 'trace', panel: 'withMcp', data: { resourceSpans: [] } },
];

const NOTEBOOK = {
  nbformat: 4,
  nbformat_minor: 5,
  metadata: {
    extensions: {
      'org.civicaitools.summary': { analysisDescription: 'SUMMARY-ux1p3', headlineFinding: 'FINDING-ux1p3' },
      'org.civicaitools.notebook': { provenance: 'executed' },
    },
  },
  cells: [
    { cell_type: 'markdown', metadata: {}, source: ['# Fixture notebook \u2014 \u201cquoted\u201d\n'] },
    { cell_type: 'code', metadata: { role: 'synthesis' }, execution_count: 1, source: ['display(Markdown(answer))\n'], outputs: [{ output_type: 'display_data', metadata: {}, data: { 'text/markdown': ANSWER } }] },
  ],
};
const sandboxSteps: Event[] = [
  { type: 'metadata', composedSystemPrompt: 'PROMPT-ux1p3', composedSystemPromptHash: 'c'.repeat(64), signingKeyId: 'fixture-key' },
  { type: 'phase', name: 'A', message: 'Discovering datasets…' },
  { type: 'phase_a_progress', phase: 'tool_start', iteration: 1, message: 'STEP-ux1p3 Counting complaints', toolName: 'socrata__get_data', operationType: 'query' },
];
const executed = (inputs: Event = {}): Event[] => [
  ...sandboxSteps,
  { type: 'phase_a_progress', phase: 'tool_complete', iteration: 1, message: 'STEP-ux1p3 Counting complaints', toolName: 'socrata__get_data', operationType: 'query' },
  { type: 'phase_a_tool_call', name: 'socrata__get_data', operationType: 'query', reason: 'to count complaints', args: CALL, resultSummary: { rows: 1, columns: 1 }, duration_ms: 300 },
  { type: 'phase_a_answer', content: ANSWER },
  { type: 'phase', name: 'B', message: 'Synthesizing notebook…' },
  { type: 'phase', name: 'C', message: 'Executing in sandbox…' },
  { type: 'notebook', notebook: NOTEBOOK, sandboxId: 'fixture-sandbox', executionDuration_ms: 4900, validation: { ok: true, issues: [] } },
  { type: 'phase', name: 'D', message: 'Finalizing…' },
  { type: 'publish_inputs', trace: { resourceSpans: [] }, tokenUsage: { promptTokens: 1234, completionTokens: 56 }, answer: ANSWER, duration_ms: 50000, ...inputs },
  { type: 'phase', name: 'complete', message: 'Done.' },
];

const REFERENCE = 'nb-5a1e7c3d';
const TRACEBACK = "KeyError                Traceback (most recent call last)\nCell In[2], line 1\nKeyError: 'TRACEBACK-ux1p3'";
const FAILED_NOTEBOOK = ended([
  ...sandboxSteps,
  { type: 'phase', name: 'C', message: 'Executing in sandbox…' },
  { type: 'error', code: 'notebook_execution', message: `Notebook execution failed (exit 73). Reference: ${REFERENCE}.`, correlationId: REFERENCE, exitCode: 73, traceback: TRACEBACK },
]);
const LIMIT = () => json({ error: 'Rate limit exceeded', rateLimit: { remaining: 0, limit: 25, resets_at: '2099-01-01T00:00:00.000Z', authenticated: true } }, 429);
const SESSION_ENDED = () => json({ error: 'Authentication required' }, 401);
const REFUSED = () => json({ error: 'fixture' }, 500);

// --- The page ---------------------------------------------------------------------

const SIGNED_IN = { status: 'authenticated' as const, data: { user: { name: 'Fixture', id: 'gh-fixture-account' } } };
const SIGNED_OUT = { status: 'unauthenticated' as const, data: null };

let runAnswer: RunAnswer = REFUSED;
/** Every question sent to a run route: which route, and the body as sent. */
let asked: { path: string; body: string }[] = [];
/** Every request the page made, to any route. */
let requests: { path: string }[] = [];

function answers() {
  asked = [];
  const run = (route: string) => async (request: Request) => {
    asked.push({ path: route, body: await request.text() });
    return runAnswer();
  };
  requests = installFetch(ORIGIN, {
    '/api/models': () => json({ models: [{ id: 'fixture/model-a', name: 'Fixture model A', tag: 'recommended' }] }),
    '/api/flows': () => flowsRoute.GET(),
    '/api/sources/consent/decision': () => json({ routing: 'in-loop', store: true }),
    '/api/sources/consent': (request: Request) => (consentRoute[request.method] as (r: Request) => Promise<Response>)(request),
    '/api/rate-limit': () => json({ remaining: 7, limit: 25, resets_at: '2099-01-01T00:00:00.000Z', authenticated: true }),
    '/api/auth/session': () => json({}),
    [ROUTE.standard]: run(ROUTE.standard),
    [ROUTE.sandbox]: run(ROUTE.sandbox),
  }).sent;
}

const mounted: Surface[] = [];
beforeEach(() => {
  storage.clear();
  sessions.rows.clear();
  downloads.length = 0;
  copied.length = 0;
  focusAsked = null;
  picks.resetPicksForTests();
});
afterEach(() => {
  for (const p of mounted.splice(0)) p.unmount();
  cancelConsentPauses();
});

const settle = async (page: Surface, ms = 60) => {
  await new Promise((resolve) => setTimeout(resolve, ms));
  await page.settle();
};
const box = (page: Surface): HostElement => {
  const found = page.elements().find((el) => el.type === 'textarea' && el.props['aria-label'] === 'Ask a question about open data');
  assert.ok(found, 'premise: the question box');
  return found!;
};
const send = async (page: Surface, question: string) => {
  await page.type(box(page), question);
  await page.submit(page.elements().find((el) => el.type === 'form')!);
  await settle(page, 150);
};

interface Options { chip?: string; picked?: string[]; formats?: unknown[]; signedIn?: boolean; links?: Record<string, unknown>; signInOptions?: unknown[]; presentation?: 'answer-first' | 'comparison' }

/** A consent in force, the surface in `mode`, one question asked, and the run answered with `answer`. */
async function ask(mode: Mode, answer: RunAnswer, options: Options = {}): Promise<Surface> {
  sessions.server = null;
  sessions.client = SIGNED_OUT;
  answers();
  const written = await fetch('/api/sources/consent', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ states: Object.fromEntries(statement.sources.map((s: { sourceId: string }) => [s.sourceId, 'on'])), flowsVersion: statementHash(statement) }),
  });
  assert.equal(written.status, 200, 'premise: the consent was written');
  // Sandbox is asked signed in; a signed-out reader is one whose session went after the run.
  sessions.client = SIGNED_IN;
  runAnswer = answer;
  let tree: ReactElement = h(QuerySurface, { presentation: options.presentation ?? 'answer-first', defaultMode: mode === 'sandbox' ? 'notebook' : 'standard' });
  if (options.formats) tree = h(OutputFormatProvider, { value: options.formats }, tree);
  if (options.signInOptions) tree = h(SignInOptionsProvider, { value: options.signInOptions }, tree);
  tree = h(HostLinksProvider, { value: { ...DEFAULT_HOST_LINKS, ...options.links } }, tree);
  const page = await mount(tree);
  mounted.push(page);
  await settle(page);
  if (options.picked) {
    picks.choosePicking();
    for (const id of options.picked) picks.togglePick(id);
    await settle(page);
  }
  if (options.chip !== undefined) {
    // An example question, which brings its own portal with it.
    await page.click(page.elements().find((el) => el.type === 'button' && textOf(el) === options.chip)!);
    await page.submit(page.elements().find((el) => el.type === 'form')!);
    await settle(page, 150);
  } else {
    await send(page, QUESTION);
  }
  assert.deepEqual(asked.map((a) => a.path), [ROUTE[mode]], `premise: the question went to the ${mode} route once`);
  if (options.signedIn === false) {
    sessions.client = SIGNED_OUT;
    // Any keystroke draws the page again, which reads the session.
    await page.type(box(page), 'x');
    await page.type(box(page), '');
  }
  return page;
}

/** What a reader reads: the page's text, its style sheets left out. */
const read = (page: Surface) => readableText(page.markup().replace(/<style[^>]*>[\s\S]*?<\/style>/g, ''));
const alerts = (page: Surface) => page.elements().filter((el) => el.props.role === 'alert');
const within = (node: HostElement): HostElement[] => {
  const out: HostElement[] = [];
  const visit = (n: unknown): void => {
    if (Array.isArray(n)) return n.forEach(visit);
    if (n === null || typeof n !== 'object' || !('props' in (n as object))) return;
    const el = n as HostElement;
    if (typeof el.type === 'string') out.push(el);
    visit(el.props.children);
  };
  visit(node);
  return out;
};
/** The labels of the buttons and links of the answer's own controls (Copy, Notebook, Publish), not the citation's. */
const controls = (page: Surface): string[] => {
  const part = page.elements().find((el) => el.props['data-part'] === 'actions');
  return part ? within(part).filter((el) => el.type === 'button' || el.type === 'a').map((el) => textOf(el)) : [];
};
/** The text of the answer's own controls, the notes among them. */
const controlsText = (page: Surface): string => {
  const part = page.elements().find((el) => el.props['data-part'] === 'actions');
  return part ? textOf(part) : '';
};
/** The one error block of the page. */
function errorBlock(page: Surface): { text: string; buttons: string[]; element: HostElement } {
  const found = alerts(page);
  assert.equal(found.length, 1, `error blocks: ${found.length}; the page reads: ${page.text().slice(0, 600)}`);
  return { text: textOf(found[0]), buttons: within(found[0]).filter((el) => el.type === 'button').map((el) => textOf(el)), element: found[0] };
}

// --- (b): the item list ---------------------------------------------------------------
//
// `reads`: words the page holds. `control`: a button or link of the answer's own controls. `block`: a button of the
// error block. Where a ruling gives an item new words, both are named, the base's first: one of them is on the page.

interface Item { item: string; reads?: string[]; control?: string; block?: string }
interface Scene { scene: string; page: () => Promise<Surface>; items: Item[] }

const GENERIC = friendlyStreamError({ code: 'generic' }) as string;
const LIMIT_SENTENCE = friendlyStreamError({ code: 'rate_limit' }) as string;
const SESSION_SENTENCE = friendlyStreamError({ code: 'session_ended' }) as string;
const ACCURACY = 'AI-generated analysis may contain errors. Verify findings against the original dataset before citing.';
const D4_SENTENCE = 'The notebook stopped with an error, so there is no answer.';
/** A Sandbox run that did not finish, with no error output to show that the notebook itself failed. */
const UNFINISHED_SENTENCE = 'The notebook could not finish running. Please try again.';
const D5: Record<Mode, string> = {
  standard: 'Publishes this answer, its steps and a notebook that has not been run.',
  sandbox: 'Publishes this answer, the notebook that was run and the record of that run.',
};
const SIGN_IN_NOTE = 'Sign in first, then re-run your query';
const FAILED_PANEL = ended([...standardSteps, { type: 'error', panel: 'withMcp', code: 'generic', message: 'fixture' }]);

const BASE_ITEMS: Scene[] = [
  { scene: 'Standard, before any event', page: () => ask('standard', open([])), items: [{ item: 'waiting line', reads: ['Connecting...'] }] },
  {
    scene: 'Standard, under way', page: () => ask('standard', open(standardSteps)), items: [
      { item: 'the first line', reads: ['Analyzing your question...'] },
      { item: 'the step', reads: ['Step 1'] },
      { item: 'the step\'s line', reads: ['STEP-ux1p3 Counting complaints...'] },
    ],
  },
  { scene: 'Standard, refused', page: () => ask('standard', REFUSED), items: [{ item: 'the failure\'s sentence', reads: [GENERIC] }] },
  { scene: 'Standard, the daily limit', page: () => ask('standard', LIMIT), items: [{ item: 'the refusal', reads: [LIMIT_SENTENCE] }] },
  {
    scene: 'Standard, failed after a step', page: () => ask('standard', FAILED_PANEL), items: [
      { item: 'the failure\'s sentence', reads: [GENERIC] },
      { item: 'the steps so far', reads: ['Step 1'] },
    ],
  },
  {
    scene: 'Standard, the comparison, both sides failed',
    page: () => ask('standard', ended([
      { type: 'error', panel: 'withMcp', code: 'generic', message: 'fixture' },
      { type: 'error', panel: 'withoutMcp', code: 'connection', message: 'fixture' },
    ]), { presentation: 'comparison' }),
    items: [
      { item: 'the with-data side\'s sentence', reads: [GENERIC] },
      { item: 'the without-data side\'s sentence', reads: [friendlyStreamError({ code: 'connection' }) as string] },
    ],
  },
  {
    scene: 'Standard, answered, signed in', page: () => ask('standard', ended(complete())), items: [
      { item: 'Copy', control: 'Copy' },
      { item: 'Notebook', control: 'Notebook' },
      { item: 'Publish', control: 'Publish' },
      { item: 'total time', reads: ['Completed in 9.4s'] },
      { item: 'the time\'s two shares', reads: ['AI thinking 87% \u00b7 Data retrieval 13%'] },
      { item: 'the bar\'s first segment', reads: ['AI thinking 8.2s'] },
      { item: 'the bar\'s second segment', reads: ['Data retrieval 1.2s'] },
      { item: 'tokens', reads: ['Tokens: 1,800 in \u00b7 300 out \u00b7 2,100 total'] },
      { item: 'the accuracy line', reads: [ACCURACY] },
      { item: 'Learn more', reads: ['Learn more \u2192'] },
    ],
  },
  {
    scene: 'Standard, answered, signed out', page: () => ask('standard', ended(complete()), { signedIn: false }), items: [
      { item: 'Copy', control: 'Copy' },
      { item: 'Notebook', control: 'Notebook' },
      { item: 'Sign in to publish', control: 'Sign in to publish' },
      { item: 'the signed-out line', reads: [SIGN_IN_NOTE] },
    ],
  },
  {
    scene: 'Standard, answered with no request made', page: () => ask('standard', ended(complete({ tools_called: [] }))), items: [
      { item: 'Copy', control: 'Copy' },
      { item: 'time', reads: ['Time: 9.40s'] },
      { item: 'tokens', reads: ['Tokens: 2,100'] },
      { item: 'the accuracy line', reads: [ACCURACY] },
    ],
  },
  {
    scene: 'Standard, cut short', page: () => ask('standard', ended(complete({ token_limit_exceeded: true }))), items: [
      { item: 'the cut-short sentence', reads: ['This response was cut short due to token limits.'] },
      { item: 'Continue this analysis', reads: ['Continue this analysis'] },
      { item: 'Run it yourself', reads: ['Run it yourself'] },
      { item: 'the mark beside the tokens', reads: ['(limit reached)'] },
    ],
  },
  {
    scene: 'Standard, an answer that reads as unfinished', page: () => ask('standard', ended(complete({ content: 'ANSWER-ux1p3: 4,812 complaints were filed. I could not list every borough, so would you like me to continue?' }))), items: [
      { item: 'the notice', reads: ['Analysis may be incomplete. This site has token and tool-call limits that can cut short complex queries.'] },
      { item: 'its pointer', reads: ["To work without this site's limits, see Run it yourself on the project page."] },
    ],
  },
  {
    scene: 'Sandbox, before any event', page: () => ask('sandbox', open([])), items: [
      { item: 'heading and elapsed time', reads: ['Working on your answer 0:00'] },
      { item: 'the sentence', reads: ['It usually takes 30 to 90 seconds.'] },
      { item: 'the four rows', reads: ['Finding the data Writing the notebook Running it in a sandbox Checking the result'] },
    ],
  },
  {
    scene: 'Sandbox, under way', page: () => ask('sandbox', open(sandboxSteps)), items: [
      { item: 'heading and elapsed time', reads: ['Working on your answer 0:00'] },
      { item: 'the sentence', reads: ['It usually takes 30 to 90 seconds.'] },
      { item: 'the step', reads: ['Step 1 Querying data'] },
      { item: 'the latest detail line', reads: ['STEP-ux1p3 Counting complaints'] },
      { item: 'the later phases', reads: ['Writing the notebook Running it in a sandbox Checking the result'] },
    ],
  },
  {
    scene: 'Sandbox, the notebook failed', page: () => ask('sandbox', FAILED_NOTEBOOK), items: [
      { item: 'the failure\'s sentence (D4)', reads: ['Notebook execution failed', D4_SENTENCE] },
      { item: 'the reference', reads: [REFERENCE] },
      { item: 'reporting it (D4)', reads: ['include this reference if you report the problem.', 'Include it if you report the problem.'] },
      { item: 'the error output\'s label (D4)', reads: ["The notebook's error output", 'Show the error output'] },
      { item: 'the error output', reads: ["KeyError: 'TRACEBACK-ux1p3'"] },
      { item: 'Retry', block: 'Retry' },
    ],
  },
  {
    scene: 'Sandbox, refused', page: () => ask('sandbox', REFUSED), items: [
      { item: 'the failure\'s sentence', reads: [GENERIC] },
      { item: 'Retry', block: 'Retry' },
    ],
  },
  { scene: 'Sandbox, the daily limit', page: () => ask('sandbox', LIMIT), items: [{ item: 'the refusal', reads: [LIMIT_SENTENCE] }] },
  { scene: 'Sandbox, the session ended', page: () => ask('sandbox', SESSION_ENDED), items: [{ item: 'the refusal', reads: [SESSION_SENTENCE] }] },
  {
    scene: 'Sandbox, answered, signed in', page: () => ask('sandbox', ended(executed())), items: [
      { item: 'Publish', control: 'Publish' },
      { item: 'the note on what is published (D5)', reads: ['Publishes the executed notebook and its execution record', D5.sandbox] },
    ],
  },
  {
    scene: 'Sandbox, answered, signed out', page: () => ask('sandbox', ended(executed()), { signedIn: false }), items: [
      { item: 'Sign in to publish', control: 'Sign in to publish' },
      { item: 'the signed-out line', reads: [`${SIGN_IN_NOTE}.`] },
    ],
  },
];

for (const { scene, page: open_, items } of BASE_ITEMS) {
  test(`(b) ${scene}: every item the controls showed before they were shared is still there`, async () => {
    const page = await open_();
    const text = read(page);
    const missing = items.filter(({ reads, control, block }) =>
      (reads !== undefined && !reads.some((words) => text.includes(words)))
      || (control !== undefined && !controls(page).includes(control))
      || (block !== undefined && !errorBlock(page).buttons.includes(block)));
    assert.deepEqual(missing.map((m) => m.item), [], `the page reads: ${text.slice(0, 1500)}`);
  });
}

/** The three items D4 replaces: the only ones that leave. */
const REPLACED: { item: string; words: string }[] = [
  { item: 'the heading', words: "Couldn't generate a reproducible notebook." },
  { item: 'the exit code', words: '(exit 73)' },
  { item: 'the sentence about switching modes', words: 'You can switch back to Standard mode and try the same question, or retry below.' },
];

test('(b) the three items D4 replaces are gone, and no other', async () => {
  const text = read(await ask('sandbox', FAILED_NOTEBOOK));
  assert.deepEqual(REPLACED.filter(({ words }) => text.includes(words)).map(({ item }) => item), []);
});

// --- (a): one component per control ------------------------------------------------------

/** The controls on a page, by the name each writes on itself. */
const controlNames = (page: Surface): string[] => [...new Set(page.elements().map((el) => el.props['data-control']).filter((name): name is string => typeof name === 'string'))].sort();

for (const [control, scenes] of Object.entries({
  progress: { standard: () => ask('standard', open(standardSteps)), sandbox: () => ask('sandbox', open(sandboxSteps)) },
  error: { standard: () => ask('standard', REFUSED), sandbox: () => ask('sandbox', REFUSED) },
  publish: { standard: () => ask('standard', ended(complete())), sandbox: () => ask('sandbox', ended(executed())) },
  footer: { standard: () => ask('standard', ended(complete())), sandbox: () => ask('sandbox', ended(executed())) },
})) {
  test(`(a) both modes draw the one ${control} control`, async () => {
    for (const [mode, page] of Object.entries(scenes)) assert.ok(controlNames(await page()).includes(control), `${mode} draws its own ${control}`);
  });
}

test('(a) both modes draw the one cut-short banner: Standard when its stream says so, Sandbox if it is ever told so', async () => {
  assert.ok(controlNames(await ask('standard', ended(complete({ token_limit_exceeded: true })))).includes('cut-short'), 'Standard');
  assert.ok(!controlNames(await ask('sandbox', ended(executed()))).includes('cut-short'), 'premise: no Sandbox run says so today');
  const NotebookOutput = await component('components/notebook/NotebookOutput.tsx');
  sessions.client = SIGNED_IN;
  const state = { phase: 'complete', detail: null, detailTool: null, toolCalls: [], notebook: NOTEBOOK, answerContent: ANSWER, isLoading: false, error: null };
  const page = await mount(h(NotebookOutput, { state, prompt: QUESTION, model: 'fixture/model-a', portal: '', cutShort: true }));
  mounted.push(page);
  assert.ok(controlNames(page).includes('cut-short'), 'Sandbox');
  assert.ok(read(page).includes('This response was cut short due to token limits.'), read(page).slice(0, 800));
});

// --- Progress ------------------------------------------------------------------------------

test('Standard shows the heading and the elapsed time while a run is under way, and neither once it ended', async () => {
  for (const events of [[], standardSteps]) assert.match(read(await ask('standard', open(events))), /Working on your answer 0:0\d/);
  for (const answer of [REFUSED, FAILED_PANEL, ended(complete())]) assert.doesNotMatch(read(await ask('standard', answer)), /Working on your answer/);
});

test('Standard, a connection that dropped after a step: the sentence, the step, and no heading that says the run is under way', async () => {
  let pulls = 0;
  const dropped: RunAnswer = () => new Response(new ReadableStream({
    pull(controller) {
      pulls += 1;
      if (pulls === 1) controller.enqueue(new TextEncoder().encode(lines(standardSteps)));
      else controller.error(new TypeError('fixture drop'));
    },
  }), SSE);
  const page = await ask('standard', dropped);
  assert.equal(errorBlock(page).text.startsWith(friendlyStreamError(new TypeError('fixture drop'))), true, errorBlock(page).text);
  assert.ok(read(page).includes('Step 1'), 'the step stays');
  assert.doesNotMatch(read(page), /Working on your answer/);
});

// --- (d): a failed notebook ------------------------------------------------------------------

test('(d) a failed notebook shows the ruled sentence, the reference, the error output closed, the two actions, and no exit code', async () => {
  const page = await ask('sandbox', FAILED_NOTEBOOK);
  const block = errorBlock(page);
  assert.equal(block.text, readableText(`${D4_SENTENCE} Reference ${REFERENCE}. Include it if you report the problem. Show the error output ${TRACEBACK} Retry Switch to Standard`));
  const folds = within(block.element).filter((el) => el.type === 'details');
  assert.equal(folds.length, 1, 'one fold');
  assert.ok(!folds[0].props.open, 'closed until the reader opens it');
  const summary = within(folds[0]).find((el) => el.type === 'summary');
  assert.equal(summary && textOf(summary), 'Show the error output');
  const output = within(folds[0]).find((el) => el.type === 'pre');
  assert.equal(output && [output.props.children].flat().join(''), TRACEBACK, 'the output, as the event carried it');
  assert.doesNotMatch(read(page), /exit|\b73\b/i, 'the exit code stays in the server log');
});

test('(d) a failure whose event carries no output does not say the notebook stopped, offers no output, and keeps its reference', async () => {
  const page = await ask('sandbox', ended([{ type: 'error', code: 'notebook_execution', message: 'fixture', correlationId: REFERENCE, exitCode: 73 }]));
  const block = errorBlock(page);
  assert.equal(block.text, `${UNFINISHED_SENTENCE} Reference ${REFERENCE}. Include it if you report the problem. Retry Switch to Standard`);
});

test('(d) a failure whose event carries no reference says the run could not finish, and offers no output', async () => {
  for (const [what, extra] of [['neither field', {}], ['output alone', { traceback: TRACEBACK }]] as const) {
    const block = errorBlock(await ask('sandbox', ended([{ type: 'error', code: 'notebook_execution', message: 'fixture', exitCode: 73, ...extra }])));
    assert.equal(block.text, `${UNFINISHED_SENTENCE} Retry Switch to Standard`, what);
    assert.equal(within(block.element).filter((el) => el.type === 'details').length, 0, what);
  }
});

test('(d) whatever the event carries, its own message is not on the page', async () => {
  const MESSAGE = 'MESSAGE-ux1p3 from the wire';
  for (const [fields, sentence] of [
    [{ correlationId: REFERENCE, traceback: TRACEBACK }, D4_SENTENCE],
    [{ correlationId: REFERENCE }, UNFINISHED_SENTENCE],
    [{}, UNFINISHED_SENTENCE],
  ] as const) {
    const page = await ask('sandbox', ended([{ type: 'error', code: 'notebook_execution', message: MESSAGE, exitCode: 73, ...fields }]));
    const text = read(page);
    assert.ok(errorBlock(page).text.startsWith(sentence), `${Object.keys(fields)}: ${errorBlock(page).text}`);
    assert.ok(!text.includes('MESSAGE-ux1p3'), `${Object.keys(fields)}: ${text}`);
  }
});

test('(d) in Standard, the reference and the output show when the failure carries them, and neither when it does not', async () => {
  const carried = errorBlock(await ask('standard', ended([{ type: 'error', panel: 'withMcp', code: 'generic', message: 'fixture', correlationId: REFERENCE, traceback: TRACEBACK }])));
  assert.equal(carried.text, readableText(`${GENERIC} Reference ${REFERENCE}. Include it if you report the problem. Show the error output ${TRACEBACK} Retry`));
  assert.equal(errorBlock(await ask('standard', FAILED_PANEL)).text, `${GENERIC} Retry`);
});

// --- (e): rules 3, 4 and 5, through the page -----------------------------------------------------

for (const mode of ['standard', 'sandbox'] as const) {
  for (const [name, answer, sentence] of [['the daily limit', LIMIT, LIMIT_SENTENCE], ['an ended session', SESSION_ENDED, SESSION_SENTENCE]] as const) {
    test(`(e) rule 3, ${mode}: ${name} shows its sentence alone`, async () => {
      // A failure that does offer an action, first, so an empty list of buttons means something.
      assert.ok(errorBlock(await ask(mode, REFUSED)).buttons.length > 0, 'premise: another failure offers one');
      const block = errorBlock(await ask(mode, answer));
      assert.equal(block.text, sentence);
      assert.deepEqual(block.buttons, []);
    });
  }
}

test('(e) rule 4: "Switch to Standard" puts the question in the box and selects Standard, and sends nothing', async () => {
  const page = await ask('sandbox', FAILED_NOTEBOOK);
  assert.equal(box(page).props.value, '', 'premise: the box emptied when the question was sent');
  await page.click(page.button('Switch to Standard'));
  await settle(page);
  assert.equal(box(page).props.value, QUESTION);
  assert.equal(asked.length, 1, 'nothing was sent');
  runAnswer = ended(complete());
  await page.submit(page.elements().find((el) => el.type === 'form')!);
  await settle(page, 150);
  assert.deepEqual(asked.map((a) => a.path), [ROUTE.sandbox, ROUTE.standard], 'the reader\'s own send then goes to Standard');
  assert.equal(JSON.parse(asked[1].body).query, QUESTION);
});

test('(e) rule 4: "Switch to Standard" leaves what the reader has typed since', async () => {
  const page = await ask('sandbox', FAILED_NOTEBOOK);
  await page.type(box(page), 'Another question');
  await page.click(page.button('Switch to Standard'));
  await settle(page);
  assert.equal(box(page).props.value, 'Another question');
  assert.equal(asked.length, 1, 'nothing was sent');
  runAnswer = ended(complete());
  await page.submit(page.elements().find((el) => el.type === 'form')!);
  await settle(page, 150);
  assert.equal(asked[1].path, ROUTE.standard, 'and Standard is selected');
  assert.equal(JSON.parse(asked[1].body).query, 'Another question');
});

for (const [what, typed] of [['the failed question', ''], ['what the reader has typed since', 'Another question']] as const) {
  test(`(e) rule 4: "Switch to Standard" moves the focus to the question box, the caret after ${what}, and makes no request`, async () => {
    const page = await ask('sandbox', FAILED_NOTEBOOK);
    if (typed !== '') await page.type(box(page), typed);
    assert.equal(focusAsked, null, 'premise: nothing has moved the focus yet');
    const before = requests.length;
    assert.ok(before > 0, 'premise: requests are recorded');
    await page.click(page.button('Switch to Standard'));
    await settle(page);
    const text = typed || QUESTION;
    assert.equal(box(page).props.value, text);
    assert.equal(storage.get(MODE_STORAGE_KEY), 'standard', 'Standard is selected');
    assert.deepEqual(focusAsked, { id: box(page).props.id, disabled: false, caret: [text.length, text.length] });
    assert.equal(requests.length, before, 'no request was made');
  });
}

test('(e) rule 4: Standard offers no switch to itself', async () => {
  assert.deepEqual(errorBlock(await ask('standard', REFUSED)).buttons, ['Retry']);
});

for (const mode of ['standard', 'sandbox'] as const) {
  test(`(e) rule 5, ${mode}: "Retry" sends the same question, model, portal, sources and format again`, async () => {
    const { offeredExampleQueries } = await load('lib/query-presentation.ts');
    const example = (offeredExampleQueries(false, '') as { label: string; text: string; portal?: string }[]).find((e) => e.portal);
    assert.ok(example, 'premise: an example with a portal');
    const picked = [statement.sources[0].sourceId as string, statement.sources[1].sourceId as string];
    const formats = offeredOutputFormats({ SITE_OUTPUT_FORMAT: 'on' }) as { id: string; version: string }[];
    storage.set(OUTPUT_FORMAT_STORAGE_KEY, storedOutputFormatValue(formats[0]));
    const page = await ask(mode, REFUSED, { chip: example!.label, picked, formats });
    const first = JSON.parse(asked[0].body);
    assert.equal(first.query, example!.text, 'premise: the example\'s question');
    assert.equal(first.portal, example!.portal, 'premise: its portal');
    assert.equal(first.model, 'fixture/model-a', 'premise: the model');
    assert.deepEqual([...first.picks].sort(), [...picked].sort(), 'premise: the picks');
    // A map is not asked for from Sandbox, so only Standard's question carries the format.
    assert.equal(first.outputFormat?.id, mode === 'standard' ? formats[0].id : undefined, 'premise: the format');
    // The answer to the resend stays open: the run is under way, and the block is gone with its action.
    runAnswer = open([]);
    await page.click(page.button('Retry'));
    await settle(page, 150);
    assert.equal(asked.length, 2, 'one more request');
    assert.deepEqual(asked[1], asked[0], 'the same route and the same bytes');
    assert.equal(page.buttons('Retry').length, 0, 'not offered while the run is under way');
  });
}

test('(e) rule 5: Standard offers no "Retry" while the run is still open, though a side of it has failed', async () => {
  const failed: Event = { type: 'error', panel: 'withMcp', code: 'generic', message: 'fixture' };
  const page = await ask('standard', open([failed]));
  assert.deepEqual(errorBlock(page).buttons, []);
  assert.deepEqual(errorBlock(await ask('standard', ended([failed]))).buttons, ['Retry'], 'and offers it once the run ended');
});

test('(e) rule 5: after a failed "Continue this analysis", "Retry" sends the continuation again, not the first question', async () => {
  const page = await ask('standard', ended(complete({ token_limit_exceeded: true })));
  runAnswer = REFUSED;
  await page.click(page.button('Continue this analysis'));
  await settle(page, 150);
  assert.equal(asked.length, 2);
  assert.notEqual(JSON.parse(asked[1].body).query, QUESTION, 'premise: the continuation is a prompt of its own');
  await page.click(page.button('Retry'));
  await settle(page, 150);
  assert.deepEqual(asked[2], asked[1]);
});

// --- (f): what is published ------------------------------------------------------------------------

const answered: Record<Mode, RunAnswer> = { standard: ended(complete()), sandbox: ended(executed()) };

for (const mode of ['standard', 'sandbox'] as const) {
  test(`(f) ${mode}: signed in, the note says what is published; signed out, the signed-out line stands instead`, async () => {
    const other = mode === 'standard' ? 'sandbox' : 'standard';
    const signedIn = controlsText(await ask(mode, answered[mode]));
    assert.ok(signedIn.includes(D5[mode]), signedIn);
    assert.ok(!signedIn.includes(D5[other]) && !signedIn.includes(SIGN_IN_NOTE), signedIn);
    const signedOut = controlsText(await ask(mode, answered[mode], { signedIn: false }));
    assert.ok(signedOut.includes(`${SIGN_IN_NOTE}.`), signedOut);
    assert.ok(!signedOut.includes('Publishes this answer'), signedOut);
  });

  test(`(f) ${mode}: signed out, the way in is this instance's: a link to the sign-in host, a link to the page that lists several, or nothing`, async () => {
    const signIn = (page: Surface) => page.elements().find((el) => el.type === 'a' && textOf(el) === 'Sign in to publish');
    const split = await ask(mode, answered[mode], { signedIn: false, links: { signInHref: 'https://app.fixture.example/signin' } });
    assert.equal(signIn(split)?.props.href, 'https://app.fixture.example/signin');
    const several = await ask(mode, answered[mode], { signedIn: false, signInOptions: [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }] });
    assert.ok(signIn(several), 'a link to the page that lists them');
    const none = await ask(mode, answered[mode], { signedIn: false, signInOptions: [] });
    assert.ok(!controlsText(none).includes('Sign in'), 'no way in, so no control and no line');
  });
}

// --- (g): Sandbox's footer ----------------------------------------------------------------------------

test('(g) Sandbox shows Copy, Notebook, the time, the tokens and the accuracy line, and no timing bar', async () => {
  const page = await ask('sandbox', ended(executed()));
  assert.deepEqual(controls(page), ['Copy', 'Notebook', 'Publish']);
  const text = read(page);
  assert.ok(text.includes('Time: 50.00s Tokens: 1,234 in \u00b7 56 out'), text);
  assert.ok(text.includes(`${ACCURACY} Learn more \u2192`), text);
  assert.ok(!text.includes('AI thinking') && !text.includes('Data retrieval'), 'the bar\'s words would be false of a Sandbox run');
});

test('(g) the notebook Sandbox downloads is, byte for byte, the one that was run', async () => {
  const page = await ask('sandbox', ended(executed()));
  await page.click(page.button('Notebook'));
  assert.equal(downloads.length, 1);
  assert.match(downloads[0].name, /\.ipynb$/);
  assert.equal(await downloads[0].blob.text(), JSON.stringify(NOTEBOOK, null, 2));
});

test('(g) Sandbox\'s Copy puts the question and the answer on the clipboard, as Standard\'s does', async () => {
  for (const mode of ['standard', 'sandbox'] as const) {
    const page = await ask(mode, answered[mode]);
    copied.length = 0;
    const button = page.elements().filter((el) => el.type === 'button' && textOf(el) === 'Copy').at(-1)!;
    assert.ok(controls(page).includes('Copy'), `premise: ${mode} offers Copy`);
    await page.click(button);
    assert.equal(copied.length, 1, mode);
    assert.ok(copied[0].startsWith(`**Query:** ${QUESTION}`) && copied[0].includes(ANSWER), `${mode}: ${copied[0]}`);
  }
});

test('(g) in Sandbox a count of 0 is shown as 0, and an absent one is left out', async () => {
  const zero = read(await ask('sandbox', ended(executed({ tokenUsage: { promptTokens: 0, completionTokens: 0 }, duration_ms: 0 }))));
  assert.ok(zero.includes('Time: 0.00s Tokens: 0 in \u00b7 0 out'), zero);
  const one = read(await ask('sandbox', ended(executed({ tokenUsage: { completionTokens: 0 } }))));
  assert.match(one, /Tokens: 0 out/);
  assert.doesNotMatch(one, /\bin \u00b7/);
  const absent = read(await ask('sandbox', ended(executed({ tokenUsage: undefined, duration_ms: undefined }))));
  assert.doesNotMatch(absent, /Tokens:|Time:/);
  assert.ok(absent.includes(ACCURACY), 'the accuracy line needs no count');
});
