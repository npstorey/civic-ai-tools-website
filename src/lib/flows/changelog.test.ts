// R6 W2 (#632, the ORCH's ruling on premise 7): `docs/flows-changelog.md` is
// the dated log of what the flows statement says, and each entry's versions
// are the code's under the configuration the entry names.
//
// THE FIXTURE CAN FAIL. The newest entry's base version and source versions
// are read from the log's text and compared with `buildFlowsStatementFor`
// under that configuration: a change to a recipient, a posture or a variant
// moves a version and fails here until the log has an entry for it.
//
// R8 G9 leg 4 (#644): the 2026-10-21 entry is the second configuration, the
// day the three switches turned on in production. Each entry's versions are
// read from that entry's own section, never the whole log: a base version and
// most source versions also appear in the older entries, so a search of the
// whole log could not fail on them.
//
// S2-B (npstorey/civic-ai-tools#309; the seat's ruling 3): since router 0.8.0
// NYC City Record is a pack over the Socrata server, so the code no longer
// produces the statements the earlier entries record (the 2026-10-19
// configuration now has a City Record row; the 2026-10-21 one's City Record
// variant is gone). An earlier entry is history: it is held to the versions
// it recorded, written out below, and its text to its bytes at f0c1eca. Only
// the newest entry is recomputed.
//
// CKAN-2-WEB P2 (npstorey/civic-ai-tools#329; Seat ruling 6991837731 fix 1, 6992847297 fix 4, H = A): the 2026-11-19
// entry is the newest, under the 2026-11-14 entry's configuration with `CKAN_MCP_URL` set to an address at the CKAN
// server's host (named as the 2026-11-14 entry names Socrata's; the statement reads the host only, so the address
// names nothing past it). What moved here, each as the contract states it:
//   - the newest entry's configuration gains `CKAN_MCP_URL`, and `CLEARED` gains it too: before P2, a run with
//     `CKAN_MCP_URL` in its environment read another statement here;
//   - the newest-entry test's six source ids become seven, with `ckan-server`;
//   - the 2026-11-14 entry is history: its text is held to its bytes at `c451a735` and its versions to `RECORDED`,
//     and its consent test and the S2-B W8 test run under the 2026-11-14 configuration, which they were written for
//     (`RECORDED['2026-10-21']` has no CKAN version);
//   - the new entry's consent claims are pinned in the 2026-11-14 entry's kind of check: a cookie consent given
//     against the 2026-11-14 versions is in force under the new configuration, `classifyFlowsChange` from the
//     2026-11-14 statement to the new one gives `source-added` for `ckan-server` and nothing else, and a consent
//     holding the base's CKAN state (the City of Boston line, `c451a735`) is asked again about CKAN only.
//
// S6 B3 (npstorey/civic-ai-tools#346, contract r2 §4, the change-log): the inventory admits 91 Socrata packs beside the
// eight, so under the 2026-11-19 entry's configuration, unchanged, the statement has 98 source rows. The newest entry is
// B3's:
//   - its versions are recomputed here, the seven rows of the 2026-11-19 entry and the 91 added after them;
//   - the 2026-11-19 entry is history: its text is held to its bytes at `eb65ba0` and its versions to `RECORDED`;
//   - its consent claims are measured: a consent given against the 2026-11-19 entry stays in force, and
//     `classifyFlowsChange` from the statement at the eight to the statement at the hundred, under the same
//     configuration, gives `source-added` (Ask first) for each of the 91 and nothing else;
//   - it carries the two signed-bytes sentences the seat's ruling A on leg 3a names: F-B2's, and A's own;
//   - the S2-B W8 test reads the sources the 2026-10-21 entry did not record as the ones B3's entry adds.
//
// npstorey/civic-ai-tools#379: the U.S. Census source, and the basis line on a keyed hosted source's error output. The
// 2026-12-29 entry is the newest, under the 2026-12-24 entry's configuration with Census's switch and key set:
//   - it lists the one row it adds, and says the other 98 are the 2026-12-24 entry's: each is compared with that
//     entry's own table, so a version that moved fails here;
//   - it states the hash the basis line moves, with Census set up and without it, and that no version moves by it;
//   - the 2026-12-24 entry is history: its text is held to its bytes at `f088009b`, its consent tests run under its own
//     configuration, and `CLEARED` gains Census's two variables.
//
// #927: NYC Checkbook's package moves from 1.6.3 to 1.9.0. The 2027-01-02 entry is the newest, under the 2026-12-29
// entry's configuration, unchanged:
//   - it lists the one row whose version moves; the 98 others are compared with the 2026-12-24 and 2026-12-29 entries';
//   - its consent effect is measured by both stores' rules: a reader who answered is asked again about NYC Checkbook
//     and nothing else, and a cookie with no state for it stays in force;
//   - the 2026-12-29 entry is history: its text is held to its bytes at `54bf3e8f`, and its consent effect and its
//     hashes are checked on the statement it was written for (`beforeCheckbook190`);
//   - the consent tests of the entries before it compare a recorded consent with the statement this code gives, so they
//     read NYC Checkbook's row back the same way: each holds the effect its own entry states.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFlowsStatementFor, statementHash } from './statement.ts';
import { CHECKBOOK_VERSION_AT_1_6_3, beforeCheckbook190 } from './checkbook-pin-test-helper.ts';
import { beforeTheErrorOutputLine } from './error-output-line-test-helper.ts';
import { SOURCE_STATES, classifyFlowsChange, cookieConsentInForce, type SourceState } from '../sources/consent.ts';
import { FIRST_ALLOW_ENABLES } from '../sources/first-allow.ts';
import { THE_EIGHT, admitTheEight, admitTheFile } from '../mcp/inventory-test-helpers.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LOG = fs.readFileSync(path.resolve(HERE, '..', '..', '..', 'docs', 'flows-changelog.md'), 'utf8');

/** One entry's section of the log: from its heading to the next heading, or `''` when the log has none. */
function entryOf(date: string): string {
  const start = LOG.indexOf(`\n## ${date}`);
  if (start === -1) return '';
  const end = LOG.indexOf('\n## ', start + 1);
  return LOG.slice(start + 1, end === -1 ? undefined : end);
}

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

// --- The earlier entries: history -----------------------------------------------------------

/** Each earlier entry's section, its SHA-256 at f0c1eca (the base of S2-B's website leg). */
const ENTRY_TEXT_AT_F0C1ECA: Readonly<Record<string, string>> = {
  '2026-10-21': 'de880afeeed2626e26c6aafebd3a95fee93e6d16ff79a49d30eebf8fb3bcefd2',
  '2026-10-20': '6bbab2956dafdd00bcc66128d056489352c64c29a85e27734e90beab67738ceb',
  '2026-10-19': '6069509eb78be587630eb8bf3649f1a3c6d09ce1a35cba2d36d7658e4c2d634c',
};

/** The versions each earlier entry recorded, as the code produced them under its configuration when it was written. */
const RECORDED: Readonly<Record<string, { base: string; sources: Readonly<Record<string, string>> }>> = {
  '2026-10-19': {
    base: '2489d0dda25a79b3286c380379c6d2c8202e66a77fe5b4f493f558a7ce190f9c',
    sources: {
      socrata: 'fe99ec852eb7bfa3c95ce0db20cf5d2c7411b79b1e61c5ddbad3c19190a61629',
      'data-commons': 'a0d757284510792921c7889ed537e75ebbc9890a1f96c71b0fe393bc46ceb334',
      'nyc-charter': 'e381ddafc6d461ef1fdb913270aaac637d51801909613f6d7dc495fbcf6c7e61',
    },
  },
  '2026-10-21': {
    base: '2489d0dda25a79b3286c380379c6d2c8202e66a77fe5b4f493f558a7ce190f9c',
    sources: {
      socrata: 'fe99ec852eb7bfa3c95ce0db20cf5d2c7411b79b1e61c5ddbad3c19190a61629',
      'data-commons': 'a0d757284510792921c7889ed537e75ebbc9890a1f96c71b0fe393bc46ceb334',
      'nyc-charter': 'e381ddafc6d461ef1fdb913270aaac637d51801909613f6d7dc495fbcf6c7e61',
      'nyc-checkbook': 'bb350a722fbf9a740096edbb561d00182bd4c9841d3254336a61ebfadeb17ec4',
      'nyc-record': 'd1f97a2e2eb4d52cd31119f384047a96c19fa60b3a386999d13b1bb58bf36f43',
      'nys-legislation': '83b334e65e930c58f4adca15b11fe59e04e212c978fbd60d1b645693d587adf8',
    },
  },
  '2026-11-14': {
    base: '2489d0dda25a79b3286c380379c6d2c8202e66a77fe5b4f493f558a7ce190f9c',
    sources: {
      socrata: 'fe99ec852eb7bfa3c95ce0db20cf5d2c7411b79b1e61c5ddbad3c19190a61629',
      'data-commons': 'a0d757284510792921c7889ed537e75ebbc9890a1f96c71b0fe393bc46ceb334',
      'nyc-charter': 'e381ddafc6d461ef1fdb913270aaac637d51801909613f6d7dc495fbcf6c7e61',
      'nyc-checkbook': 'bb350a722fbf9a740096edbb561d00182bd4c9841d3254336a61ebfadeb17ec4',
      'nyc-record': 'ad4994622fa30487bfa46fbc0e74d6e7f9ed57a03afb9edc6a40ed529b6417ce',
      'nys-legislation': '83b334e65e930c58f4adca15b11fe59e04e212c978fbd60d1b645693d587adf8',
    },
  },
  '2026-11-19': {
    base: '2489d0dda25a79b3286c380379c6d2c8202e66a77fe5b4f493f558a7ce190f9c',
    sources: {
      socrata: 'fe99ec852eb7bfa3c95ce0db20cf5d2c7411b79b1e61c5ddbad3c19190a61629',
      'data-commons': 'a0d757284510792921c7889ed537e75ebbc9890a1f96c71b0fe393bc46ceb334',
      'nyc-charter': 'e381ddafc6d461ef1fdb913270aaac637d51801909613f6d7dc495fbcf6c7e61',
      'nyc-checkbook': 'bb350a722fbf9a740096edbb561d00182bd4c9841d3254336a61ebfadeb17ec4',
      'nyc-record': 'ad4994622fa30487bfa46fbc0e74d6e7f9ed57a03afb9edc6a40ed529b6417ce',
      'nys-legislation': '83b334e65e930c58f4adca15b11fe59e04e212c978fbd60d1b645693d587adf8',
      'ckan-server': '08ed6a84b10037053abd0664602c326ea017447fbadc4754d9898f1edb5ad5d5',
    },
  },
};

/** The 2026-11-14 entry's section, its SHA-256 at c451a735 (the base of CKAN-2-WEB P2), when it became history. */
const ENTRY_TEXT_AT_C451A735: Readonly<Record<string, string>> = {
  '2026-11-14': 'cea0fa0e3839309c251c0bdc80caa9b6a190bc726d4abc4e21f09d9946b2cec8',
};

/** The 2026-11-19 entry's section, its SHA-256 at eb65ba0 (S6 B3 before its change-log entry), when it became history. */
const ENTRY_TEXT_AT_EB65BA0: Readonly<Record<string, string>> = {
  '2026-11-19': 'c7f6f9c7c22f6402fbc110935c297e89911baaeb1520e69b52c717ebd51bcb18',
};

/** The 2026-12-24 entry's section, its SHA-256 at f088009b (before the 2026-12-29 entry), when it became history. */
const ENTRY_TEXT_AT_F088009B: Readonly<Record<string, string>> = {
  '2026-12-24': '633e4b635b174bfd6bcc1b619b865a842c3625be09f1cc4213c7f934e8eec8b3',
};

/** The 2026-12-29 entry's section, its SHA-256 at 54bf3e8f (before the 2027-01-02 entry), when it became history. */
const ENTRY_TEXT_AT_54BF3E8F: Readonly<Record<string, string>> = {
  '2026-12-29': 'ade5d960eaaa7820b501a78f1aca71d15d71d25399e85ad6c3fa30600c75b4c1',
};

for (const [at, texts] of [['f0c1eca', ENTRY_TEXT_AT_F0C1ECA], ['c451a735', ENTRY_TEXT_AT_C451A735], ['eb65ba0', ENTRY_TEXT_AT_EB65BA0], ['f088009b', ENTRY_TEXT_AT_F088009B], ['54bf3e8f', ENTRY_TEXT_AT_54BF3E8F]] as const) {
  for (const [date, sha] of Object.entries(texts)) {
    test(`the ${date} entry's text is its text at ${at}, byte for byte`, () => {
      const entry = entryOf(date);
      assert.ok(entry.startsWith(`## ${date}`), `the log has no ${date} entry`);
      assert.equal(sha256(entry), sha, `the ${date} entry was edited: an entry before the newest is history`);
    });
  }
}

for (const [date, recorded] of Object.entries(RECORDED)) {
  test(`the ${date} entry states the base version and source versions it recorded`, () => {
    const entry = entryOf(date);
    assert.ok(entry.includes(`**Base \`version\`:** \`${recorded.base}\``), `the ${date} entry's base version is not ${recorded.base}`);
    for (const [sourceId, version] of Object.entries(recorded.sources)) {
      assert.ok(entry.includes(`| \`${sourceId}\` | \`${version}\` |`), `the ${date} entry's ${sourceId} version is not ${version}`);
    }
  });
}

test('the 2026-10-20 entry states the statement\'s date it moved to', () => {
  assert.ok(entryOf('2026-10-20').includes('**`date`:** 2026-10-20'), 'the 2026-10-20 entry does not state the date 2026-10-20');
});

// --- The newest entry: recomputed -----------------------------------------------------------

/** The newest entry. */
const NEWEST = '2027-01-02';
/** The entry before it, which adds U.S. Census. */
const CENSUS = '2026-12-29';
/** S6 B3's entry, which lists the 98 rows the two after it start from. */
const B3 = '2026-12-24';

/**
 * The configuration the 2026-11-14 entry names: the 2026-10-21 entry's,
 * without City Record's switch (retired by router 0.8.0). The sign-in pair,
 * the analytics id, `VERCEL_ENV` and State legislation's key are read for
 * their presence only, so placeholders stand in, never the real key.
 */
const ENTRY_2026_11_14_ENV: Record<string, string> = {
  SOCRATA_MCP_URL: 'https://socrata-mcp.civicaitools.org',
  NYC_CHARTER_HOSTING: 'sandbox',
  NYC_CHECKBOOK_HOSTING: 'sandbox',
  NYS_LEGISLATION_HOSTING: 'sandbox',
  NYS_LEGISLATION_API_KEY: 'placeholder-key',
  VERCEL_ENV: 'production',
  GITHUB_CLIENT_ID: 'placeholder-client-id',
  GITHUB_CLIENT_SECRET: 'placeholder-client-value',
  EXECUTOR_DRIVER: 'vercel-sandbox',
  NEXT_PUBLIC_ANALYTICS_SERVICE: 'plausible',
  NEXT_PUBLIC_ANALYTICS_ID: 'placeholder-analytics-id',
};
/**
 * The configuration the 2026-11-19 entry names: the 2026-11-14 entry's, with
 * `CKAN_MCP_URL` set to an address at the CKAN server's host (H = A). The
 * statement reads the address's host only.
 */
const ENTRY_2026_11_19_ENV: Record<string, string> = { ...ENTRY_2026_11_14_ENV, CKAN_MCP_URL: 'https://ckan-mcp.civicaitools.org' };
/** The configuration the 2026-12-24 entry names: the 2026-11-19 entry's, unchanged (S6 B3 moves the inventory, not the configuration). */
const ENTRY_2026_12_24_ENV: Record<string, string> = ENTRY_2026_11_19_ENV;
/** The configuration the 2026-12-29 entry names: the 2026-12-24 entry's with U.S. Census set up. The key is read for its presence only. */
const ENTRY_2026_12_29_ENV: Record<string, string> = { ...ENTRY_2026_12_24_ENV, CENSUS_HOSTING: 'sandbox', CENSUS_API_KEY: 'placeholder-key' };
/** The configuration the newest entry names: the 2026-12-29 entry's, unchanged (#927 moves a package, not the configuration). */
const NEWEST_ENTRY_ENV: Record<string, string> = ENTRY_2026_12_29_ENV;
/**
 * What `resolveAnalytics` (`src/lib/analytics.tsx`) answers for the analytics
 * pair above. The statement reads only its `service`; the `.tsx` module is not
 * loadable under the test runner, so the resolved value is passed here, and
 * the test below shows the id does not reach the versions.
 */
const ANALYTICS = { service: 'plausible' as const, id: 'placeholder-analytics-id' };
const CLEARED = [
  'MODEL_API_BASE_URL', 'MODEL_API_KIND', 'SITE_DEPLOYMENT_GUIDE_URL', 'SITE_OPERATOR_STATES_NO_TRAINING', 'OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'OIDC_PROVIDER_NAME',
  'DATA_COMMONS_MCP_URL', 'DATA_COMMONS_API_KEY', 'BOSTON_OPENCONTEXT_MCP_URL',
  'NYC_CHARTER_HOSTING', 'NYC_CHECKBOOK_HOSTING', 'NYS_LEGISLATION_HOSTING', 'NYS_LEGISLATION_API_KEY',
  'CKAN_MCP_URL', 'CENSUS_HOSTING', 'CENSUS_API_KEY',
];

/** The statement under a configuration, with the environment put back after. */
function statementUnder(env: Record<string, string>) {
  const names = [...Object.keys(env), ...CLEARED];
  const saved = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  try {
    for (const name of CLEARED) delete process.env[name];
    Object.assign(process.env, env);
    return { statement: buildFlowsStatementFor(ANALYTICS), anotherId: buildFlowsStatementFor({ ...ANALYTICS, id: 'another-id' }) };
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

/** The statement under the newest entry's configuration. */
const newestStatement = () => statementUnder(NEWEST_ENTRY_ENV);
/** An earlier entry's statement: this code's under the entry's configuration, with NYC Checkbook's row read back to 1.6.3's. */
const atThe163Package = (env: Record<string, string>) => ({ statement: beforeCheckbook190(statementUnder(env).statement) });
/** The statement under the 2026-12-29 entry's configuration. */
const statement20261229 = () => atThe163Package(ENTRY_2026_12_29_ENV);
/** The statement under the 2026-12-24 entry's configuration. */
const statement20261224 = () => atThe163Package(ENTRY_2026_12_24_ENV);
/** The statement under the 2026-11-14 entry's configuration. */
const statement20261114 = () => atThe163Package(ENTRY_2026_11_14_ENV);
/** The statement under the 2026-11-19 entry's configuration with the inventory admitting the eight, as before S6 B3. */
function statement20261119AtTheEight() {
  admitTheEight();
  try {
    return atThe163Package(ENTRY_2026_11_19_ENV).statement;
  } finally {
    admitTheFile();
  }
}

/** The source ids a table row of an entry names (`| \`id\` | \`version\` |`), in the entry's order. */
const rowIdsOf = (entry: string) => [...entry.matchAll(/^\| `([a-z0-9-]+)` \| `[0-9a-f]{64}` \|/gm)].map((m) => m[1]);
/** The sources the 2026-12-24 entry lists that the 2026-11-19 entry did not record: the ones S6 B3 adds. */
const addedByB3 = () => rowIdsOf(entryOf(B3)).filter((id) => RECORDED['2026-11-19'].sources[id] === undefined);

/** The seven rows of the 2026-11-19 entry, in its order. */
const SEVEN = ['socrata', 'data-commons', 'nyc-charter', 'nyc-checkbook', 'nyc-record', 'nys-legislation', 'ckan-server'];

test(`the ${NEWEST} entry is the newest, and its base version, its one moved row, its date and its hash are the code's under its configuration`, () => {
  const { statement, anotherId } = newestStatement();
  assert.equal(anotherId.version, statement.version, 'the analytics id reaches the base version');
  const newest = LOG.slice(LOG.indexOf('\n## ') + 1);
  assert.ok(newest.startsWith(`## ${NEWEST}`), `the newest entry is not ${NEWEST}`);
  const entry = entryOf(NEWEST);
  assert.ok(entry.includes(`**Base \`version\`:** \`${statement.version}\``), `the ${NEWEST} entry's base version is not ${statement.version}`);
  assert.equal(statement.version, RECORDED['2026-11-19'].base, 'the base version moved');
  // The one row this entry moves; the 98 others are the two entries' before it, in their order and at their versions.
  assert.deepEqual(rowIdsOf(entry), ['nyc-checkbook'], `the ${NEWEST} entry's rows`);
  const census = entryOf(CENSUS);
  assert.deepEqual(rowIdsOf(census), ['us-census'], `the ${CENSUS} entry's rows`);
  const earlier = entryOf(B3);
  assert.equal(statement.sources.length, 99);
  assert.deepEqual(statement.sources.map((s) => s.sourceId).filter((id) => id !== 'us-census'), rowIdsOf(earlier), 'the other rows are not the 2026-12-24 entry\'s, in its order');
  for (const source of statement.sources) {
    const [date, section] = source.sourceId === 'nyc-checkbook' ? [NEWEST, entry] : source.sourceId === 'us-census' ? [CENSUS, census] : [B3, earlier];
    assert.ok(section.includes(`| \`${source.sourceId}\` | \`${source.version}\` |`), `the ${date} entry's ${source.sourceId} version is not ${source.version}`);
  }
  assert.ok(entry.includes(`**\`date\`:** ${statement.date}`), `the ${NEWEST} entry does not state the statement's date ${statement.date}`);
  assert.ok(entry.includes(`**Hash:** \`${statementHash(statement)}\``), `the ${NEWEST} entry's hash is not ${statementHash(statement)}`);
});

test(`the ${NEWEST} entry's consent effect: a reader who answered is asked again about NYC Checkbook, whatever its state, and nothing else; a cookie with no state for it stays in force`, () => {
  const { statement } = newestStatement();
  const before = statement20261229().statement;
  const cookieOver = (states: ReadonlyArray<readonly [string, SourceState]>) => ({
    v: 1 as const,
    flows: before.version,
    states: Object.fromEntries(states.map(([sourceId, state]) => [sourceId, { state, since: '2026-12-29', version: before.sources.find((s) => s.sourceId === sourceId)!.version }])),
  });
  const every = before.sources.map((s) => s.sourceId);
  const reask = { inForce: false, reask: { base: false, sources: ['nyc-checkbook'] } };
  for (const state of SOURCE_STATES) {
    assert.deepEqual(cookieConsentInForce(cookieOver(every.map((id) => [id, id === 'nyc-checkbook' ? state : 'on'])), statement), reask, `NYC Checkbook ${state}`);
  }
  assert.deepEqual(cookieConsentInForce(cookieOver(every.filter((id) => id !== 'nyc-checkbook').map((id) => [id, 'on'])), statement), { inForce: true, reask: { base: false, sources: [] } });
  // The signed-in store keeps the whole statement and compares it, not the states: the package's version is in the variant.
  assert.deepEqual(classifyFlowsChange(before, statement).changes, [
    { scope: 'source', rule: 'source-variant-changed', effect: 're-ask', sourceId: 'nyc-checkbook' },
  ]);
  const rowOf = (s: typeof statement) => s.sources.find((source) => source.sourceId === 'nyc-checkbook')!;
  assert.equal(rowOf(before).version, CHECKBOOK_VERSION_AT_1_6_3);
  assert.deepEqual(rowOf(statement).recipients, rowOf(before).recipients, 'a recipient of NYC Checkbook moved');
  const entry = entryOf(NEWEST);
  assert.ok(entry.includes('- A reader who answered before this change is asked again about NYC Checkbook,\n  whatever state they gave it, and about nothing else. A consent kept in a\n  cookie that has no state for NYC Checkbook stays in force.'), `the ${NEWEST} entry does not state the consent effect as measured`);
  assert.ok(entry.includes('- NYC Checkbook\'s recipients, what each receives and what each holder says it\n  keeps do not change'), `the ${NEWEST} entry does not say the recipients stay`);
});

// --- npstorey/civic-ai-tools#379: the 2026-12-29 entry's consent effect and hashes ----------------------

test(`the ${CENSUS} entry's consent effect: a consent given against the ${B3} entry stays in force, and U.S. Census arrives Ask first, re-asking nothing`, () => {
  const { statement } = statement20261229();
  assert.ok(entryOf(CENSUS).includes(`**Hash:** \`${statementHash(statement)}\``), `the ${CENSUS} entry's hash is not ${statementHash(statement)}`);
  const before = statement20261224().statement;
  const cookie = {
    v: 1 as const,
    flows: before.version,
    states: Object.fromEntries(before.sources.map(({ sourceId, version }) => [sourceId, { state: 'on' as const, since: '2026-12-24', version }])),
  };
  assert.deepEqual(cookieConsentInForce(cookie, statement), { inForce: true, reask: { base: false, sources: [] } });
  assert.deepEqual(classifyFlowsChange(before, statement).changes, [
    { scope: 'source', rule: 'source-added', effect: 'ask-first', sourceId: 'us-census' },
  ]);
  assert.ok(entryOf(CENSUS).includes('- Nobody is asked again: U.S. Census is new to every reader\'s consent, and\n  arrives Ask first. Where a question can stop to ask, a reader\'s first Allow\n  enables it.'), `the ${CENSUS} entry does not state the consent effect as measured`);
  assert.ok(FIRST_ALLOW_ENABLES.includes('us-census'), 'a first Allow does not enable it');
});

test(`the ${CENSUS} entry states the hash the error-output line moves with U.S. Census not set up, and no version moves by it`, () => {
  const { statement } = statement20261224();
  const before = beforeTheErrorOutputLine(statement);
  assert.notEqual(statementHash(before), statementHash(statement), 'premise: the line moves the hash');
  assert.ok(entryOf(CENSUS).includes(`the hash moves from\n  \`${statementHash(before)}\`\n  to \`${statementHash(statement)}\``), `the ${CENSUS} entry's hashes are not ${statementHash(before)} and ${statementHash(statement)}`);
  assert.deepEqual(classifyFlowsChange(before, statement).changes, [], 'the line asks a reader again');
});

// --- S6 B3: the 2026-12-24 entry's consent claims, and its two signed-bytes sentences ---------------

test(`the ${B3} entry's consent effect: a consent given against the 2026-11-19 entry stays in force, and each of the 91 arrives Ask first, re-asking nothing`, () => {
  const { statement } = statement20261224();
  const recorded = RECORDED['2026-11-19'];
  const cookie = {
    v: 1 as const,
    flows: recorded.base,
    states: Object.fromEntries(Object.entries(recorded.sources).map(([sourceId, version]) => [sourceId, { state: 'on' as const, since: '2026-11-19', version }])),
  };
  assert.deepEqual(cookieConsentInForce(cookie, statement), { inForce: true, reask: { base: false, sources: [] } });
  const before = statement20261119AtTheEight();
  assert.deepEqual(before.sources.map((s) => s.sourceId), SEVEN, 'premise: at the eight the statement has the 2026-11-19 entry\'s seven rows');
  const added = statement.sources.slice(7).map((s) => s.sourceId);
  assert.deepEqual(
    classifyFlowsChange(before, statement).changes,
    added.map((sourceId) => ({ scope: 'source', rule: 'source-added', effect: 'ask-first', sourceId })),
  );
  assert.equal(added.length, 91, `the statement adds ${added.length} rows, not 91`);
  assert.deepEqual(added.filter((id) => THE_EIGHT.includes(id)), [], 'an added row is one of the eight');
  assert.deepEqual(addedByB3(), added, `the ${B3} entry does not list the 91 added sources`);
  assert.ok(entryOf(B3).includes('Nobody is asked again: each of the 91 is new to every reader\'s\n  consent, and arrives Ask first.'), `the ${B3} entry does not state the consent effect as measured`);
});

test(`the ${B3} entry states the two signed-bytes changes, F-B2's and the seat's ruling A's, one sentence each`, () => {
  const entry = entryOf(B3);
  assert.ok(entry.includes('A trace whose pack call has no `mcp.source` now mints a `dataSources` entry\n  for the pack.'), `the ${B3} entry does not carry F-B2's sentence`);
  assert.ok(entry.includes('A record\'s `sourcesOffered` now states only the sources its run\'s tools\n  offered.'), `the ${B3} entry does not carry ruling A's sentence`);
});

// The count itself is driven in `src/app/api/source-selection-driven.test.ts` ("the two totals").
test(`the ${B3} entry says what the running answer's step row counts (W507): the run's candidates, not the file's entries`, () => {
  assert.ok(entryOf(B3).includes('- The running answer\'s step row, where a model chooses the first list, counts\n  the sources that run could choose from, not the inventory file\'s entries.'), `the ${B3} entry does not carry the step row's sentence`);
});

test('the 2026-11-14 entry\'s consent effect, as measured under its configuration: a consent given against the 2026-10-21 entry is asked again about City Record and nothing else', () => {
  const { statement } = statement20261114();
  const recorded = RECORDED['2026-10-21'];
  const cookie = {
    v: 1 as const,
    flows: recorded.base,
    states: Object.fromEntries(Object.entries(recorded.sources).map(([sourceId, version]) => [sourceId, { state: 'on' as const, since: '2026-10-21', version }])),
  };
  assert.deepEqual(cookieConsentInForce(cookie, statement), { inForce: false, reask: { base: false, sources: ['nyc-record'] } });
  assert.ok(entryOf('2026-11-14').includes('A reader who\n  answered before this change is asked again about City Record, and about\n  nothing else.'), 'the 2026-11-14 entry does not state the consent effect as measured');
});

// --- CKAN-2-WEB P2: the 2026-11-19 entry's consent claims -------------------------------------
//
// An instance that sets `CKAN_MCP_URL` for the first time asks nobody again: CKAN is new to every consent, Ask first
// (`source-added`). An instance that already set it, before P2, served the City of Boston line as CKAN's portal holder;
// the holder changes (`arrangementChanged`, `consent.ts`), so its readers are asked again about CKAN, and about
// nothing else. Each claim is the entry's, read below in its words.

/** CKAN's `version` before P2 (`c451a735`) under the 2026-11-19 entry's configuration: its holders were the server's operator and the City of Boston. */
const CKAN_VERSION_AT_C451A735 = '15dd645f0022688f15b45c6d4e8bba980436fa7b4ba70527e8d03dac6b0f7b92';

test(`the 2026-11-19 entry's consent effect: a consent given against the 2026-11-14 entry stays in force, and CKAN arrives Ask first, re-asking nothing`, () => {
  const { statement } = statement20261224();
  const recorded = RECORDED['2026-11-14'];
  const cookie = {
    v: 1 as const,
    flows: recorded.base,
    states: Object.fromEntries(Object.entries(recorded.sources).map(([sourceId, version]) => [sourceId, { state: 'on' as const, since: '2026-11-14', version }])),
  };
  assert.deepEqual(cookieConsentInForce(cookie, statement), { inForce: true, reask: { base: false, sources: [] } });
  assert.deepEqual(classifyFlowsChange(statement20261114().statement, statement).changes, [
    { scope: 'source', rule: 'source-added', effect: 'ask-first', sourceId: 'ckan-server' },
  ]);
  assert.ok(entryOf('2026-11-19').includes('On an instance that sets `CKAN_MCP_URL` for the first time, nobody is asked\n  again: CKAN is new to every reader\'s consent, and arrives Ask first.'), `the 2026-11-19 entry does not state the first-time effect as measured`);
});

test(`the 2026-11-19 entry's consent effect: a consent holding CKAN's state before this change is asked again about CKAN, and about nothing else`, () => {
  const { statement } = statement20261224();
  const recorded = RECORDED['2026-11-14'];
  const cookie = {
    v: 1 as const,
    flows: recorded.base,
    states: Object.fromEntries([
      ...Object.entries(recorded.sources).map(([sourceId, version]) => [sourceId, { state: 'on' as const, since: '2026-11-17', version }]),
      ['ckan-server', { state: 'on' as const, since: '2026-11-17', version: CKAN_VERSION_AT_C451A735 }],
    ]),
  };
  assert.deepEqual(cookieConsentInForce(cookie, statement), { inForce: false, reask: { base: false, sources: ['ckan-server'] } });
  assert.ok(entryOf('2026-11-19').includes('On an instance that set it before this change, a reader who answered\n  before it is asked again about CKAN, and about nothing else.'), `the 2026-11-19 entry does not state the re-ask as measured`);
});

// --- S2-B W8 (npstorey/civic-ai-tools#309): City Record through the Socrata server -------------
//
// Since router 0.8.0 City Record is a pack over the Socrata server: its
// requests reach `data.cityofnewyork.us` through that server, so its one
// recipient is the remote kind at the Socrata server's host with the Socrata
// roles, and no recipient is its own upstream (`source:nyc-record:<host>`).
// Under the 2026-10-21 entry's configuration less the retired switch, the base
// version is that entry's and every other source's version is too; City
// Record's moves. At f0c1eca (router 0.6.0) City Record is offered only by its
// switch, so with the switch unset the statement has no row for it.
//
// S6 B3: the statement under that configuration also has the 91 rows B3's entry adds, which the 2026-10-21 entry
// never recorded. Every source it did record keeps its version, City Record's aside, and the sources it did not
// record are exactly the ones the newest entry lists as added.

test('S2-B W8: under the 2026-10-21 configuration less the retired switch, City Record is one remote recipient at the Socrata server\'s host', () => {
  const { statement } = statement20261114();
  const record = statement.sources.find((s) => s.sourceId === 'nyc-record');
  assert.ok(record, `the statement has no nyc-record row: ${statement.sources.map((s) => s.sourceId).join(', ')}`);
  const socrata = statement.sources.find((s) => s.sourceId === 'socrata');
  assert.ok(socrata, 'premise: the statement has a socrata row');
  const host = new URL(ENTRY_2026_11_14_ENV.SOCRATA_MCP_URL).host;
  assert.equal(record!.variant.kind, 'remote', 'City Record is not the remote kind');
  assert.equal(record!.host, host, 'City Record\'s row is not at the Socrata server\'s host');
  assert.deepEqual(record!.recipients.map((r) => ({ id: r.id, role: r.role, host: r.host })), [{ id: 'source:nyc-record', role: 'source', host }], 'City Record does not have one recipient at the Socrata server\'s host');
  assert.deepEqual(record!.recipients[0].keptBy, socrata!.recipients[0].keptBy, 'City Record\'s recipient does not hold the Socrata roles');
  const everyRecipient = [...statement.recipients, ...statement.sources.flatMap((s) => s.recipients)];
  assert.deepEqual(everyRecipient.filter((r) => r.id.startsWith('source:nyc-record:')).map((r) => r.id), [], 'a recipient is City Record\'s own upstream');
  const recorded = RECORDED['2026-10-21'];
  assert.equal(statement.version, recorded.base, `the base version moved: ${statement.version}`);
  const unrecorded = statement.sources.filter((s) => recorded.sources[s.sourceId] === undefined).map((s) => s.sourceId);
  assert.deepEqual(unrecorded, addedByB3(), `the sources the 2026-10-21 entry did not record are not the ones the ${B3} entry adds`);
  for (const source of statement.sources.filter((s) => s.sourceId !== 'nyc-record' && !unrecorded.includes(s.sourceId))) {
    assert.equal(source.version, recorded.sources[source.sourceId], `${source.sourceId}'s version moved: ${source.version}`);
  }
  assert.notEqual(record!.version, recorded.sources['nyc-record'], 'City Record\'s version did not move');
});
