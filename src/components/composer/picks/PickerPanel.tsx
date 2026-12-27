'use client';

/**
 * The picker (S3-B W1, npstorey/civic-ai-tools#318; the owner's W0 rulings D1 = B, D2 = A, D9 = A; the ORCH's R1, R4,
 * R6): "Only the ones I pick", as a panel under the question box, and above it once the box is docked. Loaded on its
 * own (`./load-picker.ts`), so the first page's code does not carry it.
 *
 * THE PANEL (R6). A named region (`role="region"`, `aria-labelledby` on S12), never a bare `div`. Its header row holds
 * S12 and the site's × "Close" (`Dialog.tsx`'s, `ui-close`), outside the panel's own scroll, so the control stays in
 * view in the docked panel. Escape closes it too. On close, focus goes back to what opened it: the menu's trigger, or
 * "Change".
 *
 * THE LIST. Before any words (R1), the site's set-up sources in Settings' order, the flows statement's. With words,
 * the router's own search over the entries the server serves (`./search.ts`, `./entries.ts`; S6 B1: the loaded
 * inventory's, read on the server only), in the ranking's order: a set-up source as the
 * Settings row (`SourceRow`) with a pick control (S4); a source the site has not set up with its name, its "what"
 * line and S6a, no control and no pick (D2 = A). A query the search can match no word of reads as no words; S3 shows
 * only for a query with a searchable word and no hit. A pack the portal lock removes is never a hit (G0-6 = A).
 *
 * THE PICK (G0-3 = A, B10). A pick changes no setting. An Off row cannot be picked, and shows S5, until its own control
 * reads On or Ask first; a picked row set to Off loses its pick (the mount drops it, `QueryForm`).
 *
 * THE ROW'S CONTROL is Settings' own (`SourceStateButtons`, `SourceStateConfirmation`, through `SourceRow`), given the
 * same props Settings gives it, from the same `useSourceConsent` (the ORCH's A13).
 *
 * THE GROUPS (S4 W2a, npstorey/civic-ai-tools#335; C1 = A). Before any words the list is Settings' grouping
 * (`SourceGroups`): a group's head with its count and one control, and its rows, each with its pick. With words the
 * ranking's hits are listed flat, as before, a row set on its own inside a group carrying the mark (S10).
 *
 * THE TOPIC (S7 W1, npstorey/civic-ai-tools#371). Above twelve sources, under the place choice, a menu of the topics the
 * listed sources name (`topicsOffered`), once the entries are read: they carry the categories. A topic keeps the
 * sources that name it and every source that covers many topics, each of those labelled so. Before any words the ones
 * that name the topic come first; with words the ranking's order is kept. Topic, place and words apply together.
 */

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { FlowsSource, FlowsStatement } from '@/lib/flows/statement';
import { SETTINGS_TEXT, TOPIC_FILTER_TEXT } from '@/lib/sources/copy';
import { readerSourceName, sourceRowLines } from '@/lib/sources/source-name';
import SourceGroups, { PlaceFilter, TopicFilter } from '@/components/sources/SourceGroups';
import { ALL_TOPICS, atPlace, coversManyTopics, namedFirst, onTopic, placeFilterShown, topicsOffered, type PlaceChoice } from '@/lib/sources/source-search';
import SourceRow from '@/components/sources/SourceRow';
import type { ConfirmedChange, SourceStateControlProps } from '@/components/sources/SourceStateControl';
import { ownSources, panelStates, useSourceConsent, type SourceStateValue } from '@/components/sources/useSourceConsent';
import { readerBlocks } from '@/lib/sources/reader-groups';
import { PICKER_TEXT } from '../copy';
import { usePickerEntries } from './entries';
import { hasSearchableWord, readerRanking, type PickerEntries } from './search';
import { closePicker, setPickerQuery, togglePick, usePicks } from './store';

/** One row of the list: a source the statement lists, or a hit this site has not set up. */
type PickerRow =
  | { kind: 'set-up'; sourceId: string; source: FlowsSource; name: string }
  | { kind: 'not-set-up'; sourceId: string; name: string; what: string | null };

/** The categories the served entries state for a source (S7 W1), or undefined where none is read. */
function categoriesIn(served: PickerEntries | null): (sourceId: string) => readonly string[] | undefined {
  const byId = new Map((served?.entries ?? []).map((entry) => [entry.sourceId, entry.categories]));
  return (sourceId) => byId.get(sourceId);
}

/**
 * The rows for `query`: R1's list before any words, the ranking's hits after. The ranking reads the entries the server
 * serves (`served`, S6 B1); until they are read, or when the read failed, the list is R1's, as before any words.
 *
 * S6 B3-1 (card 1 = A): `place` keeps the rows of one level, before words and after; the ranking itself, the picker's
 * index, is unchanged (R1 = A), and its order is kept.
 *
 * S7 W1: `topic` keeps the rows of one topic and the general ones, before words the ones that name it first.
 */
export function pickerRows(
  query: string,
  statement: FlowsStatement | null,
  served: PickerEntries | null,
  place: PlaceChoice = 'all',
  topic: string = ALL_TOPICS,
): { rows: PickerRow[]; searched: boolean } {
  const sources = statement?.sources ?? [];
  const categoriesOf = categoriesIn(served);
  const setUp = (source: FlowsSource): PickerRow => ({ kind: 'set-up', sourceId: source.sourceId, source, name: readerSourceName(source) });
  if (!hasSearchableWord(query) || served === null) {
    const kept = sources.filter((source) => atPlace(source.place?.level, place) && onTopic(categoriesOf(source.sourceId), topic));
    return { rows: namedFirst(kept, topic, (source) => categoriesOf(source.sourceId)).map(setUp), searched: false };
  }
  const rows = readerRanking(query, served).flatMap((id): PickerRow[] => {
    if (!onTopic(categoriesOf(id), topic)) return [];
    const source = sources.find((s) => s.sourceId === id);
    if (source) return atPlace(source.place?.level, place) ? [setUp(source)] : [];
    const entry = served.entries.find((e) => e.sourceId === id);
    if (!entry || !atPlace(entry.place?.level, place)) return [];
    const { what } = sourceRowLines({
      sourceId: id,
      publisher: 'not stated',
      variant: { variant: 'remote', kind: 'remote', runsAt: 'other' } as FlowsSource['variant'],
      ...(entry.place ? { place: entry.place } : {}),
      ...(entry.base !== undefined ? { base: entry.base } : {}),
    });
    return [{ kind: 'not-set-up', sourceId: id, name: readerSourceName(entry), what }];
  });
  return { rows, searched: true };
}

/** The open modal (`Dialog.tsx`'s `aria-modal` panel) that holds `active`, if any. */
function modalHolding(active: Element | null): Element | null {
  return active && typeof active.closest === 'function' ? active.closest('[aria-modal="true"]') : null;
}

/**
 * Focus back to `opener` once `modal` has left the page (FIX-1, website #786 item 3). The modal returns focus first, to
 * what had it when it opened (`useModalFocus`); only where that returned it nowhere (its opener left the page with the
 * panel, so focus is on the body) does the panel's opener take it. Measured at the base: the panel's close focused its
 * opener behind the open overlay, and the overlay's close then restored the page's scroll with that opener off screen
 * (FX0's check 6, -305.7 px at 390). Focusing after the close scrolls the opener into view.
 */
function returnFocusAfter(modal: Element, opener: HTMLElement): void {
  if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return;
  const observer = new MutationObserver(() => {
    if (modal.isConnected) return;
    observer.disconnect();
    const settle = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (run: () => void) => setTimeout(run, 0);
    settle(() => {
      const active = document.activeElement;
      if ((active === null || active === document.body) && opener.isConnected) opener.focus();
    });
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

const ROW = { padding: '8px 0', borderTop: '1px solid var(--border-color)' } as const;
const capitalized = (what: string | null) => (what === null ? null : what.charAt(0).toUpperCase() + what.slice(1));

/** S4: a row's pick control. Disabled on an Off row, with S5 under it as its description (fix round 1, item 1: the
 *  reason reaches a reader who hears the control, not only one who sees the line). */
export function PickControl({ sourceId, name, state, picked }: { sourceId: string; name: string; state: SourceStateValue; picked: boolean }) {
  const off = state === 'off';
  const reasonId = `pick-off-reason-${useId()}`;
  return (
    <div data-part="pick-control" style={{ marginTop: '6px' }}>
      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: off ? 'var(--text-muted)' : 'var(--text-primary)', fontWeight: 500, cursor: off ? 'not-allowed' : 'pointer' }}>
        <input
          type="checkbox"
          aria-label={PICKER_TEXT.pickName(name)}
          checked={!off && picked}
          disabled={off}
          aria-describedby={off ? reasonId : undefined}
          onChange={() => togglePick(sourceId)}
        />
        {PICKER_TEXT.pick}
      </label>
      {off ? <div id={reasonId} data-part="pick-off-reason">{PICKER_TEXT.offReason}</div> : null}
    </div>
  );
}

/** A hit this site has not set up: its name, its "what" line, the general label where `SourceRow` has it (S7 W1), and
 *  S6a; no control, no pick. */
function NotSetUpRow({ row, general }: { row: Extract<PickerRow, { kind: 'not-set-up' }>; general: boolean }) {
  const what = capitalized(row.what);
  return (
    <li data-source={row.sourceId} data-row-kind="not-set-up" style={ROW}>
      <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{row.name}</div>
      {what !== null && <div>{what}</div>}
      {general && <div data-part="covers-many-topics">{TOPIC_FILTER_TEXT.general}</div>}
      <div data-part="not-set-up" style={{ marginTop: '4px' }}>{PICKER_TEXT.notSetUp}</div>
    </li>
  );
}

export default function PickerPanel({ docked }: { docked: boolean }) {
  const consent = useSourceConsent({ load: false });
  const picks = usePicks();
  const served = usePickerEntries();
  const headingId = `pick-panel-heading-${useId()}`;
  const [confirmed, setConfirmed] = useState<ConfirmedChange>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // Focus: into the search field on open; back to what opened the panel on close (R6; `Dialog.tsx`'s rule).
  useEffect(() => {
    const opener = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    searchRef.current?.focus();
    return () => {
      if (!opener || typeof opener.focus !== 'function') return;
      // FIX-1 (website #786 item 3): closed while a modal over the page holds focus (the Settings overlay, whose
      // refresh closed the panel). Focus stays in the modal, and comes back to the opener only after the modal closes.
      const modal = modalHolding(document.activeElement);
      if (modal) returnFocusAfter(modal, opener);
      else if (opener.isConnected) opener.focus();
    };
  }, []);

  const statement = consent.statement;
  // A later refresh whose `/api/flows` read failed (after a refused route, or a save) leaves no statement to list the
  // sources by or to word a hit by (S3-B F fix round 1, F-6): the panel closes, as a failed load of its code closes it
  // (`load-picker.ts`), and the option stays disabled until a read succeeds (`HarnessMenu.tsx`).
  useEffect(() => {
    if (statement === null) closePicker();
  }, [statement]);
  const ids = statement?.sources.map((s) => s.sourceId) ?? [];
  const states = panelStates(consent, ids);
  const inForce = consent.status?.inForce === true;
  // S6 B3-1 (card 1 = A): above twelve sources, the place choice narrows the rows to one level, listed flat.
  const [place, setPlace] = useState<PlaceChoice>('all');
  const placeShown = placeFilterShown(ids.length);
  const placeChoice: PlaceChoice = placeShown ? place : 'all';
  // S7 W1: the topic, under the place choice, over the topics the listed sources name. A topic no longer offered is
  // "All topics".
  const [topic, setTopic] = useState<string>(ALL_TOPICS);
  const categoriesOf = categoriesIn(served);
  const topics = placeShown ? topicsOffered(ids.map(categoriesOf)) : [];
  const topicChoice = topics.some((choice) => choice.topic === topic) ? topic : ALL_TOPICS;
  const labelled = (sourceId: string) => topicChoice !== ALL_TOPICS && coversManyTopics(categoriesOf(sourceId));
  const { rows, searched } = pickerRows(picks.query, statement, served, placeChoice, topicChoice);
  const flat = searched || placeChoice !== 'all' || topicChoice !== ALL_TOPICS;
  // S4 W2a: the sources set on their own (the mark, inside a group), and the row Settings renders, with its pick.
  const own = ownSources(consent);
  const grouped = new Set(readerBlocks(statement?.sources ?? []).flatMap((block) => (block.kind === 'group' ? block.members.map((m) => m.sourceId) : [])));
  const setUpRow = (source: FlowsSource, name: string, marked: boolean) => {
    const state = states[source.sourceId] ?? 'ask-first';
    const control: SourceStateControlProps = {
      sourceId: source.sourceId,
      name,
      state,
      since: consent.status?.states?.[source.sourceId]?.since,
      inForce,
      writing: consent.writing,
      setState: consent.setState,
      confirmed,
      setConfirmed,
      sinceLine: false,
    };
    return (
      <SourceRow
        key={source.sourceId}
        source={source}
        control={control}
        consent={consent}
        marked={marked}
        coversManyTopics={labelled(source.sourceId)}
        pick={<PickControl sourceId={source.sourceId} name={name} state={state} picked={picks.picked.includes(source.sourceId)} />}
      />
    );
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closePicker();
    }
  };

  return (
    <section
      role="region"
      aria-labelledby={headingId}
      data-part="pick-panel"
      onKeyDown={onKeyDown}
      style={{
        display: 'flex',
        flexDirection: 'column',
        border: '1px solid var(--border-color)',
        borderRadius: '6px',
        backgroundColor: 'var(--white)',
        boxShadow: 'var(--shadow-menu)',
        fontSize: '14px',
        lineHeight: 1.6,
        color: 'var(--text-primary)',
        ...(docked ? { maxHeight: '45vh' } : {}),
      }}
    >
      <div data-part="pick-panel-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '8px 8px 4px 16px' }}>
        <h2 id={headingId} style={{ margin: 0, fontSize: '14px', fontWeight: 600, lineHeight: 1.4 }}>{PICKER_TEXT.heading}</h2>
        <button type="button" className="ui-close" aria-label="Close" onClick={closePicker}>
          <span aria-hidden="true">{'×'}</span>
        </button>
      </div>
      <div data-part="pick-panel-body" style={{ padding: '0 16px 12px', overflowY: docked ? 'auto' : 'visible', minHeight: 0 }}>
        <input
          ref={searchRef}
          type="search"
          aria-label={SETTINGS_TEXT.search}
          placeholder={SETTINGS_TEXT.searchHint}
          value={picks.query}
          onChange={(event) => setPickerQuery(event.target.value)}
          style={{ width: '100%', boxSizing: 'border-box', padding: '6px 10px', fontSize: '14px', border: '1px solid var(--border-color)', borderRadius: '6px', margin: '0 0 6px' }}
        />
        {placeShown && <PlaceFilter value={placeChoice} onChange={setPlace} />}
        {topics.length > 0 && <TopicFilter topics={topics} value={topicChoice} onChange={setTopic} />}
        {flat && rows.length === 0 ? <p data-part="pick-no-match" style={{ margin: '0 0 6px', color: 'var(--text-secondary)' }}>{SETTINGS_TEXT.noMatch}</p> : null}
        {rows.length > 0 && !flat ? (
          // S4 W2a (C1 = A): before any words, Settings' grouping, each row with its pick.
          <SourceGroups
            sources={rows.flatMap((row) => (row.kind === 'set-up' ? [row.source] : []))}
            states={states}
            own={own}
            consent={consent}
            confirmed={confirmed}
            setConfirmed={setConfirmed}
            renderRow={(source, marked) => setUpRow(source, readerSourceName(source), marked)}
            listProps={{ 'data-part': 'pick-rows' }}
          />
        ) : rows.length > 0 ? (
          <ul data-part="pick-rows" style={{ listStyle: 'none', margin: 0, padding: 0, fontSize: '13px', color: 'var(--text-secondary)' }}>
            {rows.map((row) => {
              if (row.kind === 'not-set-up') return <NotSetUpRow key={row.sourceId} row={row} general={labelled(row.sourceId)} />;
              return setUpRow(row.source, row.name, grouped.has(row.sourceId) && own.has(row.sourceId));
            })}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
