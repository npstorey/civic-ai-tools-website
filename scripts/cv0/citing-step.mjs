/**
 * CV0 part 2's citing step: the run's present step, under the plan file's `toolName`, in one of two ways of naming a
 * row (schema `cv0-plan/1`, "What the harness fixes").
 *
 * THE STEP IS THE LOOP'S PRESENT STEP. A tool named `<citing name>__present_result` is admitted by the loop's guard
 * (`src/lib/model-loop/run-tool-loop.ts`, `assertPresentAnswered`), so the loop answers a call to it here, over the
 * calls before it, never through the transport, and numbers every answer the AI receives with its call's position.
 * The step does not read the loop's copy of a result: under by-number that copy carries the row numbers the transport
 * added. It reads the whole result the source returned, kept by the harness (`whole-results.mjs`), by call position.
 *
 * THE TOOL'S PARAMETERS, every property required, `additionalProperties: false`:
 *   by-value:  { citations: [ { call: integer >= 1, column: string, where: { column: string, value: string|number|boolean|null } } ] }
 *   by-number: { citations: [ { call: integer >= 1, row: integer >= 1, column: string } ] }
 * Every description in it is the plan file's text; nothing model-facing is written here.
 *
 * READING A LOCATION, in this order; the first that applies is the location's refusal:
 *   - an argument set that did not parse, or that does not fit the parameters: `malformed` (a citation list that is
 *     not an array, or is empty, is one malformed line; within a list, each citation that does not fit is one);
 *   - `call` that is not an earlier call's position: `no-such-call`;
 *   - a call named `load_source`, `find_source`, `present_result` or `toolName`: `site-step`;
 *   - a call that failed: `failed-call`;
 *   - a whole result that is not rows (a JSON array of objects, or an object whose `data` is one): `not-rows`;
 *   - `column`, or by-value `where.column`, not a key of the rows: `no-such-column`;
 *   - by-number: `row` past the whole result's rows: `no-such-row`;
 *   - by-value: no row whose `where.column` cell equals `where.value` by `String(cell) === String(value)`: `no-match`;
 *     more than one: `several-matches`.
 * A row that lacks the cited column's key, while another row carries it, is read as `null`: a source may leave a null
 * value's key out of a row.
 *
 * NUMBERS. Each accepted location gets the next number from 1 across the run; a location identical to an earlier
 * accepted one (the same call, row and column) gets that number again. A refused location gets none.
 *
 * THE ANSWER is one line per location, in the call's order: the plan's `accepted` text, or the refusal kind's text,
 * with its placeholders filled. A placeholder with nothing to fill it in that line is filled with the empty string.
 * `{value}` and `{whereValue}` are JSON text; `{columns}` is the named call's columns joined by ", ".
 *
 * THE RECORD (`record()`): each accepted location `{ n, call, row, column, valueAsReturned }`, `row` the settled
 * position from 1, a repeated location included with its reused number; each refused location `{ reason, location }`,
 * `location` as the AI sent it (`null` for an argument set that did not parse).
 */
import { columnsOfRows, rowsOfResult } from '../../src/lib/output-format/plain-map.ts';

/** The site's own steps, by name, which return no rows. */
const SITE_STEP_NAMES = ['load_source', 'find_source', 'present_result'];

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isPosition = (value) => Number.isInteger(value) && value >= 1;
const isCellValue = (value) => value === null || ['string', 'boolean'].includes(typeof value) || (typeof value === 'number' && Number.isFinite(value));
const hasExactly = (value, keys) => isObject(value) && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

/** The citing tool for one way, every description from the plan file's texts. */
export function citingTool(part2, way) {
  const texts = part2.texts[way];
  const call = { type: 'integer', minimum: 1, description: texts.callDescription };
  const column = { type: 'string', description: texts.columnDescription };
  const location =
    way === 'by-value'
      ? {
          type: 'object',
          properties: {
            call,
            column,
            where: {
              type: 'object',
              properties: {
                column: { type: 'string', description: texts.whereColumnDescription },
                value: { type: ['string', 'number', 'boolean', 'null'], description: texts.whereValueDescription },
              },
              required: ['column', 'value'],
              additionalProperties: false,
            },
          },
          required: ['call', 'column', 'where'],
          additionalProperties: false,
        }
      : {
          type: 'object',
          properties: { call, row: { type: 'integer', minimum: 1, description: texts.rowDescription }, column },
          required: ['call', 'row', 'column'],
          additionalProperties: false,
        };
  return {
    type: 'function',
    function: {
      name: part2.toolName,
      description: texts.toolDescription,
      parameters: {
        type: 'object',
        properties: { citations: { type: 'array', items: location, description: texts.citationsDescription } },
        required: ['citations'],
        additionalProperties: false,
      },
    },
  };
}

/** What the way's guidance adds to the end of a system prompt. */
export function citingGuidanceSuffix(part2, way) {
  return `\n\n${part2.texts[way].guidance}`;
}

/** A text with its placeholders filled from `values`; a placeholder `values` lacks is filled with ''. */
export function fillText(template, values) {
  return template.replace(/\{([^{}\s]*)\}/g, (whole, name) => (Object.hasOwn(values, name) ? String(values[name] ?? '') : ''));
}

/** Whether one citation fits the way's parameters. */
function fits(location, way) {
  if (way === 'by-value') {
    return (
      hasExactly(location, ['call', 'column', 'where']) &&
      isPosition(location.call) &&
      typeof location.column === 'string' &&
      hasExactly(location.where, ['column', 'value']) &&
      typeof location.where.column === 'string' &&
      isCellValue(location.where.value)
    );
  }
  return hasExactly(location, ['call', 'row', 'column']) && isPosition(location.call) && isPosition(location.row) && typeof location.column === 'string';
}

/**
 * A new citing step for one run. `wholeResult(position)` returns the whole result the source returned for the call at
 * that position (from 1), or `undefined`.
 */
export function createCitingStep({ part2, way, wholeResult }) {
  const answers = part2.texts.answers;
  const accepted = [];
  const refused = [];
  const numbers = new Map();
  let next = 1;

  /** Read one fitting location against the calls before the step. */
  function read(location, calls) {
    const fill = { call: location.call, column: location.column, ...(way === 'by-number' ? { row: location.row } : {}) };
    if (way === 'by-value') Object.assign(fill, { whereColumn: location.where.column, whereValue: JSON.stringify(location.where.value) });
    if (location.call > calls.length) return { reason: 'no-such-call', fill };
    const call = calls[location.call - 1];
    if ([...SITE_STEP_NAMES, part2.toolName].includes(call.name) || SITE_STEP_NAMES.includes(call.operationType ?? '')) return { reason: 'site-step', fill };
    if (call.failed) return { reason: 'failed-call', fill };
    const whole = wholeResult(location.call);
    const rows = typeof whole === 'string' ? rowsOfResult(whole) : undefined;
    if (!rows) return { reason: 'not-rows', fill };
    const columns = columnsOfRows(rows);
    fill.columns = columns.join(', ');
    if (!columns.includes(location.column)) return { reason: 'no-such-column', fill };
    let row;
    if (way === 'by-value') {
      if (!columns.includes(location.where.column)) return { reason: 'no-such-column', fill };
      const wanted = String(location.where.value);
      const matches = [];
      rows.forEach((candidate, index) => {
        if (Object.hasOwn(candidate, location.where.column) && String(candidate[location.where.column]) === wanted) matches.push(index + 1);
      });
      fill.matches = matches.length;
      if (matches.length === 0) return { reason: 'no-match', fill };
      if (matches.length > 1) return { reason: 'several-matches', fill };
      row = matches[0];
      fill.row = row;
    } else {
      if (location.row > rows.length) return { reason: 'no-such-row', fill };
      row = location.row;
    }
    const cells = rows[row - 1];
    const valueAsReturned = Object.hasOwn(cells, location.column) ? cells[location.column] : null;
    return { row, valueAsReturned, fill };
  }

  function refuse(reason, location, fill = {}) {
    refused.push({ reason, location });
    return fillText(answers.refused[reason], fill);
  }

  function accept(location, outcome) {
    const key = JSON.stringify([location.call, outcome.row, location.column]);
    let n = numbers.get(key);
    if (n === undefined) {
      n = next++;
      numbers.set(key, n);
    }
    accepted.push({ n, call: location.call, row: outcome.row, column: location.column, valueAsReturned: outcome.valueAsReturned });
    return fillText(answers.accepted, { ...outcome.fill, n, value: JSON.stringify(outcome.valueAsReturned) });
  }

  return {
    toolName: part2.toolName,
    way,
    tool: citingTool(part2, way),
    guidanceSuffix: citingGuidanceSuffix(part2, way),
    present(args, context) {
      const citations = isObject(args) && Object.keys(args).length === 1 ? args.citations : undefined;
      if (!Array.isArray(citations) || citations.length === 0) {
        return { outcome: 'refused', text: refuse('malformed', args ?? null) };
      }
      let anyAccepted = false;
      const lines = citations.map((location) => {
        if (!fits(location, way)) return refuse('malformed', location, isObject(location) ? { call: location.call, column: location.column } : {});
        const outcome = read(location, context.calls);
        if (outcome.reason) return refuse(outcome.reason, location, outcome.fill);
        anyAccepted = true;
        return accept(location, outcome);
      });
      return { outcome: anyAccepted ? 'accepted' : 'refused', text: lines.join('\n') };
    },
    record() {
      return { accepted: accepted.map((c) => ({ ...c })), refused: refused.map((r) => ({ ...r })) };
    },
  };
}

/**
 * The routing a part-2 row runs under: the routing itself, with the citing tool after every other tool and the way's
 * guidance at the end of the system prompt, on the first request and on every answer that replaces them (a load's, a
 * search's). The step is the run's present step.
 */
export function withCitingStep(routing, step) {
  const withGuidance = (prompt) => `${prompt}${step.guidanceSuffix}`;
  const withTool = (tools) => [...tools, step.tool];
  const offered = (answer) => ({
    ...answer,
    ...(answer.systemPrompt !== undefined ? { systemPrompt: withGuidance(answer.systemPrompt) } : {}),
    ...(answer.tools !== undefined ? { tools: withTool(answer.tools) } : {}),
  });
  const inner = routing.searchStep;
  return {
    get directory() {
      return routing.directory;
    },
    firstSystemPrompt: withGuidance(routing.firstSystemPrompt),
    firstTools: withTool(routing.firstTools),
    loadStep: {
      toolName: routing.loadStep.toolName,
      async load(alias, context) {
        return offered(await routing.loadStep.load(alias, context));
      },
    },
    searchStep: inner
      ? {
          toolName: inner.toolName,
          async search(query, context) {
            return offered(await inner.search(query, context));
          },
        }
      : undefined,
    presentStep: step,
    executeToolCall: (name, args) => routing.executeToolCall(name, args),
    resolveToolSource: (name) => routing.resolveToolSource(name),
    dispatchTarget: (name) => routing.dispatchTarget(name),
    loaded: () => routing.loaded(),
    systemPrompt: () => withGuidance(routing.systemPrompt()),
    tools: () => withTool(routing.tools()),
    assertedDate: routing.assertedDate,
    sourcesOffered: routing.sourcesOffered,
    components: () => routing.components(),
    record: () => routing.record(),
  };
}
