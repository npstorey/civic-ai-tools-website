// S6 B3, S4/S5 with R4 (npstorey/civic-ai-tools#346; contract r2 §4, "S4/S5, the five pages, with R4"; r1 §2 F7).
//
// THE CRITERION. About, directory, learn, project and privacy each build and serve at the hundred. On a failed inventory
// check only: each ƒ page answers in B3-L27, through an error boundary or `/privacy`'s catch (the section form where only
// a section is replaced); each ○ page's build fails closed, and a test says so.
//
// WHICH APPLIES (the build's route table at this branch): about ○ (ISR, 1h), directory ○ (ISR, 1h), learn ○, project ○,
// privacy ƒ (`force-dynamic`). The inventory file is bundled and checked against a constant at module load, so a failed
// check is decided at build: a ○ page's prerender throws and `next build` fails, and an ISR revalidation renders with the
// same bundled file. `/privacy` is rendered per request; on a failed check its catch replaces the one section that reads
// the inventory, "Each data source", with B3-L27's section form, and the rest of the page renders.
//
// WHAT IS DRIVEN. The real page components on the surface harness (each page function called and awaited, the element it
// resolves to mounted, as `(marketing)/marketing-pages.test.ts` does), at the hundred (every source configured, the seam
// removed), with the check passing, and with the file's document changed by ONE byte through the loader's test hook.
//
// WHAT MAKES IT ABLE TO FAIL. With the check passing every page is asserted to carry NO B3-L27 (page or section form) and
// to list the hundred's sources, so a page that rendered through the catch always fails. On the failed check `/privacy`
// must carry the section form inside "Each data source", and keep a section that reads no inventory ("How this page is
// written"), so a page-wide replacement or a throw fails.
//
// RED at the head before this item: one changed byte makes `/privacy` throw at `page.tsx:201`.
//
// BLIND SPOTS, stated. Node, not `next build`: that a ○ page's prerender throw fails the build is Next's documented
// behaviour, not driven here; the gate's `npm run build` shows all five emitted with the check passing.
//
// Run with: npm test

import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as nodeModule from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { ReactElement } from 'react';
import { CONSENT_SURFACE_STUBS, h, mount, registerSurfaceHooks, NEXT_LINK_STUB, SRC, type Surface } from '../components/sources/surface-test-harness.ts';

const REPO = path.resolve(SRC, '..');
const DATA_DIR = path.join(REPO, 'data');
const { registerHooks } = nodeModule as unknown as {
  registerHooks(hooks: {
    load?: (url: string, context: unknown, nextLoad: (url: string, context?: unknown) => { format: string; source?: string }) => { format: string; source?: string; shortCircuit?: boolean };
  }): void;
};
registerHooks({
  load(loadUrl, context, nextLoad) {
    if (loadUrl.startsWith('file:')) {
      const file = fileURLToPath(loadUrl);
      if (file.startsWith(DATA_DIR + path.sep) && file.endsWith('.json')) {
        return { format: 'module', source: `export default ${fs.readFileSync(file, 'utf8')};`, shortCircuit: true };
      }
    }
    return nextLoad(loadUrl, context);
  },
});
registerSurfaceHooks({
  'next/link': NEXT_LINK_STUB,
  'next/script': 'export default function Script() { return null; }',
  // The directory page's client parts read the router and the session; the harness's stubs, as the consent surfaces use them.
  'next/navigation': CONSENT_SURFACE_STUBS['next/navigation'],
  'next-auth/react': CONSENT_SURFACE_STUBS['next-auth/react'],
});

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;

const { ENV_SPEC } = (await import(pathToFileURL(path.join(REPO, 'scripts', 'preflight-env.mjs')).href)) as { ENV_SPEC: { name: string }[] };
for (const name of [...ENV_SPEC.map((row) => row.name), 'http_proxy', 'https_proxy', 'no_proxy']) delete process.env[name];
Object.assign(process.env, {
  RATE_LIMIT_SECRET: 'fixture',
  SOCRATA_MCP_URL: 'https://socrata.fixture.example/mcp',
  DATA_COMMONS_MCP_URL: 'https://dc.fixture.example/mcp',
  DATA_COMMONS_API_KEY: 'fixture',
  BOSTON_OPENCONTEXT_MCP_URL: 'https://boston.fixture.example/mcp',
  CKAN_MCP_URL: 'https://ckan.fixture.example/mcp',
  NYC_CHARTER_HOSTING: 'sandbox',
  NYC_CHECKBOOK_HOSTING: 'sandbox',
  NYS_LEGISLATION_HOSTING: 'sandbox',
  NYS_LEGISLATION_API_KEY: 'fixture',
  EXECUTOR_DRIVER: 'vercel-sandbox',
});
// No request leaves: the directory falls back to its bundled snapshot, as on a failed fetch.
globalThis.fetch = (async () => { throw new TypeError('fetch failed'); }) as typeof fetch;

const inventory = await load('lib/mcp/inventory.ts');
const { buildFlowsStatement } = await load('lib/flows/statement.ts');
const { buildPrivacySections } = await load('lib/privacy-facts.ts');
const { getDirectoryData } = await load('lib/mcp/directory-data.ts');
const { sourcesSentence } = await load('lib/flows/sources-sentence.ts');

type PageFn = () => ReactElement | Promise<ReactElement>;
const PAGES: Record<string, { fn: PageFn; kind: 'static' | 'dynamic' }> = {
  '/about': { fn: (await load('app/(marketing)/about/page.tsx')).default as PageFn, kind: 'static' },
  '/directory': { fn: (await load('app/(marketing)/directory/page.tsx')).default as PageFn, kind: 'static' },
  '/learn': { fn: (await load('app/(marketing)/learn/page.tsx')).default as PageFn, kind: 'static' },
  '/project': { fn: (await load('app/(marketing)/project/page.tsx')).default as PageFn, kind: 'static' },
  '/privacy': { fn: (await load('app/(app)/privacy/page.tsx')).default as PageFn, kind: 'dynamic' },
};

// --- B3-L27, byte for byte (R4) ------------------------------------------------------------------------------------------

const L27_REST = "because this site's list of data sources did not pass its check. It stays unavailable until the site is updated.";
const L27_PAGE = `This page cannot be shown, ${L27_REST}`;
const L27_SECTION = `This section cannot be shown, ${L27_REST}`;

const FILE = path.join(SRC, 'lib', 'mcp', 'inventory', 'civic-inventory.2026-12-10.2.json');
const RAW = fs.readFileSync(FILE, 'utf8');
assert.ok(RAW.includes('Chicago Open Data'), 'premise: the file names "Chicago Open Data"');
const CHANGED = JSON.parse(RAW.replace('Chicago Open Data', 'Chicagp Open Data'));
const FAIL = () => inventory.setInventoryForTests({ document: CHANGED });

const mounted: Surface[] = [];
afterEach(() => {
  for (const s of mounted.splice(0)) s.unmount();
  inventory.setInventoryForTests(null);
});
async function render(route: string): Promise<Surface> {
  const element = await PAGES[route].fn();
  const s = await mount(h(() => element, {}));
  mounted.push(s);
  return s;
}

// --- At the hundred, the check passing --------------------------------------------------------------------------------------

test('S4/S5: each page\'s data path builds at the hundred (buildFlowsStatement, buildPrivacySections, getDirectoryData, sourcesSentence)', async () => {
  const statement = await buildFlowsStatement();
  assert.equal(statement.sources.length, 99);
  const sections = buildPrivacySections(null) as Array<{ id: string }>;
  assert.ok(sections.some((s) => s.id === 'consent-4'), 'no "Each data source" section');
  const directory = await getDirectoryData();
  assert.ok(directory.servers.length > 0);
  assert.equal(typeof sourcesSentence(statement.sources), 'string');
});

for (const route of Object.keys(PAGES)) {
  test(`S4/S5: ${route} renders at the hundred with the check passing, and carries no B3-L27`, async () => {
    const text = (await render(route)).text();
    assert.ok(text.length > 200, `${route} rendered almost nothing: ${text.slice(0, 200)}`);
    assert.ok(!text.includes(L27_PAGE) && !text.includes(L27_SECTION), `${route} renders through the integrity catch with the check passing`);
  });
}

// F12 (R2 = B): about, learn and project print B3-L33 at the hundred (CKAN set: 99 and six others).
for (const route of ['/about', '/learn', '/project']) {
  test(`F12: ${route} prints B3-L33 at the hundred`, async () => {
    const text = (await render(route)).text();
    assert.ok(
      text.includes('This site can answer from 99 data sources. Of these, 93 are reached through Socrata. The others are Data Commons; Boston OpenContext; NYC Charter, Laws and Rules; NYC Checkbook; NYS Open Legislation; and CKAN. Data source settings lists all 99.'),
      `${route} does not print B3-L33`,
    );
    assert.ok(!text.includes('This site answers from 99 data sources'), `${route} still names every source`);
  });
}

test('S4/S5: /privacy at the hundred lists the hundred\'s sources (one pack outside the eight among them)', async () => {
  const text = (await render('/privacy')).text();
  assert.ok(text.includes('Chicago Open Data'), 'the privacy page does not list a pack of the hundred');
});

// --- On a failed check --------------------------------------------------------------------------------------------------------

test('R4: on a failed check /privacy answers: "Each data source" reads B3-L27\'s section form, and the rest of the page renders', async () => {
  FAIL();
  let s: Surface;
  try {
    s = await render('/privacy');
  } catch (error) {
    assert.fail(`/privacy threw on the failed check: ${(error as Error).name}: ${(error as Error).message}`);
  }
  const text = s.text();
  assert.ok(text.includes(L27_SECTION), `no B3-L27 section form: ${text.slice(0, 400)}`);
  assert.ok(!text.includes(L27_PAGE), 'the page form, where only a section is replaced');
  assert.equal(text.split(L27_SECTION).length - 1, 1, 'B3-L27 printed more than once');
  // "How this page is written" renders under every configuration ("Who runs this site" is left out with no operator set).
  assert.ok(text.includes('How this page is written'), 'a section that reads no inventory is missing');
  assert.ok(text.includes('Each data source') || s.elements().some((el) => el.type === 'section' && el.props.id === 'consent-4'), 'the replaced section lost its place');
  assert.ok(!text.includes('Chicagp Open Data') && !text.includes('Chicago Open Data'), 'a source of the failed file is listed');
  const section = s.elements().find((el) => el.type === 'section' && el.props.id === 'consent-4');
  assert.ok(section, 'no "Each data source" section');
});

for (const route of ['/about', '/directory', '/learn', '/project']) {
  test(`R4: on a failed check the ○ page ${route} fails closed: its render throws the inventory error, so its prerender fails the build`, async () => {
    FAIL();
    await assert.rejects(async () => { await PAGES[route].fn(); }, (error: Error) => error instanceof inventory.InventoryIntegrityError);
  });
}
