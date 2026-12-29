// The signer a record's lifecycle is read against (specification v0.1.21 sections 6.2, 8.10.1 and 9.2, check #14). One
// function holds the rule; the record page, the verify route and the routes that write read it through
// `resolveRecordAttestations`.
//
//   1. The identifier the package's own `signer` states.
//   2. For a package that was read and states none, the identity the trust registry records for the record's key.
//   3. When the registry records none, or no package is at hand, `null`: the record's own key decides which statements
//      are its signer's, whatever signer a statement names (section 8.10.1).
//
// Step 2 is verify-core's check #14, asked once for each identity the registry holds, so the registry's rules stay the
// library's: the entry is found by `kid` and key together, and by the key alone when the envelope has no `kid` (section
// 8.3.3, Lookup); entries that decide the key's status and record different identities record no one identity; and a
// did:key identity holds only when it is the one recomputed from the record's key (section 8.5.1).
//
// Pure: no database, no blob store.

import { checkSignerIdentity, evaluateSignature, type TrustRegistry } from './verify-core/index.ts';

/** A stored signature envelope's members, as the row's JSON text states them. */
export interface StoredSignatureEnvelope {
  signature?: string;
  publicKey?: string;
  algorithm?: string;
  kid?: string;
}

/** A signature column's envelope; null when the column is empty or holds no JSON object. */
export function parseStoredSignature(text: string | null): StoredSignatureEnvelope | null {
  if (!text) return null;
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

export interface LifecycleTargetInput {
  /** The record's content package; null when it could not be fetched. What signer it states is then not known, so none is
   *  derived from the registry and the record's own key decides (section 8.10.1). */
  pkg: Record<string, unknown> | null;
  packageHash: string;
  /** The record's stored signature envelope, as the column holds it (JSON text). */
  signature: string | null;
  registry: TrustRegistry | undefined;
}

/** What verify-core reads a record's statements against. */
export interface LifecycleTarget {
  signerIdentifier: string | null;
  /** The record's own key, only when the record's signature verifies under it. */
  targetPublicKey?: string;
}

const text = (v: unknown): string | undefined => (typeof v === 'string' && v.length > 0 ? v : undefined);

export function lifecycleTargetOf({ pkg, packageHash, signature, registry }: LifecycleTargetInput): LifecycleTarget {
  const envelope = parseStoredSignature(signature);
  const publicKey = text(envelope?.publicKey);
  const verifies = publicKey !== undefined
    && evaluateSignature(packageHash, text(envelope?.signature) ?? '', publicKey, envelope?.algorithm).valid;
  const signerIdentifier = pkg === null
    ? null
    : text((pkg.signer as { identifier?: unknown } | null | undefined)?.identifier)
      ?? registeredIdentifier(publicKey, text(envelope?.kid), registry);
  return { signerIdentifier, ...(verifies ? { targetPublicKey: publicKey } : {}) };
}

/** Step 2: the one identity the registry records for the key, or null. */
function registeredIdentifier(publicKey: string | undefined, kid: string | undefined, registry: TrustRegistry | undefined): string | null {
  if (!publicKey || !registry) return null;
  for (const identifier of new Set(registry.keys.map((entry) => entry.signerIdentity?.identifier))) {
    if (!identifier) continue;
    const check = checkSignerIdentity({ signer: { identifier } }, kid, registry, publicKey);
    // `registered` too: a did:key derived from the record's key matches the key wherever the registry lists it, and
    // is this key's recorded identity only when this key's entry records it.
    if ((check.status === 'ok' || check.status === 'key_derived_match') && check.registered === identifier) return identifier;
  }
  return null;
}
