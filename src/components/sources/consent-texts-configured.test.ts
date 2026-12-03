// R6 W3 (#632), the owner's rulings D1, D3 and D4 (all A) and amendment 1's
// correction 5: what the consent texts say, and what renders only where it is
// true.
//
// - D1: the privacy page's "How consent works" says withdrawing stops what is
//   sent from then on and cannot take back a question already sent; the card
//   does not.
// - D3: the operator's statement about the model endpoint (training only)
//   renders on the card's endpoint row and as the privacy page's "The model
//   endpoint" section only when the operator supplies it
//   (`SITE_OPERATOR_STATES_NO_TRAINING`); unset, the row stays as derived and
//   the section is not rendered.
// - D4: the analytics line and the cookie sentence render below Allow and Not
//   now; "The privacy page has the full statement." stays above; the two
//   buttons are equal in size and style.
// - Correction 5: the card's analytics line only with analytics; "on your
//   account" (the card's cookie sentence, both texts' withdrawal sentence)
//   only with a database. Each in both states.
//
// WHAT IS DRIVEN. The real card on the surface harness with the real
// `/api/flows` and consent handlers, and the privacy page's statements as
// `buildPrivacySections` builds them.
//
// WHAT MAKES IT ABLE TO FAIL. At the base there is no card and no copy.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ComponentType } from 'react';
import {
  CONSENT_SURFACE_STUBS,
  SRC,
  h,
  installFetch,
  mount,
  registerSurfaceHooks,
  sessions,
  type Surface,
} from './surface-test-harness.ts';

// `next/script` renders nothing outside Next; the analytics module imports it.
registerSurfaceHooks({ ...CONSENT_SURFACE_STUBS, 'next/script': 'export default function Script() { return null; }' });

const READ = [
  'MODEL_API_BASE_URL', 'VERCEL_ENV', 'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'OIDC_ISSUER', 'NEXT_PUBLIC_ANALYTICS_SERVICE',
  'NEXT_PUBLIC_ANALYTICS_ID', 'SOCRATA_MCP_URL', 'DATA_COMMONS_MCP_URL', 'BOSTON_OPENCONTEXT_MCP_URL',
  'NYC_CHARTER_HOSTING', 'APP_HOST', 'NEXTAUTH_URL', 'SITE_DEPLOYMENT_GUIDE_URL', 'SITE_OPERATOR_STATES_NO_TRAINING', 'DATABASE_URL',
  'EXECUTOR_DRIVER',
];

const ORIGIN = 'https://site.fixture.example';

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (rel: string): Promise<Mod> => (await import(pathToFileURL(path.join(SRC, rel)).href)) as Mod;
const flowsRoute = await load('app/api/flows/route.ts');
const consentRoute = await load('app/api/sources/consent/route.ts');
const facts = await load('lib/privacy-facts.ts');

/** The modules W3 adds, by specifiers typed `string`, so the red commit type-checks. */
const CARD: string = '@/components/sources/ConsentCard';
const COPY: string = '@/lib/sources/copy';
const cardModule = (await import(CARD).catch(() => null)) as Mod | null;
const copy = (await import(COPY).catch(() => null)) as Mod | null;

async function under<T>(env: Record<string, string>, body: () => Promise<T> | T): Promise<T> {
  const saved = Object.fromEntries(READ.map((name) => [name, process.env[name]]));
  for (const name of READ) delete process.env[name];
  Object.assign(process.env, { SOCRATA_MCP_URL: 'https://socrata.fixture.example', EXECUTOR_DRIVER: 'none' }, env);
  try {
    return await body();
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

async function card(): Promise<Surface> {
  assert.ok(cardModule?.default, `no consent card: ${CARD} does not exist`);
  sessions.server = null;
  sessions.client = { status: 'unauthenticated', data: null };
  installFetch(ORIGIN, {
    '/api/flows': () => flowsRoute.GET(),
    '/api/sources/consent': (request: Request) => (consentRoute[request.method] as (r: Request) => Promise<Response>)(request),
  });
  return mount(h(cardModule!.default as ComponentType<Record<string, unknown>>, {}));
}

function need(name: string): string {
  assert.ok(copy && typeof copy[name] === 'string', `${COPY} exports no ${name}`);
  return copy![name] as string;
}

/** The privacy page's text, as its statements read, with headings. */
function privacyText(): { text: string; headings: string[] } {
  const sections = facts.buildPrivacySections(null) as Array<{ heading: string; statements: Array<{ parts: Array<string | { text?: string; code?: string }> }> }>;
  return {
    headings: sections.map((s) => s.heading),
    text: sections.flatMap((s) => s.statements.map((st) => st.parts.map((p) => (typeof p === 'string' ? p : p.text ?? p.code ?? '')).join(''))).join(' '),
  };
}

const D1 = 'After you withdraw consent, we send no questions until you agree again. Withdrawing cannot take back a question already sent.';

// --- D1 ---------------------------------------------------------------------------------------

test('D1: the privacy page says withdrawing stops what is sent and cannot take back a question already sent; the card does not', async () => {
  await under({}, async () => {
    assert.ok(privacyText().text.includes(D1), 'the privacy page does not carry D1\'s sentence');
    const shown = await card();
    assert.ok(!shown.text().includes(D1), 'the card carries D1\'s sentence, which the ruling keeps out of it');
    shown.unmount();
  });
});

// --- D3 ---------------------------------------------------------------------------------------

// UX-2 P4b (D6 B): the card no longer lists the recipients, the model endpoint's row among them, so the operator's
// statement is the privacy page's alone. Moved by S4 W4-B (K10-24 = A): the section is "The AI provider", and the page
// states the fact in its own sentence, written out here; the shared sentence stays the record row's.
const K10_24 = "This site's operator states that the AI provider is set to send questions only to companies that do not train on them. The site cannot read that setting.";
test('D3 (UX-2 P4b D6 B), K10-24 = A: set, the card lists no endpoint row and states nothing of it; the privacy page has "The AI provider" with the operator\'s statement in its own sentence', async () => {
  await under({ SITE_OPERATOR_STATES_NO_TRAINING: '1' }, async () => {
    const statement = need('ENDPOINT_NO_TRAINING');
    assert.match(statement, /do not train/);
    assert.doesNotMatch(statement, /\bsends\b|retain|retention|keep/i, 'the statement says more than training');
    assert.doesNotMatch(K10_24, /\bsends\b|retain|retention|keep/i, 'the privacy page\'s sentence says more than training');
    const shown = await card();
    assert.ok(shown.buttons('Allow').length === 1, 'premise: the card renders');
    assert.equal(shown.elements().filter((el) => el.props['data-recipient'] === 'model-endpoint').length, 0, 'the card still lists the model endpoint');
    assert.ok(!shown.text().includes(statement), 'the card states the operator\'s statement');
    shown.unmount();
    const page = privacyText();
    assert.ok(page.headings.includes('The AI provider'), 'the privacy page has no "The AI provider" section');
    assert.ok(page.text.includes(K10_24), 'the privacy page does not state the operator\'s statement in its own sentence');
    assert.ok(!page.text.includes(statement), 'the privacy page still states the shared sentence');
  });
});

test('D3 (UX-2 P4b D6 B): unset, the card lists no endpoint row, and the privacy page has no "The model endpoint" section', async () => {
  await under({}, async () => {
    const statement = need('ENDPOINT_NO_TRAINING');
    const shown = await card();
    assert.equal(shown.elements().filter((el) => el.props['data-recipient'] === 'model-endpoint').length, 0, 'the card still lists the model endpoint');
    assert.ok(!shown.text().includes(statement), 'the card states what no operator supplied');
    shown.unmount();
    const page = privacyText();
    assert.ok(!page.headings.includes(need('PRIVACY_ENDPOINT_HEADING')), 'the privacy page has a model-endpoint section no operator supplied');
    assert.ok(!page.text.includes(statement));
  });
});

// --- D4, and correction 5 -----------------------------------------------------------------------

// The owner's card ruling (#729 comment 6727853028, D4 = A) moves the full-statement pointer below the buttons, after
// the change line and above the analytics line; it stood above the buttons before. S4 W2c (NB-2 C, hub #335 comment
// 7226362407) removes the analytics line (S65): the pointer sits above the cookie sentence.
test('D4, as NB-2 C moves it: the cookie sentence renders below Allow and Don\'t allow (UX-2 P4b, item 8); the full-statement pointer sits below the buttons, above the cookie sentence; the buttons are alike', async () => {
  await under({ NEXT_PUBLIC_ANALYTICS_SERVICE: 'plausible', NEXT_PUBLIC_ANALYTICS_ID: 'pa-fixture', DATABASE_URL: 'fixture' }, async () => {
    const shown = await card();
    const markup = shown.text();
    const buttons = markup.indexOf("Don't allow");
    assert.ok(buttons > 0, 'the card has no Don\'t allow');
    assert.ok(markup.indexOf('Allow') < buttons, 'premise: Allow comes first');
    const cookie = need('CARD_COOKIE_WITH_ACCOUNTS');
    assert.ok(markup.indexOf(cookie) > buttons, 'the cookie sentence is not below the buttons');
    const full = 'The privacy page has the full statement.';
    // The buttons are read as the pair's text, since the effect sentence below them opens "Allow".
    const pair = markup.indexOf("Allow Don't allow");
    assert.ok(pair >= 0, 'premise: the buttons read as the pair');
    assert.ok(markup.indexOf(full) > pair && markup.indexOf(full) < markup.indexOf(cookie), 'the full-statement pointer is not below the buttons and above the cookie sentence');
    const [allow] = shown.buttons('Allow');
    const [dontAllow] = shown.buttons("Don't allow");
    assert.deepEqual(allow.props.style, dontAllow.props.style, 'Allow and Don\'t allow differ in size or style');
    assert.equal(allow.props.className, dontAllow.props.className);
    shown.unmount();
  });
});

// S4 W2c (NB-2 C): the card drops its analytics line (S65), so it renders with analytics configured or not.
const S65 = 'An analytics service counts page visits. The privacy page names it and says how to object.';
test('correction 5, as NB-2 C moves it: the card renders no analytics line, with analytics configured or not', async () => {
  const analytics = S65;
  await under({ NEXT_PUBLIC_ANALYTICS_SERVICE: 'plausible', NEXT_PUBLIC_ANALYTICS_ID: 'pa-fixture' }, async () => {
    const shown = await card();
    assert.ok(shown.text().includes('The privacy page has the full statement.'), 'premise: the card rendered');
    assert.ok(!shown.text().includes(analytics), 'with analytics configured, the card still renders the analytics line (S65)');
    shown.unmount();
  });
  await under({}, async () => {
    const shown = await card();
    assert.ok(!shown.text().includes(analytics), 'with no analytics, the card says an analytics service counts visits');
    shown.unmount();
  });
});

test('correction 5: "on your account" and "your dashboard" render only with a database, on the card and on the privacy page', async () => {
  const cookieWith = need('CARD_COOKIE_WITH_ACCOUNTS');
  const cookieWithout = need('CARD_COOKIE_WITHOUT_ACCOUNTS');
  const withdrawWith = need('WITHDRAW_WITH_ACCOUNTS');
  // UX-2 P4b (D6 B): the card's own where-to-withdraw sentences (T5) are dropped; ASK1's line points to Data source
  // settings on every instance, and the privacy page's withdraw sentence is item 40's one sentence for both.
  await under({ DATABASE_URL: 'fixture' }, async () => {
    const shown = await card();
    assert.ok(shown.text().includes(cookieWith), 'with a database, the card does not say the answer can be kept on an account');
    shown.unmount();
    assert.ok(privacyText().text.includes(withdrawWith));
  });
  await under({}, async () => {
    const shown = await card();
    assert.ok(shown.text().includes(cookieWithout), 'with no database, the card lacks its no-account sentence');
    assert.ok(!/on your account|your dashboard/i.test(shown.text()), 'with no database, the card speaks of an account or a dashboard');
    shown.unmount();
    assert.ok(!/on your account|your dashboard/i.test(privacyText().text), 'with no database, the privacy page speaks of an account or a dashboard');
  });
});

test('fact 4 (Q7, correction 3; UX-2 P4b item 40): both texts say where to withdraw, in one sentence: Data source settings', async () => {
  assert.equal(need('WITHDRAW_WITH_ACCOUNTS'), 'To withdraw consent, open Data source settings.');
  assert.equal(need('WITHDRAW_WITHOUT_ACCOUNTS'), 'To withdraw consent, open Data source settings.');
});

test('correction 6: the re-ask sentence says its list is not complete', () => {
  const sections = (copy?.PRIVACY_CONSENT_SECTIONS ?? []) as Array<{ heading: string; sentences: string[] }>;
  const again = sections.find((s) => s.heading === 'When we ask again');
  assert.ok(again, `${COPY} has no "When we ask again" section`);
  assert.ok(again!.sentences.some((s) => s.includes('We ask again when a recipient changes in a way your answer may not cover. For example:')), 'the re-ask sentence reads as a complete list');
});
