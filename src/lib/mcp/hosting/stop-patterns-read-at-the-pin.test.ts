// Website #927: the patterns that recognize a stopped source (`HOSTED_SOURCE_STOPS`, `bridge-source.ts`) are read from
// one release's own messages, so they hold for that release only. A release that words either message another way is
// passed on as an ordinary error and starts no wait, and nothing else here would say so.
//
// THE PROPERTY. For every hosted source with a stop, the release its patterns were read at is the release this site
// pins: the version the loaded inventory names, and the package bytes its committed lockfile installs. A pin that moves
// fails here until a person reads the new release's messages, moves `READ_AT`, and moves the patterns if the words did.
//
// WHAT IT CANNOT SHOW: that the release says these messages. They are copied below from its code (`refusedMessage`,
// `lockedMessage` in `dist/checkbook.js`, and the prefix in `dist/tools.js`), and were measured from the published
// package behind a stand-in network, outside this repository.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadedInventory } from '../inventory.ts';
import { npmPackageVariants } from '../registry.ts';
import { hostedSourceStop } from './bridge-source.ts';
import { pinLockfileKey } from './install-manifests.ts';
import { PIN_LOCKFILES } from './lockfiles.generated.ts';

const ASKED = 'This is not "no records". Do not ask Checkbook NYC again now: it blocks a network that sends too many requests, and each new request can make the block last longer. This server has stopped sending requests to Checkbook NYC until it is restarted, after a person has checked. Stop using these tools, and report it to whoever runs this server or at https://github.com/BetaNYC/nyc-checkbook-mcp/issues';
const LATER = 'This server has stopped sending requests to Checkbook NYC, and sent nothing for this call. Asking again will not help and could make the block last longer. Report it to whoever runs this server';
const ENDS = '. The server must be restarted, after a person has checked, before it will send anything again.';

/** The release each stopping source's patterns were read at, and every form of its two messages. */
const READ_AT: Readonly<Record<string, { version: string; integrity: string; refused: readonly string[]; notSent: readonly string[] }>> = {
  'nyc-checkbook': {
    version: '1.9.0',
    integrity: 'sha512-9FVJbPa5PAw9e5T0YX7TCbDk8Ec/JU7FsetlpF5O4jt1+nh2leai/1HuVpO44GydCxiNOh01eNHEaXSebu2C4Q==',
    refused: [
      `Error: Checkbook NYC has refused requests from this network (HTTP 403). ${ASKED} with the Incapsula incident ID 111-222.`,
      `Error: Checkbook NYC has rate-limited requests from this network (HTTP 429). ${ASKED}.`,
      `Error: Checkbook NYC answered with its bot-check page instead of data (HTTP 200). That is a block, the same as a refusal. ${ASKED}.`,
      `Error: Smart search is not available: Checkbook NYC has refused requests from this network (HTTP 403). ${ASKED}.`,
    ],
    notSent: [
      `Error: Checkbook NYC refused requests from this network at 2027-01-02T12:00:00.000Z (HTTP 403). ${LATER}, with the Incapsula incident ID 111-222${ENDS}`,
      `Error: Checkbook NYC rate-limited requests from this network at 2027-01-02T12:00:00.000Z (HTTP 429). ${LATER}${ENDS}`,
      `Error: Checkbook NYC answered requests from this network with its bot-check page at 2027-01-02T12:00:00.000Z (HTTP 200). ${LATER}${ENDS}`,
    ],
  },
};

const PINNED = loadedInventory().admitted.flatMap((entry) => npmPackageVariants(entry).map((pin) => ({ sourceId: entry.sourceId, pin })));
const STOPPING = PINNED.filter(({ sourceId }) => hostedSourceStop(sourceId) !== undefined);

test('every hosted source with a stop states the release its patterns were read at, and no other does', () => {
  assert.ok(STOPPING.length > 0, 'premise: a hosted source has a stop');
  assert.deepEqual(STOPPING.map(({ sourceId }) => sourceId).sort(), Object.keys(READ_AT).sort());
});

test('the release the patterns were read at is the release this site installs', () => {
  for (const { sourceId, pin } of STOPPING) {
    const at = READ_AT[sourceId];
    assert.equal(pin.version, at.version, `${sourceId}: the pin moved and its stop patterns were not read again. Read both messages of ${pin.package}@${pin.version}, and every tool that words them, then move READ_AT, and HOSTED_SOURCE_STOPS if the words moved.`);
    const installed = PIN_LOCKFILES[pinLockfileKey(pin)]?.packages[`node_modules/${pin.package}`] as { integrity?: string } | undefined;
    assert.equal(installed?.integrity, at.integrity, `${sourceId}: the lockfile installs other bytes than the ones the patterns were read from`);
  }
});

test('each form of the two messages is matched by its own pattern and not by the other', () => {
  for (const [sourceId, { refused, notSent }] of Object.entries(READ_AT)) {
    const stop = hostedSourceStop(sourceId)!;
    for (const text of refused) assert.deepEqual([new RegExp(stop.refused).test(text), new RegExp(stop.notSent).test(text)], [true, false], text);
    for (const text of notSent) assert.deepEqual([new RegExp(stop.refused).test(text), new RegExp(stop.notSent).test(text)], [false, true], text);
  }
});
