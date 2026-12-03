/**
 * Where the analytics notice sits (S4 W2d, npstorey/civic-ai-tools#335; ND-2 A's five conditions), as rules over
 * measured boxes, so a test can drive them with numbers and the browser measurement reads the same rules.
 *
 *   1. Fixed at the lower left only where it is clear of the question box: its height at most the window's height, less
 *      its foot gap, less the bottom of the composer's bar, harness trigger included (the seat's P2, hub #335 comment
 *      7255884183), or of the where-line under it, whichever is lower (D1 = B, the owner's ruling on the notice
 *      placement memo; `clearOf`). Otherwise it sits in the flow, above `<main>`. A page with no question box: fixed.
 *      The place is decided again when a line it clears enters or leaves the page (S4 W2F, F1; `placeIsStale`): on a
 *      first visit the where-line enters after the notice's first decision.
 *   2. A focused control is never under it: while fixed, the page keeps a foot margin and a scroll padding as tall as the
 *      notice, and a focus under it is scrolled clear (`AnalyticsNotice`).
 *   3. Not over the first-consent card: it steps aside while the card is in the page (NB-2 C).
 *   4. It steps aside while a pause prompt asks (the prompt is in the page only while its hold is open and unanswered),
 *      and returns after it only if still unanswered, as after the card (D2 = B). Returning above the docked bar over the
 *      pause's step card, the page scrolls the card clear above it (S4 W2F, F2; `returnScroll`).
 *   5. While the question box is docked, its foot sits its gap above the docked bar's top. The docked bar, and the
 *      menu that opens from it, stack above the notice (S4 W2F, F2; `globals.css`).
 * The gap is 24 px from 640 px wide, 16 px below; so are the side gutters (the pictures' geometry).
 */

/** What the notice steps aside for: the first-consent card (NB-2 C) and an asking pause prompt (condition 4). */
export const STEP_ASIDE_SELECTOR = '[data-consent-card], [data-part="consent-pause-prompt"]';

/**
 * The first-consent card alone (NB-2 C): after it the notice returns only if still unanswered, so an answer's
 * confirmation shown when the card appears ends there (W2d fix round 1).
 */
export const CONSENT_CARD_SELECTOR = '[data-consent-card]';

/** The docked composer's bar (sticky at the window's foot from the send that starts a run). */
export const DOCKED_BAR_SELECTOR = '.composer--docked > .composer-bar';

/** The question box before it docks: the composer's bar, harness trigger included. */
export const QUESTION_BOX_SELECTOR = '[data-part="composer"]:not(.composer--docked) > [data-part="composer-bar"]';

/** The where-line under the question box before it docks ("Where your question goes…"). */
export const WHERE_LINE_SELECTOR = '[data-part="composer"]:not(.composer--docked) [data-part="where-this-question-goes"]';

/**
 * What a fixed notice clears (D1 = B): the foot of the last line it must leave clear, the question box's bar or the
 * where-line under it, whichever is lower; `null` with no question box (or docked). A page that shows no where-line
 * clears the bar alone.
 */
export function clearOf(page: Pick<Document, 'querySelector'>): number | null {
  const box = page.querySelector(QUESTION_BOX_SELECTOR);
  if (!box) return null;
  const boxBottom = box.getBoundingClientRect().bottom;
  const where = page.querySelector(WHERE_LINE_SELECTOR);
  return where ? Math.max(boxBottom, where.getBoundingClientRect().bottom) : boxBottom;
}

export const WIDE_FROM = 640;

export function footGap(windowWidth: number): number {
  return windowWidth >= WIDE_FROM ? 24 : 16;
}

export interface PlaceInput {
  windowWidth: number;
  windowHeight: number;
  /** The notice's height, measured fixed and out of the flow. */
  noticeHeight: number;
  /**
   * The foot, in the window, of the last line under the question box a fixed notice must clear (`clearOf`: the bar or
   * the where-line, whichever is lower), or `null` with no question box (or docked).
   */
  boxBottom: number | null;
  /** The docked bar's top in the window, or `null` when not docked. */
  barTop: number | null;
}

export type Place = { place: 'fixed'; bottom: number } | { place: 'flow' };

export function decidePlace({ windowWidth, windowHeight, noticeHeight, boxBottom, barTop }: PlaceInput): Place {
  const gap = footGap(windowWidth);
  if (barTop !== null) return { place: 'fixed', bottom: Math.max(gap, windowHeight - barTop + gap) };
  if (boxBottom === null) return { place: 'fixed', bottom: gap };
  return noticeHeight <= windowHeight - gap - boxBottom ? { place: 'fixed', bottom: gap } : { place: 'flow' };
}

/**
 * The lines a place decision reads (`clearOf`), as the page stood (S4 W2F, F1): whether the question box (undocked) and
 * the where-line under it were in the page.
 */
export interface PageLines {
  box: boolean;
  where: boolean;
}

export function pageLines(page: Pick<Document, 'querySelector'>): PageLines {
  return { box: page.querySelector(QUESTION_BOX_SELECTOR) !== null, where: page.querySelector(WHERE_LINE_SELECTOR) !== null };
}

/**
 * Whether a place decided over the page as it stood (`decided`) is stale now (`now`), so the notice decides it again:
 * a line it clears entered or left the page (S4 W2F, F1: on a first visit the where-line enters after the consent and
 * routing reads answer, which is after the first decision). A line that only moves is not: the question box grows as
 * the reader types, and a notice that moved into the flow mid-question would move the box under the reader's hands.
 */
export function placeIsStale(decided: PageLines, now: PageLines): boolean {
  return decided.box !== now.box || decided.where !== now.where;
}

/** The pause's step card in the run's steps (`ConsentStep`, place "steps"): what a returning notice keeps clear (F2). */
export const STEP_CARD_SELECTOR = '[data-part="consent-step"][data-consent-place="steps"]';

/**
 * That card while it waits for its answer after the hold, its buttons showing (S4 W4-B, K8 = A): `ConsentStep` sets
 * `data-awaits-answer` on its root then. Below `WIDE_FROM` an unanswered notice steps aside for it, and returns once the
 * card is answered or stops waiting.
 */
export const STEP_CARD_WAITING_SELECTOR = `${STEP_CARD_SELECTOR}[data-awaits-answer]`;

/** A box in the window. */
export interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** The cards whose box meets the notice's (S4 W2F, F2). */
export function cardsUnder(cards: Box[], notice: Box): Box[] {
  return cards.filter((c) => c.left < notice.right && c.right > notice.left && c.top < notice.bottom && c.bottom > notice.top);
}

/** Space kept between a step card's foot and the returned notice's top (as `ConsentStep` keeps above the docked bar). */
export const RETURN_GAP = 12;

/**
 * How far the window scrolls when the notice returns above the docked bar (condition 4, D2 = B) over a pause's step
 * card (S4 W2F, F2): far enough that each card it lands on ends `RETURN_GAP` above the notice's top, and never so far
 * that a card's top passes under the header (`top`, the header's foot in the window). 0 when no card meets the notice.
 * The notice does not move; the page does, as it does for a focus that lands under the notice (condition 2). Where the
 * scroll cannot clear the card (no room under the header, or the docked bar leaves the window's foot and takes the
 * notice with it), `AnalyticsNotice` puts the page back where it was.
 */
export function returnScroll(cards: Box[], notice: Box, top: number): number {
  const met = cardsUnder(cards, notice);
  if (met.length === 0) return 0;
  const clear = Math.max(...met.map((c) => c.bottom - notice.top + RETURN_GAP));
  const room = Math.min(...met.map((c) => c.top - top - RETURN_GAP));
  return Math.max(0, Math.min(clear, room));
}

/** How far a focused box must move up to clear the notice's box (0 when they do not meet). */
export function focusOverlap(
  focused: { top: number; bottom: number; left: number; right: number },
  notice: { top: number; bottom: number; left: number; right: number },
): number {
  if (focused.right <= notice.left || focused.left >= notice.right) return 0;
  if (focused.bottom <= notice.top || focused.top >= notice.bottom) return 0;
  return focused.bottom - notice.top;
}
