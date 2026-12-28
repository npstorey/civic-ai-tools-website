'use client';

import React, { useEffect, useRef, useState } from 'react';
import ProgressLog from '@/components/ProgressLog';
import SkillPromptDisclosure from '@/components/SkillPromptDisclosure';
import AnswerView from '@/components/answer-view/AnswerView';
import { adaptComparison } from '@/components/answer-view/adapt-comparison';
import { AUTHOR } from '@/components/answer-view/view-model';
import { buildNarrativeSummary, buildStatsSummary, getPortalCity, isQueryCall } from '@/lib/streaming';
import { generateNotebook, downloadNotebook } from '@/lib/notebook';
import type { ProgressLogEntry, ProgressGroup, ToolCall, EvidenceTrace } from '@/hooks/useStreamingComparison';
import type { WhereItWentModel } from '@/lib/flows/where-it-went';
import { useSession, signIn } from 'next-auth/react';
import { useHostLinks } from '@/components/HostLinksProvider';
import { useSignInOptions } from '@/components/SignInOptionsProvider';
import { useInstanceAttribution } from '@/components/EvidenceOriginProvider';
import { useCitedValuesSetting } from '@/components/CitedValuesSettingProvider';
import { resolveSignInAffordance } from '@/lib/auth-provider-options';
import PublishEvidenceDialog from '@/components/PublishEvidenceDialog';

/**
 * Shared by the publish affordance's two shapes — the button that opens the
 * publish dialog, and (on a split-host topology) the link that sends a
 * signed-out visitor to the app surface's sign-in panel. Extracted so the
 * two render identically rather than by copied style objects.
 */
const PUBLISH_BUTTON_STYLE: React.CSSProperties = {
  background: 'none',
  border: '1px solid var(--accent)',
  borderRadius: '4px',
  padding: '4px 10px',
  fontSize: '12px',
  color: 'var(--accent)',
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  gap: '4px',
  fontWeight: 500,
  transition: 'background-color 0.15s',
};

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
  showFooter?: boolean;
  autoScroll?: boolean;
  portal?: string;
  model?: string;
  evidenceTrace?: EvidenceTrace | null;
  publishDialogOpen?: boolean;
  onPublishDialogChange?: (open: boolean) => void;
  onContinue?: (continuationPrompt: string) => void;
}

// Segment colors: warm (the model) + cool (the data source) — Gestalt
// similarity groups "thinking" vs "waiting".
const COLOR_MODEL = '#CC3311'; // deep red-orange
const COLOR_API = '#0077BB';   // cool blue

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
    { key: 'model', label: 'AI thinking', ms: llmMs, color: COLOR_MODEL },
    { key: 'api', label: 'Data retrieval', ms: apiMs, color: COLOR_API },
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
          filter: activeSegment === seg.key ? 'brightness(1.1)' : undefined,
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
          color: 'white',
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
            backgroundColor: '#333',
            color: 'white',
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
      <div style={{ fontSize: '13px', color: '#444', marginBottom: '8px' }}>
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
          backgroundColor: 'white',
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
        <div style={{ fontSize: '11px', color: '#666', marginTop: '6px' }}>
          Tokens:{' '}
          {prompt_tokens !== undefined && completion_tokens !== undefined ? (
            <>{prompt_tokens.toLocaleString()} in{' \u00b7 '}{completion_tokens.toLocaleString()} out{' \u00b7 '}{tokens_used.toLocaleString()} total</>
          ) : (
            <>{tokens_used.toLocaleString()} total</>
          )}
          {token_limit_exceeded && (
            <span style={{ color: 'var(--caution)', marginLeft: '6px' }}>(limit reached)</span>
          )}
        </div>
      )}

      <style jsx>{`
        .timing-segment:focus-visible {
          outline: 2px solid #005fcc;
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
  const [copied, setCopied] = useState(false);
  const [publishDialogOpenLocal, setPublishDialogOpenLocal] = useState(false);
  const { data: session } = useSession();
  // P4c: null when no host topology is configured — the publish button's
  // signed-out branch then signs in place, exactly as today.
  const { signInHref, marketingOrigin } = useHostLinks();
  // #229 P1: the publish button's signed-out, in-place branch starts the
  // provider this instance actually configured — not a hardcoded one (Q63).
  const signInAffordance = resolveSignInAffordance(useSignInOptions());
  // Instance identity (#227 class, #258 A2): the copied output's attribution
  // line and the downloaded notebook's attribution cells name the instance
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

  // The footer's two layouts, decided on PRESENCE (#384 P8, F4): the timing
  // bar needs tools and a measured duration; the plain summary line takes
  // over otherwise. A duration or token count of 0 is a measurement, not an
  // absence, and never decides whether a child renders.
  const timingFooterShown = toolsCalled.length > 0 && duration_ms !== undefined;

  // What this panel adds outside the view's disclosure: the heuristic notice
  // that the answer may be incomplete. The view places it, directly under the
  // answer text (after the sources line under a layout before `answer-view/3`).
  const incompleteBanner = (
    <div
      style={{
        marginTop: '16px',
        padding: '10px 14px',
        backgroundColor: 'rgba(230, 168, 23, 0.08)',
        borderLeft: '3px solid #e6a817',
        borderRadius: '0 4px 4px 0',
        fontSize: '14px',
        color: '#6b5900',
        lineHeight: '1.5',
      }}
    >
      Analysis may be incomplete. This site has token and tool-call limits that can cut short complex queries.
      {/* UX-2-FIX P3, D13 = A (13.1): the pointer to /project's setup section, through the host links like the banner's
          below; an instance that serves no marketing pages renders no third sentence. A new tab, as before: the answer
          stays on this page. */}
      {marketingOrigin !== null && (
        <>
          {' '}To work without this site&apos;s limits, see{' '}
          <a
            href={`${marketingOrigin}/project#run-it-yourself`}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: '#6b5900', textDecoration: 'underline', textUnderlineOffset: '2px' }}
          >
            Run it yourself
          </a>{' '}
          on the project page.
        </>
      )}
    </div>
  );

  // The view's actions part: this panel's controls (copy, notebook, publish).
  const actions = (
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
      {/* Copy button */}
      {content && (
        <button
          onClick={async () => {
            const parts: string[] = [];
            // Header: query and portal(s)
            if (queryText) parts.push(`**Query:** ${queryText}`);
            // The portals data came from — not one a rejected call
            // was made to (#384 P8, F2).
            const copyPortals = [...new Set(
              toolsCalled.filter(t => !t.failed).map(t => t.args.portal as string).filter(Boolean)
            )];
            if (copyPortals.length === 1) {
              parts.push(`**Portal:** ${getPortalCity(copyPortals[0])}`);
            } else if (copyPortals.length > 1) {
              parts.push(`**Portals:** ${copyPortals.map(p => getPortalCity(p)).join(', ')}`);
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
            if (attributionHost) {
              parts.push(`\n_Generated via ${attributionHost} \u00b7 ${new Date().toLocaleDateString()}_`);
            }
            await navigator.clipboard.writeText(parts.join('\n\n'));
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
          style={{
            marginLeft: 'auto',
            background: 'none',
            border: '1px solid var(--border-color)',
            borderRadius: '4px',
            padding: '4px 10px',
            fontSize: '12px',
            color: copied ? 'var(--success)' : 'var(--text-muted)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            transition: 'color 0.15s, border-color 0.15s',
          }}
        >
          {copied ? (
            <>
              <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
                <path d="M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.75.75 0 1 1 1.06-1.06L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0z" />
              </svg>
              Copied
            </>
          ) : (
            <>
              <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
                <path d="M0 6.75C0 5.784.784 5 1.75 5h1.5a.75.75 0 0 1 0 1.5h-1.5a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-1.5a.75.75 0 0 1 1.5 0v1.5A1.75 1.75 0 0 1 9.25 16h-7.5A1.75 1.75 0 0 1 0 14.25Z" />
                <path d="M5 1.75C5 .784 5.784 0 6.75 0h7.5C15.216 0 16 .784 16 1.75v7.5A1.75 1.75 0 0 1 14.25 11h-7.5A1.75 1.75 0 0 1 5 9.25Zm1.75-.25a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-7.5a.25.25 0 0 0-.25-.25Z" />
              </svg>
              Copy
            </>
          )}
        </button>
      )}

      {/* Download notebook button */}
      {content && toolsCalled.some(isQueryCall) && (
        <button
          onClick={() => {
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
          }}
          style={{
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
          }}
        >
          <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
            <path d="M2.75 14A1.75 1.75 0 0 1 1 12.25v-2.5a.75.75 0 0 1 1.5 0v2.5c0 .138.112.25.25.25h10.5a.25.25 0 0 0 .25-.25v-2.5a.75.75 0 0 1 1.5 0v2.5A1.75 1.75 0 0 1 13.25 14Z" />
            <path d="M7.25 7.689V2a.75.75 0 0 1 1.5 0v5.689l1.97-1.969a.749.749 0 1 1 1.06 1.06l-3.25 3.25a.749.749 0 0 1-1.06 0L4.22 6.78a.749.749 0 1 1 1.06-1.06l1.97 1.969Z" />
          </svg>
          Notebook
        </button>
      )}

      {/* Publish button */}
      {canPublish && (
        <>
          {!session?.user && signInHref !== null ? (
            /* Split topology (P4c): publishing needs a session, and a
               session cannot be started from this host — the OAuth
               state cookie would be written here while the session
               belongs to the app host. So the signed-out affordance
               becomes a link to the app surface's sign-in panel. The
               "re-run your query" note below already described this
               shape; it is now literally true. */
            <a
              href={signInHref}
              style={{ ...PUBLISH_BUTTON_STYLE, textDecoration: 'none' }}
              onMouseOver={(e) => { e.currentTarget.style.backgroundColor = 'rgba(var(--accent-rgb), 0.06)'; }}
              onMouseOut={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
            >
              <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
                <path d="M8 2a.75.75 0 0 1 .75.75v4.5h4.5a.75.75 0 0 1 0 1.5h-4.5v4.5a.75.75 0 0 1-1.5 0v-4.5h-4.5a.75.75 0 0 1 0-1.5h4.5v-4.5A.75.75 0 0 1 8 2Z" />
              </svg>
              Sign in to publish
            </a>
          ) : !session?.user && signInAffordance.kind === 'panel' ? (
            /* No topology, but more than one provider: a single button
               cannot offer a choice, so link to the panel that can. */
            <a
              href={signInAffordance.href}
              style={{ ...PUBLISH_BUTTON_STYLE, textDecoration: 'none' }}
              onMouseOver={(e) => { e.currentTarget.style.backgroundColor = 'rgba(var(--accent-rgb), 0.06)'; }}
              onMouseOut={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
            >
              <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
                <path d="M8 2a.75.75 0 0 1 .75.75v4.5h4.5a.75.75 0 0 1 0 1.5h-4.5v4.5a.75.75 0 0 1-1.5 0v-4.5h-4.5a.75.75 0 0 1 0-1.5h4.5v-4.5A.75.75 0 0 1 8 2Z" />
              </svg>
              Sign in to publish
            </a>
          ) : !session?.user && signInAffordance.kind === 'none' ? (
            /* Nothing configured: no way in, so no control (#193). */
            null
          ) : (
          <button
            onClick={() => {
              if (!session?.user && signInAffordance.kind === 'provider') {
                // NextAuth v4 doesn't support redirect:false for OAuth providers,
                // so we do a normal redirect. User signs in, then re-runs their query.
                signIn(signInAffordance.option.id);
              } else {
                setPublishDialogOpen(true);
              }
            }}
            style={PUBLISH_BUTTON_STYLE}
            onMouseOver={(e) => { e.currentTarget.style.backgroundColor = 'rgba(var(--accent-rgb), 0.06)'; }}
            onMouseOut={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
          >
            <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
              <path d="M8 2a.75.75 0 0 1 .75.75v4.5h4.5a.75.75 0 0 1 0 1.5h-4.5v4.5a.75.75 0 0 1-1.5 0v-4.5h-4.5a.75.75 0 0 1 0-1.5h4.5v-4.5A.75.75 0 0 1 8 2Z" />
            </svg>
            {session?.user ? 'Publish' : 'Sign in to publish'}
          </button>
          )}
          {/* Suppressed only when there is no way to sign in at all —
              an instruction with no control to follow it is noise. */}
          {!session?.user && (signInHref !== null || signInAffordance.kind !== 'none') && (
            <span style={{ fontSize: '11px', color: '#666' }}>
              Sign in first, then re-run your query
            </span>
          )}
        </>
      )}
    </div>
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

        {/* Active progress log (no content yet) */}
        {showActiveProgress && (
          <ProgressLog
            groups={progressGroups}
            standaloneEntries={progressLog.filter(e => !e.iteration)}
            variant="with-mcp"
            isActive={!!isActive}
          />
        )}

        {/* Connecting spinner (before any events arrive) */}
        {isActive && !content && !hasProgressLog && !hasGroups && (
          <div
            style={{
              color: 'var(--text-muted)',
              fontStyle: 'italic',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              fontSize: '14px',
            }}
          >
            <span
              style={{
                width: '16px',
                height: '16px',
                border: '2px solid var(--border-color)',
                borderTopColor: 'var(--success)',
                borderRadius: '50%',
                animation: 'spin 1s linear infinite',
                flexShrink: 0,
              }}
            />
            Connecting...
          </div>
        )}

        {/* The answer, through the shared view (LAYOUT-WEB W3 P1), its parts
            in the layout's order. This panel adds its own chrome around it:
            the question above, the live progress before any answer, the
            incomplete-response notice (the view places it), the skill
            excerpts inside the disclosure, and below it the timing bar and
            the publish dialog. */}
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
            notices={showIncompleteBanner ? incompleteBanner : undefined}
            disclosureExtras={toolsCalled.length > 0 ? <SkillPromptDisclosure /> : undefined}
            actions={showFooter ? actions : undefined}
          />
        )}
      </div>

      {/* Truncation warning banner */}
      {token_limit_exceeded && isComplete && content && (
        <div
          style={{
            flexShrink: 0,
            borderTop: '1px solid #e6a817',
            padding: '12px 24px',
            backgroundColor: 'rgba(230, 168, 23, 0.08)',
          }}
        >
          <div style={{ fontSize: '13px', color: '#8a6d00', marginBottom: '8px' }}>
            This response was cut short due to token limits.
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
            {onContinue && (
              <button
                onClick={() => {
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
                }}
                style={{
                  background: 'none',
                  border: '1px solid #c89b00',
                  borderRadius: '4px',
                  padding: '5px 12px',
                  fontSize: '12px',
                  fontWeight: 500,
                  color: '#8a6d00',
                  cursor: 'pointer',
                  transition: 'background-color 0.15s',
                }}
                onMouseOver={(e) => { e.currentTarget.style.backgroundColor = 'rgba(230, 168, 23, 0.12)'; }}
                onMouseOut={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
              >
                Continue this analysis
              </button>
            )}
            {/* Marketing route (P4d): the app host withholds the marketing
                pages, so the CTA carries the marketing origin when one is
                configured, stays exactly relative when nothing is, and is
                omitted on an app-only instance — which has no marketing site,
                and where the link could only 404. Same treatment the header
                and footer marketing links got in P4c. UX-2-FIX P3, D13 = A
                (13.2): it points at /project's setup section. */}
            {marketingOrigin !== null && (
              <a
                href={`${marketingOrigin}/project#run-it-yourself`}
                style={{
                  fontSize: '12px',
                  color: '#8a6d00',
                  textDecoration: 'underline',
                  textUnderlineOffset: '2px',
                }}
              >
                Run it yourself
              </a>
            )}
          </div>
        </div>
      )}

      {/* Footer */}
      {showFooter && (duration_ms !== undefined || tokens_used !== undefined) && (
        <div
          style={{
            flexShrink: 0,
            borderTop: '1px solid var(--success)',
            padding: '16px 24px',
            backgroundColor: 'rgba(0, 183, 3, 0.05)',
          }}
        >
          {toolsCalled.length > 0 && duration_ms !== undefined && (
            <TimingFooter
              tools={toolsCalled}
              totalDuration={duration_ms}
              tokens_used={tokens_used}
              prompt_tokens={prompt_tokens}
              completion_tokens={completion_tokens}
              token_limit_exceeded={token_limit_exceeded}
              instance={attributionHost}
            />
          )}

          {/* The plain summary line, when the timing bar has nothing to draw */}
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
            {!timingFooterShown && duration_ms !== undefined && (
              <span>
                <strong>Time:</strong> {(duration_ms / 1000).toFixed(2)}s
              </span>
            )}
            {!timingFooterShown && tokens_used !== undefined && (
              <span>
                <strong>Tokens:</strong> {tokens_used.toLocaleString()}
                {token_limit_exceeded && (
                  <span style={{ color: 'var(--caution)', marginLeft: '6px' }}>
                    (limit reached)
                  </span>
                )}
              </span>
            )}
          </div>
        </div>
      )}

      {/* AI accuracy disclaimer */}
      {isComplete && content && (
        <div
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
          {/* Same marketing-route treatment as the truncation CTA above, and
              found beside it: this link renders on EVERY completed result, so
              on the app host it was the more frequently broken of the two.
              The sentence stands on its own when the link is omitted. */}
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
