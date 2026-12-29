'use client';

import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import ProgressLog from './ProgressLog';
import McpResponseDisplay from './shared/McpResponseDisplay';
import RunError from './shared/RunError';
import { withImageLinks } from './shared/markdown-image-links';
import type { ProgressLogEntry, ProgressGroup, RunFailure, ToolCall, EvidenceTrace } from '@/hooks/useStreamingComparison';
import type { WhereItWentModel } from '@/lib/flows/where-it-went';

interface ResponsePanelProps {
  title: string;
  subtitle: React.ReactNode;
  content: string;
  duration_ms?: number;
  tokens_used?: number;
  prompt_tokens?: number;
  completion_tokens?: number;
  token_limit_exceeded?: boolean;
  tools_called?: ToolCall[];
  /** R6 W4: where the question went, forwarded unchanged to the with-data display. */
  flows?: WhereItWentModel;
  /** CV3a (website #837): the completion's `cited_values`, forwarded unchanged to the with-data display. */
  citedValues?: unknown;
  /** OF4 (website #810): the hash the site kept the run's map under; absent when none was kept. */
  keptMap?: string;
  isLoading?: boolean;
  variant: 'without-mcp' | 'with-mcp';
  /** Friendly error copy for this panel (already mapped via friendlyStreamError). */
  error?: string;
  /** What the panel's error event carried beside its sentence. */
  failure?: RunFailure;
  /** Sends the question again; absent while the run is under way. */
  onRetry?: () => void;
  // Streaming props
  /** When the run under way was sent; null with none. */
  startedAt?: number | null;
  progressLog?: ProgressLogEntry[];
  progressGroups?: ProgressGroup[];
  isStreaming?: boolean;
  queryText?: string;
  /** Forwarded to the with-data display: false leaves out its italic quote of the question (UX-2 P3b-1 leg H). */
  showQueryQuote?: boolean;
  portal?: string;
  model?: string;
  evidenceTrace?: EvidenceTrace | null;
  publishDialogOpen?: boolean;
  onPublishDialogChange?: (open: boolean) => void;
  onContinue?: (continuationPrompt: string) => void;
}

export default function ResponsePanel({
  title,
  subtitle,
  content,
  duration_ms,
  tokens_used,
  prompt_tokens,
  completion_tokens,
  token_limit_exceeded,
  tools_called,
  flows,
  citedValues,
  keptMap,
  isLoading,
  variant,
  error,
  failure,
  onRetry,
  startedAt,
  progressLog,
  progressGroups,
  isStreaming,
  queryText,
  showQueryQuote,
  portal,
  model,
  evidenceTrace,
  publishDialogOpen,
  onPublishDialogChange,
  onContinue,
}: ResponsePanelProps) {
  const isMcp = variant === 'with-mcp';

  // Without-MCP display state. An error suppresses the in-progress affordances
  // (spinners, "answering from training data" note) so the panel reads as
  // failed, not still working (#178).
  const hasProgressLog = isStreaming && progressLog && progressLog.length > 0;
  const hasGroups = isStreaming && progressGroups && progressGroups.length > 0;
  const showProgressLog = !isMcp && (hasProgressLog || hasGroups) && !content && !error;
  const showStreamingContent = !isMcp && isStreaming && !!content;
  const showStaticContent = !isMcp && !isStreaming && !isLoading && !!content;

  const errorBox = error ? (
    <RunError message={error} kind={failure?.kind} reference={failure?.reference} output={failure?.output} onRetry={onRetry} spaceBelow={isMcp ? undefined : '16px'} />
  ) : null;

  const markdownContent = (text: string, showCursor?: boolean) => (
    <div className="response-markdown">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={withImageLinks()}>{text}</ReactMarkdown>
      {showCursor && (
        <span
          style={{
            display: 'inline-block',
            width: '2px',
            height: '1em',
            backgroundColor: 'var(--text-secondary)',
            marginLeft: '2px',
            animation: 'blink 1s step-end infinite',
            verticalAlign: 'text-bottom',
          }}
        />
      )}
    </div>
  );

  return (
    <div
      style={{
        border: `2px solid ${isMcp ? 'var(--success)' : 'var(--border-color)'}`,
        borderRadius: '4px',
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        overflow: 'hidden',
      }}
    >
      {/* Header */}
      <div
        style={{
          padding: '16px 24px',
          backgroundColor: isMcp ? 'rgba(0, 183, 3, 0.1)' : 'var(--card-background)',
          borderBottom: `1px solid ${isMcp ? 'var(--success)' : 'var(--border-color)'}`,
        }}
      >
        <h3
          style={{
            fontSize: '20px',
            fontWeight: 600,
            margin: 0,
            color: 'var(--text-primary)',
          }}
        >
          {title}
        </h3>
        <p
          style={{
            fontSize: '14px',
            color: 'var(--text-muted)',
            margin: '4px 0 0 0',
          }}
        >
          {subtitle}
        </p>
      </div>

      {/* MCP variant: delegate to shared component (error box above it) */}
      {isMcp && errorBox && (
        <div style={{ padding: '16px 24px 0' }}>{errorBox}</div>
      )}
      {isMcp && (
        <McpResponseDisplay
          content={content}
          queryText={queryText}
          showQueryQuote={showQueryQuote}
          progressLog={progressLog}
          progressGroups={progressGroups}
          toolsCalled={tools_called}
          flows={flows}
          citedValues={citedValues}
          keptMap={keptMap}
          duration_ms={duration_ms}
          tokens_used={tokens_used}
          prompt_tokens={prompt_tokens}
          completion_tokens={completion_tokens}
          token_limit_exceeded={token_limit_exceeded}
          isComplete={isStreaming ? !!duration_ms : !!content}
          isActive={!!isStreaming && !duration_ms && !error}
          startedAt={startedAt}
          showFooter={!isLoading && (duration_ms !== undefined || tokens_used !== undefined)}
          portal={portal}
          model={model}
          evidenceTrace={evidenceTrace}
          publishDialogOpen={publishDialogOpen}
          onPublishDialogChange={onPublishDialogChange}
          onContinue={onContinue}
        />
      )}

      {/* Without-MCP variant: existing rendering */}
      {!isMcp && (
        <>
          {/* Content */}
          <div
            style={{
              flex: 1,
              padding: '24px',
              overflow: 'auto',
            }}
          >
            {/* Non-streaming loading state */}
            {isLoading && !isStreaming && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div
                  style={{
                    borderLeft: '3px solid var(--caution)',
                    padding: '8px 12px',
                    fontSize: '14px',
                    fontStyle: 'italic',
                    color: 'var(--text-secondary)',
                    backgroundColor: 'rgba(255, 179, 32, 0.08)',
                    borderRadius: '0 4px 4px 0',
                    marginBottom: '4px',
                  }}
                >
                  Answering from training data only — no access to current databases.
                </div>
                <div
                  style={{
                    height: '16px',
                    backgroundColor: 'var(--skeleton-color)',
                    borderRadius: '4px',
                    animation: 'pulse 2s infinite',
                  }}
                />
                <div
                  style={{
                    height: '16px',
                    backgroundColor: 'var(--skeleton-color)',
                    borderRadius: '4px',
                    width: '85%',
                    animation: 'pulse 2s infinite',
                  }}
                />
                <div
                  style={{
                    height: '16px',
                    backgroundColor: 'var(--skeleton-color)',
                    borderRadius: '4px',
                    width: '70%',
                    animation: 'pulse 2s infinite',
                  }}
                />
              </div>
            )}

            {/* Typed failure (e.g. no model credential configured) */}
            {errorBox}

            {/* Streaming progress log */}
            {showProgressLog && hasGroups && (
              <ProgressLog
                groups={progressGroups!}
                standaloneEntries={(progressLog || []).filter(e => !e.iteration)}
                variant={variant}
                isActive={!content}
              />
            )}
            {/* Without-MCP contextual label during streaming */}
            {isStreaming && !content && !error && (
              <div
                style={{
                  borderLeft: '3px solid var(--caution)',
                  padding: '8px 12px',
                  fontSize: '14px',
                  fontStyle: 'italic',
                  color: 'var(--text-secondary)',
                  backgroundColor: 'rgba(255, 179, 32, 0.08)',
                  borderRadius: '0 4px 4px 0',
                  marginBottom: '12px',
                }}
              >
                Answering from training data only — no access to current databases.
              </div>
            )}

            {showProgressLog && !hasGroups && progressLog && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {progressLog.map((entry, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      color: entry.isComplete ? 'var(--text-muted)' : 'var(--text-secondary)',
                      fontSize: '14px',
                      opacity: entry.isComplete ? 0.7 : 1,
                    }}
                  >
                    {entry.isComplete ? (
                      <span
                        style={{
                          width: '16px',
                          height: '16px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: 'var(--accent)',
                          flexShrink: 0,
                        }}
                      >
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                          <path d="M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.75.75 0 1 1 1.06-1.06L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0z" />
                        </svg>
                      </span>
                    ) : (
                      <span
                        style={{
                          width: '16px',
                          height: '16px',
                          border: '2px solid var(--border-color)',
                          borderTopColor: 'var(--accent)',
                          borderRadius: '50%',
                          animation: 'spin 1s linear infinite',
                          flexShrink: 0,
                        }}
                      />
                    )}
                    <span>{entry.message}</span>
                    {entry.duration_ms !== undefined && (
                      <span style={{ fontSize: '12px', color: 'var(--text-muted)', marginLeft: '4px' }}>
                        {(entry.duration_ms / 1000).toFixed(1)}s
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Streaming content (with cursor) */}
            {showStreamingContent && (
              <div>
                {markdownContent(content, !duration_ms)}
                {content && (
                  <div
                    style={{
                      borderTop: '1px solid var(--border-color)',
                      marginTop: '16px',
                      paddingTop: '12px',
                      fontSize: '13px',
                      fontStyle: 'italic',
                      color: 'var(--text-muted)',
                    }}
                  >
                    This response is based on the AI&apos;s training data only. It cannot access current government records.
                  </div>
                )}
              </div>
            )}

            {/* Static content (non-streaming) */}
            {showStaticContent && (
              <div>
                {markdownContent(content)}
                {content && (
                  <div
                    style={{
                      borderTop: '1px solid var(--border-color)',
                      marginTop: '16px',
                      paddingTop: '12px',
                      fontSize: '13px',
                      fontStyle: 'italic',
                      color: 'var(--text-muted)',
                    }}
                  >
                    This response is based on the AI&apos;s training data only. It cannot access current government records.
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Footer with metadata. Every guard here keys on PRESENCE, never on
              the truthiness of a number (#384 P8, F4): the wire preserves a
              reported 0 on purpose (#374), and React renders `0 && <x/>` as
              the text "0". */}
          {!isLoading && (duration_ms !== undefined || tokens_used !== undefined) && (
            <div
              style={{
                borderTop: '1px solid var(--border-color)',
                padding: '16px 24px',
                backgroundColor: 'var(--card-background)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '16px',
                  fontSize: '14px',
                  color: 'var(--text-muted)',
                }}
              >
                {duration_ms !== undefined && (
                  <span>
                    <strong>Time:</strong> {(duration_ms / 1000).toFixed(2)}s
                  </span>
                )}
                {tokens_used !== undefined && (
                  <span>
                    <strong>Tokens:</strong> {tokens_used}
                  </span>
                )}
              </div>
            </div>
          )}
        </>
      )}

      <style jsx>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.5; }
        }
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
        @keyframes blink {
          0%, 100% { opacity: 1; }
          50% { opacity: 0; }
        }
      `}</style>
    </div>
  );
}
