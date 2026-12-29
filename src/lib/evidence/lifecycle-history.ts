// The record page's Status History rows, from a resolved lifecycle (#870).
//
// A record may be withdrawn and reinstated any number of times (spec §8.10.1).
// The resolution's `withdrawnAt` / `reinstatedAt` name only the NEWEST of each,
// so after withdraw, reinstate, withdraw they would read as one withdrawal (the
// second) followed by one reinstatement (the first), out of order. From the
// signed chain, every counting withdraw and reinstate node is a row, in chain
// order (envelope timestamp, ties by nodeId: the order the resolver sorted).
// A node that is not signer-matched does not move the status (§8.10.3) and is
// not listed as the author's event. A reinstatement counts only when it names
// the latest withdrawal before it and both give a time that can be read (spec
// v0.1.21 §8.10.1): the resolver lists every other one in
// `unmatchedReinstatements`, and its row says it does not change the status.
// The legacy columns hold one cycle at most.
//
// Pure: no database, no blob store, so the page and its tests read it alike.

import { ATTESTATION_REINSTATES, ATTESTATION_WITHDRAWS } from './verify-core/index.ts';
import type { LifecycleResolution } from './verify-core/index.ts';

export interface LifecycleHistoryRow {
  kind: 'withdrawn' | 'reinstated' | 'reinstatement-unmatched';
  /** A withdrawal's `effectiveAt` (else its envelope time), a reinstatement's envelope time, as the node states it:
   *  '' when it states none, and not always a date. Read `hasReadableDate` before showing it. */
  at: string;
  /** The words the signer wrote for readers. */
  statedReason?: string;
}

/** Whether a time a lifecycle statement gives can be shown as a date: a date-time with an offset, whose day exists
 *  (§8.3.3, "A date-time that can be read"). It decides words only; the status is the library's. */
export function hasReadableDate(at: string | null | undefined): at is string {
  const day = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.exec(at ?? '')?.[1];
  if (day === undefined || Number.isNaN(Date.parse(at as string))) return false;
  const midnight = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(midnight.getTime()) && midnight.toISOString().startsWith(day);
}

export function lifecycleHistory(lifecycle: LifecycleResolution): LifecycleHistoryRow[] {
  if (lifecycle.source === 'attestation-chain') {
    const rows: LifecycleHistoryRow[] = [];
    for (const v of lifecycle.chain) {
      if (!v.signerMatchesTarget) continue;
      if (v.type === ATTESTATION_WITHDRAWS) {
        rows.push({ kind: 'withdrawn', at: v.effectiveAt ?? v.createdAt, ...(v.reason ? { statedReason: v.reason } : {}) });
      } else if (v.type === ATTESTATION_REINSTATES) {
        if (lifecycle.unmatchedReinstatements?.includes(v.nodeId)) {
          rows.push({ kind: 'reinstatement-unmatched', at: v.createdAt });
          continue;
        }
        rows.push({ kind: 'reinstated', at: v.createdAt, ...(v.reason ? { statedReason: v.reason } : {}) });
      }
    }
    return rows;
  }
  const rows: LifecycleHistoryRow[] = [];
  if (lifecycle.withdrawnAt) {
    rows.push({ kind: 'withdrawn', at: lifecycle.withdrawnAt, ...(lifecycle.withdrawnReason ? { statedReason: lifecycle.withdrawnReason } : {}) });
  }
  if (lifecycle.reinstatedAt) {
    rows.push({ kind: 'reinstated', at: lifecycle.reinstatedAt, ...(lifecycle.reinstatedReason ? { statedReason: lifecycle.reinstatedReason } : {}) });
  }
  return rows;
}
