/**
 * The citing step, `cite_values` (CV2a, Sprint CV-1, website #837; the tool's name 7464358204; G1-1 = A, CV1a-6 = B,
 * CV1a-13 = A, CV1a-14 = A, W4_same_cell = A; harness 0.17.0, hub ADR-0033 amendment 7).
 *
 * WHAT THE MODEL IS OFFERED, in a run with the setting on (`SITE_CITED_VALUES`, `setting.ts`): the tool
 * (`citeValuesTool`), after every other tool, and the guidance (`CITED_VALUES_GUIDANCE`), after every other section of
 * the system prompt, on every request. Every answer the model receives begins with its call's number (the loop's
 * `[call N]`), and each source result's rows carry the number this site gave them, in a field named `row`
 * (`numberRowsForModel`). With the setting off nothing here is composed and every byte is the base's.
 *
 * THE STEP'S TEXTS start from CV0's committed plan (`part2.texts.by-number` and `answers`) and change only what the name,
 * the rulings and the site's steps require (the phase report lists each).
 *
 * READING A LOCATION (`readLocation`), in this order; the first that applies is the location's refusal, a sentence and
 * no number:
 *   - a location that does not fit the parameters: `malformed`;
 *   - a `call` that is not an earlier call's position: `no-such-call`;
 *   - a call that is one of the site's own steps: `site-step`;
 *   - a call that failed: `failed-call`;
 *   - a whole result that is not rows: `not-rows`;
 *   - a whole result whose rows number zero: `no-rows` (CV-S S2F, F3), its last sentence left out when no call in the
 *     run returned a row;
 *   - a `column` the whole result's rows do not carry: `no-such-column`;
 *   - a `row` past the whole result's rows: `no-such-row`;
 *   - a `row` this site did not show the model (past the cut): `row-not-shown` (CV1a-14 = A);
 *   - a cell absent, null or empty text: `empty-cell`; a list or an object: `not-a-value`.
 * Otherwise the cell is read from the WHOLE result the source returned (`raw-json.ts`, numbers as written), never from
 * the text the model was shown, and never from the model's text.
 *
 * NUMBERS. A cell read gets the next number from 1; a cell read before gets its number again (W4_same_cell = A). These
 * are the step's numbers, the ones the model writes; the list renumbers from 1 in the reading order of each entry's
 * first place, and lists no entry with no place (CV1a-6 = B).
 */
import type { ChatCompletionTool } from 'openai/resources/chat/completions';
import type { CiteOutcome } from '@typedstandards/civic-typed-harness';
import { callNumberLine, type CiteStep, type CiteStepContext, type CiteStepResult, type ToolCallRecord } from '../model-loop/run-tool-loop.ts';
import { columnsOfRows, datasetOfCall, UNNAMED_DATA } from '../output-format/plain-map.ts';
import { isRawObject, RawNumber, rawRowsOf, stringifyRaw, type RawJson } from './raw-json.ts';
import { withRowsAt, type RowsDeclaration } from '../result-rows/rows.ts';
import { withSiteSetArgumentsWithheld } from '../result-rows/declarations.ts';
import { recordedValue, shownText, type CitedValue } from './value.ts';
import { writeAnswer } from './writer.ts';
import { CITE_VALUES_TOOL_NAME, type CitedValueEntry } from './entry.ts';

export { CITE_VALUES_TOOL_NAME, type CitedValueEntry };

/** The name of the field this site numbers each row of a source's result in, for the model. */
export const ROW_FIELD = 'row';

/** The site's own steps, which return no rows. */
const SITE_STEPS = new Set(['load_source', 'find_source', 'present_result', CITE_VALUES_TOOL_NAME]);

/** The step's texts, model-facing only (D9: the fixed-line rule applies; the PR body lists each verbatim). */
export const CITE_VALUES_TEXTS = Object.freeze({
  toolDescription:
    'Cite figures from the data your earlier tool calls returned in this run. For each figure, name the call that returned it, the row by the number this site shows in its row field, and the column that holds it. This site reads each value from the result the data source returned and gives it a citation number; it never uses a figure you type. This is this site\'s own step, not a data source.',
  citationsDescription: 'The figures to cite, one entry for each figure.',
  callDescription:
    'The call number shown at the start of the tool result that holds the figure, as in [call 3]. Use the number shown; do not count your tool calls.',
  rowDescription: 'The number shown in the row field of the row that holds the figure. Use the number shown; do not count rows.',
  columnDescription:
    'The column that holds the figure, spelled exactly as the result shows it. The row field is this site\'s numbering, not a column of the data.',
  /** Where a source's rows already carry a column named `row`, the line after the call's number names the field this
   *  site numbered them in instead. `{field}` is that field. */
  rowFieldNote: 'This site numbered the rows of this result in a field named {field}, which is not a column of the data.',
  guidance: [
    '',
    '',
    '## Citing figures',
    '',
    `This site can show a reader which figures in your answer came straight from the data, so it offers one step of its own, ${CITE_VALUES_TOOL_NAME}. ` +
      `Every result of a tool call this site ran begins with its call number in this run, for example ${callNumberLine(3).trim()}, and this site has numbered the rows of each result in a field named ${ROW_FIELD}, which is not a column of the data ` +
      '(where a result already has a column of that name, the line after its call number names the field this site used instead). ' +
      `When your answer will report figures that are each the value of one cell in the rows a tool call returned, call ${CITE_VALUES_TOOL_NAME} before you write the answer, with one entry for each such figure: the call number shown at the start of that result, the number shown in that row's row field, and the column that holds the figure. ` +
      'Use the numbers shown; do not count your tool calls, since this site\'s own steps are numbered too, and do not count rows. ' +
      'This site\'s reply gives each figure it could read a citation number. ' +
      'Then, in your answer, write the reference [cite:1] for citation 1, [cite:2] for citation 2 and so on, in the place where each figure belongs and instead of typing its digits: this site puts the figure there. ' +
      'Do not write a reference inside a code block or inline code; write the figure itself there. ' +
      'Cite only values that a result returned. A figure you worked out yourself, such as a sum, a share, a difference or an average, is in no cell: write it as you would without this step. ' +
      'If this site\'s reply refuses a citation, you may call the step again, or write that figure without a citation. ' +
      'If your answer needs no figure from the data, do not call the step, and answer exactly as you would without it. ' +
      'Do not mention this step, the row field or what the citation numbers mean in your answer.',
  ].join('\n'),
  accepted: 'Citation {n} is {value}, read from call {call}, row {row}, column {column}. Write [cite:{n}] in your answer where this figure belongs, instead of its digits.',
  refused: {
    malformed:
      'This site could not read a citation as you sent it, so that citation was not cited. Send each citation with exactly the fields this step describes and call the step again, or write that figure without a citation.',
    'no-such-call':
      'Nothing was cited for call {call}: it is not one of your earlier tool calls in this run. Use the call number shown at the start of the tool result that holds the figure. Your calls that returned rows: {callsWithRows}.',
    'site-step':
      'Nothing was cited for call {call}: it is one of this site\'s own steps and returned no data. Use the call number shown at the start of the tool result that holds the figure. Your calls that returned rows: {callsWithRows}.',
    'failed-call': 'Nothing was cited for call {call}: that call failed and returned no data. Your calls that returned rows: {callsWithRows}.',
    'not-rows':
      'Nothing was cited for call {call}: its result is not a table of rows, so no row and column names a value in it. Write that figure without a citation, or cite it from a call that returned it in rows. Your calls that returned rows: {callsWithRows}.',
    'no-rows':
      'Nothing was cited for call {call}: it returned no rows, so nothing in it can be cited. Your calls that returned rows: {callsWithRows}.',
    'no-such-column': 'Nothing was cited for call {call}: a column you named is not in its rows. Its columns are: {columns}.',
    'no-such-row': 'Nothing was cited for call {call}: it has no row {row}. Use the number shown in the row field of the row that holds the figure.',
    'row-not-shown':
      'Nothing was cited for call {call}: this site did not show you row {row} of that result, so it cannot be cited. Use the number shown in the row field of a row you were shown, or write that figure without a citation.',
    'empty-cell':
      'Nothing was cited for call {call}: the row you named has no value in column {column}, so there is no figure there to cite. Cite the cell that holds the figure, or write it without a citation.',
    'not-a-value':
      'Nothing was cited for call {call}: the cell in row {row}, column {column} holds a value made of parts, not one figure. Cite the cell that holds the figure, or write it without a citation.',
  },
  /** `no-rows` when no call in the run returned a row (the seat's condition on F3): its first sentence alone. */
  noRowsAlone: 'Nothing was cited for call {call}: it returned no rows, so nothing in it can be cited.',
});

export type CiteRefusal = keyof typeof CITE_VALUES_TEXTS.refused;

/** The step's tool: `{ citations: [{ call, row, column }] }`, every property required. A new object on every call. */
export function citeValuesTool(): ChatCompletionTool {
  const t = CITE_VALUES_TEXTS;
  return {
    type: 'function',
    function: {
      name: CITE_VALUES_TOOL_NAME,
      description: t.toolDescription,
      parameters: {
        type: 'object',
        properties: {
          citations: {
            type: 'array',
            description: t.citationsDescription,
            items: {
              type: 'object',
              properties: {
                call: { type: 'integer', minimum: 1, description: t.callDescription },
                row: { type: 'integer', minimum: 1, description: t.rowDescription },
                column: { type: 'string', description: t.columnDescription },
              },
              required: ['call', 'row', 'column'],
              additionalProperties: false,
            },
          },
        },
        required: ['citations'],
        additionalProperties: false,
      },
    },
  };
}

/** A source's tool named `cite_values`, in either spelling, offered beside the site's own. */
export class CiteToolNameError extends Error {
  readonly toolName: string;
  constructor(toolName: string) {
    super(`a source's tool is named ${JSON.stringify(toolName)}; cite_values is this site's own step`);
    this.name = 'CiteToolNameError';
    this.toolName = toolName;
  }
}

const namesCiteValues = (tool: ChatCompletionTool): boolean =>
  tool.type === 'function' && (tool.function.name === CITE_VALUES_TOOL_NAME || tool.function.name.endsWith(`__${CITE_VALUES_TOOL_NAME}`));

/** The run's tools: `tools` itself with no step; then `tools`, then `cite_values`. Refuses a source's tool of that name. */
export function withCiteTool(tools: ChatCompletionTool[], step: CiteStep | undefined): ChatCompletionTool[] {
  if (!step) return tools;
  const taken = tools.find(namesCiteValues);
  if (taken && taken.type === 'function') throw new CiteToolNameError(taken.function.name);
  // CV-S S2 (G0-3): the loop sets a declared tool's argument that asks for rows in this run, so it is not offered.
  return [...withSiteSetArgumentsWithheld(tools), citeValuesTool()];
}

/** The run's system prompt: `prompt` itself with no step; then `prompt`, then the guidance. */
export function withCitedValuesGuidance(prompt: string, step: CiteStep | undefined): string {
  return step ? `${prompt}${CITE_VALUES_TEXTS.guidance}` : prompt;
}

const fill = (template: string, values: Record<string, unknown>): string =>
  template.replace(/\{([A-Za-z]+)\}/g, (whole, name: string) => (Object.hasOwn(values, name) ? String(values[name] ?? '') : ''));

/**
 * The text the model receives for a source's result: its rows, each numbered from 1 in a field first in the row, every
 * other cell as the source wrote it (`stringifyRaw`), written back where they were read (the declared path, or today's
 * rule), every other member of the result as the source wrote it; and the line naming that field when it is not
 * `row`. A result that is not rows is handed back as it is.
 */
export function numberRowsForModel(result: string, declaration?: RowsDeclaration): { text: string; note: string } {
  const read = rawRowsOf(result, declaration);
  if (!read) return { text: result, note: '' };
  let field = ROW_FIELD;
  while (read.rows.some((row) => Object.hasOwn(row, field))) field = `_${field}`;
  const numbered = read.rows.map((row, k) => members([[field, new RawNumber(String(k + 1))], ...Object.keys(row).map((key): [string, RawJson] => [key, row[key]])]));
  const text = stringifyRaw(withRowsAt(read.root, read.path, numbered) as RawJson);
  return { text, note: field === ROW_FIELD ? '' : `${fill(CITE_VALUES_TEXTS.rowFieldNote, { field })}\n` };
}

/** An object of the given members, in order, a `__proto__` member included as data. */
function members(entries: Array<[string, RawJson]>): { [key: string]: RawJson } {
  const out: { [key: string]: RawJson } = {};
  for (const [key, value] of entries) Object.defineProperty(out, key, { value, enumerable: true, writable: true, configurable: true });
  return out;
}

/** What the step read for one of its numbers. */
interface ReadCell {
  value: CitedValue;
  shown: string;
  call: number;
  row: number;
  column: string;
}

const isPosition = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1;
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Whether a location fits the parameters: exactly `{ call, row, column }`, two positions and text. */
function fits(location: unknown): location is { call: number; row: number; column: string } {
  return (
    isObject(location) &&
    Object.keys(location).length === 3 &&
    isPosition(location.call) &&
    isPosition(location.row) &&
    typeof location.column === 'string'
  );
}

const isSiteStep = (call: ToolCallRecord): boolean => SITE_STEPS.has(call.operationType ?? '') || SITE_STEPS.has(call.name);

/** "call N (tool, dataset, R rows)": a call as every refusal lists it. */
function callIdentity(n: number, call: ToolCallRecord, rows: number): string {
  const id = call.args.dataset_id ?? call.args.resource_id;
  const named = datasetOfCall(call);
  const dataset = typeof id === 'string' && id.length > 0 && named !== `dataset ${id}` && named !== UNNAMED_DATA ? `${named} (${id})` : named;
  return `call ${n} (${call.name}, ${dataset}, ${rows} ${rows === 1 ? 'row' : 'rows'})`;
}

/** Every earlier source call whose whole result is rows, identified; with `atLeastOne`, only those with a row. */
function listCallsWithRows(context: CiteStepContext, atLeastOne: boolean): string[] {
  const usable: string[] = [];
  context.calls.forEach((call, i) => {
    if (call.failed || isSiteStep(call)) return;
    const text = context.results[i];
    const read = text === undefined ? undefined : rawRowsOf(text, context.rowsDeclarations?.[i]);
    if (read && (!atLeastOne || read.rows.length > 0)) usable.push(callIdentity(i + 1, call, read.rows.length));
  });
  return usable;
}

/** Every earlier source call whose whole result is rows, identified, joined by "; "; or `none`. */
function callsWithRows(context: CiteStepContext): string {
  const usable = listCallsWithRows(context, false);
  return usable.length === 0 ? 'none' : usable.join('; ');
}

type Read = { cell: ReadCell } | { refusal: CiteRefusal; fill: Record<string, unknown> };

/** A refusal's text before it is filled: `no-rows` with an empty list of calls is its first sentence alone. */
function refusalText(refusal: CiteRefusal, values: Record<string, unknown>): string {
  return refusal === 'no-rows' && values.callsWithRows === '' ? CITE_VALUES_TEXTS.noRowsAlone : CITE_VALUES_TEXTS.refused[refusal];
}

/** Read one location that fits against the calls before the step (see this file's header for the order). */
export function readLocation(location: { call: number; row: number; column: string }, context: CiteStepContext): Read {
  const at = { call: location.call, row: location.row, column: location.column };
  const wrongCall = (refusal: CiteRefusal): Read => ({ refusal, fill: { ...at, callsWithRows: callsWithRows(context) } });
  if (location.call > context.calls.length) return wrongCall('no-such-call');
  const call = context.calls[location.call - 1];
  if (isSiteStep(call)) return wrongCall('site-step');
  if (call.failed) return wrongCall('failed-call');
  const whole = context.results[location.call - 1];
  const read = whole === undefined ? undefined : rawRowsOf(whole, context.rowsDeclarations?.[location.call - 1]);
  if (!read) return wrongCall('not-rows');
  // CV-S S2F (F3): no rows, so no column either; the calls listed are those that returned a row, and none leaves the
  // list out (`refusalText`).
  if (read.rows.length === 0) return { refusal: 'no-rows', fill: { ...at, callsWithRows: listCallsWithRows(context, true).join('; ') } };
  const columns = columnsOfRows(read.rows as unknown as Record<string, unknown>[]);
  if (!columns.includes(location.column)) return { refusal: 'no-such-column', fill: { ...at, columns: columns.join(', ') } };
  if (location.row > read.rows.length) return { refusal: 'no-such-row', fill: at };
  if (location.row > (context.shownRows[location.call - 1] ?? 0)) return { refusal: 'row-not-shown', fill: at };
  const row = read.rows[location.row - 1];
  const cell = Object.hasOwn(row, location.column) ? row[location.column] : undefined;
  if (cell === undefined || cell === null || cell === '') return { refusal: 'empty-cell', fill: at };
  if (Array.isArray(cell) || isRawObject(cell)) return { refusal: 'not-a-value', fill: at };
  const value = recordedValue(cell);
  if (value === undefined) return { refusal: 'not-a-value', fill: at };
  return { cell: { value, shown: shownText(value, location.column), call: location.call, row: location.row, column: location.column } };
}

/** The citing step of one run, its writer, and its list. */
export interface RunCiteStep extends CiteStep {
  /** The list the last written answer carries (CV1a-6 = B): empty until an answer is written, and when nothing
   *  written was a cited value. */
  citedValues(): CitedValueEntry[];
}

/** A new citing step for one run. */
export function createCiteStep(): RunCiteStep {
  const byCell = new Map<string, number>();
  const cells = new Map<number, ReadCell>();
  let next = 1;
  let list: CitedValueEntry[] = [];
  const t = CITE_VALUES_TEXTS;
  return {
    toolName: CITE_VALUES_TOOL_NAME,
    forModel: numberRowsForModel,
    cite(args, context): CiteStepResult {
      const citations = isObject(args) && Object.keys(args).length === 1 ? args.citations : undefined;
      if (!Array.isArray(citations) || citations.length === 0) return { outcome: 'refused', text: t.refused.malformed };
      let read = 0;
      const lines = citations.map((location) => {
        if (!fits(location)) return fill(t.refused.malformed, {});
        const outcome = readLocation(location, context);
        if ('refusal' in outcome) return fill(refusalText(outcome.refusal, outcome.fill), outcome.fill);
        read += 1;
        const key = JSON.stringify([outcome.cell.call, outcome.cell.row, outcome.cell.column]);
        let n = byCell.get(key);
        if (n === undefined) {
          n = next++;
          byCell.set(key, n);
          cells.set(n, outcome.cell);
        }
        return fill(t.accepted, { n, value: JSON.stringify(outcome.cell.value), call: outcome.cell.call, row: outcome.cell.row, column: outcome.cell.column });
      });
      const outcome: CiteOutcome = read === citations.length ? 'accepted' : read > 0 ? 'partly-accepted' : 'refused';
      return { outcome, text: lines.join('\n') };
    },
    write(written: string): string {
      const answer = writeAnswer(written, (n) => cells.get(n));
      const placed = [...answer.places.entries()]
        .filter(([, places]) => places.length > 0)
        .sort((a, b) => a[1][0][0] - b[1][0][0]);
      list = placed.map(([n, places], i) => {
        const cell = cells.get(n)!;
        return { n: i + 1, value: cell.value, shown: cell.shown, call: cell.call, row: cell.row, column: cell.column, places };
      });
      return answer.text;
    },
    citedValues() {
      return list.map((entry) => ({ ...entry, places: entry.places.map((p) => [p[0], p[1]] as [number, number]) }));
    },
  };
}
