// S4 W2d (npstorey/civic-ai-tools#335): the analytics notice's rules, its names, its place and the privacy page's
// statements of it.
//
// WHAT IS DRIVEN. The real modules: the memory's rules (`analytics-notice.ts`; ND-M-2 B, ND-X-2 A, NA-2 B), the names
// the root layout hands the client from the statement in force (`analytics-notice-site.ts`; criterion N3), the
// placement rules (`notice-place.ts`; ND-2 A, read in a browser as well), and the privacy page's sections
// (`buildPrivacySections`; S76, S77, S78, S83; criterion N4's "named on the privacy page").
//
// WHAT MAKES EACH ABLE TO FAIL.
//   - Six months is read at one day either side: a one-year period fails the "after" case, a three-month one the
//     "before" case. A memory written for the other service must read as absent.
//   - N3 is driven with both services: a name fixed to "Plausible" fails the Google Analytics case ("Google").
//   - The placement figures are the production read at W2d's G0 (`civicaitools.org`, main `32a541a`): at 1,280 by 800
//     the composer bar ends at 456.1 px, at 390 by 844 at 524.5 px (the seat's P2: the whole bar). The asking notice
//     (338 px) must fall to the flow at both; the telling one (240 px) must stay fixed.
//   - S83 is read with two hosts and with one: a sentence shown on every site fails the second.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { registerSurfaceHooks, SRC } from '../components/sources/surface-test-harness.ts';

registerSurfaceHooks({ 'next/script': 'export default function Script() { return null; }' });

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const memory = await load('lib/analytics-notice.ts');
const site = await load('lib/analytics-notice-site.ts');
const place = await load('components/analytics-notice/notice-place.ts');
const facts = await load('lib/privacy-facts.ts');
const { ENV_SPEC } = (await import(pathToFileURL(path.join(SRC, '..', 'scripts', 'preflight-env.mjs')).href)) as { ENV_SPEC: { name: string }[] };

const KEY = 'civicaitools.analyticsNotice';
const T0 = Date.UTC(2026, 10, 29, 12, 0, 0);
const DAY = 24 * 60 * 60 * 1000;
const SIX_MONTHS_ON = Date.UTC(2027, 4, 29, 12, 0, 0);
const stored = (value: Record<string, unknown>) => JSON.stringify({ v: 1, at: T0, ...value });

// --- The memory (ND-M-2 B, ND-X-2 A, NA-2 B) ---------------------------------------------------------------------------

test('S76 key: the memory is kept under civicaitools.analyticsNotice', () => {
  assert.equal(memory.ANALYTICS_NOTICE_KEY, KEY);
});

test('ND-M-2 B: a hide is remembered for six months, read one day either side of the period', () => {
  const raw = stored({ service: 'plausible', hidden: true });
  assert.deepEqual(memory.readAnalyticsMemory?.(raw, 'plausible', SIX_MONTHS_ON - DAY), { v: 1, service: 'plausible', at: T0, hidden: true }, 'one day before six months: not remembered');
  assert.equal(memory.readAnalyticsMemory?.(raw, 'plausible', SIX_MONTHS_ON + DAY), null, 'one day after six months: still remembered');
  assert.equal(memory.noticeShowsFor?.(memory.readAnalyticsMemory?.(raw, 'plausible', SIX_MONTHS_ON - DAY) ?? null), false, 'the notice shows again before six months');
  assert.equal(memory.noticeShowsFor?.(memory.readAnalyticsMemory?.(raw, 'plausible', SIX_MONTHS_ON + DAY) ?? null), true, 'the notice does not show again after six months');
});

test('ND-M-2 B: an answer lapses with the period too, and a value written for the other service reads as absent', () => {
  const raw = stored({ service: 'google-analytics', answer: 'allow' });
  assert.equal(memory.readAnalyticsMemory?.(raw, 'google-analytics', SIX_MONTHS_ON - DAY)?.answer, 'allow');
  assert.equal(memory.readAnalyticsMemory?.(raw, 'google-analytics', SIX_MONTHS_ON + DAY), null);
  assert.equal(memory.readAnalyticsMemory?.(raw, 'plausible', T0 + DAY), null, 'another service read this one\'s answer');
  assert.equal(memory.readAnalyticsMemory?.('not json', 'plausible', T0), null);
});

test('ND-X-2 A: the notice shows only while neither hidden nor answered; a change keeps what was there, stamped anew', () => {
  assert.equal(memory.noticeShowsFor?.(null), true, 'a first visit shows no notice');
  for (const answer of ['off', 'on', 'allow', 'deny']) assert.equal(memory.noticeShowsFor?.({ v: 1, service: 'plausible', at: T0, answer }), false, `answered ${answer}: still shown`);
  assert.equal(memory.noticeShowsFor?.({ v: 1, service: 'plausible', at: T0, hidden: true }), false, 'hidden: still shown');
  // Moved by S4 W4-B (M-B): each write records the form it was written under.
  const next = memory.nextAnalyticsMemory?.({ v: 1, service: 'plausible', at: T0, answer: 'off' }, 'plausible', T0 + DAY, { hidden: true }, 'tells');
  assert.deepEqual(next, { v: 1, service: 'plausible', at: T0 + DAY, form: 'tells', hidden: true, answer: 'off' });
});

// S4 W4-B, G0-2 = M-B (7388573885): a value records its form; one with no form reads as Plausible = telling and Google
// Analytics = asking; a value written under another form than the site's reads as absent, and the next write keeps
// nothing of it. WHAT MAKES IT ABLE TO FAIL: the same stored text is read under both forms, so a reader that ignores the
// form, or reads every form-less value as absent, fails one side; and Google Analytics' form-less value must still read.
test('M-B (red): a stored value is read under the form it was written in; a form-less one under its service\'s form before S4 W4', () => {
  const legacyPlausible = stored({ service: 'plausible', answer: 'on', hidden: true });
  assert.equal(memory.readAnalyticsMemory?.(legacyPlausible, 'plausible', T0 + DAY, 'asks'), null, 'a telling-era Plausible value read as an answer under the asking form');
  assert.deepEqual(memory.readAnalyticsMemory?.(legacyPlausible, 'plausible', T0 + DAY, 'tells'), { v: 1, service: 'plausible', at: T0, hidden: true, answer: 'on' }, 'a telling-era value does not read under the telling form');
  const legacyGoogle = stored({ service: 'google-analytics', answer: 'allow' });
  assert.equal(memory.readAnalyticsMemory?.(legacyGoogle, 'google-analytics', T0 + DAY, 'asks')?.answer, 'allow', 'a Google Analytics answer stored before W4-B is lost');
  const asked = stored({ service: 'plausible', form: 'asks', answer: 'deny' });
  assert.equal(memory.readAnalyticsMemory?.(asked, 'plausible', T0 + DAY, 'asks')?.answer, 'deny', 'an asking-form answer does not read under the asking form');
  assert.equal(memory.readAnalyticsMemory?.(asked, 'plausible', T0 + DAY, 'tells'), null, 'an asking-form answer read under the telling form');
  assert.equal(memory.readAnalyticsMemory?.(stored({ service: 'plausible', form: 'other', answer: 'allow' }), 'plausible', T0 + DAY, 'asks'), null, 'an unknown form read as a value');
  assert.equal(memory.readAnalyticsMemory?.(asked, 'plausible', T0 + DAY)?.answer, 'deny', 'without a form, the reader does not read the stored answer (the vendor\'s transform)');
  assert.deepEqual(memory.FORM_BEFORE_S4_W4, { plausible: 'tells', 'google-analytics': 'asks' });
  const fresh = memory.nextAnalyticsMemory?.(null, 'plausible', T0 + DAY, { answer: 'allow' }, 'asks');
  assert.deepEqual(fresh, { v: 1, service: 'plausible', at: T0 + DAY, form: 'asks', answer: 'allow' }, 'a write after a value read as absent keeps something, or records no form');
});

test('NA-2 B, N6: the telling form renders its tag until the reader turns it off; the asking form only after Allow', () => {
  const m = (answer?: string) => (answer ? { v: 1, service: 'x', at: T0, answer } : null);
  assert.deepEqual(
    [null, 'on', 'off'].map((a) => memory.tagRendersFor?.('tells', m(a ?? undefined))),
    [true, true, false],
    'telling: tag on a first visit, after on, not after off',
  );
  assert.deepEqual(
    [null, 'deny', 'allow'].map((a) => memory.tagRendersFor?.('asks', m(a ?? undefined))),
    [false, false, true],
    'asking: no tag before Allow or after Don\'t allow, the tag after Allow',
  );
  assert.equal(memory.tagRendersFor?.('asks', { v: 1, service: 'google-analytics', at: T0, hidden: true }), false, 'asking: a hide is not an Allow');
});

// Moved by S4 W4-B (K1 = B; N6 as amended, 7387895856): the asking form is built for every analytics service.
test('NA-2 B, K1 = B, N6 (amended, red): the form each service takes is stated beside its entry in ANALYTICS_RECIPIENTS, and every one asks', () => {
  assert.equal(facts.ANALYTICS_RECIPIENTS.plausible.notice, 'asks');
  assert.equal(facts.ANALYTICS_RECIPIENTS['google-analytics'].notice, 'asks');
  assert.deepEqual(Object.entries(facts.ANALYTICS_RECIPIENTS).filter(([, entry]) => (entry as Mod).notice !== 'asks').map(([service]) => service), [], 'a service the notice does not ask on');
});

// --- N3: the names come from the statement in force ---------------------------------------------------------------

test('N3: the notice\'s names are the statement\'s, by service; none configured, no site', () => {
  // Moved by S4 W4-B (K1 = B): Plausible's form is asking.
  assert.deepEqual(site.analyticsSiteFor?.({ service: 'plausible', id: 'pa-fixture' }), {
    service: 'plausible', id: 'pa-fixture', form: 'asks', name: 'Plausible', holder: 'Plausible', host: 'plausible.io',
  });
  assert.deepEqual(site.analyticsSiteFor?.({ service: 'google-analytics', id: 'G-FIXTURE' }), {
    service: 'google-analytics', id: 'G-FIXTURE', form: 'asks', name: 'Google Analytics', holder: 'Google', host: 'www.googletagmanager.com',
  });
  assert.equal(site.analyticsSiteFor?.(null), null);
});

// --- ND-2 A: the rules the browser applies ------------------------------------------------------------------------

test('ND-2 A condition 1, on the production read at G0: telling (240 px) fixed, asking (338 px) in the flow, at both windows', () => {
  const decide = (w: number, h: number, noticeHeight: number, boxBottom: number | null) => place.decidePlace?.({ windowWidth: w, windowHeight: h, noticeHeight, boxBottom, barTop: null });
  assert.deepEqual(decide(1280, 800, 240, 456.1), { place: 'fixed', bottom: 24 });
  assert.deepEqual(decide(1280, 800, 338, 456.1), { place: 'flow' });
  assert.deepEqual(decide(390, 844, 240, 524.5), { place: 'fixed', bottom: 16 });
  assert.deepEqual(decide(390, 844, 338, 524.5), { place: 'flow' }, 'P2: the whole bar counts, so 338 px is over it at 390');
  assert.deepEqual(decide(1280, 800, 319.9, 456.1), { place: 'fixed', bottom: 24 }, 'at the limit: fixed');
  assert.deepEqual(decide(1280, 800, 320.1, 456.1), { place: 'flow' }, 'just past the limit: in the flow');
  assert.deepEqual(decide(1280, 800, 600, null), { place: 'fixed', bottom: 24 }, 'no question box: fixed');
});

test('ND-2 A condition 5: docked, the notice\'s foot sits 24 px (16 px under 640 wide) above the docked bar\'s top', () => {
  assert.deepEqual(place.decidePlace?.({ windowWidth: 1280, windowHeight: 800, noticeHeight: 338, boxBottom: null, barTop: 700 }), { place: 'fixed', bottom: 124 });
  assert.deepEqual(place.decidePlace?.({ windowWidth: 390, windowHeight: 844, noticeHeight: 338, boxBottom: null, barTop: 720 }), { place: 'fixed', bottom: 140 });
});

// D1 = B (the owner's ruling on the notice placement memo, OA-1363): a fixed notice leaves clear the composer bar AND
// the where-line ("Where your question goes…"). What the place decision clears is the foot of the last of those lines,
// read from the page. The page is modelled here by its boxes, measured in headless Chrome on W2's head at `57b7336` with
// the running-unsigned banner hidden (the memo's (a) rows); the surface harness has no layout, so this is where the
// decision is driven with a where-line below the bar. WHAT MAKES IT ABLE TO FAIL: a decision that reads the bar alone
// places the telling notice (235.5 px) fixed at 1,280 by 720 and 800 and at 390 by 844, over the where-line.
test('D1 = B: the place decision clears the where-line under the bar; the telling notice sits in the flow at 1,280 by 720 and 800 and 390 by 844, fixed at 840 and 901', () => {
  const boxOf = (top: number, bottom: number) => ({ getBoundingClientRect: () => ({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top }) });
  /** A page holding the undocked composer's bar and, if given, the where-line under it (by the module's own selectors). */
  const pageWith = (bar: [number, number] | null, where: [number, number] | null) => ({
    querySelector: (selector: string) => (selector === place.QUESTION_BOX_SELECTOR && bar ? boxOf(...bar)
      : selector === place.WHERE_LINE_SELECTOR && where ? boxOf(...where) : null),
  });
  assert.equal(place.WHERE_LINE_SELECTOR, '[data-part="composer"]:not(.composer--docked) [data-part="where-this-question-goes"]', 'the where-line is not read from the undocked composer');
  assert.equal(place.clearOf?.(pageWith([403.1, 456.1], [522.9, 542.4])), 542.4, 'what the notice clears at 1,280 by 800 is not the where-line\'s foot');
  assert.equal(place.clearOf?.(pageWith([403.1, 456.1], null)), 456.1, 'with no where-line, the bar\'s foot');
  assert.equal(place.clearOf?.(pageWith(null, [522.9, 542.4])), null, 'with no question box (or docked), nothing to clear');
  const decide = (w: number, h: number, noticeHeight: number, bar: [number, number], where: [number, number]) => place.decidePlace?.({
    windowWidth: w, windowHeight: h, noticeHeight, boxBottom: place.clearOf?.(pageWith(bar, where)), barTop: null,
  });
  assert.deepEqual(decide(1280, 720, 235.5, [363.1, 416.1], [482.9, 502.4]), { place: 'flow' }, '1,280 by 720: fixed over the where-line');
  assert.deepEqual(decide(1280, 800, 235.5, [403.1, 456.1], [522.9, 542.4]), { place: 'flow' }, '1,280 by 800: fixed over the where-line');
  assert.deepEqual(decide(390, 844, 236.3, [417, 535.5], [599.1, 638.1]), { place: 'flow' }, '390 by 844: fixed over the where-line');
  assert.deepEqual(decide(1280, 840, 235.5, [423.1, 476.1], [542.9, 562.4]), { place: 'fixed', bottom: 24 }, '1,280 by 840: clear of the where-line, so fixed');
  assert.deepEqual(decide(1280, 901, 235.5, [453.6, 506.6], [573.4, 592.9]), { place: 'fixed', bottom: 24 }, '1,280 by 901: fixed');
  assert.deepEqual(decide(1280, 893, 337.9, [449.6, 502.6], [569.4, 588.9]), { place: 'flow' }, 'asking at 1,280 by 893: fixed over the where-line');
});

test('ND-2 A condition 2: a focused box that meets the notice is moved up by the overlap; one beside or above it is not', () => {
  const notice = { top: 500, bottom: 776, left: 24, right: 384 };
  assert.equal(place.focusOverlap?.({ top: 760, bottom: 780, left: 100, right: 200 }, notice), 280);
  assert.equal(place.focusOverlap?.({ top: 760, bottom: 780, left: 600, right: 700 }, notice), 0, 'beside it');
  assert.equal(place.focusOverlap?.({ top: 400, bottom: 480, left: 100, right: 200 }, notice), 0, 'above it');
});

// S4 W2F, F1 (npstorey/civic-ai-tools#335): on a first visit the notice decided its place before the consent and routing
// reads answered, so before the where-line entered the page, and nothing decided it again: production served it fixed
// over the where-line (1,280 by 800) and over the link as well (390 by 844). The earlier gates answered the consent read
// inside the page, so the where-line was always there first. The page is modelled by the boxes read on `1237fc8` with
// the banner hidden and the reads held 400 ms (the first placement: no where-line), then with the where-line. WHAT MAKES
// IT ABLE TO FAIL: a component that never decides again keeps the first decision, fixed, at all three windows; and one
// that decides again whenever a line moves fails the decoys (a scroll, the box growing as the reader types, the lines
// moving under a notice in the flow), where a notice moving into the flow would move the box under the reader's hands.
test('F1 (S4 W2F): a line the notice clears that enters the page after its first placement gives a second decision; a line that only moves does not', () => {
  const boxOf = (top: number, bottom: number) => ({ getBoundingClientRect: () => ({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top }) });
  const pageWith = (bar: [number, number] | null, where: [number, number] | null) => ({
    querySelector: (selector: string) => (selector === place.QUESTION_BOX_SELECTOR && bar ? boxOf(...bar)
      : selector === place.WHERE_LINE_SELECTOR && where ? boxOf(...where) : null),
  });
  const decideOn = (w: number, h: number, noticeHeight: number, page: ReturnType<typeof pageWith>) => place.decidePlace?.({
    windowWidth: w, windowHeight: h, noticeHeight, boxBottom: place.clearOf?.(page), barTop: null,
  });
  const rows: [string, number, number, number, [number, number], [number, number], unknown][] = [
    ['1,280 by 800', 1280, 800, 235.5, [403.1, 456.1], [522.9, 542.4], { place: 'flow' }],
    ['390 by 844', 390, 844, 236.3, [417, 535.5], [599.1, 638.1], { place: 'flow' }],
    ['1,280 by 901', 1280, 901, 235.5, [453.6, 506.6], [573.4, 592.9], { place: 'fixed', bottom: 24 }],
  ];
  for (const [name, w, h, noticeHeight, bar, where, second] of rows) {
    const first = pageWith(bar, null);
    assert.equal(decideOn(w, h, noticeHeight, first)?.place, 'fixed', `premise, ${name}: with no where-line yet, the first decision is fixed`);
    const arrived = pageWith(bar, where);
    assert.equal(place.placeIsStale?.(place.pageLines?.(first), place.pageLines?.(arrived)), true, `${name}: the where-line entered after the first placement, and the place is not decided again`);
    assert.deepEqual(decideOn(w, h, noticeHeight, arrived), second, `${name}: the second decision`);
  }
  const at840 = pageWith([423.1, 476.1], [542.9, 562.4]);
  const stale = (a: ReturnType<typeof pageWith>, b: ReturnType<typeof pageWith>) => place.placeIsStale?.(place.pageLines?.(a), place.pageLines?.(b));
  assert.equal(stale(at840, at840), false, 'an unchanged page reads as a change');
  assert.equal(stale(at840, pageWith([123.1, 176.1], [242.9, 262.4])), false, 'a scroll of 300 px reads as a change');
  assert.equal(stale(at840, pageWith([389.6, 509.6], [576.4, 595.9])), false, 'the box growing as the reader types (1,280 by 840) reads as a change');
  assert.equal(stale(at840, pageWith([599.5, 652.5], [719.3, 738.8])), false, 'the lines moving under a notice in the flow read as a change');
  assert.equal(stale(at840, pageWith([423.1, 476.1], null)), true, 'the where-line leaving is not a change');
  assert.equal(stale(at840, pageWith(null, [542.9, 562.4])), true, 'the question box leaving (docked) is not a change');
});

// S4 W2F, F2: after a pause's hold ends, the unanswered notice returns (D2 = B) fixed above the docked bar. At 390 by 844
// it landed on the pause's step card in the steps, whose after-hold buttons were under it. The boxes are the ones read on
// `1237fc8` (banner hidden, W3-PRE's state (b)). The window scrolls the card clear above the notice, never past the
// header; the notice itself does not move. WHAT MAKES IT ABLE TO FAIL: no scroll leaves the card under the notice; a
// scroll of every card, or of one beside or above the notice, fails the decoys.
test('F2 (S4 W2F): a notice returning above the docked bar scrolls the pause\'s step card it lands on clear above it; a card beside or above it, not at all', () => {
  const r1 = (x: number | undefined) => (x === undefined ? x : Math.round(x * 10) / 10);
  const notice390 = { top: 473.1, bottom: 709.4, left: 16, right: 374 };
  assert.equal(place.STEP_CARD_SELECTOR, '[data-part="consent-step"][data-consent-place="steps"]');
  assert.equal(r1(place.returnScroll?.([{ top: 456.8, bottom: 742.8, left: 50, right: 340 }], notice390, 71.4)), 281.7, '390 by 844: the card the returned notice lands on is not scrolled clear above it');
  assert.equal(place.returnScroll?.([{ top: 418.7, bottom: 646.2, left: 678, right: 1166 }], { top: 462.5, bottom: 698, left: 24, right: 384 }, 71.8), 0, '1,280 by 800: a card beside the notice is scrolled');
  assert.equal(place.returnScroll?.([{ top: 120, bottom: 400, left: 50, right: 340 }], notice390, 71.4), 0, 'a card above the notice is scrolled');
  assert.equal(r1(place.returnScroll?.([{ top: 200, bottom: 760, left: 50, right: 340 }], notice390, 71.4)), 116.6, 'a card taller than the room above the notice is scrolled past the header');
});

// S4 W2F, F2: the harness menu opens upward from the docked bar, inside the bar's stacking context, so nothing in it
// can rise above a notice stacked over the bar: a press aimed at "Only the ones I pick" landed on the notice's "Full
// privacy page". The docked bar now stacks above the notice and stays below the header's 50 (composer-dock.test.ts).
test('F2 (S4 W2F): the docked bar, and the menu that opens from it, stack above the fixed notice and below the header', () => {
  const css = fs.readFileSync(path.join(SRC, 'app', 'globals.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  /** The z-index of the rule whose selector list holds `selector` exactly (whitespace collapsed). */
  const zOf = (selector: string): number | null => {
    for (const chunk of css.split('}')) {
      const at = chunk.lastIndexOf('{');
      if (at < 0) continue;
      const head = chunk.slice(0, at);
      const selectors = head.slice(head.lastIndexOf('{') + 1).split(',').map((s) => s.replace(/\s+/g, ' ').trim());
      const z = /z-index\s*:\s*(-?\d+)/.exec(chunk.slice(at + 1));
      if (selectors.includes(selector) && z) return Number(z[1]);
    }
    return null;
  };
  const notice = zOf(".analytics-notice[data-place='fixed']");
  const bar = zOf('.composer--docked > .composer-bar');
  assert.ok(notice !== null && bar !== null, `premise: both rules declare a z-index (notice ${notice}, docked bar ${bar})`);
  assert.ok(bar! > notice!, `the docked bar's z-index ${bar} is not above the notice's ${notice}: the menu that opens from the bar lies under the notice`);
  assert.ok(bar! < 50, `the docked bar's z-index ${bar} is not below the header's 50`);
});

test('ND-2 A conditions 3 and 4: the notice steps aside for the first-consent card and an asking pause prompt', () => {
  assert.equal(place.STEP_ASIDE_SELECTOR, '[data-consent-card], [data-part="consent-pause-prompt"]');
});

// --- The privacy page (N4, NA-2 B, ND-H-2 A) ---------------------------------------------------------------------------

const CLEARED = [...ENV_SPEC.map((row) => row.name), 'http_proxy', 'https_proxy', 'no_proxy', 'ANALYTICS_DASHBOARD_URL', 'SITE_OPERATOR_STATES_ANALYTICS_HISTORY'];

function sectionsWith(config: Record<string, string>, analytics: { service: string; id: string } | null): Mod[] {
  const saved: Record<string, string | undefined> = {};
  for (const name of [...CLEARED, ...Object.keys(config)]) {
    saved[name] = process.env[name];
    delete process.env[name];
  }
  Object.assign(process.env, { RATE_LIMIT_SECRET: 'fixture', SOCRATA_MCP_URL: 'https://socrata.fixture.example' }, config);
  try {
    return facts.buildPrivacySections(analytics) as Mod[];
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}
const textOfParts = (parts: Mod[]): string => parts.map((p) => (typeof p === 'string' ? p : 'code' in p ? p.code : p.text)).join('');
const statementIn = (sections: Mod[], section: string, id: string): Mod | undefined =>
  sections.find((s) => s.id === section)?.statements.find((st: Mod) => st.id === id);

const S76 = "This site remembers that you hid its message, and your answer about analytics if you gave one. It keeps both in your browser's storage for this site, under the name civicaitools.analyticsNotice, for six months.";
const S83 = {
  asks: "Each of this site's two addresses keeps this by itself, so you may see the message, and be asked, once at each.",
  tells: "Each of this site's two addresses keeps this by itself, so you may see the message once at each.",
};
const PLAUSIBLE = { NEXT_PUBLIC_ANALYTICS_SERVICE: 'plausible', NEXT_PUBLIC_ANALYTICS_ID: 'pa-fixture' };
const GA = { NEXT_PUBLIC_ANALYTICS_SERVICE: 'google-analytics', NEXT_PUBLIC_ANALYTICS_ID: 'G-FIXTURE' };
const TWO_HOSTS = { APP_HOST: 'app.site.fixture.example', MARKETING_HOST: 'site.fixture.example' };

test('N4, S76: "What the site keeps" names the notice\'s key and its six months, with analytics configured; nothing without', () => {
  for (const [config, analytics] of [[PLAUSIBLE, { service: 'plausible', id: 'pa-fixture' }], [GA, { service: 'google-analytics', id: 'G-FIXTURE' }]] as const) {
    const st = statementIn(sectionsWith(config, analytics), 'stored', 'analytics-memory');
    assert.ok(st, `${analytics.service}: no memory statement in "What the site keeps"`);
    assert.equal(textOfParts(st!.parts), S76);
    assert.deepEqual(st!.parts.filter((p: Mod) => typeof p === 'object' && 'code' in p).map((p: Mod) => p.code), [KEY], 'the key is not printed as a name');
  }
  assert.equal(statementIn(sectionsWith({}, null), 'stored', 'analytics-memory'), undefined, 'a memory statement on a site with no analytics');
});

test('ND-H-2 A, S83: on a site with two hosts only, in its form by service', () => {
  const ga = statementIn(sectionsWith({ ...GA, ...TWO_HOSTS }, { service: 'google-analytics', id: 'G-FIXTURE' }), 'stored', 'analytics-memory');
  assert.equal(textOfParts(ga?.parts ?? []), `${S76} ${S83.asks}`);
  // Moved by S4 W4-B (K1 = B): Plausible asks, so its two-host sentence is the asking form's.
  const pl = statementIn(sectionsWith({ ...PLAUSIBLE, ...TWO_HOSTS }, { service: 'plausible', id: 'pa-fixture' }), 'stored', 'analytics-memory');
  assert.equal(textOfParts(pl?.parts ?? []), `${S76} ${S83.asks}`);
  const one = statementIn(sectionsWith({ ...PLAUSIBLE, APP_HOST: 'site.fixture.example' }, { service: 'plausible', id: 'pa-fixture' }), 'stored', 'analytics-memory');
  assert.equal(textOfParts(one?.parts ?? []), S76, 'S83 on a site with one host');
});

test('NA-2 B, K1 = B (red), S77 and S78: the analytics statement carries the asking condition for both services, and the asking way to Settings', () => {
  const ga = statementIn(sectionsWith(GA, { service: 'google-analytics', id: 'G-FIXTURE' }), 'recipients', 'recipient-analytics-google-analytics');
  const gaText = textOfParts(ga?.parts ?? []);
  assert.ok(gaText.startsWith('If you allow analytics, your browser loads Google Analytics from www.googletagmanager.com, which records the pages you visit on this site.'), `S77: ${gaText.slice(0, 160)}`);
  assert.ok(gaText.includes(' You can also change your answer in Data source settings.'), 'S78 (asking)');
  // Moved by S4 W4-B (K1 = B): Plausible asks, so its statement takes S77's condition and S78's asking form.
  const pl = statementIn(sectionsWith(PLAUSIBLE, { service: 'plausible', id: 'pa-fixture' }), 'recipients', 'recipient-analytics-plausible');
  const plText = textOfParts(pl?.parts ?? []);
  assert.ok(plText.startsWith('If you allow analytics, your browser loads Plausible from plausible.io, which records the pages you visit on this site.'), `S77 (Plausible): ${plText.slice(0, 160)}`);
  assert.ok(plText.includes(' You can also change your answer in Data source settings.'), 'S78 (asking, Plausible)');
  assert.ok(!plText.includes('turn analytics off'), 'S78 (telling) still renders for Plausible');
  for (const st of [ga, pl]) {
    const links = (st?.parts ?? []).filter((p: Mod) => typeof p === 'object' && 'link' in p && p.text === 'Data source settings').map((p: Mod) => p.link);
    assert.deepEqual(links, ['/settings?tab=analytics'], 'S78\'s "Data source settings" does not open the Analytics tab');
  }
});

// S4 W4-B (K7 = A, K7-D = B, K7-S = A; G0-3 as ruled 7388573885): civicaitools.org's analytics history, in "Who receives
// what" after the analytics statement (and the dashboard link), only where the operator sets
// SITE_OPERATOR_STATES_ANALYTICS_HISTORY and the service is Plausible. WHAT MAKES IT ABLE TO FAIL: it is read set and
// unset, set with each other configuration, and with values the precedent refuses, so a sentence shown always, shown on
// Google Analytics, or read from any value fails; and the flows statement is read set and unset, so a setting that
// reaches it fails.
// S4 W4 fix round 2, K7-W = A: the first sentence as ruled (7396680953); the second does not change.
const K7 = 'From March 2026 to October 2026, this site used Google Analytics. Since October 2026 it has used Plausible, and its pages load nothing from Google Analytics. ' +
  "This site's operator states that Google Analytics still holds the data it collected from this site.";
const historyIn = (sections: Mod[]): Mod | undefined => statementIn(sections, 'recipients', 'recipient-analytics-history');

test('K7 = A (red): the analytics history renders with the setting and Plausible, after the analytics statement and the dashboard link', () => {
  for (const value of ['1', 'true', ' TRUE ']) {
    const sections = sectionsWith({ ...PLAUSIBLE, SITE_OPERATOR_STATES_ANALYTICS_HISTORY: value, ANALYTICS_DASHBOARD_URL: 'https://plausible.io/fixture.example' }, { service: 'plausible', id: 'pa-fixture' });
    const st = historyIn(sections);
    assert.ok(st, `"${value}": no history statement`);
    assert.equal(textOfParts(st!.parts), K7);
    const ids: string[] = (sections.find((s) => s.id === 'recipients')?.statements ?? []).map((x: Mod) => x.id);
    assert.deepEqual(ids.slice(ids.indexOf('recipient-analytics-plausible'), ids.indexOf('recipient-analytics-plausible') + 3), ['recipient-analytics-plausible', 'recipient-analytics-dashboard', 'recipient-analytics-history'], `the history is not after the analytics statement: ${ids.join(', ')}`);
    assert.ok(st!.traces.includes('env:SITE_OPERATOR_STATES_ANALYTICS_HISTORY'), 'the statement does not name the setting it reads');
  }
});

test('K7 = A: absent unset, set to another value, set with Google Analytics, and set with no analytics', () => {
  assert.equal(historyIn(sectionsWith(PLAUSIBLE, { service: 'plausible', id: 'pa-fixture' })), undefined, 'unset');
  for (const value of ['0', 'yes', '']) assert.equal(historyIn(sectionsWith({ ...PLAUSIBLE, SITE_OPERATOR_STATES_ANALYTICS_HISTORY: value }, { service: 'plausible', id: 'pa-fixture' })), undefined, `set to "${value}"`);
  assert.equal(historyIn(sectionsWith({ ...GA, SITE_OPERATOR_STATES_ANALYTICS_HISTORY: '1' }, { service: 'google-analytics', id: 'G-FIXTURE' })), undefined, 'set with Google Analytics');
  assert.equal(historyIn(sectionsWith({ SITE_OPERATOR_STATES_ANALYTICS_HISTORY: '1' }, null)), undefined, 'set with no analytics');
  const fullText = (sections: Mod[]) => JSON.stringify(sections);
  assert.ok(!fullText(sectionsWith({ SITE_OPERATOR_STATES_ANALYTICS_HISTORY: '1' }, null)).includes('March 2026'), 'the history renders elsewhere with no analytics');
});

test('K7-S = A (red): the setting is read on the privacy page only; the flows statement is byte-equal set and unset, under each configuration', async () => {
  const flows = await load('lib/flows/statement.ts');
  const preflight = ENV_SPEC.find((row) => row.name === 'SITE_OPERATOR_STATES_ANALYTICS_HISTORY') as Mod | undefined;
  assert.ok(preflight, 'the preflight has no row for the setting');
  assert.deepEqual(preflight!.allowedValues, ['1', 'true']);
  const statementText = fs.readFileSync(path.join(SRC, 'lib', 'flows', 'statement.ts'), 'utf8');
  assert.ok(!statementText.includes('SITE_OPERATOR_STATES_ANALYTICS_HISTORY'), 'statement.ts reads the setting');
  for (const analytics of [{ service: 'plausible', id: 'pa-fixture' }, { service: 'google-analytics', id: 'G-FIXTURE' }, null]) {
    const read = (value: string | undefined) => {
      const saved = process.env.SITE_OPERATOR_STATES_ANALYTICS_HISTORY;
      if (value === undefined) delete process.env.SITE_OPERATOR_STATES_ANALYTICS_HISTORY;
      else process.env.SITE_OPERATOR_STATES_ANALYTICS_HISTORY = value;
      try {
        const statement = flows.buildFlowsStatementFor(analytics);
        return { json: JSON.stringify(statement), hash: flows.statementHash(statement) };
      } finally {
        if (saved === undefined) delete process.env.SITE_OPERATOR_STATES_ANALYTICS_HISTORY;
        else process.env.SITE_OPERATOR_STATES_ANALYTICS_HISTORY = saved;
      }
    };
    assert.deepEqual(read('1'), read(undefined), `${analytics?.service ?? 'no analytics'}: the flows statement moved with the setting`);
  }
});

// S4 W4-B (K8 = A): the card's waiting attribute is read by its own selector, inside the step card's.
test('K8 = A (red): a step card waiting for its answer is read by STEP_CARD_WAITING_SELECTOR; the phone breakpoint is 640', () => {
  assert.equal(place.STEP_CARD_WAITING_SELECTOR, '[data-part="consent-step"][data-consent-place="steps"][data-awaits-answer]');
  assert.equal(place.WIDE_FROM, 640);
});

// S4 W2 final words round (OA-1379, G19 A): one helper makes the possessive for G13's dashboard sentence and G20's
// sentence: an apostrophe alone after a name ending in "s", otherwise "'s".
test('G19 A: the possessive helper gives "Plausible\'s" and "Google Analytics\'"', async () => {
  const copy = await load('lib/sources/copy.ts');
  assert.equal(copy.possessive?.('Plausible'), "Plausible's");
  assert.equal(copy.possessive?.('Google Analytics'), "Google Analytics'");
});
