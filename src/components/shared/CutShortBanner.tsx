'use client';

/**
 * The cut-short control of a run, one for both session types (npstorey/civic-ai-tools#399): the banner under an answer
 * that stopped at the token limit, and the notice on an answer that reads as unfinished. Standard's stream says when an
 * answer was cut short; Sandbox's does not, so a Sandbox answer shows the banner only if it is ever told so.
 */

import { useHostLinks } from '@/components/HostLinksProvider';

const LINK = { color: 'var(--caution-text)', textDecoration: 'underline', textUnderlineOffset: '2px' } as const;

export default function CutShortBanner({ onContinue }: { onContinue?: () => void }) {
  const { marketingOrigin } = useHostLinks();
  return (
    <div
      data-control="cut-short"
      style={{
        flexShrink: 0,
        borderTop: '1px solid var(--caution-mark)',
        padding: '12px 24px',
        backgroundColor: 'rgba(var(--caution-rgb), 0.08)',
      }}
    >
      <div style={{ fontSize: '13px', color: 'var(--caution-text)', marginBottom: '8px' }}>
        This response was cut short due to token limits.
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
        {onContinue && (
          <button
            onClick={onContinue}
            style={{
              background: 'none',
              border: '1px solid var(--caution-mark)',
              borderRadius: '4px',
              padding: '5px 12px',
              fontSize: '12px',
              fontWeight: 500,
              color: 'var(--caution-text)',
              cursor: 'pointer',
              transition: 'background-color 0.15s',
            }}
            onMouseOver={(e) => { e.currentTarget.style.backgroundColor = 'rgba(var(--caution-rgb), 0.12)'; }}
            onMouseOut={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
          >
            Continue this analysis
          </button>
        )}
        {/* Marketing route (P4d): the app host withholds the marketing pages, so the CTA carries the marketing origin when
            one is configured, stays exactly relative when nothing is, and is omitted on an app-only instance, which has no
            marketing site and where the link could only 404. UX-2-FIX P3, D13 = A (13.2): it points at /project's setup
            section. */}
        {marketingOrigin !== null && (
          <a href={`${marketingOrigin}/project#run-it-yourself`} style={{ ...LINK, fontSize: '12px' }}>
            Run it yourself
          </a>
        )}
      </div>
    </div>
  );
}

/** The heuristic notice that an answer may be incomplete. The answer view places it, directly under the answer text. */
export function IncompleteNotice() {
  const { marketingOrigin } = useHostLinks();
  return (
    <div
      style={{
        marginTop: '16px',
        padding: '10px 14px',
        backgroundColor: 'rgba(var(--caution-rgb), 0.08)',
        borderLeft: '3px solid var(--caution-mark)',
        borderRadius: '0 4px 4px 0',
        fontSize: '14px',
        color: 'var(--caution-text)',
        lineHeight: '1.5',
      }}
    >
      Analysis may be incomplete. This site has token and tool-call limits that can cut short complex queries.
      {/* UX-2-FIX P3, D13 = A (13.1): the pointer to /project's setup section, through the host links like the banner's
          above; an instance that serves no marketing pages renders no third sentence. A new tab: the answer stays on this
          page. */}
      {marketingOrigin !== null && (
        <>
          {' '}To work without this site&apos;s limits, see{' '}
          <a href={`${marketingOrigin}/project#run-it-yourself`} target="_blank" rel="noopener noreferrer" style={LINK}>
            Run it yourself
          </a>{' '}
          on the project page.
        </>
      )}
    </div>
  );
}
