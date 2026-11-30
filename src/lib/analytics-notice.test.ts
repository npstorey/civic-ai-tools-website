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
  const next = memory.nextAnalyticsMemory?.({ v: 1, service: 'plausible', at: T0, answer: 'off' }, 'plausible', T0 + DAY, { hidden: true });
  assert.deepEqual(next, { v: 1, service: 'plausible', at: T0 + DAY, hidden: true, answer: 'off' });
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

test('NA-2 B: the form each service takes is stated beside its entry in ANALYTICS_RECIPIENTS', () => {
  assert.equal(facts.ANALYTICS_RECIPIENTS.plausible.notice, 'tells');
  assert.equal(facts.ANALYTICS_RECIPIENTS['google-analytics'].notice, 'asks');
});

// --- N3: the names come from the statement in force ---------------------------------------------------------------

test('N3: the notice\'s names are the statement\'s, by service; none configured, no site', () => {
  assert.deepEqual(site.analyticsSiteFor?.({ service: 'plausible', id: 'pa-fixture' }), {
    service: 'plausible', id: 'pa-fixture', form: 'tells', name: 'Plausible', holder: 'Plausible', host: 'plausible.io',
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

test('ND-2 A conditions 3 and 4: the notice steps aside for the first-consent card and an asking pause prompt', () => {
  assert.equal(place.STEP_ASIDE_SELECTOR, '[data-consent-card], [data-part="consent-pause-prompt"]');
});

// --- The privacy page (N4, NA-2 B, ND-H-2 A) ---------------------------------------------------------------------------

const CLEARED = [...ENV_SPEC.map((row) => row.name), 'http_proxy', 'https_proxy', 'no_proxy', 'ANALYTICS_DASHBOARD_URL'];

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
  const pl = statementIn(sectionsWith({ ...PLAUSIBLE, ...TWO_HOSTS }, { service: 'plausible', id: 'pa-fixture' }), 'stored', 'analytics-memory');
  assert.equal(textOfParts(pl?.parts ?? []), `${S76} ${S83.tells}`);
  const one = statementIn(sectionsWith({ ...PLAUSIBLE, APP_HOST: 'site.fixture.example' }, { service: 'plausible', id: 'pa-fixture' }), 'stored', 'analytics-memory');
  assert.equal(textOfParts(one?.parts ?? []), S76, 'S83 on a site with one host');
});

test('NA-2 B, S77 and S78: the analytics statement carries the asking condition for Google Analytics, and each form\'s way to Settings', () => {
  const ga = statementIn(sectionsWith(GA, { service: 'google-analytics', id: 'G-FIXTURE' }), 'recipients', 'recipient-analytics-google-analytics');
  const gaText = textOfParts(ga?.parts ?? []);
  assert.ok(gaText.startsWith('If you allow analytics, your browser loads Google Analytics from www.googletagmanager.com, which records the pages you visit on this site.'), `S77: ${gaText.slice(0, 160)}`);
  assert.ok(gaText.includes(' You can also change your answer in Data source settings.'), 'S78 (asking)');
  const pl = statementIn(sectionsWith(PLAUSIBLE, { service: 'plausible', id: 'pa-fixture' }), 'recipients', 'recipient-analytics-plausible');
  const plText = textOfParts(pl?.parts ?? []);
  assert.ok(plText.startsWith('Your browser loads Plausible from plausible.io, which records the pages you visit on this site.'), 'the telling form keeps its first sentence');
  // Moved by S4 W2 final words round (OA-1379, G21 B): "turn analytics off"; the old form is gone.
  assert.ok(plText.includes(' You can also turn analytics off in Data source settings.'), 'S78 (telling)');
  assert.ok(!plText.includes('turn it off'), 'S78 (telling) still reads "turn it off"');
  for (const st of [ga, pl]) {
    const links = (st?.parts ?? []).filter((p: Mod) => typeof p === 'object' && 'link' in p && p.text === 'Data source settings').map((p: Mod) => p.link);
    assert.deepEqual(links, ['/settings?tab=analytics'], 'S78\'s "Data source settings" does not open the Analytics tab');
  }
});

// S4 W2 final words round (OA-1379, G19 A): one helper makes the possessive for G13's dashboard sentence and G20's
// sentence: an apostrophe alone after a name ending in "s", otherwise "'s".
test('G19 A: the possessive helper gives "Plausible\'s" and "Google Analytics\'"', async () => {
  const copy = await load('lib/sources/copy.ts');
  assert.equal(copy.possessive?.('Plausible'), "Plausible's");
  assert.equal(copy.possessive?.('Google Analytics'), "Google Analytics'");
});
