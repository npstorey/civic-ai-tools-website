// R9 P3 (#680; #660, D2 = A of the UX pass): the first-consent card as a decision layer.
//
// CRITERION 1, AS UX-2 P4b CUTS THE CARD TO D6 B (ASK1 = A, ASK2 = B) AND THE OWNER'S CARD RULING
// (#729 comment 6727853028) MOVES ITS WORDS. Above its two buttons the card renders exactly the heading,
// a question. No kept-by line, no recipient line and no disclosure render anywhere on the card: the
// privacy page is its full layer. Below the buttons: the effect, ASK1's line with its link to Data
// source settings, T6 (the privacy link), and the cookie sentence (S4 W2c, NB-2 C, removed the analytics
// line). The two buttons keep their size and style. R9 P3's T3, T4, T5, T8, T10 and T11
// and the local-only offer left the card (D6 B); the sandbox definition's lifecycle pins left with T10.
//
// CRITERION 2 (the parts this file asserts). The flows statement, its base version and its hash, and
// the privacy page's statements, are byte-identical to the base's (`607d101`), pinned below by
// SHA-256 at the configurations this file drives (the privacy page's two values re-captured in
// UX-2 PW2, where G0-4 B moved two of its sentences; see `BASE`); the re-ask notice's words for the model
// (`consent.ts`) and the privacy page's endpoint heading read "The AI provider" (S4 W4-B, K10). "Where this
// question went" is asserted in `src/lib/flows/where-it-went.test.ts`.
//
// WHAT IS DRIVEN. The real card on the surface harness (`./surface-test-harness.ts`), reading the
// REAL `/api/flows` and `/api/sources/consent` handlers, at the reference instance's six sources
// (the change log's 2026-10-21 entry, with its five base recipients: 14 in all), at the consent-text
// tests' three sources (five recipients), and at two sources with no hosted one.
//
// WHAT MAKES IT ABLE TO FAIL. Every expected sentence is written out here, never read from
// `copy.ts`. Before P4b the card carried T3, T4, the offer, T5 and T7 above its buttons and the
// recipients' disclosure below them, each of which these assertions refuse.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ComponentType } from 'react';
import {
  CONSENT_SURFACE_STUBS,
  SRC,
  h,
  installFetch,
  mount,
  readableText,
  registerSurfaceHooks,
  sessions,
  type HostElement,
  type Surface,
} from './surface-test-harness.ts';
import { FAKE_VERCEL_KV_MODULE } from '../../lib/sources/decision-store-for-tests.ts';
import { FRESHNESS_AT_1_6_3, FRESHNESS_AT_1_9_0, beforeCheckbook190 } from '../../lib/flows/checkbook-pin-test-helper.ts';
import { beforeTheErrorOutputLine } from '../../lib/flows/error-output-line-test-helper.ts';

// `next/script` renders nothing outside Next; the analytics module imports it. `@vercel/kv` for the decision route,
// which the card reads (S4 fix round, GR1-B finding 2: Allow waits on the routing read).
registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS, '@vercel/kv': FAKE_VERCEL_KV_MODULE, 'next/script': 'export default function Script() { return null; }' });

// --- The configurations -------------------------------------------------------------------

const READ = [
  'SOCRATA_MCP_URL', 'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING',
  'NYS_LEGISLATION_API_KEY', 'BOSTON_OPENCONTEXT_MCP_URL', 'DATA_COMMONS_MCP_URL', 'DATA_COMMONS_API_KEY', 'MODEL_API_BASE_URL',
  'MODEL_API_KIND', 'VERCEL_ENV', 'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET',
  'NEXT_PUBLIC_ANALYTICS_SERVICE', 'NEXT_PUBLIC_ANALYTICS_ID', 'APP_HOST', 'NEXTAUTH_URL',
  'SITE_DEPLOYMENT_GUIDE_URL', 'SITE_OPERATOR_STATES_NO_TRAINING', 'DATABASE_URL', 'EXECUTOR_DRIVER', 'EXECUTOR_LAMBDA_REGION',
  'PUBLISHER_SIGNING_KEY', 'PUBLISHER_KEY_ID',
];

type Config = 'six' | 'three' | 'two';

/** The reference instance's six sources and five base recipients; the consent-text tests' three; two with none hosted. */
const ENV: Record<Config, Record<string, string>> = {
  six: {
    SOCRATA_MCP_URL: 'https://socrata.fixture.example', NYC_CHARTER_HOSTING: 'sandbox', NYC_CHECKBOOK_HOSTING: 'sandbox',
    NYS_LEGISLATION_HOSTING: 'sandbox', NYS_LEGISLATION_API_KEY: 'fixture',
    EXECUTOR_DRIVER: 'vercel-sandbox', VERCEL_ENV: 'production', GITHUB_CLIENT_ID: 'fixture', GITHUB_CLIENT_SECRET: 'fixture',
    NEXT_PUBLIC_ANALYTICS_SERVICE: 'plausible', NEXT_PUBLIC_ANALYTICS_ID: 'fixture.example',
  },
  three: { SOCRATA_MCP_URL: 'https://socrata.fixture.example', NYC_CHARTER_HOSTING: 'sandbox', EXECUTOR_DRIVER: 'none' },
  two: { SOCRATA_MCP_URL: 'https://socrata.fixture.example', EXECUTOR_DRIVER: 'none' },
};

async function under<T>(env: Record<string, string>, body: () => Promise<T> | T): Promise<T> {
  const saved = Object.fromEntries(READ.map((name) => [name, process.env[name]]));
  for (const name of READ) delete process.env[name];
  Object.assign(process.env, env);
  try {
    return await body();
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

// --- The modules -------------------------------------------------------------------------------

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
// E8 (S6 B3): the subject is the card layer's wording over two to six sources and a statement pin; not the count.
(await load('lib/mcp/inventory-test-helpers.ts')).admitTheEight();
const Card = (await load('components/sources/ConsentCard.tsx')).default as ComponentType<Record<string, unknown>>;
const flowsRoute = await load('app/api/flows/route.ts');
const consentRoute = await load('app/api/sources/consent/route.ts');
const decisionRoute = await load('app/api/sources/consent/decision/route.ts');
const { buildFlowsStatement, statementHash } = await load('lib/flows/statement.ts');
const facts = await load('lib/privacy-facts.ts');
const copy = await load('lib/sources/copy.ts');
const { buildMcpRegistry, readMcpEnvFromProcess } = await load('lib/mcp/registry.ts');

const ORIGIN = 'https://site.fixture.example';

async function card(): Promise<Surface> {
  sessions.server = null;
  sessions.client = { status: 'unauthenticated', data: null };
  installFetch(ORIGIN, {
    '/api/flows': () => flowsRoute.GET(),
    // GR1-B finding 2: the card's Allow and loading line wait on the routing read, so the card reads it as a page does.
    '/api/sources/consent/decision': (request: Request) => (decisionRoute[request.method] as (r: Request) => Promise<Response>)(request),
    '/api/sources/consent': (request: Request) => (consentRoute[request.method] as (r: Request) => Promise<Response>)(request),
  });
  return mount(h(Card, { onAllow: () => undefined, onNotNow: () => undefined }));
}

// --- The ruled words, written out ------------------------------------------------------------

// UX-2 P4b (D6 B, ASK1 = A, ASK2 = B; then the owner's card ruling, #729 comment 6727853028): above the buttons the
// heading alone; below them the effect, ASK1's line with the link to Data source settings, T6, the analytics line and
// the cookie sentence. The ruling removed T1, T2 and the earlier effect sentence from the card; T3, T4, the local-only
// offer, T5, T8, T10 and T11 had left it with the recipients' disclosure. The privacy page is the card's full layer.
// Moved by W3 = A (S4 W2c, npstorey/civic-ai-tools#335): the heading with S85 (drafted, 7174277380 item 4), the effect
// to S85, and ASK1's line to S107 (C7-S = C).
const HEADING = 'Allow this site to send your question to an AI provider?';
const EFFECT = 'Allow sends your question to the AI provider. It sends the searches the AI writes to data sources that are enabled or that you enable when asked.';
const ASK1 = 'Choose which data sources to enable, or withdraw consent, in Data source settings.';
const T6 = 'The privacy page has the full statement.';
// S44 (S4 W2c, B6b), on these sites that cannot ask: how many of the configured sources Allow enables.
const S44: Record<Config, string> = {
  six: 'Allow enables four of this site\'s six data sources.',
  three: 'Allow enables all four of this site\'s data sources.',
  two: 'Allow enables all three of this site\'s data sources.',
};
// S2-B: router 0.8.0 makes NYC City Record a pack over the Socrata server, offered wherever Socrata is, with one
// recipient (the Socrata server's host) in place of its sandbox and its upstream: six keeps six sources and has 13
// recipients; three and two each gain City Record (four and three sources, six and five recipients).
const COUNT: Record<Config, { n: number; words: string }> = { six: { n: 13, words: '13' }, three: { n: 6, words: 'six' }, two: { n: 5, words: 'five' } };
const SETTINGS_LINK = 'Data source settings';
const ANALYTICS = 'An analytics service counts page visits. The privacy page names it and says how to object.';
const COOKIE_NO_DB = 'We keep your answer for this browser session in a cookie.';
const COOKIE_DB = 'We keep your answer for this browser session in a cookie, or on your account if signed in.';

/** The buttons as the base styles them (D4 = A): equal, and unchanged by this phase. */
const BUTTON_STYLE = {
  flex: '1 1 0', minWidth: '120px', padding: '10px 16px', fontSize: '14px', fontWeight: 600, borderRadius: '6px',
  border: '1px solid var(--accent)', backgroundColor: 'var(--white)', color: 'var(--accent)', cursor: 'pointer',
};

/** Words that only a kept-by line carries. */
const KEPT_BY_WORDS = ['not stated', 'says it keeps facts', 'says it keeps what', 'says it keeps nothing', 'its statement', 'read 2026-', 'for this site\'s operator to state'];

interface Shown {
  surface: Surface;
  statement: Mod;
  elements: HostElement[];
  /** What a reader reads before the first button. */
  above: string;
  /** What a reader reads from the first button on. */
  below: string;
  firstButton: number;
}

async function show(config: Config, extra: Record<string, string> = {}): Promise<Shown> {
  return under({ ...ENV[config], ...extra }, async () => {
    const statement = await buildFlowsStatement();
    const surface = await card();
    const markup = surface.markup();
    const cut = markup.indexOf('<button');
    assert.ok(cut > 0, `premise: the card has its buttons: ${surface.text().slice(0, 300)}`);
    const elements = surface.elements();
    return {
      surface, statement, elements,
      above: readableText(markup.slice(0, cut)),
      below: readableText(markup.slice(cut)),
      firstButton: elements.findIndex((el) => el.type === 'button'),
    };
  });
}

const recipientsOf = (statement: Mod): Mod[] => [...statement.recipients, ...statement.sources.flatMap((s: Mod) => s.recipients)];

// --- Criterion 1, as UX-2 P4b cuts the card to D6 B ------------------------------------------

for (const config of ['six', 'three', 'two'] as const) {
  test(`criterion 1 (${config} sources; UX-2 P4b D6 B): above the buttons, exactly the cut layer`, async () => {
    const { surface, statement, above, below } = await show(config);
    try {
      assert.equal(statement.sources.length, { six: 6, three: 4, two: 3 }[config], 'premise: the configuration\'s sources');
      assert.equal(recipientsOf(statement).length, COUNT[config].n, 'premise: the statement\'s recipient count');
      // The owner's card ruling: only the heading stands above the buttons (it was the heading, T1, T2, the effect, ASK1 and T6).
      assert.equal(above, HEADING, 'the text above the buttons is not the cut layer');
      // The sentences that stood above the buttons, each where the ruling puts it: right after the two buttons. These
      // sites cannot ask, so S44's count follows the effect (S4 W2c, B6b) once the card has read the routing, which it
      // now waits for (S4 fix round, GR1-B finding 2); before that fix this test's card never read it.
      assert.ok(below.startsWith(['Allow', "Don't allow", EFFECT, S44[config], ASK1, T6].join(' ')), `the buttons are not followed by the effect, S44, ASK1's line and T6: ${below.slice(0, 400)}`);
      for (const words of KEPT_BY_WORDS) assert.ok(!above.includes(words), `a kept-by line renders above the buttons ("${words}")`);
    } finally {
      surface.unmount();
    }
  });

  // S4 W2c (NB-2 C, hub #335 comment 7226362407): the analytics line leaves the card, analytics configured or not.
  test(`criterion 1 (${config} sources; UX-2 P4b D6 B, NB-2 C): no recipient line and no disclosure; below the buttons the settings link, then the cookie sentence, and no analytics line`, async () => {
    const { surface, elements, below } = await show(config);
    try {
      assert.equal(elements.filter((el) => el.type === 'details' || el.type === 'summary').length, 0, 'the card still carries a disclosure');
      assert.equal(elements.filter((el) => typeof el.props['data-recipient'] === 'string' || typeof el.props['data-recipient-group'] === 'string').length, 0, 'the card still lists recipients');
      for (const words of KEPT_BY_WORDS) assert.ok(!surface.text().includes(words), `a kept-by line renders on the card ("${words}")`);
      assert.ok(!/model endpoint/i.test(surface.text()), 'the card still says "model endpoint"');
      const link = below.indexOf(SETTINGS_LINK);
      const cookie = below.indexOf(COOKIE_NO_DB);
      assert.ok(link > 0 && cookie > link, `the cookie sentence is not below the settings link: ${below}`);
      if (config === 'six') assert.ok(!below.includes(ANALYTICS), 'the card still renders the analytics line');
    } finally {
      surface.unmount();
    }
  });
}

test('criterion 1 (UX-2 P4b): with a database, the card names no dashboard, and the cookie sentence names the account', async () => {
  const { surface, above, below } = await show('three', { DATABASE_URL: 'fixture' });
  try {
    assert.ok(!above.includes('dashboard') && !below.includes('dashboard'), `the card names the dashboard: ${above} ${below}`);
    assert.ok(below.includes(COOKIE_DB), `the cookie sentence with a database: ${below}`);
  } finally {
    surface.unmount();
  }
});

test('criterion 1: the two buttons are unchanged in size and style, and read Allow and Don\'t allow (UX-2 P4b, item 8)', async () => {
  const { surface } = await show('six');
  try {
    const [allow] = surface.buttons('Allow');
    const [dontAllow] = surface.buttons("Don't allow");
    assert.ok(allow && dontAllow, 'the card does not offer Allow and Don\'t allow');
    assert.deepEqual(allow.props.style, BUTTON_STYLE, 'Allow\'s style changed');
    assert.deepEqual(dontAllow.props.style, BUTTON_STYLE, 'Don\'t allow\'s style changed');
    assert.equal(allow.props.className, dontAllow.props.className);
  } finally {
    surface.unmount();
  }
});

// --- Criterion 2: what this phase leaves byte for byte ---------------------------------------------

const sha = (value: unknown) => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');

/**
 * Captured at the base (`607d101`) by this file's own computation, before any change.
 * The two `privacy` values were re-captured by the same computation in UX-2 PW2
 * (#729, G0-4 B), whose S4 and S6 move two privacy-page sentences to "analysis";
 * with only those two lines of `privacy-facts.ts` reverted, the base values return.
 * UX-2 P4b re-captured the two `privacy` values and the consent sections' hash by the
 * same computation: items 38, 40 and 41 and the seat's W1 re-word the privacy page's
 * consent sentences, and the privacy golden moves on exactly the five lines H2 names.
 * The flows statement, its base version and its hash are unchanged, so nobody is
 * asked again.
 * S2-B re-captured `statement`, `hash` and `privacy` by the same computation: under
 * router 0.8.0 NYC City Record is a pack over the Socrata server, offered wherever
 * Socrata is, so its row moves (six) or is added (three), and the privacy page gains
 * or rewrites its row. Each base `version` is unchanged.
 * S2-B P3R re-captured `statement` and `hash` by the same computation (the seat's ruling 11): router 0.9.0 names
 * NYC City Record's source `NYC City Record` (its manifest `displayName`), the one change in the statement's bytes;
 * each base `version` and the privacy page are unchanged.
 * CKAN-2-WEB P2 re-captured the two `privacy` values and the consent sections' hash by the same computation: the
 * owner's M4 = A (OA-1043) adds one sentence to "What recipients keep", the definition of "not read"; with only that
 * sentence reverted, the base values return. Neither configuration sets `CKAN_MCP_URL`, so the statement, its
 * version and its hash are unchanged.
 * S4 W2c (npstorey/civic-ai-tools#335) re-captured the two `privacy` values and the consent sections' hash by the same
 * computation: "Each data source" becomes the class table (C5 = A, B5; S31 to S40), and S119 to S121 re-word three
 * sentences in the ruled pairs' words. `privacy-source-table.test.ts` and the privacy golden pin those words. The
 * statement, its version and its hash are unchanged, asserted here, so nobody is asked again.
 * Moved by S4 W2 fix round 2 (7263794041): the two `privacy` values and the consent sections' hash, re-captured by the
 * same computation. "How consent works" takes two drafted forms (item 41's X2b and the effect sentence's second
 * sentence); with only those two reverted, the values before this round return. `p4b-ruled-words.test.ts`,
 * `consent-texts-ruled.test.ts` and the privacy golden pin the words. The statement, its version and its hash are
 * unchanged, so nobody is asked again.
 * Moved by S4 W2 final words round (OA-1379, G16 B): the two `privacy` values and the consent sections' hash,
 * re-captured by the same computation. The effect sentence's second sentence takes "you choose Enable when asked", the
 * one change of the round these configurations render (neither can ask, and neither has analytics). The same pins as
 * above hold the words. The statement,
 * its version and its hash are unchanged, so nobody is asked again.
 * Moved by S4 W4-B (K10 = A, K10-4 A, K10-6 B; K5 = B): the two `privacy` values and the consent sections' hash,
 * re-captured by the same computation (six was `4639a51a…`, three `b7317566…`, the sections `dd048bc3…`). The privacy
 * page's old words become "the AI" and "the AI provider", and Socrata's description its first sentence; the golden,
 * `p4b-ruled-words.test.ts` and `consent-texts-ruled.test.ts` pin the words. The statement, its version and its hash
 * are unchanged, asserted here, so nobody is asked again. S6 B1 (router 0.12.0 to 0.13.1) moved the statement's bytes,
 * its hash and the privacy page's statements by Socrata's and City Record's freshness lines alone (0.13.1 with the two
 * lines set back reproduces each value pinned before); the versions do not move.
 * Moved again at S6 B1 (the inventory file loaded): the statement and its hash, by the file's `place` on every row and
 * City Record's `base`, and nothing else: with those two fields taken out the hash is the one pinned at the router bump
 * (`WITHOUT_PLACE_AND_BASE`). The versions and the privacy page's statements do not move: the place reaches no rendered
 * sentence at B1.
 * Moved at S6 B2 (contract r1 §3.7; the research check passed it, its L1): the two `privacy` values, by the model
 * statement's company name and its trace alone. With those two taken out the values pinned before return
 * (`PRIVACY_BEFORE_B2`, asserted below). The statement, its version and its hash do not move, so nobody is asked again.
 * Moved by npstorey/civic-ai-tools#273: the two `privacy` values, by one trace alone, the setting that names the code's
 * repository beside the footer's (`withoutCodeRepoTrace`, asserted below). No text moves, and nobody is asked again.
 * Moved by npstorey/civic-ai-tools#379: the six sources' `statement` and `hash`, by the basis line on NYS Open
 * Legislation's error output alone. With that line read back the two values pinned before return
 * (`SIX_BEFORE_THE_LINE`, asserted below). The version does not move, so nobody is asked again.
 * The same issue moved the two `privacy` values, by "of its own" in each hosted source's sandbox statement alone
 * (`withoutOwnWriting`: with it read back `PRIVACY_BEFORE_B2` still returns). The statement does not move.
 * Moved by #927 (NYC Checkbook's package 1.6.3 to 1.9.0): the six sources' `statement`, `hash` and `privacy`, by NYC
 * Checkbook's row and by the two lines of the page that state the same facts, alone. With those read back the values pinned before
 * return (`SIX_BEFORE_CHECKBOOK_1_9_0`, asserted below). The base version does not move; NYC Checkbook's own does, so a
 * reader who answered before it is asked again about NYC Checkbook (the change log's 2027-01-02 entry).
 */
const SIX_BEFORE_CHECKBOOK_1_9_0 = {
  statement: '567341f832dd723b59514612df7644f1b32dd72e2afce0eef50a7bb022af8000',
  hash: 'ad8da0907497c44250fec12a84d1f7f0bcacbfcc4429d5bf0bc515168d9c25b6',
  privacy: '4b5ef03e756e660a3ce33b5adbfcc91446934598af766672b5514bd363482f75',
};
const SIX_BEFORE_THE_LINE = {
  statement: '54825f3fdcb2fb32d1f329f046954a5d2cc443613841bc32f0e97bcf41e167dc',
  hash: '9c2ac4a54f04dacd18c52ec5457026ea0bd83f0d4d7ed46e617421c9da99167a',
};
const BASE: Record<'six' | 'three', { statement: string; version: string; hash: string; privacy: string }> = {
  six: {
    statement: '8c6e714e1054c9a252efeea6486eff6ee8e97c8b4c16ec33d3909989cde8c887',
    version: '2489d0dda25a79b3286c380379c6d2c8202e66a77fe5b4f493f558a7ce190f9c',
    hash: 'bb5a6d58b6aad011dade06feee5d8e4afccc2ca9106c9940a8a99a8293c98e88',
    privacy: 'daf4f5262f12efd46d51f28df737abbd8bc096cb812d9c31c855d0cb82cb4ab3',
  },
  three: {
    statement: '41cc92a7c6a97f298a75328bf35a1d294257929d8365e676f96485156eb8d931',
    version: 'ce0f4f09dff9d9d998a00cca59b12ee92486752ce9d94ed1eb310eae01c69325',
    hash: 'a8d2c4378b631987022e2a3840cea2ff9dceb435acdc321d7ce3b1037f7d9734',
    privacy: '5d894037cb13e604db0d9cc20c9f2b701ad46500dd6c7e20caf43579c1222d4f',
  },
};
/** The privacy page's statements before S6 B2's words: the model statement without the company's name and trace. */
const PRIVACY_BEFORE_B2: Record<'six' | 'three', string> = {
  six: 'c21cb08476e58238c48e7efa1ea9bad54a58d3a0f706bc415c394dae033de625',
  three: '8f9210f3ac121b1c337e2eea8df00485163651a702c7b356b16cd633601b57c6',
};
/**
 * The page's statements on a site that can sign (npstorey/civic-ai-tools-website#550). The values above were pinned with
 * no signing key, when the page stated records all the same; a site with no key now states none, so the pinned page is a
 * signing site's. The one statement a key adds to it, the transparency log's, is taken out, found exactly once, and the
 * values above are unedited.
 */
const SIGNS = {
  PUBLISHER_SIGNING_KEY: 'fixture', // gitleaks:allow
  PUBLISHER_KEY_ID: 'fixture',
};
async function signingSitePage(env: Record<string, string>): Promise<unknown> {
  const sections = await under({ ...env, ...SIGNS }, () => facts.buildPrivacySections(null) as { statements: { id: string }[] }[]);
  let taken = 0;
  const page = sections.map((section) => ({
    ...section,
    statements: section.statements.filter((s) => s.id !== 'recipient-transparency-log' || !(taken += 1)),
  }));
  assert.equal(taken, 1, 'premise: the transparency log stated once on a signing site');
  return page;
}
/** The code repository's trace (npstorey/civic-ai-tools#273) read out, found exactly once. */
function withoutCodeRepoTrace(json: string): string {
  const now = '"env:SITE_CODE_REPO_URL",';
  assert.equal(json.split(now).length - 1, 1, 'premise: the code repository traced once on the page');
  return json.replace(now, '');
}
/** "of its own" (npstorey/civic-ai-tools#379) read out of the page's sandbox statements, found once per hosted source. */
function withoutOwnWriting(json: string, hosted: number): string {
  const now = "writes no searches or queries of its own to the sandbox's logs.";
  assert.equal(json.split(now).length - 1, hosted, 'premise: the sandbox statement once per hosted source');
  return json.replaceAll(now, "writes no searches or queries to the sandbox's logs.");
}
/** #927: the package's version in the page's sandbox statement for NYC Checkbook, found once, and the source's line on how
 *  current its data is, read back to 1.6.3's. */
function withCheckbook163(json: string): string {
  const now = "running version 1.9.0 of its publisher's software.";
  assert.equal(json.split(now).length - 1, 1, 'premise: the page states NYC Checkbook\'s version once');
  assert.ok(json.includes(FRESHNESS_AT_1_9_0), 'premise: the page states how current NYC Checkbook\'s data is');
  return json.replace(now, "running version 1.6.3 of its publisher's software.").replaceAll(FRESHNESS_AT_1_9_0, FRESHNESS_AT_1_6_3);
}
/** S6 B2's words read back to the ones before them, each found exactly once. */
function withoutB2Words(json: string): string {
  const pairs: Array<[string, string]> = [
    ['are sent to the AI provider OpenRouter, at ', 'are sent to the AI provider at '],
    [',"const:src/lib/privacy-facts.ts#DEFAULT_MODEL_PROVIDER_NAME"', ''],
  ];
  let out = json;
  for (const [now, before] of pairs) {
    assert.equal(out.split(now).length - 1, 1, `premise: S6 B2's "${now}" once on the page`);
    out = out.replace(now, before);
  }
  return out;
}
/** The hash at the router bump: the statement's with the place and the base taken out (S6 B1). */
const WITHOUT_PLACE_AND_BASE: Record<'six' | 'three', string> = {
  six: 'd43a1b59154e69ef952146676a772e2652e8e6d05b4337c96b3ecfb2e7aa3298',
  three: '2f6cde4cbf5f41cf915b98248e8cd16ec5c08b6c2f98db6a193b63fa3b69fff8',
};
const BASE_PRIVACY_CONSENT_SECTIONS = '9ba9270c35cfec5dc4f05538a6bba0cb43564338fc1932549abd4c7c7a032226';

for (const config of ['six', 'three'] as const) {
  test(`criterion 2 (${config} sources): the flows statement, its base version and hash, and the privacy page's statements are the base's, byte for byte`, async () => {
    await under(ENV[config], async () => {
      const statement = await buildFlowsStatement();
      const HOSTED = Object.keys(buildMcpRegistry(readMcpEnvFromProcess()).hosted).length;
      assert.ok(HOSTED > 0, 'premise: the configuration runs a hosted source');
      const page = await signingSitePage(ENV[config]);
      const now = {
        statement: sha(statement),
        version: statement.version,
        hash: statementHash(statement),
        privacy: sha(page),
      };
      assert.deepEqual(now, BASE[config], 'the statement, its version or hash, or the privacy page moved: a re-ask, or a changed page');
      const at163 = config === 'six' ? beforeCheckbook190(statement) : statement;
      const pageJson = config === 'six' ? withCheckbook163(JSON.stringify(page)) : JSON.stringify(page);
      if (config === 'six') assert.deepEqual({ statement: sha(at163), hash: statementHash(at163), privacy: sha(JSON.parse(pageJson)) }, SIX_BEFORE_CHECKBOOK_1_9_0, 'more than NYC Checkbook\'s package version moved');
      assert.equal(sha(withoutOwnWriting(withoutB2Words(withoutCodeRepoTrace(pageJson)), HOSTED)), PRIVACY_BEFORE_B2[config], 'the privacy page moved by more than S6 B2\'s words, the code repository\'s trace and "of its own"');
      const before = beforeTheErrorOutputLine(at163, config === 'six' ? 1 : 0);
      if (config === 'six') assert.deepEqual({ statement: sha(before), hash: statementHash(before) }, SIX_BEFORE_THE_LINE, 'more than the error-output line moved');
      const without = { ...before, sources: before.sources.map(({ place: _place, base: _base, ...rest }: Record<string, unknown>) => rest) }; // eslint-disable-line @typescript-eslint/no-unused-vars
      assert.equal(statementHash(without), WITHOUT_PLACE_AND_BASE[config], 'more than the place and the base moved');
    });
  });
}

// Moved by S4 W4-B (K10-24 = A, K10-22): the heading is "The AI provider", and so is the notice's word for the model.
test('criterion 2: the privacy page\'s consent sections, its endpoint heading and the re-ask notice\'s word for the model are the ruled ones', () => {
  assert.equal(sha(copy.PRIVACY_CONSENT_SECTIONS), BASE_PRIVACY_CONSENT_SECTIONS, 'the privacy page\'s consent sections changed');
  assert.equal(copy.PRIVACY_ENDPOINT_HEADING, 'The AI provider');
  const consent = fs.readFileSync(path.join(SRC, 'lib/sources/consent.ts'), 'utf8');
  assert.ok(consent.includes("  'model-endpoint': 'The AI provider',"), 'the re-ask notice\'s words for the model changed');
});
