// OF4 criterion 4 (Sprint OF-1, website #810): the privacy page states what a click on a map's button sends, that the
// site's server sends it, who sees the reader's address and browser once the map opens, and that the site keeps the
// map to send; with the button not offered (the setting off, or no site origin), none of it.
//
// WHAT IS READ. The real page (`page.tsx`) on the surface harness, as the golden test reads it: each statement's
// section, id, traces and text, under five configurations that differ by one variable each, so a statement that
// ignored that variable fails.
//
// THE WORDS are G0B-DRAFTs (`privacy-facts.ts`), pinned here as written so G0b's ruled texts land as a visible diff.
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

interface Read { section: string; id: string; trace: string[]; text: string }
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
        .map((el) => ({ section: String(section.props.id), id: attr(el, 'data-statement') ?? '', trace: (attr(el, 'data-trace') ?? '').split(' ').filter(Boolean), text: readText(el) })));
  } finally {
    for (const [name, value] of Object.entries(saved)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
  }
}

const ON = { SITE_OUTPUT_FORMAT: 'on', PUBLISHER_SITE_ORIGIN: 'https://maps-site.example.test', CRON_SECRET: 'fixture' };
const P = 'Squidmaps';
const SEND = `If you choose to open a map on ${P}, this site's server sends ${P} that map: its points, each point's label and the map's title, never your question. ${P} receives it from this site, not from you. When the map opens in your browser, ${P}, its network provider and its map-tile host see your IP address and browser, as any website you visit does.`;
const KEPT_CLEANED = `For an answer drawn as a map, this site keeps the map (its points, labels and title, nothing about you) so it can be opened on ${P}. A daily cleanup deletes it once it is 24 hours old, whether or not you publish the answer.`;
const KEPT_NO_CLEANUP = `For an answer drawn as a map, this site keeps the map (its points, labels and title, nothing about you) so it can be opened on ${P}. This site has no cleanup configured, so it keeps every one.`;
const BLOB_VERCEL = 'Published records, and the parts of a record uploaded while it is being prepared, are stored with Vercel Blob, a file storage service.';
const BLOB_S3 = 'Published records, and the parts of a record uploaded while it is being prepared, are stored in a file store the operator runs or rents.';
const MAPS_TOO = ' So are the maps this site keeps for answers drawn as a map.';

const byId = (reads: Read[], id: string) => reads.filter((r) => r.id === id);

test('OF4 criterion 4 (red): with the button offered, "Who receives what" states what a click sends and who sees the reader once the map opens', async () => {
  const reads = await readPage(ON);
  const send = byId(reads, 'recipient-map-provider');
  assert.equal(send.length, 1, `statements: ${JSON.stringify(reads.map((r) => r.id))}`);
  assert.equal(send[0].section, 'recipients');
  assert.equal(send[0].text, SEND);
  for (const t of ['env:SITE_OUTPUT_FORMAT', 'env:PUBLISHER_SITE_ORIGIN', 'const:src/lib/output-format/map-send.ts#sendMapToProvider', 'const:src/lib/output-format/map-send.ts#MAP_PROVIDER_BASE', 'const:src/lib/output-format/map-words.ts#MAP_PROVIDER_NAME']) {
    assert.ok(send[0].trace.includes(t), `the statement does not name ${t}: ${send[0].trace.join(' ')}`);
  }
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
  ['the setting off', { PUBLISHER_SITE_ORIGIN: 'https://maps-site.example.test', CRON_SECRET: 'fixture' }],
  ['no site origin', { SITE_OUTPUT_FORMAT: 'on', CRON_SECRET: 'fixture' }],
] as const) {
  test(`OF4 criterion 4 (pin): with ${name}, the page says nothing of the button, and the store's statement is as it was`, async () => {
    const reads = await readPage(config);
    assert.deepEqual(byId(reads, 'recipient-map-provider'), [], `${name}: the send is stated`);
    assert.deepEqual(byId(reads, 'map-kept'), [], `${name}: the kept map is stated`);
    assert.equal(byId(reads, 'recipient-blob-vercel')[0]?.text, BLOB_VERCEL);
    assert.ok(!reads.some((r) => r.text.includes(P)), `${name}: the provider is named`);
  });
}
