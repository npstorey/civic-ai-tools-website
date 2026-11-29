/**
 * The analytics notice's memory (S4 W2d, npstorey/civic-ai-tools#335; ND-M-2 B, ND-H-2 A, ND-X-2 A, NA-2 B).
 *
 * WHAT IS KEPT, AND WHERE. One value under `ANALYTICS_NOTICE_KEY` in the browser's own storage for this site
 * (`localStorage`), never a cookie and never on the server: that the reader hid the notice, and their answer about
 * analytics if they gave one. The privacy page names the key (S76), from this constant.
 *
 * HOW LONG. Six calendar months (UTC) from the last write; after that the value reads as absent, so the notice shows
 * again. A value written for another analytics service reads as absent too, so a site that changes its service shows
 * the notice once more. `localStorage` is kept per origin, so each of a site's two hosts keeps its own (ND-H-2 A).
 *
 * THE TWO FORMS (NA-2 B). A service that sets no cookie (Plausible) gets the telling form: its tag loads as before,
 * until the reader turns analytics off. A service that sets a cookie (Google Analytics) gets the asking form: its tag
 * renders only after the reader allows it. Which form a service takes is stated once, beside its entry in
 * `ANALYTICS_RECIPIENTS` (`src/lib/privacy-facts.ts`).
 *
 * Pure, with no React and no browser access, so the server, the client and the tests read the same rules.
 */
import type { AnalyticsService } from './analytics-config.ts';

/** S76's `{key}` (drafted by W2d for the words check). */
export const ANALYTICS_NOTICE_KEY = 'civicaitools.analyticsNotice';

/** How long the memory lasts, in calendar months (ND-M-2 B, "six months"). */
export const ANALYTICS_MEMORY_MONTHS = 6;

export type AnalyticsNoticeForm = 'tells' | 'asks';

/** `allow` and `deny` are the asking form's answers; `off` and `on` the telling form's. */
export type AnalyticsAnswer = 'allow' | 'deny' | 'off' | 'on';

export interface AnalyticsMemory {
  v: 1;
  service: AnalyticsService;
  /** The last write, milliseconds since the epoch. */
  at: number;
  hidden?: true;
  answer?: AnalyticsAnswer;
}

const ANSWERS: readonly AnalyticsAnswer[] = ['allow', 'deny', 'off', 'on'];

/** The moment a memory written at `at` stops being read. */
export function memoryExpiresAt(at: number): number {
  const d = new Date(at);
  d.setUTCMonth(d.getUTCMonth() + ANALYTICS_MEMORY_MONTHS);
  return d.getTime();
}

/** The stored value, as this service reads it at `now`: `null` for none, unreadable, expired, or another service's. */
export function readAnalyticsMemory(raw: string | null | undefined, service: AnalyticsService, now: number): AnalyticsMemory | null {
  if (typeof raw !== 'string' || raw === '') return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (value === null || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (v.v !== 1 || v.service !== service || typeof v.at !== 'number' || !Number.isFinite(v.at)) return null;
  if (now >= memoryExpiresAt(v.at)) return null;
  const memory: AnalyticsMemory = { v: 1, service, at: v.at };
  if (v.hidden === true) memory.hidden = true;
  if (typeof v.answer === 'string' && (ANSWERS as readonly string[]).includes(v.answer)) memory.answer = v.answer as AnalyticsAnswer;
  return memory;
}

/** The value to store after a change: the prior memory kept, the change applied, stamped `now`. */
export function nextAnalyticsMemory(
  prior: AnalyticsMemory | null,
  service: AnalyticsService,
  now: number,
  change: { hidden?: true; answer?: AnalyticsAnswer },
): AnalyticsMemory {
  const memory: AnalyticsMemory = { v: 1, service, at: now };
  if (prior?.hidden || change.hidden) memory.hidden = true;
  const answer = change.answer ?? prior?.answer;
  if (answer !== undefined) memory.answer = answer;
  return memory;
}

/** Whether the notice shows on a page that loads with this memory: only while it is neither hidden nor answered. */
export function noticeShowsFor(memory: AnalyticsMemory | null): boolean {
  return memory === null || (memory.hidden !== true && memory.answer === undefined);
}

/**
 * Whether the service's tag renders with this memory. Telling: unless the reader turned analytics off. Asking: only
 * after the reader allowed it (N6).
 */
export function tagRendersFor(form: AnalyticsNoticeForm, memory: AnalyticsMemory | null): boolean {
  return form === 'tells' ? memory?.answer !== 'off' : memory?.answer === 'allow';
}

/** What the notice, the Analytics tab and the tag read about the site: built on the server, from the statement in force. */
export interface AnalyticsSite {
  service: AnalyticsService;
  /** The instance's id for the service, as the tag takes it. */
  id: string;
  form: AnalyticsNoticeForm;
  /** The service's name, as the privacy page names it ("Plausible", "Google Analytics"). */
  name: string;
  /** The holder the statement's analytics recipient names ("Plausible", "Google"). */
  holder: string;
  /** The host the tag loads from. */
  host: string;
}
