// A Data Commons notebook step names every variable and entity the call
// requested, and its helper call fetches what the call fetched (#880).
//
// The hosted Data Commons server's `get_observations` takes `variable_dcids`
// (1 to 10) and `entity_dcids` (1 to 20), both lists, plus
// `child_entity_type_dcid` to expand one parent into its children. The
// capture this suite's arguments are shaped on is
// `scripts/fixtures/cv-sources/data-commons/batch-2026-12-18/00-data-commons-tools-list.json`.
// The renderer read only the earlier single-value names (`variable_dcid`,
// `place_dcid`, `child_place_type`), so a list call rendered `undefined` for
// the variable and the place and disclosed the list keys as unsupported.
//
// The earlier names are still read: signed records hold calls made with them
// (`src/lib/flows/fixtures/record-397939.package.json`, 2026-10-16), and those
// render exactly as before (the existing cases in `tool-to-cell.test.ts`).
//
// The fetch assertions run the rendered cell against the real helper with
// `requests` and `pandas` stubbed, and read the request body it would send, so
// "fetches what the call fetched" is checked on the bytes, not on the cell text.
// Each fixture can fail: several variables and several entities, so a reader
// that took the first element would drop the rest; a child-type call with a
// one-element list, which the helper refused before this change.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describeAttempt, renderFetchToolCell, type PhaseAToolCall } from './tool-to-cell.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CTX = { dataFrameIndex: 1, defaultPortal: '' };

/**
 * Stub `requests` and `pandas`, execute the helper, then execute the rendered
 * code cell in the same namespace; report the JSON body `requests.post` was
 * given (headers excluded: they would carry `X-API-Key` when the environment
 * holds one) and anything the cell printed. `from __future__ import
 * annotations` keeps the helper's `str | list[str]` annotations from being
 * evaluated, so the verdict does not depend on the interpreter's version.
 */
const PY_RUN_CELL = [
  'import io, json, sys, types, contextlib',
  'captured = {}',
  'class _Response:',
  '    def raise_for_status(self): return None',
  '    def json(self): return {}',
  'def _post(url, json=None, headers=None, timeout=None):',
  "    captured['url'] = url",
  "    captured['body'] = json",
  '    return _Response()',
  "requests_stub = types.ModuleType('requests')",
  'requests_stub.post = _post',
  "pandas_stub = types.ModuleType('pandas')",
  'pandas_stub.DataFrame = lambda data=None: data',
  "sys.modules['requests'] = requests_stub",
  "sys.modules['pandas'] = pandas_stub",
  'payload = json.loads(sys.stdin.read())',
  "ns = {'pd': pandas_stub}",
  "exec(compile('from __future__ import annotations\\n' + payload['helper'], 'helper.py', 'exec'), ns)",
  'out = io.StringIO()',
  'with contextlib.redirect_stdout(out):',
  "    exec(compile(payload['cell'], 'cell.py', 'exec'), ns)",
  "print(json.dumps({'url': captured.get('url'), 'body': captured.get('body'), 'printed': out.getvalue()}))",
].join('\n');

interface Sent {
  url: string | null;
  body: {
    variable: { dcids: string[] };
    entity: { dcids?: string[]; expression?: string };
    date: string;
  } | null;
  printed: string;
}

function rendered(call: PhaseAToolCall): { md: string; code: string } {
  const out = renderFetchToolCell(call, CTX);
  assert.ok(out, `renderFetchToolCell returned null for ${JSON.stringify(call.args)}`);
  const md = out!.cells.find(c => c.cell_type === 'markdown')!.source.join('');
  const code = out!.cells.find(c => c.cell_type === 'code')!.source.join('');
  return { md, code };
}

function sentBy(cell: string): Sent {
  const helper = fs.readFileSync(path.join(HERE, 'helpers', 'fetch_data_commons.py'), 'utf8');
  const result = spawnSync('python3', ['-c', PY_RUN_CELL], {
    input: JSON.stringify({ helper, cell }),
    encoding: 'utf-8',
  });
  assert.equal(result.status, 0, `python3 probe failed\n--- cell ---\n${cell}\n--- stderr ---\n${result.stderr}`);
  return JSON.parse(result.stdout) as Sent;
}

function assertFetched(
  call: PhaseAToolCall,
  variables: string[],
  entity: { dcids?: string[]; expression?: string },
): void {
  const { code } = rendered(call);
  const sent = sentBy(code);
  assert.equal(sent.printed, '', `the cell fell into its except branch:\n${sent.printed}\n--- cell ---\n${code}`);
  assert.ok(sent.body, `the helper sent no request\n--- cell ---\n${code}`);
  assert.deepEqual(sent.body!.variable.dcids, variables, `variables sent\n--- cell ---\n${code}`);
  assert.deepEqual(sent.body!.entity, entity, `entities sent\n--- cell ---\n${code}`);
  assert.doesNotMatch(code, /undefined/, `the cell carries an undefined value:\n${code}`);
  assert.doesNotMatch(code, /no parameter for/, `the cell disclosed a requested argument as unsupported:\n${code}`);
}

const ONE_AND_ONE: PhaseAToolCall = {
  name: 'get_observations',
  args: { variable_dcids: ['Count_Person'], entity_dcids: ['geoId/06'] },
  resultSummary: { rows: 1, columns: 3 },
};

const SEVERAL_AND_SEVERAL: PhaseAToolCall = {
  name: 'data_commons__get_observations',
  args: {
    variable_dcids: ['Count_Person', 'UnemploymentRate_Person', 'Median_Income_Household'],
    entity_dcids: ['geoId/06', 'country/KEN'],
    date: '2020',
  },
  resultSummary: { rows: 6, columns: 3 },
};

const ONE_VARIABLE_SEVERAL_ENTITIES: PhaseAToolCall = {
  name: 'get_observations',
  args: { variable_dcids: ['Count_Person'], entity_dcids: ['geoId/06', 'geoId/36', 'geoId/48'] },
};

const SEVERAL_VARIABLES_ONE_ENTITY: PhaseAToolCall = {
  name: 'get_observations',
  args: { variable_dcids: ['Count_Person', 'UnemploymentRate_Person'], entity_dcids: ['geoId/06'] },
};

const CHILD_TYPE: PhaseAToolCall = {
  name: 'get_observations',
  args: {
    variable_dcids: ['Count_Person', 'Median_Income_Household'],
    entity_dcids: ['geoId/06'],
    child_entity_type_dcid: 'County',
  },
  resultSummary: { rows: 116, columns: 3 },
};

test('#880: one variable and one entity, as lists, are fetched', () => {
  assertFetched(ONE_AND_ONE, ['Count_Person'], { dcids: ['geoId/06'] });
});

test('#880: several variables and several entities are all fetched', () => {
  assertFetched(
    SEVERAL_AND_SEVERAL,
    ['Count_Person', 'UnemploymentRate_Person', 'Median_Income_Household'],
    { dcids: ['geoId/06', 'country/KEN'] },
  );
  const { code } = rendered(SEVERAL_AND_SEVERAL);
  assert.equal(sentBy(code).body!.date, '2020');
});

test('#880: one variable for several entities, and several variables for one entity', () => {
  assertFetched(ONE_VARIABLE_SEVERAL_ENTITIES, ['Count_Person'], { dcids: ['geoId/06', 'geoId/36', 'geoId/48'] });
  assertFetched(SEVERAL_VARIABLES_ONE_ENTITY, ['Count_Person', 'UnemploymentRate_Person'], { dcids: ['geoId/06'] });
});

test('#880: a child_entity_type_dcid call fetches the children of its one parent', () => {
  assertFetched(
    CHILD_TYPE,
    ['Count_Person', 'Median_Income_Household'],
    { expression: 'geoId/06<-containedInPlace+{typeOf:County}' },
  );
});

test('#880: the step text names every variable and entity the call requested', () => {
  const cases: Array<[PhaseAToolCall, string]> = [
    [ONE_AND_ONE, 'We fetch `Count_Person` for `geoId/06` from Google Data Commons.'],
    [
      SEVERAL_AND_SEVERAL,
      'We fetch `Count_Person`, `UnemploymentRate_Person` and `Median_Income_Household` for `geoId/06` and `country/KEN` from Google Data Commons.',
    ],
    [
      ONE_VARIABLE_SEVERAL_ENTITIES,
      'We fetch `Count_Person` for `geoId/06`, `geoId/36` and `geoId/48` from Google Data Commons.',
    ],
    [
      CHILD_TYPE,
      'We fetch `Count_Person` and `Median_Income_Household` for every `County` in `geoId/06` from Google Data Commons.',
    ],
  ];
  for (const [call, sentence] of cases) {
    const { md } = rendered(call);
    assert.ok(md.includes(sentence), `expected "${sentence}" in:\n${md}`);
  }
});

test('#880: a failed list call\'s attempt names every variable and entity', () => {
  const cases: Array<[PhaseAToolCall, string]> = [
    [SEVERAL_AND_SEVERAL, 'fetch `Count_Person`, `UnemploymentRate_Person` and `Median_Income_Household` for `geoId/06` and `country/KEN` from Google Data Commons'],
    [CHILD_TYPE, 'fetch `Count_Person` and `Median_Income_Household` for every `County` in `geoId/06` from Google Data Commons'],
    [{ name: 'get_observations', args: { variable_dcids: ['Count_Person', 'Count_Household'] } }, 'fetch `Count_Person` and `Count_Household` from Google Data Commons'],
    [{ name: 'get_observations', args: { entity_dcids: ['geoId/06', 'geoId/36'] } }, 'fetch an indicator for `geoId/06` and `geoId/36` from Google Data Commons'],
  ];
  for (const [call, sentence] of cases) {
    assert.equal(describeAttempt({ ...call, failed: true }, CTX), sentence);
  }
});

test('#880: the earlier single-value names are still read, and fetch the same', () => {
  // A signed record's call, verbatim (record-397939, 2026-10-16).
  const recorded: PhaseAToolCall = {
    name: 'data_commons__get_observations',
    args: { variable_dcid: 'Count_Person', place_dcid: 'geoId/17031', date: '2020' },
  };
  assertFetched(recorded, ['Count_Person'], { dcids: ['geoId/17031'] });
  const { md, code } = rendered(recorded);
  assert.ok(md.includes('We fetch `Count_Person` for `geoId/17031` from Google Data Commons.'), md);
  assert.match(code, /variable_dcid="Count_Person",/);
  assert.match(code, /place_dcid="geoId\/17031",/);
});
