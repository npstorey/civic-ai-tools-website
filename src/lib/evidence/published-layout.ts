// The layout a record was published under (LAYOUT-WEB W4 P2, the amendment's
// (b)): the `layoutNodeId` on the record's publication attestation, read from
// the signed nodes `lifecycle.ts` fetches for the rows that name the record.
// Pure, so the selection is driven without a database.
//
// Read only from an attestation whose signature verified, whose stored node id
// matches its bytes, and whose signer is the record's, under a key bound to
// that signer. Every value is the signed node's: none comes from a database
// row, and a node that could not be fetched gives no view. A record published
// more than once keeps the first publication's: the act that first showed it
// to readers.
//
// verify-core's `verifyLifecycleChain` returns the events that can change a
// record's status, and a publication is not one, so the views are built here.
//
// Relative, extension-carrying imports (the convention of src/lib since #345).

import {
  checkAttestationNode,
  samePublicKey,
  type LifecycleAttestationView,
  type SignerIdentity,
  type TrustRegistry,
} from './verify-core/index.ts';
import type { LifecycleTarget } from './lifecycle-signer.ts';

/** The publishes attestation's type (spec §8.12.1). */
const PUBLISHES = 'attestation/publishes/v1';

/** An attestation view, with the layout a publication attestation names. */
export interface RecordAttestationView extends LifecycleAttestationView {
  /** `attestation/publishes/v1` only: the `layoutNodeId` it carries. */
  layoutNodeId?: string;
}

/** A signed node as fetched, with its stored id and signature envelope. */
export interface FetchedAttestation {
  node: Record<string, unknown>;
  nodeId: string;
  signature: { signature?: string; publicKey?: string; algorithm?: string; kid?: string } | null;
  hasTimestamp: boolean;
  hasRekor: boolean;
}

const pickString = (v: unknown): string | undefined => (typeof v === 'string' && v.length > 0 ? v : undefined);

/** The publication attestations among a record's fetched nodes, each read against the record's signer. */
export function publicationViews(
  fetched: readonly FetchedAttestation[],
  contentNodeId: string,
  target: LifecycleTarget,
  registry: TrustRegistry | undefined,
): RecordAttestationView[] {
  return fetched
    .filter(({ node }) => node.type === PUBLISHES && node.targetNodeId === contentNodeId)
    .map((entry) => {
      const { node, nodeId, signature, hasTimestamp, hasRekor } = entry;
      const check = checkAttestationNode(entry, { registry, registryProvenance: 'declared-url' });
      const signer = node.signer as SignerIdentity | undefined;
      const byRecordKey = !!target.targetPublicKey && samePublicKey(signature?.publicKey ?? '', target.targetPublicKey);
      const namesTarget = target.signerIdentifier === null ? byRecordKey : signer?.identifier === target.signerIdentifier;
      return {
        nodeId,
        type: PUBLISHES,
        signer,
        createdAt: pickString((node.metadata as Record<string, unknown> | undefined)?.createdAt) ?? '',
        signatureValid: check.signatureValid,
        nodeIdMatches: check.nodeIdMatches,
        hasTimestamp,
        hasRekor,
        signerMatchesTarget: namesTarget && (byRecordKey || check.keyBound),
        layoutNodeId: pickString(node.layoutNodeId),
      };
    });
}

/** The layout node id the record's publication attestation names, or null. */
export function publishedLayoutNodeId(views: readonly RecordAttestationView[]): string | null {
  const counting = views
    .filter((v) => v.type === PUBLISHES && v.signatureValid === true && v.nodeIdMatches && v.signerMatchesTarget)
    .slice()
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.nodeId.localeCompare(b.nodeId));
  return counting[0]?.layoutNodeId ?? null;
}
