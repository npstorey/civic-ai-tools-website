/**
 * The words of the reader's view of cited values (CV3a, Sprint CV-1, website #837): every reader-facing string the
 * marks, the detail, the list, the count line and the record page's mismatch line draw, in one table, keyed by the ids of
 * the ruled words (the owner's rulings of 2026-12-04/05 and the follow-up of 2026-12-06; W1 = B applied, C1.a's research
 * check rewrite applied).
 *
 * `ruled: true` is a string the owner ruled, its text as ruled. `ruled: false` is a string no card asked about (the
 * contract's §4.9 "no card" rows), its text as drafted, to be pictured and ruled at G0b; the fold changes this file
 * alone. A component never writes one of these strings itself: it calls `citedWord`, so a string that is not here cannot
 * be drawn.
 *
 * A placeholder is `{name}`; `citedWord` fills each from the values handed to it, and a placeholder with no value is an
 * error, never an empty gap.
 */

export interface CitedWord {
  readonly text: string;
  readonly ruled: boolean;
}

export const CITED_WORDS = {
  /** The mark's accessible name (N_M1 = A). */
  'M1.a': { text: 'Cited value {n}: {shown}. Show where it came from.', ruled: true },

  /** The detail's heading (N_D1 = A). */
  'D1.a': { text: 'Cited value {n}', ruled: true },
  /** The detail: the value as returned. */
  D3: { text: 'As the data source returned it: {value}', ruled: false },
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

  /** A call named in the detail and the list: on the record page, one step per call. */
  'N1.call': { text: 'step {call}', ruled: false },
  /** ...on a run, where a step is a round that can hold several calls (W15 = B). */
  'N1.round.b': { text: 'request {place} of step {round}', ruled: true },
  /** ...a call whose step the run did not record. */
  'N1.unplaced': { text: 'a request listed after the steps', ruled: false },

  /** The list's heading (N_L1 = A). */
  'L1.a': { text: 'Cited values', ruled: true },
  /** One entry of the list (F_W7 = A). */
  'L2.a': { text: '{n}. {shown} · {callRef} · row {row} of {resultRows} · column named {column}', ruled: true },
  'L2.a.unknown': { text: '{n}. {shown} · {callRef} · row {row} · column named {column}', ruled: true },
  /** The disclosure the list sits behind (W7 = C). */
  'L3.many': { text: 'Show {count} cited values', ruled: true },
  'L3.one': { text: 'Show 1 cited value', ruled: true },
  /** An entry with several places. */
  L4: { text: 'shown {p} times in the answer', ruled: false },
  /** A long value, cut. */
  L5: { text: '… cut at 120 characters', ruled: false },

  /** The count line (F_W3 = A; OA-1558 = B). */
  'C1.a.many': { text: '{count} values in this answer are cited. The AI named a row and a column for each, and this site wrote what was there.', ruled: true },
  'C1.a.one': { text: '1 value in this answer is cited. The AI named a row and a column, and this site wrote what was there.', ruled: true },

  /** The record page: values whose places do not hold `shown` in the answer text (contract §5 items 5 and 6). */
  'S9.many': { text: '{j} cited values in this analysis do not match its answer text, so they are not marked.', ruled: false },
  'S9.one': { text: '1 cited value in this analysis does not match its answer text, so it is not marked.', ruled: false },
} as const satisfies Record<string, CitedWord>;

export type CitedWordId = keyof typeof CITED_WORDS;

/** The ids no card asked about: their text is the draft's, to be ruled at G0b. */
export const UNRULED_WORD_IDS: readonly CitedWordId[] = (Object.keys(CITED_WORDS) as CitedWordId[]).filter((id) => !CITED_WORDS[id].ruled);

/** The string `id` with each `{name}` filled from `values`. Throws on a placeholder with no value. */
export function citedWord(id: CitedWordId, values: Readonly<Record<string, string | number>> = {}): string {
  return CITED_WORDS[id].text.replace(/\{([A-Za-z]+)\}/g, (_whole, name: string) => {
    if (!Object.hasOwn(values, name)) throw new Error(`citedWord ${id}: no value for {${name}}`);
    return String(values[name]);
  });
}
