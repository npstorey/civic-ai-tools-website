/**
 * Every reader-facing sentence of the plain map, in one place (OF3b, Sprint OF-1, website #810): the count line (W7),
 * the no-map sentences (W8), the table's caption, the plot's alternative text and the save action (W9), the run's lines
 * (W10), the step the map's rows came from (O1, OF3-FX3), the record page's lines (W11), and the menu's two reason
 * lines (C3 = A, K3 = A).
 *
 * THE WORDS. As ruled: W3 ("the AI") and W4 ("rows") applied, W5 = A ("mapped" everywhere; "points" only for the map's
 * own limit). The owner's rulings of the three-card set (website #810, 7175769495) are folded: C1 = A (W8's first
 * reason), C2a = A (the record page's added line, retired by OF3-FX3 when the record page came to draw the map, the
 * owner's ruling 7245134216), C2b = A (the record page's count line is W7 in full), C2c = A (the
 * number rule below) and C2d = B (the over-cap sentence). The seat ruled the Compare and Sandbox reason lines
 * (7172716367) and the summary clause with no dataset (7175461805).
 *
 * THE NUMBER RULE (C2c = A). Each noun, and the verb that goes with it, follows the number in front of it. In
 * "{drawn} of {returned} rows" that number is {returned}. Every sentence here that carries a count builds it through
 * `counted`, which applies the rule, so a form cannot be written twice. A count is written with the en-US grouping
 * ("1,203"), as the cap is ("1,000").
 *
 * Pure, with no import: the loop's prose (`streaming.ts`), the steps (`answer-view/steps.ts`), the menu and the map
 * part all read it, and it reads none of them.
 */

/** The most points a plain map draws (C4 = A). `plain-map.ts` re-exports it; the cap's sentences state it from here. */
export const MAP_POINT_CAP = 1000;

const number = (n: number): string => n.toLocaleString('en-US');
/** The cap as the sentences write it: "1,000". */
const CAP = number(MAP_POINT_CAP);

/** The number rule (C2c = A): `n` and then the words that follow it, singular for 1 and plural otherwise. */
export function counted(n: number, one: string, many: string): string {
  return `${number(n)} ${n === 1 ? one : many}`;
}

/** The record's counts, as the sentences read them. */
export interface MapCountsWords {
  returned: number;
  drawn: number;
  withoutLocation: number;
  beyondCap: number;
}

/** Why no map was drawn, as the record states it. */
export type NoMapReasonWords = 'no-result-named' | 'no-location-columns' | 'no-located-rows' | 'result-failed';

// --- W7: the count line (the map part and, C2b = A, the record page) -------------------------------------------------

/**
 * W7. Normal: "{drawn} of {returned} rows mapped; {withoutLocation} had no location.", the second clause only when it is
 * not 0. Over the cap (C2d = B): "{drawn} of {returned} rows mapped. Of the rows with a location, the map shows the
 * first 1,000 the data source returned. {beyondCap} more rows with a location are not shown. The rows not shown may
 * come from other places or dates. {withoutLocation} had no location.", the last sentence only when it is not 0.
 */
export function mapCountLine(counts: MapCountsWords): string {
  const head = `${number(counts.drawn)} of ${counted(counts.returned, 'row', 'rows')} mapped`;
  if (counts.beyondCap === 0) {
    return counts.withoutLocation > 0 ? `${head}; ${number(counts.withoutLocation)} had no location.` : `${head}.`;
  }
  return [
    `${head}.`,
    `Of the rows with a location, the map shows the first ${CAP} the data source returned.`,
    `${counted(counts.beyondCap, 'more row with a location is not shown', 'more rows with a location are not shown')}.`,
    'The rows not shown may come from other places or dates.',
    ...(counts.withoutLocation > 0 ? [`${number(counts.withoutLocation)} had no location.`] : []),
  ].join(' ');
}

// --- W8: no map (the checker's forms; C1 = A for the first) -----------------------------------------------------------

/** W8's sentence for a reason; `returned` is the rows the named call returned, which `no-located-rows` reads. */
export function noMapSentence(why: NoMapReasonWords, returned?: number): string {
  // Named `why`, not `reason`: this repository reserves `reason` for a recorded call's phrase (reason-phrase-readers.test.ts).
  switch (why) {
    case 'no-result-named':
      return 'No map: the AI did not make a choice this site could use.';
    case 'no-location-columns':
      return 'No map: the data chosen for the map has no location column.';
    case 'no-located-rows':
      if (returned === undefined || returned === 0) return 'No map: the data chosen for the map returned no rows.';
      if (returned === 1) return 'No map: the one row returned had no location.';
      return `No map: none of the ${counted(returned, 'row', 'rows')} had a location.`;
    case 'result-failed':
      return 'No map: the data for the map did not arrive or could not be read.';
  }
}

// --- W9: the table, the plot's alternative text, the save action -------------------------------------------------------

/** W9's caption: "The {drawn} mapped rows from {dataset}". */
export function mapCaption(drawn: number, dataset: string): string {
  return `The ${counted(drawn, 'mapped row', 'mapped rows')} from ${dataset}`;
}

/** W9's alternative text: "Map of {drawn} points from {dataset}.", then "{withoutLocation} rows had no location." when not 0. */
export function mapAltText(drawn: number, withoutLocation: number, dataset: string): string {
  const first = `Map of ${counted(drawn, 'point', 'points')} from ${dataset}.`;
  return withoutLocation > 0 ? `${first} ${counted(withoutLocation, 'row', 'rows')} had no location.` : first;
}

/** W9's save action (the file is the map data as the record keeps it). */
export const MAP_DATA_DOWNLOAD = 'Download map data';

/**
 * The table's column headings, and the two lines under the table that say what "Label" and "Row" hold (the seat's
 * 7225128356, from the words check's replacement lines; "Latitude" and "Longitude" stay as built).
 */
export const MAP_TABLE_HEADINGS = { row: 'Row', name: 'Label', latitude: 'Latitude', longitude: 'Longitude' } as const;

/** Under the table: "Label: the value in the {column} column. The AI chose that column." */
export function mapLabelLine(column: string): string {
  return `Label: the value in the ${column} column. The AI chose that column.`;
}

/** Under the table: "Row: its place in the {returned} rows the data source returned, counting from 1." (rule C2c). */
export function mapRowLine(returned: number): string {
  return `Row: its place in the ${counted(returned, 'row', 'rows')} the data source returned, counting from 1.`;
}

/** A row's empty label value (the ORCH's proposal, ruled by the seat, 7225128356; Appendix B's words for an absent value). */
export const MAP_VALUE_NOT_STATED = 'not stated';

// --- W10: the run's lines --------------------------------------------------------------------------------------------

/** W10, while the step runs. */
export const MAP_STEP_RUNNING = 'Choosing what to map';

/** W10, in the steps list: "This site mapped {drawn} of {returned} rows from {dataset}". */
export function mapStepLine(drawn: number, returned: number, dataset: string): string {
  return `This site mapped ${number(drawn)} of ${counted(returned, 'row', 'rows')} from ${dataset}`;
}

/**
 * OF4 finding 1 (website #810, criterion 6): a map step whose choice the site refused, in the steps list. Every refused
 * choice reads it, whatever the refusal's reason: the record states each present call's outcome, not its reason.
 * S12 as ruled (G0b, OA-1703: G0B_S12 = A).
 */
export const MAP_STEP_REFUSED = 'This site did not map this choice. It named data the site could not use.';

/**
 * OF4 finding 1: an accepted map step a later accepted choice replaced, in the steps list. Only the last accepted choice
 * is the run's map, and only its step reads W10's line. S11 as ruled (G0b, OA-1703).
 */
export const MAP_STEP_REPLACED = 'A later choice replaced this one.';

/**
 * W10, in the summary sentence: "…, then chose rows from {dataset} for this site to map."; with no dataset or resource
 * named, "…, then chose rows for this site to map." (the seat, 7175461805).
 */
export function mapSummaryClause(dataset: string | undefined): string {
  return dataset !== undefined ? `chose rows from ${dataset} for this site to map` : 'chose rows for this site to map';
}

// --- W11: the record page ----------------------------------------------------------------------------------------------

// --- O1: the step the map's rows came from (OF3-FX3; the owner's OA-1337, D1 = A) --------------------------------------

/**
 * O1, on the run's map part and the record page's alike. Under a drawn map's count line: "The mapped rows come from step
 * {n}, which returned {returned} rows." ("The mapped row comes from …" when the map drew one row). Under a "No map"
 * sentence from an accepted choice (no location column; no located rows): "The data chosen for the map comes from step
 * {n}, which returned {returned} rows." {n} is the step a reader finds: the record page's "Step {n}" and the run's card
 * {n}, which both number every call from 1. {returned} follows the number rule (C2c = A) through `counted`.
 *
 * CV3c3 (website #837; the seat's R1 of F1, 7654664437): where the run's steps are numbered by round (a live answer
 * with cited values), the caller passes the call's name as the marks give it (`callRefText`: "request {place} of step
 * {round}", or "a request with no recorded step") in place of {n}, and the sentence reads "… come from request 4 of
 * step 2, which returned …". A number reads "step {n}", as before.
 */
export function mapSourceStepLine(kind: 'drawn' | 'none', step: number | string, returned: number, drawn = 0): string {
  const from = `${typeof step === 'number' ? `step ${step}` : step}, which returned ${counted(returned, 'row', 'rows')}`;
  if (kind === 'none') return `The data chosen for the map comes from ${from}.`;
  return drawn === 1 ? `The mapped row comes from ${from}.` : `The mapped rows come from ${from}.`;
}

/** W11: "Output format: Map", from the format's own name. */
export function recordFormatLine(label: string): string {
  return `Output format: ${label}`;
}

// --- OF4: the button that opens the map on the map provider's site (website #810; contract section 5) ------------------
//
// Every sentence below is G0b's ruled text (the owner's OA-1703, 2026-12-11), byte for byte: S1 to S6 of the ruled
// words, which name the provider by `MAP_PROVIDER_NAME`.

/** The map provider's name, where the reader reads it (G0b, OA-1703). */
export const MAP_PROVIDER_NAME = 'Squidmaps';

/** S1, the button. */
export const MAP_OPEN_BUTTON = `Open this map on ${MAP_PROVIDER_NAME}`;

/** S3, the button while a send is open, disabled. */
export const MAP_OPENING = 'Opening…';

/**
 * S2's first sentence, the line under the button: what a click sends. It is a link to the privacy page's statement about
 * this send (S10), at `MAP_SEND_PRIVACY_HREF`.
 */
export const MAP_OPEN_LINE_SEND = `This sends ${MAP_PROVIDER_NAME} the points and labels shown here, not the question.`;

/**
 * S2's second to fourth sentences: how long the map lasts there (G0B_S2_LIFETIME = B), then who can see it meanwhile
 * (the owner's OA-1704, worded by OA-1709).
 */
export const MAP_OPEN_LINE_LIFETIME = `The map there is temporary unless you save it to an account on ${MAP_PROVIDER_NAME}. ${MAP_PROVIDER_NAME} sets how long it lasts. Anyone with the ${MAP_PROVIDER_NAME} link can see the map until it expires.`;

/** S2 whole, as a reader reads it: the linked sentence, then the other three. */
export const MAP_OPEN_LINE = `${MAP_OPEN_LINE_SEND} ${MAP_OPEN_LINE_LIFETIME}`;

/**
 * The id of the privacy page's statement about this send (S10, "Who receives what"), which the page also gives that
 * statement as its anchor, so S2's first sentence can link to it.
 */
export const MAP_SEND_STATEMENT_ID = 'recipient-map-provider';

/**
 * Where S2's first sentence links: the privacy page, at S10. A path on this site, as the answer view's other privacy
 * links are (`ConsentStep.tsx`, `statement.ts`'s `links.privacy`): `/privacy` is served on both hosts of the split
 * topology (`DUAL_SERVED_PATHS`, `host-routing.ts`), so the link stays on the host that rendered it.
 */
export const MAP_SEND_PRIVACY_HREF = `/privacy#${MAP_SEND_STATEMENT_ID}`;

/** S4, beside the button after the provider's limit refusal. */
export const MAP_OPEN_BUSY = `${MAP_PROVIDER_NAME} cannot make another map for this site right now. Try again later.`;

/** S5, beside the button after any other failure. */
export const MAP_OPEN_FAILED = `The map could not be opened on ${MAP_PROVIDER_NAME}. Try again later.`;

/** S6, a live answer whose kept map the site no longer holds. In that state it stands in for the button and S2 (card 4 = A). */
export const MAP_OPEN_SWEPT = `This site no longer keeps a copy of this map to send to ${MAP_PROVIDER_NAME}.`;

// --- The menu's reason lines (C3 = A, K3 = A; the seat's 7172716367) --------------------------------------------------

/** Compare's reason while a map format is chosen; the compare route's refusal says the same (`streaming.ts`). */
export const MAP_COMPARE_REASON = 'Not offered while a map format is chosen. Switch Output format to Auto to compare.';
/** A map format's reason in a Sandbox session. */
export const MAP_SANDBOX_REASON = 'Not offered in a Sandbox session. Switch Session type to Standard to use a map.';
/** The cap, stated where the format is described (C4's note; the seat's 7175128278). */
export const MAP_CAP_LINE = `The map shows at most ${CAP} points.`;
