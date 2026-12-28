'use client';

/**
 * Phase 2a1 wrapper — picks the right surface based on stream state:
 *   - error (the shared error control),
 *   - in-progress → multi-stage NotebookProgress,
 *   - completed → ChatNotebookOutput (A-G section layout matching the
 *     record detail page for datHere-profile packages).
 *
 * Consumers pass the state object from `useNotebookStream` plus the prompt /
 * model / portal context the renderer needs for sections A and C. The page
 * threads these from the QueryForm submit handler; the dev preview page
 * threads fixtures.
 *
 * #112: this wrapper also owns the PUBLISH affordance for executed-notebook
 * sessions — the entry point ChatNotebookOutput (view-only) lacked. When the
 * stream delivered the publish inputs (`publish_inputs` SSE event: trace,
 * token usage, answer), a signed-in user can publish the EXECUTED session
 * through the same PublishEvidenceDialog the chat flow uses; the dialog
 * carries the executed notebook verbatim instead of regenerating a skeleton.
 *
 * LAYOUT-WEB W3 P1: the Publish control stays here and is handed to the
 * answer view as its actions part, which the view places after the
 * disclosure. While the run is under way, its progress is the step view's
 * rows (design §4.3): a step per Phase A iteration so far, then a row for
 * each later phase the run has reported, rendered by the view's own steps
 * part inside the progress panel.
 *
 * The run's controls (progress, error, cut-short banner, publish, footer) are
 * Standard's own components, from `src/components/shared/`
 * (npstorey/civic-ai-tools#399): this file hands each what a Sandbox run has.
 */
import { useState } from 'react';
import ChatNotebookOutput from './ChatNotebookOutput';
import NotebookProgress from './NotebookProgress';
import { StepsPartView } from '@/components/answer-view/AnswerView';
import { notebookSteps } from '@/components/answer-view/adapt-notebook';
import { useInstanceAttribution } from '@/components/EvidenceOriginProvider';
import PublishEvidenceDialog from '@/components/PublishEvidenceDialog';
import CutShortBanner from '@/components/shared/CutShortBanner';
import PublishControl from '@/components/shared/PublishControl';
import RunError from '@/components/shared/RunError';
import RunFooter, { RunActions } from '@/components/shared/RunFooter';
import { downloadNotebook } from '@/lib/notebook';
import { SUMMARY_EXTENSION_KEY } from '@/lib/notebook-author/prompt';
import type { NotebookStreamState } from '@/hooks/useNotebookStream';
import type { ToolCall } from '@/hooks/useStreamingComparison';
import type { Notebook } from '@/lib/notebook-author/cells';

interface NotebookOutputProps {
  state: NotebookStreamState;
  /** The prompt that was submitted; surfaced in section A. */
  prompt: string;
  /** Model ID; surfaced in section C. */
  model: string;
  /** Portal (e.g., `data.cityofnewyork.us`); surfaced in section C. */
  portal: string;
  /** Optional refresh — if the request errored, the page can offer a retry. */
  onRetry?: () => void;
  /** Puts the question in the box for a Standard session; absent where there is no box (the dev preview). */
  onSwitchToStandard?: () => void;
  /** The answer stopped at the token limit. No Sandbox stream says so today; the banner shows if a caller ever does. */
  cutShort?: boolean;
}

/** Read the notebook's structured two-clause summary (Phase 2a2 item 3) as a
 *  publish-dialog prefill. Returns undefined when absent (the dialog then
 *  falls back to its LLM-generated summary). */
function structuredSummaryText(notebook: Notebook): string | undefined {
  const extensions = notebook.metadata?.extensions as Record<string, unknown> | undefined;
  const summary = extensions?.[SUMMARY_EXTENSION_KEY] as Record<string, unknown> | undefined;
  const desc = summary?.analysisDescription;
  const finding = summary?.headlineFinding;
  if (typeof desc !== 'string' || typeof finding !== 'string') return undefined;
  return `${desc.trim()} ${finding.trim()}`;
}

export default function NotebookOutput({ state, prompt, model, portal, onRetry, onSwitchToStandard, cutShort = false }: NotebookOutputProps) {
  const [publishDialogOpen, setPublishDialogOpen] = useState(false);
  const instance = useInstanceAttribution().host;
  // While the run is under way, its steps so far as the answer view's steps
  // part, with no closing rows: the progress panel lists the later phases
  // under the steps with their state marks (UX pass row 22). The finished run
  // keeps its closing rows (`ChatNotebookOutput`, below).
  const liveSteps = state.notebook
    ? null
    : notebookSteps(state.steps?.progressGroups, state.toolCalls, undefined, null, instance, state.steps?.progressLog);

  const finished = !!state.notebook && !state.isLoading;
  // Publishable iff the pipeline completed AND the publish inputs arrived
  // (trace + answer via the `publish_inputs` event). Older cached streams /
  // fixtures without the event simply don't show the button.
  const canPublish = finished && !!state.answerContent && !!state.evidenceTrace;
  // The run's calls, as the copied text and the publish body carry them.
  const toolsCalled: ToolCall[] = state.toolCalls.map((tc) => ({
    name: tc.name,
    args: tc.args ?? {},
    resultSummary: tc.resultSummary,
    duration_ms: tc.duration_ms,
    operationType: tc.operationType,
    reason: tc.reason,
    // #384 F5: a rejected call stays rejected on the publish body.
    ...(tc.failed !== undefined ? { failed: tc.failed } : {}),
    ...(tc.failureKind !== undefined ? { failureKind: tc.failureKind } : {}),
  }));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {state.error && (
        <RunError
          message={state.error}
          kind={state.errorKind}
          reference={state.errorReference}
          output={state.errorOutput}
          onRetry={state.isLoading ? undefined : onRetry}
          onSwitchToStandard={state.isLoading ? undefined : onSwitchToStandard}
        />
      )}

      {!state.notebook && (state.isLoading || state.phase) && !state.error && (
        <NotebookProgress
          phase={state.phase}
          startedAt={state.startedAt}
          phaseStartedAt={state.phaseStartedAt}
          completedAt={state.completedAt}
          detail={state.detail}
          steps={liveSteps !== null ? <StepsPartView steps={liveSteps} /> : undefined}
        />
      )}

      {state.notebook && (
        <>
          <ChatNotebookOutput
            notebook={state.notebook}
            prompt={prompt}
            model={model}
            portal={portal}
            toolCalls={state.toolCalls}
            stepGroups={state.steps?.progressGroups}
            closingPhases={state.phaseLog}
            composedSystemPrompt={state.composedSystemPrompt}
            composedSystemPromptHash={state.composedSystemPromptHash}
            signingKeyId={state.signingKeyId}
            flows={state.flows}
            /* CV3a (website #837): the answer event's cited values. */
            citedValues={state.citedValues}
            /* R10 P1: the trace (what chose the sources), and the progress log, whose consent steps the finished run keeps (#667). */
            evidenceTrace={state.evidenceTrace}
            progressLog={state.steps?.progressLog}
            actions={finished ? (
              <RunActions
                queryText={prompt}
                content={state.answerContent ?? ''}
                toolsCalled={toolsCalled}
                duration_ms={state.pipelineDurationMs ?? undefined}
                // The notebook that was run, as it arrived: nothing is made here.
                onNotebook={() => downloadNotebook(state.notebook!)}
                publish={canPublish ? (
                  <PublishControl
                    note="Publishes this answer, the notebook that was run and the record of that run."
                    onPublish={() => setPublishDialogOpen(true)}
                  />
                ) : undefined}
              />
            ) : undefined}
          />

          {/* As wide as the answer above it. */}
          {finished && (
            <div style={{ width: '100%', maxWidth: '900px', margin: '0 auto' }}>
              {cutShort && <CutShortBanner />}
              <RunFooter
                duration_ms={state.pipelineDurationMs ?? undefined}
                prompt_tokens={state.tokenUsage?.promptTokens}
                completion_tokens={state.tokenUsage?.completionTokens}
                measured
                answered={!!state.answerContent}
              />
            </div>
          )}

          {publishDialogOpen && canPublish && (
            <PublishEvidenceDialog
              isOpen={publishDialogOpen}
              onClose={() => setPublishDialogOpen(false)}
              queryText={prompt}
              output={state.answerContent!}
              toolCalls={toolsCalled}
              evidenceTrace={state.evidenceTrace!}
              model={model}
              portal={portal}
              promptTokens={state.tokenUsage?.promptTokens}
              completionTokens={state.tokenUsage?.completionTokens}
              duration_ms={state.pipelineDurationMs ?? undefined}
              executedNotebook={state.notebook}
              initialSummary={structuredSummaryText(state.notebook)}
            />
          )}
        </>
      )}
    </div>
  );
}
