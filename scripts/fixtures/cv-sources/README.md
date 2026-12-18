# Source captures for the one row reader (CV-S, website `#857`)

Results returned by pinned source servers to a local stand-in portal, captured 2026-12-17. Nothing here reached a
live portal or a hosted server: every request went to `127.0.0.1`. Values and place names are synthetic.

The files are copied byte for byte from the measurement branch `cvs/s0-measure` (head `f2c2d21b`, not merged), which
also holds the capture scripts, the stand-ins and the re-run commands that `_meta` names. Each file is
`{ _meta, result }`: `result` is the server's JSON-RPC `tools/call` result as written to stdout, and `_meta` names the
server commit, its `serverInfo`, the tool, the arguments, the case and the size of the result's text.

| File | Tool | Result text |
|---|---|---|
| `socrata/1761bcef/get-data-soql.json` | `get_data`, a SoQL query, 5 rows | 849 characters; `{data, is_sample, returned_rows, total_rows, has_more}` |
| `socrata/1761bcef/get-data-default.json` | `get_data`, no limit, 10 rows | 4,520 characters |
| `ckan/f40d0f55/search-json.json` | `ckan_datastore_search`, `limit: 5`, `response_format: "json"` | 3,064 characters; `{resource_id, fields, records, total}` |
| `ckan/f40d0f55/near-bound.json` | `ckan_datastore_search`, `limit: 152`, `response_format: "json"` | 49,195 characters, compact, uncut by the server; numbered rows push it past 50,000 |
