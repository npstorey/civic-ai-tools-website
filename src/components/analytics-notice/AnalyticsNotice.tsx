'use client';

/**
 * The analytics notice shown when the site loads (S4 W2d, npstorey/civic-ai-tools#335; the owner's note on G0-5,
 * criteria N1 to N6, the second sitting's NA-2 B, NE-2 A, ND-2 A, ND-X-2 A, ND-M-2 B, ND-H-2 A and NB-2 C).
 *
 * WHAT IT SAYS. About analytics only (NE-2 A), naming the service the statement in force names (N3; `AnalyticsSite`).
 *   - Asking, for every service since S4 W4 (K1 = B; Google Analytics and Plausible): S145, S50, S81, the equal pair S54
 *     and S55, then S53 drawn lighter with S132 beside it, and S52. After Allow: S56, S58, S53; after Don't allow: S150,
 *     S58, S53. On Plausible, Don't allow also stops its loaded script (`stopsPlausible`).
 *   - Telling (kept, taken by no service since K1 = B): S145, S49, the equal pair S53 "Hide this message" and S59
 *     "Turn analytics off", then the links S51 and S52. After the off: S60, S58, S53.
 * "Data source settings" opens Settings on its Analytics tab (NE-2's link target, as drawn).
 *
 * WHEN IT SHOWS. Rendered by the root layout on every page of a site with analytics configured, after hydration, while
 * this browser's memory (`analytics-memory-store`) holds neither a hide nor an answer. Only S53 and an answer remove it:
 * no click elsewhere, no Escape, no timer (ND-X-2 A). An answer's confirmation stays on this page until S53 or a load;
 * on the asking form it confirms the stored answer, so a later change in Settings' Analytics tab shows here (S4 W4 A3).
 *
 * WHERE. `notice-place.ts`'s rules, applied here by its own observers with style writes, not React state: a measuring
 * pass (fixed and hidden), then fixed at the lower left or in the flow above `<main>`, decided again when a line it
 * clears enters or leaves the page; hidden while the first-consent card or an asking pause prompt is in the
 * page; lifted above the docked bar, and stacked under it and what opens from it. While fixed the page keeps a foot
 * margin and a scroll padding as tall as the notice, and a focus that lands under it is scrolled clear; returning above
 * the docked bar over a pause's step card, the page scrolls the card clear (S4 W2F). It takes no focus when it appears,
 * has no backdrop, and sits under any dialog's backdrop.
 */
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { noticeShowsFor } from '@/lib/analytics-notice';
import { ANALYTICS_NOTICE_TEXT, SETTINGS_ANALYTICS_HREF } from '@/lib/sources/copy';
import {
  flushPlausibleAfterOff,
  setGoogleAnalyticsDisabled,
  stopsPlausible,
  useAnalyticsMemory,
  writeAnalyticsMemory,
} from './analytics-memory-store';
import { useAnalyticsSite } from './AnalyticsSiteProvider';
import {
  cardsUnder,
  clearOf,
  CONSENT_CARD_SELECTOR,
  decidePlace,
  DOCKED_BAR_SELECTOR,
  focusOverlap,
  footGap,
  pageLines,
  placeIsStale,
  returnScroll,
  STEP_ASIDE_SELECTOR,
  STEP_CARD_SELECTOR,
  STEP_CARD_WAITING_SELECTOR,
  WIDE_FROM,
  type PageLines,
} from './notice-place';

type Answered = 'off' | 'allow' | 'deny' | null;

// --- Stepping aside (conditions 3 and 4): read from the page, so neither the card nor the pause changes ---------------

const asideListeners = new Set<() => void>();
let asideObserver: MutationObserver | null = null;

/** What the notice steps aside for now: the first-consent card, an asking pause prompt, or nothing. */
type Aside = 'card' | 'prompt' | null;

/** The window's width, or `null` where there is none to read. */
function windowWidth(): number | null {
  const width = typeof window === 'undefined' ? undefined : window.innerWidth;
  return typeof width === 'number' && Number.isFinite(width) ? width : null;
}

function readAside(): Aside {
  if (typeof document === 'undefined') return null;
  try {
    if (document.querySelector(CONSENT_CARD_SELECTOR) !== null) return 'card';
    if (document.querySelector(STEP_ASIDE_SELECTOR) !== null) return 'prompt';
    // S4 W4-B, K8 = A: below the notice's phone breakpoint, a pause's step card still waiting for its answer after the
    // hold counts as the prompt, so an unanswered notice comes back once the card is answered, not over its buttons.
    // At WIDE_FROM and above nothing changes (D2 = B), and the notice's place is not decided here (D1 = B).
    const width = windowWidth();
    return width !== null && width < WIDE_FROM && document.querySelector(STEP_CARD_WAITING_SELECTOR) !== null ? 'prompt' : null;
  } catch {
    return null;
  }
}

function notifyAside(): void {
  for (const l of asideListeners) l();
}

function subscribeAside(listener: () => void): () => void {
  asideListeners.add(listener);
  if (asideObserver === null && typeof MutationObserver !== 'undefined' && typeof document !== 'undefined' && document.body) {
    asideObserver = new MutationObserver(notifyAside);
    // K8 = A: the waiting card's attribute comes and goes on an element already in the page.
    asideObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-awaits-answer'] });
    // K8 = A: crossing WIDE_FROM reads again.
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('resize', notifyAside);
  }
  return () => {
    asideListeners.delete(listener);
    if (asideListeners.size === 0 && asideObserver !== null) {
      asideObserver.disconnect();
      asideObserver = null;
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') window.removeEventListener('resize', notifyAside);
    }
  };
}

/** Whether the notice steps aside now, and for what: the first-consent card or an asking pause prompt in the page. */
export function useStepAside(): Aside {
  return useSyncExternalStore(subscribeAside, readAside, () => null);
}

// --- The words -----------------------------------------------------------------------------------------------------

/** "… Data source settings …" with the link in its place (S81, S58): the sentence split around the link text. */
function WithSettingsLink({ sentence }: { sentence: string }) {
  const link = ANALYTICS_NOTICE_TEXT.link;
  const at = sentence.indexOf(link);
  if (at < 0) return <>{sentence}</>;
  return (
    <>
      {sentence.slice(0, at)}
      <Link href={SETTINGS_ANALYTICS_HREF}>{link}</Link>
      {sentence.slice(at + link.length)}
    </>
  );
}

export default function AnalyticsNotice() {
  const site = useAnalyticsSite();
  const memory = useAnalyticsMemory(site);
  const aside = useStepAside();
  const [answered, setAnswered] = useState<Answered>(null);
  const ref = useRef<HTMLElement | null>(null);
  /** The notice stepped aside since it was last placed: its next placement is a return (condition 4). */
  const steppedAside = useRef(false);
  const headingId = useId();

  // NB-2 C and D2 = B: after the first-consent card, and after a pause prompt, the notice returns only if it is still
  // unanswered. An answer given on this page is stored, so when the card or a prompt shows, its confirmation ends: from
  // then on the memory decides, and it holds the answer (W2d fix round 1 for the card; fix round 2 for the prompt, the
  // owner's D2 = B; each measured coming back in headless Chrome, both forms). An unanswered notice steps aside for
  // either and returns after it (condition 4).
  if (aside !== null && answered !== null) setAnswered(null);

  const known = site !== null && memory !== undefined;
  const shows = known && (answered !== null ? memory?.hidden !== true : noticeShowsFor(memory ?? null));
  const visible = shows && aside === null;

  // Placement (ND-2 A): written to the element, re-read on resize, scroll, a docked bar's coming and going, a line it
  // clears entering or leaving the page (S4 W2F, F1), and focus.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof window === 'undefined') return;
    const root = document.documentElement;
    const body = document.body;
    const prior = { scroll: root.style.scrollPaddingBottom, pad: body.style.paddingBottom };
    let frame = 0;
    let recheck = 0;
    let placed: 'fixed' | 'flow' | 'measure' = 'measure';
    /** The lines the last decision read, as the page then stood (`pageLines`). */
    let decidedLines: PageLines | null = null;
    const clearPage = () => {
      root.style.scrollPaddingBottom = prior.scroll;
      body.style.paddingBottom = prior.pad;
    };
    const barTop = () => {
      const bar = document.querySelector(DOCKED_BAR_SELECTOR);
      return bar ? bar.getBoundingClientRect().top : null;
    };
    const keepClear = () => {
      if (placed !== 'fixed') return clearPage();
      const height = el.getBoundingClientRect().height;
      const bottom = parseFloat(el.style.bottom || '0') || 0;
      root.style.scrollPaddingBottom = `${Math.ceil(height + bottom + 8)}px`;
      // The foot margin lets the page's last content scroll clear of a notice fixed at the window's foot. While the box
      // is docked the notice rides above the docked bar, and at the page's end the bar (sticky) leaves the window's foot
      // and the notice goes with it: a margin there is blank space under the page that clears nothing (fix round 1, (b)).
      body.style.paddingBottom = barTop() === null ? `${Math.ceil(height + footGap(window.innerWidth))}px` : prior.pad;
    };
    // While docked the bar can move (sticky, at the page's end): only the lift is re-read on a scroll.
    const onScroll = () => {
      if (placed !== 'fixed') return;
      const top = barTop();
      if (top === null) return;
      el.style.bottom = `${Math.max(footGap(window.innerWidth), window.innerHeight - top + footGap(window.innerWidth))}px`;
      keepClear();
    };
    // S4 W2F, F2: returning above the docked bar over a pause's step card (its after-hold buttons), the page is scrolled
    // so the card sits clear above the notice; the notice keeps its place. A scroll that frees the sticky bar moves the
    // notice with it, so the cards are measured again after each step. The card can still change after the return (the
    // run's end draws its after-hold buttons), so until the notice next steps aside, a card that moves or grows in the
    // page is kept clear again; a scroll of the reader's own moves no card in the page and scrolls nothing.
    let watchCards = false;
    let cardsAt: number | null = null;
    const cardsFoot = () => {
      const feet = Array.from(document.querySelectorAll(STEP_CARD_SELECTOR), (card) => card.getBoundingClientRect().bottom + window.scrollY);
      return feet.length ? Math.max(...feet) : null;
    };
    const cardBoxes = () => Array.from(document.querySelectorAll(STEP_CARD_SELECTOR), (card) => card.getBoundingClientRect());
    const keepCardsClear = () => {
      const header = document.querySelector('header')?.getBoundingClientRect();
      const top = header && header.bottom > 0 ? header.bottom : 0;
      const start = window.scrollY;
      for (let i = 0; i < 3; i += 1) {
        const by = returnScroll(cardBoxes(), el.getBoundingClientRect(), top);
        if (by <= 0.5) break;
        const y = window.scrollY;
        window.scrollBy({ top: by, behavior: 'instant' as ScrollBehavior });
        if (window.scrollY === y) break;
        onScroll();
      }
      // A card still under the notice (no room under the header, or the bar left the window's foot and took the notice
      // with it): the page goes back to where it was, rather than move for nothing.
      if (window.scrollY !== start && cardsUnder(cardBoxes(), el.getBoundingClientRect()).length > 0) {
        window.scrollTo({ top: start, behavior: 'instant' as ScrollBehavior });
        onScroll();
      }
    };
    const watchedCards = () => {
      if (!watchCards || placed !== 'fixed' || barTop() === null) return;
      const at = cardsFoot();
      if (at === cardsAt || (at !== null && cardsAt !== null && Math.abs(at - cardsAt) <= 0.5)) return;
      cardsAt = at;
      keepCardsClear();
    };
    let returning = false;
    const settle = () => {
      const decided = decidePlace({
        windowWidth: window.innerWidth,
        windowHeight: window.innerHeight,
        noticeHeight: el.getBoundingClientRect().height,
        boxBottom: clearOf(document),
        barTop: barTop(),
      });
      placed = decided.place;
      el.dataset.place = decided.place;
      el.style.bottom = decided.place === 'fixed' ? `${decided.bottom}px` : '';
      keepClear();
      decidedLines = pageLines(document);
      if (returning) {
        returning = false;
        if (decided.place === 'fixed' && barTop() !== null) {
          keepCardsClear();
          watchCards = true;
          cardsAt = cardsFoot();
        }
      }
    };
    // Measured fixed and out of the flow, after the page has laid itself out without it (two frames: the page re-reads
    // its first screen's top in the frame after the change).
    const measure = () => {
      cancelAnimationFrame(frame);
      placed = 'measure';
      el.dataset.place = 'measure';
      el.style.bottom = `${footGap(window.innerWidth)}px`;
      clearPage();
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(settle);
      });
    };
    // Condition 2: a focus that lands under the fixed notice is scrolled clear (the sticky foot link moves only with a scroll).
    // The docked bar and what opens from it stack above the notice (S4 W2F), so a focus there is never under it: scrolling
    // for it moved the bar, its menu and the notice together, and a press on a menu item landed on whatever followed.
    const onFocus = (event: FocusEvent) => {
      if (placed !== 'fixed') return;
      const target = event.target as Element | null;
      if (!target || typeof target.getBoundingClientRect !== 'function' || el.contains(target)) return;
      if (typeof target.closest === 'function' && target.closest(DOCKED_BAR_SELECTOR) !== null) return;
      for (let i = 0; i < 3; i += 1) {
        const overlap = focusOverlap(target.getBoundingClientRect(), el.getBoundingClientRect());
        if (overlap <= 0) return;
        window.scrollBy({ top: overlap + 8, behavior: 'instant' as ScrollBehavior });
      }
    };
    let docked = barTop() !== null;
    const observer = new MutationObserver(() => {
      const now = barTop() !== null;
      if (now !== docked) {
        docked = now;
        measure();
        return;
      }
      // S4 W2F, F1: the page changed. Once a frame, if a line the notice clears entered or left the page since the last
      // decision, the place is decided again: at once while fixed (already out of the flow, so nothing to measure
      // without it, and no frame hidden), and by the same path as a resize from the flow.
      if (recheck !== 0) return;
      recheck = requestAnimationFrame(() => {
        recheck = 0;
        if (placed === 'measure' || decidedLines === null) return;
        if (placeIsStale(decidedLines, pageLines(document))) {
          if (placed === 'fixed') settle();
          else measure();
          return;
        }
        watchedCards();
      });
    });
    if (!visible) {
      if (aside !== null) steppedAside.current = true;
      clearPage();
      return;
    }
    returning = steppedAside.current;
    steppedAside.current = false;
    measure();
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('focusin', onFocus);
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(recheck);
      observer.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('focusin', onFocus);
      clearPage();
    };
  }, [visible, answered, memory?.hidden, aside]);

  if (!known || !shows || site === null) return null;
  const T = ANALYTICS_NOTICE_TEXT;
  const hide = () => writeAnalyticsMemory(site.service, site.form, { hidden: true });
  const answer = (value: 'off' | 'allow' | 'deny') => {
    writeAnalyticsMemory(site.service, site.form, { answer: value });
    // S4 W4-B (the deny fix inside K1 = B): Plausible's Don't allow stops its loaded script as the off does.
    if (stopsPlausible(site.service, value)) flushPlausibleAfterOff();
    if (site.service === 'google-analytics') setGoogleAnalyticsDisabled(site.id, value !== 'allow');
    setAnswered(value);
  };

  let body;
  if (answered !== null) {
    // S4 W4 A3: on the asking form the confirmation follows the stored answer, so a later answer given in Settings'
    // Analytics tab (which writes only the stored answer) is the one confirmed here: S56 after Allow, S150 after Don't
    // allow. Whether the notice shows, and where, is unchanged (D1 = B, D2 = B): `answered` still decides that.
    const stored = memory?.answer;
    const confirmed = site.form === 'asks' && (stored === 'allow' || stored === 'deny') ? stored : answered;
    // S56 names the service, as S50 does (the owner's gate, OA-1379, G18 B); S60 keeps the holder.
    const done = confirmed === 'off' ? T.offDone(site.holder) : confirmed === 'allow' ? T.allowDone(site.name) : T.dontAllowDone(site.name);
    body = (
      <>
        <p data-part="analytics-notice-done">{done}</p>
        <p>
          <WithSettingsLink sentence={T.changeDone} />
        </p>
        <div className="analytics-notice-actions">
          <button type="button" className="analytics-notice-button" onClick={hide}>
            {T.hide}
          </button>
        </div>
      </>
    );
  } else if (site.form === 'tells') {
    body = (
      <>
        <p>{T.tells(site.holder)}</p>
        <div className="analytics-notice-actions">
          <button type="button" className="analytics-notice-button" onClick={hide}>
            {T.hide}
          </button>
          <button type="button" className="analytics-notice-button" onClick={() => answer('off')}>
            {T.turnOff}
          </button>
        </div>
        <p className="analytics-notice-links">
          <Link href={SETTINGS_ANALYTICS_HREF}>{T.link}</Link>
          <a href="/privacy">{T.privacy}</a>
        </p>
      </>
    );
  } else {
    body = (
      <>
        <p>{T.asks(site.name)}</p>
        <p>
          <WithSettingsLink sentence={T.change} />
        </p>
        <div className="analytics-notice-actions">
          <button type="button" className="analytics-notice-button" onClick={() => answer('allow')}>
            {T.allow}
          </button>
          <button type="button" className="analytics-notice-button" onClick={() => answer('deny')}>
            {T.dontAllow}
          </button>
        </div>
        <p className="analytics-notice-hide">
          <button type="button" className="analytics-notice-lighter" onClick={hide}>
            {T.hide}
          </button>{' '}
          <span>{T.hideMeans(site.name)}</span>
        </p>
        <p className="analytics-notice-links">
          <a href="/privacy">{T.privacy}</a>
        </p>
      </>
    );
  }

  return (
    <section
      ref={ref}
      className="analytics-notice"
      data-analytics-notice=""
      data-form={site.form}
      data-place="measure"
      aria-labelledby={headingId}
      hidden={aside !== null}
    >
      <h2 id={headingId} className="analytics-notice-heading">
        {T.heading}
      </h2>
      {body}
    </section>
  );
}
