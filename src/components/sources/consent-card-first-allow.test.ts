// S4 W2c (npstorey/civic-ai-tools#335): what the first-consent card's Allow enables, and what the card says about it.
// Criteria B6b, N7 and A9, as the second sitting's C7 C moves them (hub #335 comment 7226362407):
//   - on a site that can ask at the pause, a first Allow writes Socrata and CKAN enabled and every other source not
//     answered yet, and the card says so after its effect sentence (S138[2], then S139[2], with the directory's counts);
//   - a source the reader disabled in Settings first is not listed, and is written as the reader set it;
//   - a source the first Allow enables is not marked as set on its own (premise 7);
//   - a reader with stored states keeps them, and is not asked again;
//   - on a site that cannot ask, the defaults are as before, and the card's added line is S44, in its four forms.
//
// WHAT IS DRIVEN. The real card on the surface harness, signed out (the cookie), reading and writing through the REAL
// `/api/flows`, `/api/sources/consent` and decision handlers. Production's seven sources (CKAN among them), and the
// manifest's eight on a site that cannot ask; the 200-source fixture through the statement's test hook (A14).
//
// THE SHAPES THAT CAN FAIL. The list is read off the rendered card and compared with what the route stored after the
// click, so a card that named a source the write did not enable (or the reverse) fails. The reader who disabled CKAN
// first is the shape in which a list read from the defaults, and not from the states Allow writes, names a source
// the write leaves disabled. The counts are read from the directory's own lists.
//
// RED AT THE BASE (7ef41d4): every source starts not answered yet where the site can ask, the card names no source and
// counts none, and on a site that cannot ask it has no added line.
//
// S4 W4 FIX ROUND 1, F-1 (hub #335, the seat's ruling on 7395020453): the lead says "core" only when the card's list is
// exactly the first-Allow sources this site configures, compared as a set; any other list takes S138's ruled form, as
// at main 587183a. Its cases: R1, a consent asked again with another stored list; R2, a first consent after a change
// in Settings, (a) a third source enabled and (b) CKAN disabled and another enabled, the core set's count; R3, a site
// that configures only Socrata of the two; R4, the subset, Socrata alone after the reader disabled CKAN. R2 (b) is the
// shape a count comparison cannot tell from the core set, and R3 the shape an unfiltered comparison cannot.
// RED AT 82dea3c: the lead says "core" over every list, so R1, R2 (a), R2 (b) and R4 fail there; R3 and the two
// "core" cases pass there, and the fix round's two mutations show that R3 and R2 (b) can fail.
//
// Run with: npm test

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ComponentType } from 'react';
import {
  CONSENT_SURFACE_STUBS,
  SRC,
  h,
  installFetch,
  mount,
  registerSurfaceHooks,
  sessions,
  textOf,
  type HostElement,
  type Surface,
} from './surface-test-harness.ts';
import { FAKE_VERCEL_KV_MODULE, FakeDecisionKv } from '../../lib/sources/decision-store-for-tests.ts';
import { within } from '../ui/ui-test-helpers.ts';

registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS, '@vercel/kv': FAKE_VERCEL_KV_MODULE, 'next/script': 'export default function Script() { return null; }' });

for (const name of [
  'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'NYS_LEGISLATION_API_KEY', 'DATA_COMMONS_MCP_URL',
  'DATA_COMMONS_API_KEY', 'BOSTON_OPENCONTEXT_MCP_URL', 'CKAN_MCP_URL', 'MODEL_API_BASE_URL', 'VERCEL_ENV', 'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET', 'OIDC_ISSUER', 'NEXT_PUBLIC_ANALYTICS_SERVICE', 'NEXT_PUBLIC_ANALYTICS_ID',
  'APP_HOST', 'NEXTAUTH_URL', 'SITE_DEPLOYMENT_GUIDE_URL', 'NEXT_PUBLIC_CAPTURE_TRACES', 'DATABASE_URL', 'SOURCE_ROUTING',
]) delete process.env[name];
// Production's seven (as W1's driven suite configures them).
process.env.SOCRATA_MCP_URL = 'https://socrata.fixture.example';
process.env.DATA_COMMONS_MCP_URL = 'https://dc.fixture.example/mcp';
process.env.NYC_CHARTER_HOSTING = 'sandbox';
process.env.NYC_CHECKBOOK_HOSTING = 'sandbox';
process.env.NYS_LEGISLATION_HOSTING = 'sandbox';
process.env.NYS_LEGISLATION_API_KEY = 'fixture-key';
process.env.CKAN_MCP_URL = 'https://ckan.fixture.example/mcp';
process.env.KV_REST_API_URL = 'https://kv.fixture.example';
process.env.KV_REST_API_TOKEN = 'fixture-kv';
process.env.EXECUTOR_DRIVER = 'none';
process.env.RATE_LIMIT_SECRET = 'fixture';
(globalThis as unknown as { __w2DecisionKv: FakeDecisionKv }).__w2DecisionKv = new FakeDecisionKv();

const ORIGIN = 'https://site.fixture.example';

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
// E8 (S6 B3): the subject is the card's first-allow marker, written at production's seven; not the count.
(await load('lib/mcp/inventory-test-helpers.ts')).admitTheEight();
const Card = (await load('components/sources/ConsentCard.tsx')).default as ComponentType<Record<string, unknown>>;
const consentStore = await load('components/sources/useSourceConsent.ts');
const flowsRoute = await load('app/api/flows/route.ts');
const consentRoute = await load('app/api/sources/consent/route.ts');
const decisionRoute = await load('app/api/sources/consent/decision/route.ts');
const flows = await load('lib/flows/statement.ts');
const groups = await load('lib/sources/reader-groups.ts');
// The directory's counts are the portal lists' lengths (`getPortalCounts`, `src/lib/mcp/portal-data.ts`), read here from
// the same two files, since the harness loads JSON only from under `src/`.
const portalList = (name: string) => JSON.parse(fs.readFileSync(path.join(SRC, '..', 'data', 'portals', `${name}.json`), 'utf8')) as unknown[];
const fixture = JSON.parse(fs.readFileSync(path.join(SRC, 'lib', 'sources', 'fixtures', 'manifest-200.json'), 'utf8')) as { addresses: Record<string, string>; entries: Mod[] };

// --- The words -----------------------------------------------------------------------------------------------------------

// Taken (planning's W2 words lists, byte for byte).
const S85 = 'Allow sends your question to the AI provider. It sends the searches the AI writes to data sources that are enabled or that you enable when asked.';
const S107 = 'Choose which data sources to enable, or withdraw consent, in Data source settings.';
// Moved by S4 W4-B (K6 = A): "core".
const S138_2 = { lead: 'Allow also enables these two core data sources:', names: ['Socrata', 'CKAN'] };
const S139_2 = "This site's directory lists 364 Socrata portals and 1,947 CKAN portals.";
const S44 = {
  1: 'Allow enables six of this site\'s eight data sources.',
  2: 'Allow enables 197 of this site\'s 200 data sources.',
  all: 'Allow enables all eight of this site\'s data sources.',
  none: 'Allow enables none of this site\'s eight data sources.',
};
// Drafted by S4 W2c for the words check and the owner's gate (no ruled form): S138 for one source, and S139 for the
// list a reader who disabled CKAN first is left with (S139[1]'s words, option B's form).
// Moved by S4 W4-B (K6 = A): "this core data source:". Since F-1, only where Socrata is the one first-Allow source the
// site configures (R3).
const S138_ONE = { lead: 'Allow also enables this core data source:', names: ['Socrata'] };
// S138's ruled forms, as at main 587183a (`copy.ts:486` there): every list that is not the site's first-Allow set (F-1).
const S138_RULED = {
  one: 'Allow also enables this data source:',
  two: 'Allow also enables these two data sources:',
  three: 'Allow also enables these three data sources:',
};
const S139_SOCRATA = "This site's directory lists 364 Socrata portals.";
// Kept.
const FULL_STATEMENT = 'The privacy page has the full statement.';
// Removed by NB-2 C (S65).
const S65 = 'An analytics service counts page visits. The privacy page names it and says how to object.';

const SEVEN = ['socrata', 'data-commons', 'nyc-charter', 'nyc-checkbook', 'nyc-record', 'nys-legislation', 'ckan-server'];
const NAMES: Record<string, string> = { socrata: 'Socrata', 'ckan-server': 'CKAN', 'nyc-charter': 'NYC Charter, Laws and Rules' };

// --- Driving -------------------------------------------------------------------------------------------------------------

function canAsk(yes: boolean): void {
  if (yes) process.env.SOURCE_ROUTING = 'in-loop';
  else delete process.env.SOURCE_ROUTING;
}

function fixtureInputs(): Mod {
  return {
    manifest: fixture.entries,
    variantInForce: (entry: Mod) => entry.hostings[0],
    addressFor: (id: string) => fixture.addresses[fixture.entries.find((e) => e.sourceId === id)?.base ?? id],
  };
}

function at200(): void {
  flows.setFlowsSourceInputsForTests(fixtureInputs());
  groups.setGroupManifestForTests(fixture.entries);
}

beforeEach(() => {
  flows.setFlowsSourceInputsForTests(null);
  groups.setGroupManifestForTests(null);
  sessions.server = null;
  sessions.client = { status: 'unauthenticated', data: null };
  delete process.env.BOSTON_OPENCONTEXT_MCP_URL;
  process.env.CKAN_MCP_URL = 'https://ckan.fixture.example/mcp';
  delete process.env.NEXT_PUBLIC_ANALYTICS_SERVICE;
  delete process.env.NEXT_PUBLIC_ANALYTICS_ID;
  canAsk(true);
});

function answers(): ReturnType<typeof installFetch> {
  return installFetch(ORIGIN, {
    '/api/flows': () => flowsRoute.GET(),
    '/api/sources/consent/decision': (request: Request) => (decisionRoute[request.method] as (r: Request) => Promise<Response>)(request),
    '/api/sources/consent': (request: Request) => (consentRoute[request.method] as (r: Request) => Promise<Response>)(request),
  });
}

// A test that fails before its own `unmount()` would leave its card mounted, and with it the consent store's states and
// the reader's pending changes, for every later test (measured in F-1's first red run: one failure moved five later
// tests). Every card is unmounted after its test; `unmount()` is idempotent.
const mounted: Surface[] = [];
afterEach(() => {
  for (const s of mounted.splice(0)) s.unmount();
});

async function card(): Promise<Surface> {
  const s = await mount(h(Card, { onAllow: () => undefined, onNotNow: () => undefined }));
  mounted.push(s);
  await s.settle();
  return s;
}

const sectionOf = (s: Surface): HostElement => {
  const found = s.elements().filter((el) => el.type === 'section' && 'data-consent-card' in el.props);
  assert.equal(found.length, 1, `premise: one consent card section, found ${found.length}`);
  return found[0];
};

/**
 * What the store holds now, through the route's own GET, read as the card's client reads it: marked
 * `?firstAllow=named` (S4 W2c fix round 1), so `defaults` are the ones the card is served.
 */
async function stored(): Promise<{ inForce: boolean; states: Record<string, string>; own: string[]; defaults: Record<string, string> }> {
  const body = (await (await fetch('/api/sources/consent?firstAllow=named', { method: 'GET' })).json()) as Mod;
  return {
    inForce: body.inForce,
    states: Object.fromEntries(Object.entries(body.states ?? {}).map(([id, e]) => [id, (e as Mod).state as string])),
    own: body.setOnItsOwn ?? [],
    defaults: body.defaults,
  };
}

/** The card's list after its effect sentence: the lead, then each name, one to a line. */
function listOf(s: Surface): { lead: string; names: string[] } | null {
  const els = s.elements();
  const lead = els.find((el) => el.type === 'p' && /^Allow also enables /.test(textOf(el)));
  if (!lead) return null;
  const list = els.find((el) => el.type === 'ul' && 'data-first-allow' in el.props);
  return { lead: textOf(lead), names: list ? within(list).filter((el) => el.type === 'li').map((li) => textOf(li)) : [] };
}

const onOf = (states: Record<string, string>) => Object.entries(states).filter(([, s]) => s === 'on').map(([id]) => id);

test('S139: the counts the card holds are the directory\'s, the portal lists\' lengths (a refresh of the lists fails here)', async () => {
  const { DIRECTORY_PORTAL_COUNTS } = await load('lib/sources/first-allow.ts');
  assert.deepEqual({ ...DIRECTORY_PORTAL_COUNTS }, { socrata: portalList('socrata').length, ckan: portalList('ckan').length });
});

// --- C7 C: the defaults a first consent gives ---------------------------------------------------------------------------

test('premise: the directory lists 364 Socrata portals and 1,947 CKAN portals, the counts S139[2] states', async () => {
  assert.match(fs.readFileSync(path.join(SRC, 'lib', 'mcp', 'portal-data.ts'), 'utf8'), /const socrata = socrataPortals\.length;\s*const ckan = ckanPortals\.length;/, 'premise: the directory counts the lists\' lengths');
  assert.equal(portalList('socrata').length, 364);
  assert.equal(portalList('ckan').length, 1947);
});

test('C7 C: on a site that can ask, a first consent\'s defaults are Socrata and CKAN enabled, every other source not answered yet', async () => {
  answers();
  const { defaults } = await stored();
  assert.deepEqual(Object.keys(defaults), SEVEN, 'premise: production\'s seven are configured');
  assert.deepEqual(defaults, Object.fromEntries(SEVEN.map((id) => [id, id === 'socrata' || id === 'ckan-server' ? 'on' : 'ask-first'])), `the defaults: ${JSON.stringify(defaults)}`);
});

test('C7 C: on a site that cannot ask, the defaults are the manifest\'s, as before', async () => {
  canAsk(false);
  answers();
  const { defaults } = await stored();
  const { CIVIC_MANIFEST } = (await import('@typedstandards/civic-typed-router')) as unknown as { CIVIC_MANIFEST: Mod[] };
  assert.deepEqual(defaults, Object.fromEntries(Object.keys(defaults).map((id) => [id, CIVIC_MANIFEST.find((e) => e.sourceId === id)?.consentDefault ?? 'ask-first'])));
});

// --- B6, N7, C7 C: the card on a site that can ask -------------------------------------------------------------------------

test('N7, C7 C: on a site that can ask, the card says after its effect sentence which sources Allow also enables (S138[2]) and the directory\'s counts (S139[2]); S107 follows', async () => {
  answers();
  const shown = await card();
  const text = textOf(sectionOf(shown));
  const expected = [S85, S138_2.lead, ...S138_2.names, S139_2, S107].join(' ');
  assert.ok(text.includes(expected), `the card does not read S85, S138[2], S139[2] and S107 in order: ${text}`);
  assert.deepEqual(listOf(shown), S138_2, 'the list is not S138[2], one name to a line');
  shown.unmount();
});

test('C7 C, A9: a first Allow with nothing changed writes exactly the sources S138 names enabled, every other not answered yet, and marks none set on its own', async () => {
  answers();
  const shown = await card();
  const listed = listOf(shown);
  assert.ok(listed, `premise: the card lists the sources Allow enables: ${shown.text()}`);
  await shown.click(shown.button('Allow'));
  const after = await stored();
  assert.equal(after.inForce, true, 'premise: Allow stored a consent');
  assert.deepEqual(onOf(after.states).map((id) => NAMES[id] ?? id), listed!.names, 'the sources written enabled are not the ones S138 names');
  assert.deepEqual(after.states, Object.fromEntries(SEVEN.map((id) => [id, id === 'socrata' || id === 'ckan-server' ? 'on' : 'ask-first'])));
  assert.deepEqual(after.own, [], 'premise 7: a source the first Allow enables is marked set on its own');
  shown.unmount();
});

test('C7 C, F-1 R4: a reader who disabled CKAN in Settings first is not shown CKAN in the list, which takes S138\'s ruled form, not "core"; Allow writes CKAN as the reader set it, and only Socrata enabled', async () => {
  answers();
  const shown = await card();
  await consentStore.setSourceState('ckan-server', 'off');
  await shown.settle();
  const text = textOf(sectionOf(shown));
  // F-1 R4: the subset (Socrata alone, on a site that configures both) is not the first-Allow set, so no "core".
  const subset = { lead: S138_RULED.one, names: ['Socrata'] };
  assert.deepEqual(listOf(shown), subset, `the list is not S138's ruled one-source form naming Socrata: ${text}`);
  assert.ok(text.includes([S85, subset.lead, ...subset.names, S139_SOCRATA, S107].join(' ')), `the card does not read S85, the one-source list, the Socrata count and S107: ${text}`);
  assert.ok(!text.includes('CKAN'), 'the card names CKAN, which the reader disabled');
  await shown.click(shown.button('Allow'));
  const after = await stored();
  assert.deepEqual(onOf(after.states), ['socrata'], `the sources written enabled: ${JSON.stringify(after.states)}`);
  assert.equal(after.states['ckan-server'], 'off', 'CKAN is not written as the reader set it');
  assert.deepEqual(after.own, ['ckan-server'], 'premise 7: only the source the reader set by its own control is set on its own');
  shown.unmount();
});

test('C7 C: a reader who disabled both before Allow is shown no list and no count', async () => {
  answers();
  const shown = await card();
  await consentStore.setSourceState('socrata', 'off');
  await consentStore.setSourceState('ckan-server', 'off');
  await shown.settle();
  const text = textOf(sectionOf(shown));
  assert.equal(listOf(shown), null, `the card lists sources Allow does not enable: ${text}`);
  assert.ok(!text.includes("This site's directory lists"), `the card counts portals for sources Allow does not enable: ${text}`);
  assert.ok(text.includes(`${S85} ${S107}`), `S107 does not follow S85: ${text}`);
  shown.unmount();
});

test('C7 C: a reader with stored states keeps them: a consent in force is not asked again, and its states do not move', async () => {
  answers();
  const statement = await flows.buildFlowsStatement();
  const states = Object.fromEntries(SEVEN.map((id) => [id, 'ask-first']));
  const written = await fetch('/api/sources/consent', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ states, own: [], ownComplete: true, flowsVersion: flows.statementHash(statement) }) });
  assert.equal(written.status, 200, 'premise: a consent with every source not answered yet was written');
  const after = await stored();
  assert.equal(after.inForce, true, 'a reader with stored states is asked again');
  assert.deepEqual(after.states, states, 'a stored state moved');
});

test('C7 C, F-1 R1: a reader asked again keeps the stored states: the card lists only what was stored enabled, under S138\'s ruled form, not "core", and Allow writes the stored states', async () => {
  answers();
  const statement = await flows.buildFlowsStatement();
  const states = { ...Object.fromEntries(SEVEN.map((id) => [id, 'ask-first'])), 'nyc-charter': 'on' };
  const written = await fetch('/api/sources/consent', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ states, own: [], ownComplete: true, flowsVersion: flows.statementHash(statement) }) });
  assert.equal(written.status, 200, 'premise: a consent was written');
  // A changed source re-asks (A11): CKAN moves to another host, so its version no longer matches the cookie's entry.
  process.env.CKAN_MCP_URL = 'https://ckan-moved.fixture.example/mcp';
  const asked = await stored();
  assert.equal(asked.inForce, false, 'premise: a source whose arrangement changed re-asks');
  const shown = await card();
  const listed = listOf(shown);
  // F-1 R1: the stored list is not the first-Allow set, so S138's ruled form (W4-B had "core" over any list).
  assert.deepEqual(listed, { lead: S138_RULED.one, names: ['NYC Charter, Laws and Rules'] }, `the card's list is not the stored enabled source under S138's ruled form: ${shown.text()}`);
  await shown.click(shown.button('Allow'));
  const after = await stored();
  assert.equal(after.inForce, true, 'premise: Allow stored the consent');
  assert.deepEqual(onOf(after.states), ['nyc-charter'], `Allow did not keep the stored states: ${JSON.stringify(after.states)}`);
  shown.unmount();
});

// --- F-1: "core" only over the first-Allow sources this site configures, compared as a set ------------------------------

test('F-1 (kept "core"): a reader asked again whose stored list is exactly the first-Allow set reads S138[2] with "core"', async () => {
  answers();
  const statement = await flows.buildFlowsStatement();
  const states = { ...Object.fromEntries(SEVEN.map((id) => [id, 'ask-first'])), socrata: 'on', 'ckan-server': 'on' };
  const written = await fetch('/api/sources/consent', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ states, own: [], ownComplete: true, flowsVersion: flows.statementHash(statement) }) });
  assert.equal(written.status, 200, 'premise: a consent was written');
  process.env.CKAN_MCP_URL = 'https://ckan-moved.fixture.example/mcp';
  const asked = await stored();
  assert.equal(asked.inForce, false, 'premise: a source whose arrangement changed re-asks');
  const shown = await card();
  assert.deepEqual(listOf(shown), S138_2, `the card's list over the stored first-Allow set is not S138[2] with "core": ${shown.text()}`);
  await shown.click(shown.button('Allow'));
  const after = await stored();
  assert.equal(after.inForce, true, 'premise: Allow stored the consent');
  assert.deepEqual(onOf(after.states).map((id) => NAMES[id] ?? id), S138_2.names, `Allow did not write the listed sources: ${JSON.stringify(after.states)}`);
  shown.unmount();
});

test('F-1 R2 (a): a first consent after the reader enabled a third source in Settings reads S138\'s ruled form for three, not "core"', async () => {
  answers();
  const shown = await card();
  await consentStore.setSourceState('nyc-charter', 'on');
  await shown.settle();
  const listed = listOf(shown);
  assert.deepEqual(listed, { lead: S138_RULED.three, names: ['Socrata', 'NYC Charter, Laws and Rules', 'CKAN'] }, `the list is not S138's ruled form for three: ${shown.text()}`);
  await shown.click(shown.button('Allow'));
  const after = await stored();
  assert.equal(after.inForce, true, 'premise: Allow stored the consent');
  assert.deepEqual(onOf(after.states).map((id) => NAMES[id] ?? id), listed!.names, `the card's list is not what Allow wrote: ${JSON.stringify(after.states)}`);
  shown.unmount();
});

test('F-1 R2 (b): a first consent after the reader disabled CKAN and enabled another source, two sources as the first-Allow set has, reads S138\'s ruled form for two, not "core"', async () => {
  answers();
  const shown = await card();
  await consentStore.setSourceState('ckan-server', 'off');
  await consentStore.setSourceState('nyc-charter', 'on');
  await shown.settle();
  const listed = listOf(shown);
  assert.deepEqual(listed, { lead: S138_RULED.two, names: ['Socrata', 'NYC Charter, Laws and Rules'] }, `the list is not S138's ruled form for two: ${shown.text()}`);
  await shown.click(shown.button('Allow'));
  const after = await stored();
  assert.equal(after.inForce, true, 'premise: Allow stored the consent');
  assert.deepEqual(onOf(after.states).map((id) => NAMES[id] ?? id), listed!.names, `the card's list is not what Allow wrote: ${JSON.stringify(after.states)}`);
  shown.unmount();
});

test('F-1 R3: on a site that configures only Socrata of the first-Allow sources, a first Allow with nothing changed reads "this core data source:" above Socrata', async () => {
  delete process.env.CKAN_MCP_URL;
  answers();
  const { defaults } = await stored();
  assert.ok(!Object.hasOwn(defaults, 'ckan-server'), `premise: CKAN is not configured: ${JSON.stringify(defaults)}`);
  assert.equal(defaults.socrata, 'on', `premise: the first Allow enables Socrata: ${JSON.stringify(defaults)}`);
  const shown = await card();
  assert.deepEqual(listOf(shown), S138_ONE, `the list is not the "core" one-source form naming Socrata: ${shown.text()}`);
  await shown.click(shown.button('Allow'));
  const after = await stored();
  assert.equal(after.inForce, true, 'premise: Allow stored the consent');
  assert.deepEqual(onOf(after.states), ['socrata'], `the sources written enabled: ${JSON.stringify(after.states)}`);
  shown.unmount();
});

// --- B6b: the card on a site that cannot ask -------------------------------------------------------------------------------

test('B6b: on a site that cannot ask, with the manifest\'s eight configured, the card\'s added line is S44[1], and it lists no source', async () => {
  canAsk(false);
  process.env.BOSTON_OPENCONTEXT_MCP_URL = 'https://boston.fixture.example/mcp';
  answers();
  const shown = await card();
  const text = textOf(sectionOf(shown));
  assert.ok(text.includes(`${S85} ${S44[1]} ${S107}`), `the card does not read S85, S44[1] and S107: ${text}`);
  assert.equal(listOf(shown), null, 'on a site that cannot ask, the card lists sources');
  assert.ok(!text.includes("This site's directory lists"), 'on a site that cannot ask, the card counts portals');
  await shown.click(shown.button('Allow'));
  assert.equal(onOf((await stored()).states).length, 6, 'S44[1] says six, and Allow did not enable six');
  shown.unmount();
});

test('B6b: S44 follows a change made in Settings first: all eight after "Enable all data sources", none after every source is disabled', async () => {
  canAsk(false);
  process.env.BOSTON_OPENCONTEXT_MCP_URL = 'https://boston.fixture.example/mcp';
  answers();
  const shown = await card();
  await consentStore.enableAllSources();
  await shown.settle();
  assert.ok(textOf(sectionOf(shown)).includes(S44.all), `after Enable all, the card does not read S44's all form: ${textOf(sectionOf(shown))}`);
  const ids = (await flows.buildFlowsStatement()).sources.map((s: Mod) => s.sourceId as string);
  assert.equal(ids.length, 8, 'premise: eight configured');
  for (const id of ids) await consentStore.setSourceState(id, 'off');
  await shown.settle();
  assert.ok(textOf(sectionOf(shown)).includes(S44.none), `after every source is disabled, the card does not read S44's none form: ${textOf(sectionOf(shown))}`);
  shown.unmount();
});

test('B6b: at the 200-source fixture on a site that cannot ask, the card\'s added line is S44[2]', async () => {
  canAsk(false);
  at200();
  answers();
  const shown = await card();
  const text = textOf(sectionOf(shown));
  assert.ok(text.includes(`${S85} ${S44[2]} ${S107}`), `the card does not read S44[2] at 200: ${text}`);
  shown.unmount();
});

// --- A9 (pin, a site that can ask), over both fixtures ----------------------------------------------------------------------

for (const size of ['seven', '200'] as const) {
  test(`A9 (pin, ${size}): on a site that can ask, no source is enabled by a first Allow unless S138 named it`, async () => {
    if (size === '200') at200();
    answers();
    const shown = await card();
    const listed = listOf(shown);
    assert.ok(listed, `premise: the card lists what Allow enables: ${textOf(sectionOf(shown)).slice(0, 600)}`);
    const names = new Map((await flows.buildFlowsStatement()).sources.map((s: Mod) => [s.sourceId as string, s]));
    const { readerSourceName } = await load('lib/sources/source-name.ts');
    await shown.click(shown.button('Allow'));
    const enabled = onOf((await stored()).states).map((id) => readerSourceName(names.get(id)));
    assert.deepEqual(enabled, listed!.names, `${size}: the sources enabled are not the ones the card named`);
    shown.unmount();
  });
}

// --- NB-2 C: the card drops its analytics line --------------------------------------------------------------------------

test('NB-2 C: with analytics configured, the card renders no analytics line (S65 removed)', async () => {
  process.env.NEXT_PUBLIC_ANALYTICS_SERVICE = 'plausible';
  process.env.NEXT_PUBLIC_ANALYTICS_ID = 'pa-fixture';
  answers();
  const shown = await card();
  const text = textOf(sectionOf(shown));
  assert.ok(text.includes(FULL_STATEMENT), 'premise: the card rendered');
  assert.ok(!text.includes(S65), `the card still renders S65: ${text}`);
  shown.unmount();
});
