// npstorey/civic-ai-tools#379: the deploy guide tells an operator what the U.S. Census source needs.
//
// WHAT IS READ. `docs/deploy.md`: the "Hosted sources" section, the environment tables and the tool-name table. The
// package, version, hosts, variables and tools are read from the inventory entry in force and compared with the guide,
// so a pin move or a host change that leaves the guide behind fails here.
//
// WHAT MAKES IT ABLE TO FAIL. At the commit before the guide's change the section names no Census source, so each test
// fails at an assertion.
//
// BLIND SPOTS, stated. Prose is held by the phrases below, not by meaning. The Node version is read from the committed
// lockfile's `engines`; which Node the sandbox platform's default image carries is the platform's to say, and not read.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadedInventory } from '../inventory.ts';
import { HOSTED_SOURCE_KEY_VARIABLE } from '../registry.ts';
import { PIN_LOCKFILES } from './lockfiles.generated.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const GUIDE = fs.readFileSync(path.join(ROOT, 'docs', 'deploy.md'), 'utf8');
const LINES = GUIDE.split('\n');
const flat = (text: string) => text.replace(/\s+/g, ' ');

const HOSTED = (() => {
  const start = GUIDE.indexOf('\n### Hosted sources');
  const end = GUIDE.indexOf('\n## ', start + 1);
  assert.ok(start !== -1 && end > start, 'premise: the guide has a "Hosted sources" section');
  return flat(GUIDE.slice(start, end));
})();

const ENTRY = (() => {
  const entry = loadedInventory().admitted.find((e) => e.sourceId === 'us-census');
  assert.ok(entry, 'premise: the inventory admits us-census');
  return entry;
})();
const HOSTING = (() => {
  const variant = ENTRY.hostings.find((h) => h.variant === 'sandbox');
  assert.ok(variant && variant.kind === 'npm-package', 'premise: the entry has a sandbox variant');
  return variant;
})();

const rowOf = (start: string) => {
  const row = LINES.find((line) => line.startsWith(start));
  assert.ok(row, `the guide has no row starting ${start}`);
  return row;
};

test('the hosted-sources table names the package, its version, the switch, the hosts its sandbox may reach and the key', () => {
  const row = rowOf('| U.S. Census | `@cyanheads/census-mcp-server`');
  assert.ok(row.includes(`\`${HOSTING.package}\` ${HOSTING.version} |`), row);
  assert.ok(row.includes('`CENSUS_HOSTING`'), row);
  assert.equal(HOSTING.outbound.length, 3, 'premise: three hosts');
  for (const host of HOSTING.outbound) assert.ok(row.includes(`\`${host}\``), `the row does not name ${host}`);
  assert.ok(row.includes(`\`${HOSTED_SOURCE_KEY_VARIABLE['us-census']}\``), row);
  assert.ok(HOSTED.includes('| The hosts its sandbox may reach |'), 'the column header says one host');
  assert.ok(!HOSTED.includes('The one host its sandbox may reach'), 'the column header says one host');
});

test('the section says where the key goes, which requests carry it, and that a key change means deleting that source\'s sandbox', () => {
  assert.ok(HOSTED.includes('The U.S. Census server sends its key in the request URL to `api.census.gov`, for figures and for the values a filter can take. Its other requests, to that host and to the other two, carry no key.'), 'which requests carry the key');
  assert.ok(HOSTED.includes('So a key change means deleting that source\'s sandbox, by its name, in that environment.'), 'a key change');
  assert.ok(HOSTED.includes('`CENSUS_API_KEY`, piped into `vercel env add` from wherever the key is kept, never typed on a command line'), 'the key is set through a pipe');
});

test('the section says where the source is offered: where the AI chooses its sources, and not under all-sources', () => {
  assert.ok(HOSTED.includes('U.S. Census is offered only under `SOURCE_ROUTING=in-loop`, where the AI chooses its sources. Under `all-sources`, the default, no run is offered it, with the switch and the key set or not.'), 'where it is offered');
});

test('the section says the server needs Node 24, and that this site pins no Node version for a sandbox', () => {
  const lock = PIN_LOCKFILES[`${HOSTING.package}@${HOSTING.version}`] as unknown as { packages: Record<string, { engines?: { node?: string } }> };
  assert.equal(lock.packages[`node_modules/${HOSTING.package}`].engines?.node, '>=24.0.0','premise: the pinned server\'s own engines field');
  assert.ok(HOSTED.includes('The U.S. Census server needs Node 24 or later. The sandbox platform\'s default image has it today; this site names no runtime for a hosted source\'s sandbox, so the platform\'s default decides.'), 'Node 24');
  const lifecycle = fs.readFileSync(path.join(ROOT, 'src', 'lib', 'mcp', 'hosting', 'lifecycle.ts'), 'utf8');
  assert.ok(!/\bruntime\s*:/.test(lifecycle), 'the lifecycle now names a runtime: the sentence is stale');
});

test('the section says when the footer notice is read, and names both sides an operator sets', () => {
  assert.ok(HOSTED.includes('With U.S. Census set up, every page\'s footer carries the Census Bureau\'s notice. A prerendered page keeps the footer of its build, so the switch and the key are set for the build as well as at run time, and a change to either takes a new build.'), 'the notice');
});

test('the section says what the bridge does with a server\'s error output, with a key and without one', () => {
  assert.ok(HOSTED.includes('A server without a key inherits the bridge\'s error output. The bridge reads the error output of a server with a key and passes it on to the sandbox\'s command log'), 'the error output');
});

test('the environment tables carry the switch, the key and the bridge secret\'s list of switches', () => {
  const hostingRow = rowOf('| `CENSUS_HOSTING` |');
  assert.ok(hostingRow.includes(`its ${['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'][ENTRY.toolNames.length]} \`census__\` tools`), 'the tools');
  assert.ok(hostingRow.includes(`\`${HOSTING.version}+${HOSTING.commit.slice(0, 12)}\` in \`components[]\``), 'the component version a record states');
  assert.ok(hostingRow.includes('Where a question can stop to ask ([The consent pause](#the-consent-pause)), a reader\'s first Allow turns it on; elsewhere it starts as Ask first.'), 'the first Allow');
  for (const host of HOSTING.outbound) assert.ok(hostingRow.includes(`\`${host}\``), `the switch\'s row does not name ${host}`);
  const keyRow = rowOf('| `CENSUS_API_KEY` |');
  assert.ok(keyRow.includes('Set it through a pipe, never on a command line'), 'the key is set through a pipe');
  assert.ok(keyRow.includes('Changing it means deleting that source\'s sandbox'), 'changing the key');
  assert.ok(rowOf('| `SOURCE_BRIDGE_SECRET` | The instance secret').includes('`NYS_LEGISLATION_HOSTING`, `CENSUS_HOSTING`) is `sandbox`'), 'the secret\'s list of switches');
  assert.ok(rowOf('| `NYC_CHARTER_HOSTING`, `NYC_CHECKBOOK_HOSTING`').includes('`CENSUS_HOSTING`'), 'the settings table\'s switches');
});
