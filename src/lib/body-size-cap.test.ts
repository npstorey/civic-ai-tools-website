// A request body reaches its route whole (#550).
//
// Next copies the body of every request the proxy sees, and past a limit it
// drops the rest: the route then reads a shorter body, with no error. Since
// #550 the proxy sees the API as well, so `next.config.ts` raises that limit
// to the size this app accepts for one upload.
//
// WHAT IS DRIVEN. Next's own copying code, with the value the site's own
// configuration sets, and with no value. The digest out is compared with the
// digest in. A built server was measured by hand for the same change; see #550.
//
// Run with: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { getCloneableBody } from 'next/dist/server/body-streams.js';
import nextConfig from '../../next.config.ts';
import { MAX_BLOB_SIZE_BYTES } from './body-size-cap.ts';

const MB = 1024 * 1024;
const CHUNK = Buffer.alloc(MB, 'a body chunk that is not all one byte ');

/** Send `size` bytes through Next's copy; say what the proxy's side and the route's side receive. */
async function through(size: number, limit: number | undefined) {
  const sent = createHash('sha256');
  function* body() {
    for (let left = size; left > 0; left -= CHUNK.length) {
      const chunk = CHUNK.subarray(0, Math.min(left, CHUNK.length));
      sent.update(chunk);
      yield chunk;
    }
  }
  const request = Readable.from(body(), { objectMode: false });
  const cloneable = getCloneableBody(request as never, limit);
  cloneable.cloneBodyStream().resume();
  await cloneable.finalize();
  const received = createHash('sha256');
  let bytes = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    received.update(chunk);
    bytes += chunk.length;
  }
  return { bytes, whole: received.digest('hex') === sent.digest('hex') };
}

const configured = nextConfig.experimental?.proxyClientMaxBodySize as number | undefined;

test('a body as large as one upload may be reaches the route with the digest it left with', async () => {
  assert.equal(configured, MAX_BLOB_SIZE_BYTES, 'one constant, read by the upload grant and by this setting');
  assert.deepEqual(await through(11 * MB, configured), { bytes: 11 * MB, whole: true });
  assert.deepEqual(await through(MAX_BLOB_SIZE_BYTES, configured), { bytes: MAX_BLOB_SIZE_BYTES, whole: true });
});

test('without the setting the same body is cut short and nothing fails', async () => {
  const quiet = console.warn;
  console.warn = () => {};
  try {
    assert.deepEqual(await through(9 * MB, undefined), { bytes: 9 * MB, whole: true });
    const cut = await through(11 * MB, undefined);
    assert.equal(cut.whole, false);
    assert.ok(cut.bytes <= 10 * MB, `${cut.bytes} bytes`);
  } finally {
    console.warn = quiet;
  }
});
