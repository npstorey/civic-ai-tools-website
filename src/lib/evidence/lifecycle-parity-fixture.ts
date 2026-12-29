// The lifecycle FIXTURE SET: eight records, each with its signature, its carried statements and the registry they are
// read against, for specification v0.1.21 sections 6.2, 8.10 and 9.2 (checks #2, #10 and #14).
//
// TEST INPUT ONLY. Nothing in the runtime import graph may import this module. Every key is generated in the process
// that builds the set and is never written anywhere.
//
// The set goes through two doors and the answers are compared whole: the verify route's handler, which reads the rows,
// and verify-core called directly, with the inputs each case states by hand (`signerIdentifier`, `recordKeyCounts`,
// `carried`). A case states those inputs itself so the comparison never uses the site's own signer rule to check itself.
//
// Relative, extension-carrying imports (the convention of src/lib since #345).

import crypto from 'node:crypto';
import { buildAttestationNode, signEnvelopeHash, type AttestationInput } from '@typedstandards/produce-core';
import { computeContentHashSha256, computeEnvelopeHash } from '@typedstandards/verify-core';

export interface FixtureKey {
  privateKeyB64: string;
  publicKey: string;
  kid: string;
}

export interface FixtureEnvelope {
  signature: string;
  publicKey: string;
  algorithm: string;
  kid?: string;
}

export interface FixtureStatement {
  node: Record<string, unknown>;
  nodeId: string;
  type: string;
  signature: FixtureEnvelope | null;
}

/** An Ed25519 key made for this run. */
export function fixtureKey(kid: string): FixtureKey {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  return {
    privateKeyB64: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
    publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
    kid,
  };
}

export function signHash(hash: string, key: FixtureKey, options: { kid?: string | null } = {}): FixtureEnvelope {
  const signed = signEnvelopeHash(hash, key.privateKeyB64, key.kid);
  const kid = options.kid === undefined ? key.kid : options.kid;
  return {
    signature: signed.signature,
    publicKey: signed.publicKey,
    algorithm: signed.algorithm,
    ...(kid === null ? {} : { kid }),
  };
}

/** One signed statement. `rawCreatedAt` puts any text in the node's own `metadata.createdAt` before it is hashed, and
 *  leaves `effectiveAt` out, so the statement gives no other time. */
export function statement(
  key: FixtureKey,
  input: Omit<AttestationInput, 'packageId' | 'signingKeyId'>,
  options: { rawCreatedAt?: string; unsigned?: boolean } = {},
): FixtureStatement {
  const built = buildAttestationNode({
    packageId: `fixture-${input.type}-${input.createdAt}`,
    signingKeyId: key.kid,
    ...input,
  });
  let node = JSON.parse(JSON.stringify(built.node)) as Record<string, unknown>;
  let nodeId = built.nodeId;
  if (options.rawCreatedAt !== undefined) {
    node = { ...node, metadata: { ...(node.metadata as Record<string, unknown>), createdAt: options.rawCreatedAt } };
    delete node.effectiveAt;
    nodeId = computeEnvelopeHash(node);
  }
  return { node, nodeId, type: input.type, signature: options.unsigned ? null : signHash(nodeId, key) };
}

/** A content package whose hash and content hash hold; `signer` null leaves the member out. */
export function fixturePackage(
  key: FixtureKey,
  signer: { bindingTier: string; identifier: string; displayName: string } | null,
  name: string,
): { pkg: Record<string, unknown>; packageHash: string } {
  const base: Record<string, unknown> = {
    metadata: { schemaVersion: '0.1.0', packageId: `fixture-package-${name}`, createdAt: '2026-11-01T00:00:00.000Z', signingKeyId: key.kid },
    type: 'content/analysis/v1',
    ...(signer ? { signer } : {}),
    contentCanonicalization: 'legacy-json/v1',
    output: `fixture output: ${name}`,
  };
  const pkg: Record<string, unknown> = { ...base, contentHash: { sha256: computeContentHashSha256(base, 'legacy-json/v1') } };
  return { pkg, packageHash: computeEnvelopeHash(pkg) };
}

export interface FixtureRegistryEntry {
  kid: string;
  publicKey: string;
  status: 'active' | 'deprecated' | 'revoked';
  activatedAt: string;
  deprecatedAt: string | null;
  revokedAt: string | null;
  signerIdentity?: { bindingTier: string; identifier: string; displayName: string };
}

export function registryEntry(
  key: { kid: string; publicKey: string },
  identifier: string | null,
  status: FixtureRegistryEntry['status'] = 'active',
): FixtureRegistryEntry {
  return {
    kid: key.kid,
    publicKey: key.publicKey,
    status,
    activatedAt: '2026-01-01T00:00:00.000Z',
    deprecatedAt: status === 'deprecated' ? '2026-10-01T00:00:00.000Z' : null,
    revokedAt: status === 'revoked' ? '2026-10-01T00:00:00.000Z' : null,
    ...(identifier === null ? {} : { signerIdentity: { bindingTier: 'platform', identifier, displayName: 'Fixture Publisher' } }),
  };
}

export const PUBLISHER = { bindingTier: 'platform', identifier: 'platform:fixture-publisher', displayName: 'Fixture Publisher' };
export const OTHER_SIGNER = { bindingTier: 'platform', identifier: 'platform:fixture-other', displayName: 'Another Signer' };

export interface ParityCase {
  name: string;
  pkg: Record<string, unknown>;
  packageHash: string;
  /** The record's signature envelope; null when the record carries none. */
  signature: FixtureEnvelope | null;
  registry: FixtureRegistryEntry[];
  /** The statements whose rows name the record; `stored: false` is one whose node cannot be fetched. */
  statements: Array<FixtureStatement & { stored: boolean }>;
  /** What verify-core is given for the record's signer, stated by hand (specification section 6.2). */
  signerIdentifier: string | null;
  /** Whether the record's own key goes to verify-core with it: only when the record's signature verifies. */
  recordKeyCounts: boolean;
  expect: {
    status: 'active' | 'withdrawn' | 'superseded';
    state: 'none' | 'read' | 'unreadable';
    /** Whether the record is rejected (section 9.1.1). */
    rejected: boolean;
  };
}

const T1 = '2026-11-02T00:00:00.000Z';
const T2 = '2026-11-03T00:00:00.000Z';
const T3 = '2026-11-04T00:00:00.000Z';

export function parityCases(): ParityCase[] {
  const key = fixtureKey('fixture:record');
  const foreign = fixtureKey('fixture:foreign');
  const stored = (s: FixtureStatement) => ({ ...s, stored: true });
  const cases: ParityCase[] = [];

  const withdraws = (target: string, over: Partial<AttestationInput> = {}, k = key, options = {}) =>
    statement(k, { type: 'attestation/withdraws/v1', targetNodeId: target, signer: PUBLISHER, reason: 'fixture withdrawal', createdAt: T1, ...over } as never, options);
  const reinstates = (target: string, prior: string, createdAt = T2) =>
    statement(key, { type: 'attestation/reinstates/v1', targetNodeId: target, signer: PUBLISHER, reason: 'fixture reinstatement', priorWithdrawalNodeId: prior, createdAt } as never);

  {
    // The withdrawal names the publisher, and its key is neither the record's nor listed for that publisher.
    const { pkg, packageHash } = fixturePackage(key, PUBLISHER, 'unbound-key');
    cases.push({
      name: 'an event signed by a key not bound to the signer', pkg, packageHash, signature: signHash(packageHash, key),
      registry: [registryEntry(key, PUBLISHER.identifier)], statements: [stored(withdraws(packageHash, {}, foreign))],
      signerIdentifier: PUBLISHER.identifier, recordKeyCounts: true, expect: { status: 'active', state: 'read', rejected: false },
    });
  }
  {
    // Two withdrawals; the reinstatement after them names the first.
    const { pkg, packageHash } = fixturePackage(key, PUBLISHER, 'other-withdrawal');
    const first = withdraws(packageHash);
    const second = withdraws(packageHash, { reason: 'second withdrawal', createdAt: T2 });
    cases.push({
      name: 'a reinstatement that names another withdrawal', pkg, packageHash, signature: signHash(packageHash, key),
      registry: [registryEntry(key, PUBLISHER.identifier)], statements: [stored(first), stored(second), stored(reinstates(packageHash, first.nodeId, T3))],
      signerIdentifier: PUBLISHER.identifier, recordKeyCounts: true, expect: { status: 'withdrawn', state: 'read', rejected: false },
    });
  }
  {
    // The withdrawal's time cannot be read, and a dated reinstatement names it.
    const { pkg, packageHash } = fixturePackage(key, PUBLISHER, 'unreadable-time');
    const undated = withdraws(packageHash, {}, key, { rawCreatedAt: 'last Tuesday' });
    cases.push({
      name: 'a withdrawal whose time cannot be read', pkg, packageHash, signature: signHash(packageHash, key),
      registry: [registryEntry(key, PUBLISHER.identifier)], statements: [stored(undated), stored(reinstates(packageHash, undated.nodeId))],
      signerIdentifier: PUBLISHER.identifier, recordKeyCounts: true, expect: { status: 'withdrawn', state: 'read', rejected: false },
    });
  }
  {
    const { pkg, packageHash } = fixturePackage(key, PUBLISHER, 'no-signature');
    cases.push({
      name: 'a record with no signature', pkg, packageHash, signature: null,
      registry: [registryEntry(key, PUBLISHER.identifier)], statements: [],
      signerIdentifier: PUBLISHER.identifier, recordKeyCounts: false, expect: { status: 'active', state: 'none', rejected: true },
    });
  }
  {
    const { pkg, packageHash } = fixturePackage(key, PUBLISHER, 'unfetched-node');
    cases.push({
      name: 'an event whose node cannot be fetched', pkg, packageHash, signature: signHash(packageHash, key),
      registry: [registryEntry(key, PUBLISHER.identifier)], statements: [{ ...withdraws(packageHash), stored: false }],
      signerIdentifier: PUBLISHER.identifier, recordKeyCounts: true, expect: { status: 'active', state: 'unreadable', rejected: false },
    });
  }
  {
    // Signed by a second key the registry lists for the same publisher: it counts by the registry entry alone.
    const { pkg, packageHash } = fixturePackage(key, null, 'no-signer-listed');
    cases.push({
      name: 'a package with no signer whose key the registry lists', pkg, packageHash, signature: signHash(packageHash, key),
      registry: [registryEntry(key, PUBLISHER.identifier), registryEntry(foreign, PUBLISHER.identifier)],
      statements: [stored(withdraws(packageHash, {}, foreign))],
      signerIdentifier: PUBLISHER.identifier, recordKeyCounts: true, expect: { status: 'withdrawn', state: 'read', rejected: false },
    });
  }
  {
    // No entry lists the record's key, so the record's own key decides: whatever signer the withdrawal names.
    const { pkg, packageHash } = fixturePackage(key, null, 'no-signer-unlisted');
    cases.push({
      name: 'a package with no signer and no registry entry', pkg, packageHash, signature: signHash(packageHash, key),
      registry: [registryEntry(foreign, OTHER_SIGNER.identifier)], statements: [stored(withdraws(packageHash, { signer: OTHER_SIGNER }))],
      // Check #5 rejects a key the registry does not list.
      signerIdentifier: null, recordKeyCounts: true, expect: { status: 'withdrawn', state: 'read', rejected: true },
    });
  }
  {
    // The entry gives the signer, and the withdrawal, signed by the record's own key, names another.
    const { pkg, packageHash } = fixturePackage(key, null, 'no-signer-other');
    cases.push({
      name: 'a package with no signer, a listed key, and a withdrawal that names another signer', pkg, packageHash, signature: signHash(packageHash, key),
      registry: [registryEntry(key, PUBLISHER.identifier)], statements: [stored(withdraws(packageHash, { signer: OTHER_SIGNER }))],
      signerIdentifier: PUBLISHER.identifier, recordKeyCounts: true, expect: { status: 'active', state: 'read', rejected: false },
    });
  }
  return cases;
}

/** A statement as its `attestation_nodes` row: the columns a query returns, the node itself elsewhere. */
export function statementRow(s: FixtureStatement, targetNodeId: string, storageKey: string): Record<string, unknown> {
  const metadata = s.node.metadata as { createdAt?: string };
  const at = new Date(String(metadata.createdAt));
  return {
    nodeId: s.nodeId, targetNodeId, type: s.type, storageKey,
    signature: s.signature ? JSON.stringify({ nodeId: s.nodeId, ...s.signature }) : null,
    rfc3161Timestamp: null, rekorEntryId: null, rekorInclusionProof: null,
    signer: s.node.signer, payload: { reason: s.node.reason },
    createdAt: Number.isNaN(at.getTime()) ? new Date(T1) : at, creatorId: 'fixture-creator',
  };
}
