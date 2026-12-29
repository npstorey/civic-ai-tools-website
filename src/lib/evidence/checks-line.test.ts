// The Checks line's words and colour (specification v0.1.21 section 9.1.1): red when, and only when, a check rejects the
// record, by verify-core's own table; amber when nothing rejects it and a check was not affirmed; each check named. A
// signing key is affirmed only when check #5 reads `active`.
//
// WHAT IS DRIVEN. `summarizeIntegrity` over a whole verify result, once for every status in verify-core's
// `REJECTING_RESULTS`, so a status a later version adds is read here without an edit: a check this file does not know
// how to set fails the first test. The table is the library's; this file keeps no list of what rejects.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEY_TRUST_STATUSES, REJECTING_RESULTS, RFC3161_REASON_STATUS, type KeyTrustStatus } from '@typedstandards/verify-core';
import * as signals from './trust-signal.ts';
import * as words from './trust-words.ts';

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const { summarizeIntegrity } = signals as Mod;
const { CHECKS } = words;

/** Every check affirmed or not applicable: the result of a current record with nothing to report. */
const PASSING = {
  hashMatch: true, envelopeIntegrity: { status: 'verified' }, signatureValid: true, keyTrust: { status: 'active' },
  hasTimestamp: true, rfc3161: { verified: true }, rekorVerified: true, rekorCheck: { status: 'included' },
  blobRefsVerified: null, blobRefs: [], contentCanonicalization: { status: 'ok' }, contentHash: { status: 'ok' },
  typeResolution: { status: 'ok' }, signerIdentity: { status: 'ok' }, signingKeyIdConsistency: { status: 'ok' },
  captureMethodVocab: { status: 'ok' }, contentProfile: { status: 'ok' }, systemPrompt: { status: 'ok' },
  lifecycle: { status: 'active', source: 'none', chain: [] }, lifecycleHistoryState: 'none',
};

const READS = Object.entries(RFC3161_REASON_STATUS);
const reasonGiving = (status: string) => READS.find(([, s]) => s === status)?.[0];
const VIEW = { nodeId: 'n', type: 'attestation/withdraws/v1', createdAt: '2026-11-02T00:00:00.000Z', signatureValid: true, nodeIdMatches: true, hasTimestamp: false, hasRekor: false, missingFields: [] };
const failed = (over: object) => ({ lifecycle: { ...PASSING.lifecycle, source: 'attestation-chain', failedAttestations: [{ nodeId: 'n', type: VIEW.type, nodeIdMatches: true, signatureValid: true, ...over }] } });
const life = (over: object) => ({ lifecycle: { ...PASSING.lifecycle, source: 'attestation-chain', ...over } });

/** How a result shows each status of each check; `null` for a row that no verify result holds. */
const SHOWN: Record<string, ((status: string) => object | undefined) | null> = {
  'before #1': null, '#11': null, '#13': null,
  '#1': (status) => ({ hashMatch: status === 'verified', envelopeIntegrity: { status, ...(status === 'unavailable' ? { reason: 'unfetchable' } : {}) } }),
  '#2': (status) => status === 'no_signature' ? { signatureValid: null, keyTrust: null } : status === 'verified' ? {} : { signatureValid: false, signatureFailReason: status },
  '#3': (status) => ({ contentCanonicalization: { status } }),
  '#4': (status) => ({ contentHash: { status } }),
  '#5': (status) => ({ keyTrust: { status } }),
  '#6': (status) => ({ signingKeyIdConsistency: { status } }),
  '#7': (status) => status === 'absent' ? { hasTimestamp: false, rfc3161: null } : status === 'verified' ? {} : { rfc3161: { verified: false, reason: reasonGiving(status) } },
  '#8': (status) => ({ rekorCheck: { status }, rekorVerified: status === 'absent' ? null : status === 'included' || status === 'matched' }),
  '#9': (status) => ({ blobRefsVerified: status === 'ok', blobRefs: [{ field: 'output', ref: 'r', url: 'u', ok: status === 'ok', ...(status === 'ok' ? {} : { reason: status }) }] }),
  '#10': (status) => ({
    node_id_mismatch: failed({ nodeIdMatches: false }), signature_invalid: failed({ signatureValid: false }), unsigned: failed({ signatureValid: null }),
    active: life({}), withdrawn: life({ status: 'withdrawn' }), superseded: life({ status: 'superseded' }),
    reinstatement_unmatched: life({ unmatchedReinstatements: ['n'] }), set_aside: life({ entriesWithoutNode: 1 }),
    not_signer_matched: life({ chain: [{ ...VIEW, signerMatchesTarget: false, namesTarget: false, keyBound: true }] }),
  } as Record<string, object>)[status],
  '#12': (status) => ({ typeResolution: { status } }),
  '#14': (status) => ({ signerIdentity: { status } }),
  '#15': (status) => ({ captureMethodVocab: { status } }),
  '#16': (status) => ({ contentProfile: { status } }),
  '#17': (status) => ({ systemPrompt: { status } }),
};

const line = (over: object) => {
  const { tier, label, detail } = summarizeIntegrity({ ...PASSING, ...over });
  return { tier, label: CHECKS(label), detail };
};

test('checks line: a record whose every check is affirmed reads "Checks: Verified"', () => {
  const { tier, label } = line({});
  assert.deepEqual([tier, label], ['verified', 'Checks: Verified']);
});

for (const [check, row] of Object.entries(REJECTING_RESULTS)) {
  test(`checks line, check ${check}: red when and only when the specification's table rejects`, () => {
    const show = SHOWN[check];
    assert.notEqual(show, undefined, `no way to show check ${check}`);
    if (!show) return;
    for (const [status, answer] of Object.entries(row)) {
      const over = show(status);
      assert.ok(over, `no way to show ${check} ${status}`);
      const { tier, label, detail } = line(over);
      if (answer === 'rejects') {
        assert.equal(tier, 'alarm', `${check} ${status}`);
        if (status === 'no_signature') assert.equal(label, 'Checks: Not signed');
        else {
          assert.equal(label, 'Checks: Verification failed', `${check} ${status}`);
          assert.match(detail, /^Did not pass: [^.]+\.$/, `${check} ${status} is named`);
        }
      } else {
        assert.notEqual(tier, 'alarm', `${check} ${status}`);
        if (tier === 'attention' && label !== 'Checks: Content could not be retrieved') {
          assert.equal(label, 'Checks: Verified, with caveats', `${check} ${status}`);
          assert.match(detail, /^Not affirmed: [^.]+\.$/, `${check} ${status} is named`);
        }
      }
    }
  });
}

/** The statuses that read "Checks: Verified" beside passing checks: a check affirmed, or one that does not apply. Every
 *  other status that rejects nothing reads "Checks: Verified, with caveats", but for bytes that were not fetched. */
const READS_VERIFIED: Record<string, string[]> = {
  '#1': ['verified'], '#2': ['verified'], '#3': ['ok', 'implicit'], '#4': ['ok', 'legacy_relabeled'], '#5': ['active'], '#6': ['ok', 'kid_absent'],
  '#7': ['verified', 'absent'], '#8': ['included', 'matched', 'absent'], '#9': ['ok'], '#10': ['active', 'withdrawn', 'superseded', 'not_signer_matched'],
  '#12': ['ok', 'implicit'], '#14': ['ok', 'no_signer', 'no_registry_identity', 'key_derived_match'],
  '#15': ['ok', 'no_capture_method', 'producerProfile_bundle_unresolved'], '#16': ['ok', 'contentProfile_absent'], '#17': ['ok', 'not_applicable'],
};

test('checks line: the headline for every status of every check', () => {
  const headline = (check: string, status: string, answer: string) =>
    status === 'no_signature' ? 'Checks: Not signed'
      : answer === 'rejects' ? 'Checks: Verification failed'
        : READS_VERIFIED[check].includes(status) ? 'Checks: Verified'
          : check === '#1' ? 'Checks: Content could not be retrieved' : 'Checks: Verified, with caveats';
  for (const [check, row] of Object.entries(REJECTING_RESULTS)) {
    if (!SHOWN[check]) continue;
    for (const status of READS_VERIFIED[check]) assert.ok(status in row, `${check} has no status ${status}`);
    assert.deepEqual(
      Object.entries(row).map(([status]) => [`${check} ${status}`, line(SHOWN[check]!(status)!).label]),
      Object.entries(row).map(([status, answer]) => [`${check} ${status}`, headline(check, status, answer)]),
    );
  }
});

/** Check #5 for each status: `null` where the headline is "Verified", else the detail that names the check. */
const KEY_TRUST_DETAIL: Record<KeyTrustStatus | 'missing', string | null> = {
  active: null,
  deprecated_valid: 'Not affirmed: Signed before the key was rotated out.',
  registry_unavailable: 'Not affirmed: Trust registry could not be reached.',
  legacy_embedded: 'Not affirmed: Signed with an embedded key (not in the trust registry).',
  self_certified: 'Not affirmed: Signed with a self-certifying key.',
  deprecated_invalid: 'Did not pass: Not shown to be signed before the key was rotated out.',
  revoked: 'Did not pass: Signed with a revoked key.',
  unknown_status: 'Did not pass: Signing key listed with an undefined status.',
  unknown_key: 'Did not pass: Signing key not in the trust registry.',
  missing: 'Not affirmed: No signing key.',
};

test('checks line: "Verified" needs a signing key the registry lists as active, for every key-trust result', () => {
  for (const status of [...KEY_TRUST_STATUSES, 'missing'] as const) {
    const expected = KEY_TRUST_DETAIL[status];
    const { tier, label, detail } = line({ keyTrust: status === 'missing' ? null : { status } });
    if (expected === null) assert.deepEqual([tier, label], ['verified', 'Checks: Verified'], status);
    else if (expected.startsWith('Did not pass')) assert.deepEqual([tier, label, detail], ['alarm', 'Checks: Verification failed', expected], status);
    else assert.deepEqual([tier, label, detail], ['attention', 'Checks: Verified, with caveats', expected], status);
  }
});

test('checks line: a key that is not confirmed is named among the other checks, in check-number order, and once', () => {
  assert.equal(
    line({ contentHash: { status: 'unresolved_rule' }, keyTrust: { status: 'legacy_embedded' }, systemPrompt: { status: 'skillText_absent' } }).detail,
    'Not affirmed: Content hash not recomputed (unknown rule), Signed with an embedded key (not in the trust registry), System prompt not carried.',
  );
  const unfetched = line({ hashMatch: false, envelopeIntegrity: { status: 'unavailable', reason: 'unfetchable' }, keyTrust: { status: 'legacy_embedded' } });
  assert.equal(unfetched.label, 'Checks: Content could not be retrieved');
  assert.ok(unfetched.detail.endsWith('Not affirmed: Signed with an embedded key (not in the trust registry).'), unfetched.detail);
  assert.equal(line({ keyTrust: { status: 'legacy_embedded' }, contentHash: { status: 'content_hash_mismatch' } }).detail, 'Did not pass: Content does not match its fingerprint.');
});

test('checks line: the ruled words, for each result', () => {
  assert.deepEqual(line({ systemPrompt: { status: 'skillText_absent' } }), { tier: 'attention', label: 'Checks: Verified, with caveats', detail: 'Not affirmed: System prompt not carried.' });
  assert.deepEqual(line({ captureMethodVocab: { status: 'captureMethod_unknown' } }), { tier: 'alarm', label: 'Checks: Verification failed', detail: 'Did not pass: Capture method not recognized for this profile.' });
  assert.deepEqual(line({ signatureValid: null, keyTrust: null }), { tier: 'alarm', label: 'Checks: Not signed', detail: 'No signature was supplied with this record, so it is rejected.' });
  const unfetched = line({ hashMatch: false, envelopeIntegrity: { status: 'unavailable', reason: 'unfetchable' } });
  assert.deepEqual([unfetched.tier, unfetched.label], ['attention', 'Checks: Content could not be retrieved']);
});

test('checks line: every check that did not pass is named, and a failure outranks a caveat', () => {
  assert.deepEqual(
    line({ contentHash: { status: 'content_hash_mismatch' }, signerIdentity: { status: 'signer_identity_mismatch' }, systemPrompt: { status: 'skillText_absent' } }),
    { tier: 'alarm', label: 'Checks: Verification failed', detail: 'Did not pass: Content does not match its fingerprint, Signer identity does not match the registry.' },
  );
  const both = line({ systemPrompt: { status: 'skillText_absent' }, contentProfile: { status: 'contentProfile_unknown' } });
  assert.equal(both.label, 'Checks: Verified, with caveats');
  assert.ok(both.detail.includes('System prompt not carried') && both.detail.includes('Unrecognized content profile'), both.detail);
});

test('checks line: another failure outranks "Not signed"', () => {
  assert.equal(line({ signatureValid: null, keyTrust: null, contentHash: { status: 'content_hash_mismatch' } }).label, 'Checks: Verification failed');
});

test('checks line: a history that could not be read is a caveat, and is named', () => {
  const { tier, label, detail } = line({ lifecycleHistoryState: 'unreadable' });
  assert.deepEqual([tier, label], ['attention', 'Checks: Verified, with caveats']);
  assert.match(detail, /^Not affirmed: [^.]+\.$/);
  assert.equal(line({ lifecycleHistoryState: 'read' }).label, 'Checks: Verified');
});

test('checks line: a withdrawal and a third party\'s event leave it calm, and of an earlier-format record only the key is named', () => {
  assert.equal(line(SHOWN['#10']!('withdrawn')!).label, 'Checks: Verified');
  assert.equal(line(SHOWN['#10']!('not_signer_matched')!).label, 'Checks: Verified');
  const earlierFormat = {
    hasTimestamp: false, rfc3161: null, rekorVerified: null, rekorCheck: { status: 'absent' },
    contentCanonicalization: { status: 'implicit' }, contentHash: { status: 'legacy_relabeled' }, typeResolution: { status: 'implicit' },
    signerIdentity: { status: 'no_signer' }, signingKeyIdConsistency: { status: 'kid_absent' }, captureMethodVocab: { status: 'no_capture_method' },
    contentProfile: { status: 'contentProfile_absent' }, systemPrompt: { status: 'not_applicable' },
  };
  assert.equal(line({ ...earlierFormat, keyTrust: { status: 'active' } }).label, 'Checks: Verified');
  assert.deepEqual(line({ ...earlierFormat, keyTrust: { status: 'legacy_embedded' } }), {
    tier: 'attention', label: 'Checks: Verified, with caveats', detail: 'Not affirmed: Signed with an embedded key (not in the trust registry).',
  });
});
