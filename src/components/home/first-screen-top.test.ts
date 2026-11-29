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

interface FakeEl { name: string; height: number; parentElement: FakeEl | null; previousElementSibling: FakeEl | null }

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
    for (const el of column) { if (el === main) break; top += el.height; }
    return { top };
  },
  style: {
    setProperty: (_name: string, value: string) => { written.push(value); },
    removeProperty: () => {},
  },
};

const mutationObservers: { cb: () => void; on: unknown[] }[] = [];
const resizeObservers: { cb: () => void; on: Set<unknown> }[] = [];
Object.assign(globalThis as Record<string, unknown>, {
  window: { scrollY: 0, addEventListener() {}, removeEventListener() {} },
  MutationObserver: class {
    rec = { cb: () => {}, on: [] as unknown[] };
    constructor(cb: () => void) { this.rec.cb = cb; mutationObservers.push(this.rec); }
    observe(node: unknown) { this.rec.on.push(node); }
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
const childrenChanged = () => { for (const o of mutationObservers) if (o.on.includes(parent)) o.cb(); };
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
