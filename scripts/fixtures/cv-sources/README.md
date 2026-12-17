# CV-S S0a captures (website #857)

Results returned by the pinned source servers to a local stand-in portal, captured 2026-12-17 for the CV-S S0a
measurement. Nothing here reached a live portal or a hosted server: every request went to `127.0.0.1`. These files
are measurement inputs for S1 and S2. The instrument that reads them,
`src/lib/cited-values/ckan-records-instrument.test.ts`, is scratch and is not for merging.

Each capture file is `{ _meta, result }`. `result` is the server's JSON-RPC `tools/call` result exactly as it was
written to stdout. `_meta` names the server commit, the server's `serverInfo`, the tool, the arguments, the purpose of
the case, the child's environment, the stand-in resource the call read, the requests the stand-in received and the
size of the result's text. No file holds a clock reading, so a re-run writes the same bytes.

## The stand-ins

- `ckan-standin.mjs`: a CKAN portal on `127.0.0.1:24890` answering `datastore_search` (`limit`, `offset`, `fields`)
  and `datastore_search_sql` (`SELECT * FROM "<id>" [LIMIT n]` only), in the CKAN Action API's `{success, result}`
  envelope. Two resources, generated from a fixed seed: a 3,000-row, 13-column cases table
  (`5a1c0f3e-0000-4c05-8000-000000000311`) and a 120-row, 30-column wide table
  (`5a1c0f3e-0000-4c05-8000-000000000029`). Column names are modeled on a public 311 schema; values and place names
  are synthetic.
- `capture-socrata.mjs` holds a SODA3 portal on `127.0.0.1:24891` serving the cases table without `_id`, every value
  as text, under host `data.standin.test` and dataset `cv5s-0311`. The Socrata server writes `https://<domain>` for
  every request. `socrata-transport-preload.mjs`, loaded with `node --import`, adds a request interceptor to the
  server's own axios that sends `https://data.standin.test` to the stand-in's plain-HTTP origin. It changes the
  transport only. The server's code, arguments and result shaping are unchanged.

## ckan-server: `ckan/<commit>/`

Server: the ckan-mcp-server fork at `7b0ac8a1` (serverInfo 0.4.139, the router capture's commit), `c098beb5` (0.4.146,
PR #5's head) and `f40d0f55` (0.4.146, the `pin` branch the hosted server deploys). Each was built from a clone
(`npm ci`, `npm run build`) and run over stdio, one child process per case, with the environment `PATH` plus
`CKAN_PRIVATE_HOSTS=127.0.0.1` (except `host-refused`). The `result` of every case is byte-identical at all three
commits; only `_meta.forkCommit` and `_meta.serverInfo` differ.

| File | Tool | Arguments (besides `server_url`) | Result text |
|---|---|---|---|
| `host-refused.json` | `ckan_datastore_search` | cases, `limit: 5`, `response_format: "json"`, `CKAN_PRIVATE_HOSTS` unset | 90 characters, `isError`; the stand-in received no request |
| `search-markdown.json` | `ckan_datastore_search` | cases, `limit: 5` | 1,620 characters, markdown |
| `search-json.json` | `ckan_datastore_search` | cases, `limit: 5`, `response_format: "json"` | 3,064 characters; `{resource_id, fields, records, total}` |
| `sql-markdown.json` | `ckan_datastore_search_sql` | `SELECT * FROM "<cases>" LIMIT 5` | 1,555 characters, markdown |
| `sql-json.json` | `ckan_datastore_search_sql` | the same, `response_format: "json"` | 3,027 characters; `total: 0`; also `structuredContent` |
| `server-cut.json` | `ckan_datastore_search` | cases, `limit: 3000`, `response_format: "json"` | 49,845 characters, compact; 154 of 3,000 records; `_truncated`, `_original_count` |
| `near-bound.json` | `ckan_datastore_search` | cases, `limit: 152`, `response_format: "json"` | 49,195 characters, compact, uncut; the site's numbered rows push it past 50,000 |
| `wide-markdown.json` | `ckan_datastore_search` | wide, defaults | 7,872 characters; a table of 50 rows and 8 of 30 columns |
| `wide-json.json` | `ckan_datastore_search` | wide, `response_format: "json"` | 49,964 characters; 58 of 100 records, all 30 columns; `_truncated` |

Re-run one commit (the fork's build at `<clone>/dist/index.js`):

    node scripts/fixtures/cv-sources/capture-ckan.mjs <clone>/dist/index.js <commit> <out dir>
    diff -r <out dir> scripts/fixtures/cv-sources/ckan/<commit>

## socrata: `socrata/1761bcef/`

Server: socrata-mcp-server at `1761bcef3583de33b61e5f689e1ae18204e7ac0a` (serverInfo 0.9.2), from a clone
(`npm ci --ignore-scripts`, `npm run build:tsc`), run as `node --import socrata-transport-preload.mjs dist/index.js
--stdio` from an empty working directory, with the environment `PATH` plus the preload's three `CV_` settings.

| File | Tool | Arguments | Result text |
|---|---|---|---|
| `get-data-soql.json` | `get_data` | `type: "query"`, `dataset_id: "cv5s-0311"`, `domain: "data.standin.test"`, `query: "SELECT case_enquiry_id, neighborhood, location_zipcode, days_open LIMIT 5"` | 849 characters; `{data, is_sample, returned_rows, total_rows, has_more}`; one non-protocol line on stdout (`_meta.nonProtocolStdout`) |
| `get-data-default.json` | `get_data` | `type: "query"`, `dataset_id: "cv5s-0311"`, `domain: "data.standin.test"`, no limit | 4,520 characters; two stand-in requests (the count, then the page) |

Re-run:

    node scripts/fixtures/cv-sources/capture-socrata.mjs <clone> 1761bcef <out dir>
