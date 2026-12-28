'use client';

/**
 * The map part (OF3b, Sprint OF-1, website #810; criteria 8 to 10): beside a map-format answer, under every layout.
 * A layout of `answer-view/3` places it by the name `map`; one that does not name it, and every layout of an earlier
 * version, has it directly after the answer (`AnswerView.tsx`; fold 5, flag 6).
 *
 *   A RUN: the plot, the count line, the table of the mapped rows (in a focusable region, so a keyboard reaches it,
 *   under its caption) and "Download map data"; or W8's sentence. Never an empty plot: a drawn outcome has at least one
 *   point, and any other outcome shows its sentence. Under the count line, or under W8's sentence for an accepted
 *   choice, O1's line names the step the rows came from (OF3-FX3; the owner's OA-1337), on both surfaces alike.
 *   A RECORD: "Output format: {name}", then the same plot, count line and table as the run's, drawn from the record's
 *   own bytes (OF3-FX3; the owner's ruling, 7245134216, which retires C2a = A's line saying the page draws no map); or
 *   W8's sentence. No download: "Download map data" stays off the record page (K4 = A; the seat's fold 3 and
 *   7245529951), where Download Package carries the map.
 *
 * THE PLOT is inline SVG drawn here from the points' coordinates (an equirectangular projection over their extent): no
 * basemap, no tile, no image from any host. Its alternative text is built from the counts (W9).
 *
 * NOTHING HERE RENDERS MARKUP FROM THE DATA: every value is a React text child or an attribute, so a row's name that
 * carries markup shows as text.
 */
import { useCallback, useState } from 'react';
import type { MapPartModel, MapPoint, MapSendTarget } from '@/lib/output-format/map-part';
import {
  MAP_DATA_DOWNLOAD,
  MAP_OPEN_BUSY,
  MAP_OPEN_BUTTON,
  MAP_OPEN_FAILED,
  MAP_OPEN_LINE_LIFETIME,
  MAP_OPEN_LINE_SEND,
  MAP_OPEN_SWEPT,
  MAP_OPENING,
  MAP_SEND_PRIVACY_HREF,
  MAP_TABLE_HEADINGS,
  MAP_VALUE_NOT_STATED,
} from '@/lib/output-format/map-words';
import { openMapOnProvider } from '@/lib/output-format/map-open';
import { saveBlobAsFile } from '@/lib/evidence/package-download';
import { useOfferedOutputFormats } from '@/components/OutputFormatProvider';

const VIEW_WIDTH = 640;
const PAD = 16;

/** The plot's frame: each point at x, y in a `VIEW_WIDTH`-wide box whose height keeps the extent's shape. */
export function projectPoints(points: readonly MapPoint[]): { height: number; at: Array<[number, number]> } {
  const lons = points.map((p) => p.longitude);
  const lats = points.map((p) => p.latitude);
  const minLon = Math.min(...lons), maxLon = Math.max(...lons);
  const minLat = Math.min(...lats), maxLat = Math.max(...lats);
  const midLat = (minLat + maxLat) / 2;
  const kx = Math.cos((midLat * Math.PI) / 180) || 1;
  const spanX = Math.max((maxLon - minLon) * kx, 1e-6);
  const spanY = Math.max(maxLat - minLat, 1e-6);
  const inner = VIEW_WIDTH - 2 * PAD;
  const height = Math.min(Math.max((inner * spanY) / spanX, 160), 480) + 2 * PAD;
  const scale = Math.min(inner / spanX, (height - 2 * PAD) / spanY);
  const offX = (VIEW_WIDTH - spanX * scale) / 2;
  const offY = (height - spanY * scale) / 2;
  const single = points.length === 1 || (maxLon === minLon && maxLat === minLat);
  return {
    height,
    at: points.map((p) => single
      ? [VIEW_WIDTH / 2, height / 2]
      : [offX + (p.longitude - minLon) * kx * scale, height - offY - (p.latitude - minLat) * scale]),
  };
}

function Plot({ points, alt }: { points: MapPoint[]; alt: string }) {
  const { height, at } = projectPoints(points);
  return (
    <svg
      data-part="map-plot"
      role="img"
      aria-label={alt}
      viewBox={`0 0 ${VIEW_WIDTH} ${Math.round(height)}`}
      style={{ width: '100%', height: 'auto', display: 'block', border: '1px solid var(--border-color)', borderRadius: '4px', backgroundColor: 'var(--card-background)' }}
    >
      <title>{alt}</title>
      {at.map(([x, y], i) => (
        <circle key={points[i].id} cx={x.toFixed(1)} cy={y.toFixed(1)} r={4} style={{ fill: 'var(--accent)', fillOpacity: 0.75, stroke: 'var(--accent)' }} />
      ))}
    </svg>
  );
}

function Table({ points, caption }: { points: MapPoint[]; caption: string }) {
  return (
    // A focusable region, so a keyboard reaches the table and scrolls it (WCAG 2.1.1).
    <div data-part="map-table" role="region" aria-label={caption} tabIndex={0} style={{ maxHeight: '320px', overflow: 'auto', marginTop: '12px', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
        <caption style={{ textAlign: 'left', padding: '8px 10px', fontWeight: 600, color: 'var(--text-primary)' }}>{caption}</caption>
        <thead>
          <tr>
            {[MAP_TABLE_HEADINGS.row, MAP_TABLE_HEADINGS.name, MAP_TABLE_HEADINGS.latitude, MAP_TABLE_HEADINGS.longitude].map((h) => (
              <th key={h} scope="col" style={{ textAlign: 'left', padding: '4px 10px', borderBottom: '1px solid var(--border-color)', color: 'var(--text-secondary)' }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.id}>
              <td style={{ padding: '3px 10px', fontFamily: 'monospace' }}>{p.id}</td>
              {/* Fold 6: an empty label value is stated as such, never an empty cell. */}
              <td style={{ padding: '3px 10px', ...(p.name === undefined || p.name === '' ? { color: 'var(--text-muted)', fontStyle: 'italic' } : {}) }}>
                {p.name === undefined || p.name === '' ? MAP_VALUE_NOT_STATED : p.name}
              </td>
              <td style={{ padding: '3px 10px', fontFamily: 'monospace' }}>{p.latitude}</td>
              <td style={{ padding: '3px 10px', fontFamily: 'monospace' }}>{p.longitude}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const LINE_STYLE: React.CSSProperties = { margin: '0 0 8px', fontSize: '13px', lineHeight: 1.5, color: 'var(--text-secondary)' };
const ACTION_STYLE: React.CSSProperties = { marginTop: '10px', padding: '6px 12px', fontSize: '13px', border: '1px solid var(--border-color)', borderRadius: '4px', background: 'none', color: 'var(--text-primary)', cursor: 'pointer' };

/** Where a click on the button stands: none yet or opened (`idle`), a send open, or how the last one ended. */
export type MapOpenState = 'idle' | 'sending' | 'busy' | 'failed' | 'swept';

const OUTCOME_LINE: Partial<Record<MapOpenState, string>> = { busy: MAP_OPEN_BUSY, failed: MAP_OPEN_FAILED, swept: MAP_OPEN_SWEPT };

/**
 * Focus in the swept state: the button that held focus is gone, so S6's line, which replaces it, receives focus. A
 * stable callback ref, set on the status line in the swept state only: React calls it once, when the swept state
 * attaches it, and not again on a later render that passes the same function. No hook, so `MapOpen` stays renderable
 * by itself.
 */
const focusWhenAttached = (line: HTMLParagraphElement | null) => {
  line?.focus();
};

/**
 * OF4 (website #810, criteria 1 and 3): the button that opens the drawn map on the map provider's site, and the line
 * beside it saying what a click sends. While a send is open the button reads "Opening…" and is disabled; when one ends
 * other than opened, its line shows under the first (`role="status"`, so a screen reader hears it), except that a swept
 * map's line (S6) shows in place of the button and its line (card 4 = A). The plot, the count
 * line and the table are the map part's own and never change with it. Words: `map-words.ts` (G0b's ruled S1 to S6).
 * When S6 replaces the button, S6's line takes `tabindex="-1"` and receives focus, so focus does not fall to the body
 * (the seat's 7624065903, as corrected by 7625233430). Focus in the other states is as built.
 * The line's first sentence links to the privacy page's statement about this send (S10), a plain `<a>` to a path on
 * this site, as the answer view's other privacy links are.
 */
export function MapOpen({ state, onOpen }: { state: MapOpenState; onOpen: () => void }) {
  const sending = state === 'sending';
  const outcome = OUTCOME_LINE[state];
  // G0b card 4 = A (the owner's OA-1703): a live answer whose kept map the site no longer holds can never be sent, so the
  // button and its line give way to S6. Busy and failed keep both: a later click can succeed there. The status line
  // stays in place, so the element a screen reader hears is the one that was there before the click.
  const swept = state === 'swept';
  return (
    <div data-part="map-open-block" style={{ marginTop: '10px' }}>
      {!swept && (
        <button
          type="button"
          data-part="map-open"
          onClick={onOpen}
          disabled={sending}
          aria-busy={sending || undefined}
          style={{ ...ACTION_STYLE, marginTop: 0, ...(sending ? { cursor: 'default', color: 'var(--text-muted)' } : {}) }}
        >
          {sending ? MAP_OPENING : MAP_OPEN_BUTTON}
        </button>
      )}
      {!swept && (
        <p data-part="map-open-line" style={{ ...LINE_STYLE, margin: '6px 0 0', fontSize: '12px' }}>
          <a href={MAP_SEND_PRIVACY_HREF}>{MAP_OPEN_LINE_SEND}</a> {MAP_OPEN_LINE_LIFETIME}
        </p>
      )}
      <p ref={swept ? focusWhenAttached : undefined} role="status" data-part={outcome !== undefined ? 'map-open-outcome' : 'map-open-status'} tabIndex={swept ? -1 : undefined} style={{ ...LINE_STYLE, margin: outcome !== undefined && !swept ? '6px 0 0' : 0, fontSize: '12px', color: 'var(--text-primary)' }}>
        {outcome ?? ''}
      </p>
    </div>
  );
}

/** The button's state, and the click that moves it (shape (i), `openMapOnProvider`). One send at a time. */
function useMapOpen(send: MapSendTarget | undefined): [MapOpenState, () => void] {
  const [state, setState] = useState<MapOpenState>('idle');
  const open = useCallback(() => {
    if (send === undefined || state === 'sending') return;
    setState('sending');
    void openMapOnProvider(send, {
      open: (url, target) => window.open(url, target),
      fetch: (url, init) => window.fetch(url, init),
    }).then((outcome) => setState(outcome === 'opened' ? 'idle' : outcome));
  }, [send, state]);
  return [state, open];
}

/**
 * Whether the map part offers the button (criterion 1): an instance that offers it (the map format carries `mapSend`
 * in the root layout's provider: the setting on and a site origin set), something to name (`send`: a live run's kept
 * map, or a record), and a drawn map with a point to plot.
 */
function useMapOpenOffered(map: MapPartModel, send: MapSendTarget | undefined): boolean {
  const offered = useOfferedOutputFormats();
  const instanceOffers = offered?.some((f) => f.kind === 'map' && f.mapSend === true) ?? false;
  return instanceOffers && send !== undefined && map.outcome?.kind === 'drawn' && map.outcome.points.length > 0;
}

export default function MapPart({ map, send }: { map: MapPartModel; send?: MapSendTarget }) {
  const outcome = map.outcome;
  const openOffered = useMapOpenOffered(map, send);
  const [openState, onOpen] = useMapOpen(send);
  if (map.surface === 'run' && outcome === undefined) return null;
  const download = map.download;
  return (
    <div data-part="map" style={{ margin: '0 0 24px' }}>
      {map.formatLine !== undefined && <p data-part="map-format-line" style={{ ...LINE_STYLE, fontWeight: 600, color: 'var(--text-primary)' }}>{map.formatLine}</p>}
      {outcome?.kind === 'drawn' && (
        <>
          <Plot points={outcome.points} alt={outcome.alt} />
          <p data-part="map-count-line" style={{ ...LINE_STYLE, marginTop: '8px' }}>{outcome.countLine}</p>
          {/* O1 (OF3-FX3; the owner's OA-1337): the step the mapped rows came from, under the count line. */}
          {outcome.sourceLine !== undefined && <p data-part="map-source-line" style={LINE_STYLE}>{outcome.sourceLine}</p>}
          <Table points={outcome.points} caption={outcome.caption} />
          {/* Fold 6 (the seat's 7225128356): what "Label" and "Row" hold, under the table. */}
          {outcome.labelLine !== undefined && <p data-part="map-label-line" style={{ ...LINE_STYLE, margin: '8px 0 0', fontSize: '12px' }}>{outcome.labelLine}</p>}
          <p data-part="map-row-line" style={{ ...LINE_STYLE, margin: '4px 0 0', fontSize: '12px' }}>{outcome.rowLine}</p>
          {/* K4 = A: the download is the run's only; a record's part carries none (`mapPartFromRecord`). */}
          {map.surface === 'run' && download !== undefined && (
            <button
              type="button"
              data-part="map-download"
              onClick={() => saveBlobAsFile(new Blob([download.json], { type: 'application/json' }), download.fileName)}
              style={ACTION_STYLE}
            >
              {MAP_DATA_DOWNLOAD}
            </button>
          )}
          {/* OF4 (criterion 1): open the map on the map provider's site; the click is the only send. */}
          {openOffered && <MapOpen state={openState} onOpen={onOpen} />}
        </>
      )}
      {outcome?.kind === 'none' && <p data-part="map-none" style={LINE_STYLE}>{outcome.sentence}</p>}
      {/* O1: under a "No map" sentence from an accepted choice, the step the data chosen for the map came from. */}
      {outcome?.kind === 'none' && outcome.sourceLine !== undefined && <p data-part="map-source-line" style={LINE_STYLE}>{outcome.sourceLine}</p>}
    </div>
  );
}
