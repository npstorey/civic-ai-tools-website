// Tests for the model catalog and its resolver (civic-ai-tools-website#30 P2).
//
// ENVIRONMENT OF VERIFICATION. Every claim below is checked in-process under
// Node on macOS, against `process.env` and a real temp file — never against a
// live model endpoint. No test here makes an upstream call, which is itself
// half the point: the refusals this phase adds all fire BEFORE one. Test names
// carry their scope so a later reader cannot mistake the scope for more than it
// is:
//   CATALOG:  pure schema/projection facts, no environment read at all.
//   INSTANCE: resolved through `process.env` (and, for the file form, a real
//             file on disk) with the module's memo reset between cases.
//
// Run with: npm test

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BUILT_IN_CATALOG,
  catalogDefaultEntry,
  catalogEvaluatorOrder,
  declaredModelIdentity,
  modelIdentity,
  modelRequestSettings,
  selectableModels,
  validateCatalog,
  type CatalogEntry,
} from './model-catalog.ts';
import {
  getDefaultModel,
  getModelCatalog,
  getOfferedModels,
  getSummarizerModel,
  modelIdentityForDeclared,
  modelIdentityForValue,
  resolveEvaluatorModel,
  resolveModel,
  ModelNotOfferedError,
  _resetModelCatalogForTests,
} from './model-resolver.ts';
import {
  ModelConfigurationError,
  getMissingModelCredentialError,
  createModelClient,
  _resetDefaultModelClientForTests,
} from './model-client.ts';
import { estimateCostUsd } from './models.ts';

/**
 * The exact `/api/models` body the reference instance serves: the roster ruled
 * on 2026-11-15 (civic-ai-tools-website#740, rulings R1-R5), four selectable
 * models in selector order. The October 2026 roster's three
 * (civic-ai-tools-website#573) come first, Haiku 5.5's description no longer
 * claiming the lowest cost (R2), and MiMo-V2.6-Flash follows them. Not a
 * snapshot to be regenerated — a frozen literal. Until the October ruling it
 * was the body this repo served at `b95c768`, which the catalog migration
 * (website#30) had to reproduce exactly; each roster change is the deliberate
 * act that moved it. If a change makes this fail, the change altered what the
 * selector offers, which is a roster decision and not a refactor.
 */
const FROZEN_MODELS_BODY =
  '{"models":[{"id":"anthropic/claude-haiku-5.5","name":"Claude Haiku 5.5","tag":"recommended","provider":"Anthropic","supports_tools":true,"description":"Accurate and fast, at low cost"},{"id":"anthropic/claude-sonnet-5.5","name":"Claude Sonnet 5.5","tag":"balanced","provider":"Anthropic","supports_tools":true,"description":"Stronger analysis at moderate cost"},{"id":"anthropic/claude-opus-5.5","name":"Claude Opus 5.5","tag":"premium","provider":"Anthropic","supports_tools":true,"description":"Highest quality analysis"},{"id":"xiaomi/mimo-v2.6-flash","name":"MiMo-V2.6-Flash","tag":"open-weight","provider":"Xiaomi","supports_tools":true,"description":"Open model weights, at the lowest cost"}]}';

/** Every variable these tests touch, cleared before and after each one. */
const ENV_KEYS = [
  'MODEL_CATALOG',
  'MODEL_CATALOG_PATH',
  'MODEL_API_BASE_URL',
  'MODEL_API_KIND',
  'MODEL_API_VERSION',
  'MODEL_API_AUTH',
  'MODEL_API_KEY',
  'OPENROUTER_API_KEY',
];

const saved: Record<string, string | undefined> = {};
let tmp: string | null = null;

beforeEach(() => {
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  _resetModelCatalogForTests();
  _resetDefaultModelClientForTests();
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  _resetModelCatalogForTests();
  _resetDefaultModelClientForTests();
  if (tmp) {
    rmSync(tmp, { recursive: true, force: true });
    tmp = null;
  }
});

/** A minimal well-formed catalog, as an operator would write it. */
function sampleCatalog(overrides: Partial<CatalogEntry>[] = []): unknown[] {
  const base: unknown[] = [
    {
      id: 'fast',
      name: 'Fast Model',
      provider: 'Example Provider',
      supports_tools: true,
      endpointModel: 'example-fast-deployment',
      model: 'vendor/model-fast-1',
      default: true,
      evaluator: 2,
    },
    {
      id: 'careful',
      name: 'Careful Model',
      provider: 'Example Provider',
      supports_tools: true,
      endpointModel: 'example-careful-deployment',
      model: 'vendor/model-careful-1',
      evaluator: 1,
    },
  ];
  return overrides.length === 0 ? base : overrides;
}

function refusalFrom(fn: () => unknown): ModelConfigurationError {
  try {
    fn();
  } catch (error) {
    assert.ok(
      error instanceof ModelConfigurationError,
      `expected a typed ModelConfigurationError, got ${String(error)}`,
    );
    return error as ModelConfigurationError;
  }
  assert.fail('expected a refusal, got a value');
}

// --- Criterion 1: the reference instance sees zero change -------------------

test('INSTANCE: with no catalog and the default endpoint, /api/models is the roster ruled 2026-11-15, byte for byte', () => {
  assert.equal(JSON.stringify({ models: getOfferedModels() }), FROZEN_MODELS_BODY);
});

test('CATALOG: the projection omits absent optionals rather than emitting them', () => {
  const served = selectableModels([
    {
      id: 'bare',
      name: 'Bare',
      provider: 'Example Provider',
      supports_tools: false,
      endpointModel: 'bare',
    },
  ]);
  assert.deepEqual(Object.keys(served[0]), ['id', 'name', 'provider', 'supports_tools']);
});

test('CATALOG: `endpointModel` and `model` are never served — a deployment alias is internal', () => {
  for (const served of selectableModels(BUILT_IN_CATALOG)) {
    assert.ok(!('endpointModel' in served), 'endpointModel leaked into /api/models');
    assert.ok(!('model' in served), 'model leaked into /api/models');
    assert.ok(!('pricing' in served), 'pricing leaked into /api/models');
    assert.ok(!('evaluator' in served), 'evaluator leaked into /api/models');
    assert.ok(!('default' in served), 'default leaked into /api/models');
    assert.ok(!('selectable' in served), 'selectable leaked into /api/models');
    assert.ok(!('providerRouting' in served), 'providerRouting leaked into /api/models');
  }
});

test('CATALOG: the built-in default is the first model the selector offers, and every entry is served', () => {
  // Until the October 2026 ruling the default (Sonnet 4.6) was resolvable but
  // never served. Now every built-in entry is selectable, and the default is
  // the one a visitor starts on.
  const served = selectableModels(BUILT_IN_CATALOG).map((m) => m.id);
  const defaultId = catalogDefaultEntry(BUILT_IN_CATALOG).id;
  assert.equal(defaultId, 'anthropic/claude-haiku-5.5');
  assert.equal(served[0], defaultId, 'the default is first in the selector');
  assert.deepEqual(served, BUILT_IN_CATALOG.map((e) => e.id), 'nothing in the built-in catalog is held back');
});

test('CATALOG: MiMo-V2.6-Flash is the entry the 2026-11-15 rulings describe (#740 R1-R5)', () => {
  const entry = BUILT_IN_CATALOG.find((e) => e.id === 'xiaomi/mimo-v2.6-flash');
  assert.ok(entry, 'the built-in catalog carries xiaomi/mimo-v2.6-flash');
  // R2: the tag and the description. `provider` names the model's maker, as
  // every entry has (Anthropic; OpenAI and Google before #573).
  assert.equal(entry.name, 'MiMo-V2.6-Flash');
  assert.equal(entry.tag, 'open-weight');
  assert.equal(entry.description, 'Open model weights, at the lowest cost');
  assert.equal(entry.provider, 'Xiaomi');
  assert.equal(entry.supports_tools, true);
  assert.equal(entry.endpointModel, 'xiaomi/mimo-v2.6-flash');
  assert.equal('model' in entry, false, 'the slug called is the slug recorded');
  // What the November 2026 run sent it (scripts/eval-models.mjs, its MiMo
  // row): the limit under max_tokens, and no reasoning setting.
  assert.equal(entry.tokenLimitParameter, 'max_tokens');
  assert.equal('reasoningEffort' in entry, false, 'MiMo-V2.6-Flash is sent no reasoning setting');
  // R3 with OA-863 = B, byte for byte: the run's object, then the restriction
  // to the three providers that served the run's MiMo-V2.6-Flash requests,
  // by base slug.
  assert.equal(
    JSON.stringify(entry.providerRouting),
    '{"max_price":{"prompt":0.15,"completion":0.6},"require_parameters":true,"data_collection":"deny","only":["cohere","gmicloud","xiaomi"]}',
  );
  // R5: OpenRouter's listed price on P3's day, USD per million tokens.
  assert.deepEqual(entry.pricing, { input: 0.14, output: 0.28 });
  // R4: no role, and nothing held back from the selector.
  for (const field of ['default', 'evaluator', 'summarizer', 'selectable'] as const) {
    assert.equal(field in entry, false, `MiMo-V2.6-Flash carries "${field}"`);
  }
});

test("CATALOG: Haiku 5.5's description no longer claims the lowest cost (#740 R2)", () => {
  const haiku = BUILT_IN_CATALOG.find((e) => e.id === 'anthropic/claude-haiku-5.5');
  assert.equal(haiku?.description, 'Accurate and fast, at low cost');
  assert.deepEqual(
    BUILT_IN_CATALOG.filter((e) => e.description?.includes('at the lowest cost')).map((e) => e.id),
    ['xiaomi/mimo-v2.6-flash'],
  );
});

test('INSTANCE: the notebook default resolves by id', () => {
  const entry = resolveModel('anthropic/claude-haiku-5.5');
  assert.equal(entry.id, 'anthropic/claude-haiku-5.5');
  assert.equal(getDefaultModel().id, 'anthropic/claude-haiku-5.5');
});

test('CATALOG: the built-in evaluator order is the October 2026 ruling', () => {
  const order = catalogEvaluatorOrder(BUILT_IN_CATALOG).map((e) => e.id);
  assert.deepEqual(order, ['anthropic/claude-sonnet-5.5', 'anthropic/claude-opus-5.5']);
});

test('INSTANCE: evaluator independence: no analysis is judged by the model that ran it', () => {
  // The gate takes the first evaluator that did not run the analysis.
  assert.equal(resolveEvaluatorModel('anthropic/claude-haiku-5.5')?.id, 'anthropic/claude-sonnet-5.5');
  assert.equal(resolveEvaluatorModel('anthropic/claude-sonnet-5.5')?.id, 'anthropic/claude-opus-5.5');
  assert.equal(resolveEvaluatorModel('anthropic/claude-opus-5.5')?.id, 'anthropic/claude-sonnet-5.5');
});

test('CATALOG: an omitted `model` under the default dialect declares the endpoint string', () => {
  // Which is what makes the built-in list safe there: the slug called is the
  // slug recorded.
  //
  // WHAT THIS TEST MEANT IN P2, AND WHAT IT MEANS NOW (website#30 P3). P2 wrote
  // the third assertion as a LICENCE: its call sites kept sending `entry.id` on
  // the wire rather than `entry.endpointModel`, and this test was the standing
  // proof that doing so was harmless, because under the built-in catalog the
  // two are the same string. Its comment said that if the assertion ever
  // failed, the split was overdue rather than the test wrong.
  //
  // The split has now happened, so the licence is spent and this test's job
  // changes rather than ending. The same three assertions now pin something
  // else: that the built-in catalog is the case where the split is a NO-OP, and
  // therefore that the reference instance's canonical JSON does not move. If
  // one of them fails now, the built-in list has started asserting a model
  // identity distinct from the slug it calls — a deliberate act, and one that
  // changes what every new reference-instance record says.
  for (const entry of BUILT_IN_CATALOG) {
    assert.equal(entry.model, undefined);
    assert.equal(declaredModelIdentity(entry), entry.id);
    assert.equal(entry.endpointModel, entry.id);
    // The pair every call site now carries. Both halves equal here — which is
    // exactly why the split moved nothing on the reference instance. Since the
    // October 2026 roster every built-in entry also sets a reasoning effort,
    // which rides beside the pair (#548).
    const { requestSettings, ...pair } = modelIdentity(entry);
    assert.deepEqual(pair, { endpointModel: entry.id, declared: entry.id });
    assert.deepEqual(requestSettings, modelRequestSettings(entry));
  }
});

test('CATALOG: the identity pair separates the two audiences when an entry declares one', () => {
  const azure: CatalogEntry = {
    id: 'fast',
    name: 'Fast',
    provider: 'Example Vendor',
    supports_tools: true,
    endpointModel: 'example-deployment-alias',
    model: 'vendor/model-1',
  };
  assert.deepEqual(modelIdentity(azure), {
    endpointModel: 'example-deployment-alias',
    declared: 'vendor/model-1',
  });
});

// --- Criterion 2: both delivery forms, one schema, both together refuse -----

test('INSTANCE: MODEL_CATALOG alone loads the declared catalog', () => {
  process.env.MODEL_CATALOG = JSON.stringify(sampleCatalog());
  const catalog = getModelCatalog();
  assert.deepEqual(catalog.map((e) => e.id), ['fast', 'careful']);
  assert.equal(getDefaultModel().id, 'fast');
  assert.equal(resolveModel('careful').endpointModel, 'example-careful-deployment');
});

test('INSTANCE: MODEL_CATALOG_PATH alone loads the same catalog from a real file', () => {
  tmp = mkdtempSync(join(tmpdir(), 'model-catalog-'));
  const file = join(tmp, 'catalog.json');
  writeFileSync(file, JSON.stringify(sampleCatalog()), 'utf8');

  process.env.MODEL_CATALOG = JSON.stringify(sampleCatalog());
  const viaEnv = getModelCatalog();

  delete process.env.MODEL_CATALOG;
  process.env.MODEL_CATALOG_PATH = file;
  _resetModelCatalogForTests();
  const viaFile = getModelCatalog();

  assert.deepEqual(viaFile, viaEnv, 'one schema — the two delivery forms differ only in transport');
});

test('INSTANCE: both delivery variables set is a refusal naming both', () => {
  tmp = mkdtempSync(join(tmpdir(), 'model-catalog-'));
  const file = join(tmp, 'catalog.json');
  writeFileSync(file, JSON.stringify(sampleCatalog()), 'utf8');
  process.env.MODEL_CATALOG = JSON.stringify(sampleCatalog());
  process.env.MODEL_CATALOG_PATH = file;

  const err = refusalFrom(getModelCatalog);
  assert.match(err.message, /MODEL_CATALOG\b/);
  assert.match(err.message, /MODEL_CATALOG_PATH/);
  assert.match(err.message, /refused|Unset one/i);
});

test('INSTANCE: a MODEL_CATALOG_PATH that cannot be read is a refusal naming the variable', () => {
  process.env.MODEL_CATALOG_PATH = join(tmpdir(), 'no-such-model-catalog-file.json');
  const err = refusalFrom(getModelCatalog);
  assert.match(err.message, /MODEL_CATALOG_PATH/);
});

test('INSTANCE: a catalog that is not JSON is a refusal naming where it came from', () => {
  process.env.MODEL_CATALOG = 'not json at all';
  const err = refusalFrom(getModelCatalog);
  assert.match(err.message, /MODEL_CATALOG/);
  assert.match(err.message, /valid JSON/i);
});

// --- Criterion 3: the built-in retention rule, both directions --------------

test('INSTANCE: the default base URL with no catalog keeps the built-in list', () => {
  assert.deepEqual(getModelCatalog(), BUILT_IN_CATALOG);
});

test('INSTANCE: the default base URL set EXPLICITLY still keeps the built-in list', () => {
  // D2 is written against the RESOLVED base URL, not against "the variable is
  // unset" — an operator who pins the default endpoint by hand has the same
  // endpoint and the same guarantee.
  process.env.MODEL_API_BASE_URL = 'https://openrouter.ai/api/v1';
  assert.deepEqual(getModelCatalog(), BUILT_IN_CATALOG);
});

test('INSTANCE: any other base URL with no catalog is a refusal naming MODEL_CATALOG', () => {
  process.env.MODEL_API_BASE_URL = 'https://example-gateway.example.net/v1';
  const err = refusalFrom(getModelCatalog);
  assert.match(err.message, /MODEL_CATALOG/);
  assert.match(err.message, /MODEL_CATALOG_PATH/, 'the file form is offered as the alternative');
});

test('INSTANCE: the azure dialect with no catalog is a refusal even before a base URL is set', () => {
  // The built-in list names public slugs in another dialect; it can never be
  // the right answer under azure-openai, whatever the URL resolves to.
  process.env.MODEL_API_KIND = 'azure-openai';
  const err = refusalFrom(getModelCatalog);
  assert.match(err.message, /MODEL_CATALOG/);
});

test('INSTANCE: a declared catalog is used under a non-default endpoint', () => {
  process.env.MODEL_API_BASE_URL = 'https://example-gateway.example.net/v1';
  process.env.MODEL_CATALOG = JSON.stringify(sampleCatalog());
  assert.deepEqual(getModelCatalog().map((e) => e.id), ['fast', 'careful']);
});

// --- Criterion 4: every refusal is typed and names what to fix --------------

test('INSTANCE: an unknown model id is a typed not-offered error, raised before any upstream call', () => {
  let thrown: unknown;
  try {
    resolveModel('vendor/model-nobody-offers');
  } catch (error) {
    thrown = error;
  }
  assert.ok(thrown instanceof ModelNotOfferedError, 'a caller error, not a configuration error');
  const err = thrown as ModelNotOfferedError;
  assert.equal(err.code, 'model_not_offered');
  assert.equal(err.modelId, 'vendor/model-nobody-offers');
  assert.match(err.message, /not offered by this instance/);
  assert.match(err.message, /anthropic\/claude-haiku-5\.5/, 'the message lists what IS offered');
  assert.ok(
    !(err instanceof ModelConfigurationError),
    'a bad request must not be reported as a broken instance',
  );
});

test('CATALOG: an invalid entry names the entry and the field', () => {
  const result = validateCatalog(
    [{ id: 'fast', name: 'Fast', provider: 'Example Provider', supports_tools: true }],
    { source: 'MODEL_CATALOG', kind: 'openai-compatible' },
  );
  assert.equal(result.ok, false);
  assert.match((result as { message: string }).message, /entry "fast"/);
  assert.match((result as { message: string }).message, /"endpointModel"/);
});

test('CATALOG: an entry with no usable id is named by position', () => {
  const result = validateCatalog([{ name: 'Nameless' }], {
    source: 'MODEL_CATALOG',
    kind: 'openai-compatible',
  });
  assert.equal(result.ok, false);
  assert.match((result as { message: string }).message, /entry #1/);
  assert.match((result as { message: string }).message, /"id"/);
});

test('CATALOG: duplicate ids are refused rather than resolved by position', () => {
  const dup = [
    { id: 'same', name: 'A', provider: 'P', supports_tools: true, endpointModel: 'a', default: true, evaluator: 1 },
    { id: 'same', name: 'B', provider: 'P', supports_tools: true, endpointModel: 'b' },
  ];
  const result = validateCatalog(dup, { source: 'MODEL_CATALOG', kind: 'openai-compatible' });
  assert.equal(result.ok, false);
  assert.match((result as { message: string }).message, /"same"/);
  assert.match((result as { message: string }).message, /more than one entry/);
});

test('CATALOG: zero default entries is a refusal', () => {
  const none = [
    { id: 'a', name: 'A', provider: 'P', supports_tools: true, endpointModel: 'a', evaluator: 1 },
  ];
  const result = validateCatalog(none, { source: 'MODEL_CATALOG', kind: 'openai-compatible' });
  assert.equal(result.ok, false);
  assert.match((result as { message: string }).message, /no default model/);
});

test('CATALOG: more than one default entry is a refusal naming both', () => {
  const two = [
    { id: 'a', name: 'A', provider: 'P', supports_tools: true, endpointModel: 'a', default: true, evaluator: 1 },
    { id: 'b', name: 'B', provider: 'P', supports_tools: true, endpointModel: 'b', default: true },
  ];
  const result = validateCatalog(two, { source: 'MODEL_CATALOG', kind: 'openai-compatible' });
  assert.equal(result.ok, false);
  assert.match((result as { message: string }).message, /"a"/);
  assert.match((result as { message: string }).message, /"b"/);
});

test('CATALOG: an evaluator preference that resolves to nothing is a refusal', () => {
  const none = [
    { id: 'a', name: 'A', provider: 'P', supports_tools: true, endpointModel: 'a', default: true },
  ];
  const result = validateCatalog(none, { source: 'MODEL_CATALOG', kind: 'openai-compatible' });
  assert.equal(result.ok, false);
  assert.match((result as { message: string }).message, /no evaluator/);
});

test('CATALOG: two entries claiming the same evaluator rank are refused', () => {
  const tie = [
    { id: 'a', name: 'A', provider: 'P', supports_tools: true, endpointModel: 'a', default: true, evaluator: 1 },
    { id: 'b', name: 'B', provider: 'P', supports_tools: true, endpointModel: 'b', evaluator: 1 },
  ];
  const result = validateCatalog(tie, { source: 'MODEL_CATALOG', kind: 'openai-compatible' });
  assert.equal(result.ok, false);
  assert.match((result as { message: string }).message, /rank 1/);
});

test('CATALOG: under azure-openai an entry without `model` is refused, naming entry and field', () => {
  const noIdentity = [
    {
      id: 'fast',
      name: 'Fast',
      provider: 'Example Provider',
      supports_tools: true,
      endpointModel: 'example-fast-deployment',
      default: true,
      evaluator: 1,
    },
  ];
  const result = validateCatalog(noIdentity, { source: 'MODEL_CATALOG', kind: 'azure-openai' });
  assert.equal(result.ok, false);
  const message = (result as { message: string }).message;
  assert.match(message, /entry "fast"/);
  assert.match(message, /"model"/);
  assert.match(message, /azure-openai/);
  assert.match(message, /deployment name/, 'the message says WHY, not just what');
});

test('CATALOG: the same entry is accepted under openai-compatible, where omission is true', () => {
  const noIdentity = [
    {
      id: 'fast',
      name: 'Fast',
      provider: 'Example Provider',
      supports_tools: true,
      endpointModel: 'vendor/model-fast-1',
      default: true,
      evaluator: 1,
    },
  ];
  const result = validateCatalog(noIdentity, {
    source: 'MODEL_CATALOG',
    kind: 'openai-compatible',
  });
  assert.equal(result.ok, true);
  assert.equal(
    declaredModelIdentity((result as { catalog: CatalogEntry[] }).catalog[0]),
    'vendor/model-fast-1',
  );
});

test('INSTANCE: the azure rule fires through the resolver, not only the validator', () => {
  process.env.MODEL_API_KIND = 'azure-openai';
  process.env.MODEL_API_BASE_URL = 'https://example-resource.example.net';
  process.env.MODEL_API_VERSION = '2026-01-01';
  process.env.MODEL_CATALOG = JSON.stringify([
    {
      id: 'fast',
      name: 'Fast',
      provider: 'Example Provider',
      supports_tools: true,
      endpointModel: 'example-fast-deployment',
      default: true,
      evaluator: 1,
    },
  ]);
  const err = refusalFrom(getModelCatalog);
  assert.match(err.message, /entry "fast"/);
  assert.match(err.message, /"model"/);
});

test('CATALOG: an unknown field is refused rather than ignored, so a typo cannot do nothing', () => {
  const typo = [
    {
      id: 'a',
      name: 'A',
      provider: 'P',
      supports_tools: true,
      endpointModel: 'a',
      default: true,
      evaluator: 1,
      endpointmodel: 'a',
    },
  ];
  const result = validateCatalog(typo, { source: 'MODEL_CATALOG', kind: 'openai-compatible' });
  assert.equal(result.ok, false);
  assert.match((result as { message: string }).message, /"endpointmodel"/);
});

test('CATALOG: a document that is not an array, and an empty array, are both refused', () => {
  for (const document of [{ models: [] }, 'a string', 42, null]) {
    const result = validateCatalog(document, {
      source: 'MODEL_CATALOG',
      kind: 'openai-compatible',
    });
    assert.equal(result.ok, false, `expected a refusal for ${JSON.stringify(document)}`);
    assert.match((result as { message: string }).message, /JSON array/);
  }
  const empty = validateCatalog([], { source: 'MODEL_CATALOG', kind: 'openai-compatible' });
  assert.equal(empty.ok, false);
  assert.match((empty as { message: string }).message, /empty array/);
});

// --- The two retired fields (#771, #315; the owner's ruling of 2026-12-27) ---
//
// `pricing` and `maxTokenBudget` were accepted, checked and read by nothing. They are retired: a catalog that still
// holds either one loads, whatever its value, without it. ABLE TO FAIL: the values below include every shape the
// former checks refused, and the entry is compared whole with the same entry that never held the field, so a value
// that is let through, or a field that is kept, is a different object.

const RETIRED_FIELD_VALUES: Record<string, unknown[]> = {
  pricing: [{ input: 2.5, output: 10 }, { input: 1 }, { input: -1, output: 'x' }, 'free', 0, null, [], false],
  maxTokenBudget: [50000, 0, -1, 1.5, '50000', null, {}, [], true],
};

test('CATALOG: a catalog that still holds a retired field loads, whatever its value, and the field is dropped', () => {
  for (const [field, values] of Object.entries(RETIRED_FIELD_VALUES)) {
    for (const value of values) {
      const [first, second] = sampleCatalog() as Record<string, unknown>[];
      const result = validateCatalog([{ ...first, [field]: value }, second], { source: 'MODEL_CATALOG', kind: 'openai-compatible' });
      assert.ok(result.ok, `${field}: ${JSON.stringify(value)} was refused: ${result.ok ? '' : result.message}`);
      assert.deepEqual(result.catalog, sampleCatalog(), `${field}: ${JSON.stringify(value)} was kept`);
    }
  }
});

test('CATALOG: a misspelled field is still refused, a retired name included, and the refusal offers neither retired field', () => {
  for (const typo of ['Pricing', 'price', 'maxTokenBudgets', 'maxTokensBudget']) {
    const [first, second] = sampleCatalog() as Record<string, unknown>[];
    const result = validateCatalog([{ ...first, [typo]: 1 }, second], { source: 'MODEL_CATALOG', kind: 'openai-compatible' });
    assert.ok(!result.ok, `"${typo}" was accepted`);
    assert.ok(result.message.includes(`"${typo}"`), 'the refusal names the field');
    const accepted = /Accepted fields are: ([^.]*)\./.exec(result.message)?.[1].split(', ') ?? [];
    assert.ok(accepted.includes('endpointModel'), 'premise: the refusal lists the accepted fields');
    assert.ok(!accepted.includes('pricing') && !accepted.includes('maxTokenBudget'), `a retired field is offered: ${accepted.join(', ')}`);
  }
});

/** What the server writes with `console.warn` while `fn` runs. */
function warningsFrom(fn: () => void): string[] {
  const lines: string[] = [];
  const before = console.warn;
  console.warn = (...args: unknown[]) => { lines.push(args.map(String).join(' ')); };
  try {
    fn();
  } finally {
    console.warn = before;
  }
  return lines;
}

test('INSTANCE: neither retired field is served, and the server says once which ones the catalog holds, not their values', () => {
  const [first, second] = sampleCatalog() as Record<string, unknown>[];
  const held = [{ ...first, maxTokenBudget: 987654 }, { ...second, maxTokenBudget: 'later', pricing: { input: 1234.5 } }];
  tmp = mkdtempSync(join(tmpdir(), 'model-catalog-'));
  const file = join(tmp, 'models.json');
  writeFileSync(file, JSON.stringify(held));
  for (const [variable, value] of [['MODEL_CATALOG', JSON.stringify(held)], ['MODEL_CATALOG_PATH', file]] as const) {
    _resetModelCatalogForTests();
    process.env[variable] = value;
    const lines = warningsFrom(() => {
      for (const served of [...getOfferedModels(), ...getOfferedModels()]) {
        assert.deepEqual(Object.keys(served), ['id', 'name', 'provider', 'supports_tools'], variable);
      }
    });
    delete process.env[variable];
    assert.equal(lines.length, 1, `${variable}: ${lines.length} lines: ${lines.join(' | ')}`);
    assert.ok(lines[0].includes(variable), 'the line names the variable to edit');
    assert.ok(lines[0].includes('"pricing"') && lines[0].includes('"maxTokenBudget"'), lines[0]);
    for (const text of ['987654', 'later', '1234.5', file]) assert.ok(!lines[0].includes(text), `the line repeats a configured value: ${text}`);
  }
});

test('INSTANCE: a catalog that holds one retired field is told about that one, and a catalog that holds none is told nothing', () => {
  const [first, second] = sampleCatalog() as Record<string, unknown>[];
  process.env.MODEL_CATALOG = JSON.stringify([{ ...first, pricing: { input: 1, output: 2 } }, second]);
  const one = warningsFrom(() => { getOfferedModels(); });
  assert.equal(one.length, 1);
  assert.ok(one[0].includes('"pricing"') && !one[0].includes('maxTokenBudget'), one[0]);

  _resetModelCatalogForTests();
  process.env.MODEL_CATALOG = JSON.stringify(sampleCatalog());
  assert.deepEqual(warningsFrom(() => { getOfferedModels(); }), []);

  // The built-in catalog keeps its own prices, which are not an operator's setting.
  _resetModelCatalogForTests();
  delete process.env.MODEL_CATALOG;
  assert.deepEqual(warningsFrom(() => { getOfferedModels(); }), []);
});

test('INSTANCE: a configured price never reaches the estimate, which stays at the built-in price', () => {
  const [first, second] = sampleCatalog() as Record<string, unknown>[];
  const id = 'anthropic/claude-haiku-5.5';
  const before = estimateCostUsd(id, 1_000_000, 1_000_000);
  assert.ok(before !== null && before > 0, 'premise: the built-in catalog prices this model');
  process.env.MODEL_CATALOG = JSON.stringify([{ ...first, id, model: id, pricing: { input: 999, output: 999 } }, second]);
  warningsFrom(() => { getOfferedModels(); });
  assert.equal(estimateCostUsd(id, 1_000_000, 1_000_000), before);
  assert.equal(estimateCostUsd('vendor/model-careful-1', 1000, 1000), null, 'a model the site has no price for has no estimate');
});

// --- Criterion 5: the routed defect is closed ------------------------------

test('INSTANCE: the publication gate credential check passes on MODEL_API_KEY alone', () => {
  // The exact predicate the publish route now calls. Before this phase the
  // route read the prior-era variable straight out of `process.env`, so this
  // configuration produced 502 Evaluation unavailable from a fully configured
  // instance (#30 P1's flag, routed to P2).
  process.env.MODEL_API_KEY = 'obviously-fake-test-key';
  assert.equal(getMissingModelCredentialError(), null);
  // And the client the evaluator builds resolves that key without being handed
  // one — which is why the route no longer threads a credential as a string.
  assert.doesNotThrow(() => createModelClient({ apiKey: undefined }));
});

test('INSTANCE: the genuine no-credential case still refuses, naming both accepted names', () => {
  const err = getMissingModelCredentialError();
  assert.ok(err instanceof ModelConfigurationError);
  assert.match(err!.message, /MODEL_API_KEY/);
  assert.match(err!.message, /OPENROUTER_API_KEY/);
});

test('INSTANCE: the publish route holds no direct read of the prior-era key variable', () => {
  // A mechanical guard for a defect defined by absence (ADR-0024 §E): review
  // does not reliably see a variable read that bypasses the resolver, and this
  // one survived a whole phase before being flagged.
  const source = readFileSync(
    new URL('../app/api/evidence/[slug]/publish/route.ts', import.meta.url),
    'utf8',
  );
  assert.ok(
    !/process\.env\.OPENROUTER_API_KEY/.test(source),
    'the publication gate must resolve its credential through the endpoint layer',
  );
});

// --- The five consolidated sites now have one home -------------------------

test('CATALOG: every built-in entry carries pricing, so no offered model reports a null cost', () => {
  // The #232 guard, kept: the roster and the pricing table used to be two maps
  // synchronized by hand, and an id in one and not the other silently produced
  // no cost estimate. They are now one record per model, which is what makes
  // that class of drift unrepresentable rather than merely tested.
  for (const entry of BUILT_IN_CATALOG) {
    assert.ok(entry.pricing, `${entry.id} has no pricing`);
  }
});

// --- The sixth site: the summary-draft route (website#30 P3) ---------------

test('INSTANCE: the built-in summariser is the catalog role the October 2026 ruling set', () => {
  // `SUMMARY_MODEL = 'google/gemini-3.5-flash-lite'` once lived in
  // api/evidence/generate-summary/route.ts — the fifth hardcoded table, missed
  // by the catalog migration's inventory and made a catalog role (website#30
  // P3). The role moved to Haiku 5.5 on the October 2026 ruling (#573).
  assert.equal(getSummarizerModel().id, 'anthropic/claude-haiku-5.5');
});

test('INSTANCE: a catalog that declares no summariser falls back to its default', () => {
  // Not the absent-or-error case ADR-0024 §A governs: the draft is a
  // convenience the publisher edits before anything is signed, so refusing to
  // publish over an undeclared summariser would be out of all proportion. Every
  // catalog written before this field existed keeps working.
  process.env.MODEL_CATALOG = JSON.stringify(sampleCatalog());
  assert.equal(getSummarizerModel().id, 'fast');
  assert.equal(getDefaultModel().id, 'fast');
});

test('INSTANCE: a catalog claiming the summariser role names it', () => {
  const catalog = sampleCatalog() as Record<string, unknown>[];
  catalog[1].summarizer = true;
  process.env.MODEL_CATALOG = JSON.stringify(catalog);
  assert.equal(getSummarizerModel().id, 'careful');
});

test('CATALOG: two entries claiming the summariser role are refused, both named', () => {
  const catalog = sampleCatalog() as Record<string, unknown>[];
  catalog[0].summarizer = true;
  catalog[1].summarizer = true;
  const result = validateCatalog(catalog, { source: 'MODEL_CATALOG', kind: 'azure-openai' });
  assert.equal(result.ok, false);
  const message = (result as { message: string }).message;
  assert.match(message, /"fast"/);
  assert.match(message, /"careful"/);
  assert.match(message, /summarizer/);
});

// --- The identity pair at the resolver boundary (website#30 P3) ------------

test('INSTANCE: an offered id resolves to both strings; anything else is carried through', () => {
  process.env.MODEL_CATALOG = JSON.stringify(sampleCatalog());

  assert.deepEqual(modelIdentityForValue('careful'), {
    endpointModel: 'example-careful-deployment',
    declared: 'vendor/model-careful-1',
  });

  // A model string this instance does not offer — the shape `POST
  // /api/evidence` receives from an external publisher, and one that has never
  // been validated against a catalog. Carried, not refused: an id the catalog
  // does not describe has no second string to be wrong about.
  assert.deepEqual(modelIdentityForValue('anthropic/claude-opus-5'), {
    endpointModel: 'anthropic/claude-opus-5',
    declared: 'anthropic/claude-opus-5',
  });
});

test('INSTANCE: a recorded identity maps back to the wire string that reaches it', () => {
  process.env.MODEL_CATALOG = JSON.stringify(sampleCatalog());
  // The replay path's direction: `pkg.cost.model` is a declared identity, and
  // under this catalog it is not a string any endpoint answers to.
  assert.deepEqual(modelIdentityForDeclared('vendor/model-careful-1'), {
    endpointModel: 'example-careful-deployment',
    declared: 'vendor/model-careful-1',
  });
  // A record naming a model this instance no longer offers replays as before.
  assert.deepEqual(modelIdentityForDeclared('anthropic/claude-opus-5'), {
    endpointModel: 'anthropic/claude-opus-5',
    declared: 'anthropic/claude-opus-5',
  });
});

test('INSTANCE: evaluator independence is checked declared-against-declared', () => {
  // The analysis model is only ever read out of `pkg.cost.model`, which holds a
  // DECLARED identity. Comparing it against catalog ids would compare two
  // namespaces, and under this catalog the gate would pick the analysis model
  // to grade its own work.
  process.env.MODEL_CATALOG = JSON.stringify(sampleCatalog());
  assert.equal(resolveEvaluatorModel('vendor/model-careful-1')?.id, 'fast');
  assert.equal(resolveEvaluatorModel('vendor/model-fast-1')?.id, 'careful');
  // Passing the ID rather than the declared identity is what the bug looked
  // like: 'careful' matches no declared identity, so the gate would happily
  // return 'careful' — the model under evaluation.
  assert.equal(resolveEvaluatorModel('careful')?.id, 'careful');
});
