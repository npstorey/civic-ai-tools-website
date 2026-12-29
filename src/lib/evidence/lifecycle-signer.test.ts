// The signer a record's lifecycle is read against (`lifecycle-signer.ts`; specification v0.1.21 sections 6.2, 8.3.3,
// 8.5.1, 8.10.1 and 9.2 check #14).
//
// Three steps, in order: the package's own `signer.identifier`; for a package that was read and names none, the
// identifier the registry records for the record's key; and `null` when it records none, or when no package is at hand,
// so the record's own key decides. Each test
// below drives one shape of the second step, over keys made in this process. The registry's rules (which entry decides,
// and what a did:key identifier must equal) are verify-core's, read through its `checkSignerIdentity`.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveKeyDerivedIdentifier } from '@typedstandards/verify-core';
import { lifecycleTargetOf } from './lifecycle-signer.ts';
import { fixtureKey, fixturePackage, PUBLISHER, registryEntry, signHash, type FixtureRegistryEntry } from './lifecycle-parity-fixture.ts';

// This instance declares its own platform identity, so a rule that read it in place of the registry's would answer it
// where these tests expect `null`.
process.env.PUBLISHER_SIGNER_BINDING_TIER = 'platform';
process.env.PUBLISHER_SIGNER_IDENTIFIER = 'platform:fixture-this-instance';
process.env.PUBLISHER_SIGNER_DISPLAY_NAME = 'This Instance';

const KEY = fixtureKey('fixture:one');
const OTHER_KEY = fixtureKey('fixture:two');
const A = 'platform:fixture-a';
const B = 'platform:fixture-b';
const OWN_DID = deriveKeyDerivedIdentifier(KEY.publicKey);
const OTHER_DID = deriveKeyDerivedIdentifier(OTHER_KEY.publicKey);

const { pkg: UNNAMED, packageHash } = fixturePackage(KEY, null, 'signer-rule');

/** The identifier derived for a record signed by KEY, whose package names no signer. */
function derived(entries: FixtureRegistryEntry[], options: { kid?: string | null } = {}): string | null {
  return lifecycleTargetOf({
    pkg: UNNAMED, packageHash, signature: JSON.stringify(signHash(packageHash, KEY, options)), registry: { keys: entries },
  }).signerIdentifier;
}
const under = (kid: string) => ({ kid, publicKey: KEY.publicKey });

test('the signer rule, step 1: the package\'s own signer is taken, whatever the registry records', () => {
  const named = fixturePackage(KEY, PUBLISHER, 'named');
  const target = lifecycleTargetOf({
    pkg: named.pkg, packageHash: named.packageHash, signature: JSON.stringify(signHash(named.packageHash, KEY)), registry: { keys: [registryEntry(KEY, A)] },
  });
  assert.deepEqual(target, { signerIdentifier: PUBLISHER.identifier, targetPublicKey: KEY.publicKey });
});

test('the signer rule: kid and key both match an entry, and its identity is the signer', () => {
  assert.equal(derived([registryEntry(KEY, A)]), A);
});

test('the signer rule: the same key under another kid is not the entry (section 8.3.3, Lookup)', () => {
  assert.equal(derived([registryEntry(under('fixture:elsewhere'), A)]), null);
});

test('the signer rule: the same kid with another key is not the entry', () => {
  assert.equal(derived([registryEntry({ kid: KEY.kid, publicKey: OTHER_KEY.publicKey }, A)]), null);
});

test('the signer rule: an envelope with no kid finds the entry by the key alone', () => {
  assert.equal(derived([registryEntry(under('fixture:elsewhere'), A)], { kid: null }), A);
  assert.equal(derived([registryEntry(OTHER_KEY, A)], { kid: null }), null, 'and only by that key');
});

test('the signer rule: two active entries with different identities record no one signer', () => {
  assert.equal(derived([registryEntry(KEY, A), registryEntry(KEY, B)]), null);
  assert.equal(derived([registryEntry(KEY, A), registryEntry(KEY, A)]), A, 'two that agree do');
});

test('the signer rule: of an active and a revoked entry with different identities, the revoked one decides', () => {
  assert.equal(derived([registryEntry(KEY, A), registryEntry(KEY, B, 'revoked')]), B);
  assert.equal(derived([registryEntry(KEY, A, 'revoked'), registryEntry(KEY, B)]), A, 'in either order');
});

test('the signer rule: a did:key identity equal to the one recomputed from the record\'s key is the signer (section 8.5.1)', () => {
  assert.equal(derived([registryEntry(KEY, OWN_DID)]), OWN_DID);
});

test('the signer rule: a did:key identity that is not the recomputed one is not the signer', () => {
  assert.equal(derived([registryEntry(KEY, OTHER_DID)]), null);
});

test('the signer rule: a did:key derived from the record\'s key but listed only under another key is not the signer', () => {
  assert.equal(derived([registryEntry(OTHER_KEY, OWN_DID)]), null);
  assert.equal(derived([registryEntry(KEY, null), registryEntry(OTHER_KEY, OWN_DID)]), null, 'nor beside an entry for the key that records none');
});

test('the signer rule: an entry with no identity gives no signer', () => {
  assert.equal(derived([registryEntry(KEY, null)]), null);
});

test('the signer rule: an identity beside an equally restrictive entry without one is the recorded identity, as check #14 reads it', () => {
  assert.equal(derived([registryEntry(KEY, null), registryEntry(KEY, A)]), A);
});

test('the signer rule, step 3: no entry, no registry, or no readable signature gives null', () => {
  assert.equal(derived([]), null);
  const signature = JSON.stringify(signHash(packageHash, KEY));
  assert.equal(lifecycleTargetOf({ pkg: UNNAMED, packageHash, signature, registry: undefined }).signerIdentifier, null);
  for (const unreadable of [null, '{not json', 'null', '"text"', '{}']) {
    assert.deepEqual(lifecycleTargetOf({ pkg: UNNAMED, packageHash, signature: unreadable, registry: { keys: [registryEntry(KEY, A)] } }), { signerIdentifier: null }, String(unreadable));
  }
});

test('the signer rule: with no package at hand the record\'s own key decides, and the registry is not read (section 8.10.1)', () => {
  const signature = JSON.stringify(signHash(packageHash, KEY));
  const registry = { keys: [registryEntry(KEY, A)] };
  assert.deepEqual(lifecycleTargetOf({ pkg: null, packageHash, signature, registry }), { signerIdentifier: null, targetPublicKey: KEY.publicKey });
  assert.deepEqual(lifecycleTargetOf({ pkg: UNNAMED, packageHash, signature, registry }), { signerIdentifier: A, targetPublicKey: KEY.publicKey }, 'the same record, its package read');
  const unread = { get keys(): never { throw new Error('the registry was read'); } };
  assert.equal(lifecycleTargetOf({ pkg: null, packageHash, signature, registry: unread }).signerIdentifier, null);
});

test('the signer rule: the record\'s key is passed only when the record\'s signature verifies under it (section 8.10.1)', () => {
  const good = signHash(packageHash, KEY);
  const registry = { keys: [registryEntry(KEY, A)] };
  assert.equal(lifecycleTargetOf({ pkg: UNNAMED, packageHash, signature: JSON.stringify(good), registry }).targetPublicKey, KEY.publicKey);
  const other = signHash('f'.repeat(64), KEY);
  assert.equal('targetPublicKey' in lifecycleTargetOf({ pkg: UNNAMED, packageHash, signature: JSON.stringify(other), registry }), false);
});
