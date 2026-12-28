// LAYOUT-WEB W3 P1: the two run surfaces render through one view.
//
// THE VIEW, in this order, by position in the rendered markup (design §4.1):
//   1. the status row, one line, with the refused-request line under it;
//   2. the answer, with its author line;
//   3. the citation;
//   4. the steps;
//   5. the sources line ("Rows returned by <portal host>");
//   6. one disclosure, "Learn more about how this analysis was produced";
//   7. the actions.
// Each part that design §6 names carries its author line in §6's words.
//
// WHAT IS DRIVEN. Each surface as a reader meets it, rendered to static markup
// with `react-dom/server` under `node --test`:
//   - the comparison: a fixture run's stream events folded by the hook's own
//     handler (`handleComparisonEvent`), and the panel state it produced
//     rendered through `ComparisonDisplay`, the component the page mounts;
//   - the executed run: a fixture run's stream events read by the real
//     `useNotebookStream` (driven outside React, as
//     `chat-notebook-output-layout.test.ts` drives it), and the state it
//     produced rendered through `NotebookOutput`, the component the page mounts.
// The harness is the one `chat-notebook-output-layout.test.ts` uses: in-file
// `module.registerHooks()` maps `@/` to `src/` and runs `.ts`/`.tsx` under
// `src/` through `typescript.transpileModule`.
//
// A CLAIM CHECKED IN NODE, NOT IN A BROWSER: this reads server-rendered markup.
// A closed `<details>` keeps its children in that markup.
//
// THE FIXTURES CAN FAIL. Every part is present and carries content of its own;
// the author lines are computed from §6's words with the fixture's instance and
// model, so a literal cannot stand in for one; the aliased-name fixtures carry
// an aliased tool in the composed prompt, in the answer, and a `ckan__` call.
//
// Run with: npm test
//   (or: node --test --experimental-strip-types src/components/answer-view/answer-view-layout.test.ts)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as nodeModule from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { createElement, type ComponentType, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SessionProvider } from 'next-auth/react';

interface ResolveResult { url: string; format?: string | null; shortCircuit?: boolean }
interface LoadResult { format: string; source?: string; shortCircuit?: boolean }
type NextResolve = (specifier: string, context?: unknown) => ResolveResult;
type NextLoad = (url: string, context?: unknown) => LoadResult;
// Typed here because the installed `@types/node` predates `registerHooks`.
const { registerHooks } = nodeModule as unknown as {
  registerHooks(hooks: {
    resolve?: (specifier: string, context: unknown, nextResolve: NextResolve) => ResolveResult;
    load?: (url: string, context: unknown, nextLoad: NextLoad) => LoadResult;
  }): void;
};

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, '..', '..');

// The executed run's hook is driven outside React: FOR THE HOOK MODULE ONLY,
// `react` is a state cell and `@/lib/sse-client` hands it the fixture's events.
const HOOK_FILE = path.join(SRC, 'hooks/useNotebookStream.ts');
const HOOK_STUB_PREFIX = 'file:///layout-web-w3-p1-hook-stub/';
const HOOK_STUBS: Record<string, string> = {
  react: `
    export function useState(initial) {
      globalThis.__w3p1Hook.state = typeof initial === 'function' ? initial() : initial;
      const set = (update) => {
        globalThis.__w3p1Hook.state = typeof update === 'function' ? update(globalThis.__w3p1Hook.state) : update;
      };
      return [globalThis.__w3p1Hook.state, set];
    }
    export function useCallback(fn) { return fn; }
    export function useRef(value) { return { current: value }; }`,
  '@/lib/sse-client': `
    export async function connectSSE({ onEvent, onComplete }) {
      for (const event of globalThis.__w3p1Hook.events) onEvent(event);
      if (onComplete) onComplete();
    }`,
};

function firstFile(candidates: string[]): string | null {
  for (const candidate of candidates) {
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch { /* next candidate */ }
  }
  return null;
}

function candidatesFor(base: string): string[] {
  return [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')];
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    const from = (context as { parentURL?: string }).parentURL;
    if (from?.startsWith('file:') && fileURLToPath(from) === HOOK_FILE && specifier in HOOK_STUBS) {
      return { url: `${HOOK_STUB_PREFIX}${encodeURIComponent(specifier)}.mjs`, format: 'module', shortCircuit: true };
    }
    if (/^next\/[a-z-]+$/.test(specifier) && specifier !== 'next/server') return nextResolve(`${specifier}.js`, context);
    if (specifier.startsWith('@/')) {
      const found = firstFile(candidatesFor(path.join(SRC, specifier.slice(2))));
      if (found === null) throw new Error(`answer-view test hook: cannot resolve ${specifier}`);
      return { url: pathToFileURL(found).href, shortCircuit: true };
    }
    if (specifier.startsWith('.') && from?.startsWith('file:') && fileURLToPath(from).startsWith(SRC)) {
      const found = firstFile(candidatesFor(path.resolve(path.dirname(fileURLToPath(from)), specifier)));
      if (found !== null) return { url: pathToFileURL(found).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(loadUrl, context, nextLoad) {
    if (loadUrl.startsWith(HOOK_STUB_PREFIX)) {
      const key = decodeURIComponent(loadUrl.slice(HOOK_STUB_PREFIX.length).replace(/\.mjs$/, ''));
      return { format: 'module', source: HOOK_STUBS[key], shortCircuit: true };
    }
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
const { default: ComparisonDisplay } = (await import('@/components/ComparisonDisplay')) as unknown as { default: AnyComponent };
const { default: NotebookOutput } = (await import('@/components/notebook/NotebookOutput')) as unknown as { default: AnyComponent };
const { default: ChatNotebookOutput } = (await import('@/components/notebook/ChatNotebookOutput')) as unknown as { default: AnyComponent };
// CV3b (contract Q2): the root layout's cited-values setting, mounted around the view as the layout mounts it.
const { CitedValuesSetting } = (await import('@/components/CitedValuesSetting')) as unknown as { CitedValuesSetting: ComponentType<{ children?: ReactNode }> };
const { EvidenceOriginProvider } = (await import('@/components/EvidenceOriginProvider')) as unknown as {
  EvidenceOriginProvider: ComponentType<{ value: Record<string, string | null>; children?: ReactNode }>;
};
const { AnswerLayoutsProvider } = (await import('@/components/answer-view/AnswerLayoutsProvider')) as unknown as {
  AnswerLayoutsProvider: ComponentType<{ value: unknown; children?: ReactNode }>;
};
const { handleComparisonEvent } = (await import('@/hooks/useStreamingComparison')) as unknown as {
  handleComparisonEvent: (event: Record<string, unknown>, set: (update: unknown) => void) => void;
};
const { TraceBuilder, CIVICAITOOLS_TRACE_CONFIG, runRecordAttributes } = await import('@/lib/evidence/trace');
const { formatModelName } = await import('@/lib/models');
const { readNotebookProvenanceOfNotebook } = await import('@/lib/notebook-author/notebook-provenance-reading');
const { upstreamToolName } = await import('@/lib/mcp/operation-types');

// --- The fixture's identity ------------------------------------------------------

const INSTANCE = 'instance.example.test';
const MODEL = 'fixture/model-w3p1';
const PORTAL = 'portal.example.test';
const QUESTION = 'QUESTIONMARKER-w3p1 How many complaints were filed?';
const DISCLOSURE_LABEL = 'Learn more about how this analysis was produced';

// §6's words, with the fixture's instance and model: the vocabulary each
// author line is checked against. A line the view writes differently fails.
const SECTION_6 = {
  question: 'Question, written by you',
  answer: `Answer, written by the AI (${formatModelName(MODEL)})`,
  computed: 'Tables and figures, computed in the sandbox from the data returned',
  steps: `Steps, written by ${INSTANCE} from the AI's calls`,
  sources: `Rows returned by ${PORTAL}`,
  summaryByModel: 'Summary, written by the AI',
  summaryDerived: `Summary, derived by ${INSTANCE} from the answer`,
  citation: `Citation, assembled by ${INSTANCE}`,
  instructions: `Instructions, written by ${INSTANCE} and the data source's skill`,
  timing: `Measured by ${INSTANCE}`,
};

// --- Providers -------------------------------------------------------------------

function withProviders(element: ReactNode, instance: string | null = INSTANCE, layouts?: unknown): string {
  // LAYOUT-WEB W4 P1: with `layouts`, the instance's layouts reach the view through its provider.
  const laidOut = layouts === undefined ? element : createElement(AnswerLayoutsProvider, { value: layouts }, element);
  const origin = createElement(EvidenceOriginProvider, {
    value: { origin: instance ? `https://${instance}` : null, host: instance, platformTitle: null },
  }, laidOut);
  const Session = SessionProvider as unknown as ComponentType<{ session: null; children?: ReactNode }>;
  // CV3b: under the root layout's cited-values setting, which mounts nothing with the setting off.
  return renderToStaticMarkup(createElement(Session, { session: null }, createElement(CitedValuesSetting, null, origin)));
}

// --- Markup readers --------------------------------------------------------------

function elementEnd(html: string, start: number, tag: string): number {
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'g');
  re.lastIndex = start;
  let depth = 0;
  for (let m = re.exec(html); m !== null; m = re.exec(html)) {
    depth += m[1] === '/' ? -1 : 1;
    if (depth === 0) return m.index + m[0].length;
  }
  throw new Error(`no closing </${tag}> for the element at ${start}`);
}

function at(html: string, needle: string, from = 0): number {
  const i = html.indexOf(needle, from);
  assert.ok(i >= 0, `the markup does not contain ${JSON.stringify(needle)}`);
  return i;
}

function occurrences(html: string, needle: string): number[] {
  const found: number[] = [];
  for (let i = html.indexOf(needle); i >= 0; i = html.indexOf(needle, i + 1)) found.push(i);
  return found;
}

interface Disclosure { start: number; end: number; openTag: string; summaryText: string }

function requireDisclosure(html: string): Disclosure {
  const re = /<details\b[^>]*>/g;
  for (let m = re.exec(html); m !== null; m = re.exec(html)) {
    const summary = /^<summary\b[^>]*>([\s\S]*?)<\/summary>/.exec(html.slice(m.index + m[0].length));
    if (summary === null) continue;
    const summaryText = summary[1].replace(/<[^>]*>/g, '');
    if (summaryText !== DISCLOSURE_LABEL) continue;
    return { start: m.index, end: elementEnd(html, m.index, 'details'), openTag: m[0], summaryText };
  }
  assert.fail(`no <details> whose summary reads "${DISCLOSURE_LABEL}" is rendered`);
}

/** The text of every author line, by its key, in document order. */
function authorLines(html: string): Array<{ key: string; text: string; at: number }> {
  return [...html.matchAll(/<(\w+)\b[^>]*\bdata-author="([^"]+)"[^>]*>([\s\S]*?)<\/\1>/g)]
    .map((m) => ({ key: m[2], text: unescape(m[3].replace(/<!-- -->/g, '').replace(/<[^>]*>/g, '')), at: m.index ?? -1 }));
}

function unescape(text: string): string {
  return text.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

/** The element `<tag … data-part="name"…>` that opens first, or a failure saying there is none. */
function part(html: string, name: string, from = 0): { start: number; end: number; markup: string } {
  const re = new RegExp(`<(\\w+)\\b[^>]*\\bdata-part="${name}"[^>]*>`, 'g');
  re.lastIndex = from;
  const m = re.exec(html);
  assert.ok(m !== null, `no element with data-part="${name}" is rendered`);
  const end = elementEnd(html, m.index, m[1]);
  return { start: m.index, end, markup: html.slice(m.index, end) };
}

/** The seven parts every surface has, in the default layout's order. */
const SEVEN = ['answer', 'sources', 'status-row', 'steps', 'citation', 'disclosure', 'actions'] as const;

/** Each of the seven parts' first position; the disclosure is found by its label. */
function partPositions(html: string): number[] {
  return SEVEN.map((name) => (name === 'disclosure' ? requireDisclosure(html).start : part(html, name).start));
}

// --- The comparison: a fixture run, driven through the hook's handler ------------

const SYSTEM_PROMPT_HASH_MARKER = 'b'.repeat(64);
const MCP_SERVER_HOST = 'mcp-fixture.example.test';
const ANSWERED = { type: 'query', dataset_id: 'erm2-nwe9', portal: PORTAL, select: 'count(*)', where: "borough = 'QUEENS'" };
const REJECTED = { type: 'query', dataset_id: 'qq7x-k2rd', portal: PORTAL, select: 'count(*)' };
const SCHEMA = { resource_id: 'res-0001' };
const COMPARISON_ANSWER = 'COMPARISONANSWER-w3p1: **4,812** complaints. The analysis called socrata__get_data twice.';

function comparisonTrace(): Record<string, unknown> {
  const builder = new TraceBuilder(CIVICAITOOLS_TRACE_CONFIG);
  builder.startRoot('analysis', {});
  const skill = builder.startSpan('skill_fetch');
  builder.endSpan(skill, { 'skill.text_hash': SYSTEM_PROMPT_HASH_MARKER });
  builder.endRoot(runRecordAttributes({
    assertedDate: '2026-10-18',
    mcpServers: [{ url: `https://${MCP_SERVER_HOST}/mcp`, name: 'socrata' }],
    toolDefinitions: [],
    sourcesOffered: [],
    components: [],
  }));
  return builder.finalize() as unknown as Record<string, unknown>;
}

const progress = (fields: Record<string, unknown>) => ({ type: 'progress', ...fields });

function comparisonEvents(answer: string): Array<Record<string, unknown>> {
  return [
    progress({ message: 'Analyzing your question...', phase: 'analyze' }),
    progress({ message: 'Searching for datasets about "noise"...', phase: 'tool_start', iteration: 1, toolName: 'socrata__search', operationType: 'search', args: { query: 'noise' } }),
    progress({ message: 'Searching for datasets about "noise"...', phase: 'tool_complete', iteration: 1, toolName: 'socrata__search', operationType: 'search', duration_ms: 840 }),
    progress({ message: 'Thinking...', phase: 'thinking', iteration: 1 }),
    progress({ message: 'Counting 311 Service Requests...', phase: 'tool_start', iteration: 2, toolName: 'socrata__get_data', operationType: 'query', args: ANSWERED }),
    progress({ message: 'Counting records in qq7x-k2rd...', phase: 'tool_start', iteration: 2, toolName: 'socrata__get_data', operationType: 'query', args: REJECTED }),
    progress({ message: 'Counting 311 Service Requests...', phase: 'tool_complete', iteration: 2, toolName: 'socrata__get_data', operationType: 'query', duration_ms: 1210 }),
    progress({ message: 'Counting records in qq7x-k2rd...', phase: 'tool_complete', iteration: 2, toolName: 'socrata__get_data', operationType: 'query', duration_ms: 3050, failed: true, failureKind: 'timeout' }),
    progress({ message: 'Thinking...', phase: 'thinking', iteration: 2 }),
    progress({ message: 'Reading the schema...', phase: 'tool_start', iteration: 3, toolName: 'boston_opencontext__ckan__get_schema', operationType: 'metadata', args: SCHEMA }),
    progress({ message: 'Reading the schema...', phase: 'tool_complete', iteration: 3, toolName: 'boston_opencontext__ckan__get_schema', operationType: 'metadata', duration_ms: 300 }),
    { type: 'token', content: answer },
    {
      type: 'complete',
      data: {
        content: answer,
        duration_ms: 9400,
        tokens_used: 2100,
        prompt_tokens: 1800,
        completion_tokens: 300,
        tools_called: [
          { name: 'socrata__search', args: { query: 'noise' }, operationType: 'search', duration_ms: 840, reason: 'to find datasets about "noise"' },
          { name: 'socrata__get_data', args: ANSWERED, operationType: 'query', duration_ms: 1210, resultSummary: { rows: 1, columns: 1 }, reason: 'to count complaints' },
          { name: 'socrata__get_data', args: REJECTED, operationType: 'query', duration_ms: 3050, failed: true, failureKind: 'timeout', reason: 'to count permits' },
          { name: 'boston_opencontext__ckan__get_schema', args: SCHEMA, operationType: 'metadata', duration_ms: 300, reason: 'to understand dataset structure' },
        ],
      },
    },
    { type: 'trace', data: comparisonTrace() },
  ];
}

interface ComparisonState { withMcp: Record<string, unknown>; evidenceTrace: unknown }

function comparisonState(answer: string): ComparisonState {
  const panel = { content: '', progress: null, progressLog: [], progressGroups: [], isComplete: false };
  let state: Record<string, unknown> = {
    withoutMcp: { ...panel }, withMcp: { ...panel }, isLoading: true, error: null, evidenceTrace: null, mcpOnly: true,
  };
  const set = (update: unknown) => {
    state = typeof update === 'function' ? (update as (s: typeof state) => typeof state)(state) : update as typeof state;
  };
  for (const event of comparisonEvents(answer)) handleComparisonEvent({ ...event, panel: 'withMcp' }, set);
  return state as unknown as ComparisonState;
}

function renderComparison(state: ComparisonState, options: { answerFirst?: boolean; instance?: string | null; layouts?: unknown } = {}): string {
  return withProviders(createElement(ComparisonDisplay, {
    withoutMcp: null,
    withMcp: null,
    isLoading: false,
    modelName: 'Fixture model',
    isStreaming: true,
    streamingWithoutMcp: { content: '', progress: null, progressLog: [], progressGroups: [], isComplete: false },
    streamingWithMcp: state.withMcp,
    queryText: QUESTION,
    portal: PORTAL,
    model: MODEL,
    evidenceTrace: state.evidenceTrace,
    answerFirst: options.answerFirst ?? true,
  }), options.instance === undefined ? INSTANCE : options.instance, options.layouts);
}

const COMPARISON_STATE = comparisonState(COMPARISON_ANSWER);
const COMPARISON = renderComparison(COMPARISON_STATE);

// --- The executed run: a fixture run, read by the real hook ------------------------

const RUN_ANSWER = 'RUNANSWER-w3p1: **42** complaints. The notebook called socrata__get_data.';
const TABLE_MARKER = 'TABLEMARKER-w3p1';
const COMPOSED_PROMPT = 'SYSTEMPROMPTMARKER-w3p1. Call socrata__get_data with type=query to count rows.';

function notebookWith(outputs: unknown[], provenance: string | null, summary = true): Record<string, unknown> {
  return {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: {
      extensions: {
        ...(summary ? { 'org.civicaitools.summary': { analysisDescription: 'SUMMARYDESC-w3p1', headlineFinding: 'SUMMARYFINDING-w3p1' } } : {}),
        'org.civicaitools.execution': {
          executedAt: '2026-10-18T12:00:00Z',
          executionDuration_ms: 4200,
          sandboxId: 'fixture-sandbox',
          environment: { python: 'PYTHONMARKER-w3p1', libraries: { pandas: '2.2.3' } },
        },
        ...(provenance !== null ? { 'org.civicaitools.notebook': { provenance } } : {}),
      },
    },
    cells: [
      { cell_type: 'markdown', metadata: {}, source: ['# Fixture notebook\n'] },
      { cell_type: 'code', metadata: { role: 'synthesis' }, execution_count: 1, source: ['display(Markdown(answer))\n'], outputs },
    ],
  };
}

const markdownOutput = (md: string) => ({ output_type: 'display_data', metadata: {}, data: { 'text/markdown': md } });
const tableOutput = { output_type: 'execute_result', metadata: {}, data: { 'text/html': `<table><tr><td>${TABLE_MARKER}</td></tr></table>` } };

const RUN_NOTEBOOK = notebookWith([markdownOutput(RUN_ANSWER), tableOutput], 'executed');

const TOOL = 'socrata__get_data';
const RUN_ARGS = {
  metadata: { type: 'metadata', dataset_id: 'erm2-nwe9', portal: PORTAL },
  count: { type: 'query', dataset_id: 'erm2-nwe9', portal: PORTAL, select: 'count(*)' },
  permits: { type: 'query', dataset_id: 'qq7x-k2rd', portal: PORTAL, where: "issued > '2026-01-01'" },
};

function lines(iteration: number, message: string, toolName: string, operationType: string, failed = false): Array<Record<string, unknown>> {
  const failure = failed ? { failed: true, failureKind: 'timeout' } : {};
  return [
    { type: 'phase_a_progress', phase: 'tool_start', iteration, message, toolName, operationType },
    { type: 'phase_a_progress', phase: 'tool_complete', iteration, message, toolName, operationType, ...failure },
  ];
}

function runEvents(notebook: Record<string, unknown>, through: 'complete' | 'C' = 'complete'): Array<Record<string, unknown>> {
  const phaseA: Array<Record<string, unknown>> = [
    { type: 'metadata', composedSystemPrompt: COMPOSED_PROMPT, composedSystemPromptHash: 'c'.repeat(64), signingKeyId: 'fixture-key' },
    { type: 'phase', name: 'A', message: 'Discovering datasets…' },
    ...lines(1, 'Reading the columns', TOOL, 'metadata'),
    ...lines(1, 'Counting complaints', TOOL, 'query'),
    ...lines(2, 'Querying permits', TOOL, 'query', true),
    ...lines(3, 'Reading the schema', 'boston_opencontext__ckan__get_schema', 'metadata'),
  ];
  const calls: Array<Record<string, unknown>> = [
    { type: 'phase_a_tool_call', name: TOOL, operationType: 'metadata', reason: 'x', args: RUN_ARGS.metadata, duration_ms: 120 },
    { type: 'phase_a_tool_call', name: TOOL, operationType: 'query', reason: 'x', args: RUN_ARGS.count, resultSummary: { rows: 7, columns: 1 }, duration_ms: 300 },
    { type: 'phase_a_tool_call', name: TOOL, operationType: 'query', reason: 'x', args: RUN_ARGS.permits, failed: true, failureKind: 'timeout', duration_ms: 45000 },
    { type: 'phase_a_tool_call', name: 'boston_opencontext__ckan__get_schema', operationType: 'metadata', reason: 'x', args: SCHEMA, duration_ms: 90 },
  ];
  const rest: Array<Record<string, unknown>> = [
    { type: 'phase_a_answer', content: RUN_ANSWER },
    { type: 'phase', name: 'B', message: 'Synthesizing notebook…' },
    { type: 'phase', name: 'C', message: 'Executing in sandbox…' },
  ];
  if (through === 'C') return [...phaseA, ...calls, ...rest];
  return [
    ...phaseA, ...calls, ...rest,
    { type: 'notebook', notebook, sandboxId: 'fixture-sandbox', executionDuration_ms: 4900, validation: { ok: true, issues: [] } },
    { type: 'phase', name: 'D', message: 'Finalizing…' },
    { type: 'publish_inputs', trace: { resourceSpans: [] }, tokenUsage: { promptTokens: 10, completionTokens: 5 }, answer: RUN_ANSWER, duration_ms: 50000 },
    { type: 'phase', name: 'complete', message: 'Done.' },
  ];
}

interface HookCell { state: Record<string, unknown>; events: Array<Record<string, unknown>> }
const hookCell: HookCell = { state: {}, events: [] };
(globalThis as unknown as { __w3p1Hook: HookCell }).__w3p1Hook = hookCell;
const { useNotebookStream: notebookStreamOutsideReact } = (await import(pathToFileURL(HOOK_FILE).href)) as {
  useNotebookStream: () => { start: (query: string, model: string, portal: string) => Promise<void> };
};

async function stateAfter(events: Array<Record<string, unknown>>): Promise<Record<string, unknown>> {
  hookCell.events = events;
  await notebookStreamOutsideReact().start(QUESTION, MODEL, PORTAL);
  return hookCell.state;
}

function renderRun(state: Record<string, unknown>, instance: string | null = INSTANCE, layouts?: unknown): string {
  return withProviders(createElement(NotebookOutput, { state, prompt: QUESTION, model: MODEL, portal: PORTAL }), instance, layouts);
}

const RUN_STATE = await stateAfter(runEvents(RUN_NOTEBOOK));
const RUN = renderRun(RUN_STATE);

// --- Criterion (1): the seven parts in order, each author line in §6's words -------

test('W3 P1 (1) the comparison: answer, sources line, status row, steps, citation, disclosure, actions, in that order', () => {
  const positions = partPositions(COMPARISON);
  assert.deepEqual([...positions].sort((a, b) => a - b), positions, `the seven parts in order (found ${positions.join(', ')})`);
  assert.ok(part(COMPARISON, 'answer').markup.includes('COMPARISONANSWER-w3p1'), 'the answer part carries the answer');
  assert.ok(part(COMPARISON, 'steps').markup.includes('Hide steps'), 'the steps part carries the progress log’s completed steps, all shown inside the fold (npstorey/civic-ai-tools#399)');
  assert.ok(part(COMPARISON, 'sources').markup.includes('rows returned'), 'the sources line carries the provenance line');
  assert.ok(part(COMPARISON, 'actions').markup.includes('Copy'), 'the actions part carries the controls');
  const d = requireDisclosure(COMPARISON);
  assert.doesNotMatch(d.openTag, /\bopen\b/, 'the disclosure is closed by default');
  assert.equal(occurrences(COMPARISON, DISCLOSURE_LABEL).length, 1, 'one disclosure');
});

test('W3 P1 (1) the executed run: answer, sources line, status row, steps, citation, disclosure, actions, in that order', () => {
  const positions = partPositions(RUN);
  assert.deepEqual([...positions].sort((a, b) => a - b), positions, `the seven parts in order (found ${positions.join(', ')})`);
  assert.ok(part(RUN, 'answer').markup.includes('RUNANSWER-w3p1'), 'the answer part carries the answer');
  assert.ok(part(RUN, 'steps').markup.includes('data-part="step"'), 'the steps part carries the steps');
  assert.ok(part(RUN, 'sources').markup.includes('rows returned'), 'the sources line carries the provenance line');
  assert.ok(part(RUN, 'actions').markup.includes('Sign in to publish'), 'the actions part carries the Publish control');
  const d = requireDisclosure(RUN);
  assert.ok(part(RUN, 'actions').start >= d.end, 'the actions follow the disclosure');
});

test('W3 P1 (1) the comparison: each author line reads §6’s words for this instance and model', () => {
  const lines = authorLines(COMPARISON);
  const d = requireDisclosure(COMPARISON);
  const expected: Array<[string, string, 'outside' | 'inside']> = [
    ['answer', SECTION_6.answer, 'outside'],
    ['citation', SECTION_6.citation, 'outside'],
    ['steps', SECTION_6.steps, 'outside'],
    ['sources', SECTION_6.sources, 'outside'],
    ['instructions', SECTION_6.instructions, 'inside'],
  ];
  for (const [key, text, where] of expected) {
    const found = lines.filter((l) => l.key === key);
    assert.ok(found.length > 0, `no "${key}" author line`);
    for (const l of found) assert.equal(l.text, text, `the "${key}" author line`);
    const first = found[0].at;
    assert.ok(where === 'inside' ? first > d.start && first < d.end : first < d.start, `the "${key}" line sits ${where} the disclosure`);
  }
  assert.ok(part(COMPARISON, 'steps').markup.includes(SECTION_6.steps.replace(/'/g, '&#x27;')), 'the steps line sits in the steps part');
  assert.ok(part(COMPARISON, 'sources').markup.includes(SECTION_6.sources), 'the sources line names the portal host the rows came from');
});

test('W3 P1 (1) the executed run: each author line reads §6’s words for this instance and model', () => {
  const lines = authorLines(RUN);
  const d = requireDisclosure(RUN);
  const expected: Array<[string, string, 'outside' | 'inside']> = [
    ['answer', SECTION_6.answer, 'outside'],
    ['computed', SECTION_6.computed, 'outside'],
    ['citation', SECTION_6.citation, 'outside'],
    ['steps', SECTION_6.steps, 'outside'],
    ['sources', SECTION_6.sources, 'outside'],
    ['question', SECTION_6.question, 'inside'],
    ['instructions', SECTION_6.instructions, 'inside'],
    ['summary', SECTION_6.summaryByModel, 'inside'],
  ];
  for (const [key, text, where] of expected) {
    const found = lines.filter((l) => l.key === key);
    assert.ok(found.length > 0, `no "${key}" author line`);
    for (const l of found) assert.equal(l.text, text, `the "${key}" author line`);
    const first = found[0].at;
    assert.ok(where === 'inside' ? first > d.start && first < d.end : first < d.start, `the "${key}" line sits ${where} the disclosure`);
  }
});

test('W3 P1 (1) a summary the notebook did not state is labelled as the instance’s, derived from the answer', async () => {
  const legacy = notebookWith([markdownOutput(RUN_ANSWER)], 'executed', false);
  // The derived summary is the first sentence of a legacy synthesis section;
  // a notebook with a rendering cell derives none, so this one has the section.
  (legacy.cells as unknown[]).splice(1, 1, { cell_type: 'markdown', metadata: {}, source: [`## Synthesis\n\n${RUN_ANSWER}\n`] });
  const html = renderRun(await stateAfter(runEvents(legacy)));
  const summary = authorLines(html).filter((l) => l.key === 'summary');
  assert.deepEqual(summary.map((l) => l.text), [SECTION_6.summaryDerived]);
});

test('W3 P1 (1) with no instance declared, the lines that name it are omitted and the others stay', () => {
  const comparison = renderComparison(COMPARISON_STATE, { instance: null });
  const run = renderRun(RUN_STATE, null);
  for (const html of [comparison, run]) {
    const keys = authorLines(html).map((l) => l.key);
    for (const key of ['citation', 'steps', 'instructions']) assert.ok(!keys.includes(key), `"${key}" is omitted without an instance`);
    assert.ok(keys.includes('answer') && keys.includes('sources'), 'the answer and sources lines stay');
    assert.ok(!html.includes('instance.example.test'), 'no instance is named');
  }
});

// --- Criterion (2): the timing bar ---------------------------------------------------

test('W3 P1 (2) the timing bar names two measured segments, neither Planning nor Synthesis, and is labelled by the instance', () => {
  const img = /<div[^>]*\brole="img"[^>]*\baria-label="([^"]*)"/.exec(COMPARISON);
  assert.ok(img !== null, 'no timing bar (role="img") is rendered');
  const label = img[1];
  assert.doesNotMatch(label, /Planning|Synthesis/, `the bar's aria-label names an estimated segment: "${label}"`);
  const segments = label.split(', ');
  assert.equal(segments.length, 2, `the bar's aria-label names two segments: "${label}"`);
  for (const s of segments) assert.match(s, /^[A-Za-z ]+ \d+\.\ds$/, `a segment reads "<name> <seconds>s": "${s}"`);
  const segmentsRendered = occurrences(COMPARISON, 'class="timing-segment"').length;
  assert.equal(segmentsRendered, 2, `two segments are drawn (found ${segmentsRendered})`);
  const group = /<div[^>]*\brole="group"[^>]*\baria-label="([^"]*)"/.exec(COMPARISON);
  assert.ok(group !== null && group[1].includes(INSTANCE), `the bar's group label names the instance: "${group?.[1]}"`);
  const timing = authorLines(COMPARISON).filter((l) => l.key === 'timing');
  assert.deepEqual(timing.map((l) => l.text), [SECTION_6.timing], 'the bar is labelled "Measured by <instance>"');
});

// --- Criterion (3): one answer component ---------------------------------------------

test('W3 P1 (3) one fixture answer renders byte-identical markup in the comparison’s and the executed run’s answer part', () => {
  const ANSWER = 'ONEANSWER-w3p1: **42** complaints, in [the portal](https://portal.example.test/) and a table:\n\n| a | b |\n|---|---|\n| 1 | 2 |';
  const comparison = part(renderComparison(comparisonState(ANSWER)), 'answer').markup;
  const fromCell = part(withProviders(createElement(ChatNotebookOutput, {
    notebook: notebookWith([markdownOutput(ANSWER)], 'executed'), prompt: QUESTION, model: MODEL, portal: PORTAL, toolCalls: [],
  })), 'answer').markup;
  const legacy = notebookWith([], 'executed');
  (legacy.cells as unknown[]).splice(1, 1, { cell_type: 'markdown', metadata: {}, source: [`## Synthesis\n\n${ANSWER}\n`] });
  const fromLegacy = part(withProviders(createElement(ChatNotebookOutput, {
    notebook: legacy, prompt: QUESTION, model: MODEL, portal: PORTAL, toolCalls: [],
  })), 'answer').markup;
  assert.ok(comparison.includes('ONEANSWER-w3p1'), 'premise: the comparison’s answer part carries the answer');
  assert.equal(fromCell, comparison, 'the executed run (a rendering cell’s markdown output) and the comparison render the same answer markup');
  assert.equal(fromLegacy, comparison, 'the executed run (a legacy synthesis section) and the comparison render the same answer markup');
});

test('W3 P2 fix 1 (2) no element of the answer carries react-markdown’s node prop, on the comparison or the executed run', () => {
  const ANSWER = 'NODEANSWER-w3p2f1: see [the portal](https://portal.example.test/) for **42** rows.';
  const comparisonHtml = renderComparison(comparisonState(ANSWER));
  const comparison = part(comparisonHtml, 'answer').markup;
  const run = part(withProviders(createElement(ChatNotebookOutput, {
    notebook: notebookWith([markdownOutput(ANSWER)], 'executed'), prompt: QUESTION, model: MODEL, portal: PORTAL, toolCalls: [],
  })), 'answer').markup;
  for (const [surface, markup] of [['the comparison', comparison], ['the executed run', run]] as const) {
    assert.ok(/<a\b[^>]*href="https:\/\/portal\.example\.test\/"/.test(markup), `${surface}: premise: the fixture answer renders a link`);
    assert.doesNotMatch(markup, /\snode=/, `${surface}: an answer element carries a node attribute`);
  }
  assert.doesNotMatch(part(comparisonHtml, 'sources').markup, /\snode=/, 'the sources line’s links carry a node attribute');
  assert.equal(run, comparison, 'criterion (3)’s byte-identity still holds');
});

// --- Criterion (4): rule 3, by text ----------------------------------------------------

function before(html: string, needle: string, surface: string): void {
  const d = requireDisclosure(html);
  const first = at(html, needle);
  assert.ok(first < d.start, `${surface}: ${JSON.stringify(needle)} first appears inside the disclosure`);
}

test('W3 P1 (4) every honest-provenance sentence the run states renders outside the disclosure, in the reader’s spelling', async () => {
  // The sandbox sentence in the reader's spelling ("a signed sandbox"), which
  // the status row states. Tightened by the W3 fix: the signers' "Production
  // method" now states the notebook's own reading too, so the run's older
  // spelling is nowhere on the run.
  before(RUN, 'Executed in a signed sandbox', 'the executed run');
  assert.equal(occurrences(RUN, 'Executed in signed sandbox').length, 0, 'the older spelling is nowhere on the run');
  before(RUN, '1 of 4 requests did not complete.', 'the executed run');
  before(RUN, 'This request did not complete.', 'the executed run');
  for (const [provenance, sentence] of [['skeleton', 'Analysis notebook (not executed)'], [null, 'Whether this notebook ran is not stated']] as const) {
    const html = renderRun(await stateAfter(runEvents(notebookWith([markdownOutput(RUN_ANSWER)], provenance))));
    before(html, sentence, `the executed run (${provenance ?? 'no provenance'})`);
  }
  before(COMPARISON, '1 of 4 requests did not complete.', 'the comparison');
});

// --- Criterion (5): the executed run's status row is the notebook's reading -------------

test('W3 P1 (5) the executed run’s status row states the notebook’s reading, for an executed notebook and for one that was not', () => {
  const cases: Array<[string | null, string]> = [['executed', 'Executed in a signed sandbox'], ['skeleton', 'Analysis notebook (not executed)'], [null, 'Whether this notebook ran is not stated']];
  for (const [provenance, spelled] of cases) {
    const notebook = notebookWith([markdownOutput(RUN_ANSWER)], provenance);
    const reading = readNotebookProvenanceOfNotebook(notebook).label;
    assert.equal(reading, spelled, `premise: the reader spells ${provenance ?? 'an absent provenance'} "${spelled}"`);
    const html = withProviders(createElement(ChatNotebookOutput, { notebook, prompt: QUESTION, model: MODEL, portal: PORTAL, toolCalls: [] }));
    const row = part(html, 'status-row').markup;
    assert.ok(row.includes(`>${reading}<`), `the status row states "${reading}": ${row}`);
    assert.ok(!row.includes('Executed in signed sandbox'), 'and not the fixed text');
    for (const other of cases.map((c) => c[1]).filter((s) => s !== spelled)) assert.ok(!row.includes(other), `and not "${other}"`);
  }
});

// --- Criterion (6): the fork-facing deletion ----------------------------------------------

test('W3 P1 (6) read from the source: ChatNotebookOutput renders through AnswerView and holds no layout of its own', () => {
  const source = fs.readFileSync(path.join(SRC, 'components/notebook/ChatNotebookOutput.tsx'), 'utf8');
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  assert.match(code, /import AnswerView\b[^;]*from '@\/components\/answer-view\/AnswerView'/, 'ChatNotebookOutput imports AnswerView');
  assert.match(code, /import \{[^}]*\badaptNotebook\b[^}]*\} from '@\/components\/answer-view\/adapt-notebook'/, 'ChatNotebookOutput imports the notebook adapter');
  assert.equal(code.match(/<AnswerView\b/g)?.length ?? 0, 1, 'ChatNotebookOutput renders one AnswerView');
  for (const [what, pattern] of [
    ['an element of its own', /<(?!AnswerView\b|\/AnswerView\b)[a-zA-Z]/],
    ['a style', /\bstyle=/],
    ['a section heading', /[A-G] · /],
    ['a part marker', /data-part=/],
    ['the disclosure label', /Learn more about how/],
  ] as const) {
    assert.doesNotMatch(code, pattern, `ChatNotebookOutput.tsx holds ${what}`);
  }
});

// --- Criterion (9): no exposed tool name in text the site writes --------------------------

/** The markup a reader reads: scripts and styles removed. */
function readerFacing(html: string): string {
  return html.replace(/<script\b[\s\S]*?<\/script>/g, '').replace(/<style\b[\s\S]*?<\/style>/g, '');
}

/** The tokens that hold the separator `__`. */
const separated = (text: string) => [...text.matchAll(/[A-Za-z0-9_]*[A-Za-z0-9]__[A-Za-z0-9_]+/g)].map((m) => m[0]);

/** A name is exposed when the dispatch map reads an upstream name out of it. */
const exposed = (token: string) => upstreamToolName(token) !== token;

/** The text with the exempt regions removed: the answer (first and as F) and B's composed prompt. */
function withoutExempt(html: string): { rest: string; exempt: string[] } {
  const exempt: string[] = [];
  let rest = readerFacing(html);
  for (const name of ['answer', 'composed-prompt']) {
    for (;;) {
      const re = new RegExp(`<(\\w+)\\b[^>]*\\bdata-part="${name}"[^>]*>`);
      const m = re.exec(rest);
      if (m === null) break;
      const end = elementEnd(rest, m.index, m[1]);
      exempt.push(rest.slice(m.index, end));
      rest = rest.slice(0, m.index) + rest.slice(end);
    }
  }
  return { rest, exempt };
}

test('W3 P1 (9) the comparison: no text the site writes names a tool by its exposed name; the answer is exempt as the record’s own words', () => {
  assert.ok(COMPARISON_ANSWER.includes('socrata__get_data'), 'premise: the answer names an aliased tool');
  const { rest, exempt } = withoutExempt(COMPARISON);
  assert.equal(exempt.filter((e) => e.includes('socrata__get_data')).length, 2, 'the aliased name is in the answer, first and as F');
  const leaked = separated(rest).filter(exposed);
  assert.deepEqual(leaked, [], 'site-written text names a tool by its exposed name');
  for (const token of separated(rest)) assert.equal(upstreamToolName(token), token, `"${token}" is an upstream name holding the separator`);
  assert.ok(requireDisclosure(COMPARISON).end > requireDisclosure(COMPARISON).start, 'premise: the disclosure, where B sits, is rendered');
});

test('W3 P1 (9) the executed run: no text the site writes names a tool by its exposed name; B’s prompt and the answer are exempt, and a ckan__ name is upstream', () => {
  assert.ok(COMPOSED_PROMPT.includes('socrata__get_data') && RUN_ANSWER.includes('socrata__get_data'), 'premise: the prompt and the answer name an aliased tool');
  const { rest, exempt } = withoutExempt(RUN);
  assert.equal(exempt.filter((e) => e.includes(COMPOSED_PROMPT.slice(0, 20))).length, 1, 'B’s composed prompt is one exempt region');
  assert.equal(exempt.filter((e) => e.includes('RUNANSWER-w3p1')).length, 2, 'the answer is two exempt regions, first and as F');
  const leaked = separated(rest).filter(exposed);
  assert.deepEqual(leaked, [], 'site-written text names a tool by its exposed name');
  const upstream = separated(rest);
  assert.ok(upstream.includes('ckan__get_schema'), 'premise: the ckan__ call’s upstream name is stated (in D) — the exemption is exercised');
  for (const token of upstream) assert.equal(upstreamToolName(token), token, `"${token}" is an upstream name holding the separator`);
});

// --- Item 2: the left panel keeps its own panel ---------------------------------------------

test('W3 P1 item 2: side by side, the without-data panel keeps its own panel and the view renders once, in the with-data panel', () => {
  const html = renderComparison(COMPARISON_STATE, { answerFirst: false });
  const without = at(html, '>Without data tools</h3>');
  const withData = at(html, '>With data tools</h3>');
  assert.ok(without < withData, 'premise: the without-data panel renders first');
  for (const name of SEVEN.filter((n) => n !== 'disclosure')) {
    const all = occurrences(html, `data-part="${name}"`);
    assert.equal(all.length, name === 'answer' ? 2 : 1, `"${name}" renders ${name === 'answer' ? 'twice' : 'once'}`);
    assert.ok(all[0] > withData, `"${name}" renders in the with-data panel`);
  }
});

// --- Item 3: the four phase rows while running become the step view's rows ---------------

// UX pass row 22 changed what follows the steps while the run is under way:
// the later phases are a list with their state marks (below), not closing rows.
test('W3 P1 item 3: while the run is under way, its progress is the step view: a step per Phase A iteration, then the later phases with their marks', async () => {
  const running = await stateAfter(runEvents(RUN_NOTEBOOK, 'C'));
  (running as { isLoading: boolean }).isLoading = true;
  (running as { completedAt: number | null }).completedAt = null;
  const html = renderRun(running);
  assert.ok(html.includes('Working on your answer'), 'premise: the progress panel renders');
  const steps = part(html, 'steps').markup;
  assert.equal(occurrences(steps, 'data-part="step" ').length, 3, 'one step per Phase A iteration');
  assert.equal(occurrences(html, 'data-part="closing-row"').length, 0, 'no closing rows while the run is under way');
  assert.deepEqual(laterPhases(html).map((r) => r.label), ['Writing the notebook', 'Running it in a sandbox', 'Checking the result'], 'a row for each later phase, reported or not');
  assert.equal(occurrences(html, 'Finding the data').length, 0, 'the fixed row for Phase A is gone: its steps stand for it');
});

// --- UX pass row 22: the later phases keep their state marks after the steps appear ------------
//
// At the base, once the run had a step, the four glyph rows were replaced by
// the steps and the later phases appeared only as closing rows: bare text, no
// mark, no counter, and no row for a phase not yet reported. Now the live
// panel lists B, C and D under the steps with the glyphs the fixed rows use
// (a check done, a spinner active with its counter, a circle pending), and
// renders no closing rows while the run is active; the finished run keeps
// its closing rows (the executed-run golden).

/** The live panel's later-phase rows: each row's label and the glyph it shows. The pending circle's colour is
 * `--border-field` since npstorey/civic-ai-tools#399, 3:1 on white, where `--border-color` was 1.4:1. */
function laterPhases(html: string): Array<{ label: string; glyph: 'check' | 'spinner' | 'pending' | 'none'; counter: boolean }> {
  const list = /<ul data-part="later-phases"[^>]*>(.*?)<\/ul>/.exec(html)?.[1] ?? '';
  return [...list.matchAll(/<li\b.*?<\/li>/g)].map((m) => {
    const row = m[0];
    const glyph = row.includes('✓') ? 'check' : /animation:spin/.test(row) ? 'spinner' : /border:2px solid var\(--border-field\)/.test(row) ? 'pending' : 'none';
    const words = unescape(row.replace(/<[^>]*>/g, ' ').replace('✓', '')).replace(/\s+/g, ' ').trim();
    const counter = / \d+:\d\d$/.test(words);
    return { label: words.replace(/ \d+:\d\d$/, ''), glyph, counter };
  });
}

const throughPhase = (events: Array<Record<string, unknown>>, last: string) => {
  const order = ['A', 'B', 'C', 'D', 'complete'];
  return events.filter((e) => e.type !== 'phase' || order.indexOf(e.name as string) <= order.indexOf(last));
};

test('UX pass row 22: with steps and phase B active, three later-phase rows: one spinner with its counter, two pending circles', async () => {
  const running = await stateAfter(throughPhase(runEvents(RUN_NOTEBOOK, 'C'), 'B'));
  (running as { isLoading: boolean }).isLoading = true;
  (running as { completedAt: number | null }).completedAt = null;
  assert.equal(running.phase, 'B', 'premise: phase B is the latest reported');
  const html = renderRun(running);
  assert.ok(html.includes('data-part="steps"'), 'premise: the steps box is shown');
  assert.deepEqual(laterPhases(html), [
    { label: 'Writing the notebook', glyph: 'spinner', counter: true },
    { label: 'Running it in a sandbox', glyph: 'pending', counter: false },
    { label: 'Checking the result', glyph: 'pending', counter: false },
  ]);
  assert.equal(occurrences(html, 'data-part="closing-row"').length, 0, 'closing rows render while the run is active');
});

test('UX pass row 22: with steps and phase complete before the notebook arrives, the three rows show checks', async () => {
  const events = [...runEvents(RUN_NOTEBOOK, 'C'), { type: 'phase', name: 'D', message: 'Finalizing…' }, { type: 'phase', name: 'complete', message: 'Done.' }];
  const running = await stateAfter(events);
  (running as { isLoading: boolean }).isLoading = true;
  (running as { completedAt: number | null }).completedAt = null;
  assert.equal(running.phase, 'complete', 'premise: the run reported complete');
  assert.equal(running.notebook ?? null, null, 'premise: no notebook has arrived');
  assert.deepEqual(laterPhases(renderRun(running)).map((r) => [r.label, r.glyph]), [
    ['Writing the notebook', 'check'],
    ['Running it in a sandbox', 'check'],
    ['Checking the result', 'check'],
  ]);
});

test('UX pass row 22: the finished run keeps its closing rows and shows no later-phase list', () => {
  assert.equal(occurrences(RUN, 'data-part="closing-row"').length, 3, 'premise: the finished run has its closing rows');
  assert.equal(laterPhases(RUN).length, 0);
});

// --- UX pass row 21: before any step, the four phase rows read the table's words ------------------

test('UX pass row 21: before any step, the four phase rows read "Finding the data" to "Checking the result", in order', async () => {
  const started = await stateAfter([{ type: 'phase', name: 'A', message: 'Discovering datasets…' }]);
  (started as { isLoading: boolean }).isLoading = true;
  (started as { completedAt: number | null }).completedAt = null;
  const html = renderRun(started);
  const list = /<ul\b[^>]*>(.*?)<\/ul>/.exec(html)?.[1] ?? '';
  const labels = [...list.matchAll(/<li\b.*?<\/li>/g)].map((m) => unescape(m[0].replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim().replace(/ \d+:\d\d$/, ''));
  assert.deepEqual(labels, ['Finding the data', 'Writing the notebook', 'Running it in a sandbox', 'Checking the result'], `the four rows read: ${labels.join(' | ')}`);
});

// --- UX pass row 20: the progress panel's title and paragraph, in the reader's words ------------
//
// At the base: "Generating reproducible notebook" over "The four-phase pipeline
// discovers data, writes a Jupyter notebook, runs it in a sandbox, and stamps
// execution metadata. Typically takes 30 to 90 seconds."

test('UX pass row 20: the progress panel says what the site is doing, and how long it takes, in the reader\'s words', async () => {
  const running = await stateAfter(runEvents(RUN_NOTEBOOK, 'C'));
  (running as { isLoading: boolean }).isLoading = true;
  (running as { completedAt: number | null }).completedAt = null;
  const text = unescape(renderRun(running).replace(/<!-- -->/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' '));
  assert.ok(text.includes('Working on your answer'), `the panel's title is not the reader's: ${text.slice(0, 300)}`);
  assert.ok(text.includes('This site finds the data, writes the steps as a notebook, runs them in a sandbox, and checks the result. It usually takes 30 to 90 seconds.'), `the panel's paragraph is not the reader's: ${text.slice(0, 400)}`);
  assert.ok(!text.includes('Generating reproducible notebook') && !text.includes('four-phase pipeline'), 'the old words are still shown');
});

// --- Fix 1 (1): the comparison's citation states no execution ---------------------
//
// The comparison never runs in a sandbox and records no execution time, so its
// citation preview states neither "Executed" nor any date: a date there would
// be the moment the page rendered, which the run did not record. The executed
// run's preview keeps the notebook's own `executedAt`.
//
// RED at ff00464: the comparison's preview read "[Executed: <render date>]"
// and "(<render year>)".

const MONTHS = /\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/;

/** The text of a citation part, tags removed. */
const citationText = (html: string) => unescape(part(html, 'citation').markup.replace(/<!-- -->/g, '').replace(/<[^>]*>/g, ' '));

test('W3 P1 fix 1 (1) the comparison’s citation preview states no execution and no date the run did not record; the executed run’s states its own', () => {
  const comparison = citationText(COMPARISON);
  assert.ok(comparison.includes('QUESTIONMARKER-w3p1'), 'premise: the preview cites the question');
  assert.doesNotMatch(comparison, /Executed/, `the comparison's citation states an execution: ${comparison}`);
  assert.doesNotMatch(comparison, MONTHS, `the comparison's citation states a date the run did not record: ${comparison}`);
  assert.doesNotMatch(comparison, /\b(19|20)\d\d\b/, `the comparison's citation states a year the run did not record: ${comparison}`);
  const executedAt = '2026-10-18T12:00:00Z';
  const stated = new Date(executedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  assert.ok(citationText(RUN).includes(`[Executed: ${stated}]`), `the executed run's citation states the notebook's own executedAt (${stated})`);
});

// --- Criterion (9), the live view ------------------------------------------------------
//
// While the run is under way, the progress panel shows the step view and,
// beneath it, the latest detail line. The fixture stops in Phase A just after
// its last captured call, which is aliased and has no operation type, so the
// detail line is written from that call's name. Nothing in the live view is
// the record's own words, so nothing is exempt: no `__` at all.
//
// RED at ff00464: the detail line read "nyc_charter__get_section (to call get_section)".

test('W3 P1 (9) the live view: no text the site writes names a tool by its exposed name, for a call with no operation type', async () => {
  const phaseA = runEvents(RUN_NOTEBOOK, 'C').filter((e) => e.type !== 'phase' || e.name === 'A')
    .filter((e) => e.type !== 'phase_a_answer');
  // The call's progress lines and its captured call carry no operation type.
  const charter = { iteration: 4, message: 'Reading the charter', toolName: 'nyc_charter__get_section' };
  const events = [
    ...phaseA,
    { type: 'phase_a_progress', phase: 'tool_start', ...charter },
    { type: 'phase_a_progress', phase: 'tool_complete', ...charter },
    { type: 'phase_a_tool_call', name: 'nyc_charter__get_section', reason: 'to call get_section', args: { section: '1' }, duration_ms: 40 },
  ];
  const running = await stateAfter(events);
  (running as { isLoading: boolean }).isLoading = true;
  (running as { completedAt: number | null }).completedAt = null;
  assert.equal((running.toolCalls as Array<{ name: string }>).at(-1)?.name, 'nyc_charter__get_section', 'premise: the last captured call is aliased');
  assert.equal((running.toolCalls as Array<{ operationType?: string }>).at(-1)?.operationType, undefined, 'premise: and has no operation type');
  const html = renderRun(running);
  assert.ok(html.includes('Working on your answer') && html.includes('data-part="steps"'), 'premise: the live view renders, with its steps');
  assert.ok(typeof running.detail === 'string' && html.includes(unescape(running.detail as string).slice(0, 8)), 'premise: the detail line renders');
  const text = readerFacing(html);
  const i = text.indexOf('__');
  assert.equal(i, -1, `the live view prints an exposed name: …${text.slice(Math.max(0, i - 80), i + 40)}…`);
});

// --- The W3 fix -----------------------------------------------------------------
//
// (3) F2: the signers' production method states the notebook's own reading
// (`readNotebookProvenanceOfNotebook`: its label, then its detail), as the
// status row does. A notebook that did not run, or does not say, renders no
// sentence that claims execution. The two not-run fixtures carry no execution
// stamp, as a notebook that was not executed does not, so each reading's words
// can only come from that reading.
// (4) F3: an answer the site or the sandbox wrote — the run's `none`, a cell
// with no outputs, a cell whose only outputs are errors — sits under no
// "written by the model" line, in the answer or in F. A mixed set keeps today's.

const { NOTEBOOK_PROVENANCE_SIGNALS } = await import('@/lib/evidence/trust-signal');

function renderNotebook(notebook: Record<string, unknown>): string {
  return withProviders(createElement(ChatNotebookOutput, { notebook, prompt: QUESTION, model: MODEL, portal: PORTAL, toolCalls: [] }));
}

function withoutExecutionStamp(notebook: Record<string, unknown>): Record<string, unknown> {
  const extensions = (notebook.metadata as { extensions: Record<string, unknown> }).extensions;
  delete extensions['org.civicaitools.execution'];
  return notebook;
}

const plainText = (markup: string) => unescape(markup.replace(/<!-- -->/g, '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ');

/** The text between the signers' "Production method" heading and the next heading. */
function productionMethod(html: string): string {
  const from = at(html, '>Production method</h3>');
  const to = html.lastIndexOf('<h3', at(html, '>Attestations</h3>', from));
  return plainText(html.slice(from + 1, to));
}

/** Sentences that claim the notebook ran: the executed reading's words, and the run's older ones. */
const EXECUTION_CLAIMS = [
  NOTEBOOK_PROVENANCE_SIGNALS.executed.label,
  NOTEBOOK_PROVENANCE_SIGNALS.executed.detail as string,
  'Executed in signed sandbox',
  'real cell execution',
  'authored, executed',
  'Executed:',
  'execution metadata',
  'Execution captured',
];

const PROVENANCE_CASES: Array<[string, Record<string, unknown>]> = [
  ['executed', notebookWith([markdownOutput(RUN_ANSWER)], 'executed')],
  ['not executed', withoutExecutionStamp(notebookWith([markdownOutput(RUN_ANSWER)], 'skeleton'))],
  ['provenance not stated', withoutExecutionStamp(notebookWith([markdownOutput(RUN_ANSWER)], null))],
];

test('W3 fix (3) the signers’ production method states the notebook’s own reading: its label, then its detail', () => {
  for (const [name, notebook] of PROVENANCE_CASES) {
    const reading = readNotebookProvenanceOfNotebook(notebook);
    const method = productionMethod(renderNotebook(notebook));
    const label = method.indexOf(reading.label);
    assert.ok(label >= 0, `${name}: the production method states "${reading.label}": ${method}`);
    assert.ok(method.indexOf(reading.detail as string, label) > label, `${name}: and under it "${reading.detail}"`);
    for (const other of PROVENANCE_CASES.filter(([n]) => n !== name)) {
      const words = readNotebookProvenanceOfNotebook(other[1]);
      assert.equal(method.includes(words.label), false, `${name}: and not another reading’s "${words.label}"`);
    }
    assert.ok(method.includes('The signed envelope is created at publish time.'), `${name}: the sentence true under every reading stays`);
  }
});

test('W3 fix (3) a notebook that did not run, or does not say, renders no sentence that claims execution', () => {
  const executed = plainText(renderNotebook(PROVENANCE_CASES[0][1]));
  // The run's two older phrases are retired by this fix, so the premise reads the others.
  for (const claim of EXECUTION_CLAIMS.filter((c) => c !== 'Executed in signed sandbox' && c !== 'authored, executed')) {
    assert.ok(executed.includes(claim), `premise: the instrument sees "${claim}" on the executed notebook’s run`);
  }
  for (const [name, notebook] of PROVENANCE_CASES.slice(1)) {
    const text = plainText(renderNotebook(notebook));
    for (const claim of EXECUTION_CLAIMS) assert.equal(text.includes(claim), false, `${name}: the run states "${claim}"`);
  }
});

const errorOutput = { output_type: 'error', ename: 'ValueError', evalue: 'ERRMARK-w3fix', traceback: ['TRACEMARK-w3fix'] };

test('W3 fix (4) the run’s none, a cell with no outputs, and a cell whose only outputs are errors: each renders its own text, under no "written by the model" line', () => {
  const none = notebookWith([], 'executed');
  (none.cells as unknown[]).splice(1, 1, { cell_type: 'markdown', metadata: {}, source: ['# No rendering cell, no synthesis section\n'] });
  const cases: Array<[string, Record<string, unknown>, string]> = [
    ['the run’s none', none, 'No synthesis was produced for this analysis.'],
    ['an executed cell with no outputs', notebookWith([], 'executed'), 'The synthesis cell did not produce any outputs.'],
    ['a cell whose only outputs are errors', notebookWith([errorOutput, { ...errorOutput, evalue: 'ERRMARK2-w3fix' }], 'executed'), 'ValueError: ERRMARK-w3fix'],
  ];
  for (const [name, notebook, fallback] of cases) {
    const html = renderNotebook(notebook);
    const answers = occurrences(html, '<div data-part="answer"').map((s) => html.slice(s, elementEnd(html, s, 'div')));
    assert.equal(answers.length, 2, `${name}: the answer part is placed first and as F`);
    for (const a of answers) assert.ok(plainText(a).includes(fallback), `${name}: the answer part renders "${fallback}"`);
    assert.doesNotMatch(html, /Answer, written by the (?:model|AI)\b/, `${name}: no line names the model as the answer’s author`);
    assert.deepEqual(authorLines(html).filter((l) => l.key === 'answer' || l.key === 'computed'), [], `${name}: no answer author line`);
    assert.ok(authorLines(html).some((l) => l.key === 'question'), `${name}: premise: the other author lines stay`);
  }
});

test('W3 fix (4) a mixed set keeps today’s line: markdown beside an error, and a stream output', () => {
  const stream = { output_type: 'stream', name: 'stdout', text: 'STREAMMARK-w3fix' };
  for (const [name, outputs] of [
    ['markdown beside an error', [markdownOutput(RUN_ANSWER), errorOutput]],
    ['a stream output', [stream]],
  ] as const) {
    const html = renderNotebook(notebookWith([...outputs], 'executed'));
    assert.deepEqual(authorLines(html).filter((l) => l.key === 'answer').map((l) => l.text), [SECTION_6.answer, SECTION_6.answer], `${name}: the model’s line, over the answer and over F`);
  }
});

// --- LAYOUT-WEB W4 P1: the layout, the toggle, the page's line -----------------------
//
// The view places its seven parts by a layout (`src/lib/answer-layout/`). Each
// surface is rendered through the component its page mounts, with no layout
// setting (the built-ins, `answer-first` the default) and with the instance's
// layouts handed to the view's provider: `envelope-order` as the default, and
// two fixture layouts. The toggle's choice is read from the session in the
// browser only (the server reads none), so a chosen layout is driven here as
// the instance's default; the choice itself is pinned in
// `src/lib/answer-layout/index.test.ts`.
//
// THE INSTRUMENT. `viewChildren` splits the view's root into its top-level
// elements and names the part each belongs to. Every part carries content of
// its own (the fixtures' markers), so a part dropped, doubled or changed shows
// as a different list or a different element: the elements under a second
// layout must be the default's, byte for byte, in another order.

// PINNED TO VERSION 2 (npstorey/civic-ai-tools#399). What this block holds is what `answer-view/2` draws, and the
// goldens below were taken under it, so it renders under the version 2 layouts, handed in where it used to rely on the
// default. The built-ins are version 3 now; `answer-view-version-3.test.ts` and the version 3 goldens
// (`answer-view-earlier-versions.test.ts`) hold what they draw.

const { ANSWER_FIRST_V2: ANSWER_FIRST, ENVELOPE_ORDER_V2: ENVELOPE_ORDER, VERSION_2_LAYOUTS } = await import('@/lib/answer-layout/version-2-layouts-fixture');
type Layout = typeof ANSWER_FIRST;

/** An instance whose default is `layout`, offering it beside the version 2 built-ins. */
const instanceWith = (layout: Layout) => ({
  default: layout,
  offered: [layout, ...VERSION_2_LAYOUTS.offered.filter((l) => l.name !== layout.name)],
});

const { ANSWER_FIRST: BUILT_IN_ANSWER_FIRST } = await import('@/lib/answer-layout');

const VIEW_ROOT = '<div style="max-width:900px;margin:0 auto">';

/** The part a top-level element of the view belongs to. */
function partOfChild(markup: string): string {
  if (/^<div data-part="(status-row|refused-requests)"/.test(markup)) return 'status';
  if (markup.startsWith('<div style="margin-bottom:24px">') || markup.startsWith('<h2')) return 'answer';
  if (markup.startsWith('<div data-part="citation"')) return 'citation';
  if (markup.startsWith('<div data-part="steps"')) return 'steps';
  if (markup.startsWith('<div data-part="sources"')) return 'sources';
  if (markup.startsWith('<details data-part="disclosure"')) return 'disclosure';
  if (markup.startsWith('<div data-part="actions"')) return 'actions';
  if (markup.startsWith('<div data-part="layout-foot"')) return 'foot';
  assert.fail(`the view holds an element no part accounts for: ${markup.slice(0, 120)}`);
}

/** The view's top-level elements, in order. */
function viewChildren(html: string): Array<{ part: string; markup: string }> {
  const root = html.lastIndexOf(VIEW_ROOT, at(html, 'data-part="status-row"'));
  assert.ok(root >= 0, 'no view root before the status row');
  const close = elementEnd(html, root, 'div') - '</div>'.length;
  const children: Array<{ part: string; markup: string }> = [];
  for (let i = root + VIEW_ROOT.length; i < close;) {
    const tag = /^<(\w+)\b/.exec(html.slice(i));
    assert.ok(tag !== null, `the view holds text of its own at ${i}: ${html.slice(i, i + 80)}`);
    const end = elementEnd(html, i, tag[1]);
    children.push({ part: partOfChild(html.slice(i, end)), markup: html.slice(i, end) });
    i = end;
  }
  return children;
}

/** The parts, in order, one entry per run of elements that belong to one part. */
const sequence = (children: Array<{ part: string }>) =>
  children.map((c) => c.part).filter((p, i, all) => i === 0 || all[i - 1] !== p);

/** The elements other than the foot, sorted: what a reorder must leave unchanged. */
const elements = (children: Array<{ part: string; markup: string }>) =>
  children.filter((c) => c.part !== 'foot').map((c) => c.markup).sort();

const ANSWER_FIRST_SEQUENCE = ['status', 'answer', 'citation', 'steps', 'sources', 'disclosure', 'actions', 'foot'];
const ENVELOPE_ORDER_SEQUENCE = ['status', 'disclosure', 'steps', 'answer', 'sources', 'citation', 'actions', 'foot'];

/** The view without its foot (the layout's line and the toggle). */
function withoutLayoutFoot(html: string): string {
  const start = html.indexOf('<div data-part="layout-foot"');
  if (start < 0) return html;
  return html.slice(0, start) + html.slice(elementEnd(html, start, 'div'));
}

/** The disclosure's section headings, in order. */
const sectionTitles = (html: string) => {
  const d = requireDisclosure(html);
  return [...html.slice(d.start, d.end).matchAll(/<h3\b[^>]*>([^<]*)<\/h3>/g)].map((m) => m[1]).filter((t) => / · /.test(t));
};

const W4_SURFACES: Array<[string, (layouts?: unknown) => string]> = [
  ['the comparison', (layouts = VERSION_2_LAYOUTS) => renderComparison(COMPARISON_STATE, { layouts })],
  ['the executed run', (layouts = VERSION_2_LAYOUTS) => renderRun(RUN_STATE, INSTANCE, layouts)],
];

const FIXTURE_OMITS_CITATION: Layout = {
  ...ENVELOPE_ORDER,
  name: 'fixture-omits-citation',
  order: ENVELOPE_ORDER.order.filter((n) => n !== 'citation'),
};
const FIXTURE_UNKNOWN_PART: Layout = {
  ...ENVELOPE_ORDER,
  name: 'fixture-unknown-part',
  order: ['status', 'TIMELINE-w4p1', ...ENVELOPE_ORDER.order.slice(1)],
  disclosure: { ...ENVELOPE_ORDER.disclosure, order: ['A', 'APPENDIX-w4p1', ...ENVELOPE_ORDER.disclosure.order.slice(1)] },
};

for (const [name, renderWith] of W4_SURFACES) {
  test(`W4 P1 (4) ${name}: at version 2, the parts render in answer-first's order, then the foot`, () => {
    assert.deepEqual(sequence(viewChildren(renderWith())), ANSWER_FIRST_SEQUENCE);
  });

  test(`W4 P1 (4) ${name}: with envelope-order chosen, the order changes and every part is still present, byte for byte`, () => {
    const byDefault = viewChildren(renderWith());
    const envelope = viewChildren(renderWith(instanceWith(ENVELOPE_ORDER)));
    assert.deepEqual(sequence(envelope), ENVELOPE_ORDER_SEQUENCE);
    assert.deepEqual(elements(envelope), elements(byDefault), 'the same elements, reordered: none dropped, doubled or changed');
  });

  test(`W4 P1 (4) ${name}: rules 2 to 4 hold under both built-ins`, () => {
    const renders = [renderWith(), renderWith(instanceWith(ENVELOPE_ORDER))];
    const [first, second] = renders.map((html) => ({
      html,
      sections: sectionTitles(html),
      authors: authorLines(html).map((l) => `${l.key}: ${l.text}`).sort(),
    }));
    // Rule 2: the disclosure holds the same sections, in the same order, and the answer is placed twice.
    assert.ok(first.sections.length >= 3, `premise: the disclosure holds its sections (${first.sections.join(', ')})`);
    assert.deepEqual(second.sections, first.sections, 'the disclosure’s sections');
    for (const { html } of [first, second]) {
      assert.equal(occurrences(html, '<div data-part="answer"').length, 2, 'the answer, first and as F');
      // Rule 3: the status row's reading and the refused-request line sit outside the disclosure.
      const d = requireDisclosure(html);
      for (const marker of ['data-part="status-row"', 'data-part="refused-requests"']) {
        const i = at(html, marker);
        assert.ok(i < d.start || i > d.end, `${marker} sits outside the disclosure`);
      }
    }
    // Rule 4: every author line, word for word, as many times.
    assert.ok(first.authors.length >= 5, 'premise: the run carries its author lines');
    assert.deepEqual(second.authors, first.authors, 'the author lines');
  });

  test(`W4 P1 (5) ${name}: the foot line names the layout and its version under each built-in, outside the disclosure`, () => {
    for (const layout of [ANSWER_FIRST, ENVELOPE_ORDER]) {
      const html = renderWith(instanceWith(layout));
      const line = `Shown under layout ${layout.name} v${layout.version}`;
      assert.equal(occurrences(html, line).length, 1, `"${line}" once`);
      const children = viewChildren(html);
      assert.equal(children.at(-1)?.part, 'foot', 'the foot closes the view');
      assert.ok(children.at(-1)?.markup.includes(`<span data-part="layout-line">${line}</span>`), 'the line sits in the foot');
      const d = requireDisclosure(html);
      assert.ok(at(html, line) > d.end, 'outside the disclosure');
    }
    assert.ok(renderWith().includes('Shown under layout answer-first v2'), 'and the version 2 default’s line');
  });

  test(`W4 P1 (8) ${name}: a layout that omits a part renders it at its default place, every part present`, () => {
    const byDefault = viewChildren(renderWith());
    const omits = viewChildren(renderWith(instanceWith(FIXTURE_OMITS_CITATION)));
    // The citation's default place is directly after the answer.
    assert.deepEqual(sequence(omits), ['status', 'disclosure', 'steps', 'answer', 'citation', 'sources', 'actions', 'foot']);
    assert.deepEqual(elements(omits), elements(byDefault), 'the same elements: none dropped');
  });

  test(`W4 P1 (8) ${name}: a layout naming an unknown part renders the seven parts and nothing else`, () => {
    const envelope = renderWith(instanceWith(ENVELOPE_ORDER));
    const unknown = renderWith(instanceWith(FIXTURE_UNKNOWN_PART));
    assert.deepEqual(sequence(viewChildren(unknown)), ENVELOPE_ORDER_SEQUENCE);
    assert.equal(withoutLayoutFoot(unknown), withoutLayoutFoot(envelope), 'the markup is envelope-order’s, but for the foot');
    assert.doesNotMatch(unknown, /TIMELINE-w4p1|APPENDIX-w4p1/, 'an unknown name renders nothing');
  });
}

// --- fix 1 (F7): which payload fields take effect in this release ---------------------
//
// `disclosure.label` and `disclosure.openByDefault` change the markup. Of the
// steps' two fields, `openByDefault` folds or opens the steps at `answer-view/3`
// and changes nothing before it, and `placement` changes nothing at any version,
// as docs/deploy.md says.

test('W4 P1 fix 1 (F7) disclosure.label and disclosure.openByDefault take effect; steps.openByDefault does at answer-view/3 only; steps.placement does not', () => {
  const byDefault = renderRun(RUN_STATE, INSTANCE, VERSION_2_LAYOUTS);
  const fields: Layout = {
    ...ANSWER_FIRST,
    name: 'fixture-fields',
    disclosure: { ...ANSWER_FIRST.disclosure, label: 'LABEL-w4p1fix1', openByDefault: true },
  };
  const html = renderRun(RUN_STATE, INSTANCE, instanceWith(fields));
  assert.match(html, /<details data-part="disclosure" open=""[^>]*><summary[^>]*>LABEL-w4p1fix1<\/summary>/, 'the label, and open');
  assert.doesNotMatch(byDefault, /<details data-part="disclosure" open=""/, 'premise: closed by default');
  const steps: Layout = { ...ANSWER_FIRST, name: 'fixture-steps', steps: { placement: 'SIDEWAYS-w4p1fix1', openByDefault: false } };
  const stepsHtml = renderRun(RUN_STATE, INSTANCE, instanceWith(steps));
  assert.equal(withoutLayoutFoot(stepsHtml), withoutLayoutFoot(byDefault), 'at answer-view/2 the steps fields change nothing');

  const atVersion3 = (steps: Layout['steps']) =>
    withoutLayoutFoot(renderRun(RUN_STATE, INSTANCE, instanceWith({ ...BUILT_IN_ANSWER_FIRST, name: 'fixture-steps-v3', steps })));
  const folded = atVersion3({ placement: 'below', openByDefault: false });
  const open = atVersion3({ placement: 'below', openByDefault: true });
  assert.equal(occurrences(folded, 'data-part="steps-fold"').length, 1, 'at answer-view/3, openByDefault false folds the steps');
  assert.equal(occurrences(open, 'data-part="steps-fold"').length, 0, 'and true leaves them open');
  assert.equal(part(open, 'steps').markup, part(folded, 'steps').markup, 'the steps themselves are the same either way');
  assert.equal(atVersion3({ placement: 'SIDEWAYS-w4p1fix1', openByDefault: false }), folded, 'placement changes nothing');
});

test('W4 P1 (4) the toggle sits in the foot, offers the instance’s layouts, and marks the default chosen', () => {
  for (const [name, renderWith] of W4_SURFACES) {
    const foot = viewChildren(renderWith()).at(-1)?.markup ?? '';
    const options = [...foot.matchAll(/<option value="([^"]+)"( selected="")?>([^<]*)<\/option>/g)];
    assert.deepEqual(options.map((m) => [m[1], m[3]]), [['answer-first@2', 'answer-first v2'], ['envelope-order@2', 'envelope-order v2']], `${name}: the built-ins, the default first`);
    assert.deepEqual(options.filter((m) => m[2] !== undefined).map((m) => m[1]), ['answer-first@2'], `${name}: the default is the one chosen`);
    const configured = viewChildren(renderWith(instanceWith(ENVELOPE_ORDER))).at(-1)?.markup ?? '';
    assert.match(configured, /<option value="envelope-order@2" selected="">/, `${name}: an instance’s default is the one chosen`);
  }
});

// --- W4 P1 (10): the run's citation preview states no date the run did not record ------
//
// An executed reading whose notebook carries no execution stamp: the preview's
// "[Executed: …]" states no date, and the plain text no year. At the base it
// stated the moment the page rendered.

test('W4 P1 (10) an executed reading with no execution stamp: the citation preview states no date and no year', () => {
  const html = renderNotebook(withoutExecutionStamp(notebookWith([markdownOutput(RUN_ANSWER)], 'executed')));
  const text = citationText(html);
  assert.ok(text.includes('[Executed]'), `the preview still states the notebook’s reading: ${text}`);
  assert.doesNotMatch(text, MONTHS, `the preview states a date the run did not record: ${text}`);
  assert.doesNotMatch(text, /\b(19|20)\d\d\b/, `the preview states a year the run did not record: ${text}`);
  assert.ok(citationText(RUN).includes('[Executed: October 18, 2026]'), 'premise: a stamped run states its own date');
});

// --- W4 P1 (11): nothing moves at version 2 ------------------------------------------------
//
// Under the version 2 layouts, the default when these were taken, each
// surface's markup, without the foot, equals the base's.
// THE GOLDENS WERE NOT WRITTEN BY HAND: each is this block's output on the base
// (website main 641a82f), the base tree running this block with
// `W4P1_UNCHANGED_OUT` set, where `withoutLayoutFoot` removes nothing. Rendered
// in UTC, so a time the markup states reads the same on every host.
// RE-CAPTURED, NOT EDITED, where a later change moved words on purpose: the
// comparison's golden by this block on the UX pass branch (row 12, the servers
// row relabelled "Data sources this site could use" and its entry named), its
// diff from the base's capture confined to that row's two text nodes; the
// executed run's golden by this block on the same branch (row 21, the closing
// rows' phase words mapped by phase name), its diff confined to those three
// labels; and again for row 23 (a duration in seconds), its diff confined to
// the three duration strings; and again for the owner's fix to phase D's
// words ("Checking the result"), its diff that one closing-row label; and again
// for R10 P1 (#682): both goldens, their diff confined to section C, the
// "Data portal" label renamed "Socrata portal" and one card inserted after the
// servers row, "Sources chosen by: not recorded" (the fixture's trace states
// no routing).
// NARROWED, NOT RE-CAPTURED, by npstorey/civic-ai-tools#399. The run's controls
// (the buttons, the time and tokens, the accuracy line) are the surface's and no
// layout's, and that change made them one component for both session types, so
// the golden's differ from what is drawn now. The goldens keep their bytes, and
// `withoutControls` takes the controls out of both sides: what a layout draws,
// and where it puts the actions part, is still held to the base's bytes. The
// controls' own words are held by `components/shared/run-controls-driven.test.ts`.

const UNCHANGED_OUT = process.env.W4P1_UNCHANGED_OUT;

/** The footer control's two blocks under the answer, as the goldens have them and as they are drawn now. */
const FOOTER_BLOCKS = [
  /<div (?:data-control="footer" )?style="flex-shrink:0;border-top:1px solid var\(--success\)[^>]*>/,
  /<div (?:data-control="footer" )?style="flex-shrink:0;padding:8px 24px;font-size:11px[^>]*>/,
];

/** A surface's markup with what is inside the actions part, and the footer control's blocks, taken out. */
function withoutControls(html: string): string {
  const actions = /<div data-part="actions"[^>]*>/.exec(html);
  assert.ok(actions, 'premise: the markup has its actions part');
  const inner = actions.index + actions[0].length;
  let out = html.slice(0, inner) + html.slice(elementEnd(html, actions.index, 'div') - '</div>'.length);
  for (const block of FOOTER_BLOCKS) {
    const m = block.exec(out);
    if (m !== null) out = out.slice(0, m.index) + out.slice(elementEnd(out, m.index, 'div'));
  }
  // What held the two blocks under an executed run, now empty.
  return out.replace('<div style="width:100%;max-width:900px;margin:0 auto"></div>', '');
}

test('npstorey/civic-ai-tools#399: what `withoutControls` takes out of the two goldens is the controls and nothing else', () => {
  const comparison = fs.readFileSync(path.join(HERE, 'w4p1-unchanged-comparison.golden.txt'), 'utf8');
  const run = fs.readFileSync(path.join(HERE, 'w4p1-unchanged-executed-run.golden.txt'), 'utf8');
  for (const [name, golden, words] of [
    ['the comparison', comparison, ['Copy', 'Notebook', 'Sign in to publish', 'Completed in', 'Tokens:', 'AI-generated analysis may contain errors.']],
    ['the executed run', run, ['Sign in to publish']],
  ] as const) {
    const kept = withoutControls(golden);
    const actionsAt = golden.indexOf('<div data-part="actions"');
    assert.ok(kept.startsWith(golden.slice(0, actionsAt)), `${name}: everything before the actions part is kept`);
    for (const word of words) assert.ok(golden.slice(actionsAt).includes(word) && !kept.slice(actionsAt).includes(word), `${name}: "${word}" is a control's`);
  }
  // After the comparison's controls: its own styles, and the panel without data tools.
  assert.ok(withoutControls(comparison).includes('Without data tools'), 'the other panel is kept');
});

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

for (const [name, file, renderIt] of [
  ['the comparison', 'w4p1-unchanged-comparison.golden.txt', () => renderComparison(COMPARISON_STATE, { layouts: VERSION_2_LAYOUTS })],
  ['the executed run', 'w4p1-unchanged-executed-run.golden.txt', () => renderRun(RUN_STATE, INSTANCE, VERSION_2_LAYOUTS)],
] as const) {
  test(`W4 P1 (11) ${name}: at version 2, the markup without the foot and the controls equals the base’s`, () => {
    const actual = withoutLayoutFoot(inUtc(renderIt));
    if (UNCHANGED_OUT !== undefined) {
      fs.writeFileSync(path.join(UNCHANGED_OUT, file), actual);
      return;
    }
    const goldenPath = path.join(HERE, file);
    assert.ok(fs.existsSync(goldenPath), `no golden at ${goldenPath}; it is captured on the base, never written by hand`);
    const golden = withoutControls(fs.readFileSync(goldenPath, 'utf8'));
    const drawn = withoutControls(actual);
    if (drawn === golden) return;
    let i = 0;
    while (i < golden.length && golden[i] === drawn[i]) i++;
    assert.fail(`${name} differs from the base at character ${i}:\n  base: …${golden.slice(Math.max(0, i - 60), i + 80)}…\n  head: …${drawn.slice(Math.max(0, i - 60), i + 80)}…`);
  });
}

// --- UX pass row 24: one reason line per distinct reason within a step ------------------------
//
// At the base each call printed its sentence, so a step whose calls shared a
// reason printed it once per call. Within a step, consecutive calls with the
// same sentence now print it once, with ", N calls" when N > 1; every call's
// outcome line stays, one row per call. A sentence that recurs after a
// different one starts a new run: only consecutive calls are joined.

const { StepsPartView } = (await import('@/components/answer-view/AnswerView')) as unknown as { StepsPartView: ComponentType<{ steps: unknown }> };

test('UX pass row 24: consecutive calls sharing a reason print it once, with a count; every outcome stays', () => {
  const call = (sentence: string | undefined, outcome: string) => ({ ...(sentence !== undefined ? { sentence } : {}), outcome, failed: false });
  const steps = {
    kind: 'step-view',
    author: null,
    closing: [],
    view: {
      unplaced: [],
      steps: [{
        label: 'Querying',
        calls: [
          call('to query 311 Service Requests', 'Returned 1 row × 1 column · 0.3 s'),
          call('to query 311 Service Requests', 'Returned 2 rows × 1 column · 0.4 s'),
          call('to query 311 Service Requests', 'Returned 3 rows × 1 column · 0.5 s'),
          call('to read the columns of 311 Service Requests', 'No result summary was recorded for this request.'),
          call('to query 311 Service Requests', 'Returned 4 rows × 1 column · 0.6 s'),
          call(undefined, 'No result summary was recorded for this request.'),
        ],
      }],
    },
  };
  const html = withProviders(createElement(StepsPartView, { steps }));
  const sentences = [...html.matchAll(/data-part="step-sentence"[^>]*>(.*?)<\/div>/g)].map((m) => unescape(m[1].replace(/<!-- -->/g, '')));
  assert.deepEqual(sentences, ['to query 311 Service Requests, 3 calls', 'to read the columns of 311 Service Requests', 'to query 311 Service Requests'], `the reason lines read: ${sentences.join(' | ')}`);
  const outcomes = [...html.matchAll(/data-part="step-outcome"[^>]*>(.*?)<\/div>/g)].map((m) => unescape(m[1]));
  assert.equal(outcomes.length, 6, 'one outcome line per call');
  assert.equal(occurrences(html, 'data-part="step-call"').length, 6, 'one row per call');
});

// --- CV3a (website #837; contract §6.1 items 3, 4 and 7): the full path, hook to view ---------------------------------
//
// The stream's own events, folded by the real hooks (`handleComparisonEvent`, `useNotebookStream`), rendered through the
// real panels (`ComparisonDisplay` > `ResponsePanel` > `McpResponseDisplay`; `NotebookOutput` > `ChatNotebookOutput`),
// adapters and view. At the base no panel hands the list on, so no mark is drawn.

const CITED_COMPARISON_PLACE = Buffer.byteLength(COMPARISON_ANSWER.slice(0, COMPARISON_ANSWER.indexOf('4,812')), 'utf8');
const CITED_COMPARISON = [{ n: 1, value: 4812, shown: '4,812', call: 2, row: 1, column: 'count', places: [[CITED_COMPARISON_PLACE, CITED_COMPARISON_PLACE + 5]] }];

function citedComparisonState(): ComparisonState {
  const panel = { content: '', progress: null, progressLog: [], progressGroups: [], isComplete: false };
  let state: Record<string, unknown> = {
    withoutMcp: { ...panel }, withMcp: { ...panel }, isLoading: true, error: null, evidenceTrace: null, mcpOnly: true,
  };
  const set = (update: unknown) => {
    state = typeof update === 'function' ? (update as (s: typeof state) => typeof state)(state) : update as typeof state;
  };
  for (const event of comparisonEvents(COMPARISON_ANSWER)) {
    const withList = event.type === 'complete' ? { ...event, data: { ...(event.data as Record<string, unknown>), cited_values: CITED_COMPARISON } } : event;
    handleComparisonEvent({ ...withList, type: String(withList.type), panel: 'withMcp' }, set);
  }
  return state as unknown as ComparisonState;
}

test('CV3a B1, B3 (red), the full comparison path: the completion\'s cited_values reaches the view, which marks the figure and lists it', () => {
  const html = renderComparison(citedComparisonState()).replace(/<!-- -->/g, '');
  assert.equal(occurrences(html, 'data-part="cited-mark"').length, 2, 'one mark in the answer and one in F, the answer again');
  // CV3c (Q-C = C1): the value is text before its number's button, its last word kept with the button.
  assert.match(html, /<strong><span data-part="cited-mark-value" data-cited-n="1"[^>]*><span style="white-space:nowrap">4,812<button type="button" data-part="cited-mark" data-cited-n="1"[^>]*><sup/, 'the figure in bold is marked where it stands');
  assert.equal(occurrences(html, 'data-part="cited-values"').length, 1, 'the count line and the list, once, under the answer');
});

test('CV3a B1, B3 (red), the full executed-run path: the answer event\'s cited_values reaches the view, which marks the figure and lists it', async () => {
  const at = Buffer.byteLength(RUN_ANSWER.slice(0, RUN_ANSWER.indexOf('**42**') + 2), 'utf8');
  const list = [{ n: 1, value: 42, shown: '42', call: 2, row: 1, column: 'count', places: [[at, at + 2]] }];
  const events = runEvents(notebookWith([markdownOutput(RUN_ANSWER)], 'executed')).map((e) => (e.type === 'phase_a_answer' ? { ...e, cited_values: list } : e));
  const html = renderRun(await stateAfter(events)).replace(/<!-- -->/g, '');
  assert.match(html, /<strong><span data-part="cited-mark-value" data-cited-n="1"[^>]*><span style="white-space:nowrap">42<button type="button" data-part="cited-mark" data-cited-n="1"[^>]*><sup/, 'the figure in bold is marked where it stands');
  assert.equal(occurrences(html, 'data-part="cited-values"').length, 1, 'the count line and the list, once, under the answer');
});

// B7 (pin), as CV3b's Q2 moves it: an answer with no citation renders byte-equal to the goldens with the setting off,
// and with it on but for the rename (W2_heading = A), B7's one exception: the citation's heading and author line read
// "Analysis citation". The view draws its marks only from a list. The controls are out of both sides, as in W4 P1 (11).
for (const [name, file, renderIt] of [
  ['the comparison', 'w4p1-unchanged-comparison.golden.txt', () => renderComparison(COMPARISON_STATE, { layouts: VERSION_2_LAYOUTS })],
  ['the executed run', 'w4p1-unchanged-executed-run.golden.txt', () => renderRun(RUN_STATE, INSTANCE, VERSION_2_LAYOUTS)],
] as const) {
  test(`CV3b B7 (pin) ${name}: with SITE_CITED_VALUES on, an answer with no citation is the base's markup but for Q2's rename`, () => {
    process.env.SITE_CITED_VALUES = 'on';
    try {
      const golden = fs.readFileSync(path.join(HERE, file), 'utf8');
      const renamed = golden.replaceAll('>Citation</h3>', '>Analysis citation</h3>').replaceAll('>Citation, assembled by ', '>Analysis citation, assembled by ');
      assert.equal(occurrences(renamed, 'Analysis citation').length, 2, 'premise: the base has the citation\'s heading and its author line to rename');
      assert.equal(withoutControls(withoutLayoutFoot(inUtc(renderIt))), withoutControls(renamed));
    } finally {
      delete process.env.SITE_CITED_VALUES;
    }
  });
}
