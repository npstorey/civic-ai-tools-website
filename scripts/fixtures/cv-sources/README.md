# Source captures for the one row reader (CV-S, website `#857`)

The CKAN and Socrata captures (`ckan/`, `socrata/`) are results returned by pinned source servers to a local stand-in
portal, captured 2026-12-17. None of them reached a live portal or a hosted server: every request went to
`127.0.0.1`. Their values and place names are synthetic. The Data Commons records (`data-commons/`) are not: they come
from a check run against the hosted Data Commons server (below).

The files are copied byte for byte from the measurement branch `cvs/s0-measure` (head `f2c2d21b`, not merged), which
also holds the capture scripts, the stand-ins and the re-run commands that `_meta` names. Each file is
`{ _meta, result }`: `result` is the server's JSON-RPC `tools/call` result as written to stdout, and `_meta` names the
server commit, its `serverInfo`, the tool, the arguments, the case and the size of the result's text.

The CKAN captures are the fork's `f40d0f55` (serverInfo 0.4.146, the `pin` branch the hosted server deploys). The
stand-in serves two resources generated from a fixed seed: a 3,000-row, 13-column cases table
(`5a1c0f3e-0000-4c05-8000-000000000311`) and a 120-row, 30-column wide table (`5a1c0f3e-0000-4c05-8000-000000000029`).

| File | Tool | Result text |
|---|---|---|
| `socrata/1761bcef/get-data-soql.json` | `get_data`, a SoQL query, 5 rows | 849 characters; `{data, is_sample, returned_rows, total_rows, has_more}` |
| `socrata/1761bcef/get-data-default.json` | `get_data`, no limit, 10 rows | 4,520 characters |
| `ckan/f40d0f55/search-json.json` | `ckan_datastore_search`, `limit: 5`, `response_format: "json"` | 3,064 characters; `{resource_id, fields, records, total}` |
| `ckan/f40d0f55/search-markdown.json` | `ckan_datastore_search`, `limit: 5`, no `response_format` | 1,620 characters, markdown (the server's default) |
| `ckan/f40d0f55/near-bound.json` | `ckan_datastore_search`, `limit: 152`, `response_format: "json"` | 49,195 characters, compact, uncut by the server; numbered rows push it past 50,000 |
| `ckan/f40d0f55/server-cut.json` | `ckan_datastore_search`, `limit: 3000`, `response_format: "json"` | 49,845 characters, compact; 154 of 3,000 records; `_truncated`, `_original_count` |
| `ckan/f40d0f55/wide-json.json` | `ckan_datastore_search`, the wide table, `response_format: "json"` | 49,964 characters; 58 of 100 records, all 30 columns; `_truncated` |
| `ckan/f40d0f55/sql-json.json` | `ckan_datastore_search_sql`, `SELECT * FROM "<cases>" LIMIT 5`, `response_format: "json"` | 3,027 characters; `resource_id: null`, `total: 0`; also `structuredContent` |
| `ckan/f40d0f55/sql-markdown.json` | `ckan_datastore_search_sql`, the same, no `response_format` | 1,555 characters, markdown |

## Data Commons: `data-commons/batch-2026-12-18/`

Two records of a check run against the hosted Data Commons server, copied byte for byte. Each holds the call, the
source, the tool, the arguments, the start and finish times, the outcome, the HTTP status, the size and the result;
neither holds a header, an address or a credential. They are the evidence for the reason Data Commons is left out of
the row declarations (`src/lib/result-rows/declarations.ts`): its rows are lists of values, one block per variable,
at `observations[i].data.rows`.

| File | `startedAt` | sha256 |
|---|---|---|
| `00-data-commons-tools-list.json` | `2026-12-18T00:13:36.599Z` | `b861c015ba0d0efb875bd424d4436c518ebd81bcb5a5d71bc784a6630c98482e` |
| `03-data-commons-get_observations.json` | `2026-12-18T00:13:39.150Z` | `d594eb3cb091d10799c1dbde31d8b0942d643c2a87b8416b79f0e39780756768` |
