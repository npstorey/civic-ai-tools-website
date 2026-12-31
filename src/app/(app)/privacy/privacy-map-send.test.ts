// OF4 criterion 4 (Sprint OF-1, website #810): the privacy page states what a click on a map's button sends, that the
// site's server sends it, who sees the reader's address and browser once the map opens, and that the site keeps the
// map to send; with the button not offered (the setting off, or no site origin), none of it.
//
// WHAT IS READ. The real page (`page.tsx`) on the surface harness, as the golden test reads it: each statement's
// section, id, traces and text, under five configurations that differ by one variable each, so a statement that
// ignored that variable fails.
//
// THE WORDS are G0b's ruled texts (the owner's OA-1703): S8a, S8b, S9 and S10, pinned here byte for byte as the ruling
// states them. S10's host is shown as code, as its neighbours' are, and S10 carries its id as its anchor, which the
// line under the map's button links to (`MAP_SEND_PRIVACY_HREF`).
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { h, mount, registerSurfaceHooks, SRC, type Surface } from '../../../components/sources/surface-test-harness.ts';
import { attr, readText, within } from '../../../components/ui/ui-test-helpers.ts';

registerSurfaceHooks({ 'next/script': 'export default function Script() { return null; }' });

const REPO = path.resolve(SRC, '..');
const { default: PrivacyPage } = await import('@/app/(app)/privacy/page');
const { ENV_SPEC } = (await import(pathToFileURL(path.join(REPO, 'scripts', 'preflight-env.mjs')).href)) as { ENV_SPEC: { name: string }[] };
const CLEARED = [...ENV_SPEC.map((row) => row.name), 'http_proxy', 'https_proxy', 'no_proxy', 'EVIDENCE_SITE_ORIGIN'];

interface Read { section: string; id: string; trace: string[]; text: string; anchor: string | null; codes: string[]; scrollMarginTop: string | null }
async function readPage(config: Record<string, string>): Promise<Read[]> {
  const saved: Record<string, string | undefined> = {};
  for (const name of [...CLEARED, ...Object.keys(config)]) { saved[name] = process.env[name]; delete process.env[name]; }
  Object.assign(process.env, { RATE_LIMIT_SECRET: 'fixture' }, config);
  try {
    const s: Surface = await mount(h(PrivacyPage));
    return s.elements()
      .filter((el) => el.type === 'section' && typeof el.props.id === 'string')
      .flatMap((section) => within(section)
        .filter((el) => attr(el, 'data-statement') !== null)
        .map((el) => ({
          section: String(section.props.id), id: attr(el, 'data-statement') ?? '', trace: (attr(el, 'data-trace') ?? '').split(' ').filter(Boolean), text: readText(el),
          anchor: attr(el, 'id'), codes: within(el).filter((inner) => inner.type === 'code').map(readText),
          scrollMarginTop: ((el.props.style ?? {}) as { scrollMarginTop?: string }).scrollMarginTop ?? null,
        })));
  } finally {
    for (const [name, value] of Object.entries(saved)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
  }
}

// #550: these texts name records, so every fixture here is a site that can sign (made-up, unusable values). The page of a
// site that cannot is `privacy-cannot-sign.test.ts`.
const SIGNS = {
  PUBLISHER_SIGNING_KEY: 'fixture', // gitleaks:allow
  PUBLISHER_KEY_ID: 'fixture',
};
const ON = { ...SIGNS, SITE_OUTPUT_FORMAT: 'on', PUBLISHER_SITE_ORIGIN: 'https://maps-site.example.test', CRON_SECRET: 'fixture' };
const P = 'Squidmaps';
/** S10's nine sentences, in the ruled order. */
const SEND = [
  'If you choose to open a map on Squidmaps, this site\'s server sends Squidmaps that map.',
  'It sends the map\'s points, each point\'s label and its title, never your question.',
  'The map there is temporary unless you save it to an account on Squidmaps.',
  'Squidmaps sets how long it lasts.',
  'Anyone with the Squidmaps link can see the map until it expires.',
  'Squidmaps, a map service at squidmaps.io, receives it from this site, not from you.',
  'When the map opens in your browser, Squidmaps sees your IP address and browser, as any website you visit does.',
  'So do its network provider and its map-tile host.',
  'Squidmaps is not among the recipients you are asked about, because it never receives your question or words from it.',
].join(' ');
/** S10's host, shown as code: the page's text reader puts a space at each end of an element, as at its neighbours'. */
const SEND_AS_READ = SEND.replace('at squidmaps.io,', 'at squidmaps.io ,');
const KEPT_CLEANED = 'For an answer drawn as a map, this site keeps the map so it can be opened on Squidmaps. The map holds its points, labels and title, and nothing about you. A daily cleanup deletes it once it is 24 hours old, whether or not you publish the answer. A published analysis carries its own copy of the map.';
const KEPT_NO_CLEANUP = 'For an answer drawn as a map, this site keeps the map so it can be opened on Squidmaps. The map holds its points, labels and title, and nothing about you. This site has no cleanup set up, so it keeps every one.';
const BLOB_VERCEL = 'Published records, and the parts of a record uploaded while it is being prepared, are stored with Vercel Blob, a file storage service.';
const BLOB_S3 = 'Published records, and the parts of a record uploaded while it is being prepared, are stored in a file store the operator runs or rents.';
const MAPS_TOO = ' So are the maps this site keeps for answers drawn as a map.';

const byId = (reads: Read[], id: string) => reads.filter((r) => r.id === id);

test('OF4 criterion 4 (red): with the button offered, "Who receives what" states what a click sends and who sees the reader once the map opens', async () => {
  const reads = await readPage(ON);
  const send = byId(reads, 'recipient-map-provider');
  assert.equal(send.length, 1, `statements: ${JSON.stringify(reads.map((r) => r.id))}`);
  assert.equal(send[0].section, 'recipients');
  assert.notEqual(SEND_AS_READ, SEND, 'premise: the host sits in S10 as ruled');
  assert.equal(send[0].text, SEND_AS_READ);
  assert.deepEqual(send[0].codes, ['squidmaps.io'], 'S10\'s host is not shown as code');
  assert.equal(send[0].anchor, 'recipient-map-provider', 'S10 carries no anchor for the line under the map\'s button');
  for (const t of ['env:SITE_OUTPUT_FORMAT', 'env:PUBLISHER_SITE_ORIGIN', 'const:src/lib/output-format/map-send.ts#sendMapToProvider', 'const:src/lib/output-format/map-send.ts#MAP_PROVIDER_BASE', 'const:src/lib/output-format/map-words.ts#MAP_PROVIDER_NAME']) {
    assert.ok(send[0].trace.includes(t), `the statement does not name ${t}: ${send[0].trace.join(' ')}`);
  }
});

// THE ANCHOR'S LANDING. A reader who follows S2's link to `/privacy#recipient-map-provider` lands on S10, and the site
// header is sticky, so the anchored statement carries a top scroll margin of the header's measured height
// (`--header-height`, set by Header.tsx; 72 px until measured), as the home page's band does (`PositioningBand.tsx`),
// plus 8 px: the browser's fragment scroll lands on a whole pixel, measured up to 0.34 px off the element's top, so a
// margin of the header's height alone can leave the first line a fraction of a pixel under the header's border. A
// statement no link reaches carries no margin. Where S10 lands is the browser instrument's read.
// WHAT MAKES IT ABLE TO FAIL: at 5bf3e0a no statement carries a scroll margin, so the first assertion fails.
test('OF4 S10\'s anchor (red): the anchored statement lands below the sticky header (scroll margin), and no other statement carries one', async () => {
  const reads = await readPage(ON);
  const anchored = reads.filter((r) => r.anchor !== null);
  assert.deepEqual(anchored.map((r) => r.id), ['recipient-map-provider'], 'premise: S10 is the page\'s one anchored statement');
  assert.equal(anchored[0].scrollMarginTop, 'calc(var(--header-height, 72px) + 8px)', 'S10 carries no scroll margin below the sticky header');
  const plain = reads.filter((r) => r.anchor === null);
  assert.ok(plain.length > 5, `premise: the page has statements with no anchor: ${plain.length}`);
  assert.deepEqual(plain.filter((r) => r.scrollMarginTop !== null).map((r) => r.id), [], 'a statement with no anchor carries a scroll margin');
});

test('OF4 criterion 4 (red): with the button offered, "What the site keeps" states the kept map and its lifetime, true to the cleanup this instance runs', async () => {
  const cleaned = byId(await readPage(ON), 'map-kept');
  assert.equal(cleaned.length, 1);
  assert.equal(cleaned[0].section, 'stored');
  assert.equal(cleaned[0].text, KEPT_CLEANED);
  for (const t of ['env:SITE_OUTPUT_FORMAT', 'env:PUBLISHER_SITE_ORIGIN', 'env:CRON_SECRET', 'const:src/lib/evidence/blob-gc.ts#ORPHAN_GRACE_MS', 'const:src/lib/output-format/map-send.ts#storeRunMap']) {
    assert.ok(cleaned[0].trace.includes(t), `the statement does not name ${t}: ${cleaned[0].trace.join(' ')}`);
  }
  const { CRON_SECRET: _cron, ...noCleanup } = ON;
  void _cron;
  const kept = byId(await readPage(noCleanup), 'map-kept');
  assert.equal(kept.length, 1);
  assert.equal(kept[0].text, KEPT_NO_CLEANUP);
});

test('OF4 criterion 4 (red): with the button offered, the store\'s statement says it holds the kept maps too, for either store', async () => {
  assert.equal(byId(await readPage(ON), 'recipient-blob-vercel')[0]?.text, `${BLOB_VERCEL}${MAPS_TOO}`);
  assert.equal(byId(await readPage({ ...ON, BLOB_DRIVER: 's3', S3_BUCKET: 'fixture' }), 'recipient-blob-s3')[0]?.text, `${BLOB_S3}${MAPS_TOO}`);
});

for (const [name, config] of [
  ['the setting off', { ...SIGNS, PUBLISHER_SITE_ORIGIN: 'https://maps-site.example.test', CRON_SECRET: 'fixture' }],
  ['no site origin', { ...SIGNS, SITE_OUTPUT_FORMAT: 'on', CRON_SECRET: 'fixture' }],
] as const) {
  test(`OF4 criterion 4 (pin): with ${name}, the page says nothing of the button, and the store's statement is as it was`, async () => {
    const reads = await readPage(config);
    assert.deepEqual(byId(reads, 'recipient-map-provider'), [], `${name}: the send is stated`);
    assert.deepEqual(byId(reads, 'map-kept'), [], `${name}: the kept map is stated`);
    assert.equal(byId(reads, 'recipient-blob-vercel')[0]?.text, BLOB_VERCEL);
    assert.ok(!reads.some((r) => r.text.includes(P)), `${name}: the provider is named`);
  });
}
