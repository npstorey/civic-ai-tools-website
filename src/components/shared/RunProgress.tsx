'use client';

/**
 * The progress control of a run, one for both session types (npstorey/civic-ai-tools#399).
 *
 * The heading and the elapsed time show while the surface hands over a start time, then the run's steps so far (the
 * surface's own rendering of them). The rest is a session type's own: Standard waits on "Connecting..." until the first
 * event; Sandbox states what the run does, the latest detail line, and a row for each phase
 * (`components/notebook/NotebookProgress.tsx`), on a card.
 *
 * A mount that hands over no start time gets the steps alone, as `/explore` does: its page shows the time itself.
 */

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';

export interface ProgressRow {
  key: string;
  label: string;
  status: 'pending' | 'active' | 'done';
  /** When the active row began, for its own counter. */
  startedAt?: number | null;
}

interface RunProgressProps {
  /** When the run was sent (ms since epoch); null or absent, no heading and no elapsed time. */
  startedAt?: number | null;
  /** When it ended: the time stands still from then. */
  completedAt?: number | null;
  /** The heading's level, under the heading of the place the control is in. */
  heading: 'h3' | 'h4';
  /** One sentence on what the run does. */
  intro?: ReactNode;
  /** Nothing has arrived yet. */
  connecting?: boolean;
  /** The run's steps so far. */
  steps?: ReactNode;
  /** The latest detail line: under the steps, or under the active row where there are none. */
  detail?: string | null;
  /** The run's phases, each a row. */
  rows?: ProgressRow[];
  /** On a card of its own, with its changes announced. */
  card?: boolean;
}

const ROW_LIST: CSSProperties = { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '10px' };
const DETAIL: CSSProperties = { fontSize: '12px', color: 'var(--text-muted)', fontStyle: 'italic', wordBreak: 'break-word' };
const COUNTER: CSSProperties = { color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' };

export function formatElapsed(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * State-driven 1Hz clock. The lazy `useState` initializer captures the mount time; the interval inside `useEffect` ticks
 * while the run is under way. Once it ended, `frozenAt` short-circuits the return value, so `Date.now()` is never called
 * at render time (the `react-hooks/purity` lint).
 */
function useNow(active: boolean, frozenAt: number | null): number {
  const [now, setNow] = useState<number>(() => Date.now());
  useEffect(() => {
    if (!active || frozenAt !== null) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active, frozenAt]);
  return frozenAt ?? now;
}

function StatusGlyph({ status }: { status: ProgressRow['status'] }) {
  if (status === 'done') {
    return (
      <span aria-hidden style={{
        width: '16px', height: '16px', display: 'inline-flex',
        alignItems: 'center', justifyContent: 'center',
        borderRadius: '50%', background: 'var(--success)', color: 'var(--white)',
        fontSize: '11px', fontWeight: 700,
      }}>✓</span>
    );
  }
  if (status === 'active') {
    return (
      <span
        aria-hidden
        style={{
          width: '16px', height: '16px', display: 'inline-block',
          border: '2px solid var(--accent)',
          borderTopColor: 'transparent', borderRadius: '50%',
          animation: 'spin 1s linear infinite',
        }}
      />
    );
  }
  return (
    <span aria-hidden style={{
      width: '16px', height: '16px', display: 'inline-block',
      borderRadius: '50%', border: '2px solid var(--border-field)',
    }} />
  );
}

export default function RunProgress({
  startedAt = null, completedAt = null, heading: Heading, intro, connecting = false, steps, detail, rows, card = false,
}: RunProgressProps) {
  const now = useNow(startedAt !== null, completedAt);
  const hasSteps = steps !== undefined && steps !== null;

  // One phase's row: its mark, its words, the active phase's counter, and, where there are no steps, the latest detail
  // line under the active row (under the steps it sits beneath them instead).
  const rowItem = (row: ProgressRow) => {
    const isActive = row.status === 'active';
    return (
      <li key={row.key} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <span style={{
          display: 'inline-flex', alignItems: 'center', gap: '10px', fontSize: '14px',
          color: isActive ? 'var(--text-primary)' : row.status === 'done' ? 'var(--text-secondary)' : 'var(--text-muted)',
          fontWeight: isActive ? 500 : 400,
        }}>
          <StatusGlyph status={row.status} />
          <span>{row.label}</span>
          {isActive && (
            <span style={{ ...COUNTER, marginLeft: 'auto', fontSize: '12px' }}>
              {formatElapsed(row.startedAt ? now - row.startedAt : 0)}
            </span>
          )}
        </span>
        {!hasSteps && isActive && detail && <span style={{ ...DETAIL, paddingLeft: '26px' }}>{detail}</span>}
      </li>
    );
  };

  return (
    <div
      data-control="progress"
      aria-live={card ? 'polite' : undefined}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        ...(card ? {
          maxWidth: '600px',
          margin: '0 auto',
          border: '1px solid var(--border-color)',
          borderRadius: '8px',
          padding: '20px 24px',
          background: 'var(--white)',
        } : {}),
      }}
    >
      {startedAt !== null && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '12px' }}>
          {/* UX pass row 20: the reader's words, the time it takes last. */}
          <Heading style={{ margin: 0, fontSize: '15px', fontWeight: 600 }}>Working on your answer</Heading>
          <span style={{ ...COUNTER, fontSize: '13px' }}>{formatElapsed(now - startedAt)}</span>
        </div>
      )}
      {intro !== undefined && <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)' }}>{intro}</p>}
      {connecting && (
        <div style={{ color: 'var(--text-muted)', fontStyle: 'italic', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px' }}>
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
      {steps}
      {hasSteps && detail && <span style={DETAIL}>{detail}</span>}
      {rows !== undefined && (
        <ul data-part={hasSteps ? 'later-phases' : undefined} style={ROW_LIST}>{rows.map(rowItem)}</ul>
      )}
    </div>
  );
}
