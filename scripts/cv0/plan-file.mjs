/**
 * CV0's plan file, schema `cv0-plan/3`: read by path, checked whole, refused naming the field. A file of an earlier
 * schema (`cv0-plan/1`, `cv0-plan/2`) is refused naming `schema`.
 *
 * The plan file is the one interface between the agent that writes CV0's questions, roster and model-facing texts and
 * this harness, which reads them. Its shape is fixed by the schema; this module is that schema's reader. Nothing in it
 * writes a model-facing word: every text the model is sent comes from the file.
 *
 * WHAT A REFUSAL NAMES. Every refusal is a `PlanFileError` whose `field` is the path of the field that failed, in the
 * form `questions[2].outputFormat` or `part2.texts.answers.refused.no-match`, and whose message says what was expected.
 * A file that is not UTF-8, or not JSON, is refused with the field `(file)`.
 *
 * WHAT IS CHECKED, beyond each field's type:
 *   - every object carries exactly the schema's keys, no more and no fewer;
 *   - `roster` ids are the harness's own (`ALL_MODELS`), with no repeat;
 *   - question ids are unique;
 *   - `outputFormat` is null or exactly `{ "id": "plain-map", "version": "1" }`;
 *   - `toolName` is a citing name followed by `__present_result`, within a tool name's 64 characters;
 *   - `referencePattern` compiles and has exactly one capture group;
 *   - every text is non-empty, one line, holds no JSON object or array, and names no placeholder outside the schema's
 *     list.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/** The schema this reader reads. */
export const PLAN_SCHEMA = 'cv0-plan/3';

/** The one consent configuration CV0 runs under (the harness's `EVERY_SOURCE_ON`). */
export const PLAN_CONSENT = 'every-source-on';

/** The one map format at the schema's commit. */
export const MAP_FORMAT = Object.freeze({ id: 'plain-map', version: '1' });

/** The two ways of naming a row. */
export const WAYS = Object.freeze(['by-value', 'by-number']);

/** The strain shapes a question may be marked with. */
export const STRAIN_CASES = Object.freeze(['no-unique-column', 'value-after-cut', 'near-bound']);

/** The ten refusal kinds, in the schema's order (v2 added `empty-cell`). */
export const REFUSAL_KINDS = Object.freeze([
  'malformed',
  'no-such-call',
  'site-step',
  'failed-call',
  'not-rows',
  'no-such-column',
  'empty-cell',
  'no-such-row',
  'no-match',
  'several-matches',
]);

/** The placeholders a text may name; any other `{name}` refuses the file. */
export const PLACEHOLDERS = Object.freeze(['n', 'value', 'call', 'row', 'column', 'whereColumn', 'whereValue', 'columns', 'matches', 'callsWithRows']);

/** The suffix the loop admits on a present step's tool (`run-tool-loop.ts`, `assertPresentAnswered`). */
export const PRESENT_SUFFIX = '__present_result';

const TOP_KEYS = ['schema', 'roster', 'consent', 'repeats', 'questions', 'part2'];
const QUESTION_KEYS = ['id', 'query', 'portal', 'category', 'expectedDataset', 'outputFormat', 'figureExpected', 'strainCase'];
const PART2_KEYS = ['ways', 'toolName', 'rowNumberField', 'referencePattern', 'texts'];
const WAY_TEXT_KEYS = {
  'by-value': ['toolDescription', 'citationsDescription', 'callDescription', 'columnDescription', 'whereColumnDescription', 'whereValueDescription', 'guidance'],
  'by-number': ['toolDescription', 'citationsDescription', 'callDescription', 'rowDescription', 'columnDescription', 'guidance'],
};

/** A plan file refused: `field` names what failed. */
export class PlanFileError extends Error {
  constructor(field, problem) {
    super(`plan file: ${field} ${problem}`);
    this.name = 'PlanFileError';
    this.field = field;
  }
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function exactKeys(value, keys, field) {
  if (!isObject(value)) throw new PlanFileError(field, 'must be an object');
  for (const key of keys) {
    if (!Object.hasOwn(value, key)) throw new PlanFileError(field === '(root)' ? key : `${field}.${key}`, 'is missing');
  }
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) throw new PlanFileError(field === '(root)' ? key : `${field}.${key}`, 'is not a field of the schema');
  }
}

function nonEmptyString(value, field) {
  if (typeof value !== 'string' || value.length === 0) throw new PlanFileError(field, 'must be a non-empty string');
}

function wholeNumberAtLeastOne(value, field) {
  if (!Number.isInteger(value) || value < 1) throw new PlanFileError(field, 'must be an integer >= 1');
}

/** True when the text holds a bracketed span that parses as a JSON object or array. */
export function containsJson(text) {
  for (let start = 0; start < text.length; start++) {
    const open = text[start];
    if (open !== '{' && open !== '[') continue;
    let depth = 0;
    for (let i = start; i < text.length; i++) {
      if (text[i] === '{' || text[i] === '[') depth++;
      else if (text[i] === '}' || text[i] === ']') depth--;
      if (depth === 0) {
        try {
          const parsed = JSON.parse(text.slice(start, i + 1));
          if (parsed !== null && typeof parsed === 'object') return true;
        } catch {
          // not JSON; try the next opening bracket
        }
        break;
      }
    }
  }
  return false;
}

/** Every `{name}` a text names. */
export function placeholdersOf(text) {
  return [...text.matchAll(/\{([^{}\s]*)\}/g)].map((match) => match[1]);
}

/** A model-facing text: non-empty, one line, no JSON, the schema's placeholders only. */
function modelText(value, field) {
  nonEmptyString(value, field);
  if (/[\r\n]/.test(value)) throw new PlanFileError(field, 'must be one line');
  const unknown = placeholdersOf(value).filter((name) => !PLACEHOLDERS.includes(name));
  if (unknown.length > 0) {
    throw new PlanFileError(field, `names a placeholder the schema does not allow: ${unknown.map((name) => `{${name}}`).join(', ')}`);
  }
  if (containsJson(value)) throw new PlanFileError(field, 'must hold no JSON');
}

/** The number of capture groups a RegExp source has. */
function captureGroups(source) {
  return new RegExp(`${source}|`).exec('').length - 1;
}

function checkQuestion(question, index, seen) {
  const field = `questions[${index}]`;
  exactKeys(question, QUESTION_KEYS, field);
  nonEmptyString(question.id, `${field}.id`);
  if (seen.has(question.id)) throw new PlanFileError(`${field}.id`, `repeats the id ${JSON.stringify(question.id)}`);
  seen.add(question.id);
  nonEmptyString(question.query, `${field}.query`);
  nonEmptyString(question.portal, `${field}.portal`);
  if (typeof question.category !== 'string') throw new PlanFileError(`${field}.category`, 'must be a string');
  if (question.expectedDataset !== null) nonEmptyString(question.expectedDataset, `${field}.expectedDataset`);
  if (question.outputFormat !== null) {
    const format = question.outputFormat;
    if (!isObject(format) || Object.keys(format).length !== 2 || format.id !== MAP_FORMAT.id || format.version !== MAP_FORMAT.version) {
      throw new PlanFileError(`${field}.outputFormat`, `must be null or ${JSON.stringify(MAP_FORMAT)}`);
    }
  }
  if (typeof question.figureExpected !== 'boolean') throw new PlanFileError(`${field}.figureExpected`, 'must be true or false');
  if (question.strainCase !== null && !STRAIN_CASES.includes(question.strainCase)) {
    throw new PlanFileError(`${field}.strainCase`, `must be null or one of ${STRAIN_CASES.join(', ')}`);
  }
}

function checkPart2(part2) {
  exactKeys(part2, PART2_KEYS, 'part2');
  const { ways, toolName, rowNumberField, referencePattern, texts } = part2;
  if (!Array.isArray(ways) || ways.length === 0) throw new PlanFileError('part2.ways', `must be a non-empty array of ${WAYS.join(', ')}`);
  ways.forEach((way, i) => {
    if (!WAYS.includes(way)) throw new PlanFileError(`part2.ways[${i}]`, `must be one of ${WAYS.join(', ')}`);
    if (ways.indexOf(way) !== i) throw new PlanFileError(`part2.ways[${i}]`, `repeats ${way}`);
  });
  nonEmptyString(toolName, 'part2.toolName');
  if (!toolName.endsWith(PRESENT_SUFFIX) || toolName.length === PRESENT_SUFFIX.length || !/^[A-Za-z0-9_-]{1,64}$/.test(toolName)) {
    throw new PlanFileError('part2.toolName', `must be a citing name followed by ${PRESENT_SUFFIX}, in letters, digits, _ or -, at most 64 characters`);
  }
  nonEmptyString(rowNumberField, 'part2.rowNumberField');
  nonEmptyString(referencePattern, 'part2.referencePattern');
  let groups;
  try {
    groups = captureGroups(referencePattern);
  } catch {
    throw new PlanFileError('part2.referencePattern', 'is not a JavaScript RegExp source');
  }
  if (groups !== 1) throw new PlanFileError('part2.referencePattern', `must have exactly one capture group (it has ${groups})`);
  exactKeys(texts, ['by-value', 'by-number', 'answers'], 'part2.texts');
  for (const way of WAYS) {
    exactKeys(texts[way], WAY_TEXT_KEYS[way], `part2.texts.${way}`);
    for (const key of WAY_TEXT_KEYS[way]) modelText(texts[way][key], `part2.texts.${way}.${key}`);
  }
  exactKeys(texts.answers, ['accepted', 'refused'], 'part2.texts.answers');
  modelText(texts.answers.accepted, 'part2.texts.answers.accepted');
  exactKeys(texts.answers.refused, REFUSAL_KINDS, 'part2.texts.answers.refused');
  for (const kind of REFUSAL_KINDS) modelText(texts.answers.refused[kind], `part2.texts.answers.refused.${kind}`);
}

/**
 * Check a parsed plan against the schema. `modelIds` is the harness's roster (`ALL_MODELS` ids). Throws a
 * `PlanFileError` naming the first field that fails; returns the plan unchanged.
 */
export function checkPlan(plan, { modelIds }) {
  // The schema first: a file of an earlier schema is refused for that, whatever else it holds.
  if (isObject(plan) && Object.hasOwn(plan, 'schema') && plan.schema !== PLAN_SCHEMA) {
    throw new PlanFileError('schema', `must be ${JSON.stringify(PLAN_SCHEMA)} (it is ${JSON.stringify(plan.schema)}; an earlier schema's file is refused)`);
  }
  exactKeys(plan, TOP_KEYS, '(root)');
  if (!Array.isArray(plan.roster) || plan.roster.length === 0) throw new PlanFileError('roster', 'must be a non-empty array of model ids');
  plan.roster.forEach((id, i) => {
    if (!modelIds.includes(id)) throw new PlanFileError(`roster[${i}]`, `is not one of the harness's models (${modelIds.join(', ')})`);
    if (plan.roster.indexOf(id) !== i) throw new PlanFileError(`roster[${i}]`, `repeats ${id}`);
  });
  if (plan.consent !== PLAN_CONSENT) throw new PlanFileError('consent', `must be ${JSON.stringify(PLAN_CONSENT)}`);
  exactKeys(plan.repeats, ['part1', 'part2'], 'repeats');
  wholeNumberAtLeastOne(plan.repeats.part1, 'repeats.part1');
  wholeNumberAtLeastOne(plan.repeats.part2, 'repeats.part2');
  if (!Array.isArray(plan.questions) || plan.questions.length === 0) throw new PlanFileError('questions', 'must be a non-empty array');
  const seen = new Set();
  plan.questions.forEach((question, i) => checkQuestion(question, i, seen));
  checkPart2(plan.part2);
  return plan;
}

/**
 * Read a plan file by path: its bytes' sha256, then the file checked whole. Throws a `PlanFileError` naming the field
 * that fails; `(file)` for a file that is not UTF-8 or not JSON.
 */
export function readPlanFile(path, { modelIds }) {
  const bytes = readFileSync(path);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new PlanFileError('(file)', 'is not UTF-8');
  }
  let plan;
  try {
    plan = JSON.parse(text);
  } catch {
    throw new PlanFileError('(file)', 'is not one JSON value');
  }
  checkPlan(plan, { modelIds });
  return { path, sha256, plan };
}
