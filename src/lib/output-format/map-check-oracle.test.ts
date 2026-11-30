// OF3-FX5 requirement 1, section 3 (Sprint OF-1, website #810): the packager's map check (`plainMapProblem`,
// `record.ts`) against the map spec's schema copy (`schema/squidmaps-map.d7cdb725.schema.json`), validated by `ajv`
// with `allErrors`. `ajv` is a dev dependency and runs here only.
//
// THE TABLE.
//   AGREE: maps the check and the schema must judge alike. Every map the site's builder makes from the driven tests'
//   row shapes (accepted by both), and, for each rule the schema states for the members a plain map carries, a map
//   that breaks that rule and no other (refused by both). The test fails when the two part on any of them, either way.
//   `output-format-map-driven.test.ts` runs the same check over every map a driven record carries.
//   NARROWER: maps the schema admits and the check refuses, each named. The plain map is a subset of what the schema
//   admits: its seven members and no other, `basemap`, `view` and `legend` null, a zoom range, each feature exactly a
//   `Point` with two finite coordinates in range (the builder's point condition, `plain-map.ts`) and at most a `name`
//   property of text, a number or a boolean, and unique feature ids (the schema states uniqueness in prose only).
//   THE SWEEP: every map made by replacing, removing or adding one member anywhere in a builder map, the check accepts
//   only if the schema does.
//
// WHAT MAKES IT ABLE TO FAIL. The schema copy is pinned by its hash, so the oracle is the vendored bytes. Each refused
// AGREE case is one edit away from an accepted builder map, so a check that refuses everything fails the accepted
// half, and one that accepts everything fails the refused half.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as recordModule from './record.ts';
import { buildPlainMap } from './plain-map.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = path.join(HERE, 'schema', 'squidmaps-map.d7cdb725.schema.json');
const SCHEMA_BYTES = fs.readFileSync(SCHEMA_PATH);
const { default: Ajv2020 } = (await import('ajv/dist/2020.js')) as unknown as {
  default: new (options: Record<string, unknown>) => { compile(schema: unknown): ((data: unknown) => boolean) & { errors?: unknown } };
};
const validate = new Ajv2020({ strict: false, validateFormats: false, allErrors: true }).compile(JSON.parse(SCHEMA_BYTES.toString('utf8')));

type Json = Record<string, unknown>;
const plainMapProblem = (recordModule as unknown as Json).plainMapProblem as ((map: unknown) => string | null) | undefined;
const checkAccepts = (map: unknown): boolean => plainMapProblem!(map) === null;
const schemaAccepts = (map: unknown): boolean => validate(map) === true;

// --- The builder's maps, from the row shapes the driven tests use --------------------------------------------------

type Row = Record<string, unknown>;
const POINT_ROWS: Row[] = [
  { unique_key: 'k1', complaint_type: 'Noise', latitude: '40.712801', longitude: '-73.990001' },
  { unique_key: 'k2', complaint_type: 'Heat', latitude: '40.720002', longitude: '-73.980003' },
  { unique_key: 'k3', complaint_type: 'Noise' },
  { unique_key: 'k4', complaint_type: 'Rodent', location: { type: 'Point', coordinates: [-73.950004, 40.750005] } },
  { unique_key: 'k5', complaint_type: 'Heat', latitude: 'not a number', longitude: '-73.9' },
];
const CAP_ROWS: Row[] = Array.from({ length: 1203 }, (_unused, i) =>
  i % 23 === 0
    ? { unique_key: `c${i}`, complaint_type: `Type ${i % 7}` }
    : { unique_key: `c${i}`, complaint_type: `Type ${i % 7}`, latitude: (40.5 + i / 10000).toFixed(6), longitude: (-74 + i / 10000).toFixed(6) });
const REPORTED_ROWS: Row[] = Array.from({ length: 287 }, (_unused, i) =>
  i % 100 === 0
    ? { unique_key: `n${i}`, complaint_type: 'Noise - Residential', incident_zip: '11201' }
    : { unique_key: `n${i}`, complaint_type: i % 2 === 0 ? 'Noise - Residential' : 'Noise - Street/Sidewalk', latitude: (40.68 + i / 100000).toFixed(6), longitude: (-73.99 + i / 100000).toFixed(6) });
/** The corners of the point condition, each kept by the builder. */
const EDGE_ROWS: Row[] = [
  { label: 'south-west', latitude: -90, longitude: -180 },
  { label: 'north-east', latitude: 90, longitude: 180 },
  { label: 'origin', latitude: '0', longitude: '0' },
];
const LABELS_ROWS: Row[] = [
  { label: 7, latitude: '1', longitude: '2' },
  { label: true, latitude: '3', longitude: '4' },
  { label: null, latitude: '5', longitude: '6' },
  { label: { nested: 1 }, latitude: '7', longitude: '8' },
];

function builderMap(rows: Row[], label: string, dataset: string): Json {
  const presented = buildPlainMap({ rows, label, dataset });
  assert.ok(presented.map, `premise: the builder drew a map for ${dataset}`);
  return presented.map as unknown as Json;
}

const BUILDER_MAPS: Array<[string, Json]> = [
  ['points (a pair and a point column)', builderMap(POINT_ROWS, 'complaint_type', 'dataset pts1-0001')],
  ['over the cap', builderMap(CAP_ROWS, 'complaint_type', 'dataset cap1-0001')],
  ['the staging shape\'s reported query', builderMap(REPORTED_ROWS, 'complaint_type', 'dataset erm2-nwe9')],
  ['one row', builderMap([POINT_ROWS[0]], 'complaint_type', 'dataset one1-0001')],
  ['the corners of the range', builderMap(EDGE_ROWS, 'label', 'dataset edge-0001')],
  ['labels that are a number, a boolean, null and an object', builderMap(LABELS_ROWS, 'label', 'dataset labl-0001')],
  ['no named dataset', builderMap(POINT_ROWS, 'complaint_type', 'the data the AI chose')],
  ['a name at the builder\'s 100-character limit', builderMap(POINT_ROWS, 'complaint_type', `dataset ${'x'.repeat(200)}`)],
];

// --- One edit away from a builder map ------------------------------------------------------------------------------

/** A map's members, at any depth, as an edit writes them. */
type Loose = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const BASE = BUILDER_MAPS[0][1];
const edit = (change: (map: Loose) => void): Json => {
  const map = structuredClone(BASE) as Loose;
  change(map);
  return map;
};
const feature0 = (map: Loose): Loose => map.features[0];
const zoom = (map: Loose): Loose => map.extent.zoom;

/** Both accept: still a plain map, at the edges the schema states. */
const AGREE_ACCEPTED: Array<[string, Json]> = [
  ...BUILDER_MAPS,
  ['a name of 100 code points, 200 UTF-16 units', edit((m) => { m.name = '\u{1F600}'.repeat(100); })],
  ['a one-character name', edit((m) => { m.name = 'n'; })],
  ['a description of 100,000 characters', edit((m) => { m.description = 'd'.repeat(100_000); })],
  ['a zoom range 0 to 0', edit((m) => { zoom(m).min = 0; zoom(m).max = 0; })],
  ['a zoom range at 22', edit((m) => { zoom(m).min = 22; zoom(m).max = 22; })],
  ['a feature with no properties', edit((m) => { feature0(m).properties = {}; })],
  ['no features', edit((m) => { m.features = []; })],
];

/** Both refuse: each breaks one rule the schema states for a member the plain map carries. */
const AGREE_REFUSED: Array<[string, unknown]> = [
  ['not an object: an array', [BASE]],
  ['not an object: null', null],
  ['not an object: text', 'a map'],
  ...(['name', 'description', 'basemap', 'extent', 'view', 'legend', 'features'] as const).map((key): [string, Json] =>
    [`no ${key}`, edit((m) => { delete m[key]; })]),
  ['a member the schema does not name', edit((m) => { m.anything = 'a member outside the schema'; })],
  ['a name that is not text', edit((m) => { m.name = 12; })],
  ['an empty name', edit((m) => { m.name = ''; })],
  ['a name of 101 code points', edit((m) => { m.name = '\u{1F600}'.repeat(101); })],
  ['a description that is not text', edit((m) => { m.description = null; })],
  ['a description of 100,001 characters', edit((m) => { m.description = 'd'.repeat(100_001); })],
  ['a basemap that is text', edit((m) => { m.basemap = 'streets'; })],
  ['a view that is text', edit((m) => { m.view = 'here'; })],
  ['a legend that is text', edit((m) => { m.legend = 'key'; })],
  ['an extent that is not an object', edit((m) => { m.extent = 3; })],
  ['an extent with no zoom', edit((m) => { m.extent = {}; })],
  ['an extent with a member the schema does not name', edit((m) => { (m.extent as Json).other = 1; })],
  ['a zoom with no mode', edit((m) => { delete zoom(m).mode; })],
  ['a zoom mode the schema does not name', edit((m) => { zoom(m).mode = 'flat'; })],
  ['a zoom range with no min', edit((m) => { delete zoom(m).min; })],
  ['a zoom range with no max', edit((m) => { delete zoom(m).max; })],
  ['a zoom min that is not a number', edit((m) => { zoom(m).min = '0'; })],
  ['a zoom min below 0', edit((m) => { zoom(m).min = -1; })],
  ['a zoom max above 22', edit((m) => { zoom(m).max = 22.5; })],
  ['a zoom with a member the schema does not name', edit((m) => { zoom(m).step = 1; })],
  ['features that are not an array', edit((m) => { m.features = {}; })],
  ['a feature that is not an object', edit((m) => { m.features[0] = 'a feature'; })],
  ...(['type', 'id', 'geometry', 'properties'] as const).map((key): [string, Json] =>
    [`a feature with no ${key}`, edit((m) => { delete feature0(m)[key]; })]),
  ['a feature whose type is not Feature', edit((m) => { feature0(m).type = 'Thing'; })],
  ['a feature id that is not text', edit((m) => { feature0(m).id = 1; })],
  ['an empty feature id', edit((m) => { feature0(m).id = ''; })],
  ['a geometry that is text', edit((m) => { feature0(m).geometry = 'here'; })],
  ['a geometry type the schema does not name', edit((m) => { feature0(m).geometry.type = 'Spot'; })],
  ['a Point with no coordinates', edit((m) => { delete feature0(m).geometry.coordinates; })],
  ['a Point whose coordinates are not an array', edit((m) => { feature0(m).geometry.coordinates = '1,2'; })],
  ['a Point with one coordinate', edit((m) => { feature0(m).geometry.coordinates = [1]; })],
  ['coordinates that are an object and text', edit((m) => { feature0(m).geometry.coordinates = [{}, 'x']; })],
  ['coordinates that are numeric strings', edit((m) => { feature0(m).geometry.coordinates = ['1', '2']; })],
  ['coordinates that are null', edit((m) => { feature0(m).geometry.coordinates = [null, null]; })],
  ['properties that are an array', edit((m) => { feature0(m).properties = []; })],
  ['properties that are null', edit((m) => { feature0(m).properties = null; })],
  ['properties that are text', edit((m) => { feature0(m).properties = 'Noise'; })],
];

/** The schema admits these; the check refuses each, as the plain map is narrower (see the header). */
const NARROWER: Array<[string, Json]> = [
  ['a basemap', edit((m) => { m.basemap = { type: 'SQUIDMAPS', style: 'light' }; })],
  ['a view', edit((m) => { m.view = { center: [0, 0], zoom: 1 }; })],
  ['a legend', edit((m) => { m.legend = { title: '', rows: [{ label: 'x', symbol: { type: 'emoji', emoji: '\u{1F4CD}', size: 20 } }] }; })],
  ['a panel', edit((m) => { m.panel = {}; })],
  ['controls', edit((m) => { m.controls = {}; })],
  ['an extent with bounds', edit((m) => { (m.extent as Json).bounds = null; })],
  ['an extent with scrollZoom', edit((m) => { (m.extent as Json).scrollZoom = true; })],
  ['a fixed zoom', edit((m) => { (m.extent as Json).zoom = { mode: 'fixed', level: 3 }; })],
  ['a feature with no geometry (null)', edit((m) => { feature0(m).geometry = null; })],
  ['a LineString', edit((m) => { feature0(m).geometry = { type: 'LineString', coordinates: [[0, 0], [1, 1]] }; })],
  ['a Point with three coordinates', edit((m) => { feature0(m).geometry.coordinates = [1, 2, 3]; })],
  ['a Point with a member besides type and coordinates', edit((m) => { feature0(m).geometry.bbox = [0, 0, 1, 1]; })],
  ['a feature with a member besides the four', edit((m) => { feature0(m).bbox = [0, 0, 1, 1]; })],
  ['a property besides name', edit((m) => { feature0(m).properties = { name: 'Noise', '@color': '#000000' }; })],
  ['a name property that is an object', edit((m) => { feature0(m).properties = { name: { text: 'Noise' } }; })],
  ['a name property that is null', edit((m) => { feature0(m).properties = { name: null }; })],
  ['out-of-range coordinates: large', edit((m) => { feature0(m).geometry.coordinates = [1e9, -1e9]; })],
  ['out-of-range coordinates: longitude 180.000001', edit((m) => { feature0(m).geometry.coordinates = [180.000001, 0]; })],
  ['out-of-range coordinates: latitude -90.5', edit((m) => { feature0(m).geometry.coordinates = [0, -90.5]; })],
  ['a feature id repeated', edit((m) => { (m.features[1] as Json).id = (m.features[0] as Json).id; })],
];

// --- The tests ----------------------------------------------------------------------------------------------------

test('premise: the oracle is the schema copy at d7cdb725, by its hash', () => {
  assert.equal(createHash('sha256').update(SCHEMA_BYTES).digest('hex'), 'ac0aad31f9e695ac34ab0d1a8653ee86e85ebc5c73141eccd4c8e45e853f089a');
});

test('requirement 1 (red): the packager\'s map check exists', () => {
  assert.equal(typeof plainMapProblem, 'function', 'record.ts exports no plainMapProblem');
});

test('premise: the schema judges each table case as its table states', () => {
  for (const [name, map] of AGREE_ACCEPTED) assert.equal(schemaAccepts(map), true, `${name}: the schema refuses it: ${JSON.stringify(validate.errors)}`);
  for (const [name, map] of AGREE_REFUSED) assert.equal(schemaAccepts(map), false, `${name}: the schema accepts it`);
  for (const [name, map] of NARROWER) assert.equal(schemaAccepts(map), true, `${name}: the schema refuses it: ${JSON.stringify(validate.errors)}`);
});

test('requirement 1 (red): the check and the schema accept every builder map and every plain map at the schema\'s edges', () => {
  assert.equal(typeof plainMapProblem, 'function', 'record.ts exports no plainMapProblem');
  for (const [name, map] of AGREE_ACCEPTED) {
    assert.equal(schemaAccepts(map), true, `${name}: premise: the schema refuses it: ${JSON.stringify(validate.errors)}`);
    assert.equal(plainMapProblem!(map), null, `${name}: the check refuses a map the schema accepts`);
  }
});

test('requirement 1 (red): the check and the schema refuse each map that breaks one schema rule', () => {
  assert.equal(typeof plainMapProblem, 'function', 'record.ts exports no plainMapProblem');
  for (const [name, map] of AGREE_REFUSED) {
    assert.equal(schemaAccepts(map), false, `${name}: premise: the schema accepts it`);
    assert.equal(checkAccepts(map), false, `${name}: the check accepts a map the schema refuses`);
  }
});

test('requirement 1 (red): the check refuses each map the schema admits and the plain map does not', () => {
  assert.equal(typeof plainMapProblem, 'function', 'record.ts exports no plainMapProblem');
  for (const [name, map] of NARROWER) {
    assert.equal(schemaAccepts(map), true, `${name}: premise: the schema refuses it: ${JSON.stringify(validate.errors)}`);
    assert.equal(checkAccepts(map), false, `${name}: the check accepts it`);
  }
});

/** Every map one edit away from `map`: each member, at every depth, replaced by each probe, removed, or joined by one. */
function* oneEditAway(map: unknown): Generator<[string, unknown]> {
  const PROBES: unknown[] = [null, true, 0, -1, 23, 200, 1e9, '', 'x', '1', [], [0], [0, 0], [0, 0, 0], {}, { type: 'Point', coordinates: [0, 0] }];
  function* walk(value: unknown, at: string, set: (v: unknown) => unknown): Generator<[string, unknown]> {
    for (const probe of PROBES) yield [`${at} = ${JSON.stringify(probe)}`, set(probe)];
    if (Array.isArray(value)) {
      const items = value.slice(0, 2);
      for (let i = 0; i < items.length; i++) {
        yield* walk(items[i], `${at}[${i}]`, (v) => set(value.map((x, j) => (j === i ? v : x))));
        yield [`${at} without [${i}]`, set(value.filter((_x, j) => j !== i))];
      }
    } else if (value !== null && typeof value === 'object') {
      const object = value as Json;
      for (const key of Object.keys(object)) {
        yield* walk(object[key], `${at}.${key}`, (v) => set({ ...object, [key]: v }));
        yield [`${at} without .${key}`, set(Object.fromEntries(Object.entries(object).filter(([k]) => k !== key)))];
      }
      yield [`${at} with .extra`, set({ ...object, extra: 1 })];
    }
  }
  yield* walk(map, 'map', (v) => v);
}

test('requirement 1 (red): over every map one edit away from a builder map, the check accepts only what the schema accepts', () => {
  assert.equal(typeof plainMapProblem, 'function', 'record.ts exports no plainMapProblem');
  const small = builderMap(POINT_ROWS, 'complaint_type', 'dataset pts1-0001');
  let edits = 0;
  let accepted = 0;
  for (const [name, map] of oneEditAway(small)) {
    edits += 1;
    if (!checkAccepts(map)) continue;
    accepted += 1;
    assert.equal(schemaAccepts(map), true, `${name}: the check accepts a map the schema refuses: ${JSON.stringify(validate.errors)}`);
  }
  assert.ok(edits > 500, `premise: the sweep made ${edits} maps`);
  assert.ok(accepted > 0, 'premise: the sweep made a map the check accepts');
});
