// #550: the privacy page of a site that cannot sign, and of a site that opens its question page to signed-out readers.
//
// THE RULE. A site with no signing key publishes nothing, so its privacy page says that in one line and leaves out the
// sentences about publishing, sealing and records. Where the question page needs a sign-in, the page says so. Two
// sentences follow two settings of their own, with or without a key: people who share a network address share one count
// (the question form open to signed-out readers), and the browser's display choices (the comparison hidden).
//
// WHAT IS READ. The real page (`page.tsx`) mounted on the surface harness, as `privacy-sections-golden.test.ts` mounts
// it. Every case names one statement by its id and compares its text WHOLE, or says the statement is not on the page.
//
// WHAT MAKES IT ABLE TO FAIL. Each sentence is held twice: with its condition true, and with one setting changed so the
// condition is false. A key set and nothing else new is the same page as before, whole: `privacy-sections-golden.test.ts`.
//
// Run with: npm test
//   (or: node --test --experimental-strip-types 'src/app/*/privacy/privacy-cannot-sign.test.ts')

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { h, mount, registerSurfaceHooks, SRC } from '../../../components/sources/surface-test-harness.ts';
import { attr, readText, within } from '../../../components/ui/ui-test-helpers.ts';

registerSurfaceHooks({ 'next/script': 'export default function Script() { return null; }' });

const { default: PrivacyPage } = await import('@/app/(app)/privacy/page');
const { ENV_SPEC } = (await import(pathToFileURL(path.join(SRC, '..', 'scripts', 'preflight-env.mjs')).href)) as { ENV_SPEC: { name: string }[] };

type Config = Record<string, string>;

// Inert values throughout: nothing is called and nothing signs.
const KEY: Config = {
  PUBLISHER_SIGNING_KEY: 'fixture', // gitleaks:allow
  PUBLISHER_KEY_ID: 'fixture',
};
const SIGN_IN: Config = {
  GITHUB_CLIENT_ID: 'fixture',
  GITHUB_CLIENT_SECRET: 'fixture', // gitleaks:allow
};
const GATE: Config = {
  SITE_GATE_USERNAME: 'fixture',
  SITE_GATE_PASSWORD: 'fixture', // gitleaks:allow
};
const OPEN: Config = { ...GATE, SITE_ASK_SIGNED_OUT: 'on' };
const HOME: Config = { SERVE_MARKETING: '1' };
const MAPS: Config = { SITE_OUTPUT_FORMAT: 'on', PUBLISHER_SITE_ORIGIN: 'https://site.example.test' };
const S3: Config = { BLOB_DRIVER: 's3' };
const CLEANUP: Config = {
  CRON_SECRET: 'fixture', // gitleaks:allow
};
const DATABASE: Config = { DATABASE_URL: 'fixture' };
const PG: Config = { DB_DRIVER: 'node-postgres' };

interface Read { id: string; text: string; traces: string[]; section: string }

async function read(config: Config): Promise<Read[]> {
  const names = [...ENV_SPEC.map((row) => row.name), 'http_proxy', 'https_proxy', 'no_proxy'];
  const saved = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  for (const name of names) delete process.env[name];
  Object.assign(process.env, { RATE_LIMIT_SECRET: 'fixture' }, config);
  try {
    const page = await mount(h(PrivacyPage));
    return page.elements().filter((el) => el.type === 'section').flatMap((section) => {
      const inner = within(section);
      const heading = inner.find((el) => el.type === 'h2');
      return inner.filter((el) => attr(el, 'data-statement') !== null).map((el) => ({
        id: attr(el, 'data-statement') ?? '',
        text: readText(el),
        traces: (attr(el, 'data-trace') ?? '').split(' '),
        section: heading ? readText(heading) : '',
      }));
    });
  } finally {
    for (const name of names) delete process.env[name];
    for (const [name, value] of Object.entries(saved)) if (value !== undefined) process.env[name] = value;
  }
}

// --- The sentences ---------------------------------------------------------------------------------------------------

const ACCOUNT =
  'When you sign in, the site keeps an account. It holds: an internal account number the account key your sign-in provider gives this site ' +
  'the name that provider gives a link to your profile with that provider (for a single sign-on provider, its address) when the account was first created';
const ALSO_BEFORE =
  'The site also keeps: the name a program gives itself when you approve it to sign in for you from another device, such as a command-line tool ' +
  'the name you give each API token (a key a program uses to publish for you), with what it is allowed to do and when it was last used';
const ALSO_AFTER =
  "your consent to send questions onward: each source's state (enabled, disabled or not answered yet), whether you set it on its own, and the flows statement it refers to " +
  'the dates you gave that consent and last changed it';
const ATTESTATION_ITEM = 'the text you write when you withdraw or reinstate a record, or add a review to one';
const ATTESTATION_AFTER =
  'That text becomes part of a signed attestation (a signed statement about the record) that this site serves publicly: ' +
  "a withdrawal or reinstatement reason with the record's public proof, which anyone can look up, and a review with the record.";
const MAP_KEPT =
  'For an answer drawn as a map, this site keeps the map so it can be opened on Squidmaps. The map holds its points, labels and title, and nothing about you.';
const RECORDS_VERCEL = 'Published records, and the parts of a record uploaded while it is being prepared, are stored with Vercel Blob, a file storage service.';
const RECORDS_S3 = 'Published records, and the parts of a record uploaded while it is being prepared, are stored in a file store the operator runs or rents.';
const SO_ARE_MAPS = 'So are the maps this site keeps for answers drawn as a map.';

interface Case { rule: string; when: string; id: string; config: Config; text: string | null }

const CASES: Case[] = [
  { rule: 'P1', when: 'no key', id: 'publishing-not-set-up', config: {}, text: 'This site is not set up to publish answers.' },
  { rule: 'P1', when: 'a key', id: 'publishing-not-set-up', config: KEY, text: null },
  { rule: 'P1', when: 'a key and no key id', id: 'publishing-not-set-up', config: { PUBLISHER_SIGNING_KEY: KEY.PUBLISHER_SIGNING_KEY }, text: 'This site is not set up to publish answers.' },

  { rule: 'P2', when: 'no key', id: 'recipient-timestamp', config: {}, text: null },
  { rule: 'P2', when: 'a key', id: 'recipient-timestamp', config: KEY, text: 'When a record is published, a fingerprint of it (a hash, not its contents) is sent to the timestamp service at freetsa.org . That service returns proof of when the record existed.' },

  { rule: 'P3', when: 'no key, maps on, Vercel Blob', id: 'recipient-blob-vercel', config: MAPS, text: 'The maps this site keeps for answers drawn as a map are stored with Vercel Blob, a file storage service.' },
  { rule: 'P3', when: 'no key, maps on, the other store', id: 'recipient-blob-s3', config: { ...MAPS, ...S3 }, text: 'The maps this site keeps for answers drawn as a map are stored in a file store the operator runs or rents.' },
  { rule: 'P3', when: 'no key, maps off, Vercel Blob', id: 'recipient-blob-vercel', config: {}, text: null },
  { rule: 'P3', when: 'no key, maps off, the other store', id: 'recipient-blob-s3', config: S3, text: null },
  { rule: 'P3', when: 'a key, maps on, Vercel Blob', id: 'recipient-blob-vercel', config: { ...KEY, ...MAPS }, text: `${RECORDS_VERCEL} ${SO_ARE_MAPS}` },
  { rule: 'P3', when: 'a key, maps on, the other store', id: 'recipient-blob-s3', config: { ...KEY, ...MAPS, ...S3 }, text: `${RECORDS_S3} ${SO_ARE_MAPS}` },
  { rule: 'P3', when: 'a key, maps off, Vercel Blob', id: 'recipient-blob-vercel', config: KEY, text: RECORDS_VERCEL },
  { rule: 'P3', when: 'a key, maps off, the other store', id: 'recipient-blob-s3', config: { ...KEY, ...S3 }, text: RECORDS_S3 },

  { rule: 'P4', when: 'no key', id: 'account-row', config: DATABASE, text: ACCOUNT },
  { rule: 'P4', when: 'a key', id: 'account-row', config: { ...KEY, ...DATABASE }, text: `${ACCOUNT} Every record you publish is stored with your account as its creator.` },

  { rule: 'P5', when: 'no key', id: 'creator-attribution', config: DATABASE, text: null },
  { rule: 'P5', when: 'a key', id: 'creator-attribution', config: { ...KEY, ...DATABASE }, text: 'A record you publish publicly shows your name, as your sign-in provider gives it, and a link to your profile with that provider, to anyone who opens it. The public list of records shows your name.' },

  { rule: 'P6', when: 'no key', id: 'also-kept', config: DATABASE, text: `${ALSO_BEFORE} ${ALSO_AFTER}` },
  { rule: 'P6', when: 'a key', id: 'also-kept', config: { ...KEY, ...DATABASE }, text: `${ALSO_BEFORE} ${ATTESTATION_ITEM} ${ALSO_AFTER} ${ATTESTATION_AFTER}` },

  { rule: 'P7', when: 'no key', id: 'prompt-text', config: DATABASE, text: null },
  { rule: 'P7', when: 'a key', id: 'prompt-text', config: { ...KEY, ...DATABASE }, text: "When you publish, you choose whether the record includes your question's text or only a fingerprint (a hash) of it. The publish dialog describes that choice, Hash only, in these words. The analysis keeps a fingerprint of your question instead of its text. Anyone who knows or guesses the exact wording can confirm it matches. The answer, summary and data queries may still contain its words." },
  { rule: 'P7', when: 'no key', id: 'record-title', config: DATABASE, text: null },
  { rule: 'P7', when: 'a key', id: 'record-title', config: { ...KEY, ...DATABASE }, text: 'The title is public and becomes the address of the analysis.' },
  { rule: 'P7', when: 'no key', id: 'prompt-text-database', config: DATABASE, text: null },
  { rule: 'P7', when: 'a key', id: 'prompt-text-database', config: { ...KEY, ...DATABASE }, text: "The site keeps your question's text in its database only if you chose to include it in the record." },

  { rule: 'P8', when: 'no key', id: 'seal-only', config: {}, text: null },
  { rule: 'P8', when: 'no key, sealing only', id: 'seal-only', config: { SITE_SEAL_ONLY: '1' }, text: null },
  { rule: 'P8', when: 'a key', id: 'seal-only', config: KEY, text: 'A record you publish publicly is listed on this site and anyone can read it. A record you seal is stored and signed, but not listed or shown publicly, though anyone who has its address can still look up its fingerprint.' },
  { rule: 'P8', when: 'a key, sealing only', id: 'seal-only', config: { ...KEY, SITE_SEAL_ONLY: '1' }, text: 'This site seals records only: a record you publish is stored and signed, but never listed or shown publicly, though anyone who has its address can still look up its fingerprint.' },

  { rule: 'P9', when: 'no key, no cleanup', id: 'upload-cleanup', config: {}, text: null },
  { rule: 'P9', when: 'no key, a cleanup', id: 'upload-cleanup', config: CLEANUP, text: null },
  { rule: 'P9', when: 'a key, no cleanup', id: 'upload-cleanup', config: KEY, text: 'This site has no cleanup configured. Parts of a record uploaded while it is being prepared are kept even if the record is never published.' },
  { rule: 'P9', when: 'a key, a cleanup', id: 'upload-cleanup', config: { ...KEY, ...CLEANUP }, text: 'Parts of a record are uploaded while it is being prepared. If the record is never published, those parts are deleted by a daily cleanup once they are 24 hours old.' },

  { rule: 'P10', when: 'no key, maps on, a cleanup', id: 'map-kept', config: { ...MAPS, ...CLEANUP }, text: `${MAP_KEPT} A daily cleanup deletes it once it is 24 hours old.` },
  { rule: 'P10', when: 'a key, maps on, a cleanup', id: 'map-kept', config: { ...KEY, ...MAPS, ...CLEANUP }, text: `${MAP_KEPT} A daily cleanup deletes it once it is 24 hours old, whether or not you publish the answer. A published analysis carries its own copy of the map.` },
  { rule: 'P10', when: 'no key, maps on, no cleanup: as with a key', id: 'map-kept', config: MAPS, text: `${MAP_KEPT} This site has no cleanup set up, so it keeps every one.` },
  { rule: 'P10', when: 'a key, maps on, no cleanup', id: 'map-kept', config: { ...KEY, ...MAPS }, text: `${MAP_KEPT} This site has no cleanup set up, so it keeps every one.` },

  { rule: 'P11', when: 'no key, no home page', id: 'recipient-content-sources', config: {}, text: null },
  { rule: 'P11', when: 'no key, a home page', id: 'recipient-content-sources', config: HOME, text: 'To show its directory of data sources, the site reads a list from raw.githubusercontent.com . Nothing you send goes with those reads.' },
  { rule: 'P11', when: 'a key, no home page', id: 'recipient-content-sources', config: KEY, text: 'To show its directory of data sources, the site reads a list from raw.githubusercontent.com . Nothing you send goes with those reads.' },

  { rule: 'P12', when: 'no key, sign-in offered', id: 'sign-in', config: SIGN_IN, text: 'To use the question page, sign in with GitHub.' },
  { rule: 'P12', when: 'a key, sign-in offered', id: 'sign-in', config: { ...KEY, ...SIGN_IN }, text: 'You can use this site without signing in, or sign in with GitHub.' },
  { rule: 'P12', when: 'no key, sign-in offered, a home page', id: 'sign-in', config: { ...SIGN_IN, ...HOME }, text: 'You can use this site without signing in, or sign in with GitHub.' },
  { rule: 'P12', when: 'no key, sign-in offered, the form open signed out', id: 'sign-in', config: { ...SIGN_IN, ...OPEN }, text: 'You can use this site without signing in, or sign in with GitHub.' },
  { rule: 'P12', when: 'no key, sign-in offered, the switch on with no gate', id: 'sign-in', config: { ...SIGN_IN, SITE_ASK_SIGNED_OUT: 'on' }, text: 'To use the question page, sign in with GitHub.' },
  { rule: 'P12', when: 'no key, no sign-in', id: 'sign-in', config: {}, text: 'This site offers no sign-in.' },

  { rule: 'P13', when: 'no key, sign-in offered', id: 'daily-limits', config: SIGN_IN, text: 'Signed in, you can ask 25 questions a day.' },
  { rule: 'P13', when: 'a key, sign-in offered', id: 'daily-limits', config: { ...KEY, ...SIGN_IN }, text: 'Without signing in you can ask 10 questions a day; signed in, 25.' },
  { rule: 'P13', when: 'no key, sign-in offered, a home page', id: 'daily-limits', config: { ...SIGN_IN, ...HOME }, text: 'Without signing in you can ask 10 questions a day; signed in, 25.' },
  { rule: 'P13', when: 'no key, sign-in offered, the form open signed out', id: 'daily-limits', config: { ...SIGN_IN, ...OPEN }, text: 'Without signing in you can ask 10 questions a day; signed in, 25.' },
  { rule: 'P13', when: 'no key, no sign-in', id: 'daily-limits', config: {}, text: 'Without signing in you can ask 10 questions a day.' },

  { rule: 'P14', when: 'no key, the gate and the switch on', id: 'shared-address-count', config: OPEN, text: 'People who share a network address share one count.' },
  { rule: 'P14', when: 'a key, the gate and the switch on', id: 'shared-address-count', config: { ...KEY, ...OPEN }, text: 'People who share a network address share one count.' },
  { rule: 'P14', when: 'the switch on and no gate', id: 'shared-address-count', config: { SITE_ASK_SIGNED_OUT: 'on' }, text: null },
  { rule: 'P14', when: 'the gate on and the switch off', id: 'shared-address-count', config: GATE, text: null },

  { rule: 'P15', when: 'no key, the comparison hidden', id: 'browser-storage', config: { SITE_HIDE_COMPARISON: 'on' }, text: 'Your browser keeps two display choices for the current tab: notebook or standard mode, and which layout an answer is shown under. They are stored under civicaitools.notebookMode and civicaitools.answerLayout .' },
  { rule: 'P15', when: 'a key, the comparison hidden', id: 'browser-storage', config: { ...KEY, SITE_HIDE_COMPARISON: 'on' }, text: 'Your browser keeps two display choices for the current tab: notebook or standard mode, and which layout an answer is shown under. They are stored under civicaitools.notebookMode and civicaitools.answerLayout .' },
  { rule: 'P15', when: 'the comparison not hidden', id: 'browser-storage', config: {}, text: 'Your browser keeps three display choices for the current tab: notebook or standard mode, whether the comparison is shown, and which layout an answer is shown under. They are stored under civicaitools.notebookMode , civicaitools.showComparison and civicaitools.answerLayout .' },

  { rule: 'P16', when: 'no key', id: 'recipient-database-neon', config: DATABASE, text: 'Accounts are kept in a Postgres database run by a managed database service (Neon).' },
  { rule: 'P16', when: 'a key', id: 'recipient-database-neon', config: { ...KEY, ...DATABASE }, text: 'Accounts and records are kept in a Postgres database run by a managed database service (Neon).' },
  { rule: 'P16', when: 'no key, the other driver', id: 'recipient-database-postgres', config: { ...DATABASE, ...PG }, text: 'Accounts are kept in a Postgres database the operator runs or rents.' },
  { rule: 'P16', when: 'a key, the other driver', id: 'recipient-database-postgres', config: { ...KEY, ...DATABASE, ...PG }, text: 'Accounts and records are kept in a Postgres database the operator runs or rents.' },
];

test('every sentence P1 to P16 is held with its condition true and with it false', () => {
  const rules = [...new Set(CASES.map((c) => c.rule))];
  assert.deepEqual(rules, Array.from({ length: 16 }, (_, i) => `P${i + 1}`));
  for (const rule of rules) {
    assert.ok(new Set(CASES.filter((c) => c.rule === rule).map((c) => c.text)).size > 1, `${rule} is held in one state only`);
  }
});

for (const { rule, when, id, config, text } of CASES) {
  test(`${rule}, ${when}: "${id}" ${text === null ? 'is not on the page' : 'reads as ruled'}`, async () => {
    const found = (await read(config)).filter((s) => s.id === id);
    assert.deepEqual(found.map((s) => s.text), text === null ? [] : [text]);
  });
}

test('P1 opens "What the site keeps", which keeps its place with nothing else to say', async () => {
  const keeps = (await read({})).filter((s) => s.section === 'What the site keeps');
  assert.deepEqual(keeps.map((s) => s.id), ['publishing-not-set-up']);
  const more = (await read({ ...DATABASE, ...MAPS, ...CLEANUP })).filter((s) => s.section === 'What the site keeps');
  assert.deepEqual(more.map((s) => s.id), ['publishing-not-set-up', 'account-row', 'also-kept', 'map-kept']);
});

test('P14 follows the daily-limit sentence', async () => {
  const ids = (await read({ ...SIGN_IN, ...OPEN })).map((s) => s.id);
  assert.equal(ids[ids.indexOf('daily-limits') + 1], 'shared-address-count');
});

// A site whose key was removed can still show its older records, so what their addresses tell the analytics service stays.
test('with analytics on, the paragraph about record titles is the same with no key and with one', async () => {
  const analytics: Config = { NEXT_PUBLIC_ANALYTICS_SERVICE: 'plausible', NEXT_PUBLIC_ANALYTICS_ID: 'pa-fixture' };
  const text = async (config: Config) => (await read(config)).find((s) => s.id === 'recipient-analytics-plausible')?.text;
  const without = await text(analytics);
  assert.match(without ?? '', /A published record's address includes its title, so the title of any record you open reaches Plausible too\./);
  assert.equal(without, await text({ ...KEY, ...analytics }));
});

// A sentence chosen by a setting names that setting in its traces, so the page's own trace check can hold it.
test('a sentence that appears because of a setting traces it', async () => {
  const cannotSign = await read({ ...SIGN_IN, ...DATABASE, ...MAPS, ...CLEANUP });
  for (const id of ['publishing-not-set-up', 'recipient-blob-vercel', 'account-row', 'also-kept', 'map-kept', 'sign-in', 'daily-limits', 'recipient-database-neon']) {
    const traces = cannotSign.find((s) => s.id === id)?.traces ?? [];
    for (const name of ['PUBLISHER_SIGNING_KEY', 'PUBLISHER_KEY_ID']) assert.ok(traces.includes(`env:${name}`), `${id} does not trace ${name}`);
  }
  for (const id of ['sign-in', 'daily-limits']) {
    const traces = cannotSign.find((s) => s.id === id)?.traces ?? [];
    for (const name of ['APP_ONLY', 'MARKETING_HOST', 'SERVE_MARKETING', ...Object.keys(OPEN)]) assert.ok(traces.includes(`env:${name}`), `${id} does not trace ${name}`);
  }
  const open = await read({ ...OPEN, SITE_HIDE_COMPARISON: 'on' });
  for (const name of Object.keys(OPEN)) assert.ok(open.find((s) => s.id === 'shared-address-count')?.traces.includes(`env:${name}`), `shared-address-count does not trace ${name}`);
  assert.ok(open.find((s) => s.id === 'browser-storage')?.traces.includes('env:SITE_HIDE_COMPARISON'));
});
