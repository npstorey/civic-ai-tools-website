/**
 * The home page's first screen: its top, in page coordinates, handed to the stylesheet as `--home-first-screen-top`
 * (UX-2-FIX P3 fix round 1, #790 S17), and kept true (S4 W2d, criterion B9, Seat ruling 7079543946).
 *
 * The top is re-read when the window changes size, when anything above `<main>` changes size, and when an element is
 * added above `<main>` or removed from there after the first read: the analytics notice in the flow, the
 * running-unsigned banner, or anything a later change puts there. Before B9 only the elements present at the first read
 * were observed (`page.tsx:70` at `04c99df`), so one added after it moved the first screen without a re-read.
 *
 * A style write, not React state: nothing re-renders. Returns the cleanup, which also removes the property.
 */
export function watchFirstScreenTop(el: HTMLElement): () => void {
  const place = () => el.style.setProperty('--home-first-screen-top', `${el.getBoundingClientRect().top + window.scrollY}px`);
  place();
  const resized = new ResizeObserver(place);
  const main = el.closest('main');
  const observeAbove = () => {
    resized.disconnect();
    for (let above = main?.previousElementSibling; above; above = above.previousElementSibling) resized.observe(above);
  };
  observeAbove();
  // An element added above `<main>`, or removed from there: observe the new set and read the top again.
  const parent = main?.parentElement ?? null;
  const added =
    typeof MutationObserver === 'undefined' || parent === null
      ? null
      : new MutationObserver(() => {
          observeAbove();
          place();
        });
  if (added !== null && parent !== null) added.observe(parent, { childList: true });
  window.addEventListener('resize', place);
  return () => {
    resized.disconnect();
    added?.disconnect();
    window.removeEventListener('resize', place);
    el.style.removeProperty('--home-first-screen-top');
  };
}
