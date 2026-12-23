// The record page's "Civic AI Tools profile, v1" link names the bundle's
// revision 6 (Sprint CV-1, website #837: the cited values, the citing span and
// the answer text as written; hub ADR-0038's amendment of 2026-12-08; revision 5
// was S3-B W2's, npstorey/civic-ai-tools#318: the search, the routing
// configuration and a picked run; revision 4 was S2-B P3R's of 2026-11-12,
// npstorey/civic-ai-tools#309, revision 3 S2-B's of 2026-11-07, revision 2
// R11 P4's, civic-ai-tools#293).
//
// `producerProfileLink` reads the bundle url from verify-core's subtype table
// row and writes none of its own, so the link follows the installed package.
// `record-page-producer-profile.test.ts` asserts that the page links to the
// row's url, whatever it is, and that the url is revision 6's; this file
// asserts WHICH row is installed: the one verify-core 0.16.1 pins and 0.17.0
// keeps, revision 6's url and its sha256.
//
// WHAT MAKES IT ABLE TO FAIL. At verify-core 0.16.0 and 0.15.4 the row names
// revision 5 (the v0.1.17-typed-standards-spec url, sha256 9946c58f…23d5), at
// 0.15.3 revision 4 (the v0.1.16-typed-standards-spec url, sha256 4c623892…5c81),
// at 0.15.2 revision 3 (the v0.1.15-typed-standards-spec url, sha256
// db817570…f016), at 0.15.1 revision 2 (v0.1.14-typed-standards-spec,
// 45bf3ab4…eb9b), and at 0.15.0 revision 1 (v0.1.13-typed-standards-spec,
// 724e399e…a281); either way both assertions below fail. The url literal is
// repeated in `record-page-producer-profile.test.ts`, which renders the page;
// the sha256 literal is the one the chooser tests hold their words to.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { producerProfileLink } from './producer-profile-label.ts';
import { PRODUCER_PROFILE_SUBTYPES } from './profiles.ts';

/** The subtype, spelled out: the assertions must not lean on the constant they test. */
const SUBTYPE = 'ai-assisted-analysis/civicaitools-v1';

/** Revision 6 of the subtype's guidance bundle, as verify-core 0.16.1 pins it. */
const REVISION_6_URL =
  'https://raw.githubusercontent.com/npstorey/civic-ai-tools/v0.1.19-typed-standards-spec/docs/profiles/ai-assisted-analysis/civicaitools-v1/bundle.json';
const REVISION_6_SHA256 = 'e1f6ddf5255f7cc9b172ac9077457df93624f37c2224b7a0a61d82fc0f128a19';

const row = (PRODUCER_PROFILE_SUBTYPES as Record<string, { bundle?: { url: string; sha256: string } }>)[SUBTYPE];

test('the "Civic AI Tools profile, v1" link names revision 6 of the bundle', () => {
  const link = producerProfileLink(SUBTYPE);
  assert.ok(link, 'premise: the subtype has a linked label');
  assert.equal(link.href, REVISION_6_URL, 'the link does not name revision 6 of the bundle');
});

/** The first revision of civicaitools-v2's bundle, as verify-core 0.17.0 pins it (hub ADR-0041). */
const V2_SUBTYPE = 'ai-assisted-analysis/civicaitools-v2';
const V2_URL =
  'https://raw.githubusercontent.com/npstorey/civic-ai-tools/v0.1.20-typed-standards-spec/docs/profiles/ai-assisted-analysis/civicaitools-v2/bundle.json';
const V2_SHA256 = '3f4a3b7565c9724d10cb568676e3ae0ca4993b855716d5dce9b7d575230c493b';

test('the v2 subtype links "Civic AI Tools profile, v2" to its own row\'s bundle, whose sha256 the row pins', () => {
  assert.deepEqual(producerProfileLink(V2_SUBTYPE), {
    text: 'Civic AI Tools profile, v2', title: producerProfileLink(SUBTYPE)!.title, href: V2_URL,
  });
  const v2Row = (PRODUCER_PROFILE_SUBTYPES as Record<string, { bundle?: { url: string; sha256: string } }>)[V2_SUBTYPE];
  assert.deepEqual({ url: v2Row?.bundle?.url, sha256: v2Row?.bundle?.sha256 }, { url: V2_URL, sha256: V2_SHA256 });
});

test('a subtype with no name here has no link', () => {
  assert.equal(producerProfileLink('ai-assisted-analysis/datHere'), null);
  assert.equal(producerProfileLink('ai-assisted-analysis/civicaitools-v3'), null);
});

test("the installed subtype row pins revision 6's sha256", () => {
  assert.ok(row?.bundle, 'premise: the subtype row names a bundle');
  assert.deepEqual(
    { url: row.bundle.url, sha256: row.bundle.sha256 },
    { url: REVISION_6_URL, sha256: REVISION_6_SHA256 },
    "the row's url and sha256 are not revision 6's",
  );
});
