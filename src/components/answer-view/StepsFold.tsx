'use client';

/**
 * The folded steps of an `answer-view/3` layout whose `steps.openByDefault` is false (npstorey/civic-ai-tools#399): the
 * steps part as it is, inside a closed `<details>` whose one line states how many steps it holds.
 *
 * THE COUNT is the number of steps a reader sees numbered when the fold is open, read from the same fields the step list
 * numbers from (`StepsPartView`, `ProgressLog`), so the line and the list cannot disagree. `AnswerView` draws the steps
 * without a fold when there is no numbered step to count.
 *
 * IT OPENS ITSELF twice: for a move from a cited value to its step (`cited-move.tsx`), each time one is made, so a
 * reader who closed it is taken there again; and while a question about a source inside it takes an answer, so the
 * question is never behind a closed line. Answering does not close it. Everything else is the reader's own choice.
 */
import { useState, type ReactNode } from 'react';
import { mapGroupsToToolCalls } from '@/lib/answer-view/steps';
import { pauseTakesAnswer } from '@/components/answer-view/ConsentStep';
import { useCitedMove } from '@/components/answer-view/cited-move';
import { useSourceConsent } from '@/components/sources/useSourceConsent';
import type { StepsPart } from './view-model';

/** A finished run's log, which lists its calls; a running one lists its steps as they come. */
const listsCalls = (steps: Extract<StepsPart, { kind: 'progress-log' }>) => steps.isComplete === true && (steps.toolsCalled?.length ?? 0) > 0;

/** How many steps the open list numbers. `byRound`: the answer has cited values, so a finished run is numbered by round. */
export function stepCount(steps: StepsPart, byRound: boolean): number {
  if (steps.kind === 'step-view') return steps.view.steps.length;
  if (!listsCalls(steps)) return steps.groups.length;
  // The rounds that hold a call, as the open list draws them; a call no round holds has its chip there and no number.
  const rounds = mapGroupsToToolCalls(steps.groups, steps.toolsCalled ?? []).filter((round) => round.toolCalls.length > 0);
  return byRound ? rounds.length : rounds.reduce((n, round) => n + round.toolCalls.length, 0);
}

/** The questions the open list shows. */
function questionsIn(steps: StepsPart) {
  const entries = steps.kind === 'step-view'
    ? steps.consent ?? []
    : listsCalls(steps) ? [] : steps.standaloneEntries.filter((entry) => entry.phase === 'consent_pause');
  return entries.flatMap((entry) => (entry.pause !== undefined ? [{ pause: entry.pause, runMovedOn: entry.isComplete === true }] : []));
}

export default function StepsFold({ steps, count, children }: { steps: StepsPart; count: number; children: ReactNode }) {
  const seq = useCitedMove()?.target?.seq ?? 0;
  const consent = useSourceConsent({ load: false });
  const asked = questionsIn(steps).some(({ pause, runMovedOn }) => pauseTakesAnswer(consent.pauses, pause, runMovedOn));
  const [open, setOpen] = useState(asked);
  const [seen, setSeen] = useState({ seq, asked });
  if (seen.seq !== seq || seen.asked !== asked) {
    setSeen({ seq, asked });
    if (seen.seq !== seq || asked) setOpen(true);
  }
  return (
    <details data-part="steps-fold" open={open} onToggle={(event) => setOpen(event.currentTarget.open)} style={{ margin: '16px 0 8px' }}>
      <summary style={{ cursor: 'pointer', fontSize: '14px', fontWeight: 500, color: 'var(--accent)', padding: '8px 0' }}>
        {`How this was worked out: ${count} ${count === 1 ? 'step' : 'steps'}`}
      </summary>
      {children}
    </details>
  );
}
