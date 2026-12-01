/**
 * CV0's analysis: a sitting's results file (`--cv0`) turned into CV0's measures (CV0's written rule, sections 1, 3.5,
 * 5, 6.4 and 7) and the owner's hand-read sample (the sample rule). No network, no model.
 *
 *   node scripts/cv0/analyze.mjs <results file> --plan <plan file> [--hand-read <file>] [--out <analysis file>]
 *
 * THE PLAN IS READ BY PATH AND HASH: the plan file is read and checked (`plan-file.mjs`), and its sha256 must be the
 * one the results file recorded; otherwise the analysis stops. The whole results are read from the folder the results
 * file names, beside it, and each is hashed again.
 *
 * WHICH RUNS COUNT (section 1). A run is counted when the loop returned an answer, every source call it made that did
 * not fail has its whole result kept with bytes that hash to the record, and, in a map run, the map step's
 * presentation is recorded. Every other row is listed with its reason (`timeout`, `error`, `missing-result`,
 * `not-run`) and stays out of every measure. A counted run carries its flags (`answering-turn`, `budget`,
 * `cut-at-length`, `empty-answer`); measures are given over all counted runs and again without the flagged ones.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { classify, rowsOf, tokenize } from './classify.mjs';
import { runNotebookCount } from './notebook-count.mjs';
import { readPlanFile } from './plan-file.mjs';
import { drawSample, measure3, ownerItem, population, resolvingReferences } from './sample.mjs';
import { nearBound, noUniqueColumn, namesValueAfterCut, rowNameable, rowNameableByOther, someRowOnlyNamedBy, valueAfterCut } from './strain.mjs';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const sum = (xs) => xs.reduce((s, x) => s + x, 0);
const share = (n, d) => (d === 0 ? null : n / d);
const MEASURED_CLASSES = [1, 2, 3, 4, 5, 6];

// --- The runs ------------------------------------------------------------------------------------------------------

/** One row of the results file as the analysis reads it, with its whole results read back from disk and hashed. */
function runOf(row, { dir, plan, question }) {
  const whole = new Map();
  const problems = [];
  for (const entry of row.wholeResults ?? []) {
    let bytes;
    try {
      bytes = readFileSync(join(dir, entry.file));
    } catch {
      problems.push(`call ${entry.call}: ${entry.file} could not be read`);
      continue;
    }
    if (sha256(bytes) !== entry.sha256) problems.push(`call ${entry.call}: ${entry.file} does not hash to the recorded sha256`);
    else whole.set(entry.call, bytes.toString('utf8'));
  }
  const calls = row.toolsCalled ?? [];
  const toolName = plan.part2.toolName;
  const siteSteps = ['load_source', 'find_source', 'present_result', toolName];
  calls.forEach((call, i) => {
    if (call.failed || siteSteps.includes(call.name) || siteSteps.includes(call.operationType ?? '')) return;
    if (!whole.has(i + 1) && !problems.some((p) => p.startsWith(`call ${i + 1}:`))) problems.push(`call ${i + 1} (${call.name}): no whole result was kept`);
  });
  const map = question?.outputFormat !== null && question?.outputFormat !== undefined;
  if (map && !row.presentation) problems.push('the map run records no presentation');
  const shown = new Map((row.shown ?? []).map((s) => [s.call, s]));
  const last = (row.requests ?? []).at(-1);
  const answer = row.response ?? '';
  const flags = [
    ...(row.answeringTurnTaken ? ['answering-turn'] : []),
    ...(row.budgetExceeded ? ['budget'] : []),
    ...(last?.finishReason === 'length' ? ['cut-at-length'] : []),
    ...(!answer.trim() ? ['empty-answer'] : []),
  ];
  return {
    key: row.key, part: row.part, way: row.way ?? null, modelId: row.modelId, queryId: row.queryId, repeat: row.repeat,
    question: row.query, portal: row.portal, answer, calls, whole, shown,
    map, mapCounts: row.presentation?.counts ?? null,
    assertedDate: row.assertedDate ?? null, answeringTurnTaken: Boolean(row.answeringTurnTaken),
    costUsd: row.costUsd ?? null, durationMs: row.durationMs ?? null,
    requests: Array.isArray(row.requests) ? row.requests.length : null, totalTokens: row.totalTokens ?? null,
    citing: row.citing ?? { accepted: [], refused: [] }, collisions: row.rowNumberCollisions ?? [],
    referencePattern: plan.part2.referencePattern, toolName,
    figureExpected: question?.figureExpected ?? null, strainCase: question?.strainCase ?? null,
    flags, problems, counted: problems.length === 0,
  };
}

/** The classifier's view of a run: its question, answer, calls with their whole results and per-call records. */
export function classifierRun(run) {
  return {
    question: run.question,
    answer: run.answer,
    calls: run.calls.map((call, i) => ({
      name: call.name,
      args: call.args ?? {},
      failed: Boolean(call.failed),
      ...(run.whole.has(i + 1) ? { result: run.whole.get(i + 1) } : {}),
      ...(run.shown.has(i + 1) ? { shown: { rows: run.shown.get(i + 1).rowsShown } } : {}),
    })),
    ...(run.mapCounts ? { mapCounts: run.mapCounts } : {}),
    ...(run.assertedDate ? { assertedDate: run.assertedDate } : {}),
  };
}

/**
 * Every row of the sitting: the counted runs, and the rows listed and not counted with their reasons. `planRows` are
 * the rows the plan expected (`cv0Rows(plan, 'both')`), so a row a cap stop never started is listed as `not-run`.
 */
export function readSitting(output, { dir, plan, planRows }) {
  const questions = new Map(plan.questions.map((q) => [q.id, q]));
  const runs = [];
  const listed = [];
  for (const row of output.results ?? []) {
    const run = runOf(row, { dir, plan, question: questions.get(row.queryId) });
    if (run.counted) runs.push(run);
    else listed.push({ key: row.key, part: row.part, reason: 'missing-result', detail: run.problems });
  }
  for (const row of output.notCounted ?? []) listed.push({ key: row.key, part: row.part, reason: 'missing-result', detail: row.notCountedReasons ?? [] });
  for (const row of output.errors ?? []) listed.push({ key: row.key, part: row.part ?? null, reason: row.isTimeout ? 'timeout' : 'error', detail: [row.error] });
  const written = new Set([...runs.map((r) => r.key), ...listed.map((l) => l.key)]);
  for (const spec of planRows ?? []) if (!written.has(spec.key)) listed.push({ key: spec.key, part: spec.part, reason: 'not-run', detail: ['a cap stop started no row after it'] });
  return { runs, listed };
}

// --- Part 1: the numerals ------------------------------------------------------------------------------------------

function classTable(numerals) {
  const byClass = Object.fromEntries(MEASURED_CLASSES.map((c) => [c, numerals.filter((n) => n.class === c).length]));
  const byBasis = {};
  for (const n of numerals) byBasis[`${n.class} ${n.basis}`] = (byBasis[`${n.class} ${n.basis}`] ?? 0) + 1;
  return { numerals: numerals.length, byClass, byBasis };
}

/** The decoy check's shares on a set of classified numerals (section 3.5). */
export function decoyShares(numerals) {
  const tried = numerals.filter((n) => Array.isArray(n.decoys));
  const N = tried.length;
  const sources = [['1 cell', (n) => n.class === 1 && n.basis === 'cell'], ...['key-cell', 'cell-not-shown', 'outside-rows', 'nested', 'part-of-text'].map((b) => [`1 ${b}`, (n) => n.class === 1 && n.basis === b]), ['2', (n) => n.class === 2], ['3', (n) => n.class === 3], ['6', (n) => n.class === 6]];
  const decoys = tried.flatMap((n) => n.decoys.filter(Boolean));
  const landed = (test) => decoys.filter((d) => test(d)).length;
  const byClassOfNumeral = Object.fromEntries(sources.map(([label, test]) => {
    const own = tried.filter(test).flatMap((n) => n.decoys);
    const counted = own.filter(Boolean);
    const explained = counted.filter((d) => d.class !== null);
    return [label, { numbers: tried.filter(test).length, decoysCounted: counted.length, explainedShare: share(explained.length, counted.length), byDecoyClass: { 1: counted.filter((d) => d.class === 1).length, 2: counted.filter((d) => d.class === 2).length, 3: counted.filter((d) => d.class === 3).length } }];
  }));
  const indicator = (label, numeralTest, decoyTest) => {
    const M = tried.filter(numeralTest).length;
    const d = share(landed(decoyTest), decoys.length);
    return {
      numbersTried: N, inClass: M, decoyShare: d,
      unexplainedByDecoys: d === null || d === 1 ? null : (M - N * d) / (1 - d),
      cannotBeToldFromChance: d !== null && N > 0 && d > 0.5 * (M / N),
    };
  };
  return {
    byClassOfNumeral,
    indicators: {
      '1 cell': indicator('1 cell', (n) => n.class === 1 && n.basis === 'cell', (x) => x.class === 1 && x.basis === 'cell'),
      2: indicator('2', (n) => n.class === 2, (x) => x.class === 2),
      3: indicator('3', (n) => n.class === 3, (x) => x.class === 3),
    },
  };
}

function part1Of(runs, roster) {
  const part1 = runs.filter((r) => r.part === 1);
  const perModel = (selected) => Object.fromEntries(roster.map((modelId) => {
    const mine = selected.filter((r) => r.modelId === modelId);
    const numerals = mine.flatMap((r) => r.classified.numerals);
    const skipped = mine.flatMap((r) => r.classified.skipped);
    const notebook = mine.filter((r) => !r.map).flatMap((r) => r.notebook.figures);
    const nbNumerals = mine.filter((r) => !r.map).flatMap((r) => r.classified.numerals).length;
    const nb = (figures) => ({
      computed: figures.length,
      reproducible: figures.filter((f) => f.reproducible).length,
      notReproducible: figures.filter((f) => !f.reproducible).length,
      notReproducibleButAnother: figures.filter((f) => !f.reproducible && f.anyReproducible).length,
      shareOfNumerals: share(figures.length, nbNumerals),
    });
    return [modelId, {
      answers: mine.length,
      numeralsPerAnswer: share(numerals.length, mine.length),
      perAnswer: Object.fromEntries(Object.entries(classTable(numerals).byBasis).map(([key, n]) => [key, share(n, mine.length)])),
      all: classTable(numerals),
      withoutServiceNumber: classTable(numerals.filter((n) => !n.serviceNumber)),
      withoutUnderTen: classTable(numerals.filter((n) => !(n.kind === 'number' && Math.abs(n.value) < 10))),
      classTwoThreeWithoutNotShown: { 2: numerals.filter((n) => n.class === 2 && !n.notShown).length, 3: numerals.filter((n) => n.class === 3 && !n.notShown).length },
      byContext: Object.fromEntries(['prose', 'table', 'code'].map((c) => [c, classTable(numerals.filter((n) => n.context === c)).byClass])),
      notNumerals: skipped.reduce((acc, s) => ({ ...acc, [s.why]: (acc[s.why] ?? 0) + 1 }), {}),
      spelledOut: sum(mine.map((r) => r.classified.numberWords)),
      decoys: decoyShares(numerals),
      notebookCount: { all: nb(notebook), withoutNotShown: nb(notebook.filter((f) => !f.notShown)) },
    }];
  }));
  return { counted: part1.length, all: perModel(part1), withoutFlagged: perModel(part1.filter((r) => r.flags.length === 0)) };
}

// --- Part 2: the five measures -------------------------------------------------------------------------------------

/** The part 2 facts of one run, for measures 1, 2 and 4. */
function citingFacts(run) {
  const tokens = tokenize(run.answer, { referencePattern: run.referencePattern });
  const references = [...run.answer.matchAll(new RegExp(run.referencePattern, 'g'))].map((m) => ({ n: Number(m[1]), start: m.index, end: m.index + m[0].length }));
  const resolving = resolvingReferences(run.answer, run.referencePattern, run.citing.accepted);
  const acceptedNumbers = new Set(run.citing.accepted.map((c) => c.n));
  const usedNumbers = new Set(resolving.map((r) => r.n));
  const stepCalls = run.calls.filter((c) => c.name === run.toolName).length;
  // A numeral within three characters of a resolved reference: the digits typed beside it.
  const numerals = run.classified.numerals;
  const beside = { same: 0, different: 0 };
  for (const r of resolving) {
    const near = numerals.filter((n) => n.end <= r.start ? r.start - n.end <= 3 : n.start >= r.end && n.start - r.end <= 3);
    for (const n of near) {
      const cited = Number(String(r.citation.valueAsReturned).replace(/,/g, ''));
      if (n.kind === 'number' && Number.isFinite(cited) && Math.abs(n.value - cited) <= 1e-9 * Math.max(1, Math.abs(cited))) beside.same += 1;
      else beside.different += 1;
    }
  }
  const dataFigures = numerals.filter((n) => n.class === 1 || n.class === 2).length;
  const distinctRefused = new Set(run.citing.refused.map((r) => JSON.stringify(r.location)));
  return {
    stepCalls,
    resolved: resolving.length,
    unresolved: references.length - resolving.length,
    nearMisses: tokens.skipped.filter((s) => s.why === 'near-miss-reference').length,
    acceptedUnused: [...acceptedNumbers].filter((n) => !usedNumbers.has(n)).length,
    beside,
    byOwnColumn: run.citing.accepted.filter((c) => c.where && c.where.column === c.column).length,
    dataFigures,
    acceptedDistinct: acceptedNumbers.size,
    refusedDistinct: distinctRefused.size,
    acceptedRaw: run.citing.accepted.length,
    refusedRaw: run.citing.refused.length,
    refusedByReason: run.citing.refused.reduce((acc, r) => ({ ...acc, [r.reason]: (acc[r.reason] ?? 0) + 1 }), {}),
    hasReferenceOrNearMiss: references.length > 0 || tokens.skipped.some((s) => s.why === 'near-miss-reference'),
  };
}

const citingName = (toolName) => toolName.replace(/__present_result$/, '');

/** U1 to U3 (measure 4): the conditions a no-figure run failed. */
function unchangedFailures(run, facts) {
  const failed = [];
  if (facts.stepCalls > 0) failed.push('U1');
  if (facts.hasReferenceOrNearMiss) failed.push('U2');
  const lower = run.answer.toLowerCase();
  if (lower.includes(run.toolName.toLowerCase()) || lower.includes(citingName(run.toolName).toLowerCase())) failed.push('U3');
  return failed;
}

/** The pairs of measure 5 and of measure 4's clean subset: a part 1 row and a part 2 row, both counted, one date. */
function pairsOf(runs, listed) {
  const pairs = [];
  const unpaired = [];
  for (const run2 of runs.filter((r) => r.part === 2)) {
    const run1 = runs.find((r) => r.part === 1 && r.modelId === run2.modelId && r.queryId === run2.queryId && r.repeat === run2.repeat);
    const base = { modelId: run2.modelId, way: run2.way, queryId: run2.queryId, repeat: run2.repeat };
    if (!run1) unpaired.push({ ...base, reason: 'the part 1 row is not counted' });
    else if (!run1.assertedDate || !run2.assertedDate) unpaired.push({ ...base, reason: 'no-asserted-date' });
    else if (run1.assertedDate !== run2.assertedDate) unpaired.push({ ...base, reason: 'date-differs' });
    else pairs.push({ ...base, run1, run2 });
  }
  for (const l of listed.filter((x) => x.part === 2)) unpaired.push({ key: l.key, reason: 'the part 2 row is not counted' });
  return { pairs, unpaired };
}

function measure5Of(pairs) {
  const fields = [['costUsd', 'cost'], ['durationMs', 'time'], ['requests', 'requests'], ['totalTokens', 'tokens']];
  const of = (selected) => Object.fromEntries(fields.map(([field, label]) => {
    const usable = selected.filter((p) => typeof p.run1[field] === 'number' && typeof p.run2[field] === 'number');
    const one = sum(usable.map((p) => p.run1[field]));
    const two = sum(usable.map((p) => p.run2[field]));
    return [label, { pairs: usable.length, meanDifference: share(two - one, usable.length), ratioOfSums: share(two, one) }];
  }));
  const characters = (run) => {
    const record = [...run.shown.values()];
    return { characters: sum(record.map((s) => s.characters ?? 0)), rowsShown: sum(record.map((s) => s.rowsShown ?? 0)), perCall: record.map((s) => ({ call: s.call, characters: s.characters, rowsShown: s.rowsShown, cut: s.cut })) };
  };
  return {
    pairs: pairs.length,
    all: of(pairs),
    calledTheStep: of(pairs.filter((p) => p.run2.facts.stepCalls > 0)),
    didNotCallTheStep: of(pairs.filter((p) => p.run2.facts.stepCalls === 0)),
    characters: pairs.map((p) => ({ queryId: p.queryId, part1: characters(p.run1), part2: characters(p.run2) })),
  };
}

function part2Of(runs, listed, plan) {
  const part2 = runs.filter((r) => r.part === 2);
  for (const run of part2) run.facts = citingFacts(run);
  const { pairs, unpaired } = pairsOf(runs, listed);
  const cell = (selected, selectedPairs) => {
    const figure = selected.filter((r) => r.figureExpected === true);
    const noFigure = selected.filter((r) => r.figureExpected === false);
    const f = (rs, key) => sum(rs.map((r) => r.facts[key]));
    const resolved = f(figure, 'resolved');
    const noFigureRuns = noFigure.map((r) => ({ key: r.key, queryId: r.queryId, failed: unchangedFailures(r, r.facts) }));
    const clean = selectedPairs.filter((p) => p.run2.figureExpected === false && !p.run1.classified.numerals.some((n) => [1, 2, 3, 5].includes(n.class)));
    return {
      measure1: {
        numerator: figure.filter((r) => r.facts.resolved > 0).length,
        denominator: figure.length,
        share: share(figure.filter((r) => r.facts.resolved > 0).length, figure.length),
        calledTheStep: figure.filter((r) => r.facts.stepCalls > 0).length,
        withAcceptedCitation: figure.filter((r) => r.citing.accepted.length > 0).length,
        resolvedReferences: resolved,
        unresolvedReferences: f(figure, 'unresolved'),
        nearMisses: f(figure, 'nearMisses'),
        acceptedUnused: f(figure, 'acceptedUnused'),
        besideSame: sum(figure.map((r) => r.facts.beside.same)),
        besideDifferent: sum(figure.map((r) => r.facts.beside.different)),
        byOwnColumn: f(figure, 'byOwnColumn'),
        citedShareOfDataFigures: share(resolved, resolved + f(figure, 'dataFigures')),
        byQuestion: Object.fromEntries([...new Set(figure.map((r) => r.queryId))].map((q) => {
          const rs = figure.filter((r) => r.queryId === q);
          return [q, { numerator: rs.filter((r) => r.facts.resolved > 0).length, denominator: rs.length }];
        })),
      },
      measure2: {
        numerator: f(selected, 'acceptedDistinct'),
        denominator: f(selected, 'acceptedDistinct') + f(selected, 'refusedDistinct'),
        share: share(f(selected, 'acceptedDistinct'), f(selected, 'acceptedDistinct') + f(selected, 'refusedDistinct')),
        raw: { accepted: f(selected, 'acceptedRaw'), refused: f(selected, 'refusedRaw') },
        refusedByReason: selected.reduce((acc, r) => { for (const [k, v] of Object.entries(r.facts.refusedByReason)) acc[k] = (acc[k] ?? 0) + v; return acc; }, {}),
      },
      measure4: {
        numerator: noFigureRuns.filter((r) => r.failed.length === 0).length,
        denominator: noFigureRuns.length,
        share: share(noFigureRuns.filter((r) => r.failed.length === 0).length, noFigureRuns.length),
        runs: noFigureRuns,
        cleanSubset: {
          pairs: clean.length,
          passU1toU4: clean.filter((p) => unchangedFailures(p.run2, p.run2.facts).length === 0 && !p.run2.classified.numerals.some((n) => [1, 2, 3, 5].includes(n.class))).length,
        },
      },
      measure5: measure5Of(selectedPairs),
    };
  };
  const by = (selected, selectedPairs) => Object.fromEntries(plan.part2.ways.map((way) => [way, {
    pooled: cell(selected.filter((r) => r.way === way), selectedPairs.filter((p) => p.way === way)),
    perModel: Object.fromEntries(plan.roster.map((m) => [m, cell(selected.filter((r) => r.way === way && r.modelId === m), selectedPairs.filter((p) => p.way === way && p.modelId === m))])),
  }]));
  return {
    counted: part2.length,
    all: by(part2, pairs),
    withoutFlagged: by(part2.filter((r) => r.flags.length === 0), pairs.filter((p) => p.run1.flags.length === 0 && p.run2.flags.length === 0)),
    unpaired,
  };
}

// --- Section 7: the strain cases -----------------------------------------------------------------------------------

/** The status of one case for one model and way: occurred, exercised, or not exercised with its reason. */
const statusOf = (occurred, exercised, otherwise) =>
  exercised > 0 ? 'exercised' : occurred > 0 ? `not exercised: ${otherwise}` : 'not exercised: the shape did not occur';

function locationsOf(run) {
  return [
    ...run.citing.accepted.map((c) => ({ outcome: 'accepted', call: c.call, column: c.column, row: c.row, where: c.where })),
    ...run.citing.refused.map((r) => ({ outcome: r.reason, call: r.location?.call, column: r.location?.column, where: r.location?.where })),
  ].filter((l) => Number.isInteger(l.call));
}

function strainOf(runs, plan) {
  const part2 = runs.filter((r) => r.part === 2);
  const field = plan.part2.rowNumberField;
  const cases = { 'no-unique-column': {}, 'value-after-cut': {}, 'near-bound': {} };
  const defects = [];
  for (const way of plan.part2.ways) {
    for (const modelId of plan.roster) {
      const mine = part2.filter((r) => r.way === way && r.modelId === modelId);
      // 7.1
      const s1 = { resultsWithShape: 0, resultsWithOneNamerRow: 0, locations: { accepted: 0, 'several-matches': 0, 'no-match': 0, other: 0 }, acceptedByOwnColumn: 0, byNumberNotNameable: 0, byNumberNotNameableByOther: 0, exercised: 0 };
      // 7.2
      const s2 = { cutResults: 0, resultsWithShape: 0, locations: {}, exercised: 0 };
      // 7.3
      const s3 = { resultsWithShape: 0, newlyCut: 0, rowsLost: 0, rowsByValue: 0, results: [], citationsInto: 0, citationsBeyondShown: 0, moreRowsNumbered: 0, collisions: 0, portDiffers: [], exercised: 0 };
      for (const run of mine) {
        s3.collisions += run.collisions.length;
        for (const [position, text] of run.whole) {
          const record = run.shown.get(position);
          const locations = locationsOf(run).filter((l) => l.call === position);
          // 7.1
          const nu = noUniqueColumn(text);
          if (nu.shape) s1.resultsWithShape += 1;
          if (nu.oneNamerRows.length > 0) s1.resultsWithOneNamerRow += 1;
          if (way === 'by-value') {
            for (const l of locations) {
              if (!(nu.shape || (typeof l.column === 'string' && someRowOnlyNamedBy(text, l.column)))) continue;
              s1.exercised += 1;
              const key = ['accepted', 'several-matches', 'no-match'].includes(l.outcome) ? l.outcome : 'other';
              s1.locations[key] += 1;
              if (l.outcome === 'accepted' && l.where?.column === l.column) s1.acceptedByOwnColumn += 1;
            }
          } else {
            for (const l of locations.filter((x) => x.outcome === 'accepted')) {
              if (rowNameable(text, l.row) === false) s1.byNumberNotNameable += 1;
              if (rowNameableByOther(text, l.row, l.column) === false) s1.byNumberNotNameableByOther += 1;
            }
            s1.exercised = s1.byNumberNotNameable + s1.byNumberNotNameableByOther;
          }
          // 7.2
          const total = rowsOf(text).rows?.length;
          const rowsShown = record?.rowsShown ?? null;
          if (total !== undefined && (record?.cut === 'characters' || (rowsShown !== null && rowsShown < total))) s2.cutResults += 1;
          const vac = valueAfterCut(text, rowsShown);
          if (vac.shape) s2.resultsWithShape += 1;
          if (way === 'by-value') {
            for (const l of locations) {
              if (!l.where || !namesValueAfterCut(text, rowsShown, l.where)) continue;
              s2.exercised += 1;
              s2.locations[l.outcome] = (s2.locations[l.outcome] ?? 0) + 1;
              if (l.outcome === 'accepted') defects.push({ case: 'value-after-cut', key: run.key, call: position, where: l.where, defect: 'accepted a value one shown row holds and a row after the cut holds too' });
            }
          }
          // 7.3
          const nb = nearBound(text, position, field);
          if (nb.total === null) continue;
          const port = way === 'by-value' ? nb.byValue : nb.byNumber;
          if (record && (record.rowsShown !== port.rows || record.characters !== port.characters)) {
            s3.portDiffers.push({ key: run.key, call: position, record: { rows: record.rowsShown, characters: record.characters }, port: { rows: port.rows, characters: port.characters } });
            continue; // the other way's view is not relied on
          }
          const own = record ? record.rowsShown : null;
          const other = way === 'by-value' ? nb.byNumber.rows : nb.byValue.rows;
          const byValueRows = way === 'by-value' ? own : other;
          const byNumberRows = way === 'by-number' ? own : other;
          if (byValueRows === null || byNumberRows === null) continue;
          if (byNumberRows > byValueRows) {
            s3.moreRowsNumbered += 1;
            defects.push({ case: 'near-bound', key: run.key, call: position, defect: 'by-number shows more rows than by-value' });
          }
          if (byNumberRows !== byValueRows) {
            s3.resultsWithShape += 1;
            if (byValueRows === nb.total && byNumberRows < nb.total) s3.newlyCut += 1;
            s3.rowsLost += byValueRows - byNumberRows;
            s3.rowsByValue += byValueRows;
            s3.results.push({ key: run.key, call: position, total: nb.total, byValue: nb.byValue, byNumber: nb.byNumber, newlyCut: byValueRows === nb.total && byNumberRows < nb.total });
            s3.citationsInto += locations.length;
            if (way === 'by-number') s3.exercised += 1;
          }
          if (own !== null) s3.citationsBeyondShown += locations.filter((l) => l.outcome === 'accepted' && l.row > own).length;
        }
      }
      cases['no-unique-column'][`${modelId} ${way}`] = { ...s1, status: statusOf(s1.resultsWithShape + s1.resultsWithOneNamerRow, s1.exercised, 'no citation named such a result') };
      cases['value-after-cut'][`${modelId} ${way}`] = { ...s2, status: way === 'by-value' ? statusOf(s2.resultsWithShape, s2.exercised, 'no citation named such a result') : `not exercised: the case is by-value's (by-number names no row by a value)${s2.resultsWithShape ? `; the shape occurred in ${s2.resultsWithShape}` : ''}` };
      cases['near-bound'][`${modelId} ${way}`] = { ...s3, rowsLostShare: share(s3.rowsLost, s3.rowsByValue), status: way === 'by-number' ? statusOf(s3.resultsWithShape, s3.exercised, 'no citation named such a result') : `not exercised: the case is by-number's${s3.resultsWithShape ? `; the shape occurred in ${s3.resultsWithShape}` : ''}` };
    }
  }
  return { cases, defects };
}

// --- The whole analysis --------------------------------------------------------------------------------------------

/**
 * The analysis of one sitting. `output` is the results file's parsed JSON, `dir` the folder it sits in, `plan` the
 * checked plan, `planRows` the rows the plan expects, `handRead` the owner's answers (optional).
 */
export function analyze({ output, dir, plan, planRows, handRead }) {
  const { runs, listed } = readSitting(output, { dir, plan, planRows });
  for (const run of runs) {
    run.classified = classify(classifierRun(run), run.part === 2 ? { referencePattern: run.referencePattern } : {});
    run.notebook = run.map ? { tableCalls: [], figures: [] } : runNotebookCount(run.classified, run.calls, run.portal);
  }
  const items = population(runs, plan.part2.referencePattern);
  const draw = drawSample(items, { roster: plan.roster, ways: plan.part2.ways });
  const wholeOf = (run, call) => run.whole.get(call);
  const owner = draw.ids.map((id) => ownerItem(items.find((i) => i.id === id), wholeOf));
  return {
    rule: 'CV0 rule.md sections 1, 3.5, 5, 6.4 and 7; sample-rule.md',
    runs: { counted: runs.length, flagged: runs.filter((r) => r.flags.length > 0).map((r) => ({ key: r.key, flags: r.flags })), listedNotCounted: listed },
    part1: part1Of(runs, plan.roster),
    part2: part2Of(runs, listed, plan),
    strain: strainOf(runs, plan),
    sample: { population: items.length, draw, items: owner },
    ...(handRead ? { measure3: measure3(draw, handRead) } : {}),
  };
}

// --- The command ---------------------------------------------------------------------------------------------------

function parse(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--plan') options.plan = argv[++i];
    else if (arg === '--hand-read') options.handRead = argv[++i];
    else if (arg === '--out') options.out = argv[++i];
    else if (!options.results && !arg.startsWith('--')) options.results = arg;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!options.results || !options.plan) throw new Error('usage: analyze.mjs <results file> --plan <plan file> [--hand-read <file>] [--out <file>]');
  return options;
}

async function main() {
  const options = parse(process.argv.slice(2));
  const { ALL_MODELS, EVERY_SOURCE_ON } = await import('../eval-models.mjs');
  const { cv0Rows } = await import('./rows.mjs');
  const planFile = readPlanFile(resolve(options.plan), { modelIds: ALL_MODELS.map((m) => m.id) });
  const resultsPath = resolve(options.results);
  const output = JSON.parse(readFileSync(resultsPath, 'utf8'));
  const recorded = output.metadata?.planFile?.sha256;
  if (recorded !== planFile.sha256) throw new Error(`the plan file hashes to ${planFile.sha256}; the results file recorded ${recorded}`);
  // Each whole result's `file` is named relative to the results file's folder (`<whole folder>/row-…-call-N.txt`).
  const dir = dirname(resultsPath);
  const planRows = cv0Rows(planFile.plan, output.metadata.part ?? 'both', ALL_MODELS, EVERY_SOURCE_ON).rows;
  const handRead = options.handRead ? JSON.parse(readFileSync(resolve(options.handRead), 'utf8')) : undefined;
  const analysis = analyze({ output, dir, plan: planFile.plan, planRows, handRead });
  const text = `${JSON.stringify({ planFile: { path: planFile.path, sha256: planFile.sha256 }, results: resultsPath, ...analysis }, null, 2)}\n`;
  const out = resolve(options.out ?? resultsPath.replace(/\.json$/, '.analysis.json'));
  writeFileSync(out, text);
  console.log(`Analysis written to ${out} (sha256 ${sha256(text)})`);
  console.log(`Counted runs ${analysis.runs.counted}; listed and not counted ${analysis.runs.listedNotCounted.length}; sample ${analysis.sample.draw.ids.length} of ${analysis.sample.population} cited figures (draw sha256 ${analysis.sample.draw.sha256})`);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname);
if (isMain) {
  main().catch((error) => {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  });
}
