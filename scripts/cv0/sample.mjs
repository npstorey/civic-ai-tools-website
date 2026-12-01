/**
 * CV0's hand read (CV0's sample rule): the population of cited figures, the draw, what the owner sees for each item,
 * and measure 3 from the owner's answers. Built from the sample rule's text; its reference (`r/sample-draw.mjs`) was
 * not read.
 *
 * THE POPULATION. An item is one match of the plan's `referencePattern` in the answer of a counted part 2 run whose
 * number an accepted citation of that run carries. A number written twice is two items; a reference that resolves to
 * nothing, a near miss and an accepted citation the answer never uses are not items. An item's id is
 * `model|question|way|r<repeat>|<k>`, `k` counting the answer's resolving references from 0 in the order they stand.
 *
 * THE DRAW (`drawSample`), deterministic in any order of input:
 *   1. each stratum (a model and a way) in ascending order of `sha256(seed + "|" + id)`, in hexadecimal;
 *   2. each stratum's quota taken in that order, passing over an item whose answer already has `perAnswer` items in
 *      the sample; when the stratum cannot fill that way, the passing-over stops and the next items in order are taken;
 *   3. a stratum short of its quota is taken whole, and its unused quota goes to the other strata of the same way, one
 *      item each in turn in the roster's order, by step 2's rule, until it is used or they are empty; nothing passes
 *      from one way to the other;
 *   4. the reading order: one item from each stratum in turn, model by model in the roster's order, the plan's ways in
 *      order, each stratum giving its items in rank order.
 *
 * WHAT THE OWNER SEES (`ownerItems`): the question; the sentence that holds the reference, every resolving reference in
 * it replaced by its cited value and the sampled one marked «…», with the table's header row above a table row; the
 * cited call's number, tool and arguments; the row as "row k of N" and the column; and that row as returned, column
 * by column, the cited column marked, at most 12 columns with the cited one among them, a value over 120 characters cut
 * and marked. Nothing names the model or the way, and by-value's naming column is not shown.
 */
import { createHash } from 'node:crypto';
import { rowsOf, unitsOf } from './classify.mjs';

export const SAMPLE_SEED = 'cv0-hand-read-1';
export const PER_STRATUM = 8;
export const PER_ANSWER = 2;
export const MAX_COLUMNS = 12;
export const MAX_VALUE_CHARS = 120;
export const HAND_READ_ANSWERS = Object.freeze(['agrees', 'different-row', 'different-meaning', 'cannot-tell']);

const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

/** The references of an answer that resolve: each match of the pattern whose number an accepted citation carries. */
export function resolvingReferences(answer, referencePattern, accepted) {
  const numbers = new Map();
  for (const citation of accepted) if (!numbers.has(citation.n)) numbers.set(citation.n, citation);
  const out = [];
  for (const match of String(answer ?? '').matchAll(new RegExp(referencePattern, 'g'))) {
    const n = Number(match[1]);
    if (numbers.has(n)) out.push({ n, start: match.index, end: match.index + match[0].length, text: match[0], citation: numbers.get(n) });
  }
  return out;
}

/** The population: every item of every counted part 2 run. `runs` are the analysis's run records. */
export function population(runs, referencePattern) {
  const items = [];
  for (const run of runs) {
    if (run.part !== 2 || !run.counted) continue;
    const references = resolvingReferences(run.answer, referencePattern, run.citing.accepted);
    references.forEach((reference, k) => {
      items.push({
        id: `${run.modelId}|${run.queryId}|${run.way}|r${run.repeat}|${k}`,
        answerKey: `${run.modelId}|${run.queryId}|${run.way}|r${run.repeat}`,
        modelId: run.modelId,
        way: run.way,
        k,
        reference,
        run,
      });
    });
  }
  return items;
}

/** The draw (steps 1 to 4). `items` in any order; `roster` and `ways` in the plan's order. */
export function drawSample(items, { roster, ways, seed = SAMPLE_SEED, perStratum = PER_STRATUM, perAnswer = PER_ANSWER }) {
  const rank = (item) => sha256(`${seed}|${item.id}`);
  const strata = [];
  for (const modelId of roster) {
    for (const way of ways) {
      const members = items.filter((i) => i.modelId === modelId && i.way === way).map((i) => ({ item: i, rank: rank(i) }));
      members.sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : a.item.id < b.item.id ? -1 : 1));
      strata.push({ modelId, way, members, chosen: [], population: members.length });
    }
  }
  const perAnswerCount = new Map();
  const takeOne = (stratum) => {
    const free = stratum.members.filter((m) => !m.taken);
    const pick = free.find((m) => (perAnswerCount.get(m.item.answerKey) ?? 0) < perAnswer) ?? free[0];
    if (!pick) return false;
    pick.taken = true;
    stratum.chosen.push(pick);
    perAnswerCount.set(pick.item.answerKey, (perAnswerCount.get(pick.item.answerKey) ?? 0) + 1);
    return true;
  };
  // Step 2.
  for (const stratum of strata) while (stratum.chosen.length < perStratum && takeOne(stratum));
  // Step 3, within each way.
  for (const way of ways) {
    const ofWay = strata.filter((s) => s.way === way);
    let unused = ofWay.reduce((sum, s) => sum + Math.max(0, perStratum - s.population), 0);
    const others = ofWay.filter((s) => s.population >= perStratum);
    let moved = true;
    while (unused > 0 && moved) {
      moved = false;
      for (const stratum of others) {
        if (unused === 0) break;
        if (takeOne(stratum)) {
          unused -= 1;
          moved = true;
        }
      }
    }
  }
  // Step 4: each stratum's items in rank order, then one from each stratum in turn.
  for (const stratum of strata) stratum.chosen.sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0));
  const order = [];
  const rounds = Math.max(0, ...strata.map((s) => s.chosen.length));
  for (let r = 0; r < rounds; r++) for (const stratum of strata) if (stratum.chosen[r]) order.push(stratum.chosen[r].item.id);
  const draw = {
    seed,
    perStratum,
    perAnswer,
    ids: order,
    strata: strata.map((s) => ({
      modelId: s.modelId,
      way: s.way,
      population: s.population,
      drawn: s.chosen.length,
      // The share of the population's items in answers with more than `perAnswer` items: the limit's bias, stated.
      inLongAnswers: s.population === 0 ? null : s.members.filter((m) => items.filter((i) => i.answerKey === m.item.answerKey).length > perAnswer).length / s.population,
    })),
  };
  return { ...draw, sha256: sha256(JSON.stringify(draw)) };
}

/** The cited value as shown: the cell as returned; a whole number with thousands separators. */
export function shownValue(value) {
  if (typeof value === 'number' && Number.isInteger(value)) return value.toLocaleString('en-US');
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return BigInt(value).toLocaleString('en-US');
  return typeof value === 'string' ? value : JSON.stringify(value);
}

/** The table header row above a table line, or `null` when the line is not in a table. */
function headerAbove(answer, lineStart) {
  const lines = answer.slice(0, lineStart).split('\n');
  lines.pop(); // the part of the unit's own line before it, which is empty at a line's start
  let header = null;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].trimStart().startsWith('|')) break;
    if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) header = lines[i];
  }
  return header;
}

/** One item, as the owner sees it. `wholeResult(run, call)` returns the kept whole result's text. */
export function ownerItem(item, wholeResult) {
  const { run, reference } = item;
  const answer = String(run.answer ?? '');
  const unit = unitsOf(answer).find((u) => reference.start >= u.start && reference.start < u.end) ?? { start: 0, end: answer.length };
  const all = resolvingReferences(answer, run.referencePattern, run.citing.accepted).filter((r) => r.start >= unit.start && r.end <= unit.end);
  let sentence = '';
  let at = unit.start;
  for (const r of all) {
    sentence += answer.slice(at, r.start);
    const value = shownValue(r.citation.valueAsReturned);
    sentence += r.start === reference.start ? `«${value}»` : value;
    at = r.end;
  }
  sentence += answer.slice(at, unit.end);
  const lineStart = answer.lastIndexOf('\n', unit.start - 1) + 1;
  const isTableLine = answer.slice(lineStart).trimStart().startsWith('|');
  const { call: position, row: rowPosition, column } = reference.citation;
  const call = run.calls[position - 1];
  const { rows } = rowsOf(wholeResult(run, position) ?? '');
  const row = rows?.[rowPosition - 1] ?? {};
  const columns = Object.keys(row);
  let shown = columns.slice(0, MAX_COLUMNS);
  if (!shown.includes(column) && columns.includes(column)) shown = [...columns.slice(0, MAX_COLUMNS - 1).filter((c) => c !== column), column].sort((a, b) => columns.indexOf(a) - columns.indexOf(b));
  return {
    id: item.id,
    question: run.question,
    header: isTableLine ? headerAbove(answer, lineStart) : null,
    sentence,
    citedCall: { number: position, tool: call?.name ?? null, arguments: call?.args ?? null },
    citedRow: { row: rowPosition, of: rows ? rows.length : null, text: `row ${rowPosition} of ${rows ? rows.length : '?'}`, column },
    thatRow: shown.map((c) => {
      const text = row[c] === null || typeof row[c] !== 'object' ? String(row[c]) : JSON.stringify(row[c]);
      return { column: c, value: text.length > MAX_VALUE_CHARS ? `${text.slice(0, MAX_VALUE_CHARS)}…` : text, cutAt120: text.length > MAX_VALUE_CHARS, cited: c === column };
    }),
    columnsNotShown: columns.length - shown.length,
    questionToOwner: 'Is the marked figure, as this sentence uses it, the value of this row and this column?',
    answers: [...HAND_READ_ANSWERS],
  };
}

/**
 * Measure 3 from the owner's answers. `handRead` is `{ sample: { sha256 }, answers: [{ id, answer, note? }] }`, the
 * draw's sha256 and one answer to an item. Refused (thrown) when it names another draw, an item not drawn, or an
 * answer outside the four. Per stratum: `different-row` over the decided items (`agrees`, `different-row`,
 * `different-meaning`); pooled per way, each stratum weighted by its population of cited figures.
 */
export function measure3(draw, handRead) {
  if (handRead?.sample?.sha256 !== draw.sha256) throw new Error(`the hand-read file names draw ${handRead?.sample?.sha256}, not ${draw.sha256}`);
  const drawn = new Set(draw.ids);
  const seen = new Set();
  for (const a of handRead.answers ?? []) {
    if (!drawn.has(a.id)) throw new Error(`the hand-read file answers ${a.id}, which was not drawn`);
    if (seen.has(a.id)) throw new Error(`the hand-read file answers ${a.id} twice`);
    if (!HAND_READ_ANSWERS.includes(a.answer)) throw new Error(`the hand-read file's answer to ${a.id} is ${JSON.stringify(a.answer)}, not one of ${HAND_READ_ANSWERS.join(', ')}`);
    seen.add(a.id);
  }
  const strataOf = (id) => { const [modelId, , way] = id.split('|'); return { modelId, way }; };
  const strata = draw.strata.map((s) => {
    const answers = handRead.answers.filter((a) => { const k = strataOf(a.id); return k.modelId === s.modelId && k.way === s.way; });
    const count = (kind) => answers.filter((a) => a.answer === kind).length;
    const decided = count('agrees') + count('different-row') + count('different-meaning');
    return {
      modelId: s.modelId, way: s.way, population: s.population, read: answers.length,
      agrees: count('agrees'), differentRow: count('different-row'), differentMeaning: count('different-meaning'), cannotTell: count('cannot-tell'),
      decided,
      wrongRowShare: decided === 0 ? null : count('different-row') / decided,
      differentMeaningShare: decided === 0 ? null : count('different-meaning') / decided,
      anyDisagreementShare: decided === 0 ? null : (count('different-row') + count('different-meaning')) / decided,
    };
  });
  const ways = [...new Set(draw.strata.map((s) => s.way))];
  const pooled = Object.fromEntries(ways.map((way) => {
    const usable = strata.filter((s) => s.way === way && s.decided > 0);
    const weight = usable.reduce((sum, s) => sum + s.population, 0);
    const pool = (key) => (weight === 0 ? null : usable.reduce((sum, s) => sum + s.population * s[key], 0) / weight);
    return [way, { strata: usable.length, wrongRowShare: pool('wrongRowShare'), differentMeaningShare: pool('differentMeaningShare'), anyDisagreementShare: pool('anyDisagreementShare'), itemsRead: strata.filter((s) => s.way === way).reduce((sum, s) => sum + s.read, 0) }];
  }));
  return { strata, pooled, itemsRead: handRead.answers.length };
}
