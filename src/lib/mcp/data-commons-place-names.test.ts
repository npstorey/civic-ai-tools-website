/**
 * Guard: what reaches the model gives each Data Commons tool a place in the form the hosted server reads: a NAME to
 * `resolve_entities`, a DCID to `search_indicators` and `get_observations` (#543; the v2 surface,
 * npstorey/civic-ai-tools#255).
 *
 * THE RULE, AND WHAT IT REPLACED. Under v1 `search_indicators` took a place NAME (its `places` argument), and a DCID
 * there was answered "no place found"; the description and the skill once taught the DCID, and the model copied it on
 * every run (#543). v2 turns that round. `places` is gone, `resolve_entities` turns names into DCIDs, and
 * `search_indicators` and `get_observations` take only DCIDs, in `entity_dcids`. The server's own `tools/list` says so
 * (`scripts/fixtures/cv-sources/data-commons/batch-2026-12-18/00-data-commons-tools-list.json`): both `entity_dcids`
 * are "Entity DCIDs from resolve_entities", and `resolve_entities` takes a "Fully qualified entity name". Text that
 * teaches either form for the wrong tool is the same defect again.
 *
 * WHAT IS READ. The three schemas in `mcpTools` (their descriptions' JSON examples and their parameter descriptions)
 * and `DATA_COMMONS_SKILL`, the texts that tell the model what to put in each argument.
 *
 * BLIND SPOTS. In prose, a name offered for `entity_dcids` is seen only where the argument is written with its list
 * (`entity_dcids ["…"]`) or the sentence says "by name"; a DCID offered to `resolve_entities` is seen only in a
 * sentence that names the tool. Text that never mentions a place at all would pass, which is why the last two tests
 * also assert that the rule is stated.
 *
 * WHERE THE TEXT LIVES (#599 W2). The constants this guard reads are `@typedstandards/civic-typed-router`'s,
 * re-exported unchanged by `src/lib/mcp/`; their text is no longer in this repository. The guard reads them through
 * the website's exports, so it reads exactly what the app hands the model, and a change to the package's text (a
 * version bump) fails here.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mcpTools } from './tools.ts';
import { DATA_COMMONS_SKILL } from './data-commons-skill.ts';

/** A Data Commons tool's name as a text writes it: `data_commons__<name>` since #599 W3, or bare. */
const named = (tool: string) => new RegExp(`(?<![A-Za-z0-9_])(?:data_commons__)?${tool}(?![A-Za-z0-9_])`);
const RESOLVE = named('resolve_entities');
/** The tools that take DCIDs. */
const TAKES_DCIDS = ['search_indicators', 'get_observations'];

// A Data Commons place DCID: `geoId/36061`, `country/USA`, `zip/10001`, …
const PLACE_DCID = /^(?:geoId|country|zip|wikidataId|nuts|earth)\/\S+$/;
const PLACE_DCID_IN_PROSE = /\b(?:geoId|country|zip)\/[A-Za-z0-9]+/;

interface Parameter {
  description?: string;
  items?: { properties?: Record<string, Parameter> };
}

function dataCommonsTool(name: string): { description: string; properties: Record<string, Parameter> } {
  const tool = mcpTools.find((t) => t.type === 'function' && t.function.name === `data_commons__${name}`);
  assert.ok(tool && tool.type === 'function', `mcpTools does not offer ${name}`);
  return { description: tool.function.description ?? '', properties: (tool.function.parameters as { properties: Record<string, Parameter> }).properties };
}

function examplesOf(name: string): Array<Record<string, unknown>> {
  const examples = [...dataCommonsTool(name).description.matchAll(/^\s*(?:- )?(\{.*\})/gm)].map((m) => JSON.parse(m[1]) as Record<string, unknown>);
  assert.ok(examples.length >= 2, `${name}: the description's examples were read (${examples.length})`);
  return examples;
}

const sentencesNaming = (tool: RegExp) => DATA_COMMONS_SKILL.split(/(?<=[.!?])\s+|\n/).filter((s) => tool.test(s));

for (const name of TAKES_DCIDS) {
  test(`hub #255: every ${name} example passes its places as DCIDs, in entity_dcids`, () => {
    const examples = examplesOf(name);
    const withPlaces = examples.filter((e) => Array.isArray(e.entity_dcids));
    assert.ok(withPlaces.length >= 1, 'no example scopes the call to a place in entity_dcids');
    for (const example of examples) assert.ok(!Object.hasOwn(example, 'places'), `an example passes the retired places: ${JSON.stringify(example)}`);
    for (const example of withPlaces) {
      for (const place of example.entity_dcids as string[]) assert.match(place, PLACE_DCID, `an example passes a name in entity_dcids: ${JSON.stringify(example)}`);
    }
  });
}

test('hub #255: every resolve_entities example passes names, never a DCID', () => {
  for (const example of examplesOf('resolve_entities')) {
    const entities = example.entities as Array<{ name: string }>;
    assert.ok(entities.length >= 1, `an example names no entity: ${JSON.stringify(example)}`);
    for (const { name } of entities) {
      assert.doesNotMatch(name, PLACE_DCID_IN_PROSE, `an example passes a DCID as a name: ${JSON.stringify(example)}`);
      // Fully qualified: the name and at least one parent place.
      assert.match(name, /^[^,]+, [^,]+/, `an example's name has no parent place: ${JSON.stringify(example)}`);
    }
  }
});

test('hub #255: no sentence of the Data Commons skill that names resolve_entities offers it a place DCID', () => {
  const sentences = sentencesNaming(RESOLVE);
  assert.ok(sentences.length >= 3, `the skill's resolve_entities sentences were read (${sentences.length})`);
  for (const sentence of sentences) {
    // A sentence that also names the tool the DCID goes to is that tool's; the next test reads it.
    if (TAKES_DCIDS.some((tool) => named(tool).test(sentence))) continue;
    assert.doesNotMatch(sentence, PLACE_DCID_IN_PROSE, `offers resolve_entities a DCID: ${sentence.trim()}`);
  }
});

test('hub #255: every place the skill puts in entity_dcids is a DCID, and no sentence passes a place to the other two tools by name', () => {
  const lists = [...DATA_COMMONS_SKILL.matchAll(/\bentity_dcids (\[[^\]]*\])/g)].map((m) => JSON.parse(m[1]) as string[]);
  assert.ok(lists.length >= 2, `the skill's entity_dcids lists were read (${lists.length})`);
  for (const list of lists) {
    assert.ok(list.length >= 1);
    for (const place of list) assert.match(place, PLACE_DCID, `the skill passes a name in entity_dcids: ${JSON.stringify(list)}`);
  }
  for (const tool of TAKES_DCIDS) {
    const sentences = sentencesNaming(named(tool));
    assert.ok(sentences.length >= 3, `the skill's ${tool} sentences were read (${sentences.length})`);
    for (const sentence of sentences) assert.doesNotMatch(sentence, /\bby name\b/, `says a place goes to ${tool} by name: ${sentence.trim()}`);
  }
});

test('hub #255: the parameters say which form each takes: entities a name, both entity_dcids the DCIDs resolve_entities returned', () => {
  for (const tool of TAKES_DCIDS) {
    const { description = '' } = dataCommonsTool(tool).properties.entity_dcids ?? {};
    assert.match(description, /^Entity DCIDs from data_commons__resolve_entities\b/, `${tool}: entity_dcids does not say where its DCIDs come from`);
  }
  const { description = '' } = dataCommonsTool('resolve_entities').properties.entities?.items?.properties?.name ?? {};
  assert.match(description, /\bname\b/);
  assert.doesNotMatch(description, /\bDCIDs?\b/);
  assert.doesNotMatch(description, PLACE_DCID_IN_PROSE);
});

test('hub #255: the resolve_entities description and the skill both state the rule, and the worked example follows it', () => {
  assert.match(dataCommonsTool('resolve_entities').description, /Call this first for every place[^\n]*take entity DCIDs in entity_dcids, never names/);
  assert.match(DATA_COMMONS_SKILL, /as an entity DCID in entity_dcids, never as a name/);
  const steps = [...DATA_COMMONS_SKILL.matchAll(/^\d\. Call (\S+)/gm)].map((m) => m[1]);
  assert.deepEqual(steps, ['data_commons__resolve_entities', 'data_commons__search_indicators', 'data_commons__get_observations']);
});
