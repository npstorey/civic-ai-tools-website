// The signing identity must be set: an instance does not sign under the compose file's local default signer.
//
// THE RULE (`src/lib/evidence/unsigned-tier.ts`, `docs/instance-setup.md` step 4). `docker-compose.yml` gives the
// signer identifier and display name a local default, so that a stack with no settings has values to run with. A default
// is not a declared identity: while either variable holds it, the instance does not sign, and the refusal, the banner
// and the preflight name the variables to set. With no signing key nothing changes: that stack runs unsigned, as before.
// Reading is not signing: a record already signed under the default is served and verified as it was.
//
// WHAT MAKES IT ABLE TO FAIL. The environment under test is the one the compose file gives the app, read out of the file
// (`composeIdentity`), so a default changed there and not in the code fails here. The key is a real Ed25519 key made in
// this process, so the last test's signature is a real one.
//
// THE READERS of the decision, each driven below: the seal and publish gate (which the signing-status route returns),
// the review gate, the backfill preflight, the site banner's reason, `isSigningConfigured` (the dashboard and the privacy
// page), `getActiveSigner` (the last guard, and the only one in front of `scripts/publish-layout.ts`), and the preflight.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseComposeService } from './check-compose-env.mjs';
import { ENV_SPEC, evaluateEnv, renderReport } from './preflight-env.mjs';
import {
  evaluateSealCommitGate,
  isSigningConfigured,
  missingInstanceIdentityVars,
  resolveUnsignedIndicator,
} from '../src/lib/evidence/unsigned-tier.ts';
import { evaluateAttestationSigningGate } from '../src/lib/evidence/attestation-signing.ts';
import { evaluateBackfillPreflight } from '../src/lib/evidence/attestation-backfill.ts';
import { getActiveSigner, signPackage } from '../src/lib/evidence/signing.ts';
import { verifySignature } from '../src/lib/evidence/verify.ts';
import { buildCommitmentView } from '../src/lib/evidence/commitment.ts';
import { getConfiguredSignerIdentity, InstanceIdentityError } from '../src/lib/site-config.ts';

const IDENTIFIER = 'PUBLISHER_SIGNER_IDENTIFIER';
const DISPLAY_NAME = 'PUBLISHER_SIGNER_DISPLAY_NAME';
const SIGNER_VARS = [IDENTIFIER, DISPLAY_NAME];

/** The identity a stack with no settings of its own runs with: the innermost default of each compose entry. */
const composeIdentity = (() => {
  const { environment } = parseComposeService(readFileSync(new URL('../docker-compose.yml', import.meta.url), 'utf8'));
  const names = ['PUBLISHER_SITE_ORIGIN', 'PUBLISHER_PUBLICATION_HOST', 'PUBLISHER_SIGNER_BINDING_TIER', ...SIGNER_VARS, 'PUBLISHER_PLATFORM_AGENT_ID', 'PUBLISHER_PLATFORM_AGENT_TITLE'];
  return Object.fromEntries(names.map((name) => {
    const [, value] = /:-([^${}]+)\}+$/.exec(environment.get(name) ?? '') ?? [];
    assert.ok(value, `docker-compose.yml gives ${name} no default this test can read`);
    return [name, value];
  }));
})();

const { privateKey } = crypto.generateKeyPairSync('ed25519');
const PAIR = {
  PUBLISHER_SIGNING_KEY: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
  PUBLISHER_KEY_ID: 'fixture-local-default',
};
const DECLARED = { [IDENTIFIER]: 'platform:fixture-instance', [DISPLAY_NAME]: 'Fixture Instance Platform' };
const LOCAL = { ...composeIdentity, ...PAIR };

/** Run `body` with the process environment's publisher variables replaced by `env`. */
function withEnv(env, body) {
  const saved = Object.entries(process.env).filter(([name]) => /^(PUBLISHER|EVIDENCE)_/.test(name));
  const clear = () => { for (const name of Object.keys(process.env)) if (/^(PUBLISHER|EVIDENCE)_/.test(name)) delete process.env[name]; };
  clear();
  Object.assign(process.env, env);
  try { return body(); } finally { clear(); Object.assign(process.env, Object.fromEntries(saved)); }
}

test('a signing pair with the compose file\'s own identity is refused, naming the two variables to set and no other', () => {
  const refusal = evaluateSealCommitGate(LOCAL);
  assert.ok(refusal, 'the gate let the local default sign');
  assert.equal(refusal.status, 500);
  assert.equal(refusal.body.code, 'instance_identity_missing');
  assert.deepEqual([...new Set(refusal.body.error.match(/PUBLISHER_[A-Z_]+/g))], SIGNER_VARS);
  assert.match(refusal.body.error, /local default/);
  assert.match(refusal.body.error, /instance-setup/);
  assert.deepEqual(missingInstanceIdentityVars(LOCAL), SIGNER_VARS);
});

test('either variable alone at its default is refused, and only that one is named, under either spelling', () => {
  for (const name of SIGNER_VARS) {
    const env = { ...LOCAL, ...DECLARED, [name]: ` ${composeIdentity[name]} ` };
    assert.deepEqual(missingInstanceIdentityVars(env), [name]);
    assert.ok(evaluateSealCommitGate(env), name);
    const priorEra = { ...LOCAL, ...DECLARED, [name.replace('PUBLISHER_', 'EVIDENCE_')]: composeIdentity[name] };
    delete priorEra[name];
    assert.deepEqual(missingInstanceIdentityVars(priorEra), [name], 'the prior-era spelling');
  }
});

test('an instance that declares its signer signs as before, whatever local values the rest of the set holds', () => {
  const env = { ...LOCAL, ...DECLARED };
  assert.equal(evaluateSealCommitGate(env), null);
  assert.equal(isSigningConfigured(env), true);
  assert.equal(evaluateAttestationSigningGate(env), null);
  assert.equal(evaluateBackfillPreflight(env), null);
  assert.equal(resolveUnsignedIndicator({ ...env, NODE_ENV: 'production' }), null);
  assert.deepEqual(withEnv(env, getActiveSigner), { bindingTier: 'platform', identifier: DECLARED[IDENTIFIER], displayName: DECLARED[DISPLAY_NAME] });
});

test('with no signing key the local stack is the unsigned tier, unchanged', () => {
  assert.deepEqual(evaluateSealCommitGate(composeIdentity), evaluateSealCommitGate({}));
  assert.equal(evaluateSealCommitGate(composeIdentity).body.code, 'unsigned_tier');
  assert.equal(evaluateAttestationSigningGate(composeIdentity), null, 'a review is still accepted, unsigned');
  assert.equal(resolveUnsignedIndicator({ ...composeIdentity, NODE_ENV: 'production' }), 'no_signing_key');
  assert.equal(resolveUnsignedIndicator({ ...composeIdentity, NODE_ENV: 'development' }), null);
});

test('a key with no key id is still told about the key id first', () => {
  const env = { ...composeIdentity, PUBLISHER_SIGNING_KEY: PAIR.PUBLISHER_SIGNING_KEY };
  assert.equal(evaluateSealCommitGate(env).body.code, 'signing_key_id_missing');
  assert.equal(resolveUnsignedIndicator(env), 'no_key_id');
});

test('every other reader of the decision agrees with the gate', () => {
  assert.equal(isSigningConfigured(LOCAL), false, 'the dashboard and the privacy page');
  assert.equal(resolveUnsignedIndicator(LOCAL), 'identity_missing', 'the banner');
  assert.equal(evaluateAttestationSigningGate(LOCAL)?.body.code, 'instance_identity_missing', 'a review');
  assert.equal(evaluateBackfillPreflight(LOCAL)?.body.code, 'instance_identity_missing', 'the backfill');
  assert.throws(() => withEnv(LOCAL, getActiveSigner), (err) => {
    assert.ok(err instanceof InstanceIdentityError);
    assert.deepEqual([...err.missing], SIGNER_VARS);
    return true;
  });
});

test('the preflight fails on the local default, names the variables and not the values, and passes on declared ones', () => {
  const complete = Object.fromEntries(ENV_SPEC.filter((s) => s.tier === 'required').map((s) => [s.name, 'present']));
  assert.equal(evaluateEnv({ ...complete, ...DECLARED }).ok, true);
  for (const names of [SIGNER_VARS, [IDENTIFIER], [DISPLAY_NAME]]) {
    const env = { ...complete, ...DECLARED, ...Object.fromEntries(names.map((name) => [name, composeIdentity[name]])) };
    const result = evaluateEnv(env);
    assert.equal(result.ok, false);
    assert.deepEqual(result.localDefaultErrors, names);
    const report = renderReport(result);
    assert.match(report, /RESULT: FAIL — the signer identity is still the compose file's local default\./);
    for (const name of names) assert.match(report, new RegExp(`- ${name}\\n`));
    for (const name of SIGNER_VARS) assert.ok(!report.includes(composeIdentity[name]), 'a value reached the report');
  }
  const priorEra = { ...complete, ...DECLARED, EVIDENCE_SIGNER_IDENTIFIER: composeIdentity[IDENTIFIER] };
  delete priorEra[IDENTIFIER];
  assert.deepEqual(evaluateEnv(priorEra).localDefaultErrors, ['EVIDENCE_SIGNER_IDENTIFIER'], 'the name the operator set');
});

test('a record already signed under the local default is served and verifies as before', () => {
  withEnv(LOCAL, () => {
    const signer = { bindingTier: 'platform', identifier: composeIdentity[IDENTIFIER], displayName: composeIdentity[DISPLAY_NAME] };
    const hash = 'ab'.repeat(32);
    const signed = signPackage(hash);
    assert.equal(verifySignature(hash, signed.signature, signed.publicKey, signed.algorithm), true);
    assert.deepEqual(getConfiguredSignerIdentity(), signer, 'the reading side still knows this instance\'s signer');
    const view = buildCommitmentView(
      { basePackageHash: hash, basePackageSignature: JSON.stringify(signed), basePackageStorageKey: 'https://blobs.fixture.example/r.json', visibility: 'public', title: 't', summary: 's', withdrawnAt: null },
      null,
      { signer },
    );
    assert.deepEqual(view.signer, signer);
    assert.equal(view.signature.signature, signed.signature);
  });
});
