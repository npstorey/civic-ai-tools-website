/**
 * S4 W2d, B9: a typed stub for the red commit, holding the base's rule unchanged (`page.tsx:64-77` at `04c99df`): the
 * top is re-read on a resize of the window or of an element above `<main>` present at the first read, and nothing
 * else. The fix re-reads it when an element is added above `<main>` or removed from there.
 */
export function watchFirstScreenTop(el: HTMLElement): () => void {
  const place = () => el.style.setProperty('--home-first-screen-top', `${el.getBoundingClientRect().top + window.scrollY}px`);
  place();
  const observer = new ResizeObserver(place);
  for (let above = el.closest('main')?.previousElementSibling; above; above = above.previousElementSibling) observer.observe(above);
  window.addEventListener('resize', place);
  return () => {
    observer.disconnect();
    window.removeEventListener('resize', place);
    el.style.removeProperty('--home-first-screen-top');
  };
}
