// S2-B W9 (npstorey/civic-ai-tools#309): the chooser line's load reasons are bundle revision 3's words, verbatim.
//
// READ AGAIN AT REVISION 4 (S2-B P3R, the seat's ruling 7): `trace.loadSpan.loadOutcome` is unchanged from
// revision 3, so the three reasons are revision 4's words too, and the pin names revision 4's digest.
//
// READ AGAIN AT REVISION 5 (S3-B W2, npstorey/civic-ai-tools#318): `trace.loadSpan.loadOutcome`'s sentence changed
// only in its `not-offered` clause (U1: "which was not on its list of sources at the time"), which this site does
// not copy; the three reasons pinned here are byte-equal, so the pin names revision 5's digest (verify-core 0.15.4).
//
// READ AGAIN AT REVISION 6 (Sprint CV-1, website #837): `trace.loadSpan.loadOutcome`'s sentence (:241) is byte-equal
// to revision 5's, so the three reasons are revision 6's words too, and the pin names revision 6's digest (verify-core
// 0.16.1).
//
// The bundle the installed verify-core names for this site's producer profile
// (`PRODUCER_PROFILE_SUBTYPES['ai-assisted-analysis/civicaitools-v1'].bundle`) states, at its `:142`
// (`trace.loadSpan.loadOutcome`'s sentence), the reason the chooser sentence gives for a source requested and
// not loaded: one sentence each for declined, no-answer and unavailable. `CHOOSER_REASONS` are those three.
//
// THE PIN. The bundle is not installed, only its address and digest are. This test holds the words to the digest
// they were read from (`BUNDLE_SHA256_OF_THESE_WORDS`, copied from the installed package by script, not typed):
// when an upgrade moves the installed digest, this test fails, and the words are read again from the new bundle.
// `WHERE_IT_WENT_REASONS` stays as it is (the owner-approved eight; pinned by
// `src/components/answer-view/where-it-went-chooser.test.ts`, "fix round 1 (6)").
//
// RED at tree 3 (c90e924): `declined` reads "Ask first, so it was not used for this question."
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRODUCER_PROFILE_SUBTYPES } from '@typedstandards/verify-core';
import { CHOOSER_REASONS } from './copy.ts';

/** The digest of the bundle these words were read from: verify-core 0.16.1's row, revision 6 (CV-1, read again; see
 *  the header). Revision 5's was 9946c58f…23d5, revision 4's 4c623892…5c81. */
const BUNDLE_SHA256_OF_THESE_WORDS = 'e1f6ddf5255f7cc9b172ac9077457df93624f37c2224b7a0a61d82fc0f128a19';

test('S2-B W9: the installed producer-profile bundle is the one the chooser reasons were read from', () => {
  const row = (PRODUCER_PROFILE_SUBTYPES as Record<string, { bundle?: { url: string; sha256: string } }>)['ai-assisted-analysis/civicaitools-v1']?.bundle;
  assert.ok(row, 'premise: the installed verify-core names a bundle for ai-assisted-analysis/civicaitools-v1');
  assert.equal(row!.sha256, BUNDLE_SHA256_OF_THESE_WORDS, `the installed bundle moved (${row!.url}): read its chooser reasons again`);
});

test('S2-B W9: CHOOSER_REASONS are revision 3\'s three sentences, verbatim', () => {
  assert.deepEqual({ ...CHOOSER_REASONS }, {
    declined: 'Not allowed, so it was not used for this question.',
    noAnswer: 'Not used, because the site that ran this question could not ask, or no answer arrived in time.',
    unavailable: 'Unavailable. The site that ran this question could not load it.',
  });
});
