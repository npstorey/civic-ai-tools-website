// The words UX-2 P5 puts on the registry and the analysis page, each in one
// place (#729 words table; G0-10's research ruling, #729 comment 6690939748;
// relay 11 and relay 13). Pure, and safe in a client bundle.
//
// All RULED (the first research check, and the second, P5_words = A). The reviews line's own forms live in
// `review-summary.ts`, the data date's in `data-read-date.ts`.

/** X5's words before the model's name: the first of the registry signal's two shown lines (UX-2-FIX P3, D15). */
export const MADE_BY_LEAD = 'Made by AI-assisted analysis';

/** X5: the registry row's first signal, whole: what a screen reader reads. */
export const MADE_BY = (modelName: string): string => `${MADE_BY_LEAD} · ${modelName}`;

/** X8: a list request that failed. */
export const LIST_LOAD_FAILED = 'The analyses could not be loaded. Reloading the page tries again.';

/** X10 (G0-5 A; R1's words, relay 11): beside the integrity glance on every signed analysis. */
export const SIGNATURE_MEANING =
  'The signature shows this analysis has not changed since it was recorded. It does not show the answer is correct.';

/** S28: "record" defined once, at the first "record" a reader meets (section B). */
export const RECORD_DEFINED = 'The record is the signed package that holds this analysis.';

/** X6: the signer row. The author is the database's, unsigned; no tier until #69. */
export const SIGNED_BY = (author: string): string => `Signed by this site's key · author ${author} (GitHub)`;

/** X6: the row for a record that carries both anchors (an RFC 3161 token and a transparency-log entry). */
export const TIMESTAMPED = 'Timestamped · registered on the public transparency log';

/**
 * X6: the checks row (research check 2, C3, KEEP): `<result>` is the label
 * the integrity glance already computes (`summarizeIntegrity`).
 */
export const CHECKS = (result: string): string => `Checks: ${result}`;

// The lifecycle sentences (specification v0.1.21 sections 8.10 and 9.2, check #10), RULED.

/** The withdrawal banner when the withdrawal states no date that can be read. */
export const WITHDRAWN_UNDATED = 'This analysis was withdrawn by the author. The date of the withdrawal could not be read.';

/** The status history's row for every reinstatement the library lists as unmatched. */
export const REINSTATEMENT_UNMATCHED = "This reinstatement does not change the record's status.";

/** The record page's notice when the status history could not be read in full, whichever read failed. */
export const HISTORY_UNREADABLE_NOTICE =
  "This record's status history could not be read in full, so the status shown may be out of date.";

/** The withdraw, reinstate and publish routes' refusal (503) when the status history could not be read. */
export const HISTORY_UNREADABLE_REFUSAL =
  "This record's status history could not be read, so nothing was changed. Try again.";

/** The commitment and notebook routes' refusal (503) when a view could not carry the whole status history. */
export const HISTORY_UNREADABLE_VIEW_REFUSAL = "This record's status history could not be read. Try again.";

/** X9: the disclosure in the actions block. */
export const ABOUT_THIS_PACKAGE = 'About this package';
