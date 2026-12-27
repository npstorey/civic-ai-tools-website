// #567: a sealed record's notebook bundle carries the same redacted commitment view the commitment route serves.
//
// THE CONTRACT. For a sealed record, under either label the row may hold (`sealed`, or the prior-era `committed`), the
// exported bundle carries no copy of the content's stored location, the record's title or its summary: not in the
// commitment view, not anywhere else in the file. A public record's bundle carries the unredacted view, as before.
//
// WHAT IS DRIVEN. The real bundle route (`evidence/[slug]/bundle/route.ts`) with the real view builder
// (`src/lib/evidence/commitment.ts` over produce-core) and the real creator gate. The seams replaced: `@/lib/db` (one
// record, one user, no attestations), `@/lib/storage` (one package) and the two session readers.
//
// WHAT MAKES IT ABLE TO FAIL. The three values are distinctive and hold characters each encoding changes. The whole
// file is searched for each one plain, JSON-escaped (once and twice), URL-encoded and in base64 at all three byte
// alignments. The same search over the same record made public finds all three, so an empty result is not the search's.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as nodeModule from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
const SRC = path.resolve(HERE, '..', '..');
const STUB_PREFIX = 'file:///sealed-bundle-stub/';
const STORAGE_INDEX = path.join(SRC, 'lib/storage/index.ts');

const STUB_SOURCE: Record<string, string> = {
  '@/lib/server-session': `export async function getServerSession() { return null; }`,
  '@/lib/api-auth': `export async function resolveRequestUser() { return globalThis.__sb.auth; }`,
  '@/lib/db': `
    import { evidenceRecords, attestationNodes, users } from '@/lib/db/schema';
    const W = () => globalThis.__sb;
    function rowsOf(table) {
      if (table === users) return [W().creator];
      if (table === evidenceRecords) return [{ ...W().record }];
      if (table === attestationNodes) return [];
      throw new Error('fixture: unexpected table');
    }
    export const db = {
      select() {
        let table;
        const chain = {
          from(t) { table = t; return chain; },
          where() { return chain; },
          limit: async (n) => rowsOf(table).slice(0, n),
          then: (resolve, reject) => Promise.resolve().then(() => rowsOf(table)).then(resolve, reject),
        };
        return chain;
      },
    };`,
  '@/lib/storage': `
    export async function getPackage(key) {
      const w = globalThis.__sb;
      return key === w.record.basePackageStorageKey ? JSON.parse(JSON.stringify(w.pkg)) : null;
    }`,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.prototype.hasOwnProperty.call(STUB_SOURCE, specifier)) {
      return { url: `${STUB_PREFIX}${encodeURIComponent(specifier)}.mjs`, format: 'module', shortCircuit: true };
    }
    if (specifier === 'next/server') return nextResolve('next/server.js', context);
    const parent = (context as { parentURL?: string }).parentURL;
    if (specifier.startsWith('.') && parent?.startsWith('file:') && path.resolve(path.dirname(fileURLToPath(parent)), specifier) === STORAGE_INDEX) {
      return { url: `${STUB_PREFIX}${encodeURIComponent('@/lib/storage')}.mjs`, format: 'module', shortCircuit: true };
    }
    const base = specifier.startsWith('@/')
      ? path.join(SRC, specifier.slice(2))
      : specifier.startsWith('.') && !path.extname(specifier) && parent?.startsWith('file:')
        ? path.resolve(path.dirname(fileURLToPath(parent)), specifier)
        : null;
    if (base !== null) {
      for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
  load(loadUrl, context, nextLoad) {
    if (loadUrl.startsWith(STUB_PREFIX)) {
      const key = decodeURIComponent(loadUrl.slice(STUB_PREFIX.length).replace(/\.mjs$/, ''));
      return { format: 'module', source: STUB_SOURCE[key], shortCircuit: true };
    }
    if (loadUrl.startsWith('file:') && loadUrl.endsWith('.json') && !loadUrl.includes('/node_modules/')) {
      return { format: 'module', source: `export default ${fs.readFileSync(fileURLToPath(loadUrl), 'utf8')};`, shortCircuit: true };
    }
    return nextLoad(loadUrl, context);
  },
});

// --- The fixture ---------------------------------------------------------------------------------------------------

const LOCATION = 'https://blobs.fixture.example/evidence-packages/committed/5e41ed0b5e41ed0b.json?part="a"&n=é';
const TITLE = 'Zqvarn "ledger" & the été count, 7?';
const SUMMARY = 'Wexlorn found 41 "rows" / day\nand one naïve gap & more?';
const PRIVATE_VALUES = { location: LOCATION, title: TITLE, summary: SUMMARY };
const SLUG = 'fixture-record-567567';
const CREATOR_ID = 'a5670000-0000-4000-8000-000000000567';

type Row = Record<string, unknown>;
interface SbGlobals { auth: { userId: string } | null; creator: Row; record: Row; pkg: Row }

const G: SbGlobals = {
  auth: { userId: CREATOR_ID },
  creator: { id: CREATOR_ID, githubId: '567', displayName: 'Fixture Creator', githubProfileUrl: 'https://github.com/fixture-creator' },
  record: {},
  // The package holds the title and the summary as well, where the route does not read them.
  pkg: {
    type: 'content/analysis/v1',
    signer: { bindingTier: 'platform', identifier: 'platform:fixture', displayName: 'Fixture Platform' },
    contentHash: 'c567'.repeat(16),
    metadata: { title: TITLE, summary: SUMMARY },
    extensions: {
      'org.civicaitools.notebook': {
        cells: [{ cell_type: 'code', metadata: {}, source: ['print(41)\n'], outputs: [], execution_count: 1 }],
        metadata: { kernelspec: { name: 'python3' } },
        nbformat: 4,
        nbformat_minor: 5,
      },
    },
  },
};
(globalThis as unknown as { __sb: SbGlobals }).__sb = G;

function record(visibility: string): Row {
  return {
    id: 'r567', slug: SLUG, creatorId: CREATOR_ID, title: TITLE, summary: SUMMARY,
    basePackageHash: `${'567'.repeat(21)}5`, basePackageStorageKey: LOCATION,
    basePackageSignature: JSON.stringify({ signature: 'QQ==', publicKey: 'QQ==', algorithm: 'Ed25519ph', kid: 'fixture-567' }),
    basePackageRfc3161Timestamp: null, basePackageRekorEntryId: null, basePackageRekorInclusionProof: null, basePackageRekorEntryBody: null,
    captureMethod: 'chat-flow-stream', contentProfile: 'datHere', visibility,
    withdrawnAt: null, withdrawnReason: null, reinstatedAt: null, reinstatedReason: null,
    createdAt: new Date('2026-06-15T12:00:00.000Z'),
  };
}

for (const name of Object.keys(process.env)) {
  if (/^(PUBLISHER|EVIDENCE)_/.test(name)) delete process.env[name];
}
process.env.PUBLISHER_SITE_ORIGIN = 'https://site.fixture.example';

type Handler = (request: Request, ctx: { params: Promise<{ slug: string }> }) => Promise<Response>;
const { GET } = (await import('./evidence/[slug]/bundle/route.ts')) as unknown as { GET: Handler };
const { buildCommitmentView, COMMITMENT_NAMESPACE_KEY } = await import('../../lib/evidence/commitment.ts');

async function bundleOf(visibility: string): Promise<string> {
  G.record = record(visibility);
  const response = await GET(new Request(`https://site.fixture.example/api/records/${SLUG}/bundle`), { params: Promise.resolve({ slug: SLUG }) });
  const text = await response.text();
  assert.equal(response.status, 200, text);
  return text;
}

// --- The search ----------------------------------------------------------------------------------------------------

/** `value` in base64 wherever it starts in a longer encoded text: the characters its own bytes alone decide. */
function base64Forms(value: string): string[] {
  const bytes = Buffer.from(value, 'utf8');
  return [0, 1, 2].flatMap((offset) => {
    const encoded = Buffer.concat([Buffer.alloc(offset), bytes]).toString('base64').replace(/=+$/, '');
    const own = encoded.slice(Math.ceil((offset * 8) / 6), Math.floor(((offset + bytes.length) * 8) / 6));
    return [own, own.replaceAll('+', '-').replaceAll('/', '_')];
  });
}

function formsOf(value: string): Record<string, string[]> {
  const escaped = JSON.stringify(value).slice(1, -1);
  return {
    plain: [value],
    'JSON-escaped': [escaped, JSON.stringify(escaped).slice(1, -1)],
    'URL-encoded': [encodeURIComponent(value), encodeURI(value), new URLSearchParams({ v: value }).toString().slice(2)],
    base64: base64Forms(value),
  };
}

/** Every private value the text holds, by name and form. */
function found(text: string): string[] {
  return Object.entries(PRIVATE_VALUES).flatMap(([name, value]) =>
    Object.entries(formsOf(value)).filter(([, forms]) => forms.some((form) => text.includes(form))).map(([form]) => `${name}: ${form}`));
}

test('#567 the search finds a value in each form it names, at any base64 alignment', () => {
  for (const [name, value] of Object.entries(PRIVATE_VALUES)) {
    assert.ok(found(`x${value}y`).includes(`${name}: plain`), name);
    assert.ok(found(JSON.stringify({ v: value })).includes(`${name}: JSON-escaped`), name);
    assert.ok(found(JSON.stringify({ v: JSON.stringify({ v: value }) })).includes(`${name}: JSON-escaped`), `${name}, escaped twice`);
    assert.ok(found(`?v=${encodeURIComponent(value)}`).includes(`${name}: URL-encoded`), name);
    for (const before of ['', 'a', 'ab']) {
      assert.ok(found(Buffer.from(`${before}${value} and more`).toString('base64')).includes(`${name}: base64`), `${name} after ${before.length} byte(s)`);
    }
  }
});

for (const visibility of ['sealed', 'committed']) {
  test(`#567 a bundle of a record labelled "${visibility}" holds no copy of its location, title or summary`, async () => {
    const text = await bundleOf(visibility);
    assert.deepEqual(found(text), []);
    const view = JSON.parse(text).metadata[COMMITMENT_NAMESPACE_KEY];
    for (const key of ['packageUrl', 'subjectTitle', 'subjectSummary']) assert.ok(!(key in view), key);
    // The proof is what the view is for: still there, and it says why no location is.
    assert.equal(view.visibility, 'sealed');
    assert.equal(view.packageHash, G.record.basePackageHash);
    assert.equal(view.signature.kid, 'fixture-567');
    assert.deepEqual(view.signer, G.pkg.signer);
  });
}

test('#567 a public record\'s bundle carries the unredacted view, and the same search finds all three values in it', async () => {
  const text = await bundleOf('public');
  assert.deepEqual(found(text).filter((f) => f.endsWith('JSON-escaped')), ['location: JSON-escaped', 'title: JSON-escaped', 'summary: JSON-escaped']);
  const unredacted = buildCommitmentView(G.record as never, G.creator as never, G.pkg as never, []);
  assert.equal(JSON.stringify(JSON.parse(text).metadata[COMMITMENT_NAMESPACE_KEY]), JSON.stringify(unredacted));
});
