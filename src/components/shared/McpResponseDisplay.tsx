'use client';

import { useEffect, useRef, useState } from 'react';
import ProgressLog from '@/components/ProgressLog';
import SkillPromptDisclosure from '@/components/SkillPromptDisclosure';
import AnswerView from '@/components/answer-view/AnswerView';
import { adaptComparison } from '@/components/answer-view/adapt-comparison';
import RunProgress from '@/components/shared/RunProgress';
import CutShortBanner, { IncompleteNotice } from '@/components/shared/CutShortBanner';
import PublishControl from '@/components/shared/PublishControl';
import RunFooter, { RunActions } from '@/components/shared/RunFooter';
import { buildNarrativeSummary, isQueryCall } from '@/lib/streaming';
import { generateNotebook, downloadNotebook } from '@/lib/notebook';
import type { ProgressLogEntry, ProgressGroup, ToolCall, EvidenceTrace } from '@/hooks/useStreamingComparison';
import type { WhereItWentModel } from '@/lib/flows/where-it-went';
import { useInstanceAttribution } from '@/components/EvidenceOriginProvider';
import { useCitedValuesSetting } from '@/components/CitedValuesSettingProvider';
import PublishEvidenceDialog from '@/components/PublishEvidenceDialog';

interface McpResponseDisplayProps {
  content: string;
  queryText?: string;
  /**
   * Whether the question opens the answer as an italic quote. Default true: `/explore`'s mount, unchanged. The query
   * surface (the home page and `/ask`) passes false, since it shows the question in its own bubble above the answer
   * (UX-2 P3b-1 leg H, A4 = A). `queryText` still feeds the copy, the notebook and the publish dialog either way.
   */
  showQueryQuote?: boolean;
  progressLog?: ProgressLogEntry[];
  progressGroups?: ProgressGroup[];
  toolsCalled?: ToolCall[];
  /** R6 W4: where the question went, forwarded unchanged to the comparison adapter. */
  flows?: WhereItWentModel;
  /** CV3a (website #837): the completion's `cited_values`, forwarded unchanged to the comparison adapter. */
  citedValues?: unknown;
  /** OF4 (website #810): the hash the site kept the run's map under; absent when none was kept. */
  keptMap?: string;
  duration_ms?: number;
  tokens_used?: number;
  prompt_tokens?: number;
  completion_tokens?: number;
  token_limit_exceeded?: boolean;
  isComplete?: boolean;
  isActive?: boolean;
  /** When the run under way was sent; null or absent, the progress shows no heading and no elapsed time. */
  startedAt?: number | null;
  showFooter?: boolean;
  autoScroll?: boolean;
  portal?: string;
  model?: string;
  evidenceTrace?: EvidenceTrace | null;
  publishDialogOpen?: boolean;
  onPublishDialogChange?: (open: boolean) => void;
  onContinue?: (continuationPrompt: string) => void;
}

// Replace bare dataset IDs in markdown content with clickable links
function linkDatasetIds(markdown: string, toolsCalled?: ToolCall[]): string {
  if (!toolsCalled || toolsCalled.length === 0 || !markdown) return markdown;

  // A rejected call touched no dataset (#384 P8, F2): only the calls that
  // were answered can mint a link, and only their portals can be borrowed.
  const answered = toolsCalled.filter(t => !t.failed);
  const idToUrl = new Map<string, string>();
  const firstPortal = answered.find(t => t.args.portal)?.args.portal as string | undefined;

  for (const tool of answered) {
    const id = tool.args.dataset_id as string | undefined;
    const portal = (tool.args.portal as string | undefined) || firstPortal;
    if (id && portal && !idToUrl.has(id)) {
      idToUrl.set(id, `https://${portal}/d/${id}`);
    }
  }

  if (idToUrl.size === 0) return markdown;

  // Split on existing markdown links to avoid double-linking
  const linkPattern = /\[[^\]]*\]\([^)]*\)/g;
  const parts: { text: string; isLink: boolean }[] = [];
  let lastIndex = 0;
  let match;

  while ((match = linkPattern.exec(markdown)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ text: markdown.slice(lastIndex, match.index), isLink: false });
    }
    parts.push({ text: match[0], isLink: true });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < markdown.length) {
    parts.push({ text: markdown.slice(lastIndex), isLink: false });
  }

  return parts.map(part => {
    if (part.isLink) return part.text;
    let text = part.text;
    for (const [id, url] of idToUrl) {
      const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      text = text.replace(new RegExp(`\\b${escaped}\\b`, 'g'), `[${id}](${url})`);
    }
    return text;
  }).join('');
}

// Detect if the AI's response appears incomplete or budget-exhausted
function detectIncompleteResponse(content: string): boolean {
  if (!content || content.length < 50) return false;

  // Check for phrases indicating the AI couldn't finish
  const incompletePatterns = [
    /i couldn'?t complete/i,
    /ran out of/i,
    /if you'?d like me to continue/i,
    /let me know how you would like to proceed/i,
    /would you like me to\b/i,
    /i was(n'?t| not) able to finish/i,
    /due to (?:token |tool[ -]?call )?limits?/i,
    /budget (?:was )?(?:exceeded|exhausted|reached)/i,
  ];

  for (const pattern of incompletePatterns) {
    if (pattern.test(content)) return true;
  }

  // Check if response ends mid-sentence (last paragraph doesn't end with terminal punctuation)
  const trimmed = content.trimEnd();
  const paragraphs = trimmed.split(/\n\n+/);
  const lastParagraph = paragraphs[paragraphs.length - 1].trim();
  if (lastParagraph.length > 20 && !/[.!?:)\]"'`*]$/.test(lastParagraph)) {
    return true;
  }

  return false;
}

export default function McpResponseDisplay({
  content,
  queryText,
  showQueryQuote = true,
  progressLog = [],
  progressGroups = [],
  toolsCalled = [],
  flows,
  citedValues,
  keptMap,
  duration_ms,
  tokens_used,
  prompt_tokens,
  completion_tokens,
  token_limit_exceeded,
  isComplete,
  isActive,
  startedAt,
  showFooter,
  autoScroll,
  portal,
  model,
  evidenceTrace,
  publishDialogOpen: publishDialogOpenProp,
  onPublishDialogChange,
  onContinue,
}: McpResponseDisplayProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [publishDialogOpenLocal, setPublishDialogOpenLocal] = useState(false);
  // Instance identity (#227 class, #258 A2): the downloaded
  // notebook's attribution cells name the instance
  // the analysis was generated on. That travels off-site — the same identity
  // a published record carries — so it is evidence identity, not chrome, per
  // brand-config.ts's chrome-vs-evidence line, and reads
  // EvidenceOriginProvider (server-resolved; env never reaches this bundle).
  // Null members mean "not configured": attribution is then omitted.
  const instanceAttribution = useInstanceAttribution();
  // CV3b (website #837; contract Q2): the citation's words follow the cited-values setting.
  const citedValuesSetting = useCitedValuesSetting();
  const attributionHost = instanceAttribution.host;

  // Use parent-controlled state if provided, otherwise local
  const publishDialogOpen = publishDialogOpenProp ?? publishDialogOpenLocal;
  const setPublishDialogOpen = (open: boolean) => {
    if (onPublishDialogChange) onPublishDialogChange(open);
    else setPublishDialogOpenLocal(open);
  };

  const canPublish = isComplete && !!content && !!evidenceTrace && toolsCalled.length > 0;

  const hasGroups = progressGroups.length > 0;
  const hasProgressLog = progressLog.length > 0;
  const showActiveProgress = (hasProgressLog || hasGroups) && !content;
  const showContent = !!content;

  // Detect heuristic incompleteness (only when explicit token_limit_exceeded banner won't show)
  const showIncompleteBanner = isComplete && !!content && !token_limit_exceeded && detectIncompleteResponse(content);

  // Auto-scroll when enabled
  useEffect(() => {
    if (autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [autoScroll, progressLog.length, progressGroups.length, content]);

  // Process content: add dataset links for known IDs from tool calls
  const processedContent = linkDatasetIds(content, toolsCalled);

  // The view's actions part: this run's controls (copy, notebook, publish).
  const actions = (
    <RunActions
      queryText={queryText}
      content={content}
      toolsCalled={toolsCalled}
      duration_ms={duration_ms}
      onNotebook={content && toolsCalled.some(isQueryCall) ? () => {
        // What this RUN touched, in narrowing order: a portal a tool call
        // actually named, else the portal the run was started with, else
        // NOTHING (#407). The literal that used to close this chain made a
        // downloaded notebook assert a portal the run never reached — a
        // record-derived document naming an access the record does not
        // carry. There is no honest substitute at the end of it: the
        // instance's configured default is not what this run touched
        // either, so the chain ends in null and the notebook states no
        // portal rather than an unearned one.
        const p = (toolsCalled.find(t => t.args.portal)?.args.portal as string) || portal || null;
        const notebook = generateNotebook(queryText || '', p, toolsCalled, content, instanceAttribution);
        downloadNotebook(notebook);
      } : undefined}
      publish={canPublish ? (
        <PublishControl
          note="Publishes this answer, its steps and a notebook that has not been run."
          onPublish={() => setPublishDialogOpen(true)}
        />
      ) : undefined}
    />
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Scrollable content */}
      <div
        ref={scrollRef}
        style={{
          flex: 1,
          overflow: 'auto',
          padding: '24px',
        }}
      >
        {/* Query text (left out where the surface shows the question in its bubble) */}
        {queryText && showQueryQuote && (
          <div
            style={{
              borderLeft: '3px solid var(--accent)',
              backgroundColor: 'rgba(var(--accent-rgb), 0.04)',
              padding: '8px 12px',
              marginBottom: '16px',
              fontSize: '15px',
              fontStyle: 'italic',
              color: 'var(--text-secondary)',
              borderRadius: '0 4px 4px 0',
              lineHeight: '1.5',
            }}
          >
            &ldquo;{queryText}&rdquo;
          </div>
        )}

        {/* The run under way, before any content: its steps so far, or the wait for the first of them. */}
        {(showActiveProgress || (isActive && !content)) && (
          <RunProgress
            heading="h4"
            startedAt={isActive ? startedAt : null}
            connecting={!showActiveProgress}
            steps={showActiveProgress ? (
              <ProgressLog
                groups={progressGroups}
                standaloneEntries={progressLog.filter(e => !e.iteration)}
                variant="with-mcp"
                isActive={!!isActive}
              />
            ) : undefined}
          />
        )}

        {/* The answer, through the shared view (LAYOUT-WEB W3 P1), its parts
            in the layout's order. This panel adds its own chrome around it:
            the question above, the live progress before any answer, the
            incomplete-response notice (the view places it), the skill
            excerpts inside the disclosure, and below it the cut-short
            banner, the footer and the publish dialog. */}
        {showContent && (
          <AnswerView
            model={adaptComparison({
              // CV3a (website #837): with cited values, the adapter places the marks on the text the route delivered
              // and links the dataset ids after, so a place is checked against the bytes it was written for.
              ...(citedValues !== undefined
                ? { content, citedValues, linkAnswer: (markdown: string) => linkDatasetIds(markdown, toolsCalled) }
                : { content: processedContent }),
              isComplete: !!isComplete,
              isActive: !!isActive,
              queryText,
              toolsCalled,
              progressGroups,
              progressLog,
              duration_ms,
              model,
              portal,
              evidenceTrace,
              instance: attributionHost,
              flows,
              citedValuesSetting,
              keptMap,
            })}
            notices={showIncompleteBanner ? <IncompleteNotice /> : undefined}
            disclosureExtras={toolsCalled.length > 0 ? <SkillPromptDisclosure /> : undefined}
            actions={showFooter ? actions : undefined}
          />
        )}
      </div>

      {/* Truncation warning banner */}
      {token_limit_exceeded && isComplete && content && (
        <CutShortBanner
          onContinue={onContinue ? () => {
            const narrative = buildNarrativeSummary(toolsCalled);
            const prompt = [
              'Continue the analysis below. Do NOT re-query the data \u2014 synthesize from the results already described.',
              '',
              `Original query: ${queryText}`,
              '',
              `Data collected:`,
              narrative,
              '',
              'Partial response so far:',
              content,
              '',
              'Please continue from where the previous response was cut short.',
            ].join('\n');
            onContinue(prompt);
          } : undefined}
        />
      )}

      {/* The time, the tokens and the accuracy line */}
      <RunFooter
        timedCalls={toolsCalled}
        duration_ms={duration_ms}
        tokens_used={tokens_used}
        prompt_tokens={prompt_tokens}
        completion_tokens={completion_tokens}
        token_limit_exceeded={token_limit_exceeded}
        measured={!!showFooter && (duration_ms !== undefined || tokens_used !== undefined)}
        answered={!!isComplete && !!content}
      />

      {/* Publish Record Dialog */}
      {publishDialogOpen && canPublish && queryText && (
        <PublishEvidenceDialog
          isOpen={publishDialogOpen}
          onClose={() => setPublishDialogOpen(false)}
          queryText={queryText}
          output={content}
          toolCalls={toolsCalled}
          evidenceTrace={evidenceTrace!}
          model={model || ''}
          portal={portal || ''}
          promptTokens={prompt_tokens}
          completionTokens={completion_tokens}
          duration_ms={duration_ms}
        />
      )}

      <style jsx>{`
        @keyframes blink {
          0%, 100% { opacity: 1; }
          50% { opacity: 0; }
        }
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.5; }
        }
      `}</style>
    </div>
  );
}
