/**
 * CV0 part 2's citing step: the run's present step, under the plan file's `toolName`, in one of two ways of naming a
 * row (schema `cv0-plan/1`).
 *
 * RED STUB: the exports, answering wrong. The step is the next commit's.
 */

export function citingTool() {
  return undefined;
}

export function citingGuidanceSuffix() {
  return '';
}

export function fillText(template) {
  return template;
}

export function createCitingStep({ part2 }) {
  return {
    toolName: part2.toolName,
    present: () => ({ outcome: 'refused', text: '' }),
    record: () => ({ accepted: [], refused: [] }),
  };
}

export function withCitingStep(routing) {
  return routing;
}
