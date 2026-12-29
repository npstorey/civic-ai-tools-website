'use client';

/**
 * The error control of a run, one for both session types (npstorey/civic-ai-tools#399): the failure's sentence, then what
 * the failure carries (a reference to report it by, and the error output behind a closed fold), then what the reader can
 * do about it.
 *
 * TWO REFUSALS STAND ALONE. The site's own daily limit (`rate_limit`) refuses the same question again until the count
 * resets, in either session type, and an ended session (`session_ended`) needs a sign-in first: neither offers Retry or
 * the switch, whatever the surface hands over.
 *
 * The exit code is not shown; the server's log line has it, under the same reference.
 */

import type { StreamErrorKind } from '@/lib/streaming';

interface RunErrorProps {
  /** The reader's sentence (`friendlyStreamError`), never a raw error's text. */
  message: string;
  kind?: StreamErrorKind | null;
  /** The id the failure's server log line carries, when the event sent one. */
  reference?: string | null;
  /** The run's own error output, when the event sent it. */
  output?: string | null;
  /** Sends the same question again. Absent while a run is under way. */
  onRetry?: () => void;
  /** Puts the question in the box for a Standard session, and sends nothing. */
  onSwitchToStandard?: () => void;
  /** The space under the block, where what follows leaves none. */
  spaceBelow?: string;
}

const SMALL = { fontSize: '13px', color: 'var(--text-secondary)' } as const;
const BUTTON = { fontSize: '13px', padding: '6px 14px' } as const;

export default function RunError({ message, kind, reference, output, onRetry, onSwitchToStandard, spaceBelow = '0' }: RunErrorProps) {
  const standsAlone = kind === 'rate_limit' || kind === 'session_ended';
  return (
    <div
      role="alert"
      data-control="error"
      style={{
        border: '1px solid var(--error)',
        background: 'var(--white)',
        borderRadius: '4px',
        padding: '14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        // #790 item 10: the block takes its container's width, up to 600 px, rather than its content's: a line of error
        // output longer than a narrow screen scrolls inside the <pre> below instead of widening the block and the page.
        width: '100%',
        boxSizing: 'border-box',
        maxWidth: '600px',
        margin: `0 auto ${spaceBelow}`,
      }}
    >
      <strong style={{ fontSize: '15px', lineHeight: 1.5, color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>{message}</strong>
      {reference && <span style={SMALL}>Reference {reference}. Include it if you report the problem.</span>}
      {/* #516: the notebook's own error output is the reader's detail. Sent only for a notebook's own failure, with its
          credentials removed (`notebookTracebackForReader`). */}
      {output && (
        <details>
          <summary style={{ ...SMALL, cursor: 'pointer' }}>Show the error output</summary>
          <pre
            style={{
              margin: '8px 0 0',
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
            {output}
          </pre>
        </details>
      )}
      {!standsAlone && (onRetry || onSwitchToStandard) && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          {onRetry && (
            <button type="button" onClick={onRetry} className="ui-button ui-button-secondary" style={BUTTON}>
              Retry
            </button>
          )}
          {onSwitchToStandard && (
            <button type="button" onClick={onSwitchToStandard} className="ui-button ui-button-secondary" style={BUTTON}>
              Switch to Standard
            </button>
          )}
        </div>
      )}
    </div>
  );
}
