'use client';

/**
 * The reader's view of cited values (CV3a, Sprint CV-1, website #837): the marks in the answer, the detail a mark opens,
 * and, under the answer, the count line and the list. Drawn from the answer part's `cited` (`cited-part.ts`), which an
 * adapter builds from the run's or the record's list, never from the text; every line is the words table's
 * (`src/lib/cited-values/words.ts`, through `reader.ts`).
 *
 * THE MARKS. The adapter replaced each marked place's `shown` with a token before the markdown is parsed
 * (`placeMarks`); `rehypeCitedMarks` swaps each token, after parsing, for an element this file draws as the mark: a
 * button holding `shown` as text and its number, named by M1.a. A token inside a link is written back as `shown`, plain,
 * since a button cannot sit in a link; one inside raw HTML or an attribute is written back as `shown`, which the
 * markdown renderer shows as text. So nothing from the record becomes an element (B5).
 *
 * CHOOSING. A mark is a native button: a pointer, Enter and Space each open the detail below the answer, and choosing it
 * again closes it. The list's entries are buttons too, so each is reached by Tab, and each opens the same detail under
 * itself. The move to the step is CV3b's.
 */
import { useId, useState, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { withImageLinks } from '@/components/shared/markdown-image-links';
import {
  countLine,
  detailLines,
  listHeading,
  listLine,
  listToggle,
  markName,
  unmarkedLine,
  type CitedValueView,
  type CitedValuesPart,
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

/** The rehype plugin: each token becomes a mark element (`span` with `data-cited-n`), or `shown` as text where a mark cannot stand. */
export function rehypeCitedMarks(shownOf: ReadonlyMap<number, string>) {
  const restore = (text: string) => text.replace(TOKEN_ALL, (_whole, n: string) => shownOf.get(Number(n)) ?? '');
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
        walk(child, inLink || (child.type === 'element' && child.tagName === 'a'));
        out.push(child);
      }
    }
    node.children = out;
  };
  return () => (tree: HastNode) => walk(tree, false);
}

// --- The mark and the detail ------------------------------------------------------------------------------------------

const MARK_STYLE: React.CSSProperties = {
  font: 'inherit', color: 'inherit', lineHeight: 'inherit', display: 'inline', margin: 0, padding: '0 1px',
  border: 'none', borderBottom: '1px solid var(--accent)', borderRadius: '2px',
  background: 'rgba(var(--accent-rgb), 0.08)', cursor: 'pointer', textAlign: 'inherit',
};
const NUMBER_STYLE: React.CSSProperties = { fontSize: '0.7em', color: 'var(--accent)', marginLeft: '1px', verticalAlign: 'super', lineHeight: 0 };
const LINE_STYLE: React.CSSProperties = { margin: '0 0 6px', fontSize: '13px', lineHeight: 1.5, color: 'var(--text-secondary)' };

/** The detail a mark or a list entry opens: D1.a, D3, D2.a.*, D5.A, D6.*, D9.b. Text only. */
export function CitedDetail({ id, entry, surface }: { id: string; entry: CitedValueView; surface: CitedValuesPart['surface'] }) {
  const lines = detailLines(entry, surface);
  return (
    <div id={id} role="region" aria-label={lines.heading} data-part="cited-detail" data-cited-n={entry.n} style={{
      margin: '12px 0', padding: '10px 14px', border: '1px solid var(--border-color)', borderLeft: '3px solid var(--accent)',
      borderRadius: '0 4px 4px 0', backgroundColor: 'rgba(var(--accent-rgb), 0.04)',
    }}>
      <p data-part="cited-detail-heading" style={{ ...LINE_STYLE, fontWeight: 600, color: 'var(--text-primary)' }}>{lines.heading}</p>
      <p data-part="cited-detail-value" style={{ ...LINE_STYLE, color: 'var(--text-primary)', wordBreak: 'break-word' }}>{lines.value}</p>
      <p data-part="cited-detail-where" style={LINE_STYLE}>{lines.where}</p>
      <p data-part="cited-detail-kept" style={LINE_STYLE}>{lines.kept}</p>
      {lines.again.map((line) => <p key={line} data-part="cited-detail-again" style={LINE_STYLE}>{line}</p>)}
      <p data-part="cited-detail-states" style={{ ...LINE_STYLE, margin: 0, color: 'var(--text-muted)' }}>{lines.states}</p>
    </div>
  );
}

function CitedMark({ entry, open, detailId, onChoose }: { entry: CitedValueView; open: boolean; detailId: string; onChoose: () => void }) {
  return (
    <button
      type="button"
      data-part="cited-mark"
      data-cited-n={entry.n}
      aria-label={markName(entry)}
      aria-expanded={open}
      {...(open ? { 'aria-controls': detailId } : {})}
      onClick={onChoose}
      style={MARK_STYLE}
    >
      {entry.shown}
      <sup data-part="cited-mark-number" aria-hidden="true" style={NUMBER_STYLE}>{entry.n}</sup>
    </button>
  );
}

type MarkdownComponents = Components;

/** The markdown answer with its marks, and the detail of the mark chosen, under it. */
export function CitedMarkdown({ markdown, part, components }: { markdown: string; part: CitedValuesPart; components: MarkdownComponents }) {
  const [chosen, setChosen] = useState<number | null>(null);
  const detailId = `${useId()}-cited-detail`;
  const byN = new Map(part.entries.map((e) => [e.n, e]));
  const shownOf = new Map(part.entries.filter((e) => e.marked).map((e) => [e.n, e.shown]));
  const span = ({ node, children, ...props }: React.ComponentPropsWithoutRef<'span'> & { node?: unknown; 'data-cited-n'?: string }) => {
    void node;
    const n = props['data-cited-n'];
    const entry = n === undefined ? undefined : byN.get(Number(n));
    if (entry === undefined) return <span {...props}>{children}</span>;
    return <CitedMark entry={entry} open={chosen === entry.n} detailId={detailId} onChoose={() => setChosen((c) => (c === entry.n ? null : entry.n))} />;
  };
  const open = chosen === null ? undefined : byN.get(chosen);
  return (
    <>
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeCitedMarks(shownOf)]} components={withImageLinks({ ...components, span } as MarkdownComponents)}>
        {markdown}
      </ReactMarkdown>
      {open !== undefined && <CitedDetail id={detailId} entry={open} surface={part.surface} />}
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
        {expanded && <CitedDetail id={detailId} entry={entry} surface={part.surface} />}
      </li>
    );
  });
  entries = <ol data-part="cited-list-entries" style={{ listStyle: 'none', margin: '8px 0 0', padding: 0 }}>{entries}</ol>;
  return (
    <div data-part="cited-values" style={{ margin: '0 0 24px', fontSize: '13px', color: 'var(--text-secondary)' }}>
      <p data-part="cited-count" style={{ margin: '0 0 6px', lineHeight: 1.5 }}>{countLine(count)}</p>
      {part.surface === 'published' && part.unmarked > 0 && (
        <p data-part="cited-unmarked" style={{ margin: '0 0 6px', lineHeight: 1.5 }}>{unmarkedLine(part.unmarked)}</p>
      )}
      <details data-part="cited-list">
        <summary style={{ cursor: 'pointer', color: 'var(--accent)', fontSize: '13px', padding: '4px 0' }}>{listToggle(count)}</summary>
        <Heading data-part="cited-list-heading" style={{ fontSize: '14px', fontWeight: 600, margin: '8px 0 0', color: 'var(--text-primary)' }}>{listHeading()}</Heading>
        {entries}
      </details>
    </div>
  );
}
