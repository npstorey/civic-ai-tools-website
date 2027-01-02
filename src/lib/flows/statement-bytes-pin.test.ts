// S4 W1 (npstorey/civic-ai-tools#335), criterion A5 (pin): the bytes `/api/flows` serves, the statement's hash, the
// base version and each source's version do not move, over the manifest's eight.
//
// W1 changes how the statement's source loop gets its manifest and configuration (the test hook, A14), and adds the
// classes beside the statement, never in it (premise 7). Every figure below was read from the real `GET /api/flows`
// handler at the base, website main `407b68c`, under the configuration this file sets (the eight sources configured,
// no analytics, no sign-in, no executor, no hosting platform), and is pinned here, so the head must serve the same
// bytes. An analysis whose record cites that hash still shows its statement as in force over the eight ("Where this
// question went", `where-it-went.ts:474-485` at the base); at the hundred (S6 B3) it reads as a reference.
//
// THE SHAPE THAT CAN FAIL. All eight sources are configured, the one pack among them, and three hosted in the sandbox,
// so a change to the loop's manifest, the variant it selects, a pack's address or the order of the sources moves a
// digest pinned here.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as nodeModule from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { beforeCheckbook190 } from './checkbook-pin-test-helper.ts';
import { beforeTheErrorOutputLine } from './error-output-line-test-helper.ts';

interface ResolveResult { url: string; format?: string | null; shortCircuit?: boolean }
type NextResolve = (specifier: string, context?: unknown) => ResolveResult;
const { registerHooks } = nodeModule as unknown as {
  registerHooks(hooks: { resolve?: (specifier: string, context: unknown, nextResolve: NextResolve) => ResolveResult }): void;
};

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, '..', '..');
function firstFile(base: string): string | null {
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch { /* next candidate */ }
  }
  return null;
}
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const found = firstFile(path.join(SRC, specifier.slice(2)));
      if (found === null) throw new Error(`A5 pin test hook: cannot resolve ${specifier}`);
      return { url: pathToFileURL(found).href, shortCircuit: true };
    }
    const from = (context as { parentURL?: string }).parentURL;
    if (specifier.startsWith('.') && !path.extname(specifier) && from?.startsWith('file:')) {
      const found = firstFile(path.resolve(path.dirname(fileURLToPath(from)), specifier));
      if (found !== null) return { url: pathToFileURL(found).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

for (const name of [
  'VERCEL_ENV', 'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'MODEL_API_BASE_URL',
  'NEXT_PUBLIC_ANALYTICS_SERVICE', 'NEXT_PUBLIC_ANALYTICS_ID', 'APP_HOST', 'NEXTAUTH_URL',
  'SITE_DEPLOYMENT_GUIDE_URL', 'DATA_COMMONS_API_KEY', 'SOCRATA_DEFAULT_PORTAL', 'LOCK_PORTAL', 'SOURCE_ROUTING',
]) delete process.env[name];
process.env.SOCRATA_MCP_URL = 'https://socrata.fixture.example';
process.env.DATA_COMMONS_MCP_URL = 'https://dc.fixture.example/mcp';
process.env.BOSTON_OPENCONTEXT_MCP_URL = 'https://boston.fixture.example/mcp';
process.env.CKAN_MCP_URL = 'https://ckan.fixture.example/mcp';
process.env.NYC_CHARTER_HOSTING = 'sandbox';
process.env.NYC_CHECKBOOK_HOSTING = 'sandbox';
process.env.NYS_LEGISLATION_HOSTING = 'sandbox';
process.env.NYS_LEGISLATION_API_KEY = 'fixture-legislation-key';
process.env.EXECUTOR_DRIVER = 'none';

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const route = (await import(pathToFileURL(path.join(SRC, 'app', 'api', 'flows', 'route.ts')).href)) as Mod;
const flows = (await import(pathToFileURL(path.join(SRC, 'lib', 'flows', 'statement.ts')).href)) as Mod;
const { whereItWentFromPackage } = (await import(pathToFileURL(path.join(SRC, 'lib', 'flows', 'where-it-went.ts')).href)) as Mod;
const inventoryHelpers = (await import(pathToFileURL(path.join(SRC, 'lib', 'mcp', 'inventory-test-helpers.ts')).href)) as Mod;

/** Read at the base, `407b68c`, from the real handler under this configuration. Re-pinned at S6 B1 (router 0.12.0 to
 *  0.13.1): the bytes and the hash move by Socrata's and City Record's freshness lines alone (60 bytes; 0.13.1 with the
 *  two lines set back reproduces `fac1218b…` at 11,562 bytes); the base version and every source's version do not.
 *  Re-pinned again at S6 B1 (the inventory file loaded): every row gains the file's `place`, and City Record's its
 *  `base`, and nothing else moves: with those two fields taken out the bytes are `8b81e4ae…`, 11,622 bytes, as
 *  `WITHOUT_PLACE_AND_BASE` asserts below.
 *  Re-pinned by npstorey/civic-ai-tools#379: the bytes and the hash move by the basis line on NYS Open Legislation's
 *  error output alone (45 bytes); with that line read back they are the values pinned before, as
 *  `BEFORE_THE_ERROR_OUTPUT_LINE` asserts below. No basis enters a version.
 *  Re-pinned by #927 (NYC Checkbook's package 1.6.3 to 1.9.0): the bytes, the hash and NYC Checkbook's version move, by
 *  the package's version and the source's line on how current its data is (16 bytes); with those read back they are the
 *  values pinned before (`e3fdc7b8…`, 12,242 bytes), as `BEFORE_CHECKBOOK_1_9_0` asserts below. */
const BEFORE_CHECKBOOK_1_9_0 = { sha256: 'e3fdc7b81f134592eda8179c13f7f38c1f0489858ccc0c75a921a7894a248d2e', length: 12242 };
const WITHOUT_PLACE_AND_BASE = { sha256: '8b81e4aebd7b0a72632f09556c0170eaa7c67354ee3fa21d849745d5a033e8b8', length: 11622 };
const BEFORE_THE_ERROR_OUTPUT_LINE = { sha256: '0629f74e5a5652f4991637fda936de68d2a4b849c205cd3faebf92710304ef1a', length: 12197 };
const AT_THE_BASE = {
  bytesSha256: '008de18ab3f3177839f3d282c186af0eb30b70b259fcbcb77f6a70313bfca999',
  length: 12258,
  hash: '008de18ab3f3177839f3d282c186af0eb30b70b259fcbcb77f6a70313bfca999',
  version: 'ce0f4f09dff9d9d998a00cca59b12ee92486752ce9d94ed1eb310eae01c69325',
  sources: {
    socrata: 'ad5fb26f9443c95c520b9523140352a2badc51f6f841db018d8a567f768de3e1',
    'data-commons': 'da03fdb61a3a3a6055cf53977fdbff2d84fb295000f52aa942b85ad6b4cd5e3b',
    'boston-opencontext': 'a73b8194f103d3d8f2e5594bd497b93d5a205f090707b13f6633b9f945f9a785',
    'nyc-charter': 'e381ddafc6d461ef1fdb913270aaac637d51801909613f6d7dc495fbcf6c7e61',
    'nyc-checkbook': 'c5ce71c68c85a4bf4695126c26f6fe601a5c9ce05bde121947b6b875d9b01e08',
    'nyc-record': 'dd85ba32e4af1e20ae5240db657877aad7e10b5f2bbf15472d50b811eb579327',
    'nys-legislation': '83b334e65e930c58f4adca15b11fe59e04e212c978fbd60d1b645693d587adf8',
    'ckan-server': '932f885b589590a5e59d72f42673879a0cdcf09f0dc1f4f9bc626920908daeae',
  } as Record<string, string>,
};

test('A5 (pin): over the manifest\'s eight, the bytes /api/flows serves, the hash, the base version and each source\'s version are the base\'s', async (t) => {
  // E8 (S6 B3), this test only: the subject is a byte pin over the manifest's eight; not the count.
  inventoryHelpers.admitTheEight();
  t.after(() => inventoryHelpers.admitTheFile());
  const response = await route.GET();
  assert.equal(response.status, 200);
  const bytes = Buffer.from(await response.arrayBuffer());
  const statement = JSON.parse(bytes.toString('utf8'));
  assert.equal(statement.sources.length, 8, 'premise: the eight sources are configured');
  assert.deepEqual(
    {
      bytesSha256: createHash('sha256').update(bytes).digest('hex'),
      length: bytes.length,
      hash: flows.statementHash(statement),
      version: statement.version,
      sources: Object.fromEntries(statement.sources.map((s: Mod) => [s.sourceId, s.version])),
    },
    AT_THE_BASE,
  );
  assert.equal(flows.computeBaseVersion(statement.recipients), AT_THE_BASE.version);
  for (const source of statement.sources) assert.equal(flows.computeSourceVersion(source), AT_THE_BASE.sources[source.sourceId], source.sourceId);
  // S6 B1: the move is the two fields the inventory file adds to the rows, and nothing else.
  assert.ok(statement.sources.every((s: Mod) => s.place !== undefined), 'a row has no place');
  assert.deepEqual(statement.sources.filter((s: Mod) => s.base !== undefined).map((s: Mod) => [s.sourceId, s.base]), [['nyc-record', 'socrata']]);
  const at163 = beforeCheckbook190(statement);
  const at163Bytes = Buffer.from(flows.serializeFlowsStatement(at163), 'utf8');
  assert.deepEqual({ sha256: createHash('sha256').update(at163Bytes).digest('hex'), length: at163Bytes.length }, BEFORE_CHECKBOOK_1_9_0);
  const before: Mod = beforeTheErrorOutputLine(at163);
  const beforeBytes = Buffer.from(flows.serializeFlowsStatement(before), 'utf8');
  assert.deepEqual({ sha256: createHash('sha256').update(beforeBytes).digest('hex'), length: beforeBytes.length }, BEFORE_THE_ERROR_OUTPUT_LINE);
  const without = Buffer.from(flows.serializeFlowsStatement({
    ...before,
    sources: before.sources.map(({ place: _place, base: _base, ...rest }: Mod) => rest), // eslint-disable-line @typescript-eslint/no-unused-vars
  }), 'utf8');
  assert.deepEqual({ sha256: createHash('sha256').update(without).digest('hex'), length: without.length }, WITHOUT_PLACE_AND_BASE);
});

// S6 B1: the hash moves (the place on every row), so a record citing the hash before B1 reads its statement as a
// reference from the merge on, as any statement change does (B1-2 lists the hash among the moves).
//
// S6 B3 (contract r2 §4, the change-log): at the hundred the statement carries the 91 rows the 2026-12-24 change log
// entry adds, so its hash moves again. Over the eight a record citing that hash still reads as in force; from B3's
// merge on, the statement this site serves is the hundred's, and the same record reads as a reference, dated and
// linked, as any statement change does. That entry lists every row the hundred adds here.
const LOG = fs.readFileSync(path.resolve(SRC, '..', 'docs', 'flows-changelog.md'), 'utf8');
const B3_ENTRY = (() => {
  const start = LOG.indexOf('\n## 2026-12-24');
  const end = LOG.indexOf('\n## ', start + 1);
  return LOG.slice(start + 1, end === -1 ? undefined : end);
})();

function recordCiting(hash: string, date: string) {
  const attr = (key: string, value: string) => ({ key, value: { stringValue: value } });
  return {
    trace: { resourceSpans: [{ scopeSpans: [{ spans: [{ name: 'analysis', spanId: 'root', attributes: [attr('analysis.sources_offered', '[]')] }] }] }] },
    extensions: { 'org.civicaitools.composition': { flowsStatement: { url: 'https://site.fixture.example/api/flows', hash, date }, sourcesOffered: [] } },
  };
}

test('A5 (pin): over the eight, an analysis whose record cites that hash still shows its statement as in force', async (t) => {
  // E8 (S6 B3), this test only: the subject is the eight's hash.
  inventoryHelpers.admitTheEight();
  t.after(() => inventoryHelpers.admitTheFile());
  const statement = await flows.buildFlowsStatement();
  const model = whereItWentFromPackage(recordCiting(AT_THE_BASE.hash, statement.date), statement);
  assert.ok(model, 'premise: the record has a trace');
  assert.deepEqual(model.statement, { kind: 'in-force' }, 'a record citing the base\'s hash no longer reads as in force over the eight');
});

test('S6 B3: at the hundred, a record citing the eight\'s hash reads its statement as a reference, and the 2026-12-24 change log entry lists every row the hundred adds', async () => {
  const statement = await flows.buildFlowsStatement();
  const added = statement.sources.map((s: Mod) => s.sourceId).filter((id: string) => !(id in AT_THE_BASE.sources));
  assert.equal(added.length, 91, `premise: the hundred adds ${added.length} rows to the eight`);
  assert.notEqual(flows.statementHash(statement), AT_THE_BASE.hash, 'premise: the hash did not move');
  const model = whereItWentFromPackage(recordCiting(AT_THE_BASE.hash, '2026-10-20'), statement);
  assert.ok(model, 'premise: the record has a trace');
  assert.deepEqual(model.statement, { kind: 'reference', date: '2026-10-20', url: 'https://site.fixture.example/api/flows' });
  const listed = [...B3_ENTRY.matchAll(/^\| `([a-z0-9-]+)` \| `[0-9a-f]{64}` \|/gm)].map((m) => m[1]);
  assert.deepEqual(added.filter((id: string) => !listed.includes(id)), [], 'the 2026-12-24 change log entry does not list a row the hundred adds');
});
