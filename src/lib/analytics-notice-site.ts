/**
 * What the analytics notice, the Analytics tab and the tag gate read about this site (S4 W2d,
 * npstorey/civic-ai-tools#335), built on the server by the root layout and handed to the client.
 *
 * THE NAMES COME FROM THE STATEMENT IN FORCE (criterion N3): the holder is the one the statement's analytics recipient
 * names (`buildFlowsStatementFor`, the builder `/api/flows` serves through), and the service is the recipient the
 * statement names, read back to its entry in `ANALYTICS_RECIPIENTS` for its name and its form (NA-2 B). With no
 * analytics configured, or a statement that names no analytics recipient, `null`: no notice, no tab, no tag.
 */
import type { AnalyticsConfig } from './analytics-config.ts';
import type { AnalyticsSite } from './analytics-notice.ts';
import { buildFlowsStatementFor } from './flows/statement.ts';
import { ANALYTICS_RECIPIENTS } from './privacy-facts.ts';

export function analyticsSiteFor(analytics: AnalyticsConfig | null): AnalyticsSite | null {
  if (analytics === null) return null;
  const recipient = buildFlowsStatementFor(analytics).recipients.find((r) => r.role === 'analytics');
  if (!recipient) return null;
  const service = recipient.id.replace(/^analytics:/, '');
  if (service !== analytics.service) return null;
  const entry = ANALYTICS_RECIPIENTS[analytics.service];
  const holder = recipient.keptBy?.[0]?.holder;
  if (typeof holder !== 'string' || holder === '') return null;
  return { service: analytics.service, id: analytics.id, form: entry.notice, name: entry.name, holder, host: recipient.host ?? entry.host };
}
