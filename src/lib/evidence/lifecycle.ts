// A record's lifecycle, read from its signed statements (specification v0.1.21 sections 8.10 and 9.2, check #10).
//
// One resolver, `resolveRecordAttestations`, answers for the record page, the verify route and the four routes that
// write (withdraw, reinstate, publish, map-send), so all of them read one lifecycle the same way. What counts is
// verify-core's answer (`verifyLifecycleChain`), against the signer `lifecycle-signer.ts` derives; this module keeps no
// rule of its own for that.
//
// The database rows only find the nodes. A signer, reason, date or other value a row holds never stands in for the
// signed node's own: a node that was not fetched goes to verify-core as an entry that holds none.
//
// Three history states, never two (an error is never an empty list):
//   - `none`: the query answered, and no withdraws, reinstates or supersedes statement names the record. A record that
//     predates those statements is read from its own columns (section 8.10.4).
//   - `read`: every such statement's node was fetched, and the record's package with them.
//   - `unreadable`: the query failed, a statement's node was not fetched, or the package that states the record's
//     signer was not. The page says so beside the status it has, and a route that writes stops.
//
// The commitment and notebook routes carry the statements for a verifier to resolve (`loadCarriedLifecycleAttestations`).
// They serve no view when the query failed or a status statement's node was not fetched, by the same reading of a type.

import { db } from '@/lib/db';
import { attestationNodes } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { getPackage } from '@/lib/storage';
import { errorLogFacts } from '../streaming.ts';
import {
  ATTESTATION_REINSTATES,
  ATTESTATION_WITHDRAWS,
  LIFECYCLE_STATUS_ATTESTATION_TYPES,
  loadTrustRegistry,
  resolveLifecycleFromLegacyColumns,
  verifyLifecycleChain,
  type LifecycleResolution,
} from './verify.ts';
import { lifecycleTargetOf, parseStoredSignature } from './lifecycle-signer.ts';
import { publicationViews, publishedLayoutNodeId, type FetchedAttestation } from './published-layout.ts';

/** The columns this resolver reads from an evidence row. */
export interface LifecycleRecordColumns {
  basePackageHash: string | null;
  basePackageSignature: string | null;
  withdrawnAt: Date | null;
  withdrawnReason: string | null;
  reinstatedAt: Date | null;
  reinstatedReason: string | null;
}

type AttestationRow = typeof attestationNodes.$inferSelect;

/** Whether the record's status history was read (the header above). */
export type LifecycleHistoryState = 'none' | 'read' | 'unreadable';

/** A record's lifecycle, and the layout node its publication attestation names (or null). */
export interface RecordAttestations {
  state: LifecycleHistoryState;
  /** verify-core's answer over what was read. Under `unreadable` it may be out of date. */
  lifecycle: LifecycleResolution;
  /** LAYOUT-WEB W4 P2: from a verified, signer-matched publishes attestation only (`published-layout.ts`). */
  publishedLayoutNodeId: string | null;
}

/**
 * Resolve a content node's lifecycle, and from the same nodes the layout its publication attestation names.
 *
 * @param record the row's columns; `basePackageHash` is the content node's id, which statements name.
 * @param loadPackage answers the record's content package, whose `signer` the statements are read against, or null when
 *   it cannot be fetched (a throw reads the same). It is called only when some attestation row names the record.
 */
export async function resolveRecordAttestations(
  record: LifecycleRecordColumns,
  loadPackage: () => Promise<Record<string, unknown> | null>,
): Promise<RecordAttestations> {
  const contentNodeId = record.basePackageHash;
  const columns = resolveLifecycleFromLegacyColumns({
    withdrawnAt: record.withdrawnAt?.toISOString() ?? null,
    withdrawnReason: record.withdrawnReason,
    reinstatedAt: record.reinstatedAt?.toISOString() ?? null,
    reinstatedReason: record.reinstatedReason,
  });
  if (!contentNodeId) return { state: 'none', lifecycle: columns, publishedLayoutNodeId: null };

  let rows: AttestationRow[];
  try {
    rows = await rowsNaming(contentNodeId);
  } catch (err) {
    console.warn('[lifecycle] attestation_nodes query failed; the status history is unreadable:', errorLogFacts(err));
    return { state: 'unreadable', lifecycle: columns, publishedLayoutNodeId: null };
  }
  if (rows.length === 0) return { state: 'none', lifecycle: columns, publishedLayoutNodeId: null };

  const [entries, pkg, registry] = await Promise.all([
    Promise.all(rows.map(carriedEntry)),
    loadPackage().catch(() => null),
    loadTrustRegistry(),
  ]);

  const target = lifecycleTargetOf({ pkg, packageHash: contentNodeId, signature: record.basePackageSignature, registry });
  // Every row goes in, whatever its type: verify-core says which statements bear on the status, and which do not hold.
  const chain = verifyLifecycleChain(
    entries.map(({ entry }) => entry as FetchedAttestation),
    contentNodeId,
    target.signerIdentifier,
    { targetPublicKey: target.targetPublicKey, registry, registryProvenance: 'declared-url' },
  );

  const state = ofTypes(entries, LIFECYCLE_STATUS_ATTESTATION_TYPES).length === 0
    ? 'none'
    : pkg === null || lacksStatusNode(entries) ? 'unreadable' : 'read';

  // Section 8.10.4: the columns are honored when no withdraws or reinstates statement is present. What verify-core said
  // of the other nodes (one that does not hold, say) stays in the answer.
  const readsColumns = columns.source === 'legacy-columns'
    && ofTypes(entries, [ATTESTATION_WITHDRAWS, ATTESTATION_REINSTATES]).length === 0
    && (columns.status === 'withdrawn' || chain.status === 'active');

  return {
    state,
    lifecycle: readsColumns ? { ...chain, ...columns, chain: chain.chain } : chain,
    publishedLayoutNodeId: publishedLayoutNodeId(
      publicationViews(entries.map(({ entry }) => entry).filter(isFetched), contentNodeId, target, registry),
    ),
  };
}

/** `loadPackage` for a caller that has not read the record's package yet. */
export function storedPackage(storageKey: string | null): () => Promise<Record<string, unknown> | null> {
  return async () => (storageKey ? getPackage(storageKey) : null);
}

/** The rows that name a content node. A query error is the caller's: it is never an empty list. */
function rowsNaming(contentNodeId: string): Promise<AttestationRow[]> {
  return db.select().from(attestationNodes).where(eq(attestationNodes.targetNodeId, contentNodeId));
}

type CarriedEntry = Omit<FetchedAttestation, 'node'> & { node: Record<string, unknown> | null };
const isFetched = (entry: CarriedEntry): entry is FetchedAttestation => entry.node !== null;

interface TypedEntry { rowType: string; entry: CarriedEntry }

/** The entries of these types, by the row's type or the signed node's own. A node not fetched has only the row's. */
const ofTypes = (entries: readonly TypedEntry[], types: readonly string[]): TypedEntry[] =>
  entries.filter(({ rowType, entry }) => types.includes(rowType) || types.includes(String(entry.node?.type)));

/** Whether a statement that bears on the status (withdraws, reinstates or supersedes) was found and not fetched. */
const lacksStatusNode = (entries: readonly TypedEntry[]): boolean =>
  ofTypes(entries, LIFECYCLE_STATUS_ATTESTATION_TYPES).some(({ entry }) => entry.node === null);

/** A row as verify-core's carried entry: the signed node from the store, null when it could not be fetched. */
async function carriedEntry(row: AttestationRow): Promise<TypedEntry> {
  const node = (await getPackage(row.storageKey).catch(() => null)) as Record<string, unknown> | null;
  return {
    rowType: row.type,
    entry: {
      node,
      nodeId: row.nodeId,
      signature: parseStoredSignature(row.signature),
      hasTimestamp: !!row.rfc3161Timestamp,
      hasRekor: !!row.rekorEntryId,
    },
  };
}

/** A signed lifecycle attestation carried in the commitment/bundle so an independent
 *  verifier resolves #10 OFFLINE — verify-core's `verifyLifecycleChain` shape
 *  (civic-ai-tools-website#119 P3). All public: the signed node envelope + its public
 *  signature (no private key, no internal DB ids). */
export type CarriedLifecycleAttestation = FetchedAttestation;

/**
 * Load the signed lifecycle attestation envelopes targeting a content node, for
 * CARRYING (not resolving) in the commitment/bundle. Each is the signed node JSON
 * (from blob) + its stored nodeId + signature, so an offline verifier can recompute
 * the envelope hash, check the signature, and resolve the chain itself — no
 * reference-implementation dependency.
 *
 * A node that cannot be fetched has no envelope to carry (section 8.8.1). Where it is
 * a statement that bears on the status, or the query failed, the answer is `unreadable`
 * and the route serves no view: the reply has no member that says a statement is
 * missing. A statement of another type is left out, and the omission is logged. The
 * record's package is not read here, so its absence does not make this `unreadable`:
 * the verifier reads the package itself.
 */
export async function loadCarriedLifecycleAttestations(
  targetNodeId: string,
): Promise<CarriedLifecycleAttestation[] | 'unreadable'> {
  let rows: AttestationRow[];
  try {
    rows = await rowsNaming(targetNodeId);
  } catch (err) {
    console.warn('[lifecycle] attestation_nodes query failed; no view is served:', errorLogFacts(err));
    return 'unreadable';
  }
  const entries = await Promise.all(rows.map(carriedEntry));
  if (lacksStatusNode(entries)) {
    console.warn('[lifecycle] a statement that bears on the status could not be fetched; no view is served');
    return 'unreadable';
  }
  const carried = entries.map(({ entry }) => entry).filter(isFetched);
  if (carried.length < entries.length) {
    console.warn(`[lifecycle] ${entries.length - carried.length} of ${entries.length} signed statements could not be fetched and are not carried`);
  }
  return carried;
}
