// S4 W2d, criterion B9 (Seat ruling 7079543946; npstorey/civic-ai-tools#335): whatever is placed above `<main>`, or
// removed from there, after the page has loaded re-reads the home page's first-screen top.
//
// WHAT IS DRIVEN. The real `watchFirstScreenTop` (`first-screen-top.ts`, the home page's effect), on a page modelled
// here: a column holding the header, then `<main>` with the first screen at its top, so the first screen's top is the
// sum of the heights above `<main>`. The browser's two observers are modelled as the browser delivers them: a
// `MutationObserver` is told of a child added to or removed from the node it observes, a `ResizeObserver` of a change
// in the size of an element it observes.
//
// WHAT MAKES IT ABLE TO FAIL. The analytics notice is added after the first read, as it is in a browser (it renders
// after hydration). Before B9 only the elements present at the first read were observed (`page.tsx:70` at `04c99df`),
// so the insertion, the notice's later growth and its removal each leave the first screen's height as it was. The same
// sequence is measured in headless Chrome in W2d's evidence.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';

// FIX ROUND 1 (B9 at load). The notice measures itself fixed (out of the flow) and then settles into the flow by an
// attribute write, at the same size. The browser tells a `MutationObserver` of that only if it observes the notice's
// attributes, and tells a `ResizeObserver` nothing, since the size did not change. Measured in headless Chrome at 390 by
// 844: the first screen's top read 185.9 px while `<main>` sat at 454.3 px, in 4 of 6 loads. So an element above
// `<main>` here may be out of the flow (`inFlow: false`, as a fixed element), and an attribute change is delivered only
// to an observer that asked for attributes on that element.

interface FakeEl { name: string; height: number; inFlow?: boolean; parentElement: FakeEl | null; previousElementSibling: FakeEl | null }

const column: FakeEl[] = [];
const parent: FakeEl = { name: 'column', height: 0, parentElement: null, previousElementSibling: null };
const relink = () => column.forEach((el, i) => { el.parentElement = parent; el.previousElementSibling = i > 0 ? column[i - 1] : null; });
const header: FakeEl = { name: 'header', height: 64, parentElement: null, previousElementSibling: null };
const main: FakeEl = { name: 'main', height: 0, parentElement: null, previousElementSibling: null };
column.push(header, main);
relink();

const written: string[] = [];
const screen = {
  closest: (selector: string) => (selector === 'main' ? main : null),
  getBoundingClientRect: () => {
    let top = 0;
    for (const el of column) { if (el === main) break; if (el.inFlow !== false) top += el.height; }
    return { top };
  },
  style: {
    setProperty: (_name: string, value: string) => { written.push(value); },
    removeProperty: () => {},
  },
};

interface Observed { node: unknown; childList?: boolean; attributes?: boolean; attributeFilter?: string[]; subtree?: boolean }
const mutationObservers: { cb: () => void; on: Observed[] }[] = [];
const resizeObservers: { cb: () => void; on: Set<unknown> }[] = [];
Object.assign(globalThis as Record<string, unknown>, {
  window: { scrollY: 0, addEventListener() {}, removeEventListener() {} },
  MutationObserver: class {
    rec = { cb: () => {}, on: [] as Observed[] };
    constructor(cb: () => void) { this.rec.cb = cb; mutationObservers.push(this.rec); }
    observe(node: unknown, options: Omit<Observed, 'node'> = {}) { this.rec.on.push({ node, ...options }); }
    disconnect() { this.rec.on.length = 0; }
  },
  ResizeObserver: class {
    rec = { cb: () => {}, on: new Set<unknown>() };
    constructor(cb: () => void) { this.rec.cb = cb; resizeObservers.push(this.rec); }
    observe(node: unknown) { this.rec.on.add(node); }
    disconnect() { this.rec.on.clear(); }
  },
});
/** The browser tells the observers of `parent` that its children changed. */
const childrenChanged = () => { for (const o of mutationObservers) if (o.on.some((x) => x.node === parent && x.childList)) o.cb(); };
/**
 * The browser tells the observers of `el`'s attributes that `name` changed: an observer of `el` itself, or of an
 * ancestor with `subtree`, that asked for attributes (and, with a filter, for this one).
 */
const attributeChanged = (el: FakeEl, name: string) => {
  const within = (node: unknown) => { for (let p: FakeEl | null = el.parentElement; p; p = p.parentElement) if (p === node) return true; return false; };
  for (const o of mutationObservers) {
    if (o.on.some((x) => x.attributes && (!x.attributeFilter || x.attributeFilter.includes(name)) && (x.node === el || (x.subtree && within(x.node))))) o.cb();
  }
};
/** The browser tells the observers of `el` that its size changed. */
const resized = (el: FakeEl) => { for (const o of resizeObservers) if (o.on.has(el)) o.cb(); };

const { watchFirstScreenTop } = (await import('./first-screen-top.ts')) as { watchFirstScreenTop: (el: unknown) => () => void };

test('B9: an element added above <main> after load, grown, then removed, each re-read the first screen\'s top', () => {
  const stop = watchFirstScreenTop(screen);
  assert.equal(written.at(-1), '64px', 'premise: the first read counts the header');

  const notice: FakeEl = { name: 'notice', height: 120, parentElement: null, previousElementSibling: null };
  column.splice(column.indexOf(main), 0, notice);
  relink();
  childrenChanged();
  assert.equal(written.at(-1), '184px', 'added above <main> after load: the first screen\'s top was not read again');

  notice.height = 200;
  resized(notice);
  assert.equal(written.at(-1), '264px', 'grown after it was added: not read again');

  column.splice(column.indexOf(notice), 1);
  relink();
  childrenChanged();
  assert.equal(written.at(-1), '64px', 'removed from above <main>: not read again');
  stop();
});

test('B9 at load: the notice added out of the flow (measuring, fixed), then settling into the flow at the same size, re-reads the first screen\'s top', () => {
  const stop = watchFirstScreenTop(screen);
  assert.equal(written.at(-1), '64px', 'premise: the first read counts the header');

  const notice: FakeEl = { name: 'notice', height: 268, inFlow: false, parentElement: null, previousElementSibling: null };
  column.splice(column.indexOf(main), 0, notice);
  relink();
  childrenChanged();
  assert.equal(written.at(-1), '64px', 'premise: a notice out of the flow does not move the first screen');

  // The notice's placement settles: it writes `data-place="flow"` and is laid out in the flow, its size unchanged, so
  // no ResizeObserver is told.
  notice.inFlow = true;
  attributeChanged(notice, 'data-place');
  assert.equal(written.at(-1), '332px', 'the notice settled into the flow above <main>: the first screen\'s top was not read again');

  // And back out of the flow (a resize that lets it be fixed): read again.
  notice.inFlow = false;
  attributeChanged(notice, 'data-place');
  assert.equal(written.at(-1), '64px', 'the notice left the flow: the first screen\'s top was not read again');

  column.splice(column.indexOf(notice), 1);
  relink();
  childrenChanged();
  stop();
});
