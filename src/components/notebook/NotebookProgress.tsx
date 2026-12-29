'use client';

/**
 * Phase 2a Q4: the progress of a `/api/query-notebook` run. The route's phase events (A, B, C, D, complete) become the
 * rows of the shared progress control (`components/shared/RunProgress.tsx`), which draws them, the heading, the elapsed
 * time and the latest detail line, so a reader sees the slowest phase move instead of "Finding the data" for a minute.
 *
 * LAYOUT-WEB W3 P1 (design §4.3): when the wrapper hands in the run's steps (`steps`, the answer view's steps part), they
 * replace the fixed row for Phase A, a step per Phase A iteration so far, and the latest message sits beneath them. The
 * four rows remain for a run that has recorded no step yet. UX pass row 22: under the steps, the later phases (B, C, D)
 * keep their rows, with the same marks and the active phase's counter; the steps part carries no closing rows while the
 * run is under way.
 */
import type { ReactNode } from 'react';
import RunProgress, { type ProgressRow } from '@/components/shared/RunProgress';
import { PHASE_WORDS } from '@/lib/answer-view/steps';

export type NotebookPhase = 'A' | 'B' | 'C' | 'D' | 'complete';

const PHASE_ORDER: NotebookPhase[] = ['A', 'B', 'C', 'D'];

/** The phases listed under the steps once Phase A has steps of its own (UX pass row 22). */
const LATER_PHASES: NotebookPhase[] = ['B', 'C', 'D'];

interface NotebookProgressProps {
  /** The most recent phase the server has reported. `null` before any event. */
  phase: NotebookPhase | null;
  /** Timestamps (ms since epoch). The control owns its own 1Hz clock and recomputes elapsed values, so callers stay pure. */
  startedAt: number | null;
  phaseStartedAt: number | null;
  completedAt: number | null;
  /** Optional latest detail message, e.g. Phase A's iteration message. */
  detail?: string | null;
  /** The run's steps so far, rendered in place of the four fixed rows. */
  steps?: ReactNode;
}

function statusFor(target: NotebookPhase, current: NotebookPhase | null): ProgressRow['status'] {
  if (current === null) return 'pending';
  if (current === 'complete') return 'done';
  const ti = PHASE_ORDER.indexOf(target);
  const ci = PHASE_ORDER.indexOf(current);
  if (ci > ti) return 'done';
  if (ci === ti) return 'active';
  return 'pending';
}

export default function NotebookProgress({ phase, startedAt, phaseStartedAt, completedAt, detail, steps }: NotebookProgressProps) {
  const active = phase !== null && phase !== 'complete' && completedAt === null;
  return (
    <RunProgress
      card
      heading="h3"
      startedAt={startedAt}
      completedAt={completedAt}
      intro="This site finds the data, writes the steps as a notebook, runs them in a sandbox, and checks the result. It usually takes 30 to 90 seconds."
      steps={steps}
      detail={active ? detail : null}
      // The rows' words: the one table the closing rows also read (UX pass row 21).
      rows={(steps !== undefined ? LATER_PHASES : PHASE_ORDER).map((p) => ({ key: p, label: PHASE_WORDS[p], status: statusFor(p, phase), startedAt: phaseStartedAt }))}
    />
  );
}
