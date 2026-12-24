// F-B3 (S6 B3, the seat's ruling 5): the record page, driven with a pack outside the eight, in the browser's conditions.
//
// The record page is a server component; the parts of it that run in the browser are its client components. The
// consistency dialog (`AttestationDialog`) names, by `displayNameForSource`, the sources a replay ran without: the
// ones the site does not offer (`lacking`) and the ones the record shows loaded but does not list (`loadedUnstated`).
// In the browser no loaded router is ever served (`served-sources.ts`): the map is the static router's unless the
// picker's answer served one, and the record page makes no picker request. This drive withdraws the loaded router, as
// `f1-browser-readers.test.ts` does, and reads what the dialog prints for HealthData.gov, a pack outside the eight.
//
// WHAT MAKES IT ABLE TO FAIL. The expected name is the inventory file's, read on the server side before the router is
// withdrawn, and the same line for City Record (inside the eight) is the control: a reader of the static map prints
// City Record's name and cannot print HealthData.gov's.
//
// The ruling: serve the map to the page by its server component only if this drive names the pack wrongly.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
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
} from '../sources/surface-test-harness.ts';

registerSurfaceHooks({
  ...CONSENT_SURFACE_STUBS,
  '@/lib/sources/consent-enforced': 'export const CONSENT_GATE_ENFORCED = true;',
});

for (const name of [
  'BOSTON_OPENCONTEXT_MCP_URL', 'NYC_CHARTER_HOSTING', 'DATA_COMMONS_MCP_URL', 'MODEL_API_BASE_URL', 'VERCEL_ENV',
  'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'OIDC_ISSUER', 'NEXT_PUBLIC_ANALYTICS_SERVICE', 'NEXT_PUBLIC_ANALYTICS_ID',
  'APP_HOST', 'NEXTAUTH_URL', 'SITE_DEPLOYMENT_GUIDE_URL',
]) delete process.env[name];
process.env.SOCRATA_MCP_URL = 'https://socrata.fixture.example';
process.env.EXECUTOR_DRIVER = 'none';

const ORIGIN = 'https://site.fixture.example';
const SLUG = 'fixture-record';

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const inventory = await load('lib/mcp/inventory.ts');
const served = await load('lib/mcp/served-sources.ts');
const AttestationDialog = (await load('components/evidence/AttestationDialog.tsx')).default as ComponentType<Record<string, unknown>>;
const ServeSourceMap = (await load('components/evidence/ServeSourceMap.tsx').catch(() => ({ default: null }))).default as ComponentType<Record<string, unknown>> | null;
const { buildFlowsStatement, statementHash } = await load('lib/flows/statement.ts');

const nameInFile = (sourceId: string): string =>
  String(inventory.loadedInventory().admitted.find((entry: { sourceId: string }) => entry.sourceId === sourceId)?.displayName ?? '').replace(/ MCP Server$/, '');
const HEALTH = nameInFile('healthdata-gov');
const RECORD = nameInFile('nyc-record');

// What the record page's server component hands its client components (`page.tsx`: `servedSourceMapOf` of the router
// the server serves), computed on the server side, before the browser's conditions are set.
const PAGE_MAP = served.servedSourceMapOf(served.dispatchRouter());

// The browser's conditions: no loaded router is served.
served.serveLoadedRouter(null);

const REPLAY_PATH = `/api/records/${SLUG}/replay`;
const ATTESTATIONS_PATH = `/api/records/${SLUG}/attestations`;

/** The dialog's line that starts `start`, to the end of its sentence: two sources share one line ("X and Y"). */
const lineOf = (text: string, start: string): string => {
  const at = text.indexOf(start);
  return at < 0 ? '' : text.slice(at, text.indexOf('ran without', at));
};
const LACKING_START = 'The original analysis could use ';
const LOADED_UNSTATED_START = 'The analysis shows ';

let offeredSet: Record<string, unknown> = {};

function answers() {
  return installFetch(ORIGIN, {
    '/api/models': () => new Response(JSON.stringify({ models: [{ id: 'fixture/model', name: 'Fixture model' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    '/api/sources/consent': async () => {
      const statement = await buildFlowsStatement();
      const states = Object.fromEntries(statement.sources.map((s: { sourceId: string }) => [s.sourceId, { state: 'on', since: '2026-10-21' }]));
      return new Response(JSON.stringify({ inForce: true, store: 'cookie', flowsVersion: statementHash(statement), states }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    },
    '/api/flows': async () => new Response(JSON.stringify(await buildFlowsStatement()), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    [REPLAY_PATH]: () => new Response(JSON.stringify({
      toolCalls: [{ name: 'socrata__get_data', args: { type: 'query', dataset_id: 'aaaa-1111' } }],
      output: 'There were 512 rows.',
      tokenUsage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      durationMs: 10,
      offeredSet,
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    [ATTESTATIONS_PATH]: () => new Response(JSON.stringify({ ok: true }), { status: 201, headers: { 'Content-Type': 'application/json' } }),
  });
}

function one(surface: Surface, what: string, pick: (el: HostElement) => boolean): HostElement {
  const found = surface.elements().filter(pick);
  assert.equal(found.length, 1, `expected one ${what}, found ${found.length}; the dialog reads: ${surface.text().slice(0, 500)}`);
  return found[0];
}

async function runConsistency(set: Record<string, unknown>): Promise<Surface> {
  offeredSet = set;
  sessions.server = { user: { id: 'gh-fixture-replayer' } };
  sessions.client = { status: 'authenticated', data: { user: { name: 'Fixture' } } };
  answers();
  // The page's order: the map is served first (`page.tsx` renders `ServeSourceMap` ahead of everything else), then the
  // client components that read it.
  assert.ok(ServeSourceMap, 'src/components/evidence/ServeSourceMap.tsx is absent: nothing serves the map to the record page');
  const dialog = await mount(h('div', null,
    h(ServeSourceMap!, { map: PAGE_MAP }),
    h(AttestationDialog, { slug: SLUG, analysisModel: 'fixture/other-model', promptVisibility: 'full_text', open: true, onClose: () => undefined, onAttestationCreated: () => undefined }),
  ));
  const details = dialog.elements().filter((el) => el.type === 'details' && textOf(el).startsWith('Run an automated check instead'));
  assert.equal(details.length, 1, `X17's disclosure; the sheet reads: ${dialog.text().slice(0, 300)}`);
  (details[0].props.onToggle as (e: unknown) => void)({ currentTarget: { open: true }, target: { open: true } });
  await dialog.settle();
  const radio = dialog.elements().filter((el) => el.type === 'input' && el.props.type === 'radio' && el.props.value === 'consistency');
  assert.equal(radio.length, 1, 'the consistency choice');
  await dialog.check(radio[0]);
  await dialog.type(one(dialog, 'key field', (el) => el.type === 'input' && el.props.type === 'password'), 'placeholder-replayer-model-key');
  await dialog.click(dialog.button('Run Consistency Test'));
  assert.ok(dialog.text().includes('All runs complete'), `premise: the replay test did not finish: ${dialog.text().slice(-500)}`);
  return dialog;
}

test('F-B3 premise: the browser\'s conditions hold (no loaded router), and the file names both sources', () => {
  assert.equal(served.loadedRouterServed(), false);
  assert.ok(HEALTH.length > 0 && RECORD.length > 0, `the file's names: ${JSON.stringify({ HEALTH, RECORD })}`);
  assert.ok(!served.sourceMap().source('healthdata-gov'), 'premise: the static map names HealthData.gov');
  assert.ok(PAGE_MAP.sources.some((source: { sourceId: string }) => source.sourceId === 'healthdata-gov'), 'premise: the page\'s map does not name HealthData.gov');
});

test('F-B3: in the browser, the dialog names a source the record shows loaded by the file\'s name, outside the eight as inside', async () => {
  const dialog = await runConsistency({ from: 'sourcesOffered', sources: ['socrata'], lacking: [], loadedUnstated: ['healthdata-gov', 'nyc-record'] });
  const line = lineOf(dialog.text(), LOADED_UNSTATED_START);
  assert.ok(line.includes(`${RECORD} loaded`), `control: City Record's name: ${line}`);
  assert.equal(line.startsWith(`${LOADED_UNSTATED_START}${HEALTH} and `), true, `HealthData.gov is not named by the file's name (${HEALTH}): ${line}`);
  dialog.unmount();
});

test('F-B3: in the browser, the dialog names a source the site lacks by the file\'s name, outside the eight as inside', async () => {
  const dialog = await runConsistency({ from: 'sourcesOffered', sources: ['socrata'], lacking: ['healthdata-gov', 'nyc-record'] });
  const line = lineOf(dialog.text(), LACKING_START);
  assert.ok(line.includes(`${RECORD}. This site`), `control: City Record's name: ${line}`);
  assert.equal(line.startsWith(`${LACKING_START}${HEALTH} and `), true, `HealthData.gov is not named by the file's name (${HEALTH}): ${line}`);
  dialog.unmount();
});
