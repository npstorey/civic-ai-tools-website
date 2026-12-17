// Captures the ckan-mcp-server fork's two DataStore tools over stdio against the local stand-in portal
// (`ckan-standin.mjs`), for the CV-S S0a measurement (website #857). Reaches nothing but 127.0.0.1.
//
//   node scripts/fixtures/cv-sources/capture-ckan.mjs <fork build's dist/index.js> <fork commit> <out dir>
//
// Each case starts the built server as its own child process (so the server's in-memory cache never carries one case
// into another), sends `initialize`, `notifications/initialized` and one `tools/call`, and writes the call and the
// server's whole JSON-RPC result to `<out dir>/<case>.json`. The file holds no clock reading, so a re-run writes the
// same bytes. The child's environment is PATH, plus `CKAN_PRIVATE_HOSTS=127.0.0.1` for every case but `host-refused`,
// which measures whether the server's host guard admits the stand-in without it.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { CASES_ID, RESOURCES, STANDIN_URL, WIDE_ID, startCkanStandIn } from './ckan-standin.mjs';
import { McpErrorResult, throwIfErrorResult } from '../../../src/lib/mcp/tool-call-failure.ts';

const [serverPath, commit, outDir] = process.argv.slice(2);
if (!serverPath || !commit || !outDir) {
  console.error('usage: capture-ckan.mjs <dist/index.js> <fork commit> <out dir>');
  process.exit(2);
}

const NEAR_BOUND_LIMIT = 152;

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

/** The cases: name, tool, arguments, whether the private-host setting is given, and what the case is for. */
const CASES = [
  { name: 'host-refused', tool: 'ckan_datastore_search', args: { server_url: STANDIN_URL, resource_id: CASES_ID, limit: 5, response_format: 'json' }, privateHosts: false, purpose: 'the host guard with CKAN_PRIVATE_HOSTS unset' },
  { name: 'search-markdown', tool: 'ckan_datastore_search', args: { server_url: STANDIN_URL, resource_id: CASES_ID, limit: 5 }, purpose: 'datastore_search, response_format left at its default' },
  { name: 'search-json', tool: 'ckan_datastore_search', args: { server_url: STANDIN_URL, resource_id: CASES_ID, limit: 5, response_format: 'json' }, purpose: 'datastore_search under json' },
  { name: 'sql-markdown', tool: 'ckan_datastore_search_sql', args: { server_url: STANDIN_URL, sql: `SELECT * FROM "${CASES_ID}" LIMIT 5` }, purpose: 'datastore_search_sql, response_format left at its default' },
  { name: 'sql-json', tool: 'ckan_datastore_search_sql', args: { server_url: STANDIN_URL, sql: `SELECT * FROM "${CASES_ID}" LIMIT 5`, response_format: 'json' }, purpose: 'datastore_search_sql under json' },
  { name: 'server-cut', tool: 'ckan_datastore_search', args: { server_url: STANDIN_URL, resource_id: CASES_ID, limit: 3000, response_format: 'json' }, purpose: 'a result the server cuts (_truncated, _original_count)' },
  { name: 'near-bound', tool: 'ckan_datastore_search', args: { server_url: STANDIN_URL, resource_id: CASES_ID, limit: NEAR_BOUND_LIMIT, response_format: 'json' }, purpose: 'an uncut result that numbered rows push past the site\'s 50,000-character bound' },
  { name: 'wide-markdown', tool: 'ckan_datastore_search', args: { server_url: STANDIN_URL, resource_id: WIDE_ID }, purpose: 'a 30-column resource at the default limit, default format: the table\'s 50 rows and 8 columns' },
  { name: 'wide-json', tool: 'ckan_datastore_search', args: { server_url: STANDIN_URL, resource_id: WIDE_ID, response_format: 'json' }, purpose: 'the same resource under json: the rows it shows against the table\'s 50' },
];

function resourceOf(args) {
  const id = args.resource_id ?? /FROM "([^"]+)"/.exec(args.sql ?? '')?.[1];
  const resource = RESOURCES.get(id);
  return { id, rows: resource.records.length, columns: resource.fields.map((f) => f.id) };
}

/** One server process, one call: resolves to `{ serverInfo, result }`. */
function runCase(entry) {
  return new Promise((resolve, reject) => {
    const env = { PATH: process.env.PATH, ...(entry.privateHosts === false ? {} : { CKAN_PRIVATE_HOSTS: '127.0.0.1' }) };
    const child = spawn(process.execPath, [serverPath], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let buffer = '';
    let serverInfo;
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
        const message = JSON.parse(line);
        if (message.id === 1) {
          serverInfo = message.result.serverInfo;
          send({ jsonrpc: '2.0', method: 'notifications/initialized' });
          send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: entry.tool, arguments: entry.args } });
        } else if (message.id === 2) {
          clearTimeout(timer);
          child.kill();
          resolve({ serverInfo, result: message.result ?? { error: message.error } });
        }
      }
    });
    child.on('error', reject);
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'cv-s-s0a-capture', version: '0' } } });
  });
}

const { server, requests } = await startCkanStandIn();
fs.mkdirSync(outDir, { recursive: true });
try {
  for (const entry of CASES) {
    const before = requests.length;
    const { serverInfo, result } = await runCase(entry);
    const text = (result.content ?? []).filter((item) => item.type === 'text').map((item) => item.text).join('\n');
    const capture = {
      _meta: {
        forkCommit: commit,
        serverInfo,
        tool: entry.tool,
        arguments: entry.args,
        purpose: entry.purpose,
        environment: entry.privateHosts === false ? { CKAN_PRIVATE_HOSTS: null } : { CKAN_PRIVATE_HOSTS: '127.0.0.1' },
        standIn: { script: 'scripts/fixtures/cv-sources/ckan-standin.mjs', resource: resourceOf(entry.args), requestsReceived: requests.slice(before) },
        text: { characters: text.length, hasStructuredContent: Object.hasOwn(result, 'structuredContent'), isError: refusedBySource(result) },
      },
      result,
    };
    fs.writeFileSync(path.join(outDir, `${entry.name}.json`), `${JSON.stringify(capture, null, 2)}\n`);
    console.log(`${entry.name}: ${text.length} characters${refusedBySource(result) ? ' (isError)' : ''}; stand-in requests ${requests.length - before}`);
  }
} finally {
  server.close();
}
