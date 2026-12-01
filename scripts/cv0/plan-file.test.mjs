// CV0's plan file (schema `cv0-plan/3`): read by path and refused, naming the field, when it does not fit.
// Criterion 5, the reader's half; the forms that read it are `cli.test.mjs`'s.
//
// Each refusal below is one field of the stand-in plan file changed, so each shows the reader failing on exactly the
// shape it exists for while the unchanged file reads clean.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ALL_MODELS, EVERY_SOURCE_ON } from '../eval-models.mjs';
import { checkPlan, PlanFileError, readPlanFile, REFUSAL_KINDS } from './plan-file.mjs';
import { cv0Rows, MAP_QUESTION_NOT_RUN } from './rows.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PLAN_PATH = path.resolve(HERE, '../fixtures/eval-models/cv0-plan-stand-in.json');
const MODEL_IDS = ALL_MODELS.map((m) => m.id);
const fresh = () => JSON.parse(readFileSync(PLAN_PATH, 'utf-8'));

/** The field a mutated plan is refused on, or null when it reads clean. */
function refusedField(mutate) {
  const plan = fresh();
  mutate(plan);
  try {
    checkPlan(plan, { modelIds: MODEL_IDS });
    return null;
  } catch (error) {
    assert.ok(error instanceof PlanFileError, `a refusal is a PlanFileError, not ${error?.name}: ${error?.message}`);
    assert.ok(error.message.includes(error.field), 'the message names the field');
    return error.field;
  }
}

test('CV0-H 5: the stand-in plan file reads clean, by path, with the sha256 of its bytes', () => {
  const read = readPlanFile(PLAN_PATH, { modelIds: MODEL_IDS });
  assert.equal(read.sha256, createHash('sha256').update(readFileSync(PLAN_PATH)).digest('hex'));
  assert.equal(read.path, PLAN_PATH);
  assert.equal(read.plan.schema, 'cv0-plan/3');
  assert.equal(refusedField(() => {}), null);
});

test('CV0-H 5: a plan file that fails the schema is refused, naming the field', () => {
  const cases = [
    ['schema', (p) => { p.schema = 'cv0-plan/2'; }],
    ['extra', (p) => { p.extra = 1; }],
    ['part2', (p) => { delete p.part2; }],
    ['roster[1]', (p) => { p.roster[1] = 'nobody/model'; }],
    ['roster[1]', (p) => { p.roster[1] = p.roster[0]; }],
    ['roster', (p) => { p.roster = []; }],
    ['consent', (p) => { p.consent = 'ask-first'; }],
    ['repeats.part2', (p) => { p.repeats.part2 = 0; }],
    ['repeats.part1', (p) => { p.repeats.part1 = 1.5; }],
    ['questions', (p) => { p.questions = []; }],
    ['questions[1].id', (p) => { p.questions[1].id = p.questions[0].id; }],
    ['questions[0].query', (p) => { p.questions[0].query = ''; }],
    ['questions[0].strainCase', (p) => { p.questions[0].strainCase = 'some-case'; }],
    ['questions[1].outputFormat', (p) => { p.questions[1].outputFormat = { id: 'plain-map', version: '2' }; }],
    ['questions[1].outputFormat', (p) => { p.questions[1].outputFormat = { id: 'plain-map', version: '1', extra: true }; }],
    ['questions[0].figureExpected', (p) => { p.questions[0].figureExpected = 'yes'; }],
    ['questions[0].expectedDataset', (p) => { p.questions[0].expectedDataset = 7; }],
    ['questions[0].notes', (p) => { p.questions[0].notes = ''; }],
    ['questions[0].portal', (p) => { delete p.questions[0].portal; }],
    ['part2.ways[0]', (p) => { p.part2.ways = ['by-name']; }],
    ['part2.ways[1]', (p) => { p.part2.ways = ['by-value', 'by-value']; }],
    ['part2.toolName', (p) => { p.part2.toolName = 'cite_values'; }],
    ['part2.toolName', (p) => { p.part2.toolName = '__present_result'; }],
    ['part2.toolName', (p) => { p.part2.toolName = `${'c'.repeat(60)}__present_result`; }],
    ['part2.rowNumberField', (p) => { p.part2.rowNumberField = ''; }],
    ['part2.referencePattern', (p) => { p.part2.referencePattern = '\\[\\d+\\]'; }],
    ['part2.referencePattern', (p) => { p.part2.referencePattern = '(\\[)(\\d+)'; }],
    ['part2.referencePattern', (p) => { p.part2.referencePattern = '(['; }],
    ['part2.texts.by-value.guidance', (p) => { p.part2.texts['by-value'].guidance = 'two\nlines'; }],
    ['part2.texts.by-number.rowDescription', (p) => { delete p.part2.texts['by-number'].rowDescription; }],
    ['part2.texts.by-number.whereColumnDescription', (p) => { p.part2.texts['by-number'].whereColumnDescription = 'x'; }],
    ['part2.texts.answers.accepted', (p) => { p.part2.texts.answers.accepted = 'Cited [{n}] as {cell}.'; }],
    ['part2.texts.answers.accepted', (p) => { p.part2.texts.answers.accepted = 'Cited {"n": 1}.'; }],
    ['part2.texts.answers.accepted', (p) => { p.part2.texts.answers.accepted = ''; }],
    ['part2.texts.answers.refused.no-match', (p) => { delete p.part2.texts.answers.refused['no-match']; }],
    ['part2.texts.answers.refused.other', (p) => { p.part2.texts.answers.refused.other = 'x'; }],
  ];
  for (const [field, mutate] of cases) assert.equal(refusedField(mutate), field, `refused on ${field}`);
  // Every refusal kind's text is required.
  for (const kind of REFUSAL_KINDS) {
    assert.equal(refusedField((p) => { delete p.part2.texts.answers.refused[kind]; }), `part2.texts.answers.refused.${kind}`);
  }
});

test('CV0-H 5: a file that is not JSON, or not UTF-8, is refused as the file', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cv0-plan-'));
  try {
    const notJson = path.join(dir, 'a.json');
    writeFileSync(notJson, '{ "schema": ');
    assert.throws(() => readPlanFile(notJson, { modelIds: MODEL_IDS }), (e) => e instanceof PlanFileError && e.field === '(file)');
    const notUtf8 = path.join(dir, 'b.json');
    writeFileSync(notUtf8, Buffer.from([0x7b, 0xff, 0x7d]));
    assert.throws(() => readPlanFile(notUtf8, { modelIds: MODEL_IDS }), (e) => e instanceof PlanFileError && e.field === '(file)');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CV0-H 5: each part\'s rows from the plan — part 1 every question, part 2 the questions without a map format in each way, the map one listed as not run', () => {
  const plan = fresh();
  const part1 = cv0Rows(plan, 1, ALL_MODELS, EVERY_SOURCE_ON);
  assert.deepEqual(part1.models.map((m) => m.id), plan.roster);
  assert.equal(part1.rows.length, plan.questions.length * plan.roster.length * plan.repeats.part1);
  assert.deepEqual(part1.notRun, []);
  assert.deepEqual(part1.rows.slice(0, 2).map((r) => r.key), [
    'anthropic/claude-haiku-5.5 S1 r1 every-source-on',
    'z-ai/glm-5.3-flash S1 r1 every-source-on',
  ]);
  const part2 = cv0Rows(plan, 2, ALL_MODELS, EVERY_SOURCE_ON);
  assert.deepEqual(part2.queries.map((q) => q.id), ['S1', 'S3']);
  assert.deepEqual(part2.notRun, [{ queryId: 'S2', reason: MAP_QUESTION_NOT_RUN }]);
  assert.equal(part2.rows.length, 2 * 2 * 2);
  assert.deepEqual(part2.rows.slice(0, 4).map((r) => r.key), [
    // Schema v3: each model's two ways one after the other.
    'anthropic/claude-haiku-5.5 S1 r1 every-source-on by-value',
    'anthropic/claude-haiku-5.5 S1 r1 every-source-on by-number',
    'z-ai/glm-5.3-flash S1 r1 every-source-on by-value',
    'z-ai/glm-5.3-flash S1 r1 every-source-on by-number',
  ]);
  assert.ok(part2.rows.every((r) => r.part === 2 && ['by-value', 'by-number'].includes(r.way) && r.consent === EVERY_SOURCE_ON));
});
