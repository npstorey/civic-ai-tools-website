// The six checks. Each returns `{ id, title, sizes, pass, lines, data }`: `lines` are printed as they are, `data`
// goes to the JSON record when `--out` is given. A check that throws is reported as ERROR with its message.
import { ANSWER, LIB, LIVE, Q, SNAP, SURFACE_READY, ask, feed, openMenuGroup } from './reads.mjs';
import { PLANTS } from './plants.mjs';
import { hostsOf, PROVIDER_HOSTS, sleep } from './browser.mjs';

export const SIZES = { phone: [390, 844], laptop: [1280, 720], desktop: [1440, 900] };
const ALL_SIZES = [SIZES.phone, SIZES.laptop, SIZES.desktop];
const QUESTION = 'How many service requests were recorded in the fixture year?';

const box = (b) => (b ? `top ${b.top} bottom ${b.bottom} left ${b.left} right ${b.right}` : 'absent');
const verdict = (ok) => (ok ? 'PASS' : 'FAIL');
const answerOf = (file) => file.answer.join('\n');

/** A session on `path` at `w`×`h`, the page answering as `cfg` says. Returns the open session. */
async function load(ctx, label, [w, h], path, cfg, ready = SURFACE_READY) {
  const c = await ctx.open(label, cfg);
  await c.size(w, h);
  await c.go(`${ctx.origin}${path}`, ready, `${path} at ${w}x${h}`);
  return c;
}

/** The finished run of `file` on the home page's surface; returns the run route the page called. */
async function finishedRun(c, file, hooks) {
  await ask(c, QUESTION);
  const route = await c.ev('window.__lm.streams[0].path');
  await feed(c, file, hooks);
  return route;
}

async function closeAll(c) { if (c) await c.close(); }

// --- 1. The Publish dialog's button --------------------------------------------------------------------------------

export async function check1(ctx) {
  const lines = []; const data = []; let pass = true;
  for (const [w, h] of ALL_SIZES) {
    let c;
    try {
      c = await load(ctx, `1@${w}`, [w, h], '/', { signedIn: true, mode: 'notebook', answer: answerOf(ctx.events.notebookPlain) });
      const route = await finishedRun(c, ctx.events.notebookPlain);
      const publish = `[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Publish')`;
      await c.until(`Boolean(${publish})`, 10000, 'the Publish button on the finished run');
      await c.click(publish, 'Publish');
      await c.until(`Boolean(${Q.dialog})`, 10000, 'the Publish dialog');
      await c.ev('document.fonts.ready.then(() => true)');
      await sleep(600);
      await c.settle();
      if (ctx.plant === '1') await c.ev(PLANTS['1']);
      await c.frames();
      const r = await c.ev(`(() => {${LIB} const b = document.querySelector('[role="dialog"] .ui-dialog-footer .ui-action--primary'); return { button: R(b), label: T(b), vw: innerWidth, vh: innerHeight, dialog: R(document.querySelector('[role="dialog"]')) }; })()`);
      const ok = !!r.button && r.button.top >= -0.5 && r.button.bottom <= r.vh + 0.5 && r.button.left >= -0.5 && r.button.right <= r.vw + 0.5;
      pass = pass && ok;
      lines.push(`${w}x${h}  route ${route}  button "${r.label}" ${box(r.button)}  viewport ${r.vw}x${r.vh}  ${verdict(ok)}`);
      data.push({ size: [w, h], route, ...r, pass: ok });
      if (ctx.shots) await c.shot(ctx.shots(`check1-${w}`));
    } finally { await closeAll(c); }
  }
  return { id: '1', title: "The Publish dialog's button is inside the viewport", sizes: '390x844, 1280x720, 1440x900 (the notebook path, a finished run with no pause, the fixture session)', pass, lines, data };
}

// --- 2. The chip row does not wrap at 390 --------------------------------------------------------------------------

export async function check2(ctx) {
  const lines = []; const data = []; let pass = true; let measured = 0;
  const mounts = [
    { label: '/ signed out', path: '/', cfg: {} },
    { label: '/ with the fixture session', path: '/', cfg: { signedIn: true } },
  ];
  for (const m of mounts) {
    let c;
    try {
      c = await load(ctx, `2 ${m.label}`, SIZES.phone, m.path, m.cfg, `Boolean(document.querySelector('.ui-chip-row'))`);
      await c.settle();
      if (ctx.plant === '2') await c.ev(PLANTS['2']);
      await c.frames();
      const r = await c.ev(`(() => {${LIB}
        const rows = [...document.querySelectorAll('.ui-chip-row')];
        const before = rows.map((el) => el.getBoundingClientRect().height);
        const st = document.createElement('style'); st.textContent = 'html body .ui-chip-row { flex-wrap: nowrap !important; }'; document.head.append(st);
        const after = rows.map((el) => el.getBoundingClientRect().height);
        st.remove();
        return rows.map((el, i) => ({ chips: el.children.length, height: f1(before[i]), heightNowrap: f1(after[i]), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, flexWrap: getComputedStyle(el).flexWrap }));
      })()`);
      for (const row of r) {
        const wrapped = row.height - row.heightNowrap > 1;
        pass = pass && !wrapped; measured += 1;
        lines.push(`390x844  ${m.label}  chips ${row.chips}  height ${row.height}  under forced nowrap ${row.heightNowrap}  flex-wrap ${row.flexWrap}  scrollWidth ${row.scrollWidth} clientWidth ${row.clientWidth}  ${wrapped ? 'wrapped' : 'one line'}  ${verdict(!wrapped)}`);
      }
      data.push({ mount: m.label, rows: r });
    } finally { await closeAll(c); }
  }
  if (measured === 0) { pass = false; lines.push('no chip row was measured'); }
  lines.push('not reachable signed out: /ask (server-rendered for a session; its composer carries the same chip row)');
  return { id: '2', title: '`ui-chip-row` does not wrap at 390', sizes: '390x844 only', pass, lines, data };
}

// --- 3. The tab row does not overflow at 390 -----------------------------------------------------------------------

export async function check3(ctx) {
  const lines = []; const data = []; let pass = true; let measured = 0;
  const mounts = ['/settings', '/directory', '/explore'];
  for (const path of mounts) {
    let c;
    try {
      c = await load(ctx, `3 ${path}`, SIZES.phone, path, {}, `document.readyState === 'complete'`);
      try { await c.until(`document.querySelectorAll('[role="tablist"]').length > 0`, 15000, 'a tab row'); } catch { /* reported below */ }
      await c.settle();
      if (ctx.plant === '3') await c.ev(PLANTS['3']);
      await c.frames();
      const r = await c.ev(`(() => {${LIB}
        return { page: { scrollWidth: document.documentElement.scrollWidth, innerWidth },
          tablists: [...document.querySelectorAll('[role="tablist"]')].map((el) => ({ label: el.getAttribute('aria-label'), tabs: el.querySelectorAll('[role="tab"]').length, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, rect: R(el) })) };
      })()`);
      if (r.tablists.length === 0) lines.push(`390x844  ${path}  no role="tablist" rendered`);
      for (const t of r.tablists) {
        const shown = t.rect && t.rect.width > 0;
        const ok = !shown || (t.scrollWidth <= t.clientWidth && t.rect.right <= r.page.innerWidth + 0.5 && t.rect.left >= -0.5);
        if (shown) measured += 1;
        pass = pass && ok;
        lines.push(`390x844  ${path}  tablist "${t.label}" (${t.tabs} tabs)  scrollWidth ${t.scrollWidth} clientWidth ${t.clientWidth}  left ${t.rect?.left} right ${t.rect?.right}${shown ? '' : '  (not shown)'}  ${verdict(ok)}`);
      }
      const pageOk = r.page.scrollWidth <= 390;
      pass = pass && pageOk;
      lines.push(`390x844  ${path}  page scrollWidth ${r.page.scrollWidth}  ${verdict(pageOk)}`);
      data.push({ path, ...r });
    } finally { await closeAll(c); }
  }
  if (measured === 0) { pass = false; lines.push('no shown tab row was measured'); }
  lines.push('not reachable signed out: /dashboard (its tab row needs a server session)');
  return { id: '3', title: 'The role="tablist" row does not overflow at 390', sizes: '390x844 only', pass, lines, data };
}

// --- 4. The docked composer hides no answer line -------------------------------------------------------------------

/** The last line box of the text under `root` (a page expression): the last client rect of its last shown text node. */
const LAST_LINE = (root) => `(() => {${LIB}
  const a = ${root};
  if (!a) return null;
  const w = document.createTreeWalker(a, NodeFilter.SHOW_TEXT); let n, last = null, rects = [];
  while ((n = w.nextNode())) {
    if (n.nodeValue.trim() === '') continue;
    const range = document.createRange(); range.selectNodeContents(n);
    const rs = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    if (rs.length) { last = n; rects = rs; }
  }
  if (!last) return null;
  const r = rects[rects.length - 1];
  return { top: f1(r.top), bottom: f1(r.bottom), left: f1(r.left), right: f1(r.right), text: last.nodeValue.trim().slice(-40) };
})()`;

/**
 * "Scrolled to the end": the scroll at which the docked bar rests in its own place below the run's results, its
 * bottom at the viewport's bottom (or the page's end, if that comes first). From there on the bar scrolls with the
 * page, so the room between the answer's last line and the bar's top is as large as any scroll can make it: if the bar
 * covers the line here, no scroll uncovers it. (On the home page the marketing sections follow the results, so the
 * page's own end is far below the bar's rest.)
 */
const TO_REST = `(() => {
  const bar = ${Q.bar};
  if (!bar) return null;
  const prior = bar.style.position;
  bar.style.position = 'static';
  const rest = bar.getBoundingClientRect().bottom + scrollY;
  bar.style.position = prior;
  const top = Math.max(0, Math.min(document.documentElement.scrollHeight - innerHeight, rest - innerHeight));
  window.scrollTo({ top, behavior: 'instant' });
  return Math.round(top);
})()`;

export async function check4(ctx) {
  const lines = []; const data = []; let pass = true;
  for (const [path, file] of [['notebook', ctx.events.notebookPlain], ['chat', ctx.events.chatPlain]]) {
    for (const [w, h] of ALL_SIZES) {
      let c;
      try {
        c = await load(ctx, `4 ${path}@${w}`, [w, h], '/', { signedIn: true, mode: path === 'notebook' ? 'notebook' : 'standard', answer: answerOf(file) });
        const route = await finishedRun(c, file);
        const rest = await c.ev(TO_REST);
        await c.settle();
        if (ctx.plant === '4') await c.ev(PLANTS['4'](file.answerMarker));
        await c.frames();
        const line = await c.ev(LAST_LINE(ANSWER(file.answerMarker)));
        const resultsLine = await c.ev(LAST_LINE(`[...document.querySelectorAll('.query-results')].pop()`));
        const r = await c.ev(`(() => {${LIB} return { scrollY: f1(scrollY), maxScroll: document.documentElement.scrollHeight - innerHeight, vh: innerHeight, bar: R(${Q.bar}) }; })()`);
        const ok = !!line && !!r.bar && line.bottom <= r.bar.top + 0.5;
        pass = pass && ok;
        const inView = !!line && line.bottom > 0 && line.top < r.vh;
        lines.push(`${w}x${h}  ${path} path (route ${route})  scrollY ${r.scrollY} (bar's rest ${rest}, max ${r.maxScroll})  docked bar top ${r.bar ? r.bar.top : 'absent'}  last answer line ${line ? `${line.top}..${line.bottom} ("…${line.text}")` : 'absent'}${inView ? '' : ' (outside the viewport)'}  ${verdict(ok)}`);
        lines.push(`      reported: the results' last line ${resultsLine ? `${resultsLine.top}..${resultsLine.bottom} ("…${resultsLine.text}")` : 'absent'}`);
        data.push({ path, size: [w, h], route, rest, line, resultsLine, ...r, lastLineInViewport: inView, pass: ok });
        if (ctx.shots) await c.shot(ctx.shots(`check4-${path}-${w}`));
      } finally { await closeAll(c); }
    }
  }
  return { id: '4', title: 'The docked composer hides no answer line (scrolled to the end)', sizes: '390x844, 1280x720, 1440x900; the notebook and chat paths, a finished run with no pause, the fixture session', pass, lines, data };
}

// --- 5. #802: the answer's top in view when a paused run's answer arrives ------------------------------------------
//
// Seat ruling 7042757712 (amendment 1): the reader who does not scroll is a pin; the reds are a reader who has
// scrolled. Every scroll here is made just before the arrival event is pushed, after Allow and after the events that
// follow it, so the view at the arrival is the one the variant names:
//   'none'  the pin: no scroll; the answer arrives in view and `scrollY` does not change at the arrival;
//   'card'  red 1 (W9's state): mouse-wheel scrolls until the steps' consent card's top is at the header's bottom;
//   'end'   red 2 (variant (c)): the page scrolled to its end;
//   'y'     variant (f) on a run with no pause (no card): the wheel to the `scrollY` red 1 reached on that path and size.

const CARD = `document.querySelector('[data-part="consent-step"][data-consent-place="steps"]')`;

/** The reader's scroll for `variant`; returns what it aimed at and where it landed. */
async function readerScroll(c, variant, targetY) {
  const before = await c.ev('scrollY');
  if (variant === 'end') {
    await c.ev(`window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })`);
    await c.settle();
    return { variant, before, target: await c.ev('document.documentElement.scrollHeight - innerHeight'), after: await c.ev('scrollY') };
  }
  let card = null;
  let target;
  if (variant === 'card') {
    const r = await c.ev(`(() => {${LIB} const card = ${CARD}; const header = document.querySelector('header'); return { card: R(card), headerBottom: header ? f1(header.getBoundingClientRect().bottom) : 0 }; })()`);
    if (!r.card) throw new Error("no consent card in the run's steps to scroll to");
    card = r.card;
    target = before + r.card.top - r.headerBottom;
  } else {
    target = targetY;
  }
  for (let i = 0; i < 3; i += 1) {
    const now = await c.ev('scrollY');
    if (Math.abs(now - target) <= 2) break;
    await c.wheel(target - now);
    await c.settle();
  }
  return { variant, before, cardBefore: card, target: Math.round(target * 10) / 10, after: await c.ev('scrollY') };
}

/** Plant 5: a scroll injected at the arrival (the answer's first render moves the page), so the pin must read FAIL. */
const PLANT_5 = `(() => {
  const o = new MutationObserver(() => {
    if (document.querySelector('[data-part="answer"]')) { o.disconnect(); window.scrollBy({ top: 240, behavior: 'instant' }); }
  });
  o.observe(document.body, { childList: true, subtree: true });
  return true;
})()`;

/**
 * One run of `file` at `size` (a paused file is answered Allow at the prompt), with its timeline and the reader's
 * scroll `variant` made just before the arrival.
 */
async function run5(ctx, label, size, file, variant, targetY) {
  let c;
  const timeline = [];
  try {
    c = await load(ctx, label, size, '/', { signedIn: true, mode: file.route === '/api/query-notebook' ? 'notebook' : 'standard', answer: answerOf(file) });
    const snap = async (at, extra = {}) => { const row = { at, ...(await c.ev(SNAP(file.answerMarker))), ...extra }; timeline.push(row); return row; };
    await snap('loaded');
    await ask(c, QUESTION);
    await c.settle();
    await snap('sent');
    const route = await c.ev('window.__lm.streams[0].path');
    let arrival = null; let first = null; let live = null; let scroll = null; let beforeArrival = null;
    await feed(c, file, {
      onReader: async (action) => {
        if (action !== 'allow') throw new Error(`unknown reader action ${action}`);
        // The pause's allowing button reads "Enable" since S4 W2b (S100); the reader action is still named `allow`.
        await c.until(`Boolean(${Q.promptButton('Enable')})`, 5000, 'the prompt\'s Enable');
        const scrolled = await c.click(Q.promptButton('Enable'), 'Enable at the prompt');
        await c.frames();
        await snap('click', { scrolledToReachAllow: scrolled });
        await c.until(`!${Q.prompt}`, 10000, 'the prompt to unmount after Allow');
        await c.settle();
        await snap('prompt unmounted');
      },
      beforeArrival: async () => {
        if (variant !== 'none') {
          scroll = await readerScroll(c, variant, targetY);
          await snap(`reader scrolled (${variant})`);
        }
        if (ctx.plant === '5') await c.ev(PLANT_5);
        beforeArrival = await c.ev('scrollY');
      },
      onEvent: async (event, { arrival: isArrival }) => {
        const name = event.type === 'phase' ? `phase ${event.name}` : event.phase ? `${event.type} ${event.phase}` : event.panel ? `${event.type} ${event.panel}` : event.type;
        if (isArrival) {
          await c.frames();
          first = await snap(`arrival (${name}), first frame`);
          await c.settle();
          arrival = await snap(`arrival (${name}), settled`);
          live = await c.ev(LIVE);
        } else {
          await c.settle();
          await snap(event.phase === 'consent_pause' ? `pause (${name})` : name);
        }
      },
    });
    if (ctx.shots) await c.shot(ctx.shots(`check5-${label.replace(/[^a-z0-9]+/gi, '-')}`));
    return { route, variant, scroll, beforeArrival, first, arrival, timeline, live, consentWrites: await c.ev('window.__lm.consentWrites') };
  } finally { await closeAll(c); }
}

const inView = (row) => !!row && !!row.answer && row.answer.top >= (row.header ? row.header.bottom : 0) - 0.5 && row.answer.top < row.vh;
const rowLine = (r) => `${r.at}: scrollY ${r.scrollY}  prompt ${r.prompt ? `${r.prompt.top}..${r.prompt.bottom}` : '-'}  card ${r.card ? `${r.card.top}..${r.card.bottom}` : '-'}  answer ${r.answer ? `${r.answer.top}..${r.answer.bottom}` : '-'}  focus ${r.active.body ? 'body' : `${r.active.tag}${r.active.text ? ` "${r.active.text}"` : ''}${r.active.rect ? ` @${r.active.rect.top}` : ''}`}`;
const scrollLine = (s) => (s ? `scroll target ${s.target}${s.cardBefore ? ` (card before the scroll ${s.cardBefore.top}..${s.cardBefore.bottom})` : ''}  scrollY before ${s.before} after ${s.after}` : 'no scroll');
// FIX-1 FX2b: the topmost author line's top against the header's bottom, recorded only (no verdict reads it).
const authorLine = (row) => (row?.author
  ? `author line (${row.authorLines}) top ${row.author.top} ${row.author.top >= (row.header ? row.header.bottom : 0) - 0.5 ? 'at or below' : 'ABOVE'} the header's bottom`
  : 'no author line');
const arrivalLine = (r) => `at the arrival: scrollY ${r.arrival?.scrollY} (just before ${r.beforeArrival})  answer ${r.arrival?.answer ? `${r.arrival.answer.top}..${r.arrival.answer.bottom}` : 'absent'}  ${authorLine(r.arrival)}  header bottom ${r.arrival?.header?.bottom}  viewport bottom ${r.arrival?.vh}`;

export async function check5(ctx) {
  const lines = []; const data = { runs: {} }; let pass = true;
  const P = ctx.events.notebookPaused; const C = ctx.events.chatPaused;
  const NP = ctx.events.notebookPlain; const CP = ctx.events.chatPlain;
  const judged = [];
  for (const size of [SIZES.phone, SIZES.laptop]) {
    const [w, h] = size;
    const runs = data.runs[w] = {};
    runs.pinNotebook = await run5(ctx, `5 pin notebook@${w}`, size, P, 'none');
    runs.pinChat = await run5(ctx, `5 pin chat@${w}`, size, C, 'none');
    runs.red1Notebook = await run5(ctx, `5 red1 notebook@${w}`, size, P, 'card');
    runs.red1Chat = await run5(ctx, `5 red1 chat@${w}`, size, C, 'card');
    runs.red2Notebook = await run5(ctx, `5 red2 notebook@${w}`, size, P, 'end');
    runs.red2Chat = await run5(ctx, `5 red2 chat@${w}`, size, C, 'end');
    runs.dNotebook = await run5(ctx, `5 d notebook@${w}`, size, NP, 'none');
    runs.dChat = await run5(ctx, `5 d chat@${w}`, size, CP, 'none');
    runs.fCardNotebook = await run5(ctx, `5 f-card notebook@${w}`, size, NP, 'y', runs.red1Notebook.scroll.after);
    runs.fCardChat = await run5(ctx, `5 f-card chat@${w}`, size, CP, 'y', runs.red1Chat.scroll.after);
    runs.fEndNotebook = await run5(ctx, `5 f-end notebook@${w}`, size, NP, 'end');
    runs.fEndChat = await run5(ctx, `5 f-end chat@${w}`, size, CP, 'end');

    const pin = runs.pinNotebook;
    const pinOk = inView(pin.arrival) && Math.abs(pin.arrival.scrollY - pin.beforeArrival) <= 0.5;
    const r1 = runs.red1Notebook; const r1Ok = inView(r1.arrival);
    const r2 = runs.red2Notebook; const r2Ok = inView(r2.arrival);
    judged.push(pinOk, r1Ok, r2Ok);
    lines.push(`${w}x${h}  PIN (no scroll), notebook path (route ${pin.route})  ${arrivalLine(pin)}  in view ${inView(pin.arrival)}, scrollY change ${Math.round((pin.arrival.scrollY - pin.beforeArrival) * 10) / 10}  ${verdict(pinOk)}`);
    lines.push(`${w}x${h}  RED 1 (card's top to the header), notebook path  ${scrollLine(r1.scroll)}  ${arrivalLine(r1)}  ${verdict(r1Ok)}`);
    lines.push(`${w}x${h}  RED 2 (the page's end), notebook path  ${scrollLine(r2.scroll)}  ${arrivalLine(r2)}  ${verdict(r2Ok)}`);
  }
  pass = judged.every(Boolean);

  lines.push('Recorded, not PASS or FAIL:');
  for (const size of [SIZES.phone, SIZES.laptop]) {
    const [w] = size;
    const runs = data.runs[w];
    const rec = (tag, r) => `  ${tag} at ${w} (route ${r.route})  ${scrollLine(r.scroll)}  ${arrivalLine(r)}  in view ${inView(r.arrival)}  scrollY change at the arrival ${Math.round((r.arrival.scrollY - r.beforeArrival) * 10) / 10}`;
    lines.push(rec('the pin on the chat path', runs.pinChat));
    lines.push(rec('red 1 on the chat path', runs.red1Chat));
    lines.push(rec('red 2 on the chat path', runs.red2Chat));
    lines.push(rec('(d) no pause, no scroll, notebook path', runs.dNotebook));
    lines.push(rec('(d) no pause, no scroll, chat path', runs.dChat));
    lines.push(rec("(f) no pause, red 1's scroll (to its scrollY), notebook path", runs.fCardNotebook));
    lines.push(rec("(f) no pause, red 1's scroll (to its scrollY), chat path", runs.fCardChat));
    lines.push(rec('(f) no pause, the page\'s end, notebook path', runs.fEndNotebook));
    lines.push(rec('(f) no pause, the page\'s end, chat path', runs.fEndChat));
    lines.push(`  (e) live regions at the arrival, notebook pin at ${w}: ${JSON.stringify(runs.pinNotebook.live)}`);
    lines.push(`  (e) live regions at the arrival, chat pin at ${w}: ${JSON.stringify(runs.pinChat.live)}`);
    for (const [tag, r] of [['pin, notebook', runs.pinNotebook], ['red 1, notebook', runs.red1Notebook], ['red 1, chat', runs.red1Chat]]) {
      lines.push(`  (a) timeline, ${tag} at ${w}:`);
      for (const row of r.timeline) lines.push(`      ${rowLine(row)}`);
    }
  }
  return { id: '5', title: "#802 (amended by ruling 7042757712): the pin, and the answer's top in view at the arrival after the reader has scrolled", sizes: '390x844 and 1280x720; judged on the notebook path, the chat path recorded; the fixture session', pass, lines, data };
}

// --- 6. #786 item 3: focus in view after the Settings overlay closes ------------------------------------------------

async function focusAfterOverlay(ctx, size) {
  const [w, h] = size;
  let c;
  const steps = [];
  try {
    c = await load(ctx, `6@${w}`, size, '/', { flows: 'fixture' });
    const at = async (name) => { steps.push({ at: name, ...(await c.ev(`(() => {${LIB} return { scrollY: f1(scrollY), docHeight: document.documentElement.scrollHeight, panelOpen: Boolean(${Q.pickPanel}), dialog: Boolean(${Q.dialog}), flowsReads: window.__lm.reads.flows, flows503: window.__lm.answered.flows503, active: describe(document.activeElement) }; })()`)) }); };
    await openMenuGroup(c, 'Data sources');
    await c.click(Q.item('Only the ones I pick'), 'Only the ones I pick');
    await c.until(`Boolean(${Q.pickPanel})`, 20000, 'the picker panel');
    await c.settle();
    await c.until(`${Q.pickBoxes}.some((b) => !b.disabled)`, 10000, 'a pick control');
    await c.click(`${Q.pickBoxes}.find((b) => !b.disabled)`, 'the first pick control');
    await c.until(`${Q.pickBoxes}.some((b) => b.checked)`, 5000, 'a source picked');
    await c.settle();
    await at('panel open, a source picked');
    const openOverlay = async (what) => {
      const via = (await c.ev(`Boolean(${Q.whereLink})`)) ? 'the where-line link' : 'the menu footer link';
      if (via === 'the where-line link') await c.click(Q.whereLink, `${via} (${what})`);
      else { await openMenuGroup(c, 'Data sources'); await c.click(Q.item('All data sources and your consent'), `${via} (${what})`); }
      await c.until(`Boolean(${Q.dialog})`, 15000, `the Settings overlay (${what})`);
      return via;
    };
    const closeOverlay = async () => {
      await c.key('Escape');
      await c.until(`!${Q.dialog}`, 6000, 'the overlay closed by Escape');
      await c.settle();
    };
    // Control: the statement read as served, so the refresh keeps the panel.
    let n = await c.ev('window.__lm.reads.flows');
    const viaControl = await openOverlay('control');
    await c.until(`window.__lm.reads.flows > ${n}`, 15000, 'the overlay\'s consent refresh (control)');
    await sleep(800);
    await at('control: overlay open');
    await closeOverlay();
    await at('control: overlay closed');
    // The sequence: a refresh whose /api/flows read is answered 503, which closes the panel under the overlay.
    n = await c.ev('window.__lm.reads.flows');
    await c.ev(`window.__lm.cfg.flows503From = ${n + 1}`);
    const viaTest = await openOverlay('test');
    await c.until(`window.__lm.answered.flows503 > 0`, 15000, 'the overlay\'s consent refresh answered 503');
    await c.until(`!${Q.pickPanel}`, 10000, 'the panel to close under the overlay');
    await sleep(800);
    await at('overlay open, panel closed by the refresh');
    await closeOverlay();
    await sleep(300);
    await c.settle();
    await at('overlay closed');
    const r = await c.ev(`(() => {${LIB} const header = document.querySelector('header'); return { vw: innerWidth, vh: innerHeight, scrollY: f1(scrollY), header: R(header), active: describe(document.activeElement) }; })()`);
    if (ctx.shots) await c.shot(ctx.shots(`check6-${w}`));
    return { size: [w, h], via: [viaControl, viaTest], steps, ...r };
  } finally { await closeAll(c); }
}

export async function check6(ctx) {
  const lines = []; const data = []; let pass = true;
  for (const size of [SIZES.phone, SIZES.laptop]) {
    const r = await focusAfterOverlay(ctx, size);
    const b = r.active.rect;
    const ok = !!b && b.top >= -0.5 && b.bottom <= r.vh + 0.5 && b.left >= -0.5 && b.right <= r.vw + 0.5;
    const judged = size === SIZES.phone;
    if (judged) pass = pass && ok;
    lines.push(`${size[0]}x${size[1]}  opened by ${r.via[1]}  focus ${r.active.body ? 'body (no element)' : `${r.active.tag} "${r.active.text || r.active.ariaLabel || ''}" (in ${r.active.part})`}  ${box(b)}  scrollY ${r.scrollY}  viewport ${r.vw}x${r.vh}  ${judged ? verdict(ok) : `${verdict(ok)} (reported, not judged)`}`);
    for (const s of r.steps) lines.push(`      ${s.at}: scrollY ${s.scrollY}  page height ${s.docHeight}  panel ${s.panelOpen ? 'open' : 'closed'}  overlay ${s.dialog ? 'open' : 'closed'}  flows reads ${s.flowsReads} (503: ${s.flows503})  focus ${s.active.body ? 'body' : `${s.active.tag} "${s.active.text || s.active.ariaLabel || ''}"`}${s.active.rect ? ` @${s.active.rect.top}` : ''}`);
    data.push({ ...r, pass: ok, judged });
  }
  return { id: '6', title: "#786 item 3: after the sequence, the focused element's box is inside the viewport", sizes: '390x844 (judged), 1280x720 (reported); the home page signed out, the statement from the tracked fixture', pass, lines, data };
}

// --- 7. OF3b (website #810): a "Map" answer, in a real browser, and the hosts it makes the page contact ---------------
//
// Criteria 8, 9 and 12. On /ask's surface (Standard; fold 7: the home page offers no format), with the local session
// check 8 uses, one run as "Auto" (the base's answer: `chat-plain`) and
// one as "Map" (`chat-map`, the real route's stream for the plain map), each in its own session, each recording every
// request its page starts (`notes.requests`). Then:
//   8   the map part follows the answer: the plot, the count line, the table under its caption, "Download map data";
//       the table's region is reached by the keyboard (Tab from the count line); the written answer shows;
//       under envelope-order (a third session) the map part renders too, once, after the answer (fold 5, flag 6);
//   9   the plot's alternative text is the counts' sentence; the row whose name carries markup shows it as text, and
//       no element of that markup exists in the page;
//   12  every host the "Map" session contacted is one the "Auto" session contacted.
// `--plant 7` adds an image from another host to the map part before the hosts are read, so 12 must read FAIL.

const MAP_PLANT_HOST = 'plant.layout-measure.invalid';
// OF4 criterion 1's pin: before a click, the page makes no request to the map provider's host. The plant requests it.
const PLANT_7P = `(() => { const i = document.createElement('img'); i.src = 'https://${PROVIDER_HOSTS[0]}/layout-measure-plant.png'; i.alt = ''; document.body.append(i); return true; })()`;
const PLANT_7 = `(() => { const m = document.querySelector('[data-part="map"]'); if (!m) return false; const i = document.createElement('img'); i.src = 'https://${MAP_PLANT_HOST}/p.png'; i.alt = ''; m.append(i); return true; })()`;
const MAP_READ = `(() => {${LIB}
  const m = document.querySelector('[data-part="map"]');
  const plot = m && m.querySelector('svg[data-part="map-plot"]');
  const region = m && m.querySelector('[data-part="map-table"]');
  const caption = region && region.querySelector('caption');
  const answer = document.querySelector('[data-part="answer"]');
  const cells = region ? [...region.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((td) => td.textContent)) : [];
  return {
    part: R(m), answer: R(answer), answerText: T(answer).slice(0, 80),
    plot: R(plot), role: plot && plot.getAttribute('role'), alt: plot && plot.getAttribute('aria-label'), points: plot ? plot.querySelectorAll('circle').length : 0,
    countLine: T(m && m.querySelector('[data-part="map-count-line"]')), caption: T(caption),
    region: R(region), regionTabIndex: region ? region.tabIndex : null, rows: cells,
    download: T(m && m.querySelector('[data-part="map-download"]')),
    openButton: T(m && m.querySelector('[data-part="map-open"]')), openLine: T(m && m.querySelector('[data-part="map-open-line"]')),
    markupElements: m ? m.querySelectorAll('b, img').length : null,
    answerBeforeMap: !!(answer && m && (answer.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING)),
  };
})()`;

export async function check7(ctx) {
  const lines = []; const data = []; let pass = true;
  if (!ctx.sessionCookie) {
    return { id: '7', title: 'OF3b: a "Map" answer', sizes: '', pass: null, lines: ['ERROR: no LAYOUT_MEASURE_SESSION_COOKIE: /ask renders its sign-in panel without a session'], data };
  }
  const file = ctx.events.chatMap;
  const judge = (ok, text) => { pass = pass && ok; lines.push(`${text}  ${verdict(ok)}`); };
  for (const size of [SIZES.phone, SIZES.laptop]) {
    let base; let map; let envelope;
    try {
      base = await load(ctx, `7 auto@${size[0]}`, size, '/ask', { mode: 'standard', signedIn: true, answer: answerOf(ctx.events.chatPlain) });
      await finishedRun(base, ctx.events.chatPlain);
      await base.settle();
      const baseHosts = hostsOf(base.notes);

      map = await load(ctx, `7 map@${size[0]}`, size, '/ask', { mode: 'standard', signedIn: true, outputFormat: 'plain-map@1' });
      await ask(map, QUESTION);
      const sent = await map.ev('window.__lm.streams[0]');
      await feed(map, file);
      await map.until(`Boolean(document.querySelector('[data-part="map"]'))`, 10000, 'the map part');
      await map.settle();
      const r = await map.ev(MAP_READ);
      // Keyboard: from the count line, Tab reaches the table's region.
      await map.click(`document.querySelector('[data-part="map-count-line"]')`, 'the count line');
      await map.key('Tab');
      await map.frames();
      const focused = await map.ev(`(() => { const a = document.activeElement; return a ? a.getAttribute('data-part') : null; })()`);
      if (ctx.plant === '7') await map.ev(PLANT_7);
      if (ctx.plant === '7p') await map.ev(PLANT_7P);
      await sleep(800);
      const mapHosts = hostsOf(map.notes);
      const extra = mapHosts.filter((h) => !baseHosts.includes(h));
      const w = size[0];
      judge(sent?.outputFormat?.id === 'plain-map' && sent?.mcpOnly === true, `${w}  the send carries the plain map, with one panel: ${JSON.stringify({ outputFormat: sent?.outputFormat, mcpOnly: sent?.mcpOnly })}`);
      judge(r.answerText.includes(file.answerMarker) && r.answerBeforeMap, `${w}  8: the written answer shows, before the map part ("${r.answerText.slice(0, 40)}…")`);
      judge(!!r.plot && r.plot.height > 0 && r.points === 3 && r.role === 'img', `${w}  8: the plot ${box(r.plot)}, ${r.points} points, role ${r.role}`);
      judge(r.countLine === '3 of 5 rows mapped; 2 had no location.', `${w}  8: the count line "${r.countLine}"`);
      judge(r.caption === 'The 3 mapped rows from dataset pts1-0001' && r.rows.length === 3, `${w}  8: the table's caption "${r.caption}", ${r.rows.length} rows`);
      judge(focused === 'map-table' && r.regionTabIndex === 0, `${w}  8: Tab from the count line focuses ${focused} (tabIndex ${r.regionTabIndex})`);
      judge(r.download === 'Download map data', `${w}  8: the save action "${r.download}"`);
      judge(r.alt === 'Map of 3 points from dataset pts1-0001. 2 rows had no location.', `${w}  9: the plot's alternative text "${r.alt}"`);
      const markupRow = r.rows.find((row) => row[1].includes('<b>'));
      judge(!!markupRow && r.markupElements === (ctx.plant === '7' ? 0 : 0), `${w}  9: the name with markup shows as text ("${markupRow ? markupRow[1].slice(0, 50) : 'absent'}"), elements from it in the map part: ${r.markupElements}`);
      judge(r.openButton === 'Open this map on Squidmaps' && r.openLine.startsWith('This sends Squidmaps'), `${w}  OF4 1: the button "${r.openButton}" and its line (a build with a site origin set)`);
      // OF4 criterion 1 (pin): the map part shows its button, and no request went to the map provider's host before a click.
      const providerHits = map.notes.requests.filter((q) => q.host !== null && PROVIDER_HOSTS.includes(q.host.replace(/:\d+$/, '')));
      judge(providerHits.length === 0, `${w}  OF4 1 (pin): requests to the map provider's host before a click: ${JSON.stringify(providerHits.map((q) => `${q.type} ${q.host}${q.path}${q.failed ? ` (failed: ${q.failed})` : ''}`))}`);
      judge(extra.length === 0, `${w}  12: hosts the "Map" answer contacted that the "Auto" answer did not: ${JSON.stringify(extra)} (Auto ${JSON.stringify(baseHosts)}; Map ${JSON.stringify(mapHosts)})`);
      if (ctx.shots) await map.shot(ctx.shots(`check7-map-${w}`));

      envelope = await load(ctx, `7 envelope@${size[0]}`, size, '/ask', { mode: 'standard', signedIn: true, outputFormat: 'plain-map@1', layout: 'envelope-order@2' });
      await ask(envelope, QUESTION);
      await feed(envelope, file);
      await envelope.settle();
      // Fold 5, flag 6 (the seat's 7224717454): a reader's layout choice does not hide the map; under envelope-order the
      // map part renders once, with its plot, after the answer it belongs to.
      const e = await envelope.ev(`(() => {
        const maps = [...document.querySelectorAll('[data-part="map"]')];
        const answer = [...document.querySelectorAll('[data-part="answer"]')][0] || null;
        return { map: maps.length, plots: document.querySelectorAll('svg[data-part="map-plot"]').length,
          afterAnswer: !!(answer && maps[0] && (answer.compareDocumentPosition(maps[0]) & Node.DOCUMENT_POSITION_FOLLOWING)),
          layout: (document.querySelector('[data-part="layout-line"]') || {}).textContent || null };
      })()`);
      judge(e.map === 1 && e.plots === 1 && e.afterAnswer && /envelope-order/.test(String(e.layout)), `${w}  8 (fold 5): under envelope-order the map part renders once, after the answer (${e.map} map parts, ${e.plots} plots; "${e.layout}")`);
      data.push({ size, sent, read: r, focused, baseHosts, mapHosts, extra, envelope: e, requests: { base: base.notes.requests, map: map.notes.requests } });
    } finally {
      await closeAll(base); await closeAll(map); await closeAll(envelope);
    }
  }
  return { id: '7', title: 'OF3b: a "Map" answer shows its map part, its text and table as text, and contacts no new host', sizes: '390x844, 1280x720; /ask signed in (a local session), Standard, the chat path', pass, lines, data };
}

// --- 8. OF3b (website #810): the menu on /ask, signed in (criterion 7 and the brief's folds 1 and 2) ----------------
//
// Needs a local build's session cookie (LAYOUT_MEASURE_SESSION_COOKIE, minted for that build's own throwaway secret and
// set by CDP; never printed). Reads, on `/ask` in Standard with Compare On: "Map" under Output format with its two
// lines; choose "Map" (no dialog opens): Compare off with its reason; choose "Auto": Compare offered again, and its
// value; Session type Sandbox: "Map" off with its reason; Standard: "Map" offered again.

const MENU_ROW = (label) => `(() => { const e = ${Q.item(label)}; if (!e) return null; const q = (c) => { const x = e.querySelector(c); return x ? x.textContent.replace(/\\s+/g, ' ').trim() : null; }; return { value: q('.ui-menu-item-value'), description: q('.ui-menu-item-description'), reason: q('.ui-menu-item-reason'), disabled: e.getAttribute('aria-disabled') === 'true' }; })()`;

async function c8OpenMenu(c) {
  await c.click(Q.trigger, 'the harness menu trigger');
  await c.until(`Boolean(${Q.menu})`, 5000, 'the harness menu');
  await c.settle();
}

export async function check8(ctx) {
  const lines = []; const data = []; let pass = true;
  const judge = (ok, text) => { pass = pass && ok; lines.push(`${text}  ${verdict(ok)}`); };
  if (!ctx.sessionCookie) {
    return { id: '8', title: 'OF3b: the menu on /ask', sizes: '', pass: null, lines: ['ERROR: no LAYOUT_MEASURE_SESSION_COOKIE: /ask renders its sign-in panel without a session'], data };
  }
  // Fold 7 (the owner's D+C, OA-1283): the home page offers no format, and a "Map" stored on /ask is not sent from it.
  let home;
  try {
    home = await load(ctx, '8 home', SIZES.laptop, '/', { mode: 'standard', outputFormat: 'plain-map@1' });
    await c8OpenMenu(home);
    const items = await home.ev(`[...document.querySelectorAll('[data-part="harness-menu"] [role="menu"] .ui-menu-item-label')].map((e) => e.textContent.trim())`);
    await home.key('Escape');
    await ask(home, QUESTION);
    const sent = await home.ev('window.__lm.streams[0]');
    judge(!items.includes('Output format') && sent?.outputFormat === null && sent?.mcpOnly === false, `fold 7: the home page's menu ${JSON.stringify(items)}; with "Map" stored it sends ${JSON.stringify({ outputFormat: sent?.outputFormat, mcpOnly: sent?.mcpOnly })}`);
  } finally { await closeAll(home); }
  let c;
  try {
    c = await load(ctx, '8 /ask', SIZES.laptop, '/ask', { mode: 'standard', comparison: 'on', signedIn: true });
    const closeMenu = async () => { if (await c.ev(`Boolean(${Q.menu})`)) { await c.key('Escape'); await c.settle(); } };
    const choose = async (group, option) => { await openMenuGroup(c, group); await c.click(Q.item(option), option); await c.settle(); await closeMenu(); };
    const row = async (label, group) => { await closeMenu(); if (group) await openMenuGroup(c, group); else { await c.click(Q.trigger, 'the menu'); await c.until(`Boolean(${Q.menu})`, 5000, 'the menu'); } const r = await c.ev(MENU_ROW(label)); await closeMenu(); return r; };
    const COMPARE = 'Compare with a second harness';
    const compare0 = await row(COMPARE);
    const map0 = await row('Map', 'Output format');
    judge(!!map0 && !map0.disabled && map0.description === 'This site maps rows the AI chose from the data. Nothing is sent to a map service unless you choose to open the map there. The map shows at most 1,000 points.', `7: "Map" under Output format, its lines "${map0?.description}"`);
    judge(compare0?.value === 'On' && !compare0.disabled, `premise: Compare reads ${compare0?.value} before a map is chosen`);
    const dialogs0 = await c.ev(`document.querySelectorAll('[role="dialog"], [role="alertdialog"]').length`);
    await choose('Output format', 'Map');
    const dialogs1 = await c.ev(`document.querySelectorAll('[role="dialog"], [role="alertdialog"]').length`);
    judge(dialogs1 === dialogs0, `7: choosing "Map" opens no card (${dialogs0} -> ${dialogs1} dialogs)`);
    const compare1 = await row(COMPARE);
    judge(compare1?.disabled === true && compare1.value === 'Off' && compare1.reason === 'Not offered while a map format is chosen. Switch Output format to Auto to compare.', `7: with "Map", Compare ${JSON.stringify(compare1)}`);
    await choose('Output format', 'Auto - text as the AI writes it');
    const compare2 = await row(COMPARE);
    judge(compare2?.disabled === false && compare2.value === 'On', `fold 1: after "Auto", Compare is offered again (${!compare2?.disabled}) and reads its earlier value "${compare2?.value}"`);
    await choose('Output format', 'Map');
    await choose('Session type', 'Sandbox');
    const map1 = await row('Map', 'Output format');
    judge(map1?.disabled === true && map1.reason === 'Not offered in a Sandbox session. Switch Session type to Standard to use a map.', `7: in Sandbox, "Map" ${JSON.stringify(map1)}`);
    const formatValue = await row('Output format');
    lines.push(`      reported: in Sandbox with "Map" stored, Output format reads "${formatValue?.value}"`);
    await choose('Session type', 'Standard');
    const map2 = await row('Map', 'Output format');
    judge(map2?.disabled === false && map2.reason === null, `fold 2: in Standard again, "Map" is offered (${JSON.stringify(map2)})`);
    data.push({ compare0, map0, compare1, compare2, map1, formatValue, map2 });
    if (ctx.shots) await c.shot(ctx.shots('check8-ask'));
  } finally { await closeAll(c); }
  return { id: '8', title: 'OF3b: "Map" in the menu on /ask, and Compare and Sandbox beside it', sizes: '1280x720; /ask signed in (a local session), Standard, Compare On', pass, lines, data };
}

// --- 9. CV3a (website #837): a cited answer on the live surface (B1, B3, B5, B6) ------------------------------------------
//
// On the home page's surface in Standard, two runs of the same answer: one whose completion carries `cited_values` and
// one whose does not (the base's answer, uncited). The cited run's answer puts a figure after a multi-byte character and
// in bold, one in a table cell, the same cell again later, and a value carrying markup. Then:
//   B1  each place is one mark with a box; a pointer's click on one opens its detail (D1.a); Enter on another, focused,
//       opens its; Space on a third opens its;
//   B3  the list's disclosure opens by Enter from its summary, and Tab then reaches each entry in turn;
//   B5  no element is made from the value with markup, in the answer, the detail or the list;
//   B6  every host the cited run's page contacted is one the uncited run's page contacted.
// `--plant 9` adds an image from another host beside the list before the hosts are read, so B6 must read FAIL.

const CITED_PLANT_HOST = 'plant.layout-measure.invalid';
const PLANT_9 = `(() => { const m = document.querySelector('[data-part="cited-values"]'); if (!m) return false; const i = document.createElement('img'); i.src = 'https://${CITED_PLANT_HOST}/p.png'; i.alt = ''; m.append(i); return true; })()`;
const CITED_ANSWER = [
  'Ñandú café — the Bronx had **1,694,251** complaints.',
  '',
  '| Borough | Count |',
  '|---|---|',
  '| Staten Island | 581,937 |',
  '',
  '- A name the source returned: <b>Bold</b>',
  '',
  'Again, Staten Island had 581,937.',
];

/**
 * CV3c (check 11's long value): a text value of more than 150 characters, after text in its sentence and followed by a
 * full stop. Drawn as one box, it fills the column and the full stop wraps alone; drawn as text, it breaks with the
 * text around it.
 */
const LONG_VALUE = 'Department of Housing Preservation and Development, Division of Code Enforcement, Bureau of Emergency Repair and Inspection Services for Multiple Dwellings in the Bronx and Upper Manhattan';
// The text before the value is short enough that the value's first word fits after it at 390 and at 1,280, so (ii)
// reads the mark's shape, not a lead-in that fills the line (the first draft's did at 1,280, measured).
const LONG_SENTENCE = `The office named was ${LONG_VALUE}.`;
/** Check 9's value with markup: more than its shown text, `<b>Bold</b>`, so the detail draws it (W24 = C). */
const MARKUP_VALUE = '<b>Bold</b> <i>more</i>';

/**
 * The cited run's file: the base's (`chat-plain`) with a data call, and its answer's list on the completion. `long`
 * adds check 11's long value as a fourth entry, in a paragraph of its own after the answer.
 */
function citedFiles(plain, { long = false } = {}) {
  const lines = long ? [...CITED_ANSWER, '', LONG_SENTENCE] : CITED_ANSWER;
  const answer = lines.join('\n');
  const at = (shown, k = 0) => {
    let i = -1;
    for (let j = 0; j <= k; j++) i = answer.indexOf(shown, i + 1);
    const s = Buffer.byteLength(answer.slice(0, i), 'utf8');
    return [s, s + Buffer.byteLength(shown, 'utf8')];
  };
  const list = [
    { n: 1, value: 1694251, shown: '1,694,251', call: 2, row: 2, column: 'count', places: [at('1,694,251')] },
    { n: 2, value: '581937', shown: '581,937', call: 2, row: 1, column: 'count', places: [at('581,937'), at('581,937', 1)] },
    // CV3c (W24 = C): the value carries markup beyond its shown text, so its detail draws D3 and B5 can read it.
    { n: 3, value: MARKUP_VALUE, shown: '<b>Bold</b>', call: 2, row: 3, column: 'name', places: [at('<b>Bold</b>')] },
    ...(long ? [{ n: 4, value: LONG_VALUE, shown: LONG_VALUE, call: 2, row: 3, column: 'agency', places: [at(LONG_VALUE)] }] : []),
  ];
  const getData = { type: 'query', dataset_id: 'cnt1-0001', query: 'SELECT *' };
  const dataLines = [
    { type: 'progress', panel: 'withMcp', message: 'Querying the data', phase: 'tool_start', iteration: 2, args: getData, toolName: 'socrata__get_data', operationType: 'query' },
    { type: 'progress', panel: 'withMcp', message: 'Querying the data', phase: 'tool_complete', iteration: 2, args: getData, toolName: 'socrata__get_data', operationType: 'query', duration_ms: 300 },
  ];
  const calls = [
    { name: 'load_source', operationType: 'load_source', args: { alias: 'socrata' } },
    { name: 'socrata__get_data', operationType: 'query', args: getData, resultSummary: { rows: 3, columns: 2 } },
  ];
  const build = (cited) => {
    const events = [];
    for (const e of plain.events) {
      if (e.type === 'complete' && e.panel === 'withMcp') {
        events.push(...dataLines);
        events.push({ ...e, data: { ...e.data, tools_called: calls, ...(cited ? { cited_values: list } : {}) } });
      } else events.push(e);
    }
    return { ...plain, name: cited ? 'chat-cited' : 'chat-uncited', answerMarker: 'Ñandú', answer: lines, events };
  };
  return { cited: build(true), uncited: build(false), list };
}

const CITED_READ = `(() => {${LIB}
  const answer = document.querySelector('[data-part="answer"]');
  const marks = answer ? [...answer.querySelectorAll('[data-part="cited-mark"]')] : [];
  const detail = document.querySelector('[data-part="answer"] [data-part="cited-detail"]');
  const parts = [...document.querySelectorAll('[data-part="answer"], [data-part="cited-values"]')];
  return {
    // CV3c (Q-C = C1): the mark is the number's native button; the value is the text of the element around it, outside
    // the button, with no role and no tabindex.
    marks: marks.map((m) => {
      const v = m.closest('[data-part="cited-mark-value"]');
      const own = v ? v.cloneNode(true) : null;
      if (own) for (const b of own.querySelectorAll('button')) b.remove();
      return {
        n: Number(m.getAttribute('data-cited-n')), box: R(m), tag: m.tagName.toLowerCase(), type: m.getAttribute('type'), name: m.getAttribute('aria-label'), expanded: m.getAttribute('aria-expanded'),
        inButton: m.textContent, text: own ? own.textContent : null, valueRole: v ? v.getAttribute('role') : null, valueTabindex: v ? v.getAttribute('tabindex') : null,
      };
    }),
    detail: detail ? { n: Number(detail.getAttribute('data-cited-n')), heading: T(detail.querySelector('[data-part="cited-detail-heading"]')), value: T(detail.querySelector('[data-part="cited-detail-value"]')) } : null,
    markupElements: parts.reduce((k, p) => k + p.querySelectorAll('b, i, img, a[href*="evil"]').length, 0),
    count: T(document.querySelector('[data-part="cited-count"]')),
  };
})()`;
const ACTIVE = `(() => { const a = document.activeElement; return a ? { part: a.getAttribute('data-part'), n: a.getAttribute('data-cited-n'), tag: a.tagName.toLowerCase() } : null; })()`;
const markAt = (n) => `document.querySelector('[data-part="answer"] [data-part="cited-mark"][data-cited-n="${n}"]')`;
/** CV3c: the value's element of mark `n`, which a pointer chooses as the number's button is chosen. */
const valueAt = (n) => `document.querySelector('[data-part="answer"] [data-part="cited-mark-value"][data-cited-n="${n}"]')`;

export async function check9(ctx) {
  const lines = []; const data = []; let pass = true;
  const judge = (ok, text) => { pass = pass && ok; lines.push(`${text}  ${verdict(ok)}`); };
  const { citedWord } = await import('../../../src/lib/cited-values/words.ts');
  const { cited, uncited, list } = citedFiles(ctx.events.chatPlain);
  for (const size of [SIZES.phone, SIZES.laptop]) {
    const w = size[0];
    let base; let c;
    try {
      base = await load(ctx, `9 uncited@${w}`, size, '/', { mode: 'standard', answer: answerOf(uncited) });
      await finishedRun(base, uncited);
      await base.until(`Boolean(document.querySelector('[data-part="answer"]'))`, 10000, 'the uncited answer');
      await base.settle();
      const baseRead = await base.ev(CITED_READ);
      const baseHosts = hostsOf(base.notes);

      c = await load(ctx, `9 cited@${w}`, size, '/', { mode: 'standard', answer: answerOf(cited) });
      await finishedRun(c, cited);
      await c.until(`Boolean(document.querySelector('[data-part="cited-mark"]'))`, 10000, 'the marks');
      await c.settle();
      const r0 = await c.ev(CITED_READ);
      const places = list.reduce((k, e) => k + e.places.length, 0);
      judge(baseRead.marks.length === 0, `${w}  premise: the uncited answer draws no mark (${baseRead.marks.length})`);
      judge(r0.marks.length === places && r0.marks.every((m) => m.box && m.box.width > 0 && m.box.height > 0 && m.tag === 'button' && m.type === 'button'),
        `${w}  B1: ${r0.marks.length} marks for ${places} places, each a button with a box (${r0.marks.map((m) => `${m.n}:${m.box ? `${m.box.width}x${m.box.height}` : 'none'}`).join(' ')})`);
      judge(list.every((e) => r0.marks.filter((m) => m.n === e.n).every((m) => m.name === citedWord('M1.a', { n: e.n, shown: e.shown }) && m.text === e.shown && m.inButton === String(e.n) && m.valueRole === null && m.valueTabindex === null)),
        `${w}  B1: each mark's value is its shown text, outside its button, which holds its number and is named by M1.a; the value's element has no role and no tabindex ("${r0.marks[0]?.text}" then "${r0.marks[0]?.inButton}", "${r0.marks[0]?.name}")`);
      // Pointer: on the value's text (CV3c, Q-C = C1).
      await c.click(valueAt(1), 'the value of mark 1');
      await c.frames();
      const r1 = await c.ev(CITED_READ);
      judge(r1.detail?.n === 1 && r1.detail.heading === citedWord('D1.a', { n: 1 }) && r1.marks.find((m) => m.n === 1)?.expanded === 'true',
        `${w}  B1 pointer: the value of mark 1 opens "${r1.detail?.heading}" ("${r1.detail?.value}")`);
      // Enter.
      await c.ev(`${markAt(2)}.focus()`);
      await c.key('Enter');
      await c.frames();
      const r2 = await c.ev(CITED_READ);
      judge(r2.detail?.n === 2 && r2.detail.heading === citedWord('D1.a', { n: 2 }), `${w}  B1 Enter: mark 2, focused, opens "${r2.detail?.heading}"`);
      // Space.
      await c.ev(`${markAt(3)}.focus()`);
      await c.key(' ');
      await c.frames();
      const r3 = await c.ev(CITED_READ);
      judge(r3.detail?.n === 3 && r3.detail.value === citedWord('D3', { value: MARKUP_VALUE }), `${w}  B1 Space: mark 3, focused, opens its detail, its value as text ("${r3.detail?.value}")`);
      // The list, by keyboard.
      await c.ev(`document.querySelector('[data-part="cited-list"] summary').focus()`);
      await c.key('Enter');
      await c.frames();
      const reached = [];
      for (let i = 0; i < list.length; i++) {
        await c.key('Tab');
        await c.frames();
        reached.push(await c.ev(ACTIVE));
      }
      judge(reached.every((a, i) => a?.part === 'cited-entry-button' && Number(a.n) === i + 1),
        `${w}  B3: Enter opens the list; Tab then reaches ${reached.map((a) => `${a?.part}#${a?.n}`).join(', ')}`);
      const r4 = await c.ev(CITED_READ);
      judge(r4.markupElements === 0, `${w}  B5: elements made from the value with markup, the detail and the list open: ${r4.markupElements}`);
      judge(r4.count === citedWord('C1.a.many', { count: list.length }), `${w}  B3: the count line "${r4.count}"`);
      if (ctx.plant === '9') await c.ev(PLANT_9);
      await sleep(800);
      const citedHosts = hostsOf(c.notes);
      const extra = citedHosts.filter((h) => !baseHosts.includes(h));
      judge(extra.length === 0, `${w}  B6: hosts the cited answer contacted that the uncited one did not: ${JSON.stringify(extra)} (uncited ${JSON.stringify(baseHosts)}; cited ${JSON.stringify(citedHosts)})`);
      if (ctx.shots) await c.shot(ctx.shots(`check9-cited-${w}`));
      data.push({ size, baseRead, r0, r1, r2, r3, reached, r4, baseHosts, citedHosts, extra, requests: { base: base.notes.requests, cited: c.notes.requests } });
    } finally {
      await closeAll(base); await closeAll(c);
    }
  }
  return { id: '9', title: 'CV3a: a cited answer marks its figures, opens each by pointer and keyboard, lists them, and contacts no new host', sizes: '390x844, 1280x720; the home page, Standard, the chat path', pass, lines, data };
}

// --- 10. CV3a (website #837): the record page with every other origin refused (B4) ----------------------------------------
//
// Against a real build whose database holds the record fixtures (`--fixtures <expect.json>`, written with them): each
// record's page, in a session that fails every request to any origin but the page's own. The page draws the marks and
// the list from the record's bytes: as many marks as places that hold `shown`, the list with every entry, S9 where an
// entry is not marked (a BlobRef output's included), nothing for a record with no cited values; a mark opens its detail;
// and the page asked no other origin for anything. `--plant 10` makes the page ask another host, so the check reads FAIL.

const PLANT_10 = `fetch('https://${CITED_PLANT_HOST}/record-page').catch(() => {});`;
const RECORD_READ = `(() => {${LIB}
  const answer = document.querySelector('[data-part="answer"]');
  const marks = answer ? [...answer.querySelectorAll('[data-part="cited-mark"]')] : [];
  return {
    answer: !!answer,
    marks: marks.map((m) => Number(m.getAttribute('data-cited-n'))),
    boxes: marks.map((m) => R(m)),
    entries: document.querySelectorAll('[data-part="cited-entry-button"]').length,
    count: T(document.querySelector('[data-part="cited-count"]')),
    unmarked: T(document.querySelector('[data-part="cited-unmarked"]')),
    unknownExtension: [...document.querySelectorAll('li')].some((li) => li.textContent === 'org.civicaitools.cited-values'),
    markupElements: answer ? answer.querySelectorAll('b, img').length : null,
  };
})()`;

export async function check10(ctx) {
  const lines = []; const data = []; let pass = true;
  const judge = (ok, text) => { pass = pass && ok; lines.push(`${text}  ${verdict(ok)}`); };
  if (!ctx.records) return { id: '10', title: 'CV3a: the record page', sizes: '', pass: null, lines: ['ERROR: no --fixtures <expect.json>: the build\'s database needs the record fixtures'], data };
  const { citedWord } = await import('../../../src/lib/cited-values/words.ts');
  // The base: the record with no cited values, read first. Its page's own requests to other origins (refused here as
  // every other origin is) are the base's; a cited record's page may ask no origin the base's does not.
  const entries = Object.entries(ctx.records).sort(([, a], [, b]) => a.entries - b.entries);
  let baseRefused = null;
  for (const [slug, expect] of entries) {
    let c;
    try {
      const isBase = expect.entries === 0;
      c = await ctx.openOnlyOrigin(`10 ${slug}`, ctx.plant === '10' && !isBase ? PLANT_10 : undefined);
      await c.size(...SIZES.laptop);
      await c.go(`${ctx.origin}/records/${slug}`, `Boolean(document.querySelector('[data-part="answer"]'))`, `the record page for ${slug}`);
      await c.settle();
      const r = await c.ev(RECORD_READ);
      judge(r.answer && JSON.stringify(r.marks) === JSON.stringify(expect.marks) && r.boxes.every((b) => b && b.width > 0),
        `${slug}  B4: the marks ${JSON.stringify(r.marks)} in document order (expected ${JSON.stringify(expect.marks)}), each with a box`);
      judge(r.entries === expect.entries, `${slug}  B4: the list holds ${r.entries} entries (expected ${expect.entries})`);
      // CV3b (W16 = B): a published analysis's page reads the count line's published form.
      judge(expect.entries === 0 ? r.count === '' : r.count === (expect.entries === 1 ? citedWord('C1.a.one', {}, 'published') : citedWord('C1.a.many', { count: expect.entries }, 'published')), `${slug}  B4: the count line "${r.count}"`);
      judge(expect.s9 === 0 ? r.unmarked === '' : r.unmarked === (expect.s9 === 1 ? citedWord('S9.one') : citedWord('S9.many', { j: expect.s9 })), `${slug}  B4, S9: "${r.unmarked}"`);
      judge(!r.unknownExtension && r.markupElements === 0, `${slug}  the key is not listed as an unknown extension (${r.unknownExtension}); elements from markup in the answer: ${r.markupElements}`);
      if (expect.marks.length > 0) {
        await c.click(markAt(expect.marks[0]), `mark ${expect.marks[0]}`);
        await c.frames();
        const heading = await c.ev(`(() => { const d = document.querySelector('[data-part="answer"] [data-part="cited-detail-heading"]'); return d ? d.textContent : null; })()`);
        judge(heading === citedWord('D1.a', { n: expect.marks[0] }), `${slug}  B4: a mark opens "${heading}", every other origin refused`);
      }
      await sleep(800);
      const refused = [...new Set(c.notes.refused.map((x) => `${x.scheme}://${x.host}`))].sort();
      if (isBase) {
        baseRefused = refused;
        lines.push(`${slug}  the base page's own requests to other origins, refused: ${JSON.stringify(c.notes.refused)}  (reported)`);
      } else {
        const extra = refused.filter((o) => !(baseRefused ?? []).includes(o));
        judge(baseRefused !== null && extra.length === 0, `${slug}  B4: origins asked beyond the base page's (${JSON.stringify(baseRefused)}), all refused: ${JSON.stringify(extra)}`);
      }
      if (ctx.shots) await c.shot(ctx.shots(`check10-${slug}`));
      data.push({ slug, expect, read: r, refused: c.notes.refused, requests: c.notes.requests });
    } finally { await closeAll(c); }
  }
  return { id: '10', title: 'CV3a: the record page draws its cited values from its own bytes with every other origin refused', sizes: '1280x720; /records/<slug>, the fixtures of --fixtures', pass, lines, data };
}

// --- 11. CV3b (website #837): both layouts at 390 and 1,280, and the move to the call (B8; B1's move and B2) --------------
//
// The cited answer of check 9 on the home page's surface, and, with `--fixtures`, the cited record of check 10
// (`cv3a-inline`), each under answer-first and envelope-order (the reader's session choice, as the toggle stores it), at
// 390 and 1,280:
//   B8  each mark has a non-zero box inside the answer element, the list is present, and at 390 the page is no wider than
//       the viewport (`scrollWidth`);
//   B1  a mark chosen by pointer opens its detail, whose "Show …" button, chosen, marks the call in the steps: the marked
//       row is the focused element and lies inside the viewport. On the live answer it is the cited call's card (its row
//       count, 3 rows); on the record page the step that is the call.
//   CV3c, the long value (live answer): a text value of more than 150 characters, after text in its sentence and
//       followed by a full stop, (i) spans more than one line box, (ii) starts on the line of the text before it, and
//       (iii) has the full stop on its last line box. Read from the paragraph's text nodes, whatever elements hold the
//       value, so the read does not depend on the mark's shape.
// `--plant 11` hides the first mark before the read, so B8 must read FAIL.

// The answer a reader sees: the first answer element outside a closed disclosure (envelope-order places the disclosure,
// and F, the answer again, first).
const SHOWN_ANSWER = `[...document.querySelectorAll('[data-part="answer"]')].find((a) => !a.closest('details:not([open])'))`;
const PLANT_11 = `(() => { const a = ${SHOWN_ANSWER}; const m = a && a.querySelector('[data-part="cited-mark"]'); if (!m) return false; m.style.display = 'none'; return true; })()`;
const LAYOUT_READ = `(() => {${LIB}
  const answer = ${SHOWN_ANSWER};
  const a = R(answer);
  const marks = answer ? [...answer.querySelectorAll('[data-part="cited-mark"]')].map((m) => ({ n: Number(m.getAttribute('data-cited-n')), box: R(m) })) : [];
  return {
    answer: a, marks,
    inside: marks.every((m) => m.box && a && m.box.width > 0 && m.box.height > 0 && m.box.left >= a.left - 0.5 && m.box.right <= a.right + 0.5 && m.box.top >= a.top - 0.5 && m.box.bottom <= a.bottom + 0.5),
    list: Boolean(document.querySelector('[data-part="cited-values"] [data-part="cited-list"]')),
    scrollWidth: document.documentElement.scrollWidth, vw: innerWidth,
    layout: T(document.querySelector('[data-part="layout-line"]')),
  };
})()`;
const MOVE_READ = `(() => {${LIB}
  const t = document.querySelector('[data-cited-target]');
  const a = document.activeElement;
  return { marked: document.querySelectorAll('[data-cited-target]').length, focused: !!t && a === t, box: R(t), vh: innerHeight, vw: innerWidth, text: T(t).slice(0, 160) };
})()`;

/**
 * CV3c: where the long value's text lies. Every text node of the paragraph that holds it, in order; the value's line
 * boxes (its client rects, one per line), the last non-space character before it, and the first full stop after it.
 */
const LONG_READ = `(() => {${LIB}
  const want = ${JSON.stringify(LONG_VALUE)};
  const answer = ${SHOWN_ANSWER};
  const block = answer && [...answer.querySelectorAll('p, li')].find((p) => p.textContent.includes(want));
  if (!block) return { found: false };
  const nodes = []; const w = document.createTreeWalker(block, NodeFilter.SHOW_TEXT); let n; let all = '';
  while ((n = w.nextNode())) { nodes.push({ n, from: all.length }); all += n.nodeValue; }
  const at = (i) => { for (let k = nodes.length - 1; k >= 0; k--) if (nodes[k].from <= i) return [nodes[k].n, i - nodes[k].from]; return null; };
  const range = (i, j) => { const r = document.createRange(); const [a, ao] = at(i); const [b, bo] = at(j - 1); r.setStart(a, ao); r.setEnd(b, bo + 1); return r; };
  const rects = (r) => [...r.getClientRects()].filter((x) => x.width > 0 && x.height > 0).map((x) => ({ top: f1(x.top), bottom: f1(x.bottom), left: f1(x.left), right: f1(x.right) }));
  const start = all.indexOf(want); const end = start + want.length;
  let b = start - 1; while (b >= 0 && /\\s/.test(all[b])) b -= 1;
  const stop = all.indexOf('.', end);
  const lines = [];
  for (const x of rects(range(start, end)).sort((p, q) => p.top - q.top)) if (!lines.some((l) => Math.abs(l.top - x.top) < 2)) lines.push(x);
  return {
    found: true, length: want.length, lines,
    before: b >= 0 ? { char: all[b], rect: rects(range(b, b + 1))[0] ?? null } : null,
    stop: stop >= 0 ? { between: all.slice(end, stop), rect: rects(range(stop, stop + 1))[0] ?? null } : null,
  };
})()`;
/** Two boxes on one line: their vertical overlap is more than half the shorter one's height. */
const sameLine = (a, b) => !!a && !!b && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5 * Math.min(a.bottom - a.top, b.bottom - b.top);

async function longValue(c, judge, label, data, shots) {
  await c.ev(`(() => { const a = ${SHOWN_ANSWER}; const p = a && [...a.querySelectorAll('p, li')].find((x) => x.textContent.includes(${JSON.stringify(LONG_VALUE)})); if (p) p.scrollIntoView({ block: 'center', behavior: 'instant' }); return !!p; })()`);
  await c.settle();
  const r = await c.ev(LONG_READ);
  const first = r.lines?.[0]; const last = r.lines?.[r.lines.length - 1];
  const many = r.found && r.length >= 150 && r.lines.length > 1;
  const withBefore = r.found && sameLine(r.before?.rect, first);
  const withStop = r.found && sameLine(r.stop?.rect, last);
  judge(many && withBefore && withStop,
    `${label}  long value (${r.length} characters): (i) ${r.lines?.length} line boxes ${verdict(many)}; (ii) first line ${first ? `${first.top}..${first.bottom}` : 'none'} with the text before ("${r.before?.char}" ${r.before?.rect ? `${r.before.rect.top}..${r.before.rect.bottom}` : 'none'}) ${verdict(withBefore)}; (iii) the full stop (after "${r.stop?.between}") ${r.stop?.rect ? `${r.stop.rect.top}..${r.stop.rect.bottom}` : 'none'} on the last line ${last ? `${last.top}..${last.bottom}` : 'none'} ${verdict(withStop)}`);
  if (shots) await c.shot(shots(`check11-long-${label.replace(/[^a-z0-9@-]+/gi, '-')}`));
  await c.ev('window.scrollTo({ top: 0, behavior: \'instant\' })');
  await c.settle();
  data.push({ label, long: r });
}

async function layoutAndMove(c, judge, label, w, expectText, data, shots, plant) {
  await c.settle();
  if (plant === '11') await c.ev(PLANT_11);
  await c.frames();
  const r = await c.ev(LAYOUT_READ);
  judge(r.marks.length > 0 && r.inside, `${label}  B8: ${r.marks.length} marks, each a non-zero box inside the answer (${r.marks.map((m) => `${m.n}:${m.box ? `${m.box.width}x${m.box.height}` : 'none'}`).join(' ')}); "${r.layout}"`);
  judge(r.list, `${label}  B8: the list is present`);
  if (w === SIZES.phone[0]) judge(r.scrollWidth <= r.vw, `${label}  B8: nothing overflows at 390 (scrollWidth ${r.scrollWidth}, viewport ${r.vw})`);
  if (shots) await c.shot(shots(`check11-${label.replace(/[^a-z0-9@-]+/gi, '-')}`));
  const firstMark = `[...(${SHOWN_ANSWER}).querySelectorAll('[data-part="cited-mark"]')].find((m) => m.style.display !== 'none')`;
  await c.click(firstMark, 'the first mark');
  await c.frames();
  const move = `(${SHOWN_ANSWER}).querySelector('[data-part="cited-detail"] [data-part="cited-move"]')`;
  await c.until(`Boolean(${move})`, 5000, 'the detail\'s "Show …" button');
  const moveLabel = await c.ev(`${move}.textContent`);
  await c.click(move, moveLabel);
  await c.frames();
  await sleep(300);
  const m = await c.ev(MOVE_READ);
  const inView = !!m.box && m.box.top >= -0.5 && m.box.bottom <= m.vh + 0.5;
  judge(m.marked === 1 && m.focused && inView && m.text.includes(expectText),
    `${label}  B1: "${moveLabel}" marks one row (${m.marked}), focused (${m.focused}), inside the viewport (${m.box ? `top ${m.box.top} bottom ${m.box.bottom} of ${m.vh}` : 'none'}), reading "${m.text.slice(0, 80)}"`);
  if (shots) await c.shot(shots(`check11-${label.replace(/[^a-z0-9@-]+/gi, '-')}-moved`));
  data.push({ label, read: r, moveLabel, move: m });
}

export async function check11(ctx) {
  const lines = []; const data = []; let pass = true;
  const judge = (ok, text) => { pass = pass && ok; lines.push(`${text}  ${verdict(ok)}`); };
  // CV3c: the live answer carries the long value too.
  const { cited } = citedFiles(ctx.events.chatPlain, { long: true });
  for (const layout of ['answer-first@2', 'envelope-order@2']) {
    for (const size of [SIZES.phone, SIZES.laptop]) {
      const w = size[0];
      let c;
      try {
        c = await load(ctx, `11 live ${layout}@${w}`, size, '/', { mode: 'standard', answer: answerOf(cited), layout });
        await finishedRun(c, cited);
        await c.until(`Boolean(document.querySelector('[data-part="cited-mark"]'))`, 10000, 'the marks');
        await c.settle();
        await longValue(c, judge, `live ${layout} ${w}`, data, ctx.shots);
        await layoutAndMove(c, judge, `live ${layout} ${w}`, w, '3 rows', data, ctx.shots, ctx.plant);
      } finally { await closeAll(c); }
    }
  }
  if (ctx.records && ctx.records['cv3a-inline']) {
    for (const layout of ['answer-first@2', 'envelope-order@2']) {
      for (const size of [SIZES.phone, SIZES.laptop]) {
        const w = size[0];
        let c;
        try {
          c = await ctx.openOnlyOrigin(`11 published ${layout}@${w}`, `window.sessionStorage.setItem('civicaitools.answerLayout', ${JSON.stringify(layout)});`);
          await c.size(...size);
          await c.go(`${ctx.origin}/records/cv3a-inline`, `Boolean(document.querySelector('[data-part="cited-mark"]'))`, `the record page at ${w}`);
          // The record's first call returned 2 rows (check 10's fixture): its step's outcome says so.
          await layoutAndMove(c, judge, `published ${layout} ${w}`, w, '2 rows', data, ctx.shots, ctx.plant);
        } finally { await closeAll(c); }
      }
    }
  } else {
    lines.push('published page: not measured (no --fixtures)  (reported)');
  }
  return { id: '11', title: 'CV3b: the marks under both layouts at 390 and 1,280, and the move from a mark to its call', sizes: '390x844, 1280x720; answer-first and envelope-order; the home page (chat path) and, with --fixtures, /records/cv3a-inline', pass, lines, data };
}

export const CHECKS = { 1: check1, 2: check2, 3: check3, 4: check4, 5: check5, 6: check6, 7: check7, 8: check8, 9: check9, 10: check10, 11: check11 };
