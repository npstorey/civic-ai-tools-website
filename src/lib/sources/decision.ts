/**
 * The just-in-time consent pause (#644 W2; design §1.6; D4 = A): a load of a
 * source the reader set to Ask first stops the answer and asks the reader, on
 * the server's terms.
 *
 * THE PAUSE (`createConsentPause`), handed to the in-loop load step by the
 * two streaming routes only (`/api/compare-stream`, `/api/query-notebook`):
 *   1. it writes `consent-decision:<key>` to the shared key-value store, the
 *      key 128 random bits, the entry the source id and, under a `dbId`, a
 *      reader code (below), expiring after `DECISION_ENTRY_TTL_SECONDS`;
 *   2. only once that write has succeeded does it report the pause (the
 *      loop's `consent_pause` event, with the key, the source's entry in the
 *      flows statement, its hosts, the links, `expiresAt` and `holds: true`),
 *      so no surface shows buttons whose answer would find no entry;
 *   3. it reads the entry every `CONSENT_PAUSE_POLL_MS` for at most
 *      `CONSENT_PAUSE_BOUND_MS`, and answers the decision the entry holds
 *      (`allow`, `off`, `allow-all`, or `not-now` from a page loaded before
 *      UX-2 P4b), or `no-answer`.
 * The event also carries `entryExpiresAt`, the hold's start plus the entry's
 * life (R9 P1, #669 D2): the card keeps its buttons until then, since an
 * answer the entry still takes moves the source On for later questions.
 *
 * A READER WHO IS GONE (R9 P1, #668). When the reader's stream is dropped
 * (the request's signal aborts, or the response stream is cancelled:
 * `readerGone`), the hold ends `no-answer` at its next check rather than
 * polling to its bound for nobody, so an answer posted afterwards cannot
 * send the run on to the source. The entry is left as it is, its expiry
 * unmoved, for the reader's card; the bound, the entry's life and every value
 * the loop records are the same as for any hold that ends unanswered.
 * A run holds at most `CONSENT_PAUSE_RUN_BUDGET_MS` in all; the load step
 * holds once per source. Nothing here contacts a source or wakes a sandbox.
 *
 * NO STORE IS NOT A MEMORY STORE (D4 v). With `KV_REST_API_URL` or
 * `KV_REST_API_TOKEN` unset, a write that throws or is refused, or the run's
 * budget spent, the pause does not hold: it reports `holds: false` with no key
 * and answers `no-answer` at once. A failed read ends a hold as `no-answer`.
 * No store failure leaves this module as a throw (ruling A): the loop records
 * a throw out of a load as `unavailable`, which is not what happened.
 *
 * THE STORE is `@vercel/kv`'s client, the one the rate limiter uses
 * (`../rate-limit.ts`), on the same pair; `decision-sole-store-client.test.ts`
 * holds that nothing else reaches the store. Unlike the limiter, it never
 * falls back to a process-local map: a pause one invocation writes and
 * another answers cannot meet in one process's memory.
 *
 * THE READER CODE [D]. Under a session with a `dbId` (a signed-in reader on
 * an instance with a database) the entry holds HMAC-SHA256 of the `dbId`,
 * keyed by `RATE_LIMIT_SECRET` under this pause's own fixed label, never the
 * limiter's; the raw `dbId` is never stored. The decision route refuses a key
 * whose code is not the requester's (403). With no `dbId` the key is the only
 * capability, as for an anonymous reader. The secret has no default, and both
 * streaming routes refuse without it, so a run that reaches a pause has it.
 *
 * THE DECISION (`answerConsentDecision`, `POST /api/sources/consent/decision`).
 * A key minted under another account is refused (403) before a decided key
 * (409), so a stranger learns nothing from the status. The decision is
 * written first, and only once it is written does the consent move (fix round
 * 2, item 2): a write that fails or finds no entry leaves the consent as it
 * was. The six values (UX-2 P4b, L10; S4 W1, npstorey/civic-ai-tools#335):
 *   - `allow` moves that one source On;
 *   - `off`, "Don't allow" at the pause (D7 C), moves that one source Off,
 *     and the run declines it;
 *   - `allow-all`, "Allow all data sources" (ASK2 B, S4), moves every
 *     configured source On, and the run loads every later Ask-first source
 *     with no further pause (`routing-mode.ts`);
 *   - `not-now` moves nothing, and the run declines the source. No surface
 *     sends it since P4b; it is kept for a page loaded before the deploy;
 *   - `allow-class` and `off-class`, the class answers (G0-4 = A, C3 = A),
 *     move On or Off every configured source then in the asking source's
 *     class (a server and the packs over it, `./classes.ts`) that is not set
 *     on its own, and the run loads or declines the asking source as for
 *     `allow` and `off`, and answers a later load of another member the same
 *     way, with no pause (S4 W2b, B3: the hold returns the members). They are
 *     taken at any size; the surface shows them above twelve sources.
 * "Set on its own" (premise 7): `allow` and `off` set the asking source's
 * flag; a class answer leaves a flagged source as it is, and clears its flag
 * when the class is set to the state it has; `allow-all` clears every flag.
 * A move whose cookie would pass 4,096 bytes sets no cookie and answers 200
 * `moved: false` with `code: 'consent_cookie_full'` (A2, C4 = A): the
 * decision is saved, so the run goes on as decided.
 * Each move goes through one writer (`moveSources`), from R6's store's
 * exported pieces, as `PUT /api/sources/consent` composes them: the row (kept
 * with its `flowsHash` and `flowsStatement`) for a session with a `dbId`,
 * else the cookie (kept with its `flows` and every other source's entry), in
 * one write and one `Set-Cookie`. A move that fails after the decision was
 * written answers 200 with `moved: false`: the run goes on as decided, and
 * the consent did not change. The decision is written with `XX KEEPTTL`:
 * a plain `SET` would clear the entry's expiry, and `KEEPTTL` alone would
 * re-create an entry that had expired, so neither the privacy page's "expire
 * 10 minutes after it is made" nor a 404 for an expired key would hold.
 *
 * NONE OF IT IS SIGNED. The key, the reader code and the decision reach no
 * span and no record (the rider); only the load's outcome does, as before.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { kv } from '@vercel/kv';
import { manifestConfiguredSources } from '@typedstandards/civic-typed-router';
import { getMissingRateLimitSecretError, RATE_LIMIT_SECRET_VARIABLE } from '../rate-limit.ts';
import { buildFlowsStatement, flowsManifest, flowsSourceInputs, flowsSourceInputsHooked, type FlowsLinks, type FlowsSource, type FlowsStatement } from '../flows/statement.ts';
import { hostingVariantInForce, type McpRegistryEnv } from '../mcp/registry.ts';
import { readConsentRow, writeConsentRow } from './consent-store.ts';
import {
  applyConsentMove,
  consentCookieHeader,
  consentDate,
  cookieFits,
  encodeConsentCookie,
  isSecureRequest,
  readConsentCookie,
  restampDatesOutsideSecondForm,
  type ConsentMove,
  type StoredEntry,
  type StoredSourceState,
} from './consent.ts';
import { classIdOfSource, classMembers } from './classes.ts';
import { readerSourceName } from './source-name.ts';
import type { ConsentPause, PauseDecision, PauseResult } from '../mcp/routing-mode.ts';
import type { ConsentPausePayload } from '../streaming.ts';

// --- The bounds --------------------------------------------------------------------

/** How long an entry lives in the store, in seconds: the privacy page's "10 minutes". */
export const DECISION_ENTRY_TTL_SECONDS = 600;

/** How long one load holds for an answer. */
export const CONSENT_PAUSE_BOUND_MS = 60_000;

/** How often a hold reads the store. */
export const CONSENT_PAUSE_POLL_MS = 500;

/** How long one run holds in all. */
export const CONSENT_PAUSE_RUN_BUDGET_MS = 120_000;

/** The store key's prefix; the key itself follows. */
export const DECISION_KEY_PREFIX = 'consent-decision:';

/** The reader code's fixed label: this pause's own, never the rate limiter's. */
const READER_CODE_LABEL = 'civic-consent-pause-reader-v1';

/** A decision key: 128 random bits, lowercase hex. */
const KEY_SHAPE = /^[0-9a-f]{32}$/;

// --- The store ---------------------------------------------------------------------

/** The answers the decision route takes (UX-2 P4b, L10): see the module's header. */
export type ConsentDecisionValue = 'allow' | 'off' | 'allow-all' | 'not-now' | 'allow-class' | 'off-class' | 'allow-these' | 'off-these';
export const CONSENT_DECISION_VALUES: readonly ConsentDecisionValue[] = ['allow', 'off', 'allow-all', 'not-now', 'allow-class', 'off-class', 'allow-these', 'off-these'];
/** The answers of one card for several sources (S6 B2, B2-3), taken only on that card's entry (`DecisionEntry.members`). */
const TOGETHER_DECISIONS: readonly ConsentDecisionValue[] = ['allow-these', 'off-these'];

/**
 * What the run does with a decision. S4 W2b: a class answer reaches the run as itself (criterion B3): it loads or
 * declines the asking source as Allow or Don't allow do, and the run answers a later load of another member of the
 * class the same way, with no pause (`routing-mode.ts`).
 */
export function runDecisionOf(decision: ConsentDecisionValue): PauseDecision {
  return decision;
}

/** The configured members of a source's class, as the decision route's class move reads them (`moveFor`). */
function classMembersOf(statement: Pick<FlowsStatement, 'sources'>, sourceId: string): string[] {
  const manifest = flowsManifest();
  return classMembers(manifest, classIdOfSource(manifest, sourceId), statement.sources.map((s) => s.sourceId));
}

function isDecisionValue(value: unknown): value is ConsentDecisionValue {
  return typeof value === 'string' && (CONSENT_DECISION_VALUES as readonly string[]).includes(value);
}

/** What the pause writes, and the decision route adds `decision` to. */
export interface DecisionEntry {
  sourceId: string;
  /** The reader code, only under a `dbId`. */
  reader?: string;
  decision?: ConsentDecisionValue;
  /** One card for several sources (S6 B2, B2-3): every source it asks about, `sourceId` first. */
  members?: string[];
}

/** The two commands the pause and the decision route send. */
export interface DecisionStore {
  get(key: string): Promise<unknown>;
  set(key: string, value: DecisionEntry, options: { ex: number; nx: true } | { xx: true; keepTtl: true }): Promise<unknown>;
}

/** The store, on the pair the rate limiter reads, or null when either is unset. Never a memory store. */
export function decisionStoreFromEnv(): DecisionStore | null {
  return process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN ? kv : null;
}

function isEntry(value: unknown): value is DecisionEntry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entry = value as Record<string, unknown>;
  return typeof entry.sourceId === 'string'
    && (entry.reader === undefined || typeof entry.reader === 'string')
    && (entry.decision === undefined || isDecisionValue(entry.decision))
    && (entry.members === undefined || (Array.isArray(entry.members) && entry.members.every((id) => typeof id === 'string')));
}

// --- The key and the reader code -----------------------------------------------------

/** A new decision key. */
export function newDecisionKey(): string {
  return randomBytes(16).toString('hex');
}

/** `RATE_LIMIT_SECRET`, trimmed, or undefined when unset, empty or blank. Never logged. */
function readPauseSecret(): string | undefined {
  const raw = process.env.RATE_LIMIT_SECRET;
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  return trimmed.length > 0 ? trimmed : undefined;
}

/** The reader code an entry holds under a `dbId`: HMAC-SHA256 under this pause's own label, lowercase hex. */
export function readerCode(dbId: string, secret: string): string {
  return createHmac('sha256', secret).update(`${READER_CODE_LABEL}:${dbId}`, 'utf8').digest('hex');
}

function sameCode(a: string, b: string): boolean {
  const x = Buffer.from(a, 'utf8');
  const y = Buffer.from(b, 'utf8');
  return x.length === y.length && timingSafeEqual(x, y);
}

// --- The pause ------------------------------------------------------------------------

/**
 * What a pause shows of a source: its statement entry, the hosts its variant may reach, and the statement's links.
 * S4 W2b (W1's cost): the entry and its variant are read through the statement's inputs (`flowsSourceInputs`), so a
 * test that sets the statement's hook (A14) sets the pause's hosts with it, as it sets the statement the card reads.
 * Outside a test the inputs are the loaded inventory's admitted entries (S6 B1) and the variant this process's configuration puts in force, read here
 * from `configured`, as before.
 */
export function pauseFacts(
  statement: Pick<FlowsStatement, 'sources' | 'links'>,
  configured: McpRegistryEnv,
  sourceId: string,
): { source: FlowsSource; outbound: string[]; links: FlowsLinks } | null {
  const source = statement.sources.find((candidate) => candidate.sourceId === sourceId);
  if (!source) return null;
  const manifest = flowsManifest();
  const entry = manifest.find((candidate) => candidate.sourceId === sourceId);
  // S6 B1: the manifest is the loaded inventory's (the seam's output), so the hook is read by name, not by the
  // manifest's identity; selection over it is the router's `manifestConfiguredSources`.
  const hooked = flowsSourceInputsHooked();
  const variant = entry
    ? (hooked ? flowsSourceInputs().variantInForce(entry) : hostingVariantInForce(entry, configured, manifestConfiguredSources(manifest, configured)))
    : undefined;
  const outbound = variant?.kind === 'npm-package' ? [...variant.outbound] : [];
  return { source, outbound, links: statement.links };
}

export interface ConsentPauseInput {
  /** `decisionStoreFromEnv()`; null when the instance has none. */
  store: DecisionStore | null;
  /** The flows statement in force for the run: the source's entry and the links come from it. */
  statement: Pick<FlowsStatement, 'sources' | 'links'>;
  configured: McpRegistryEnv;
  /** The session's `dbId`, when it has one. */
  dbId?: string;
  /** For tests: the secret; defaults to `RATE_LIMIT_SECRET`. */
  secret?: string;
  /** For tests: the clock and the wait between reads. */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  newKey?: () => string;
  /** The reader's stream is gone (`readerGone`): a hold ends `no-answer` at its next check. */
  gone?: AbortSignal;
}

/**
 * Whether the reader of a streaming response is still there: `signal` aborts
 * when the request's own signal does, or when the response stream is
 * cancelled (its writer's `closed` rejects). `watch` is called once the
 * route has its writer. Nothing here writes, reads the store or ends the run.
 */
export function readerGone(request: Request): { signal: AbortSignal; watch: (writer: WritableStreamDefaultWriter<unknown>) => void } {
  const gone = new AbortController();
  const end = () => { if (!gone.signal.aborted) gone.abort(); };
  const own = request.signal as AbortSignal | undefined;
  if (own?.aborted) end();
  else own?.addEventListener('abort', end, { once: true });
  return {
    signal: gone.signal,
    // A close of our own resolves `closed`; only a cancelled stream rejects it.
    watch: (writer) => { writer.closed.catch(end); },
  };
}

/** One run's pause: at most one hold per call to `ask`, and `CONSENT_PAUSE_RUN_BUDGET_MS` of holds in all. */
export function createConsentPause(input: ConsentPauseInput): ConsentPause {
  const now = input.now ?? (() => Date.now());
  const sleep = input.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const newKey = input.newKey ?? newDecisionKey;
  const gone = input.gone;
  // The wait between reads, cut short when the reader goes.
  const pauseFor = (ms: number) => {
    if (!gone) return sleep(ms);
    if (gone.aborted) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const done = () => { gone.removeEventListener('abort', done); resolve(); };
      gone.addEventListener('abort', done, { once: true });
      void sleep(ms).then(done);
    });
  };
  const secret = input.secret ?? readPauseSecret();
  let spentMs = 0;

  return {
    async ask(sourceId, report, together): Promise<PauseResult> {
      const base = pauseFacts(input.statement, input.configured, sourceId);
      // One card for several sources (S6 B2, B2-3): the members by their reader names, the asking source first. A member
      // the statement does not carry is not asked about here.
      const members = together
        ? [sourceId, ...together.members.filter((id) => id !== sourceId)].filter((id) => input.statement.sources.some((s) => s.sourceId === id))
        : [];
      const facts = base && together
        ? { ...base, together: { members: members.map((id) => ({ sourceId: id, name: readerSourceName(input.statement.sources.find((s) => s.sourceId === id)!) })), listed: together.listed } }
        : base;
      // The reader's stream may already be gone; that is not the pause's failure.
      const send = (payload: ConsentPausePayload) => {
        try {
          report(payload);
        } catch {
          /* nobody is listening */
        }
      };
      // No question could be put (G0-B1 A: `held: false`, so the load records none).
      const notHeld = (): PauseResult => {
        if (facts) send({ ...facts, expiresAt: new Date(now()).toISOString(), holds: false });
        return { decision: 'no-answer', held: false };
      };
      // The pause held: the reader was asked, whatever the decision.
      const heldWith = (decision: PauseDecision): PauseResult => ({ decision, held: true });
      const budget = CONSENT_PAUSE_RUN_BUDGET_MS - spentMs;
      if (!facts || !input.store || budget <= 0) return notHeld();
      // Nobody is left to answer: no entry is written for them.
      if (gone?.aborted) return notHeld();

      const key = newKey();
      const name = `${DECISION_KEY_PREFIX}${key}`;
      const entry: DecisionEntry = { sourceId, ...(input.dbId && secret ? { reader: readerCode(input.dbId, secret) } : {}), ...(together ? { members } : {}) };
      try {
        if ((await input.store.set(name, entry, { ex: DECISION_ENTRY_TTL_SECONDS, nx: true })) !== 'OK') return notHeld();
      } catch {
        return notHeld();
      }

      const holdMs = Math.min(CONSENT_PAUSE_BOUND_MS, budget);
      const start = now();
      send({
        key,
        ...facts,
        expiresAt: new Date(start + holdMs).toISOString(),
        // The entry's end, from the same start (the seat's note 1); the store's own expiry is not moved.
        entryExpiresAt: new Date(start + DECISION_ENTRY_TTL_SECONDS * 1000).toISOString(),
        holds: true,
      });
      try {
        for (;;) {
          const elapsed = now() - start;
          if (elapsed >= holdMs || gone?.aborted) return heldWith('no-answer');
          await pauseFor(Math.min(CONSENT_PAUSE_POLL_MS, holdMs - elapsed));
          if (gone?.aborted) return heldWith('no-answer');
          let value: unknown;
          try {
            value = await input.store.get(name);
          } catch {
            return heldWith('no-answer');
          }
          if (isEntry(value) && value.decision !== undefined) {
            const decision = runDecisionOf(value.decision);
            // A class answer names the members it answers for, the class the decision route moves (S4 W2b, B3).
            if (decision === 'allow-class' || decision === 'off-class') return { ...heldWith(decision), members: classMembersOf(input.statement, sourceId) };
            // The one card's answers (B2-3) are for its members, and for nothing a card about one source asked.
            if (decision === 'allow-these' || decision === 'off-these') return together ? { ...heldWith(decision), members } : heldWith('no-answer');
            return heldWith(decision);
          }
        }
      } finally {
        spentMs += now() - start;
      }
    },
  };
}

/** The session fields the pause and the decision route read. */
export interface DecisionSession {
  user?: { id?: string; dbId?: string } | null;
}

/**
 * The pause a streaming route hands its in-loop run, or none while the
 * consent gate is dormant (no statement, and every source loads as On).
 */
export function streamingRoutePause(
  consent: { statement?: FlowsStatement },
  session: DecisionSession | null | undefined,
  configured: McpRegistryEnv,
  gone?: AbortSignal,
): ConsentPause | undefined {
  if (!consent.statement) return undefined;
  const dbId = session?.user?.dbId;
  return createConsentPause({ store: decisionStoreFromEnv(), statement: consent.statement, configured, ...(dbId ? { dbId } : {}), ...(gone ? { gone } : {}) });
}

// --- The decision ------------------------------------------------------------------------

const json = (body: unknown, status: number, setCookie?: string) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(setCookie ? { 'Set-Cookie': setCookie } : {}) },
  });

/**
 * Make `move` in the requester's consent, as `PUT /api/sources/consent` makes a change, changing nothing else, in one
 * write (`applyConsentMove`: a state that does not change keeps its date; "set on its own" as premise 7 says). Returns
 * the cookie to set; nothing when a row was written or there is nothing to merge into (no row, or no cookie on the
 * request); `full` when the cookie would pass 4,096 bytes, and is not set. On the cookie path a source the statement in
 * force does not carry, and the cookie never held, is left out (it has no version to keep).
 */
async function moveSources(
  request: Request,
  session: DecisionSession | null | undefined,
  move: ConsentMove,
  statement: FlowsStatement,
): Promise<{ setCookie?: string; full?: true }> {
  const today = consentDate();
  const dbId = session?.user?.dbId;
  if (dbId) {
    const row = await readConsentRow(dbId);
    if (!row) return {};
    const states = applyConsentMove(row.states, move, today, (_id, next): StoredEntry => ({ state: next.state, since: next.since, ...(next.own === undefined ? {} : { own: next.own }) }));
    await writeConsentRow(dbId, { states, flowsHash: row.flowsHash, flowsStatement: row.flowsStatement });
    return {};
  }
  const cookie = readConsentCookie(request, statement.sources.map((s) => s.sourceId));
  if (!cookie) return {};
  const versionOf = (id: string) => statement.sources.find((s) => s.sourceId === id)?.version ?? (Object.hasOwn(cookie.states, id) ? cookie.states[id].version : undefined);
  const ids = move.ids.filter((id) => versionOf(id) !== undefined);
  if (ids.length === 0) return {};
  // A first-form date the second form cannot hold is re-stamped today (GR1-B finding 10), so the encode cannot throw.
  const states = restampDatesOutsideSecondForm(applyConsentMove(cookie.states, { ...move, ids }, today, (id, next): StoredSourceState => ({ ...next, version: versionOf(id)! })), today);
  const value = encodeConsentCookie({ v: 2, flows: cookie.flows, states, ...(cookie.unmatched ? { unmatched: cookie.unmatched } : {}) });
  if (!cookieFits(value)) return { full: true };
  return { setCookie: consentCookieHeader(value, isSecureRequest(request)) };
}

/** The move a decision makes once it is written: none for `not-now`. */
async function moveFor(
  decision: ConsentDecisionValue,
  request: Request,
  session: DecisionSession | null | undefined,
  sourceId: string,
  together: readonly string[] = [],
): Promise<{ setCookie?: string; full?: true }> {
  if (decision === 'not-now') return {};
  const statement = await buildFlowsStatement();
  if (decision === 'allow') return moveSources(request, session, { ids: [sourceId], state: 'on', by: 'source' }, statement);
  if (decision === 'off') return moveSources(request, session, { ids: [sourceId], state: 'off', by: 'source' }, statement);
  // One card for several sources (B2-3): each member moves as Enable or Don't enable moves it, by its own source.
  if (decision === 'allow-these') return moveSources(request, session, { ids: [...together], state: 'on', by: 'source' }, statement);
  if (decision === 'off-these') return moveSources(request, session, { ids: [...together], state: 'off', by: 'source' }, statement);
  const configured = statement.sources.map((s) => s.sourceId);
  if (decision === 'allow-all') return moveSources(request, session, { ids: configured, state: 'on', by: 'all' }, statement);
  const manifest = flowsManifest();
  const members = classMembers(manifest, classIdOfSource(manifest, sourceId), configured);
  return moveSources(request, session, { ids: members, state: decision === 'allow-class' ? 'on' : 'off', by: 'class' }, statement);
}

/**
 * `POST /api/sources/consent/decision`: `{ key, decision }`, `decision` one of the values `CONSENT_DECISION_VALUES`
 * names; `allow-these` and `off-these` only for a card that asked about several sources (B2-3).
 */
export async function answerConsentDecision(
  request: Request,
  session: DecisionSession | null | undefined,
  deps: { store?: DecisionStore | null } = {},
): Promise<Response> {
  // The streaming routes' own refusal, before any key is read [D].
  const secretError = getMissingRateLimitSecretError();
  if (secretError) {
    // The variable's name, never an error's text (errors-out-of-logs.test.ts).
    console.error(`[consent-decision] ${RATE_LIMIT_SECRET_VARIABLE} is not set; the answer was refused before any key was read`);
    return json({ error: secretError.message, code: secretError.code }, 503);
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const { key, decision } = (body && typeof body === 'object' ? body : {}) as { key?: unknown; decision?: unknown };
  if (typeof key !== 'string' || !isDecisionValue(decision)) {
    return json({ error: 'The answer could not be read: send the key and one of allow, off, allow-all, allow-class, off-class, allow-these, off-these or not-now.', code: 'invalid_decision' }, 400);
  }
  const unknown = () => json({ error: 'This question is no longer waiting for that answer.', code: 'decision_unknown' }, 404);
  if (!KEY_SHAPE.test(key)) return unknown();
  const store = deps.store === undefined ? decisionStoreFromEnv() : deps.store;
  const unsaved = () => json({ error: 'The answer could not be saved just now.', code: 'decision_store_unavailable' }, 503);
  if (!store) return unsaved();

  const name = `${DECISION_KEY_PREFIX}${key}`;
  let entry: unknown;
  try {
    entry = await store.get(name);
  } catch {
    return unsaved();
  }
  if (!isEntry(entry)) return unknown();
  // Whose key it is, before whether it was decided: a stranger learns nothing from the status.
  if (entry.reader !== undefined) {
    const dbId = session?.user?.dbId;
    const secret = readPauseSecret();
    if (!dbId || !secret || !sameCode(readerCode(dbId, secret), entry.reader)) {
      return json({ error: 'This answer can only be given from the account that asked the question.', code: 'decision_not_yours' }, 403);
    }
  }
  if (entry.decision !== undefined) return json({ error: 'An answer was already given for this question.', code: 'decision_made' }, 409);
  // The one card's answers answer only a card that asked about several sources (B2-3); nothing is written.
  if (TOGETHER_DECISIONS.includes(decision) && entry.members === undefined) {
    return json({ error: 'This question asked about one source: answer it with allow, off, allow-all, allow-class, off-class or not-now.', code: 'invalid_decision' }, 400);
  }

  // The decision first: a refused write leaves the consent as it was.
  let written: unknown;
  try {
    written = await store.set(name, { ...entry, decision }, { xx: true, keepTtl: true });
  } catch {
    return unsaved();
  }
  if (written === null) return unknown();
  if (decision === 'not-now') return json({ decision, sourceId: entry.sourceId }, 200);

  let moved: { setCookie?: string; full?: true };
  try {
    moved = await moveFor(decision, request, session, entry.sourceId, entry.members);
  } catch {
    // The run polls the decision, which is saved; only the consent did not move. No error's text (errors-out-of-logs.test.ts).
    console.error('[consent-decision] the decision was saved, but the consent could not be moved');
    return json({ decision, sourceId: entry.sourceId, moved: false }, 200);
  }
  // The cookie is full (A2, C4 = A): the decision stands for this question; the consent did not move.
  if (moved.full) return json({ decision, sourceId: entry.sourceId, moved: false, code: 'consent_cookie_full' }, 200);
  return json({ decision, sourceId: entry.sourceId }, 200, moved.setCookie);
}
