'use client';

/**
 * Settings' Analytics tab (S4 W2d, npstorey/civic-ai-tools#335; NC = C, NC-W B, NC-S = B, criterion N6's "Settings shows
 * the choice and changes it"). Rendered only on a site with analytics configured.
 *
 * Asking (every service since S4 W4, K1 = B): S66, S68, S133, S140's "if you allow analytics" branch, the control
 * S143[1] ("Allow", "Don't allow") named S69, S152 while unanswered, S70 or S151 after a change, then S144. Telling
 * (kept, taken by no service): S66, S49, S133, S140[2], the control S143[2] ("On", "Off") named S153, S73 or S74 after a
 * change, then S67. The control
 * is two equal buttons in the source buttons' style (`source-toggle`, `aria-pressed`), the set one pressed.
 *
 * Its answer is the notice's (one memory, `analytics-memory-store`): a change here also removes an unanswered notice.
 */
import { useState } from 'react';
import { ANALYTICS_SERVICE_SAYS, ANALYTICS_NOTICE_TEXT, ANALYTICS_TAB_TEXT } from '@/lib/sources/copy';
import type { AnalyticsAnswer } from '@/lib/analytics-notice';
import { useAnalyticsMemory, writeAnalyticsMemory } from '@/components/analytics-notice/analytics-memory-store';
import { useAnalyticsSite } from '@/components/analytics-notice/AnalyticsSiteProvider';

const PARA = { margin: '0 0 10px' } as const;

/** A sentence with "privacy page" as its link (S67, S144). */
function WithPrivacyLink({ sentence }: { sentence: string }) {
  const link = ANALYTICS_TAB_TEXT.privacyLink;
  const at = sentence.indexOf(link);
  if (at < 0) return <>{sentence}</>;
  return (
    <>
      {sentence.slice(0, at)}
      <a href="/privacy">{link}</a>
      {sentence.slice(at + link.length)}
    </>
  );
}

export default function AnalyticsTab() {
  const site = useAnalyticsSite();
  const memory = useAnalyticsMemory(site);
  const [changed, setChanged] = useState<{ answer: AnalyticsAnswer; hadAllowed: boolean } | null>(null);
  if (site === null) return null;
  const T = ANALYTICS_TAB_TEXT;
  const tells = site.form === 'tells';
  const answer = memory?.answer;
  const buttons: Array<[AnalyticsAnswer, string]> = tells ? [['on', T.on], ['off', T.off]] : [['allow', T.allow], ['deny', T.dontAllow]];
  const pressed: AnalyticsAnswer | null = tells ? (answer === 'off' ? 'off' : 'on') : answer === 'allow' || answer === 'deny' ? answer : null;
  const choose = (value: AnalyticsAnswer) => {
    const hadAllowed = answer === 'allow';
    // The stop and Google's switch run in the page's one subscriber (`watchAnalyticsAnswer`, held by the tag gate),
    // wherever the stored answer changes: a "Don't allow" holds in every open tab.
    writeAnalyticsMemory(site.service, site.form, { answer: value });
    setChanged({ answer: value, hadAllowed });
  };
  // The status line follows the stored answer, as the notice's confirmation does (S4 W4 A3): an answer given since in
  // another tab of this browser is the one this tab states, after the answer this tab gave.
  const shown: { answer: AnalyticsAnswer; hadAllowed: boolean } | null =
    changed !== null && !tells && (answer === 'allow' || answer === 'deny') && answer !== changed.answer
      ? { answer, hadAllowed: changed.answer === 'allow' }
      : changed;
  let status: string | null = null;
  if (shown !== null) {
    if (shown.answer === 'off') status = T.offDone(site.holder);
    else if (shown.answer === 'on') status = T.onDone;
    else if (shown.answer === 'allow') status = T.allowDone;
    // G20 A (the owner's gate, OA-1379): after an earlier Allow, on the service whose cookies "Don't allow" expires (R6,
    // `writeAnalyticsMemory` and `applyAnalyticsAnswer`), say they were removed.
    else if (shown.hadAllowed) status = site.service === 'google-analytics' ? `${T.dontAllowDoneAfterAllow(site.name)} ${T.cookiesRemoved(site.name)}` : T.dontAllowDoneAfterAllow(site.name);
    else status = T.dontAllowDone(site.name);
  }
  const unanswered = !tells && pressed === null && memory !== undefined;
  return (
    <div data-part="analytics-tab" style={{ fontSize: '14px', lineHeight: 1.6, color: 'var(--text-primary)' }}>
      <h3 style={{ fontSize: '15px', fontWeight: 600, margin: '0 0 8px' }}>{T.heading}</h3>
      {/* S68 and S140 name the service (the owner's gate, OA-1379, G18 B); S49 keeps the holder. */}
      <p style={PARA}>{tells ? ANALYTICS_NOTICE_TEXT.tells(site.holder) : T.asks(site.name)}</p>
      <p style={PARA}>{ANALYTICS_SERVICE_SAYS[site.service]}</p>
      <p style={PARA}>{T.title(site.form, site.name)}</p>
      <div role="group" aria-label={tells ? T.tellsName : T.asksName} data-part="analytics-control" style={{ display: 'flex', gap: '8px', margin: '0 0 10px' }}>
        {buttons.map(([value, word]) => (
          <button
            key={value}
            type="button"
            className="source-toggle"
            aria-pressed={pressed === value}
            disabled={memory === undefined}
            onClick={() => {
              if (pressed !== value) choose(value);
            }}
          >
            {word}
          </button>
        ))}
      </div>
      {status !== null && (
        <p role="status" data-part="analytics-status" style={PARA}>
          {status}
        </p>
      )}
      {status === null && unanswered && (
        <p data-part="analytics-unanswered" style={PARA}>
          {T.unanswered(site.name)}
        </p>
      )}
      <p style={PARA}>
        <WithPrivacyLink sentence={tells ? T.tellsPrivacy(site.name) : T.asksPrivacy(site.name)} />
      </p>
    </div>
  );
}
