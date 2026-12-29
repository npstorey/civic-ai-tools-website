// What the record page says about a record's lifecycle (specification v0.1.21 section 8.10): a withdrawal whose time
// cannot be read, a reinstatement that does not change the status, a history that could not be read, and the
// tone of the unsigned banner (section 9.1.1: a record with no signature is rejected).
//
// WHAT IS DRIVEN. The record page itself (`page.tsx`), rendered in a child process with the app's React, as
// `record-page-structured-data.test.ts` renders it. The lifecycle each case hands the page is verify-core's own answer
// over real signed statements (`lifecycle-parity-fixture.ts`), not a shape written by hand. The cases
// of a history that could not be read run the real resolver too, over statement rows and a store: each breaks one read.
//
// STUBS, each where the real module needs a database, storage or a request scope: `@/lib/db`, `@/lib/storage`,
// `@/lib/evidence/lifecycle` (answers the case's lifecycle and history state; not where the resolver is real),
// `@/lib/evidence/adversarial-eval`, `@/lib/evidence/sealed-access`, `next/headers`, `next/navigation`.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { computeEnvelopeHash, verifyLifecycleChain, type LifecycleResolution } from '@typedstandards/verify-core';
import { PUBLISHER, fixtureKey, fixturePackage, parityCases, signHash, statement, statementRow } from '../../../../lib/evidence/lifecycle-parity-fixture.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..', '..', '..', '..');

const DRIVER = String.raw`
import fs from 'node:fs';
import path from 'node:path';
import * as nodeModule from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [, , REPO, INPUT] = process.argv;
const SRC = path.join(REPO, 'src');
const req = nodeModule.createRequire(path.join(REPO, 'package.json'));
const ts = req('typescript');

const STUB_PREFIX = 'file:///record-page-lifecycle-stub/';
const STUB_SOURCE = {
  // A query with a limit is the page's own (the record, its creator); one without is the resolver's, for the statements.
  '@/lib/db': 'const statements = async () => { if (globalThis.__store.queryFails) throw new Error("fixture: the statement table did not answer"); return globalThis.__store.rows; };\n' +
    'const chain = { from() { return chain; }, where() { return chain; }, orderBy() { return chain; }, async limit() { return (globalThis.__rows ?? []).shift() ?? []; }, then(resolve, reject) { return statements().then(resolve, reject); } };\n' +
    'export const db = { select() { return chain; } };',
  '@/lib/storage': 'export async function getPackage(key) { return globalThis.__store?.blobs[key] ?? null; }',
  '@/lib/evidence/lifecycle': 'export async function resolveRecordAttestations() { return globalThis.__attestations; }',
  '@/lib/evidence/adversarial-eval': 'export async function loadEvaluationViews() { return []; }',
  '@/lib/evidence/sealed-access': 'export async function sessionUserIsCreator() { return false; }',
  'next/headers': "export async function headers() { const h = { host: 'records.example.test', 'x-forwarded-proto': 'https' }; return { get(name) { return h[name] ?? null; } }; }",
  'next/navigation': "export function notFound() { throw new Error('RECORD_PAGE_NOT_FOUND'); }",
};

const input = JSON.parse(fs.readFileSync(INPUT, 'utf8'));
if (input.store) delete STUB_SOURCE['@/lib/evidence/lifecycle'];

function firstFile(candidates) {
  for (const c of candidates) { try { if (fs.statSync(c).isFile()) return c; } catch {} }
  return null;
}
const candidatesFor = (b) => [b, b + '.ts', b + '.tsx', path.join(b, 'index.ts'), path.join(b, 'index.tsx')];

nodeModule.registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.hasOwn(STUB_SOURCE, specifier)) return { url: STUB_PREFIX + encodeURIComponent(specifier) + '.mjs', format: 'module', shortCircuit: true };
    if (specifier === 'next/link') return nextResolve('next/link.js', context);
    if (specifier === 'next/server') return nextResolve('next/server.js', context);
    if (specifier.startsWith('@/')) {
      const found = firstFile(candidatesFor(path.join(SRC, specifier.slice(2))));
      if (!found) throw new Error('record page driver: cannot resolve ' + specifier);
      return { url: pathToFileURL(found).href, shortCircuit: true };
    }
    const parent = context.parentURL;
    if (specifier.startsWith('.') && parent?.startsWith('file:') && fileURLToPath(parent).startsWith(SRC)) {
      const found = firstFile(candidatesFor(path.resolve(path.dirname(fileURLToPath(parent)), specifier)));
      if (found) return { url: pathToFileURL(found).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith(STUB_PREFIX)) {
      return { format: 'module', source: STUB_SOURCE[decodeURIComponent(url.slice(STUB_PREFIX.length).replace(/\.mjs$/, ''))], shortCircuit: true };
    }
    if (url.startsWith('file:')) {
      const file = fileURLToPath(url);
      if (file.startsWith(SRC) && /\.tsx?$/.test(file)) {
        const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
          fileName: file,
          compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
        }).outputText;
        return { format: 'module', source: out, shortCircuit: true };
      }
    }
    return nextLoad(url, context);
  },
});

input.record.createdAt = new Date(input.record.createdAt);
input.creator.createdAt = new Date(input.creator.createdAt);
globalThis.__rows = [[input.record], [input.creator]];
globalThis.__attestations = input.attestations;
globalThis.__store = input.store;
globalThis.fetch = async (u) => { throw new Error('record page driver: no network (' + u + ')'); };

const { default: EvidencePage } = await import(pathToFileURL(path.join(SRC, 'app', '(app)', 'evidence', '[slug]', 'page.tsx')).href);
const element = await EvidencePage({ params: Promise.resolve({ slug: input.record.slug }) });
const fromRepo = (specifier) => import(pathToFileURL(req.resolve(specifier)).href);
const { createElement } = await fromRepo('react');
const { renderToStaticMarkup } = await fromRepo('react-dom/server');
const { SessionProvider } = await fromRepo('next-auth/react');
process.stdout.write(renderToStaticMarkup(createElement(SessionProvider, { session: null }, element)));
`;

const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'record-page-lifecycle-'));
const DRIVER_FILE = path.join(WORK, 'driver.mjs');
fs.writeFileSync(DRIVER_FILE, DRIVER);

const RECORD = {
  id: 'id-lc-record', slug: 'lc-record-page-fixture', title: 'LCTITLE', summary: 'LCSUMMARY',
  creatorId: 'creator-1', model: 'openai/gpt-4o', promptHash: 'x', promptVisibility: 'full_text',
  jurisdiction: null, civicContext: null, captureMethod: 'chat-flow-stream', verificationStatus: 'unverified',
  consistencyClassification: null, isPublic: true, withdrawnAt: null, withdrawnReason: null,
  reinstatedAt: null, reinstatedReason: null, createdAt: '2026-05-02T10:00:00.000Z', contentProfile: null,
  visibility: 'public', basePackageSignature: 'sig', basePackageHash: '1'.repeat(64), basePackageStorageKey: null,
};
const CREATOR = { id: 'creator-1', displayName: 'LCCREATOR', githubProfileUrl: 'https://profiles.example.test/lc', githubId: 'lc-account', createdAt: '2026-01-01T00:00:00.000Z' };

type State = 'none' | 'read' | 'unreadable';
/** What the real resolver reads: the statement rows, and the store by key. */
interface Store { queryFails: boolean; rows: Array<Record<string, unknown>>; blobs: Record<string, unknown> }
let served = 0;
function serve(lifecycle: LifecycleResolution, state: State, record: Record<string, unknown> = RECORD): Promise<string> {
  return render({ record, attestations: { state, lifecycle, publishedLayoutNodeId: null } });
}
function render(input: { record: Record<string, unknown>; attestations?: unknown; store?: Store }): Promise<string> {
  const inputFile = path.join(WORK, `input-${served++}.json`);
  fs.writeFileSync(inputFile, JSON.stringify({ creator: CREATOR, ...input }));
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--experimental-strip-types', DRIVER_FILE, REPO, inputFile], { cwd: REPO, env: { ...process.env, NODE_ENV: 'production' } });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (c: Buffer) => out.push(c));
    child.stderr.on('data', (c: Buffer) => err.push(c));
    const timer = setTimeout(() => child.kill('SIGKILL'), 120_000);
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(out).toString('utf8'));
      else reject(new Error(`record page driver exited ${code}:\n${Buffer.concat(err).toString('utf8').slice(0, 4000)}`));
    });
  });
}

/** The markup's text as a reader reads it: tags dropped, the two entities React writes decoded, spaces folded. */
const text = (markup: string) => markup.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');
/** The class of the nearest card that opens before `words`. */
function cardAround(markup: string, words: string): string {
  const at = markup.indexOf(words);
  assert.ok(at >= 0, `the page does not say: ${words}`);
  const cards = [...markup.slice(0, at).matchAll(/class="([^"]*\bui-card\b[^"]*)"/g)];
  return cards.at(-1)?.[1] ?? '';
}
/** The Status History section's text, or null when the page shows none. */
function history(markup: string): string | null {
  const all = text(markup);
  const at = all.indexOf('Status History');
  return at < 0 ? null : all.slice(at, at + 600);
}

const UNDATED = 'This analysis was withdrawn by the author. The date of the withdrawal could not be read.';
const UNMATCHED = "This reinstatement does not change the record's status.";
const NOTICE = "This record's status history could not be read in full, so the status shown may be out of date.";
const UNSIGNED = 'Unsigned package — no cryptographic commitment';

const cases = parityCases();
function lifecycleOf(name: string): LifecycleResolution {
  const c = cases.find((x) => x.name === name);
  assert.ok(c, name);
  return verifyLifecycleChain(
    c.statements.map((s) => ({ node: s.stored ? s.node : null, nodeId: s.nodeId, signature: s.signature, hasTimestamp: false, hasRekor: false }) as never),
    c.packageHash, c.signerIdentifier,
    { ...(c.recordKeyCounts ? { targetPublicKey: c.signature!.publicKey } : {}), registry: { keys: c.registry } as never, registryProvenance: 'declared-url' },
  );
}
const NONE: LifecycleResolution = { status: 'active', source: 'none', chain: [] };

/** One dated withdrawal, and the same withdrawal lifted by a reinstatement that names it. */
function datedCycle(reinstated: boolean): LifecycleResolution {
  const key = fixtureKey('fixture:page');
  const { packageHash } = fixturePackage(key, PUBLISHER, 'page-dated');
  const withdrawal = statement(key, { type: 'attestation/withdraws/v1', targetNodeId: packageHash, signer: PUBLISHER, reason: 'page fixture withdrawal', createdAt: '2026-11-02T12:00:00.000Z' });
  const reinstatement = statement(key, { type: 'attestation/reinstates/v1', targetNodeId: packageHash, signer: PUBLISHER, reason: 'page fixture reinstatement', priorWithdrawalNodeId: withdrawal.nodeId, createdAt: '2026-11-03T12:00:00.000Z' });
  return verifyLifecycleChain(
    [withdrawal, ...(reinstated ? [reinstatement] : [])].map((s) => ({ ...s, hasTimestamp: false, hasRekor: false }) as never),
    packageHash, PUBLISHER.identifier, { targetPublicKey: key.publicKey },
  );
}

test('the record page: a dated withdrawal keeps its banner and its rows, and shows no notice', async () => {
  const withdrawn = await serve(datedCycle(false), 'read');
  assert.ok(text(withdrawn).includes('This analysis was withdrawn by the author on November 2, 2026'));
  assert.ok(!text(withdrawn).includes(UNDATED) && !text(withdrawn).includes(NOTICE));
  const lifted = history(await serve(datedCycle(true), 'read'));
  assert.ok(lifted?.includes('Withdrawn on November 2, 2026') && lifted.includes('Reinstated on November 3, 2026'), String(lifted));
  assert.ok(!lifted?.includes(UNMATCHED));
});

test('the record page: a withdrawal whose time cannot be read is still shown, and says its date could not be read', async () => {
  const lifecycle = lifecycleOf('a withdrawal whose time cannot be read');
  assert.deepEqual([lifecycle.status, lifecycle.withdrawnAt], ['withdrawn', 'last Tuesday'], 'premise');
  const markup = await serve(lifecycle, 'read');
  assert.ok(text(markup).includes(UNDATED), text(markup).slice(0, 600));
  assert.match(cardAround(markup, 'The date of the withdrawal could not be read.'), /ui-card--tone-error/);
  assert.doesNotMatch(markup, /Invalid Date/);
  assert.ok(history(markup)?.includes('Withdrawn'), 'the withdrawal is a row of the history');
});

test('the record page: a withdrawal that states no time at all is still shown', async () => {
  const lifecycle = { ...lifecycleOf('a withdrawal whose time cannot be read'), withdrawnAt: '' };
  const markup = await serve(lifecycle, 'read');
  assert.ok(text(markup).includes(UNDATED), 'the banner');
  assert.ok(history(markup)?.includes('Withdrawn'), 'the history');
});

/** A reinstatement that names the latest withdrawal and gives no time that can be read. */
function undatedReinstatement(): LifecycleResolution {
  const key = fixtureKey('fixture:page');
  const { packageHash } = fixturePackage(key, PUBLISHER, 'page-undated-reinstatement');
  const withdrawal = statement(key, { type: 'attestation/withdraws/v1', targetNodeId: packageHash, signer: PUBLISHER, reason: 'page fixture withdrawal', createdAt: '2026-11-02T12:00:00.000Z' });
  const reinstatement = statement(key, { type: 'attestation/reinstates/v1', targetNodeId: packageHash, signer: PUBLISHER, reason: 'page fixture reinstatement', priorWithdrawalNodeId: withdrawal.nodeId, createdAt: '2026-11-03T12:00:00.000Z' }, { rawCreatedAt: 'last Tuesday' });
  return verifyLifecycleChain(
    [withdrawal, reinstatement].map((s) => ({ ...s, hasTimestamp: false, hasRekor: false }) as never),
    packageHash, PUBLISHER.identifier, { targetPublicKey: key.publicKey },
  );
}
/** A reinstatement with no withdrawal before it that counts. */
function reinstatementAlone(): LifecycleResolution {
  const key = fixtureKey('fixture:page');
  const { packageHash } = fixturePackage(key, PUBLISHER, 'page-reinstatement-alone');
  const reinstatement = statement(key, { type: 'attestation/reinstates/v1', targetNodeId: packageHash, signer: PUBLISHER, reason: 'page fixture reinstatement', priorWithdrawalNodeId: 'e'.repeat(64), createdAt: '2026-11-03T12:00:00.000Z' });
  return verifyLifecycleChain(
    [{ ...reinstatement, hasTimestamp: false, hasRekor: false } as never],
    packageHash, PUBLISHER.identifier, { targetPublicKey: key.publicKey },
  );
}

const UNMATCHED_CASES: Array<{ name: string; lifecycle: () => LifecycleResolution; status: string; withdrawals: number }> = [
  { name: 'names another withdrawal', lifecycle: () => lifecycleOf('a reinstatement that names another withdrawal'), status: 'withdrawn', withdrawals: 2 },
  { name: 'names the latest withdrawal but gives no date that can be read', lifecycle: undatedReinstatement, status: 'withdrawn', withdrawals: 1 },
  { name: 'names a withdrawal whose date cannot be read', lifecycle: () => lifecycleOf('a withdrawal whose time cannot be read'), status: 'withdrawn', withdrawals: 1 },
  { name: 'has no counting withdrawal before it', lifecycle: reinstatementAlone, status: 'active', withdrawals: 0 },
];
for (const c of UNMATCHED_CASES) {
  test(`the record page: a reinstatement that ${c.name} says that it does not change the status`, async () => {
    const lifecycle = c.lifecycle();
    assert.deepEqual([lifecycle.status, lifecycle.unmatchedReinstatements?.length], [c.status, 1], 'premise');
    const markup = await serve(lifecycle, 'read');
    const shown = history(markup);
    assert.equal(shown?.split(UNMATCHED).length, 2, String(shown));
    assert.ok(!shown?.includes('Reinstated'), 'it is not listed as a reinstatement that counts');
    assert.equal(shown?.match(/Withdrawn/g)?.length ?? 0, c.withdrawals, 'every withdrawal is a row');
    assert.doesNotMatch(markup, /Invalid Date/);
  });
}

/** A signed record with one dated withdrawal, as the rows and the store hold it. */
function storedRecord(): { record: Record<string, unknown>; store: Store } {
  const key = fixtureKey('fixture:page');
  // The members the page renders, beside the ones the fixture package has.
  const pkg = {
    ...fixturePackage(key, PUBLISHER, 'page-stored').pkg,
    cost: { model: RECORD.model, promptTokens: 1, completionTokens: 1, totalTokens: 2, durationMs: 1000 },
    prompt: { text: 'page fixture question', hash: 'x', visibility: 'full_text' }, queries: [], dataSources: [], trace: {}, extensions: {},
  };
  const packageHash = computeEnvelopeHash(pkg);
  const withdrawal = statement(key, { type: 'attestation/withdraws/v1', targetNodeId: packageHash, signer: PUBLISHER, reason: 'page fixture withdrawal', createdAt: '2026-11-02T12:00:00.000Z' });
  return {
    record: { ...RECORD, basePackageHash: packageHash, basePackageStorageKey: 'store:package', basePackageSignature: JSON.stringify({ nodeId: packageHash, ...signHash(packageHash, key) }) },
    store: { queryFails: false, rows: [statementRow(withdrawal, packageHash, 'store:statement')], blobs: { 'store:package': pkg, 'store:statement': withdrawal.node } },
  };
}
const WITHDRAWN_ON = 'withdrawn by the author on November 2, 2026';

test('the record page: a history that was read in full shows its status and no notice (the control for the next three)', async () => {
  const shown = text(await render(storedRecord()));
  assert.ok(shown.includes(WITHDRAWN_ON), shown.slice(0, 600));
  assert.ok(!shown.includes(NOTICE));
});

const UNREADABLE: Array<{ how: string; make: (store: Store) => void; statusShown: boolean }> = [
  { how: 'the query failed', make: (store) => { store.queryFails = true; }, statusShown: false },
  { how: 'a statement was not fetched', make: (store) => { delete store.blobs['store:statement']; }, statusShown: false },
  { how: 'only the package was not fetched', make: (store) => { delete store.blobs['store:package']; }, statusShown: true },
];
for (const { how, make, statusShown } of UNREADABLE) {
  test(`the record page: a history that could not be read (${how}) shows the amber notice, and the page still renders`, async () => {
    const input = storedRecord();
    make(input.store);
    const markup = await render(input);
    assert.ok(text(markup).includes(NOTICE), text(markup).slice(0, 600));
    assert.match(cardAround(markup, NOTICE.replaceAll("'", '&#x27;')), /ui-card--tone-caution/);
    assert.ok(text(markup).includes('LCTITLE'));
    assert.equal(text(markup).includes(WITHDRAWN_ON), statusShown, 'the notice stands beside the status that was read');
  });
}

test('the record page: a history with nothing unread shows no notice', async () => {
  for (const state of ['none', 'read'] as const) assert.ok(!text(await serve(NONE, state)).includes(NOTICE), state);
});

test('the record page: the unsigned banner keeps its words and takes the error tone', async () => {
  const markup = await serve(NONE, 'none', { ...RECORD, basePackageSignature: null });
  assert.match(cardAround(markup, UNSIGNED), /ui-card--tone-error/);
  assert.ok(text(markup).includes('An unsigned package can reach neither the sealed nor the public state.'));
  assert.ok(!(await serve(NONE, 'none')).includes(UNSIGNED), 'the control: a signed record shows no such banner');
});
