/**
 * CV0's rows from its plan file, and what one row adds to the harness's `runRow` (`scripts/eval-models.mjs`).
 *
 * PART 1 runs every question, map questions included, on every roster model, `repeats.part1` times, every source On.
 * A question whose `outputFormat` is the map runs the site's map step (`createPresentStep`) through
 * `createInLoopRouting`, which composes the map tool and guidance into every request; a question with none runs as
 * the harness's run does.
 *
 * PART 2 runs every question with no map format, in each of the plan's ways, on every roster model, `repeats.part2`
 * times. A map question is listed as not run, with its reason. The citing step is the run's present step
 * (`citing-step.mjs`); by-number numbers the rows the transport hands the loop (`whole-results.mjs`).
 *
 * THE ORDER (schema v3): all of part 1, then part 2. Repeat by repeat; within one, question by question in the plan's
 * order; within a question, model by model in the roster's order; in part 2, each model's ways one after the other in
 * the plan's order. A model's two ways then meet the same live data as nearly as the run allows, and a cap stop, which
 * starts no row after it, loses the last questions on every model and both ways alike.
 *
 * THE SITTING (`--cv0`, `cv0Rows(plan, 'both', …)`) is part 1's rows then part 2's, one run under one cap and one start
 * time, so every row is told the same date.
 *
 * Every row of either part keeps each whole result its transport returned (`createWholeResultKeeper`), and records,
 * for each source call, what the AI was shown (`shown-record.mjs`).
 */
import { createPresentStep } from '../../src/lib/output-format/present-step.ts';
import { createCitingStep, withCitingStep } from './citing-step.mjs';
import { shownRecord } from './shown-record.mjs';
import { createWholeResultKeeper, numberRows, wholeResultsOf } from './whole-results.mjs';

/** Why a part-2 row is not run for a map question. */
export const MAP_QUESTION_NOT_RUN = 'a question with a map format runs in part 1 only';

const CONSENT_LABEL = 'every-source-on';

/**
 * The rows of one part (`part` 1 or 2), or of the sitting (`'both'`: part 1's, then part 2's): `{ models, queries,
 * rows, notRun, parts }`. `models` is the harness's, in the roster's order; `queries` every question a row asks.
 */
export function cv0Rows(plan, part, allModels, consent) {
  if (part === 'both') {
    const one = cv0Rows(plan, 1, allModels, consent);
    const two = cv0Rows(plan, 2, allModels, consent);
    return { models: one.models, queries: one.queries, rows: [...one.rows, ...two.rows], notRun: two.notRun, parts: { part1: one.rows.length, part2: two.rows.length } };
  }
  const models = plan.roster.map((id) => allModels.find((m) => m.id === id));
  const spec = (model, question, repeat, way) => ({
    key: `${model.id} ${question.id} r${repeat} ${CONSENT_LABEL}${way ? ` ${way}` : ''}`,
    modelId: model.id,
    queryId: question.id,
    repeat,
    consent,
    part,
    ...(way ? { way } : {}),
  });
  const rows = [];
  if (part === 1) {
    for (let repeat = 1; repeat <= plan.repeats.part1; repeat++) {
      for (const question of plan.questions) for (const model of models) rows.push(spec(model, question, repeat));
    }
    return { models, queries: plan.questions, rows, notRun: [], parts: { part1: rows.length, part2: 0 } };
  }
  const runnable = plan.questions.filter((q) => q.outputFormat === null);
  const notRun = plan.questions.filter((q) => q.outputFormat !== null).map((q) => ({ queryId: q.id, reason: MAP_QUESTION_NOT_RUN }));
  for (let repeat = 1; repeat <= plan.repeats.part2; repeat++) {
    for (const question of runnable) {
      for (const model of models) for (const way of plan.part2.ways) rows.push(spec(model, question, repeat, way));
    }
  }
  return { models, queries: runnable, rows, notRun, parts: { part1: 0, part2: rows.length } };
}

/**
 * What one row hands `runRow`: its transport (a stand-in in a test; the site's own in a run, when absent), the map
 * format for a map question, the citing routing for a part-2 row, the whole-result keeper, and `recordOf`, which adds
 * the row's own facts to its result after the loop.
 */
export function cv0RowOptions({ plan, spec, question, transport }) {
  const keeper = createWholeResultKeeper();
  const collisions = [];
  const base = { keeper, ...(transport ? { transport } : {}) };
  if (spec.part === 1) {
    const step = question.outputFormat ? createPresentStep() : undefined;
    return {
      ...base,
      ...(step ? { format: { outputFormat: { ...question.outputFormat }, presentStep: step } } : {}),
      recordOf(result, row) {
        return {
          part: 1,
          outputFormat: question.outputFormat,
          ...(step ? { presentation: step.presentation() } : {}),
          wholeResults: wholeResultsOf(result.toolCalls, keeper),
          shown: shownRecord(result.toolCalls, row?.sentMessages ?? null),
        };
      },
    };
  }
  const step = createCitingStep({ part2: plan.part2, way: spec.way, wholeResult: (at) => keeper.get(at) });
  const field = plan.part2.rowNumberField;
  const transform =
    spec.way === 'by-number'
      ? (text, at) => {
          const numbered = numberRows(text, field);
          if (numbered.collision) collisions.push({ call: at, field });
          return numbered.text;
        }
      : undefined;
  return {
    ...base,
    transform,
    offer: (routing) => withCitingStep(routing, step),
    recordOf(result, row) {
      return {
        part: 2,
        way: spec.way,
        citing: { toolName: step.toolName, ...step.record() },
        rowNumberCollisions: collisions.map((c) => ({ ...c })),
        wholeResults: wholeResultsOf(result.toolCalls, keeper),
        shown: shownRecord(result.toolCalls, row?.sentMessages ?? null),
      };
    },
  };
}
