/**
 * The analytics notice's memory (S4 W2d, npstorey/civic-ai-tools#335): a typed stub for the red commit. The rules
 * land in the fix commit; until then nothing is remembered, no notice shows, and every tag renders, as at the base.
 */
import type { AnalyticsService } from './analytics-config.ts';

export const ANALYTICS_NOTICE_KEY = '';
export const ANALYTICS_MEMORY_MONTHS = 0;
export type AnalyticsNoticeForm = 'tells' | 'asks';
export type AnalyticsAnswer = 'allow' | 'deny' | 'off' | 'on';
export interface AnalyticsMemory {
  v: 1;
  service: AnalyticsService;
  at: number;
  hidden?: true;
  answer?: AnalyticsAnswer;
}
export function memoryExpiresAt(at: number): number {
  return at;
}
export function readAnalyticsMemory(_raw: string | null | undefined, _service: AnalyticsService, _now: number): AnalyticsMemory | null {
  return null;
}
export function nextAnalyticsMemory(_prior: AnalyticsMemory | null, service: AnalyticsService, now: number, _change: { hidden?: true; answer?: AnalyticsAnswer }): AnalyticsMemory {
  return { v: 1, service, at: now };
}
export function noticeShowsFor(_memory: AnalyticsMemory | null): boolean {
  return false;
}
export function tagRendersFor(_form: AnalyticsNoticeForm, _memory: AnalyticsMemory | null): boolean {
  return true;
}
export interface AnalyticsSite {
  service: AnalyticsService;
  id: string;
  form: AnalyticsNoticeForm;
  name: string;
  holder: string;
  host: string;
}
