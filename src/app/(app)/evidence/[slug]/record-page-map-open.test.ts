// OF4 criterion 1, the seat's R2 (Sprint OF-1, website #810): a withdrawn analysis's page shows no button that opens its
// map on the map provider's site. The map itself stays, as every part of a withdrawn analysis does ("The original
// content and cryptographic proofs are preserved below for transparency"); only the send is not offered.
//
// THE PREDICATE is the one the page already reads for its withdrawal banner: `resolveRecordAttestations(...)`
// (`src/lib/evidence/lifecycle.ts`), whose `lifecycle.status === 'withdrawn'` the publish route also refuses on. It is
// NOT stubbed here: the real resolver runs, over a stubbed database that answers its attestation query with no rows, so
// it reads the legacy `withdrawnAt` / `reinstatedAt` columns (spec §8.10.4). The signed-chain path's ordering
// (withdraws, reinstates, re-withdraws: latest wins) is verify-core's, pinned in `src/lib/evidence/verify.test.ts`.
//
// HOW IT IS DRIVEN. The page's default export rendered to static markup under `node --test`, with the module hooks
// `record-page-data-sources.test.ts` uses, inside the root layout's `OutputFormatProvider` offering the map format with
// `mapSend` (the setting on and a site origin set). The package is built by the real packager and carries a drawn map.
//
// WHAT MAKES IT ABLE TO FAIL. The three rows differ only in the lifecycle columns. The active and the reinstated rows
// show the button, so a page that dropped it everywhere fails; the withdrawn row renders its banner and its map's table,
// so a page that hid the whole map, or rendered nothing, fails the premise rather than passing.
//
// A CLAIM CHECKED IN NODE, NOT IN A BROWSER: the server-rendered markup.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as nodeModule from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { createElement, type ComponentType, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SessionProvider } from 'next-auth/react';

interface ResolveResult { url: string; format?: string | null; shortCircuit?: boolean }
interface LoadResult { format: string; source?: string; shortCircuit?: boolean }
type NextResolve = (specifier: string, context?: unknown) => ResolveResult;
type NextLoad = (url: string, context?: unknown) => LoadResult;
const { registerHooks } = nodeModule as unknown as {
  registerHooks(hooks: {
    resolve?: (specifier: string, context: unknown, nextResolve: NextResolve) => ResolveResult;
    load?: (url: string, context: unknown, nextLoad: NextLoad) => LoadResult;
  }): void;
};

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, '..', '..', '..', '..');

// --- Module hooks (as record-page-data-sources.test.ts; the lifecycle resolver is the real one) ---------------------

const STUB_PREFIX = 'file:///of4-r2-page-stub/';
const STUB_SOURCE: Record<string, string> = {
  // `limit()` answers the next queued row (the record, then its creator). The lifecycle resolver awaits its attestation
  // query without a limit; that await answers no attestation rows, so the resolver reads the legacy columns.
  '@/lib/db': `
    const chain = {
      from() { return chain; },
      where() { return chain; },
      async limit() { return (globalThis.__of4r2Rows ?? []).shift() ?? []; },
      then(resolve, reject) { return Promise.resolve([]).then(resolve, reject); },
    };
    export const db = { select() { return chain; } };`,
  '@/lib/storage': `export async function getPackage() { return globalThis.__of4r2Package ?? null; }`,
  '@/lib/evidence/adversarial-eval': `export async function loadEvaluationViews() { return []; }`,
  '@/lib/evidence/sealed-access': `export async function sessionUserIsCreator() { return true; }`,
  'next/headers': `
    export async function headers() {
      const h = { host: 'records.example.test', 'x-forwarded-proto': 'https' };
      return { get(name) { return h[name] ?? null; } };
    }`,
};

function firstFile(candidates: string[]): string | null {
  for (const candidate of candidates) {
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch { /* next candidate */ }
  }
  return null;
}

function candidatesFor(base: string): string[] {
  return [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')];
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.prototype.hasOwnProperty.call(STUB_SOURCE, specifier)) {
      return { url: `${STUB_PREFIX}${encodeURIComponent(specifier)}.mjs`, format: 'module', shortCircuit: true };
    }
    if (specifier === 'next/navigation' || specifier === 'next/link' || specifier === 'next/server') {
      return nextResolve(`${specifier}.js`, context);
    }
    if (specifier.startsWith('@/')) {
      const found = firstFile(candidatesFor(path.join(SRC, specifier.slice(2))));
      if (found === null) throw new Error(`OF4 R2 page hook: cannot resolve ${specifier}`);
      return { url: pathToFileURL(found).href, shortCircuit: true };
    }
    const parent = (context as { parentURL?: string }).parentURL;
    if (specifier.startsWith('.') && parent?.startsWith('file:') && fileURLToPath(parent).startsWith(SRC)) {
      const found = firstFile(candidatesFor(path.resolve(path.dirname(fileURLToPath(parent)), specifier)));
      if (found !== null) return { url: pathToFileURL(found).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(loadUrl, context, nextLoad) {
    if (loadUrl.startsWith(STUB_PREFIX)) {
      const key = decodeURIComponent(loadUrl.slice(STUB_PREFIX.length).replace(/\.mjs$/, ''));
      return { format: 'module', source: STUB_SOURCE[key], shortCircuit: true };
    }
    if (loadUrl.startsWith('file:')) {
      const file = fileURLToPath(loadUrl);
      if (file.startsWith(SRC) && /\.tsx?$/.test(file)) {
        const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
          fileName: file,
          compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
        });
        return { format: 'module', source: out.outputText, shortCircuit: true };
      }
    }
    return nextLoad(loadUrl, context);
  },
});

const globals = globalThis as unknown as Record<string, unknown>;
globals.fetch = async (input: unknown) => {
  throw new Error(`OF4 R2 page test: no network (${String(input)})`);
};

// --- The package: built by the real packager, carrying a drawn map ---------------------------------------------------

const { REFERENCE_IDENTITY_ENV } = (await import('@/lib/evidence/reference-identity-fixture')) as {
  REFERENCE_IDENTITY_ENV: Record<string, string>;
};
process.env.PUBLISHER_KEY_ID = 'platform:test-suite-kid';
process.env.EVIDENCE_KEY_ID = 'platform:test-suite-kid';
for (const [name, value] of Object.entries(REFERENCE_IDENTITY_ENV)) process.env[name] ??= value;

const { buildEvidencePackage } = (await import('@/lib/evidence/packager')) as unknown as {
  buildEvidencePackage: (input: Record<string, unknown>) => { pkg: Record<string, unknown> & { extensions?: Record<string, unknown>; queries?: unknown[] } };
};
const { OUTPUT_FORMAT_EXTENSION_KEY } = (await import('@/lib/output-format/registry')) as unknown as { OUTPUT_FORMAT_EXTENSION_KEY: string };
const WORDS = (await import('@/lib/output-format/map-words')) as unknown as Record<string, unknown>;
const { OutputFormatProvider } = (await import('@/components/OutputFormatProvider')) as unknown as {
  OutputFormatProvider: ComponentType<{ value: unknown; children?: ReactNode }>;
};

const START_SEC = 1_760_000_000;
const NANOS = '000000000';
function mapRunTrace(): Record<string, unknown> {
  const attrs = (entries: Record<string, string>) => Object.entries(entries).map(([key, stringValue]) => ({ key, value: { stringValue } }));
  const root = {
    traceId: 'of4r2000of4r2000of4r2000of4r2000', spanId: 'of4r2000root0000', name: 'analysis', kind: 1,
    startTimeUnixNano: `${START_SEC}${NANOS}`, endTimeUnixNano: `${START_SEC + 30}${NANOS}`, attributes: [], events: [], status: { code: 1 },
  };
  const span = (spanId: string, offset: number, entries: Record<string, string>) => ({
    traceId: root.traceId, spanId, parentSpanId: root.spanId, name: 'mcp_tool_call', kind: 1,
    startTimeUnixNano: `${START_SEC + offset}${NANOS}`, endTimeUnixNano: `${START_SEC + offset + 1}${NANOS}`,
    attributes: attrs(entries), events: [], status: { code: 1 },
  });
  return {
    resourceSpans: [{ resource: { attributes: [] }, scopeSpans: [{ scope: { name: 'test', version: '1' }, spans: [
      root,
      span('of4r2000call0001', 1, { 'tool.name': 'socrata__get_data', 'tool.operation_type': 'query', 'tool.arguments': JSON.stringify({ type: 'query', dataset_id: 'pts1-0001', query: 'SELECT *' }) }),
      span('of4r2000call0002', 3, { 'tool.name': 'present_result', 'tool.operation_type': 'present_result', 'tool.present_outcome': 'accepted', 'tool.arguments': JSON.stringify({ result: 1, label: 'complaint_type' }) }),
    ] }] }],
  };
}

const feature = (id: string, lon: number, lat: number, name: string) => ({ type: 'Feature', id, geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { name } });
const DRAWN_EXT = {
  preset: { id: 'plain-map', version: '1' },
  outcome: { drawn: true },
  counts: { returned: 5, drawn: 3, withoutLocation: 2, beyondCap: 0 },
  map: {
    name: 'The 3 mapped rows from dataset pts1-0001', description: '', basemap: null, extent: { zoom: { mode: 'range', min: 0, max: 22 } }, view: null, legend: null,
    features: [feature('1', -73.990001, 40.712801, 'Noise'), feature('2', -73.980003, 40.720002, 'Heat'), feature('4', -73.950004, 40.750005, 'Rodent')],
  },
};

const BUILT = buildEvidencePackage({
  trace: mapRunTrace(),
  prompt: 'Where do the complaints cluster?',
  output: 'The complaints cluster in three places.',
  toolCalls: [
    { name: 'socrata__get_data', args: { type: 'query', dataset_id: 'pts1-0001', query: 'SELECT *' }, resultSummary: { rows: 5, columns: 4 } },
    { name: 'present_result', args: { result: 1, label: 'complaint_type' } },
  ],
  model: 'openai/gpt-4o',
  tokenUsage: { promptTokens: 10, completionTokens: 5 },
  promptVisibility: 'full_text',
  title: 'A map run',
  summary: 'A map run.',
}).pkg;
const MAP_PACKAGE = { ...structuredClone(BUILT), extensions: { ...(BUILT.extensions ?? {}), [OUTPUT_FORMAT_EXTENSION_KEY]: DRAWN_EXT } };

// --- Render ----------------------------------------------------------------------------------------------------------

type Lifecycle = { withdrawnAt: Date | null; withdrawnReason: string | null; reinstatedAt: Date | null; reinstatedReason: string | null };
const ACTIVE: Lifecycle = { withdrawnAt: null, withdrawnReason: null, reinstatedAt: null, reinstatedReason: null };
const WITHDRAWN: Lifecycle = { withdrawnAt: new Date('2026-11-01T00:00:00.000Z'), withdrawnReason: 'OF4R2-WITHDRAWN', reinstatedAt: null, reinstatedReason: null };
const REINSTATED: Lifecycle = { withdrawnAt: new Date('2026-11-01T00:00:00.000Z'), withdrawnReason: 'OF4R2-WITHDRAWN', reinstatedAt: new Date('2026-11-05T00:00:00.000Z'), reinstatedReason: 'OF4R2-REINSTATED' };

function row(slug: string, lifecycle: Lifecycle) {
  return {
    id: `id-${slug}`, slug, title: `TITLE-${slug}`, summary: `SUMMARY-${slug}`, creatorId: 'creator-1',
    model: 'openai/gpt-4o', promptHash: 'x', promptVisibility: 'full_text', jurisdiction: 'NYC', civicContext: null,
    contentProfile: null, captureMethod: 'chat-flow-stream', verificationStatus: 'unverified', consistencyClassification: null,
    visibility: 'public', isPublic: true, basePackageSignature: 'sig', basePackageHash: 'a'.repeat(64), basePackageStorageKey: `k-${slug}`,
    ...lifecycle, createdAt: new Date('2026-10-17T12:00:00.000Z'),
  };
}
const CREATOR = { id: 'creator-1', displayName: 'CREATOR', githubProfileUrl: null, githubId: null };

/** The root layout's provider with the setting on and a site origin set: the map format carries `mapSend`. */
const OFFERED = [{ id: 'plain-map', version: '1', label: 'Map', kind: 'map', mapSend: true }];

const { default: EvidencePage } = (await import('./page.tsx')) as unknown as {
  default: (props: { params: Promise<{ slug: string }> }) => Promise<ReactElement>;
};

async function render(slug: string, lifecycle: Lifecycle): Promise<string> {
  globals.__of4r2Rows = [[row(slug, lifecycle)], [CREATOR]];
  globals.__of4r2Package = structuredClone(MAP_PACKAGE);
  const element = await EvidencePage({ params: Promise.resolve({ slug }) });
  const Session = SessionProvider as unknown as ComponentType<{ session: null; children?: ReactNode }>;
  return renderToStaticMarkup(createElement(OutputFormatProvider, { value: OFFERED }, createElement(Session, { session: null }, element)));
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/'/g, '&#x27;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const BANNER = 'This analysis was withdrawn by the author on';
/** S1 and S2 as ruled (G0b, the owner's OA-1703); S2's first sentence links to the privacy page's statement about the send. */
const RULED_BUTTON = 'Open this map on Squidmaps';
const RULED_SEND = 'This sends Squidmaps the points and labels shown here, not the question.';
const RULED_LIFETIME = 'The map there is temporary unless you save it to an account on Squidmaps. Squidmaps sets how long it lasts. Anyone with the Squidmaps link can see the map until it expires.';
function words(): { button: string; send: string; line: string } {
  assert.equal(WORDS.MAP_OPEN_BUTTON, RULED_BUTTON, 'map-words.ts does not hold S1 as ruled');
  assert.equal(WORDS.MAP_OPEN_LINE_SEND, RULED_SEND, 'map-words.ts does not hold S2\'s first sentence as ruled');
  assert.equal(WORDS.MAP_OPEN_LINE_LIFETIME, RULED_LIFETIME, 'map-words.ts does not hold S2\'s other three sentences as ruled');
  return { button: RULED_BUTTON, send: RULED_SEND, line: `<a href="/privacy#recipient-map-provider">${esc(RULED_SEND)}</a> ${esc(RULED_LIFETIME)}` };
}

// --- Criterion 1 (R2, red): the button on a record page, by the record's lifecycle -----------------------------------

for (const [name, slug, lifecycle] of [
  ['an analysis never withdrawn', 'of4r2-active', ACTIVE],
  ['an analysis withdrawn and then reinstated', 'of4r2-reinstated', REINSTATED],
] as const) {
  test(`OF4 criterion 1 (R2, red): the page of ${name} shows the map's button and its line`, async () => {
    const w = words();
    const html = await render(slug, lifecycle);
    assert.ok(html.includes('data-part="map-table"'), 'premise: the page rendered the record\'s map');
    assert.ok(!html.includes(BANNER), 'premise: the page shows a withdrawal banner');
    assert.match(html, new RegExp(`<button[^>]*data-part="map-open"[^>]*>${esc(w.button)}</button>`), 'the button does not show');
    assert.ok(html.includes(`>${w.line}<`), 'the line beside the button does not show');
  });
}

test('OF4 criterion 1 (R2, red): the page of a withdrawn analysis keeps its map and shows no button and no line', async () => {
  const w = words();
  const html = await render('of4r2-withdrawn', WITHDRAWN);
  assert.ok(html.includes(BANNER), 'premise: the page does not read the record as withdrawn');
  assert.ok(html.includes('data-part="map-table"'), 'premise: the withdrawn analysis\'s map is not shown');
  assert.ok(!html.includes('data-part="map-open'), 'a withdrawn analysis\'s page shows the map\'s button');
  assert.ok(!html.includes(esc(w.send)), 'a withdrawn analysis\'s page shows the line beside the button');
});
