'use client';

/**
 * The query surface: the ask-a-question form plus everything it produces.
 *
 * Owns the two streaming hooks (`useStreamingComparison` for the side-by-side
 * comparison, `useNotebookStream` for the executed-notebook mode), the
 * last-submitted query context those results need, and the scroll-to-results
 * behaviour. Mounted on the apex demo page today; extracted so the same
 * surface can be mounted elsewhere without duplicating the wiring.
 *
 * `children` renders in the form's narrow container, above the form — the
 * slot each mount uses for its own framing copy. Everything that is purely
 * framing (hero copy, calls to action, positioning) stays with the page; only
 * the form and its outputs live here. A mount hands its `h1` over apart from
 * the rest (`heading`, with its wrapper's spacing as `framingStyle`): from the
 * first send the framing gives way to the reader's question (UX-2 P3b-1 leg H,
 * A1 = A, A5 = A), and the page keeps its one `h1`, visually hidden.
 *
 * THE DOCK (UX-2 P3b-1; leg H, the owner's design change, dock at send: plan
 * v3, #729 6825049451 and 6835240316). The first send that starts a run moves
 * the form below the results and docks it there (sticky at the viewport's
 * bottom, `composer--docked`), for the surface's life: mid-stream, after a
 * refused or errored run, and after the answer. A send the consent guard holds
 * starts no run (the guard holds it before `onSubmit`), so it does not dock.
 * The form is one keyed child that changes place, so it moves rather than
 * remounts.
 *
 * THE FIRST-TIME LINE (X24; the seat's ruling, #729 6838758130). Docked, it
 * shows under the box from the first send, except after a run that ended with
 * no answer (refused or errored) and before any answer: then it is hidden until
 * the first answer arrives. It goes at the session's second question: a submit
 * made once an answer has arrived on this surface — the box (a chip only fills
 * it), "Continue this analysis", or the demoted comparison's run. A submit made
 * before any answer (the first send, a retry after a failed run, the form's
 * resend after Allow) is not counted. That is kept in session storage, so a
 * remount in the same session does not show it again.
 *
 * THE ANSWER, FOR A READER WHO SCROLLED (FIX-1 FX2; website #807, G0's rulings D4 to D8 on #802). When a run's answer
 * first renders with content out of view, the window brings its top under the header, once per run; focus stays.
 * Two polite live regions, mounted with the surface, announce the answer once per run ("The answer to your question is
 * ready.") and the consent card's outcome sentence after a reply at the pause prompt (`./answer-arrival.ts`).
 *
 * A RUN THAT ENDED WITH NOTHING (FIX-1 FX2, #786 item 2). A run the route refused before any panel had anything (the
 * consent gate's `consent_required`, one error event per panel; the daily limit's 429) is no longer streaming: its
 * panels are handed `isStreaming={false}`, so neither keeps "Connecting..." or its waiting line beside the card or the
 * refusal. Every other run's panels are handed `isStreaming` as before.
 *
 * AFTER A FAILED RUN (npstorey/civic-ai-tools#399). "Retry" sends what was last sent, as it was sent: the same text (a
 * continuation's own prompt included), model, portal, picks and format. "Switch to Standard", on a failed Sandbox run,
 * hands the question to the form and sends nothing. Neither is offered while a run is under way.
 */

import { cloneElement, useMemo, useState, useRef, type CSSProperties, type ReactElement } from 'react';
import QueryForm, { type QueryFormHandle } from '@/components/QueryForm';
import { useDefaultPortalArg } from '@/components/DefaultPortalProvider';
import ComparisonDisplay from '@/components/ComparisonDisplay';
import NotebookOutput from '@/components/notebook/NotebookOutput';
import { ConsentPausePrompt, preferredScrollBehavior } from '@/components/answer-view/ConsentStep';
import { adaptNotebook } from '@/components/answer-view/adapt-notebook';
import { ANSWER_READY } from '@/components/composer/copy';
import RunError from '@/components/shared/RunError';
import { useAnswerArrival, useConsentReplyAnnouncement } from '@/components/shared/answer-arrival';
import { useStreamingComparison } from '@/hooks/useStreamingComparison';
import { useNotebookStream } from '@/hooks/useNotebookStream';
import { useSessionChoice } from '@/hooks/useSessionChoice';
import { isMapFormat, type OutputFormatRef } from '@/lib/output-format/registry';
import {
  COMPARISON_STORAGE_KEY,
  isComparisonRunComplete,
  parseStoredComparison,
  shouldRunMcpOnly,
  type QueryMode,
  type QuerySurfacePresentation,
} from '@/lib/query-presentation';

/** Session storage: the first-time line has been answered by a second question this session (UX-2 P3b-1). */
const FIRST_TIME_LINE_STORAGE_KEY = 'civicaitools.firstTimeLineDone';
const parseFirstTimeLineDone = (raw: string | null): 'done' | null => (raw === 'done' ? 'done' : null);

interface QuerySurfaceProps {
  /** Framing content rendered above the form, inside its container, before the first send only. */
  children?: React.ReactNode;
  /**
   * The page's `h1`, handed over apart from the rest of its framing (UX-2 P3b-1 leg H). Before the first send it
   * renders first in the framing's wrapper; from the send it stays, alone, carrying `ui-visually-hidden`.
   */
  heading?: ReactElement<{ className?: string }>;
  /** The style of the wrapper around `heading` and `children` before the first send: the page's own spacing. */
  framingStyle?: CSSProperties;
  /**
   * How this mount presents the standard-mode result (s6 P2, #229; Q62 G0).
   *
   * Default `'comparison'` — the apex demo's side-by-side, unchanged and
   * unconfigured (the marketing page passes nothing; the default is applied
   * here, inside the client component, so nothing about it serializes into
   * that mount's payload). `/ask` passes `'answer-first'`: the with-data
   * answer is primary, the comparison is demoted to an expand option, and
   * demoted runs make one model call instead of two. The visitor can
   * restore the comparison per session — via the demoted element under the
   * answer or the harness menu's "Compare with a second harness" (UX-2 P3b-2)
   * — after which both arms run and render exactly as on the apex.
   */
  presentation?: QuerySurfacePresentation;
  /**
   * On an answer-first mount, no comparison at all (#550, `SITE_HIDE_COMPARISON`, read by the page on the server): no
   * item in the menu, no control on an answer, and a choice stored in the tab is not read, so a question is one model
   * call. Default false, every mount as before; the home page passes nothing.
   */
  comparisonHidden?: boolean;
  /**
   * The response mode the form starts in when the visitor has made no
   * explicit choice. Default `'standard'` — every existing mount's
   * behavior; `/ask` passes `'notebook'` (Q62 G0). An explicit mode choice
   * is session-sticky and wins over this default.
   */
  defaultMode?: QueryMode;
  /**
   * Whether the form offers its signed-in choices to a signed-out reader (UX
   * pass row 7; since UX-2 P3b-2, the harness menu's signed-out form). Default
   * 'always', every mount as before; the public home page passes
   * 'hidden-signed-out'. Handed to `QueryForm` unchanged.
   */
  advancedOptions?: 'always' | 'hidden-signed-out';
  /** The home page's mount: the box reads `q` from the address once (UX-2 P3b-2, 2H). Handed to `QueryForm`. */
  prefillFromAddress?: boolean;
  /**
   * Called at each send that starts a run, the moment the form docks (the dock is for the surface's life). The home page
   * reads it to drop its first-screen layout from the first question (UX-2-FIX P3, H1 = A).
   */
  onDock?: () => void;
}

export default function QuerySurface({
  children,
  heading,
  framingStyle,
  presentation = 'comparison',
  comparisonHidden = false,
  defaultMode = 'standard',
  advancedOptions = 'always',
  prefillFromAddress = false,
  onDock,
}: QuerySurfaceProps) {
  const [queryCount, setQueryCount] = useState(0);
  const [usedModel, setUsedModel] = useState<string>('');
  const [lastQuery, setLastQuery] = useState<string>('');
  const [lastPortal, setLastPortal] = useState<string>('');
  const [lastMode, setLastMode] = useState<QueryMode>('standard');
  // S3-B W1 (the ORCH's A17): the picks the last question was sent with, which a resend carries, as it carries the
  // question, the model and the portal; undefined for an Auto question, whose body carries no picks.
  const [lastPicks, setLastPicks] = useState<string[] | undefined>(undefined);
  // OF2 (website #810): the format the last question asked for, which a resend carries, as it carries the picks;
  // undefined under Auto, whose body carries no format.
  const [lastOutputFormat, setLastOutputFormat] = useState<OutputFormatRef | undefined>(undefined);
  // The text last sent to the Standard route: the question, or a continuation's own prompt, which "Retry" sends again.
  const [lastSent, setLastSent] = useState<string>('');
  // When the Standard run was sent, for its elapsed time (`useNotebookStream` keeps a Sandbox run's own).
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [publishDialogOpen, setPublishDialogOpen] = useState(false);
  const resultsRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<QueryFormHandle>(null);

  const streaming = useStreamingComparison();
  const notebook = useNotebookStream();
  // This instance's configured default portal as a wire value, or '' when it
  // declared none (#407) — server-resolved, threaded through the root layout.
  const defaultPortal = useDefaultPortalArg();

  // Answer-first configuration (s6 P2, #229). The restore choice is
  // session-sticky through the same mechanism as the response mode; it only
  // means anything on an answer-first mount — the apex neither reads it into
  // behavior (shouldRunMcpOnly is constant-false for 'comparison') nor
  // renders the toggle that writes it.
  const answerFirstConfigured = presentation === 'answer-first';
  const [comparisonChoice, setComparisonChoice] = useSessionChoice(
    COMPARISON_STORAGE_KEY,
    parseStoredComparison,
  );
  /** This mount lets a reader restore the comparison: answer-first, and the instance does not hide it (#550). */
  const comparisonRestorable = answerFirstConfigured && !comparisonHidden;
  const comparisonRestored = !comparisonHidden && comparisonChoice === 'on';
  // Presentation follows the run, not the toggle: flipping the toggle
  // mid-result must not reshape an already-rendered answer (a restored
  // comparison has nothing to show for a run whose without-data arm never
  // executed). The next submit picks the toggle up.
  // OF3b (website #810; C3 = A): a map format runs with data tools only, with no comparison to run (the compare route
  // refuses a map format with the second panel). Fold 7 (the owner's D+C, OA-1283): a format is offered only where the
  // mount is answer-first (`/ask`), so a map run is always shown answer first there; the home page offers none, sends
  // none, and always compares.
  const lastRunMapped = lastOutputFormat !== undefined && isMapFormat(lastOutputFormat);
  const answerFirstActive = answerFirstConfigured && streaming.mcpOnly;
  /** One arm only when the mount is answer-first without the comparison restored, or the question asks for a map. */
  const mcpOnlyFor = (format: OutputFormatRef | undefined) => shouldRunMcpOnly(presentation, comparisonRestored) || (format !== undefined && isMapFormat(format));

  // The dock (UX-2 P3b-1 leg H): the first send that starts a run docks the form, for good (`handleSubmit`).
  const [docked, setDocked] = useState(false);
  // The run on show has finished with an answer — standard: every panel the run has is complete and one has content;
  // notebook: the run ended with a notebook. `answeredOnce` latches the first time it does on this surface.
  const answered = lastMode === 'standard'
    ? !streaming.isLoading
      && isComparisonRunComplete(streaming.mcpOnly, streaming.withoutMcp.isComplete, streaming.withMcp.isComplete)
      && (streaming.withMcp.content !== '' || streaming.withoutMcp.content !== '')
    : !notebook.state.isLoading && notebook.state.notebook != null;
  const running = streaming.isLoading || notebook.state.isLoading;
  // FX2 (D4 to D7): the run's answer and its content. The answer part is drawn even with nothing in it ("No synthesis
  // was produced for this analysis."), so the surface decides on the content the view would show: the with-data
  // panel's answer on the chat path, the notebook's answer (`adaptNotebook`, as `ChatNotebookOutput` reads it) on the
  // notebook path.
  const notebookAnswer = notebook.state.notebook;
  const notebookAnswerHasContent = useMemo(() => {
    if (!notebookAnswer) return false;
    const kind = adaptNotebook({ notebook: notebookAnswer, prompt: '', model: '', portal: '', toolCalls: [], instance: null, socrataMcpUrl: null }).answer.content.kind;
    return kind === 'markdown' || kind === 'cell-outputs';
  }, [notebookAnswer]);
  // Arrived: the answer has rendered with content (the chat path's first content, the notebook path's notebook).
  const answerArrived = lastMode === 'standard' ? streaming.withMcp.content !== '' : notebookAnswerHasContent;
  // Ready: the run is complete with that answer. On the notebook path the two coincide (the ORCH's reading, the seat's).
  const answerReady = lastMode === 'standard' ? answered && streaming.withMcp.content !== '' : notebookAnswerHasContent;
  useAnswerArrival(answerArrived, resultsRef);
  const consentReply = useConsentReplyAnnouncement();
  // #786 item 2: the run is over and no panel has anything (no content, steps, error or completion time): nothing is
  // coming, so no panel is streaming.
  const panelsEndedEmpty = !streaming.isLoading && [streaming.withoutMcp, streaming.withMcp].every((panel) =>
    panel.content === '' && !panel.error && panel.duration_ms === undefined && panel.progressLog.length === 0 && panel.progressGroups.length === 0);
  const [answeredOnce, setAnsweredOnce] = useState(false);
  // A run that ended with no answer (refused or errored) before any answer: the first-time line waits for one.
  const [endedWithoutAnswer, setEndedWithoutAnswer] = useState(false);
  if (answered && !answeredOnce) {
    // The "adjust state when a value changes" render-time pattern.
    setAnsweredOnce(true);
  }
  if (docked && !running && !answered && !answeredOnce && !endedWithoutAnswer) {
    setEndedWithoutAnswer(true);
  }
  const [firstTimeLineDone, setFirstTimeLineDone] = useSessionChoice(FIRST_TIME_LINE_STORAGE_KEY, parseFirstTimeLineDone);
  /**
   * The session's second question is a submit made once an answer has arrived on this surface: the first-time line
   * has done its job. Before any answer nothing is counted, so the line still shows at the first answer
   * (composer-dock.test.ts: the refused first send, Allow's resend, and the errored first runs fail if it is).
   */
  const countQuestion = () => {
    if (answeredOnce) setFirstTimeLineDone('done');
  };
  const showFirstTimeLine = docked && firstTimeLineDone !== 'done' && (answeredOnce || !endedWithoutAnswer);

  // Extract display name from model ID (e.g., "anthropic/claude-sonnet-4" -> "Claude Sonnet 4")
  const getModelDisplayName = (modelId: string) => {
    const name = modelId.split('/')[1] || modelId;
    return name
      .split('-')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ');
  };

  /** Every Standard run starts here, so what a resend repeats is what was sent. */
  const startStandard = (text: string, model: string, portal: string, opts: { mcpOnly: boolean; picks?: string[]; outputFormat?: OutputFormatRef }) => {
    setLastSent(text);
    setSentAt(Date.now());
    streaming.startComparison(text, model, portal, opts);
  };

  const handleSubmit = async (query: string, model: string, portal: string, mode: QueryMode, picks?: string[], outputFormat?: OutputFormatRef) => {
    // The form's selection, else this instance's configured default, else
    // NONE (#407). '' is the wire's "no portal" — the id of the form's "All
    // portals" entry — and it is what the routes read as absent. It used to
    // be a literal here, so choosing "All portals" silently ran against one
    // deployment's city and every surface downstream said so.
    const effectivePortal = portal || defaultPortal;
    countQuestion();
    // Dock at send (leg H): set after the count, so a send is read against the state it was made in.
    setDocked(true);
    onDock?.();
    setUsedModel(model);
    setLastQuery(query);
    setLastPortal(effectivePortal);
    setLastMode(mode);
    setLastPicks(picks);
    setLastOutputFormat(outputFormat);

    // Scroll to results after a brief delay to let the loading state render.
    // At once, not smoothly, when the reader asked for reduced motion (R9 P1).
    setTimeout(() => {
      resultsRef.current?.scrollIntoView({ behavior: preferredScrollBehavior(), block: 'start' });
    }, 100);

    if (mode === 'notebook') {
      streaming.abort();
      notebook.start(query, model, effectivePortal, picks, outputFormat);
    } else {
      notebook.reset();
      startStandard(query, model, effectivePortal, {
        mcpOnly: mcpOnlyFor(outputFormat),
        picks,
        outputFormat,
      });
    }
    setQueryCount((c) => c + 1);
  };

  const handleContinue = (continuationPrompt: string) => {
    countQuestion();
    setTimeout(() => {
      resultsRef.current?.scrollIntoView({ behavior: preferredScrollBehavior(), block: 'start' });
    }, 100);
    startStandard(continuationPrompt, usedModel, lastPortal, {
      mcpOnly: mcpOnlyFor(lastOutputFormat),
      picks: lastPicks,
      outputFormat: lastOutputFormat,
    });
    setQueryCount((c) => c + 1);
  };

  // Expand option on the demoted comparison (answer-first mounts): restore
  // the side-by-side presentation for the session and re-run the question
  // with both arms — the without-data arm was skipped, so there is nothing
  // to expand without running it.
  const handleRunComparison = () => {
    if (!lastQuery) return;
    countQuestion();
    setComparisonChoice('on');
    setTimeout(() => {
      resultsRef.current?.scrollIntoView({ behavior: preferredScrollBehavior(), block: 'start' });
    }, 100);
    startStandard(lastQuery, usedModel, lastPortal, { mcpOnly: false, picks: lastPicks, outputFormat: lastOutputFormat });
    setQueryCount((c) => c + 1);
  };

  // The same request again, the run's own number of panels included (`streaming.mcpOnly`), whatever the toggle says now.
  const handleStandardRetry = () => {
    if (lastSent) startStandard(lastSent, usedModel, lastPortal, { mcpOnly: streaming.mcpOnly, picks: lastPicks, outputFormat: lastOutputFormat });
  };

  const handleNotebookRetry = () => {
    if (lastQuery) notebook.start(lastQuery, usedModel, lastPortal, lastPicks, lastOutputFormat);
  };

  // One element, keyed, placed above the results or (docked) below them: React moves it rather than remounting it,
  // so the question typed and the guard's state survive the dock.
  const form = (
    <QueryForm
      key="query-form"
      ref={formRef}
      onSubmit={handleSubmit}
      // Any run, Standard or Sandbox, docked or not, disables the box and its arrow (UX-2 P3b-1, 1A; addendum 3, 3.1):
      // a send during a Sandbox run would otherwise restart it (`useNotebookStream.start` aborts the run in progress).
      isLoading={streaming.isLoading || notebook.state.isLoading}
      queryCount={queryCount}
      defaultMode={defaultMode}
      advancedOptions={advancedOptions}
      comparisonControl={
        comparisonRestorable
          ? {
              restored: comparisonRestored,
              onChange: (restored) => setComparisonChoice(restored ? 'on' : 'off'),
            }
          : undefined
      }
      // Fold 7 (the owner's D+C, OA-1283): the output formats are offered on the answer-first mount (`/ask`) only.
      outputFormatOffered={answerFirstConfigured}
      docked={docked}
      showFirstTimeLine={showFirstTimeLine}
      prefillFromAddress={prefillFromAddress}
    />
  );

  // The reader's question, first in each results container (leg H; A2 = B, A3/D2 = yes): the question as sent, which
  // "Continue this analysis" keeps (it sends a built prompt and leaves `lastQuery` as it was). No screen-reader name:
  // after the page's hidden h1 it reads as the question, then the run's heading.
  const bubble = lastQuery ? <div data-part="question-bubble" className="query-bubble">{lastQuery}</div> : null;

  return (
    <>
      {/* Framing: narrow container. Before the first send, the page's framing; from it, only the page's h1, hidden. */}
      <div key="framing" style={{ maxWidth: '900px', margin: '0 auto', padding: '48px 24px 0' }}>
        {!docked ? (
          heading ? <div style={framingStyle}>{heading}{children}</div> : children
        ) : heading ? (
          cloneElement(heading, { className: [heading.props.className, 'ui-visually-hidden'].filter(Boolean).join(' ') })
        ) : null}
      </div>

      {/* Query Form, before the first answer (its narrow column is the composer's own, `composer--form`) */}
      {!docked && form}

      {/* Results: wide container matching header max-w-6xl. From the send it is at least the window's height below the
          header, and a scroll to it stops below the sticky header (`query-results`, leg H). */}
      {lastMode === 'standard' && (streaming.isLoading || streaming.withoutMcp.content || streaming.withMcp.content ||
        streaming.withoutMcp.isComplete || streaming.withMcp.isComplete || streaming.error) && (
        <div key="results" ref={resultsRef} className="query-results max-w-6xl mx-auto px-6" style={{ marginBottom: '24px' }}>
          {bubble}
          {/* HF (#729, OA-772 = A): the run's heading stays an h2, in place, for a screen reader, and is hidden from
              sight; the run's content starts at the bubble's own 16 px margin. */}
          <h2 className="ui-visually-hidden">Results</h2>
          {/* R9 P1 (#672): where the submit scroll leaves the reader, a run's open question, with its two answers. */}
          <ConsentPausePrompt />
          {/* A run the route answered with an error: inside the answer area, after the bubble and the heading (the
              seat, #729 6838758130). */}
          {streaming.error && (
            <RunError
              message={streaming.error}
              kind={streaming.failure?.kind}
              reference={streaming.failure?.reference}
              output={streaming.failure?.output}
              onRetry={running ? undefined : handleStandardRetry}
              spaceBelow="32px"
            />
          )}
          <ComparisonDisplay
            withoutMcp={null}
            withMcp={null}
            isLoading={streaming.isLoading}
            modelName={getModelDisplayName(usedModel)}
            isStreaming={!panelsEndedEmpty}
            streamingWithoutMcp={streaming.withoutMcp}
            streamingWithMcp={streaming.withMcp}
            queryText={lastQuery}
            // The bubble above shows the question; the answer leaves out its italic quote (A4 = A). /explore keeps it.
            showQueryQuote={false}
            portal={lastPortal}
            model={usedModel}
            evidenceTrace={streaming.evidenceTrace}
            publishDialogOpen={publishDialogOpen}
            onPublishDialogChange={setPublishDialogOpen}
            onContinue={handleContinue}
            startedAt={running ? sentAt : null}
            // The run's own error block, above, offers it where the run failed as a whole.
            onRetry={running || streaming.error ? undefined : handleStandardRetry}
            answerFirst={answerFirstActive}
            onRunComparison={comparisonRestorable && !lastRunMapped ? handleRunComparison : undefined}
            // OF3b (C3 = A): a map run offers no comparison to run; nor does a mount whose comparison is hidden (#550).
            comparisonOffered={!lastRunMapped && !comparisonHidden}
          />
        </div>
      )}

      {lastMode === 'notebook' && (notebook.state.isLoading || notebook.state.notebook || notebook.state.error) && (
        <div key="notebook-results" ref={resultsRef} className="query-results max-w-6xl mx-auto px-6" style={{ marginBottom: '24px' }}>
          {bubble}
          {/* UX pass row 19, then HF (#729, OA-772 = A): hidden from sight as above, and read as "Answer". The finished
              answer's status row still says "Executed in a signed sandbox" (`AnswerView.tsx`, `data-part="status-row"`). */}
          <h2 className="ui-visually-hidden">Answer</h2>
          {/* R9 P1 (#672): the run's open question, as above. */}
          <ConsentPausePrompt />
          <NotebookOutput
            state={notebook.state}
            prompt={lastQuery}
            model={usedModel}
            portal={lastPortal}
            onRetry={handleNotebookRetry}
            onSwitchToStandard={() => formRef.current?.switchToStandard(lastQuery)}
          />
        </div>
      )}

      {/* Query Form, docked below the results from the first send that starts a run */}
      {docked && form}

      {/* FX2 (D6 to D8): the surface's two polite live regions, mounted with it, so each stays across the swap from
          progress to answer and from one run to the next. Read by a screen reader only. */}
      <div key="announcements" className="ui-visually-hidden">
        <p role="status" aria-live="polite" data-part="answer-announcement">{answerReady ? ANSWER_READY : ''}</p>
        <p role="status" aria-live="polite" data-part="consent-reply-announcement">{consentReply}</p>
      </div>
    </>
  );
}
