// CV-S S0a (website #857), instrument B. SCRATCH, NOT FOR MERGING: S1 builds the reader fresh under its own contract.
//
// The member of a result's object that holds its rows, by the tool that returned it. `ckan-server`'s two DataStore
// tools, under `response_format: "json"`, return `{resource_id, fields, records, total}` (the fork at f40d0f55,
// src/tools/datastore.ts:256 and :319): their rows are `records`. Every other tool keeps the base's rule, a bare array or `data`.
// The rule is keyed on the source and the upstream name both, so another CKAN source's tools (whose upstream names
// differ) and ckan-server's other tools are read as at the base.

import { civicRouter } from '@typedstandards/civic-typed-router';

const RECORDS_TOOLS = new Set(['ckan_datastore_search', 'ckan_datastore_search_sql']);

/** `records` for `ckan-server`'s two DataStore tools, by their exposed name; `data` for every other tool. */
export function rowsKeyForTool(toolName: string | undefined): string {
  if (!toolName) return 'data';
  const target = civicRouter.sourceForAliasedName(toolName);
  return target?.sourceId === 'ckan-server' && RECORDS_TOOLS.has(target.upstreamName) ? 'records' : 'data';
}
