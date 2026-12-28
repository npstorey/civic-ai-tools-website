'use client';

/**
 * The footer control of a run, one for both session types (npstorey/civic-ai-tools#399), in the two places it stands:
 *
 *   `RunActions`, in the answer view's actions part: Copy, Notebook, and the publish control.
 *   `RunFooter`, under the answer: the time and the tokens, and the accuracy line.
 *
 * A session type hands over what it has. Standard's notebook is made from the run's steps; Sandbox's is the one that was
 * run, unchanged. Standard measures a run's time in two segments and draws them as a bar; Sandbox runs a notebook besides,
 * so the bar's two words would be false of it, and it gets the plain line.
 */

import React, { useState, type CSSProperties, type ReactNode } from 'react';
import { AUTHOR } from '@/components/answer-view/view-model';
import { useInstanceAttribution } from '@/components/EvidenceOriginProvider';
import { useHostLinks } from '@/components/HostLinksProvider';
import type { ToolCall } from '@/hooks/useStreamingComparison';
import { buildNarrativeSummary, buildStatsSummary, getPortalCity } from '@/lib/streaming';

// --- Copy, Notebook, publish ------------------------------------------------------------------

const BUTTON: CSSProperties = {
  background: 'none',
  border: '1px solid var(--border-color)',
  borderRadius: '4px',
  padding: '4px 10px',
  fontSize: '12px',
  color: 'var(--text-muted)',
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  gap: '4px',
  transition: 'color 0.15s, border-color 0.15s',
};

/** What Copy puts on the clipboard: the question and its portals, what was done, the answer, and where it came from. */
function copyText({ queryText, content, toolsCalled, duration_ms, host }: {
  queryText?: string; content: string; toolsCalled: ToolCall[]; duration_ms?: number; host: string | null;
}): string {
  const parts: string[] = [];
  // Header: query and portal(s)
  if (queryText) parts.push(`**Query:** ${queryText}`);
  // The portals data came from — not one a rejected call
  // was made to (#384 P8, F2).
  const portals = [...new Set(
    toolsCalled.filter(t => !t.failed).map(t => t.args.portal as string).filter(Boolean)
  )];
  if (portals.length === 1) {
    parts.push(`**Portal:** ${getPortalCity(portals[0])}`);
  } else if (portals.length > 1) {
    parts.push(`**Portals:** ${portals.map(p => getPortalCity(p)).join(', ')}`);
  }
  // Context: narrative and stats
  if (toolsCalled.length > 0) {
    const narrative = buildNarrativeSummary(toolsCalled);
    if (narrative) parts.push(narrative);
    const stats = buildStatsSummary(toolsCalled, duration_ms);
    if (stats) parts.push(stats);
  }
  if (parts.length > 0) parts.push('---');
  parts.push(content);
  // Attribution: only when this instance declared an
  // identity; honest omission otherwise (#258 A2).
  if (host) parts.push(`\n_Generated via ${host} \u00b7 ${new Date().toLocaleDateString()}_`);
  return parts.join('\n\n');
}

interface RunActionsProps {
  queryText?: string;
  /** The answer. With none, there is nothing to copy. */
  content: string;
  toolsCalled: ToolCall[];
  duration_ms?: number;
  /** Downloads the run's notebook; absent, the run has none to offer. */
  onNotebook?: () => void;
  /** The publish control, where the run can be published. */
  publish?: ReactNode;
}

export function RunActions({ queryText, content, toolsCalled, duration_ms, onNotebook, publish }: RunActionsProps) {
  const [copied, setCopied] = useState(false);
  // Instance identity (#227 class, #258 A2): the copied output's attribution line names the instance the analysis was
  // generated on. That travels off-site, so it is evidence identity, not chrome, per brand-config.ts's line, and reads
  // EvidenceOriginProvider (server-resolved; env never reaches this bundle). Null: attribution is omitted.
  const { host } = useInstanceAttribution();
  return (
    <div
      data-control="footer"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '8px 16px',
        fontSize: '14px',
        color: 'var(--text-muted)',
      }}
    >
      {content && (
        <button
          onClick={async () => {
            await navigator.clipboard.writeText(copyText({ queryText, content, toolsCalled, duration_ms, host }));
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
          style={copied ? { ...BUTTON, color: 'var(--success)' } : BUTTON}
        >
          {copied ? (
            <>
              <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
                <path d="M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.75.75 0 1 1 1.06-1.06L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0z" />
              </svg>
              Copied
            </>
          ) : (
            <>
              <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
                <path d="M0 6.75C0 5.784.784 5 1.75 5h1.5a.75.75 0 0 1 0 1.5h-1.5a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-1.5a.75.75 0 0 1 1.5 0v1.5A1.75 1.75 0 0 1 9.25 16h-7.5A1.75 1.75 0 0 1 0 14.25Z" />
                <path d="M5 1.75C5 .784 5.784 0 6.75 0h7.5C15.216 0 16 .784 16 1.75v7.5A1.75 1.75 0 0 1 14.25 11h-7.5A1.75 1.75 0 0 1 5 9.25Zm1.75-.25a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-7.5a.25.25 0 0 0-.25-.25Z" />
              </svg>
              Copy
            </>
          )}
        </button>
      )}
      {onNotebook && (
        <button onClick={onNotebook} style={BUTTON}>
          <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
            <path d="M2.75 14A1.75 1.75 0 0 1 1 12.25v-2.5a.75.75 0 0 1 1.5 0v2.5c0 .138.112.25.25.25h10.5a.25.25 0 0 0 .25-.25v-2.5a.75.75 0 0 1 1.5 0v2.5A1.75 1.75 0 0 1 13.25 14Z" />
            <path d="M7.25 7.689V2a.75.75 0 0 1 1.5 0v5.689l1.97-1.969a.749.749 0 1 1 1.06 1.06l-3.25 3.25a.749.749 0 0 1-1.06 0L4.22 6.78a.749.749 0 1 1 1.06-1.06l1.97 1.969Z" />
          </svg>
          Notebook
        </button>
      )}
      {publish}
    </div>
  );
}

// --- Time, tokens, accuracy --------------------------------------------------------------------

/** The answer stopped at the token limit, said beside the count. */
function LimitReached() {
  return <span style={{ color: 'var(--caution-text)', marginLeft: '6px' }}>(limit reached)</span>;
}

/**
 * The run's time in its two MEASURED segments (ruling D2 of the answer-layout
 * design): data retrieval, the sum of the calls' recorded durations, and AI
 * thinking, the rest of the run's measured total. The 40/60 planning against
 * synthesis split this bar used to draw was a constant, not a measurement,
 * and is gone. The bar says who measured it (design §6), omitted when the
 * instance declares no identity.
 */
function TimingFooter({
  tools, totalDuration, tokens_used, prompt_tokens, completion_tokens, token_limit_exceeded, instance,
}: {
  tools: ToolCall[];
  totalDuration: number;
  tokens_used?: number;
  prompt_tokens?: number;
  completion_tokens?: number;
  token_limit_exceeded?: boolean;
  instance: string | null;
}) {
  const [activeSegment, setActiveSegment] = useState<string | null>(null);

  const apiMs = tools.reduce((sum, t) => sum + (t.duration_ms || 0), 0);
  const llmMs = Math.max(0, totalDuration - apiMs);

  const llmPct = Math.round((llmMs / totalDuration) * 100);
  const apiPct = 100 - llmPct;
  const measuredBy = AUTHOR.timing(instance);

  const segments = [
    { key: 'model', label: 'AI thinking', ms: llmMs, color: 'var(--timing-model)' },
    { key: 'api', label: 'Data retrieval', ms: apiMs, color: 'var(--timing-data)' },
  ];

  // Build flat array of bar elements (segments + group gap)
  const barElements: React.ReactNode[] = [];
  for (const seg of segments) {
    if (seg.key === 'api') {
      barElements.push(
        <div key="group-gap" style={{ flex: '0 0 3px', background: 'transparent' }} />
      );
    }
    barElements.push(
      <div
        key={seg.key}
        tabIndex={0}
        aria-label={`${seg.label}: ${(seg.ms / 1000).toFixed(1)} seconds`}
        className="timing-segment"
        style={{
          flexGrow: activeSegment === seg.key ? seg.ms * 1.8 : seg.ms,
          flexShrink: 0,
          flexBasis: 0,
          backgroundColor: seg.color,
          // Darker, not lighter: its white label keeps its contrast.
          filter: activeSegment === seg.key ? 'brightness(0.9)' : undefined,
          transition: 'flex-grow 0.2s ease, filter 0.2s ease',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          cursor: 'default',
          position: 'relative',
          minWidth: seg.ms > 0 ? '2px' : 0,
        }}
        onMouseEnter={() => setActiveSegment(seg.key)}
        onMouseLeave={() => setActiveSegment(null)}
        onFocus={() => setActiveSegment(seg.key)}
        onBlur={() => setActiveSegment(null)}
        onClick={() => setActiveSegment(prev => prev === seg.key ? null : seg.key)}
      >
        <span className="segment-label" style={{
          fontSize: '11px',
          fontWeight: 500,
          color: 'var(--white)',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          padding: '0 6px',
        }}>
          {seg.label} {(seg.ms / 1000).toFixed(1)}s
        </span>

        {/* Mobile tooltip — shown on tap via CSS */}
        {activeSegment === seg.key && (
          <div className="segment-tooltip" style={{
            position: 'absolute',
            bottom: '100%',
            left: '50%',
            transform: 'translateX(-50%)',
            backgroundColor: 'var(--neutral-20)',
            color: 'var(--white)',
            padding: '4px 8px',
            borderRadius: '4px',
            fontSize: '11px',
            whiteSpace: 'nowrap',
            marginBottom: '4px',
            pointerEvents: 'none',
          }}>
            {seg.label} {(seg.ms / 1000).toFixed(1)}s
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label={`Performance breakdown: completed in ${(totalDuration / 1000).toFixed(1)} seconds${measuredBy !== null ? `, ${measuredBy.charAt(0).toLowerCase()}${measuredBy.slice(1)}` : ''}`}
      style={{ marginBottom: '12px' }}
    >
      {/* Row 1: Summary headline */}
      <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '8px' }}>
        Completed in{' '}
        <span style={{ fontWeight: 600 }}>{(totalDuration / 1000).toFixed(1)}s</span>
        {' \u2014 '}
        AI thinking{' '}
        <span style={{ fontWeight: 600 }}>{llmPct}%</span>
        {' \u00b7 '}
        Data retrieval{' '}
        <span style={{ fontWeight: 600 }}>{apiPct}%</span>
      </div>

      {/* Row 2: Single segmented bar */}
      <div
        role="img"
        aria-label={segments.map((seg) => `${seg.label} ${(seg.ms / 1000).toFixed(1)}s`).join(', ')}
        className="timing-bar"
        style={{
          display: 'flex',
          alignItems: 'stretch',
          height: '28px',
          gap: '1px',
          backgroundColor: 'var(--white)',
          borderRadius: '4px',
          overflow: 'hidden',
        }}
      >
        {barElements}
      </div>

      {/* Row 3: who measured it (design §6) */}
      {measuredBy !== null && (
        <div data-author="timing" style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
          {measuredBy}
        </div>
      )}

      {/* Token line — guarded on presence, never on the truthiness of a
          number (#384 P8, F4): a reported 0 is preserved on the wire (#374)
          and React renders `0 && <x/>` as the text "0". */}
      {tokens_used !== undefined && (
        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '6px' }}>
          Tokens:{' '}
          {prompt_tokens !== undefined && completion_tokens !== undefined ? (
            <>{prompt_tokens.toLocaleString()} in{' \u00b7 '}{completion_tokens.toLocaleString()} out{' \u00b7 '}{tokens_used.toLocaleString()} total</>
          ) : (
            <>{tokens_used.toLocaleString()} total</>
          )}
          {token_limit_exceeded && (
            <LimitReached />
          )}
        </div>
      )}

      <style jsx>{`
        .timing-segment:focus-visible {
          outline: 2px solid var(--white);
          outline-offset: -2px;
        }
        .segment-tooltip {
          display: none;
        }
        @media (max-width: 400px) {
          .timing-bar {
            height: 32px !important;
          }
          .segment-label {
            display: none !important;
          }
          .segment-tooltip {
            display: block !important;
          }
        }
      `}</style>
    </div>
  );
}

interface RunFooterProps {
  /** The run's calls, where its time is measured in the bar's two segments. */
  timedCalls?: ToolCall[];
  duration_ms?: number;
  tokens_used?: number;
  prompt_tokens?: number;
  completion_tokens?: number;
  token_limit_exceeded?: boolean;
  /** Whether the time and the tokens show. */
  measured: boolean;
  /** Whether there is a finished answer to say the accuracy line of. */
  answered: boolean;
}

export default function RunFooter({
  timedCalls = [], duration_ms, tokens_used, prompt_tokens, completion_tokens, token_limit_exceeded, measured, answered,
}: RunFooterProps) {
  const { marketingOrigin } = useHostLinks();
  const instance = useInstanceAttribution().host;
  // Two layouts, decided on PRESENCE (#384 P8, F4): the timing bar needs calls and a measured duration; the plain line
  // takes over otherwise. A duration or token count of 0 is a measurement, not an absence, and never decides whether a
  // child renders.
  const barShown = timedCalls.length > 0 && duration_ms !== undefined;
  // The total where one was reported; else each count that was, and never a total made here.
  const counts = tokens_used !== undefined
    ? tokens_used.toLocaleString()
    : [
        ...(prompt_tokens !== undefined ? [`${prompt_tokens.toLocaleString()} in`] : []),
        ...(completion_tokens !== undefined ? [`${completion_tokens.toLocaleString()} out`] : []),
      ].join(' \u00b7 ');
  return (
    <>
      {measured && (duration_ms !== undefined || counts !== '') && (
        <div
          data-control="footer"
          style={{
            flexShrink: 0,
            borderTop: '1px solid var(--success)',
            padding: '16px 24px',
            backgroundColor: 'rgba(var(--success-rgb), 0.05)',
          }}
        >
          {barShown && (
            <TimingFooter
              tools={timedCalls}
              totalDuration={duration_ms}
              tokens_used={tokens_used}
              prompt_tokens={prompt_tokens}
              completion_tokens={completion_tokens}
              token_limit_exceeded={token_limit_exceeded}
              instance={instance}
            />
          )}

          {/* The plain summary line, when there is no bar to draw */}
          {!barShown && (
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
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
              {counts !== '' && (
                <span>
                  <strong>Tokens:</strong> {counts}
                  {token_limit_exceeded && <LimitReached />}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* AI accuracy disclaimer */}
      {answered && (
        <div
          data-control="footer"
          style={{
            flexShrink: 0,
            padding: '8px 24px',
            fontSize: '11px',
            color: 'var(--text-muted)',
            lineHeight: '1.5',
            borderTop: '1px solid var(--border-color)',
          }}
        >
          AI-generated analysis may contain errors. Verify findings against the{' '}
          original dataset before citing.{' '}
          {/* A marketing route, as the cut-short banner's link is: it renders on every completed result, and is omitted
              where this instance has no marketing site. The sentence stands on its own without it. */}
          {marketingOrigin !== null && (
            <a
              href={`${marketingOrigin}/learn#ai-limitations`}
              style={{ color: 'var(--text-muted)', textDecoration: 'underline' }}
            >
              Learn more &rarr;
            </a>
          )}
        </div>
      )}
    </>
  );
}
