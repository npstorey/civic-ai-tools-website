// S6 B1, B1-file "fail closed" (npstorey/civic-ai-tools#346; rider 5 of the seat's 7622271815): an inventory file whose
// hash differs fails closed. Each route that builds a run refuses before a run starts, with the existing "sources
// unavailable" words (`friendlyStreamError`'s `mcp_unavailable` copy) and its typed code, and shows no hash, path or
// field of the file.
//
// WHAT IS DRIVEN. The four routes that build a run (`/api/compare-stream`, `/api/compare`, `/api/query-notebook`,
// `/api/evidence/[slug]/replay`), each imported for real, with the inventory the app loaded replaced through the
// loader's test hook by the file's own document with ONE byte changed ("Chicago" becomes "Chicagp" in a display name),
// checked against the file's hash. A loopback model endpoint and a loopback MCP source count every request; neither
// may receive one, and no notebook is executed. What a reader sees is read off the channel each route answers on: the
// stream's error events, or the JSON body the page's `SSEError` path reads.
//
// WHAT MAKES IT ABLE TO FAIL. The same four drives with the file as kept (the hook reset) are asserted NOT to carry
// the refusal: each route goes past the check (the model endpoint or the session check answers). At a tree where no
// route reads the loader, the changed byte changes nothing, every route runs past the check, and the refusal
// assertions fail.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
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
const SRC = path.resolve(HERE, '../..');
const REPO = path.resolve(SRC, '..');

// --- No request leaves this machine ---------------------------------------------------

const realFetch = globalThis.fetch;
const OFF_LOOPBACK: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const target = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  if (target.hostname !== '127.0.0.1') {
    OFF_LOOPBACK.push(target.host);
    throw new TypeError('fetch failed');
  }
  return realFetch(input, init);
}) as typeof fetch;

// --- Module hooks ----------------------------------------------------------------------

const globals = globalThis as unknown as { __b1Session: unknown; __b1Executions: number; __b1Record: unknown };
globals.__b1Session = null;
globals.__b1Executions = 0;
globals.__b1Record = null;

const STUB_PREFIX = 'file:///s6-b1-fail-closed-stub/';
const STUB_SOURCE: Record<string, string> = {
  'next/headers': `export async function headers() { return new Headers({ 'x-forwarded-for': '203.0.113.61' }); }`,
  'next-auth': `export async function getServerSession() { return globalThis.__b1Session ?? null; }`,
  '@/lib/auth': `export const authOptions = {};`,
  '@/lib/rate-limit': `
    export async function checkRateLimit() { return { remaining: 99, limit: 100, resetAt: 0 }; }
    export function isRateLimited() { return false; }
    export async function incrementRateLimit() {}
    export async function consumeRateLimit() { return { remaining: 99, limit: 100, resetAt: 0 }; }
    export function getMissingRateLimitSecretError() { return null; }`,
  '@/lib/sandbox': `
    export class NotebookExecutionError extends Error {}
    export async function executeNotebook() { globalThis.__b1Executions += 1; throw new NotebookExecutionError('fixture: no sandbox'); }`,
  '@/lib/evidence/sealed-access': `export async function canReadRecord() { return true; }`,
  '@/lib/storage': `export async function getPackage() { return null; }`,
  '@/lib/db': `
    export const db = {
      select() {
        const chain = { from: () => chain, where: () => chain, limit: async () => (globalThis.__b1Record ? [globalThis.__b1Record] : []) };
        return chain;
      },
    };`,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.prototype.hasOwnProperty.call(STUB_SOURCE, specifier)) {
      return { url: `${STUB_PREFIX}${encodeURIComponent(specifier)}.mjs`, format: 'module', shortCircuit: true };
    }
    if (specifier === 'next/server') return nextResolve('next/server.js', context);
    if (specifier.startsWith('@/')) {
      const base = path.join(SRC, specifier.slice(2));
      for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        try {
          if (fs.statSync(candidate).isFile()) return { url: pathToFileURL(candidate).href, shortCircuit: true };
        } catch { /* next candidate */ }
      }
      throw new Error(`S6 B1 fail-closed test hook: cannot resolve ${specifier}`);
    }
    const parent = (context as { parentURL?: string }).parentURL;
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
    if (loadUrl.startsWith('file:') && loadUrl.endsWith('.json')) {
      const json = fs.readFileSync(fileURLToPath(loadUrl), 'utf8');
      return { format: 'module', source: `export default ${json};`, shortCircuit: true };
    }
    return nextLoad(loadUrl, context);
  },
});

// --- Loopback: a model endpoint and an MCP source, each counting --------------------------

let modelRequests = 0;
const model = http.createServer(async (req, res) => {
  await new Promise<void>((resolve) => { req.resume(); req.on('end', () => resolve()); });
  modelRequests++;
  res.writeHead(400, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ error: { message: 'fixture endpoint refuses every request', type: 'invalid_request_error' } }));
});
await new Promise<void>((resolve) => model.listen(0, '127.0.0.1', () => resolve()));
model.unref();

let sourceRequests = 0;
const source = http.createServer(async (req, res) => {
  for await (const chunk of req) void chunk;
  sourceRequests++;
  res.writeHead(500);
  res.end();
});
await new Promise<void>((resolve) => source.listen(0, '127.0.0.1', () => resolve()));
source.unref();
const SOURCE_URL = `http://127.0.0.1:${(source.address() as AddressInfo).port}/mcp`;

// --- Environment, before any app module loads ------------------------------------------------

for (const name of [
  'OPENROUTER_API_KEY', 'OPENAI_API_KEY', 'OPENAI_BASE_URL', 'MODEL_API_KIND', 'MODEL_API_AUTH', 'MODEL_API_VERSION',
  'MODEL_CATALOG_PATH', 'SITE_DEFAULT_PORTAL', 'SITE_PORTAL_LOCKED', 'EXECUTOR_DRIVER', 'BOSTON_OPENCONTEXT_MCP_URL',
  'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'CKAN_MCP_URL',
]) {
  delete process.env[name];
}
process.env.SOCRATA_MCP_URL = SOURCE_URL;
process.env.DATA_COMMONS_MCP_URL = SOURCE_URL;
process.env.MODEL_API_KEY = 'fixture';
process.env.MODEL_API_BASE_URL = `http://127.0.0.1:${(model.address() as AddressInfo).port}/v1`;
process.env.MODEL_CATALOG = JSON.stringify([
  { id: 'fixture-fast', name: 'Fixture Model', provider: 'Example Provider', supports_tools: true, endpointModel: 'example-fixture-deployment', model: 'vendor/model-fixture-1', default: true, evaluator: 1 },
]);

const { consentCookieForTests } = (await import('../../lib/sources/consent-cookie-for-tests.ts')) as typeof import('../../lib/sources/consent-cookie-for-tests.ts');
const { friendlyStreamError } = await import('../../lib/streaming.ts');
const inventory = await import('../../lib/mcp/inventory.ts');

type Handler = (request: Request, ctx?: { params: Promise<{ slug: string }> }) => Promise<Response>;
const compareStream = (await import('./compare-stream/route.ts')) as unknown as { POST: Handler };
const compare = (await import('./compare/route.ts')) as unknown as { POST: Handler };
const notebook = (await import('./query-notebook/route.ts')) as unknown as { POST: Handler };
const replay = (await import('./evidence/[slug]/replay/route.ts')) as unknown as { POST: Handler };

// The cookie is built while the file as kept is loaded.
const COOKIE = consentCookieForTests();
const READER_WORDS = friendlyStreamError({ code: 'mcp_unavailable' });
const QUESTION = 'How many noise complaints were filed last year?';

/** The file's document, with one byte changed. */
function oneByteChanged(): unknown {
  const text = fs.readFileSync(path.join(REPO, inventory.INVENTORY_FILE.path), 'utf8');
  const at = text.indexOf('Chicago Open Data');
  assert.ok(at > 0, 'premise: the file names Chicago Open Data');
  return JSON.parse(`${text.slice(0, at)}Chicagp${text.slice(at + 'Chicago'.length)}`);
}

function post(route: string, body: unknown): Request {
  return new Request(`http://localhost${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: COOKIE },
    body: JSON.stringify(body),
  });
}

function signedIn(run: () => Promise<Response>): () => Promise<Response> {
  return async () => {
    globals.__b1Session = { user: { id: 'fixture-account' } };
    try { return await run(); } finally { globals.__b1Session = null; }
  };
}

const ROUTES: Array<[string, () => Promise<Response>]> = [
  ['/api/compare-stream', () => compareStream.POST(post('/api/compare-stream', { query: QUESTION, model: 'fixture-fast', mcpOnly: true }))],
  ['/api/compare', () => compare.POST(post('/api/compare', { query: QUESTION, model: 'fixture-fast' }))],
  ['/api/query-notebook', signedIn(() => notebook.POST(post('/api/query-notebook', { query: QUESTION })))],
  ['/api/evidence/[slug]/replay', signedIn(() => replay.POST(post('/api/evidence/fixture-record/replay', { modelApiKey: 'fixture-caller-key' }), { params: Promise.resolve({ slug: 'fixture-record' }) }))],
];

interface Drive { route: string; status: number; body: string; model: number; source: number; executions: number }

async function drive(route: string, run: () => Promise<Response>): Promise<Drive> {
  const modelFrom = modelRequests;
  const sourceFrom = sourceRequests;
  const executionsFrom = globals.__b1Executions;
  const response = await run();
  let timer: NodeJS.Timeout | undefined;
  const body = await Promise.race([
    response.text(),
    new Promise<string>((_, reject) => { timer = setTimeout(() => reject(new Error(`${route}: the response did not end`)), 20_000); }),
  ]).finally(() => clearTimeout(timer));
  return { route, status: response.status, body, model: modelRequests - modelFrom, source: sourceRequests - sourceFrom, executions: globals.__b1Executions - executionsFrom };
}

/** The refusals a route answered, off the channel it answered on: the stream's error events, or the JSON body. */
function refusals(d: Drive): Array<{ message?: unknown; error?: unknown; code?: unknown }> {
  if (d.route === '/api/compare-stream' && d.status === 200) {
    return d.body
      .split('\n\n')
      .filter((frame) => frame.startsWith('data: '))
      .map((frame) => JSON.parse(frame.slice('data: '.length)) as { type?: string; message?: unknown; code?: unknown })
      .filter((event) => event.type === 'error');
  }
  try {
    return [JSON.parse(d.body) as { error?: unknown; code?: unknown }];
  } catch {
    return [];
  }
}

const isRefusal = (r: { message?: unknown; error?: unknown; code?: unknown }) => r.code === 'mcp_unavailable' && (r.message ?? r.error) === READER_WORDS;

inventory.setInventoryForTests({ document: oneByteChanged() as never });
const CHANGED: Drive[] = [];
for (const [route, run] of ROUTES) CHANGED.push(await drive(route, run));
const CHECK_ERROR = inventory.inventoryUnavailableError();
inventory.setInventoryForTests(null);
const KEPT: Drive[] = [];
for (const [route, run] of ROUTES) KEPT.push(await drive(route, run));

test('B1-file, fail closed: premise: the changed byte fails the loader\'s check, and the file as kept passes it', () => {
  assert.ok(CHECK_ERROR instanceof inventory.InventoryIntegrityError, 'the changed byte did not fail the check');
  assert.equal(inventory.inventoryUnavailableError(), null);
});

for (const [index, [route]] of ROUTES.entries()) {
  test(`B1-file, fail closed, ${route}: one changed byte refuses the run with the sources-unavailable words, and nothing is sent`, () => {
    const d = CHANGED[index];
    const found = refusals(d);
    assert.ok(found.length > 0 && found.every(isRefusal), `${route} answered ${d.status}: ${d.body.slice(0, 400)}`);
    if (route !== '/api/compare-stream') assert.equal(d.status, 503);
    assert.equal(d.model, 0, `${route} sent ${d.model} request(s) to the model endpoint`);
    assert.equal(d.source, 0, `${route} sent ${d.source} request(s) to a source`);
    assert.equal(d.executions, 0, `${route} executed a notebook`);
    for (const leak of [inventory.INVENTORY_FILE.canonicalSha256.slice(0, 12), inventory.INVENTORY_FILE.rawSha256.slice(0, 12), 'civic-inventory', '.json', 'Chicagp']) {
      assert.ok(!d.body.includes(leak), `${route}'s answer shows "${leak}"`);
    }
  });

  test(`B1-file, fail closed, ${route} decoy: with the file as kept the route goes past the check`, () => {
    const d = KEPT[index];
    assert.equal(refusals(d).some(isRefusal), false, `${route} refused with the file as kept: ${d.body.slice(0, 400)}`);
  });
}

test('B1-file, fail closed: what a reader sees, printed for the report', () => {
  for (const d of CHANGED) console.log(`# B1 fail-closed ${d.route}: status ${d.status}; ${JSON.stringify(refusals(d))}`);
  assert.deepEqual(OFF_LOOPBACK, [], 'a request left this machine');
});
