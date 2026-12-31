// UX-2 P4b, criterion 3 (M6): every string the words table assigns to parts B,
// C, D and F equals the research check's text, byte for byte.
//
// THE SOURCE. Planning `temp/ux-2/research-check-2-report.md` (sha256
// 0547a34b…0e98), ruled R1 = A, ASK1 = A and ASK2 = B; the first check's rows
// X22a, X22b and X22d where the second does not re-word them. Each REVISE row's
// paste-ready text, or the proposal where the verdict is KEEP, is written out
// below as a literal, with its item number. Where an item names a condition the
// constant carries its resolved form (item 13's one pointer; item 37's
// Allow-all half dropped, since the card shows no Allow-all control; B4c with
// S4's clause, since P4b builds "no further pause in this run").
//
// THE NAMES. A constant's name is this test's choice where the item adds a
// string the code does not hold yet (`SETTINGS_TEXT`, `sourcesShownLine`,
// `DONT_ALLOW_LINE`, `CONSENT_CARD.changeLine`, `CONSENT_STEP_TEXT.allowedAll`
// and the rest); the words are the ruling's.
//
// WHAT MAKES IT ABLE TO FAIL. At the base none of the new names exists and every
// re-worded constant holds today's words, each of which differs from the ruled
// text. The privacy golden is read line by line: five lines must move and the
// rest, hashed at the base, must not.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CONSENT_SURFACE_STUBS, SRC, registerSurfaceHooks } from '../sources/surface-test-harness.ts';

registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS });

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const copy = await load('lib/sources/copy.ts');
const { CONSENT_STEP_TEXT: STEP } = await load('components/answer-view/ConsentStep.tsx');
const { friendlyStreamError } = await load('lib/streaming.ts');

// --- The ruled words ---------------------------------------------------------------------------

// Part B: the overlay and the tab.
const SETTINGS_HEADING = 'Settings'; // X22a, X22b
const LEDE_ACCOUNT = 'Your data sources and your consent, kept on your account. A change applies from your next question.'; // X22b
const LEDE_COOKIE = 'Your data sources and your consent, kept in a cookie for this browser session. A change applies from your next question.'; // 19
const TAB_DATA_SOURCES = 'Data sources'; // 45
const TAB_ABOUT = 'About these settings'; // 6-7
const SEARCH_LABEL = 'Search data sources'; // 17
const NO_MATCH = 'No data source matches.'; // 22
const SHOWN = (n: number, m: number) => `${n} of ${m} sources shown`; // 24
const ABOUT_KEPT_WITH = 'If you are signed in, your consent is kept on your account. If not, it is kept in a cookie until this browser session ends. The privacy page names the cookie.'; // 43
const ABOUT_KEPT_WITHOUT = 'Your consent is kept in a cookie until this browser session ends. The privacy page names the cookie.'; // 43
const POINTER = 'Data source settings'; // 10
const TAB_SENTENCE = 'Your data sources are set in Data source settings.'; // 41 (X22d)

// Part C: the card.
const DONT_ALLOW = "Don't allow"; // 8
const ALLOW_ALL = 'Enable all data sources'; // 9's place, moved by S4 W2b: S96
// The card's own words since the owner's ruling (#729 comment 6727853028: D1 = A, D2 = A with the owner's
// note): the heading is a question, the lead (item 34) is gone, and the effect is D2's, without item 11's words.
// Moved by W3 = A (S4 W2c, npstorey/civic-ai-tools#335; 7174277380 item 4): the heading moves with S85, drafted for the
// words check; the effect is S85 (C7-S = C).
const CARD_HEADING = 'Allow this site to send your question to an AI provider?'; // D1 = A's place
const CARD_EFFECT = 'Allow sends your question to the AI provider. It sends the searches the AI writes to data sources that are enabled or that you enable when asked.'; // S85
// The privacy page keeps item 37's words (items 38/49), apart from the card since that ruling.
// Moved by S4 W2 fix round 2 (7263794041): the second sentence, drafted, for the owner at W2's gate.
// Moved by S4 W2 final words round (OA-1379, G16 B): the second sentence names the pause's button, "Enable".
// Moved by S4 W4-B (K10-23): "the AI provider".
const EFFECT = 'Allow: your question is sent to the AI provider. A data source is used only if it is enabled, or if you choose Enable when asked. Don\'t allow: nothing is sent. You are asked again when you send a question.'; // 37/48, without the Allow-all half
const ITEM_11 = "Don't allow: nothing is sent. You are asked again when you send a question."; // 11
const ASK1_LINE = 'Choose which data sources to enable, or withdraw consent, in Data source settings.'; // ASK1 = A's place; S107 (C7-S = C), moved by S4 W2c
const DONT_ALLOW_LINE = "You chose Don't allow. Nothing was sent. Edit this question or write a new one, and you will be asked again before it is sent."; // 46

// Part D: the pause.
// Item 39's and item 40's places, moved by S4 W2b (npstorey/civic-ai-tools#335): S98, S154, S157, S102, S113 and
// S126[1] (the rulings of 2026-11-24 and OUTCOME_LINES A). `declined` and `nextQuestion` have no taken form and stay.
const CHOICES = "Enable: the AI's searches for this question are sent to it, and it is enabled for later questions. Don't enable: nothing is sent to it, and it is disabled for later questions. Enable all data sources: every data source is enabled, including any you disabled, and this question goes on without asking again."; // S98
const DECLINED = "You chose Don't enable. Nothing is sent to it, and it is disabled now."; // 13, 21, 39's place; moved by S4 W2b fix round 1 (drafted)
const AFTER_CHOICES = "Enable: it is enabled for later questions. Don't enable: it is disabled for later questions."; // S154
const DECLINED_AFTER = "You chose Don't enable. It is disabled for later questions."; // S157
const STILL = 'You can still answer for later questions.'; // 39: unchanged
const ALLOWED_ALL = 'You chose Enable all data sources. Every data source is enabled now. A source added later is not enabled until you enable it.'; // S102
const CHANGE = 'You can change this in Data source settings at any time.'; // 13 (56), 40
// Moved by GR1-B part 2 (PAUSE-POINTER = A, npstorey/civic-ai-tools#335): the privacy page's S121 sentence.
const NEXT_QUESTION = 'You can enable it in Data source settings for your next question.'; // 40
const ALLOWED_NOT_MOVED = "You chose Enable. The AI's searches for this question are sent to it. It could not be enabled for later questions. You can enable it in Data source settings."; // S113
const ALLOWED_AFTER_NOT_MOVED = 'You chose Enable, but it could not be enabled. You can enable it in Data source settings.'; // S126[1]
const FAILED = 'Your answer could not be saved. You can set this source in Data source settings.'; // 40
// Item 40's place, moved by S4 W2c (npstorey/civic-ai-tools#335): S121[1]'s last two sentences.
const PRIVACY_777 = 'The source is not used for that question. You can enable it in Data source settings for your next question.'; // S121
// Item 54's place, moved by S4 W2a (npstorey/civic-ai-tools#335; 7227321296 A2): S86 replaces card F's words.
const ASK_FIRST_WITH_PAUSE = 'Not answered yet: the site asks before it uses this source.'; // S86

// Part E: the refusal (42/50), read here because it is a "panel" sentence of item 40.
const NO_SOURCES_ON = 'No data source is enabled, so nothing was sent. Enable a source in Data source settings, then ask again.'; // moved by S4 W2b: S90

// Part F: the panel and privacy sentences.
const WITHDRAW = 'To withdraw consent, open Data source settings.'; // 40 (X2c): one sentence for both
// Item 40's form (X2d). W1 (relay 26) added "and in the panel beside the question box" while the panel still showed
// the notices; the panel's removal (#729 comment 6728493444) drops that clause, as W1 left it to.
const NOTIFY_LAST = 'We tell you in Data source settings, until you dismiss it.'; // 40 (X2d)
const NOTIFY_FIRST = 'A recipient may also be removed, or say it keeps less. If your answer is kept on your account, we tell you and do not ask again. If it is kept in a cookie, we may ask again instead.';
// Moved by S4 W2 fix round 2 (7263794041): drafted, for the owner at W2's gate.
const X2B = 'You can enable or disable each data source in Data source settings at any time.'; // 41 (X2b)

// --- Part B ------------------------------------------------------------------------------------

test('criterion 3 (B): the overlay\'s heading, ledes, sub-page names, search, count, empty line and the About words equal the ruled text', () => {
  const s = copy.SETTINGS_TEXT as Mod | undefined;
  assert.ok(s, 'copy.ts exports no SETTINGS_TEXT');
  assert.equal(s!.heading, SETTINGS_HEADING, 'X22a/X22b: the heading');
  assert.equal(s!.ledeWithAccount, LEDE_ACCOUNT, 'X22b: the signed-in lede');
  assert.equal(s!.ledeCookie, LEDE_COOKIE, 'item 19: the signed-out lede');
  assert.equal(s!.tabs?.dataSources, TAB_DATA_SOURCES, 'item 45: the Data sources sub-page');
  assert.equal(s!.tabs?.about, TAB_ABOUT, 'items 6-7: About these settings');
  assert.equal(s!.search, SEARCH_LABEL, 'item 17: the search field\'s name');
  assert.equal(s!.noMatch, NO_MATCH, 'item 22: the empty line');
  assert.equal(s!.aboutKeptWithAccounts, ABOUT_KEPT_WITH, 'item 43, with accounts');
  assert.equal(s!.aboutKeptWithoutAccounts, ABOUT_KEPT_WITHOUT, 'item 43, without accounts');
  assert.equal(s!.link, POINTER, 'item 10: the pointer\'s link text');
  assert.equal(s!.tabSentence, TAB_SENTENCE, 'item 41 (X22d): the dashboard Sources tab\'s sentence');
  assert.equal(typeof copy.sourcesShownLine, 'function', 'copy.ts exports no sourcesShownLine');
  assert.equal(copy.sourcesShownLine(3, 13), SHOWN(3, 13), 'item 24: the count line');
});

test('criterion 3 (B, L6): item 43 is new constants: KEPT_* and the privacy page keep the ruled sentences', () => {
  assert.equal(copy.KEPT_WITH_ACCOUNTS, 'If you are signed in, we keep your answer on your account. If not, we keep it in a cookie, named below, until this browser session ends.');
  assert.equal(copy.KEPT_WITHOUT_ACCOUNTS, 'We keep your answer in a cookie, named below, until this browser session ends.');
  assert.notEqual(copy.SETTINGS_TEXT?.aboutKeptWithAccounts, copy.KEPT_WITH_ACCOUNTS, 'item 43\'s words are KEPT_WITH_ACCOUNTS itself');
});

// --- Part C ------------------------------------------------------------------------------------

// The owner's card ruling (#729 comment 6727853028) moves the heading, removes the lead and re-words the effect;
// the ASK1 line, the decline word, the pointer and the after-line are as before.
test('criterion 3 (C): the card\'s heading, effect, ASK1 line, decline word, pointer and after-line equal the ruled text', () => {
  const card = copy.CONSENT_CARD as Mod;
  assert.equal(card.heading, CARD_HEADING, 'D1 = A: the heading');
  assert.equal(card.lead, undefined, 'D2 = A: the card carries no lead (item 34\'s T1 and T2 are removed)');
  assert.equal(card.effect, CARD_EFFECT, 'D2 = A: the card\'s effect');
  assert.ok(!String(card.effect).includes(ALLOW_ALL), 'item 37: the card shows no Allow-all control, so its effect carries no Allow-all half');
  assert.ok(!String(card.effect).includes(ITEM_11), 'the owner\'s note on D2: the card\'s effect carries no Don\'t-allow sentences');
  assert.equal(card.changeLine, ASK1_LINE, 'ASK1 = A: the line above the buttons');
  assert.equal(card.decline, DONT_ALLOW, 'item 8: the decline button');
  assert.equal(card.settingsLink, POINTER, 'item 10: the card\'s link');
  assert.equal(copy.DONT_ALLOW_LINE, DONT_ALLOW_LINE, 'item 46: the card\'s after-line');
});

test('criterion 3 (C, F): the privacy page\'s "How consent works" carries item 38 and X2b', () => {
  const how = (copy.PRIVACY_CONSENT_SECTIONS as Array<{ heading: string; sentences: string[] }>).find((s) => s.heading === 'How consent works');
  assert.ok(how, 'premise: the privacy page has "How consent works"');
  assert.ok(how!.sentences.includes(EFFECT), `items 38/49: ALLOW_EFFECT is not item 37's words: ${JSON.stringify(how!.sentences)}`);
  assert.ok(how!.sentences.includes(X2B), `item 41 (X2b): ${JSON.stringify(how!.sentences)}`);
  assert.ok(!how!.sentences.some((s) => s.includes('Not now') || s.includes('the panel')), 'the old sentences remain');
});

// --- Part D ------------------------------------------------------------------------------------

test('criterion 3 (D): the pause\'s sentences equal the ruled text', () => {
  assert.equal(STEP.choices, CHOICES, 'items 20, 39, B4c (with S4\'s clause): choices');
  assert.equal(STEP.declined, DECLINED, 'items 13, 21, 39: declined');
  assert.equal(STEP.afterChoices, AFTER_CHOICES, 'item 39: afterChoices');
  assert.equal(STEP.declinedAfter, DECLINED_AFTER, 'item 39: declinedAfter');
  assert.equal(STEP.stillAnswer, STILL, 'item 39: stillAnswer, unchanged');
  assert.equal(STEP.allowedAll, ALLOWED_ALL, 'B4b: allowedAll');
  assert.equal(STEP.change, CHANGE, 'items 13, 40: change');
  assert.equal(STEP.nextQuestion, NEXT_QUESTION, 'item 40: nextQuestion');
  assert.equal(STEP.allowedNotMoved, ALLOWED_NOT_MOVED, 'item 40: allowedNotMoved');
  assert.equal(STEP.allowedAfterNotMoved, ALLOWED_AFTER_NOT_MOVED, 'item 40: allowedAfterNotMoved');
  assert.equal(STEP.failed, FAILED, 'item 40: failed');
  assert.equal(copy.ASK_FIRST_MEANS_WITH_PAUSE, ASK_FIRST_WITH_PAUSE, 'item 54\'s place: S86 (S4 W2a)');
  assert.equal(copy.ALLOW_ALL_SOURCES, ALLOW_ALL, 'item 9: the third button');
});

test('criterion 3 (D): no pause sentence names "the panel" or "Not now"', () => {
  for (const [name, value] of Object.entries(STEP as Record<string, unknown>)) {
    if (typeof value !== 'string') continue;
    assert.ok(!value.includes('in the panel'), `CONSENT_STEP_TEXT.${name} still says "in the panel": ${value}`);
    assert.ok(!value.includes('Not now'), `CONSENT_STEP_TEXT.${name} still says "Not now": ${value}`);
  }
});

test('criterion 3 (D, item 40): privacy-facts.ts holds the pause-memory sentence with "in Data source settings"', () => {
  const source = fs.readFileSync(path.join(SRC, 'lib', 'privacy-facts.ts'), 'utf8');
  assert.ok(source.includes(PRIVACY_777), 'privacy-facts.ts does not hold item 40\'s sentence');
  assert.ok(!source.includes('You can turn it On in the panel for your next question.'), 'privacy-facts.ts still holds "in the panel"');
});

test('criterion 3 (E, 42/50): the no_sources_on refusal reads item 42\'s words', () => {
  assert.equal(friendlyStreamError({ code: 'no_sources_on' }), NO_SOURCES_ON);
});

// --- Part F ------------------------------------------------------------------------------------

test('criterion 3 (F): WITHDRAW_* are one sentence, and NOTIFY_WITH_ACCOUNTS ends in item 40\'s words', () => {
  assert.equal(copy.WITHDRAW_WITH_ACCOUNTS, WITHDRAW, 'item 40 (X2c): WITHDRAW_WITH_ACCOUNTS');
  assert.equal(copy.WITHDRAW_WITHOUT_ACCOUNTS, WITHDRAW, 'item 40 (X2c): WITHDRAW_WITHOUT_ACCOUNTS');
  assert.equal(copy.NOTIFY_WITH_ACCOUNTS, `${NOTIFY_FIRST} ${NOTIFY_LAST}`, 'item 40 (X2d): NOTIFY_WITH_ACCOUNTS');
});

test('criterion 3 (D6 B): CARD_CONTROLS_* no longer exist', () => {
  assert.equal(copy.CARD_CONTROLS_WITH_ACCOUNTS, undefined, 'CARD_CONTROLS_WITH_ACCOUNTS is still exported');
  assert.equal(copy.CARD_CONTROLS_WITHOUT_ACCOUNTS, undefined, 'CARD_CONTROLS_WITHOUT_ACCOUNTS is still exported');
});

// --- The privacy golden (H2) -------------------------------------------------------------------

const GOLDEN = path.join(SRC, 'app', '(app)', 'privacy', 'privacy-sections.golden.json');
/**
 * Read with the two "Each data source" section blocks cut (S4 W2c, below): the lines that move (1-based), and the hash
 * of every other line as the base (664175d) holds them under the same cut. H2's five moves sat at :10, :25, :243,
 * :258 and :274 of the uncut golden; the cut moves the last three up by the default configuration's block (16 lines).
 * `:374` is S4 W2c's S119, the consent item of "What the site keeps" split in two. Computed from `git show
 * 664175d:<golden>` by the same cut; the uncut H2 hash was c33cd61a….
 */
const MOVES = [10, 25, 227, 242, 258, 374];
const BASE_LINES = 538;
const BASE_REST_SHA256 = '9e112b9556f5f1557fdee9ade422f228cb6a644a8bc265f157f6264a886798c1';
const BASE_15 = '          "text": "We keep your answer in a cookie, named below, until this browser session ends."';
const BASE_248 = '          "text": "If you are signed in, we keep your answer on your account. If not, we keep it in a cookie, named below, until this browser session ends."';
// S119[1] and S119[2] (S4 W2c). S119[1] moved by GR1-B part 2 (KEPT-FLAG = A): it names the set-on-its-own flag.
const S119 = [
  "your consent to send questions onward: each source's state (enabled, disabled or not answered yet), whether you set it on its own, and the flows statement it refers to",
  'the dates you gave that consent and last changed it',
];

const jsonText = (s: string) => JSON.stringify(s).slice(1, -1);

/** The golden's lines without each section block whose id is `consent-4`, and how many blocks were cut. */
function withoutEachDataSource(lines: string[]): { lines: string[]; cut: number } {
  const out: string[] = [];
  let cut = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i] === '    {' && lines[i + 1]?.trim() === '"id": "consent-4",') {
      let j = i + 1;
      while (j < lines.length && lines[j] !== '    },' && lines[j] !== '    }') j += 1;
      cut += 1;
      i = j;
      continue;
    }
    out.push(lines[i]);
  }
  return { lines: out, cut };
}

/**
 * The golden with S4 W2d's analytics statements read out (npstorey/civic-ai-tools#335; ND-M-2 B, NA-2 B; pinned in
 * `src/lib/analytics-notice.test.ts`): the memory statement in "What the site keeps" (S76), a block of five lines
 * inserted after the cleanup statement, and S78 with its trace on the Plausible analytics statement. Each is found
 * exactly once, then removed, which restores those lines byte for byte.
 */
function withoutW2dAnalytics(golden: string[]): string[] {
  let lines = golden;
  const at = lines.findIndex((line) => line.trim() === '"id": "analytics-memory",');
  assert.ok(at > 1, 'premise: the golden carries S4 W2d\'s memory statement');
  assert.equal(lines.filter((line) => line.trim() === '"id": "analytics-memory",').length, 1, 'premise: one memory statement');
  // S4 W4-B (K1 = B): Plausible's statement takes the asking form (S77's condition, S78's asking words); read back to the
  // telling form it had, each found exactly once, so the lines below are read as before.
  const toTelling: Array<[string, string]> = [
    ['"text": "If you allow analytics, your browser loads Plausible from', '"text": "Your browser loads Plausible from'],
    [jsonText(' You can also change your answer in Data source settings .'), jsonText(' You can also turn analytics off in Data source settings .')],
  ];
  for (const [now, before] of toTelling) {
    assert.equal(lines.filter((line) => line.includes(now) && line.includes('Plausible')).length, 1, `premise: K1 = B's "${now}" on the Plausible statement`);
    lines = lines.map((line) => (line.includes('Plausible') ? line.replace(now, before) : line));
  }
  const out = [...lines.slice(0, at - 2), ...lines.slice(at + 3)];
  // Moved by S4 W2 final words round (OA-1379, G21 B): "turn analytics off".
  const s78 = ` ${jsonText('You can also turn analytics off in Data source settings .')}`;
  const trace = ' const:src/lib/privacy-facts.ts#ANALYTICS_STATEMENT_WORDS';
  assert.equal(out.filter((line) => line.includes(s78)).length, 1, 'premise: S78 (telling) on one line');
  assert.equal(out.filter((line) => line.includes(trace)).length, 1, 'premise: S78\'s trace on one line');
  // S4 W4 A2: the prior-era analytics variable is no longer read, so the Plausible statement's trace lost its name.
  // Put back here, on that one line, so the rest compares with H2's base as before.
  const pairOnly = 'env:NEXT_PUBLIC_ANALYTICS_ID const:src/lib/privacy-facts.ts#ANALYTICS_RECIPIENTS';
  const withPriorEra = 'env:NEXT_PUBLIC_ANALYTICS_ID env:NEXT_PUBLIC_GA_MEASUREMENT_ID const:src/lib/privacy-facts.ts#ANALYTICS_RECIPIENTS';
  assert.equal(out.filter((line) => line.includes(pairOnly)).length, 1, 'premise: the Plausible statement\'s trace, without the prior-era name, on one line');
  return out.map((line) => line.replace(s78, '').replace(trace, '').replace(pairOnly, withPriorEra));
}

/**
 * S4 W4-B's ruled words (K10 = A, K10-4 A, K10-6 B; the inventory's golden lines) read back to the words before them,
 * on the lines the cut keeps, each pair found exactly as many times as it moved, so a line W4-B did not rule still
 * fails the hash below. K5 = B and K10-27 move only lines inside "Each data source", which is cut.
 */
function withoutW4bWords(lines: string[]): string[] {
  const pairs: Array<[string, string, number]> = [
    ['your question is sent to the AI provider. A data source', 'your question is sent to the model service. A data source', 2],
    ['answered by an AI working with', 'answered by an AI model working with', 2],
    ['are sent to the AI provider at', 'are sent to the AI model service at', 2],
    ['queries the AI writes', 'queries the AI model writes', 5],
    ['the AI writes a notebook', 'the AI model writes a notebook', 2],
    ['settings with the AI provider, including whether that provider may', 'settings with the AI model service, including whether that service may', 2],
    // npstorey/civic-ai-tools#379: the bridge's own writing, on the one sandbox statement the golden holds.
    ['writes no searches or queries of its own to', 'writes no searches or queries to', 1],
  ];
  let out = lines;
  for (const [now, before, times] of pairs) {
    const found = out.reduce((n, line) => n + line.split(now).length - 1, 0);
    assert.equal(found, times, `premise: W4-B's "${now}" ${times} times in the golden`);
    out = out.map((line) => line.split(now).join(before));
  }
  return out;
}

/**
 * OF4 (website #810, criterion 4): the golden's full configuration offers the Map format's button, which adds two
 * statements (`map-kept`, `recipient-map-provider`, five lines each) and one sentence and its traces to
 * `recipient-blob-vercel`. Read out here, each found exactly once, so every other line is still read against the base.
 */
function withoutOf4MapSend(lines: string[]): string[] {
  const out: string[] = [];
  const removed: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const id = /^ {10}"id": "(map-kept|recipient-map-provider)",$/.exec(lines[i + 1] ?? '');
    if (lines[i] === '        {' && id && lines[i + 4] === '        },') { removed.push(id[1]); i += 4; continue; }
    out.push(lines[i]);
  }
  assert.deepEqual(removed, ['map-kept', 'recipient-map-provider'], 'premise: OF4\'s two statements, once each, in the golden');
  const traces = ' const:src/lib/privacy-facts.ts#MAP_KEPT_IN_STORE env:SITE_OUTPUT_FORMAT env:PUBLISHER_SITE_ORIGIN const:src/lib/output-format/map-send.ts#sendMapToProvider const:src/lib/output-format/map-send.ts#MAP_PROVIDER_BASE const:src/lib/output-format/map-words.ts#MAP_PROVIDER_NAME';
  const sentence = ' So are the maps this site keeps for answers drawn as a map.';
  assert.equal(out.filter((line) => line.includes(traces)).length, 1, 'premise: OF4\'s traces on the store\'s statement, once');
  assert.equal(out.filter((line) => line.includes(sentence)).length, 1, 'premise: OF4\'s sentence on the store\'s statement, once');
  return out.map((line) => line.replace(traces, '').replace(sentence, ''));
}

/**
 * npstorey/civic-ai-tools-website#550: with nothing configured a site cannot sign, and its page states no record, so the
 * golden's "default" configuration took other sentences and a third, "signing", holds the page with the signing pair
 * set. What this test pins is the page as it was with nothing configured, which is the signing page without the one
 * statement a key adds, the transparency log's, found exactly once. The golden is read back to that and "full", so every
 * line below is still read against the base.
 */
function beforeCannotSign(text: string): string {
  type Section = { statements: { id: string }[] };
  const { signing, full, ...rest } = JSON.parse(text) as Record<string, Section[]>;
  assert.deepEqual(Object.keys(rest), ['default'], 'premise: the golden holds three configurations');
  const isLog = (s: { id: string }) => s.id === 'recipient-transparency-log';
  assert.equal(signing.flatMap((section) => section.statements).filter(isLog).length, 1, 'premise: the transparency log stated once');
  const before = signing.map((section) => ({ ...section, statements: section.statements.filter((s) => !isLog(s)) }));
  return `${JSON.stringify({ default: before, full }, null, 2)}\n`;
}

test('criterion 3 (H2): the privacy golden moves on exactly H2\'s five lines and S4 W2c\'s S119; :15 and :248 equal the base', () => {
  // OF4 (website #810): the Map format's button's statements are read out first (`withoutOf4MapSend`).
  // S2-B (W10) added `source-row-nyc-record` inside "Each data source", and S4 W2c (npstorey/civic-ai-tools#335; C5 =
  // A, criterion B5) makes that section the class table, which `privacy-source-table.test.ts` pins. Both are read out
  // by cutting the section's block in each configuration; every other line is H2's.
  // S4 W2d's statements are read out first (moved by ND-M-2 B and NA-2 B, `withoutW2dAnalytics`).
  const { lines: uncut, cut } = withoutEachDataSource(withoutW2dAnalytics(withoutOf4MapSend(beforeCannotSign(fs.readFileSync(GOLDEN, 'utf8')).split('\n'))));
  assert.equal(cut, 2, 'premise: the golden has "Each data source" in both configurations');
  // CKAN-2-WEB P2 (OA-1043, M4 = A): two lines gain one sentence, the definition of "not read", after the one of "not
  // stated". Read without it, every line is H2's: the sentence is removed here, and nowhere else. (S4 W2c's table key
  // repeats it, inside the blocks cut above.)
  const notRead = ` ${jsonText('If we have not read a recipient\'s page, we write "not read."')}`;
  assert.equal(uncut.filter((line) => line.includes(notRead)).length, 2, 'premise: the golden carries P2\'s sentence on two lines');
  // S6 B1 (router 0.12.0 to 0.13.1): Socrata's freshness line takes the router's correction. Outside the cut blocks it
  // is printed once, on the data source's recipient statement; it is put back here, and nowhere else.
  const freshnessNow = jsonText("Live: queries reach the portal when they are made (a row fetched by its ID may be reused for up to five minutes); each dataset updates on its publisher's schedule.");
  const freshnessBefore = jsonText("Live: queries reach the portal when they are made (a dataset's metadata or a single record may be reused for up to five minutes); each dataset updates on its publisher's schedule.");
  assert.equal(uncut.filter((line) => line.includes(freshnessNow)).length, 1, 'premise: the golden carries Socrata\'s corrected freshness line once outside the cut blocks');
  // S6 B2 (contract r1 §3.7; a draft until its research check): the model statement names the company beside the host,
  // and its trace names the constant. Both are put back here, each found exactly twice (once per configuration).
  const providerNow = 'are sent to the AI provider OpenRouter, at';
  const providerTraceNow = ' const:src/lib/privacy-facts.ts#DEFAULT_MODEL_PROVIDER_NAME';
  assert.equal(uncut.filter((line) => line.includes(providerNow)).length, 2, 'premise: the golden names the company on two lines');
  assert.equal(uncut.filter((line) => line.includes(providerTraceNow)).length, 2, 'premise: the golden traces the company\'s name on two lines');
  // npstorey/civic-ai-tools#273: the four statements that read the code's repository trace its setting before the
  // footer's. The new name is taken out here, found exactly four times; no text moves.
  const codeRepoTraceNow = 'env:SITE_CODE_REPO_URL ';
  assert.equal(uncut.filter((line) => line.includes(codeRepoTraceNow)).length, 4, 'premise: the golden traces the code\'s repository on four lines');
  const lines = uncut.map((line) => line.replace(notRead, '').replace(freshnessNow, freshnessBefore).replace(providerNow, 'are sent to the AI provider at').replace(providerTraceNow, '').replace(codeRepoTraceNow, ''));
  assert.equal(lines.length, BASE_LINES, 'the golden gained or lost lines');
  assert.equal(lines[14], BASE_15, ':15 moved');
  assert.equal(lines[231], BASE_248, ':248 (now :232) moved');
  const skip = new Set(MOVES);
  const rest = withoutW4bWords(lines).filter((_, i) => !skip.has(i + 1)).join('\n');
  assert.equal(crypto.createHash('sha256').update(rest).digest('hex'), BASE_REST_SHA256, 'a line other than the six moved');
  for (const n of [10, 227]) {
    assert.ok(lines[n - 1].includes(jsonText(EFFECT)), `:${n} does not carry item 38`);
    assert.ok(lines[n - 1].includes(jsonText(X2B)), `:${n} does not carry X2b`);
  }
  assert.equal(lines[24], `          "text": "${jsonText(WITHDRAW)}"`, ':25 is not item 40\'s withdraw sentence');
  assert.equal(lines[241], `          "text": "${jsonText(WITHDRAW)}"`, ':258 (now :242) is not item 40\'s withdraw sentence');
  assert.ok(lines[257].includes(jsonText(NOTIFY_LAST)), ':274 (now :258) does not end in item 40\'s words');
  for (const item of S119) assert.ok(lines[373].includes(jsonText(item)), `:374 does not carry S119: ${item}`);
});
