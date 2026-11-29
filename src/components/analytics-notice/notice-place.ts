/** S4 W2d: a typed stub for the red commit; the fix states ND-2 A's placement rules. */
export const STEP_ASIDE_SELECTOR = '';
export const DOCKED_BAR_SELECTOR = '';
export const QUESTION_BOX_SELECTOR = '';
export const WIDE_FROM = 640;
export function footGap(windowWidth: number): number {
  return windowWidth >= WIDE_FROM ? 24 : 16;
}
export interface PlaceInput {
  windowWidth: number;
  windowHeight: number;
  noticeHeight: number;
  boxBottom: number | null;
  barTop: number | null;
}
export type Place = { place: 'fixed'; bottom: number } | { place: 'flow' };
export function decidePlace({ windowWidth }: PlaceInput): Place {
  return { place: 'fixed', bottom: footGap(windowWidth) };
}
export function focusOverlap(_focused: { top: number; bottom: number; left: number; right: number }, _notice: { top: number; bottom: number; left: number; right: number }): number {
  return 0;
}
