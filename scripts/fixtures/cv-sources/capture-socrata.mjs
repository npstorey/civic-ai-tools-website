// Captures socrata-mcp-server's `get_data` (type `query`) over stdio against a local stand-in portal, for the CV-S
// S0a measurement (website #857). Reaches nothing but 127.0.0.1.
//
//   node scripts/fixtures/cv-sources/capture-socrata.mjs <server checkout> <server commit> <out dir>
//
// The server writes every portal address as `https://${domain}`. The stand-in answers plain HTTP on a fixed loopback
// port, and `socrata-transport-preload.mjs`, loaded into the server's process with `node --import`, sends the stand-in
// host's calls there (the transport only; see that file). The stand-in answers SODA3's `POST
// /api/v3/views/<id>/query.json` from the same generated rows as the CKAN stand-in's 3,000-row resource, every value
// written as text, as SODA writes values. Each case is its own server process; the child runs in an empty directory
// with PATH and the preload's three variables only, so no `.env` file is read.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CASES_ID, RESOURCES } from './ckan-standin.mjs';
import { McpErrorResult, throwIfErrorResult } from '../../../src/lib/mcp/tool-call-failure.ts';

const [checkout, commit, outDir] = process.argv.slice(2);
if (!checkout || !commit || !outDir) {
  console.error('usage: capture-socrata.mjs <server checkout> <server commit> <out dir>');
  process.exit(2);
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = 24891;

/** Whether the server refused the call, read by the site's one reading of `isError` (`throwIfErrorResult`). A refusal
 *  is still written whole: the capture records what the server returned. */
function refusedBySource(result) {
  try {
    throwIfErrorResult(result);
    return false;
  } catch (error) {
    if (error instanceof McpErrorResult) return true;
    throw error;
  }
}
const HOST = 'data.standin.test';
const DATASET = 'cv5s-0311';
const ROWS = RESOURCES.get(CASES_ID).records.map((record) => Object.fromEntries(Object.entries(record).filter(([k]) => k !== '_id').map(([k, v]) => [k, v === null ? null : String(v)])));

/** SODA3's query endpoint: `count(*)`, or rows for `SELECT <columns|*>`, paged by `page` or a LIMIT/OFFSET. */
function answer(body) {
  const query = String(body.query ?? 'SELECT *');
  if (/count\(\*\)/i.test(query)) return [{ count: String(ROWS.length) }];
  const select = /^\s*SELECT\s+(.+?)(?:\s+WHERE|\s+ORDER|\s+LIMIT|\s+OFFSET|$)/i.exec(query)?.[1]?.trim() ?? '*';
  const columns = select === '*' ? null : select.split(',').map((c) => c.trim());
  const limit = Number(/LIMIT\s+(\d+)/i.exec(query)?.[1] ?? body.page?.pageSize ?? 1000);
  const offset = Number(/OFFSET\s+(\d+)/i.exec(query)?.[1] ?? (body.page ? (body.page.pageNumber - 1) * body.page.pageSize : 0));
  return ROWS.slice(offset, offset + limit).map((row) => (columns ? Object.fromEntries(columns.map((c) => [c, row[c]])) : row));
}

const requests = [];
const server = http.createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  requests.push(`${req.method} ${new URL(req.url, 'http://x').pathname} ${raw}`);
  if (req.method !== 'POST' || !/^\/api\/v3\/views\/[^/]+\/query\.json$/.test(new URL(req.url, 'http://x').pathname)) {
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end('{"message":"the stand-in answers only POST /api/v3/views/<id>/query.json"}');
    return;
  }
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(answer(raw ? JSON.parse(raw) : {})));
});
await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));

const CASES = [
  { name: 'get-data-soql', args: { type: 'query', domain: HOST, dataset_id: DATASET, query: 'SELECT case_enquiry_id, neighborhood, location_zipcode, days_open LIMIT 5' }, purpose: 'get_data with a full SoQL query' },
  { name: 'get-data-default', args: { type: 'query', domain: HOST, dataset_id: DATASET }, purpose: 'get_data with no limit: the server\'s default page and its count call' },
];

function runCase(entry, cwd) {
  return new Promise((resolve, reject) => {
    const env = {
      PATH: process.env.PATH,
      CV_AXIOS_ENTRY: path.join(checkout, 'node_modules/axios/index.js'),
      CV_STANDIN_HOST: HOST,
      CV_STANDIN_ORIGIN: `http://127.0.0.1:${PORT}`,
    };
    const child = spawn(process.execPath, ['--import', path.join(HERE, 'socrata-transport-preload.mjs'), path.join(checkout, 'dist/index.js'), '--stdio'], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let buffer = '';
    let serverInfo;
    const strayStdout = [];
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`${entry.name}: no answer in 20 s`));
    }, 20_000);
    const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      let newline;
      while ((newline = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        if (!line.trim()) continue;
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          strayStdout.push(line);
          continue;
        }
        if (message.id === 1) {
          serverInfo = message.result.serverInfo;
          send({ jsonrpc: '2.0', method: 'notifications/initialized' });
          send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_data', arguments: entry.args } });
        } else if (message.id === 2) {
          clearTimeout(timer);
          child.kill();
          resolve({ serverInfo, result: message.result ?? { error: message.error }, strayStdout });
        }
      }
    });
    child.on('error', reject);
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'cv-s-s0a-capture', version: '0' } } });
  });
}

const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-s0a-socrata-'));
fs.mkdirSync(outDir, { recursive: true });
try {
  for (const entry of CASES) {
    const before = requests.length;
    const { serverInfo, result, strayStdout } = await runCase(entry, cwd);
    const text = (result.content ?? []).filter((item) => item.type === 'text').map((item) => item.text).join('\n');
    const capture = {
      _meta: {
        serverCommit: commit,
        serverInfo,
        tool: 'get_data',
        arguments: entry.args,
        purpose: entry.purpose,
        standIn: {
          script: 'scripts/fixtures/cv-sources/capture-socrata.mjs',
          rows: 'the CKAN stand-in\'s 3,000-row resource (ckan-standin.mjs), `_id` removed, every value as text',
          transport: 'scripts/fixtures/cv-sources/socrata-transport-preload.mjs',
          requestsReceived: requests.slice(before),
        },
        nonProtocolStdout: strayStdout,
        text: { characters: text.length, isError: refusedBySource(result) },
      },
      result,
    };
    fs.writeFileSync(path.join(outDir, `${entry.name}.json`), `${JSON.stringify(capture, null, 2)}\n`);
    console.log(`${entry.name}: ${text.length} characters${refusedBySource(result) ? ' (isError)' : ''}; stand-in requests ${requests.length - before}; non-protocol stdout lines ${strayStdout.length}`);
  }
} finally {
  server.close();
  fs.rmSync(cwd, { recursive: true, force: true });
}
