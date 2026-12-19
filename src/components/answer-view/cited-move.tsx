'use client';

/**
 * The move from a cited value to its call in the steps (CV3b, Sprint CV-1, website #837; B1's move and B2).
 *
 * The detail a mark or a list entry opens carries "Show …" (D7.round.b, D7.call, D7.unplaced). Choosing it sets the
 * target here: the call's position and the name the detail gave it (`CallRef`). Every step list in the view reads the
 * target from this context and marks the one row that is the call, opening what holds it:
 *   - the record page's steps (one step per call) and a Sandbox session's step view (a step per round, then the calls
 *     whose step the run did not record): `StepsPartView`;
 *   - the live answer's steps: `ProgressLog`, a running step's card opened, or, once the run is finished, the steps
 *     grouped by round with the call's card shown (`CompletedSummary`).
 * After the render that marks it, the row is scrolled into view and focused, and any closed `<details>` around it is
 * opened, so a layout that holds the steps inside a closed disclosure opens it.
 *
 * MOUNTED ONLY FOR AN ANSWER WITH CITED VALUES AND STEPS (`AnswerView`). Outside the provider `useCitedMove` reads
 * null and every step list renders as it did before, byte for byte (B7).
 */
import { createContext, useContext, useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react';
import type { CallRef } from '@/lib/cited-values/reader';

export interface CitedMoveTarget {
  /** The call's position in the run's or the record's calls, from 1. */
  call: number;
  ref: CallRef;
  /** Bumped on every move, so choosing the same call again moves again. */
  seq: number;
}

export interface CitedMove {
  /** This view's own id: the marked row carries it, so two views on one page never mark each other's rows. */
  uid: string;
  target: CitedMoveTarget | null;
  moveTo: (call: number, ref: CallRef) => void;
}

const CitedMoveContext = createContext<CitedMove | null>(null);

/** The move, or null outside an answer with cited values (every step list then renders as before). */
export function useCitedMove(): CitedMove | null {
  return useContext(CitedMoveContext);
}

export function CitedMoveProvider({ children }: { children: ReactNode }) {
  const uid = useId();
  const [target, setTarget] = useState<CitedMoveTarget | null>(null);
  const moveTo = (call: number, ref: CallRef) => setTarget((t) => ({ call, ref, seq: (t?.seq ?? 0) + 1 }));
  useEffect(() => {
    if (target === null || typeof document === 'undefined' || typeof document.querySelector !== 'function') return;
    // React's ids hold no quote, so the id stands in a quoted attribute selector as it is.
    const row = document.querySelector<HTMLElement>(`[data-cited-target="${uid}"]`);
    if (row === null) return;
    for (let p = row.parentElement; p !== null; p = p.parentElement) {
      if (p instanceof HTMLDetailsElement && !p.open) p.open = true;
    }
    row.scrollIntoView({ block: 'center' });
    row.focus({ preventScroll: true });
  }, [target, uid]);
  return <CitedMoveContext.Provider value={{ uid, target, moveTo }}>{children}</CitedMoveContext.Provider>;
}

/** The step view's row `callIndex` of step `stepIndex` (both from 0) is the target. */
export function isStepRowTarget(target: CitedMoveTarget | null | undefined, stepIndex: number, callIndex: number): boolean {
  if (!target) return false;
  const ref = target.ref;
  if (ref.kind === 'step') return stepIndex === ref.call - 1 && callIndex === 0;
  if (ref.kind === 'round') return stepIndex === ref.round - 1 && callIndex === ref.place - 1;
  return false;
}

/** The step view's call `index` (from 0) in the list after the steps is the target. */
export function isUnplacedRowTarget(target: CitedMoveTarget | null | undefined, index: number): boolean {
  return !!target && target.ref.kind === 'unplaced' && target.ref.index === index;
}

const MARKED_STYLE: CSSProperties = {
  outline: '2px solid var(--accent)', outlineOffset: '2px', borderRadius: '2px', backgroundColor: 'rgba(var(--accent-rgb), 0.08)',
};

/** What a marked row carries: this view's id, focusability for the move, and the mark's outline. */
export function markedRowProps(move: CitedMove): { 'data-cited-target': string; tabIndex: number; style: CSSProperties } {
  return { 'data-cited-target': move.uid, tabIndex: -1, style: MARKED_STYLE };
}
