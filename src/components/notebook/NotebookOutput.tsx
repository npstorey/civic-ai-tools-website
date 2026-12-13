'use client';

/**
 * Phase 2a1 wrapper — picks the right surface based on stream state:
 *   - error (shown alongside any partial state),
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
 */
import { useState } from 'react';
import { useSession, signIn } from 'next-auth/react';
import ChatNotebookOutput from './ChatNotebookOutput';
import NotebookProgress from './NotebookProgress';
import { StepsPartView } from '@/components/answer-view/AnswerView';
import { notebookSteps } from '@/components/answer-view/adapt-notebook';
import { useInstanceAttribution } from '@/components/EvidenceOriginProvider';
import PublishEvidenceDialog from '@/components/PublishEvidenceDialog';
import { useSignInOptions } from '@/components/SignInOptionsProvider';
import { resolveSignInAffordance } from '@/lib/auth-provider-options';
import { SUMMARY_EXTENSION_KEY } from '@/lib/notebook-author/prompt';
import type { NotebookStreamState } from '@/hooks/useNotebookStream';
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

export default function NotebookOutput({ state, prompt, model, portal, onRetry }: NotebookOutputProps) {
  const { data: session } = useSession();
  // #229 P1: same treatment as the chat flow's publish button — the
  // signed-out branch starts whatever provider this instance configured.
  // (This surface has no split-topology branch of its own; it only renders
  // under `/ask` and the dev preview, both app-private.)
  const signInAffordance = resolveSignInAffordance(useSignInOptions());
  const [publishDialogOpen, setPublishDialogOpen] = useState(false);
  const instance = useInstanceAttribution().host;
  // While the run is under way, its steps so far as the answer view's steps
  // part, with no closing rows: the progress panel lists the later phases
  // under the steps with their state marks (UX pass row 22). The finished run
  // keeps its closing rows (`ChatNotebookOutput`, below).
  const liveSteps = state.notebook
    ? null
    : notebookSteps(state.steps?.progressGroups, state.toolCalls, undefined, null, instance, state.steps?.progressLog);

  // Publishable iff the pipeline completed AND the publish inputs arrived
  // (trace + answer via the `publish_inputs` event). Older cached streams /
  // fixtures without the event simply don't show the button.
  const canPublish =
    !!state.notebook && !state.isLoading && !!state.answerContent && !!state.evidenceTrace;
  // UX-2 P6 + P10 fix round 2, A5 (b) (OA-942): the site's own daily limit refused the question. The block then holds
  // the refusal alone (RL-1): its heading names a generation that failed, and Standard mode and Retry are refused
  // again until the count resets. Every other kind keeps the block as built.
  const limitRefusal = state.errorKind === 'rate_limit';
  // FIX-1 FX-S2 (OA-1175 (b)): a reader whose session ended is asked to sign in again. The block keeps its heading and
  // that sentence, and holds no switch line and no Retry: asking again needs a sign-in first.
  const sessionEnded = state.errorKind === 'session_ended';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {state.error && (
        <div
          role="alert"
          style={{
            border: '1px solid var(--error)',
            background: 'rgba(236, 19, 30, 0.06)',
            color: 'var(--error)',
            borderRadius: '4px',
            padding: '16px 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            // #790 item 10: the block takes its container's width, up to 600 px, rather than its content's: a
            // traceback line longer than a narrow screen scrolls inside the <pre> below instead of widening the block
            // and the page (413 px at 390 before).
            width: '100%',
            boxSizing: 'border-box',
            maxWidth: '600px',
            margin: '0 auto',
          }}
        >
          {!limitRefusal && <strong>Couldn&apos;t generate a reproducible notebook.</strong>}
          <span style={{ fontSize: '13px', overflowWrap: 'anywhere' }}>{state.error}</span>
          {/* #516: the notebook's own traceback, the reader's detail, under
              the message and with its reference. Sent only for a notebook's
              own failure, with its credentials removed (see the hook). */}
          {state.errorTraceback && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                The notebook&apos;s error output (reference {state.errorTraceback.correlationId}):
              </span>
              <pre
                style={{
                  margin: 0,
                  padding: '10px 12px',
                  backgroundColor: 'var(--card-background)',
                  color: 'var(--text-primary)',
                  borderRadius: '4px',
                  fontSize: '12px',
                  lineHeight: 1.5,
                  maxHeight: '320px',
                  overflow: 'auto',
                  whiteSpace: 'pre',
                }}
              >
                {state.errorTraceback.text}
              </pre>
            </div>
          )}
          {!limitRefusal && !sessionEnded && (
            <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
              You can switch back to <em>Standard</em> mode and try the same
              question, or retry below.
            </span>
          )}
          {!limitRefusal && !sessionEnded && onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="ui-button ui-button-secondary"
              style={{ alignSelf: 'flex-start', fontSize: '13px', padding: '6px 14px' }}
            >
              Retry
            </button>
          )}
        </div>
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
            actions={canPublish ? (
            /* #112 publish affordance — mirrors the chat flow's entry point. */
            <div
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                flexWrap: 'wrap',
                paddingTop: '8px',
                borderTop: '1px solid var(--border-color)',
              }}
            >
              {!session?.user && signInAffordance.kind === 'panel' ? (
                /* More than one provider: defer to the panel that lists them. */
                <a
                  href={signInAffordance.href}
                  style={{
                    background: 'none',
                    border: '1px solid var(--accent)',
                    borderRadius: '4px',
                    padding: '6px 14px',
                    fontSize: '13px',
                    color: 'var(--accent)',
                    cursor: 'pointer',
                    fontWeight: 500,
                    textDecoration: 'none',
                  }}
                >
                  Sign in to publish
                </a>
              ) : !session?.user && signInAffordance.kind === 'none' ? null : (
              <button
                onClick={() => {
                  if (!session?.user && signInAffordance.kind === 'provider') {
                    // NextAuth v4 OAuth providers need a full redirect; the
                    // user signs in, then re-runs the query (same caveat as
                    // the chat flow's publish button).
                    signIn(signInAffordance.option.id);
                  } else {
                    setPublishDialogOpen(true);
                  }
                }}
                style={{
                  background: 'none',
                  border: '1px solid var(--accent)',
                  borderRadius: '4px',
                  padding: '6px 14px',
                  fontSize: '13px',
                  color: 'var(--accent)',
                  cursor: 'pointer',
                  fontWeight: 500,
                }}
              >
                {session?.user ? 'Publish' : 'Sign in to publish'}
              </button>
              )}
              {(session?.user || signInAffordance.kind !== 'none') && (
              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                {session?.user
                  ? 'Publishes the executed notebook and its execution record — not a regenerated skeleton.'
                  : 'Sign in first, then re-run your query.'}
              </span>
              )}
            </div>
            ) : undefined}
          />

          {publishDialogOpen && canPublish && (
            <PublishEvidenceDialog
              isOpen={publishDialogOpen}
              onClose={() => setPublishDialogOpen(false)}
              queryText={prompt}
              output={state.answerContent!}
              toolCalls={state.toolCalls.map((tc) => ({
                name: tc.name,
                args: tc.args ?? {},
                resultSummary: tc.resultSummary,
                duration_ms: tc.duration_ms,
                operationType: tc.operationType,
                reason: tc.reason,
                // #384 F5: a rejected call stays rejected on the publish body.
                ...(tc.failed !== undefined ? { failed: tc.failed } : {}),
                ...(tc.failureKind !== undefined ? { failureKind: tc.failureKind } : {}),
              }))}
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
