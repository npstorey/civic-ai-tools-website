/**
 * The privacy page's statements, computed from this instance's configuration
 * and from named code constants (#516 P7).
 *
 * WHAT THIS MODULE IS. Every sentence `/privacy` shows is built here, as a
 * `Statement` carrying its `traces`: the configuration variables it reads
 * (`env:NAME`, each one a row of `ENV_SPEC` in scripts/preflight-env.mjs) and
 * the code constants it states (`const:<module>#<export>`). The page renders
 * nothing else but headings. `src/app/(app)/privacy/privacy-page.test.ts`
 * renders the page under four configurations and fails on any text outside a
 * traced statement, on a trace naming a variable `ENV_SPEC` does not declare,
 * and on a trace naming an export its module does not have.
 *
 * WHAT IT DOES NOT SAY. Anything the app cannot read: how long the operator or
 * any service named here keeps what it receives, the operator's account
 * settings with the model service (#516 G0-7), which plan the hosting
 * account is on, and any legal position. `OPERATOR_STATES` says these are the
 * operator's to state, and the page carries no placeholder for them. The
 * operator's account settings with the model service are stated only as the
 * operator's own statement, when the operator supplies one
 * (`SITE_OPERATOR_STATES_NO_TRAINING`, #632 D3 = A), and then in those words.
 *
 * CONSENT (#632 W3; design §4.7 items 3, 7, 10, 11 and 12). The consent
 * sections are the owner's text (`src/lib/sources/copy.ts`, ruled at R6 G7
 * on 2026-10-20), the consent cookie by name, one row per configured source derived
 * from the flows statement `/api/flows` serves, and the dated change log
 * (`docs/flows-changelog.md`) linked in the instance's repository.
 *
 * THE RECIPIENTS ARE GUARDED IN BOTH DIRECTIONS. `RECIPIENT_STATEMENTS` is
 * keyed by the first cell of each row of the deploy guide's outbound-kinds
 * table (docs/deploy.md, "What the proxy carries, and what it cannot"), and
 * `ANALYTICS_RECIPIENTS` by each value of `ANALYTICS_SERVICES`, whose traffic
 * leaves from the reader's browser rather than the server and so has no row
 * in that table. `src/lib/privacy-recipients.test.ts` fails when a row or a
 * service has no statement here, and when a statement here has no row or
 * service: a new kind of outbound traffic cannot ship without a sentence on
 * this page, and a sentence cannot outlive the traffic it describes.
 *
 * A key with no configured traffic returns no statements: the page lists the
 * recipients THIS instance sends to, not every one the code could.
 *
 * HOSTS. A recipient that receives what a reader sends, or is a public
 * service the reader could look up, is named with its configured host. The
 * operator's own storage (the database, the object store, the counter store)
 * is named by kind only: its address names infrastructure, and the database
 * address carries credentials.
 */
import { getTableColumns } from 'drizzle-orm';
import { CIVIC_MANIFEST } from '@typedstandards/civic-typed-router';
import type { AnalyticsConfig, AnalyticsService } from './analytics.tsx';
import {
  buildFlowsStatementFor,
  deploymentGuideUrl,
  operatorStatesNoTraining,
  type FlowsKeptBy,
  type FlowsStatement,
  type PlatformHeldKind,
} from './flows/statement.ts';
import {
  HOSTED_SNAPSHOT_EXPIRATION_DAYS,
  SANDBOX_SNAPSHOTS_READ_DATE,
  SANDBOX_SNAPSHOTS_SENTENCE,
  VERCEL_SANDBOX_SNAPSHOTS,
} from './flows/sandbox-snapshots.ts';
import { CONSENT_COOKIE_NAME } from './sources/consent.ts';
import {
  CENSUS_NOTICE,
  CKAN_PORTAL_RECEIVES,
  COOKIE_HOLDS,
  countInWords,
  GUIDE_LINK_TEXT,
  GUIDE_SENTENCE,
  HOSTED_KEY_SENTENCES,
  INVENTORY_UNAVAILABLE_TEXT,
  KEPT_WITH_ACCOUNTS,
  KEPT_WITHOUT_ACCOUNTS,
  NO_GUIDE_SENTENCE,
  NOTIFY_WITH_ACCOUNTS,
  NOTIFY_WITHOUT_ACCOUNTS,
  NYC_RECORD_EXAMPLES_SENTENCE,
  PRIVACY_CONSENT_SECTIONS,
  PRIVACY_ENDPOINT_HEADING,
  PRIVACY_ENDPOINT_SENTENCES,
  PRIVACY_FIRST_ALLOW,
  PRIVACY_SOURCE_TABLE,
  possessive,
  selectionPrivacyWords,
  SETTINGS_ANALYTICS_HREF,
  SOCRATA_GROUP_PACKS,
  SOURCE_DESCRIPTIONS,
  WITHDRAW_WITH_ACCOUNTS,
  WITHDRAW_WITHOUT_ACCOUNTS,
} from './sources/copy.ts';
import { SELECTION_CAP, selectionRuleModels } from './mcp/selection-switch.ts';
import { getModelCatalog } from './model-resolver.ts';
import { InventoryIntegrityError } from './mcp/inventory.ts';
import type { CatalogEntry } from './model-catalog.ts';
import { FIRST_ALLOW_ENABLES } from './sources/first-allow.ts';
import { readerBlocks } from './sources/reader-groups.ts';
import { ANALYTICS_NOTICE_KEY, type AnalyticsNoticeForm } from './analytics-notice.ts';
import { instanceServesMarketing, readHostRoutingConfig } from './host-routing.ts';
import { askSignedOutInForce, hidesComparison } from './site-gate.ts';
import { generatedPackWhatLine, joinedKeptBy, keepsText, readerSourceName, sourceRowLines, sourceWhere } from './sources/source-name.ts';
import { users } from './db/schema.ts';
import { buildProviders, normalizeIssuer, OIDC_PROVIDER_ID } from './auth-providers.ts';
import { toSignInOptions } from './auth-provider-options.ts';
import { isSignInGateEnabled } from './auth-allowlist.ts';
import { RATE_LIMIT_SECRET_VARIABLE, resolveLimit, selectLimit } from './rate-limit.ts';
import { getBrandAttribution, getCodeRepoUrl } from './brand-config.ts';
import { getDirectorySource, getRoadmapSource, isSealOnly } from './site-config.ts';
import { resolveExecutorDriverName, type ExecutorDriverSetting } from './sandbox/execute.ts';
import { DEFAULT_BASE_URL, getModelApiBaseUrl } from './model-client.ts';
import { timestampAuthorityUrl, transparencyLogUrl } from './evidence/signing.ts';
import { isSigningConfigured } from './evidence/unsigned-tier.ts';
import { ORPHAN_GRACE_MS } from './evidence/blob-gc.ts';
import { buildMcpRegistry, configuredAddressForSource, readMcpEnvFromProcess, serverEntriesInForce } from './mcp/registry.ts';
import { sourceRoutingMode } from './mcp/source-routing-mode.ts';
import { COMPARISON_STORAGE_KEY, LAYOUT_STORAGE_KEY, MODE_STORAGE_KEY } from './query-presentation.ts';
import { isOutboundProxyConfigured } from './outbound-proxy.ts';
import { MAP_PROVIDER_BASE, mapSendOffered } from './output-format/map-send.ts';
import { MAP_PROVIDER_NAME, MAP_SEND_STATEMENT_ID } from './output-format/map-words.ts';

// --- The statement shape ------------------------------------------------------

/** `env:NAME` (an `ENV_SPEC` variable) or `const:<module>#<export>`. */
export type Trace = `env:${string}` | `const:${string}#${string}`;

/** A run of text, a link, or a name shown as code (a cookie, a host). */
export type Segment = string | { link: string; text: string } | { code: string };

export interface Statement {
  /** Stable, for the page's markup and the tests. */
  id: string;
  /** The sentence, or for a list the lead sentence before it. */
  parts: Segment[];
  traces: Trace[];
  /** A list under the lead, one entry per item; the page renders it as a bulleted list. */
  items?: Segment[][];
  /** Text after the list. */
  after?: Segment[];
  /**
   * A table row's cells, in the table's column order (S4 W2c, the source table): the page renders the statement as
   * one row of the table. `parts` then holds the cells' text in order, joined by a space, for readers of the text.
   */
  cells?: Segment[][];
  /**
   * The page gives the statement its `id` as an anchor, so a link elsewhere on the site can reach it (OF4: the map's
   * line under its button links to `recipient-map-provider`). Only a statement a link reaches sets it.
   */
  anchor?: true;
}

/**
 * "Each data source" as a table (S4 W2c, npstorey/civic-ai-tools#335; C5 = A, criterion B5): the heads, then one row
 * per group or source alone, each with the closed disclosure under it (`more`, its summary) that opens its sources'
 * own lines. Every statement here is also in its section's `statements`, in reading order, so a reader of the text
 * reads the table too; the page renders them as this table.
 */
export interface PrivacyTable {
  heads: Statement;
  rows: { row: Statement; more: Statement; lines: Statement[] }[];
}

export interface PrivacySection {
  id: string;
  heading: string;
  statements: Statement[];
  /** The section's table, whose statements sit in `statements` between the ones before it and the ones after. */
  table?: PrivacyTable;
}

const MODULE = 'src/lib/privacy-facts.ts';
const c = (name: string): Trace => `const:${MODULE}#${name}`;

function statement(id: string, parts: Segment[], traces: Trace[]): Statement {
  return { id, parts, traces };
}

/** A lead sentence, a bulleted list, and optionally text after it: one statement, one set of traces. */
function listStatement(id: string, lead: Segment[], items: Segment[][], traces: Trace[], after?: Segment[]): Statement {
  return { id, parts: lead, traces, items, ...(after ? { after } : {}) };
}

/** The host of a URL-shaped value; the trimmed value itself when it is not a URL. */
export function hostOf(raw: string): string {
  const value = raw.trim();
  try {
    return new URL(value).host;
  } catch {
    return value;
  }
}

/** A set value, or null for unset, empty or whitespace alone. */
function present(raw: string | undefined): string | null {
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : null;
}

// --- Fixed text, each a named constant ---------------------------------------

/** How every statement below was produced. */
export const PAGE_BASIS =
  'What this site does with what you send it. ' +
  "Every line is read from the site's own settings or its code when the page is served, or from a named page with the date it was read.";

/** Why questions are limited per day (design §4.7 item 2). */
export const LIMIT_REASON =
  'Each question is answered by an AI working with live data sources, and every answer costs money. ' +
  'That is why the number of questions per day is limited.';

/** Design §4.7 item 11. */
export const NOT_VERIFIABLE_FROM_OUTSIDE =
  "Nobody, including this site, can check a hosted service's logging from outside.";

/** Item 11's second half, shown with the repository link (item 1). */
export const RUN_IT_YOURSELF = 'That is why the code is open: you can run it yourself and see exactly what it does.';

/** What the app's own logs hold: the N13 property, held by the errors-out-of-logs guards. */
export const LOGS_STATEMENT =
  "The site's own logs record which steps ran, how long they took, how large their results were, and the kind of any error. " +
  'They do not record your question, the queries sent to data sources, or what the sources returned.';

/** The design's ops side: what the app cannot read, stated as the operator's to state (the lead of a list). */
export const OPERATOR_STATES = "This site cannot read the following, so they are the operator's to state:";

/** The items under `OPERATOR_STATES`. */
export const OPERATOR_STATES_ITEMS: readonly string[] = [
  'how long the operator and each service named on this page keep what they receive',
  "the operator's account settings with the AI provider, including whether that provider may keep or learn from what it receives",
  // R6 W3: what the hosting and sandbox platforms hold is stated above, each
  // in its holder's own words with its page (`PLATFORM_HELD_RECIPIENTS`); the
  // one fact about it the site still cannot read is the plan.
  "which plan this site's hosting account is on, which sets how long its logs are kept",
  'any legal position',
];

/**
 * What a record keeps under hash-only visibility. The publish dialog states
 * the same words beside its hash-only choice (`PublishEvidenceDialog.tsx`);
 * `src/lib/privacy-hash-only-words.test.ts` renders the real dialog and fails
 * when the two differ. The record's question forms are replaced by
 * `WITHHELD_QUESTION_TEXT` (`src/lib/notebook.ts`) in the publish handler.
 */
export const HASH_ONLY_RECORD_WORDS =
  'The analysis keeps a fingerprint of your question instead of its text. Anyone who knows or guesses the exact ' +
  'wording can confirm it matches. The answer, summary and data queries may still contain its words.';

/** The publish dialog's label for the hash-only choice (pinned by the same test). */
export const HASH_ONLY_CHOICE_LABEL = 'Hash only';

/** A record's title, in the words the publish dialog states beside the title field (pinned by the same test). */
export const RECORD_TITLE_IS_PUBLIC = 'The title is public and becomes the address of the analysis.';

/**
 * What a published record shows about its creator. The record page renders
 * the account's display name, linked to its profile address when there is
 * one (`src/app/(app)/evidence/[slug]/page.tsx`); the public list carries the
 * name (`buildRecordListItems`). The record-page creator test renders the page
 * and the page test drives the list builder; each fails when this differs.
 */
export const CREATOR_ATTRIBUTION =
  'A record you publish publicly shows your name, as your sign-in provider gives it, and a link to your profile with that provider, ' +
  'to anyone who opens it. The public list of records shows your name.';

// --- #550: a site that cannot sign, and a question page open to signed-out readers ---
//
// A site with no signing key (`isSigningConfigured`) publishes nothing, so this page says so in one line and leaves out
// the sentences about publishing, sealing and records. A sentence that appears because of a setting traces the setting;
// a sentence as it reads on a site that signs keeps the traces it had.

/** The first line of "What the site keeps" on a site that cannot sign. */
export const PUBLISHING_NOT_SET_UP = 'This site is not set up to publish answers.';

/** The store's sentence on a site that cannot sign and keeps maps: the maps are all it holds there. */
export const MAPS_IN_VERCEL_BLOB = 'The maps this site keeps for answers drawn as a map are stored with Vercel Blob, a file storage service.';
export const MAPS_IN_OPERATOR_STORE =
  'The maps this site keeps for answers drawn as a map are stored in a file store the operator runs or rents.';

/** The database's sentence on a site that cannot sign: accounts, and no records (the owner's ruling of 2026-12-31). */
export const ACCOUNTS_IN_NEON = 'Accounts are kept in a Postgres database run by a managed database service (Neon).';
export const ACCOUNTS_IN_OPERATOR_DATABASE = 'Accounts are kept in a Postgres database the operator runs or rents.';

/** After the daily limits, where a signed-out reader is offered the question form (`askSignedOutInForce`). */
export const SHARED_ADDRESS_COUNT = 'People who share a network address share one count.';

/** What a sentence that appears because the site cannot sign traces: every setting `isSigningConfigured` reads. */
const CANNOT_SIGN_TRACES: Trace[] = [
  'env:PUBLISHER_SIGNING_KEY',
  'env:PUBLISHER_KEY_ID',
  'env:PUBLISHER_SIGNER_IDENTIFIER',
  'env:PUBLISHER_SIGNER_DISPLAY_NAME',
  'const:src/lib/evidence/unsigned-tier.ts#isSigningConfigured',
];

const ASK_SIGNED_OUT_TRACES: Trace[] = [
  'env:SITE_ASK_SIGNED_OUT',
  'env:SITE_GATE_USERNAME',
  'env:SITE_GATE_PASSWORD',
  'const:src/lib/site-gate.ts#askSignedOutInForce',
];

/**
 * Whether the page describes the site as one whose question page needs a sign-in: it cannot sign, offers a sign-in, has
 * no home page, and does not offer the question form signed out.
 */
function questionPageNeedsSignIn(signInOffered: boolean): boolean {
  return signInOffered && !isSigningConfigured() && !instanceServesMarketing(process.env) && !askSignedOutInForce(process.env);
}

const NEEDS_SIGN_IN_TRACES: Trace[] = [
  ...CANNOT_SIGN_TRACES,
  'env:APP_ONLY',
  'env:MARKETING_HOST',
  'env:SERVE_MARKETING',
  'const:src/lib/host-routing.ts#instanceServesMarketing',
  ...ASK_SIGNED_OUT_TRACES,
];

/** The lead of the list of what else the site keeps for a signed-in account. */
export const ALSO_KEPT = 'The site also keeps:';

/** The one item below that a site which cannot sign keeps nothing of. */
export const ATTESTATION_TEXT_KEPT = 'the text you write when you withdraw or reinstate a record, or add a review to one';

/**
 * Each item is a column the page test pins: `deviceCodes.clientName`;
 * `apiTokens.name`, `.scope` and `.lastUsedAt`; and the text an attestation
 * carries (`attestationNodes.payload`, a withdrawal or reinstatement reason;
 * an expert review's body, in its stored package).
 */
export const ALSO_KEPT_ITEMS: readonly string[] = [
  'the name a program gives itself when you approve it to sign in for you from another device, such as a command-line tool',
  'the name you give each API token (a key a program uses to publish for you), with what it is allowed to do and when it was last used',
  ATTESTATION_TEXT_KEPT,
  // R6 W3: the consent row (`source_consents`, `drizzle/0017_source_consents.sql`). S4 W2c (npstorey/civic-ai-tools#335):
  // S119[1] and S119[2], the one item split in two, in the ruled pairs' words. GR1-B part 2 (KEPT-FLAG = A): S119[1]
  // names the set-on-its-own flag the stored entry carries. Not part of the flows statement, so no reader is asked again.
  'your consent to send questions onward: each source\'s state (enabled, disabled or not answered yet), whether you set it on its own, and the flows statement it refers to',
  'the dates you gave that consent and last changed it',
];

/**
 * Where an attestation's text goes. A withdrawal or reinstatement reason is in
 * the signed node `buildAttestationNode` builds, which the commitment route
 * carries in the record's public proof; a review's body is in the signed
 * package `buildExpertAttestationPayload` builds, served by the record's
 * attestation package route. The page test drives both builders.
 */
export const ATTESTATION_TEXT_IS_SERVED =
  'That text becomes part of a signed attestation (a signed statement about the record) that this site serves publicly: ' +
  "a withdrawal or reinstatement reason with the record's public proof, which anyone can look up, and a review with the record.";

/**
 * What stays public about a sealed record, by design (ADR-0010 §4 to §6): the
 * commitment route answers an unauthenticated request, by the record's
 * address or its fingerprint, with the fingerprint (`buildCommitmentView`
 * passes `packageHash` through on the redacted view). The sealed-record test
 * drives the route and fails when the fingerprint is absent.
 */
export const SEALED_FINGERPRINT_LOOKUP = 'though anyone who has its address can still look up its fingerprint';

const SEALED_FINGERPRINT_TRACES: Trace[] = [
  c('SEALED_FINGERPRINT_LOOKUP'),
  'const:src/app/api/evidence/[slug]/commitment/route.ts#GET',
  'const:src/lib/evidence/commitment.ts#buildCommitmentView',
];

/** A transparency log's defining property. */
export const TRANSPARENCY_LOG_PERMANENCE =
  'A transparency log is public and append-only: anyone can look an entry up, and entries are not removed.';

// --- Constants the code holds elsewhere, stated here and pinned by tests ------

/**
 * The daily limits when nothing overrides them. `rate-limit.ts` holds them as
 * unexported literals (`resolveLimit(..., 10)`, `resolveLimit(..., 25)`);
 * `privacy-page.test.ts` drives the real limiter and fails when these differ.
 */
export const DEFAULT_ANONYMOUS_LIMIT = 10;
export const DEFAULT_AUTHENTICATED_LIMIT = 25;

/**
 * The drivers the app selects when nothing is set (`src/lib/db/index.ts`,
 * `src/lib/storage/index.ts`: `env.X || '<default>'`). Pinned to
 * `DRIVER_SEAMS` in scripts/preflight-env.mjs by the page test.
 */
export const DEFAULT_DB_DRIVER = 'neon-http';
export const DEFAULT_BLOB_DRIVER = 'vercel-blob';

/**
 * The sign-in library's cookies. `src` sets no `cookies` option, so they are
 * next-auth's defaults (4.24.15, `core/lib/cookie.js`, `defaultCookies`);
 * the page test reads that function and fails when these differ. Over https
 * each name gains the `__Secure-` prefix, and the request-check cookie
 * `__Host-` instead.
 */
export const SIGN_IN_COOKIES: readonly { name: string; purpose: string }[] = [
  { name: 'next-auth.session-token', purpose: 'keeps you signed in' },
  { name: 'next-auth.callback-url', purpose: 'remembers where to return after signing in' },
  { name: 'next-auth.csrf-token', purpose: 'checks that a sign-in request came from this site' },
  { name: 'next-auth.pkce.code_verifier', purpose: 'checks that a sign-in reply is the one this site asked for' },
  { name: 'next-auth.state', purpose: 'checks that a sign-in reply is the one this site asked for' },
  { name: 'next-auth.nonce', purpose: 'checks that a sign-in reply is the one this site asked for' },
];

/** The one cookie whose secure name takes `__Host-` rather than `__Secure-` (pinned by the page test). */
export const HOST_PREFIXED_COOKIE = 'next-auth.csrf-token';

/**
 * Each column of the account table, in reader language. Keyed by the
 * Drizzle column key; the page test fails when a column of `users` has no
 * entry here, or an entry here names no column.
 */
export const ACCOUNT_COLUMNS: Readonly<Record<string, string>> = {
  id: 'an internal account number',
  githubId: 'the account key your sign-in provider gives this site',
  displayName: 'the name that provider gives',
  githubProfileUrl: 'a link to your profile with that provider (for a single sign-on provider, its address)',
  createdAt: 'when the account was first created',
};

/**
 * The words that state each column of the usage table (src/lib/db/schema.ts;
 * R6 W5, #632 ruling B = A), keyed by the schema's column keys. This module
 * does not name the table: it is written by one module and read by none
 * (`src/lib/usage/one-writer.test.ts`).
 * `src/lib/usage/usage-privacy-statement.test.ts` requires these keys to equal
 * the table's columns in both directions and every phrase to render, so a
 * column added with no words fails there. The `environment` column's phrase
 * renders only on the hosting platform: off it every row reads `local`.
 */
export const USAGE_COUNT_COLUMNS: Readonly<Record<string, string>> = {
  count: 'a number of questions',
  day: 'on one day',
  surface: 'which part of the site took the question',
  model: 'which AI model answered',
  signedIn: 'whether you were signed in',
  sourcesOffered: 'which data sources were offered',
  sourcesUsed: 'which were used',
  outcome: 'whether an answer came back',
  environment: 'marked as test counts',
};

/** A vendor page this page quotes from: its address, the date it was read (UTC), and the sentence read there. */
export interface VendorRead {
  url: string;
  read: string;
  sentence: string;
}

export interface AnalyticsRecipient {
  name: string;
  /**
   * The notice's form for this service (S4 W2d, NA-2 B), stated here once. `asks`: its tag renders only after the reader
   * allows it (criterion N6); every service takes it since S4 W4 (K1 = B), whether or not it sets a cookie. `tells`: its
   * tag loads until the reader turns analytics off; kept, and taken by no service.
   */
  notice: AnalyticsNoticeForm;
  /** The host `AnalyticsTags` loads the tag from. */
  host: string;
  /** Who the record title reaches, in the reader's words. */
  reaches: string;
  /** What the service says about itself, as page text: the vendor's facts, with their page and read date. */
  says: Segment[];
  /** What the service says it keeps of a page address, search terms included, with its page and read date. */
  addressKept: Segment[];
  /** How a reader can object. */
  objection: Segment[];
  /** What is not sent when the browser does not load the script. */
  notSentTo: string;
  /** The pages the two runs above rest on, each with the sentence read there. */
  reads: readonly VendorRead[];
}

/** The date the vendor pages below were read, UTC. */
export const VENDOR_READ_DATE = '2026-10-18';

/**
 * Analytics: what each service's tag loads, and from where, and what the
 * service says about itself. The host is the one `AnalyticsTags` in
 * `src/lib/analytics.tsx` writes into the tag's `src`; the page test renders
 * the real tags and fails when they differ. No other module in this
 * repository loads anything from these hosts, so a browser that does not load
 * the script sends nothing to them. The vendor's own statements are labelled
 * as the vendor's, with the page and the date read.
 */
export const ANALYTICS_RECIPIENTS: Readonly<Record<AnalyticsService, AnalyticsRecipient>> = {
  'google-analytics': {
    name: 'Google Analytics',
    // It sets a cookie in the reader's browser (its `says`, below), so the notice asks (NA-2 B, as A).
    notice: 'asks',
    host: 'www.googletagmanager.com',
    reaches: 'Google',
    says: [
      'Google says it receives the page address and your network address. ' +
        'It also says it sets a cookie in your browser to tell visitors apart (its ',
      { link: 'https://policies.google.com/technologies/partner-sites', text: 'partner-sites' },
      ' and ',
      { link: 'https://support.google.com/analytics/answer/11397207', text: 'cookie' },
      ` pages, read ${VENDOR_READ_DATE}).`,
    ],
    addressKept: [
      "Google says the page address its tag sends by default is the page's full address, leaving out only any part after ",
      { code: '#' },
      ', so it includes those words (its ',
      { link: 'https://developers.google.com/analytics/devguides/collection/ga4/views?client_type=gtag', text: 'page views' },
      ` guide, read ${VENDOR_READ_DATE}).`,
    ],
    objection: [
      "To object, install Google's opt-out add-on from ",
      { link: 'https://tools.google.com/dlpage/gaoptout', text: 'tools.google.com/dlpage/gaoptout' },
      ', or use an ad blocker or other content blocker that blocks www.googletagmanager.com.',
    ],
    notSentTo: 'Google Analytics',
    reads: [
      {
        url: 'https://policies.google.com/technologies/partner-sites',
        read: VENDOR_READ_DATE,
        sentence: 'This includes the URL of the page you’re visiting and your IP address.',
      },
      {
        url: 'https://policies.google.com/technologies/partner-sites',
        read: VENDOR_READ_DATE,
        sentence: 'We may also set cookies on your browser or read cookies that are already there.',
      },
      {
        url: 'https://support.google.com/analytics/answer/11397207',
        read: VENDOR_READ_DATE,
        sentence: 'The GA4 JavaScript tags use first-party cookies to distinguish unique users as well as unique sessions from a single user.',
      },
      {
        url: 'https://policies.google.com/technologies/partner-sites',
        read: VENDOR_READ_DATE,
        sentence: 'If you don’t want Analytics to be used in your browser, you can install the Google Analytics browser add-on.',
      },
      {
        url: 'https://support.google.com/analytics/answer/181881',
        read: VENDOR_READ_DATE,
        sentence:
          'The add-on prevents the Google Analytics JavaScript (gtag.js, analytics.js) that run on websites from sharing information about your visit activity with Google Analytics.',
      },
      {
        // The `page_location` row of the page's table: default `location.href`.
        url: 'https://developers.google.com/analytics/devguides/collection/ga4/views?client_type=gtag',
        read: VENDOR_READ_DATE,
        sentence: 'The URL of the page.',
      },
      {
        url: 'https://developers.google.com/analytics/devguides/collection/ga4/views?client_type=gtag',
        read: VENDOR_READ_DATE,
        sentence: 'The default value excludes the fragment portion of the URL.',
      },
    ],
  },
  plausible: {
    name: 'Plausible',
    // It says it sets no cookie (its `says`, below). The notice asks on it too (S4 W4, K1 = B; it told, with a one-click
    // off, under NA-2 B): nothing reaches Plausible before Allow.
    notice: 'asks',
    host: 'plausible.io',
    reaches: 'Plausible',
    says: [
      'Plausible says it sets no cookies and stores no raw network address (its ',
      { link: 'https://plausible.io/data-policy', text: 'data policy' },
      `, read ${VENDOR_READ_DATE}).`,
    ],
    addressKept: [
      'Plausible says that of a page address it keeps the site name and the path, and discards the query part, which holds those words, ' +
        'except the parts it uses to tell where a visit came from, such as a campaign or a referring site (its ',
      { link: 'https://plausible.io/data-policy', text: 'data policy' },
      ' and ',
      { link: 'https://plausible.io/docs/custom-query-params', text: 'query parameters' },
      ` pages, read ${VENDOR_READ_DATE}).`,
    ],
    objection: [
      'To object, use an ad blocker or other content blocker that blocks plausible.io, or set the browser flag Plausible describes at ',
      { link: 'https://plausible.io/docs/excluding-localstorage', text: 'plausible.io/docs/excluding-localstorage' },
      '.',
    ],
    notSentTo: 'plausible.io',
    reads: [
      { url: 'https://plausible.io/data-policy', read: VENDOR_READ_DATE, sentence: 'We do not use cookies, browser cache or local storage.' },
      { url: 'https://plausible.io/data-policy', read: VENDOR_READ_DATE, sentence: 'Raw IP addresses and User-Agent data are never stored.' },
      {
        url: 'https://plausible.io/docs/excluding-localstorage',
        read: VENDOR_READ_DATE,
        sentence: 'To prevent counting your visits, you can set a special localStorage flag in the browser.',
      },
      { url: 'https://plausible.io/data-policy', read: VENDOR_READ_DATE, sentence: 'For page URLs, we store the hostname and path.' },
      {
        url: 'https://plausible.io/data-policy',
        read: VENDOR_READ_DATE,
        sentence: 'Query parameters are discarded except for supported campaign and referral parameters.',
      },
      {
        url: 'https://plausible.io/docs/custom-query-params',
        read: VENDOR_READ_DATE,
        sentence: 'Other than the source attribution query parameters listed above, Plausible strips all other query parameters for privacy purposes.',
      },
    ],
  },
};

// --- Configuration, read through the app's own resolvers ---------------------

interface Context {
  mcp: ReturnType<typeof readMcpEnvFromProcess>;
  executor: ExecutorDriverSetting | 'unrecognized';
  signing: boolean;
}

function readContext(): Context {
  let executor: Context['executor'];
  try {
    executor = resolveExecutorDriverName();
  } catch {
    executor = 'unrecognized';
  }
  return { mcp: readMcpEnvFromProcess(), executor, signing: isSigningConfigured() };
}

/** The daily limits as the limiter selects them for this instance. */
function dailyLimits(): { anonymous: number; signedIn: number; gated: boolean } {
  const anonymous = resolveLimit(process.env.ANONYMOUS_RATE_LIMIT, DEFAULT_ANONYMOUS_LIMIT);
  const authenticated = resolveLimit(process.env.AUTHENTICATED_RATE_LIMIT, DEFAULT_AUTHENTICATED_LIMIT);
  const appTier = resolveLimit(process.env.APP_TIER_RATE_LIMIT, authenticated);
  const gated = isSignInGateEnabled();
  return {
    anonymous,
    signedIn: selectLimit({ isAuthenticated: true, gated, anonymous, authenticated, appTier }),
    gated,
  };
}

const SIGN_IN_TRACES: Trace[] = [
  'env:GITHUB_CLIENT_ID',
  'env:GITHUB_CLIENT_SECRET',
  'env:OIDC_ISSUER',
  'env:OIDC_CLIENT_ID',
  'env:OIDC_CLIENT_SECRET',
  'env:OIDC_PROVIDER_NAME',
];

const MCP_TRACES: Trace[] = [
  'env:SOCRATA_MCP_URL',
  'env:DATA_COMMONS_MCP_URL',
  'env:BOSTON_OPENCONTEXT_MCP_URL',
  'const:@typedstandards/civic-typed-router#CIVIC_MANIFEST',
];

/**
 * A source's manifest entry among the ones in force (`serverEntriesInForce`): the code list's, or, for a source only the
 * inventory file names (U.S. Census, npstorey/civic-ai-tools#379), the file's.
 */
function entryInForce(sourceId: string) {
  return serverEntriesInForce().find((entry) => entry.sourceId === sourceId);
}

/** Where a hosted source's facts are read from: the list that names it. */
function manifestTrace(sourceId: string): Trace {
  return CIVIC_MANIFEST.some((entry) => entry.sourceId === sourceId)
    ? 'const:@typedstandards/civic-typed-router#CIVIC_MANIFEST'
    : 'const:src/lib/mcp/registry.ts#serverEntriesInForce';
}

/** The hosting switches a source's entry names: its own, or none for a source that is not hosted. */
function switchTraces(sourceId: string): Trace[] {
  const entry = entryInForce(sourceId);
  return entry?.hostings.some((variant) => variant.kind === 'npm-package') ? [`env:${entry.configuration.addressVariable}`] : [];
}

/**
 * Where a hosted source's key travels (R8 W3): the source's own sentence where it has one (`HOSTED_KEY_SENTENCES`), else
 * the one its variant's `keyIn` gives. No sentence for a source that takes no key.
 */
function keySentence(sourceId: string, outbound: readonly string[]): string[] {
  const keyIn = entryInForce(sourceId)?.hostings.find((variant) => variant.kind === 'npm-package')?.keyIn;
  if (!keyIn) return [];
  if (Object.hasOwn(HOSTED_KEY_SENTENCES, sourceId)) return [`${HOSTED_KEY_SENTENCES[sourceId]} `];
  return [`This site gives it an access key, which its software sends ${keyIn === 'query' ? 'in the web address' : 'in a header'} of every request it makes to ${outbound.join(' and ')}. `];
}

function list(items: string[]): string {
  if (items.length <= 1) return items.join('');
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

const NOTEBOOK_SENT_TRACES: Trace[] = [
  c('NOTEBOOK_CARRIES_QUESTION'),
  'const:src/lib/notebook-author/synthesize.ts#synthesizeNotebook',
  'const:src/lib/notebook-author/prompt.ts#buildCell0Source',
];

function notebookTraces(): Trace[] {
  return ['env:EXECUTOR_DRIVER', 'const:src/lib/sandbox/execute.ts#resolveExecutorDriverName'];
}

/** What a notebook run is, for the executor statements. */
export const NOTEBOOK_PURPOSE =
  'In notebook mode, the AI writes a notebook (a short program) to answer your question, and the site runs it. ' +
  'The notebook requests its data from the public data portals it names.';

/**
 * What the notebook sent to run carries. It is built when the question is
 * answered (`synthesizeNotebook`, called by `src/app/api/query-notebook/route.ts`),
 * and its first cell states the question (`buildCell0Source`). The visibility a
 * reader chooses is chosen later, at publish, so it does not change this. The
 * page test drives the synthesizer and fails when the question is absent.
 */
export const NOTEBOOK_CARRIES_QUESTION = "The notebook sent to run includes your question's text.";

/**
 * The page addresses that carry what a reader types, in the part after `?`.
 * The page test reads every query parameter the pages read, and fails when one
 * is neither here nor in its list of parameters that carry only a choice from
 * the page's own controls; and when an entry here is read by no page.
 */
export const READER_INPUT_ADDRESSES: readonly { path: string; param: string; what: string }[] = [
  { path: '/directory', param: 'q', what: 'a search on the directory page' },
  { path: '/auth/device', param: 'user_code', what: 'the code you enter to approve a sign-in from another device' },
];

/**
 * What the egress proxy does not carry, keyed by the row of docs/deploy.md's
 * outbound-kinds table it belongs to. The recipients guard fails when a row's
 * last column ("Honours the proxy variables") does not begin with "yes" and
 * the row has no entry here, and when an entry names no row. Two "yes" rows
 * have an entry as well: the managed-sandbox rows, whose API calls go through
 * the proxy while the code running inside the sandbox reaches the network
 * from the provider's side (the guide's prose under that table says so, and
 * `src/lib/mcp/hosting/bridge-source.ts` passes no proxy variable in). A row's
 * exception is stated only when that row's traffic is configured here (its
 * `RECIPIENT_STATEMENTS` entry returns a statement).
 */
export const PROXY_EXCEPTIONS: Readonly<Record<string, string>> = {
  'Database, `DB_DRIVER=node-postgres`': 'the connection to the database, which is not a web request',
  'Notebook execution, `EXECUTOR_DRIVER=vercel-sandbox`':
    "the notebook's own requests for data, which leave from the Vercel Sandbox it runs in",
  "Hosted source (`<SOURCE>_HOSTING=sandbox`): its sandbox's lifecycle":
    "a hosted data source's own requests for its data, which leave from the Vercel Sandbox it runs in",
  'Notebook execution, `EXECUTOR_DRIVER=container`':
    "the site's instructions to run each notebook, which stay on the operator's server (the notebook's own requests for data do go through the proxy)",
  'Notebook execution, `EXECUTOR_DRIVER=lambda`':
    "the notebook's own requests for data, which go through whatever proxy is set on the AWS Lambda function, which this site cannot read",
};

/** The exception every proxied instance has: the operator's `NO_PROXY` list and the loopback addresses. */
export const PROXY_ALWAYS_EXEMPT = 'requests to addresses the operator has exempted from the proxy, and to this server itself';

/** The lead of the proxy statement. */
export const PROXY_STATEMENT =
  'The operator has set this site to send its requests to other services through a proxy: a server the operator chooses, which passes each request on. ' +
  'So everything this section says the site sends, it sends through that proxy, except:';

/** After the proxy statement's list, when analytics is configured. */
export const PROXY_NOT_ANALYTICS = 'Analytics is loaded by your browser, not by this site, so it does not go through this proxy.';

// --- OF4 (website #810): the button that opens a drawn map on the map provider's site ---
//
// Stated only when this instance offers the button (`mapSendOffered`: the output-format setting on and a site origin
// set), so with it off the page is what it was. Every sentence here is G0b's ruled text (the owner's OA-1703), byte for
// byte: S8a, S8b, S9 and S10 of the ruled words.

/** What the button's send traces: the setting, the origin it names the site by, and the send itself. */
const MAP_SEND_TRACES: Trace[] = [
  'env:SITE_OUTPUT_FORMAT',
  'env:PUBLISHER_SITE_ORIGIN',
  'const:src/lib/output-format/map-send.ts#sendMapToProvider',
  'const:src/lib/output-format/map-send.ts#MAP_PROVIDER_BASE',
  'const:src/lib/output-format/map-words.ts#MAP_PROVIDER_NAME',
];

/**
 * S10, "Who receives what": what a click sends, how long the map lasts there (card 6 = A, S2's two sentences), who can
 * see it meanwhile (OA-1704 and OA-1709, S2's fourth sentence word for word), who receives it (card 5 = A, the host shown as code as its neighbours show theirs), who sees the reader once the map opens,
 * and why the provider is not among the recipients a reader is asked about (card 7 = A). The text before the host, and
 * the text after it; the statement is `[MAP_SEND_RECIPIENT_LEAD, { code: hostOf(MAP_PROVIDER_BASE) }, MAP_SEND_RECIPIENT_REST]`.
 */
export const MAP_SEND_RECIPIENT_LEAD =
  `If you choose to open a map on ${MAP_PROVIDER_NAME}, this site's server sends ${MAP_PROVIDER_NAME} that map. ` +
  `It sends the map's points, each point's label and its title, never your question. ` +
  `The map there is temporary unless you save it to an account on ${MAP_PROVIDER_NAME}. ` +
  `${MAP_PROVIDER_NAME} sets how long it lasts. ` +
  `Anyone with the ${MAP_PROVIDER_NAME} link can see the map until it expires. ` +
  `${MAP_PROVIDER_NAME}, a map service at `;
export const MAP_SEND_RECIPIENT_REST =
  ', receives it from this site, not from you. ' +
  `When the map opens in your browser, ${MAP_PROVIDER_NAME} sees your IP address and browser, as any website you visit does. ` +
  'So do its network provider and its map-tile host. ' +
  `${MAP_PROVIDER_NAME} is not among the recipients you are asked about, because it never receives your question or words from it.`;

/**
 * S8a and S8b's first two sentences, "What the site keeps": the kept map. Its lifetime follows, true per instance: every
 * kept map is removed by the orphan sweep whether or not the answer is published, since a record carries its own copy
 * and never references the kept one (Part 1's store section).
 */
export const MAP_KEPT = `For an answer drawn as a map, this site keeps the map so it can be opened on ${MAP_PROVIDER_NAME}. The map holds its points, labels and title, and nothing about you.`;

/** S8a's last two sentences: an instance whose daily cleanup runs (`CRON_SECRET` set), at `hours` old. */
export function mapKeptCleaned(hours: number): string {
  return `A daily cleanup deletes it once it is ${hours} hours old, whether or not you publish the answer. A published analysis carries its own copy of the map.`;
}

/** #550: the same on a site that cannot sign, where no answer is published. */
export function mapKeptCleanedUnpublished(hours: number): string {
  return `A daily cleanup deletes it once it is ${hours} hours old.`;
}

/** S8b's last sentence: an instance with no cleanup. */
export const MAP_KEPT_NO_CLEANUP = 'This site has no cleanup set up, so it keeps every one.';

/** S9: the store's statements gain this sentence when the button is offered. */
export const MAP_KEPT_IN_STORE = 'So are the maps this site keeps for answers drawn as a map.';

/** A store's statement, with `MAP_KEPT_IN_STORE` after it when the button is offered, and as it was otherwise. */
function withKeptMaps(sentence: string): Segment[] {
  return [mapSendOffered() ? `${sentence} ${MAP_KEPT_IN_STORE}` : sentence];
}

/** The traces `withKeptMaps` adds, when it adds its sentence. */
function keptMapsTraces(): Trace[] {
  return mapSendOffered() ? [c('MAP_KEPT_IN_STORE'), ...MAP_SEND_TRACES] : [];
}

/** #550: a store's statements on a site that cannot sign: its maps' sentence where it keeps maps, and nothing otherwise. */
function mapsAloneInStore(id: string, name: 'MAPS_IN_VERCEL_BLOB' | 'MAPS_IN_OPERATOR_STORE', storeTraces: Trace[]): Statement[] {
  if (!mapSendOffered()) return [];
  const sentence = name === 'MAPS_IN_VERCEL_BLOB' ? MAPS_IN_VERCEL_BLOB : MAPS_IN_OPERATOR_STORE;
  return [statement(id, [sentence], [...storeTraces, c(name), ...MAP_SEND_TRACES, ...CANNOT_SIGN_TRACES])];
}

// --- The recipients: one key per outbound-kinds row ---------------------------

/**
 * The company behind the built-in model endpoint (`DEFAULT_BASE_URL`), named beside its host (S6 B2, contract r1 §3.7).
 * The research check read these words, and what it changed is in them. A configured endpoint's company is not known to
 * the site, so its statement names the host alone.
 */
export const DEFAULT_MODEL_PROVIDER_NAME = 'OpenRouter';

/** The model statement's opening words: the company where the site knows it, then the host follows. */
function modelRecipientWords(): { words: string; traces: Trace[] } {
  return getModelApiBaseUrl() === DEFAULT_BASE_URL
    ? { words: `Your question, and the data the sources return for it, are sent to the AI provider ${DEFAULT_MODEL_PROVIDER_NAME}, at `, traces: [c('DEFAULT_MODEL_PROVIDER_NAME')] }
    : { words: 'Your question, and the data the sources return for it, are sent to the AI provider at ', traces: [] };
}

/**
 * The first step's sentence (S6 B2, W509), after the AI provider's: only where the site routes in-loop (`inLoop`, read in
 * the model endpoint's entry), the one mode whose runs a first step can narrow, and only where the per-model switch is
 * on for a model this site offers. A catalog this server cannot read offers no model, so it states no step.
 */
function selectionStatements(inLoop: boolean): Statement[] {
  if (!inLoop) return [];
  let catalog: readonly CatalogEntry[];
  try {
    catalog = getModelCatalog();
  } catch {
    return [];
  }
  const words = selectionPrivacyWords(selectionRuleModels(catalog), SELECTION_CAP);
  if (words === null) return [];
  return [
    statement('recipient-model-selection', [words], [
      'env:SOURCE_ROUTING',
      'env:MODEL_CATALOG',
      'const:src/lib/mcp/selection-switch.ts#SELECTOR_BY_MODEL',
      'const:src/lib/mcp/selection-switch.ts#SELECTION_CAP',
    ]),
  ];
}

/**
 * One entry per row of docs/deploy.md's outbound-kinds table, keyed by the
 * row's first cell exactly. Each returns the statements for this instance,
 * or none when the instance sends nothing of that kind.
 */
export const RECIPIENT_STATEMENTS: Readonly<Record<string, (ctx: Context) => Statement[]>> = {
  'Model endpoint': () => {
    const { words, traces } = modelRecipientWords();
    return [
      statement(
        'recipient-model',
        [words, { code: hostOf(getModelApiBaseUrl()) }, '.'],
        ['env:MODEL_API_BASE_URL', 'const:src/lib/model-client.ts#DEFAULT_BASE_URL', ...traces],
      ),
      ...selectionStatements(sourceRoutingMode() === 'in-loop'),
    ];
  },

  'MCP servers': ({ mcp }) =>
    Object.keys(buildMcpRegistry(mcp).servers).flatMap((sourceId) => {
      const entry = entryInForce(sourceId);
      const address = configuredAddressForSource(mcp, sourceId);
      if (!entry || address === undefined) return [];
      return [
        statement(
          `recipient-source-${sourceId}`,
          [
            `The data source ${readerSourceName(entry)}, at `,
            { code: hostOf(address) },
            ', receives the searches and queries the AI writes to answer your question. These can include words from your question. ',
            `How current its data is: ${entry.freshness}`,
          ],
          MCP_TRACES,
        ),
      ];
    }),

  'Object store, `BLOB_DRIVER=vercel-blob`': ({ signing }) => {
    if ((process.env.BLOB_DRIVER || DEFAULT_BLOB_DRIVER) !== 'vercel-blob') return [];
    if (!signing) return mapsAloneInStore('recipient-blob-vercel', 'MAPS_IN_VERCEL_BLOB', ['env:BLOB_DRIVER', c('DEFAULT_BLOB_DRIVER')]);
    return [
      statement(
        'recipient-blob-vercel',
        withKeptMaps('Published records, and the parts of a record uploaded while it is being prepared, are stored with Vercel Blob, a file storage service.'),
        ['env:BLOB_DRIVER', c('DEFAULT_BLOB_DRIVER'), ...keptMapsTraces()],
      ),
    ];
  },

  'Object store, `BLOB_DRIVER=s3`': ({ signing }) => {
    if (process.env.BLOB_DRIVER !== 's3') return [];
    if (!signing) return mapsAloneInStore('recipient-blob-s3', 'MAPS_IN_OPERATOR_STORE', ['env:BLOB_DRIVER']);
    return [
      statement(
        'recipient-blob-s3',
        withKeptMaps('Published records, and the parts of a record uploaded while it is being prepared, are stored in a file store the operator runs or rents.'),
        ['env:BLOB_DRIVER', ...keptMapsTraces()],
      ),
    ];
  },

  // OF4 (website #810): the map provider, on a reader's click only.
  'Map provider, on a click (`/api/map-send`)': () =>
    // Its id is its anchor: the line under the map's button links here (`MAP_SEND_PRIVACY_HREF`).
    mapSendOffered()
      ? [
          {
            ...statement(
              MAP_SEND_STATEMENT_ID,
              [MAP_SEND_RECIPIENT_LEAD, { code: hostOf(MAP_PROVIDER_BASE) }, MAP_SEND_RECIPIENT_REST],
              [c('MAP_SEND_RECIPIENT_LEAD'), c('MAP_SEND_RECIPIENT_REST'), ...MAP_SEND_TRACES],
            ),
            anchor: true,
          },
        ]
      : [],

  'Signing services': ({ signing }) =>
    signing
      ? [
          statement(
            'recipient-timestamp',
            [
              'When a record is published, a fingerprint of it (a hash, not its contents) is sent to the timestamp service at ',
              { code: hostOf(timestampAuthorityUrl()) },
              '. That service returns proof of when the record existed.',
            ],
            ['env:TIMESTAMP_AUTHORITY_URL', 'const:src/lib/evidence/signing.ts#DEFAULT_TIMESTAMP_AUTHORITY_URL'],
          ),
          statement(
            'recipient-transparency-log',
            [
              "The fingerprint and this site's signature over it are also entered in the transparency log at ",
              { code: hostOf(transparencyLogUrl()) },
              `. ${TRANSPARENCY_LOG_PERMANENCE}`,
            ],
            [
              'env:TRANSPARENCY_LOG_URL',
              'env:PUBLISHER_SIGNING_KEY',
              'env:PUBLISHER_KEY_ID',
              'const:src/lib/evidence/signing.ts#DEFAULT_TRANSPARENCY_LOG_URL',
              c('TRANSPARENCY_LOG_PERMANENCE'),
            ],
          ),
        ]
      : [],

  "Verification's read of a blob-referenced field": () => [
    statement(
      'recipient-verification-read',
      ["When a record is checked, the site reads the record's stored parts back from where they are stored. Nothing you send goes with that read."],
      ['env:BLOB_DRIVER'],
    ),
  ],

  'Directory and roadmap content sources': ({ signing }) => {
    // #550: a site with no home page serves neither page, and one that cannot sign leaves the sentence out.
    if (!signing && !instanceServesMarketing(process.env)) return [];
    const roadmap = getRoadmapSource();
    return [
      statement(
        'recipient-content-sources',
        [
          'To show its directory of data sources, the site reads a list from ',
          { code: hostOf(getDirectorySource().url) },
          ...(roadmap ? ['; to show its roadmap, it reads ', { code: hostOf(roadmap.rawUrl) } as Segment] : []),
          '. Nothing you send goes with those reads.',
        ],
        ['env:DIRECTORY_DATA_URL', 'env:ROADMAP_RAW_URL', 'const:src/lib/site-config.ts#COMMUNITY_DIRECTORY_DATA_URL'],
      ),
    ];
  },

  'Rate-limit counter, `KV_REST_API_URL` set': () => {
    // R8 W2 [D]: the consent pause keeps its entry in the same store, and
    // pauses only under `SOURCE_ROUTING=in-loop`, read here at render through
    // the loop's own reader. A reader code exists only where a session can
    // carry a `dbId`: sign-in offered and `DATABASE_URL` set (`auth.ts`).
    const pauses = sourceRoutingMode() === 'in-loop';
    const codes = toSignInOptions(buildProviders()).length > 0 && Boolean(process.env.DATABASE_URL);
    return process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN
      ? [
          statement(
            'recipient-counter-store',
            ['The daily question counts, kept under the codes described above, are stored in a key-value store, a simple database of named values.'],
            ['env:KV_REST_API_URL', 'env:KV_REST_API_TOKEN'],
          ),
          ...(pauses
            ? [
                statement(
                  'recipient-pause-store',
                  [
                    // S120 (S4 W2c): the first sentence, in the ruled pairs' words.
                    'A question can stop to ask about a data source not answered yet. ' +
                      'When it does, the site keeps a short entry in the same key-value store. ' +
                      'The entry holds the source it asked about, and your answer once you give it. ' +
                      (codes
                        ? 'Signed in, it also holds a code. The site makes the code from your account and a secret only the operator holds. ' +
                          'Not signed in, it holds no code for you. '
                        : 'It holds no code for you. ') +
                      'The site sets the entry to expire 10 minutes after it is made.',
                  ],
                  [
                    'env:KV_REST_API_URL',
                    'env:KV_REST_API_TOKEN',
                    'env:SOURCE_ROUTING',
                    'env:DATABASE_URL',
                    ...SIGN_IN_TRACES,
                    'const:src/lib/sources/decision.ts#DECISION_ENTRY_TTL_SECONDS',
                  ],
                ),
              ]
            : []),
        ]
      : [
          statement(
            'recipient-counter-memory',
            ["The daily question counts, kept under the codes described above, are held in the server's memory only."],
            ['env:KV_REST_API_URL', 'env:KV_REST_API_TOKEN'],
          ),
          ...(pauses
            ? [
                statement(
                  'recipient-pause-memory',
                  // S121 (S4 W2c), in the ruled pairs' words.
                  [
                    'A question may need a data source not answered yet. ' +
                      'Then the site cannot stop to ask you, because it has no store to keep your answer in. ' +
                      'The source is not used for that question. You can enable it in Data source settings for your next question.',
                  ],
                  ['env:KV_REST_API_URL', 'env:KV_REST_API_TOKEN', 'env:SOURCE_ROUTING'],
                ),
              ]
            : []),
        ];
  },

  'Sign-in provider (GitHub / OIDC) discovery, token and userinfo calls': () =>
    toSignInOptions(buildProviders()).map((option) => {
      const oidc = option.id === OIDC_PROVIDER_ID;
      const host = oidc ? hostOf(normalizeIssuer(process.env.OIDC_ISSUER || '')) : 'github.com';
      return statement(
        `recipient-sign-in-${option.id}`,
        [`When you sign in with ${option.name}, the site asks `, { code: host }, ' for your account key, name and profile.'],
        SIGN_IN_TRACES,
      );
    }),

  'Database, `DB_DRIVER=neon-http`': ({ signing }) =>
    process.env.DATABASE_URL && (process.env.DB_DRIVER || DEFAULT_DB_DRIVER) === 'neon-http'
      ? [
          statement(
            'recipient-database-neon',
            [signing ? 'Accounts and records are kept in a Postgres database run by a managed database service (Neon).' : ACCOUNTS_IN_NEON],
            ['env:DATABASE_URL', 'env:DB_DRIVER', c('DEFAULT_DB_DRIVER'), ...(signing ? [] : [c('ACCOUNTS_IN_NEON'), ...CANNOT_SIGN_TRACES])],
          ),
        ]
      : [],

  'Database, `DB_DRIVER=node-postgres`': ({ signing }) =>
    process.env.DATABASE_URL && process.env.DB_DRIVER === 'node-postgres'
      ? [
          statement(
            'recipient-database-postgres',
            [signing ? 'Accounts and records are kept in a Postgres database the operator runs or rents.' : ACCOUNTS_IN_OPERATOR_DATABASE],
            ['env:DATABASE_URL', 'env:DB_DRIVER', ...(signing ? [] : [c('ACCOUNTS_IN_OPERATOR_DATABASE'), ...CANNOT_SIGN_TRACES])],
          ),
        ]
      : [],

  'Notebook execution, `EXECUTOR_DRIVER=vercel-sandbox`': ({ executor }) =>
    executor === 'vercel-sandbox'
      ? [
          statement(
            'recipient-executor-vercel-sandbox',
            [`${NOTEBOOK_PURPOSE} ${NOTEBOOK_CARRIES_QUESTION} Each notebook runs in a Vercel Sandbox, a short-lived computer the site starts for the run.`],
            [...notebookTraces(), c('NOTEBOOK_PURPOSE'), ...NOTEBOOK_SENT_TRACES],
          ),
        ]
      : [],

  'Hosted source (`<SOURCE>_HOSTING=sandbox`): its sandbox\'s lifecycle': ({ mcp }) =>
    Object.values(buildMcpRegistry(mcp).hosted).map((server) =>
      statement(
        `recipient-hosted-${server.sourceId}`,
        [
          `The data source ${readerSourceName(server)} runs in a Vercel Sandbox this site starts, running version ${server.hosting.version} of its publisher's software. `,
          ...keySentence(server.sourceId, server.hosting.outbound),
          `How current its data is: ${entryInForce(server.sourceId)?.freshness ?? ''}`,
        ],
        [...switchTraces(server.sourceId), manifestTrace(server.sourceId), 'const:src/lib/mcp/registry.ts#HOSTED_SOURCE_KEY_VARIABLE', ...(Object.hasOwn(HOSTED_KEY_SENTENCES, server.sourceId) ? [k('HOSTED_KEY_SENTENCES')] : [])],
      ),
    ),

  'Hosted source: the MCP exchange with its bridge': ({ mcp }) =>
    Object.values(buildMcpRegistry(mcp).hosted).map((server) =>
      statement(
        `recipient-hosted-exchange-${server.sourceId}`,
        [
          `The searches and queries the AI writes for ${readerSourceName(server)}, which can include words from your question, reach it inside that sandbox.`,
        ],
        [...switchTraces(server.sourceId), manifestTrace(server.sourceId)],
      ),
    ),

  'Notebook execution, `EXECUTOR_DRIVER=container`': ({ executor }) =>
    executor === 'container'
      ? [
          statement(
            'recipient-executor-container',
            [`${NOTEBOOK_PURPOSE} ${NOTEBOOK_CARRIES_QUESTION} Each notebook runs in a container on the operator's own server.`],
            [...notebookTraces(), c('NOTEBOOK_PURPOSE'), ...NOTEBOOK_SENT_TRACES],
          ),
        ]
      : [],

  'Notebook execution, `EXECUTOR_DRIVER=lambda`': ({ executor }) => {
    if (executor !== 'lambda') return [];
    const region = present(process.env.EXECUTOR_LAMBDA_REGION);
    return [
      statement(
        'recipient-executor-lambda',
        [`${NOTEBOOK_PURPOSE} ${NOTEBOOK_CARRIES_QUESTION} Each notebook runs in an AWS Lambda function, a program Amazon's cloud runs on demand for the operator${region ? `, in the ${region} region` : ''}.`],
        [...notebookTraces(), 'env:EXECUTOR_LAMBDA_REGION', c('NOTEBOOK_PURPOSE'), ...NOTEBOOK_SENT_TRACES],
      ),
    ];
  },
};

// --- What a platform holds (R6 W2, #632 ruling 1) ------------------------------

/** The date the platform pages below were read, UTC. */
export const PLATFORM_READ_DATE = '2026-10-19';

export interface PlatformHeldRecipient {
  /** The holder, as its own pages name it. */
  holder: string;
  /** The pages its statements rest on, each with the sentence read there (found in the saved page with its markup stripped). */
  reads: readonly VendorRead[];
  /** The statements for this instance, or none when the instance has nothing of this kind. */
  statements: (ctx: Context) => Statement[];
}

const VERCEL_RUNTIME_LOGS_PAGE = 'https://vercel.com/docs/logs/runtime';
const VERCEL_SANDBOX_CONCEPTS_PAGE = 'https://vercel.com/docs/vercel-sandbox/concepts';

/**
 * Beside the outbound-kinds table, as `ANALYTICS_RECIPIENTS` is: what a
 * platform HOLDS rather than what this site SENDS, one entry per
 * `PLATFORM_HELD_KINDS` value (`src/lib/flows/statement.ts`), keyed
 * `held:<kind>` (`heldKey`). `src/lib/privacy-recipients.test.ts` fails when a
 * kind has no entry here and when an entry has no kind. The flows statement
 * (`/api/flows`) names the same recipients under the same keys.
 *
 * Each line states only what was read or measured, with its source: the
 * holder's own page and date, this site's tested guarantees, and the code
 * that creates the sandbox; what was not measured is said to be.
 */
export const PLATFORM_HELD_RECIPIENTS: Readonly<Record<PlatformHeldKind, PlatformHeldRecipient>> = {
  'function-logs': {
    holder: 'Vercel',
    reads: [
      { url: VERCEL_RUNTIME_LOGS_PAGE, read: PLATFORM_READ_DATE, sentence: 'Runtime logs include all logs generated by Vercel Functions invocations in both preview and production deployments.' },
      { url: VERCEL_RUNTIME_LOGS_PAGE, read: PLATFORM_READ_DATE, sentence: 'Each log row shares basic info about the request, like execution, domain name, HTTP status, function type, and RequestId.' },
      { url: VERCEL_RUNTIME_LOGS_PAGE, read: PLATFORM_READ_DATE, sentence: 'Runtime logs are stored with the following observability limits: Plan Retention time Hobby 1 hour of logs Pro 1 day of logs Pro with Observability Plus 30 days of logs Enterprise 3 days of logs Enterprise with Observability Plus 30 days of logs' },
    ],
    statements: () => {
      const onVercel = present(process.env.VERCEL_ENV) !== null;
      return [
        onVercel
          ? statement(
              'held-function-logs-vercel',
              [
                "This site runs on Vercel. Vercel keeps the logs the site's code writes for each request. " +
                  'Each log line also holds basic facts about the request, such as its address on this site and its status. ' +
                  "Vercel says it keeps these logs for 1 hour, 1 day, 3 days or 30 days, depending on the operator's plan (its ",
                { link: VERCEL_RUNTIME_LOGS_PAGE, text: 'runtime logs' },
                ` page, read ${PLATFORM_READ_DATE}). This site cannot read which plan applies. ${LOGS_STATEMENT} ` +
                  'Your question travels in the body of a request, not in its address. ' +
                  'So this site reads these facts as: Vercel keeps facts about requests, not your question. ' +
                  "That is this site's reading, not a claim Vercel makes. Some pages put what you type after a ",
                { code: '?' },
                ' in the address. Whether Vercel keeps that part has not been checked.',
              ],
              ['env:VERCEL_ENV', c('PLATFORM_HELD_RECIPIENTS'), c('LOGS_STATEMENT'), 'const:src/lib/flows/statement.ts#PLATFORM_HELD_KINDS'],
            )
          : statement(
              'held-function-logs-operator',
              ["This site's own logs are kept by whoever runs its server. " + LOGS_STATEMENT + ' How long they are kept is the operator\'s to state.'],
              ['env:VERCEL_ENV', c('PLATFORM_HELD_RECIPIENTS'), c('LOGS_STATEMENT'), 'const:src/lib/flows/statement.ts#PLATFORM_HELD_KINDS'],
            ),
      ];
    },
  },
  'sandbox-platform': {
    holder: 'Vercel',
    reads: [
      {
        url: VERCEL_SANDBOX_CONCEPTS_PAGE,
        read: PLATFORM_READ_DATE,
        sentence: 'With persistence enabled (the default), the filesystem is automatically snapshotted on stop and restored when the sandbox resumes.',
      },
      // R6 W3: the page that states how long a snapshot is kept.
      { url: VERCEL_SANDBOX_SNAPSHOTS, read: SANDBOX_SNAPSHOTS_READ_DATE, sentence: SANDBOX_SNAPSHOTS_SENTENCE },
    ],
    statements: ({ mcp }) =>
      Object.values(buildMcpRegistry(mcp).hosted).map((server) =>
        statement(
          `held-sandbox-platform-${server.sourceId}`,
          [
            `The data source ${readerSourceName(server)} runs in a Vercel Sandbox that this site keeps between uses. ` +
              `When the sandbox stops, it keeps a copy of its files, which this site sets to expire ${HOSTED_SNAPSHOT_EXPIRATION_DAYS} days after its last use. ` +
              'Vercel says snapshots expire 30 days after their last use by default (its ',
            { link: VERCEL_SANDBOX_SNAPSHOTS, text: 'sandbox snapshots' },
            ` page, read ${SANDBOX_SNAPSHOTS_READ_DATE}). Vercel's sandbox pages do not say what else it keeps of what runs there. ` +
              "The program this site runs beside the source writes no searches or queries of its own to the sandbox's logs. " +
              "What the source's own software writes there has not been checked.",
          ],
          [
            ...switchTraces(server.sourceId),
            c('PLATFORM_HELD_RECIPIENTS'),
            'const:src/lib/flows/statement.ts#PLATFORM_HELD_KINDS',
            'const:src/lib/mcp/hosting/lifecycle.ts#wakeHostedSource',
            'const:src/lib/flows/sandbox-snapshots.ts#HOSTED_SNAPSHOT_EXPIRATION_DAYS',
            'const:src/lib/mcp/hosting/bridge-source.ts#BRIDGE_SOURCE',
          ],
        ),
      ),
  },
};

/** The key a platform-held recipient's statement is held under, beside the table's rows. */
export function heldKey(kind: string): string {
  return `held:${kind}`;
}

// --- The guard's comparison ---------------------------------------------------

/** The key an analytics service's statement is held under, beside the table's rows. */
export function analyticsKey(service: string): string {
  return `analytics:${service}`;
}

/** Every key this module holds a recipient statement under. */
export function recipientStatementKeys(): string[] {
  return [
    ...Object.keys(RECIPIENT_STATEMENTS),
    ...Object.keys(ANALYTICS_RECIPIENTS).map(analyticsKey),
    ...Object.keys(PLATFORM_HELD_RECIPIENTS).map(heldKey),
  ];
}

/**
 * The guard's comparison, in both directions: each recipient the source names
 * (a table row, or an analytics service) with no statement here, and each
 * statement here with no recipient behind it.
 */
export function recipientDrift(
  recipients: readonly string[],
  statementKeys: readonly string[],
): { unstated: string[]; unmatched: string[] } {
  return {
    unstated: recipients.filter((key) => !statementKeys.includes(key)),
    unmatched: statementKeys.filter((key) => !recipients.includes(key)),
  };
}

// --- The page -----------------------------------------------------------------

/** The settings `getCodeRepoUrl` reads, in its order: the second answers when the first is unset. */
const CODE_REPO_TRACES: Trace[] = ['env:SITE_CODE_REPO_URL', 'env:SITE_BRAND_REPO_URL'];

function whoRunsThis(): Statement[] {
  const attribution = getBrandAttribution();
  const repo = getCodeRepoUrl();
  const out: Statement[] = [];
  if (attribution !== null) {
    out.push(
      statement('operator', [`This site describes who runs it as: ${attribution}`], ['env:SITE_BRAND_ATTRIBUTION']),
    );
  }
  if (repo !== null) {
    out.push(
      statement(
        'source-code',
        ['The code this site runs is open, and anyone can run it themselves: ', { link: repo, text: repo.replace(/^https?:\/\//, '').replace(/\/$/, '') }, '.'],
        CODE_REPO_TRACES,
      ),
    );
  }
  return out;
}

function signInAndLimits(): Statement[] {
  const options = toSignInOptions(buildProviders());
  const limits = dailyLimits();
  const needsSignIn = questionPageNeedsSignIn(options.length > 0);
  const names = list(options.map((o) => o.name));
  const out: Statement[] = [];
  out.push(
    options.length === 0
      ? statement('sign-in', ['This site offers no sign-in.'], SIGN_IN_TRACES)
      : needsSignIn
        ? statement('sign-in', [`To use the question page, sign in with ${names}.`], [...SIGN_IN_TRACES, ...NEEDS_SIGN_IN_TRACES])
        : statement('sign-in', [`You can use this site without signing in, or sign in with ${names}.`], SIGN_IN_TRACES),
  );
  if (options.length > 0 && limits.gated) {
    out.push(
      statement('sign-in-gate', ['Signing in is limited to accounts the operator has approved.'], ['env:SIGN_IN_ALLOWLIST']),
    );
  }
  out.push(
    needsSignIn
      ? statement(
          'daily-limits',
          [`Signed in, you can ask ${limits.signedIn} questions a day.`],
          [
            'env:AUTHENTICATED_RATE_LIMIT',
            'env:APP_TIER_RATE_LIMIT',
            'env:SIGN_IN_ALLOWLIST',
            c('DEFAULT_AUTHENTICATED_LIMIT'),
            ...SIGN_IN_TRACES,
            ...NEEDS_SIGN_IN_TRACES,
          ],
        )
      : statement(
          'daily-limits',
          [
            `Without signing in you can ask ${limits.anonymous} questions a day` +
              (options.length > 0 ? `; signed in, ${limits.signedIn}.` : '.'),
          ],
          [
            'env:ANONYMOUS_RATE_LIMIT',
            'env:AUTHENTICATED_RATE_LIMIT',
            'env:APP_TIER_RATE_LIMIT',
            'env:SIGN_IN_ALLOWLIST',
            c('DEFAULT_ANONYMOUS_LIMIT'),
            c('DEFAULT_AUTHENTICATED_LIMIT'),
          ],
        ),
  );
  if (askSignedOutInForce(process.env)) {
    out.push(statement('shared-address-count', [SHARED_ADDRESS_COUNT], [c('SHARED_ADDRESS_COUNT'), ...ASK_SIGNED_OUT_TRACES]));
  }
  out.push(statement('limit-reason', [LIMIT_REASON], [c('LIMIT_REASON')]));
  return out;
}

function whatLinksActivity(): Statement[] {
  const signIn = toSignInOptions(buildProviders()).length > 0;
  const who = signIn
    ? [
        'To count your questions, the site makes a code for each day. Signed in, the code is made from your account; ' +
          'not signed in, from your network address. Either way it also uses the date and a secret only the operator holds.',
        'Your address and account are',
        'a given address or account',
      ]
    : [
        'To count your questions, the site makes a code for each day. ' +
          'The code is made from your network address, the date and a secret only the operator holds.',
        'Your address is',
        'a given address',
      ];
  const out: Statement[] = [
    statement(
      'daily-key',
      [
        `${who[0]} ` +
          `${who[1]} not stored with the count. ` +
          'The code changes every day, so counts from different days cannot be matched to each other without the secret. ' +
          `The operator, who holds the secret, could work out which code belongs to ${who[2]} on a given day.`,
      ],
      [`env:${RATE_LIMIT_SECRET_VARIABLE}`, 'const:src/lib/rate-limit.ts#RATE_LIMIT_SECRET_VARIABLE', ...SIGN_IN_TRACES],
    ),
  ];
  // The usage count (R6 W5): beside the daily counts above, because it is the
  // other count, and the one that keeps nothing that connects it to a reader.
  // Only with a database, where it is written (`src/lib/usage/count.ts`).
  if (process.env.DATABASE_URL) {
    const words = USAGE_COUNT_COLUMNS;
    const onPlatform = present(process.env.VERCEL_ENV) !== null;
    out.push(
      statement(
        'usage-count',
        [
          'The site also counts questions, to see how it is used. ' +
            `Each count is ${words.count} ${words.day}. ` +
            `It records ${words.surface}, ${words.model}, and ${words.signedIn}. ` +
            `It also records ${words.sourcesOffered}, ${words.sourcesUsed}, and ${words.outcome}. ` +
            'A count keeps no account, no network address and no question text.' +
            (onPlatform ? ` Questions asked on test versions of this site are counted too, and ${words.environment}.` : ''),
        ],
        ['env:DATABASE_URL', 'env:VERCEL_ENV', 'env:VERCEL_TARGET_ENV', c('USAGE_COUNT_COLUMNS'), 'const:src/lib/usage/count.ts#usageRow'],
      ),
    );
  }
  if (signIn) {
    out.push(
      listStatement(
        'cookies',
        ['Signing in uses these cookies, set by the sign-in library this site uses:'],
        SIGN_IN_COOKIES.map((cookie): Segment[] => [{ code: cookie.name }, ` ${cookie.purpose}`]),
        [...SIGN_IN_TRACES, c('SIGN_IN_COOKIES'), c('HOST_PREFIXED_COOKIE')],
        [
          'Over a secure connection each name starts with ',
          { code: '__Secure-' },
          ', except ',
          { code: HOST_PREFIXED_COOKIE },
          ', which starts with ',
          { code: '__Host-' },
          '.',
        ],
      ),
    );
  }
  out.push(
    hidesComparison(process.env)
      ? statement(
          'browser-storage',
          [
            'Your browser keeps two display choices for the current tab: notebook or standard mode, and which layout an answer is shown under. ' +
              'They are stored under ',
            { code: MODE_STORAGE_KEY },
            ' and ',
            { code: LAYOUT_STORAGE_KEY },
            '.',
          ],
          [
            'const:src/lib/query-presentation.ts#MODE_STORAGE_KEY',
            'const:src/lib/query-presentation.ts#LAYOUT_STORAGE_KEY',
            'env:SITE_HIDE_COMPARISON',
          ],
        )
      : statement(
          'browser-storage',
          [
            'Your browser keeps three display choices for the current tab: notebook or standard mode, whether the comparison is shown, ' +
              'and which layout an answer is shown under. They are stored under ',
            { code: MODE_STORAGE_KEY },
            ', ',
            { code: COMPARISON_STORAGE_KEY },
            ' and ',
            { code: LAYOUT_STORAGE_KEY },
            '.',
          ],
          [
            'const:src/lib/query-presentation.ts#MODE_STORAGE_KEY',
            'const:src/lib/query-presentation.ts#COMPARISON_STORAGE_KEY',
            'const:src/lib/query-presentation.ts#LAYOUT_STORAGE_KEY',
          ],
        ),
  );
  return out;
}

function whatIsStored(): Statement[] {
  const signing = isSigningConfigured();
  const out: Statement[] = [];
  if (!signing) {
    out.push(statement('publishing-not-set-up', [PUBLISHING_NOT_SET_UP], [c('PUBLISHING_NOT_SET_UP'), ...CANNOT_SIGN_TRACES]));
  }
  if (process.env.DATABASE_URL) {
    const columns = Object.keys(getTableColumns(users)).map((key) => ACCOUNT_COLUMNS[key] ?? key);
    out.push(
      listStatement(
        'account-row',
        ['When you sign in, the site keeps an account. It holds:'],
        columns.map((column): Segment[] => [column]),
        ['env:DATABASE_URL', 'const:src/lib/db/schema.ts#users', c('ACCOUNT_COLUMNS'), ...(signing ? [] : CANNOT_SIGN_TRACES)],
        signing ? ['Every record you publish is stored with your account as its creator.'] : undefined,
      ),
    );
    if (signing && !isSealOnly()) {
      out.push(
        statement(
          'creator-attribution',
          [CREATOR_ATTRIBUTION],
          [
            'env:DATABASE_URL',
            'env:SITE_SEAL_ONLY',
            c('CREATOR_ATTRIBUTION'),
            'const:src/lib/db/schema.ts#users',
            'const:src/lib/evidence/record-list.ts#buildRecordListItems',
          ],
        ),
      );
    }
    out.push(
      listStatement(
        'also-kept',
        [ALSO_KEPT],
        ALSO_KEPT_ITEMS.filter((item) => signing || item !== ATTESTATION_TEXT_KEPT).map((item): Segment[] => [item]),
        signing
          ? [
              'env:DATABASE_URL',
              c('ALSO_KEPT'),
              c('ALSO_KEPT_ITEMS'),
              c('ATTESTATION_TEXT_IS_SERVED'),
              'const:src/lib/db/schema.ts#deviceCodes',
              'const:src/lib/db/schema.ts#apiTokens',
              'const:src/lib/db/schema.ts#attestationNodes',
              'const:src/lib/db/schema.ts#sourceConsents',
              'const:src/lib/evidence/attestation.ts#buildAttestationNode',
              'const:src/lib/evidence/expert-attestation.ts#buildExpertAttestationPayload',
            ]
          : [
              'env:DATABASE_URL',
              c('ALSO_KEPT'),
              c('ALSO_KEPT_ITEMS'),
              'const:src/lib/db/schema.ts#deviceCodes',
              'const:src/lib/db/schema.ts#apiTokens',
              'const:src/lib/db/schema.ts#sourceConsents',
              ...CANNOT_SIGN_TRACES,
            ],
        signing ? [ATTESTATION_TEXT_IS_SERVED] : undefined,
      ),
    );
  }
  const graceHours = ORPHAN_GRACE_MS / (60 * 60 * 1000);
  if (signing) out.push(...whatARecordKeeps(graceHours));
  // OF4 (website #810): the map this site keeps for the map's button, and how long, by the cleanup this instance runs.
  if (mapSendOffered()) {
    const keptTraces: Trace[] = [c('MAP_KEPT'), 'const:src/lib/output-format/map-send.ts#storeRunMap', ...MAP_SEND_TRACES];
    const cleanupTraces: Trace[] = ['env:CRON_SECRET', 'const:src/lib/evidence/blob-gc.ts#ORPHAN_GRACE_MS'];
    out.push(
      !process.env.CRON_SECRET
        ? statement(
            'map-kept',
            [`${MAP_KEPT} ${MAP_KEPT_NO_CLEANUP}`],
            [...keptTraces, c('MAP_KEPT_NO_CLEANUP'), 'env:CRON_SECRET'],
          )
        : signing
          ? statement('map-kept', [`${MAP_KEPT} ${mapKeptCleaned(graceHours)}`], [...keptTraces, c('mapKeptCleaned'), ...cleanupTraces])
          : statement(
              'map-kept',
              [`${MAP_KEPT} ${mapKeptCleanedUnpublished(graceHours)}`],
              [...keptTraces, c('mapKeptCleanedUnpublished'), ...cleanupTraces, ...CANNOT_SIGN_TRACES],
            ),
    );
  }
  return out;
}

/** What publishing or sealing an answer keeps and shows. Stated only on a site that can sign (#550). */
function whatARecordKeeps(graceHours: number): Statement[] {
  const out: Statement[] = [];
  out.push(
    statement(
      'prompt-text',
      [
        "When you publish, you choose whether the record includes your question's text or only a fingerprint (a hash) of it. " +
          `The publish dialog describes that choice, ${HASH_ONLY_CHOICE_LABEL}, in these words. ${HASH_ONLY_RECORD_WORDS}`,
      ],
      [
        c('HASH_ONLY_RECORD_WORDS'),
        c('HASH_ONLY_CHOICE_LABEL'),
        'const:src/lib/db/schema.ts#promptVisibilityEnum',
        'const:src/lib/notebook.ts#WITHHELD_QUESTION_TEXT',
        'const:src/app/api/evidence/route.ts#POST',
      ],
    ),
    statement(
      'record-title',
      [RECORD_TITLE_IS_PUBLIC],
      [c('RECORD_TITLE_IS_PUBLIC'), 'const:src/app/api/evidence/route.ts#POST'],
    ),
  );
  if (process.env.DATABASE_URL) {
    out.push(
      statement(
        'prompt-text-database',
        ["The site keeps your question's text in its database only if you chose to include it in the record."],
        ['env:DATABASE_URL', 'const:src/lib/db/schema.ts#promptVisibilityEnum', 'const:src/app/api/evidence/route.ts#POST'],
      ),
    );
  }
  out.push(
    isSealOnly()
      ? statement(
          'seal-only',
          [`This site seals records only: a record you publish is stored and signed, but never listed or shown publicly, ${SEALED_FINGERPRINT_LOOKUP}.`],
          ['env:SITE_SEAL_ONLY', ...SEALED_FINGERPRINT_TRACES],
        )
      : statement(
          'seal-only',
          [
            'A record you publish publicly is listed on this site and anyone can read it. ' +
              `A record you seal is stored and signed, but not listed or shown publicly, ${SEALED_FINGERPRINT_LOOKUP}.`,
          ],
          ['env:SITE_SEAL_ONLY', ...SEALED_FINGERPRINT_TRACES],
        ),
  );
  out.push(
    process.env.CRON_SECRET
      ? statement(
          'upload-cleanup',
          [
            'Parts of a record are uploaded while it is being prepared. ' +
              `If the record is never published, those parts are deleted by a daily cleanup once they are ${graceHours} hours old.`,
          ],
          ['env:CRON_SECRET', 'const:src/lib/evidence/blob-gc.ts#ORPHAN_GRACE_MS'],
        )
      : statement(
          'upload-cleanup',
          ['This site has no cleanup configured. Parts of a record uploaded while it is being prepared are kept even if the record is never published.'],
          ['env:CRON_SECRET'],
        ),
  );
  return out;
}

function recipients(analytics: AnalyticsConfig | null): Statement[] {
  const ctx = readContext();
  const out = Object.values(RECIPIENT_STATEMENTS).flatMap((build) => build(ctx));
  // What a platform holds, beside what the site sends (R6 W2, ruling 1).
  out.push(...Object.values(PLATFORM_HELD_RECIPIENTS).flatMap((entry) => entry.statements(ctx)));
  if (ctx.executor === 'none') {
    out.push(statement('executor-none', ['This site does not run notebooks.'], notebookTraces()));
  } else if (ctx.executor === 'unrecognized') {
    out.push(
      statement('executor-unrecognized', ['This site is set to a notebook runner the code does not recognize, so notebooks do not run.'], notebookTraces()),
    );
  }
  if (analytics !== null) {
    const service = ANALYTICS_RECIPIENTS[analytics.service];
    out.push(
      statement(
        `recipient-analytics-${analytics.service}`,
        [
          // S4 W2d (NA-2 B): where the notice asks, the first sentence carries its condition (S77).
          `${service.notice === 'asks' ? ANALYTICS_STATEMENT_WORDS.ifAllowed : ''}${service.notice === 'asks' ? 'your' : 'Your'} browser loads ${service.name} from `,
          { code: service.host },
          `, which records the pages you visit on this site. A published record's address includes its title, ` +
            `so the title of any record you open reaches ${service.reaches} too. ` +
            'Page addresses also carry what you type into some pages: ',
          ...readerInputAddresses(),
          '. ',
          ...service.addressKept,
          ' ',
          ...service.says,
          ' ',
          ...service.objection,
          // S78, after the way to object: where to change the answer (asking) or turn it off (telling).
          ` ${ANALYTICS_STATEMENT_WORDS.settings[service.notice]}`,
          { link: SETTINGS_ANALYTICS_HREF, text: ANALYTICS_STATEMENT_WORDS.settingsLink },
          '.',
          ` If your browser does not load that script, nothing is sent to ${service.notSentTo}.`,
        ],
        [
          'env:NEXT_PUBLIC_ANALYTICS_SERVICE',
          'env:NEXT_PUBLIC_ANALYTICS_ID',
          c('ANALYTICS_RECIPIENTS'),
          c('READER_INPUT_ADDRESSES'),
          c('ANALYTICS_STATEMENT_WORDS'),
        ],
      ),
    );
    const dashboard = analyticsDashboardUrl();
    if (dashboard !== null) {
      out.push(
        statement(
          'recipient-analytics-dashboard',
          [`${possessive(service.name)}${ANALYTICS_DASHBOARD_SENTENCE.before}`, { link: dashboard, text: dashboardLabel(dashboard) }, ANALYTICS_DASHBOARD_SENTENCE.end],
          ['env:ANALYTICS_DASHBOARD_URL', 'env:NEXT_PUBLIC_ANALYTICS_SERVICE', 'env:NEXT_PUBLIC_ANALYTICS_ID', c('ANALYTICS_RECIPIENTS'), c('ANALYTICS_DASHBOARD_SENTENCE'), k('possessive')],
        ),
      );
    }
    // S4 W4-B (K7 = A, K7-D = B, K7-S = A; G0-3 as ruled): civicaitools.org's own history, only where its operator sets
    // it and the service is Plausible, which the first sentence names.
    if (operatorStatesAnalyticsHistory() && analytics.service === 'plausible') {
      out.push(
        statement(
          'recipient-analytics-history',
          [ANALYTICS_HISTORY_SENTENCES.join(' ')],
          ['env:SITE_OPERATOR_STATES_ANALYTICS_HISTORY', 'env:NEXT_PUBLIC_ANALYTICS_SERVICE', c('ANALYTICS_HISTORY_SENTENCES')],
        ),
      );
    }
  }
  if (isOutboundProxyConfigured()) {
    const exceptions = Object.entries(PROXY_EXCEPTIONS)
      .filter(([kind]) => (RECIPIENT_STATEMENTS[kind]?.(ctx).length ?? 0) > 0)
      .map(([, text]) => text);
    out.push(
      listStatement(
        'recipient-proxy',
        [PROXY_STATEMENT],
        [PROXY_ALWAYS_EXEMPT, ...exceptions].map((item): Segment[] => [item]),
        [
          'env:HTTP_PROXY',
          'env:HTTPS_PROXY',
          'env:NO_PROXY',
          'const:src/lib/outbound-proxy.ts#isOutboundProxyConfigured',
          'const:src/lib/outbound-proxy.ts#DEFAULT_NO_PROXY_HOSTS',
          c('PROXY_STATEMENT'),
          c('PROXY_ALWAYS_EXEMPT'),
          c('PROXY_EXCEPTIONS'),
          ...(analytics !== null ? [c('PROXY_NOT_ANALYTICS'), 'env:NEXT_PUBLIC_ANALYTICS_SERVICE' as Trace] : []),
        ],
        analytics !== null ? [PROXY_NOT_ANALYTICS] : undefined,
      ),
    );
  }
  return out;
}

/**
 * The public dashboard link (S4 W2c, npstorey/civic-ai-tools#335; 7146454700 item 5, ruled 7227321296 C3): with
 * analytics configured and `ANALYTICS_DASHBOARD_URL` set, the page says the service's counts for this site are public
 * and links them. The shape typedstandards shipped ("Plausible's counts for this site are public", its
 * `PrivacyStatement.tsx`), the service named from the configuration. Drafted for the words check; the owner rules it
 * at W2's gate, which kept its words (OA-1379, G13 A) and gave it G19 A's possessive (`possessive`): "Plausible's",
 * "Google Analytics'".
 */
export const ANALYTICS_DASHBOARD_SENTENCE = { before: ' counts for this site are public: anyone can see them at ', end: '.' } as const;

/**
 * The analytics statement's words for the notice (S4 W2d, NA-2 B; NE-2 A's link target, as drawn): S77's condition,
 * which the first sentence takes where the notice asks, and S78, after the way to object, in the sentence for the
 * service that asks and the form its note gives for the one that tells. "Data source settings" opens the overlay on its
 * Analytics tab.
 */
export const ANALYTICS_STATEMENT_WORDS = {
  ifAllowed: 'If you allow analytics, ',
  // S78 (telling) names what it turns off (the owner's gate, OA-1379, G21 B): the nearest "it" was the browser flag.
  settings: { asks: 'You can also change your answer in ', tells: 'You can also turn analytics off in ' } as Record<AnalyticsNoticeForm, string>,
  settingsLink: 'Data source settings',
} as const;

/**
 * The notice's memory, on "What the site keeps" (S4 W2d; ND-M-2 B, S76 with its period; ND-H-2 A, S83 in its two
 * forms, on a site with two hosts only). The key is `ANALYTICS_NOTICE_KEY`, the one the notice writes.
 */
export const ANALYTICS_MEMORY_WORDS = {
  kept: [
    "This site remembers that you hid its message, and your answer about analytics if you gave one. It keeps both in your browser's storage for this site, under the name ",
    ', for six months.',
  ],
  twoHosts: {
    asks: "Each of this site's two addresses keeps this by itself, so you may see the message, and be asked, once at each.",
    tells: "Each of this site's two addresses keeps this by itself, so you may see the message once at each.",
  } as Record<AnalyticsNoticeForm, string>,
} as const;

/** Whether this instance serves two hosts (`APP_HOST` and `MARKETING_HOST` both named, not app-only, not the same). */
function servesTwoHosts(): boolean {
  const config = readHostRoutingConfig(process.env);
  return config.appHost !== null && config.marketingHost !== null && !config.appOnly && config.appHost !== config.marketingHost;
}

/** The memory statement: only where analytics is configured, since only then is there a notice to remember. */
function analyticsMemory(analytics: AnalyticsConfig | null): Statement[] {
  if (analytics === null) return [];
  const form = ANALYTICS_RECIPIENTS[analytics.service].notice;
  const two = servesTwoHosts();
  return [
    statement(
      'analytics-memory',
      [ANALYTICS_MEMORY_WORDS.kept[0], { code: ANALYTICS_NOTICE_KEY }, ANALYTICS_MEMORY_WORDS.kept[1], ...(two ? [` ${ANALYTICS_MEMORY_WORDS.twoHosts[form]}`] : [])],
      [
        'env:NEXT_PUBLIC_ANALYTICS_SERVICE',
        'env:NEXT_PUBLIC_ANALYTICS_ID',
        'env:APP_HOST',
        'env:MARKETING_HOST',
        'env:APP_ONLY',
        'const:src/lib/analytics-notice.ts#ANALYTICS_NOTICE_KEY',
        c('ANALYTICS_MEMORY_WORDS'),
        c('ANALYTICS_RECIPIENTS'),
      ],
    ),
  ];
}

/**
 * The dashboard's address: an absolute `https:` address, read per request (the page is rendered per request), or null
 * for unset, empty or anything else, so the page links nowhere it cannot name.
 */
export function analyticsDashboardUrl(): string | null {
  const raw = present(process.env.ANALYTICS_DASHBOARD_URL);
  if (raw === null) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * The analytics history (S4 W4-B; K7 = A with `K7.start` "March 2026", K7-D = B): when this site used Google Analytics
 * and when Plausible, then the operator's statement that Google Analytics still holds what it collected. It is
 * civicaitools.org's own history (K7-S = A), so it renders only where the operator sets
 * `SITE_OPERATOR_STATES_ANALYTICS_HISTORY`, and only on a site whose analytics service is Plausible.
 */
export const ANALYTICS_HISTORY_SENTENCES: readonly string[] = [
  // S4 W4 fix round 2, K7-W = A (the seat's ruling 7396680953): the first sentence as ruled.
  'From March 2026 to October 2026, this site used Google Analytics. Since October 2026 it has used Plausible, and its pages load nothing from Google Analytics.',
  "This site's operator states that Google Analytics still holds the data it collected from this site.",
];

/**
 * Whether this operator states the analytics history (G0-3 as ruled): `1` or `true`, trimmed and in any case, as
 * `SITE_OPERATOR_STATES_NO_TRAINING` is read; anything else is unset. Read here only, never in `statement.ts`, so the
 * flows statement cannot carry it. Read per request (the page is rendered per request).
 */
export function operatorStatesAnalyticsHistory(): boolean {
  const raw = process.env.SITE_OPERATOR_STATES_ANALYTICS_HISTORY?.trim().toLowerCase();
  return raw === '1' || raw === 'true';
}

/** A dashboard address as a reader reads it: host and path, no scheme, query or trailing slash. */
function dashboardLabel(address: string): string {
  const url = new URL(address);
  return url.host + url.pathname.replace(/\/+$/, '');
}

/** "a search on the directory page (`/directory?q=…`) and …", as page segments. */
function readerInputAddresses(): Segment[] {
  const parts = READER_INPUT_ADDRESSES.map((entry): Segment[] => [`${entry.what} (`, { code: `${entry.path}?${entry.param}=…` }, ')']);
  return parts.flatMap((part, i) => [...(i === 0 ? [] : [i === parts.length - 1 ? ' and ' : ', ']), ...part]);
}

function cannotTell(): Statement[] {
  const repo = getCodeRepoUrl();
  return [
    statement('logs', [LOGS_STATEMENT], [c('LOGS_STATEMENT'), 'const:src/lib/streaming.ts#errorLogFacts']),
    statement(
      'not-verifiable',
      [repo !== null ? `${NOT_VERIFIABLE_FROM_OUTSIDE} ${RUN_IT_YOURSELF}` : NOT_VERIFIABLE_FROM_OUTSIDE],
      repo !== null
        ? [c('NOT_VERIFIABLE_FROM_OUTSIDE'), c('RUN_IT_YOURSELF'), ...CODE_REPO_TRACES]
        : [c('NOT_VERIFIABLE_FROM_OUTSIDE'), ...CODE_REPO_TRACES],
    ),
    listStatement(
      'operator-states',
      [OPERATOR_STATES],
      OPERATOR_STATES_ITEMS.map((item): Segment[] => [item]),
      [c('OPERATOR_STATES'), c('OPERATOR_STATES_ITEMS')],
    ),
  ];
}

// --- Consent (R6 W3) ---------------------------------------------------------------

const COPY = 'src/lib/sources/copy.ts';
const k = (name: string): Trace => `const:${COPY}#${name}`;
const COOKIE_NAME_TRACE: Trace = 'const:src/lib/sources/consent.ts#CONSENT_COOKIE_NAME';
const FLOWS_TRACE: Trace = 'const:src/lib/flows/statement.ts#buildFlowsStatementFor';

/** The change log, as the repository serves it. */
export const FLOWS_CHANGELOG_PATH = 'docs/flows-changelog.md';

/**
 * One source's row (R6 PL): "<name>: <what the source is> This site reaches it
 * through an MCP server, a connector that <publisher> publishes, running at
 * <where>.", then what its holders say they keep and how current its data is.
 * The what-line prints as stored (no case change); the publisher's name links
 * to the connector's repository. A source with no entry in
 * `SOURCE_DESCRIPTIONS` gets no what-line and its statement's publisher,
 * unlinked (`sourceRowLines`). Exported for the tests to drive a synthetic
 * source.
 *
 * In a group of two or more (S4 W2c, the source table), a source whose holders
 * are its group's says so in their place (`sameAsGroup`, S37): the group's row
 * names them once.
 */
export function sourceRow(source: FlowsStatement['sources'][number], options: { sameAsGroup?: boolean } = {}): Statement {
  const { what, reach } = sourceRowLines(source);
  const parts: Segment[] = [`${readerSourceName(source)}: ${what === null ? '' : `${what} `}`, ...reach];
  if (options.sameAsGroup) parts.push(` ${PRIVACY_SOURCE_TABLE.sameAsGroup}`, ` How current its data is: ${source.freshness}`);
  else parts.push(' Who holds its logs: ', ...holderParts(keptByOf(source)), `. How current its data is: ${source.freshness}`);
  return statement(`source-row-${source.sourceId}`, parts, [FLOWS_TRACE, k('SOURCE_DESCRIPTIONS'), k('REACH_SENTENCE'), ...(parts.includes(NYC_RECORD_EXAMPLES_SENTENCE.before) ? [k('NYC_RECORD_EXAMPLES_SENTENCE')] : []), ...(parts.includes(` ${CKAN_PORTAL_RECEIVES}`) ? [k('CKAN_PORTAL_RECEIVES')] : []), ...(parts.includes(` ${CENSUS_NOTICE}`) ? [k('CENSUS_NOTICE')] : []), ...(options.sameAsGroup ? [k('PRIVACY_SOURCE_TABLE')] : []), ...sourceSwitchTraces(source)]);
}

/** Every log holder a source's recipients name, in order, an equal line once (`joinedKeptBy`). */
function keptByOf(source: FlowsStatement['sources'][number]): FlowsKeptBy[] {
  return joinedKeptBy(source.recipients.flatMap((r) => r.keptBy));
}

/** Each holder as a source's line prints it: what it says it keeps, how long, and its page and the date read. */
function holderParts(keptBy: readonly FlowsKeptBy[]): Segment[] {
  const parts: Segment[] = [];
  keptBy.forEach((line, i) => {
    if (i > 0) parts.push('; ');
    parts.push(keepsText(line));
    if (line.retention) parts.push(` (how long: ${line.retention.charAt(0).toLowerCase()}${line.retention.slice(1).replace(/\.$/, '')})`);
    if (line.statementUrl) parts.push(' (', { link: line.statementUrl, text: 'its statement' }, line.readOn ? `, read ${line.readOn})` : ')');
  });
  return parts;
}

/** The configuration a source's line reads: the remote addresses, and the source's own hosting switch when it has one. */
function sourceSwitchTraces(source: Pick<FlowsStatement['sources'][number], 'sourceId'>): Trace[] {
  return ['env:SOCRATA_MCP_URL', 'env:BOSTON_OPENCONTEXT_MCP_URL', ...switchTraces(source.sourceId)];
}

/** Two holder lists say the same: every line equal, in order. */
function sameHolders(a: readonly FlowsKeptBy[], b: readonly FlowsKeptBy[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

const GROUPS_TRACE: Trace = 'const:src/lib/sources/reader-groups.ts#readerBlocks';

/**
 * "Each data source" as a table (S4 W2c, npstorey/civic-ai-tools#335; C5 = A, criterion B5), over the groups every
 * surface reads (`readerBlocks`): per group or source alone, its name (`groupName`, or the source's own), how many
 * sources it has, where it runs, and its holders with their pages and dates; under each row, a closed disclosure
 * holding its sources' own lines.
 *
 * A GROUP'S LINE is its server's: the holders and the place of the member the class is named for (the server), or of
 * its first member where the server is not configured. A member whose holders are the same prints S37 in their place;
 * a member that names a holder the group's line does not keeps its own holders, and the group's line ends with S38.
 * A source alone prints its line as before.
 */
export function sourceTable(flowsStatement: Pick<FlowsStatement, 'sources'>): PrivacyTable {
  const heads = PRIVACY_SOURCE_TABLE.heads.map((head): Segment[] => [head]);
  const tableTraces: Trace[] = [k('PRIVACY_SOURCE_TABLE'), GROUPS_TRACE];
  const row = (id: string, cells: Segment[][], traces: Trace[]): Statement => ({
    id,
    parts: cells.flatMap((cell, i) => (i === 0 ? cell : [' ', ...cell])),
    traces,
    cells,
  });
  const rows = readerBlocks(flowsStatement.sources).map((block) => {
    if (block.kind === 'alone') {
      const source = block.source;
      return {
        row: row(`source-table-row-${source.sourceId}`, [[readerSourceName(source)], [countInWords(1)], [sourceWhere(source)], holderParts(keptByOf(source))], [FLOWS_TRACE, ...tableTraces, ...sourceSwitchTraces(source)]),
        more: statement(`source-table-more-${source.sourceId}`, [PRIVACY_SOURCE_TABLE.aloneLine], tableTraces),
        lines: [sourceRow(source)],
      };
    }
    const server = block.members.find((m) => m.sourceId === block.classId) ?? block.members[0];
    const holders = keptByOf(server);
    const named = new Set(holders.map((line) => line.holder));
    const other = block.members.some((m) => keptByOf(m).some((line) => !named.has(line.holder)));
    const cells: Segment[][] = [[block.name], [countInWords(block.members.length)], [sourceWhere(server)], [...holderParts(holders), ...(other ? [` ${PRIVACY_SOURCE_TABLE.otherHolder}`] : [])]];
    // S6 B3, F13 (R3 = B): a generated pack (a Socrata pack the words table has no entry for) that shares the group's
    // holders and has a what-line prints as B3-L32, after B3-L31 once; every other member keeps its full line.
    const short = (m: (typeof block.members)[number]): string | null => {
      if (Object.prototype.hasOwnProperty.call(SOURCE_DESCRIPTIONS, m.sourceId) || m.base !== 'socrata') return null;
      if (!sameHolders(keptByOf(m), holders)) return null;
      return generatedPackWhatLine(m.place);
    };
    const packs = block.members.flatMap((m) => {
      const what = short(m);
      return what === null ? [] : [{ m, what }];
    });
    const full = block.members.filter((m) => !packs.some((p) => p.m === m));
    const socrata = SOURCE_DESCRIPTIONS.socrata;
    const packTraces: Trace[] = [FLOWS_TRACE, k('SOCRATA_GROUP_PACKS'), k('SOURCE_DESCRIPTIONS')];
    const packLines: Statement[] = packs.length === 0 ? [] : [
      statement(`source-group-packs-${block.classId}`, [SOCRATA_GROUP_PACKS.before(block.members.length, packs.length), { link: socrata.link, text: socrata.publisher }, SOCRATA_GROUP_PACKS.after], packTraces),
      ...packs.map(({ m, what }) => statement(`source-pack-line-${m.sourceId}`, [SOCRATA_GROUP_PACKS.packLine(readerSourceName(m), what)], packTraces)),
    ];
    return {
      row: row(`source-table-row-${block.classId}`, cells, [FLOWS_TRACE, ...tableTraces, ...new Set(block.members.flatMap(sourceSwitchTraces))]),
      more: statement(`source-table-more-${block.classId}`, [PRIVACY_SOURCE_TABLE.groupLines(block.members.length)], tableTraces),
      lines: [...full.map((m) => sourceRow(m, { sameAsGroup: sameHolders(keptByOf(m), holders) })), ...packLines],
    };
  });
  return { heads: row('source-table-heads', heads, [k('PRIVACY_SOURCE_TABLE')]), rows };
}

function consentSections(analytics: AnalyticsConfig | null, canAsk: boolean): PrivacySection[] {
  const accounts = Boolean(process.env.DATABASE_URL);
  const guide = deploymentGuideUrl();
  const repo = getCodeRepoUrl();
  const [how, again, keep, each, changes] = PRIVACY_CONSENT_SECTIONS;
  // S6 B3, R4: on a failed inventory check (the only error caught here) the page still renders. "Each data source", the
  // section that lists the sources, is replaced whole by B3-L27's section form, and the first-Allow sentence, which
  // names sources, is left out. Any other error is thrown on.
  let flows: FlowsStatement | null;
  try {
    flows = buildFlowsStatementFor(analytics);
  } catch (error) {
    if (!(error instanceof InventoryIntegrityError)) throw error;
    flows = null;
  }
  // G14 C (the owner's gate, OA-1379): on a site that can ask (`canAsk`, read by the caller), what the first Allow
  // enables, after the Allow paragraph, naming the sources in `FIRST_ALLOW_ENABLES` this site configures.
  const firstAllow = canAsk && flows !== null
    ? PRIVACY_FIRST_ALLOW.sentence(
        FIRST_ALLOW_ENABLES.map((id) => flows!.sources.find((source) => source.sourceId === id))
          .filter((source): source is NonNullable<typeof source> => source !== undefined)
          .map(readerSourceName),
      )
    : '';
  const sentencesOf = (section: typeof how): readonly string[] => {
    const at = section.sentences.indexOf(PRIVACY_FIRST_ALLOW.after);
    return section === how && firstAllow !== '' && at >= 0 ? [...section.sentences.slice(0, at + 1), firstAllow, ...section.sentences.slice(at + 1)] : section.sentences;
  };
  const firstAllowTraces: Trace[] = ['env:SOURCE_ROUTING', 'env:KV_REST_API_URL', 'env:KV_REST_API_TOKEN', 'const:src/lib/sources/first-allow.ts#FIRST_ALLOW_ENABLES', k('PRIVACY_FIRST_ALLOW')];
  const sections = PRIVACY_CONSENT_SECTIONS.map((section, i): PrivacySection => ({
    id: `consent-${i + 1}`,
    heading: section.heading,
    statements: [
      statement(`consent-${i + 1}`, [sentencesOf(section).join(' ')], [k('PRIVACY_CONSENT_SECTIONS'), ...(section === how && firstAllow !== '' ? firstAllowTraces : [])]),
    ],
  }));
  const at = (section: typeof how) => sections[PRIVACY_CONSENT_SECTIONS.indexOf(section)].statements;

  at(how).push(
    statement('consent-kept', [accounts ? KEPT_WITH_ACCOUNTS : KEPT_WITHOUT_ACCOUNTS], ['env:DATABASE_URL', k(accounts ? 'KEPT_WITH_ACCOUNTS' : 'KEPT_WITHOUT_ACCOUNTS')]),
    statement('consent-cookie', ['The consent cookie is named ', { code: CONSENT_COOKIE_NAME }, `. ${COOKIE_HOLDS}`], [COOKIE_NAME_TRACE, k('COOKIE_HOLDS')]),
    statement('consent-withdraw', [accounts ? WITHDRAW_WITH_ACCOUNTS : WITHDRAW_WITHOUT_ACCOUNTS], ['env:DATABASE_URL', k(accounts ? 'WITHDRAW_WITH_ACCOUNTS' : 'WITHDRAW_WITHOUT_ACCOUNTS')]),
  );
  at(again).push(
    statement('consent-notify', [accounts ? NOTIFY_WITH_ACCOUNTS : NOTIFY_WITHOUT_ACCOUNTS], ['env:DATABASE_URL', k(accounts ? 'NOTIFY_WITH_ACCOUNTS' : 'NOTIFY_WITHOUT_ACCOUNTS')]),
  );
  at(keep).push(
    guide
      ? statement('consent-guide', [GUIDE_SENTENCE.replace(` ${GUIDE_LINK_TEXT} explains how.`, ' '), { link: guide, text: GUIDE_LINK_TEXT }, ' explains how.'], ['env:SITE_DEPLOYMENT_GUIDE_URL', k('GUIDE_SENTENCE')])
      : statement('consent-guide', [NO_GUIDE_SENTENCE], ['env:SITE_DEPLOYMENT_GUIDE_URL', k('NO_GUIDE_SENTENCE')]),
  );
  // S4 W2c (C5 = A, B5): the class table, then its key (S39, S40). Its statements sit in the section's list in reading
  // order too, so every reader of the text reads them.
  if (flows === null) {
    sections[PRIVACY_CONSENT_SECTIONS.indexOf(each)].statements = [
      statement('source-table-unavailable', [INVENTORY_UNAVAILABLE_TEXT.section], [k('INVENTORY_UNAVAILABLE_TEXT'), FLOWS_TRACE]),
    ];
  } else {
    const table = sourceTable(flows);
    at(each).push(table.heads, ...table.rows.flatMap((r) => [r.row, r.more, ...r.lines]));
    at(each).push(statement('source-table-key', [PRIVACY_SOURCE_TABLE.key.join(' ')], [k('PRIVACY_SOURCE_TABLE'), k('NOT_STATED_DEFINED'), k('NOT_READ_DEFINED')]));
    sections[PRIVACY_CONSENT_SECTIONS.indexOf(each)].table = table;
  }
  if (repo !== null) {
    at(changes).push(
      statement('consent-changelog', ['The log: ', { link: `${repo.replace(/\/$/, '')}/blob/HEAD/${FLOWS_CHANGELOG_PATH}`, text: FLOWS_CHANGELOG_PATH }, '.'], [...CODE_REPO_TRACES, c('FLOWS_CHANGELOG_PATH')]),
    );
  }
  if (operatorStatesNoTraining()) {
    sections.splice(PRIVACY_CONSENT_SECTIONS.indexOf(changes), 0, {
      id: 'consent-endpoint',
      heading: PRIVACY_ENDPOINT_HEADING,
      statements: [statement('consent-endpoint', [PRIVACY_ENDPOINT_SENTENCES.join(' ')], ['env:SITE_OPERATOR_STATES_NO_TRAINING', k('PRIVACY_ENDPOINT_SENTENCES')])],
    });
  }
  return sections;
}

/**
 * Every section of the page, for this instance as configured now. `analytics`
 * is passed in rather than read: it is a build-time value the caller reads by
 * literal name, as the root layout does, so the page and the tag agree.
 * `canAsk` (S4 W2 final words round, G14 C) is whether this site can ask at the
 * pause, which the page reads at render as the consent route does (`canAsk` over
 * the routing mode and `decisionStoreFromEnv`); absent, the page is a site that
 * cannot ask. This module reads the mode only inside the store's entry
 * (`consent-pause-privacy-text.test.ts`, criterion 6 (B)).
 */
export function buildPrivacySections(analytics: AnalyticsConfig | null, options: { canAsk?: boolean } = {}): PrivacySection[] {
  const sections: PrivacySection[] = [
    { id: 'basis', heading: 'How this page is written', statements: [statement('basis', [PAGE_BASIS], [c('PAGE_BASIS')])] },
    { id: 'who', heading: 'Who runs this site', statements: whoRunsThis() },
    { id: 'use', heading: 'Using the site', statements: signInAndLimits() },
    ...consentSections(analytics, options.canAsk === true),
    { id: 'links', heading: 'What connects your activity to you', statements: whatLinksActivity() },
    { id: 'stored', heading: 'What the site keeps', statements: [...whatIsStored(), ...analyticsMemory(analytics)] },
    { id: 'recipients', heading: 'Who receives what', statements: recipients(analytics) },
    { id: 'limits', heading: 'What this page cannot tell you', statements: cannotTell() },
  ];
  return sections.filter((section) => section.statements.length > 0);
}
