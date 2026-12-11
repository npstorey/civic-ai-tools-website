/**
 * The words of the reader's view of cited values (CV3a, Sprint CV-1, website #837): every reader-facing string the
 * marks, the detail, the list, the count line and the record page's mismatch line draw, in one table, keyed by the ids of
 * the ruled words (the owner's rulings of 2026-12-04/05 and the follow-up of 2026-12-06; W1 = B applied, C1.a's research
 * check rewrite applied), and of G0b's rulings (OA-1708: W20 to W28), folded in by CV3c.
 *
 * `ruled: true` is a string the owner ruled, its text as ruled. After CV3c's fold every string here is ruled
 * (`UNRULED_WORD_IDS` is empty), and `words-fold.test.ts` pins each id to its ruled text beside its ruling's key. A
 * component never writes one of these strings itself: it calls `citedWord`, so a string that is not here cannot be
 * drawn.
 *
 * A placeholder is `{name}`; `citedWord` fills each from the values handed to it, and a placeholder with no value is an
 * error, never an empty gap.
 */

export interface CitedWord {
  readonly text: string;
  readonly ruled: boolean;
  /**
   * CV3b (W16 = B): the form on a published analysis's page, where the string's "this site" reads "the site that ran
   * this question" ("This site" at a sentence's start, "The site that ran this question"), one for one. Absent: the
   * string reads the same on every surface. Runs keep "this site".
   */
  readonly published?: string;
}

/** The surface a string is drawn on: a run (live or Sandbox), or a published analysis's page (W16 = B). */
export type CitedWordSurface = 'run' | 'published';

export const CITED_WORDS = {
  /** The mark's accessible name (N_M1 = A). */
  'M1.a': { text: 'Cited value {n}: {shown}. Show where it came from.', ruled: true },

  /** The detail's heading (N_D1 = A). */
  'D1.a': { text: 'Cited value {n}', ruled: true },
  /**
   * The detail: the value as returned (W24 = C). Drawn only where the value's text differs from the text shown where the
   * detail opened: the mark's text from a mark, the list line's text (cut at 120 characters, L5) from the list (Q-B = B2).
   */
  D3: { text: 'The value the data source returned: {value}', ruled: true },
  /** The detail: where the value is (F_W6 = A). By the call's row count: many, one, or not recorded. */
  'D2.a.many': { text: 'This value is in row {row} of the {resultRows} rows returned by {callRef}, in the column named {column}.', ruled: true },
  'D2.a.one': { text: 'This value is in the one row returned by {callRef}, in the column named {column}.', ruled: true },
  'D2.a.unknown': { text: 'This value is in row {row} of the rows returned by {callRef}, in the column named {column}.', ruled: true },
  /** The detail: nothing of the row is kept (C_W11 = A). */
  'D5.A': { text: 'Only this value is kept from that row, so the row itself is not shown.', ruled: true },
  /** The detail on a run (W19 = B). */
  'D6.run': { text: 'Asking the data source again asks it now, and its rows or their order may have changed.', ruled: true },
  /** The detail on a published analysis's page (W19 = B). */
  'D6.record.A': {
    text: 'This analysis does not keep the rows the data source returned. Asking the data source again asks it now, and its rows or their order may have changed.',
    ruled: true,
  },
  'D6.where.record': { text: 'What was asked of the data source is listed under ‘D · Deliberative trace’, in the same order as the steps.', ruled: true },
  /** The detail: what a citation states and does not (F_W5 = B). */
  'D9.b': {
    text: 'This shows the value the data source returned to {callRef}. It does not show that the sentence around the value is right, that the request fits the question, or that the data is right.',
    ruled: true,
  },

  /** A call named in the detail and the list: on the record page, one step per call (W28 = A). */
  'N1.call': { text: 'step {call}', ruled: true },
  /** ...on a run, where a step is a round that can hold several calls (W15 = B). */
  'N1.round.b': { text: 'request {place} of step {round}', ruled: true },
  /** ...a call whose step the run did not record (W23 = B). */
  'N1.unplaced': { text: 'a request with no recorded step', ruled: true },

  /** The list's heading (N_L1 = A). */
  'L1.a': { text: 'Cited values', ruled: true },
  /** One entry of the list (F_W7 = A). */
  'L2.a': { text: '{n}. {shown} · {callRef} · row {row} of {resultRows} · column named {column}', ruled: true },
  'L2.a.unknown': { text: '{n}. {shown} · {callRef} · row {row} · column named {column}', ruled: true },
  /** The disclosure the list sits behind (W7 = C). */
  'L3.many': { text: 'Show {count} cited values', ruled: true },
  'L3.one': { text: 'Show 1 cited value', ruled: true },
  /** An entry marked at several places (W27 = B: on a marked entry only). */
  L4: { text: 'shown {p} times in the answer', ruled: true },
  /** A long value, cut (W28 = A). */
  L5: { text: '… cut at 120 characters', ruled: true },

  /** The count line (F_W3 = A; OA-1558 = B). */
  'C1.a.many': {
    text: '{count} values in this answer are cited. The AI named a row and a column for each, and this site wrote what was there.',
    ruled: true,
    published: '{count} values in this answer are cited. The AI named a row and a column for each, and the site that ran this question wrote what was there.',
  },
  'C1.a.one': {
    text: '1 value in this answer is cited. The AI named a row and a column, and this site wrote what was there.',
    ruled: true,
    published: '1 value in this answer is cited. The AI named a row and a column, and the site that ran this question wrote what was there.',
  },

  /** Values whose places do not hold `shown` in the answer text (contract §5 items 5 and 6; CV3b: every surface that draws marks; W22 = C). */
  'S9.many': { text: '{j} cited values are not marked in the answer text.', ruled: true },
  'S9.one': { text: '1 cited value is not marked in the answer text.', ruled: true },
  /** A Sandbox answer shown as a cell's outputs: no marks, the list (W18 = B). */
  'S11.many': { text: 'This answer is shown as the notebook\'s output, so its {count} cited values are not marked. They are listed here.', ruled: true },
  'S11.one': { text: 'This answer is shown as the notebook\'s output, so its 1 cited value is not marked. It is listed here.', ruled: true },

  // --- CV3b: the move to the step ------------------------------------------------------------------------------------
  /** The detail's move, on the record page: one step per call (W28 = A). */
  'D7.call': { text: 'Show step {call}', ruled: true },
  /** ...on a run, where a step is a round that can hold several calls (W15 = B). */
  'D7.round.b': { text: 'Show request {place} of step {round}', ruled: true },
  /** ...a call whose step the run did not record (W23 = B). */
  'D7.unplaced': { text: 'Show this request', ruled: true },
  /**
   * The finished live answer's steps, when the answer has cited values (CV3a's flag 4): each step a round, headed as the
   * running step list heads it, so "request {place} of step {round}" names a step the reader sees. The base's label
   * (W28 = A).
   */
  'N2.step': { text: 'Step {round}', ruled: true },
  /** ...and the finished card's refinement lines in the same numbering (the step named by N1.*; W28 = A, W26 = B). */
  'N2.refined': { text: 'Refined from {callRef}', ruled: true },
  'N2.refined.long': { text: 'Refined from {callRef} — the AI is iterating on its request to get better data', ruled: true },

  // --- CV3b: the citing step's own words ---------------------------------------------------------------------------
  /** The citing call's step label (N_S1 = B). */
  'S1.b': { text: 'Naming the values to cite', ruled: true },
  /** The citing call's streaming progress line (contract §4.9: drafted from S4.b and S5.b; W28 = A). */
  'S1.progress': { text: 'Naming values in the data for this site to write into the answer', ruled: true },
  /** The citing step's line by its outcome (W10 = A, F_W10 = B; W17 = B on a finished live card). */
  'X1.a.all.many': {
    text: 'This site read {k} values from the data returned.',
    ruled: true,
    published: 'The site that ran this question read {k} values from the data returned.',
  },
  'X1.a.all.one': {
    text: 'This site read 1 value from the data returned.',
    ruled: true,
    published: 'The site that ran this question read 1 value from the data returned.',
  },
  /** ...refused (W20 = B). */
  'X1.a.none.b': {
    text: 'No value is cited: this site could not read any row and column the AI named.',
    ruled: true,
    published: 'No value is cited: the site that ran this question could not read any row and column the AI named.',
  },
  /**
   * A partly-accepted step (D8 = A: the record states the outcome and no counts, so {k} and {j} are not known; the
   * page counts {m} from the request the record keeps; W21 = B).
   */
  'X1.a.part.many': {
    text: 'This site read some of the {m} values the AI named, not all. It could not read the others.',
    ruled: true,
    published: 'The site that ran this question read some of the {m} values the AI named, not all. It could not read the others.',
  },
  /** ...where a step is a round, on a run's surfaces only (W21 = B). */
  'X1.a.part.many.round': {
    text: 'This site read some of the {m} values the AI named, not all. It could not read the others.',
    ruled: true,
  },

  /** The answer's author line when it has cited values (W8 = B, C_W8 = A). */
  'S7.b.many': { text: 'Answer, written by the AI ({modelName}), with {count} values written by {instance}', ruled: true },
  'S7.b.one': { text: 'Answer, written by the AI ({modelName}), with 1 value written by {instance}', ruled: true },

  // --- CV3b2: the citing call's purpose phrase, its summary clause, and the record page's note under F ----------------
  /**
   * The citing call's purpose phrase (N_S4 = B): the reason the loop records on the call, which the step view's sentence
   * and the card's reason line read. The step's chip on a finished live answer (S3) reads S1.b, the step label.
   */
  'S4.b': { text: 'to name the values it cites', ruled: true },
  /** The citing call's clause in the summary sentence "Using {dataset}, the AI {action}, then {action}." (N_S5 = B). */
  'S5.b': {
    text: 'named values in the data for this site to write into the answer',
    ruled: true,
    published: 'named values in the data for the site that ran this question to write into the answer',
  },
  /** The note under section F on the record page, where the site changed the AI's text (W12 = B, C_W12 = B). */
  'S8.b.many': {
    text: 'This site set {count} cited values into this text. The AI\'s text as written is not kept in this analysis.',
    ruled: true,
    published: 'The site that ran this question set {count} cited values into this text. The AI\'s text as written is not kept in this analysis.',
  },
  'S8.b.one': {
    text: 'This site set 1 cited value into this text. The AI\'s text as written is not kept in this analysis.',
    ruled: true,
    published: 'The site that ran this question set 1 cited value into this text. The AI\'s text as written is not kept in this analysis.',
  },
  /** ...where the site changed the text and nothing is cited (a reference it could not resolve was taken out). */
  'S8.d': {
    text: 'This text is the AI\'s, with changes by this site. The AI\'s text as written is not kept in this analysis.',
    ruled: true,
    published: 'This text is the AI\'s, with changes by the site that ran this question. The AI\'s text as written is not kept in this analysis.',
  },
  /** ...then the first 12 hex digits of the text as written's hash, `output.written_hash` (F_W12_hash = B). */
  'S8.hash.b': { text: 'Its hash: {hash12}', ruled: true },

  /** The citation block, renamed with the setting on (W2_heading = A, contract Q2). */
  'W2.author': { text: 'Analysis citation, assembled by {instance}', ruled: true },
  'W2.heading': { text: 'Analysis citation', ruled: true },

  // --- CV3c: the hold (W25) ----------------------------------------------------------------------------------------
  /**
   * The progress line while the answering turn is held under the citing step (CV2; the seat's 7599135226), moved into
   * this table with its bytes unchanged (W25, either option). `HELD_ANSWER_PROGRESS` reads it from here.
   */
  'held.line': { text: 'Writing the answer…', ruled: true },
  /**
   * The annotation under the held line (W25 = B), where the run's citing step read at least one value before the
   * answering turn (the seat's Q-A = A2); the base's annotation stands under the held line otherwise.
   */
  'held.annotation': { text: 'The AI is writing its answer. This site then writes in the cited values.', ruled: true },
} as const satisfies Record<string, CitedWord>;

export type CitedWordId = keyof typeof CITED_WORDS;

/** The ids no card ruled: empty after CV3c's fold, and `words-fold.test.ts` keeps it so. */
export const UNRULED_WORD_IDS: readonly CitedWordId[] = (Object.keys(CITED_WORDS) as CitedWordId[]).filter((id) => !CITED_WORDS[id].ruled);

/**
 * The string `id` with each `{name}` filled from `values`, in its published form on a published analysis's page (W16 =
 * B). Throws on a placeholder with no value.
 */
export function citedWord(id: CitedWordId, values: Readonly<Record<string, string | number>> = {}, surface: CitedWordSurface = 'run'): string {
  const word: CitedWord = CITED_WORDS[id];
  const text = surface === 'published' && word.published !== undefined ? word.published : word.text;
  // A name may hold digits after its first letter (S8.hash.b's `{hash12}`).
  return text.replace(/\{([A-Za-z][A-Za-z0-9]*)\}/g, (_whole, name: string) => {
    if (!Object.hasOwn(values, name)) throw new Error(`citedWord ${id}: no value for {${name}}`);
    return String(values[name]);
  });
}
