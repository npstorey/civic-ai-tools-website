import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { buildFlowsStatement, flowsManifest, statementHash, type FlowsStatement } from '@/lib/flows/statement';
import { deleteConsentRow, readConsentRow, writeConsentRow } from '@/lib/sources/consent-store';
import {
  applyConsentMove,
  applyGivenStates,
  classifyFlowsChange,
  clearConsentCookieHeader,
  CONSENT_COOKIE_NAME,
  consentCookieHeader,
  consentDate,
  cookieConsentInForce,
  cookieFits,
  encodeConsentCookie,
  isSecureRequest,
  isSourceState,
  noticesOf,
  readConsentCookie,
  reaskOf,
  restampDatesOutsideSecondForm,
  setOnItsOwn,
  type ConsentMove,
  type Reask,
  type SourceState,
  type StoredEntry,
  type StoredSourceState,
} from '@/lib/sources/consent';
import { classMembers } from '@/lib/sources/classes';
import { COOKIE_FULL_TEXT } from '@/lib/sources/copy';
import { errorLogFacts } from '@/lib/streaming';
import { canAsk } from '@/lib/sources/consent-gate';
import { sourceRoutingMode } from '@/lib/mcp/source-routing-mode';
import { InventoryIntegrityError } from '@/lib/mcp/inventory';
import { decisionStoreFromEnv } from '@/lib/sources/decision';
import { FIRST_ALLOW_ENABLES } from '@/lib/sources/first-allow';

/**
 * /api/sources/consent — the reader's consent to send a question onward
 * (R6 W2 and W3, #632 D2, D3, D4, D12; design §4.4).
 *
 *   GET     the consent in force: `{ inForce, store, flowsVersion, defaults,
 *           states?, consentedAt?, updatedAt?, consentedFlowsVersion?,
 *           consentedBaseVersion?, consentedFlowsDate?, notices?, reask?,
 *           accounts }`. `consentedBaseVersion` is the base version of the
 *           statement the consent refers to (S3): the stored statement's for
 *           a row, the current statement's for a cookie in force. `accounts`
 *           says whether this instance keeps consents on accounts (a
 *           database), so a surface says "on your account" only where true. `defaults` are the
 *           states a first consent gives (`defaultStates`, below), which read
 *           `?firstAllow=named` (S4 W2c fix round 1). For a row, `notices` are the changes since
 *           the statement it holds that ask nothing (D2 = A). Sets no cookie.
 *           `keptFromCookie: true` on the one read that kept a consent given
 *           signed out on the account (below); absent on every other read.
 *   PUT     `{ states: { <source id>: 'on' | 'ask-first' | 'off' }, flowsVersion, own?, ownComplete? }`
 *           stores the states for the sources this instance configures,
 *           against the flows statement the surface was shown (the first
 *           consent's Allow). `own` names the sources set on their own. With
 *           `ownComplete: true` (S4 W2a fix rounds 1 and 2; only the client
 *           since then sends it) `own` is the whole set, and each other
 *           source the body names is written not set on its own; without it
 *           (every client before) the flags read as before. Every stored state it does not
 *           name is kept. 400 names any
 *           id this instance does not configure (flag 3: the only boundary
 *           that accepts source ids); 409 when `flowsVersion` is not the
 *           statement in force, so the surface reads it again.
 *   PUT     `{ change, flowsVersion }` (S4 W1, npstorey/civic-ai-tools#335)
 *           changes a consent in force and nothing else (A12): `change` is
 *           `{ scope: 'source', sourceId, state }`, one source by its own
 *           control, set on its own; `{ scope: 'class', classId, state }`,
 *           every configured source then in the class that is not set on its
 *           own; or `{ scope: 'all', state: 'on' }`, "Enable all data
 *           sources": every configured source On and every flag cleared
 *           (premise 7); or `{ scope: 'all', state: 'off' }`, "Disable all
 *           data sources" (S4 W4-B, K2 = A): every configured source Off and
 *           every flag cleared, the consent still in force, so a question is
 *           refused `no_sources_on`. The row keeps the statement it holds and the cookie
 *           its base version. 409 `consent_required` when no consent is in
 *           force. Either body answers 422 `consent_cookie_full` and sets no
 *           cookie when the cookie it would set passes 4,096 bytes (A2).
 *           GET's `setOnItsOwn` lists the configured sources set on their own.
 *   PATCH   `{ flowsVersion }` dismisses the notices of a row in force: the
 *           row keeps its states and now holds the statement in force, so the
 *           same change is not told again. Nothing is asked (D2 = A).
 *   DELETE  revokes: the next question is asked for consent again.
 *
 * THE STORE is chosen by the session's `dbId` (D12 = A): with one, the row in
 * `source_consents`; without one, signed in or not, the session cookie. Here,
 * PUT and DELETE without a `dbId` set the cookie, and a DELETE with one clears
 * a consent cookie the request carries (A5); outside this route only the
 * decision route sets it (`src/lib/sources/decision.ts`, a pause's answer).
 * The cookie is `Secure` when the request reached the site
 * over https (`isSecureRequest`), on the write and the revoke alike.
 *
 * WHY A READ WRITES (R9 P4, #662; D5 = A of the UX pass). A reader who
 * answered the card signed out and then signed in has a session with a `dbId`
 * and no row, so the row store alone would ask them again for a choice they
 * have already made. So the first GET for such a session keeps the consent:
 * when the request carries a consent cookie in force (`cookieConsentInForce`,
 * the version check every cookie meets), the cookie's states are written to
 * the account's row in the shape PUT writes, and the answer is the row's,
 * with `keptFromCookie: true`. That GET is the first place that holds both
 * the session and the request's cookies (the sign-in callbacks in `auth.ts`
 * see no request cookies). A stale cookie writes nothing and is answered as
 * no consent, as before; a session with a row never reads the cookie; the
 * cookie itself is left as it is; a failed write is answered as no consent.
 */

interface Session { user?: { id?: string; dbId?: string } | null }

const json = (body: unknown, status: number, setCookie?: string) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(setCookie ? { 'Set-Cookie': setCookie } : {}) },
  });

/** Whether this instance keeps consents on accounts at all: a session carries a `dbId` only with a database (`auth.ts`). */
const accounts = () => Boolean(process.env.DATABASE_URL);

/**
 * The states a first consent gives (D6; UX-2 P4b, Part E, D8 = A in relay
 * 14's variant). Where this instance can ask the reader at a pause (in-loop
 * routing and the decision store set: the consent gate's own `canAsk`), a
 * read marked `firstAllow=named` (below) is served the sources the site's
 * first Allow enables On (`FIRST_ALLOW_ENABLES`, Socrata and CKAN by source
 * id; S4 W2c, C7 C) and every other configured source Ask first; an unmarked
 * read is served every configured source Ask first (S4 W2c fix round 1). A
 * source so started On is not set on its own (the card's Allow does not mark
 * it, premise 7). Anywhere else a run could not ask, marked or not,
 * so each source starts at its manifest `consentDefault`, Ask first where the
 * manifest names none. The route passes no `ask` to the gate, so it reads the
 * routing mode and the store itself. A reader with stored states is not asked
 * again by a change here: the flows statement does not carry the defaults.
 */
function defaultStates(configured: readonly string[], named: boolean): Record<string, SourceState> {
  const asks = canAsk({ routing: sourceRoutingMode(), store: decisionStoreFromEnv() !== null });
  const onAsk = (id: string): SourceState => (named && FIRST_ALLOW_ENABLES.includes(id) ? 'on' : 'ask-first');
  return Object.fromEntries(
    configured.map((id) => [id, (asks ? onAsk(id) : (flowsManifest().find((e) => e.sourceId === id)?.consentDefault ?? 'ask-first')) as SourceState]),
  );
}

/**
 * The read's marker (S4 W2c fix round 1): `GET /api/sources/consent?firstAllow=named` comes from a client whose card
 * names what the first Allow enables (S138; `useSourceConsent.ts` sends it). No client before S4 W2 sends a parameter
 * on this read, so an unmarked read is a page that cannot name the list, and where the site can ask it is served every
 * source Ask first, the defaults that page's card was written for: its Allow writes them, and turns no source On that
 * its card did not name. Both answers are `no-store` (`json`, above), so nothing between the browser and this route
 * keeps either one. Not exported: a route module exports its handlers only.
 */
const firstAllowNamed = (request: Request): boolean => new URL(request.url).searchParams.get('firstAllow') === 'named';

async function current(firstAllow = false): Promise<{ statement: FlowsStatement; hash: string; configured: string[]; defaults: Record<string, SourceState> }> {
  const statement = await buildFlowsStatement();
  const configured = statement.sources.map((s) => s.sourceId);
  return { statement, hash: statementHash(statement), configured, defaults: defaultStates(configured, firstAllow) };
}

/**
 * The answer on a failed inventory check (S6 B2-Q3; S6 B3, r1 F8): the run routes' words and code, 503, as `/api/flows`
 * answers. Every handler that reads the inventory (`current()`) answers this, so none throws; any other error is thrown
 * on. DELETE and PATCH signed out read no inventory and keep their answers.
 */
function unavailable(error: unknown): Response {
  if (!(error instanceof InventoryIntegrityError)) throw error;
  return json({ error: error.message, code: error.code }, 503);
}

async function sessionOf(): Promise<Session | null> {
  return (await getServerSession(authOptions)) as Session | null;
}

export async function GET(request: Request): Promise<Response> {
  const session = await sessionOf();
  let read: Awaited<ReturnType<typeof current>>;
  try {
    read = await current(firstAllowNamed(request));
  } catch (error) {
    // S6 B2-Q3: the source inventory failed its integrity check. The run routes' words and code, as `/api/flows` answers.
    return unavailable(error);
  }
  const { statement, hash, defaults, configured } = read;
  const dbId = session?.user?.dbId;
  if (dbId) {
    let row = await readConsentRow(dbId);
    // No row: keep a consent given signed out on the account (R9 P4; the header says why a read writes).
    const kept = !row && (await keepCookieConsent(request, dbId, statement, hash));
    if (kept) row = await readConsentRow(dbId);
    if (!row) return json({ inForce: false, store: 'row', flowsVersion: hash, defaults, accounts: accounts() }, 200);
    const reask = reaskOf(classifyFlowsChange(row.flowsStatement, statement));
    const inForce = !reask.base && reask.sources.length === 0;
    return json({
      inForce,
      store: 'row',
      flowsVersion: hash,
      defaults,
      accounts: accounts(),
      states: row.states,
      setOnItsOwn: ownIds(row.states, configured),
      consentedAt: row.consentedAt,
      updatedAt: row.updatedAt,
      consentedFlowsVersion: row.flowsHash,
      consentedBaseVersion: row.flowsStatement.version,
      consentedFlowsDate: row.flowsStatement.date,
      notices: inForce ? noticesOf(row.flowsStatement, statement) : [],
      ...(inForce ? {} : { reask }),
      ...(kept ? { keptFromCookie: true } : {}),
    }, 200);
  }
  const cookie = readConsentCookie(request, configured);
  if (!cookie) return json({ inForce: false, store: 'cookie', flowsVersion: hash, defaults, accounts: accounts() }, 200);
  const verdict = cookieConsentInForce(cookie, statement);
  const states = Object.fromEntries(Object.entries(cookie.states).map(([id, s]) => [id, { state: s.state, since: s.since }]));
  return json({
    inForce: verdict.inForce,
    store: 'cookie',
    flowsVersion: hash,
    defaults,
    accounts: accounts(),
    states,
    setOnItsOwn: ownIds(cookie.states, configured),
    ...(verdict.inForce ? { consentedFlowsVersion: hash, consentedBaseVersion: statement.version, consentedFlowsDate: statement.date } : { reask: verdict.reask as Reask }),
  }, 200);
}

/**
 * Write the request's consent cookie into the account's row, when it is in
 * force against `statement`: each configured source's `{ state, since }`, as
 * PUT stores it (a source this instance does not configure is dropped, as PUT
 * refuses one), with the statement's hash and the statement. True when the
 * row was written; false for no cookie, a stale one, or a failed write, so
 * the read is answered as it was before this existed. The cookie is not
 * touched.
 */
async function keepCookieConsent(request: Request, dbId: string, statement: FlowsStatement, hash: string): Promise<boolean> {
  const ids = statement.sources.map((s) => s.sourceId);
  const cookie = readConsentCookie(request, ids);
  if (!cookie || !cookieConsentInForce(cookie, statement).inForce) return false;
  const configured = new Set(ids);
  // Each configured source's state, date and flag (S4 W1, A12): a second-form entry carries its flag, a first-form
  // entry none, which reads the same (`setOnItsOwn`). A source this instance does not configure is dropped, as before.
  const states = Object.fromEntries(
    Object.entries(cookie.states)
      .filter(([id]) => configured.has(id))
      .map(([id, s]) => [id, { state: s.state, since: s.since, ...(s.own === undefined ? {} : { own: s.own }) }]),
  );
  try {
    await writeConsentRow(dbId, { states, flowsHash: hash, flowsStatement: statement });
    return true;
  } catch (err) {
    // Bounded (#503 WF): the store's error message carries the bound parameters, the account key and the states among them.
    console.error('[api/sources/consent] keeping a cookie consent on the account failed; answered as no consent', errorLogFacts(err));
    return false;
  }
}

/** A `change` body's move, before the configured sources are known; null for a body that is not one. */
type ChangeBody = { scope: 'source'; sourceId: string; state: SourceState } | { scope: 'class'; classId: string; state: SourceState } | { scope: 'all'; state: 'on' | 'off' };

function readChange(value: unknown): ChangeBody | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const change = value as Record<string, unknown>;
  if (change.scope === 'source' && typeof change.sourceId === 'string' && isSourceState(change.state)) return { scope: 'source', sourceId: change.sourceId, state: change.state };
  if (change.scope === 'class' && typeof change.classId === 'string' && isSourceState(change.state)) return { scope: 'class', classId: change.classId, state: change.state };
  // S4 W4-B (K2 = A, G0-4): "Disable all data sources" beside "Enable all data sources".
  if (change.scope === 'all' && (change.state === 'on' || change.state === 'off')) return { scope: 'all', state: change.state };
  return null;
}

/** The configured sources set on their own, in the statement's order (`setOnItsOwn`), for the GET. */
function ownIds(states: Readonly<Record<string, { state: SourceState; own?: boolean }>>, configured: readonly string[]): string[] {
  return configured.filter((id) => Object.hasOwn(states, id) && setOnItsOwn(states[id]));
}

/** A row's entry: the state, the date and the flag where one is given. */
const rowEntry = (_id: string, next: StoredEntry): StoredEntry => ({ state: next.state, since: next.since, ...(next.own === undefined ? {} : { own: next.own }) });

const cookieFull = (hash: string) => json({ error: COOKIE_FULL_TEXT.refused, code: 'consent_cookie_full', flowsVersion: hash }, 422);

const unknownSource = (unknown: string[], configured: readonly string[]) => json({
  error: `This site does not offer ${unknown.map((id) => `"${id}"`).join(', ')}, so no consent can be stored for it. It offers ${configured.map((id) => `"${id}"`).join(', ')}.`,
  code: 'unknown_source',
  unknown,
}, 400);

export async function PUT(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'The consent could not be read: send JSON with the states and the flows version shown.', code: 'invalid_consent' }, 400);
  }
  const { states, flowsVersion, own, change, ownComplete } = (body ?? {}) as { states?: unknown; flowsVersion?: unknown; own?: unknown; change?: unknown; ownComplete?: unknown };
  if (change !== undefined) return putChange(request, change, flowsVersion);
  if (!states || typeof states !== 'object' || Array.isArray(states) || typeof flowsVersion !== 'string') {
    return json({ error: 'The consent needs a state for each source and the flows version it was shown.', code: 'invalid_consent' }, 400);
  }
  const entries = Object.entries(states as Record<string, unknown>);
  if (entries.some(([, state]) => !isSourceState(state))) {
    return json({ error: 'Each source must be On, Ask first or Off.', code: 'invalid_consent' }, 400);
  }
  if (own !== undefined && (!Array.isArray(own) || own.some((id) => typeof id !== 'string' || !Object.hasOwn(states, id)))) {
    return json({ error: 'Each source set on its own must be one of the states sent.', code: 'invalid_consent' }, 400);
  }
  let read: Awaited<ReturnType<typeof current>>;
  try {
    read = await current();
  } catch (error) {
    return unavailable(error);
  }
  const { statement, hash, configured } = read;
  const unknown = entries.map(([id]) => id).filter((id) => !configured.includes(id));
  if (unknown.length > 0) return unknownSource(unknown, configured);
  if (flowsVersion !== hash) {
    return json({
      error: 'Where a question goes on this site has changed since this was shown. Read it again before you answer.',
      code: 'flows_version_stale',
      flowsVersion: hash,
    }, 409);
  }

  const session = await sessionOf();
  const dbId = session?.user?.dbId;
  const today = consentDate();
  const given = entries as Array<[string, SourceState]>;
  const ownSet = new Set((own as string[] | undefined) ?? []);
  // S4 W2a fix round 2: only a write marked `ownComplete: true` names every source set on its own (`applyGivenStates`).
  const complete = ownComplete === true;

  if (dbId) {
    // Every stored state it does not name is kept (A12); a named state the reader did not change keeps its date.
    const prior = (await readConsentRow(dbId))?.states ?? {};
    const stored = applyGivenStates(prior, given, ownSet, today, rowEntry, complete);
    await writeConsentRow(dbId, { states: stored, flowsHash: hash, flowsStatement: statement });
    return json({ inForce: true, store: 'row', flowsVersion: hash, states: stored }, 200);
  }

  const prior = readConsentCookie(request, configured);
  const version = (id: string) => statement.sources.find((s) => s.sourceId === id)!.version;
  // A first-form date the second form cannot hold is re-stamped today (GR1-B finding 10), so the encode cannot throw.
  const cookieStates = restampDatesOutsideSecondForm(applyGivenStates(prior?.states ?? {}, given, ownSet, today, (id, next): StoredSourceState => ({ ...next, version: version(id) }), complete), today);
  const value = encodeConsentCookie({ v: 2, flows: statement.version, states: cookieStates, ...(prior?.unmatched ? { unmatched: prior.unmatched } : {}) });
  if (!cookieFits(value)) return cookieFull(hash);
  const states2 = Object.fromEntries(given.map(([id]) => [id, { state: cookieStates[id].state, since: cookieStates[id].since }]));
  return json({ inForce: true, store: 'cookie', flowsVersion: hash, states: states2 }, 200, consentCookieHeader(value, isSecureRequest(request)));
}

/** `PUT { change, flowsVersion }`: one move on a consent in force, nothing else changed (S4 W1). */
async function putChange(request: Request, value: unknown, flowsVersion: unknown): Promise<Response> {
  const change = readChange(value);
  if (!change || typeof flowsVersion !== 'string') {
    return json({ error: 'The change could not be read: send the source or the class, the state and the flows version shown.', code: 'invalid_consent' }, 400);
  }
  let read: Awaited<ReturnType<typeof current>>;
  try {
    read = await current();
  } catch (error) {
    return unavailable(error);
  }
  const { statement, hash, configured } = read;
  let ids: string[];
  if (change.scope === 'source') {
    if (!configured.includes(change.sourceId)) return unknownSource([change.sourceId], configured);
    ids = [change.sourceId];
  } else if (change.scope === 'class') {
    ids = classMembers(flowsManifest(), change.classId, configured);
    if (ids.length === 0) return json({ error: `This site offers no source in "${change.classId}".`, code: 'unknown_class', classId: change.classId }, 400);
  } else {
    ids = configured;
  }
  if (flowsVersion !== hash) {
    return json({ error: 'Where a question goes on this site has changed since this was shown. Read it again before you answer.', code: 'flows_version_stale', flowsVersion: hash }, 409);
  }
  const move: ConsentMove = { ids, state: change.state, by: change.scope };
  const notInForce = (reask: Reask) => json({ error: 'There is no consent in force to change: answer the consent first.', code: 'consent_required', flowsVersion: hash, reask }, 409);
  const session = await sessionOf();
  const dbId = session?.user?.dbId;
  const today = consentDate();

  if (dbId) {
    const row = await readConsentRow(dbId);
    if (!row) return notInForce({ base: true, sources: [] });
    const reask = reaskOf(classifyFlowsChange(row.flowsStatement, statement));
    if (reask.base || reask.sources.length > 0) return notInForce(reask);
    // The row keeps the statement it holds, as the pause's writer does: a change is not a new consent.
    const stored = applyConsentMove(row.states, move, today, rowEntry);
    await writeConsentRow(dbId, { states: stored, flowsHash: row.flowsHash, flowsStatement: row.flowsStatement });
    return json({ inForce: true, store: 'row', flowsVersion: hash, states: stored }, 200);
  }

  const cookie = readConsentCookie(request, configured);
  if (!cookie) return notInForce({ base: true, sources: [] });
  const verdict = cookieConsentInForce(cookie, statement);
  if (!verdict.inForce) return notInForce(verdict.reask);
  const version = (id: string) => statement.sources.find((s) => s.sourceId === id)!.version;
  // A first-form date the second form cannot hold is re-stamped today (GR1-B finding 10), so the encode cannot throw.
  const cookieStates = restampDatesOutsideSecondForm(applyConsentMove(cookie.states, move, today, (id, next): StoredSourceState => ({ ...next, version: version(id) })), today);
  const encoded = encodeConsentCookie({ v: 2, flows: cookie.flows, states: cookieStates, ...(cookie.unmatched ? { unmatched: cookie.unmatched } : {}) });
  if (!cookieFits(encoded)) return cookieFull(hash);
  const shown = Object.fromEntries(Object.entries(cookieStates).map(([id, s]) => [id, { state: s.state, since: s.since }]));
  return json({ inForce: true, store: 'cookie', flowsVersion: hash, states: shown }, 200, consentCookieHeader(encoded, isSecureRequest(request)));
}

export async function PATCH(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const { flowsVersion } = (body ?? {}) as { flowsVersion?: unknown };
  const session = await sessionOf();
  const dbId = session?.user?.dbId;
  if (!dbId) return json({ error: 'Only a consent kept on an account has notices to dismiss.', code: 'no_notices' }, 400);
  let read: Awaited<ReturnType<typeof current>>;
  try {
    read = await current();
  } catch (error) {
    return unavailable(error);
  }
  const { statement, hash } = read;
  if (flowsVersion !== hash) return json({ error: 'Where a question goes on this site has changed since this was shown. Read it again.', code: 'flows_version_stale', flowsVersion: hash }, 409);
  const row = await readConsentRow(dbId);
  if (!row) return json({ error: 'There is no consent to dismiss notices for.', code: 'no_notices' }, 400);
  const reask = reaskOf(classifyFlowsChange(row.flowsStatement, statement));
  if (reask.base || reask.sources.length > 0) {
    return json({ error: 'This change needs your answer again, so it cannot be dismissed.', code: 'consent_required', flowsVersion: hash, reask }, 409);
  }
  await writeConsentRow(dbId, { states: row.states, flowsHash: hash, flowsStatement: statement });
  return json({ inForce: true, store: 'row', flowsVersion: hash, states: row.states, notices: [] }, 200);
}

/** Whether the request carries a consent cookie, whatever its value or form. Not exported: a route module exports its handlers only. */
const carriesConsentCookie = (request: Request): boolean =>
  (request.headers.get('cookie') ?? '').split(';').some((part) => part.split('=')[0].trim() === CONSENT_COOKIE_NAME);

export async function DELETE(request: Request): Promise<Response> {
  const session = await sessionOf();
  const dbId = session?.user?.dbId;
  if (dbId) {
    await deleteConsentRow(dbId);
    // A5 (S4, npstorey/civic-ai-tools#335): a signed-in withdraw also ends the browser's consent. A consent cookie the
    // request carries would otherwise be kept on the account again by the next GET (R9 P4, `keepCookieConsent`).
    return json({ inForce: false, store: 'row' }, 200, carriesConsentCookie(request) ? clearConsentCookieHeader(isSecureRequest(request)) : undefined);
  }
  return json({ inForce: false, store: 'cookie' }, 200, clearConsentCookieHeader(isSecureRequest(request)));
}
