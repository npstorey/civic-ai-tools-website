import { prose, sectionHeading, sectionSpacing } from '@/styles/page-styles';
import { pageTitle } from '@/lib/brand-config';
import { resolveAnalytics } from '@/lib/analytics';
import { buildPrivacySections, type PrivacySection, type PrivacyTable, type Segment, type Statement } from '@/lib/privacy-facts';
import { sourceRoutingMode } from '@/lib/mcp/source-routing-mode';
import { canAsk } from '@/lib/sources/consent-gate';
import { decisionStoreFromEnv } from '@/lib/sources/decision';
import { Page } from '@/components/ui/Page';
import { PageToc } from '@/components/ui/PageToc';

/**
 * `/privacy` (#516 P7): what this instance does with what a reader sends,
 * every sentence computed from its configuration or stated from a named code
 * constant (`src/lib/privacy-facts.ts`). Served on every host
 * (`DUAL_SERVED_PATHS`, ruling G0-4) and linked from the footer, which the
 * root layout renders on both surfaces.
 *
 * Rendered per request, so a container's runtime environment decides it. The
 * one exception is analytics: a build-time choice, read here by literal name
 * exactly as the root layout reads it, so `next build` inlines the same values
 * into both and the page names the service whose tag the layout renders.
 *
 * Each statement carries its traces in `data-trace`: the variables it reads
 * and the constants it states. A statement with a list renders as one element
 * holding its lead, the list and any text after it, so the traces cover every
 * item. The page renders no other text but headings (`privacy-page.test.ts`).
 *
 * THE ORDER (UX pass row 6): the consent sections first, the page's own
 * statement ("How this page is written") just above "What this page cannot
 * tell you", everything else as `buildPrivacySections` returns it. Under the
 * title, a jump list of the headings in that order, one traced element whose
 * words are the headings that function returns.
 *
 * THE SOURCE TABLE (S4 W2c, npstorey/civic-ai-tools#335; C5 = A, criterion
 * B5). A section with a `table` ("Each data source") renders its statements
 * before the table, the table, then its statements after it. The table's head
 * row and each group's or source's row is one traced `<tr>`; under each row a
 * closed `<details>`, whose traced `<summary>` opens the sources' own lines,
 * each a traced `<p>` as before. Every cell carries its head as `data-label`,
 * which the stylesheet shows above the cell where the rows stack (at 640 px and
 * narrower, `.privacy-source-table` in `globals.css`).
 */
export const dynamic = 'force-dynamic';

export const metadata = {
  title: pageTitle('Privacy'),
  description: "What this site does with what you send it, read from this site's configuration.",
};

function renderSegment(segment: Segment, key: number) {
  if (typeof segment === 'string') return segment;
  if ('link' in segment) {
    // A link into this site (S4 W2d: S78's "Data source settings", `/settings?tab=analytics`) opens here, as a direct
    // load; a vendor's or a source's page opens in a new tab, as before.
    if (segment.link.startsWith('/')) {
      return (
        <a key={key} href={segment.link}>
          {segment.text}
        </a>
      );
    }
    return (
      <a key={key} href={segment.link} target="_blank" rel="noopener noreferrer">
        {segment.text}
      </a>
    );
  }
  return (
    <code key={key} style={{ fontSize: '14px' }}>
      {segment.code}
    </code>
  );
}

/** The consent sections a reader came for, first (UX pass row 6), by their ids. */
const FIRST = ['consent-1', 'consent-2', 'consent-3'];

/** The sections in reading order: FIRST, then the rest, with the page's own statement moved to just above the page's limits. */
function inReadingOrder(sections: PrivacySection[]): PrivacySection[] {
  const first = FIRST.flatMap((id) => sections.filter((s) => s.id === id));
  const basis = sections.filter((s) => s.id === 'basis');
  const rest = sections.filter((s) => !FIRST.includes(s.id) && s.id !== 'basis');
  const limits = rest.findIndex((s) => s.id === 'limits');
  const at = limits === -1 ? rest.length : limits;
  return [...first, ...rest.slice(0, at), ...basis, ...rest.slice(at)];
}

/**
 * Where a statement a link reaches lands: below the sticky site header, whose measured height Header.tsx sets as
 * `--header-height` (72 px until measured), as the home page's band does (`PositioningBand.tsx`), plus 8 px. The
 * browser's fragment scroll lands on a whole pixel, measured up to 0.34 px off the element's top, so the header's
 * height alone can leave the first line a fraction of a pixel under the header's border.
 */
const ANCHOR_LANDING = { scrollMarginTop: 'calc(var(--header-height, 72px) + 8px)' } as const;

function StatementLine({ statement }: { statement: Statement }) {
  // A statement a link reaches carries its id as its anchor (OF4: the map's line under its button, `/privacy#<id>`),
  // and lands below the sticky header.
  const traces = { ...(statement.anchor ? { id: statement.id } : {}), 'data-statement': statement.id, 'data-trace': statement.traces.join(' ') };
  const landing = statement.anchor ? ANCHOR_LANDING : undefined;
  if (statement.items === undefined) {
    return (
      <p style={landing ? { ...prose, ...landing } : prose} {...traces}>
        {statement.parts.map(renderSegment)}
      </p>
    );
  }
  // A lead sentence, a bulleted list, and optionally text after it: one
  // statement, so one element carries the traces for all of it.
  return (
    <div style={landing} {...traces}>
      <p style={{ ...prose, marginBottom: '8px' }}>{statement.parts.map(renderSegment)}</p>
      <ul style={{ ...prose, paddingLeft: '20px', marginTop: 0 }}>
        {statement.items.map((item, i) => (
          <li key={i}>{item.map(renderSegment)}</li>
        ))}
      </ul>
      {statement.after && <p style={prose}>{statement.after.map(renderSegment)}</p>}
    </div>
  );
}

const tracesOf = (statement: Statement) => ({ 'data-statement': statement.id, 'data-trace': statement.traces.join(' ') });

/** The plain text of a head, for a cell's `data-label`. */
const labelOf = (cell: Segment[]) => cell.map((segment) => (typeof segment === 'string' ? segment : 'text' in segment ? segment.text : segment.code)).join('');

function SourceTable({ table }: { table: PrivacyTable }) {
  const labels = (table.heads.cells ?? []).map(labelOf);
  return (
    <table className="privacy-source-table">
      <thead>
        <tr {...tracesOf(table.heads)}>
          {(table.heads.cells ?? []).map((cell, i) => (
            <th key={i} scope="col">
              {cell.map(renderSegment)}
            </th>
          ))}
        </tr>
      </thead>
      {table.rows.map(({ row, more, lines }) => (
        <tbody key={row.id}>
          <tr {...tracesOf(row)}>
            {(row.cells ?? []).map((cell, i) =>
              i === 0 ? (
                <th key={i} scope="row" data-label={labels[i]}>
                  {cell.map(renderSegment)}
                </th>
              ) : (
                <td key={i} data-label={labels[i]}>
                  {cell.map(renderSegment)}
                </td>
              ),
            )}
          </tr>
          <tr className="privacy-source-table-more">
            <td colSpan={labels.length}>
              <details>
                <summary {...tracesOf(more)}>{more.parts.map(renderSegment)}</summary>
                {lines.map((line) => (
                  <StatementLine key={line.id} statement={line} />
                ))}
              </details>
            </td>
          </tr>
        </tbody>
      ))}
    </table>
  );
}

/** A section's statements; a section with a table renders those before it, the table, then the rest. */
function SectionBody({ section }: { section: PrivacySection }) {
  const table = section.table;
  if (!table) return section.statements.map((statement) => <StatementLine key={statement.id} statement={statement} />);
  const inTable = new Set([table.heads.id, ...table.rows.flatMap(({ row, more, lines }) => [row.id, more.id, ...lines.map((line) => line.id)])]);
  const first = section.statements.findIndex((statement) => inTable.has(statement.id));
  const before = section.statements.slice(0, first).filter((statement) => !inTable.has(statement.id));
  const after = section.statements.slice(first).filter((statement) => !inTable.has(statement.id));
  return (
    <>
      {before.map((statement) => (
        <StatementLine key={statement.id} statement={statement} />
      ))}
      <SourceTable table={table} />
      {after.map((statement) => (
        <StatementLine key={statement.id} statement={statement} />
      ))}
    </>
  );
}

export default function PrivacyPage() {
  const analytics = resolveAnalytics({
    NEXT_PUBLIC_ANALYTICS_SERVICE: process.env.NEXT_PUBLIC_ANALYTICS_SERVICE,
    NEXT_PUBLIC_ANALYTICS_ID: process.env.NEXT_PUBLIC_ANALYTICS_ID,
  });
  // Whether this site can ask at the pause, read at render as the consent route reads it (S4 W2 final words round,
  // G14 C: "How consent works" then says what the first Allow enables).
  const asks = canAsk({ routing: sourceRoutingMode(), store: decisionStoreFromEnv() !== null });
  const sections = inReadingOrder(buildPrivacySections(analytics, { canAsk: asks }));

  return (
    <Page width="reading" title="Privacy">
      {/* The jump list (UX pass row 6), the frame's PageToc: traced like every statement, to the function that names the headings. */}
      <PageToc
        label="Sections of this page"
        items={sections.map((section) => ({ id: section.id, label: section.heading }))}
        data={{
          'data-statement': 'jump-list',
          'data-trace': 'const:src/lib/privacy-facts.ts#buildPrivacySections const:src/lib/sources/copy.ts#PRIVACY_CONSENT_SECTIONS',
        }}
      />
      {sections.map((section) => (
        <section key={section.id} id={section.id} style={{ ...sectionSpacing, marginBottom: '40px' }}>
          <h2 style={sectionHeading}>{section.heading}</h2>
          <SectionBody section={section} />

        </section>
      ))}
    </Page>
  );
}
