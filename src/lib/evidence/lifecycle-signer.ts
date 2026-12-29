// The signer a record's lifecycle is read against. This first form holds the rule as it stands: the package's signer,
// else the configured platform identity. Its tests (`lifecycle-signer.test.ts`) state the rule it is to hold.

import type { TrustRegistry } from './verify-core/index.ts';
import { getConfiguredSignerIdentity } from '../site-config.ts';

export interface LifecycleTargetInput {
  /** The record's content package. */
  pkg: Record<string, unknown>;
  packageHash: string;
  /** The record's stored signature envelope, as the column holds it (JSON text). */
  signature: string | null;
  registry: TrustRegistry | undefined;
}

export interface LifecycleTarget {
  signerIdentifier: string | null;
  targetPublicKey?: string;
}

export function lifecycleTargetOf({ pkg }: LifecycleTargetInput): LifecycleTarget {
  const named = (pkg.signer as { identifier?: string } | undefined)?.identifier;
  return { signerIdentifier: named ?? getConfiguredSignerIdentity()?.identifier ?? null };
}
