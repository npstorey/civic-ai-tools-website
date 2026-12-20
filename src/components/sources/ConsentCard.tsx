'use client';

/**
 * The first-consent card (R6 W3, #632 anchor W3 item 2; design §4.4): shown
 * before the first question on a fresh session, and whenever a route answers
 * `consent_required`. **Allow** stores the states the Settings overlay shows
 * (D6; the site's defaults where the reader changed nothing) and the surface
 * then sends the question; **Don't allow** sends nothing and stores nothing,
 * and the reader is asked again on the next question (item 11). The two are
 * equal in size and style (D4 = A).
 *
 * The card as the owner ruled it (UX-2 P4b; #729 comment 6727853028), in
 * order: the heading, a question and the card's accessible name; while the
 * statement loads, the loading line; the two buttons; what Allow does
 * (`CONSENT_CARD.effect`); what Allow enables (S4 W2c, below); the change
 * line, whose "Data source settings" is the link to the Settings overlay (a
 * client-side link, so a page beneath stays mounted); the privacy page's link;
 * then the cookie sentence. No "Allow all data sources" here (S3): it is the
 * pause's. The recipients and what each says it keeps are the privacy page's,
 * the card's full layer. NB-2 C (S4 W2c) removed the analytics line: the load
 * notice steps aside while the card shows.
 *
 * WHAT ALLOW ENABLES (S4 W2c, npstorey/civic-ai-tools#335; C7 C, G0-3 = A).
 * Read from the states Allow writes (`panelStates`), so the card names what
 * the write does: the site's defaults, a change the reader made in Settings
 * first, or the stored states on a consent asked again. On a site that can
 * ask at the pause (`canPauseToAsk`), the sources Allow enables, one to a line
 * (S138), then the directory's portal counts for those of them that are
 * portal platforms (S139). The lead says "core" only when the list is
 * exactly the first-Allow sources this site configures (`isFirstAllowSet`;
 * S4 W4 fix round 1, F-1); any other list, as the stored states or a change
 * in Settings can give, takes S138's ruled form. On a site that cannot ask, how many of the
 * configured sources Allow enables (S44). Until the routing and the store are
 * read, neither: the card does not guess which site it is on.
 *
 * ALLOW WAITS (S4 fix round, GR1-B finding 2, shape W). Until the status,
 * the statement, the routing and the store are all read, Allow is disabled
 * and the loading line shows, so Allow never writes sources the card has not
 * named. The decision read is tried once more on a failure (`readRouting`);
 * if it fails again, Allow stays disabled until the page is loaded again.
 *
 * Every sentence that is true only on some instances renders only there:
 * "on your account" with a database, the list where the site can ask, the
 * count where it cannot.
 */

import { useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { CARD_COOKIE_WITH_ACCOUNTS, CARD_COOKIE_WITHOUT_ACCOUNTS, CONSENT_CARD, FIRST_ALLOW_TEXT, SETTINGS_HREF } from '@/lib/sources/copy';
import { DIRECTORY_PORTAL_COUNTS, PORTAL_PLATFORM_SOURCE, isFirstAllowSet } from '@/lib/sources/first-allow';
import { readerSourceName } from '@/lib/sources/source-name';
import { canPauseToAsk, panelStates, useSourceConsent } from './useSourceConsent';

interface ConsentCardProps {
  /** Called after Allow has stored the consent; the surface then sends the question. */
  onAllow?: () => void;
  /** Called on "Don't allow"; nothing has been sent or stored. */
  onNotNow?: () => void;
}

const BUTTON: CSSProperties = {
  flex: '1 1 0',
  minWidth: '120px',
  padding: '10px 16px',
  fontSize: '14px',
  fontWeight: 600,
  borderRadius: '6px',
  border: '1px solid var(--accent)',
  backgroundColor: 'var(--white)',
  color: 'var(--accent)',
  cursor: 'pointer',
};

export default function ConsentCard({ onAllow, onNotNow }: ConsentCardProps) {
  const consent = useSourceConsent();
  const [answering, setAnswering] = useState(false);
  const statement = consent.statement;
  const accounts = consent.status?.accounts === true;

  // What Allow enables: the configured sources the states Allow writes have On, in the statement's order.
  const sources = statement?.sources ?? [];
  const states = consent.status ? panelStates(consent, sources.map((s) => s.sourceId)) : {};
  const enabled = sources.filter((s) => states[s.sourceId] === 'on');
  // Allow and the loading line wait on all four reads (S4 fix round, GR1-B finding 2, shape W): the card does not offer
  // Allow before it knows what Allow enables. `known` also needs a configured source; the wait does not.
  const read = consent.status !== null && statement !== null && consent.routing !== null && consent.store !== null;
  const known = read && sources.length > 0;
  const asks = known && canPauseToAsk(consent);
  const cannotAsk = known && !asks;
  const enables = (id: string) => enabled.some((s) => s.sourceId === id);
  // "Core" only over the site's first-Allow set, compared as a set (F-1).
  const core = isFirstAllowSet(sources.map((s) => s.sourceId), enabled.map((s) => s.sourceId));
  const portals = FIRST_ALLOW_TEXT.portals(
    enables(PORTAL_PLATFORM_SOURCE.socrata) ? DIRECTORY_PORTAL_COUNTS.socrata : null,
    enables(PORTAL_PLATFORM_SOURCE.ckan) ? DIRECTORY_PORTAL_COUNTS.ckan : null,
  );

  // The change line's "Data source settings" is the link (D3 = A), as `NoSourcesOnLine` splits its sentence.
  const at = CONSENT_CARD.changeLine.indexOf(CONSENT_CARD.settingsLink);
  const changeBefore = CONSENT_CARD.changeLine.slice(0, at);
  const changeAfter = CONSENT_CARD.changeLine.slice(at + CONSENT_CARD.settingsLink.length);

  const allow = async () => {
    setAnswering(true);
    try {
      if (await consent.allow()) onAllow?.();
    } finally {
      setAnswering(false);
    }
  };

  return (
    <section
      aria-labelledby="consent-card-heading"
      data-consent-card=""
      style={{
        border: '1px solid var(--border-color)',
        borderRadius: '8px',
        padding: '16px 20px',
        backgroundColor: 'var(--card-background)',
        fontSize: '14px',
        lineHeight: 1.6,
        color: 'var(--text-primary)',
      }}
    >
      <h2 id="consent-card-heading" style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 8px' }}>
        {CONSENT_CARD.heading}
      </h2>
      {!read && <p style={{ margin: '0 0 8px', color: 'var(--text-secondary)' }}>Reading where a question can go…</p>}
      <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', margin: '4px 0 12px' }}>
        <button type="button" style={BUTTON} onClick={allow} disabled={answering || !read}>
          Allow
        </button>
        <button type="button" style={BUTTON} onClick={() => onNotNow?.()} disabled={answering}>
          {CONSENT_CARD.decline}
        </button>
      </div>
      <p style={{ margin: '0 0 8px' }}>{CONSENT_CARD.effect}</p>
      {asks && enabled.length > 0 && (
        <>
          <p style={{ margin: '0 0 2px' }}>{FIRST_ALLOW_TEXT.lead(enabled.length, core)}</p>
          <ul data-first-allow="" style={{ margin: '0 0 8px', paddingLeft: '20px' }}>
            {enabled.map((source) => (
              <li key={source.sourceId}>{readerSourceName(source)}</li>
            ))}
          </ul>
        </>
      )}
      {asks && portals !== '' && <p style={{ margin: '0 0 8px' }}>{portals}</p>}
      {cannotAsk && <p style={{ margin: '0 0 8px' }}>{FIRST_ALLOW_TEXT.count(enabled.length, sources.length)}</p>}
      <p style={{ margin: '0 0 8px' }}>
        {changeBefore}
        <Link href={SETTINGS_HREF}>{CONSENT_CARD.settingsLink}</Link>
        {changeAfter}
      </p>
      <p style={{ margin: '0 0 12px' }}>
        <a href="/privacy">{CONSENT_CARD.fullStatement}</a>
      </p>
      <p style={{ margin: 0, color: 'var(--text-secondary)' }}>{accounts ? CARD_COOKIE_WITH_ACCOUNTS : CARD_COOKIE_WITHOUT_ACCOUNTS}</p>
    </section>
  );
}
