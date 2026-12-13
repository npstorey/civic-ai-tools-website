'use client';

/**
 * The reader's view of cited values (CV3a, Sprint CV-1, website #837): the marks in the answer, the detail a mark opens,
 * and, under the answer, the count line and the list. Drawn from the answer part's `cited` (`cited-part.ts`), which an
 * adapter builds from the run's or the record's list, never from the text; every line is the words table's
 * (`src/lib/cited-values/words.ts`, through `reader.ts`).
 *
 * THE MARKS. The adapter replaced each marked place's `shown` with a token before the markdown is parsed
 * (`placeMarks`); `rehypeCitedMarks` swaps each token, after parsing, for an element this file draws as the mark:
 * `shown` as text in an inline element with the mark's look, then its number in a native button named by M1.a (CV3c;
 * `CitedMark`). One inside raw HTML or an attribute is written back as `shown`, which the markdown renderer shows as
 * text. So nothing from the record becomes an element (B5).
 *
 * A FIGURE INSIDE A LINK (CV3b, CV3a's flag 6). A button cannot sit in a link, so inside one the token is written back
 * as `shown`, plain, and the mark is drawn directly after the link: a button holding only the number, named by M1.a as
 * every mark is. The figure keeps the link's own look, the reader gets a mark to choose, and no button is nested in an
 * `<a>`.
 *
 * CHOOSING. A pointer's click on the value or its number, and Enter or Space on the number's native button, each open
 * the detail below the answer, and choosing it again closes it. The list's entries are buttons too, so each is reached by Tab, and each opens the same detail under
 * itself. The detail's "Show …" button moves to the call in the steps (CV3b, `cited-move.tsx`).
 */
import { useId, useState, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { withImageLinks } from '@/components/shared/markdown-image-links';
import { useCitedMove } from '@/components/answer-view/cited-move';
import {
  countLine,
  detailLines,
  listHeading,
  listLine,
  listToggle,
  markName,
  moveLabel,
  outputsLine,
  unmarkedLine,
  type CitedValueView,
  type CitedValuesPart,
  type DetailOpenedFrom,
} from '@/lib/cited-values/reader';

// --- Swapping the tokens -----------------------------------------------------------------------------------------------

interface HastNode {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

/** A token, its number captured, for `String.prototype.split`. */
const TOKEN_SPLIT = /(\d+)/;
const TOKEN_ALL = /(\d+)/g;

/**
 * The rehype plugin: each token becomes a mark element (`span` with `data-cited-n`), or `shown` as text where a mark
 * cannot stand. A token inside a link is written back as text, and its mark (`data-cited-after-link`) follows the link.
 */
export function rehypeCitedMarks(shownOf: ReadonlyMap<number, string>) {
  const restore = (text: string) => text.replace(TOKEN_ALL, (_whole, n: string) => shownOf.get(Number(n)) ?? '');
  /** The numbers written back as text inside the link being walked, for the marks after it. */
  let inLinkMarks: number[] = [];
  const walk = (node: HastNode, inLink: boolean): void => {
    if (!node.children) return;
    const out: HastNode[] = [];
    for (const child of node.children) {
      if (child.type === 'text' && typeof child.value === 'string' && TOKEN_SPLIT.test(child.value)) {
        const parts = child.value.split(TOKEN_SPLIT);
        parts.forEach((part, i) => {
          if (i % 2 === 0) {
            if (part.length > 0) out.push({ type: 'text', value: part });
            return;
          }
          const n = Number(part);
          const shown = shownOf.get(n) ?? '';
          if (inLink) inLinkMarks.push(n);
          out.push(inLink ? { type: 'text', value: shown } : { type: 'element', tagName: 'span', properties: { dataCitedN: String(n) }, children: [] });
        });
      } else if (child.type === 'raw' && typeof child.value === 'string') {
        out.push({ ...child, value: restore(child.value) });
      } else {
        if (child.type === 'element' && child.properties) {
          for (const [key, value] of Object.entries(child.properties)) {
            if (typeof value === 'string' && TOKEN_SPLIT.test(value)) child.properties[key] = restore(value);
          }
        }
        const opensLink = !inLink && child.type === 'element' && child.tagName === 'a';
        if (opensLink) inLinkMarks = [];
        walk(child, inLink || opensLink);
        out.push(child);
        if (opensLink) {
          for (const n of inLinkMarks) {
            out.push({ type: 'element', tagName: 'span', properties: { dataCitedN: String(n), dataCitedAfterLink: 'true' }, children: [] });
          }
          inLinkMarks = [];
        }
      }
    }
    node.children = out;
  };
  return () => (tree: HastNode) => walk(tree, false);
}

// --- The mark and the detail ------------------------------------------------------------------------------------------

/** The value's look: inline text, so it breaks with the text around it (CV3c). */
const MARK_STYLE: React.CSSProperties = {
  padding: '0 1px', borderBottom: '1px solid var(--accent)', borderRadius: '2px',
  background: 'rgba(var(--accent-rgb), 0.08)', cursor: 'pointer',
  // A value broken across lines keeps its look on each line.
  boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone',
};
/** The number's button: no box of its own beyond the number, so it reads as the value's superscript. */
const NUMBER_BUTTON_STYLE: React.CSSProperties = {
  font: 'inherit', color: 'inherit', lineHeight: 'inherit', margin: 0, padding: '0 0 0 1px',
  border: 'none', background: 'none', cursor: 'pointer', verticalAlign: 'baseline',
};
const NUMBER_STYLE: React.CSSProperties = { fontSize: '0.7em', color: 'var(--accent)', marginLeft: '1px', verticalAlign: 'super', lineHeight: 0 };
const LINE_STYLE: React.CSSProperties = { margin: '0 0 6px', fontSize: '13px', lineHeight: 1.5, color: 'var(--text-secondary)' };

/**
 * The detail a mark or a list entry opens: D1.a, D3, D2.a.*, D5.A, D6.*, D9.b. Text only. D3 only where the value differs
 * from the text shown where it opened (`from`; CV3c, W24 = C and Q-B = B2).
 */
export function CitedDetail({ id, entry, surface, from }: { id: string; entry: CitedValueView; surface: CitedValuesPart['surface']; from: DetailOpenedFrom }) {
  const lines = detailLines(entry, surface, from);
  // CV3b: the move to the call, where the view has steps to move to (`CitedMoveProvider`).
  const move = useCitedMove();
  return (
    <div id={id} role="region" aria-label={lines.heading} data-part="cited-detail" data-cited-n={entry.n} style={{
      margin: '12px 0', padding: '10px 14px', border: '1px solid var(--border-color)', borderLeft: '3px solid var(--accent)',
      borderRadius: '0 4px 4px 0', backgroundColor: 'rgba(var(--accent-rgb), 0.04)',
    }}>
      <p data-part="cited-detail-heading" style={{ ...LINE_STYLE, fontWeight: 600, color: 'var(--text-primary)' }}>{lines.heading}</p>
      {lines.value !== null && (
        <p data-part="cited-detail-value" style={{ ...LINE_STYLE, color: 'var(--text-primary)', wordBreak: 'break-word' }}>{lines.value}</p>
      )}
      <p data-part="cited-detail-where" style={LINE_STYLE}>{lines.where}</p>
      <p data-part="cited-detail-kept" style={LINE_STYLE}>{lines.kept}</p>
      {lines.again.map((line) => <p key={line} data-part="cited-detail-again" style={LINE_STYLE}>{line}</p>)}
      <p data-part="cited-detail-states" style={{ ...LINE_STYLE, margin: move !== null ? '0 0 8px' : 0, color: 'var(--text-muted)' }}>{lines.states}</p>
      {move !== null && (
        <button
          type="button"
          data-part="cited-move"
          data-cited-n={entry.n}
          onClick={() => move.moveTo(entry.call, entry.callRef)}
          style={{
            font: 'inherit', fontSize: '13px', color: 'var(--accent)', background: 'none', padding: '2px 0',
            border: 'none', textDecoration: 'underline', textUnderlineOffset: '2px', cursor: 'pointer', textAlign: 'left',
          }}
        >
          {moveLabel(entry.callRef)}
        </button>
      )}
    </div>
  );
}

/** The value's last word and what comes before it, so the last word can stay on one line with the number. */
const LAST_WORD = /^([\s\S]*\s)?(\S*)$/;

/**
 * One mark (CV3c, the long value; the seat's Q-C = C1 with its rider). The value's text is not inside the button: the
 * HTML standard lays a button out as one inline-block box, so a long value inside one filled the column as a block and
 * the punctuation after it wrapped alone. The value is text in an inline element with the mark's look, which breaks
 * across lines with the text around it; a pointer's click on it opens the detail. It takes no role and no `tabindex`.
 * The number follows in a native button named M1.a, the keyboard's control (Tab, Enter, Space), as the mark after a link
 * has been since CV3b. The value's last word and the button sit together in a `white-space: nowrap` span, so the number
 * never starts a line of its own and the punctuation after the value stays on the line where the value ends (Chrome
 * breaks neither before that punctuation nor between the button and it). A screen reader reads the value, then the
 * button's name, which says it again (stated in the PR).
 */
function CitedMark({ entry, open, detailId, onChoose, afterLink = false }: { entry: CitedValueView; open: boolean; detailId: string; onChoose: () => void; afterLink?: boolean }) {
  const button = (
    <button
      type="button"
      data-part="cited-mark"
      data-cited-n={entry.n}
      {...(afterLink ? { 'data-cited-after-link': 'true' } : {})}
      aria-label={markName(entry)}
      aria-expanded={open}
      {...(open ? { 'aria-controls': detailId } : {})}
      // The button sits inside the value's element, whose click also opens the detail: one choice, not two.
      onClick={(e) => { e?.stopPropagation(); onChoose(); }}
      style={afterLink ? { ...NUMBER_BUTTON_STYLE, marginLeft: '1px' } : NUMBER_BUTTON_STYLE}
    >
      <sup data-part="cited-mark-number" aria-hidden="true" style={NUMBER_STYLE}>{entry.n}</sup>
    </button>
  );
  if (afterLink) return button;
  const [, head = '', tail = ''] = LAST_WORD.exec(entry.shown) ?? [];
  return (
    <span data-part="cited-mark-value" data-cited-n={entry.n} onClick={onChoose} style={MARK_STYLE}>
      {head}
      <span style={{ whiteSpace: 'nowrap' }}>{tail}{button}</span>
    </span>
  );
}

type MarkdownComponents = Components;

/** The markdown answer with its marks, and the detail of the mark chosen, under it. */
export function CitedMarkdown({ markdown, part, components }: { markdown: string; part: CitedValuesPart; components: MarkdownComponents }) {
  const [chosen, setChosen] = useState<number | null>(null);
  const detailId = `${useId()}-cited-detail`;
  const byN = new Map(part.entries.map((e) => [e.n, e]));
  const shownOf = new Map(part.entries.filter((e) => e.marked).map((e) => [e.n, e.shown]));
  const span = ({ node, children, ...props }: React.ComponentPropsWithoutRef<'span'> & { node?: unknown; 'data-cited-n'?: string; 'data-cited-after-link'?: string }) => {
    void node;
    const n = props['data-cited-n'];
    const entry = n === undefined ? undefined : byN.get(Number(n));
    if (entry === undefined) return <span {...props}>{children}</span>;
    return (
      <CitedMark
        entry={entry}
        open={chosen === entry.n}
        detailId={detailId}
        onChoose={() => setChosen((c) => (c === entry.n ? null : entry.n))}
        afterLink={props['data-cited-after-link'] === 'true'}
      />
    );
  };
  const open = chosen === null ? undefined : byN.get(chosen);
  return (
    <>
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeCitedMarks(shownOf)]} components={withImageLinks({ ...components, span } as MarkdownComponents)}>
        {markdown}
      </ReactMarkdown>
      {open !== undefined && <CitedDetail id={detailId} entry={open} surface={part.surface} from="mark" />}
    </>
  );
}

// --- Under the answer: the count line and the list ---------------------------------------------------------------------

/** The count line (C1.a.*), the record page's S9 where entries are not marked, and the list behind its disclosure (L3, L1.a, L2.a). */
export function CitedValuesList({ part, heading }: { part: CitedValuesPart; heading: 'h3' | 'h4' }) {
  const [open, setOpen] = useState<number | null>(null);
  const base = useId();
  const Heading = heading;
  const count = part.entries.length;
  let entries: ReactNode = part.entries.map((entry) => {
    const detailId = `${base}-cited-entry-${entry.n}`;
    const expanded = open === entry.n;
    return (
      <li key={entry.n} data-part="cited-entry" data-cited-n={entry.n} style={{ margin: '0 0 4px' }}>
        <button
          type="button"
          data-part="cited-entry-button"
          data-cited-n={entry.n}
          aria-expanded={expanded}
          {...(expanded ? { 'aria-controls': detailId } : {})}
          onClick={() => setOpen((o) => (o === entry.n ? null : entry.n))}
          style={{ font: 'inherit', fontSize: '13px', color: 'var(--text-secondary)', textAlign: 'left', background: 'none', border: 'none', padding: '2px 0', cursor: 'pointer', wordBreak: 'break-word' }}
        >
          {listLine(entry)}
        </button>
        {expanded && <CitedDetail id={detailId} entry={entry} surface={part.surface} from="list" />}
      </li>
    );
  });
  entries = <ol data-part="cited-list-entries" style={{ listStyle: 'none', margin: '8px 0 0', padding: 0 }}>{entries}</ol>;
  return (
    <div data-part="cited-values" style={{ margin: '0 0 24px', fontSize: '13px', color: 'var(--text-secondary)' }}>
      <p data-part="cited-count" style={{ margin: '0 0 6px', lineHeight: 1.5 }}>{countLine(count, part.surface)}</p>
      {/* CV3b (CV3a's flag 5): S9 wherever marks are drawn and an entry could not be marked, a run's surface included. */}
      {part.marksDrawn && part.unmarked > 0 && (
        <p data-part="cited-unmarked" style={{ margin: '0 0 6px', lineHeight: 1.5 }}>{unmarkedLine(part.unmarked)}</p>
      )}
      {/* CV3b (B9, W18 = B): an answer shown as a cell's outputs draws no mark; S11 says so, over the list. */}
      {!part.marksDrawn && (
        <p data-part="cited-outputs" style={{ margin: '0 0 6px', lineHeight: 1.5 }}>{outputsLine(count)}</p>
      )}
      <details data-part="cited-list">
        <summary style={{ cursor: 'pointer', color: 'var(--accent)', fontSize: '13px', padding: '4px 0' }}>{listToggle(count)}</summary>
        <Heading data-part="cited-list-heading" style={{ fontSize: '14px', fontWeight: 600, margin: '8px 0 0', color: 'var(--text-primary)' }}>{listHeading()}</Heading>
        {entries}
      </details>
    </div>
  );
}
