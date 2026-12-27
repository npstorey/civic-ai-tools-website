'use client';

/**
 * The Settings overlay at `/settings` (UX-2 P4b; F2 = A as relay 8 amends it),
 * signed in and signed out.
 *
 * WHERE IT RENDERS. `mount` says how the reader reached it:
 *   - `intercepted`: a client-side navigation to `/settings` from any page,
 *     intercepted by the root `@modal` slot (`src/app/@modal/(.)settings`), so
 *     the overlay opens over the page it was opened from, which stays mounted
 *     (a question waiting at a pause keeps its stream). Closing goes back.
 *   - `page`: a direct load or a reload of `/settings`
 *     (`src/app/(app)/settings/page.tsx`): the overlay over the site's frame.
 *     There is no page to go back to, so closing goes to the host's front
 *     door (`/`, which the app host sends on to `/ask`).
 * Escape, the close control and the backdrop close it, and focus returns to
 * the opener; Tab stays inside (P4's `Dialog`). The two sub-pages are a P8 tab
 * pair: the arrow keys, Home and End move between them.
 *
 * DATA SOURCES (item 45). The lede (X22b on the account, item 19 in the
 * cookie); on the account, the notices with Dismiss and the date and version
 * line the dashboard's Sources tab carried, moved verbatim (M7); the search
 * (item 17) with its count (item 24) and empty line (item 22); one row per
 * configured source, the Sources panel's own (`SourceRow`), with its pause
 * card while a question waits on that source, listed by group (S4 W2a,
 * npstorey/civic-ai-tools#335: `SourceGroups`, each group's head with its
 * count and one control; a search lists the matching rows flat), under
 * "Enable all data sources" (C3-ALL = A); the local-only offer; the
 * privacy link; and "Withdraw consent to send questions to the AI provider"
 * (S4 W4 fix round 2, K2-L = a) whenever a consent is in force, signed
 * in or out, as the panel offers it (item 40's one withdraw sentence points
 * every reader here). Before a consent the controls are live and hold pending
 * states, as the panel's do (R9 P2). Above twelve sources, two filters under
 * the search: the place (S6 B3-1) and the topic (S7 W1,
 * npstorey/civic-ai-tools#371). The topics are read from `/api/sources/picker`
 * when the tab opens; until that read answers, and when it fails, there is no
 * topic filter and the rest of the tab works the same.
 *
 * ABOUT THESE SETTINGS (items 6-7). `PANEL_LEAD`, then S11 (S4 W2a, C2 = B),
 * item 43's words for this instance (new constants; `KEPT_*` stay the
 * privacy page's), the privacy link.
 */

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { Dialog } from '@/components/ui/Dialog';
import { Tabs } from '@/components/ui/Tabs';
import ConsentNotices from '@/components/sources/ConsentNotices';
import LocalOnlyOffer from '@/components/sources/LocalOnlyOffer';
import { loadPickerEntries, usePickerEntries } from '@/components/composer/picks/entries';
import SourceGroups, { PlaceFilter, TopicFilter } from '@/components/sources/SourceGroups';
import SourceRow from '@/components/sources/SourceRow';
import { groupOutcome, refusedLine, type ConfirmedChange, type SourceStateControlProps } from '@/components/sources/SourceStateControl';
import { ownSources, panelStates, useSourceConsent, type SourceStateValue } from '@/components/sources/useSourceConsent';
import type { FlowsSource } from '@/lib/flows/statement';
import {
  ABOUT_SET_ON_ITS_OWN,
  DISABLE_ALL_SOURCES,
  ENABLE_ALL_SOURCES,
  PANEL_KEPT_ON_ACCOUNT,
  PANEL_LEAD,
  PANEL_PRIVACY_LINK,
  SETTINGS_TEXT,
  disableAllDoneLine,
  enableAllDoneLine,
  panelLeadBeforeConsent,
  sourcesShownLine,
} from '@/lib/sources/copy';
import { groupOf, readerBlocks } from '@/lib/sources/reader-groups';
import { readerSourceName, sourceRowLines } from '@/lib/sources/source-name';
import { ALL_TOPICS, atPlace, coversManyTopics, matchingSources, namedFirst, onTopic, placeFilterShown, topicsOffered, type PlaceChoice } from '@/lib/sources/source-search';
import { friendlyStreamError } from '@/lib/streaming';
import { useHostLinks } from '@/components/HostLinksProvider';
import { HARNESS_SENTENCE, WHY_THESE_MODELS } from '@/components/composer/copy';
import { readAddressSource } from '@/components/SourceLanding';
import { useAnalyticsSite } from '@/components/analytics-notice/AnalyticsSiteProvider';
import AnalyticsTab from './AnalyticsTab';
import type { SettingsTab } from './settings-tab';

export interface SettingsOverlayProps {
  mount?: 'intercepted' | 'page';
  /**
   * The sub-page shown first. `analytics` (S4 W2d): the Analytics tab, which exists only on a site with analytics
   * configured; elsewhere it opens Data sources. The routes pass it from `?tab=analytics` (NE-2's link target).
   */
  initialTab?: SettingsTab;
}

export type { SettingsTab };

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * A stored date in words, "20 October 2026" (UX pass row 14(a)), read from the
 * value's first ten characters as written (an ISO date or timestamp, UTC), so
 * no time zone moves it a day. Anything else is returned as stored. Moved from
 * the dashboard's Sources tab with the line that reads it (M7).
 */
function dateInWords(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value;
  const month = MONTHS[Number(match[2]) - 1];
  return month ? `${Number(match[3])} ${month} ${match[1]}` : value;
}

const PARA = { margin: '0 0 10px' } as const;
const MUTED = { margin: '0 0 10px', color: 'var(--text-secondary)' } as const;

const noSubscription = () => () => {};
const noAddress = () => null;

function DataSources() {
  const consent = useSourceConsent();
  const status = consent.status;
  const statement = consent.statement;
  const inForce = status?.inForce === true;
  const onAccount = status?.store === 'row';
  const sources = statement?.sources ?? [];
  const ids = sources.map((s) => s.sourceId);
  const states = panelStates(consent, ids);
  const count = (state: SourceStateValue) => ids.filter((id) => states[id] === state).length;
  const [query, setQuery] = useState('');
  // The last change whose write succeeded: its row confirms it (the panel's rule, UX pass row 5).
  const [confirmed, setConfirmed] = useState<ConfirmedChange>(null);
  // S6 B3-1 (card 1 = A): the search also reads each source's place names, and above twelve sources a place choice
  // narrows the list to one level. Either one lists the matching rows flat, under the count line.
  const [place, setPlace] = useState<PlaceChoice>('all');
  // S7 W1 (npstorey/civic-ai-tools#371): each source's categories, from the picker's read, made when the tab opens.
  const [topic, setTopic] = useState<string>(ALL_TOPICS);
  const served = usePickerEntries();
  useEffect(() => {
    void loadPickerEntries();
  }, []);
  const categoriesById = new Map((served?.entries ?? []).map((entry) => [entry.sourceId, entry.categories]));
  const searchable = sources.map((source) => ({ sourceId: source.sourceId, name: readerSourceName(source), what: sourceRowLines(source).what, placeNames: source.place?.names, categories: categoriesById.get(source.sourceId), source }));
  const placeShown = placeFilterShown(searchable.length);
  const placeChoice: PlaceChoice = placeShown ? place : 'all';
  // Topic, place and words apply together; the sources that name the topic come before the general ones, which say
  // they cover many topics. A topic no longer offered is "All topics".
  const topics = placeShown ? topicsOffered(searchable.map((s) => s.categories)) : [];
  const topicChoice = topics.some((choice) => choice.topic === topic) ? topic : ALL_TOPICS;
  const kept = matchingSources(searchable, query).filter((s) => atPlace(s.source.place?.level, placeChoice) && onTopic(s.categories, topicChoice));
  const shown = namedFirst(kept, topicChoice, (s) => s.categories);
  const narrowed = query.trim() !== '' || placeChoice !== 'all' || topicChoice !== ALL_TOPICS;
  // S4 W2a: the groups, the sources set on their own (the mark), and one row builder for the groups and the search.
  const blocks = readerBlocks(sources);
  const grouped = new Set(blocks.flatMap((block) => (block.kind === 'group' ? block.members.map((m) => m.sourceId) : [])));
  const own = ownSources(consent);
  const allConfirmed = confirmed !== null && 'group' in confirmed && confirmed.group === 'all' ? confirmed : null;
  const row = (source: FlowsSource, marked: boolean) => {
    const control: SourceStateControlProps = {
      sourceId: source.sourceId,
      name: readerSourceName(source),
      state: states[source.sourceId] ?? 'ask-first',
      since: status?.states?.[source.sourceId]?.since,
      inForce,
      writing: consent.writing,
      setState: consent.setState,
      confirmed,
      setConfirmed,
      // The consent's own date line above carries the date (as the dashboard's tab did).
      sinceLine: false,
    };
    const general = topicChoice !== ALL_TOPICS && coversManyTopics(categoriesById.get(source.sourceId));
    return <SourceRow key={source.sourceId} source={source} control={control} consent={consent} marked={marked} coversManyTopics={general} />;
  };
  const lead = inForce ? '' : panelLeadBeforeConsent({ on: count('on'), askFirst: count('ask-first'), off: count('off') });
  // "Ask with this source" lands here as `/settings?source=<id>` (UX-2 P6 + P10, item 7; 0d item 9). The list marks the
  // row it was opened for (`data-target-source`) and brings that row into view inside the dialog's own scroller. An id
  // this instance does not list marks nothing, and focus stays where the Dialog puts it (Close).
  // Fix round 2, A3 (b) (OA-942): the row itself carries the mark the directory gives that source's card
  // (`data-landing-target`, its border and tint in globals.css), set BEFORE the scroll so the scroll counts it, and takes
  // focus, named by the source's reader name (the row's own first line), so no radio holds focus and an arrow key changes
  // no setting. SourceRow is not changed: the overlay marks and focuses the row it rendered, found inside its own marked
  // list. The Dialog focuses Close in the same commit (a parent's effect runs after its child's), so the row takes focus
  // a frame later, without scrolling again.
  const addressSource = useSyncExternalStore(noSubscription, readAddressSource, noAddress);
  const targetSource = addressSource !== null && ids.includes(addressSource) ? addressSource : null;
  const targetName = searchable.find((s) => s.sourceId === targetSource)?.name ?? null;
  // Fix round 4 (#729): the landing ends when its target does. An overlay rendered again at an address with no source (or
  // another one) takes back what the landing set on its row: the attribute, `tabindex` and `aria-label`, and a focus not
  // yet given; focus the row holds goes to the dialog's first enabled button (Close), where a no-source open puts it.
  // `broughtIntoView` is reset with it, so a later landing on the same source marks and focuses the row again. One
  // effect does both, so the order React runs a component's effects in cannot clear a landing just made.
  const broughtIntoView = useRef<string | null>(null);
  const landing = useRef<{ row: HTMLElement; cancelFocus: () => void } | null>(null);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const landed = landing.current;
    if (landed !== null && broughtIntoView.current !== targetSource) {
      landing.current = null;
      broughtIntoView.current = null;
      landed.cancelFocus();
      if (document.activeElement === landed.row) {
        landed.row.closest<HTMLElement>('[role="dialog"]')?.querySelector<HTMLElement>('button:not([disabled])')?.focus();
      }
      landed.row.removeAttribute('data-landing-target');
      landed.row.removeAttribute('tabindex');
      landed.row.removeAttribute('aria-label');
    }
    if (targetSource === null || broughtIntoView.current === targetSource) return;
    // #790 item 3: a reopened overlay renders first while the page's address still holds the source of an earlier
    // landing; the router writes `/settings` into the address in the same commit, before this effect runs. So the
    // landing reads the address again here and lands only when it still names the source the render read.
    if (readAddressSource() !== targetSource) return;
    // A quoted attribute value: only a backslash and a double quote need escaping (the id is one the statement lists).
    // S4 W2a: a row in a group sits in the group's own list under the marked one, so the row is any descendant.
    const id = targetSource.replace(/["\\]/g, '\\$&');
    const row = document.querySelector<HTMLElement>(`ul[data-target-source="${id}"] li[data-source="${id}"]`);
    if (!row) return;
    broughtIntoView.current = targetSource;
    row.setAttribute('data-landing-target', '');
    row.scrollIntoView({ block: 'nearest' });
    row.tabIndex = -1;
    if (targetName !== null) row.setAttribute('aria-label', targetName);
    const focusRow = () => row.focus({ preventScroll: true });
    let cancelFocus: () => void;
    if (typeof requestAnimationFrame === 'function') {
      const frame = requestAnimationFrame(focusRow);
      cancelFocus = () => cancelAnimationFrame(frame);
    } else {
      const timer = setTimeout(focusRow, 0);
      cancelFocus = () => clearTimeout(timer);
    }
    landing.current = { row, cancelFocus };
  }, [targetSource, targetName, shown.length]);

  return (
    <div style={{ fontSize: '14px', lineHeight: 1.6, color: 'var(--text-primary)' }}>
      <p style={PARA}>{onAccount ? SETTINGS_TEXT.ledeWithAccount : SETTINGS_TEXT.ledeCookie}</p>
      {lead !== '' && <p style={MUTED}>{lead}</p>}
      {/* R9 P4 (#662), moved from the Sources panel (UX-2 P4b): the read that kept a consent given signed out on the
          account says so; the page keeps it until the reader's next change. */}
      {onAccount && inForce && status?.keptFromCookie === true && <p role="status" style={PARA}>{PANEL_KEPT_ON_ACCOUNT}</p>}
      {onAccount && inForce && <ConsentNotices />}
      {onAccount && inForce && (
        <p style={PARA}>
          {/* One string per sentence, so the markup carries no separators between its parts. */}
          {`Given on ${status?.consentedAt ? dateInWords(String(status.consentedAt)) : 'a date not recorded'}.`}
          {` It refers to the statement of where a question can go as it stood on ${status?.consentedFlowsDate ? dateInWords(status.consentedFlowsDate) : 'a date not recorded'} (version ${status?.consentedBaseVersion?.slice(0, 8) ?? 'not recorded'}).`}
        </p>
      )}
      {/* S4 W2a (C3-ALL = A): "Enable all data sources" above the rows, and S97 after a write that succeeded. */}
      <div data-part="enable-all" style={{ margin: '0 0 10px' }}>
        <button
          type="button"
          className="source-enable-all"
          disabled={consent.writing || ids.length === 0}
          onClick={() => {
            setConfirmed(null);
            const writes = inForce;
            void consent.enableAll().then((ok) => {
              if (writes) setConfirmed(groupOutcome(ok, 'all', enableAllDoneLine(ids.length)));
            });
          }}
        >
          {ENABLE_ALL_SOURCES}
        </button>
        {/* S4 W4-B (K2 = A): "Disable all data sources" beside it, only while a consent is in force; the withdraw button
            stays below. Its status line is the same one, under both. */}
        {inForce && (
          <>
            {' '}
            <button
              type="button"
              className="source-enable-all"
              data-part="disable-all"
              disabled={consent.writing || ids.length === 0}
              onClick={() => {
                setConfirmed(null);
                void consent.disableAll().then((ok) => {
                  setConfirmed(groupOutcome(ok, 'all', disableAllDoneLine(ids.length)));
                });
              }}
            >
              {DISABLE_ALL_SOURCES}
            </button>
          </>
        )}
        {allConfirmed &&<div role="status" data-part="enable-all-done">{'refused' in allConfirmed ? refusedLine(allConfirmed.accounts) : allConfirmed.line}</div>}
      </div>
      <input
        type="search"
        aria-label={SETTINGS_TEXT.search}
        placeholder={SETTINGS_TEXT.searchHint}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        style={{ width: '100%', boxSizing: 'border-box', padding: '6px 10px', fontSize: '14px', border: '1px solid var(--border-color)', borderRadius: '6px', margin: '0 0 6px' }}
      />
      {placeShown && <PlaceFilter value={placeChoice} onChange={setPlace} />}
      {topics.length > 0 && <TopicFilter topics={topics} value={topicChoice} onChange={setTopic} />}
      {narrowed && (
        <p role="status" style={{ margin: '0 0 6px', fontSize: '13px', color: 'var(--text-secondary)' }}>
          {sourcesShownLine(shown.length, searchable.length)}
        </p>
      )}
      {shown.length === 0 && searchable.length > 0 && <p style={MUTED}>{SETTINGS_TEXT.noMatch}</p>}
      {/* FIX-1 D9 = A (website #786 item 4): `/api/flows` could not be read, so there is no list; N2 in its place says
          why, and how to read it again (opening Settings reads it, `useSourceConsent`'s mount). S6 B2-Q3: where the route
          said the sources failed their integrity check, the run routes' words for it take N2's place. */}
      {consent.loaded && statement === null ? (
        <p data-part="sources-not-loaded" style={MUTED}>
          {consent.statementCode === 'mcp_unavailable' ? friendlyStreamError({ code: 'mcp_unavailable' }) : SETTINGS_TEXT.notLoaded}
        </p>
      ) : !narrowed ? (
        // S4 W2a (B1): the sources by group; a search lists the matching rows flat, each with its mark.
        <SourceGroups
          sources={sources}
          states={states}
          own={own}
          consent={consent}
          confirmed={confirmed}
          setConfirmed={setConfirmed}
          renderRow={row}
          openGroup={targetSource === null ? null : groupOf(blocks, targetSource)?.classId ?? null}
          listProps={{ 'data-target-source': targetSource ?? undefined }}
        />
      ) : (
        <ul data-target-source={targetSource ?? undefined} style={{ listStyle: 'none', margin: '0 0 10px', padding: 0, fontSize: '13px', color: 'var(--text-secondary)' }}>
          {shown.map(({ source }) => row(source, grouped.has(source.sourceId) && own.has(source.sourceId)))}
        </ul>
      )}
      <p style={MUTED}>
        <LocalOnlyOffer statement={statement} />
      </p>
      <p style={PARA}>
        <a href="/privacy">{PANEL_PRIVACY_LINK}</a>
      </p>
      {inForce && (
        <button
          type="button"
          onClick={() => {
            void consent.revoke();
          }}
          disabled={consent.writing}
          style={{ padding: '6px 14px', fontSize: '13px', border: '1px solid var(--border-color)', borderRadius: '4px', backgroundColor: 'var(--white)', color: 'var(--text-primary)', cursor: 'pointer' }}
        >
          Withdraw consent to send questions to the AI provider
        </button>
      )}
    </div>
  );
}

function About() {
  const consent = useSourceConsent({ load: false });
  const accounts = consent.status?.accounts === true;
  // UX-2 P3b-2 (fix 11): `/learn` is withheld on the app host, so the link goes to the marketing origin when the instance
  // names one; a plain link, as the privacy link below is, so it leaves the overlay with the page.
  const { marketingOrigin } = useHostLinks();
  return (
    <div style={{ fontSize: '14px', lineHeight: 1.6, color: 'var(--text-primary)' }}>
      <p style={PARA}>{PANEL_LEAD}</p>
      {/* S4 W2a (C2 = B): S11, one sentence after the tab's first. */}
      <p style={PARA}>{ABOUT_SET_ON_ITS_OWN}</p>
      <p style={PARA}>{accounts ? SETTINGS_TEXT.aboutKeptWithAccounts : SETTINGS_TEXT.aboutKeptWithoutAccounts}</p>
      {/* UX-2 P3b-2 (2F; Q2 = A, Q8 = A; C2 = A): the harness sentence, here only, and the link the gear's region carried. */}
      <p style={PARA}>{HARNESS_SENTENCE}</p>
      <p style={PARA}>
        <a href={`${marketingOrigin ?? ''}/learn#model-selection`}>{WHY_THESE_MODELS}</a>
      </p>
      <p style={PARA}>
        <a href="/privacy">{PANEL_PRIVACY_LINK}</a>
      </p>
    </div>
  );
}

export default function SettingsOverlay({ mount = 'intercepted', initialTab = 'data-sources' }: SettingsOverlayProps) {
  const router = useRouter();
  // #759: the overlay holds the consent store for both sub-pages, so a switch between them never empties it.
  useSourceConsent();
  // S4 W2d (NC = C; P1, hub #335 comment 7255884183): "Analytics" between the two, on a site with analytics only.
  const analytics = useAnalyticsSite() !== null;
  const [chosen, setTab] = useState<SettingsTab>(initialTab);
  const tab: SettingsTab = chosen === 'analytics' && !analytics ? 'data-sources' : chosen;
  // One navigation per opening. A soft navigation is asynchronous: until it
  // unmounts the overlay, the overlay is still open and still the top modal, so
  // a second quick Escape or close click would call `back()` again and leave
  // the page beneath. A reopen is a new mount, with a fresh flag.
  // THE RISK, stated: a navigation that never unmounted the overlay would leave
  // it unable to close. Both do unmount it: `back()` leaves `/settings`, which
  // `InterceptedSettings` renders on alone, and `push('/')` leaves the page.
  const closing = useRef(false);
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    if (mount === 'intercepted') router.back();
    else router.push('/');
  };
  return (
    <Dialog open onClose={close} title={SETTINGS_TEXT.heading}>
      <Tabs
        label={SETTINGS_TEXT.heading}
        tabs={[
          { id: 'data-sources', label: SETTINGS_TEXT.tabs.dataSources },
          ...(analytics ? [{ id: 'analytics', label: SETTINGS_TEXT.tabs.analytics }] : []),
          { id: 'about', label: SETTINGS_TEXT.tabs.about },
        ]}
        selectedId={tab}
        onSelect={(id) => setTab(id === 'about' ? 'about' : id === 'analytics' ? 'analytics' : 'data-sources')}
      >
        {tab === 'data-sources' ? <DataSources /> : tab === 'analytics' ? <AnalyticsTab /> : <About />}
      </Tabs>
    </Dialog>
  );
}
