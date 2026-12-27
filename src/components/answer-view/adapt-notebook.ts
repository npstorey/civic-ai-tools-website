// The executed run's adapter: the notebook stream's state in, the answer view's
// model out (LAYOUT-WEB W3 P1). Pure — no React, no DOM; `ChatNotebookOutput`
// calls it with what the hook holds and what the instance declares, and
// renders `AnswerView` from what it returns.
//
// What each part reads (design §4.1, §4.3):
//   1. the status row: the capture method, the NOTEBOOK'S OWN READING of
//      whether it ran (`readNotebookProvenanceOfNotebook(...).label`, as the
//      record page reads it — C1), and that it is not yet published; under it,
//      `describeRefusedRequests`' line;
//   2. the answer: the rendering cell's outputs (one markdown output is a
//      markdown answer, rendered by the same component as the comparison's),
//      else the legacy synthesis section, else nothing; under the model's line
//      unless the site or the sandbox wrote it (`answerIsNotTheModels`);
//   3. the citation preview;
//   4. the steps: one per Phase A iteration (`buildRunStepView`), then the B,
//      C and D rows (`buildClosingRows`) — only when the run recorded steps;
//   5. the sources line: `buildProvenanceLine` under the hosts the answered
//      calls named (`coverPortals`, answered calls only);
//   6. the disclosure: A-G and the signers, as before; the signers' production
//      method states the notebook's own reading (the W3 fix, F2). C carries
//      the run's portal only when it holds one, and, once the run's trace has
//      arrived (`publish_inputs`), what chose its sources (R10 P1, #682), the
//      same fact the chooser line opens "Where this question went" with.
//
// THE CONSENT STEPS (#667). The finished run's steps carry the run's progress
// log, as the live view's do, so a load that paused to ask the reader keeps its
// consent step, and the step reads its outcome from the same bus slot.
//
// Relative, extension-carrying imports, so the module runs under `node --test`
// with no loader; `buildChatEvidenceView.ts` beside it is the precedent.

import {
  approximateMcpServers,
  buildChatEvidenceView,
  deliberativeTraceLine,
  type NotebookOutput,
} from './buildChatEvidenceView.ts';
import { AUTHOR, CAPTURED_VIA_WEB_CHAT, NOT_YET_PUBLISHED, type AnswerContent, type AnswerViewModel, type EnvironmentItem, type InstructionsSection, type StepsPart, type SummarySection } from './view-model.ts';
import {
  asStepCall,
  buildClosingRows,
  buildRunStepView,
  CONSENT_PAUSE_PHASE,
  pairCallsToSteps,
  stepsAuthorLine,
  type ProgressGroup,
  type ProgressLogEntry,
  type ReportedPhase,
} from '../../lib/answer-view/steps.ts';
import { buildProvenanceLine, SELECTION_STEP_PHASE } from '../../lib/streaming.ts';
import { describeRefusedRequests } from '../../lib/evidence/query-step.ts';
import { coverPortals } from '../../lib/notebook-author/cover-portals.ts';
import { readReproductionClaim, reproductionScopeSentence } from '../../lib/notebook-author/reproduction-claim.ts';
import { readNotebookProvenanceOfNotebook } from '../../lib/notebook-author/notebook-provenance-reading.ts';
import { formatModelName } from '../../lib/models.ts';
import type { WhereItWentModel } from '../../lib/flows/where-it-went.ts';
import { chooserCardItems, chooserFromTrace, runHoldsPortal } from '../../lib/flows/source-chooser.ts';
import { RUN_PORTAL_LABEL } from '../../lib/sources/copy.ts';
import { earlierSystemPromptHashes, finalSystemPromptHashOfTrace } from '../../lib/evidence/prompt-hashes.ts';
import type { Notebook } from '../../lib/notebook-author/cells.ts';
import { roundCallRefs, type CallRef } from '../../lib/cited-values/reader.ts';
import { citeAnswer } from './cited-part.ts';
// Type-only: erased at compile time.
import type { CapturedToolCall } from '@/hooks/useNotebookStream';

/** What the executed run hands its adapter. */
export interface NotebookAdapterInput {
  notebook: Notebook;
  prompt: string;
  model: string;
  portal: string;
  toolCalls: CapturedToolCall[];
  /** Phase A's steps as the hook grouped them; absent: the run recorded none, and no steps are shown. */
  stepGroups?: ProgressGroup[];
  /** The phase events the run reported: B, C and D close the steps. */
  closingPhases?: ReportedPhase[];
  composedSystemPrompt?: string | null;
  composedSystemPromptHash?: string | null;
  signingKeyId?: string | null;
  title?: string;
  /** The instance's declared host (`useInstanceAttribution().host`), or null. */
  instance: string | null;
  /** The server-resolved Socrata MCP endpoint (`useSocrataMcpUrl()`), or null. */
  socrataMcpUrl: string | null;
  /** R6 W4: where the question went, from the run's `complete` event; absent, no section. */
  flows?: WhereItWentModel | null;
  /** The run's trace (`publish_inputs`), null or absent until it arrives: what chose the sources is read from it (R10 P1). */
  evidenceTrace?: Record<string, unknown> | null;
  /** The run's flat progress log (#644 W2): its consent steps, kept on the finished run (#667). */
  progressLog?: ProgressLogEntry[];
  /** CV3a (website #837): the answer event's `cited_values`, as the route sent it; absent, no cited values. */
  citedValues?: unknown;
  /** CV3b (contract Q2): the cited-values setting is on (`useCitedValuesSetting`), so the citation reads W2's rename. */
  citedValuesSetting?: boolean;
}

/**
 * CV3a: each call position of the executed run named by its step and its place there, as the step view places it
 * (`pairCallsToSteps`, which `buildRunStepView` reads); a call the view lists after the steps is unplaced. With the
 * citing step on, every call is sent at its position (D10 = (a)), so position N is the Nth captured call, a repeated
 * call included: each position is its own row, and a citation to a position leads to that row (contract §5 item 10).
 * CV3b: a call listed after the steps is named by its place in that list, so the move can mark it there.
 */
function notebookCallRefs(stepGroups: ProgressGroup[] | undefined, toolCalls: CapturedToolCall[]): (call: number) => CallRef {
  if (stepGroups === undefined) return () => ({ kind: 'unplaced' });
  const positioned = toolCalls.map((c, i) => ({ ...asStepCall(c), position: i + 1 }));
  const pairing = pairCallsToSteps(stepGroups, positioned);
  return roundCallRefs(pairing.placed.map((calls) => calls.map((c) => c.position)), pairing.unplaced.map((c) => c.position));
}

/** A rendering cell's outputs that are ONE markdown block are a markdown answer. */
function answerContent(outputs: NotebookOutput[] | null, synthesisMarkdown: string): AnswerContent {
  if (outputs !== null) {
    const only = outputs.length === 1 ? outputs[0] : undefined;
    const markdown = only && (only.output_type === 'display_data' || only.output_type === 'execute_result')
      ? flatten(only.data?.['text/markdown'])
      : '';
    return markdown.trim().length > 0 ? { kind: 'markdown', markdown } : { kind: 'cell-outputs', outputs };
  }
  return synthesisMarkdown ? { kind: 'markdown', markdown: synthesisMarkdown } : { kind: 'none' };
}

/**
 * The rendering cell's text: its `text/markdown` outputs (on a `display_data`
 * or `execute_result` output, as `answerContent` reads one), each flattened,
 * joined in order. A cell with no markdown output — a table only, errors only,
 * a stream, no outputs, or no rendering cell — has text `''`.
 *
 * The record adapter compares this with the record's signed `output` (the W3
 * fix, ruling 1): the record answers from its executed cell only when the two
 * are byte-equal.
 */
export function renderingCellText(outputs: NotebookOutput[] | null): string {
  if (outputs === null) return '';
  return outputs
    .filter((o) => o.output_type === 'display_data' || o.output_type === 'execute_result')
    .map((o) => flatten(o.data?.['text/markdown']))
    .join('');
}

/**
 * Whether the answer is text the site or the sandbox wrote, not the model: the
 * site's sentence for no synthesis (`none`) or for a cell with no outputs, or a
 * cell whose only outputs are the sandbox's errors. Design §6: nothing the site
 * wrote sits under a label that names the model, and §6 has no words for the
 * sandbox's error. A mixed set (markdown beside an error, a stream) keeps the
 * model's line.
 */
function answerIsNotTheModels(content: AnswerContent): boolean {
  if (content.kind === 'none') return true;
  return content.kind === 'cell-outputs' && content.outputs.every((o) => o.output_type === 'error');
}

function flatten(value: string | string[] | undefined): string {
  if (!value) return '';
  return Array.isArray(value) ? value.join('') : value;
}

/** Whether the outputs hold a table or a figure: what a cell computed, not text the model wrote. */
function computesTablesOrFigures(outputs: NotebookOutput[]): boolean {
  return outputs.some((o) => {
    if (o.output_type !== 'display_data' && o.output_type !== 'execute_result') return false;
    const data = o.data ?? {};
    return flatten(data['text/html']).trim().length > 0 || flatten(data['image/png']).trim().length > 0;
  });
}

/** The executed run's steps, or null when the run recorded none (or nothing to show). */
export function notebookSteps(
  stepGroups: ProgressGroup[] | undefined,
  toolCalls: CapturedToolCall[],
  closingPhases: ReportedPhase[] | undefined,
  sandboxDurationMs: number | null,
  instance: string | null,
  /**
   * The run's flat progress log (#644 W2): a load paused to ask the reader is a consent step there, and a first step has
   * its row there (S7 W0). That row alone makes no steps part: until the AI's first step, the page's phase A row shows it.
   */
  progressLog?: ProgressLogEntry[],
): StepsPart | null {
  if (stepGroups === undefined) return null;
  const view = buildRunStepView(stepGroups, toolCalls.map(asStepCall));
  const closing = buildClosingRows(closingPhases ?? [], sandboxDurationMs);
  const consent = (progressLog ?? []).filter((entry) => entry.phase === CONSENT_PAUSE_PHASE && entry.pause !== undefined);
  if (view.steps.length === 0 && view.unplaced.length === 0 && closing.length === 0 && consent.length === 0) return null;
  const firstStep = (progressLog ?? []).filter((entry) => entry.phase === SELECTION_STEP_PHASE);
  return { kind: 'step-view', author: stepsAuthorLine(instance), view, closing, ...(firstStep.length > 0 ? { firstStep } : {}), ...(consent.length > 0 ? { consent } : {}) };
}

/**
 * Section B on the executed run (R10 P1b, #694, note 2). Until the run's
 * trace arrives (`publish_inputs`), the `metadata` event's prompt and hash,
 * which under in-loop routing are the FIRST request's. Once it arrives, the
 * hash the record will state: the final request's, the last one an
 * `llm_inference` span states. The view holds only the first prompt's text, so
 * when the final hash differs from it the text is not shown under it; the
 * earlier prompts are listed by hash.
 */
function notebookInstructions(
  input: NotebookAdapterInput,
  firstHash: string | null | undefined,
  firstText: string | null | undefined,
): InstructionsSection {
  const author = AUTHOR.instructions(input.instance);
  const finalHash = input.evidenceTrace ? finalSystemPromptHashOfTrace(input.evidenceTrace) : null;
  if (finalHash === null) return { author, hash: firstHash ?? null, text: firstText };
  const earlier = earlierSystemPromptHashes(input.evidenceTrace, finalHash);
  return {
    author,
    hash: finalHash,
    text: finalHash === firstHash ? firstText : undefined,
    ...(earlier.length > 0 ? { earlierPromptHashes: earlier } : {}),
  };
}

export function adaptNotebook(input: NotebookAdapterInput): AnswerViewModel {
  const view = buildChatEvidenceView({
    notebook: input.notebook,
    prompt: input.prompt,
    model: input.model,
    portal: input.portal,
    toolCalls: input.toolCalls,
    composedSystemPrompt: input.composedSystemPrompt,
    composedSystemPromptHash: input.composedSystemPromptHash,
    signingKeyId: input.signingKeyId,
  });
  const reading = readNotebookProvenanceOfNotebook(view.notebook);
  const modelName = view.model ? formatModelName(view.model) : null;

  // Ruling D2: the refused-request line, counted by `describeQueryOutcome`
  // over the fields section D hands it, so the two cannot disagree.
  const refused = describeRefusedRequests(
    view.toolCalls.map((q) => ({
      failed: q.failed,
      failureKind: q.failureKind,
      resultRows: q.resultSummary?.rows,
      resultColumns: q.resultSummary?.columns,
      // OF3b (flag 5): the map step is no data request, so the line leaves it out of N and M.
      operationType: q.operationType,
    })),
  );

  const content = answerContent(view.renderingCellOutputs, view.synthesisMarkdown);
  // The W3 fix (F3): no author line over what the site or the sandbox wrote.
  const authors: AnswerViewModel['answer']['authors'] = answerIsNotTheModels(content)
    ? []
    : [{ key: 'answer', text: AUTHOR.answer(modelName) }];
  // A part with two authors names both (§6): the tables and figures a cell
  // computed — said only of a notebook whose own reading is that it ran.
  if (content.kind === 'cell-outputs' && reading.state === 'executed' && computesTablesOrFigures(content.outputs)) {
    authors.push({ key: 'computed', text: AUTHOR.computedOutputs() });
  }

  // The sources line: what the answered calls returned, from the portals they named.
  const calls = input.toolCalls.map(asStepCall);
  const line = buildProvenanceLine(calls);
  const sources = line === null ? null : { author: AUTHOR.sources(coverPortals(calls, null).reached), line };

  const mcpServers = approximateMcpServers(view.portal, input.socrataMcpUrl);
  const chooser = input.evidenceTrace ? chooserFromTrace(input.evidenceTrace) : null;
  const environment: EnvironmentItem[] = [
    { label: 'Model', value: formatModelName(view.model) },
    // Shown only when the run holds a portal (R10 P1): never a word for none.
    ...(runHoldsPortal(view.portal) ? [{ label: RUN_PORTAL_LABEL, value: view.portal }] : []),
    ...(mcpServers.length > 0 ? [{ label: 'MCP servers', value: mcpServers.join(', ') }] : []),
    ...(view.environment?.python ? [{ label: 'Python runtime', value: view.environment.python }] : []),
    ...(view.environment?.libraries
      ? Object.entries(view.environment.libraries).slice(0, 4).map(([name, version]) => ({ label: name, value: version, mono: true }))
      : []),
    ...(view.executedAt ? [{ label: 'Executed at', value: new Date(view.executedAt).toLocaleString() }] : []),
    ...(view.executionDurationMs !== null && view.executionDurationMs !== undefined
      ? [{ label: 'Sandbox duration', value: `${(view.executionDurationMs / 1000).toFixed(1)}s` }]
      : []),
    ...(chooser ? chooserCardItems(chooser) : []),
  ];

  const summary: SummarySection = view.structuredSummary
    ? { kind: 'structured', author: AUTHOR.summaryByModel(), ...view.structuredSummary }
    : view.derivedSummary
      ? { kind: 'derived', author: AUTHOR.summaryDerived(input.instance), text: view.derivedSummary }
      : { kind: 'pending' };

  return {
    status: {
      facts: [CAPTURED_VIA_WEB_CHAT, { text: reading.label }, NOT_YET_PUBLISHED],
      refused,
    },
    ...(input.title ? { title: input.title } : {}),
    answer: citeAnswer({ content, authors, streaming: false }, {
      surface: 'run',
      list: input.citedValues,
      resultRowsOf: (call) => input.toolCalls[call - 1]?.resultSummary?.rows ?? null,
      callRefOf: notebookCallRefs(input.stepGroups, input.toolCalls),
      author: { modelName, instance: input.instance },
    }),
    citation: {
      prompt: view.prompt,
      executedAt: view.executedAt,
      // The preview states "Executed" and a date only for a notebook whose own
      // reading is that it ran (the W3 fix, criterion 3).
      statesExecution: reading.state === 'executed',
      structuredSummary: view.structuredSummary,
      author: AUTHOR.citation(input.instance, input.citedValuesSetting === true),
    },
    // A finished run states its first step in "Where this question went", as a finished comparison does (S7 W0).
    steps: notebookSteps(input.stepGroups, input.toolCalls, input.closingPhases, view.executionDurationMs, input.instance, input.progressLog?.filter((entry) => entry.phase !== SELECTION_STEP_PHASE)),
    sources,
    disclosure: {
      question: { author: AUTHOR.question(), prompt: view.prompt },
      instructions: notebookInstructions(input, view.composedSystemPromptHash, view.composedSystemPrompt),
      environment,
      // Each call's words come from `deliberativeTraceLine`, where a test reads
      // them (#426): the recorded phrase through the shared sanitiser, and the
      // outcome in `describeQueryOutcome`'s words.
      trace: view.toolCalls.map((q, i) => ({ ...deliberativeTraceLine(q, i + 1), failed: q.failed === true })),
      notebook: { notebook: view.notebook, scopeSentence: reproductionScopeSentence(readReproductionClaim(view.notebook.cells)) },
      answerAgain: true,
      summary,
      // The production method states the notebook's own reading, as the status row does (the W3 fix, F2).
      signers: {
        executedAt: view.executedAt,
        signingKeyId: view.signingKeyId,
        provenance: { state: reading.state, label: reading.label, detail: reading.detail ?? null },
      },
    },
    ...(input.flows ? { whereItWent: chooser ? { ...input.flows, chooser } : input.flows } : {}),
  };
}
