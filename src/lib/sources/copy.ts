/**
 * The consent texts (R6 W3, #632): the privacy page's consent sections, the
 * first-consent card, and the local-only offer both of them make.
 *
 * The texts are the owner's, ruled at R6 G7 on 2026-10-20 (#632 comment
 * 6297423813, rulings T1-T14 and S2). They began as the research's §3 texts
 * ("Consent and Privacy Wording for an Open-Data AI Question Site: Research,
 * Critique and Paste-Ready Rewrites", sha256 41bec744…5042) with the
 * contract's amendment 1 (#632 comment 6281125002) applied: D1's withdrawal
 * sentence, D2's scoped notice sentence, D3's endpoint statement, D4's order,
 * and the corrections to fact 4 (where to withdraw) and fact 5 (the re-ask
 * list is not complete).
 *
 * WHAT RENDERS ONLY WHEN CONFIGURED (amendment 1, correction 5). A text that
 * would be false on an instance that lacks the thing it describes is its own
 * export, and its surface renders it only when the instance has it:
 *   - "on your account" and "your dashboard" (a database, `DATABASE_URL`);
 *   - D2's notice sentences (a database);
 *   - the card's line on what Allow enables: a list where the site can ask at
 *     the pause, a count where it cannot (S4 W2c);
 *   - D3's endpoint statement (`SITE_OPERATOR_STATES_NO_TRAINING`).
 * The rest is the same on every instance.
 *
 * The surfaces render these strings as they are; the tests read the rendered
 * output against them (`src/components/sources/*.test.ts`,
 * `src/app/(app)/privacy/privacy-consent-items.test.ts`).
 */

// --- Text 3: the local-only offer ---

/** The offer itself, with or without a guide. */
export const LOCAL_ONLY_OFFER = 'You can also run this whole system on your own computer, with your own model and data sources.';

/** After the offer, when `SITE_DEPLOYMENT_GUIDE_URL` names the guide: the sentence, its link text. */
export const GUIDE_SENTENCE = 'The deployment guide explains how.';
export const GUIDE_LINK_TEXT = 'deployment guide';

/** After the offer, when no guide is named (D10 = A). */
export const NO_GUIDE_SENTENCE = 'This site does not name a deployment guide.';

// --- The Sources panel ---

/**
 * What not answered yet means, in literal words (Q1), where a question cannot stop to ask. Drafted in S4 W2a fix round
 * 1 by the ruled pairs (Ask first to "Not answered yet", as S86 has it; On to enabled), for the words check; it was
 * "Ask first: nothing is sent to this source until you turn it On.".
 */
export const ASK_FIRST_MEANS = 'Not answered yet: nothing is sent to this source until you enable it.';
/**
 * Under a source not answered yet, whose control shows neither button pressed, where a question can stop to ask
 * (`SOURCE_ROUTING=in-loop` with the decision store): S86 as ruled (S4, npstorey/civic-ai-tools#335; C1 = A,
 * C9-L = A; DR-8 A), in place of card F's item 54 words. Settings and the picker render it only there, through
 * `SourceRow`.
 */
export const ASK_FIRST_MEANS_WITH_PAUSE = 'Not answered yet: the site asks before it uses this source.';

/**
 * The panel's heading, and its lead sentence ("About these settings", first). The lead is drafted in S4 W2a fix round
 * 1 by the ruled pairs (On to enabled, Off to disabled; "not answered yet" is a condition, not a setting, DR-8 A), for
 * the words check; it was "Set each data source to On, Ask first or Off. …". The owner's gate (OA-1379, G01 B) gave it
 * the button verbs, Enable and Disable.
 */
export const PANEL_HEADING = 'Data sources';
export const PANEL_LEAD = 'Enable or disable each data source. Your choice applies from your next question.';

/**
 * The panel's lead before a consent is given (R9 P2, #661): the states Allow
 * will write, counted, then what the reader can do. `lead` + the groups +
 * `end`, then `after`; each group is a count in words and its state, a group
 * with none left out, the first group named carrying "source" or "sources",
 * the groups joined by `join` (`panelLeadBeforeConsent`). The counts are the
 * states the panel shows: the defaults, the reader's changes, or the stored
 * states on a re-ask. It replaces "Allow uses these settings. After you allow,
 * you can change each one here." (UX pass row 2(a)).
 */
export const PANEL_BEFORE_CONSENT = {
  lead: 'These are the settings Allow will use: ',
  join: ', ',
  end: '.',
  after: 'Set them now, or change them after you allow.',
} as const;

const COUNT_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'] as const;

/** The lead before a consent, for these counts; empty when there is no source to count. */
export function panelLeadBeforeConsent(counts: { on: number; askFirst: number; off: number }): string {
  // S4 W2a fix round 1: the states by the ruled pairs (`STATE_WORDS`), drafted for the words check; Allow, the card's
  // button, keeps its word.
  const groups = ([[counts.on, STATE_WORDS.on], [counts.askFirst, STATE_WORDS['ask-first']], [counts.off, STATE_WORDS.off]] as const).filter(([n]) => n > 0);
  if (groups.length === 0) return '';
  const named = groups.map(([n, state], i) => {
    const count = n < COUNT_WORDS.length ? COUNT_WORDS[n] : String(n);
    return i === 0 ? `${count} ${n === 1 ? 'source' : 'sources'} ${state}` : `${count} ${state}`;
  });
  return `${PANEL_BEFORE_CONSENT.lead}${named.join(PANEL_BEFORE_CONSENT.join)}${PANEL_BEFORE_CONSENT.end} ${PANEL_BEFORE_CONSENT.after}`;
}

/** Each row's drawer (R9 P2, design principle 8): its summary; the reach, logs and currency lines open under it. */
export const PANEL_ROW_MORE = 'More about this source';

/** The panel's link to the privacy page (T12). */
export const PANEL_PRIVACY_LINK = 'Where a question can go, in full';

/**
 * After a successful state change, under that source's control, as a status
 * line (UX pass row 5): the source's reader name + `middle` + the state's label
 * + `end`, e.g. "NYS Open Legislation is now Off. This applies from your next
 * question." The row's "Set <State> since <date>." follows on the same line.
 */
export const PANEL_STATE_CHANGED = { middle: ' is now ', end: '. This applies from your next question.' } as const;

/**
 * A stored state in words (S4 W2a fix round 1, the ruled pairs: On to enabled, Off to disabled, Ask first to "not
 * answered yet", as S86 has it), drafted for the words check: the row's confirmation ("{name} is now enabled. …"),
 * the lead before a consent, and the since line.
 */
export const STATE_WORDS = { on: 'enabled', 'ask-first': 'not answered yet', off: 'disabled' } as const;

/** The panel's since line, drafted in S4 W2a fix round 1 ("Enabled since <date>."); it was "Set On since <date>.". */
export function sinceLine(state: keyof typeof STATE_WORDS, since: string): string {
  const word = STATE_WORDS[state];
  return `${word.charAt(0).toUpperCase()}${word.slice(1)} since ${since}.`;
}

/**
 * Under a source's control, as a status line, when its change was refused because the signed-out reader's cookie is
 * full (S4 W1, npstorey/civic-ai-tools#335 A2; C4 = A, words S24 and S25 as ruled): `refused` always; `signIn` after
 * it on a site that keeps consents on accounts (the consent route's `accounts`). The control shows the stored state
 * again. The consent endpoint's refusal carries `refused` as its `error`.
 */
export const COOKIE_FULL_TEXT = {
  refused: 'This change was not saved. Your settings are kept in a cookie, and it is full.',
  signIn: 'If you sign in, your settings are kept on your account instead.',
} as const;

/**
 * In the Settings overlay, under its lede, as a status line, on the one read
 * that kept a consent given signed out on the account (R9 P4, #662; D5 = A of
 * the UX pass); it moved there from the Sources panel when the panel was
 * removed (UX-2 P4b, #729 comment 6728493444). Ruled as written (reading A):
 * the lede, the controls and the account block beside it say how to change
 * the choice. Renders only for a consent kept on an account, which exists
 * only with a database.
 */
export const PANEL_KEPT_ON_ACCOUNT = 'Your choice is now kept on your account.';

// --- The Settings overlay (UX-2 P4b) ---

/**
 * The overlay at `/settings` and the pointers to it, in the research check's
 * words (UX-2 research check 2, R1 = A; the first check's X22a, X22b and X22d):
 *   - `heading`: X22a/X22b, "Settings";
 *   - `ledeWithAccount`: X22b's signed-in lede; `ledeCookie`: item 19's, for a
 *     consent kept in the cookie (signed out, or an instance with no accounts);
 *   - `tabs`: item 45's "Data sources" and items 6-7's "About these settings";
 *   - `search`: item 17, the search field's accessible name; `noMatch`: item
 *     22; the count line is `sourcesShownLine`, item 24;
 *   - `aboutKeptWithAccounts` and `aboutKeptWithoutAccounts`: item 43, new
 *     words for "About these settings", where `KEPT_*`'s "named below" would
 *     name nothing (L6); the privacy page keeps `KEPT_*`;
 *   - `link`: item 10, "Data source settings", every pointer's link text;
 *   - `tabSentence`: item 41's X22d, the dashboard's Sources tab, whose link is
 *     `link`.
 */
export const SETTINGS_TEXT = {
  heading: 'Settings',
  ledeWithAccount: 'Your data sources and your consent, kept on your account. A change applies from your next question.',
  ledeCookie: 'Your data sources and your consent, kept in a cookie for this browser session. A change applies from your next question.',
  /** S4 W2d: `analytics` is S75, the third tab, between the two (NC = C; the seat's P1, hub #335 comment 7255884183). */
  tabs: { dataSources: 'Data sources', analytics: 'Analytics', about: 'About these settings' },
  search: 'Search data sources',
  /** S6 B3, R1 = A: B3-L1, the search field's placeholder in Settings and the picker; `search` stays its accessible name. */
  searchHint: 'Search by name or place',
  noMatch: 'No data source matches.',
  /** FIX-1 D9 = A, N2 (website #786 item 4): in the list's place when `/api/flows` could not be read. Opening Settings reads it again. */
  notLoaded: 'Data sources could not be loaded just now, so none are listed. Close Settings and open it again to try again.',
  aboutKeptWithAccounts: 'If you are signed in, your consent is kept on your account. If not, it is kept in a cookie until this browser session ends. The privacy page names the cookie.',
  aboutKeptWithoutAccounts: 'Your consent is kept in a cookie until this browser session ends. The privacy page names the cookie.',
  link: 'Data source settings',
  tabSentence: 'Your data sources are set in Data source settings.',
} as const;

/**
 * S6 B3, R4: B3-L27, the words where a page, or a section of one, cannot be shown because the source inventory failed
 * its integrity check. `/privacy` replaces its one section that reads the inventory with `section` (its catch, in
 * `privacy-facts.ts`); the static pages fail their build instead, so `page` has no caller at this branch.
 */
export const INVENTORY_UNAVAILABLE_TEXT = {
  page: "This page cannot be shown, because this site's list of data sources did not pass its check. It stays unavailable until the site is updated.",
  section: "This section cannot be shown, because this site's list of data sources did not pass its check. It stays unavailable until the site is updated.",
} as const;

/**
 * S6 B3-1 (card 1 = A), the place filter's words in Settings and the picker: W101, the row's accessible name, and W102
 * to W106, its five choices, keyed by the choice (`PLACE_CHOICES` in `source-search.ts`).
 */
export const PLACE_FILTER_TEXT = {
  label: 'Filter data sources by place',
  choices: {
    all: 'All places',
    local: 'City or county',
    state: 'State',
    federal: 'Federal',
    multiple: 'More than one place',
  },
} as const;

/**
 * S7 W1 (npstorey/civic-ai-tools#371), the topic filter's words in Settings and the picker, as the owner ruled them: the
 * menu's accessible name, its first choice, the label of a source that covers many topics, and each topic's name, keyed
 * by the inventory's category code.
 */
export const TOPIC_FILTER_TEXT = {
  label: 'Filter data sources by topic',
  all: 'All topics',
  general: 'Covers many topics',
  names: {
    '311-service-requests': '311 service requests',
    'budget-finance': 'Budget and finance',
    demographics: 'Demographics',
    'economy-labor': 'Economy and labor',
    education: 'Education',
    elections: 'Elections',
    environment: 'Environment',
    'government-operations': 'Government operations',
    health: 'Health',
    housing: 'Housing',
    inspections: 'Inspections',
    'law-rules': 'Laws and rules',
    legislation: 'Legislation',
    'payroll-workforce': 'Payroll and workforce',
    'permits-licensing': 'Permits and licensing',
    'property-land': 'Property and land',
    'public-notices': 'Public notices',
    'public-safety': 'Public safety',
    'spending-contracts': 'Spending and contracts',
    transportation: 'Transportation',
  },
} as const;

/** Item 24: how many of the configured sources a search leaves. */
export function sourcesShownLine(shown: number, total: number): string {
  return `${shown} of ${total} sources shown`;
}

// --- Settings' groups and each source's control (S4 W2a, npstorey/civic-ai-tools#335) ---
//
// The words are the taken forms of the owner's rulings of 2026-11-24 (C1 = A, C2 = B, C3-ALL = A, C6 = B, C9-L = A),
// byte for byte; where a form carries a count, the count is the site's (`countInWords`, as the lead counts).

/** A count as the site writes it: in words up to twelve, in digits above. */
export function countInWords(n: number): string {
  return n < COUNT_WORDS.length ? COUNT_WORDS[n] : String(n);
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * A source's control (S109, S118; P-1 = A, C9-L = A): two equal buttons, Enable and Disable, the one set drawn
 * pressed, each keeping its word; `name` is the control's accessible name.
 */
export const SOURCE_CONTROL_TEXT = {
  enable: 'Enable',
  disable: 'Disable',
  name: (source: string) => `${source}: Enable or Disable`,
} as const;

/** S10 (C2 = B): under the control of a source set on its own, in a group of two or more. */
export const SET_ON_ITS_OWN_LINE = 'Set on its own: the group\'s control leaves it as it is.';

/** S11 (C2 = B): "About these settings", after the tab's first sentence. */
export const ABOUT_SET_ON_ITS_OWN = 'A source set on its own follows its group again once you set the group to that source\'s setting.';

/** S96 (C3-ALL = A): Settings' button above the groups. */
export const ENABLE_ALL_SOURCES = 'Enable all data sources';

/** S97 (C3-ALL = A): the status line after "Enable all data sources", for the configured count. */
export function enableAllDoneLine(total: number): string {
  return `All ${countInWords(total)} data sources are now enabled, including any you disabled. A source added later is not enabled until you enable it. This applies from your next question.`;
}

/** S4 W4-B (K2 = A): Settings' button beside "Enable all data sources", shown only while a consent is in force. */
export const DISABLE_ALL_SOURCES = 'Disable all data sources';

/**
 * S4 W4-B (K2 = A): the status line after "Disable all data sources", for the configured count, in the three forms S4 W4
 * fix round 2 builds (K2-S = A, the seat's ruling 7396680953): one source, two, and three or more.
 */
export function disableAllDoneLine(total: number): string {
  const rest = 'No question is sent while every data source is disabled. This applies from your next question.';
  if (total === 1) return `This site's one data source is now disabled. ${rest}`;
  if (total === 2) return `Both data sources are now disabled. ${rest}`;
  return `All ${countInWords(total)} data sources are now disabled. ${rest}`;
}

/** The states a group's line counts. */
export interface GroupCounts {
  on: number;
  askFirst: number;
  off: number;
}

/**
 * A group's words (C1 = A; C2 = B), for a group of two or more sources reached through one server, named by
 * `groupName` (S42, `source-name.ts`):
 *   - `count` (S1), after the group's name;
 *   - `sets` (S2), under the group's control; a group of two reads "both", and its first sentence names the
 *     exception only when one of the two is set on its own, and says it sets neither when both are;
 *   - `controlName` (S3), the control's accessible name;
 *   - `statesLine` (S4), under the control when it shows neither button pressed: the lead's order with no clause
 *     while the group's rows show, and on a closed group (above twelve) the sources not answered yet last, with
 *     S86's condition where the site can ask;
 *   - `disclosure` (S5), the summary that opens the rows of a group of more than twelve;
 *   - `changed` (S6, S7, S8), the status line after a change that was saved.
 */
export const GROUP_TEXT = {
  count: (n: number) => `${countInWords(n)} sources`,
  sets: (n: number, own: number) => {
    // A group of two with both set on their own: the control sets neither, and says so (the owner's gate, OA-1379,
    // G04 B). The one-set form and the larger groups' form are S2's.
    const first = n === 2
      ? (own === 1 ? 'Sets both, except one set on its own.' : own === 2 ? 'Both are set on their own, so this sets neither.' : 'Sets both.')
      : `Sets all ${countInWords(n)}, except any set on its own.`;
    return `${first} A source set on its own keeps its own setting.`;
  },
  controlName: (group: string, n: number) => `${group}: Enable or Disable, ${n === 2 ? 'for both' : `for all ${countInWords(n)}`}, except any set on its own`,
  statesLine: (counts: GroupCounts, rowsShown: boolean, canAsk: boolean): string => {
    const order: Array<[number, string]> = rowsShown
      ? [[counts.on, 'enabled'], [counts.askFirst, 'not answered yet'], [counts.off, 'disabled']]
      : [[counts.on, 'enabled'], [counts.off, 'disabled'], [counts.askFirst, 'not answered yet']];
    const named = order
      .filter(([n]) => n > 0)
      .map(([n, state], i) => (i === 0 ? `${capital(countInWords(n))} ${n === 1 ? 'source' : 'sources'} ${state}` : `${countInWords(n)} ${state}`));
    if (named.length === 0) return '';
    const clause = !rowsShown && canAsk && counts.askFirst > 0 ? `: the site asks before it uses ${counts.askFirst === 1 ? 'it' : 'them'}` : '';
    return `${named.join(', ')}${clause}.`;
  },
  disclosure: (n: number) => `The ${countInWords(n)} sources in this group`,
  /**
   * After a group's change was saved: `changed` sources now hold `state`; `left` set on their own to another setting
   * were left as they are. `reached` is the group's phrase after "sources", "reached through Socrata".
   */
  changed: (changed: number, left: number, reached: string, state: 'enabled' | 'disabled') => {
    if (changed === 0) return 'Nothing changed. Each source in this group is set on its own. Change each one on its own row.';
    const now = `${capital(countInWords(changed))} ${changed === 1 ? 'source' : 'sources'} ${reached} ${changed === 1 ? 'is' : 'are'} now ${state}.`;
    const kept = left === 0 ? '' : ` ${capital(countInWords(left))} set on ${left === 1 ? 'its' : 'their'} own ${left === 1 ? 'was' : 'were'} left as ${left === 1 ? 'it is' : 'they are'}.`;
    return `${now}${kept} This applies from your next question.`;
  },
} as const;

/** The overlay's address: served on both hosts (S1); every pointer opens it with a client-side link. */
export const SETTINGS_HREF = '/settings';

/**
 * The overlay opened on its Analytics tab (S4 W2d; NE-2 A's link target, as drawn): where S51, S81, S58 and S78's
 * "Data source settings" lead. A direct load renders on the tab; a client-side link is intercepted over the page.
 */
export const SETTINGS_ANALYTICS_HREF = '/settings?tab=analytics';

// --- The analytics notice and the Analytics tab (S4 W2d, npstorey/civic-ai-tools#335) ---
//
// The taken words (`w2-words.md`, S66 and S75; `w2-words2.md`, "The analytics notice", "Settings, the Analytics tab").
// `holder` is the holder the statement in force names for its analytics recipient ("Plausible", "Google"); `service`
// is the service's name as the privacy page gives it ("Plausible", "Google Analytics"). Neither is a fixed string here
// (criterion N3): each row printed with "{holder}" takes the holder, each printed with the service's own name takes
// `service`. The owner's gate (OA-1379, G18 B) moved S50, S56, S68 and S140 to the service, so one recipient has one
// name on the notice and on the tab; on a Plausible site the two names are one.

/**
 * The possessive of a name (the owner's gate, OA-1379, G19 A): an apostrophe alone after a name ending in "s"
 * ("Google Analytics'"), otherwise "'s" ("Plausible's"). G13's dashboard sentence and G20's sentence both take it.
 */
export function possessive(name: string): string {
  return name.endsWith('s') ? `${name}'` : `${name}'s`;
}

/**
 * The notice (NE-2 A; NA-2 B). Every service takes the asking form since S4 W4 (K1 = B), whether or not it sets a cookie;
 * the telling form is kept and taken by no service.
 */
export const ANALYTICS_NOTICE_TEXT = {
  /** S145: its heading and accessible name. */
  heading: 'Site analytics',
  /** S49 (telling). */
  tells: (holder: string) => `Your browser sends the address of each page you visit on this site to ${holder}, an analytics service.`,
  /** S50 (asking); the service (G18 B). */
  asks: (service: string) => `May your browser send the address of each page you visit on this site to ${service}, an analytics service that counts visits?`,
  /** S81 (asking, before the buttons); `link` is the link. */
  change: 'You can change your answer about analytics in Data source settings.',
  /** S54, S55 (asking). */
  allow: 'Allow analytics',
  dontAllow: "Don't allow analytics",
  /** S53 (both). */
  hide: 'Hide this message',
  /** S132[2] (asking, beside S53, before an answer only). */
  hideMeans: (service: string) => `If you hide this message, nothing is sent to ${service}.`,
  /** S59 (telling). */
  turnOff: 'Turn analytics off',
  /** S51 (telling): the link into Settings; also the link text inside S81, S58 and S78. */
  link: 'Data source settings',
  /** S52, in the owner's words. */
  privacy: 'Full privacy page',
  /** S60 (telling, after S59); "at this address" (G23 B): each of a site's two addresses keeps its own answer. */
  offDone: (holder: string) => `Analytics is off at this address in this browser. Nothing is sent to ${holder} from the next page you open.`,
  /** S56 (asking, after S54); the service (G18 B). */
  allowDone: (service: string) => `You chose Allow analytics. Your browser will send the address of each page you visit on this site to ${service}.`,
  /** S150[2] (asking, after S55). */
  dontAllowDone: (service: string) => `You chose Don't allow analytics. Nothing is sent to ${service}.`,
  /** S58 (both, after an answer). */
  changeDone: 'You can change this in Data source settings.',
} as const;

/** What each service says of itself (S133; NC-W B): keyed by service, so a service with no sentence fails the type check. */
export const ANALYTICS_SERVICE_SAYS: Readonly<Record<'plausible' | 'google-analytics', string>> = {
  plausible: 'Plausible says it sets no cookies and stores no raw network address.',
  'google-analytics': 'Google says it receives the page address and your network address. It also says it sets a cookie in your browser to tell visitors apart.',
};

/** The Analytics tab (NC-W B; NC-S = B, the control in the source buttons' style). */
export const ANALYTICS_TAB_TEXT = {
  /** S66: the block's heading. */
  heading: 'Site analytics',
  /** S68 (asking): the block's first sentence, naming the service (G18 B); the telling block takes S49 (`ANALYTICS_NOTICE_TEXT.tells`). */
  asks: (service: string) => `If you allow analytics, your browser sends the address of each page you visit on this site to ${service}, an analytics service.`,
  /** S140: form 2 (telling) and the "if you allow analytics" branch (asking), naming the service (G18 B). */
  title: (form: 'tells' | 'asks', service: string) =>
    `A published record's address includes its title, so ${form === 'tells' ? 'while analytics is on' : 'if you allow analytics'}, the title of any record you open reaches ${service} too.`,
  /** S143[2] and S153 (telling). */
  on: 'On',
  off: 'Off',
  tellsName: 'Site analytics: On or Off',
  /** S143[1] and S69 (asking). */
  allow: 'Allow',
  dontAllow: "Don't allow",
  asksName: "Site analytics: Allow or Don't allow",
  /** S73, S74 (telling): the status lines after a change. */
  offDone: (holder: string) => `Analytics is now off. Nothing is sent to ${holder} from the next page you open.`,
  onDone: 'Analytics is now on.',
  /** S152[2] (asking): while unanswered, or after the notice was hidden unanswered. */
  unanswered: (service: string) => `You have not answered, so nothing is sent to ${service}.`,
  /** S70, S151[3] (had allowed), S151[4] (never had) (asking). */
  allowDone: 'Analytics is now allowed.',
  dontAllowDoneAfterAllow: (service: string) => `Analytics is now not allowed. Nothing is sent to ${service} from the next page you open.`,
  dontAllowDone: (service: string) => `Analytics is now not allowed. Nothing is sent to ${service}.`,
  /**
   * G20 A (the owner's gate, OA-1379), after S151[3], on a site whose service sets cookies (Google Analytics): its
   * cookies were expired by that "Don't allow" (R6). The possessive is G19 A's.
   */
  cookiesRemoved: (service: string) => `${possessive(service)} cookies in this browser for this site were removed.`,
  /** S67 (telling) and S144 (asking): the block's last sentence; `privacyLink` is the link inside each. S67 names the service (G22 B). */
  tellsPrivacy: (service: string) => `The privacy page gives what ${service} says it keeps, and how to object.`,
  asksPrivacy: (service: string) => `The privacy page names ${service} and reports what it says.`,
  privacyLink: 'privacy page',
} as const;

// --- What a holder keeps, when only this site's operator can say (T11) ---

/** The one phrase: the card's endpoint row and `keepsText`'s default both read it. */
export const KEPT_FOR_OPERATOR = "what it keeps is for this site's operator to state";

// --- Text 2: the first-consent card ---

/**
 * The card as the owner ruled it (UX-2 P4b; #729 comment 6727853028: D1 = A,
 * D2 = A with the owner's note, D3 = A, D4 = A), as S4 W2c moves it
 * (npstorey/civic-ai-tools#335). In render order: the heading, a question
 * (`heading`, the card's accessible name); while the statement loads, the
 * loading line; the two buttons, "Allow" and `decline` (item 8); `effect`;
 * then the line on what Allow enables (`FIRST_ALLOW_TEXT`: S138 and S139 on a
 * site that can ask, S44 on one that cannot; C7 C, G0-3 = A); `changeLine`,
 * whose "Data source settings" is the link to the Settings overlay
 * (`settingsLink`); the privacy page's link (`fullStatement`); then,
 * unchanged, the cookie sentence (`CARD_COOKIE_*`). NB-2 C removed the
 * analytics line (S65): the load notice, Settings and the privacy page carry
 * it. The privacy page carries the full statement, so the card states no more
 * than this; after "Don't allow" the form says what happened
 * (`DONT_ALLOW_LINE`). `sentences` lists every sentence the card renders on
 * every instance besides the heading, in order, for the tests.
 */
/**
 * D1 = A's heading, moved by W3 = A with S85 (7174277380 item 4): drafted by S4 W2c for the words check, the pair "the
 * model service" to "the AI provider" applied with the heading's own article. It was "Allow this site to send your
 * question to a model service?".
 */
const CARD_HEADING = 'Allow this site to send your question to an AI provider?';
const CARD_FULL_STATEMENT = 'The privacy page has the full statement.';

/** S85 (C7-S = C; moved by W3 = A): what Allow does, below the buttons. */
const CARD_EFFECT = 'Allow sends your question to the AI provider. It sends the searches the AI writes to data sources that are enabled or that you enable when asked.';

/** S107 (C7-S = C): the one line that names where to choose or withdraw, on every site; its "Data source settings" is the link. */
const CARD_CHANGE_LINE = 'Choose which data sources to enable, or withdraw consent, in Data source settings.';

/**
 * Fact 10's effect as the privacy page's "How consent works" states it: item
 * 37's words, byte for byte (items 38/49). Its own literal since the card's
 * words were ruled apart from it (UX-2 P4b): the privacy page does not move.
 * Moved by S4 W2 fix round 2 (7263794041): the second sentence, drafted, for the owner at W2's gate; it named a
 * setting Settings no longer offers. The owner's gate (OA-1379, G16 B) gave it the pause's button, "Enable", which
 * also covers a choice that could not be saved. The privacy page is its only reader.
 */
const ALLOW_EFFECT = "Allow: your question is sent to the AI provider. A data source is used only if it is enabled, or if you choose Enable when asked. Don't allow: nothing is sent. You are asked again when you send a question.";

/**
 * The privacy page's sentence on what the first Allow enables (the owner's gate, OA-1379, G14 C), in "How consent
 * works" right after `ALLOW_EFFECT` (`after`), only on a site that can ask, with the names of the sources in
 * `FIRST_ALLOW_ENABLES` this site configures. No such source: no sentence. It is the page's own text, outside the
 * versioned flows statement.
 */
export const PRIVACY_FIRST_ALLOW = {
  after: ALLOW_EFFECT,
  sentence: (names: readonly string[]): string => {
    if (names.length === 0) return '';
    const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    return `On this site, your first Allow also enables ${countInWords(names.length)} data ${names.length === 1 ? 'source' : 'sources'}, ${list}.`;
  },
} as const;

/**
 * Item 9: the pause's third button at twelve or fewer configured sources (never on the card, S3). S4 W2b: S96 (C3 = A,
 * C3-ALL = A; DR-7 B), the words of Settings' button, which sets the same thing.
 */
export const ALLOW_ALL_SOURCES = ENABLE_ALL_SOURCES;

export const CONSENT_CARD = {
  /** D1 = A: the heading, a question, and the card's accessible name. */
  heading: CARD_HEADING,
  /** T6, the link to the privacy page (D4 = A). */
  fullStatement: CARD_FULL_STATEMENT,
  /** D2 = A, below the two buttons. */
  effect: CARD_EFFECT,
  /** ASK1 = A, D3 = A. */
  changeLine: CARD_CHANGE_LINE,
  /** Item 8, the decline button. */
  decline: "Don't allow",
  /** Item 10: the change line's link text. */
  settingsLink: SETTINGS_TEXT.link,
  sentences: [CARD_EFFECT, CARD_CHANGE_LINE, CARD_FULL_STATEMENT],
} as const;

/**
 * Fact 4 (Q7, amendment 1 correction 3): the privacy page's statement of where to withdraw, with a database, and
 * without one. Item 40 (X2c) makes them one sentence, since the Settings overlay opens signed out too and offers
 * "Withdraw consent to send questions to the AI provider" (K2-L = a) whenever a consent is in force.
 */
export const WITHDRAW_WITH_ACCOUNTS = 'To withdraw consent, open Data source settings.';
export const WITHDRAW_WITHOUT_ACCOUNTS = WITHDRAW_WITH_ACCOUNTS;

/**
 * The card's line on what Allow enables, after its effect sentence (S4 W2c, npstorey/civic-ai-tools#335; the second
 * sitting's C7 C and G0-3 = A). The states it counts are the ones Allow writes (`panelStates`): the site's defaults,
 * the reader's changes in Settings before a consent, or the stored states on a consent asked again.
 *   - `lead` (S138), on a site that can ask: before the names of the sources Allow will enable, one to a line. With
 *     `core` (S4 W4-B, K6 = A; fix round 1, F-1), only where the list is exactly the first-Allow sources this site
 *     configures (`isFirstAllowSet`, `first-allow.ts`), the "core" forms. Any other list, as on a consent asked again,
 *     after a change in Settings, or a subset of that set, takes S138's ruled form, as at main 587183a: S138[2] for two,
 *     and the form for one source drafted by S4 W2c. None: no line.
 *   - `portals` (S139), after the list: the directory's counts of the portal lists for Socrata and CKAN, each only
 *     when Allow enables its source. S139[2] is the ruled form for both; the form for Socrata alone is S139[1]'s
 *     words, and the form for CKAN alone is drafted, each for the words check and the owner's gate. Neither: no line.
 *   - `count` (S44), on a site that cannot ask: `k` of the `n` configured sources. S44[1] and S44[2] are its taken
 *     forms; the forms for every source and for none are its note's (7227200022 item 2).
 */
export const FIRST_ALLOW_TEXT = {
  // S4 W4-B, K6 = A: "core" (the owner's word for the sources the first Allow enables), only over that set (F-1).
  lead: (k: number, core: boolean): string =>
    core
      ? (k === 1 ? 'Allow also enables this core data source:' : `Allow also enables these ${countInWords(k)} core data sources:`)
      : (k === 1 ? 'Allow also enables this data source:' : `Allow also enables these ${countInWords(k)} data sources:`),
  portals: (socrata: number | null, ckan: number | null): string => {
    const format = (n: number) => n.toLocaleString('en-US');
    if (socrata !== null && ckan !== null) return `This site's directory lists ${format(socrata)} Socrata portals and ${format(ckan)} CKAN portals.`;
    if (socrata !== null) return `This site's directory lists ${format(socrata)} Socrata portals.`;
    if (ckan !== null) return `This site's directory lists ${format(ckan)} CKAN portals.`;
    return '';
  },
  count: (k: number, n: number): string => {
    if (k === n) return `Allow enables all ${countInWords(n)} of this site's data sources.`;
    if (k === 0) return `Allow enables none of this site's ${countInWords(n)} data sources.`;
    return `Allow enables ${countInWords(k)} of this site's ${countInWords(n)} data sources.`;
  },
} as const;

/** Below the buttons (D4 = A): where the choice is kept, with a database, and without one. */
export const CARD_COOKIE_WITH_ACCOUNTS = 'We keep your answer for this browser session in a cookie, or on your account if signed in.';
export const CARD_COOKIE_WITHOUT_ACCOUNTS = 'We keep your answer for this browser session in a cookie.';

/**
 * D3 = A: the operator's statement about the model endpoint, only when the
 * operator supplies it (`SITE_OPERATOR_STATES_NO_TRAINING`). Training only,
 * never retention. The card's endpoint row and the privacy page's "The model
 * endpoint" section say the same.
 */
export const ENDPOINT_NO_TRAINING =
  "This site's operator states that the endpoint is set to send questions only to providers that do not train on them. The site cannot read that setting.";

/** After the card's "Don't allow" (item 46): the form stays disabled for that question (Q2); a new question asks again. */
export const DONT_ALLOW_LINE = "You chose Don't allow. Nothing was sent. Edit this question or write a new one, and you will be asked again before it is sent.";

// --- D2 = A: the notice ---

/** The notice's lead, dated by the row's `updatedAt`: "Since <date>, where a question can go has changed:". */
export const NOTICE_LEAD = 'Where a question can go has changed since';
export const NOTICE_DISMISS = 'Dismiss';

// --- Text 1: the privacy page's consent sections ---

export interface PrivacyConsentSection {
  heading: string;
  /** The sentences the same on every instance. */
  sentences: readonly string[];
}

/** "How consent works": with a database, where the answer is kept. */
export const KEPT_WITH_ACCOUNTS = 'If you are signed in, we keep your answer on your account. If not, we keep it in a cookie, named below, until this browser session ends.';
export const KEPT_WITHOUT_ACCOUNTS = 'We keep your answer in a cookie, named below, until this browser session ends.';

/** "When we ask again": D2's scoped sentences, with a database; without one, the cookie's rule alone. */
export const NOTIFY_WITH_ACCOUNTS =
  'A recipient may also be removed, or say it keeps less. If your answer is kept on your account, we tell you and do not ask again. If it is kept in a cookie, we may ask again instead. ' +
  // Item 40's form (UX-2 P4b): the notices show in Data source settings only, since the Sources panel was removed
  // (#729 comment 6728493444; the clause drop W1 (relay 26) left for the panel's removal).
  'We tell you in Data source settings, until you dismiss it.';
export const NOTIFY_WITHOUT_ACCOUNTS = 'A recipient may also be removed, or say it keeps less. Your answer is kept in a cookie, so we may ask again instead.';

/**
 * "The AI provider", only when the operator supplies D3's statement (S4 W4-B, K10-24 = A: the heading was "The model
 * endpoint"). The privacy page states the fact in its own first sentence; the record's row and the flows statement keep
 * `ENDPOINT_NO_TRAINING`'s words.
 */
export const PRIVACY_ENDPOINT_HEADING = 'The AI provider';
export const PRIVACY_ENDPOINT_SENTENCES: readonly string[] = [
  "This site's operator states that the AI provider is set to send questions only to companies that do not train on them. The site cannot read that setting.",
  "This is the operator's statement only.",
];

/** The cookie, by name (Q8): what it holds. */
export const COOKIE_HOLDS = 'It holds your choices and the versions of this statement they refer to, never who you are.';

/** The definitions of "not stated" (S39) and "not read" (S40), in "What recipients keep" and under the source table. */
export const NOT_STATED_DEFINED = 'If a provider says nothing, we write "not stated."';
// CKAN-2-WEB P2 (OA-1043, M4 = A): the definition of the word the CKAN source's portal line uses.
export const NOT_READ_DEFINED = 'If we have not read a recipient\'s page, we write "not read."';

/**
 * "Each data source" as a table (S4 W2c, npstorey/civic-ai-tools#335; C5 = A, criterion B5), the taken forms byte for
 * byte. One row per group of two or more sources reached through one server, named as every surface names it
 * (`groupName`, C6 = B), and one per source alone, by its own name:
 *   - `heads` (S34), the four column heads; at 390 each row stacks, with these as its cells' labels;
 *   - `groupLines` (S36[1], S36[2]) and `aloneLine` (S36[3]), each row's closed disclosure, which opens its sources'
 *     own lines;
 *   - `sameAsGroup` (S37), in a grouped source's own line in place of its holders, when they are its group's (a
 *     source alone prints its holders, as before);
 *   - `otherHolder` (S38), after a group's holders, when a source in the group names a holder the group's line does
 *     not; that source's own line names it;
 *   - `key` (S39, S40), under the table.
 */
export const PRIVACY_SOURCE_TABLE = {
  heads: ['Group or source', 'How many sources', 'Where it runs', 'Who holds its logs, and what each says it keeps'],
  groupLines: (n: number) => `Each of the ${countInWords(n)} sources`,
  aloneLine: "This source's own line",
  sameAsGroup: 'Who holds its logs: the same as its group.',
  otherHolder: "Some sources in this group have another log holder. Each one's own line names it.",
  key: [NOT_STATED_DEFINED, NOT_READ_DEFINED],
} as const;

/**
 * S6 B3, F13 (R3 = B): the Socrata group's disclosure on `/privacy`, where the group holds generated packs. B3-L31,
 * once, after the full lines of the sources the words table describes: `before(n, packs)` + the Socrata source's
 * publisher (linked as its row links it) + `after`. Then each generated pack as B3-L32, its reader name and its
 * what-line: `packLine(name, what)`. The counts print as `countInWords` writes them (digits above twelve, so the ruled
 * line's 93 and 91).
 */
export const SOCRATA_GROUP_PACKS = {
  before: (n: number, packs: number) =>
    `Of the ${countInWords(n)} sources in this group, ${countInWords(packs)} are open data portals. This site reaches each one through the Socrata source's MCP server, a connector that `,
  after: " publishes. Who holds their logs is in this group's row. Their data is live: each of the AI's searches reaches the portal when it runs. A row fetched by its ID may be reused for up to five minutes. Each dataset updates on its own schedule.",
  packLine: (name: string, what: string) => `${name}: ${what}`,
} as const;

export const PRIVACY_CONSENT_SECTIONS: readonly PrivacyConsentSection[] = [
  {
    heading: 'How consent works',
    sentences: [
      'Before your first question, we ask once whether this site may send questions onward.',
      'Your question is not sent beyond this site before you answer.',
      ALLOW_EFFECT,
      // Item 41 (X2b). Moved by S4 W2 fix round 2 (7263794041): drafted, for the owner at W2's gate.
      'You can enable or disable each data source in Data source settings at any time.',
      'After you withdraw consent, we send no questions until you agree again. Withdrawing cannot take back a question already sent.',
    ],
  },
  {
    heading: 'When we ask again',
    sentences: [
      'Your answer covers the list of recipients as it was when you answered.',
      'We ask again when a recipient changes in a way your answer may not cover. For example: a recipient is added, a recipient says it keeps more, or a source moves to a different host.',
    ],
  },
  {
    heading: 'What recipients keep',
    sentences: [
      'For each recipient, we state what it says it keeps, and for how long when it gives a time.',
      'Where it says so on a page, we give that page and the date we read it.',
      NOT_STATED_DEFINED,
      NOT_READ_DEFINED,
      "Nobody, including this site, can check a hosted service's logging from outside.",
      'That is why there is another option.',
      LOCAL_ONLY_OFFER,
    ],
  },
  {
    heading: 'Each data source',
    // S4 W2c (C5 = A): S31[1] to S33[1], the table's lead, in place of the first sentence; the last is kept. The table
    // itself is `PRIVACY_SOURCE_TABLE`.
    sentences: [
      'Sources that share a server are listed as a group. A server is the connector this site reaches a source through. A group is the source the server belongs to, and the other sources reached through it. A source that shares no server is listed by itself.',
      "Each group's line gives how many sources it has, where it runs, who holds its logs and what they say they keep.",
      "Each source's own line gives what the source is, who publishes its server, and how current its data is. In a group, it is in the list under the group's line.",
      "Where we read the holder's own page, the logs line gives that page and the date we read it.",
    ],
  },
  {
    heading: 'Changes',
    sentences: [
      "A dated log of every change to where a question can go is kept with the site's code.",
      'You can use it to check the version your consent refers to.',
    ],
  },
];

// --- The Sources rows: what each source is, and whose connector reaches it (R6 PL) ---

/** What a source's row says beyond the flows statement (D1 = A, D2 = A). */
export interface SourceDescription {
  /**
   * What the source is, stored as it reads inside a sentence: a common word
   * lower-case ("an …", "public …", "the …"), a proper noun with its capital.
   * The panel upper-cases the first letter; the privacy page prints it as
   * stored.
   */
  what: string;
  /** The publisher of the source's connector, as the row prints it. */
  publisher: string;
  /** The connector's repository, which the publisher's name links to. */
  link: string;
  /**
   * For a pack, a source with no server of its own (NYC City Record since
   * router 0.8.0, S2-B): the source whose server reaches it. Its row's first
   * sentence names that source and that source's publisher and link
   * (`REACH_SENTENCE.throughSocrata`); `publisher` and `link` above are then
   * those of the connector its example queries are taken from
   * (`NYC_RECORD_EXAMPLES_SENTENCE`), which this site does not run.
   */
  base?: 'socrata';
  /**
   * Sentences that follow the reach sentence wherever it prints (the
   * source's row, the privacy page's row, the pause card), as they read. Two
   * sources have them: CKAN's, what a portal receives (`CKAN_PORTAL_RECEIVES`,
   * M5 = A), and U.S. Census's, the Bureau's notice (`CENSUS_NOTICE`).
   */
  afterReach?: string;
}

/**
 * What a CKAN portal receives (CKAN-2-WEB P2, the owner's M5 = A, OA-1043):
 * after the CKAN source's reach sentence, on its row, the privacy page and the
 * pause card, through `sourceRowLines`. No other source prints it.
 */
export const CKAN_PORTAL_RECEIVES = "That server sends the AI's searches and queries to the portal each one names. They are part of the web address the server requests, and can include words from your question.";

/**
 * The notice the Census Bureau's Data API terms ask of a product that uses it (npstorey/civic-ai-tools#379, D5 = A), in
 * the Bureau's own words. It prints in the site's footer (`CensusNotice.tsx`) and after the U.S. Census source's reach
 * sentence, only where the site has that source set up. A disclosure: it claims no check of the data.
 */
export const CENSUS_NOTICE = 'This product uses the Census Bureau Data API but is not endorsed or certified by the Census Bureau.';

/**
 * What the privacy page says of a hosted source's access key where the page's own sentence, "every request it makes to
 * <its hosts>", is not true of it, by source id. U.S. Census has three hosts and its key goes to one of them, for two
 * kinds of request (npstorey/civic-ai-tools#379, D3 = A).
 */
export const HOSTED_KEY_SENTENCES: Readonly<Record<string, string>> = {
  'us-census': 'This site gives it an access key, which its software sends in the web address of its requests to api.census.gov for figures and for the values a filter can take. Its other requests do not carry the key.',
};

/**
 * One entry per source with a server of its own, and one for the pack with
 * words of its own (NYC City Record), keyed by `sourceId`, pinned to the
 * manifest in force both ways (`./source-name.test.ts`: the publisher, after a leading "the ",
 * is the manifest's; the link is the address in the manifest entry's `id`,
 * Boston's excepted, whose `id` carries its endpoint). Read when a row
 * renders, never copied.
 */
export const SOURCE_DESCRIPTIONS: Readonly<Record<string, SourceDescription>> = {
  socrata: {
    // S4 W4-B, K5 = B (7388372548): the first sentence only; the reach sentence and the author's name are unchanged.
    what: 'the open-data portal software from Tyler Technologies, which many cities and states use to publish their data.',
    publisher: 'npstorey',
    link: 'https://github.com/npstorey/socrata-mcp-server',
  },
  'data-commons': {
    what: 'public statistics from government agencies and international organizations, gathered by Google.',
    publisher: 'Google',
    link: 'https://github.com/datacommonsorg/agent-toolkit',
  },
  'boston-opencontext': {
    what: "the City of Boston's open data, from data.boston.gov.",
    publisher: 'the City of Boston',
    link: 'https://github.com/CityOfBoston/OpenContext',
  },
  'nyc-charter': {
    what: "the text of New York City's Charter, Administrative Code and Rules.",
    publisher: 'BetaNYC',
    link: 'https://github.com/BetaNYC/nyc-charter-laws-rules',
  },
  'nyc-checkbook': {
    what: "New York City's spending, contracts, budget figures and payroll, as the City Comptroller publishes them on Checkbook NYC.",
    publisher: 'BetaNYC',
    link: 'https://github.com/BetaNYC/nyc-checkbook-mcp',
  },
  'nyc-record': {
    what: "notices in The City Record, New York City's official journal: procurement, public hearings and other agency notices.",
    publisher: 'BetaNYC',
    link: 'https://github.com/BetaNYC/nyc-record-mcp',
    base: 'socrata',
  },
  'nys-legislation': {
    what: "New York State's bills and the votes on them, and the State's laws, from the State Senate's Open Legislation service.",
    publisher: 'BetaNYC',
    link: 'https://github.com/BetaNYC/nys-openlegislation-mcp',
  },
  // Router 0.11.0 (CKAN-1 P3, hub #314). The `what` line is the owner's ruled words (OA-1043: M1 and M3, the whole
  // line, CKAN-2-WEB P2; M2, its first two sentences, P1b), pinned by `./ckan-description-line.test.ts`. `afterReach`
  // is M5's two sentences.
  'ckan-server': {
    what: 'an open-source platform for open-data portals. Many governments publish their data on CKAN portals. Universities and other groups run CKAN portals too. The AI chooses the portal for each request, and the record names each portal.',
    publisher: 'onData',
    link: 'https://github.com/npstorey/ckan-mcp-server',
    afterReach: CKAN_PORTAL_RECEIVES,
  },
  // The first source the inventory file names and the code list does not (npstorey/civic-ai-tools#379). The `what` line
  // is the owner's ruled words (D2), pinned by `src/components/sources/census-words-rendered.test.ts`: true of server
  // 0.9.2, which has no yearly population estimates for cities.
  'us-census': {
    what: "statistics from the U.S. Census Bureau: population, income, poverty, housing, education, commuting, health insurance coverage and business counts, for the nation, states, counties, cities, census tracts and other areas. For city populations, it has the 2000, 2010 and 2020 Census counts and American Community Survey estimates. It does not have the Census Bureau's yearly population estimates for cities, such as those for the years since 2020.",
    publisher: 'cyanheads',
    link: 'https://github.com/cyanheads/census-mcp-server',
    afterReach: CENSUS_NOTICE,
  },
};

/**
 * The reach sentence (D1 = A), in its pieces: `before` + the publisher +
 * `after` + where it runs + `end`. With no publisher stated, `unstated` + where
 * it runs + `end`.
 */
export const REACH_SENTENCE = {
  before: 'This site reaches it through an MCP server, a connector that ',
  after: ' publishes, running at ',
  unstated: 'This site reaches it through an MCP server, a connector whose publisher is not stated, running at ',
  end: '.',
  /** A pack's first sentence opens so (S2-B, R1 as ruled, D1 = A); then the Socrata entry's publisher, `after`, where it runs, `end`. */
  throughSocrata: "This site reaches it through the Socrata source's MCP server, a connector that ",
} as const;

/**
 * A generated pack's what-line (S6 B1; GB0 card 2 = B): one sentence the site writes from the pack's own fields, its
 * first place name and its portal's domain, for a pack the words table has no entry for: "<first place name> open
 * data, from <portal domain>."
 */
export function generatedPackWhat(placeName: string, portalDomain: string): string {
  return `${placeName} open data, from ${portalDomain}.`;
}

/**
 * City Record's second reach sentence (S2-B, R1 as ruled, D1 = A): `before` +
 * its entry's publisher, linked to its entry's link + `after`. The example
 * queries are the pack's guidance, taken from the connector this site ran
 * until router 0.8.0 and runs no longer.
 */
export const NYC_RECORD_EXAMPLES_SENTENCE = {
  before: ' The AI is given example queries for these notices, taken from ',
  after: "'s City Record connector, which this site does not run.",
} as const;

/**
 * Why a source was not sent this question (R6 W4, §2; W4-D2 and W4-D3, the
 * owner's approval of the eight, word for word). In order of precedence: the
 * source's last load first (the first four, then "On, not used" for any
 * other `loaded` load), then its stated reason. Read by
 * `src/lib/flows/where-it-went.ts`, and, for the stated reasons only, by
 * `src/lib/flows/source-chooser.ts` (`statedReasonWords`).
 *
 * S3-B W1 (npstorey/civic-ai-tools#318; the owner's W0 rulings, OA-870): `notSetUp` takes D7 = B's words, since the
 * reason is read on a record, possibly on another site, and now also names a pack a portal lock removes (G0-6 = A);
 * the picker keeps the earlier words for its own row (`PICKER_TEXT.notSetUp`, S6a). `notPicked` is S11 (D9 = A), the
 * reason `not-selected` on a run whose sources the reader picked: an allowed source the reader did not pick.
 */
export const WHERE_IT_WENT_REASONS = {
  // S4 W2b: C3-O = B's forms, S125[7], S125[8], S125[3], S125[4], S125[5] and S125[6] (OA-1158), on a run and on a
  // record, whenever it was made: the page reads these at render time, so the signed bytes do not move (B7).
  allowedNotUsed: 'Accepted when asked, but not used for this question.',
  /**
   * Drafted in S4 W2b fix round 1 (the seat's ruling 7239440759), for the words check: a source not enabled at the
   * start that loaded with no question put about it, on an answer about another source (a class answer, or "Enable
   * all data sources"); the record says so in `tool.load_asked: false`. "For this question" leads (the owner's gate,
   * OA-1379, G09 B): true whether or not that answer could be saved for later questions.
   */
  allowedByAnother: 'Enabled for this question by an answer about another source, but not used.',
  declined: 'Declined when asked, so not used for this question.',
  /**
   * Drafted for GR1-B part 2 (DECLINED-BY-GROUP = A, npstorey/civic-ai-tools#335): a source refused with its group
   * ("Don't enable any of the {n}") and loaded later in the run, read from the run's `loadByGroup`. Rendered by no
   * surface: `WhereItWent.tsx` does not show the sources a run did not reach. It keeps the site free of a false copy.
   * Of this list, only `off`, `notSetUp` and `notPicked` can be shown: on a `civicaitools-v2` record's page and in a
   * run's own view, for a source shown to the AI and never loaded (`../flows/source-chooser.ts`).
   */
  declinedByGroup: 'Not used for this question, because of your answer about another source in its group.',
  noAnswer: 'Not enabled: it could not be asked about, or no answer arrived in time.',
  unavailable: 'Unavailable. This site could not load it for this question.',
  onNotUsed: 'Enabled, not used for this question.',
  off: 'Disabled.',
  notAsked: 'Not enabled: not asked for this question.',
  notSetUp: 'Not set up on the site that ran this question.',
  notPicked: 'Not picked for this question.',
} as const;

/**
 * Why a source shown to the AI and never loaded was not used, where its stated reason is `not-consented` (S6 B2-5, fix
 * round 1): on a `civicaitools-v2` record's page and in a run's own view. The reason is the source's state when the run
 * began. An answer about another source may since have enabled it, refused it or asked about it, which the record does
 * not state, so the sentence speaks of the start only. `WHERE_IT_WENT_REASONS.notAsked` is not read there.
 */
export const SHOWN_NOT_ENABLED_AT_START = 'Not enabled when this question was sent.';

/**
 * The same, where the stated reason is `configured` or `selected` (S6 B3, W4; npstorey/civic-ai-tools#346): the source
 * was enabled when the run began. An answer about another source may since have disabled it, which the record does not
 * state either, so this sentence too speaks of the start. `WHERE_IT_WENT_REASONS.onNotUsed` is not read there.
 */
export const SHOWN_ENABLED_AT_START = 'Enabled when this question was sent, but not used.';

/**
 * The same source, never loaded, where a pack's calls name it as the source they went through (website #894). "Not used"
 * would be false of a server that answered them:
 *   - `usedByOne`, `usedBySeveral`: calls of one loaded pack, or of more than one, returned data through its server.
 *   - `notLoaded`: no loaded pack's call returned data, and at least one pack's call may have been sent. Either it failed
 *     (`timeout`, `unknown`, `unavailable`, or a failure this site does not know), or its pack is not loaded at the end or
 *     not on the list. It claims neither contact nor its absence: a call that timed out may have ended while shaking
 *     hands, before its request was sent.
 * `SHOWN_ENABLED_AT_START` stays where no call was sent. The owner's words.
 */
export const SHOWN_ENABLED_AT_START_AS_BASE = {
  usedByOne: 'Enabled when this question was sent. Not loaded, but requests to a loaded source went through its server.',
  usedBySeveral: 'Enabled when this question was sent. Not loaded, but requests to loaded sources went through its server.',
  notLoaded: 'Enabled when this question was sent, but not loaded.',
} as const;

/**
 * What chose a run's sources (R10 P1, #682; the anchor's D7 = A, read
 * literally). Hypotheses, read against `docs/design-principles.md` and the
 * consent research (fix round 1 applied the research check's rewrites). The
 * chooser line opens "Where this question went", and the card "Sources chosen
 * by" sits in "Model + environment"; both read the record's `routing` (on a
 * run, the trace's `analysis.routing`) and nothing else decides the method.
 *   - `inLoop`, then the three groups, each by the sources' reader names: the
 *     sources loaded; requested and not loaded, one line each with its reason
 *     in `CHOOSER_REASONS`' words; not requested. An empty group says `none`.
 *   - `notRecorded`: the record has no `routing` key (every all-sources run,
 *     and every record published before in-loop routing).
 *   - `allSources`: only for a record that states the method `all-sources`.
 *     The research-checked sentence, which replaces D7's draft by the seat's
 *     ruling (fix round 1, item 7 as amended); no record states that method
 *     today.
 *   - `unrecognized`: a method this site has no sentence for, echoed capped
 *     (`ECHO_LIMIT`). It is never read as either of the two above (a gate
 *     question).
 * Read by `src/lib/flows/source-chooser.ts`, which `WhereItWent.tsx` and the
 * three adapters render through.
 */
export const SOURCE_CHOOSER_TEXT = {
  inLoop: 'The model chose which sources to load, from those this question could use.',
  loaded: 'Loaded: ',
  askedNotLoaded: 'Requested, not loaded: ',
  neverAsked: 'Not requested: ',
  none: 'none',
  /** Between two names in a group: a name may itself hold a comma. */
  separator: '; ',
  /** Between a source requested and not loaded, and its reason, on the source's own line. */
  reasonSeparator: ' — ',
  notRecorded: 'What chose these sources is not recorded.',
  allSources: 'Every source this question could use was given to the model from the start.',
  unrecognized: (method: string) => `What chose these sources is recorded as “${method}”, a method this site does not recognize.`,
} as const;

/**
 * A loaded pack on the chooser line (S2-B D3 = A and R5 = D4 A, npstorey/civic-ai-tools#309): the source's
 * reader name, then bundle revision 3's fallback clause (`:331`, "a pack recorded as {packId}, using {the host's
 * name for the base}"; no author), in parentheses: "NYC City Record (a pack recorded as <id>, using Socrata)".
 * This site resolves no inventory, so it never names the pack or its author from one. The id is the record's,
 * whole, in code style (the seat's 6779017419). `definition` is R5's sentence, shown once after the groups and
 * only when a clause shows. Pinned by `chooser-considered-revision-4.test.ts`.
 */
export const SOURCE_CHOOSER_PACK = {
  open: ' (a pack recorded as ',
  using: ', using ',
  close: ')',
  definition: 'A pack is a source with no server of its own. Its requests go through the server of the source named after “using”, limited to what the pack fixes in advance, such as one dataset.',
} as const;

/**
 * What an in-loop record says it considered (S2-B F9, case 1; bundle revision 3 `:88`, verbatim): two sentences
 * after the in-loop sentence, when the record carries `composition.considered`. The inventory is named by its id
 * as written (this site has no name for it) with its version, both whole; a rule this site has no words for is
 * named as recorded, through `echoCapped`. Absent: no count is stated, and none is derived from `sourcesOffered`.
 * Pinned to the bundle's digest by `chooser-considered-revision-4.test.ts`.
 */
export const SOURCE_CHOOSER_CONSIDERED = {
  shown: (listed: number, total: number, inventory: string, version: string) =>
    `The model was shown ${listed} of the ${total} sources in the source inventory ${inventory} (version ${version}).`,
  /** The rule's words, by rule and rule version. */
  rules: {
    'directory-set': { '1': 'Those were the sources set up on the site that ran this question, less any turned off for it.' },
    // Bundle revision 5 `:106` (S3-B W1, B9): a run whose sources the reader picked. Pinned to the installed bundle's
    // digest by `chooser-reader-picked-revision-5.test.ts`.
    'reader-picked': { '1': 'The person who asked this question picked those sources. A picked source was left out if it was turned off, or not set up on the site that ran this question.' },
  } as Readonly<Record<string, Readonly<Record<string, string>>>>,
  unknownRule: (rule: string, ruleVersion: string) =>
    `They were chosen by a rule recorded as ${rule}, version ${ruleVersion}, which this site has no words for.`,
  /** Bundle revision 5 `:106` (S3-B W2): in place of `shown` on a record whose trace holds a search that returned a
   *  source, since such a search may have added sources after the first list, which `listed` does not count. */
  firstShown: (listed: number, total: number, inventory: string, version: string) =>
    `The model was first shown ${listed} of the ${total} sources in the source inventory ${inventory} (version ${version}).`,
} as const;

/**
 * What a `civicaitools-v2` record says where v1's words differ (S6 B2-5, hub ADR-0041), and what a run says before it is
 * published: the v2 bundle's sentences, verbatim, from `composition.sourcesOffered`, `composition.routing`,
 * `composition.considered` and `trace.selectionSpan`. The v2 bundle keeps v1's other words (`SOURCE_CHOOSER_TEXT`'s
 * in-loop sentence, `SOURCE_CHOOSER_CONSIDERED`'s counts and its two rules' words, `CHOOSER_REASONS`), which both read.
 * `../flows/source-chooser.ts` decides which a page gets, from the record's own `producerProfile`. Held to the installed
 * bundle's digest by `src/components/answer-view/selection-record-page.test.ts`.
 */
export const SOURCE_CHOOSER_V2 = {
  /** The second group: each source shown and not loaded, on its own line, with its reason and what listed it. */
  shownNotLoaded: 'Shown to the AI, not loaded: ',
  listedBy: (phrase: string) => `Listed by ${phrase}.`,
  listedByPhrases: {
    shortlist: 'what chose the first list, with no first step narrowing it',
    builder: 'a first step that narrowed the list',
    search: 'a search for sources that the AI asked for',
  } as Readonly<Record<string, string>>,
  unknownListedBy: (value: string) => `something recorded as ${value}, which this site cannot describe`,
  /** The third group: a count, never a list, then what chose the first list. */
  notShown: (notShown: number, total: number, inventory: string, version: string) =>
    `Not shown to the AI: ${notShown} of ${total} sources in the source inventory ${inventory} (version ${version}).`,
  /** After a search that returned a source, which may have shown the AI sources the first list did not hold. */
  notShownAtFirst: (notShown: number, total: number, inventory: string, version: string) =>
    `Not shown to the AI at first: ${notShown} of ${total} sources in the source inventory ${inventory} (version ${version}).`,
  notShownNone: 'Not shown to the AI: none.',
  notShownUnrecorded: 'Not shown to the AI: not recorded',
  firstListBy: (phrase: string) => `The first list of sources was chosen by ${phrase}.`,
  /** `fast-model-selection` version `1`, after the count; the second sentence only where the run offered a search. */
  narrowed: 'A first step narrowed the list before the AI began.',
  narrowedSearch: 'The AI could search for the other sources set up on the site that ran this question, less any turned off for it.',
  unknownRule: (rule: string, ruleVersion: string) =>
    `They were chosen by a rule recorded as ${rule}, version ${ruleVersion}, which this site cannot describe.`,
  /** Each rule's phrase after "The first list of sources was chosen by", by rule and rule version. */
  rulePhrases: {
    'fast-model-selection': {
      '1': (cap: string | null) =>
        cap === null
          ? 'a first step that narrowed the list before the AI began'
          : `a first step that narrowed the list to ${cap} ${cap === '1' ? 'source' : 'sources'} at most, before the AI began`,
    },
    'directory-set': { '1': () => 'a rule that lists every source set up on the site that ran this question, less any turned off for it' },
    'reader-picked': { '1': () => 'the person who asked this question, who picked those sources' },
  } as Readonly<Record<string, Readonly<Record<string, (cap: string | null) => string>>>>,
  unknownRulePhrase: (rule: string, ruleVersion: string) => `a rule recorded as ${rule}, version ${ruleVersion}, which this site cannot describe`,
} as const;

/**
 * The model that narrowed the list, named under the AI provider's row (S6 B2, W508 as the v2 bundle's
 * `trace.selectionSpan` words it), by this site's name for it, or its id as written.
 */
export const SELECTION_PROVIDER_LINE = (model: string) => `Narrowed the list of sources shown to the AI: ${model}`;

/**
 * A first step that ran and did not narrow the list, in the same guidance's words (S7 W0): under the AI provider's row,
 * and as a running answer's first step row. `null`: the span names no model.
 */
export const SELECTION_NOT_NARROWED_LINE = (model: string | null) =>
  model === null
    ? 'Tried to narrow the list of sources shown to the AI, and did not; the record does not name the model'
    : `Tried to narrow the list of sources shown to the AI, and did not: ${model}`;

/**
 * A running answer's first step row, where a first step narrowed the list (S6 B2, B0b card 4 = B and card 5 = B): W405
 * while it is open; once closed, W507, naming the model that made the step by its catalog name, or W406 where the event
 * names none. The counts are the run's: `listed` the list's length, `total` the length of the candidate list the
 * selection was given (`candidateListLength`; S6 B3, the seat's 7869439142 and 7870298121): the sources configured and
 * not turned off: with every other source on, 98 of the 100 the file admits where neither CKAN nor U.S. Census is set
 * up, 99 where one of them is. It is not the record's `considered.total`, which is
 * the file's entry count. These words are unchanged (rider 3).
 */
export const SELECTION_STEP_ROW = {
  open: 'Narrowing the list of sources for this question',
  closed: (listed: number, total: number) =>
    `Narrowed the list to ${listed} of the ${total} sources this question could use. The AI can search for the others.`,
  closedBy: (model: string, listed: number, total: number) =>
    `${model} narrowed the list to ${listed} of the ${total} sources this question could use, in a step before the AI answers. The AI can search for the others.`,
} as const;

/** One model the first step's rule is on for, in the catalog's order: its name, the name of the model that makes its step, and whether it is a Claude model. */
export interface SelectionRuleModel {
  name: string;
  selector: string;
  claude: boolean;
}

/** Names joined as a list ends: "A", "A or B", "A, B or C". */
function orList(names: readonly string[]): string {
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
}

/**
 * The second sentence and the Claude models' "for a question asked of …" (B0b's words file, its building rule): sentence 2
 * lists every model the rule is on for; sentence 3 names the Claude models sentence 2 names, and drops them when sentence 2
 * names one Claude model alone, as the ruled example does. `eachOwn` is the switch's shape the research check's fold (the
 * seat's read of it) words on its own: two or more models, each making its own step, as today's switch does.
 */
function selectionRuleParts(models: readonly SelectionRuleModel[]) {
  const claude = models.filter((m) => m.claude);
  return {
    runsFor: `That step runs only for a question asked of ${orList(models.map((m) => m.name))}.`,
    claude,
    claudeSelectors: orList([...new Set(claude.map((m) => m.selector))]),
    qualified: !(models.length === 1 && claude.length === 1),
    eachOwn: models.length > 1 && models.every((m) => m.selector === m.name),
  };
}

/**
 * The privacy page's sentence on the first step, after the AI provider's (S6 B2, W509; B0b card 5 = B), or `null` where
 * the rule is on for no model. Sentence 3 by the switch's shape (the research check's fold): with one Claude model alone,
 * the ruled words; where each model makes its own step, one sentence sends the question to "the model you asked"; under
 * any other switch, one sentence per model names the model that makes its step.
 */
export function selectionPrivacyWords(models: readonly SelectionRuleModel[], cap: number): string | null {
  if (models.length === 0) return null;
  const { runsFor, claudeSelectors, qualified, eachOwn } = selectionRuleParts(models);
  const sentences = [`When there are more than ${cap} sources to choose from, a first step narrows the list to the sources the AI is shown.`, runsFor];
  if (!qualified) {
    sentences.push(`That step sends your question to ${claudeSelectors} at the same AI provider.`);
  } else if (eachOwn) {
    sentences.push(`That step sends your question to the model you asked, ${orList(models.map((m) => m.name))}, at the same AI provider.`);
  } else {
    for (const m of models) sentences.push(`For a question asked of ${m.name}, that step sends your question to ${m.selector} at the same AI provider.`);
  }
  return sentences.join(' ');
}

/** Names joined as a list of things that each act: "A", "A and B", "A, B and C". */
function andList(names: readonly string[]): string {
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * The Learn page's sentence on the first step, in its section on the four models (S6 B2, W510; B0b card 5 = B), or `null`
 * where the rule is on for no model. Where each model makes its own step (the research check's fold), one sentence says
 * so for all of them. Otherwise a model other than Claude's that makes its own step gets a sentence of its own.
 */
export function selectionLearnWords(models: readonly SelectionRuleModel[], cap: number): string | null {
  if (models.length === 0) return null;
  const { runsFor, claude, claudeSelectors, qualified, eachOwn } = selectionRuleParts(models);
  const sentences = [`When there are more than ${cap} sources to choose from, a first step narrows the list to ${cap} at most.`, runsFor];
  if (eachOwn) {
    sentences.push(`${andList(models.map((m) => m.name))} each make that step for their own questions.`);
    return sentences.join(' ');
  }
  if (claude.length > 0) {
    sentences.push(
      qualified
        ? `For a question asked of ${orList(claude.map((m) => m.name))}, ${claudeSelectors} makes that step.`
        : `${claudeSelectors} makes that step.`,
    );
  }
  for (const m of models.filter((candidate) => !candidate.claude)) {
    sentences.push(m.selector === m.name ? `${m.name} makes that step for its own questions.` : `For a question asked of ${m.name}, ${m.selector} makes that step.`);
  }
  return sentences.join(' ');
}

/**
 * A search's words (S3-B W2, npstorey/civic-ai-tools#318): bundle revision 5's sentences, verbatim, one
 * `find_source` call at a time, after the considered sentences (`composition.routing`, `:88`). Pinned to the
 * installed bundle's digest by `chooser-search-revision-5.test.ts`. The query is the model's words, set off with
 * “ ” as the bundle's "set off as a quotation" asks; a host's sentence that quotes them is closed with a period.
 */
export const SOURCE_CHOOSER_SEARCH = {
  /** `trace.searchSpan.searchQuery` (`:205`), a call whose outcome is `searched`. */
  searched: (query: string) => `The model searched for sources, using the words: “${query}”`,
  searchedEmpty: 'The model searched for sources with no search words.',
  /** `trace.searchSpan.searchHits` (`:214`): the hits by the site's names, in the record's order. Joined by the
   *  chooser's separator, since a name may hold a comma. */
  hits: (names: readonly string[]) =>
    names.length === 0
      ? 'The search returned no sources.'
      : names.length === 1
        ? `The search returned one source: ${names[0]}.`
        : `The search returned ${names.length} sources. They are listed in the search's order, its best match first: ${names.join('; ')}.`,
  /** `trace.searchSpan.operationType` (`:187`), after a `searched` call's sentences. */
  bySite: 'The site that ran this question did the search itself. It did not send the search to any source.',
  /** `trace.searchSpan.searchOutcome` (`:196`), a call whose outcome is `limit-reached`. */
  limited: (query: string) => `The model asked for another search, using the words: “${query}”`,
  limitedEmpty: 'The model asked for another search, with no search words.',
  limitReached: 'The site that ran this question did not run this search. It had already run two searches for this question, which was its limit.',
} as const;

/**
 * A recorded routing configuration's small print (S3-B W2): bundle revision 5's `composition.routingConfiguration`
 * sentence (`:115`), verbatim, each part from its own key. Pinned with the search words above.
 */
export const ROUTING_CONFIGURATION_TEXT = {
  searchNone: 'The model was not offered a search for sources.',
  searchOffered: (method: string, version: string) =>
    `The model was offered a search for sources. The search method is recorded as ${method}, version ${version}.`,
  capNone: 'The first list of sources had no size limit.',
  cap: (cap: string) => `The first list of sources was limited to ${cap}.`,
  rule: (id: string, version: string) => `routing rule recorded as ${id}, version ${version}`,
  inventory: (name: string, version: string) => `built over the source inventory ${name} (version ${version})`,
  hash: (hash: string) => `routing configuration ${hash}`,
} as const;

/**
 * The site's own words for a `find_source` call where the bundle has none (S3-B W2, the ORCH's A2), and the
 * bundle's where they fit. Words r2, checked by an independent research check (planning
 * `temp/s3/s3b-orch/words/research-check-w2.md`, 39d99d20…44828; KEEP 11, REVISE 12, folded in r2); the owner
 * ruled them on 2026-11-16 (D9 = A). Ids S1 to S22 are r2's. No route showed any of them in S3 (G0-4 = A). Since S6 B3 a
 * site that serves the inventory's hundred narrows the list for the models `SELECTOR_BY_MODEL` names
 * (`../mcp/selection-switch.ts`), and a run whose list is narrowed is offered `find_source`; the replay dialog shows S22
 * only for a record whose run offered a search.
 */
export const FIND_SOURCE_WORDS = {
  /** S1, S2: the step label, closed and open. */
  stepLabel: 'The AI asked for a search for sources',
  /** S3, S4: the progress line at `tool_start`. */
  progress: (query: string) => `The AI asked for a search for sources, using the words: “${query}”`,
  progressEmpty: 'The AI asked for a search for sources, with no search words',
  /** S9: the reason phrase the loop records for the call. */
  purpose: 'to search for sources',
  /** S10: the breadcrumb. */
  breadcrumb: 'Search for sources',
  /** S11 to S13: the narrative. */
  narrativeSearched: 'searched for sources',
  narrativeLimited: 'asked for another search, which this site did not run',
  narrativeRequested: 'asked for a search for sources',
  /** S16: the record page, when the trace cannot be read for the call. */
  recordUnread: 'The site that ran this question answered this request itself. No source received it.',
  /** S18, S19: the notebook's note. */
  notebookHeading: '### Searches for sources',
  notebookIntro:
    'The AI asked the site that ran this question to search for data sources. The site answered each request itself and sent none to any source, so nothing is re-run for them here.',
  /**
   * S22: the replay dialog, before the recorded configuration (`replayRoutingLines`): these two sentences, both ruled,
   * for every record whose run offered a search, with `replayOnlyListed` between them where it is true.
   */
  replayNoSearch: 'Each of these replays shows the AI all the sources it can use, and none offers it a search.',
  replayNotApplied:
    'The original analysis showed the AI its sources under the configuration below, which the replays do not apply again.',
  /**
   * S6 B3's sentence (npstorey/civic-ai-tools#346), between the two above, ruled by the owner on 2026-12-24 (UTC).
   * It shows only where the replay is narrowed to a list the record states: the set the replay
   * took (`statedOfferedSet`, `../model-loop/replay-loop.ts`) is from the record's `sourcesOffered` and names a source.
   * The replay is then given the record's listed sources that were enabled, less any this site or the replayer does not
   * offer. A record posted from elsewhere can state a search and no list; its replay is offered every source the
   * replayer has On, or the servers the record names, and the sentence would be false.
   */
  replayOnlyListed: 'They can use only sources this analysis lists, not others that a search could have found.',
} as const;

/** The longest recorded method value the chooser line and the card echo; a longer one is cut, with "…". */
export const ECHO_LIMIT = 40;

/**
 * Why a source the model requested was not loaded, by the load's outcome, in
 * the chooser line only: bundle revision 3's three sentences, verbatim
 * (`bundle.json:142`; S2-B W9, the research check's R6 = KEEP; pinned to the
 * installed bundle's digest by `chooser-reasons-revision-4.test.ts`). None of
 * them claims a question put to the reader: `declined` is also the outcome when
 * no pause could be held, and `no-answer` when the reader could not be asked
 * (`decision.ts`, `notHeld`); a record states whether a question was put only
 * in `tool.load_asked`. `WHERE_IT_WENT_REASONS` above is owner-approved; S4 W2b
 * gave it C3-O = B's forms, and these three are not among the rows it ruled.
 */
export const CHOOSER_REASONS = {
  declined: 'Not allowed, so it was not used for this question.',
  noAnswer: 'Not used, because the site that ran this question could not ask, or no answer arrived in time.',
  unavailable: 'Unavailable. The site that ran this question could not load it.',
} as const;

/** The card in "Model + environment" (R10 P1, #682): the same fact as the chooser line. Hypotheses. */
export const SOURCE_CHOOSER_CARD = {
  label: 'Sources chosen by',
  /**
   * In-loop: the router named by the record's own router component id, then
   * `routing.version`; with no such component, "router version <version>";
   * with no version, the model alone. No name is supplied that the record
   * does not state.
   */
  inLoop: (router: string | null, version: string | null) =>
    version === null
      ? 'the AI'
      : router !== null
        ? `the AI, from a source list given by ${router} ${version}`
        : `the AI, from a source list given by router version ${version}`,
  /**
   * In-loop, on a `civicaitools-v2` record whose list a first step narrowed (S6 B2; the v2 bundle's `trace.selectionSpan`
   * words, W513): the model that made the step, then the router as `inLoop` names it. `null`: the record does not name
   * that model.
   */
  narrowed: (selector: string | null, router: string | null, version: string | null) => {
    if (version === null) return 'the AI';
    const given = `given by ${router !== null ? router : 'router version'} ${version}`;
    return selector !== null
      ? `the AI, from a source list that ${selector} narrowed, ${given}`
      : `the AI, from a source list ${given} that a first step narrowed; the record does not name the model that made that step`;
  },
  notRecorded: 'not recorded',
  allSources: 'no choice made: every source this question could use was given to the AI from the start',
  unrecognized: (method: string) => `recorded as “${method}”`,
  /** The small print: the hash over the run's sources and instructions, its first twelve characters, as "Skill hash" is shown. */
  definitionLabel: 'Sources and instructions hash',
} as const;

/** The run's portal, renamed from "Data portal" (R10 P1, #682): shown only when the run holds one. Hypothesis. */
export const RUN_PORTAL_LABEL = 'Socrata portal';

/**
 * A load step's label (R10 P1, G0 D1 = A). Open, the load is under way and the
 * choice already made; closed, the model chose the source. The names are the
 * sources' reader names (`readerSourceName`, as every other surface names
 * them), found by each load's own alias in the manifest (`loadAliasReaderName`,
 * `src/lib/flows/source-chooser.ts`); a load with no alias, or an alias no
 * source has, is stated without a name, and nothing is read from the message
 * text. Hypotheses.
 */
export const LOAD_STEP_LABEL = {
  open: (names: readonly string[], count: number) =>
    names.length === 0
      ? (count > 1 ? 'Loading sources the AI chose' : 'Loading a source the AI chose')
      : `Loading the ${names.length > 1 ? 'sources' : 'source'} the AI chose: ${nameList(names)}`,
  closed: (names: readonly string[], count: number) =>
    names.length === 0
      ? (count > 1 ? 'The AI chose sources' : 'The AI chose a source')
      : `The AI chose ${names.length > 1 ? 'sources' : 'a source'}: ${nameList(names)}`,
} as const;

/** "A", "A and B", "A, B and C". */
function nameList(names: readonly string[]): string {
  return names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * Section B's words about a record's system prompt (R10 P1b, #694). A record
 * carries the final request's prompt hash and, since P1b, a BlobRef to its
 * text; the section shows the text only when its bytes hash to the
 * reference. Fix round 1 applies the research check
 * (`p1b-research-check.md`, S1 to S6, the button and the intro).
 */
export const SYSTEM_PROMPT_TEXT = {
  /** S1: a record that carries no text, but states the hash. */
  notCarried: 'This record does not include the text of the system prompt (the instructions the model was given before the question).',
  /** S1: a record that carries neither the text nor its hash. */
  notCarriedNorHash: 'This record does not include the text of the system prompt (the instructions the model was given before the question), or a hash of it.',
  /** S2: before the full hash, rendered "System prompt hash: <hash>", in every state of B that has one. */
  hashLabel: 'System prompt hash',
  /** S2: once, after the first hash B shows. */
  hashExplained: 'A hash is a fingerprint of the exact text: anyone who has the text can check that it matches. The hash does not reveal the text.',
  /** S3: before the composition's components, each "<id> <version> · instructions hash <hash>". */
  componentsIntro: 'The record lists what the prompt was built from, with versions. Where a data source added its own instructions, a hash of them follows.',
  /** S3: before a component's instructions hash; omitted where it has none. */
  instructionsHashLabel: 'instructions hash',
  /** S4: the text found does not hash to the reference. */
  mismatch: 'The text found does not match the hash this record states, so it is not shown.',
  /** S5: the text could not be loaded. True of `SkillSection`, which fetches only from its first, idle state. */
  unavailable: 'The text could not be loaded, so it is not shown. Reloading the page tries again.',
  /** S6: more than one distinct prompt, and the section's hash is the last; `count` includes the last. */
  // Bundle revision 5's `skillMetadata.skillText` sentence, verbatim (S3-B W2, U2): a search whose hits add a source
  // recomposes the prompt with no load, so revision 4's "as it loaded data sources" no longer holds. Pinned to the
  // digest by `chooser-search-revision-5.test.ts`.
  manyPrompts: (count: number) =>
    `The model was given ${count} system prompts during this question. This section describes the last one.`,
  /** S6, where the view shows no text of the last prompt. */
  textNotShown: 'Its text is not shown on this page.',
  /** S6: before the earlier prompts' hashes. */
  earlierByHash: 'The earlier ones, by hash:',
  /** The button, for inline and blob text alike. */
  showText: (bytes: number) => `Show full system prompt (${bytes.toLocaleString()} bytes)`,
  hideText: 'Hide system prompt',
  /** The intro beside the button, blob text. */
  introBlob: 'The text of the system prompt the model was given, kept outside the signed record. It is shown only if it matches the hash this record states.',
  /** The intro beside the button, inline text. */
  introInline: 'The text of the system prompt the model was given, as the signed record includes it.',
} as const;

/**
 * The record page's label for the Producer Profile subtype this site declares
 * (R10 P5, civic-ai-tools#289, hub ADR-0038). The line keeps printing the
 * record's own producer profile: "Producer profile: ", then D2's display name
 * linked to the subtype's guidance bundle, then the raw value as small print.
 * Any other `producerProfile` value prints as before, "Producer profile:
 * <value>". Hypotheses for the research check, except the display name (D2).
 */
export const PRODUCER_PROFILE_LABEL = {
  /** `ai-assisted-analysis/civicaitools-v1`: the link's text (D2's display name). */
  civicaitoolsV1: 'Civic AI Tools profile, v1',
  /** `ai-assisted-analysis/civicaitools-v2` (hub ADR-0041): the display name its bundle gives. */
  civicaitoolsV2: 'Civic AI Tools profile, v2',
  /** The link's `title`: what the bundle is. */
  bundleTitle: "The published description of this profile's fields (JSON file)",
} as const;

/**
 * Section C's "Content shape" card (R10 P5; the owner's ruling on section C):
 * the record's content profile in the reader's words, on old and new records
 * alike, with the raw value as small print in a separate item. A record with
 * no content profile shows the `default` shape, as the specification reads
 * absence, and its small print says the value is not stated. `label`,
 * `datHere` and `default` are the owner's rulings (`datHere` and `default`
 * ruled 2026-10-30 21:55Z, the research check's wording) and live only here;
 * `rawLabel` and `notStated` are hypotheses for the research check.
 */
export const CONTENT_SHAPE = {
  /** The card's label, in place of "Content profile". */
  label: 'Content shape',
  /** `metadata.contentProfile: "datHere"`. */
  datHere: 'all seven parts (A to G) required',
  /** `metadata.contentProfile: "default"`, or absent (spec: absence is treated as `default`). */
  default: 'not all seven parts required',
  /** The small-print item's label: the raw value, by the field's own name. */
  rawLabel: 'Content profile',
  /** The small-print item's value when the record states no content profile
   *  (fix round 1, W4): the raw value is not recorded, so none is printed. */
  notStated: 'not stated',
} as const;
