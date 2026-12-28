// LAYOUT-WEB W4 P1: the layouts, their check, the reading, the name map and the
// placement rule (`index.ts`, `reading.ts`).
//
// WHAT IS PINNED HERE, by criterion:
//   (2) the site checks a layout with produce-core's `buildLayoutNode` and no
//       parser of its own: the same payloads go to the site's reading and to
//       the builder, and each is accepted or refused by both. Each malformed
//       payload breaks one rule of the builder, which the builder's own message
//       names; a well-formed payload that names an unknown part is accepted by
//       both (spec §8.14.4).
//   (3) `answer-first` v1 equalled, field by field, a literal copy of the
//       spec's §8.14.1 example payload. UX-2 P2 (criterion 5) moves it to v2:
//       the example is informative (§8.14.4), and is kept below as the v1
//       it describes.
//   item 3: `envelope-order` v2, field by field; the reading's three forms.
//   Version 3 (npstorey/civic-ai-tools#399): the built-ins, field by field, at
//   the end. The version 2 pins read the version 2 fixture, which is test data
//   now: a published node names `answer-first` v2, and the site still draws it.
//   UX-2 P2 (4): the v1 layout still renders, its unknown name logged.
//   UX-2 P2 (13, Q3): a stored choice resolves by the layout's name.
//   ORCH reading 1: the name map, pinned as a table.
//   item 7 (the W4 amendment): the placement rule.
//   item 4 and reading 5: the reader's choice and its session key.
// The surfaces' render tests are in `answer-view-layout.test.ts` and
// `record-page-layout.test.ts`.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLayoutNode } from '@typedstandards/produce-core';
import {
  ANSWER_FIRST,
  BUILT_IN_INSTANCE_LAYOUTS,
  BUILT_IN_LAYOUTS,
  DISCLOSURE_SECTIONS,
  ENVELOPE_ORDER,
  PAGE_PARTS,
  REGROUPED_PAGE_PARTS,
  disclosureOrder,
  layoutId,
  layoutLine,
  pageOrder,
  parseStoredLayoutChoice,
  placeParts,
  selectLayout,
  unknownPartNames,
  type LayoutPayload,
} from './index.ts';
import { AnswerLayoutConfigurationError, checkLayout, instanceAnswerLayouts, resolveAnswerLayouts } from './reading.ts';
import { COMPARISON_STORAGE_KEY, LAYOUT_STORAGE_KEY, MODE_STORAGE_KEY } from '../query-presentation.ts';
import { DISCLOSURE_LABEL, PART_ORDER } from '../../components/answer-view/view-model.ts';
import { committedLayoutNodes } from './held.ts';
import { ANSWER_FIRST_V2 as VERSION_2_ANSWER_FIRST, ENVELOPE_ORDER_V2 as VERSION_2_ENVELOPE_ORDER } from './version-2-layouts-fixture.ts';

// --- (3), as UX-2 P2 moves it: the spec's example is informative -----------------------
//
// A literal copy of the example payload in hub
// `docs/architecture/typed-standards-specification.md` §8.14.1, as it reads at
// hub 9a6eff5 (spec v0.1.12, `:1494-1506`). Copied by hand from the spec, not
// from `index.ts`, so the two can disagree. The example is INFORMATIVE
// (§8.14.4): it shows a layout's shape, and binds no site to it. It is the
// `answer-first` v1 the site shipped until UX-2 P2, and the fields of the
// committed node `770ed52e…` (`committed-nodes.test.ts`).
const SPEC_8_14_1_EXAMPLE = {
  name: 'answer-first',
  version: 1,
  appliesTo: ['default', 'datHere'],
  order: ['status', 'answer', 'citation', 'steps', 'sources', 'disclosure', 'actions'],
  disclosure: {
    label: 'Learn more about how this analysis was produced',
    order: ['A', 'B', 'C', 'D', 'E', 'G', 'signers', 'attestations', 'verification'],
    openByDefault: false,
  },
  steps: { placement: 'beside', openByDefault: true },
  rendererVersion: 'answer-view/1',
};

/**
 * `answer-first` v2 (UX-2 P2, design Phase 2 (b)): the example's fields with
 * `attestations` a page part after `steps`, out of the disclosure's order, and
 * the renderer's vocabulary named `answer-view/2`. Written by hand.
 */
const ANSWER_FIRST_V2 = {
  name: 'answer-first',
  version: 2,
  appliesTo: ['default', 'datHere'],
  order: ['status', 'answer', 'citation', 'steps', 'attestations', 'sources', 'disclosure', 'actions'],
  disclosure: {
    label: 'Learn more about how this analysis was produced',
    order: ['A', 'B', 'C', 'D', 'E', 'G', 'signers', 'verification'],
    openByDefault: false,
  },
  steps: { placement: 'beside', openByDefault: true },
  rendererVersion: 'answer-view/2',
};

test('UX-2 P2 (5) answer-first v2, field by field; the spec’s §8.14.1 example is informative and is the v1 it replaced', () => {
  assert.deepEqual(Object.keys(ANSWER_FIRST), Object.keys(SPEC_8_14_1_EXAMPLE), 'the seven fields, in the example’s order');
  assert.equal(JSON.stringify(VERSION_2_ANSWER_FIRST), JSON.stringify(ANSWER_FIRST_V2), 'answer-first v2, byte for byte, as JSON');
  assert.equal(VERSION_2_ANSWER_FIRST.rendererVersion, 'answer-view/2');
  // The example still reads as the v1 it shows: only the version, the two orders and the renderer moved.
  const { version, order, disclosure, rendererVersion, ...rest } = ANSWER_FIRST_V2;
  void version; void order; void rendererVersion;
  const { version: v1, order: o1, disclosure: d1, rendererVersion: r1, ...exampleRest } = SPEC_8_14_1_EXAMPLE;
  void v1; void o1; void r1;
  assert.deepEqual(rest, exampleRest, 'name, appliesTo and steps are the example’s');
  assert.deepEqual({ ...disclosure, order: [] }, { ...d1, order: [] }, 'the disclosure’s label and openByDefault are the example’s');
  assert.equal(ANSWER_FIRST.disclosure.label, DISCLOSURE_LABEL, 'the disclosure label the site ships');
});

// --- item 3: envelope-order v2 --------------------------------------------------------------

test('UX-2 P2 (5) item 3: envelope-order v2, field by field', () => {
  assert.deepEqual(VERSION_2_ENVELOPE_ORDER, {
    name: 'envelope-order',
    version: 2,
    appliesTo: ['default', 'datHere'],
    order: ['status', 'disclosure', 'steps', 'attestations', 'answer', 'sources', 'citation', 'actions'],
    disclosure: ANSWER_FIRST_V2.disclosure,
    steps: { placement: 'beside', openByDefault: true },
    rendererVersion: 'answer-view/2',
  });
  assert.deepEqual(VERSION_2_ENVELOPE_ORDER.disclosure, VERSION_2_ANSWER_FIRST.disclosure, 'the same disclosure as answer-first');
  assert.deepEqual(ENVELOPE_ORDER.disclosure, ANSWER_FIRST.disclosure, 'and at the built-ins’ version');
});

test('W4 P1 item 3: both built-ins pass the builder unchanged and name no part the renderer does not know', () => {
  for (const layout of BUILT_IN_LAYOUTS) {
    assert.deepEqual(checkLayout(structuredClone(layout), 'built-in'), layout, `${layout.name}: the builder keeps every field`);
    assert.deepEqual(unknownPartNames(layout), [], `${layout.name}: every name is known`);
  }
  assert.deepEqual(BUILT_IN_INSTANCE_LAYOUTS, { default: ANSWER_FIRST, offered: [ANSWER_FIRST, ENVELOPE_ORDER] });
});

// --- (2): the site's check is the builder's -------------------------------------------------

/** The builder, fed as the site feeds it: the payload, then fixed determinism inputs. */
function builderAccepts(payload: unknown): { ok: true } | { ok: false; message: string } {
  try {
    buildLayoutNode({
      ...(payload as object),
      packageId: 'p',
      createdAt: '2026-10-19T00:00:00.000Z',
      signingKeyId: 'k',
      signer: { bindingTier: 'pseudonymous', identifier: 'i', displayName: 'd' },
    } as Parameters<typeof buildLayoutNode>[0]);
    return { ok: true };
  } catch (err) {
    return { ok: false, message: (err as Error).message };
  }
}

/** The site's reading, given the payload as `ANSWER_LAYOUT`'s JSON. */
function siteAccepts(payload: unknown): { ok: true } | { ok: false; message: string } {
  try {
    resolveAnswerLayouts({ inline: JSON.stringify(payload) }, { warn: () => {} });
    return { ok: true };
  } catch (err) {
    assert.ok(err instanceof AnswerLayoutConfigurationError, `the reading refuses with its typed error: ${String(err)}`);
    return { ok: false, message: err.message };
  }
}

const VALID: LayoutPayload = { ...structuredClone(ENVELOPE_ORDER), name: 'fixture-valid' };
const without = (field: string) => {
  const copy = structuredClone(VALID) as unknown as Record<string, unknown>;
  delete copy[field];
  return copy;
};
const withField = (field: string, value: unknown) => ({ ...structuredClone(VALID), [field]: value });
const withDisclosure = (fields: Record<string, unknown>) => ({ ...structuredClone(VALID), disclosure: { ...VALID.disclosure, ...fields } });
const withSteps = (fields: Record<string, unknown>) => ({ ...structuredClone(VALID), steps: { ...VALID.steps, ...fields } });

/** Each breaks one rule; the pattern is the builder's words for that rule. */
const MALFORMED: Array<[string, unknown, RegExp]> = [
  ['no name', without('name'), /name is required/],
  ['a name that is not a string', withField('name', 7), /name must be a string/],
  ['no version', without('version'), /version is required/],
  ['version 0', withField('version', 0), /version must be an integer of at least 1/],
  ['version 1.5', withField('version', 1.5), /version must be an integer of at least 1/],
  ['version "1"', withField('version', '1'), /version must be an integer of at least 1/],
  ['no appliesTo', without('appliesTo'), /appliesTo is required/],
  ['an empty appliesTo', withField('appliesTo', []), /appliesTo must not be empty/],
  ['an appliesTo that is a string', withField('appliesTo', 'default'), /appliesTo must be an array of strings/],
  ['an appliesTo entry that is not a string', withField('appliesTo', ['default', 3]), /appliesTo\[1\] must be a string/],
  ['an empty order', withField('order', []), /order must not be empty/],
  ['a repeated order entry', withField('order', ['status', 'answer', 'status']), /order must not repeat an entry: "status" at 0 and 2/],
  ['an order entry that is null', withField('order', ['status', null]), /order\[1\] must be a string/],
  ['no disclosure', without('disclosure'), /disclosure is required/],
  ['a disclosure that is an array', withField('disclosure', []), /disclosure must be an object/],
  ['no disclosure label', withDisclosure({ label: undefined }), /disclosure\.label is required/],
  ['a disclosure order that is not an array', withDisclosure({ order: 'A' }), /disclosure\.order must be an array of strings/],
  ['a disclosure openByDefault that is a string', withDisclosure({ openByDefault: 'false' }), /disclosure\.openByDefault must be a boolean/],
  ['a disclosure member outside the table', withDisclosure({ collapsed: true }), /disclosure has a member outside §8\.14\.1: "collapsed"/],
  ['no steps', without('steps'), /steps is required/],
  ['a steps placement that is a number', withSteps({ placement: 1 }), /steps\.placement must be a string/],
  ['no steps openByDefault', withSteps({ openByDefault: undefined }), /steps\.openByDefault is required/],
  ['a steps member outside the table', withSteps({ collapsed: false }), /steps has a member outside §8\.14\.1: "collapsed"/],
  ['no rendererVersion', without('rendererVersion'), /rendererVersion is required/],
  ['a top-level member outside the table', withField('layoutNodeId', 'x'), /input has a member outside §8\.14\.1: "layoutNodeId"/],
  ['a payload that is null', null, /name is required/],
  ['a payload that is an array', ['answer-first'], /input has a member outside §8\.14\.1: "0"/],
];

/** Well-formed: an unknown part on the page and in the disclosure, a placement the site does not know. */
const ACCEPTED: Array<[string, unknown]> = [
  ['the fixture itself', VALID],
  ['an unknown part on the page and in the disclosure', {
    ...structuredClone(VALID),
    order: [...VALID.order, 'TIMELINE-w4p1'],
    disclosure: { ...VALID.disclosure, order: ['APPENDIX-w4p1', ...VALID.disclosure.order] },
  }],
  ['an empty disclosure order', withDisclosure({ order: [] })],
  ['a repeated disclosure entry (the builder checks repeats in order only)', withDisclosure({ order: ['A', 'A', 'B'] })],
  ['a steps placement no renderer names', withSteps({ placement: 'SIDEWAYS-w4p1' })],
];

test('W4 P1 (2) each malformed payload breaks one rule of the builder, in the builder’s own words', () => {
  for (const [name, payload, rule] of MALFORMED) {
    const builder = builderAccepts(payload);
    assert.equal(builder.ok, false, `${name}: the builder refuses it`);
    if (!builder.ok) {
      assert.match(builder.message, /^buildLayoutNode: /, `${name}: the message is the builder's`);
      assert.match(builder.message, rule, `${name}: the builder names the rule it breaks: ${builder.message}`);
    }
  }
});

test('W4 P1 (2) the same payloads, to the site’s reading and to buildLayoutNode: the same accept or refuse on each', () => {
  for (const [name, payload] of [...MALFORMED.map(([n, p]) => [n, p] as const), ...ACCEPTED]) {
    const builder = builderAccepts(payload);
    const site = siteAccepts(payload);
    assert.equal(site.ok, builder.ok, `${name}: the builder ${builder.ok ? 'accepts' : 'refuses'} it, the site ${site.ok ? 'accepts' : 'refuses'} it`);
    if (!builder.ok && !site.ok) {
      assert.equal(site.message, `ANSWER_LAYOUT: ${builder.message}`, `${name}: the site refuses with the builder's message, naming the setting`);
    }
  }
  assert.ok(ACCEPTED.every(([, p]) => builderAccepts(p).ok), 'premise: the builder accepts every well-formed payload');
});

test('W4 P1 (2) the path form reads the file and refuses with the builder’s message too', () => {
  const files: Record<string, string> = {
    '/layouts/good.json': JSON.stringify(VALID),
    '/layouts/bad.json': JSON.stringify(withField('version', 0)),
  };
  const readFile = (p: string) => {
    if (!(p in files)) throw new AnswerLayoutConfigurationError('ANSWER_LAYOUT_PATH names a file this server cannot read.');
    return files[p];
  };
  assert.equal(resolveAnswerLayouts({ path: '/layouts/good.json' }, { readFile }).default.name, 'fixture-valid');
  assert.throws(
    () => resolveAnswerLayouts({ path: '/layouts/bad.json' }, { readFile }),
    (err: Error) => err.message === 'ANSWER_LAYOUT_PATH (the file it names): buildLayoutNode: version must be an integer of at least 1',
  );
  assert.throws(() => resolveAnswerLayouts({ path: '/nowhere/w4p1-missing.json' }), /ANSWER_LAYOUT_PATH names a file this server cannot read/);
});

// --- item 3: the reading -------------------------------------------------------------------

test('W4 P1 item 3: absent means the built-in default; blank is absent', () => {
  for (const setting of [{}, { inline: '' }, { inline: '   ', path: '\n', url: ' ' }]) {
    const reading = resolveAnswerLayouts(setting);
    assert.equal(reading.default, ANSWER_FIRST);
    assert.deepEqual(reading.offered, [ANSWER_FIRST, ENVELOPE_ORDER]);
  }
});

test('W4 P1 item 3: a configured layout is the default and is offered first, beside the built-ins', () => {
  const reading = resolveAnswerLayouts({ inline: JSON.stringify(VALID) });
  assert.deepEqual(reading.default, VALID);
  assert.deepEqual(reading.offered.map(layoutId), [layoutId(VALID), 'answer-first@3', 'envelope-order@3']);
  const builtIn = resolveAnswerLayouts({ inline: JSON.stringify(ENVELOPE_ORDER) });
  assert.deepEqual(builtIn.offered.map(layoutId), ['envelope-order@3', 'answer-first@3'], 'a built-in, configured, is offered once');
  assert.deepEqual(builtIn.default, ENVELOPE_ORDER);
});

test('W4 P1 item 3, as W4 P2 reads it: the URL form is never ignored; unread, or beside a document form, it is refused', () => {
  // W4 P2 replaces W4 P1's refusal of every URL: the node is read (node-reading.test.ts).
  assert.throws(() => resolveAnswerLayouts({ url: 'https://records.example.test/api/records/x/package' }), (err: Error) =>
    err instanceof AnswerLayoutConfigurationError && /ANSWER_LAYOUT_URL is set to a URL this server has not read/.test(err.message));
  assert.throws(() => resolveAnswerLayouts({ url: 'https://x.test/p', inline: JSON.stringify(VALID) }), (err: Error) =>
    err instanceof AnswerLayoutConfigurationError && /ANSWER_LAYOUT_URL is set beside ANSWER_LAYOUT/.test(err.message));
});

test('W4 P1 item 3: both document forms set, a document that is not JSON, and a built-in’s name with other fields are refused', () => {
  assert.throws(() => resolveAnswerLayouts({ inline: JSON.stringify(VALID), path: '/x.json' }), /ANSWER_LAYOUT and ANSWER_LAYOUT_PATH are both set/);
  assert.throws(() => resolveAnswerLayouts({ inline: '{"name": "answer-first",' }), /ANSWER_LAYOUT does not contain valid JSON/);
  const twin = { ...structuredClone(ANSWER_FIRST), order: [...ANSWER_FIRST.order].reverse() };
  assert.throws(() => resolveAnswerLayouts({ inline: JSON.stringify(twin) }), new RegExp(`named answer-first v${ANSWER_FIRST.version}, a built-in's name and version, with different fields`));
});

test('W4 P1 reading 6: a configured layout naming an unknown part is accepted, and the reading says so in one server log line', () => {
  const lines: string[] = [];
  const payload = { ...structuredClone(VALID), order: [...VALID.order, 'TIMELINE-w4p1'], disclosure: { ...VALID.disclosure, order: ['APPENDIX-w4p1', ...VALID.disclosure.order] } };
  const reading = resolveAnswerLayouts({ inline: JSON.stringify(payload) }, { warn: (line) => lines.push(line) });
  assert.deepEqual(reading.unknownParts, ['TIMELINE-w4p1', 'APPENDIX-w4p1']);
  assert.deepEqual(lines, ['[answer-layout] ANSWER_LAYOUT names parts this renderer does not know, which render nothing: "TIMELINE-w4p1", "APPENDIX-w4p1".']);
  resolveAnswerLayouts({ inline: JSON.stringify(VALID) }, { warn: (line) => lines.push(line) });
  assert.equal(lines.length, 1, 'a layout whose names are all known logs nothing');
});

// --- reading 1: the name map, pinned ----------------------------------------------------------

test('W4 P1 reading 1, as UX-2 P2 (4) moves it: the name map, page parts and disclosure sections, in their default places', () => {
  assert.deepEqual(PAGE_PARTS.map((p) => [p.name, p.view]), [
    ['status', 'status-row'],
    ['answer', 'answer'],
    ['citation', 'citation'],
    ['steps', 'steps'],
    ['attestations', 'attestations'],
    ['sources', 'sources'],
    [null, 'where-it-went'],
    ['disclosure', 'disclosure'],
    ['actions', 'actions'],
  ]);
  assert.deepEqual(DISCLOSURE_SECTIONS.map((s) => [s.name, s.view]), [
    ['A', 'question'],
    ['B', 'instructions'],
    ['C', 'environment'],
    ['D', 'trace'],
    ['E', 'notebook'],
    ['F', 'answer-again'],
    ['G', 'summary'],
    ['signers', 'signers'],
    ['provenance-graph', 'provenance-graph'],
    ['additional-artifacts', 'additional-artifacts'],
    ['evaluations', 'evaluations'],
    ['verification', 'verification'],
    [null, 'surface-extras'],
  ]);
  assert.deepEqual([...PART_ORDER], ['status-row', 'answer', 'citation', 'steps', 'attestations', 'sources', 'where-it-went', 'disclosure', 'actions'], 'the view’s part order is the table’s');
});

// --- item 7: the placement rule -----------------------------------------------------------------

test('W4 P1 item 7, as UX-2 P2 (4) moves it: under answer-first v2, every part and every section sits at its default place', () => {
  assert.deepEqual(pageOrder(VERSION_2_ANSWER_FIRST), {
    order: ['status-row', 'answer', 'citation', 'steps', 'attestations', 'sources', 'where-it-went', 'disclosure', 'actions'],
    unknown: [],
  });
  assert.deepEqual(disclosureOrder(VERSION_2_ANSWER_FIRST), {
    order: [
      'question', 'instructions', 'environment', 'trace', 'notebook', 'answer-again', 'summary', 'signers',
      'provenance-graph', 'additional-artifacts', 'evaluations', 'verification', 'surface-extras',
    ],
    unknown: [],
  }, 'F and the record’s three unnamed sections at their default places');
});

test('at version 3 every page part has a name, both built-ins name each, and an unnamed map or cited-values follows the answer', () => {
  const names = REGROUPED_PAGE_PARTS.map((p) => p.name);
  for (const layout of BUILT_IN_LAYOUTS) assert.deepEqual([...layout.order].sort(), [...names].sort(), `${layout.name} names every part, once`);
  assert.deepEqual(
    pageOrder({ ...ANSWER_FIRST, order: ANSWER_FIRST.order.filter((n) => n !== 'map' && n !== 'cited-values') }).order.slice(0, 3),
    ['answer', 'map', 'cited-values'],
    'unnamed, the map and the cited values are directly after the answer, as at the versions before it',
  );
  assert.deepEqual(pageOrder(ANSWER_FIRST), {
    order: ['answer', 'map', 'sources', 'cited-values', 'where-it-went', 'status-row', 'steps', 'citation', 'attestations', 'disclosure', 'actions'],
    unknown: [],
  });
  assert.deepEqual(pageOrder(ENVELOPE_ORDER), {
    order: ['status-row', 'disclosure', 'steps', 'attestations', 'answer', 'cited-values', 'map', 'sources', 'where-it-went', 'citation', 'actions'],
    unknown: [],
  });
});

test('W4 P1 item 7: a part a layout does not name renders directly after the part before it in the default order, or first', () => {
  const table = [{ name: 'a', view: 'A' }, { name: 'b', view: 'B' }, { name: 'c', view: 'C' }, { name: null, view: 'X' }] as const;
  assert.deepEqual(placeParts(table, ['c', 'a']).order, ['C', 'X', 'A', 'B'], 'b after a; the unnameable part after c, the part before it');
  assert.deepEqual(placeParts(table, ['b']).order, ['A', 'B', 'C', 'X'], 'a first, as nothing precedes it');
  assert.deepEqual(placeParts(table, []).order, ['A', 'B', 'C', 'X'], 'nothing named: the default places');
  assert.deepEqual(placeParts(table, ['c', 'c', 'b']).order, ['A', 'C', 'X', 'B'], 'a repeated name keeps its first place');
  assert.deepEqual(placeParts(table, ['X', 'zz', 'c', 'zz']), { order: ['A', 'B', 'C', 'X'], unknown: ['X', 'zz'] }, 'an unknown name, and the unnameable part’s view name, render nothing');
  assert.deepEqual(pageOrder(VERSION_2_ENVELOPE_ORDER).order, ['status-row', 'disclosure', 'steps', 'attestations', 'answer', 'sources', 'where-it-went', 'citation', 'actions']);
});

test('W4 P1 item 7: a part appended to the table needs one row and no layout change; the built-ins stay valid', () => {
  const eighth = [...PAGE_PARTS, { name: 'routing', view: 'routing' }] as const;
  assert.equal(BUILT_IN_LAYOUTS.length, 2, 'premise: the two built-ins');
  for (const layout of BUILT_IN_LAYOUTS) {
    const placed = placeParts(eighth, layout.order);
    assert.equal(placed.order.at(-1), 'routing', `${layout.name}: the new part renders at its default place`);
    assert.equal(placed.order.length, PAGE_PARTS.length + 1, `${layout.name}: every part present`);
  }
});

// --- item 4, reading 5: the reader's choice ----------------------------------------------------

test('W4 P1 item 4: the session key sits beside the mode and comparison keys, and is its own', () => {
  assert.equal(LAYOUT_STORAGE_KEY, 'civicaitools.answerLayout');
  assert.equal(new Set([MODE_STORAGE_KEY, COMPARISON_STORAGE_KEY, LAYOUT_STORAGE_KEY]).size, 3);
});

test('W4 P1 item 4: a stored choice counts only when the instance offers it; otherwise the instance’s default', () => {
  const offered = BUILT_IN_INSTANCE_LAYOUTS.offered;
  assert.equal(parseStoredLayoutChoice(layoutId(ENVELOPE_ORDER), offered), layoutId(ENVELOPE_ORDER));
  // UX-2 P2 (13, Q3): another version of an offered name is a choice now; it is read in the test below.
  for (const raw of [null, '', 'envelope-order', 'fixture-valid@1']) {
    assert.equal(parseStoredLayoutChoice(raw, offered), null, `${JSON.stringify(raw)} is no choice`);
  }
  assert.equal(selectLayout(BUILT_IN_INSTANCE_LAYOUTS, null), ANSWER_FIRST, 'no choice: the default');
  assert.equal(selectLayout(BUILT_IN_INSTANCE_LAYOUTS, 'envelope-order@1'), ENVELOPE_ORDER, 'the choice');
  assert.equal(selectLayout(BUILT_IN_INSTANCE_LAYOUTS, 'gone@1'), ANSWER_FIRST, 'a choice the instance no longer offers: the default');
  const configured = { default: VALID, offered: [VALID, ANSWER_FIRST, ENVELOPE_ORDER] };
  assert.equal(selectLayout(configured, null), VALID, 'the instance’s default is its own');
});

// --- UX-2 P2 (13, Q3, relay 25): a stored choice resolves by the layout's name -----------------
//
// A reader's stored choice names `name@version`. When the instance offers the
// same name at another version (the v2 bump), the choice resolves to the version
// offered now, so a reader who chose the envelope order keeps it. The offered set
// below holds `envelope-order` at a version the stored choice does not name,
// whatever the built-ins' version is, so the first assertion reads the rule and
// not an exact match.

test('UX-2 P2 (13) a stored choice resolves by name to the version the instance offers now; an unoffered name is still no choice', () => {
  const later = { ...ENVELOPE_ORDER, version: ENVELOPE_ORDER.version + 1 };
  const layouts = { default: ANSWER_FIRST, offered: [ANSWER_FIRST, later] };
  const stale = `envelope-order@${ENVELOPE_ORDER.version}`;
  assert.equal(parseStoredLayoutChoice(stale, layouts.offered), layoutId(later), `${stale} resolves to the offered ${layoutId(later)}`);
  assert.equal(selectLayout(layouts, stale), later, 'and the view renders under it');
  assert.equal(parseStoredLayoutChoice(layoutId(later), layouts.offered), layoutId(later), 'an exact offered name@version still resolves');
  assert.equal(selectLayout(layouts, layoutId(later)), later);
  // The decoy: a name the instance does not offer, at any version, is no choice.
  for (const raw of ['fixture-unoffered@1', 'fixture-unoffered@2', 'envelope-order', 'envelope-order@', '@1']) {
    assert.equal(parseStoredLayoutChoice(raw, layouts.offered), null, `${JSON.stringify(raw)} is no choice`);
    assert.equal(selectLayout(layouts, raw), ANSWER_FIRST, `${JSON.stringify(raw)}: the default`);
  }
});

// --- UX-2 P2 (4): the v1 layout still renders, its unknown name logged -------------------------

test('UX-2 P2 (4) the v1 layout (the spec example, the committed node’s fields) places attestations after the steps, and the reading logs its disclosure name', () => {
  const v1 = structuredClone(SPEC_8_14_1_EXAMPLE);
  const page = pageOrder(v1);
  const placed: string[] = page.order;
  assert.equal(placed.indexOf('attestations'), placed.indexOf('steps') + 1, `attestations directly after the steps: ${placed.join(', ')}`);
  assert.ok(placed.indexOf('attestations') < placed.indexOf('sources'), 'and before the sources line');
  assert.equal(disclosureOrder(v1).order.includes('attestations' as never), false, 'not in the disclosure');
  assert.deepEqual(disclosureOrder(v1).unknown, ['attestations'], 'the disclosure name the renderer no longer knows');
  const lines: string[] = [];
  const reading = resolveAnswerLayouts({ inline: JSON.stringify(v1) }, { warn: (line) => lines.push(line), committed: [] });
  assert.deepEqual(reading.unknownParts, ['attestations']);
  assert.deepEqual(lines, ['[answer-layout] ANSWER_LAYOUT names a part this renderer does not know, which render nothing: "attestations".']);
});

test('UX-2 P2 (4) a regression guard (§9 item 5): the default read, with the committed nodes held, does not throw', () => {
  assert.doesNotThrow(() => resolveAnswerLayouts({}));
  assert.doesNotThrow(() => withLayoutEnv({}, instanceAnswerLayouts));
});

test('W4 P1 (5) the foot line, word for word', () => {
  assert.equal(layoutLine(VERSION_2_ANSWER_FIRST), 'Shown under layout answer-first v2');
  assert.equal(layoutLine(VERSION_2_ENVELOPE_ORDER), 'Shown under layout envelope-order v2');
  assert.equal(layoutLine(ANSWER_FIRST), 'Shown under layout Answer first (answer-first v3)');
  assert.equal(layoutLine(ENVELOPE_ORDER), 'Shown under layout Record order (envelope-order v3)');
});

// --- fix 1 (F1, F5): the environment binding ------------------------------------------------
//
// `instanceAnswerLayouts()` is what the root layout calls for every page. It is
// driven here against the process environment, set and restored per case.

function withLayoutEnv<T>(values: Record<string, string | undefined>, fn: () => T): T {
  const names = ['ANSWER_LAYOUT', 'ANSWER_LAYOUT_PATH', 'ANSWER_LAYOUT_URL'];
  const saved = names.map((n) => [n, process.env[n]] as const);
  for (const n of names) {
    if (values[n] === undefined) delete process.env[n];
    else process.env[n] = values[n];
  }
  try {
    return fn();
  } finally {
    for (const [n, v] of saved) {
      if (v === undefined) delete process.env[n];
      else process.env[n] = v;
    }
  }
}

test('W4 P1 fix 1 (F1) the instance’s layouts come from the three settings: none, inline, and the URL form', () => {
  assert.deepEqual(withLayoutEnv({}, instanceAnswerLayouts), BUILT_IN_INSTANCE_LAYOUTS, 'none: the built-ins');
  const custom = withLayoutEnv({ ANSWER_LAYOUT: JSON.stringify(VALID) }, instanceAnswerLayouts);
  assert.deepEqual(custom.default, VALID, 'inline: the configured layout is the default');
  assert.deepEqual(custom.offered.map(layoutId), [layoutId(VALID), 'answer-first@3', 'envelope-order@3']);
  assert.throws(() => withLayoutEnv({ ANSWER_LAYOUT_URL: 'https://x.test/p' }, instanceAnswerLayouts), /ANSWER_LAYOUT_URL is set/);
  assert.deepEqual(withLayoutEnv({}, instanceAnswerLayouts), BUILT_IN_INSTANCE_LAYOUTS, 'unset again: the built-ins, not a kept value');
});

test('W4 P1 fix 1 (F5) a malformed setting refuses every read with the builder’s message, never the built-ins', () => {
  for (let i = 0; i < 2; i++) {
    assert.throws(
      () => withLayoutEnv({ ANSWER_LAYOUT: JSON.stringify(withField('version', 0)) }, instanceAnswerLayouts),
      (err: Error) => err instanceof AnswerLayoutConfigurationError && err.message === 'ANSWER_LAYOUT: buildLayoutNode: version must be an integer of at least 1',
      `read ${i + 1}`,
    );
  }
});

// --- npstorey/civic-ai-tools#399: the built-ins at version 3 -----------------------------------------------------------------

test('(g) both built-ins are version 3 of `answer-view/3`, field by field, and pass the builder', () => {
  const disclosure = { ...ANSWER_FIRST_V2.disclosure };
  assert.deepEqual(ANSWER_FIRST, {
    name: 'answer-first',
    version: 3,
    appliesTo: ['default', 'datHere'],
    order: ['answer', 'map', 'sources', 'cited-values', 'where-it-went', 'status', 'steps', 'citation', 'attestations', 'disclosure', 'actions'],
    disclosure,
    steps: { placement: 'below', openByDefault: false },
    rendererVersion: 'answer-view/3',
  });
  assert.deepEqual(ENVELOPE_ORDER, {
    name: 'envelope-order',
    version: 3,
    appliesTo: ['default', 'datHere'],
    order: ['status', 'disclosure', 'steps', 'attestations', 'answer', 'cited-values', 'map', 'sources', 'where-it-went', 'citation', 'actions'],
    disclosure,
    steps: { placement: 'below', openByDefault: true },
    rendererVersion: 'answer-view/3',
  });
  for (const layout of BUILT_IN_LAYOUTS) {
    assert.deepEqual(checkLayout(structuredClone(layout), 'built-in'), layout, `${layout.name}: the builder keeps every field`);
    assert.deepEqual(unknownPartNames(layout), [], `${layout.name}: every name is known`);
  }
});

test('(g) no two held layouts share a name and version with other fields', () => {
  const held: LayoutPayload[] = [...BUILT_IN_LAYOUTS, ...committedLayoutNodes().map((n) => n.layout)];
  const byId = new Map<string, LayoutPayload>();
  for (const layout of held) {
    const twin = byId.get(layoutId(layout));
    if (twin !== undefined) assert.deepEqual({ ...layout }, { ...twin }, `two held layouts are named ${layoutId(layout)}`);
    byId.set(layoutId(layout), layout);
  }
  assert.deepEqual([...byId.keys()].filter((id) => id.startsWith('answer-first@')).sort(), ['answer-first@1', 'answer-first@2', 'answer-first@3'], 'the two published versions stay held beside the built-in');
});

test('the version 2 fixture is the published version 2 node, field for field', () => {
  const node = committedLayoutNodes().find((n) => n.nodeId === 'c1ed395142ed4c8be33f39608d2c89ca42c95f7f57db676727892ea5bf06c4b2');
  assert.ok(node, 'the site holds the node');
  assert.deepEqual({ ...node!.layout }, VERSION_2_ANSWER_FIRST);
  assert.equal(VERSION_2_ENVELOPE_ORDER.rendererVersion, 'answer-view/2');
});
