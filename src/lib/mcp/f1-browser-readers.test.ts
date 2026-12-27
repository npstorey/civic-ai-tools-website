// S6 B3, F1 (npstorey/civic-ai-tools#346; B3 contract r2 §4, F1; r1 §3.3's table): each module the browser runs that
// names a source, a tool's source or a pack renders a pack outside the eight as it renders one inside it, from the map
// the picker's answer serves.
//
// THE STATE DRIVEN is the browser's: the picker's answer is read from the real route (`/api/sources/picker`), the
// loaded router is withdrawn (`serveLoadedRouter(null)`, which no browser module ever holds), and the map the answer
// carries is served as the browser's reader serves it (`serveSourceMap`). Every row is then read through the module's
// own export.
//
// RED at the first leg's head (f479a2e): the answer carries no map, and the modules below read the code list's eight
// (`CIVIC_MANIFEST`) for every name, so HealthData.gov (`healthdata-gov`, alias `healthdata_gov`) reads as its raw id,
// its alias, "Healthdata Gov" or nothing, and its load note says nothing loaded.
//
// SHAPED TO FAIL. Each row is read for `nyc-record`, a pack the code list names, and for `healthdata-gov`, which only
// the file names; the expected name is the file's own, read from the served map, so no row can pass by a name the code
// list holds.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as nodeModule from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

interface ResolveResult { url: string; format?: string | null; shortCircuit?: boolean }
type NextResolve = (specifier: string, context?: unknown) => ResolveResult;
const { registerHooks } = nodeModule as unknown as {
  registerHooks(hooks: { resolve?: (specifier: string, context: unknown, nextResolve: NextResolve) => ResolveResult }): void;
};

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const base = path.join(SRC, specifier.slice(2));
      for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        try {
          if (fs.statSync(candidate).isFile()) return { url: pathToFileURL(candidate).href, shortCircuit: true };
        } catch { /* next candidate */ }
      }
    }
    return nextResolve(specifier, context);
  },
});

for (const name of ['BOSTON_OPENCONTEXT_MCP_URL', 'CKAN_MCP_URL', 'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'SITE_PORTAL_LOCKED', 'SITE_DEFAULT_PORTAL']) delete process.env[name];
process.env.SOCRATA_MCP_URL = 'http://127.0.0.1:9/socrata/mcp';

const pickerRoute = (await import('../../app/api/sources/picker/route.ts')) as { GET: () => Promise<Response> };
const served = await import('./served-sources.ts');
const { readerServerName } = await import('../../components/answer-view/adapt-comparison.ts');
const dataSources = await import('../evidence/data-sources.ts');
const { hitNames } = await import('../flows/search-words.ts');
const chooser = await import('../flows/source-chooser.ts');
const operationTypes = await import('./operation-types.ts');
const { packFilterOf } = await import('./pack-filter.ts');
const streaming = await import('../streaming.ts');
const { renderDiscoverySummaryCell } = await import('../notebook-author/tool-to-cell.ts');
const { readerSourceName } = await import('../sources/source-name.ts');

// The browser's state: the picker's answer read, the loaded router withdrawn, the answer's map served.
const answer = (await (await pickerRoute.GET()).json()) as { sourceMap?: unknown };
served.serveLoadedRouter(null);
if (answer.sourceMap !== undefined) served.serveSourceMap(answer.sourceMap as never);

const MAP = answer.sourceMap as { sources?: Array<{ sourceId: string; alias: string; id: string; displayName: string; base?: string; portal?: string }> } | undefined;
const sourceOf = (id: string) => MAP?.sources?.find((source) => source.sourceId === id);
const HEALTH = sourceOf('healthdata-gov');
const RECORD = sourceOf('nyc-record');
const nameOf = (source: { sourceId: string; displayName: string } | undefined) => (source ? readerSourceName(source) : '(no source in the served map)');

const cases = [
  { label: 'nyc-record', sourceId: 'nyc-record', alias: 'nyc_record', source: () => RECORD },
  { label: 'healthdata-gov', sourceId: 'healthdata-gov', alias: 'healthdata_gov', source: () => HEALTH },
] as const;

test('F1 (red): the picker\'s answer carries the sources map, and it holds both packs', () => {
  assert.ok(MAP && Array.isArray(MAP.sources), `the picker's answer carries no sourceMap: keys ${JSON.stringify(Object.keys(answer))}`);
  assert.equal(HEALTH?.base, 'socrata', 'healthdata-gov is a Socrata pack of the served map');
  assert.equal(HEALTH?.portal, 'healthdata.gov');
  assert.equal(RECORD?.base, 'socrata', 'nyc-record is a Socrata pack of the served map');
  assert.equal(served.loadedRouterServed(), false, 'premise: the browser state holds no loaded router');
});

for (const c of cases) {
  const toolName = `${c.alias}__get_data`;

  test(`F1 (${c.label}): names read the file's name (readerServerName, displayNameForSource, hitNames, sourceReaderName, loadAliasReaderName)`, () => {
    const name = nameOf(c.source());
    assert.equal(readerServerName({ url: 'https://example.test/mcp', name: c.sourceId }), `${name} (example.test)`);
    assert.equal(dataSources.displayNameForSource(c.sourceId), name);
    assert.deepEqual(hitNames([c.sourceId]), [name]);
    assert.equal(chooser.sourceReaderName(c.sourceId, c.alias), name);
    assert.equal(chooser.loadAliasReaderName(c.alias), name);
  });

  test(`F1 (${c.label}): a tool name reads its source, its upstream name and its pack (resolvers, toolSpanNames, packFilterOf, packSourceOfId)`, () => {
    const source = c.source();
    assert.equal(dataSources.appToolSourceResolver(toolName), c.sourceId);
    assert.equal(dataSources.resolveToolSource({ name: toolName, args: {} }, undefined), c.sourceId);
    assert.equal(operationTypes.upstreamToolName(toolName), 'get_data');
    assert.equal(operationTypes.sourceIdForToolName(toolName), c.sourceId);
    assert.deepEqual(operationTypes.toolSpanNames(toolName, c.sourceId), { upstreamName: 'get_data', alias: c.alias, serverId: source?.id });
    assert.equal(packFilterOf(toolName)?.packId, source?.id, 'the pack\'s filter');
    assert.equal(chooser.packSourceOfId(source?.id), c.sourceId);
  });

  test(`F1 (${c.label}): the load's progress, result, reason and step lines name the pack (B3-L28)`, () => {
    const name = nameOf(c.source());
    const args = { alias: c.alias };
    assert.equal(streaming.formatToolProgress('load_source', args), `Loading the ${name} source`);
    assert.match(streaming.formatToolResult(args, undefined, 'load_source', 'loaded') ?? '', new RegExp(`Loaded the ${escape(name)} source`));
    assert.match(streaming.generateToolReason(args, 'load_source'), new RegExp(`to load the ${escape(name)} source`));
    // The breadcrumb keeps today's template, which cuts every source's name at 22 characters.
    assert.equal(streaming.buildBreadcrumbLabel({ name: 'load_source', args }), `Load ${name.length <= 22 ? name : `${name.slice(0, 21)}\u2026`}`);
  });

  test(`F1 (${c.label}): a data call's progress line reads as the pack inside the eight's`, () => {
    const args = { type: 'query', dataset_id: 'abcd-1234', query: 'SELECT count(*)' };
    assert.equal(streaming.formatToolProgress(toolName, args), streaming.formatToolProgress('nyc_record__get_data', args));
  });

  test(`F1 (${c.label}): the notebook's load note states a load the record says succeeded as loaded (B3-L29)`, () => {
    const cell = renderDiscoverySummaryCell([{ name: 'load_source', args: { alias: c.alias }, operationType: 'load_source', loadOutcome: 'loaded' }] as never);
    const note = (Array.isArray(cell?.source) ? cell!.source.join('') : String(cell?.source ?? '')).split('### Sources loaded')[1] ?? '';
    assert.match(note, new RegExp(`- \`${c.alias}\`: loaded`), note);
    assert.doesNotMatch(note, /nothing loaded/, note);
  });
}

test('F1: an alias the site does not list now, whose record says it loaded, reads B3-L30; one the record does not say loaded reads that nothing loaded', () => {
  const render = (loadOutcome: string) => {
    const cell = renderDiscoverySummaryCell([{ name: 'load_source', args: { alias: 'a_source_since_removed' }, operationType: 'load_source', loadOutcome }] as never);
    return (Array.isArray(cell?.source) ? cell!.source.join('') : String(cell?.source ?? '')).split('### Sources loaded')[1] ?? '';
  };
  const loaded = render('loaded');
  assert.match(loaded, /- a source this site does not list now: loaded/, loaded);
  assert.ok(!loaded.includes('a_source_since_removed'), 'the alias the site does not list is echoed');
  assert.match(render('not-offered'), /- a request that named no source on this site's list: nothing loaded/);
});

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
