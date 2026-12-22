/**
 * Guard: the Data Commons tool schemas offer the model exactly the arguments the hosted server reads (#543 follow-up;
 * the v2 surface, npstorey/civic-ai-tools#255).
 *
 * THE SERVER. The hosted server (api.datacommons.org/mcp) is datacommonsorg/mixer, and its unversioned `/mcp` route
 * serves v2. Each of its tools' input schemas sets `additionalProperties: false`, so a call that carries an argument
 * the schema does not name is REFUSED. The v1 server read the arguments with a plain `json.Unmarshal` and dropped an
 * unknown one, which changed the question without an error (#543); v2 refuses the whole call. Router 0.13.1 still
 * offered the v1 arguments, so the server refused the calls it described.
 *
 * SERVER_READS and SERVER_REQUIRES below are the server's own `tools/list`, for the three tools the router offers. Two
 * reads of it:
 *   - `scripts/fixtures/cv-sources/data-commons/batch-2026-12-18/00-data-commons-tools-list.json`, read from the live
 *     server on 2026-12-18 at 00:13Z; the first test holds the pin to it;
 *   - a second live read of https://api.datacommons.org/mcp on 2026-12-21 at 00:04:42Z, equal to the first after key
 *     sorting (npstorey/civic-ai-tools#255).
 * It is a pin on another system's contract: when the server's tools change, capture them again before re-running this,
 * because a green here only says the schema matches the capture.
 *
 * Both directions are asserted. Offering an argument the server does not name gets the call refused; leaving out one
 * it reads would silently take a capability away from the model, so the two sets must be equal. So must the required
 * sets, and each argument's type: v2 takes a list of DCIDs where v1 took one string.
 *
 * THE FOURTH TOOL. The server also serves `get_variable_metadata`. The router deliberately does not offer it (ruling
 * D1 of npstorey/civic-ai-tools#255), so no text here may name it either.
 *
 * BLIND SPOTS. Only the schemas, their descriptions, the Data Commons preamble line and the Data Commons skill are
 * read; an argument named in free prose elsewhere in a prompt is not seen. `places` is both a retired argument and an
 * English word: RETIRED_ARGUMENTS reads it only where it is written as an argument.
 *
 * WHERE THE TEXT LIVES (#599 W2). The constants this guard reads are `@typedstandards/civic-typed-router`'s,
 * re-exported unchanged by `src/lib/mcp/`; their text is no longer in this repository. The guard reads them through
 * the website's exports, so it reads exactly what the app hands the model, and a change to the package's text (a
 * version bump) fails here.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mcpTools } from './tools.ts';
import { DATA_COMMONS_SKILL } from './data-commons-skill.ts';
import { CROSS_SOURCE_PREAMBLE } from './socrata-skill.ts';
import { upstreamToolName } from './operation-types.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const CAPTURE = path.join(ROOT, 'scripts/fixtures/cv-sources/data-commons/batch-2026-12-18/00-data-commons-tools-list.json');

/** The arguments each offered tool reads, as the server's `tools/list` names them. */
const SERVER_READS: Record<string, string[]> = {
  resolve_entities: ['entities'],
  search_indicators: ['query', 'topic_dcids', 'entity_dcids', 'child_entity_type_dcid'],
  get_observations: [
    'variable_dcids',
    'entity_dcids',
    'child_entity_type_dcid',
    'entity_property',
    'additional_entities',
    'date',
    'date_range_start',
    'date_range_end',
    'source_override',
  ],
};

/** The arguments each offered tool requires, from the same `tools/list`. */
const SERVER_REQUIRES: Record<string, string[]> = {
  resolve_entities: ['entities'],
  search_indicators: [],
  get_observations: ['variable_dcids', 'entity_dcids'],
};

/** What one row of `resolve_entities`' `entities` reads, and requires. */
const ENTITY_READS = ['name', 'entity_type_hints', 'child_entity_type_hints'];
const ENTITY_REQUIRES = ['name'];

/** The server's fourth tool, which the router does not offer (npstorey/civic-ai-tools#255, D1). */
const NOT_OFFERED = 'get_variable_metadata';

/** Names that were arguments once and are none of v2's: they must not come back. The first five are v1's
 *  (`places` where it is written as an argument: quoted, before a list, or as the object of "to", "in", "with"
 *  or "set"); the last three were offered before this guard and dropped by the v1 server. */
const RETIRED_ARGUMENTS: Record<string, RegExp> = {
  variable_dcid: /\bvariable_dcid\b/,
  place_dcid: /\bplace_dcid\b/,
  places: /["'`]places["'`]|\bplaces\s*[:=]?\s*\[|\b(?:to|in|with|set) places(?= (?:is|set|as)\b|[,.;)])/,
  per_search_limit: /\bper_search_limit\b/,
  include_topics: /\binclude_topics\b/,
  parent_place: /\bparent_place\b/,
  maybe_bilateral: /\bmaybe_bilateral\b/,
  child_place_type: /\bchild_place_type\b/,
};

interface Schema {
  type?: string;
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: boolean | Schema;
  items?: Schema;
  description?: string;
}

/** The server's tools as captured, by name. */
const captured = new Map(
  (JSON.parse(fs.readFileSync(CAPTURE, 'utf8')) as { pages: Array<{ tools: Array<{ name: string; inputSchema: Schema }> }> }).pages
    .flatMap((page) => page.tools)
    .map((tool) => [tool.name, tool.inputSchema]),
);

const isDataCommons = (name: string) => name.startsWith('data_commons__');

/** A tool by its upstream name: since #599 W3 the model is offered it as `data_commons__<name>`. */
function dataCommonsTool(name: string): { description: string; parameters: Schema } {
  const tool = mcpTools.find((t) => t.type === 'function' && isDataCommons(t.function.name) && upstreamToolName(t.function.name) === name);
  assert.ok(tool && tool.type === 'function', `mcpTools does not offer ${name}`);
  return { description: tool.function.description ?? '', parameters: tool.function.parameters as Schema };
}

/** The JSON examples of a description, one to a line, each with or without a leading dash and a trailing comment. */
function examplesOf(description: string): Array<Record<string, unknown>> {
  return [...description.matchAll(/^\s*(?:- )?(\{.*\})/gm)].map((m) => JSON.parse(m[1]) as Record<string, unknown>);
}

/** A schema's shape: types, names, required sets and closedness, with every description left out. */
function shapeOf(schema: Schema): unknown {
  return {
    type: schema.type,
    required: [...(schema.required ?? [])].sort(),
    additionalProperties: typeof schema.additionalProperties === 'object' ? shapeOf(schema.additionalProperties) : schema.additionalProperties,
    items: schema.items && shapeOf(schema.items),
    properties: Object.fromEntries(Object.entries(schema.properties ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, value]) => [name, shapeOf(value)])),
  };
}

const sorted = (names: readonly string[]) => [...names].sort();

/** Every text the model is given about Data Commons, by label. */
function texts(): Record<string, string> {
  const preamble = CROSS_SOURCE_PREAMBLE.split('\n').filter((line) => line.includes('data_commons__')).join('\n');
  assert.ok(preamble.length > 0, 'premise: the preamble names the Data Commons tools');
  const out: Record<string, string> = { DATA_COMMONS_SKILL, 'the preamble': preamble };
  for (const tool of mcpTools) {
    if (tool.type === 'function' && isDataCommons(tool.function.name)) out[tool.function.name] = JSON.stringify(tool.function);
  }
  return out;
}

test('hub #255: the pin is the server\'s own tools/list: arguments, required sets, and every schema closed', () => {
  assert.deepEqual(sorted([...captured.keys()]), sorted([...Object.keys(SERVER_READS), NOT_OFFERED]), 'the capture holds other tools');
  for (const name of Object.keys(SERVER_READS)) {
    const schema = captured.get(name) as Schema;
    assert.deepEqual(sorted(SERVER_READS[name]), sorted(Object.keys(schema.properties ?? {})), `${name}: the pin is not the capture's arguments`);
    assert.deepEqual(sorted(SERVER_REQUIRES[name]), sorted(schema.required ?? []), `${name}: the pin is not the capture's required set`);
    assert.equal(schema.additionalProperties, false, `${name}: the server takes arguments it does not name`);
  }
  const entity = captured.get('resolve_entities')?.properties?.entities.items as Schema;
  assert.deepEqual(sorted(ENTITY_READS), sorted(Object.keys(entity.properties ?? {})));
  assert.deepEqual(sorted(ENTITY_REQUIRES), sorted(entity.required ?? []));
  assert.equal(entity.additionalProperties, false);
});

test('hub #255: the router offers three of the server\'s four tools, and no text names the fourth', () => {
  const offered = mcpTools.flatMap((t) => (t.type === 'function' && isDataCommons(t.function.name) ? [upstreamToolName(t.function.name)] : []));
  assert.deepEqual(sorted(offered), sorted(Object.keys(SERVER_READS)));
  assert.ok(captured.has(NOT_OFFERED), `premise: the server serves ${NOT_OFFERED}`);
  for (const [label, text] of Object.entries(texts())) assert.ok(!text.includes(NOT_OFFERED), `${label} names ${NOT_OFFERED}, which no run is offered`);
});

// One test per tool, so a red names every tool that differs, not only the first.
for (const [name, reads] of Object.entries(SERVER_READS)) {
  test(`#543: ${name} offers exactly the arguments the hosted server reads`, () => {
    const { parameters } = dataCommonsTool(name);
    const offered = Object.keys(parameters.properties ?? {});
    const notRead = offered.filter((a) => !reads.includes(a));
    const notOffered = reads.filter((a) => !offered.includes(a));
    assert.deepEqual(notRead, [], `${name} offers arguments the server refuses: ${notRead.join(', ')}`);
    assert.deepEqual(notOffered, [], `${name} does not offer arguments the server reads: ${notOffered.join(', ')}`);
    assert.deepEqual(sorted(parameters.required ?? []), sorted(SERVER_REQUIRES[name]), `${name} requires another set than the server does`);
  });

  test(`hub #255: the ${name} schema has the server's shape: types, nested arguments and closedness`, () => {
    assert.deepEqual(shapeOf(dataCommonsTool(name).parameters), shapeOf(captured.get(name) as Schema));
  });

  test(`#543: every JSON example in the ${name} description is a call the server reads whole`, () => {
    const examples = examplesOf(dataCommonsTool(name).description);
    assert.ok(examples.length >= 2, `the description's examples were read (${examples.length})`);
    for (const example of examples) {
      const shown = JSON.stringify(example);
      const extra = Object.keys(example).filter((k) => !reads.includes(k));
      assert.deepEqual(extra, [], `an example uses ${extra.join(', ')}: ${shown}`);
      const missing = SERVER_REQUIRES[name].filter((k) => !Object.hasOwn(example, k));
      assert.deepEqual(missing, [], `an example leaves out ${missing.join(', ')}: ${shown}`);
      for (const entity of (example.entities ?? []) as Array<Record<string, unknown>>) {
        assert.deepEqual(Object.keys(entity).filter((k) => !ENTITY_READS.includes(k)), [], `an example's entity uses an argument the server refuses: ${shown}`);
        assert.ok(ENTITY_REQUIRES.every((k) => Object.hasOwn(entity, k)), `an example's entity leaves out a required argument: ${shown}`);
      }
    }
  });
}

test('#543: the descriptions, the schemas, the preamble and the skill never name a retired argument', () => {
  for (const name of Object.keys(RETIRED_ARGUMENTS)) {
    for (const [tool, reads] of Object.entries(SERVER_READS)) assert.ok(!reads.includes(name), `premise: ${name} is an argument of ${tool}, so it is not retired`);
  }
  // The pattern for the one name that is also a word reads the argument, and leaves the word alone.
  for (const written of ['{ "places": ["Brooklyn"] }', 'a DCID in places is answered "no place found"', 'with places set to a name', 'call it with places: ["Brooklyn"]']) {
    assert.match(written, RETIRED_ARGUMENTS.places);
  }
  for (const word of ['for the places inside a place', 'in places other than cities', 'Two places in one year:', 'its type word and parent places: "Cook County"']) {
    assert.doesNotMatch(word, RETIRED_ARGUMENTS.places);
  }
  for (const [label, text] of Object.entries(texts())) {
    for (const [name, pattern] of Object.entries(RETIRED_ARGUMENTS)) assert.doesNotMatch(text, pattern, `${label} names ${name}`);
  }
});

test('hub #255: the descriptions and the skill say how to read a place\'s children: the parent, and child_entity_type_dcid', () => {
  for (const name of ['search_indicators', 'get_observations']) {
    const { description, parameters } = dataCommonsTool(name);
    assert.ok(Object.hasOwn(parameters.properties ?? {}, 'child_entity_type_dcid'), `${name} does not offer child_entity_type_dcid`);
    assert.match(description, /pass (?:only )?the parent[^\n]*entity_dcids/, `${name} does not say to pass the parent`);
    assert.match(description, /child_entity_type_dcid/, `${name}'s description does not name child_entity_type_dcid`);
    assert.ok(
      examplesOf(description).some((e) => typeof e.child_entity_type_dcid === 'string' && (e.entity_dcids as string[]).length === 1),
      `${name} has no example of a parent with its child type`,
    );
  }
  const observations = dataCommonsTool('get_observations').description;
  assert.match(observations, /one row per child place/);
  assert.match(DATA_COMMONS_SKILL, /Pass the parent as the only DCID in entity_dcids and that type as child_entity_type_dcid/);
  // The v1 defect (#543) was a parent's one figure reported as every child's. Both texts still rule it out.
  assert.match(observations, /Never report a parent place's value as if it were each child's/);
  assert.match(DATA_COMMONS_SKILL, /never report a parent place's value as if it were each child's/);
  // v1 could not list children and both texts said so; that is false of v2.
  for (const [label, text] of Object.entries(texts())) assert.doesNotMatch(text, /cannot list a place's children/, `${label} still says v1's limit`);
});
