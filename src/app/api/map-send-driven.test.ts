// OF4 criteria 2 and 3, the server's half (Sprint OF-1, website #810): what a click on "Open this map on …" makes the
// site's server send the map provider, and what the server answers the page.
//
// DRIVEN THROUGH THE REAL ROUTE HANDLER (`src/app/api/map-send/route.ts`), with the real send module, the real store
// helpers, the real record check (`plainMapProblem`) and the real read gate (`canReadRecord`). The seams replaced:
// `next-auth`, `@/lib/auth`, `@/lib/api-auth` (who the reader is), `@/lib/db` (the record's row) and the store
// (`@/lib/storage`, reached by its alias and by its relative path alike), an in-memory map of pathnames.
//
// THE PROVIDER is a raw-TCP stand-in on an OS-assigned port: it records each request's bytes as they arrive, and
// answers as the test sets it (`MODE`). The send's base reaches it through `setMapProviderForTests`, a parameter, not
// an environment variable. No test here reaches the provider's host.
//
// WHAT MAKES EACH REFUSAL ABLE TO FAIL. Every refusal is driven with the stand-in accepting, and the accepted case in
// this file shows it accepts; a refusal is read as zero requests at the stand-in, so a route that sent anyway fails.
//
// THE BODY IS THE STORED MAP, BYTE FOR BYTE (the seat's 7620809546, on the owner's test call: the provider accepted the
// stored map unchanged on the first call). The bytes the stand-in receives are asserted equal to the stored map's, for a
// record's map and for a run's kept map, and one fixed record's whole request is pinned as a golden (`SEND_GOLDEN`).
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import nodeCrypto from 'node:crypto';
import * as nodeModule from 'node:module';
import type { AddressInfo } from 'node:net';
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
const STUB_PREFIX = 'file:///civic-of4-send-stub/';
const STORAGE_INDEX = path.join(SRC, 'lib/storage/index.ts');

const STUB_SOURCE: Record<string, string> = {
  'next-auth': `export async function getServerSession() { return null; }`,
  '@/lib/auth': `export const authOptions = {};`,
  '@/lib/api-auth': `
    export async function resolveRequestUser() { return globalThis.__of4send.user; }
    export function hasPublishScope(auth) { return !!auth && Array.isArray(auth.scopes) && auth.scopes.includes('records:publish'); }`,
  // `limit()` answers the record's row. A query awaited without a limit (the lifecycle resolver's attestation read)
  // answers no attestation rows, so the resolver reads the row's legacy `withdrawnAt` / `reinstatedAt` columns.
  '@/lib/db': `
    const chain = { from: () => chain, where: () => chain, limit: async () => globalThis.__of4send.rows, then: (resolve, reject) => Promise.resolve([]).then(resolve, reject) };
    export const db = { select() { return chain; } };`,
  '@/lib/storage': `
    const S = () => globalThis.__of4send;
    export async function findBlob(pathname) {
      if (S().storeFails) throw new Error('fixture: no store');
      return S().blobs.has(pathname) ? { pathname, url: 'https://storage.invalid/' + pathname, uploadedAt: new Date(0).toISOString(), size: S().blobs.get(pathname).length } : null;
    }
    export async function putBlob(pathname, body) {
      if (S().storeFails) throw new Error('fixture: no store');
      if (S().blobs.has(pathname)) throw new Error('fixture: the key is held');
      S().blobs.set(pathname, body); S().puts.push(pathname); return 'https://storage.invalid/' + pathname;
    }
    export async function getBlobText(url) { const p = url.replace('https://storage.invalid/', ''); return S().blobs.has(p) ? S().blobs.get(p) : null; }
    export async function getPackageText(url) { return S().packages.has(url) ? S().packages.get(url) : null; }
    export async function getPackage() { return null; }
    export async function listBlobs() { return { items: [], hasMore: false }; }
    export async function deleteBlob() {}
    export async function grantClientUpload(ctx) { await ctx.onBeforeGrant(S().grantPathname); return { type: 'blob.generate-client-token', clientToken: 'fixture' }; }`,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.prototype.hasOwnProperty.call(STUB_SOURCE, specifier)) {
      return { url: `${STUB_PREFIX}${encodeURIComponent(specifier)}.mjs`, format: 'module', shortCircuit: true };
    }
    if (specifier === 'next/server') return nextResolve('next/server.js', context);
    if (/^next\/[a-z-]+$/.test(specifier)) return nextResolve(`${specifier}.js`, context);
    const parent = (context as { parentURL?: string }).parentURL;
    // Item 8's hygiene: a module that imports the store by its relative path reaches the same stub.
    if (specifier.startsWith('.') && parent?.startsWith('file:') && path.resolve(path.dirname(fileURLToPath(parent)), specifier) === STORAGE_INDEX) {
      return { url: `${STUB_PREFIX}${encodeURIComponent('@/lib/storage')}.mjs`, format: 'module', shortCircuit: true };
    }
    if (specifier.startsWith('@/')) {
      const base = path.join(SRC, specifier.slice(2));
      for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        try {
          if (fs.statSync(candidate).isFile()) return { url: pathToFileURL(candidate).href, shortCircuit: true };
        } catch { /* next candidate */ }
      }
      throw new Error(`OF4 send test hook: cannot resolve ${specifier}`);
    }
    if (specifier.startsWith('.') && !path.extname(specifier) && parent?.startsWith('file:')) {
      const base = path.resolve(path.dirname(fileURLToPath(parent)), specifier);
      for (const candidate of [`${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        if (fs.existsSync(candidate)) return { url: pathToFileURL(candidate).href, shortCircuit: true };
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
      const json = fs.readFileSync(fileURLToPath(loadUrl), 'utf8');
      return { format: 'module', source: `export default ${json};`, shortCircuit: true };
    }
    return nextLoad(loadUrl, context);
  },
});

interface SendGlobals {
  user: { userId: string; scopes: string[]; method: string } | null;
  rows: Array<Record<string, unknown>>;
  blobs: Map<string, string>;
  puts: string[];
  packages: Map<string, string>;
  storeFails: boolean;
  grantPathname: string;
}
const G: SendGlobals = { user: null, rows: [], blobs: new Map(), puts: [], packages: new Map(), storeFails: false, grantPathname: '' };
(globalThis as unknown as { __of4send: SendGlobals }).__of4send = G;

// --- The environment: production's identity, the setting on ------------------------------------------------------------

const SITE = 'https://civicaitools.org';
for (const name of ['PUBLISHER_SITE_ORIGIN', 'EVIDENCE_SITE_ORIGIN', 'SITE_BRAND_NAME', 'APP_HOST', 'MARKETING_HOST', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy']) delete process.env[name];
process.env.SITE_OUTPUT_FORMAT = 'on';
process.env.PUBLISHER_SITE_ORIGIN = SITE;
process.env.SITE_BRAND_NAME = 'Civic AI Tools';

/** Run `fn` with these environment variables set (undefined: deleted), then put them back. */
async function withEnv<T>(vars: Record<string, string | undefined>, fn: () => Promise<T> | T): Promise<T> {
  const before = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(vars)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { return await fn(); } finally {
    for (const [k, v] of Object.entries(before)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}

// --- The stand-in provider: raw TCP, every request's bytes recorded ---------------------------------------------------

type Mode = 'accept' | 'busy' | 'server-error' | 'malformed' | 'error-key' | 'other-host' | 'plain-http-link' | 'hang' | 'drop';
let MODE: Mode = 'accept';
interface Received { head: string; body: Buffer; raw: Buffer }
const RECEIVED: Received[] = [];
const BODY_MARKER = 'fixture-provider-body-marker';

const provider = net.createServer((socket) => {
  let buf = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    const end = buf.indexOf('\r\n\r\n');
    if (end < 0) return;
    const head = buf.subarray(0, end).toString('latin1');
    const length = Number(/\r\ncontent-length: *(\d+)/i.exec(head)?.[1] ?? '0');
    if (buf.length < end + 4 + length) return;
    RECEIVED.push({ head, body: buf.subarray(end + 4, end + 4 + length), raw: Buffer.from(buf) });
    buf = Buffer.alloc(0);
    const port = (provider.address() as AddressInfo).port;
    const json = (status: number, reason: string, value: unknown) => {
      const text = JSON.stringify(value);
      socket.end(`HTTP/1.1 ${status} ${reason}\r\ncontent-type: application/json\r\ncontent-length: ${Buffer.byteLength(text)}\r\nconnection: close\r\n\r\n${text}`);
    };
    const expiresAt = '2026-12-12T00:00:00.000Z';
    switch (MODE) {
      case 'accept': return json(201, 'Created', { url: `https://127.0.0.1/m/fixture-${port}`, expiresAt, editToken: 'fixture-edit-token' });
      case 'busy': return json(429, 'Too Many Requests', { error: BODY_MARKER });
      case 'server-error': return json(502, 'Bad Gateway', { error: BODY_MARKER });
      case 'malformed': return json(200, 'OK', { ok: true });
      case 'error-key': return json(200, 'OK', { url: `https://127.0.0.1/m/x`, expiresAt, error: BODY_MARKER });
      case 'other-host': return json(201, 'Created', { url: 'https://maps.elsewhere.invalid/m/x', expiresAt });
      case 'plain-http-link': return json(201, 'Created', { url: 'http://127.0.0.1/m/x', expiresAt });
      case 'hang': return; // never answers
      case 'drop': socket.destroy(); return;
    }
  });
  socket.on('error', () => {});
});
await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', () => resolve()));
provider.unref();
const PROVIDER_BASE = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;

// --- The modules under test, read through computed paths so this file typechecks before they exist --------------------

const importOrNull = async (rel: string): Promise<Record<string, unknown> | null> => {
  try { return (await import(pathToFileURL(path.join(SRC, rel)).href)) as Record<string, unknown>; } catch (e) {
    if ((e as { code?: string }).code === 'ERR_MODULE_NOT_FOUND' && String((e as Error).message).includes(rel.split('/').pop()!)) return null;
    throw e;
  }
};
const route = (await importOrNull('app/api/map-send/route.ts')) as { POST?: (request: Request) => Promise<Response> } | null;
const send = (await importOrNull('lib/output-format/map-send.ts')) as {
  outboundUserAgent?: () => string | null;
  mapBlobPathname?: (hash: string) => string;
  setMapProviderForTests?: (o: { base?: string; timeoutMs?: number }) => () => void;
  storeRunMap?: (map: unknown) => Promise<string | null>;
} | null;
const uploadRoute = (await import('./blob/upload-token/route.ts')) as unknown as { POST: (request: Request) => Promise<Response> };
const { NextRequest } = (await import('next/server')) as unknown as { NextRequest: new (input: string, init?: RequestInit) => Request };

function requireRoute(): (request: Request) => Promise<Response> {
  assert.equal(typeof route?.POST, 'function', 'there is no POST at src/app/api/map-send/route.ts');
  assert.equal(typeof send?.setMapProviderForTests, 'function', 'map-send.ts sets no stand-in provider for tests');
  send!.setMapProviderForTests!({ base: PROVIDER_BASE, timeoutMs: 400 });
  return route!.POST!;
}

// --- Fixtures: a map the site built, kept by its hash; a record that carries one ---------------------------------------

const MAP = {
  name: 'The 3 mapped rows from dataset pts1-0001', description: '', basemap: null, extent: { zoom: { mode: 'range', min: 0, max: 22 } }, view: null, legend: null,
  features: [
    { type: 'Feature', id: '1', geometry: { type: 'Point', coordinates: [-73.990001, 40.712801] }, properties: { name: 'Noise' } },
    { type: 'Feature', id: '2', geometry: { type: 'Point', coordinates: [-73.980003, 40.720002] }, properties: { name: 'fixture-map-marker' } },
    { type: 'Feature', id: '4', geometry: { type: 'Point', coordinates: [-73.950004, 40.750005] }, properties: { name: 'Rodent' } },
  ],
};
const MAP_BYTES = JSON.stringify(MAP);
const sha256 = (s: string) => nodeCrypto.createHash('sha256').update(s, 'utf8').digest('hex');
const MAP_HASH = sha256(MAP_BYTES);
/** A map the packager's check refuses (a basemap), stored under its own hash so only the check can refuse it. */
const BAD_MAP_BYTES = JSON.stringify({ ...MAP, basemap: { type: 'X' } });
const KEY = 'org.civicaitools.output-format';
const keyOf = (hash: string) => `evidence-refs/${hash}.map.json`;
const keep = (bytes: string, hash = sha256(bytes)) => { G.blobs.set(keyOf(hash), bytes); return hash; };

const recordPackage = (ext: unknown) => JSON.stringify({ schema: 'fixture', extensions: ext === undefined ? {} : { [KEY]: ext } });
const DRAWN_EXT = { preset: { id: 'plain-map', version: '1' }, outcome: { drawn: true }, counts: { returned: 5, drawn: 3, withoutLocation: 2, beyondCap: 0 }, map: MAP };
type RecordLifecycle = { withdrawnAt: Date | null; withdrawnReason: string | null; reinstatedAt: Date | null; reinstatedReason: string | null };
const NEVER_WITHDRAWN: RecordLifecycle = { withdrawnAt: null, withdrawnReason: null, reinstatedAt: null, reinstatedReason: null };
/** The seat's R2: a record its author withdrew, and one withdrawn and then reinstated (the legacy columns, §8.10.4). */
const WITHDRAWN: RecordLifecycle = { withdrawnAt: new Date('2026-11-01T00:00:00.000Z'), withdrawnReason: 'fixture', reinstatedAt: null, reinstatedReason: null };
const REINSTATED: RecordLifecycle = { ...WITHDRAWN, reinstatedAt: new Date('2026-11-05T00:00:00.000Z'), reinstatedReason: 'fixture' };
function holdRecord(slug: string, ext: unknown, row: Partial<{ visibility: string; creatorId: string; lifecycle: RecordLifecycle }> = {}) {
  const url = `https://storage.invalid/evidence-packages/${slug}.json`;
  G.packages.set(url, recordPackage(ext));
  G.rows = [{
    slug, basePackageStorageKey: url, visibility: row.visibility ?? 'public', creatorId: row.creatorId ?? 'creator-1',
    basePackageHash: sha256(slug), ...(row.lifecycle ?? NEVER_WITHDRAWN),
  }];
}

/** The click, as the site's own page sends it, with everything a reader's browser adds beside it. */
const READER_HEADERS = {
  'content-type': 'application/json',
  origin: SITE,
  'sec-fetch-site': 'same-origin',
  cookie: 'next-auth.session-token=fixture-reader-cookie; civicaitools.consent=fixture-consent',
  referer: `${SITE}/ask?fixture-referer-marker`,
  'x-forwarded-for': '198.51.100.77',
  'accept-language': 'fr-CA,fr;q=0.9',
  'user-agent': 'FixtureReaderBrowser/9.9',
  authorization: 'Bearer fixture-reader-token',
};
function click(body: unknown, headers: Record<string, string | undefined> = READER_HEADERS): Request {
  const h = Object.fromEntries(Object.entries(headers).filter(([, v]) => v !== undefined)) as Record<string, string>;
  return new NextRequest(`${SITE}/api/map-send`, { method: 'POST', headers: h, body: typeof body === 'string' ? body : JSON.stringify(body) });
}
async function drive(request: Request): Promise<{ status: number; body: Record<string, unknown>; sent: Received[] }> {
  const POST = requireRoute();
  RECEIVED.length = 0;
  const res = await POST(request);
  const text = await res.text();
  let body: Record<string, unknown> = {};
  try { body = JSON.parse(text) as Record<string, unknown>; } catch { body = { unparsed: text }; }
  return { status: res.status, body, sent: [...RECEIVED] };
}
const headersOf = (r: Received) => r.head.split('\r\n').slice(1).map((l) => { const i = l.indexOf(':'); return [l.slice(0, i).toLowerCase(), l.slice(i + 1).trim()] as const; });

// --- Criterion 2 (red): the User-Agent ---------------------------------------------------------------------------------

test('OF4 criterion 2 (red): the User-Agent on production is CivicAITools/1.0 (+https://civicaitools.org) exactly', async () => {
  assert.equal(typeof send?.outboundUserAgent, 'function', 'map-send.ts has no outboundUserAgent');
  assert.equal(send!.outboundUserAgent!(), 'CivicAITools/1.0 (+https://civicaitools.org)');
});

test('OF4 criterion 2 (red): with no brand set the origin\'s host names the site, never this site\'s name; with no origin, no User-Agent', async () => {
  assert.equal(typeof send?.outboundUserAgent, 'function', 'map-send.ts has no outboundUserAgent');
  await withEnv({ SITE_BRAND_NAME: undefined, PUBLISHER_SITE_ORIGIN: 'https://example.org' }, () => {
    assert.equal(send!.outboundUserAgent!(), 'example.org/1.0 (+https://example.org)');
  });
  await withEnv({ SITE_BRAND_NAME: 'Maps · Ville de Québec', PUBLISHER_SITE_ORIGIN: 'https://cartes.example.org/' }, () => {
    assert.equal(send!.outboundUserAgent!(), 'MapsVilledeQubec/1.0 (+https://cartes.example.org)');
  });
  await withEnv({ PUBLISHER_SITE_ORIGIN: undefined, EVIDENCE_SITE_ORIGIN: undefined }, () => {
    assert.equal(send!.outboundUserAgent!(), null);
  });
});

// --- Criterion 2 (red): the store's key, and the rule it keeps ----------------------------------------------------------

test('OF4 criterion 2 (red): a kept map\'s key is evidence-refs/<sha256>.map.json, which no upload grant can write', async () => {
  assert.equal(typeof send?.mapBlobPathname, 'function', 'map-send.ts has no mapBlobPathname');
  const pathname = send!.mapBlobPathname!(MAP_HASH);
  assert.equal(pathname, keyOf(MAP_HASH));
  // The rule: the key sits outside what any upload grant can write. Driven through the real grant route, with a
  // reader the grant would otherwise serve; the control, a one-extension key under the same prefix, is granted.
  G.user = { userId: 'creator-1', scopes: ['records:publish'], method: 'bearer' };
  const grant = async (p: string) => {
    G.grantPathname = p;
    const res = await uploadRoute.POST(new NextRequest(`${SITE}/api/blob/upload-token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }));
    return res.status;
  };
  // A grant needs a site that can sign (#550): a made-up key, unusable, read for its presence only.
  const signs = {
    PUBLISHER_SIGNING_KEY: 'fixture-not-a-key', // gitleaks:allow
    PUBLISHER_KEY_ID: 'fixture-kid',
    PUBLISHER_SIGNER_BINDING_TIER: 'self-asserted',
    PUBLISHER_SIGNER_IDENTIFIER: 'site.fixture.example',
    PUBLISHER_SIGNER_DISPLAY_NAME: 'Fixture publisher',
    PUBLISHER_PLATFORM_AGENT_TITLE: 'Fixture platform',
  };
  try {
    await withEnv(signs, async () => {
      assert.equal(await grant(`evidence-refs/${MAP_HASH}.json`), 200, 'premise: the grant serves a one-extension key');
      assert.equal(await grant(pathname), 400, 'an upload grant would write the kept map\'s key');
    });
  } finally { G.user = null; }
});

test('OF4 criterion 2 (red): a live run\'s map is kept once, by the hash of its bytes; a store that fails keeps nothing and says so', async () => {
  assert.equal(typeof send?.storeRunMap, 'function', 'map-send.ts has no storeRunMap');
  G.blobs.clear(); G.puts.length = 0;
  assert.equal(await send!.storeRunMap!(MAP), MAP_HASH);
  assert.equal(await send!.storeRunMap!(MAP), MAP_HASH);
  assert.deepEqual(G.puts, [keyOf(MAP_HASH)], 'the map was written more than once, or under another key');
  assert.equal(sha256(G.blobs.get(keyOf(MAP_HASH))!), MAP_HASH, 'the stored bytes do not hash to their key');
  G.blobs.clear(); G.storeFails = true;
  try { assert.equal(await send!.storeRunMap!(MAP), null); } finally { G.storeFails = false; }
});

// --- Criterion 2 (red): the send, for a run and for a record --------------------------------------------------------------

test('OF4 criterion 2 (red): a click on a run\'s kept map makes exactly one request: POST /api/ephemeral-maps, premise (c)\'s header set, the site\'s User-Agent, nothing of the reader', async () => {
  G.blobs.clear(); MODE = 'accept';
  const hash = keep(MAP_BYTES);
  const r = await drive(click({ run: hash }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.outcome, 'opened');
  assert.match(String(r.body.url), /^https:\/\/127\.0\.0\.1\/m\/fixture-/);
  assert.equal(r.sent.length, 1, `requests at the provider: ${r.sent.length}`);
  const [req] = r.sent;
  assert.equal(req.head.split('\r\n')[0], 'POST /api/ephemeral-maps HTTP/1.1');
  const headers = headersOf(req);
  assert.deepEqual(headers.map(([k]) => k).sort(), ['accept', 'accept-encoding', 'accept-language', 'connection', 'content-length', 'content-type', 'host', 'sec-fetch-mode', 'user-agent']);
  const h = Object.fromEntries(headers);
  assert.equal(h['user-agent'], 'CivicAITools/1.0 (+https://civicaitools.org)');
  assert.equal(h['content-type'], 'application/json');
  assert.equal(h.host, new URL(PROVIDER_BASE).host);
  assert.equal(h.accept, '*/*');
  assert.equal(h['accept-language'], '*', 'the reader\'s language was forwarded');
  assert.equal(h['sec-fetch-mode'], 'cors');
  assert.equal(h['accept-encoding'], 'gzip, deflate');
  assert.equal(h.connection, 'keep-alive');
  assert.equal(Number(h['content-length']), req.body.length, 'content-length does not state the body the stand-in received');
  const raw = req.raw.toString('latin1');
  for (const marker of ['fixture-reader-cookie', 'fixture-consent', 'fixture-referer-marker', '198.51.100.77', 'fr-CA', 'FixtureReaderBrowser', 'fixture-reader-token', 'session-token']) {
    assert.ok(!raw.includes(marker), `the request carried the reader's ${marker}`);
  }
});

test('OF4 criterion 2 (red): a click on a public record\'s drawn map sends it, read on the server from the stored package', async () => {
  G.blobs.clear(); MODE = 'accept';
  holdRecord('fixture-public', DRAWN_EXT);
  const r = await drive(click({ record: 'fixture-public' }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.outcome, 'opened');
  assert.equal(r.sent.length, 1);
  assert.equal(Object.fromEntries(headersOf(r.sent[0]))['user-agent'], 'CivicAITools/1.0 (+https://civicaitools.org)');
});

// --- Criterion 2 (pin): the body is the stored map, byte for byte (7620809546) ------------------------------------------

test('OF4 criterion 2 (pin): the body the provider receives is the stored map\'s bytes, exactly, for a record and for a run', async () => {
  MODE = 'accept';
  G.blobs.clear();
  holdRecord('fixture-public', DRAWN_EXT);
  const record = await drive(click({ record: 'fixture-public' }));
  assert.equal(record.sent.length, 1, `requests at the provider: ${record.sent.length}`);
  assert.ok(record.sent[0].body.equals(Buffer.from(MAP_BYTES, 'utf8')), `a record's send is not the stored map's bytes: ${record.sent[0].body.toString('utf8').slice(0, 200)}`);
  G.blobs.clear();
  const hash = keep(MAP_BYTES);
  const run = await drive(click({ run: hash }));
  assert.equal(run.sent.length, 1, `requests at the provider: ${run.sent.length}`);
  assert.ok(run.sent[0].body.equals(Buffer.from(G.blobs.get(keyOf(hash))!, 'utf8')), `a run's send is not the kept map's bytes: ${run.sent[0].body.toString('utf8').slice(0, 200)}`);
  assert.equal(sha256(run.sent[0].body.toString('utf8')), hash, 'a run\'s send does not hash to the key it was kept under');
});

/** The map the owner's test call sent and the provider accepted (contract premise (c); 543 bytes, sha256 `ce3ddad6…`). */
const GOLDEN_MAP = {
  name: 'The 3 mapped rows from dataset pts1-0001', description: '', basemap: null, extent: { zoom: { mode: 'range', min: 0, max: 22 } }, view: null, legend: null,
  features: [
    { type: 'Feature', id: '1', geometry: { type: 'Point', coordinates: [-73.990001, 40.712801] }, properties: { name: 'Noise' } },
    { type: 'Feature', id: '2', geometry: { type: 'Point', coordinates: [-73.980003, 40.720002] }, properties: { name: 'Heat' } },
    { type: 'Feature', id: '4', geometry: { type: 'Point', coordinates: [-73.950004, 40.750005] }, properties: { name: 'Rodent' } },
  ],
};
const GOLDEN_MAP_SHA256 = 'ce3ddad6aacf1917398120451182be2234c35367c8553a0ea3218db2605df4b9';

/**
 * One fixed record's whole request, as the stand-in received it: the request line, every header in the order sent with
 * its value, and the body. The stand-in's port is the OS's, so the host header's port reads `<port>`; nothing else is
 * normalised. Measured by this file at OF4-R2 against the real route and Node 24's `fetch`.
 */
const SEND_GOLDEN = [
  'POST /api/ephemeral-maps HTTP/1.1',
  'host: 127.0.0.1:<port>',
  'connection: keep-alive',
  'content-type: application/json',
  'user-agent: CivicAITools/1.0 (+https://civicaitools.org)',
  'accept: */*',
  'accept-language: *',
  'sec-fetch-mode: cors',
  'accept-encoding: gzip, deflate',
  'content-length: 543',
  '',
  JSON.stringify(GOLDEN_MAP),
].join('\r\n');

test('OF4 criterion 2 (pin): one fixed record\'s whole request, byte for byte, is the golden', async () => {
  assert.equal(sha256(JSON.stringify(GOLDEN_MAP)), GOLDEN_MAP_SHA256, 'premise: the golden map is not the bytes the owner\'s test call sent');
  MODE = 'accept';
  G.blobs.clear();
  holdRecord('fixture-golden', { ...DRAWN_EXT, map: GOLDEN_MAP });
  const r = await drive(click({ record: 'fixture-golden' }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.sent.length, 1, `requests at the provider: ${r.sent.length}`);
  const port = new URL(PROVIDER_BASE).port;
  const measured = r.sent[0].raw.toString('latin1').split(`\r\nhost: 127.0.0.1:${port}\r\n`).join('\r\nhost: 127.0.0.1:<port>\r\n');
  console.log(`# OF4 send golden: ${JSON.stringify(measured)}`);
  assert.equal(measured, SEND_GOLDEN);
});

test('OF4 criterion 2 (red): a private record\'s map is sent for its creator, and for no one else', async () => {
  G.blobs.clear(); MODE = 'accept';
  holdRecord('fixture-sealed', DRAWN_EXT, { visibility: 'sealed', creatorId: 'creator-1' });
  G.user = { userId: 'someone-else', scopes: [], method: 'session' };
  try {
    const other = await drive(click({ record: 'fixture-sealed' }));
    assert.equal(other.sent.length, 0, 'a private record\'s map was sent for a reader who may not read it');
    assert.notEqual(other.body.outcome, 'opened');
    G.user = { userId: 'creator-1', scopes: [], method: 'session' };
    const creator = await drive(click({ record: 'fixture-sealed' }));
    assert.equal(creator.sent.length, 1, 'premise: the creator\'s click sends');
  } finally { G.user = null; }
});

// --- Criterion 2 (red): each case that sends nothing, with a stand-in that would accept --------------------------------

const REFUSALS: Array<[string, () => Request, (() => void)?, Record<string, string | undefined>?]> = [
  ['a request from another site (a foreign Origin)', () => click({ run: MAP_HASH }, { ...READER_HEADERS, origin: 'https://elsewhere.example', 'sec-fetch-site': undefined })],
  ['a request from another site (Sec-Fetch-Site cross-site)', () => click({ run: MAP_HASH }, { ...READER_HEADERS, origin: undefined, 'sec-fetch-site': 'cross-site' })],
  ['a request from another site (Sec-Fetch-Site same-site)', () => click({ run: MAP_HASH }, { ...READER_HEADERS, origin: undefined, 'sec-fetch-site': 'same-site' })],
  ['a foreign Origin beside a same-origin Sec-Fetch-Site', () => click({ run: MAP_HASH }, { ...READER_HEADERS, origin: 'https://elsewhere.example' })],
  ['an opaque Origin', () => click({ run: MAP_HASH }, { ...READER_HEADERS, origin: 'null', 'sec-fetch-site': undefined })],
  ['a request carrying neither header', () => click({ run: MAP_HASH }, { ...READER_HEADERS, origin: undefined, 'sec-fetch-site': undefined })],
  ['a request naming a map instead of a kept one', () => click({ map: MAP })],
  ['a request naming both a run and a record', () => click({ run: MAP_HASH, record: 'fixture-public' })],
  ['a body that is not JSON', () => click('run=1')],
  ['a hash the store does not hold', () => click({ run: 'a'.repeat(64) })],
  ['a hash that is not a hash', () => click({ run: 'evidence-refs/x' })],
  ['stored bytes that do not hash to their key', () => click({ run: MAP_HASH }), () => { G.blobs.set(keyOf(MAP_HASH), MAP_BYTES.replace('Noise', 'Noisy')); }],
  ['stored bytes that fail the packager\'s map check', () => click({ run: sha256(BAD_MAP_BYTES) }), () => { keep(BAD_MAP_BYTES); }],
  ['a record that does not exist', () => click({ record: 'fixture-none' }), () => { G.rows = []; }],
  ['a record with no drawn map', () => click({ record: 'fixture-nomap' }), () => { holdRecord('fixture-nomap', { preset: { id: 'plain-map', version: '1' }, outcome: { drawn: false, reason: 'no-location-columns' }, counts: { returned: 2, drawn: 0, withoutLocation: 2, beyondCap: 0 } }); }],
  ['a record with no output format', () => click({ record: 'fixture-auto' }), () => { holdRecord('fixture-auto', undefined); }],
  ['a record whose map fails the packager\'s check', () => click({ record: 'fixture-badmap' }), () => { holdRecord('fixture-badmap', { ...DRAWN_EXT, map: { ...MAP, legend: { x: 1 } } }); }],
  ['a record its author withdrew (R2)', () => click({ record: 'fixture-withdrawn' }), () => { holdRecord('fixture-withdrawn', DRAWN_EXT, { lifecycle: WITHDRAWN }); }],
  ['an instance with no site origin set', () => click({ run: MAP_HASH }), undefined, { PUBLISHER_SITE_ORIGIN: undefined, EVIDENCE_SITE_ORIGIN: undefined }],
  ['the setting off', () => click({ run: MAP_HASH }), undefined, { SITE_OUTPUT_FORMAT: undefined }],
];

for (const [name, request, arrange, env] of REFUSALS) {
  test(`OF4 criterion 2 (red): sends nothing for ${name}`, async () => {
    requireRoute();
    G.blobs.clear(); MODE = 'accept';
    keep(MAP_BYTES);
    holdRecord('fixture-public', DRAWN_EXT);
    arrange?.();
    const r = await withEnv(env ?? {}, () => drive(request()));
    assert.equal(r.sent.length, 0, `${name}: the provider received ${r.sent.length} request(s); the route answered ${r.status} ${JSON.stringify(r.body)}`);
    assert.notEqual(r.body.outcome, 'opened');
    assert.ok(r.status >= 400, `${name}: answered ${r.status}`);
  });
}

test('OF4 criterion 2 (R2): a record withdrawn and then reinstated sends its map, as one never withdrawn does', async () => {
  G.blobs.clear(); MODE = 'accept';
  holdRecord('fixture-reinstated', DRAWN_EXT, { lifecycle: REINSTATED });
  const r = await drive(click({ record: 'fixture-reinstated' }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.outcome, 'opened');
  assert.equal(r.sent.length, 1, `requests at the provider: ${r.sent.length}`);
});

test('OF4 criterion 2 (red): a run\'s map the store no longer holds answers not-kept (the swept line), and nothing is sent', async () => {
  G.blobs.clear(); MODE = 'accept';
  const r = await drive(click({ run: MAP_HASH }));
  assert.equal(r.sent.length, 0);
  assert.equal(r.status, 404);
  assert.equal(r.body.outcome, 'not-kept');
});

test('OF4 criterion 2 (red): each header the route reads lets the site\'s own page through on its own', async () => {
  G.blobs.clear(); MODE = 'accept';
  keep(MAP_BYTES);
  const originOnly = await drive(click({ run: MAP_HASH }, { ...READER_HEADERS, 'sec-fetch-site': undefined }));
  const fetchSiteOnly = await drive(click({ run: MAP_HASH }, { ...READER_HEADERS, origin: undefined }));
  assert.equal(originOnly.sent.length, 1, `Origin alone: ${originOnly.status}`);
  assert.equal(fetchSiteOnly.sent.length, 1, `Sec-Fetch-Site alone: ${fetchSiteOnly.status}`);
  // The app host's own pages (split-host topology: `/ask` is served on APP_HOST) are the site's own pages.
  const appHost = await withEnv({ APP_HOST: 'app.civicaitools.org' }, () => drive(click({ run: MAP_HASH }, { ...READER_HEADERS, origin: 'https://app.civicaitools.org', 'sec-fetch-site': undefined })));
  assert.equal(appHost.sent.length, 1, `the app host's page: ${appHost.status}`);
});

// --- Criterion 2 (red): through the site's outbound dispatcher, and facts-only logs ---------------------------------------

test('OF4 criterion 2 (red): the send leaves through the site\'s outbound dispatcher, so a configured proxy carries it', async () => {
  requireRoute();
  const { getGlobalDispatcher, setGlobalDispatcher } = await import('undici');
  const { installOutboundProxyDispatcher } = await import('../../lib/outbound-proxy.ts');
  const connects: string[] = [];
  const proxy = net.createServer((socket) => {
    socket.once('data', (chunk) => {
      connects.push(chunk.toString('latin1').split('\r\n')[0]);
      socket.end('HTTP/1.1 403 Forbidden\r\ncontent-length: 0\r\n\r\n');
    });
    socket.on('error', () => {});
  });
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', () => resolve()));
  const before = getGlobalDispatcher();
  const restore = send!.setMapProviderForTests!({ base: 'https://maps.provider.invalid' });
  try {
    G.blobs.clear(); keep(MAP_BYTES);
    installOutboundProxyDispatcher({ HTTPS_PROXY: `http://127.0.0.1:${(proxy.address() as AddressInfo).port}` });
    RECEIVED.length = 0;
    const res = await route!.POST!(click({ run: MAP_HASH }));
    assert.deepEqual(connects, ['CONNECT maps.provider.invalid:443 HTTP/1.1'], 'the send did not reach the configured proxy');
    assert.equal(RECEIVED.length, 0);
    assert.equal(res.status, 502, 'a send the proxy refused is the failure line');
  } finally {
    setGlobalDispatcher(before);
    restore();
    send!.setMapProviderForTests!({ base: PROVIDER_BASE });
    proxy.close();
  }
});

test('OF4 criterion 2 (red): the route logs facts only: never the map, the provider\'s answer or the reader\'s request', async () => {
  requireRoute();
  const lines: string[] = [];
  const saved = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  for (const k of ['log', 'warn', 'error', 'info'] as const) console[k] = (...args: unknown[]) => { lines.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')); };
  try {
    for (const mode of ['accept', 'busy', 'server-error', 'malformed', 'drop'] as Mode[]) {
      G.blobs.clear(); keep(MAP_BYTES); MODE = mode;
      await drive(click({ run: MAP_HASH }));
    }
  } finally { Object.assign(console, saved); MODE = 'accept'; }
  const all = lines.join('\n');
  for (const marker of ['fixture-map-marker', BODY_MARKER, 'fixture-edit-token', 'fixture-reader-cookie', 'fixture-referer-marker', '198.51.100.77', 'Noise']) {
    assert.ok(!all.includes(marker), `a log line carried ${marker}: ${all.slice(0, 400)}`);
  }
});

// --- Criterion 3 (red), the server's half: what each provider answer becomes ---------------------------------------------

const ANSWERS: Array<[Mode, number, string]> = [
  ['accept', 200, 'opened'],
  ['busy', 429, 'busy'],
  ['server-error', 502, 'failed'],
  ['malformed', 502, 'failed'],
  ['error-key', 502, 'failed'],
  ['other-host', 502, 'failed'],
  ['plain-http-link', 502, 'failed'],
  ['hang', 502, 'failed'],
  ['drop', 502, 'failed'],
];
for (const [mode, status, outcome] of ANSWERS) {
  test(`OF4 criterion 3 (red): the provider answering "${mode}" is ${outcome} (${status}), after exactly one request`, async () => {
    G.blobs.clear(); keep(MAP_BYTES); MODE = mode;
    try {
      const r = await drive(click({ run: MAP_HASH }));
      assert.equal(r.sent.length, 1, `requests at the provider: ${r.sent.length}`);
      assert.equal(r.status, status, JSON.stringify(r.body));
      assert.equal(r.body.outcome, outcome);
      if (outcome !== 'opened') assert.equal(r.body.url, undefined, 'a refusal carried a link');
      assert.ok(!JSON.stringify(r.body).includes('fixture-edit-token'), 'the provider\'s edit token reached the page');
    } finally { MODE = 'accept'; }
  });
}
