import type { ChatCompletionTool } from 'openai/resources/chat/completions';
import { civicRouter, type CivicRouter, type DispatchMap, type SourceSelection } from '@typedstandards/civic-typed-router';
import { readMcpEnvFromProcess, type McpRegistryEnv } from './registry.ts';
import { withholdArgumentsFromTools } from './withheld-arguments.ts';
import { loadedInventory } from './inventory.ts';
import { dispatchRouter } from './served-sources.ts';

// Unified OpenAI-style function-calling schema spanning every MCP source the
// website talks to. The client in `./client.ts` uses the tool name to route
// each call to the correct MCP server via `./registry.ts`.
//
// The schemas, their one-portal rewrites (#436, ruling D7) and the offered-tools
// filter are `@typedstandards/civic-typed-router`'s (#599 W2): this file keeps
// the website's names and signatures and holds none of their text.
//
// THE ALIASED VIEW (#599 W3, ADR-0032). Every tool is offered as `<alias>__<upstream
// name>`: `socrata__get_data`, `data_commons__search_indicators`,
// `boston_opencontext__ckan__search_datasets`. Every description and parameter description
// names a tool the same way. The client calls each server by its own name
// (`routeToolCall` in `./registry.ts`). The view is the package's own
// `aliased*` output, and `unaliasText` with the package's dispatch map undoes it
// to the bare bytes W2 sent.
// The package's tool type is structural (a JSON-schema shape with read-only
// fields); the casts below give it the `openai` type the loop core sends.

/**
 * Every tool schema this codebase has, for every source — the vocabulary, not
 * one instance's offer. A query run hands the model `offeredMcpTools(...)` of
 * this, which drops the tools of an optional source the instance did not
 * configure; a replay of a published record narrows it to the record's
 * offered set and the replayer's selection (`replay-loop.ts`, #632 D8), and
 * hands it over whole only for a record that states no set.
 * The client in ./client.ts routes each call to the correct MCP server by tool
 * name. The package's array, less the arguments this site withholds
 * (`./withheld-arguments.ts`): one object for the process's lifetime.
 */
export const mcpTools: ChatCompletionTool[] = withholdArgumentsFromTools(civicRouter.aliasedMcpTools as unknown as ChatCompletionTool[]);

/**
 * The tool schemas for a run: `mcpTools` itself when the instance is not
 * locked (the same array, so an unlocked run sends byte-for-byte what it sent
 * before #436), else the same tools with the three Socrata descriptions and
 * `get_data`'s `portal` property rewritten for the one Socrata portal it
 * serves. The Data Commons and Boston OpenContext tools are unchanged. Which
 * sources' tools a run is offered at all is `offeredMcpTools`'s decision,
 * applied to this function's result.
 *
 * Under `SITE_PORTAL_LOCKED` the loop core refuses a `get_data` call naming
 * another portal and a `fetch` whose identifier names one, in either spelling; the locked text is
 * the other half: the model is not INVITED to make those calls. The schemas'
 * names and shapes do not change, so the set of callable tools
 * (`prompt-advertised-tools.test.ts`) is the same locked or not.
 *
 * `router` (S6 B2, the S2 move): the router whose vocabulary is read. The all-sources path reads the static
 * `civicRouter` (the default), so an all-sources run's tools do not grow with the inventory (B2-4); an in-loop run
 * passes the loaded inventory's router, so a listed source's tools reach the model when it is loaded.
 */
export function mcpToolsFor(lockedPortal?: string, router: CivicRouter = civicRouter): ChatCompletionTool[] {
  const tools = router.aliasedMcpToolsFor(lockedPortal) as unknown as ChatCompletionTool[];
  // The arguments this site withholds (`./withheld-arguments.ts`; CKAN-2-WEB P1, criterion 7) are removed from either
  // set; unlocked, the static router's own array is answered with `mcpTools`, so an unlocked run keeps one array.
  return router === civicRouter && tools === (civicRouter.aliasedMcpTools as unknown) ? mcpTools : withholdArgumentsFromTools(tools);
}

/**
 * The tool schemas a query run offers the model: `tools` without the tools of
 * any optional source the instance did not configure (`withheldToolNames`,
 * sprint 238 ruling D2) — so a model is never offered a tool no server here can
 * answer. With every optional source configured, `tools` itself is returned
 * (the same array), so such an instance sends byte-for-byte what it sent
 * before. The query routes and the compare factory call this on
 * `mcpToolsFor(lockedPortal)`; replay calls it on `mcpTools` when the record states a set (#632 D8).
 *
 * `selection` (#599 D3) narrows the sources further: absent, every source the
 * configuration offers; given, only the configured sources it names. An id the
 * manifest does not hold is ignored. The query routes pass
 * `DEFAULT_SOURCE_SELECTION` until a request can carry one (R6).
 *
 * `router` as for `mcpToolsFor`: the static router by default, the loaded one for an in-loop run's loaded set.
 */
export function offeredMcpTools(
  tools: ChatCompletionTool[],
  configured: McpRegistryEnv = readMcpEnvFromProcess(),
  selection?: SourceSelection,
  router: CivicRouter = civicRouter,
): ChatCompletionTool[] {
  return router.aliasedOfferedMcpTools(tools, configured, selection);
}

/**
 * The sources a run's tools offer (S6 B3, F-T1; the seat's ruling 2 on leg 2): each tool's source by the dispatch map
 * in force, once each, in the order the tools carry them. A tool no source carries (`present_result`, `cite_values`)
 * adds none.
 *
 * A run dispatches only to the sources its tools offer. The all-sources tools are the static router's eight (B2-4)
 * while the dispatch reads the loaded inventory's router, so the reader's selection, which may name a source outside
 * the eight, is not what an all-sources run or a replay dispatches over: each passes this set as the selection its
 * transport, its dispatch target, its source resolver and its pack resolver read. At the eight the two sets were one.
 */
export function toolSourcesSelection(tools: readonly ChatCompletionTool[], map: DispatchMap = dispatchRouter().dispatchMap): string[] {
  const sources: string[] = [];
  for (const tool of tools) {
    const name = tool.type === 'function' ? tool.function.name : undefined;
    const sourceId = name === undefined ? undefined : map.get(name)?.sourceId;
    if (sourceId !== undefined && !sources.includes(sourceId)) sources.push(sourceId);
  }
  return sources;
}

/**
 * The first-step tool of an in-loop run (#644 W1, ADR-0037): `load_source`,
 * one required argument `alias` whose enum is the directory set's aliases in
 * manifest order. The package's own schema and text; a new object on every
 * call. Its name is reserved: the package refuses a manifest whose alias or
 * tool is named `load_source`, so no source's tool can share it.
 *
 * Built from the loaded inventory's router (S6 B2, the S2 move), so every source the run lists is one it can name:
 * under the seam that router holds the eight the static one does, and the tool is byte-equal to before.
 */
export function loadSourceTool(configured: McpRegistryEnv, directory: readonly string[], router: CivicRouter = loadedInventory().router): ChatCompletionTool {
  return router.aliasedLoadSourceTool({ configured, selection: [...directory] }) as unknown as ChatCompletionTool;
}

/**
 * The search tool of an in-loop run whose searchable set is larger than its listed set (S3-B W2, B1):
 * `find_source(query)`, the router's schema and S1's words. The router reserves the name, so no source's tool can
 * share it. Offered by `createInLoopRouting` only, and answered by the loop's search step, never by a source.
 */
export function findSourceTool(): ChatCompletionTool {
  return civicRouter.aliasedFindSourceTool() as unknown as ChatCompletionTool;
}

// Model definitions moved to src/lib/model-catalog.ts (civic-ai-tools-website#30
// P2). `ModelDefinition`, the offered list, its pricing and its display names
// were four tables in three files describing the same ids; they are now one
// catalog with one resolver (src/lib/model-resolver.ts). Nothing about MCP
// tooling lived in them, which is why they left this file rather than staying.
