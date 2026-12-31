'use client';

/**
 * One holder's kept-by line, as the consent card, the Sources panel and the
 * dashboard's Sources tab show it (R6 W3): what the holder says it keeps
 * (`keepsText`), the page it said so on, linked, and the date that page was
 * read; or "not stated" / "not read" as they are. Disclosure, not validation
 * (design principle 1): the line repeats what the holder says, never a check.
 */

import type { FlowsKeptBy } from '@/lib/flows/statement';
import { joinedKeptBy, keepsText } from '@/lib/sources/source-name';

export default function KeptByLine({ keptBy, retention = false }: { keptBy: FlowsKeptBy; retention?: boolean }) {
  return (
    <>
      {keepsText(keptBy)}
      {retention && keptBy.retention ? ` (how long: ${keptBy.retention.charAt(0).toLowerCase()}${keptBy.retention.slice(1).replace(/\.$/, '')})` : ''}
      {keptBy.statementUrl && (
        <>
          {' ('}
          <a href={keptBy.statementUrl} target="_blank" rel="noopener noreferrer">
            its statement
          </a>
          {keptBy.readOn ? `, read ${keptBy.readOn})` : ')'}
        </>
      )}
    </>
  );
}

/** Several holders' lines, separated as one sentence, an equal line once (`joinedKeptBy`); `retention` adds how long each says it keeps it. */
export function KeptByLines({ keptBy, retention = false }: { keptBy: readonly FlowsKeptBy[]; retention?: boolean }) {
  return (
    <>
      {joinedKeptBy(keptBy).map((k, i) => (
        <span key={`${k.holder}-${i}`}>
          {i > 0 ? '; ' : ''}
          <KeptByLine keptBy={k} retention={retention} />
        </span>
      ))}
    </>
  );
}
