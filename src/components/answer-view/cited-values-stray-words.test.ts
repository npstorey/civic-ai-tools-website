// CV3c (Sprint CV-1, website #837; contract §16.3 (b), §6.3 item 1): no stray string in the reader's view of cited values.
// On each driven surface, every piece of text inside the parts `CitedValues.tsx` draws (the marks and their accessible
// names, the detail and its move, the count line, S9, S11, the list's disclosure, heading and lines) is either a string
// of the words table (`citedWord`'s output for the fixture's values: any id's text or published form, each placeholder
// standing for some text) or a value the list itself supplies (an entry's `shown` or a contiguous part of it, its value's
// text, its column's name, its number). A literal written into one of those parts, not through the table, fails here.
//
// WHAT IS DRIVEN. The real adapters and the real `AnswerView` on R6's surface harness, on four surfaces: the live answer,
// a Sandbox answer on its markdown branch, a Sandbox answer shown as a cell's outputs, and a published analysis's page.
// Each entry's detail is opened from its mark and from the list, one after another, and the text read after each.
//
// BLIND SPOTS. The step lines the citing step adds elsewhere, drawn by `ProgressLog.tsx`, `ToolCallCard.tsx` and
// `src/lib/answer-view/steps.ts` (S1.b, S1.progress, X1.a.*, N2.*, S4.b, S5.b, the held line and its annotation), and the
// record page's note under F and the author line, are outside the parts this guard reads: they are read against
// `citedWord` by the existing driven tests (`cited-values-steps-driven.test.ts`, `cited-values-fold-driven.test.ts`), not
// by this guard. A placeholder matches any text, so a stray string that happens to fit a template's shape around its
// placeholders (a different number, say) is not caught here; the driven tests read the filled strings.
//
// SHAPED TO FAIL. A literal planted in one part (for instance a suffix after the count line) is a text this guard reads
// and no template or listed value matches; the plant was run once, red, and is not committed.
//
// Run with: npm test

import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ComponentType, ReactNode } from 'react';
import { CONSENT_SURFACE_STUBS, SRC, h, mount, registerSurfaceHooks, sessions, type HostElement, type Surface } from '../sources/surface-test-harness.ts';

registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS });
sessions.server = null;
sessions.client = { status: 'unauthenticated', data: null };

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const AnswerView = (await load('components/answer-view/AnswerView.tsx')).default as ComponentType<Record<string, unknown>>;
const { adaptComparison } = await load('components/answer-view/adapt-comparison.ts');
const { adaptNotebook } = await load('components/answer-view/adapt-notebook.ts');
const { adaptRecord } = await load('components/answer-view/adapt-record.ts');
const WORDS: string = 'lib/cited-values/words.ts';
const { CITED_WORDS } = (await load(WORDS)) as { CITED_WORDS: Record<string, { text: string; published?: string }> };

const mounted: Surface[] = [];
afterEach(() => { for (const s of mounted.splice(0)) s.unmount(); });

// --- The allowed texts ---------------------------------------------------------------------------------------------------

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Each template of the table as a whole-string pattern, every `{name}` standing for some text. */
const TEMPLATES: RegExp[] = Object.values(CITED_WORDS).flatMap((w) => [w.text, ...(w.published ? [w.published] : [])])
  .map((t) => new RegExp(`^${t.split(/\{[A-Za-z][A-Za-z0-9]*\}/).map(escapeRe).join('[\\s\\S]+?')}$`));

interface Entry { n: number; value: unknown; shown: string; column: string }
function allowed(text: string, entries: readonly Entry[]): boolean {
  const t = text.trim();
  if (t === '') return true;
  if (TEMPLATES.some((re) => re.test(text) || re.test(t))) return true;
  return entries.some((e) => t === String(e.n) || t === String(e.value) || t === e.column || e.shown.includes(t));
}

// --- Reading the parts ---------------------------------------------------------------------------------------------------

const props = (el: HostElement) => el.props as Record<string, unknown>;
const isElement = (node: unknown): node is HostElement =>
  node !== null && typeof node === 'object' && !Array.isArray(node) && 'props' in (node as object) && typeof (node as { type?: unknown }).type === 'string';

/** Every text inside `node`: its strings and numbers, and the names its elements carry (`aria-label`, `title`). */
function textsIn(node: ReactNode, out: string[]): void {
  if (node === null || node === undefined || typeof node === 'boolean') return;
  if (typeof node === 'string' || typeof node === 'number') { out.push(String(node)); return; }
  if (Array.isArray(node)) { for (const child of node) textsIn(child, out); return; }
  if (isElement(node)) {
    for (const name of ['aria-label', 'title', 'alt']) if (typeof props(node)[name] === 'string') out.push(props(node)[name] as string);
    textsIn(props(node).children as ReactNode, out);
  }
}

/** The parts `CitedValues.tsx` draws: the list part, each mark, each open detail. */
const ROOTS = new Set(['cited-values', 'cited-mark-value', 'cited-mark', 'cited-detail']);
function strays(s: Surface, entries: readonly Entry[]): string[] {
  const texts: string[] = [];
  for (const el of s.elements()) if (ROOTS.has(String(props(el)['data-part']))) textsIn(el, texts);
  return [...new Set(texts.filter((t) => !allowed(t, entries)))];
}

/** Read the surface closed, then with each entry's detail open from its mark and from the list. */
async function readAll(model: unknown, entries: readonly Entry[], sectionHeading?: 'h2'): Promise<{ strays: string[]; read: number }> {
  const s = await mount(h(AnswerView, { model, ...(sectionHeading ? { sectionHeading } : {}) }));
  mounted.push(s);
  await s.settle();
  const found = new Set(strays(s, entries));
  let read = 0;
  for (const part of ['cited-entry-button', 'cited-mark']) {
    for (const e of entries) {
      const target = s.elements().find((el) => props(el)['data-part'] === part && Number(props(el)['data-cited-n']) === e.n);
      if (!target) continue;
      await s.click(target);
      await s.settle();
      assert.ok(s.elements().some((el) => props(el)['data-part'] === 'cited-detail'), `premise: entry ${e.n}'s detail opened from ${part}`);
      read += 1;
      for (const t of strays(s, entries)) found.add(t);
      await s.click(target);
      await s.settle();
    }
  }
  return { strays: [...found], read };
}

// --- The fixtures ----------------------------------------------------------------------------------------------------------

function place(text: string, shown: string, k = 0): [number, number] {
  let at = -1;
  for (let i = 0; i <= k; i++) at = text.indexOf(shown, at + 1);
  assert.ok(at >= 0, `premise: the fixture text holds ${shown}`);
  const start = Buffer.byteLength(text.slice(0, at), 'utf8');
  return [start, start + Buffer.byteLength(shown, 'utf8')];
}
const MODEL = 'vendor/model-fixture-1';
const INSTANCE = 'instance.example.test';
const LONG = 'Department of Housing Preservation and Development, Division of Code Enforcement, Bureau of Emergency Repair and Inspection Services';
const TEXT = `The Bronx had 1,694,251 complaints, again 1,694,251; the rate was 2.50; the office was ${LONG}; Queens had 99.`;
const LIST = [
  { n: 1, value: 1694251, shown: '1,694,251', call: 1, row: 1, column: 'count', places: [place(TEXT, '1,694,251'), place(TEXT, '1,694,251', 1)] },
  { n: 2, value: 2.5, shown: '2.50', call: 1, row: 2, column: 'rate', places: [place(TEXT, '2.50')] },
  { n: 3, value: LONG, shown: LONG, call: 1, row: 3, column: 'office', places: [place(TEXT, LONG)] },
  // Its place holds "99", not its shown: not marked, so S9 is drawn.
  { n: 4, value: 77, shown: '77', call: 1, row: 4, column: 'count', places: [place(TEXT, '99')] },
];
const start = (iteration: number, toolName: string, operationType: string) => ({ message: 'm', timestamp: 0, phase: 'tool_start', iteration, toolName, operationType, isComplete: true });
const CALLS = [
  { name: 'socrata__get_data', operationType: 'query', args: { type: 'query', dataset_id: 'cnt1-0001' }, resultSummary: { rows: 4, columns: 4 } },
  { name: 'cite_values', operationType: 'cite_values', args: { citations: [] }, citeOutcome: 'accepted' },
];
const GROUPS = [
  { iteration: 1, label: 'Querying', isComplete: true, entries: [start(1, 'socrata__get_data', 'query')] },
  { iteration: 2, label: 'Naming', isComplete: true, entries: [start(2, 'cite_values', 'cite_values')] },
];
const notebookWith = (outputs: unknown[]) => ({
  nbformat: 4, nbformat_minor: 5,
  metadata: { extensions: { 'org.civicaitools.notebook': { provenance: 'executed' } } },
  cells: [{ cell_type: 'code', metadata: { role: 'synthesis' }, execution_count: 1, source: ['x'], outputs }],
});
const sandbox = (notebook: unknown) => adaptNotebook({
  notebook, prompt: 'q', model: MODEL, portal: '', toolCalls: CALLS, stepGroups: GROUPS, instance: INSTANCE, socrataMcpUrl: null, citedValues: LIST,
});
function recordModel() {
  const pkg = {
    metadata: { schemaVersion: '0.1.0', packageId: 'cv3c', createdAt: '2026-12-10T12:00:00.000Z', signingKeyId: 'platform:fixture', captureMethod: 'chat-flow-stream' },
    prompt: { hash: 'd'.repeat(64), visibility: 'full_text', text: 'How many?' },
    queries: [
      { tool: 'socrata__get_data', operationType: 'query', arguments: { dataset_id: 'cnt1-0001' }, resultRows: 4, resultColumns: 4 },
      { tool: 'cite_values', operationType: 'cite_values', arguments: { citations: [] } },
    ],
    cost: { model: MODEL, promptTokens: 10, completionTokens: 5, totalTokens: 15, durationMs: 1000 },
    skillMetadata: { systemPromptHash: 'e'.repeat(64) },
    output: TEXT,
    summary: 'A fixture.',
    dataSources: [],
    extensions: { 'org.civicaitools.cited-values': { values: LIST } },
  };
  return adaptRecord({
    stored: pkg,
    resolution: { pkg, outputIsBlob: false, outputBlobRef: null, skillTextIsBlob: false, skillTextBlobRef: null },
    row: { slug: 'cv3c-record', summary: 'A fixture.', contentProfile: null, captureMethod: 'chat-flow-stream' },
    instance: INSTANCE,
  });
}

const SURFACES: Array<[string, () => unknown, 'h2' | undefined]> = [
  ['the live answer', () => adaptComparison({
    content: TEXT, isComplete: true, isActive: false, queryText: 'How many?', toolsCalled: CALLS, progressGroups: GROUPS,
    progressLog: GROUPS.flatMap((g) => g.entries), model: MODEL, evidenceTrace: null, instance: INSTANCE, citedValues: LIST,
  }), undefined],
  ['a Sandbox answer, markdown', () => sandbox(notebookWith([{ output_type: 'display_data', metadata: {}, data: { 'text/markdown': TEXT } }])), undefined],
  ['a Sandbox answer, outputs', () => sandbox(notebookWith([{ output_type: 'display_data', metadata: {}, data: { 'text/html': '<table><tr><td>1,694,251</td></tr></table>' } }])), undefined],
  ['a published analysis', recordModel, 'h2'],
];

test('CV3c §16.3 (b): every text the cited-values parts draw is the words table\'s or the list\'s own, on every driven surface', async () => {
  for (const [name, model, heading] of SURFACES) {
    const { strays: found, read } = await readAll(model(), LIST, heading);
    assert.ok(read >= LIST.length, `premise: ${name}: every entry's detail was opened (${read})`);
    assert.deepEqual(found, [], `${name}: texts that are neither a table string nor a value the list supplies`);
  }
});
