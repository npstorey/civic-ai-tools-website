/**
 * Pure derivations for the query surface's mount-level configuration
 * (s6 P2, anchor #229): which presentation a mount runs, which response
 * mode it defaults to, and what those choices mean for a single run.
 *
 * Everything here is deliberately free of React and the DOM so the rules
 * can be unit-tested under `node --test` like the rest of `src/lib`. The
 * components (`QuerySurface`, `QueryForm`) and the SSE route consume these
 * instead of re-deriving the logic inline.
 *
 * Rule zero applies throughout: every default reproduces the apex demo's
 * behavior exactly. A mount that passes nothing gets the side-by-side
 * comparison, the standard response mode, and two model arms per run.
 */

import { normalizePortal } from './portal-lock.ts';

/** The two response modes the query form offers. */
export type QueryMode = 'standard' | 'notebook';

/**
 * How a mount presents the standard-mode result.
 *
 * - `'comparison'` — today's apex behavior: both arms run, side-by-side
 *   panels (stacked with the without-data panel demoted on mobile).
 * - `'answer-first'` — the `/ask` configuration (Q62 G0): the with-data
 *   answer is the page; the comparison is demoted to an expand option and
 *   the demoted runs make one model call, not two.
 */
export type QuerySurfacePresentation = 'comparison' | 'answer-first';

/**
 * Session-storage keys for the two sticky per-session choices. Both use
 * `sessionStorage` (not `localStorage`) on purpose: the stickiness is
 * per-session, mirroring the pre-existing response-mode control.
 */
export const MODE_STORAGE_KEY = 'civicaitools.notebookMode';
export const COMPARISON_STORAGE_KEY = 'civicaitools.showComparison';
/**
 * The reader's layout choice (LAYOUT-WEB W4 P1): the answer view's toggle
 * writes the chosen layout's name and version (`<name>@<version>`) here, and
 * every surface the view renders reads it, the record page included.
 */
export const LAYOUT_STORAGE_KEY = 'civicaitools.answerLayout';

/** Parse a stored response-mode choice; anything unrecognized is "no choice". */
export function parseStoredMode(raw: string | null): QueryMode | null {
  return raw === 'notebook' || raw === 'standard' ? raw : null;
}

/**
 * Parse the stored comparison-restore choice; anything unrecognized is
 * "no choice" (the mount's presentation decides).
 */
export function parseStoredComparison(raw: string | null): 'on' | 'off' | null {
  return raw === 'on' || raw === 'off' ? raw : null;
}

/**
 * The response mode the form is effectively in.
 *
 * The user's explicit, session-persisted choice (`chosen`) always wins over
 * the mount's default — a `/ask` visitor who switched to Standard stays on
 * Standard for the session even though that mount defaults to notebook.
 * When the executed-sandbox path is unavailable (`enabled: false`, i.e. the
 * visitor is not authenticated), the only runnable mode is `'standard'`,
 * whatever the mount or the stored choice says; the stored choice is
 * preserved for when it becomes available again.
 */
export function resolveEffectiveMode(opts: {
  enabled: boolean;
  chosen: QueryMode | null;
  defaultMode: QueryMode;
}): QueryMode {
  if (!opts.enabled) return 'standard';
  return opts.chosen ?? opts.defaultMode;
}

/**
 * Whether a standard-mode submit should run only the with-data arm.
 *
 * True only for an answer-first mount whose visitor has not restored the
 * comparison. On a comparison mount (the apex default) this is always
 * false — both arms run, exactly as today.
 */
export function shouldRunMcpOnly(
  presentation: QuerySurfacePresentation,
  comparisonRestored: boolean,
): boolean {
  return presentation === 'answer-first' && !comparisonRestored;
}

/**
 * Whether a streaming comparison run has produced everything it is going
 * to produce. A demoted (single-arm) run never receives a without-data
 * completion, so waiting on it would spin forever — the with-data arm is
 * the whole run. A two-arm run completes when both panels do, unchanged.
 *
 * Used by `useStreamingComparison` to settle `isLoading` and by
 * `QuerySurface` to gate the local-setup footnote (which used to assume
 * two panes).
 */
export function isComparisonRunComplete(
  mcpOnly: boolean,
  withoutMcpComplete: boolean,
  withMcpComplete: boolean,
): boolean {
  return withMcpComplete && (mcpOnly || withoutMcpComplete);
}

// --- The suggested questions, and the one-portal switch (#436) ---------------

/**
 * One suggested question under the query box (#868).
 *
 * `label`: the 2-4 words the chip shows, and its accessible name. `text`: the
 * full question a click puts in the box, which the chip carries as its
 * description.
 *
 * `portal`: the Socrata portal the question is about. A click selects it,
 * whatever this instance's default is; a suggestion with none (a Data Commons
 * question) selects '' ("All portals"). Under the lock a suggestion for any
 * other portal is hidden (`offeredExampleQueries`).
 *
 * `crossPortal`: the example asks for a comparison across two cities. A locked
 * instance queries one Socrata portal (`SITE_PORTAL_LOCKED`), so it does not
 * offer these, whatever portal one names (#436). None of today's suggestions
 * is one; the rule stays for a list that carries one.
 */
export interface ExampleQuery {
  label: string;
  text: string;
  portal?: string;
  crossPortal?: boolean;
}

/**
 * The suggested questions, in display order (#868, the owner's D1-D4). Each was
 * run on production signed out before it shipped; a Data Commons question
 * ("Cook County population") failed there and was dropped. The rodent question
 * says "Show", not "Map": the home page sends no output format, so its run has
 * no map step. The months are fixed as worded (D3).
 */
export const EXAMPLE_QUERIES: readonly ExampleQuery[] = [
  { label: 'NYC restaurant grades', text: 'Restaurant inspection grades by NYC borough', portal: 'data.cityofnewyork.us' },
  { label: 'Rodent complaints, 11211', text: 'Show the most recent rodent complaints in ZIP 11211', portal: 'data.cityofnewyork.us' },
  { label: 'Chicago crime by ward', text: 'Which Chicago ward had the most crimes in February 2026?', portal: 'data.cityofchicago.org' },
];

/**
 * The suggested questions a form offers. Unlocked, every one: the list returned
 * is `list` itself. Locked to one Socrata portal (#436), none that compares two
 * cities, and none for a portal other than `configuredPortal`, compared the way
 * the lock compares a portal (`normalizePortal`); one with no portal stays.
 * `list` is for tests; the form passes none.
 */
export function offeredExampleQueries(
  portalLocked: boolean,
  configuredPortal: string,
  list: readonly ExampleQuery[] = EXAMPLE_QUERIES,
): readonly ExampleQuery[] {
  if (!portalLocked) return list;
  const configured = normalizePortal(configuredPortal);
  return list.filter((example) => !example.crossPortal
    && (example.portal === undefined || (configured !== '' && normalizePortal(example.portal) === configured)));
}
