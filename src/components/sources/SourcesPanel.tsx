'use client';

/**
 * NOT MOUNTED since UX-2 P4b (#729 comment 6728493444, "507 - a"): the owner
 * removed the panel from every page, and its rows and controls are the
 * Settings overlay's (`src/components/settings/SettingsOverlay.tsx`).
 * `panel-removed.test.ts` keeps it off every page. The file stays, with the
 * tests that mount it directly, until a follow-up removes it and re-points or
 * retires those tests; nothing should mount it again.
 *
 * The Sources panel (R6 W3, #632 anchor W3 item 1), once beside the question
 * box on the home page, `/ask` and `/explore`. One row per configured source, in
 * manifest order: its name, what the source is, whose connector reaches it
 * (the publisher's name linking to the connector's repository) and where it
 * runs, who holds its logs and what they say they keep, how current its data
 * is, and the three-state control (R6 PL). An Ask first row says what Ask first means in R6, in literal
 * words (Q1). A footer carries the privacy page, the deployment guide's
 * address or the sentence that says this site names none (D10), the date the
 * consent was given and the control that withdraws it in place, for every
 * session (amendment 1, Q7); a session whose consent is kept on its account
 * also gets a link to the dashboard's Sources tab, and its notices (D2 = A).
 * The read that kept a consent given signed out on the account (R9 P4,
 * #662) shows one status line under the lead, on that page until the
 * reader's next change; a later page's read finds the row and shows none.
 *
 * THE CONTROL is a radio group per source, named for it, of three native
 * radios: arrow keys move within it, the checked choice is what a screen
 * reader announces, and the group's label names the source. With a consent
 * in force a choice is written through the consent endpoint; while the write
 * is in flight every control and the question form's submit are held (the
 * guard's `held`). The control and its confirmation are `SourceStateControl.tsx`'s,
 * which the dashboard's Sources tab mounts too (UX-1 PC).
 *
 * BEFORE A CONSENT (R9 P2, #661) the radios take a choice too, and the store
 * keeps it on the page (`pending`) until Allow writes it with the rest of
 * what the panel shows (`panelStates`). The lead counts those states; no "is
 * now" line is shown, because nothing has been written.
 *
 * EACH ROW (R9 P2, design principle 8) shows its name, what the source is and
 * its control; the reach, logs and currency lines open under "More about
 * this source". The state lines (since when, what Ask first means) and a
 * waiting question stay in view.
 */

import { useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { PANEL_HEADING, PANEL_KEPT_ON_ACCOUNT, PANEL_LEAD, PANEL_PRIVACY_LINK, SETTINGS_HREF, SETTINGS_TEXT, panelLeadBeforeConsent } from '@/lib/sources/copy';
import { readerSourceName } from '@/lib/sources/source-name';
import { panelStates, useSourceConsent, type SourceStateValue } from './useSourceConsent';
import LocalOnlyOffer from './LocalOnlyOffer';
import ConsentNotices from './ConsentNotices';
import { type ConfirmedChange, type SourceStateControlProps } from './SourceStateControl';
import SourceRow from './SourceRow';

const PANEL: CSSProperties = {
  border: '1px solid var(--border-color)',
  borderRadius: '8px',
  padding: '12px 16px',
  fontSize: '13px',
  lineHeight: 1.5,
  color: 'var(--text-secondary)',
  backgroundColor: 'var(--card-background)',
};

export default function SourcesPanel() {
  const consent = useSourceConsent();
  const statement = consent.statement;
  const status = consent.status;
  const inForce = status?.inForce === true;
  const ids = statement?.sources.map((s) => s.sourceId) ?? [];
  // The states Allow writes (T7): the reader's own before a consent (R9 P2), else the stored ones on a re-ask too,
  // the defaults with nothing stored.
  const states = panelStates(consent, ids);
  const count = (state: SourceStateValue) => ids.filter((id) => states[id] === state).length;
  // Before a consent the lead counts what Allow will use; with no source to count there is none.
  const lead = inForce ? PANEL_LEAD : panelLeadBeforeConsent({ on: count('on'), askFirst: count('ask-first'), off: count('off') });
  const onAccount = status?.store === 'row';
  // The last change whose write succeeded (UX pass row 5): its row says so in a
  // status line. Cleared when another change starts; never set by a failed write.
  const [confirmed, setConfirmed] = useState<ConfirmedChange>(null);

  return (
    <section aria-labelledby="sources-panel-heading" style={PANEL}>
      <h2 id="sources-panel-heading" style={{ fontSize: '14px', fontWeight: 700, margin: '0 0 4px', color: 'var(--text-primary)' }}>
        {PANEL_HEADING}
      </h2>
      {lead !== '' && <p style={{ margin: '0 0 8px' }}>{lead}</p>}
      {/* R9 P4 (#662): the read that kept a consent given signed out on the account says so; the page keeps it until the reader's next change. */}
      {onAccount && inForce && status?.keptFromCookie === true && (
        <p role="status" style={{ margin: '0 0 8px', color: 'var(--text-primary)' }}>
          {PANEL_KEPT_ON_ACCOUNT}
        </p>
      )}
      {onAccount && inForce && <ConsentNotices />}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {(statement?.sources ?? []).map((source) => {
          const name = readerSourceName(source);
          const state = states[source.sourceId] ?? 'ask-first';
          const since = status?.states?.[source.sourceId]?.since;
          const control: SourceStateControlProps = { sourceId: source.sourceId, name, state, since, inForce, writing: consent.writing, setState: consent.setState, confirmed, setConfirmed };
          return <SourceRow key={source.sourceId} source={source} control={control} consent={consent} />;
        })}
      </ul>
      <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '8px', marginTop: '4px' }}>
        <p style={{ margin: '0 0 6px' }}>
          <a href="/privacy">{PANEL_PRIVACY_LINK}</a>
          {onAccount ? (
            <>
              {' · '}
              {/* UX-2 P4b (L13): Data source settings, the Settings overlay; a client-side link keeps the page mounted. */}
              <Link href={SETTINGS_HREF}>{SETTINGS_TEXT.link}</Link>
            </>
          ) : null}
        </p>
        <p style={{ margin: '0 0 6px' }}>
          <LocalOnlyOffer statement={statement} />
        </p>
        {inForce && (
          <button
            type="button"
            onClick={() => {
              void consent.revoke();
            }}
            disabled={consent.writing}
            style={{ padding: '4px 10px', fontSize: '12px', border: '1px solid var(--border-color)', borderRadius: '4px', backgroundColor: 'var(--white)', color: 'var(--text-primary)', cursor: 'pointer' }}
          >
            Withdraw consent to send questions to the AI provider
          </button>
        )}
      </div>
    </section>
  );
}
