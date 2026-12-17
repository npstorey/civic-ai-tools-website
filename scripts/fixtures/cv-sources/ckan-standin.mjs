// A stand-in CKAN portal for the CV-S S0a captures (website #857). It answers the two DataStore actions the
// ckan-mcp-server fork's datastore tools call, `datastore_search` and `datastore_search_sql`, under `/api/3/action/`,
// in CKAN's `{ success, result }` envelope, from two synthetic resources built by a fixed generator. No value in it is
// a real record. Column names are modeled on a public city service-request table; every value is generated.
//
// Deterministic by construction: no clock, no randomness beyond a seeded generator, and a fixed port, so the markdown
// results (which print the server URL) are byte-stable between runs.

import http from 'node:http';

export const STANDIN_PORT = 24890;
export const STANDIN_URL = `http://127.0.0.1:${STANDIN_PORT}`;

/** Resource ids, UUID-shaped as CKAN's are. */
export const CASES_ID = '5a1c0f3e-0000-4c05-8000-000000000311';
export const WIDE_ID = '5a1c0f3e-0000-4c05-8000-000000000029';

const CASE_ROWS = 3000;
const WIDE_ROWS = 120;

/** A seeded linear congruential generator: the same sequence on every run. */
function generator(seed) {
  let state = seed >>> 0;
  return (n) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state % n;
  };
}

const pick = (next, list) => list[next(list.length)];
const pad = (n, width) => String(n).padStart(width, '0');

const REASONS = ['Street Cleaning', 'Highway Maintenance', 'Sanitation', 'Code Enforcement', 'Trees', 'Signs & Signals'];
const TYPES = [
  'Requests for Street Cleaning',
  'Request for Pothole Repair',
  'Missed Trash/Recycling/Yard Waste/Bulk Item',
  'Improper Storage of Trash (Barrels)',
  'Tree Maintenance Requests',
  'Sign Repair',
];
const NEIGHBORHOODS = ['Northside', 'Riverside', 'Harbor View', 'Hillcrest', 'Old Mill', 'Westfield'];
const STREETS = ['Main St', 'Elm St', 'Harbor Rd', 'Mill Ln', 'Hill Ave', 'West Pkwy'];
const SOURCES = ['Constituent Call', 'Citizens Connect App', 'Self Service', 'Employee Generated'];
const QUEUES = ['PWDx_District 1C', 'PWDx_District 7', 'INFO_Mass DOT', 'BTDT_Sign Shop', 'PARK_Tree Maintenance'];
const DEPARTMENTS = ['PWDx', 'INFO', 'BTDT', 'PARK', 'ISD'];

/** One service-request row; `wide` adds the columns the wide resource carries. */
function caseRow(i, next, wide) {
  const month = 1 + next(11);
  const day = 1 + next(28);
  const opened = `2026-${pad(month, 2)}-${pad(day, 2)}T${pad(next(24), 2)}:${pad(next(60), 2)}:${pad(next(60), 2)}`;
  const status = next(3) === 0 ? 'Open' : 'Closed';
  const typeIndex = next(TYPES.length);
  const ward = 1 + next(22);
  const row = {
    _id: i + 1,
    case_enquiry_id: 101005800000 + i,
    open_dt: opened,
    case_status: status,
    on_time: next(4) === 0 ? 'OVERDUE' : 'ONTIME',
    reason: REASONS[typeIndex],
    type: TYPES[typeIndex],
    neighborhood: pick(next, NEIGHBORHOODS),
    ward: `Ward ${ward}`,
    precinct: `${pad(ward, 2)}${pad(1 + next(14), 2)}`,
    location_zipcode: `02${pad(100 + next(40), 3)}`,
    days_open: next(1500),
    latitude: Number(`42.${pad(300000 + next(60000), 6)}`),
    longitude: Number(`-71.${pad(30000 + next(90000), 6)}`),
  };
  if (!wide) return row;
  return {
    ...row,
    sla_target_dt: `2026-${pad(month, 2)}-${pad(Math.min(day + 3, 28), 2)}T08:30:00`,
    closed_dt: status === 'Closed' ? `2026-${pad(month, 2)}-${pad(Math.min(day + 1 + next(5), 28), 2)}T12:00:00` : null,
    closure_reason: status === 'Closed' ? 'Case Resolved. Work completed by crew.' : '',
    case_title: TYPES[typeIndex],
    subject: pick(next, ['Public Works Department', 'Parks & Recreation Department', 'Transportation - Traffic Division']),
    queue: pick(next, QUEUES),
    department: pick(next, DEPARTMENTS),
    submitted_photo: next(3) === 0 ? `https://photos.example.invalid/${101005800000 + i}.jpg` : null,
    closed_photo: null,
    location: `${1 + next(400)} ${pick(next, STREETS)}`,
    fire_district: String(1 + next(12)),
    pwd_district: `${1 + next(10)}${pick(next, ['A', 'B', 'C'])}`,
    city_council_district: String(1 + next(9)),
    police_district: `${pick(next, ['A', 'B', 'C', 'D', 'E'])}${1 + next(18)}`,
    neighborhood_services_district: String(1 + next(15)),
    location_street_name: pick(next, STREETS),
    source: pick(next, SOURCES),
  };
}

/** CKAN's field type for a column, read from its first non-null value. */
function fieldType(key, rows) {
  if (key === '_id') return 'int';
  const sample = rows.find((row) => row[key] !== null && row[key] !== undefined)?.[key];
  if (typeof sample === 'number') return Number.isInteger(sample) ? 'int' : 'numeric';
  if (typeof sample === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(sample)) return 'timestamp';
  return 'text';
}

function buildResource(id, count, wide, seed) {
  const next = generator(seed);
  const records = Array.from({ length: count }, (_, i) => caseRow(i, next, wide));
  const fields = Object.keys(records[0]).map((key) => ({ id: key, type: fieldType(key, records) }));
  return { id, records, fields };
}

export const RESOURCES = new Map([
  [CASES_ID, buildResource(CASES_ID, CASE_ROWS, false, 311)],
  [WIDE_ID, buildResource(WIDE_ID, WIDE_ROWS, true, 29)],
]);

/** `datastore_search`: limit (default 100, at most 32000), offset, and fields, as CKAN reads them. */
function datastoreSearch(params) {
  const resource = RESOURCES.get(params.get('resource_id') ?? '');
  if (!resource) return { status: 404, body: { success: false, error: { __type: 'Not Found Error', message: 'Not found: Resource was not found.' } } };
  const limit = Math.min(Number(params.get('limit') ?? '100'), 32000);
  const offset = Number(params.get('offset') ?? '0');
  const wanted = params.get('fields') ? ['_id', ...params.get('fields').split(',').filter((f) => f !== '_id')] : null;
  const fields = wanted ? resource.fields.filter((f) => wanted.includes(f.id)) : resource.fields;
  const records = resource.records.slice(offset, offset + limit).map((row) => Object.fromEntries(fields.map((f) => [f.id, row[f.id]])));
  return {
    status: 200,
    body: {
      success: true,
      result: {
        include_total: true,
        limit,
        records_format: 'objects',
        resource_id: resource.id,
        total_estimation_threshold: null,
        records,
        fields,
        _links: { start: `/api/3/action/datastore_search?resource_id=${resource.id}`, next: `/api/3/action/datastore_search?resource_id=${resource.id}&offset=${offset + limit}` },
        total: resource.records.length,
        total_was_estimated: false,
      },
    },
  };
}

const SELECT_ALL = /^SELECT \* FROM "([^"]+)"(?: LIMIT (\d+))?$/i;

/** `datastore_search_sql`: only `SELECT * FROM "<id>" [LIMIT n]`, with `_full_text` as CKAN adds it on `SELECT *`. */
function datastoreSearchSql(params) {
  const sql = (params.get('sql') ?? '').trim();
  const match = SELECT_ALL.exec(sql);
  const resource = match ? RESOURCES.get(match[1]) : undefined;
  if (!resource) {
    return { status: 409, body: { success: false, error: { __type: 'Validation Error', query: ['The stand-in answers only SELECT * FROM "<resource id>" [LIMIT n].'] } } };
  }
  const limit = match[2] === undefined ? resource.records.length : Number(match[2]);
  const fields = [...resource.fields, { id: '_full_text', type: 'tsvector' }];
  const records = resource.records.slice(0, limit).map((row) => ({
    ...row,
    _full_text: Object.entries(row).filter(([key, value]) => key !== '_id' && value !== null && value !== '').map(([, value]) => `'${String(value).toLowerCase()}'`).join(' '),
  }));
  return { status: 200, body: { success: true, result: { sql, records, fields } } };
}

/** Starts the stand-in on its fixed port; resolves to `{ server, requests }`, `requests` the paths it was asked for. */
export async function startCkanStandIn(port = STANDIN_PORT) {
  const requests = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
    requests.push(`${req.method} ${url.pathname}`);
    const action = url.pathname.replace(/^\/api\/3\/action\//, '');
    const reply =
      action === 'datastore_search' ? datastoreSearch(url.searchParams)
        : action === 'datastore_search_sql' ? datastoreSearchSql(url.searchParams)
          : { status: 400, body: { success: false, error: { __type: 'Bad Request', message: `The stand-in has no action ${action}.` } } };
    res.writeHead(reply.status, { 'content-type': 'application/json;charset=utf-8' });
    res.end(JSON.stringify(reply.body));
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return { server, requests };
}
