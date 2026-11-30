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
 * THE ORDER: repeat by repeat; within one, question by question; within a question, way by way (part 2); every model
 * on one before the next. A cap stop starts no row after it.
 *
 * Every row of either part keeps each whole result its transport returned (`createWholeResultKeeper`).
 */
import { createPresentStep } from '../../src/lib/output-format/present-step.ts';
import { createCitingStep, withCitingStep } from './citing-step.mjs';
import { createWholeResultKeeper, numberRows, wholeResultsOf } from './whole-results.mjs';

/** Why a part-2 row is not run for a map question. */
export const MAP_QUESTION_NOT_RUN = 'a question with a map format runs in part 1 only';

const CONSENT_LABEL = 'every-source-on';

/** The rows of one part: `{ models, queries, rows, notRun }`. `models` is the harness's, in the roster's order. */
export function cv0Rows(plan, part, allModels, consent) {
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
    return { models, queries: plan.questions, rows, notRun: [] };
  }
  const runnable = plan.questions.filter((q) => q.outputFormat === null);
  const notRun = plan.questions.filter((q) => q.outputFormat !== null).map((q) => ({ queryId: q.id, reason: MAP_QUESTION_NOT_RUN }));
  for (let repeat = 1; repeat <= plan.repeats.part2; repeat++) {
    for (const question of runnable) {
      for (const way of plan.part2.ways) for (const model of models) rows.push(spec(model, question, repeat, way));
    }
  }
  return { models, queries: runnable, rows, notRun };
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
      recordOf(result) {
        return {
          part: 1,
          outputFormat: question.outputFormat,
          ...(step ? { presentation: step.presentation() } : {}),
          wholeResults: wholeResultsOf(result.toolCalls, keeper),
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
    recordOf(result) {
      return {
        part: 2,
        way: spec.way,
        citing: { toolName: step.toolName, ...step.record() },
        rowNumberCollisions: collisions.map((c) => ({ ...c })),
        wholeResults: wholeResultsOf(result.toolCalls, keeper),
      };
    },
  };
}
