// OF-W (website #810), criterion 5: the strings no built server shows without a model run or a sign-in, read from the
// code that builds them, each in its own value, line or cell. The words are W4 = A ("rows"), the provider ruling
// ("the AI provider") and the owner's ruled texts (OA-1414). The old words are asserted absent in the same place.
//
// WHAT IS DRIVEN.
//   - `streaming.ts`: a `fetch` step's result line (`formatToolResult`), a metrics step's annotation
//     (`getEducationalAnnotation`) and the summary sentence for an unfiltered aggregate and a filtered query
//     (`buildNarrativeSummary`).
//   - `caller-model-key.ts`: the two upstream failures' copy (`callerModelKeyFailure`) and the refusal of a
//     non-string key (`resolveCallerModelKey`), by their words, not by the constants.
//   - `notebook-author/tool-to-cell.ts`: the markdown cells `renderFetchToolCell` writes for a Boston CKAN query,
//     a hosted-CKAN datastore search, a Boston request that failed, and a `fetch`.
//
// WHAT MAKES IT ABLE TO FAIL. At `1237fc8` each of these values says "records", "record", "The model endpoint",
// "The model service" or "the model API key"; every test below fails on its words assertion there.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNarrativeSummary, formatToolResult, getEducationalAnnotation } from './streaming.ts';
import { callerModelKeyFailure, resolveCallerModelKey } from './caller-model-key.ts';
import { renderFetchToolCell, type PhaseAToolCall } from './notebook-author/tool-to-cell.ts';

const CTX = { dataFrameIndex: 1, defaultPortal: 'data.cityofnewyork.us' };
const RECORD_ID = 'record:data.cityofnewyork.us:abcd-1234:row-1';

/** The one line of a call's markdown cell that holds `needle`. */
function cellLine(call: PhaseAToolCall, needle: RegExp): string {
  const cells = renderFetchToolCell(call, CTX)?.cells ?? [];
  const markdown = cells.filter((c) => c.cell_type === 'markdown').flatMap((c) => c.source.join('').split('\n'));
  const lines = markdown.filter((l) => needle.test(l));
  assert.equal(lines.length, 1, `expected one markdown line matching ${needle}; the cells read: ${JSON.stringify(markdown)}`);
  return lines[0];
}

// --- streaming.ts: step lines and the summary sentence ---------------------------------------------------------------

test('S44 (streaming.ts:1749): a fetch step that returned rows says "Retrieved N rows for <id>" (and "1 row")', () => {
  assert.equal(formatToolResult({ id: RECORD_ID }, { rows: 3, columns: 4 }, 'fetch'), `Retrieved 3 rows for ${RECORD_ID}`);
  const one = formatToolResult({ id: RECORD_ID }, { rows: 1, columns: 4 }, 'fetch');
  assert.equal(one, `Retrieved 1 row for ${RECORD_ID}`);
  assert.doesNotMatch(one ?? '', /\brecords?\b(?! ?:)/i, 'the line still counts records');
});

test('S48 (streaming.ts:1959): a metrics step\'s annotation counts rows', () => {
  const annotation = getEducationalAnnotation('tool_start', 'metrics');
  assert.equal(annotation, 'Checking dataset statistics — how many rows exist and how often the data is updated.');
  assert.doesNotMatch(annotation ?? '', /\brecords\b/);
});

test('S51 (streaming.ts:2109, no filter): the summary sentence for an unfiltered aggregate says "counted rows"', () => {
  const sentence = buildNarrativeSummary([{ name: 'socrata__get_data', args: { type: 'query', dataset_id: 'abcd-1234', select: 'count(*)' } }]);
  assert.equal(sentence, 'Using dataset abcd-1234 (abcd-1234), the AI counted rows.');
  assert.doesNotMatch(sentence, /\brecords\b/);
});

test('S52 (streaming.ts:2113): the summary sentence for a filtered query says "queried rows <filter>"', () => {
  const sentence = buildNarrativeSummary([{ name: 'socrata__get_data', args: { type: 'query', dataset_id: 'abcd-1234', where: "borough = 'QUEENS'" } }]);
  assert.equal(sentence, 'Using dataset abcd-1234 (abcd-1234), the AI queried rows in QUEENS.');
  assert.doesNotMatch(sentence, /\brecords\b/);
});

// --- caller-model-key.ts: the words, not only the constants ------------------------------------------------------------

test('S33 (caller-model-key.ts:70): an upstream 401 on the caller\'s key names "the AI provider"', () => {
  const error = callerModelKeyFailure('model_auth_rejected')?.error ?? '';
  assert.ok(error.startsWith('The AI provider rejected this API key. '), `the copy reads: ${error}`);
  assert.doesNotMatch(error, /model endpoint|model service/i);
});

test('S34 (caller-model-key.ts:79): an upstream 429 on the caller\'s key names "the AI provider"', () => {
  const error = callerModelKeyFailure('model_rate_limited')?.error ?? '';
  assert.ok(error.startsWith('The AI provider is limiting requests for this API key right now, so this could not run. '), `the copy reads: ${error}`);
  assert.doesNotMatch(error, /model endpoint|model service/i);
});

test('R8 (caller-model-key.ts:63): a non-string key is refused in the owner\'s ruled words (OA-1414)', () => {
  const r = resolveCallerModelKey({ modelApiKey: 123 });
  assert.equal(r.ok, false);
  const error = r.ok ? '' : r.error;
  assert.equal(error, '"modelApiKey" must be a non-empty string — the API key for this instance\'s AI provider.');
  assert.doesNotMatch(error, /model API key|endpoint/i);
});

// --- notebook-author/tool-to-cell.ts: the markdown cells ---------------------------------------------------------------

test('S35 (tool-to-cell.ts:813): the Boston CKAN query cell says "We fetch rows from CKAN resource"', () => {
  const line = cellLine({ name: 'ckan__query_data', args: { resource_id: 'res-0001', limit: 5 }, operationType: 'query', resultSummary: { rows: 5, columns: 3 } }, /^We fetch /);
  assert.equal(line, 'We fetch rows from CKAN resource `res-0001`.');
  assert.doesNotMatch(line, /\brecords\b/);
});

test('S36 (tool-to-cell.ts:880): the hosted CKAN datastore cell says "We fetch rows from CKAN resource"', () => {
  const line = cellLine({ name: 'ckan__ckan_datastore_search', args: { server_url: 'https://data.example.org', resource_id: 'res-0002', limit: 5 }, operationType: 'query', resultSummary: { rows: 5, columns: 3 } }, /^We fetch /);
  assert.equal(line, 'We fetch rows from CKAN resource `res-0002`.');
  assert.doesNotMatch(line, /\brecords\b/);
});

test('S37 (tool-to-cell.ts:1046): a Boston request that failed is described as "fetch rows from Boston open-data resource"', () => {
  const line = cellLine({ name: 'ckan__query_data', args: { resource_id: 'res-0003' }, failed: true, failureKind: 'timeout' }, /Boston open-data resource/);
  assert.ok(line.startsWith('The original analysis tried to fetch rows from Boston open-data resource `res-0003`.'), `the line reads: ${line}`);
  assert.doesNotMatch(line, /\brecords\b/);
});

test('S39 (tool-to-cell.ts:1182): the note for a `fetch` step says it answers "with a single row"', () => {
  const line = cellLine({ name: 'fetch', args: { id: RECORD_ID }, resultSummary: { rows: 1, columns: 4 } }, /answers either with/);
  assert.ok(line.includes('`fetch` answers either with a dataset\'s description or with a single row, and '), `the line reads: ${line}`);
  assert.doesNotMatch(line, /single record/);
});
