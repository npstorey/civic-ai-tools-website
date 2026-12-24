// S6 B3, F9 (npstorey/civic-ai-tools#346; B3 contract r2 §4, B3-2): a pack outside the eight has its filter.
//
// RED at B2's head: `packFilterOf` read the static router's map and the static manifest's packs, so with the file's
// every id loaded, `packFilterOf('healthdata_gov__get_data')` was undefined: a call to it was sent with no portal
// injected and no refusal of another portal (`pack-filter.ts:85`).
//
// SHAPED TO FAIL. Two packs, each fixed to its own portal: a filter read from the wrong entry names the wrong portal.
// NYC City Record, inside the eight, keeps its filter and its dataset.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const inventory = await import('./inventory.ts');
const { packFilterOf } = await import('./pack-filter.ts');
const FILE = JSON.parse(fs.readFileSync(path.join(REPO, inventory.INVENTORY_FILE.path), 'utf8')) as { entries: Array<{ sourceId: string }> };
const ALL_IDS = FILE.entries.map((entry) => entry.sourceId);

test('F9 (red): with the file\'s every id loaded, each pack\'s exposed tools carry its own filter', () => {
  inventory.setInventoryForTests({ document: FILE as never, admit: ALL_IDS });
  try {
    const health = packFilterOf('healthdata_gov__get_data');
    assert.ok(health, 'healthdata_gov__get_data has no filter');
    assert.equal(health.packId, 'healthdata-gov@https://healthdata.gov');
    assert.equal(health.portal, 'healthdata.gov');
    assert.equal(health.datasetId, undefined);
    assert.equal(packFilterOf('data_cityofchicago_org__fetch')?.portal, 'data.cityofchicago.org');
    assert.equal(packFilterOf('nyc_record__get_data')?.datasetId, 'dg92-zbpx');
    assert.equal(packFilterOf('socrata__get_data'), undefined, 'the base has no filter');
    assert.equal(packFilterOf('get_data'), undefined, 'a bare name is not a pack\'s');
  } finally {
    inventory.setInventoryForTests(null);
  }
});
