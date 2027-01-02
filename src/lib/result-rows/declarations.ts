/**
 * The row declarations (CV-S S2, website `#857`; rulings G1-1, G1-2, G1-7 and the seat's 7841963067): which source
 * tools hold their rows where today's rule (`rows.ts`) does not look, where, and the argument the site sets so the
 * source answers in that shape.
 *
 * THE KEY. A declaration is keyed by the source's `sourceId` and the tool's upstream name, the form an inventory
 * member takes, so both spellings of a tool, `ckan__ckan_datastore_search` and `ckan_datastore_search`, read one
 * declaration (`rowsDeclarationForTool`). A pack's call goes to its base's server and reads as the base's.
 *
 * DECLARED (G1-1). `ckan-server`'s `ckan_datastore_search` and `ckan_datastore_search_sql`. Under
 * `response_format: "json"` the pinned server answers `{ resource_id, fields, records, total }`, with `_truncated` and
 * `_original_count` beside them when it cut the result itself, so the rows are at `records`. Its default is markdown,
 * which no reader can read as rows, so the site sets `response_format` to `json`:
 *   - only in a run with a step that reads rows, the citing step or the map step (G0-3);
 *   - in the loop's site-set block, above the record and the span, so the record, the span and the replay key state
 *     it (G1-2), replacing any value the model passed (G1-7);
 *   - and the argument is not offered in those runs (`withSiteSetArgumentsWithheld`, applied by the steps' composers).
 * In any other run the offer and the arguments are the base's; a call whose model passed `json` itself is still read
 * at `records` (G0-5), so its record states its rows and columns.
 * `records.length` is the count every reader takes. `total` is the size of the matching set (`0` on every SQL result),
 * `_original_count` the count before the server's own cut, and `resource_id` is `null` on a SQL result; no row reader
 * reads any of them. `_truncated` and `_original_count` are declared as the server's cut (`cut`, CV-S S2F): the loop
 * reads them into the call's `serverCut` (`serverCutOf`), for the notebook's step text only.
 *
 * LEFT OUT, by `sourceId` (`LEFT_OUT` below states each reason in short):
 *   - `socrata`: its rows are at `data`, which today's rule reads; nothing to declare.
 *   - `nyc-record`: a pack of `socrata`; its calls go to the Socrata server and read as Socrata's do.
 *   - `data-commons`: `get_observations` answers one block per variable, its values in lists of values
 *     (`observations[i].data.rows`, each like `["country/USA", "2015", 316515021]`), not one list of objects. Check
 *     records `00` (its tool list) and `03` (`get_observations`) in `scripts/fixtures/cv-sources/data-commons/`.
 *   - `nyc-checkbook`: a result that holds records is JSON, then a line that states its source, then a disclaimer, so it
 *     is not JSON as a whole; read from the server's source at the pinned version, 1.9.0, with no captured result.
 *   - `nys-legislation`: a result is JSON followed by a line of text, so it is not JSON as a whole; read from the
 *     server's source, with no captured result.
 *   - `nyc-charter`: the text of the law; no rows.
 *   - `boston-opencontext`: not measured, by ruling.
 *   - `ckan-server`'s other five tools (`ckan_package_search`, `ckan_find_relevant_datasets`, `ckan_package_show`,
 *     `ckan_list_resources`, `ckan_status_show`): catalogue, metadata and status results, not rows of data.
 * `declarations.test.ts` fails when the router lists a source that is neither declared nor left out.
 */
import { civicRouter } from '@typedstandards/civic-typed-router';
import { sourceMap } from '../mcp/served-sources.ts';
import { withArgumentsRemoved } from '../mcp/withheld-arguments.ts';
import type { RowsDeclaration } from './rows.ts';

const AT_RECORDS: RowsDeclaration = Object.freeze({
  rows: Object.freeze(['records']),
  json: Object.freeze({ argument: 'response_format', value: 'json' }),
  cut: Object.freeze({ truncated: '_truncated', originalCount: '_original_count' }),
});

/** The declared tools, by `sourceId`, then by upstream name. */
export const ROWS_DECLARED: Readonly<Record<string, Readonly<Record<string, RowsDeclaration>>>> = Object.freeze({
  'ckan-server': Object.freeze({
    ckan_datastore_search: AT_RECORDS,
    ckan_datastore_search_sql: AT_RECORDS,
  }),
});

/** Every other source the router lists, by `sourceId`, with the reason it is left out (this file's header). */
export const LEFT_OUT: Readonly<Record<string, string>> = Object.freeze({
  socrata: 'Its rows are at data, which the rule reads without a declaration.',
  'nyc-record': 'A pack of socrata: its calls go to the Socrata server and read as its calls do.',
  'data-commons': 'Its observations are lists of values in one block per variable, not one list of rows (check files 00 and 03).',
  'nyc-checkbook': 'A result is JSON followed by its source and a disclaimer, not JSON as a whole; no result was captured.',
  'nys-legislation': 'A result is JSON followed by a line of text, not JSON as a whole; no result was captured.',
  'nyc-charter': 'It returns the text of the law, not rows.',
  'boston-opencontext': 'Not measured, by ruling.',
});

/** The declaration for a tool of a source, by the source's id and the tool's upstream name. */
export function rowsDeclarationFor(sourceId: string | undefined, upstreamName: string): RowsDeclaration | undefined {
  if (sourceId === undefined || !Object.hasOwn(ROWS_DECLARED, sourceId)) return undefined;
  const tools = ROWS_DECLARED[sourceId];
  return Object.hasOwn(tools, upstreamName) ? tools[upstreamName] : undefined;
}

/**
 * The declaration for a call's tool, by the name the model called it by, in either spelling: an exposed name
 * (`<alias>__<upstream>`) through the router's aliased view, a bare name through its source lookup. A pack's call reads
 * its base's declaration. `undefined` means today's rule.
 */
export function rowsDeclarationForTool(toolName: string): RowsDeclaration | undefined {
  // The map in force (S6 B3), so a pack outside the eight reads its base's declaration.
  const aliased = sourceMap().sourceForAliasedName(toolName);
  if (aliased) return rowsDeclarationFor(aliased.base ?? aliased.sourceId, aliased.upstreamName);
  // The router's bare lookup is a plain-object read, so `toString` answers a function: only a string is a source id.
  const sourceId: unknown = civicRouter.sourceIdForToolName(toolName);
  return typeof sourceId === 'string' ? rowsDeclarationFor(sourceId, toolName) : undefined;
}

/** The tool schemas without the argument the site sets on a declared tool: the same array when no schema offers one.
 *  Applied by the citing and map steps' composers only, so a run with neither offers what the base offered. */
export function withSiteSetArgumentsWithheld<T>(tools: T[]): T[] {
  return withArgumentsRemoved(tools, (name) => {
    const json = rowsDeclarationForTool(name)?.json;
    return json ? [json.argument] : undefined;
  });
}
