// CV3c (Sprint CV-1, website #837; contract §16.1 and §16.3 (a), §6.3 item 1): the words table after the fold of G0b's
// rulings. Every id of `CITED_WORDS` is pinned here: ruled, and its text and its published form equal to the ruled text,
// written out below beside the key of the ruling that settled it. The table and this list hold the same ids, both ways:
// an id added to the table and not here fails, and so does an id here the table no longer has.
//
// WHERE THE RULINGS ARE. G0 (the owner's rulings of 2026-12-04/05, the follow-up of 2026-12-06, OA-1557/1558) and G0b
// (OA-1708: W20 = B, W21 = B, W22 = C, W23 = B, W24 = C, W25 = B, W26 = B, W27 = B, W28 = A). W16 = B gives the
// published form on a published analysis's page.
//
// SHAPED TO FAIL. Before the fold 15 ids are unruled, 9 texts differ from their ruled text, and the hold's two strings
// are not in the table, so each test below fails at an assertion.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';

interface Word { text: string; ruled: boolean; published?: string }
// By a variable: the table is read as data, so an id this list names and the table lacks is a failure, not a type error.
const WORDS_MODULE: string = './words.ts';
const { CITED_WORDS, UNRULED_WORD_IDS } = (await import(WORDS_MODULE)) as { CITED_WORDS: Record<string, Word>; UNRULED_WORD_IDS: readonly string[] };

const THIS = 'the site that ran this question';

/** Every id, its ruled text, its published form where it has one, and the ruling that settled it. */
const RULED: Record<string, { ruling: string; text: string; published?: string }> = {
  'M1.a': { ruling: 'N_M1 = A', text: 'Cited value {n}: {shown}. Show where it came from.' },
  'D1.a': { ruling: 'N_D1 = A', text: 'Cited value {n}' },
  D3: { ruling: 'W24 = C', text: 'The value the data source returned: {value}' },
  'D2.a.many': { ruling: 'W6 = A; F_W6 = A', text: 'This value is in row {row} of the {resultRows} rows returned by {callRef}, in the column named {column}.' },
  'D2.a.one': { ruling: 'W6 = A; F_W6 = A', text: 'This value is in the one row returned by {callRef}, in the column named {column}.' },
  'D2.a.unknown': { ruling: 'W6 = A; F_W6 = A', text: 'This value is in row {row} of the rows returned by {callRef}, in the column named {column}.' },
  'D5.A': { ruling: 'W11 = A; C_W11 = A', text: 'Only this value is kept from that row, so the row itself is not shown.' },
  'D6.run': { ruling: 'W19 = B', text: 'Asking the data source again asks it now, and its rows or their order may have changed.' },
  'D6.record.A': {
    ruling: 'W19 = B',
    text: 'This analysis does not keep the rows the data source returned. Asking the data source again asks it now, and its rows or their order may have changed.',
  },
  'D6.where.record': { ruling: 'W19 = B', text: 'What was asked of the data source is listed under ‘D · Deliberative trace’, in the same order as the steps.' },
  'D9.b': {
    ruling: 'W5 = B; F_W5 = B',
    text: 'This shows the value the data source returned to {callRef}. It does not show that the sentence around the value is right, that the request fits the question, or that the data is right.',
  },
  'N1.call': { ruling: 'W28 = A', text: 'step {call}' },
  'N1.round.b': { ruling: 'W15 = B', text: 'request {place} of step {round}' },
  'N1.unplaced': { ruling: 'W23 = B', text: 'a request with no recorded step' },
  'L1.a': { ruling: 'W2 = A; N_L1 = A', text: 'Cited values' },
  'L2.a': { ruling: 'W7 = C; F_W7 = A', text: '{n}. {shown} · {callRef} · row {row} of {resultRows} · column named {column}' },
  'L2.a.unknown': { ruling: 'W7 = C; F_W7 = A', text: '{n}. {shown} · {callRef} · row {row} · column named {column}' },
  'L3.many': { ruling: 'W7 = C', text: 'Show {count} cited values' },
  'L3.one': { ruling: 'W7 = C', text: 'Show 1 cited value' },
  L4: { ruling: 'W27 = B', text: 'shown {p} times in the answer' },
  L5: { ruling: 'W28 = A', text: '… cut at 120 characters' },
  'C1.a.many': {
    ruling: 'W2 = A; W3 = A; F_W3 = A; OA-1558 = B; W16 = B',
    text: '{count} values in this answer are cited. The AI named a row and a column for each, and this site wrote what was there.',
    published: `{count} values in this answer are cited. The AI named a row and a column for each, and ${THIS} wrote what was there.`,
  },
  'C1.a.one': {
    ruling: 'W2 = A; W3 = A; F_W3 = A; OA-1558 = B; W16 = B',
    text: '1 value in this answer is cited. The AI named a row and a column, and this site wrote what was there.',
    published: `1 value in this answer is cited. The AI named a row and a column, and ${THIS} wrote what was there.`,
  },
  'S9.many': { ruling: 'W22 = C', text: '{j} cited values are not marked in the answer text.' },
  'S9.one': { ruling: 'W22 = C', text: '1 cited value is not marked in the answer text.' },
  'S11.many': { ruling: 'W18 = B', text: 'This answer is shown as the notebook\'s output, so its {count} cited values are not marked. They are listed here.' },
  'S11.one': { ruling: 'W18 = B', text: 'This answer is shown as the notebook\'s output, so its 1 cited value is not marked. It is listed here.' },
  'D7.call': { ruling: 'W28 = A', text: 'Show step {call}' },
  'D7.round.b': { ruling: 'W15 = B', text: 'Show request {place} of step {round}' },
  'D7.unplaced': { ruling: 'W23 = B', text: 'Show this request' },
  'N2.step': { ruling: 'W28 = A', text: 'Step {round}' },
  'N2.refined': { ruling: 'W28 = A', text: 'Refined from {callRef}' },
  'N2.refined.long': { ruling: 'W26 = B', text: 'Refined from {callRef} — the AI is iterating on its request to get better data' },
  'S1.b': { ruling: 'N_S1 = B', text: 'Naming the values to cite' },
  'S1.progress': { ruling: 'W28 = A', text: 'Naming values in the data for this site to write into the answer' },
  'X1.a.all.many': {
    ruling: 'W10 = A; W16 = B',
    text: 'This site read {k} values from the data returned.',
    published: 'The site that ran this question read {k} values from the data returned.',
  },
  'X1.a.all.one': {
    ruling: 'W10 = A; W16 = B',
    text: 'This site read 1 value from the data returned.',
    published: 'The site that ran this question read 1 value from the data returned.',
  },
  'X1.a.none.b': {
    ruling: 'W20 = B',
    text: 'No value is cited: this site could not read any row and column the AI named.',
    published: `No value is cited: ${THIS} could not read any row and column the AI named.`,
  },
  'X1.a.part.many': {
    ruling: 'W21 = B',
    text: 'This site read some of the {m} values the AI named, not all. It could not read the others.',
    published: 'The site that ran this question read some of the {m} values the AI named, not all. It could not read the others.',
  },
  'X1.a.part.many.round': { ruling: 'W21 = B', text: 'This site read some of the {m} values the AI named, not all. It could not read the others.' },
  'S7.b.many': { ruling: 'W8 = B; C_W8 = A', text: 'Answer, written by the AI ({modelName}), with {count} values written by {instance}' },
  'S7.b.one': { ruling: 'W8 = B; C_W8 = A', text: 'Answer, written by the AI ({modelName}), with 1 value written by {instance}' },
  'S4.b': { ruling: 'N_S4 = B', text: 'to name the values it cites' },
  'S5.b': {
    ruling: 'N_S5 = B; W16 = B',
    text: 'named values in the data for this site to write into the answer',
    published: `named values in the data for ${THIS} to write into the answer`,
  },
  'S8.b.many': {
    ruling: 'W12 = B; C_W12 = B; W16 = B',
    text: 'This site set {count} cited values into this text. The AI\'s text as written is not kept in this analysis.',
    published: 'The site that ran this question set {count} cited values into this text. The AI\'s text as written is not kept in this analysis.',
  },
  'S8.b.one': {
    ruling: 'W12 = B; C_W12 = B; W16 = B',
    text: 'This site set 1 cited value into this text. The AI\'s text as written is not kept in this analysis.',
    published: 'The site that ran this question set 1 cited value into this text. The AI\'s text as written is not kept in this analysis.',
  },
  'S8.d': {
    ruling: 'W12 = B; C_W12 = B; W16 = B',
    text: 'This text is the AI\'s, with changes by this site. The AI\'s text as written is not kept in this analysis.',
    published: `This text is the AI's, with changes by ${THIS}. The AI's text as written is not kept in this analysis.`,
  },
  'S8.hash.b': { ruling: 'W12 = B; C_W12 = B; F_W12_hash = B', text: 'Its hash: {hash12}' },
  'W2.author': { ruling: 'W2_heading = A', text: 'Analysis citation, assembled by {instance}' },
  'W2.heading': { ruling: 'W2_heading = A', text: 'Analysis citation' },
  // The hold (W25): its line, moved into the table with its bytes unchanged (either option kept it), and B's annotation.
  'held.line': { ruling: 'W25 = B (the line, either option)', text: 'Writing the answer…' },
  'held.annotation': { ruling: 'W25 = B', text: 'The AI is writing its answer. This site then writes in the cited values.' },
};

test('CV3c §16.3 (a) (red): every id of the words table is ruled, and its text and published form are the ruled ones', () => {
  const wrong: string[] = [];
  for (const [id, want] of Object.entries(RULED)) {
    const got = CITED_WORDS[id];
    if (got === undefined) { wrong.push(`${id}: not in the table`); continue; }
    if (got.ruled !== true) wrong.push(`${id}: not ruled`);
    if (got.text !== want.text) wrong.push(`${id} (${want.ruling}): text ${JSON.stringify(got.text)}, ruled ${JSON.stringify(want.text)}`);
    if (got.published !== want.published) wrong.push(`${id} (${want.ruling}): published ${JSON.stringify(got.published)}, ruled ${JSON.stringify(want.published)}`);
  }
  assert.deepEqual(wrong, [], wrong.join('\n'));
});

test('CV3c §16.3 (a) (red): the table holds exactly the ruled ids, and none is unruled', () => {
  const table = Object.keys(CITED_WORDS).sort();
  const ruled = Object.keys(RULED).sort();
  assert.deepEqual(table.filter((id) => !(id in RULED)), [], 'ids in the table that no ruling here names');
  assert.deepEqual(ruled.filter((id) => !(id in CITED_WORDS)), [], 'ruled ids the table does not hold');
  assert.deepEqual([...UNRULED_WORD_IDS], [], 'UNRULED_WORD_IDS is empty after the fold');
});
