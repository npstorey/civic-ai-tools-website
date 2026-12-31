/**
 * The sources map every module reads that runs in the browser as well as on the server (S6 B3, the seat's S2;
 * npstorey/civic-ai-tools#346): each source's id, alias, inventory id, name and base, a pack's fixed values, and the
 * dispatch map's targets. The inventory file is server only (`inventory.ts`), so a module a `'use client'` module
 * reaches cannot read the loaded router; it reads this map instead.
 *
 * WHO SETS IT.
 * - On the server, the loader (`inventory.ts`) serves its router here when the file passes its check, and again when a
 *   test loads a fixture in its place (`setInventoryForTests`). `client.ts` imports the loader, so every path that
 *   sends a call has the loaded router before its first call.
 * - In the browser, the picker's answer (`/api/sources/picker`) carries the map (`servedSourceMapOf`), and the reader
 *   that fetches it serves it here (`serveSourceMap`).
 *
 * UNTIL IT IS SET, the map is the static router's (the eight `CIVIC_MANIFEST` names). That is the one place this site
 * builds a map from the static router; the scan (`static-router-readers.test.ts`) allows it, with that reason.
 */
import { civicRouter, type CivicRouter, type DispatchTarget } from '@typedstandards/civic-typed-router';

/** One source of the map. */
export interface ServedSource {
  readonly sourceId: string;
  readonly alias: string;
  /** The inventory id (`mcp.server.id`, or a pack's `mcp.pack_id`). */
  readonly id: string;
  /** The name the file writes. */
  readonly displayName: string;
  /** A pack's base, by `sourceId`. */
  readonly base?: string;
  /** A Socrata pack's one portal, as its `get_data` schema fixes it. */
  readonly portal?: string;
  /** A Socrata pack's one dataset, when its `get_data` schema fixes one. */
  readonly datasetId?: string;
  /** The pattern a pack's `fetch` identifier must match, when its schema states one. */
  readonly idPattern?: string;
  /** The pinned package an instance runs for the source, when it is one an instance runs (an `npm-package` hosting). */
  readonly runs?: { readonly package: string; readonly version: string };
}

/** The map as served: plain data, so it crosses the wire. */
export interface ServedSourceMap {
  readonly sources: readonly ServedSource[];
  readonly targets: readonly DispatchTarget[];
}

type Properties = Record<string, { enum?: unknown[]; pattern?: unknown }>;
type RouterEntry = CivicRouter['manifest'][number];

function propertiesOf(entry: RouterEntry, upstream: string): Properties {
  const tool = entry.tools.find((candidate) => candidate.type === 'function' && candidate.function.name === upstream);
  const parameters = tool?.type === 'function' ? (tool.function.parameters as { properties?: Properties } | undefined) : undefined;
  return parameters?.properties ?? {};
}

function onlyValue(property: { enum?: unknown[] } | undefined): string | undefined {
  return property?.enum?.length === 1 && typeof property.enum[0] === 'string' ? property.enum[0] : undefined;
}

/** The base whose packs carry fixed values here, by `sourceId`. */
export const SOCRATA_BASE = 'socrata';

/** The map of `router`: every entry it was built over that the loader did not hold, and its dispatch map's targets. */
export function servedSourceMapOf(router: Pick<CivicRouter, 'manifest' | 'dispatchMap'>): ServedSourceMap {
  const sources = router.manifest
    .filter((entry) => entry.held === undefined)
    .map((entry): ServedSource => {
      const fixed: { portal?: string; datasetId?: string; idPattern?: string } = {};
      if (entry.base !== undefined) {
        if (entry.base !== SOCRATA_BASE) throw new Error(`pack ${entry.sourceId}: no fixed values are read for a pack over ${entry.base}`);
        const getData = propertiesOf(entry, 'get_data');
        const portal = onlyValue(getData.portal);
        if (portal === undefined) throw new Error(`pack ${entry.sourceId}: its get_data schema fixes no portal`);
        fixed.portal = portal;
        const datasetId = onlyValue(getData.dataset_id);
        if (datasetId !== undefined) fixed.datasetId = datasetId;
        const idPattern = propertiesOf(entry, 'fetch').id?.pattern;
        if (typeof idPattern === 'string') fixed.idPattern = idPattern;
      }
      // Each entry has at most one such variant today (`npmPackageVariants`, `registry.ts`).
      const pin = entry.hostings.find((variant) => variant.kind === 'npm-package');
      return {
        sourceId: entry.sourceId,
        alias: entry.alias,
        id: entry.id,
        displayName: entry.displayName,
        ...(entry.base !== undefined ? { base: entry.base } : {}),
        ...fixed,
        ...(pin?.kind === 'npm-package' ? { runs: { package: pin.package, version: pin.version } } : {}),
      };
    });
  return { sources, targets: [...router.dispatchMap.values()].map((target) => ({ ...target })) };
}

/** The map, indexed. */
export class SourceMap {
  readonly sources: readonly ServedSource[];
  readonly dispatchMap: ReadonlyMap<string, DispatchTarget>;
  private readonly byId: ReadonlyMap<string, ServedSource>;
  private readonly byAlias: ReadonlyMap<string, ServedSource>;

  constructor(data: ServedSourceMap) {
    this.sources = data.sources;
    this.dispatchMap = new Map(data.targets.map((target) => [target.exposedName, target]));
    this.byId = new Map(data.sources.map((source) => [source.sourceId, source]));
    this.byAlias = new Map(data.sources.map((source) => [source.alias, source]));
  }

  /** The source whose `sourceId` is `sourceId`. */
  source(sourceId: string): ServedSource | undefined {
    return this.byId.get(sourceId);
  }

  /** The source whose alias is `alias`. */
  sourceOfAlias(alias: string): ServedSource | undefined {
    return this.byAlias.get(alias);
  }

  /** The target of an exposed name, or `undefined`: the router's `sourceForAliasedName` over this map. */
  sourceForAliasedName(name: string): DispatchTarget | undefined {
    return this.dispatchMap.get(name);
  }

  /** The upstream name of an exposed name; any other name as it is: the router's `upstreamToolName` over this map. */
  upstreamToolName(name: string): string {
    return this.dispatchMap.get(name)?.upstreamName ?? name;
  }
}

const STATIC_MAP = new SourceMap(servedSourceMapOf(civicRouter));

let current: { map: SourceMap; router?: CivicRouter } = { map: STATIC_MAP };

/** The map in force: the loaded router's on the server, the served one in the browser, else the static router's. */
export function sourceMap(): SourceMap {
  return current.map;
}

/**
 * The router the dispatch reads on the server (`registry.ts`): the loaded one, once the loader has served it. Before
 * that (a module evaluated with no inventory loaded, which only a test does), the static router.
 */
export function dispatchRouter(): CivicRouter {
  return current.router ?? civicRouter;
}

/** Whether the loader has served a router: what a server reader checks before it trusts the map. */
export function loadedRouterServed(): boolean {
  return current.router !== undefined;
}

/** The loader's: serve `router` (the loaded one), or `null` to return to the static map. */
export function serveLoadedRouter(router: CivicRouter | null): void {
  current = router === null ? { map: STATIC_MAP } : { map: new SourceMap(servedSourceMapOf(router)), router };
}

/** The browser's: serve the map the picker's answer carries, or `null` to return to the static map. */
export function serveSourceMap(data: ServedSourceMap | null): void {
  if (current.router !== undefined) return;
  current = data === null ? { map: STATIC_MAP } : { map: new SourceMap(data) };
}
