// S7 W1 (npstorey/civic-ai-tools#371): a finished notebook answer leaves the running answer's first-step line out of its
// steps. The finished answer states that step under "Where this question went", so its steps carry the run's own rows
// only (`adaptNotebook`, `adapt-notebook.ts`).
//
// WHAT IS DRIVEN. The progress event a streaming route writes for the first step (`selectionProgressEvent`), folded into
// a step log beside one other line, handed to `notebookSteps` as the running answer hands it, and to `adaptNotebook` as
// the finished one does.
//
// WHAT MAKES IT ABLE TO FAIL. The running answer's steps carry the line (the decoy), and the other line of the same log
// is in both, so an adapter given no log at all fails as well as one that keeps the first step. Shown red by removing the
// filter in `adaptNotebook` in a local change that was reverted, not committed.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONSENT_SURFACE_STUBS, registerSurfaceHooks } from '../sources/surface-test-harness.ts';

registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS, './BpmnViewer': 'export default function BpmnViewer() { return null; }' });

type Loose = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const { selectionProgressEvent, SELECTION_STEP_PHASE } = (await import('../../lib/streaming.ts')) as unknown as Loose;
const { applyProgressEvent, CONSENT_PAUSE_PHASE } =(await import('../../lib/answer-view/steps.ts')) as unknown as Loose;
const { adaptNotebook, notebookSteps } = (await import('./adapt-notebook.ts')) as unknown as Loose;

const first = selectionProgressEvent({ listed: 12, total: 99 });
// The other line: a load that paused to ask the reader, which a finished answer keeps (R10 P1).
const other = { type: 'progress', panel: 'withMcp', phase: CONSENT_PAUSE_PHASE, message: 'The other line of the log.', pause: { key: 'fixture' } };
const log = [first, other]
  .reduce((state, event, i) => applyProgressEvent(state, event, i), { progressLog: [], progressGroups: [] }).progressLog as Loose[];
const phasesIn = (steps: unknown): string[] => [SELECTION_STEP_PHASE, CONSENT_PAUSE_PHASE].filter((phase) => JSON.stringify(steps).includes(`"${phase}"`));

const NOTEBOOK = { nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ cell_type: 'markdown', metadata: {}, source: ['# An answer\n'] }] };

test('premise: the log holds the first step and one other line, and the running answer\'s steps carry both', () => {
  assert.deepEqual(log.map((entry) => entry.phase), [SELECTION_STEP_PHASE, CONSENT_PAUSE_PHASE]);
  assert.deepEqual(phasesIn(notebookSteps([], [], undefined, null, null, log)), [SELECTION_STEP_PHASE, CONSENT_PAUSE_PHASE]);
});

test('a finished notebook answer\'s steps leave the first-step line out, and keep the log\'s other line', () => {
  const finished = adaptNotebook({
    notebook: NOTEBOOK, prompt: 'How many?', model: 'vendor/model-fixture-1', portal: null, toolCalls: [], instance: null, socrataMcpUrl: null,
    stepGroups: [], progressLog: log,
  }) as Loose;
  assert.deepEqual(phasesIn(finished.steps), [CONSENT_PAUSE_PHASE]);
  assert.ok(!JSON.stringify(finished.steps).includes(first.message));
});
