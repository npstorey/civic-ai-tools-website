// OF-W (website #810), criterion 5: the strings no built server shows without a model run, a sign-in or a stored
// record, rendered from their components on R6's surface harness and read from their own elements.
//   - `ResponsePanel.tsx:341` and `:362` (W3 = A): the without-data panel's note, while it streams and once it is
//     complete.
//   - `AttestationDialog.tsx:469`, `:474` and `:477` (the owner's ruled texts, OA-1414, and the provider ruling): the
//     key field's notice, label and hint, shown once an automated check is chosen.
// The old words are asserted absent in the same element.
//
// WHAT MAKES IT ABLE TO FAIL. At `1237fc8` the note reads "…the model's training data only…", the notice "…make AI
// model calls…", the label "Model API key" and the hint "The key for the AI model endpoint…"; each test fails on its
// words assertion there.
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
} from './sources/surface-test-harness.ts';

registerSurfaceHooks({
  ...CONSENT_SURFACE_STUBS,
  '@/lib/sources/consent-enforced': 'export const CONSENT_GATE_ENFORCED = true;',
});

for (const name of [
  'BOSTON_OPENCONTEXT_MCP_URL', 'NYC_CHARTER_HOSTING', 'DATA_COMMONS_MCP_URL', 'MODEL_API_BASE_URL', 'VERCEL_ENV',
  'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'OIDC_ISSUER', 'NEXT_PUBLIC_ANALYTICS_SERVICE', 'NEXT_PUBLIC_ANALYTICS_ID',
  'NEXT_PUBLIC_GA_MEASUREMENT_ID', 'APP_HOST', 'NEXTAUTH_URL', 'SITE_DEPLOYMENT_GUIDE_URL',
]) delete process.env[name];
process.env.SOCRATA_MCP_URL = 'https://socrata.fixture.example';
process.env.EXECUTOR_DRIVER = 'none';

const ORIGIN = 'https://site.fixture.example';
const SLUG = 'fixture-record';

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const ResponsePanel = (await load('components/ResponsePanel.tsx')).default as ComponentType<Record<string, unknown>>;
const AttestationDialog = (await load('components/evidence/AttestationDialog.tsx')).default as ComponentType<Record<string, unknown>>;
const { buildFlowsStatement, statementHash } = await load('lib/flows/statement.ts');

/** The elements of a type whose whole text is `text` (whitespace collapsed): the string's own element. */
function own(surface: Surface, type: string, text: RegExp): HostElement[] {
  return surface.elements().filter((el) => el.type === type && text.test(textOf(el).replace(/\s+/g, ' ').trim()));
}

// --- ResponsePanel: the without-data panel's note -----------------------------------------------------------------------

const NOTE = 'This response is based on the AI\'s training data only. It cannot access current government records.';

for (const [row, streaming] of [['S3 (ResponsePanel.tsx:341), streaming', true], ['S4 (ResponsePanel.tsx:362), complete', false]] as const) {
  test(`${row}: the without-data panel's note says "the AI's training data"`, async () => {
    const panel = await mount(h(ResponsePanel, {
      title: 'Without data tools',
      subtitle: 'Training data only',
      content: 'An answer from training data.',
      variant: 'without-mcp',
      isStreaming: streaming,
      isLoading: false,
    }));
    const notes = own(panel, 'div', /^This response is based on the /);
    assert.equal(notes.length, 1, `expected one note; the panel reads: ${panel.text().slice(0, 400)}`);
    const text = textOf(notes[0]).replace(/\s+/g, ' ').trim();
    assert.equal(text, NOTE);
    assert.doesNotMatch(text, /the model/i);
    panel.unmount();
  });
}

// --- AttestationDialog: the key field, once an automated check is chosen --------------------------------------------------

function answers() {
  return installFetch(ORIGIN, {
    '/api/models': () => new Response(JSON.stringify({ models: [{ id: 'fixture/model', name: 'Fixture model' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    '/api/sources/consent': async () => {
      const statement = await buildFlowsStatement();
      const states = Object.fromEntries(statement.sources.map((s: { sourceId: string }) => [s.sourceId, { state: 'on', since: '2026-10-21' }]));
      return new Response(JSON.stringify({ inForce: true, store: 'cookie', flowsVersion: statementHash(statement), states }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    },
    '/api/flows': async () => new Response(JSON.stringify(await buildFlowsStatement()), { status: 200, headers: { 'Content-Type': 'application/json' } }),
  });
}

/** The dialog, open on the review path, with the consistency check chosen: the key field and its words render. */
async function keyField(): Promise<Surface> {
  sessions.server = { user: { id: 'gh-fixture-replayer' } };
  sessions.client = { status: 'authenticated', data: { user: { name: 'Fixture' } } };
  answers();
  const dialog = await mount(h(AttestationDialog, { slug: SLUG, analysisModel: 'fixture/other-model', promptVisibility: 'full_text', open: true, onClose: () => undefined, onAttestationCreated: () => undefined }));
  const details = dialog.elements().filter((el) => el.type === 'details' && textOf(el).startsWith('Run an automated check instead'));
  assert.equal(details.length, 1, `premise: X17's disclosure; the sheet reads: ${dialog.text().slice(0, 300)}`);
  (details[0].props.onToggle as (e: unknown) => void)({ currentTarget: { open: true }, target: { open: true } });
  await dialog.settle();
  const radio = dialog.elements().filter((el) => el.type === 'input' && el.props.type === 'radio' && el.props.value === 'consistency');
  assert.equal(radio.length, 1, 'premise: the consistency choice');
  await dialog.check(radio[0]);
  return dialog;
}

test('R5 (AttestationDialog.tsx:469): the key notice says "make calls to the AI provider" (OA-1414)', async () => {
  const dialog = await keyField();
  const notices = own(dialog, 'div', /^Your API key is used for this request only/);
  assert.equal(notices.length, 1, `expected one notice; the dialog reads: ${dialog.text().slice(0, 600)}`);
  const text = textOf(notices[0]).replace(/\s+/g, ' ').trim();
  assert.equal(text, 'Your API key is used for this request only and is never stored. It is sent to our server to make calls to the AI provider on your behalf, then discarded.');
  assert.doesNotMatch(text, /AI model/);
  dialog.unmount();
});

test('R6 (AttestationDialog.tsx:474): the key field\'s label reads "API key for the AI provider" (OA-1414)', async () => {
  const dialog = await keyField();
  const labels = dialog.elements().filter((el) => el.type === 'label' && el.props.htmlFor === 'attestation-model-api-key');
  assert.equal(labels.length, 1, 'premise: the key field has one label');
  const text = textOf(labels[0]).replace(/\s+/g, ' ').trim();
  assert.equal(text, 'API key for the AI provider');
  assert.doesNotMatch(text, /Model API key/);
  dialog.unmount();
});

test('S16 (AttestationDialog.tsx:477): the key field\'s hint says "The key for the AI provider…"', async () => {
  const dialog = await keyField();
  const hints = dialog.elements().filter((el) => el.type === 'p' && el.props.id === 'attestation-model-api-key-hint');
  assert.equal(hints.length, 1, 'premise: the key field has one hint');
  const text = textOf(hints[0]).replace(/\s+/g, ' ').trim();
  assert.equal(text, 'The key for the AI provider this site is configured to use. Which service that is depends on how this instance is set up.');
  assert.doesNotMatch(text, /AI model endpoint/);
  dialog.unmount();
});
